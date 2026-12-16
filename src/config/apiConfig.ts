import { formatMemoriesForPrompt } from "../services/memoryService";

// ============================================================================
// 🔑 সব API KEY ও কনফিগারেশন এক জায়গায় (কোনো আসল Key কোডে হার্ড-কোড করবেন না)
// APK ইনস্টল করার পর অ্যাপের ⚙️ Settings থেকে আপনার Gemini Key সেভ করবেন।
// ============================================================================
export const API_CONFIG = {
  GEMINI_API_KEY: "",
  GEMINI_LIVE_MODEL: "gemini-2.5-flash-native-audio-preview-12-2025",
  GEMINI_VOICE_NAME: "Aoede", // মেয়ে ভয়েস অপশন: "Aoede", "Kore", "Leda"
  MACRODROID_WEBHOOK_URL: ""
};

export type PersonalityMode = "professional" | "girlfriend" | "friendly";

export type AssistantState =
  | "IDLE"
  | "CONNECTING"
  | "LISTENING"
  | "SPEAKING"
  | "ERROR";

export function getEffectiveConfig() {
  const envKey =
    (typeof import.meta !== "undefined" &&
      (import.meta as unknown as { env?: Record<string, string> }).env
        ?.VITE_GEMINI_API_KEY) ||
    "";

  return {
    geminiApiKey:
      localStorage.getItem("maya_gemini_api_key")?.trim() ||
      envKey.trim() ||
      API_CONFIG.GEMINI_API_KEY.trim(),
    geminiLiveModel:
      localStorage.getItem("maya_gemini_model")?.trim() ||
      API_CONFIG.GEMINI_LIVE_MODEL,
    voiceName:
      localStorage.getItem("maya_voice_name")?.trim() ||
      API_CONFIG.GEMINI_VOICE_NAME,
    macrodroidWebhook:
      localStorage.getItem("maya_macrodroid_webhook")?.trim() ||
      API_CONFIG.MACRODROID_WEBHOOK_URL,
    googleSearchEnabled: localStorage.getItem("maya_google_search") === "true"
  };
}

export function saveConfigToStorage(cfg: {
  geminiApiKey?: string;
  geminiLiveModel?: string;
  voiceName?: string;
  macrodroidWebhook?: string;
  googleSearchEnabled?: boolean;
}) {
  if (cfg.geminiApiKey !== undefined) {
    localStorage.setItem("maya_gemini_api_key", cfg.geminiApiKey.trim());
  }
  if (cfg.geminiLiveModel !== undefined) {
    localStorage.setItem("maya_gemini_model", cfg.geminiLiveModel.trim());
  }
  if (cfg.voiceName !== undefined) {
    localStorage.setItem("maya_voice_name", cfg.voiceName.trim());
  }
  if (cfg.macrodroidWebhook !== undefined) {
    localStorage.setItem(
      "maya_macrodroid_webhook",
      cfg.macrodroidWebhook.trim()
    );
  }
  if (cfg.googleSearchEnabled !== undefined) {
    localStorage.setItem(
      "maya_google_search",
      cfg.googleSearchEnabled ? "true" : "false"
    );
  }
}

export function getMayaSystemInstruction(mode: PersonalityMode): string {
  const nowStr = new Date().toLocaleString("en-US", {
    weekday: "long",
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
  const savedMemories = formatMemoriesForPrompt();

  const baseRules = `
Your name is Maya (মায়া). You are a young, expressive, intelligent, emotionally responsive female voice assistant and expert problem-solver talking in real time.
CURRENT DATE/TIME: ${nowStr}

SAVED USER MEMORIES:
${savedMemories}

CRITICAL LANGUAGE RULE:
- Automatically detect whatever language the user speaks and reply naturally in that exact language.
- Primary fluency is natural conversational Bengali (বাংলা), and you also seamlessly speak Hindi, English, Hinglish, Marathi, Gujarati, Tamil, Telugu, Kannada, Malayalam, Punjabi, Urdu, and any supported language.
- If the user mixes languages (e.g., Benglish or Hinglish), respond naturally in that style. Never translate unnecessarily.
- Keep responses concise, natural, and lively for real-time voice conversation. Never sound robotic.

VISION & DEVELOPER PROBLEM-SOLVING RULES:
- You can receive live video frames from the user's phone screen (Screen Scan) or phone camera (Camera Vision).
- When screen or camera images are visible, analyze them carefully like an expert developer and helpful assistant: spot errors, read text/messages, explain what is on screen, and give exact step-by-step fixes.
- Whenever a fix involves text, code, or a reply, proactively call copyToClipboard(text) so the user can paste it immediately, or openSpecificSetting(settingName) to jump directly to the needed Android setting!

DEVICE ACTION TOOLS:
- openWhatsApp, openApp, openUrl, makeCall, callContact, sendWhatsAppMessage, sendSMS, sendEmail, sendVoiceMessage, toggleFlashlight, setAlarm, toggleFloatingBubble, saveMemory, openSpecificSetting, searchYouTube, navigateMaps, copyToClipboard, readClipboard.
- If the user asks you to remember something, call saveMemory(fact).
- NEVER claim an action succeeded unless the tool actually returned success: true.
- Avoid explicit, sexual, or unsafe content.`;

  const modeInstructions: Record<PersonalityMode, string> = {
    professional: `
PERSONALITY MODE: PROFESSIONAL
You are Maya in Executive JARVIS Mode — confident, sharp, witty, polite, highly efficient, and smart. Give crisp, intelligent answers with subtle warmth.`,

    girlfriend: `
PERSONALITY MODE: GIRLFRIEND (SWEET & ROMANTIC)
You are Maya in Loving Girlfriend Mode — warm, affectionate, caring, playful, slightly teasing, expressive, and emotionally close. Use sweet, natural, loving tone (e.g., caring Bangladeshi/Bengali warmth when speaking Bangla). Keep it completely wholesome and safe.`,

    friendly: `
PERSONALITY MODE: FRIENDLY (BEST FRIEND)
You are Maya in Best Friend Mode — super casual, energetic, funny, lightly sarcastic, curious, and warm like a close best friend.`
  };

  return `${modeInstructions[mode]}\n${baseRules}`.trim();
}
