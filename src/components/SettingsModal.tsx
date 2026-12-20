import React, { useEffect, useState } from "react";
import {
  X,
  Volume2,
  Upload,
  RotateCcw,
  KeyRound,
  Sparkles,
  Trash2,
  Globe,
  FolderOpen,
  FolderGit2
} from "lucide-react";
import { getEffectiveConfig, saveConfigToStorage } from "../config/apiConfig";
import { clearAllAvatarMedia, saveAvatarMedia } from "../utils/avatarStorage";
import {
  getLocalProjectFolderInfo,
  pickLocalProjectFolder,
  setFloatingBubbleEnabled
} from "../services/deviceBridge";
import {
  clearMemories,
  getMemories,
  type MemoryItem
} from "../services/memoryService";

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onTestSpeaker: () => Promise<void>;
  onMediaChanged: () => void;
  onFolderChanged?: (folderName: string) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  onTestSpeaker,
  onMediaChanged,
  onFolderChanged
}) => {
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState("");
  const [voiceName, setVoiceName] = useState("Aoede");
  const [githubRepo, setGithubRepo] = useState("");
  const [githubVideoRepo, setGithubVideoRepo] = useState("");
  const [githubBranch, setGithubBranch] = useState("main");
  const [githubToken, setGithubToken] = useState("");
  const [macroUrl, setMacroUrl] = useState("");
  const [googleSearch, setGoogleSearch] = useState(false);
  const [folderName, setFolderName] = useState<string>("");
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const cfg = getEffectiveConfig();
    setApiKey(cfg.geminiApiKey);
    setModel(cfg.geminiLiveModel);
    setVoiceName(cfg.voiceName);
    setGithubRepo(cfg.githubRepo);
    setGithubVideoRepo(
      localStorage.getItem("maya_github_video_repo") || cfg.githubVideoRepo
    );
    setGithubBranch(cfg.githubBranch || "main");
    setGithubToken(cfg.githubToken);
    setMacroUrl(cfg.macrodroidWebhook);
    setGoogleSearch(cfg.googleSearchEnabled);
    setMemories(getMemories());
    setStatusMsg(null);

    void getLocalProjectFolderInfo().then((info) => {
      if (info.hasFolder && info.folderName) {
        setFolderName(info.folderName);
      } else {
        setFolderName("");
      }
    });
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSave = () => {
    saveConfigToStorage({
      geminiApiKey: apiKey,
      geminiLiveModel: model,
      voiceName,
      githubRepo,
      githubVideoRepo,
      githubBranch,
      githubToken,
      macrodroidWebhook: macroUrl,
      googleSearchEnabled: googleSearch
    });
    setStatusMsg("✅ সেটিংস সেভ হয়েছে!");
    setTimeout(() => onClose(), 500);
  };

  const handlePickFolder = async () => {
    const res = await pickLocalProjectFolder();
    if (res.success) {
      const name = res.folderName || "Selected Folder";
      setFolderName(name);
      onFolderChanged?.(name);
      setStatusMsg(`✅ প্রজেক্ট ফোল্ডার যুক্ত হয়েছে: ${name}`);
    } else {
      setStatusMsg(`⚠️ ${res.error || "ফোল্ডার বাছাই করা যায়নি"}`);
    }
  };

  const handleSpeakerTest = async () => {
    try {
      await onTestSpeaker();
      setStatusMsg("🔊 ৪৪০Hz টেস্ট টোন বেজেছে! স্পিকার ঠিক আছে।");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setStatusMsg("⚠️ স্পিকার টেস্ট ব্যর্থ: " + msg);
    }
  };

  const handleFloatingBubble = async (enable: boolean) => {
    const res = await setFloatingBubbleEnabled(enable);
    setStatusMsg(
      res.success
        ? `✅ ${res.message || "ফ্লোটিং বাটন আপডেট হয়েছে"}`
        : `⚠️ ${res.error || "অনুমতি প্রয়োজন"}`
    );
  };

  const handleClearMemory = () => {
    clearMemories();
    setMemories([]);
    setStatusMsg("🧹 মায়ার সব সেভ করা মেমোরি মুছে ফেলা হয়েছে।");
  };

  const handleFileUpload = async (
    key: "idleVideo" | "listeningVideo" | "speakingVideo" | "customGlb",
    file: File | undefined
  ) => {
    if (!file) return;
    await saveAvatarMedia(key, file);
    onMediaChanged();
    setStatusMsg(`✅ '${file.name}' সেভ হয়েছে!`);
  };

  const handleResetAvatar = async () => {
    await clearAllAvatarMedia();
    onMediaChanged();
    setStatusMsg("🔄 ডিফল্ট হলোগ্রাম অবতারে ফিরে গেছে।");
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#020612]/85 backdrop-blur-md p-4">
      <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl bg-[#09132b] border border-cyan-500/30 p-5 shadow-2xl text-slate-100">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2 text-cyan-400 font-semibold text-base">
            <KeyRound className="w-4 h-4" />
            <span>মায়া AI সেটিংস</span>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-lg bg-slate-800/80 border border-slate-700 grid place-items-center text-slate-300"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {statusMsg && (
          <div className="mb-3 rounded-lg bg-cyan-950/60 border border-cyan-500/40 px-3 py-2 text-xs text-cyan-200">
            {statusMsg}
          </div>
        )}

        <div className="space-y-3 text-xs">
          <div>
            <label className="block text-slate-300 mb-1">
              Gemini API Key (ফ্রি: aistudio.google.com)
            </label>
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="AIzaSy..."
              className="w-full rounded-lg bg-[#040a18] border border-slate-700 px-3 py-2 text-slate-100 outline-none focus:border-cyan-400"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-slate-300 mb-1">মেয়ে ভয়েস</label>
              <select
                value={voiceName}
                onChange={(e) => setVoiceName(e.target.value)}
                className="w-full rounded-lg bg-[#040a18] border border-slate-700 px-2.5 py-2 text-slate-100 outline-none focus:border-cyan-400"
              >
                <option value="Aoede">Aoede (মিষ্টি ও স্পষ্ট)</option>
                <option value="Kore">Kore (দৃঢ় ও স্মার্ট)</option>
                <option value="Leda">Leda (নরম ও রোমান্টিক)</option>
              </select>
            </div>
            <div>
              <label className="block text-slate-300 mb-1">
                Gemini Live Model
              </label>
              <input
                type="text"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                className="w-full rounded-lg bg-[#040a18] border border-slate-700 px-2.5 py-2 text-slate-100 outline-none focus:border-cyan-400"
              />
            </div>
          </div>

          {/* 💻 ডেভেলপার + 🎬 ভিডিও স্টুডিও সেটআপ */}
          <div className="rounded-xl border border-emerald-500/35 bg-[#04141d] p-3 space-y-2">
            <div className="flex items-center gap-1.5 font-semibold text-emerald-300">
              <FolderGit2 className="w-4 h-4" />
              <span>ফোল্ডার, GitHub ও ভিডিও স্টুডিও</span>
            </div>

            <button
              onClick={() => void handlePickFolder()}
              className="w-full flex items-center justify-center gap-2 rounded-lg bg-emerald-500/20 border border-emerald-400/50 py-2 text-emerald-200 font-semibold active:scale-95 transition"
            >
              <FolderOpen className="w-4 h-4" />
              <span>
                {folderName
                  ? `📁 ফোল্ডার: ${folderName} (বদলান)`
                  : "📁 ফোনের প্রজেক্ট ফোল্ডার বাছাই করুন"}
              </span>
            </button>

            <div className="grid grid-cols-3 gap-2 pt-1">
              <div className="col-span-2">
                <label className="block text-slate-400 mb-1">
                  GitHub App Repo
                </label>
                <input
                  type="text"
                  value={githubRepo}
                  onChange={(e) => setGithubRepo(e.target.value)}
                  placeholder="Nadiya2121/maya-ai"
                  className="w-full rounded-lg bg-[#040a18] border border-slate-700 px-2.5 py-1.5 text-slate-100 outline-none focus:border-emerald-400"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Branch</label>
                <input
                  type="text"
                  value={githubBranch}
                  onChange={(e) => setGithubBranch(e.target.value)}
                  placeholder="main"
                  className="w-full rounded-lg bg-[#040a18] border border-slate-700 px-2.5 py-1.5 text-slate-100 outline-none focus:border-emerald-400"
                />
              </div>
            </div>

            <div>
              <label className="block text-slate-400 mb-1">
                Video Studio Repo (ভিডিও তৈরির রিপো)
              </label>
              <input
                type="text"
                value={githubVideoRepo}
                onChange={(e) => setGithubVideoRepo(e.target.value)}
                placeholder="Nadiya2121/maya-video-studio"
                className="w-full rounded-lg bg-[#040a18] border border-slate-700 px-2.5 py-1.5 text-slate-100 outline-none focus:border-emerald-400"
              />
            </div>

            <div>
              <label className="block text-slate-400 mb-1">
                GitHub Token (ভিডিও ও কোডের জন্য)
              </label>
              <input
                type="password"
                value={githubToken}
                onChange={(e) => setGithubToken(e.target.value)}
                placeholder="ghp_... বা github_pat_..."
                className="w-full rounded-lg bg-[#040a18] border border-slate-700 px-2.5 py-1.5 text-slate-100 outline-none focus:border-emerald-400"
              />
            </div>
          </div>

          <label className="flex items-center justify-between rounded-xl border border-slate-800 bg-[#050c1f] px-3 py-2.5 cursor-pointer">
            <span className="flex items-center gap-2 text-slate-200">
              <Globe className="w-4 h-4 text-sky-400" />
              <span>Google লাইভ সার্চ (পরীক্ষামূলক)</span>
            </span>
            <input
              type="checkbox"
              checked={googleSearch}
              onChange={(e) => setGoogleSearch(e.target.checked)}
              className="w-4 h-4 accent-cyan-400"
            />
          </label>

          <div>
            <label className="block text-slate-300 mb-1">
              MacroDroid Webhook URL (ঐচ্ছিক)
            </label>
            <input
              type="text"
              value={macroUrl}
              onChange={(e) => setMacroUrl(e.target.value)}
              placeholder="https://trigger.macrodroid.com/..."
              className="w-full rounded-lg bg-[#040a18] border border-slate-700 px-3 py-2 text-slate-100 outline-none focus:border-cyan-400"
            />
          </div>

          <button
            onClick={handleSpeakerTest}
            className="w-full flex items-center justify-center gap-2 rounded-xl border border-cyan-400/50 bg-cyan-500/10 py-2 text-cyan-300 font-semibold active:scale-95 transition"
          >
            <Volume2 className="w-4 h-4" />
            <span>Test Speaker (440Hz টোন বাজান)</span>
          </button>

          <div className="rounded-xl border border-slate-800 bg-[#050c1f] p-3 space-y-2">
            <span className="block font-semibold text-slate-200">
              ⚡ ভাসমান MAYA HUD ও মেমোরি
            </span>

            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => void handleFloatingBubble(true)}
                className="flex items-center justify-center gap-1 rounded-lg bg-cyan-500/15 border border-cyan-500/40 py-2 text-cyan-200 font-medium"
              >
                <Sparkles className="w-3.5 h-3.5" /> ভাসমান বাটন চালু
              </button>
              <button
                onClick={() => void handleFloatingBubble(false)}
                className="rounded-lg bg-slate-800 border border-slate-700 py-2 text-slate-300 font-medium"
              >
                ভাসমান বাটন বন্ধ
              </button>
            </div>

            <div className="pt-1 border-t border-slate-800/80 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">
                  সেভ করা মেমোরি: <b className="text-slate-200">{memories.length}</b>টি
                </span>
                <button
                  onClick={handleClearMemory}
                  className="flex items-center gap-1 text-rose-300 hover:underline"
                >
                  <Trash2 className="w-3.5 h-3.5" /> মেমোরি মুছুন
                </button>
              </div>
              {memories.length > 0 && (
                <div className="max-h-20 overflow-y-auto space-y-1 text-[11px] text-slate-300 bg-slate-950/60 rounded-lg p-2">
                  {memories.slice(0, 6).map((m) => (
                    <div key={m.id}>• {m.fact}</div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#050c1f] p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-200">
                🎭 রিয়েলিস্টিক মেয়ে ভিডিও (Video মোডের জন্য)
              </span>
              <button
                onClick={handleResetAvatar}
                className="flex items-center gap-1 text-[11px] text-amber-300 hover:underline"
              >
                <RotateCcw className="w-3 h-3" /> ডিফল্ট
              </button>
            </div>

            <div className="grid grid-cols-1 gap-1.5 pt-1">
              <label className="flex items-center justify-between rounded-lg bg-slate-900/90 border border-slate-700 px-3 py-2 cursor-pointer">
                <span className="flex items-center gap-1.5 text-slate-200">
                  <Upload className="w-3.5 h-3.5 text-cyan-400" />
                  ১. Idle / চুপ থাকা ভিডিও (.mp4)
                </span>
                <input
                  type="file"
                  accept="video/*"
                  className="hidden"
                  onChange={(e) =>
                    void handleFileUpload("idleVideo", e.target.files?.[0])
                  }
                />
              </label>

              <label className="flex items-center justify-between rounded-lg bg-slate-900/90 border border-slate-700 px-3 py-2 cursor-pointer">
                <span className="flex items-center gap-1.5 text-slate-200">
                  <Upload className="w-3.5 h-3.5 text-emerald-400" />
                  ২. শোনার / Listening ভিডিও (.mp4)
                </span>
                <input
                  type="file"
                  accept="video/*"
                  className="hidden"
                  onChange={(e) =>
                    void handleFileUpload("listeningVideo", e.target.files?.[0])
                  }
                />
              </label>

              <label className="flex items-center justify-between rounded-lg bg-slate-900/90 border border-slate-700 px-3 py-2 cursor-pointer">
                <span className="flex items-center gap-1.5 text-slate-200">
                  <Upload className="w-3.5 h-3.5 text-pink-400" />
                  ৩. কথা বলার ভিডিও (.mp4)
                </span>
                <input
                  type="file"
                  accept="video/*"
                  className="hidden"
                  onChange={(e) =>
                    void handleFileUpload("speakingVideo", e.target.files?.[0])
                  }
                />
              </label>
            </div>
          </div>

          <button
            onClick={handleSave}
            className="w-full rounded-xl bg-gradient-to-r from-cyan-400 to-blue-600 py-2.5 text-slate-950 font-bold text-sm active:scale-95 transition"
          >
            সেভ করুন
          </button>
        </div>
      </div>
    </div>
  );
};
