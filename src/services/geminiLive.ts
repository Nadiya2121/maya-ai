import { GoogleGenAI, Modality, Type, type Session } from "@google/genai";
import {
  getEffectiveConfig,
  getMayaSystemInstruction,
  type PersonalityMode
} from "../config/apiConfig";
import { AudioEngine } from "../audio/audioEngine";
import { executeDeviceTool, listLocalProjectFiles } from "./deviceBridge";
import { executeDeveloperTool, isDeveloperTool } from "./developerAgent";
import {
  triggerAndWatchDubbing,
  triggerAndWatchShortVideo,
  type DubLang,
  type MediaMode,
  type VideoJobUpdate
} from "./videoStudioService";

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
  onVideoUpdate?: (update: VideoJobUpdate) => void;
}

const TOOL_DECLARATIONS = [
  {
    name: "createShortVideo",
    description:
      "Creates a vertical 9:16 Bengali short MP4 video with Maya's natural voice. Set mediaMode to 'photo', 'video', 'movie', 'custom', or 'auto'.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        topic: {
          type: Type.STRING,
          description: "The news topic, movie name, or subject for the short video"
        },
        mediaMode: {
          type: Type.STRING,
          description: "One of: auto, photo, video, movie, custom"
        }
      },
      required: ["topic"]
    }
  },
  {
    name: "dubVideo",
    description:
      "Dubs a video from a Google Drive or direct MP4 URL into Bengali ('bn'), Hindi ('hi'), or English ('en') with matching male/female voices.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        videoUrl: {
          type: Type.STRING,
          description: "Google Drive share URL or direct MP4 URL"
        },
        targetLang: {
          type: Type.STRING,
          description: "Target dubbing language: bn, hi, or en"
        },
        addSubtitles: {
          type: Type.BOOLEAN,
          description: "Whether to burn subtitles into the video"
        },
        keepBgAudio: {
          type: Type.BOOLEAN,
          description: "Whether to keep faint original background music/sound"
        },
        title: {
          type: Type.STRING,
          description: "Short display title for the dubbed video"
        }
      },
      required: ["videoUrl"]
    }
  },
  {
    name: "openApp",
    description:
      "Opens an app: facebook, instagram, whatsapp, youtube, playstore, maps, chrome, spotify, telegram, camera, settings, gmail.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        appName: { type: Type.STRING, description: "Lowercase app name" }
      },
      required: ["appName"]
    }
  },
  {
    name: "goHome",
    description: "Goes back to Android Home Screen.",
    parameters: { type: Type.OBJECT, properties: {} }
  },
  {
    name: "openSpecificSetting",
    description:
      "Opens Android setting: wifi, bluetooth, display, battery, location, sound, apps, security, developer.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        settingName: { type: Type.STRING }
      },
      required: ["settingName"]
    }
  },
  {
    name: "openUrl",
    description: "Opens a website URL.",
    parameters: {
      type: Type.OBJECT,
      properties: { url: { type: Type.STRING } },
      required: ["url"]
    }
  },
  {
    name: "searchYouTube",
    description: "Searches YouTube for a video or song.",
    parameters: {
      type: Type.OBJECT,
      properties: { query: { type: Type.STRING } },
      required: ["query"]
    }
  },
  {
    name: "navigateMaps",
    description: "Opens Google Maps directions to a place.",
    parameters: {
      type: Type.OBJECT,
      properties: { destination: { type: Type.STRING } },
      required: ["destination"]
    }
  },
  {
    name: "callContact",
    description: "Calls a contact by name or phone number.",
    parameters: {
      type: Type.OBJECT,
      properties: { contactName: { type: Type.STRING } },
      required: ["contactName"]
    }
  },
  {
    name: "makeCall",
    description: "Calls a specific numeric phone number.",
    parameters: {
      type: Type.OBJECT,
      properties: { phoneNumber: { type: Type.STRING } },
      required: ["phoneNumber"]
    }
  },
  {
    name: "sendWhatsAppMessage",
    description: "Opens WhatsApp with a message for a contact or phone.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        contactOrPhone: { type: Type.STRING },
        message: { type: Type.STRING }
      },
      required: ["contactOrPhone", "message"]
    }
  },
  {
    name: "sendSMS",
    description: "Prepares an SMS message.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        contactOrPhone: { type: Type.STRING },
        message: { type: Type.STRING }
      },
      required: ["contactOrPhone", "message"]
    }
  },
  {
    name: "sendEmail",
    description: "Opens email composer with subject and body.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        toEmail: { type: Type.STRING },
        subject: { type: Type.STRING },
        body: { type: Type.STRING }
      },
      required: ["subject", "body"]
    }
  },
  {
    name: "sendVoiceMessage",
    description: "Records an audio voice clip and shares to WhatsApp/Telegram.",
    parameters: {
      type: Type.OBJECT,
      properties: { targetApp: { type: Type.STRING } }
    }
  },
  {
    name: "toggleFlashlight",
    description: "Turns phone torch on or off.",
    parameters: {
      type: Type.OBJECT,
      properties: { enable: { type: Type.BOOLEAN } },
      required: ["enable"]
    }
  },
  {
    name: "setAlarm",
    description: "Sets a phone alarm.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        hour: { type: Type.NUMBER },
        minute: { type: Type.NUMBER },
        label: { type: Type.STRING }
      },
      required: ["hour", "minute"]
    }
  },
  {
    name: "addTask",
    description: "Adds a task to Today Tasks.",
    parameters: {
      type: Type.OBJECT,
      properties: { title: { type: Type.STRING } },
      required: ["title"]
    }
  },
  {
    name: "completeTask",
    description: "Marks a task done.",
    parameters: {
      type: Type.OBJECT,
      properties: { query: { type: Type.STRING } },
      required: ["query"]
    }
  },
  {
    name: "saveMemory",
    description: "Saves an important personal fact about the user.",
    parameters: {
      type: Type.OBJECT,
      properties: { fact: { type: Type.STRING } },
      required: ["fact"]
    }
  },
  {
    name: "showResearchResult",
    description: "Shows formatted news, research, or summary in the UI card.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        content: { type: Type.STRING }
      },
      required: ["title", "content"]
    }
  },
  {
    name: "scanProjectBugs",
    description:
      "Scans local folder or GitHub project files to find bugs or inspect code.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        source: { type: Type.STRING },
        focus: { type: Type.STRING }
      }
    }
  },
  {
    name: "readLocalFile",
    description: "Reads a file in the local project folder.",
    parameters: {
      type: Type.OBJECT,
      properties: { filePath: { type: Type.STRING } },
      required: ["filePath"]
    }
  },
  {
    name: "fixLocalCodeWithAI",
    description:
      "Creates, edits, or fixes a file in the local project folder and saves it to disk.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        filePath: { type: Type.STRING },
        instruction: { type: Type.STRING }
      },
      required: ["filePath", "instruction"]
    }
  },
  {
    name: "githubEditCodeWithAI",
    description: "Edits/fixes a file in GitHub and commits/saves it directly.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        filePath: { type: Type.STRING },
        instruction: { type: Type.STRING },
        commitMessage: { type: Type.STRING }
      },
      required: ["filePath", "instruction"]
    }
  },
  {
    name: "copyToClipboard",
    description: "Copies text/code to clipboard.",
    parameters: {
      type: Type.OBJECT,
      properties: { text: { type: Type.STRING } },
      required: ["text"]
    }
  }
];

export class GeminiLiveService {
  private session: Session | null = null;
  private isConnecting = false;
  private audioEngine: AudioEngine;
  private callbacks: LiveSessionCallbacks;
  private receivedAnyServerMsg = false;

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

    const disableZeroThink =
      localStorage.getItem("maya_disable_zero_think") === "true";

    await this.openLiveSession(mode, !disableZeroThink);
  }

  private async openLiveSession(
    mode: PersonalityMode,
    useZeroThinking: boolean
  ): Promise<void> {
    const cfg = getEffectiveConfig();
    this.isConnecting = true;
    this.receivedAnyServerMsg = false;

    try {
      const contextLines: string[] = [];
      try {
        const localInfo = await listLocalProjectFiles();
        if (localInfo.success) {
          const files = localInfo.files || [];
          contextLines.push(
            `Folder: "${localInfo.folderName || "Project"}" (${files.length} files: ${
              files.length > 0 ? files.slice(0, 30).join(", ") : "empty"
            })`
          );
        }
      } catch {}

      if (cfg.githubRepo) {
        contextLines.push(`GitHub: ${cfg.githubRepo} (${cfg.githubBranch})`);
      }
      if (cfg.githubVideoRepo && cfg.githubToken) {
        contextLines.push(`Video Studio & Dubbing Ready: ${cfg.githubVideoRepo}`);
      }

      const ai = new GoogleGenAI({ apiKey: cfg.geminiApiKey });
      const tools: Array<Record<string, unknown>> = [
        { functionDeclarations: TOOL_DECLARATIONS }
      ];
      if (cfg.googleSearchEnabled) {
        tools.push({ googleSearch: {} });
      }

      const liveConfig: Record<string, unknown> = {
        responseModalities: [Modality.AUDIO],
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        realtimeInputConfig: {
          automaticActivityDetection: {
            startOfSpeechSensitivity: "START_SENSITIVITY_HIGH",
            endOfSpeechSensitivity: "END_SENSITIVITY_HIGH",
            silenceDurationMs: 250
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
      };

      if (useZeroThinking) {
        liveConfig.thinkingConfig = { thinkingBudget: 0 };
      }

      const session = await ai.live.connect({
        model: cfg.geminiLiveModel,
        config: liveConfig as never,
        callbacks: {
          onopen: () => {
            this.isConnecting = false;
            this.callbacks.onConnected();
          },
          onmessage: (msg) => {
            this.receivedAnyServerMsg = true;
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

            if (useZeroThinking && !this.receivedAnyServerMsg) {
              localStorage.setItem("maya_disable_zero_think", "true");
              void this.openLiveSession(mode, false);
              return;
            }
            this.callbacks.onDisconnected(ev?.reason);
          }
        }
      });

      this.session = session;
    } catch (err) {
      this.isConnecting = false;
      this.session = null;
      if (useZeroThinking) {
        localStorage.setItem("maya_disable_zero_think", "true");
        await this.openLiveSession(mode, false);
        return;
      }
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
    } catch {}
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

          if (call.name === "createShortVideo") {
            const topic = String(args.topic || "আজকের গুরুত্বপূর্ণ খবর");
            const rawMode = String(args.mediaMode || "auto").toLowerCase();
            const mediaMode: MediaMode =
              rawMode === "photo" ||
              rawMode === "video" ||
              rawMode === "movie" ||
              rawMode === "custom"
                ? rawMode
                : "auto";

            const res = await triggerAndWatchShortVideo(topic, mediaMode, (u) => {
              this.callbacks.onVideoUpdate?.(u);
            });
            this.callbacks.onActionLog(
              res.success ? `🎬 ${res.message}` : `⚠️ ${res.error}`
            );
            responses.push({
              id: call.id,
              name: call.name,
              response: { result: res }
            });
            continue;
          }

          if (call.name === "dubVideo") {
            const rawLang = String(args.targetLang || "bn").toLowerCase();
            const targetLang: DubLang =
              rawLang === "hi" || rawLang === "en" ? rawLang : "bn";
            const res = await triggerAndWatchDubbing(
              {
                videoUrl: String(args.videoUrl || ""),
                targetLang,
                addSubtitles: args.addSubtitles !== false,
                keepBgAudio: args.keepBgAudio !== false,
                title: String(args.title || "Maya Dubbed Video")
              },
              (u) => this.callbacks.onVideoUpdate?.(u)
            );
            this.callbacks.onActionLog(
              res.success ? `🎙️ ${res.message}` : `⚠️ ${res.error}`
            );
            responses.push({
              id: call.id,
              name: call.name,
              response: { result: res }
            });
            continue;
          }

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
              response: { result: { success: true, message: "Displayed." } }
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
