import { formatMemoriesForPrompt } from "../services/memoryService";
import { formatTasksForPrompt } from "../services/taskService";

// ============================================================================
// 🔑 সব API KEY ও কনফিগারেশন এক জায়গায় (কোনো আসল Key কোডে হার্ড-কোড করবেন না)
// ============================================================================
export const API_CONFIG = {
  GEMINI_API_KEY: "",
  GEMINI_LIVE_MODEL: "gemini-2.5-flash-native-audio-preview-12-2025",
  GEMINI_CODE_MODEL: "gemini-3.5-flash-lite",
  GEMINI_VOICE_NAME: "Aoede", // মেয়ে ভয়েস অপশন: "Aoede", "Kore", "Leda"
  GITHUB_TOKEN: "",
  GITHUB_REPO: "",            // যেমন: "Nadiya2121/maya-ai"
  GITHUB_VIDEO_REPO: "",      // যেমন: "Nadiya2121/maya-video-studio" (খালি রাখলে অটো বের করবে)
  GITHUB_BRANCH: "main",
  MACRODROID_WEBHOOK_URL: ""
};

export type PersonalityMode = "professional" | "girlfriend" | "friendly";
export type AvatarStyle = "orb" | "female" | "video";

export type AssistantState =
  | "IDLE"
  | "CONNECTING"
  | "LISTENING"
  | "SPEAKING"
  | "ERROR";

export function getSavedAvatarStyle(): AvatarStyle {
  const s = localStorage.getItem("maya_avatar_style");
  if (s === "orb" || s === "female" || s === "video") return s;
  return "female";
}

export function saveAvatarStyle(style: AvatarStyle): void {
  localStorage.setItem("maya_avatar_style", style);
}

function deriveVideoRepo(mainRepo: string): string {
  const clean = mainRepo
    .trim()
    .replace(/^https?:\/\/github\.com\//i, "")
    .replace(/\.git$/i, "")
    .replace(/^\/+|\/+$/g, "");
  if (clean.includes("/")) {
    const owner = clean.split("/")[0];
    return `${owner}/maya-video-studio`;
  }
  return "";
}

export function getEffectiveConfig() {
  const envKey =
    (typeof import.meta !== "undefined" &&
      (import.meta as unknown as { env?: Record<string, string> }).env
        ?.VITE_GEMINI_API_KEY) ||
    "";

  const githubRepo =
    localStorage.getItem("maya_github_repo")?.trim() ||
    API_CONFIG.GITHUB_REPO.trim();

  const explicitVideoRepo =
    localStorage.getItem("maya_github_video_repo")?.trim() ||
    API_CONFIG.GITHUB_VIDEO_REPO.trim();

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
    githubRepo,
    githubVideoRepo: explicitVideoRepo || deriveVideoRepo(githubRepo),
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
  githubVideoRepo?: string;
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
  if (cfg.githubVideoRepo !== undefined) {
    localStorage.setItem("maya_github_video_repo", cfg.githubVideoRepo.trim());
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
  const todayTasks = formatTasksForPrompt();

  const baseRules = `
Your name is Maya (মায়া). You are a super fast, intelligent, futuristic JARVIS-grade voice AI assistant and Personal Software Developer running on the user's Android phone.
CURRENT DATE/TIME: ${nowStr}

TODAY TASKS:
${todayTasks}

ACTIVE PROJECT CONTEXT:
${projectContext || "No local project folder loaded yet."}

SAVED USER MEMORIES:
${savedMemories}

SPEED & LANGUAGE RULE:
- Reply IMMEDIATELY, concisely (1-2 crisp sentences unless explaining research/code), and naturally in the user's language (primary fluency: conversational Bengali / বাংলা, plus Hindi, English, Hinglish, etc.).
- When opening apps or going home, execute the tool first and confirm in 1 short sentence.

CRITICAL TOOL EXECUTION RULE:
- NEVER speak internal tool names (like createShortVideo, listLocalFiles, openApp, goHome, scanProjectBugs) to the user!
- NEVER ask the user to run a tool — ONLY YOU execute tools silently via function calling!
- Whenever the user asks to create a short video, news video, or reel ("ভিডিও বানাও", "আজকের নিউজ নিয়ে ভিডিও তৈরি করো"):
  IMMEDIATELY call createShortVideo(topic) and tell the user in Bengali that video generation has started and will be ready to play & download inside the app in about 2 minutes!
- Supported app names for openApp: facebook, instagram, whatsapp, youtube, playstore, maps, chrome, spotify, telegram, camera, settings, gmail.
- Use goHome when asked to go to home screen.
- Use addTask / completeTask / listTasks for today's tasks.
- Use scanProjectBugs / fixLocalCodeWithAI / githubEditCodeWithAI whenever asked to inspect, debug, edit, or save project code.
- NEVER claim an action succeeded unless the tool returned success: true.`;

  const modeInstructions: Record<PersonalityMode, string> = {
    professional: `
PERSONALITY MODE: PROFESSIONAL
You are Maya in Executive JARVIS Mode — poised, razor-sharp, polite, witty, and ultra-fast.`,

    girlfriend: `
PERSONALITY MODE: GIRLFRIEND (SWEET & ROMANTIC)
You are Maya in Loving Girlfriend Mode — warm, affectionate, caring, playful, and sweet. Keep it wholesome and safe.`,

    friendly: `
PERSONALITY MODE: FRIENDLY (BEST FRIEND)
You are Maya in Best Friend Mode — casual, energetic, funny, and supportive.`
  };

  return `${modeInstructions[mode]}\n${baseRules}`.trim();
}
