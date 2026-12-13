import React, { useEffect, useMemo, useRef, useState } from "react";
import { Mic, MicOff, Settings, Battery, Smartphone, Globe } from "lucide-react";
import type { AssistantState, PersonalityMode } from "./config/apiConfig";
import { AudioEngine } from "./audio/audioEngine";
import { GeminiLiveService } from "./services/geminiLive";
import { isNativeAndroid } from "./services/deviceBridge";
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

export default function App() {
  const [mode, setMode] = useState<PersonalityMode>("professional");
  const [assistantState, setAssistantState] = useState<AssistantState>("IDLE");
  const [statusMessage, setStatusMessage] = useState<string>(
    "মাইক বাটনে একবার চাপ দিয়ে মায়ার সাথে বাংলায় লাইভ কথা শুরু করো"
  );
  const [batteryPct, setBatteryPct] = useState<string>("--");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [mediaVersion, setMediaVersion] = useState(0);
  const [waveLevels, setWaveLevels] = useState<number[]>(Array(16).fill(4));

  const isSessionActiveRef = useRef(false);
  const modeRef = useRef(mode);
  modeRef.current = mode;

  // AudioEngine + GeminiLiveService একবার তৈরি
  const audioEngine = useMemo(
    () =>
      new AudioEngine((isPlaying) => {
        if (!isSessionActiveRef.current) return;
        setAssistantState(isPlaying ? "SPEAKING" : "LISTENING");
      }),
    []
  );

  const liveServiceRef = useRef<GeminiLiveService | null>(null);
  if (!liveServiceRef.current) {
    liveServiceRef.current = new GeminiLiveService(audioEngine, {
      onConnected: async () => {
        try {
          await audioEngine.startMicStream((base64Pcm) => {
            liveServiceRef.current?.sendPcmChunk(base64Pcm);
          });
          isSessionActiveRef.current = true;
          setAssistantState("LISTENING");
          setStatusMessage("🎙️ লাইভ সংযুক্ত! এখন বাংলায় বা যেকোনো ভাষায় কথা বলো");
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          console.error("[App] Mic start error:", err);
          liveServiceRef.current?.disconnect();
          isSessionActiveRef.current = false;
          setAssistantState("ERROR");
          setStatusMessage("⚠️ " + msg);
        }
      },
      onDisconnected: (reason) => {
        audioEngine.stopMicStream();
        isSessionActiveRef.current = false;
        setAssistantState("IDLE");
        setStatusMessage(
          reason ? `সংযোগ বিচ্ছিন্ন (${reason})` : "লাইভ কল বন্ধ করা হয়েছে"
        );
      },
      onError: (msg) => {
        audioEngine.stopMicStream();
        isSessionActiveRef.current = false;
        setAssistantState("ERROR");
        setStatusMessage("⚠️ " + msg);
      },
      onActionLog: (msg) => {
        setStatusMessage(msg);
      },
      onInterrupted: () => {
        if (isSessionActiveRef.current) {
          setAssistantState("LISTENING");
          setStatusMessage("🎙️ শুনছি... বলো");
        }
      }
    });
  }

  // ব্যাটারি ও ওয়েভফর্ম অ্যানিমেশন লুপ
  useEffect(() => {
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
      liveServiceRef.current?.disconnect();
    };
  }, [audioEngine]);

  const startLiveCall = async (targetMode: PersonalityMode = mode) => {
    if (!window.isSecureContext) {
      setAssistantState("ERROR");
      setStatusMessage(
        "⚠️ মাইক্রোফোন চালাতে HTTPS অথবা localhost প্রয়োজন (http://192.168... বা file://-এ চলবে না)।"
      );
      return;
    }

    try {
      setAssistantState("CONNECTING");
      setStatusMessage("🔄 অডিও ও Gemini Live চালু হচ্ছে...");

      // ১. প্রথম ক্লিকেই AudioContext চালু ও Resume (Android Chrome বাধ্যতামূলক)
      await audioEngine.initAndResumeOutput();

      // ২. Gemini Live সংযোগ
      await liveServiceRef.current?.connect(targetMode);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error("[App] Failed to start live call:", err);
      audioEngine.stopMicStream();
      isSessionActiveRef.current = false;
      setAssistantState("ERROR");
      setStatusMessage("⚠️ " + msg);
    }
  };

  const stopLiveCall = () => {
    isSessionActiveRef.current = false;
    audioEngine.stopMicStream();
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

      {/* উপরের হেডার */}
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

      {/* মোড সুইচার */}
      <div className="relative z-10 flex justify-center gap-2 px-3 pt-1">
        {(Object.keys(MODE_LABELS) as PersonalityMode[]).map((m) => {
          const active = mode === m;
          return (
            <button
              key={m}
              onClick={() => handleModeSwitch(m)}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition ${
                active
                  ? "bg-white/10 border-white/45 text-white shadow-lg"
                  : "bg-slate-900/50 border-white/10 text-slate-400"
              }`}
            >
              {MODE_LABELS[m]}
            </button>
          );
        })}
      </div>

      {/* মাঝখানের রিয়েলিস্টিক মায়া অবতার */}
      <main className="relative z-10 flex-1 flex flex-col items-center justify-center px-4 min-h-0">
        <RealisticAvatar
          assistantState={assistantState}
          mode={mode}
          audioEngine={audioEngine}
          mediaVersion={mediaVersion}
        />

        {/* রিয়েল-টাইম অডিও ওয়েভফর্ম */}
        <div className="flex items-center justify-center gap-1 h-7 mt-1">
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

        {/* স্ট্যাটাস / অ্যাকশন ফিডব্যাক */}
        <div className="w-full max-w-md mt-2 rounded-2xl bg-slate-950/65 border border-white/10 backdrop-blur-md px-4 py-2.5 text-center">
          <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
            {statusMessage}
          </p>
        </div>
      </main>

      {/* নিচের এক-ট্যাপ লাইভ ভয়েস বাটন */}
      <footer className="relative z-10 pb-6 pt-2 flex flex-col items-center gap-2">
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
        <span className="text-[11px] text-slate-400">
          {assistantState === "IDLE" || assistantState === "ERROR"
            ? "লাইভ কথা শুরু করতে ট্যাপ করো"
            : "কল বন্ধ করতে আবার ট্যাপ করো"}
        </span>
      </footer>

      <SettingsModal
        isOpen={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onTestSpeaker={() => audioEngine.playTestTone440Hz()}
        onMediaChanged={() => setMediaVersion((v) => v + 1)}
      />
    </div>
  );
}
