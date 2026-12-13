import { Capacitor, registerPlugin } from "@capacitor/core";
import { getEffectiveConfig } from "../config/apiConfig";

export interface ToolExecutionResult {
  success: boolean;
  action: string;
  message?: string;
  error?: string;
  contacts?: Array<{ name: string; phone: string }>;
}

interface MayaNativePlugin {
  openWhatsApp(): Promise<ToolExecutionResult>;
  openApp(options: { appName: string }): Promise<ToolExecutionResult>;
  openUrl(options: { url: string }): Promise<ToolExecutionResult>;
  makeCall(options: { phoneNumber: string }): Promise<ToolExecutionResult>;
  callContact(options: { contactName: string }): Promise<ToolExecutionResult>;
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
  "settings"
];

const WEB_APP_URLS: Record<string, string> = {
  whatsapp: "https://wa.me/",
  youtube: "https://www.youtube.com",
  instagram: "https://www.instagram.com",
  facebook: "https://www.facebook.com",
  maps: "https://maps.google.com",
  spotify: "https://open.spotify.com",
  telegram: "https://web.telegram.org"
};

export function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";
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

      case "toggleFlashlight":
        return await handleFlashlight(Boolean(args.enable));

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
    return {
      success: false,
      action: toolName,
      error: msg
    };
  }
}

async function handleOpenWhatsApp(): Promise<ToolExecutionResult> {
  if (isNativeAndroid()) {
    return await MayaNative.openWhatsApp();
  }
  const win = window.open("https://wa.me/", "_blank", "noopener,noreferrer");
  if (!win) {
    return {
      success: false,
      action: "openWhatsApp",
      error: "Browser popup blocked opening WhatsApp link."
    };
  }
  return {
    success: true,
    action: "openWhatsApp",
    message: "Opened WhatsApp web/deep link in browser."
  };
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

  if (isNativeAndroid()) {
    return await MayaNative.openApp({ appName });
  }

  const webUrl = WEB_APP_URLS[appName];
  if (!webUrl) {
    return {
      success: false,
      action: "openApp",
      error: `Opening '${appName}' directly requires the Android APK; not supported in a browser.`
    };
  }

  const win = window.open(webUrl, "_blank", "noopener,noreferrer");
  if (!win) {
    return {
      success: false,
      action: "openApp",
      error: `Popup blocked while opening ${appName}.`
    };
  }
  return {
    success: true,
    action: "openApp",
    message: `Opened ${appName} in browser.`
  };
}

async function handleOpenUrl(rawUrl: string): Promise<ToolExecutionResult> {
  let candidate = rawUrl.trim();
  if (!/^https?:\/\//i.test(candidate)) {
    candidate = "https://" + candidate;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return { success: false, action: "openUrl", error: "Invalid URL format." };
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return {
      success: false,
      action: "openUrl",
      error: "Blocked unsafe URL protocol."
    };
  }

  if (isNativeAndroid()) {
    return await MayaNative.openUrl({ url: parsed.toString() });
  }

  const win = window.open(parsed.toString(), "_blank", "noopener,noreferrer");
  if (!win) {
    return {
      success: false,
      action: "openUrl",
      error: "Browser blocked opening the website popup."
    };
  }
  return {
    success: true,
    action: "openUrl",
    message: `Opened ${parsed.hostname}`
  };
}

async function handleMakeCall(rawNumber: string): Promise<ToolExecutionResult> {
  const cleaned = rawNumber.replace(/[^\d+]/g, "");
  if (cleaned.length < 3 || cleaned.length > 16) {
    return {
      success: false,
      action: "makeCall",
      error: "Invalid phone number."
    };
  }

  if (isNativeAndroid()) {
    return await MayaNative.makeCall({ phoneNumber: cleaned });
  }

  window.location.href = `tel:${cleaned}`;
  return {
    success: true,
    action: "makeCall",
    message: `Opened dialer for ${cleaned}.`
  };
}

async function handleCallContact(
  contactName: string
): Promise<ToolExecutionResult> {
  const cleanName = contactName.trim();
  if (!cleanName) {
    return {
      success: false,
      action: "callContact",
      error: "Contact name was empty."
    };
  }

  if (isNativeAndroid()) {
    return await MayaNative.callContact({ contactName: cleanName });
  }

  return {
    success: false,
    action: "callContact",
    error:
      "Searching phone contacts requires the installed Android APK with Contacts permission; a normal web browser cannot read your contacts."
  };
}

async function handleFlashlight(enable: boolean): Promise<ToolExecutionResult> {
  const { macrodroidWebhook } = getEffectiveConfig();
  if (!macrodroidWebhook) {
    return {
      success: false,
      action: "toggleFlashlight",
      error: "MacroDroid Webhook URL is not configured in Settings."
    };
  }

  const action = enable ? "torch_on" : "torch_off";
  await fetch(`${macrodroidWebhook}?action=${action}`);
  return {
    success: true,
    action: "toggleFlashlight",
    message: enable ? "Flashlight turned on." : "Flashlight turned off."
  };
}
