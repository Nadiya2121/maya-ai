import { GoogleGenAI, Modality, Type, type Session } from "@google/genai";
import {
  getEffectiveConfig,
  getMayaSystemInstruction,
  type PersonalityMode
} from "../config/apiConfig";
import { AudioEngine } from "../audio/audioEngine";
import { executeDeviceTool } from "./deviceBridge";

export interface LiveSessionCallbacks {
  onConnected: () => void;
  onDisconnected: (reason?: string) => void;
  onError: (message: string) => void;
  onActionLog: (message: string) => void;
  onInterrupted: () => void;
}

const TOOL_DECLARATIONS = [
  {
    name: "openWhatsApp",
    description:
      "Opens WhatsApp on the user's phone or browser when the user asks to launch WhatsApp.",
    parameters: { type: Type.OBJECT, properties: {} }
  },
  {
    name: "openApp",
    description:
      "Opens an allowed application: youtube, whatsapp, instagram, facebook, maps, chrome, spotify, telegram, camera, settings, or gmail.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        appName: { type: Type.STRING, description: "Lowercase app name" }
      },
      required: ["appName"]
    }
  },
  {
    name: "openUrl",
    description: "Opens a safe https website or Google search URL.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        url: { type: Type.STRING, description: "Valid http/https URL" }
      },
      required: ["url"]
    }
  },
  {
    name: "makeCall",
    description: "Calls or opens dialer for a spoken phone number.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        phoneNumber: { type: Type.STRING, description: "Phone number digits" }
      },
      required: ["phoneNumber"]
    }
  },
  {
    name: "callContact",
    description:
      "Searches device contacts by name (e.g. Mom, Dad, Rahul) and initiates a call if one exact contact matches.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        contactName: { type: Type.STRING, description: "Contact name" }
      },
      required: ["contactName"]
    }
  },
  {
    name: "sendWhatsAppMessage",
    description:
      "Prepares and opens WhatsApp with a message for a contact name or phone number.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        contactOrPhone: {
          type: Type.STRING,
          description: "Recipient contact name or phone number"
        },
        message: {
          type: Type.STRING,
          description: "The text message to send"
        }
      },
      required: ["contactOrPhone", "message"]
    }
  },
  {
    name: "sendSMS",
    description:
      "Prepares an SMS text message to a contact name or phone number.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        contactOrPhone: {
          type: Type.STRING,
          description: "Recipient contact name or phone number"
        },
        message: {
          type: Type.STRING,
          description: "SMS body text"
        }
      },
      required: ["contactOrPhone", "message"]
    }
  },
  {
    name: "sendEmail",
    description:
      "Writes and opens an email composer with recipient, subject, and body.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        toEmail: {
          type: Type.STRING,
          description: "Recipient email address (can be empty if user will pick in Gmail)"
        },
        subject: { type: Type.STRING, description: "Email subject line" },
        body: { type: Type.STRING, description: "Full email message body" }
      },
      required: ["subject", "body"]
    }
  },
  {
    name: "sendVoiceMessage",
    description:
      "Opens the native voice-note recorder on the phone so the user can record an audio clip and share it directly to WhatsApp or Telegram.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        targetApp: {
          type: Type.STRING,
          description: "Target messaging app such as whatsapp or telegram"
        }
      }
    }
  },
  {
    name: "toggleFlashlight",
    description: "Turns the Android phone flashlight/torch on or off.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        enable: {
          type: Type.BOOLEAN,
          description: "true to turn torch on, false to turn off"
        }
      },
      required: ["enable"]
    }
  },
  {
    name: "setAlarm",
    description: "Sets an alarm on the Android phone.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        hour: { type: Type.NUMBER, description: "Hour in 24-hour format (0-23)" },
        minute: { type: Type.NUMBER, description: "Minute (0-59)" },
        label: { type: Type.STRING, description: "Optional alarm label" }
      },
      required: ["hour", "minute"]
    }
  },
  {
    name: "readNotifications",
    description:
      "Reads recent incoming phone notifications (WhatsApp, Messenger, SMS) captured by the notification listener.",
    parameters: { type: Type.OBJECT, properties: {} }
  },
  {
    name: "toggleFloatingBubble",
    description: "Shows or hides the floating Maya overlay button on screen.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        enable: { type: Type.BOOLEAN, description: "true to show, false to hide" }
      },
      required: ["enable"]
    }
  },
  {
    name: "saveMemory",
    description:
      "Saves an important personal fact, reminder, name, or preference about the user to permanent local memory.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        fact: {
          type: Type.STRING,
          description: "Concise fact to remember about the user"
        }
      },
      required: ["fact"]
    }
  }
];

export class GeminiLiveService {
  private session: Session | null = null;
  private isConnecting = false;
  private audioEngine: AudioEngine;
  private callbacks: LiveSessionCallbacks;

  constructor(audioEngine: AudioEngine, callbacks: LiveSessionCallbacks) {
    this.audioEngine = audioEngine;
    this.callbacks = callbacks;
  }

  public isConnected(): boolean {
    return this.session !== null;
  }

  public async connect(mode: PersonalityMode): Promise<void> {
    if (this.session || this.isConnecting) return;

    const cfg = getEffectiveConfig();
    if (!cfg.geminiApiKey) {
      throw new Error(
        "Gemini API Key বসানো নেই! উপরের ⚙️ Settings থেকে আপনার ফ্রি Gemini API Key সেভ করুন।"
      );
    }

    this.isConnecting = true;
    try {
      const ai = new GoogleGenAI({ apiKey: cfg.geminiApiKey });

      const session = await ai.live.connect({
        model: cfg.geminiLiveModel,
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: cfg.voiceName || "Aoede"
              }
            }
          },
          systemInstruction: {
            parts: [{ text: getMayaSystemInstruction(mode) }]
          },
          tools: [{ functionDeclarations: TOOL_DECLARATIONS }]
        },
        callbacks: {
          onopen: () => {
            console.log("[GeminiLive] Connected!");
            this.isConnecting = false;
            this.callbacks.onConnected();
          },
          onmessage: (msg) => {
            void this.handleServerMessage(msg);
          },
          onerror: (err) => {
            console.error("[GeminiLive] Error:", err);
            this.isConnecting = false;
            this.callbacks.onError(
              err instanceof Error
                ? err.message
                : "Gemini Live কানেকশনে সমস্যা হয়েছে।"
            );
          },
          onclose: (ev) => {
            console.log("[GeminiLive] Closed:", ev?.reason || "closed");
            this.session = null;
            this.isConnecting = false;
            this.audioEngine.clearPlaybackQueue();
            this.callbacks.onDisconnected(ev?.reason);
          }
        }
      });

      this.session = session;
    } catch (err) {
      this.isConnecting = false;
      this.session = null;
      throw err;
    }
  }

  public sendPcmChunk(base64Pcm: string): void {
    if (!this.session) return;
    try {
      this.session.sendRealtimeInput({
        audio: {
          data: base64Pcm,
          mimeType: "audio/pcm;rate=16000"
        }
      });
    } catch (err) {
      console.error("[GeminiLive] Failed sending PCM chunk:", err);
    }
  }

  public disconnect(): void {
    this.isConnecting = false;
    this.audioEngine.clearPlaybackQueue();
    if (this.session) {
      try {
        this.session.close();
      } catch {}
      this.session = null;
    }
  }

  private async handleServerMessage(msg: any): Promise<void> {
    try {
      if (msg?.serverContent?.interrupted) {
        this.audioEngine.clearPlaybackQueue();
        this.callbacks.onInterrupted();
        return;
      }

      const parts = msg?.serverContent?.modelTurn?.parts;
      if (Array.isArray(parts)) {
        for (const part of parts) {
          const inlineData = part?.inlineData;
          if (inlineData?.data) {
            const mimeType: string =
              inlineData.mimeType || "audio/pcm;rate=24000";
            await this.audioEngine.enqueuePcmAudio(inlineData.data, mimeType);
          }
        }
      }

      const functionCalls = msg?.toolCall?.functionCalls;
      if (Array.isArray(functionCalls) && functionCalls.length > 0) {
        const responses = [];
        for (const call of functionCalls) {
          this.callbacks.onActionLog(`⚡ অ্যাকশন: ${call.name}`);
          const result = await executeDeviceTool(
            call.name,
            (call.args as Record<string, unknown>) || {}
          );
          this.callbacks.onActionLog(
            result.success
              ? `✅ ${result.message || call.name}`
              : `⚠️ ${result.error || "অ্যাকশন ব্যর্থ"}`
          );

          responses.push({
            id: call.id,
            name: call.name,
            response: { result }
          });
        }

        if (this.session) {
          this.session.sendToolResponse({
            functionResponses: responses
          });
        }
      }
    } catch (err) {
      console.error("[GeminiLive] Message parse error:", err);
    }
  }
}
