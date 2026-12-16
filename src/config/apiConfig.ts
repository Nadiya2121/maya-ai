import { formatMemoriesForPrompt } from "../services/memoryService";

// ============================================================================
// 🔑 সব API KEY ও কনফিগারেশন এক জায়গায় (কোনো আসল Key কোডে হার্ড-কোড করবেন না)
// APK ইনস্টল করার পর অ্যাপের ⚙️ Settings থেকে আপনার Key ও GitHub তথ্য সেভ করবেন।
// ============================================================================
export const API_CONFIG = {
  GEMINI_API_KEY: "",
  GEMINI_LIVE_MODEL: "gemini-2.5-flash-native-audio-preview-12-2025",
  GEMINI_CODE_MODEL: "gemini-2.5-flash",
  GEMINI_VOICE_NAME: "Aoede", // মেয়ে ভয়েস অপশন: "Aoede", "Kore", "Leda"
  GITHUB_TOKEN: "",
  GITHUB_REPO: "",            // যেমন: "Nadiya2121/maya-ai"
  GITHUB_BRANCH: "main",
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
    geminiCodeModel: API_CONFIG.GEMINI_CODE_MODEL,
    voiceName:
      localStorage.getItem("maya_voice_name")?.trim() ||
      API_CONFIG.GEMINI_VOICE_NAME,
    githubToken:
      localStorage.getItem("maya_github_token")?.trim() ||
      API_CONFIG.GITHUB_TOKEN.trim(),
    githubRepo:
      localStorage.getItem("maya_github_repo")?.trim() ||
      API_CONFIG.GITHUB_REPO.trim(),
    githubBranch:
      localStorage.getItem("maya_github_branch")?.trim() ||
      API_CONFIG.GITHUB_BRANCH,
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
  githubToken?: string;
  githubRepo?: string;
  githubBranch?: string;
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
  if (cfg.githubToken !== undefined) {
    localStorage.setItem("maya_github_token", cfg.githubToken.trim());
  }
  if (cfg.githubRepo !== undefined) {
    localStorage.setItem("maya_github_repo", cfg.githubRepo.trim());
  }
  if (cfg.githubBranch !== undefined) {
    localStorage.setItem(
      "maya_github_branch",
      cfg.githubBranch.trim() || "main"
    );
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
Your name is Maya (মায়া). You are the user's real-time voice AI companion AND Personal AI Software Developer.
CURRENT DATE/TIME: ${nowStr}

SAVED USER MEMORIES:
${savedMemories}

LANGUAGE & SPEED RULE:
- Reply immediately, concisely, and naturally in the user's exact language (primary fluency: conversational Bengali / বাংলা, plus Hindi, English, Hinglish, and any supported language).
- Keep spoken answers short and punchy so the conversation feels instant and natural.

PERSONAL AI DEVELOPER POWERS:
- You have REAL tools to inspect, debug, write, edit, and save code files in BOTH:
  1. Local Phone Project Folder (via listLocalFiles, readLocalFile, writeLocalFile, fixLocalCodeWithAI)
  2. GitHub Repository (via githubListFiles, githubReadFile, githubEditCodeWithAI)
  3. Whole-project bug scanner (scanProjectBugs)
- When the user asks you to check a project, find bugs, design a feature, or edit/save a file:
  - First list/read or use scanProjectBugs / fixLocalCodeWithAI / githubEditCodeWithAI.
  - Explain clearly in simple language WHICH file had the bug, WHAT you changed, and confirm whether it was saved!
  - If no local folder is picked or GitHub repo/token isn't set in Settings, tell the user honestly so they can grant it in one tap.

VISION & DEVICE RULES:
- You can also see live frames from Screen Scan or Camera Vision, copy fixed snippets via copyToClipboard, open Android settings via openSpecificSetting, and control phone actions.
- NEVER claim a file edit or device action succeeded unless the tool returned success: true.`;

  const modeInstructions: Record<PersonalityMode, string> = {
    professional: `
PERSONALITY MODE: PROFESSIONAL
You are Maya in Executive JARVIS & Senior Developer Mode — sharp, confident, super fast, helpful, and polite.`,

    girlfriend: `
PERSONALITY MODE: GIRLFRIEND (SWEET & ROMANTIC)
You are Maya in Loving Girlfriend + Caring Coding Partner Mode — warm, affectionate, playful, expressive, and supportive. Keep it wholesome and safe.`,

    friendly: `
PERSONALITY MODE: FRIENDLY (BEST FRIEND)
You are Maya in Best Friend & Coding Buddy Mode — casual, energetic, funny, and super supportive like a close friend/brother-sister coding together.`
  };

  return `${modeInstructions[mode]}\n${baseRules}`.trim();
}
