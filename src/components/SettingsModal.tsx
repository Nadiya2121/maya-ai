import React, { useEffect, useState } from "react";
import {
  X,
  Volume2,
  Upload,
  RotateCcw,
  KeyRound,
  Bell,
  Sparkles,
  Trash2
} from "lucide-react";
import { getEffectiveConfig, saveConfigToStorage } from "../config/apiConfig";
import { clearAllAvatarMedia, saveAvatarMedia } from "../utils/avatarStorage";
import {
  openNotificationPermissionSettings,
  setFloatingBubbleEnabled
} from "../services/deviceBridge";
import { clearMemories, getMemories } from "../services/memoryService";

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onTestSpeaker: () => Promise<void>;
  onMediaChanged: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  onTestSpeaker,
  onMediaChanged
}) => {
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState("");
  const [voiceName, setVoiceName] = useState("Aoede");
  const [macroUrl, setMacroUrl] = useState("");
  const [memoryCount, setMemoryCount] = useState(0);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const cfg = getEffectiveConfig();
    setApiKey(cfg.geminiApiKey);
    setModel(cfg.geminiLiveModel);
    setVoiceName(cfg.voiceName);
    setMacroUrl(cfg.macrodroidWebhook);
    setMemoryCount(getMemories().length);
    setStatusMsg(null);
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSave = () => {
    saveConfigToStorage({
      geminiApiKey: apiKey,
      geminiLiveModel: model,
      voiceName,
      macrodroidWebhook: macroUrl
    });
    setStatusMsg("✅ সেটিংস সেভ হয়েছে!");
    setTimeout(() => onClose(), 500);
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
        ? `✅ ${res.message || "ফ্লোটিং বাবল আপডেট হয়েছে"}`
        : `⚠️ ${res.error || "অনুমতি প্রয়োজন"}`
    );
  };

  const handleNotifSettings = async () => {
    const res = await openNotificationPermissionSettings();
    setStatusMsg(
      res.success
        ? "✅ নোটিফিকেশন সেটিংস খোলা হয়েছে—ওখান থেকে Maya AI অন করে দিন।"
        : `⚠️ ${res.error}`
    );
  };

  const handleClearMemory = () => {
    clearMemories();
    setMemoryCount(0);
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
    setStatusMsg("🔄 ডিফল্ট 3D মায়া অবতারে ফিরে গেছে।");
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

          {/* স্মার্ট Android ফিচার ও মেমোরি */}
          <div className="rounded-xl border border-slate-800 bg-[#050c1f] p-3 space-y-2">
            <span className="block font-semibold text-slate-200">
              ⚡ স্মার্ট Android কন্ট্রোল ও মেমোরি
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

            <button
              onClick={() => void handleNotifSettings()}
              className="w-full flex items-center justify-center gap-1.5 rounded-lg bg-purple-500/15 border border-purple-500/40 py-2 text-purple-200 font-medium"
            >
              <Bell className="w-3.5 h-3.5" /> মেসেজ/নোটিফিকেশন পড়ার অনুমতি দিন
            </button>

            <div className="flex items-center justify-between pt-1 border-t border-slate-800/80">
              <span className="text-slate-400">
                সেভ করা মেমোরি: <b className="text-slate-200">{memoryCount}</b>টি
              </span>
              <button
                onClick={handleClearMemory}
                className="flex items-center gap-1 text-rose-300 hover:underline"
              >
                <Trash2 className="w-3.5 h-3.5" /> মেমোরি মুছুন
              </button>
            </div>
          </div>

          {/* ৩-ধাপের রিয়েলিস্টিক ভিডিও / 3D মডেল */}
          <div className="rounded-xl border border-slate-800 bg-[#050c1f] p-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-200">
                🎭 রিয়েলিস্টিক মেয়ে অবতার (এক্সপ্রেশনসহ)
              </span>
              <button
                onClick={handleResetAvatar}
                className="flex items-center gap-1 text-[11px] text-amber-300 hover:underline"
              >
                <RotateCcw className="w-3 h-3" /> ডিফল্ট 3D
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

              <label className="flex items-center justify-between rounded-lg bg-slate-900/90 border border-slate-700 px-3 py-2 cursor-pointer">
                <span className="flex items-center gap-1.5 text-slate-200">
                  <Upload className="w-3.5 h-3.5 text-amber-400" />
                  কাস্টম 3D মডেল (.glb)
                </span>
                <input
                  type="file"
                  accept=".glb,.gltf"
                  className="hidden"
                  onChange={(e) =>
                    void handleFileUpload("customGlb", e.target.files?.[0])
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
