// ============================================================================
// Pro Real-Time Web Audio Engine (16kHz PCM Mic In + 24kHz PCM Queue Out)
// ============================================================================

export class AudioEngine {
  private outputCtx: AudioContext | null = null;
  private gainNode: GainNode | null = null;
  private outputAnalyser: AnalyserNode | null = null;
  private outputFreqData: Uint8Array | null = null;

  private activeSources = new Set<AudioBufferSourceNode>();
  private nextPlayTime = 0;
  private onPlaybackStateChange?: (isPlaying: boolean) => void;

  private inputCtx: AudioContext | null = null;
  private micStream: MediaStream | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private scriptProcessor: ScriptProcessorNode | null = null;
  private micAnalyser: AnalyserNode | null = null;
  private micTimeData: Uint8Array | null = null;

  constructor(onPlaybackStateChange?: (isPlaying: boolean) => void) {
    this.onPlaybackStateChange = onPlaybackStateChange;
  }

  /**
   * প্রথম ইউজার ক্লিকে AudioContext তৈরি ও resume করে (Android Chrome Autoplay ফিক্স)
   */
  public async initAndResumeOutput(): Promise<AudioContext> {
    if (!this.outputCtx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      this.outputCtx = new AudioCtx();
      this.gainNode = this.outputCtx.createGain();
      this.gainNode.gain.value = 1.0;

      this.outputAnalyser = this.outputCtx.createAnalyser();
      this.outputAnalyser.fftSize = 64;
      this.outputFreqData = new Uint8Array(
        this.outputAnalyser.frequencyBinCount
      );

      this.gainNode.connect(this.outputAnalyser);
      this.outputAnalyser.connect(this.outputCtx.destination);
      console.log("[AudioEngine] Output AudioContext created:", this.outputCtx.state);
    }

    if (this.outputCtx.state === "suspended") {
      await this.outputCtx.resume();
      console.log("[AudioEngine] Output AudioContext resumed:", this.outputCtx.state);
    }

    if (this.outputCtx.state !== "running") {
      throw new Error(`AudioContext running নয় (state: ${this.outputCtx.state})`);
    }

    return this.outputCtx;
  }

  /**
   * ডায়াগনস্টিক: 440Hz টেস্ট টোন (একই AudioContext ও GainNode দিয়ে)
   */
  public async playTestTone440Hz(): Promise<void> {
    const ctx = await this.initAndResumeOutput();
    if (!this.gainNode) throw new Error("GainNode প্রস্তুত নয়");

    const duration = 0.45;
    const sampleRate = ctx.sampleRate;
    const buffer = ctx.createBuffer(1, Math.floor(sampleRate * duration), sampleRate);
    const data = buffer.getChannelData(0);

    for (let i = 0; i < data.length; i++) {
      const env = Math.min(1, i / 400) * Math.min(1, (data.length - i) / 800);
      data[i] = Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 0.25 * env;
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.gainNode);
    src.start();
    console.log("[AudioEngine] 440Hz Speaker Diagnostic Tone played");
  }

  /**
   * Gemini Live থেকে আসা Base64 PCM অডিও ডিকোড করে সিরিয়াল কিউতে বাজায়
   */
  public async enqueuePcmAudio(
    base64Data: string,
    mimeType = "audio/pcm;rate=24000"
  ): Promise<void> {
    const ctx = await this.initAndResumeOutput();
    if (!this.gainNode) return;

    const rateMatch = /rate=(\d+)/i.exec(mimeType);
    const sampleRate = rateMatch ? parseInt(rateMatch[1], 10) : 24000;

    // ১. Base64 -> Binary Uint8Array
    const binaryStr = atob(base64Data);
    const byteLen = binaryStr.length;
    if (byteLen < 2) return;

    const bytes = new Uint8Array(byteLen);
    for (let i = 0; i < byteLen; i++) {
      bytes[i] = binaryStr.charCodeAt(i);
    }

    // ২. Signed 16-bit Little-Endian PCM -> Normalized Float32 (-1 to +1)
    const sampleCount = Math.floor(byteLen / 2);
    const floatSamples = new Float32Array(sampleCount);
    const view = new DataView(bytes.buffer, bytes.byteOffset, byteLen);

    for (let i = 0; i < sampleCount; i++) {
      floatSamples[i] = view.getInt16(i * 2, true) / 32768.0;
    }

    // ৩. AudioBuffer তৈরি
    const audioBuffer = ctx.createBuffer(1, sampleCount, sampleRate);
    audioBuffer.copyToChannel(floatSamples, 0);

    // ৪. Sequential Scheduling
    const now = ctx.currentTime;
    if (this.nextPlayTime < now) {
      this.nextPlayTime = now + 0.025;
    }

    const src = ctx.createBufferSource();
    src.buffer = audioBuffer;
    src.connect(this.gainNode);

    const wasEmpty = this.activeSources.size === 0;
    this.activeSources.add(src);
    if (wasEmpty) {
      this.onPlaybackStateChange?.(true);
    }

    src.onended = () => {
      this.activeSources.delete(src);
      if (this.activeSources.size === 0) {
        this.onPlaybackStateChange?.(false);
      }
    };

    src.start(this.nextPlayTime);
    this.nextPlayTime += audioBuffer.duration;
  }

  /**
   * ইন্টারাপশন বা ডিসকানেক্ট হলে চলমান সব অডিও সাথে সাথে থামিয়ে কিউ খালি করে
   */
  public clearPlaybackQueue(): void {
    for (const src of this.activeSources) {
      try {
        src.onended = null;
        src.stop();
        src.disconnect();
      } catch {
        // already stopped
      }
    }
    this.activeSources.clear();
    this.nextPlayTime = 0;
    this.onPlaybackStateChange?.(false);
    console.log("[AudioEngine] Playback queue cleared (interruption/stop)");
  }

  public isPlayingAudio(): boolean {
    return this.activeSources.size > 0;
  }

  /**
   * অবতারের ঠোঁট ও ওয়েভফর্ম নাড়ানোর জন্য লাইভ আউটপুট ভলিউম (0.0 - 1.0)
   */
  public getOutputLevel(): number {
    if (!this.outputAnalyser || !this.outputFreqData || this.activeSources.size === 0) {
      return 0;
    }
    this.outputAnalyser.getByteFrequencyData(this.outputFreqData);
    let sum = 0;
    const len = Math.min(16, this.outputFreqData.length);
    for (let i = 0; i < len; i++) sum += this.outputFreqData[i];
    return Math.min(1, sum / len / 120);
  }

  /**
   * লাইভ মাইক্রোফোন লেভেল (0.0 - 1.0)
   */
  public getMicLevel(): number {
    if (!this.micAnalyser || !this.micTimeData) return 0;
    this.micAnalyser.getByteTimeDomainData(this.micTimeData);
    let maxDev = 0;
    for (let i = 0; i < this.micTimeData.length; i++) {
      const dev = Math.abs(this.micTimeData[i] - 128);
      if (dev > maxDev) maxDev = dev;
    }
    return Math.min(1, maxDev / 48);
  }

  /**
   * মাইক্রোফোন চালু করে 16kHz Mono Int16 PCM Base64 চাঙ্ক স্ট্রিম করে
   */
  public async startMicStream(
    onPcmBase64Chunk: (base64Pcm: string) => void
  ): Promise<void> {
    this.stopMicStream();

    if (!window.isSecureContext) {
      throw new Error(
        "নিরাপদ কানেকশন (HTTPS বা localhost) ছাড়া মাইক্রোফোন কাজ করবে না।"
      );
    }

    console.log("[AudioEngine] Requesting microphone permission...");
    this.micStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true
      }
    });
    console.log("[AudioEngine] Microphone permission granted");

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;

    try {
      this.inputCtx = new AudioCtx({ sampleRate: 16000 });
    } catch {
      this.inputCtx = new AudioCtx();
    }
    if (this.inputCtx.state === "suspended") {
      await this.inputCtx.resume();
    }

    this.micSource = this.inputCtx.createMediaStreamSource(this.micStream);
    this.micAnalyser = this.inputCtx.createAnalyser();
    this.micAnalyser.fftSize = 256;
    this.micTimeData = new Uint8Array(this.micAnalyser.frequencyBinCount);
    this.micSource.connect(this.micAnalyser);

    const actualRate = this.inputCtx.sampleRate;
    console.log("[AudioEngine] Mic AudioContext sampleRate:", actualRate);

    const handleFloatAudio = (float32: Float32Array) => {
      const pcm16k = this.downsampleTo16kHz(float32, actualRate);
      const base64 = this.int16ToBase64(pcm16k);
      onPcmBase64Chunk(base64);
    };

    // AudioWorklet চেষ্টা, ব্যর্থ হলে ScriptProcessor ব্যাকআপ
    try {
      const workletCode = `
        class MayaPcmProcessor extends AudioWorkletProcessor {
          constructor() {
            super();
            this.buffer = [];
            this.chunkSize = 2048;
          }
          process(inputs) {
            const input = inputs[0];
            if (input && input[0]) {
              const ch = input[0];
              for (let i = 0; i < ch.length; i++) {
                this.buffer.push(ch[i]);
              }
              if (this.buffer.length >= this.chunkSize) {
                this.port.postMessage(new Float32Array(this.buffer));
                this.buffer = [];
              }
            }
            return true;
          }
        }
        registerProcessor("maya-pcm-processor", MayaPcmProcessor);
      `;
      const blob = new Blob([workletCode], { type: "application/javascript" });
      const url = URL.createObjectURL(blob);
      await this.inputCtx.audioWorklet.addModule(url);
      URL.revokeObjectURL(url);

      this.workletNode = new AudioWorkletNode(
        this.inputCtx,
        "maya-pcm-processor"
      );
      this.workletNode.port.onmessage = (e) => {
        if (e.data instanceof Float32Array) {
          handleFloatAudio(e.data);
        }
      };
      this.micSource.connect(this.workletNode);
      this.workletNode.connect(this.inputCtx.destination);
      console.log("[AudioEngine] Mic streaming via AudioWorklet");
    } catch (err) {
      console.warn("[AudioEngine] AudioWorklet fallback to ScriptProcessor:", err);
      this.scriptProcessor = this.inputCtx.createScriptProcessor(2048, 1, 1);
      this.scriptProcessor.onaudioprocess = (e) => {
        const input = e.inputBuffer.getChannelData(0);
        handleFloatAudio(new Float32Array(input));
      };
      this.micSource.connect(this.scriptProcessor);
      this.scriptProcessor.connect(this.inputCtx.destination);
    }
  }

  public stopMicStream(): void {
    if (this.workletNode) {
      try {
        this.workletNode.disconnect();
      } catch {}
      this.workletNode = null;
    }
    if (this.scriptProcessor) {
      try {
        this.scriptProcessor.disconnect();
      } catch {}
      this.scriptProcessor = null;
    }
    if (this.micSource) {
      try {
        this.micSource.disconnect();
      } catch {}
      this.micSource = null;
    }
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }
    if (this.inputCtx) {
      try {
        this.inputCtx.close();
      } catch {}
      this.inputCtx = null;
    }
    this.micAnalyser = null;
    this.micTimeData = null;
    console.log("[AudioEngine] Mic stream stopped");
  }

  private downsampleTo16kHz(
    buffer: Float32Array,
    inputSampleRate: number
  ): Int16Array {
    if (inputSampleRate === 16000) {
      const out = new Int16Array(buffer.length);
      for (let i = 0; i < buffer.length; i++) {
        const s = Math.max(-1, Math.min(1, buffer[i]));
        out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
      }
      return out;
    }

    const ratio = inputSampleRate / 16000;
    const newLength = Math.round(buffer.length / ratio);
    const out = new Int16Array(newLength);
    let offsetResult = 0;
    let offsetBuffer = 0;

    while (offsetResult < out.length) {
      const nextOffsetBuffer = Math.round((offsetResult + 1) * ratio);
      let accum = 0;
      let count = 0;
      for (
        let i = offsetBuffer;
        i < nextOffsetBuffer && i < buffer.length;
        i++
      ) {
        accum += buffer[i];
        count++;
      }
      const avg = count > 0 ? accum / count : 0;
      const clamped = Math.max(-1, Math.min(1, avg));
      out[offsetResult] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
      offsetResult++;
      offsetBuffer = nextOffsetBuffer;
    }
    return out;
  }

  private int16ToBase64(pcm16: Int16Array): string {
    const bytes = new Uint8Array(pcm16.buffer);
    let binary = "";
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    return btoa(binary);
  }
}
