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
      "Opens WhatsApp on the user's phone or browser when the user asks to open or launch WhatsApp.",
    parameters: {
      type: Type.OBJECT,
      properties: {}
    }
  },
  {
    name: "openApp",
    description:
      "Opens a supported allowed application such as youtube, whatsapp, instagram, facebook, maps, chrome, spotify, telegram, camera, or settings.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        appName: {
          type: Type.STRING,
          description: "Lowercase name of the app, e.g. youtube, instagram, maps"
        }
      },
      required: ["appName"]
    }
  },
  {
    name: "openUrl",
    description: "Opens a safe website URL requested by the user.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        url: {
          type: Type.STRING,
          description: "The website URL to open, e.g. https://google.com"
        }
      },
      required: ["url"]
    }
  },
  {
    name: "makeCall",
    description:
      "Starts a phone call or opens the dialer for a specific phone number spoken by the user.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        phoneNumber: {
          type: Type.STRING,
          description: "Phone number digits (with optional + country code)"
        }
      },
      required: ["phoneNumber"]
    }
  },
  {
    name: "callContact",
    description:
      "Searches device contacts by name (e.g., Mom, Dad, Rahul) and initiates a call if exactly one contact matches.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        contactName: {
          type: Type.STRING,
          description: "Name of the contact to search and call"
        }
      },
      required: ["contactName"]
    }
  },
  {
    name: "toggleFlashlight",
    description:
      "Turns the phone flashlight/torch on or off when MacroDroid webhook is configured.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        enable: {
          type: Type.BOOLEAN,
          description: "true to turn on torch, false to turn off"
        }
      },
      required: ["enable"]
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
    if (this.session || this.isConnecting) {
      console.warn("[GeminiLive] Session already active or connecting.");
      return;
    }

    const cfg = getEffectiveConfig();
    if (!cfg.geminiApiKey) {
      throw new Error(
        "Gemini API Key বসানো নেই! উপরের ⚙️ Settings থেকে আপনার ফ্রি Gemini API Key সেভ করুন।"
      );
    }

    this.isConnecting = true;
    console.log(
      `[GeminiLive] Connecting to model: ${cfg.geminiLiveModel} (voice: ${cfg.voiceName}, mode: ${mode})`
    );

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
            console.log("[GeminiLive] Gemini Live session connected!");
            this.isConnecting = false;
            this.callbacks.onConnected();
          },
          onmessage: (msg) => {
            void this.handleServerMessage(msg);
          },
          onerror: (err) => {
            console.error("[GeminiLive] Session error:", err);
            this.isConnecting = false;
            const errMsg =
              err instanceof Error
                ? err.message
                : "Gemini Live কানেকশনে সমস্যা হয়েছে।";
            this.callbacks.onError(errMsg);
          },
          onclose: (ev) => {
            console.log("[GeminiLive] Session closed:", ev?.reason || "closed");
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
      } catch (err) {
        console.warn("[GeminiLive] Error closing session:", err);
      }
      this.session = null;
    }
  }

  private async handleServerMessage(msg: any): Promise<void> {
    try {
      // ১. ইন্টারাপশন হ্যান্ডলিং (ইউজার কথা বললে মায়ার পুরোনো কথা থামানো)
      if (msg?.serverContent?.interrupted) {
        console.log("[GeminiLive] Interruption detected — clearing playback");
        this.audioEngine.clearPlaybackQueue();
        this.callbacks.onInterrupted();
        return;
      }

      // ২. অডিও চাঙ্ক রিসিভ ও প্লেব্যাক কিউ
      const parts = msg?.serverContent?.modelTurn?.parts;
      if (Array.isArray(parts)) {
        for (const part of parts) {
          const inlineData = part?.inlineData;
          if (inlineData?.data) {
            const mimeType: string = inlineData.mimeType || "audio/pcm;rate=24000";
            console.log(
              `[GeminiLive] Audio chunk received | mime=${mimeType} | b64len=${inlineData.data.length}`
            );
            await this.audioEngine.enqueuePcmAudio(inlineData.data, mimeType);
          }
        }
      }

      // ৩. টুল / ফাংশন কলিং (WhatsApp, Call, Contacts, App Open)
      const functionCalls = msg?.toolCall?.functionCalls;
      if (Array.isArray(functionCalls) && functionCalls.length > 0) {
        const responses = [];
        for (const call of functionCalls) {
          this.callbacks.onActionLog(`⚡ অ্যাকশন: ${call.name}`);
          const result = await executeDeviceTool(
            call.name,
            (call.args as Record<string, unknown>) || {}
          );
          console.log(`[GeminiLive] Tool '${call.name}' result:`, result);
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
      console.error("[GeminiLive] Error processing server message:", err);
    }
  }
}
