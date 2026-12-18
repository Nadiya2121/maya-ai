import { GoogleGenAI, Modality, Type, type Session } from "@google/genai";
import {
  getEffectiveConfig,
  getMayaSystemInstruction,
  type PersonalityMode
} from "../config/apiConfig";
import { AudioEngine } from "../audio/audioEngine";
import { executeDeviceTool, listLocalProjectFiles } from "./deviceBridge";
import { executeDeveloperTool, isDeveloperTool } from "./developerAgent";

export interface ResearchResultItem {
  title: string;
  content: string;
  time: string;
}

export interface LiveSessionCallbacks {
  onConnected: () => void;
  onDisconnected: (reason?: string) => void;
  onError: (message: string) => void;
  onActionLog: (message: string) => void;
  onInterrupted: () => void;
  onUserTranscript?: (chunk: string) => void;
  onMayaTranscript?: (chunk: string) => void;
  onTurnComplete?: () => void;
  onTasksChanged?: () => void;
  onResearchResult?: (item: ResearchResultItem) => void;
}

const TOOL_DECLARATIONS = [
  {
    name: "goHome",
    description:
      "Takes the Android phone back to the Home Screen / launcher immediately.",
    parameters: { type: Type.OBJECT, properties: {} }
  },
  {
    name: "addTask",
    description: "Adds a new task to the user's Today Tasks list.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING, description: "Short task description" }
      },
      required: ["title"]
    }
  },
  {
    name: "completeTask",
    description: "Marks a task as completed/done in Today Tasks.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING, description: "Task title or keyword" }
      },
      required: ["query"]
    }
  },
  {
    name: "listTasks",
    description: "Lists all open pending tasks for today.",
    parameters: { type: Type.OBJECT, properties: {} }
  },
  {
    name: "showResearchResult",
    description:
      "Displays structured news, deep research, or code summary inside the on-screen Research Results card.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING, description: "Headline or title" },
        content: {
          type: Type.STRING,
          description: "Formatted bullet points, news highlights, or summary"
        }
      },
      required: ["title", "content"]
    }
  },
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
        filePath: { type: Type.STRING, description: "Relative file path" }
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
        content: { type: Type.STRING, description: "Full file content" }
      },
      required: ["filePath", "content"]
    }
  },
  {
    name: "fixLocalCodeWithAI",
    description:
      "Reads a local project file, fixes bugs or writes/designs code via AI code engineer, and saves the file directly to disk.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        filePath: { type: Type.STRING, description: "Relative file path" },
        instruction: { type: Type.STRING, description: "Fix or feature request" }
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
    description: "Reads a file's code directly from the GitHub repository.",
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
      "Reads a file from GitHub, fixes bugs or writes code via AI code engineer, and commits/saves it directly to GitHub.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        filePath: { type: Type.STRING, description: "Path in GitHub repo" },
        instruction: { type: Type.STRING, description: "What to fix or add" },
        commitMessage: { type: Type.STRING, description: "Optional commit note" }
      },
      required: ["filePath", "instruction"]
    }
  },
  {
    name: "scanProjectBugs",
    description:
      "Scans the project files (local folder or GitHub) to find bugs or problems and summarizes them.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        source: { type: Type.STRING, description: "'local', 'github', or 'auto'" },
        focus: { type: Type.STRING, description: "Optional file or topic focus" }
      }
    }
  },
  {
    name: "openWhatsApp",
    description: "Opens WhatsApp on the user's phone.",
    parameters: { type: Type.OBJECT, properties: {} }
  },
  {
    name: "openApp",
    description:
      "Opens an allowed app: facebook, instagram, whatsapp, youtube, playstore, maps, chrome, spotify, telegram, camera, settings, or gmail.",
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
        contactOrPhone: { type: Type.STRING, description: "Contact or phone" },
        message: { type: Type.STRING, description: "Message text" }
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
        contactOrPhone: { type: Type.STRING, description: "Contact or phone" },
        message: { type: Type.STRING, description: "SMS text" }
      },
      required: ["contactOrPhone", "message"]
    }
  },
  {
    name: "sendEmail",
    description: "Writes and opens an email composer.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        toEmail: { type: Type.STRING, description: "Recipient email" },
        subject: { type: Type.STRING, description: "Subject" },
        body: { type: Type.STRING, description: "Body" }
      },
      required: ["subject", "body"]
    }
  },
  {
    name: "sendVoiceMessage",
    description:
      "Opens the native voice-note recorder so the user can record and share an audio clip to WhatsApp or Telegram.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        targetApp: { type: Type.STRING, description: "whatsapp or telegram" }
      }
    }
  },
  {
    name: "toggleFlashlight",
    description: "Turns the phone flashlight/torch on or off.",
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
        hour: { type: Type.NUMBER, description: "Hour 0-23" },
        minute: { type: Type.NUMBER, description: "Minute 0-59" },
        label: { type: Type.STRING, description: "Optional label" }
      },
      required: ["hour", "minute"]
    }
  },
  {
    name: "toggleFloatingBubble",
    description: "Shows or hides the floating Maya HUD overlay.",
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
    description: "Copies text or fixed code to the phone clipboard.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        text: { type: Type.STRING, description: "Text to copy" }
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
        query: { type: Type.STRING, description: "Search query" }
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
    description: "Saves an important personal fact or preference about the user.",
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
        "Gemini API Key বসানো নেই! SETTING বাটন থেকে আপনার ফ্রি Gemini API Key সেভ করুন।"
      );
    }

    this.isConnecting = true;
    try {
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
              : `Local Files: (Folder is currently empty — ready to create new files!)`
          );
        } else {
          contextLines.push("Local Folder: Not selected yet.");
        }
      } catch {
        contextLines.push("Local Folder: Not loaded.");
      }

      if (cfg.githubRepo && cfg.githubToken) {
        contextLines.push(
          `GitHub Repo Connected: ${cfg.githubRepo} (branch: ${cfg.githubBranch})`
        );
      } else if (cfg.githubRepo) {
        contextLines.push(
          `Public GitHub Repo (Read-Only): ${cfg.githubRepo}`
        );
      } else {
        contextLines.push("GitHub Repo: Not configured.");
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
              silenceDurationMs: 360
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
            parts: [
              { text: getMayaSystemInstruction(mode, contextLines.join("\n")) }
            ]
          },
          tools
        },
        callbacks: {
          onopen: () => {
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
    } catch {}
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
    } catch {}
  }

  public sendTextMessage(text: string): void {
    if (!this.session || !text.trim()) return;
    try {
      this.session.sendClientContent({
        turns: [{ role: "user", parts: [{ text: text.trim() }] }],
        turnComplete: true
      });
    } catch (err) {
      console.error("[GeminiLive] Failed sending text message:", err);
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
          this.callbacks.onActionLog(`⚡ ${call.name}`);
          const args = (call.args as Record<string, unknown>) || {};

          if (call.name === "showResearchResult") {
            const title = String(args.title || "Research Result");
            const content = String(args.content || "");
            this.callbacks.onResearchResult?.({
              title,
              content,
              time: new Date().toLocaleTimeString("bn-BD", {
                hour: "2-digit",
                minute: "2-digit"
              })
            });
            responses.push({
              id: call.id,
              name: call.name,
              response: { result: { success: true, message: "Displayed on screen." } }
            });
            continue;
          }

          const result = isDeveloperTool(call.name)
            ? await executeDeveloperTool(call.name, args)
            : await executeDeviceTool(call.name, args);

          if (call.name === "addTask" || call.name === "completeTask") {
            this.callbacks.onTasksChanged?.();
          }

          if (
            result.success &&
            (call.name === "scanProjectBugs" ||
              call.name === "fixLocalCodeWithAI" ||
              call.name === "githubEditCodeWithAI") &&
            result.message
          ) {
            this.callbacks.onResearchResult?.({
              title: `💻 ${call.name}`,
              content: result.message,
              time: new Date().toLocaleTimeString("bn-BD", {
                hour: "2-digit",
                minute: "2-digit"
              })
            });
          }

          this.callbacks.onActionLog(
            result.success
              ? `✅ ${result.message || call.name}`
              : `⚠️ ${result.error || "ব্যর্থ"}`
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
