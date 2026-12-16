import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Mic,
  MicOff,
  Settings,
  Battery,
  Smartphone,
  Globe,
  Monitor,
  Camera,
  FolderOpen
} from "lucide-react";
import type { PluginListenerHandle } from "@capacitor/core";
import type { AssistantState, PersonalityMode } from "./config/apiConfig";
import { AudioEngine } from "./audio/audioEngine";
import { GeminiLiveService } from "./services/geminiLive";
import {
  getLocalProjectFolderInfo,
  isNativeAndroid,
  pickLocalProjectFolder,
  startNativeScreenScan,
  stopNativeScreenScan,
  subscribeScreenFrames
} from "./services/deviceBridge";
import { RealisticAvatar } from "./components/RealisticAvatar";
import { SettingsModal } from "./components/SettingsModal";

const MODE_LABELS: Record<PersonalityMode, string> = {
  professional: "💼 প্রফেশনাল",
  girlfriend: "💖 প্রেমিকা",
  friendly: "😊 বন্ধু"
};

const STATE_TEXT: Record<AssistantState, string> = {
  IDLE: "প্রস্তুত",
  CONNECTING: "সংযুক্ত হচ্ছে...",
  LISTENING: "মায়া শুনছে...",
  SPEAKING: "মায়া কথা বলছে...",
  ERROR: "সমস্যা হয়েছে"
};

function captureVideoFrameBase64(
  video: HTMLVideoElement,
  maxDim = 640
): string | null {
  if (!video.videoWidth || !video.videoHeight) return null;
  const scale = Math.min(
    1,
    maxDim / Math.max(video.videoWidth, video.videoHeight)
  );
  const w = Math.round(video.videoWidth * scale);
  const h = Math.round(video.videoHeight * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, w, h);
  const dataUrl = canvas.toDataURL("image/jpeg", 0.65);
  return dataUrl.split(",")[1] || null;
}

export default function App() {
  const [mode, setMode] = useState<PersonalityMode>("professional");
  const [assistantState, setAssistantState] = useState<AssistantState>("IDLE");
  const [statusMessage, setStatusMessage] = useState<string>(
    "মাইক বাটনে চাপ দিয়ে মায়ার সাথে বাংলায় লাইভ কথা শুরু করো"
  );
  const [userSubtitle, setUserSubtitle] = useState<string>("");
  const [mayaSubtitle, setMayaSubtitle] = useState<string>("");
  const [batteryPct, setBatteryPct] = useState<string>("--");
  const [activeFolder, setActiveFolder] = useState<string>("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [mediaVersion, setMediaVersion] = useState(0);
  const [waveLevels, setWaveLevels] = useState<number[]>(Array(16).fill(4));

  const [cameraActive, setCameraActive] = useState(false);
  const [screenScanActive, setScreenScanActive] = useState(false);

  const isSessionActiveRef = useRef(false);
  const turnFinishedRef = useRef(false);
  const mayaTurnDoneRef = useRef(false);

  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const visionStreamRef = useRef<MediaStream | null>(null);
  const visionTimerRef = useRef<number | null>(null);
  const screenListenerRef = useRef<PluginListenerHandle | null>(null);

  const audioEngine = useMemo(
    () =>
      new AudioEngine((isPlaying) => {
        if (!isSessionActiveRef.current) return;
        setAssistantState(isPlaying ? "SPEAKING" : "LISTENING");
      }),
    []
  );

  const stopAllVision = () => {
    if (visionTimerRef.current !== null) {
      window.clearInterval(visionTimerRef.current);
      visionTimerRef.current = null;
    }
    if (visionStreamRef.current) {
      visionStreamRef.current.getTracks().forEach((t) => t.stop());
      visionStreamRef.current = null;
    }
    if (previewVideoRef.current) {
      previewVideoRef.current.srcObject = null;
    }
    if (screenListenerRef.current) {
      void screenListenerRef.current.remove();
      screenListenerRef.current = null;
    }
    void stopNativeScreenScan();
    setCameraActive(false);
    setScreenScanActive(false);
  };

  const liveServiceRef = useRef<GeminiLiveService | null>(null);
  if (!liveServiceRef.current) {
    liveServiceRef.current = new GeminiLiveService(audioEngine, {
      onConnected: async () => {
        try {
          await audioEngine.startMicStream((base64Pcm) => {
            liveServiceRef.current?.sendPcmChunk(base64Pcm);
          });
          isSessionActiveRef.current = true;
          turnFinishedRef.current = false;
          mayaTurnDoneRef.current = false;
          setAssistantState("LISTENING");
          setStatusMessage(
            "🎙️ লাইভ সংযুক্ত! কথা বলো বা প্রজেক্ট কোড এডিটের নির্দেশ দাও"
          );
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          liveServiceRef.current?.disconnect();
          isSessionActiveRef.current = false;
          setAssistantState("ERROR");
          setStatusMessage("⚠️ " + msg);
        }
      },
      onDisconnected: (reason) => {
        audioEngine.stopMicStream();
        stopAllVision();
        isSessionActiveRef.current = false;
        setAssistantState("IDLE");
        setStatusMessage(
          reason ? `সংযোগ বিচ্ছিন্ন (${reason})` : "লাইভ কল বন্ধ করা হয়েছে"
        );
      },
      onError: (msg) => {
        audioEngine.stopMicStream();
        stopAllVision();
        isSessionActiveRef.current = false;
        setAssistantState("ERROR");
        setStatusMessage("⚠️ " + msg);
      },
      onActionLog: (msg) => {
        setStatusMessage(msg);
      },
      onInterrupted: () => {
        if (isSessionActiveRef.current) {
          mayaTurnDoneRef.current = true;
          setAssistantState("LISTENING");
          setStatusMessage("🎙️ শুনছি... বলো");
        }
      },
      onUserTranscript: (chunk) => {
        if (turnFinishedRef.current) {
          turnFinishedRef.current = false;
          setUserSubtitle(chunk);
        } else {
          setUserSubtitle((prev) => prev + chunk);
        }
      },
      onMayaTranscript: (chunk) => {
        if (mayaTurnDoneRef.current) {
          mayaTurnDoneRef.current = false;
          setMayaSubtitle(chunk);
        } else {
          setMayaSubtitle((prev) => prev + chunk);
        }
      },
      onTurnComplete: () => {
        turnFinishedRef.current = true;
        mayaTurnDoneRef.current = true;
      }
    });
  }

  useEffect(() => {
    void getLocalProjectFolderInfo().then((info) => {
      if (info.hasFolder && info.folderName) {
        setActiveFolder(info.folderName);
      }
    });

    const nav = navigator as Navigator & {
      getBattery?: () => Promise<{
        level: number;
        addEventListener: (ev: string, cb: () => void) => void;
      }>;
    };
    if (nav.getBattery) {
      nav
        .getBattery()
        .then((bat) => {
          const update = () => setBatteryPct(`${Math.round(bat.level * 100)}%`);
          update();
          bat.addEventListener("levelchange", update);
        })
        .catch(() => {});
    }

    let rafId = 0;
    let tick = 0;
    const loop = () => {
      rafId = requestAnimationFrame(loop);
      tick += 0.22;
      const outLvl = audioEngine.getOutputLevel();
      const micLvl = audioEngine.getMicLevel();
      const energy = Math.max(outLvl, micLvl);

      setWaveLevels(
        Array.from({ length: 16 }, (_, i) =>
          energy > 0.03
            ? 5 + Math.abs(Math.sin(tick + i * 0.55)) * (energy * 26)
            : 4
        )
      );
    };
    loop();

    return () => {
      cancelAnimationFrame(rafId);
      audioEngine.stopMicStream();
      stopAllVision();
      liveServiceRef.current?.disconnect();
    };
  }, [audioEngine]);

  const startLiveCall = async (targetMode: PersonalityMode = mode) => {
    if (!window.isSecureContext) {
      setAssistantState("ERROR");
      setStatusMessage("⚠️ মাইক্রোফোন চালাতে HTTPS অথবা localhost প্রয়োজন।");
      return;
    }

    try {
      setAssistantState("CONNECTING");
      setUserSubtitle("");
      setMayaSubtitle("");
      setStatusMessage("🔄 অডিও ও Gemini Live চালু হচ্ছে...");
      await audioEngine.initAndResumeOutput();
      await liveServiceRef.current?.connect(targetMode);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      audioEngine.stopMicStream();
      isSessionActiveRef.current = false;
      setAssistantState("ERROR");
      setStatusMessage("⚠️ " + msg);
    }
  };

  const stopLiveCall = () => {
    isSessionActiveRef.current = false;
    audioEngine.stopMicStream();
    stopAllVision();
    liveServiceRef.current?.disconnect();
    setAssistantState("IDLE");
    setStatusMessage("কল বন্ধ করা হয়েছে — আবার শুরু করতে মাইকে ট্যাপ করো");
  };

  const handleToggleMic = () => {
    if (
      assistantState === "LISTENING" ||
      assistantState === "SPEAKING" ||
      assistantState === "CONNECTING"
    ) {
      stopLiveCall();
    } else {
      void startLiveCall(mode);
    }
  };

  const handleQuickPickFolder = async () => {
    const res = await pickLocalProjectFolder();
    if (res.success && res.folderName) {
      setActiveFolder(res.folderName);
      setStatusMessage(
        `📁 প্রজেক্ট ফোল্ডার যুক্ত হয়েছে: ${res.folderName} — এখন মায়াকে বলো বাগ খুঁজতে বা কোড এডিট করতে!`
      );
    } else if (res.error) {
      setStatusMessage("⚠️ " + res.error);
    }
  };

  const handleToggleCamera = async () => {
    if (cameraActive) {
      stopAllVision();
      setStatusMessage("📷 ক্যামেরা ভিশন বন্ধ করা হয়েছে");
      return;
    }

    if (!isSessionActiveRef.current) {
      setStatusMessage("⚠️ আগে মাইক (🎙️) চালু করো, তারপর ক্যামেরা অন করো।");
      return;
    }

    stopAllVision();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false
      });
      visionStreamRef.current = stream;
      setCameraActive(true);
      setStatusMessage("📷 ক্যামেরা চালু! মায়াকে যেকোনো কিছু দেখিয়ে জিজ্ঞেস করো");

      setTimeout(() => {
        if (previewVideoRef.current) {
          previewVideoRef.current.srcObject = stream;
          previewVideoRef.current.play().catch(() => {});
        }
      }, 60);

      visionTimerRef.current = window.setInterval(() => {
        if (!previewVideoRef.current || !isSessionActiveRef.current) return;
        const b64 = captureVideoFrameBase64(previewVideoRef.current);
        if (b64) liveServiceRef.current?.sendVideoFrame(b64);
      }, 1800);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setStatusMessage("⚠️ ক্যামেরা চালু করা যায়নি: " + msg);
    }
  };

  const handleToggleScreenScan = async () => {
    if (screenScanActive) {
      stopAllVision();
      setStatusMessage("👁️ স্ক্রিন স্ক্যান বন্ধ করা হয়েছে");
      return;
    }

    if (!isSessionActiveRef.current) {
      setStatusMessage("⚠️ আগে মাইক (🎙️) চালু করো, তারপর স্ক্রিন স্ক্যান অন করো।");
      return;
    }

    stopAllVision();

    if (isNativeAndroid()) {
      const listener = await subscribeScreenFrames((base64Jpeg) => {
        if (isSessionActiveRef.current) {
          liveServiceRef.current?.sendVideoFrame(base64Jpeg);
        }
      });
      screenListenerRef.current = listener;

      const res = await startNativeScreenScan();
      if (res.success) {
        setScreenScanActive(true);
        setStatusMessage(
          "👁️ স্ক্রিন স্ক্যান চালু! এখন যেকোনো অ্যাপে গিয়ে মায়াকে সমস্যা দেখাও"
        );
      } else {
        if (screenListenerRef.current) {
          void screenListenerRef.current.remove();
          screenListenerRef.current = null;
        }
        setStatusMessage("⚠️ " + (res.error || "স্ক্রিন স্ক্যান অনুমতি মেলেনি"));
      }
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true
      });
      visionStreamRef.current = stream;
      setScreenScanActive(true);
      setStatusMessage("👁️ ব্রাউজার স্ক্রিন স্ক্যান চালু হয়েছে!");

      setTimeout(() => {
        if (previewVideoRef.current) {
          previewVideoRef.current.srcObject = stream;
          previewVideoRef.current.play().catch(() => {});
        }
      }, 60);

      visionTimerRef.current = window.setInterval(() => {
        if (!previewVideoRef.current || !isSessionActiveRef.current) return;
        const b64 = captureVideoFrameBase64(previewVideoRef.current, 720);
        if (b64) liveServiceRef.current?.sendVideoFrame(b64);
      }, 2000);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setStatusMessage("⚠️ স্ক্রিন স্ক্যান চালু করা যায়নি: " + msg);
    }
  };

  const handleModeSwitch = (newMode: PersonalityMode) => {
    setMode(newMode);
    if (isSessionActiveRef.current) {
      stopLiveCall();
      setTimeout(() => {
        void startLiveCall(newMode);
      }, 300);
    }
  };

  const bgGradient =
    mode === "girlfriend"
      ? "bg-[radial-gradient(circle_at_50%_22%,#2d0c28_0%,#040814_72%)]"
      : mode === "friendly"
      ? "bg-[radial-gradient(circle_at_50%_22%,#092a28_0%,#040814_72%)]"
      : "bg-[radial-gradient(circle_at_50%_22%,#0c1e42_0%,#040814_72%)]";

  const accentText =
    mode === "girlfriend"
      ? "text-pink-400"
      : mode === "friendly"
      ? "text-emerald-400"
      : "text-cyan-400";

  const micBtnColor =
    assistantState === "LISTENING" || assistantState === "SPEAKING"
      ? "from-rose-500 to-orange-500 shadow-[0_0_28px_rgba(244,63,94,0.7)] animate-pulse"
      : mode === "girlfriend"
      ? "from-pink-500 to-purple-600 shadow-[0_0_24px_rgba(255,77,148,0.55)]"
      : mode === "friendly"
      ? "from-emerald-400 to-sky-500 shadow-[0_0_24px_rgba(0,229,163,0.55)]"
      : "from-cyan-400 to-blue-600 shadow-[0_0_24px_rgba(0,240,255,0.55)]";

  return (
    <div
      className={`relative h-[100dvh] w-full flex flex-col justify-between overflow-hidden transition-colors duration-700 ${bgGradient}`}
    >
      <div className="cyber-grid fixed inset-0 pointer-events-none" />

      <header className="relative z-10 flex items-center justify-between px-4 pt-3 pb-1">
        <div className="flex items-center gap-2">
          <span
            className={`w-2.5 h-2.5 rounded-full animate-pulse ${
              mode === "girlfriend"
                ? "bg-pink-400 shadow-[0_0_10px_#ff4d94]"
                : mode === "friendly"
                ? "bg-emerald-400 shadow-[0_0_10px_#00e5a3]"
                : "bg-cyan-400 shadow-[0_0_10px_#00f0ff]"
            }`}
          />
          <h1
            className={`font-orbitron font-bold tracking-widest text-sm sm:text-base ${accentText}`}
          >
            MAYA AI
          </h1>
        </div>

        <div className="flex items-center gap-2 rounded-full bg-slate-900/70 border border-white/10 px-3 py-1 text-[11px] text-slate-200 backdrop-blur-md">
          <span>{STATE_TEXT[assistantState]}</span>
          <span className="text-slate-500">•</span>
          <span className="flex items-center gap-1">
            <Battery className="w-3 h-3 text-emerald-400" />
            {batteryPct}
          </span>
          <span className="text-slate-500">•</span>
          {isNativeAndroid() ? (
            <Smartphone className="w-3 h-3 text-cyan-400" title="Android APK" />
          ) : (
            <Globe className="w-3 h-3 text-slate-400" title="Browser Mode" />
          )}
        </div>

        <button
          onClick={() => setSettingsOpen(true)}
          className="w-9 h-9 rounded-xl bg-slate-900/75 border border-white/15 grid place-items-center text-slate-200 active:scale-90 transition"
          title="Settings"
        >
          <Settings className="w-4 h-4" />
        </button>
      </header>

      {/* মোড সুইচার + দ্রুত প্রজেক্ট ফোল্ডার বাটন */}
      <div className="relative z-10 flex flex-wrap items-center justify-center gap-1.5 px-3 pt-1">
        {(Object.keys(MODE_LABELS) as PersonalityMode[]).map((m) => {
          const active = mode === m;
          return (
            <button
              key={m}
              onClick={() => handleModeSwitch(m)}
              className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition ${
                active
                  ? "bg-white/10 border-white/45 text-white shadow-lg"
                  : "bg-slate-900/50 border-white/10 text-slate-400"
              }`}
            >
              {MODE_LABELS[m]}
            </button>
          );
        })}

        <button
          onClick={() => void handleQuickPickFolder()}
          className={`flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold border transition ${
            activeFolder
              ? "bg-emerald-500/20 border-emerald-400/55 text-emerald-200"
              : "bg-slate-900/60 border-white/15 text-slate-300"
          }`}
          title="প্রজেক্ট ফোল্ডার পারমিশন দিন"
        >
          <FolderOpen className="w-3 h-3" />
          <span className="max-w-[95px] truncate">
            {activeFolder || "ফোল্ডার দিন"}
          </span>
        </button>
      </div>

      {(cameraActive || (screenScanActive && !isNativeAndroid())) && (
        <div className="fixed right-3 top-24 z-30 w-24 h-32 rounded-2xl overflow-hidden border-2 border-cyan-400/70 bg-black shadow-2xl">
          <video
            ref={previewVideoRef}
            muted
            playsInline
            autoPlay
            className="w-full h-full object-cover"
          />
          <span className="absolute bottom-1 left-1.5 text-[9px] bg-black/70 px-1.5 py-0.5 rounded text-cyan-300">
            LIVE VIEW
          </span>
        </div>
      )}

      <main className="relative z-10 flex-1 flex flex-col items-center justify-center px-4 min-h-0">
        <RealisticAvatar
          assistantState={assistantState}
          mode={mode}
          audioEngine={audioEngine}
          mediaVersion={mediaVersion}
        />

        <div className="flex items-center justify-center gap-1 h-5 mt-1">
          {waveLevels.map((h, i) => (
            <div
              key={i}
              style={{ height: `${h}px` }}
              className={`w-1 rounded-full transition-all duration-75 ${
                mode === "girlfriend"
                  ? "bg-pink-400"
                  : mode === "friendly"
                  ? "bg-emerald-400"
                  : "bg-cyan-400"
              }`}
            />
          ))}
        </div>

        <div className="w-full max-w-md mt-1.5 rounded-2xl bg-slate-950/70 border border-white/10 backdrop-blur-md px-3.5 py-2 max-h-24 overflow-y-auto space-y-1">
          {userSubtitle && (
            <p className="text-[11px] text-cyan-300 leading-snug">
              তুমি: {userSubtitle}
            </p>
          )}
          {mayaSubtitle ? (
            <p className="text-xs sm:text-sm text-white leading-snug font-medium">
              মায়া: {mayaSubtitle}
            </p>
          ) : (
            <p className="text-xs text-slate-300 text-center leading-snug">
              {statusMessage}
            </p>
          )}
        </div>
      </main>

      <footer className="relative z-10 pb-5 pt-1 flex items-center justify-center gap-5">
        <button
          onClick={() => void handleToggleScreenScan()}
          className={`flex flex-col items-center justify-center w-12 h-12 rounded-2xl border transition active:scale-90 ${
            screenScanActive
              ? "bg-cyan-500/25 border-cyan-400 text-cyan-300 shadow-[0_0_16px_rgba(0,240,255,0.45)]"
              : "bg-slate-900/75 border-white/15 text-slate-300"
          }`}
          title="স্ক্রিন স্ক্যান"
        >
          <Monitor className="w-5 h-5" />
          <span className="text-[9px] mt-0.5">স্ক্রিন</span>
        </button>

        <button
          onClick={handleToggleMic}
          className={`w-16 h-16 rounded-full bg-gradient-to-br ${micBtnColor} text-slate-950 grid place-items-center active:scale-90 transition-transform`}
          aria-label="Toggle Live Voice"
        >
          {assistantState === "LISTENING" ||
          assistantState === "SPEAKING" ||
          assistantState === "CONNECTING" ? (
            <MicOff className="w-7 h-7 text-white" />
          ) : (
            <Mic className="w-7 h-7" />
          )}
        </button>

        <button
          onClick={() => void handleToggleCamera()}
          className={`flex flex-col items-center justify-center w-12 h-12 rounded-2xl border transition active:scale-90 ${
            cameraActive
              ? "bg-pink-500/25 border-pink-400 text-pink-300 shadow-[0_0_16px_rgba(255,77,148,0.45)]"
              : "bg-slate-900/75 border-white/15 text-slate-300"
          }`}
          title="ক্যামেরা ভিশন"
        >
          <Camera className="w-5 h-5" />
          <span className="text-[9px] mt-0.5">ক্যামেরা</span>
        </button>
      </footer>

      <SettingsModal
        isOpen={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onTestSpeaker={() => audioEngine.playTestTone440Hz()}
        onMediaChanged={() => setMediaVersion((v) => v + 1)}
        onFolderChanged={(name) => setActiveFolder(name)}
      />
    </div>
  );
}
