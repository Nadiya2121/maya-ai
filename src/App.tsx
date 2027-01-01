import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Camera,
  Monitor,
  Brain,
  MessageSquare,
  Sparkles,
  Settings,
  Square,
  Play,
  Mic,
  MicOff,
  FolderOpen,
  Terminal,
  CheckCircle2,
  Plus,
  Trash2,
  X,
  Send,
  Film,
  Download,
  Upload,
  Languages
} from "lucide-react";
import type { PluginListenerHandle } from "@capacitor/core";
import {
  getSavedAvatarStyle,
  saveAvatarStyle,
  type AssistantState,
  type AvatarStyle,
  type PersonalityMode
} from "./config/apiConfig";
import { AudioEngine } from "./audio/audioEngine";
import {
  GeminiLiveService,
  type ResearchResultItem
} from "./services/geminiLive";
import {
  executeDeviceTool,
  getLocalProjectFolderInfo,
  isNativeAndroid,
  pickLocalProjectFolder,
  startNativeScreenScan,
  stopNativeScreenScan,
  subscribeHudActions,
  subscribeScreenFrames,
  syncFloatingHudState,
  type UploadProgressPayload
} from "./services/deviceBridge";
import {
  addTask,
  deleteTaskById,
  getTasks,
  toggleTaskById,
  type TaskItem
} from "./services/taskService";
import {
  addMemory,
  clearMemories,
  getMemories,
  type MemoryItem
} from "./services/memoryService";
import {
  clearCustomClipsInStudio,
  deleteGeneratedVideo,
  getSavedVideos,
  listCustomClipsInStudio,
  syncVideosFromGitHub,
  triggerAndWatchDubbing,
  triggerAndWatchShortVideo,
  uploadCustomClipToStudio,
  uploadLargeVideoWithProgress,
  type CustomClipInfo,
  type DubLang,
  type GeneratedVideoItem,
  type MediaMode,
  type VideoJobUpdate
} from "./services/videoStudioService";
import { RealisticAvatar } from "./components/RealisticAvatar";
import { SettingsModal } from "./components/SettingsModal";

const MODE_INFO: Record<
  PersonalityMode,
  { label: string; desc: string; badge: string }
> = {
  professional: {
    label: "💼 প্রফেশনাল (JARVIS)",
    desc: "বুদ্ধিমান, দ্রুত, ভদ্র ও কোডিং পার্টনার",
    badge: "PRO"
  },
  girlfriend: {
    label: "💖 প্রেমিকা (Romantic)",
    desc: "মিষ্টি, আদুরে, কেয়ারিং ও হাসিখুশি",
    badge: "LOVE"
  },
  friendly: {
    label: "😊 সাধারণ বন্ধু",
    desc: "মজার, সহজ ও কাছের বন্ধুর মতো আড্ডা",
    badge: "FRIEND"
  }
};

const MEDIA_MODE_LABELS: Array<{ id: MediaMode; label: string }> = [
  { id: "auto", label: "অটো" },
  { id: "cartoon", label: "🎨 ২ডি কার্টুন" },
  { id: "photo", label: "📷 ছবি" },
  { id: "video", label: "🎥 ভিডিও" },
  { id: "movie", label: "🍿 মুভি" },
  { id: "custom", label: "🎬 কাস্টম" }
];

const DUB_LANGS: Array<{ id: DubLang; label: string }> = [
  { id: "bn", label: "বাংলা" },
  { id: "hi", label: "হিন্দি" },
  { id: "en", label: "English" }
];

type DrawerType =
  | "memory"
  | "chat"
  | "soul"
  | "log"
  | "tasks"
  | "research"
  | null;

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

function formatMb(bytes: number): string {
  if (!bytes || bytes <= 0) return "0 MB";
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatElapsed(sec?: number): string {
  if (!sec || sec <= 0) return "00:00";
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export default function App() {
  const [mode, setMode] = useState<PersonalityMode>("professional");
  const [avatarStyle, setAvatarStyle] = useState<AvatarStyle>(
    getSavedAvatarStyle()
  );
  const [assistantState, setAssistantState] = useState<AssistantState>("IDLE");
  const [isMuted, setIsMuted] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string>(
    "START AI চাপলে মায়ার সাথে লাইভ কথা শুরু হবে"
  );
  const [userSubtitle, setUserSubtitle] = useState<string>("");
  const [mayaSubtitle, setMayaSubtitle] = useState<string>("");
  const [activeFolder, setActiveFolder] = useState<string>("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [mediaVersion, setMediaVersion] = useState(0);

  const [cameraActive, setCameraActive] = useState(false);
  const [screenScanActive, setScreenScanActive] = useState(false);

  const [activeDrawer, setActiveDrawer] = useState<DrawerType>(null);
  const [studioTab, setStudioTab] = useState<"create" | "dub">("create");
  const [tasks, setTasks] = useState<TaskItem[]>(() => getTasks());
  const [newTaskText, setNewTaskText] = useState("");
  const [memories, setMemories] = useState<MemoryItem[]>(() => getMemories());
  const [newMemoryText, setNewMemoryText] = useState("");
  const [chatInput, setChatInput] = useState("");
  const [logs, setLogs] = useState<string[]>([]);
  const [researchItems, setResearchItems] = useState<ResearchResultItem[]>([]);

  const [videos, setVideos] = useState<GeneratedVideoItem[]>(() =>
    getSavedVideos()
  );
  const [syncingVideos, setSyncingVideos] = useState(false);
  const [videoJob, setVideoJob] = useState<VideoJobUpdate | null>(null);
  const [manualVideoTopic, setManualVideoTopic] = useState("");
  const [selectedMediaMode, setSelectedMediaMode] =
    useState<MediaMode>("cartoon");
  const [customClips, setCustomClips] = useState<CustomClipInfo[]>([]);
  const [clipMsg, setClipMsg] = useState<string>("");
  const [deletingVideoId, setDeletingVideoId] = useState<string | null>(null);

  // ডাবিং স্টেট
  const [dubDriveUrl, setDubDriveUrl] = useState("");
  const [dubLang, setDubLang] = useState<DubLang>("bn");
  const [dubSubtitles, setDubSubtitles] = useState(true);
  const [dubKeepBg, setDubKeepBg] = useState(true);
  const [isUploadingLarge, setIsUploadingLarge] = useState(false);
  const [uploadProgress, setUploadProgress] =
    useState<UploadProgressPayload | null>(null);
  const [dubUploadErr, setDubUploadErr] = useState("");

  const isSessionActiveRef = useRef(false);
  const isMutedRef = useRef(false);
  const turnFinishedRef = useRef(false);
  const mayaTurnDoneRef = useRef(false);

  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const visionStreamRef = useRef<MediaStream | null>(null);
  const visionTimerRef = useRef<number | null>(null);
  const screenListenerRef = useRef<PluginListenerHandle | null>(null);

  const pushLog = (line: string) => {
    const t = new Date().toLocaleTimeString("en-US", {
      hour12: false,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit"
    });
    setLogs((prev) => [`[${t}] ${line}`, ...prev].slice(0, 40));
  };

  const handleVideoJobUpdate = (u: VideoJobUpdate) => {
    setVideoJob(u);
    setStatusMessage(u.message);
    if (u.status !== "building" || (u.progressPct && u.progressPct % 20 === 0)) {
      pushLog(u.message);
    }
    if (u.status === "ready") {
      setVideos(getSavedVideos());
      setActiveDrawer("research");
    }
  };

  const audioEngine = useMemo(
    () =>
      new AudioEngine((isPlaying) => {
        if (!isSessionActiveRef.current) return;
        const nextSt: AssistantState = isPlaying ? "SPEAKING" : "LISTENING";
        setAssistantState(nextSt);
        void syncFloatingHudState(
          isMutedRef.current ? "MUTED" : nextSt,
          isMutedRef.current
        );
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
            if (!isMutedRef.current) {
              liveServiceRef.current?.sendPcmChunk(base64Pcm);
            }
          });
          isSessionActiveRef.current = true;
          isMutedRef.current = false;
          setIsMuted(false);
          turnFinishedRef.current = false;
          mayaTurnDoneRef.current = false;
          setAssistantState("LISTENING");
          setStatusMessage("লাইভ সংযুক্ত! এখন কথা বলো...");
          pushLog("Gemini Live Connected");
          void syncFloatingHudState("LISTENING", false);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          liveServiceRef.current?.disconnect();
          isSessionActiveRef.current = false;
          setAssistantState("ERROR");
          setStatusMessage("⚠️ " + msg);
          pushLog("Mic error: " + msg);
          void syncFloatingHudState("ERROR", false);
        }
      },
      onDisconnected: (reason) => {
        audioEngine.stopMicStream();
        stopAllVision();
        isSessionActiveRef.current = false;
        isMutedRef.current = false;
        setIsMuted(false);
        setAssistantState("IDLE");
        setStatusMessage(
          reason ? `সংযোগ বিচ্ছিন্ন (${reason})` : "কল বন্ধ করা হয়েছে"
        );
        pushLog("Session closed" + (reason ? `: ${reason}` : ""));
        void syncFloatingHudState("IDLE", false);
      },
      onError: (msg) => {
        audioEngine.stopMicStream();
        stopAllVision();
        isSessionActiveRef.current = false;
        setAssistantState("ERROR");
        setStatusMessage("⚠️ " + msg);
        pushLog("Error: " + msg);
        void syncFloatingHudState("ERROR", false);
      },
      onActionLog: (msg) => {
        setStatusMessage(msg);
        pushLog(msg);
      },
      onInterrupted: () => {
        if (isSessionActiveRef.current) {
          mayaTurnDoneRef.current = true;
          setAssistantState("LISTENING");
          void syncFloatingHudState(
            isMutedRef.current ? "MUTED" : "LISTENING",
            isMutedRef.current
          );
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
      },
      onTasksChanged: () => {
        setTasks(getTasks());
      },
      onResearchResult: (item) => {
        setResearchItems((prev) => [item, ...prev].slice(0, 12));
      },
      onVideoUpdate: (u) => {
        handleVideoJobUpdate(u);
      }
    });
  }

  useEffect(() => {
    void getLocalProjectFolderInfo().then((info) => {
      if (info.hasFolder && info.folderName) {
        setActiveFolder(info.folderName);
      }
    });
    void syncVideosFromGitHub().then(setVideos);

    let hudHandle: PluginListenerHandle | null = null;
    void subscribeHudActions((action) => {
      if (action === "terminate") {
        stopLiveCall();
      } else if (action === "mute_toggle") {
        toggleMute();
      }
    }).then((h) => {
      hudHandle = h;
    });

    return () => {
      if (hudHandle) void hudHandle.remove();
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
      setStatusMessage("🔄 মায়া সংযুক্ত হচ্ছে...");
      pushLog("Connecting Gemini Live...");
      void syncFloatingHudState("CONNECTING", false);
      await audioEngine.initAndResumeOutput();
      await liveServiceRef.current?.connect(targetMode);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      audioEngine.stopMicStream();
      isSessionActiveRef.current = false;
      setAssistantState("ERROR");
      setStatusMessage("⚠️ " + msg);
      pushLog("Connect failed: " + msg);
      void syncFloatingHudState("ERROR", false);
    }
  };

  const stopLiveCall = () => {
    isSessionActiveRef.current = false;
    isMutedRef.current = false;
    setIsMuted(false);
    audioEngine.stopMicStream();
    stopAllVision();
    liveServiceRef.current?.disconnect();
    setAssistantState("IDLE");
    setStatusMessage("কল বন্ধ হয়েছে — START AI চাপুন");
    void syncFloatingHudState("IDLE", false);
  };

  const toggleMute = () => {
    if (!isSessionActiveRef.current) return;
    const next = !isMutedRef.current;
    isMutedRef.current = next;
    setIsMuted(next);
    setStatusMessage(next ? "🔇 মাইক মিউট করা হয়েছে" : "🎙️ মাইক আনমিউট হয়েছে");
    void syncFloatingHudState(next ? "MUTED" : assistantState, next);
  };

  const isLive =
    assistantState === "LISTENING" ||
    assistantState === "SPEAKING" ||
    assistantState === "CONNECTING";

  const handleToggleMainAI = () => {
    if (isLive) stopLiveCall();
    else void startLiveCall(mode);
  };

  const handleQuickPickFolder = async () => {
    const res = await pickLocalProjectFolder();
    if (res.success && res.folderName) {
      setActiveFolder(res.folderName);
      setStatusMessage(`📁 ফোল্ডার যুক্ত: ${res.folderName}`);
      pushLog(`Folder selected: ${res.folderName}`);
    } else if (res.error) {
      setStatusMessage("⚠️ " + res.error);
    }
  };

  const handleToggleCamera = async () => {
    if (cameraActive) {
      stopAllVision();
      setStatusMessage("📷 ক্যামেরা বন্ধ হয়েছে");
      return;
    }
    if (!isSessionActiveRef.current) {
      setStatusMessage("⚠️ আগে START AI চাপুন, তারপর ক্যামেরা অন করুন।");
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
      setStatusMessage("📷 লাইভ ক্যামেরা চালু!");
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
      setStatusMessage(
        "⚠️ ক্যামেরা এরর: " + (err instanceof Error ? err.message : String(err))
      );
    }
  };

  const handleToggleScreenScan = async () => {
    if (screenScanActive) {
      stopAllVision();
      setStatusMessage("🖥️ স্ক্রিন শেয়ার বন্ধ হয়েছে");
      return;
    }
    if (!isSessionActiveRef.current) {
      setStatusMessage("⚠️ আগে START AI চাপুন, তারপর স্ক্রিন শেয়ার অন করুন।");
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
        setStatusMessage("🖥️ স্ক্রিন শেয়ার চালু! অন্য অ্যাপে গিয়েও দেখাতে পারো");
      } else {
        if (screenListenerRef.current) {
          void screenListenerRef.current.remove();
          screenListenerRef.current = null;
        }
        setStatusMessage("⚠️ " + (res.error || "স্ক্রিন শেয়ার বাতিল হয়েছে"));
      }
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true
      });
      visionStreamRef.current = stream;
      setScreenScanActive(true);
      setStatusMessage("🖥️ ব্রাউজার স্ক্রিন শেয়ার চালু!");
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
      setStatusMessage(
        "⚠️ স্ক্রিন শেয়ার এরর: " +
          (err instanceof Error ? err.message : String(err))
      );
    }
  };

  const handleModeSwitch = (newMode: PersonalityMode) => {
    setMode(newMode);
    setActiveDrawer(null);
    if (isSessionActiveRef.current) {
      stopLiveCall();
      setTimeout(() => void startLiveCall(newMode), 250);
    }
  };

  const handleSendChatText = () => {
    const txt = chatInput.trim();
    if (!txt) return;
    if (!isSessionActiveRef.current) {
      setStatusMessage("⚠️ মেসেজ পাঠাতে আগে START AI চালু করো।");
      return;
    }
    setUserSubtitle(txt);
    liveServiceRef.current?.sendTextMessage(txt);
    setChatInput("");
    setActiveDrawer(null);
  };

  const handleSyncVideos = async () => {
    setSyncingVideos(true);
    const updated = await syncVideosFromGitHub();
    setVideos(updated);
    setSyncingVideos(false);
  };

  const openVideoDrawer = () => {
    setVideos(getSavedVideos());
    setClipMsg("");
    setDubUploadErr("");
    setActiveDrawer("research");
    void handleSyncVideos();
    void listCustomClipsInStudio().then(setCustomClips);
  };

  const handleManualCreateVideo = async () => {
    const t = manualVideoTopic.trim();
    if (!t) return;
    setManualVideoTopic("");
    await triggerAndWatchShortVideo(t, selectedMediaMode, handleVideoJobUpdate);
  };

  const handleDubFromDriveLink = async () => {
    const url = dubDriveUrl.trim();
    if (!url) return;
    setDubUploadErr("");
    const res = await triggerAndWatchDubbing(
      {
        videoUrl: url,
        targetLang: dubLang,
        addSubtitles: dubSubtitles,
        keepBgAudio: dubKeepBg,
        title: `ডাবিং (${dubLang.toUpperCase()})`
      },
      handleVideoJobUpdate
    );
    if (!res.success && res.error) {
      setDubUploadErr("⚠️ " + res.error);
    } else {
      setDubDriveUrl("");
    }
  };

  const handlePickAndDubLargeVideo = async () => {
    setDubUploadErr("");
    setIsUploadingLarge(true);
    setUploadProgress({
      percent: 0,
      loadedBytes: 0,
      totalBytes: 0,
      fileName: "Preparing..."
    });

    const up = await uploadLargeVideoWithProgress((p) => {
      setUploadProgress(p);
    });
    setIsUploadingLarge(false);

    if (!up.success || !up.assetId) {
      setDubUploadErr("⚠️ " + (up.error || "আপলোড সম্পন্ন হয়নি।"));
      return;
    }

    setUploadProgress(null);
    await triggerAndWatchDubbing(
      {
        assetId: up.assetId,
        targetLang: dubLang,
        addSubtitles: dubSubtitles,
        keepBgAudio: dubKeepBg,
        title: `${up.fileName || "Video"} (${dubLang.toUpperCase()})`
      },
      handleVideoJobUpdate
    );
  };

  const handleOpenExternalUrl = (url: string) => {
    if (isNativeAndroid()) {
      void executeDeviceTool("openUrl", { url });
    } else {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  };

  const handleDeleteVideo = async (videoId: string) => {
    setDeletingVideoId(videoId);
    const res = await deleteGeneratedVideo(videoId);
    setVideos(res.videos);
    setDeletingVideoId(null);
    setStatusMessage(
      res.githubDeleted
        ? "🗑️ ভিডিও অ্যাপ ও GitHub থেকে ডিলিট হয়েছে!"
        : "🗑️ ভিডিও তালিকা থেকে ডিলিট হয়েছে!"
    );
  };

  const handleUploadCustomClip = async (file: File | undefined) => {
    if (!file) return;
    setClipMsg("⏳ ক্লিপ আপলোড হচ্ছে...");
    const res = await uploadCustomClipToStudio(file);
    setClipMsg(res.success ? res.message || "✅ আপলোড হয়েছে!" : `⚠️ ${res.error}`);
    setCustomClips(await listCustomClipsInStudio());
  };

  const handleClearCustomClips = async () => {
    setClipMsg("⏳ ক্লিপ মুছে ফেলা হচ্ছে...");
    const res = await clearCustomClipsInStudio();
    setClipMsg(res.message);
    setCustomClips(await listCustomClipsInStudio());
  };

  const openTasksCount = tasks.filter((t) => !t.done).length;
  const latestResearch = researchItems[0];
  const latestVideo = videos[0];
  const isJobRunning =
    videoJob?.status === "starting" || videoJob?.status === "building";

  return (
    <div className="relative h-[100dvh] w-full flex flex-col justify-between overflow-hidden bg-[#030a0c] text-slate-100">
      <div className="cyber-grid fixed inset-0 pointer-events-none" />

      <header className="relative z-10 flex items-center justify-between px-3 pt-2.5 pb-1.5 border-b border-emerald-500/20 bg-[#041014]/90 backdrop-blur-md">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`w-2.5 h-2.5 rounded-full shrink-0 ${
              isLive
                ? "bg-emerald-400 shadow-[0_0_10px_#10b981] animate-pulse"
                : "bg-slate-500"
            }`}
          />
          <h1 className="font-orbitron font-bold tracking-widest text-xs sm:text-sm text-emerald-300">
            MAYA AI
          </h1>
          <button
            onClick={() => void handleQuickPickFolder()}
            className="flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-400/35 px-2 py-0.5 text-[10px] text-emerald-200 truncate max-w-[105px]"
            title="প্রজেক্ট ফোল্ডার বাছাই"
          >
            <FolderOpen className="w-3 h-3 shrink-0" />
            <span className="truncate">{activeFolder || "Folder"}</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <span
            className={`flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold border ${
              isLive
                ? "bg-emerald-500/15 border-emerald-400/50 text-emerald-300"
                : "bg-slate-900 border-slate-700 text-slate-400"
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                isLive ? "bg-emerald-400 animate-ping" : "bg-slate-500"
              }`}
            />
            {isLive ? "LIVE" : "IDLE"}
          </span>

          <button
            onClick={() => setActiveDrawer("log")}
            className="flex items-center gap-1 rounded-full bg-[#071b20] border border-emerald-500/35 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-300"
          >
            <Terminal className="w-3 h-3" />
            LOG
          </button>
        </div>
      </header>

      <div className="relative z-10 grid grid-cols-2 gap-2 px-3 pt-2">
        <button
          onClick={() => void handleToggleCamera()}
          className={`flex items-center justify-center gap-2 py-2 rounded-lg border text-[11px] font-orbitron tracking-wider transition active:scale-95 ${
            cameraActive
              ? "bg-cyan-500/20 border-cyan-400 text-cyan-200 shadow-[0_0_15px_rgba(0,240,255,0.3)]"
              : "cyber-panel border-emerald-500/35 text-emerald-200"
          }`}
        >
          <Camera className="w-3.5 h-3.5 text-cyan-400" />
          <span>{cameraActive ? "CAMERA ON" : "LIVE CAMERA"}</span>
        </button>

        <button
          onClick={() => void handleToggleScreenScan()}
          className={`flex items-center justify-center gap-2 py-2 rounded-lg border text-[11px] font-orbitron tracking-wider transition active:scale-95 ${
            screenScanActive
              ? "bg-emerald-500/20 border-emerald-400 text-emerald-200 shadow-[0_0_15px_rgba(16,185,129,0.3)]"
              : "cyber-panel border-emerald-500/35 text-emerald-200"
          }`}
        >
          <Monitor className="w-3.5 h-3.5 text-emerald-400" />
          <span>{screenScanActive ? "SHARING" : "SHARE SCREEN"}</span>
        </button>
      </div>

      <section className="relative z-10 px-3 pt-2">
        <div className="cyber-panel rounded-xl border border-emerald-500/35 px-3 py-2">
          <div className="flex items-center justify-between text-[9px] font-orbitron tracking-widest text-emerald-400/80 mb-1">
            <span>TRANSCRIPT</span>
            <span className="truncate max-w-[68%] text-right text-amber-300/90 font-sans">
              {statusMessage}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2.5 border-t border-emerald-500/15 pt-1.5 min-h-[46px] max-h-[62px] overflow-y-auto">
            <div className="border-r border-emerald-500/20 pr-2">
              <div className="text-[9px] font-orbitron text-emerald-400 mb-0.5">
                MAYA
              </div>
              <p className="text-[11px] text-slate-100 leading-snug">
                {mayaSubtitle || "প্রস্তুত, বলো কী সাহায্য করতে পারি?"}
              </p>
            </div>
            <div className="pl-1">
              <div className="text-[9px] font-orbitron text-cyan-400 mb-0.5 text-right">
                YOU
              </div>
              <p className="text-[11px] text-cyan-200 leading-snug text-right">
                {userSubtitle || "..."}
              </p>
            </div>
          </div>
        </div>
      </section>

      {(cameraActive || (screenScanActive && !isNativeAndroid())) && (
        <div className="fixed right-3 top-36 z-30 w-20 h-28 rounded-xl overflow-hidden border border-cyan-400 bg-black shadow-2xl">
          <video
            ref={previewVideoRef}
            muted
            playsInline
            autoPlay
            className="w-full h-full object-cover"
          />
        </div>
      )}

      <main className="relative z-10 flex-1 flex items-center justify-between px-3 gap-2 min-h-0">
        <div className="flex flex-col gap-2 w-[92px] shrink-0">
          <button
            onClick={() => {
              setMemories(getMemories());
              setActiveDrawer("memory");
            }}
            className="cyber-panel flex items-center gap-1.5 px-2.5 py-2 rounded-lg border border-amber-500/50 text-[10px] font-orbitron text-amber-300 active:scale-95 transition"
          >
            <Brain className="w-3.5 h-3.5 shrink-0" />
            <span>MEMORY</span>
          </button>

          <button
            onClick={() => setActiveDrawer("chat")}
            className="cyber-panel flex items-center gap-1.5 px-2.5 py-2 rounded-lg border border-cyan-500/50 text-[10px] font-orbitron text-cyan-300 active:scale-95 transition"
          >
            <MessageSquare className="w-3.5 h-3.5 shrink-0" />
            <span>CHAT</span>
          </button>

          <button
            onClick={() => setActiveDrawer("soul")}
            className="cyber-panel flex items-center gap-1.5 px-2.5 py-2 rounded-lg border border-pink-500/50 text-[10px] font-orbitron text-pink-300 active:scale-95 transition"
          >
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span>SOUL</span>
          </button>

          <button
            onClick={() => setSettingsOpen(true)}
            className="cyber-panel flex items-center gap-1.5 px-2.5 py-2 rounded-lg border border-emerald-500/50 text-[10px] font-orbitron text-emerald-300 active:scale-95 transition"
          >
            <Settings className="w-3.5 h-3.5 shrink-0" />
            <span>SETTING</span>
          </button>
        </div>

        <div className="flex-1 flex flex-col items-center justify-center min-w-0">
          <RealisticAvatar
            assistantState={assistantState}
            mode={mode}
            avatarStyle={avatarStyle}
            onChangeAvatarStyle={(s) => {
              setAvatarStyle(s);
              saveAvatarStyle(s);
            }}
            audioEngine={audioEngine}
            mediaVersion={mediaVersion}
          />

          <div className="flex items-center gap-2 mt-1">
            <button
              onClick={handleToggleMainAI}
              className={`flex items-center gap-1.5 px-4 py-1.5 rounded-lg border font-orbitron text-[11px] font-bold tracking-wider transition active:scale-95 ${
                isLive
                  ? "bg-rose-950/75 border-rose-500/75 text-rose-300 shadow-[0_0_16px_rgba(244,63,94,0.35)]"
                  : "bg-emerald-950/80 border-emerald-400/75 text-emerald-300 shadow-[0_0_16px_rgba(16,185,129,0.35)]"
              }`}
            >
              {isLive ? (
                <>
                  <Square className="w-3 h-3 fill-rose-400" />
                  <span>STOP AI</span>
                </>
              ) : (
                <>
                  <Play className="w-3 h-3 fill-emerald-400" />
                  <span>START AI</span>
                </>
              )}
            </button>

            {isLive && (
              <button
                onClick={toggleMute}
                className={`p-1.5 rounded-lg border transition active:scale-95 ${
                  isMuted
                    ? "bg-amber-500/20 border-amber-400 text-amber-300"
                    : "bg-[#06181e] border-cyan-500/45 text-cyan-300"
                }`}
                title={isMuted ? "Unmute" : "Mute"}
              >
                {isMuted ? (
                  <MicOff className="w-4 h-4" />
                ) : (
                  <Mic className="w-4 h-4" />
                )}
              </button>
            )}
          </div>
        </div>
      </main>

      <footer className="relative z-10 grid grid-cols-2 gap-2 px-3 pb-3 pt-1">
        <button
          onClick={() => {
            setTasks(getTasks());
            setActiveDrawer("tasks");
          }}
          className="cyber-panel text-left rounded-xl border border-amber-500/35 px-3 py-2 active:scale-[0.98] transition"
        >
          <div className="flex items-center justify-between text-[9px] font-orbitron text-amber-300 mb-0.5">
            <span>TODAY TASKS</span>
            <span className="bg-amber-500/20 px-1.5 rounded text-amber-200">
              {openTasksCount}
            </span>
          </div>
          <p className="text-[11px] text-slate-300 truncate">
            {tasks.find((t) => !t.done)?.title || "সব কাজ শেষ / নতুন যোগ করো"}
          </p>
        </button>

        <button
          onClick={openVideoDrawer}
          className="cyber-panel text-left rounded-xl border border-cyan-500/35 px-3 py-2 active:scale-[0.98] transition"
        >
          <div className="flex items-center justify-between text-[9px] font-orbitron text-cyan-300 mb-0.5">
            <span>VIDEO &amp; DUB</span>
            <Film className="w-3 h-3" />
          </div>
          <p className="text-[11px] text-slate-300 truncate">
            {isJobRunning
              ? `⏳ তৈরি হচ্ছে ${videoJob?.progressPct ?? 0}%`
              : latestVideo?.topic ||
                latestResearch?.title ||
                "২ডি কার্টুন / ডাবিং"}
          </p>
        </button>
      </footer>

      {activeDrawer && (
        <div className="fixed inset-0 z-40 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-3">
          <div className="w-full max-w-md max-h-[88dvh] flex flex-col rounded-2xl bg-[#051216] border border-emerald-500/40 p-4 shadow-2xl">
            <div className="flex items-center justify-between pb-2 mb-3 border-b border-emerald-500/20">
              <span className="font-orbitron text-xs font-bold tracking-wider text-emerald-300 uppercase">
                {activeDrawer === "memory" && "🧠 MAYA MEMORY"}
                {activeDrawer === "chat" && "💬 TEXT COMMAND / CHAT"}
                {activeDrawer === "soul" && "✨ PERSONALITY SOUL"}
                {activeDrawer === "log" && "📟 SYSTEM LOGS"}
                {activeDrawer === "tasks" && "✅ TODAY TASKS"}
                {activeDrawer === "research" && "🎬 VIDEO & DUB STUDIO"}
              </span>
              <button
                onClick={() => setActiveDrawer(null)}
                className="p-1 rounded-lg bg-slate-900 border border-slate-700 text-slate-300"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2.5 text-xs">
              {activeDrawer === "soul" && (
                <div className="space-y-2">
                  {(Object.keys(MODE_INFO) as PersonalityMode[]).map((m) => (
                    <button
                      key={m}
                      onClick={() => handleModeSwitch(m)}
                      className={`w-full text-left p-3 rounded-xl border transition ${
                        mode === m
                          ? "bg-emerald-500/15 border-emerald-400 text-white"
                          : "bg-slate-950/70 border-slate-800 text-slate-300"
                      }`}
                    >
                      <div className="flex items-center justify-between font-semibold">
                        <span>{MODE_INFO[m].label}</span>
                        <span className="text-[10px] font-orbitron text-cyan-300">
                          {MODE_INFO[m].badge}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        {MODE_INFO[m].desc}
                      </p>
                    </button>
                  ))}
                </div>
              )}

              {activeDrawer === "chat" && (
                <div className="space-y-3">
                  <p className="text-[11px] text-slate-400">
                    কথা বলার পাশাপাশি লিখেও মায়াকে কোড, ভিডিও বা কাজের নির্দেশ দিতে পারো:
                  </p>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={chatInput}
                      onChange={(e) => setChatInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") handleSendChatText();
                      }}
                      placeholder="এখানে লিখুন..."
                      className="flex-1 rounded-xl bg-slate-950 border border-cyan-500/40 px-3 py-2 text-slate-100 outline-none"
                    />
                    <button
                      onClick={handleSendChatText}
                      className="px-3 rounded-xl bg-cyan-500 text-slate-950 font-bold"
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              )}

              {activeDrawer === "memory" && (
                <div className="space-y-2">
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newMemoryText}
                      onChange={(e) => setNewMemoryText(e.target.value)}
                      placeholder="নতুন তথ্য মনে রাখতে বলুন..."
                      className="flex-1 rounded-lg bg-slate-950 border border-amber-500/35 px-3 py-2 outline-none"
                    />
                    <button
                      onClick={() => {
                        if (!newMemoryText.trim()) return;
                        const res = addMemory(newMemoryText);
                        setMemories(res.memories);
                        setNewMemoryText("");
                      }}
                      className="px-3 rounded-lg bg-amber-500 text-slate-950 font-bold"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                  {memories.length === 0 ? (
                    <p className="text-slate-400 py-3 text-center">
                      এখনো কোনো মেমোরি সেভ নেই।
                    </p>
                  ) : (
                    memories.map((m) => (
                      <div
                        key={m.id}
                        className="rounded-lg bg-slate-950/80 border border-slate-800 px-3 py-2 text-slate-200"
                      >
                        • {m.fact}
                      </div>
                    ))
                  )}
                  {memories.length > 0 && (
                    <button
                      onClick={() => {
                        clearMemories();
                        setMemories([]);
                      }}
                      className="flex items-center gap-1 text-rose-400 pt-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> সব মেমোরি মুছুন
                    </button>
                  )}
                </div>
              )}

              {activeDrawer === "tasks" && (
                <div className="space-y-2">
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={newTaskText}
                      onChange={(e) => setNewTaskText(e.target.value)}
                      placeholder="নতুন কাজ যোগ করুন..."
                      className="flex-1 rounded-lg bg-slate-950 border border-amber-500/35 px-3 py-2 outline-none"
                    />
                    <button
                      onClick={() => {
                        if (!newTaskText.trim()) return;
                        const res = addTask(newTaskText);
                        setTasks(res.tasks);
                        setNewTaskText("");
                      }}
                      className="px-3 rounded-lg bg-amber-500 text-slate-950 font-bold"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                  </div>
                  {tasks.length === 0 ? (
                    <p className="text-slate-400 py-3 text-center">
                      আজকের কোনো টাস্ক নেই।
                    </p>
                  ) : (
                    tasks.map((t) => (
                      <div
                        key={t.id}
                        className="flex items-center justify-between rounded-lg bg-slate-950/80 border border-slate-800 px-3 py-2"
                      >
                        <button
                          onClick={() => setTasks(toggleTaskById(t.id))}
                          className={`flex items-center gap-2 text-left flex-1 ${
                            t.done
                              ? "line-through text-slate-500"
                              : "text-slate-100"
                          }`}
                        >
                          <CheckCircle2
                            className={`w-4 h-4 shrink-0 ${
                              t.done ? "text-emerald-400" : "text-slate-600"
                            }`}
                          />
                          <span>{t.title}</span>
                        </button>
                        <button
                          onClick={() => setTasks(deleteTaskById(t.id))}
                          className="text-rose-400 pl-2"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              )}

              {activeDrawer === "research" && (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-950 p-1 border border-slate-800">
                    <button
                      onClick={() => setStudioTab("create")}
                      className={`flex items-center justify-center gap-1.5 py-2 rounded-lg font-semibold transition ${
                        studioTab === "create"
                          ? "bg-cyan-500/20 border border-cyan-400/60 text-cyan-200"
                          : "text-slate-400"
                      }`}
                    >
                      <Film className="w-3.5 h-3.5" />
                      <span>নতুন ভিডিও / কার্টুন</span>
                    </button>
                    <button
                      onClick={() => setStudioTab("dub")}
                      className={`flex items-center justify-center gap-1.5 py-2 rounded-lg font-semibold transition ${
                        studioTab === "dub"
                          ? "bg-pink-500/20 border border-pink-400/60 text-pink-200"
                          : "text-slate-400"
                      }`}
                    >
                      <Languages className="w-3.5 h-3.5" />
                      <span>ভিডিও ডাবিং</span>
                    </button>
                  </div>

                  {/* লাইভ স্টুডিও প্রিভিউ উইন্ডো */}
                  {videoJob && videoJob.status !== "ready" && (
                    <div className="rounded-xl bg-[#04131a] border border-cyan-400/50 p-3 space-y-2 shadow-[0_0_20px_rgba(34,211,238,0.15)]">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              videoJob.status === "error"
                                ? "bg-rose-400"
                                : "bg-emerald-400 animate-ping"
                            }`}
                          />
                          <span className="font-orbitron text-[10px] font-bold text-cyan-300 tracking-wider">
                            LIVE STUDIO
                          </span>
                          <span className="text-[11px] text-slate-200 truncate">
                            • {videoJob.topic}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0 text-[10px]">
                          <span className="font-mono text-amber-300">
                            {formatElapsed(videoJob.elapsedSec)}
                          </span>
                          {videoJob.runUrl && (
                            <button
                              onClick={() =>
                                handleOpenExternalUrl(videoJob.runUrl!)
                              }
                              className="text-cyan-300 underline"
                            >
                              Logs ↗
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="relative rounded-lg bg-slate-950 border border-slate-800 overflow-hidden min-h-[150px] flex flex-col items-center justify-center">
                        {videoJob.previewImage ? (
                          <div className="w-full flex flex-col items-center bg-black">
                            <img
                              src={videoJob.previewImage}
                              alt="Live scene preview"
                              className="max-h-60 w-auto object-contain"
                            />
                            {videoJob.previewDialogue && (
                              <div className="w-full bg-black/85 border-t border-cyan-500/30 px-2.5 py-1.5 text-[11px] text-amber-200 text-center">
                                “{videoJob.previewDialogue}”
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="p-4 text-center space-y-1.5">
                            <div className="text-xl animate-pulse">
                              {videoJob.status === "error" ? "⚠️" : "🎬"}
                            </div>
                            <div className="text-[11px] text-slate-300">
                              {videoJob.stageLabel || videoJob.message}
                            </div>
                            {videoJob.previewDialogue && (
                              <div className="text-[10px] text-amber-200/90 italic">
                                “{videoJob.previewDialogue}”
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="space-y-1">
                        <div className="flex justify-between text-[11px]">
                          <span className="text-emerald-300 truncate max-w-[82%]">
                            {videoJob.stageLabel || videoJob.message}
                          </span>
                          <span className="font-bold text-cyan-300">
                            {videoJob.progressPct ?? 0}%
                          </span>
                        </div>
                        <div className="w-full h-2 rounded-full bg-slate-900 overflow-hidden border border-slate-700">
                          <div
                            className={`h-full transition-all duration-500 ${
                              videoJob.status === "error"
                                ? "bg-rose-500"
                                : "bg-gradient-to-r from-cyan-400 via-emerald-400 to-pink-500"
                            }`}
                            style={{ width: `${videoJob.progressPct ?? 5}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  {studioTab === "create" && (
                    <>
                      <div className="rounded-xl bg-slate-950/90 border border-cyan-500/40 p-3 space-y-2">
                        <div className="text-cyan-300 font-semibold">
                          🎬 নতুন ২ডি কার্টুন বা বাংলা ভিডিও বানান
                        </div>

                        <div className="flex flex-wrap gap-1">
                          {MEDIA_MODE_LABELS.map((mm) => (
                            <button
                              key={mm.id}
                              onClick={() => setSelectedMediaMode(mm.id)}
                              className={`px-2 py-1 rounded-full text-[10px] font-semibold border transition ${
                                selectedMediaMode === mm.id
                                  ? "bg-cyan-500/25 border-cyan-400 text-cyan-200"
                                  : "bg-slate-900 border-slate-700 text-slate-400"
                              }`}
                            >
                              {mm.label}
                            </button>
                          ))}
                        </div>

                        <textarea
                          rows={3}
                          value={manualVideoTopic}
                          onChange={(e) => setManualVideoTopic(e.target.value)}
                          placeholder={
                            selectedMediaMode === "cartoon"
                              ? "গল্পের আইডিয়া লিখুন (অথবা পার্ট ১ / পার্ট ২ লিখুন), কিংবা ChatGPT থেকে পুরো ডায়লগ স্ক্রিপ্ট পেস্ট করুন..."
                              : "টপিক, গল্প বা মুভির নাম লিখুন (অথবা পুরো স্ক্রিপ্ট পেস্ট করুন)..."
                          }
                          className="w-full rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-2 outline-none resize-y text-slate-100 leading-relaxed"
                        />
                        <button
                          onClick={() => void handleManualCreateVideo()}
                          disabled={!manualVideoTopic.trim()}
                          className="w-full py-2 rounded-lg bg-gradient-to-r from-cyan-500 to-emerald-400 text-slate-950 font-bold disabled:opacity-50 active:scale-[0.99] transition"
                        >
                          {selectedMediaMode === "cartoon"
                            ? "🎨 ২ডি কার্টুন বানান"
                            : "🎬 ভিডিও বানান"}
                        </button>
                      </div>

                      <div className="rounded-xl bg-slate-950/90 border border-purple-500/35 p-3 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-purple-300 font-semibold">
                            🎞️ কাস্টম ক্লিপ ({customClips.length}টি)
                          </span>
                          {customClips.length > 0 && (
                            <button
                              onClick={() => void handleClearCustomClips()}
                              className="text-[11px] text-rose-300 hover:underline"
                            >
                              🧹 সব মুছুন
                            </button>
                          )}
                        </div>
                        <label className="flex items-center justify-center gap-2 rounded-lg bg-purple-500/15 border border-purple-400/50 py-2 text-purple-200 font-semibold cursor-pointer">
                          <Upload className="w-3.5 h-3.5" />
                          <span>ট্রেইলার/ক্লিপ আপলোড (.mp4, ২০MB পর্যন্ত)</span>
                          <input
                            type="file"
                            accept="video/*"
                            className="hidden"
                            onChange={(e) =>
                              void handleUploadCustomClip(e.target.files?.[0])
                            }
                          />
                        </label>
                        {clipMsg && (
                          <p className="text-[11px] text-purple-200">
                            {clipMsg}
                          </p>
                        )}
                      </div>
                    </>
                  )}

                  {studioTab === "dub" && (
                    <div className="rounded-xl bg-slate-950/90 border border-pink-500/40 p-3 space-y-2.5">
                      <div className="text-pink-300 font-semibold">
                        🎙️ যেকোনো ভিডিও ডাবিং (নারী + পুরুষ ভয়েস)
                      </div>

                      <div className="flex items-center gap-1.5">
                        <span className="text-slate-400">ভাষা:</span>
                        {DUB_LANGS.map((l) => (
                          <button
                            key={l.id}
                            onClick={() => setDubLang(l.id)}
                            className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition ${
                              dubLang === l.id
                                ? "bg-pink-500/25 border-pink-400 text-pink-200"
                                : "bg-slate-900 border-slate-700 text-slate-400"
                            }`}
                          >
                            {l.label}
                          </button>
                        ))}
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-[11px]">
                        <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={dubSubtitles}
                            onChange={(e) => setDubSubtitles(e.target.checked)}
                            className="accent-pink-400"
                          />
                          <span>সাবটাইটেল দেখান</span>
                        </label>
                        <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={dubKeepBg}
                            onChange={(e) => setDubKeepBg(e.target.checked)}
                            className="accent-pink-400"
                          />
                          <span>হালকা ব্যাকগ্রাউন্ড সাউন্ড</span>
                        </label>
                      </div>

                      <div className="space-y-1.5 pt-1 border-t border-slate-800">
                        <label className="block text-[11px] text-slate-300">
                          ১. Google Drive / ভিডিও লিংক দিয়ে ডাবিং (বড় ভিডিওর জন্য সেরা):
                        </label>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={dubDriveUrl}
                            onChange={(e) => setDubDriveUrl(e.target.value)}
                            placeholder="https://drive.google.com/file/d/..."
                            className="flex-1 rounded-lg bg-slate-900 border border-slate-700 px-2.5 py-2 outline-none"
                          />
                          <button
                            onClick={() => void handleDubFromDriveLink()}
                            className="px-3 rounded-lg bg-pink-500 text-slate-950 font-bold"
                          >
                            ডাবিং
                          </button>
                        </div>
                      </div>

                      <div className="space-y-1.5 pt-1 border-t border-slate-800">
                        <label className="block text-[11px] text-slate-300">
                          ২. অথবা সরাসরি ফোন থেকে বাছাই করুন (২GB পর্যন্ত):
                        </label>
                        <button
                          onClick={() => void handlePickAndDubLargeVideo()}
                          disabled={isUploadingLarge}
                          className="w-full flex items-center justify-center gap-2 rounded-lg bg-pink-500/20 border border-pink-400/60 py-2.5 text-pink-200 font-semibold active:scale-95 transition"
                        >
                          <Upload className="w-4 h-4" />
                          <span>
                            {isUploadingLarge
                              ? "আপলোড হচ্ছে..."
                              : "ফোন থেকে বড় ভিডিও বাছাই ও ডাবিং"}
                          </span>
                        </button>

                        {uploadProgress && (
                          <div className="space-y-1 pt-1">
                            <div className="flex justify-between text-[11px] text-cyan-300">
                              <span className="truncate max-w-[60%]">
                                {uploadProgress.fileName}
                              </span>
                              <span>
                                {uploadProgress.percent}% (
                                {formatMb(uploadProgress.loadedBytes)} /{" "}
                                {formatMb(uploadProgress.totalBytes)})
                              </span>
                            </div>
                            <div className="w-full h-2 rounded-full bg-slate-900 overflow-hidden border border-slate-700">
                              <div
                                className="h-full bg-gradient-to-r from-cyan-400 to-pink-500 transition-all duration-200"
                                style={{ width: `${uploadProgress.percent}%` }}
                              />
                            </div>
                          </div>
                        )}
                      </div>

                      {dubUploadErr && (
                        <p className="text-[11px] text-rose-300">
                          {dubUploadErr}
                        </p>
                      )}
                    </div>
                  )}

                  {/* তৈরি হওয়া ভিডিও লিস্ট ও GitHub সিঙ্ক */}
                  <div className="flex items-center justify-between pt-1">
                    <span className="text-[11px] font-semibold text-emerald-300">
                      📽️ তৈরি হওয়া ভিডিও ({videos.length}টি)
                    </span>
                    <button
                      onClick={() => void handleSyncVideos()}
                      disabled={syncingVideos}
                      className="text-[11px] px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/40 text-emerald-200"
                    >
                      {syncingVideos ? "⏳ সিঙ্ক হচ্ছে..." : "🔄 GitHub সিঙ্ক"}
                    </button>
                  </div>

                  {videos.map((v) => (
                    <div
                      key={v.id}
                      className="rounded-xl bg-slate-950/95 border border-emerald-500/40 p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-emerald-300 truncate">
                          🎬 {v.topic}
                        </span>
                        <span className="text-[10px] text-slate-500 shrink-0">
                          {v.createdAt}
                        </span>
                      </div>
                      <video
                        controls
                        playsInline
                        preload="metadata"
                        src={v.mp4Url}
                        className="w-full max-h-56 rounded-lg bg-black"
                      />
                      <div className="flex gap-2">
                        <button
                          onClick={() => handleOpenExternalUrl(v.mp4Url)}
                          className="flex-1 flex items-center justify-center gap-1.5 rounded-lg bg-emerald-500/20 border border-emerald-400/60 py-2 text-emerald-200 font-semibold"
                        >
                          <Download className="w-4 h-4" />
                          <span>ডাউনলোড MP4</span>
                        </button>
                        <button
                          onClick={() => void handleDeleteVideo(v.id)}
                          disabled={deletingVideoId === v.id}
                          className="px-3 flex items-center justify-center gap-1 rounded-lg bg-rose-500/15 border border-rose-500/50 py-2 text-rose-300 font-semibold"
                          title="অ্যাপ ও GitHub থেকে ডিলিট করুন"
                        >
                          <Trash2 className="w-4 h-4" />
                          <span>
                            {deletingVideoId === v.id ? "..." : "ডিলিট"}
                          </span>
                        </button>
                      </div>
                    </div>
                  ))}

                  {researchItems.map((r, i) => (
                    <div
                      key={i}
                      className="rounded-xl bg-slate-950/90 border border-cyan-500/30 p-3 space-y-1"
                    >
                      <div className="flex items-center justify-between text-cyan-300 font-semibold">
                        <span>{r.title}</span>
                        <span className="text-[10px] text-slate-500">
                          {r.time}
                        </span>
                      </div>
                      <p className="text-slate-200 whitespace-pre-wrap leading-relaxed">
                        {r.content}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              {activeDrawer === "log" && (
                <div className="space-y-1 font-mono text-[11px] text-emerald-300/90">
                  {logs.length === 0 ? (
                    <p className="text-slate-400 font-sans">এখনো কোনো লগ নেই।</p>
                  ) : (
                    logs.map((l, idx) => (
                      <div
                        key={idx}
                        className="border-b border-slate-800/70 pb-1 break-all"
                      >
                        {l}
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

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
