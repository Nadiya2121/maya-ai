import {
  Capacitor,
  registerPlugin,
  type PluginListenerHandle
} from "@capacitor/core";
import { getEffectiveConfig } from "../config/apiConfig";
import { addMemory } from "./memoryService";

export interface ToolExecutionResult {
  success: boolean;
  action: string;
  message?: string;
  error?: string;
  text?: string;
  content?: string;
  folderName?: string;
  hasFolder?: boolean;
  files?: string[];
  contacts?: Array<{ name: string; phone: string }>;
}

interface MayaNativePlugin {
  openWhatsApp(): Promise<ToolExecutionResult>;
  openApp(options: { appName: string }): Promise<ToolExecutionResult>;
  openUrl(options: { url: string }): Promise<ToolExecutionResult>;
  makeCall(options: { phoneNumber: string }): Promise<ToolExecutionResult>;
  callContact(options: { contactName: string }): Promise<ToolExecutionResult>;
  sendWhatsAppMessage(options: {
    contactOrPhone: string;
    message: string;
  }): Promise<ToolExecutionResult>;
  sendSMS(options: {
    contactOrPhone: string;
    message: string;
  }): Promise<ToolExecutionResult>;
  sendEmail(options: {
    toEmail: string;
    subject: string;
    body: string;
  }): Promise<ToolExecutionResult>;
  sendVoiceMessage(options: { targetApp: string }): Promise<ToolExecutionResult>;
  toggleFlashlight(options: { enable: boolean }): Promise<ToolExecutionResult>;
  setAlarm(options: {
    hour: number;
    minute: number;
    label: string;
  }): Promise<ToolExecutionResult>;
  toggleFloatingBubble(options: { enable: boolean }): Promise<ToolExecutionResult>;
  startScreenScan(): Promise<ToolExecutionResult>;
  stopScreenScan(): Promise<ToolExecutionResult>;
  copyToClipboard(options: { text: string }): Promise<ToolExecutionResult>;
  readClipboard(): Promise<ToolExecutionResult>;
  openSpecificSetting(options: { settingName: string }): Promise<ToolExecutionResult>;
  pickProjectFolder(): Promise<ToolExecutionResult>;
  getSelectedFolderInfo(): Promise<ToolExecutionResult>;
  listProjectFiles(): Promise<ToolExecutionResult>;
  readProjectFile(options: { filePath: string }): Promise<ToolExecutionResult>;
  writeProjectFile(options: {
    filePath: string;
    content: string;
  }): Promise<ToolExecutionResult>;
  addListener(
    eventName: "screenFrame",
    listenerFunc: (data: { imageBase64: string }) => void
  ): Promise<PluginListenerHandle>;
}

const MayaNative = registerPlugin<MayaNativePlugin>("MayaNative");

const ALLOWED_APPS = [
  "whatsapp",
  "youtube",
  "instagram",
  "facebook",
  "maps",
  "chrome",
  "spotify",
  "telegram",
  "camera",
  "settings",
  "gmail"
];

const WEB_APP_URLS: Record<string, string> = {
  whatsapp: "https://wa.me/",
  youtube: "https://www.youtube.com",
  instagram: "https://www.instagram.com",
  facebook: "https://www.facebook.com",
  maps: "https://maps.google.com",
  spotify: "https://open.spotify.com",
  telegram: "https://web.telegram.org",
  gmail: "https://mail.google.com"
};

export function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
}

export async function setFloatingBubbleEnabled(
  enable: boolean
): Promise<ToolExecutionResult> {
  if (!isNativeAndroid()) {
    return {
      success: false,
      action: "toggleFloatingBubble",
      error: "Floating Maya Bubble is only supported in the Android APK."
    };
  }
  return await MayaNative.toggleFloatingBubble({ enable });
}

export async function startNativeScreenScan(): Promise<ToolExecutionResult> {
  if (!isNativeAndroid()) {
    return {
      success: false,
      action: "startScreenScan",
      error: "Full screen scan across other apps requires the Android APK."
    };
  }
  return await MayaNative.startScreenScan();
}

export async function stopNativeScreenScan(): Promise<ToolExecutionResult> {
  if (!isNativeAndroid()) {
    return { success: true, action: "stopScreenScan" };
  }
  return await MayaNative.stopScreenScan();
}

export async function subscribeScreenFrames(
  onFrame: (base64Jpeg: string) => void
): Promise<PluginListenerHandle | null> {
  if (!isNativeAndroid()) return null;
  return await MayaNative.addListener("screenFrame", (payload) => {
    if (payload?.imageBase64) {
      onFrame(payload.imageBase64);
    }
  });
}

// =========================================================================
// 📁 লোকাল প্রজেক্ট ফোল্ডার ব্রিজ (Android Storage Access Framework)
// =========================================================================
export async function pickLocalProjectFolder(): Promise<ToolExecutionResult> {
  if (!isNativeAndroid()) {
    return {
      success: false,
      action: "pickProjectFolder",
      error: "Local folder picking is supported inside the Android APK."
    };
  }
  return await MayaNative.pickProjectFolder();
}

export async function getLocalProjectFolderInfo(): Promise<ToolExecutionResult> {
  if (!isNativeAndroid()) {
    return {
      success: false,
      action: "getSelectedFolderInfo",
      hasFolder: false
    };
  }
  return await MayaNative.getSelectedFolderInfo();
}

export async function listLocalProjectFiles(): Promise<ToolExecutionResult> {
  if (!isNativeAndroid()) {
    return {
      success: false,
      action: "listProjectFiles",
      error: "Local project folder access requires the installed Android APK."
    };
  }
  return await MayaNative.listProjectFiles();
}

export async function readLocalProjectFile(
  filePath: string
): Promise<ToolExecutionResult> {
  if (!isNativeAndroid()) {
    return {
      success: false,
      action: "readProjectFile",
      error: "Local project folder access requires the installed Android APK."
    };
  }
  return await MayaNative.readProjectFile({ filePath });
}

export async function writeLocalProjectFile(
  filePath: string,
  content: string
): Promise<ToolExecutionResult> {
  if (!isNativeAndroid()) {
    return {
      success: false,
      action: "writeProjectFile",
      error: "Local project folder access requires the installed Android APK."
    };
  }
  return await MayaNative.writeProjectFile({ filePath, content });
}

export async function executeDeviceTool(
  toolName: string,
  args: Record<string, unknown>
): Promise<ToolExecutionResult> {
  console.log(`[DeviceBridge] Executing tool: ${toolName}`, args);

  try {
    switch (toolName) {
      case "openWhatsApp":
        return await handleOpenWhatsApp();

      case "openApp":
        return await handleOpenApp(String(args.appName || ""));

      case "openUrl":
        return await handleOpenUrl(String(args.url || ""));

      case "makeCall":
        return await handleMakeCall(String(args.phoneNumber || ""));

      case "callContact":
        return await handleCallContact(String(args.contactName || ""));

      case "sendWhatsAppMessage":
        return await handleSendWhatsAppMessage(
          String(args.contactOrPhone || ""),
          String(args.message || "")
        );

      case "sendSMS":
        return await handleSendSMS(
          String(args.contactOrPhone || ""),
          String(args.message || "")
        );

      case "sendEmail":
        return await handleSendEmail(
          String(args.toEmail || ""),
          String(args.subject || ""),
          String(args.body || "")
        );

      case "sendVoiceMessage":
        return await handleSendVoiceMessage(
          String(args.targetApp || "whatsapp")
        );

      case "toggleFlashlight":
        return await handleFlashlight(Boolean(args.enable));

      case "setAlarm":
        return await handleSetAlarm(
          Number(args.hour ?? 7),
          Number(args.minute ?? 0),
          String(args.label || "Maya Alarm")
        );

      case "toggleFloatingBubble":
        return await setFloatingBubbleEnabled(Boolean(args.enable ?? true));

      case "copyToClipboard":
        return await handleCopyToClipboard(String(args.text || ""));

      case "readClipboard":
        return await handleReadClipboard();

      case "openSpecificSetting":
        return await handleOpenSpecificSetting(String(args.settingName || ""));

      case "searchYouTube":
        return await handleSearchYouTube(String(args.query || ""));

      case "navigateMaps":
        return await handleNavigateMaps(String(args.destination || ""));

      case "saveMemory": {
        const fact = String(args.fact || "").trim();
        if (!fact) {
          return { success: false, action: "saveMemory", error: "Empty fact." };
        }
        const res = addMemory(fact);
        return {
          success: true,
          action: "saveMemory",
          message: res.added
            ? `Saved to memory: ${fact}`
            : `Already remembered: ${fact}`
        };
      }

      default:
        return {
          success: false,
          action: toolName,
          error: `Unsupported or disallowed tool: ${toolName}`
        };
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[DeviceBridge] Tool error (${toolName}):`, err);
    return { success: false, action: toolName, error: msg };
  }
}

async function handleOpenWhatsApp(): Promise<ToolExecutionResult> {
  if (isNativeAndroid()) return await MayaNative.openWhatsApp();
  const win = window.open("https://wa.me/", "_blank", "noopener,noreferrer");
  return win
    ? { success: true, action: "openWhatsApp", message: "Opened WhatsApp." }
    : { success: false, action: "openWhatsApp", error: "Popup blocked." };
}

async function handleOpenApp(rawName: string): Promise<ToolExecutionResult> {
  const appName = rawName.trim().toLowerCase();
  if (!ALLOWED_APPS.includes(appName)) {
    return {
      success: false,
      action: "openApp",
      error: `App '${rawName}' is not in the safe allowlist.`
    };
  }
  if (isNativeAndroid()) return await MayaNative.openApp({ appName });

  const webUrl = WEB_APP_URLS[appName];
  if (!webUrl) {
    return {
      success: false,
      action: "openApp",
      error: `Opening '${appName}' directly requires the Android APK.`
    };
  }
  const win = window.open(webUrl, "_blank", "noopener,noreferrer");
  return win
    ? { success: true, action: "openApp", message: `Opened ${appName}.` }
    : { success: false, action: "openApp", error: "Popup blocked." };
}

async function handleOpenUrl(rawUrl: string): Promise<ToolExecutionResult> {
  let candidate = rawUrl.trim();
  if (!/^https?:\/\//i.test(candidate)) candidate = "https://" + candidate;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return { success: false, action: "openUrl", error: "Invalid URL." };
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { success: false, action: "openUrl", error: "Unsafe URL protocol." };
  }
  if (isNativeAndroid()) {
    return await MayaNative.openUrl({ url: parsed.toString() });
  }
  const win = window.open(parsed.toString(), "_blank", "noopener,noreferrer");
  return win
    ? { success: true, action: "openUrl", message: `Opened ${parsed.hostname}` }
    : { success: false, action: "openUrl", error: "Popup blocked." };
}

async function handleMakeCall(rawNumber: string): Promise<ToolExecutionResult> {
  const cleaned = rawNumber.replace(/[^\d+]/g, "");
  if (cleaned.length < 3 || cleaned.length > 16) {
    return { success: false, action: "makeCall", error: "Invalid phone number." };
  }
  if (isNativeAndroid()) {
    return await MayaNative.makeCall({ phoneNumber: cleaned });
  }
  window.location.href = `tel:${cleaned}`;
  return { success: true, action: "makeCall", message: `Dialing ${cleaned}.` };
}

async function handleCallContact(contactName: string): Promise<ToolExecutionResult> {
  const cleanName = contactName.trim();
  if (!cleanName) {
    return { success: false, action: "callContact", error: "Empty contact name." };
  }
  if (isNativeAndroid()) {
    return await MayaNative.callContact({ contactName: cleanName });
  }
  return {
    success: false,
    action: "callContact",
    error: "Searching device contacts requires the installed Android APK."
  };
}

async function handleSendWhatsAppMessage(
  contactOrPhone: string,
  message: string
): Promise<ToolExecutionResult> {
  if (!message.trim()) {
    return {
      success: false,
      action: "sendWhatsAppMessage",
      error: "Message text cannot be empty."
    };
  }
  if (isNativeAndroid()) {
    return await MayaNative.sendWhatsAppMessage({
      contactOrPhone: contactOrPhone.trim(),
      message: message.trim()
    });
  }
  const digits = contactOrPhone.replace(/[^\d]/g, "");
  const url = digits
    ? `https://wa.me/${digits}?text=${encodeURIComponent(message)}`
    : `https://wa.me/?text=${encodeURIComponent(message)}`;
  const win = window.open(url, "_blank", "noopener,noreferrer");
  return win
    ? {
        success: true,
        action: "sendWhatsAppMessage",
        message: "Opened WhatsApp with message ready."
      }
    : { success: false, action: "sendWhatsAppMessage", error: "Popup blocked." };
}

async function handleSendSMS(
  contactOrPhone: string,
  message: string
): Promise<ToolExecutionResult> {
  if (isNativeAndroid()) {
    return await MayaNative.sendSMS({
      contactOrPhone: contactOrPhone.trim(),
      message: message.trim()
    });
  }
  const digits = contactOrPhone.replace(/[^\d+]/g, "");
  window.location.href = `sms:${digits}?body=${encodeURIComponent(message)}`;
  return {
    success: true,
    action: "sendSMS",
    message: "Opened SMS app with message."
  };
}

async function handleSendEmail(
  toEmail: string,
  subject: string,
  body: string
): Promise<ToolExecutionResult> {
  if (isNativeAndroid()) {
    return await MayaNative.sendEmail({
      toEmail: toEmail.trim(),
      subject: subject.trim(),
      body: body.trim()
    });
  }
  const mailto = `mailto:${encodeURIComponent(toEmail.trim())}?subject=${encodeURIComponent(
    subject
  )}&body=${encodeURIComponent(body)}`;
  window.location.href = mailto;
  return {
    success: true,
    action: "sendEmail",
    message: "Opened Email composer."
  };
}

async function handleSendVoiceMessage(
  targetApp: string
): Promise<ToolExecutionResult> {
  if (isNativeAndroid()) {
    return await MayaNative.sendVoiceMessage({
      targetApp: targetApp.trim().toLowerCase()
    });
  }
  return {
    success: false,
    action: "sendVoiceMessage",
    error: "Recording and sharing a voice note requires the Android APK."
  };
}

async function handleFlashlight(enable: boolean): Promise<ToolExecutionResult> {
  if (isNativeAndroid()) {
    return await MayaNative.toggleFlashlight({ enable });
  }
  const { macrodroidWebhook } = getEffectiveConfig();
  if (!macrodroidWebhook) {
    return {
      success: false,
      action: "toggleFlashlight",
      error: "Flashlight requires the Android APK (or MacroDroid Webhook)."
    };
  }
  await fetch(`${macrodroidWebhook}?action=${enable ? "torch_on" : "torch_off"}`);
  return {
    success: true,
    action: "toggleFlashlight",
    message: enable ? "Flashlight turned on." : "Flashlight turned off."
  };
}

async function handleSetAlarm(
  hour: number,
  minute: number,
  label: string
): Promise<ToolExecutionResult> {
  if (!isNativeAndroid()) {
    return {
      success: false,
      action: "setAlarm",
      error: "Setting phone alarms requires the installed Android APK."
    };
  }
  return await MayaNative.setAlarm({ hour, minute, label });
}

async function handleCopyToClipboard(text: string): Promise<ToolExecutionResult> {
  const clean = text.trim();
  if (!clean) {
    return { success: false, action: "copyToClipboard", error: "Nothing to copy." };
  }
  if (isNativeAndroid()) {
    return await MayaNative.copyToClipboard({ text: clean });
  }
  await navigator.clipboard.writeText(clean);
  return {
    success: true,
    action: "copyToClipboard",
    message: "Copied solution text to clipboard."
  };
}

async function handleReadClipboard(): Promise<ToolExecutionResult> {
  if (isNativeAndroid()) {
    return await MayaNative.readClipboard();
  }
  const txt = await navigator.clipboard.readText();
  return txt
    ? { success: true, action: "readClipboard", text: txt, message: "Read clipboard." }
    : { success: false, action: "readClipboard", error: "Clipboard is empty." };
}

async function handleOpenSpecificSetting(
  settingName: string
): Promise<ToolExecutionResult> {
  const clean = settingName.trim().toLowerCase();
  if (!isNativeAndroid()) {
    return {
      success: false,
      action: "openSpecificSetting",
      error: "Opening phone settings requires the Android APK."
    };
  }
  return await MayaNative.openSpecificSetting({ settingName: clean });
}

async function handleSearchYouTube(query: string): Promise<ToolExecutionResult> {
  const q = query.trim();
  if (!q) {
    return await handleOpenApp("youtube");
  }
  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
  return await handleOpenUrl(url);
}

async function handleNavigateMaps(
  destination: string
): Promise<ToolExecutionResult> {
  const dest = destination.trim();
  if (!dest) {
    return await handleOpenApp("maps");
  }
  const url = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(dest)}`;
  return await handleOpenUrl(url);
}
