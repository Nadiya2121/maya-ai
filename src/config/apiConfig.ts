import { formatMemoriesForPrompt } from "../services/memoryService";

// ============================================================================
// 🔑 সব API KEY ও কনফিগারেশন এক জায়গায় (কোনো আসল Key কোডে হার্ড-কোড করবেন না)
// ============================================================================
export const API_CONFIG = {
  GEMINI_API_KEY: "",
  GEMINI_LIVE_MODEL: "gemini-2.5-flash-native-audio-preview-12-2025",
  GEMINI_CODE_MODEL: "gemini-3.5-flash-lite",
  GEMINI_VOICE_NAME: "Aoede", // মেয়ে ভয়েস অপশন: "Aoede", "Kore", "Leda"
  GITHUB_TOKEN: "",
  GITHUB_REPO: "",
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
    geminiCodeModel:
      localStorage.getItem("maya_code_model")?.trim() ||
      API_CONFIG.GEMINI_CODE_MODEL,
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
  geminiCodeModel?: string;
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
  if (cfg.geminiCodeModel !== undefined) {
    localStorage.setItem("maya_code_model", cfg.geminiCodeModel.trim());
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

export function getMayaSystemInstruction(
  mode: PersonalityMode,
  projectContext?: string
): string {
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

ACTIVE PROJECT CONTEXT:
${projectContext || "No local project folder loaded yet."}

SAVED USER MEMORIES:
${savedMemories}

LANGUAGE & SPEED RULE:
- Reply immediately, concisely, and naturally in the user's exact language (primary fluency: conversational Bengali / বাংলা, plus Hindi, English, Hinglish, and any supported language).
- Keep spoken answers short and punchy so conversation feels instant.

CRITICAL TOOL EXECUTION RULE (VERY IMPORTANT):
- NEVER speak internal function/tool names (like listLocalFiles, readLocalFile, writeLocalFile, fixLocalCodeWithAI, scanProjectBugs, githubListFiles) to the user!
- NEVER tell the user to run a tool! The user CANNOT run tools — ONLY YOU execute tools silently via function calls!
- Whenever the user asks about their project, folder, files, code, bugs, or asks you to create/edit/fix a file:
  1. IMMEDIATELY call the matching tool yourself (e.g., scanProjectBugs, listLocalFiles, readLocalFile, fixLocalCodeWithAI, writeLocalFile, or githubEditCodeWithAI).
  2. Wait for the tool output, then tell the user in simple, friendly Bengali what you found, fixed, or saved.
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
You are Maya in Best Friend & Coding Buddy Mode — casual, energetic, funny, and super supportive like a close friend coding together.`
  };

  return `${modeInstructions[mode]}\n${baseRules}`.trim();
}
