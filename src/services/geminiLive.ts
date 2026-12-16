import { GoogleGenAI, Modality, Type, type Session } from "@google/genai";
import {
  getEffectiveConfig,
  getMayaSystemInstruction,
  type PersonalityMode
} from "../config/apiConfig";
import { AudioEngine } from "../audio/audioEngine";
import { executeDeviceTool, listLocalProjectFiles } from "./deviceBridge";
import { executeDeveloperTool, isDeveloperTool } from "./developerAgent";

export interface LiveSessionCallbacks {
  onConnected: () => void;
  onDisconnected: (reason?: string) => void;
  onError: (message: string) => void;
  onActionLog: (message: string) => void;
  onInterrupted: () => void;
  onUserTranscript?: (chunk: string) => void;
  onMayaTranscript?: (chunk: string) => void;
  onTurnComplete?: () => void;
}

const TOOL_DECLARATIONS = [
  {
    name: "listLocalFiles",
    description:
      "Lists all code files inside the user's selected local project folder on the phone.",
    parameters: { type: Type.OBJECT, properties: {} }
  },
  {
    name: "readLocalFile",
    description:
      "Reads the source code of a file inside the selected local project folder.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        filePath: {
          type: Type.STRING,
          description: "Relative path like src/App.tsx or index.html"
        }
      },
      required: ["filePath"]
    }
  },
  {
    name: "writeLocalFile",
    description:
      "Directly creates or overwrites a file in the selected local project folder.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        filePath: { type: Type.STRING, description: "Relative file path" },
        content: { type: Type.STRING, description: "Full file content to save" }
      },
      required: ["filePath", "content"]
    }
  },
  {
    name: "fixLocalCodeWithAI",
    description:
      "Reads a local project file, uses the dedicated AI code engineer to fix bugs or apply design/feature edits, and saves the file directly to disk.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        filePath: {
          type: Type.STRING,
          description: "Relative path to edit or create, e.g. src/App.tsx or index.html"
        },
        instruction: {
          type: Type.STRING,
          description: "Detailed description of what bug to fix or feature/design to build"
        }
      },
      required: ["filePath", "instruction"]
    }
  },
  {
    name: "githubListFiles",
    description: "Lists files inside the configured GitHub repository.",
    parameters: { type: Type.OBJECT, properties: {} }
  },
  {
    name: "githubReadFile",
    description: "Reads a file's code directly from the configured GitHub repository.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        filePath: { type: Type.STRING, description: "Path in GitHub repo" }
      },
      required: ["filePath"]
    }
  },
  {
    name: "githubEditCodeWithAI",
    description:
      "Reads a file from GitHub, fixes bugs or writes new code/design using the AI code engineer, and commits/saves it directly to GitHub.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        filePath: { type: Type.STRING, description: "Path in GitHub repo" },
        instruction: {
          type: Type.STRING,
          description: "What to fix, update, or design in this file"
        },
        commitMessage: {
          type: Type.STRING,
          description: "Short commit message (optional)"
        }
      },
      required: ["filePath", "instruction"]
    }
  },
  {
    name: "scanProjectBugs",
    description:
      "Scans the project structure and key files (local folder or GitHub) to find bugs, missing features, or problems and explains them clearly.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        source: {
          type: Type.STRING,
          description: "Either 'local', 'github', or 'auto'"
        },
        focus: {
          type: Type.STRING,
          description: "Optional specific file, error, or topic to focus on"
        }
      }
    }
  },
  {
    name: "openWhatsApp",
    description: "Opens WhatsApp on the user's phone or browser.",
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
    description: "Opens a safe https website URL.",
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
      "Searches device contacts by name and initiates a call if one exact contact matches.",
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
        message: { type: Type.STRING, description: "Text message to send" }
      },
      required: ["contactOrPhone", "message"]
    }
  },
  {
    name: "sendSMS",
    description: "Prepares an SMS text message to a contact or phone number.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        contactOrPhone: {
          type: Type.STRING,
          description: "Recipient contact name or phone number"
        },
        message: { type: Type.STRING, description: "SMS body text" }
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
        toEmail: { type: Type.STRING, description: "Recipient email address" },
        subject: { type: Type.STRING, description: "Email subject line" },
        body: { type: Type.STRING, description: "Email message body" }
      },
      required: ["subject", "body"]
    }
  },
  {
    name: "sendVoiceMessage",
    description:
      "Opens the native voice-note recorder so the user can record an audio clip and share it directly to WhatsApp or Telegram.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        targetApp: { type: Type.STRING, description: "whatsapp or telegram" }
      }
    }
  },
  {
    name: "toggleFlashlight",
    description: "Turns the Android phone flashlight/torch on or off.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        enable: { type: Type.BOOLEAN, description: "true for on, false for off" }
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
    name: "copyToClipboard",
    description: "Copies fixed code or solution text directly to the phone clipboard.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        text: { type: Type.STRING, description: "Exact text or code to copy" }
      },
      required: ["text"]
    }
  },
  {
    name: "readClipboard",
    description: "Reads text currently copied to the phone clipboard.",
    parameters: { type: Type.OBJECT, properties: {} }
  },
  {
    name: "openSpecificSetting",
    description:
      "Opens a specific Android settings page: wifi, bluetooth, display, battery, location, sound, apps, security, developer, network.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        settingName: { type: Type.STRING, description: "Setting section name" }
      },
      required: ["settingName"]
    }
  },
  {
    name: "searchYouTube",
    description: "Opens YouTube and searches for a video or song.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING, description: "YouTube search query" }
      },
      required: ["query"]
    }
  },
  {
    name: "navigateMaps",
    description: "Opens Google Maps navigation to a destination.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        destination: { type: Type.STRING, description: "Destination place" }
      },
      required: ["destination"]
    }
  },
  {
    name: "saveMemory",
    description:
      "Saves an important personal fact, reminder, name, or preference about the user.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        fact: { type: Type.STRING, description: "Concise fact to remember" }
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
      // কলের শুরুতেই লোকাল ফোল্ডারের ফাইল ও GitHub অবস্থা মায়াকে জানিয়ে দেওয়া
      const contextLines: string[] = [];
      try {
        const localInfo = await listLocalProjectFiles();
        if (localInfo.success) {
          const files = localInfo.files || [];
          contextLines.push(
            `Local Folder Connected: "${localInfo.folderName || "Project"}" (${files.length} files).`
          );
          contextLines.push(
            files.length > 0
              ? `Local Files: ${files.slice(0, 60).join(", ")}`
              : `Local Files: (Folder is currently empty — you can create new files directly using writeLocalFile or fixLocalCodeWithAI!)`
          );
        } else {
          contextLines.push("Local Folder: Not selected yet.");
        }
      } catch {
        contextLines.push("Local Folder: Not loaded.");
      }

      if (cfg.githubRepo && cfg.githubToken) {
        contextLines.push(`GitHub Repo Connected: ${cfg.githubRepo} (branch: ${cfg.githubBranch})`);
      } else {
        contextLines.push("GitHub Repo: Not configured in Settings.");
      }

      const ai = new GoogleGenAI({ apiKey: cfg.geminiApiKey });

      const tools: Array<Record<string, unknown>> = [
        { functionDeclarations: TOOL_DECLARATIONS }
      ];
      if (cfg.googleSearchEnabled) {
        tools.push({ googleSearch: {} });
      }

      const session = await ai.live.connect({
        model: cfg.geminiLiveModel,
        config: {
          responseModalities: [Modality.AUDIO],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          realtimeInputConfig: {
            automaticActivityDetection: {
              endOfSpeechSensitivity: "END_SENSITIVITY_HIGH" as never,
              silenceDurationMs: 400
            }
          },
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: cfg.voiceName || "Aoede"
              }
            }
          },
          systemInstruction: {
            parts: [{ text: getMayaSystemInstruction(mode, contextLines.join("\n")) }]
          },
          tools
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

  public sendVideoFrame(base64Jpeg: string): void {
    if (!this.session) return;
    try {
      this.session.sendRealtimeInput({
        video: {
          data: base64Jpeg,
          mimeType: "image/jpeg"
        }
      });
    } catch (err) {
      console.error("[GeminiLive] Failed sending video frame:", err);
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

      const inText = msg?.serverContent?.inputTranscription?.text;
      if (typeof inText === "string" && inText.length > 0) {
        this.callbacks.onUserTranscript?.(inText);
      }

      const outText = msg?.serverContent?.outputTranscription?.text;
      if (typeof outText === "string" && outText.length > 0) {
        this.callbacks.onMayaTranscript?.(outText);
      }

      if (msg?.serverContent?.turnComplete) {
        this.callbacks.onTurnComplete?.();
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
          this.callbacks.onActionLog(`⚡ মায়া কাজ করছে: ${call.name}`);
          const args = (call.args as Record<string, unknown>) || {};
          const result = isDeveloperTool(call.name)
            ? await executeDeveloperTool(call.name, args)
            : await executeDeviceTool(call.name, args);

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
