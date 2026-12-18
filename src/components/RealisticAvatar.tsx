import React, { useEffect, useRef, useState } from "react";
import type {
  AssistantState,
  AvatarStyle,
  PersonalityMode
} from "../config/apiConfig";
import type { AudioEngine } from "../audio/audioEngine";
import { loadAvatarMedia, type AvatarMediaKey } from "../utils/avatarStorage";

interface RealisticAvatarProps {
  assistantState: AssistantState;
  mode: PersonalityMode;
  avatarStyle: AvatarStyle;
  onChangeAvatarStyle: (style: AvatarStyle) => void;
  audioEngine: AudioEngine;
  mediaVersion: number;
}

const MODE_HEX: Record<
  PersonalityMode,
  { primary: string; secondary: string; glow: string }
> = {
  professional: {
    primary: "#10b981",
    secondary: "#00f0ff",
    glow: "rgba(16, 185, 129, 0.45)"
  },
  girlfriend: {
    primary: "#ff4d94",
    secondary: "#c084fc",
    glow: "rgba(255, 77, 148, 0.48)"
  },
  friendly: {
    primary: "#00e5a3",
    secondary: "#38bdf8",
    glow: "rgba(56, 189, 248, 0.45)"
  }
};

async function checkStaticVideo(path: string): Promise<string | null> {
  try {
    const res = await fetch(path, { method: "HEAD" });
    const ct = res.headers.get("content-type") || "";
    if (res.ok && ct.startsWith("video/")) return path;
  } catch {}
  return null;
}

export const RealisticAvatar: React.FC<RealisticAvatarProps> = ({
  assistantState,
  mode,
  avatarStyle,
  onChangeAvatarStyle,
  audioEngine,
  mediaVersion
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const femaleGroupRef = useRef<HTMLDivElement | null>(null);
  const mouthGlowRef = useRef<SVGEllipseElement | null>(null);
  const eyePulseRef = useRef<SVGGElement | null>(null);

  const idleVideoRef = useRef<HTMLVideoElement | null>(null);
  const listenVideoRef = useRef<HTMLVideoElement | null>(null);
  const speakVideoRef = useRef<HTMLVideoElement | null>(null);

  const [idleVideoUrl, setIdleVideoUrl] = useState<string | null>(null);
  const [listenVideoUrl, setListenVideoUrl] = useState<string | null>(null);
  const [speakVideoUrl, setSpeakVideoUrl] = useState<string | null>(null);

  const stateRef = useRef(assistantState);
  const modeRef = useRef(mode);
  const styleRef = useRef(avatarStyle);
  stateRef.current = assistantState;
  modeRef.current = mode;
  styleRef.current = avatarStyle;

  useEffect(() => {
    let active = true;
    const urlsToRevoke: string[] = [];

    async function loadMedia() {
      const [idleBlob, listenBlob, speakBlob] = await Promise.all([
        loadAvatarMedia("idleVideo"),
        loadAvatarMedia("listeningVideo" as AvatarMediaKey),
        loadAvatarMedia("speakingVideo")
      ]);
      if (!active) return;

      const staticIdle = !idleBlob ? await checkStaticVideo("./avatars/idle.mp4") : null;
      const staticListen = !listenBlob
        ? await checkStaticVideo("./avatars/listening.mp4")
        : null;
      const staticSpeak = !speakBlob
        ? await checkStaticVideo("./avatars/speaking.mp4")
        : null;
      if (!active) return;

      if (idleBlob) {
        const u = URL.createObjectURL(idleBlob);
        urlsToRevoke.push(u);
        setIdleVideoUrl(u);
      } else setIdleVideoUrl(staticIdle);

      if (listenBlob) {
        const u = URL.createObjectURL(listenBlob);
        urlsToRevoke.push(u);
        setListenVideoUrl(u);
      } else setListenVideoUrl(staticListen);

      if (speakBlob) {
        const u = URL.createObjectURL(speakBlob);
        urlsToRevoke.push(u);
        setSpeakVideoUrl(u);
      } else setSpeakVideoUrl(staticSpeak);
    }

    void loadMedia();
    return () => {
      active = false;
      urlsToRevoke.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [mediaVersion]);

  const hasUploadedVideos = Boolean(
    idleVideoUrl || listenVideoUrl || speakVideoUrl
  );

  useEffect(() => {
    if (avatarStyle === "video" && hasUploadedVideos) {
      idleVideoRef.current?.play().catch(() => {});
      listenVideoRef.current?.play().catch(() => {});
      speakVideoRef.current?.play().catch(() => {});
    }
  }, [avatarStyle, hasUploadedVideos, assistantState]);

  // ল্যাগ-মুক্ত সরাসরি Canvas + DOM অডিও রিয়্যাক্টিভ লুপ (React রি-রেন্ডার ছাড়াই!)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;
    let phase = 0;

    const render = () => {
      rafId = requestAnimationFrame(render);
      phase += 0.035;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const size = 210;
      if (canvas.width !== size * dpr) {
        canvas.width = size * dpr;
        canvas.height = size * dpr;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);

      const cx = size / 2;
      const cy = size / 2;
      const palette = MODE_HEX[modeRef.current];
      const st = stateRef.current;

      const outLvl = audioEngine.getOutputLevel();
      const micLvl = audioEngine.getMicLevel();
      const energy = st === "SPEAKING" ? Math.max(0.22, outLvl) : micLvl * 0.85;

      // বাইরের অডিও-রিয়্যাক্টিভ স্পেকট্রাম রিং
      const bars = 44;
      const baseRadius = styleRef.current === "orb" ? 64 : 84;
      for (let i = 0; i < bars; i++) {
        const angle = (i / bars) * Math.PI * 2 + phase * 0.35;
        const wave =
          Math.sin(i * 0.55 + phase * 2.4) * 0.5 +
          Math.cos(i * 0.9 - phase * 1.8) * 0.5;
        const barLen = 3 + Math.abs(wave) * (5 + energy * 22);

        const x1 = cx + Math.cos(angle) * baseRadius;
        const y1 = cy + Math.sin(angle) * baseRadius;
        const x2 = cx + Math.cos(angle) * (baseRadius + barLen);
        const y2 = cy + Math.sin(angle) * (baseRadius + barLen);

        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.strokeStyle = i % 2 === 0 ? palette.secondary : palette.primary;
        ctx.globalAlpha = 0.35 + energy * 0.6;
        ctx.lineWidth = 2;
        ctx.lineCap = "round";
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      // ঘূর্ণায়মান টেক রিং
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(phase * (st === "SPEAKING" ? 1.1 : 0.4));
      ctx.beginPath();
      ctx.arc(0, 0, baseRadius - 8, 0, Math.PI * 1.45);
      ctx.strokeStyle = palette.secondary;
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.restore();

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-phase * 0.65);
      ctx.beginPath();
      ctx.arc(0, 0, baseRadius - 14, 0.4, Math.PI * 1.3);
      ctx.strokeStyle = palette.primary;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.restore();

      // ORB মোড হলে মাঝখানে প্লাজমা কোর আঁকা
      if (styleRef.current === "orb") {
        const coreR = 32 + energy * 14 + Math.sin(phase * 2) * 2.5;
        const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, coreR + 18);
        grad.addColorStop(0, "#ffffff");
        grad.addColorStop(0.35, palette.secondary);
        grad.addColorStop(0.75, palette.primary);
        grad.addColorStop(1, "transparent");

        ctx.beginPath();
        ctx.arc(cx, cy, coreR + 18, 0, Math.PI * 2);
        ctx.fillStyle = grad;
        ctx.fill();

        ctx.beginPath();
        ctx.arc(cx, cy, coreR * 0.48, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(255,255,255,0.88)";
        ctx.fill();
      }

      // Female হলোগ্রাম SVG ডোম সরাসরি হালকা নড়ানো (Zero React re-render!)
      if (femaleGroupRef.current) {
        const tilt =
          st === "LISTENING"
            ? -2.5
            : st === "SPEAKING"
            ? Math.sin(phase * 2.5) * 2.2
            : Math.sin(phase * 0.8) * 1;
        const lift = Math.sin(phase * 1.4) * 2.5 - energy * 3;
        femaleGroupRef.current.style.transform = `translateY(${lift.toFixed(
          2
        )}px) rotate(${tilt.toFixed(2)}deg)`;
      }

      if (mouthGlowRef.current) {
        const ry = st === "SPEAKING" ? 1.2 + outLvl * 4.5 : 0.9;
        mouthGlowRef.current.setAttribute("ry", ry.toFixed(2));
        mouthGlowRef.current.setAttribute(
          "opacity",
          st === "SPEAKING" ? "0.95" : "0.55"
        );
      }

      if (eyePulseRef.current) {
        const blink = phase % 5.5 > 5.32 ? 0.15 : 1;
        eyePulseRef.current.style.transform = `scaleY(${blink})`;
      }
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, [audioEngine]);

  const palette = MODE_HEX[mode];
  const showSpeakVid = assistantState === "SPEAKING" && Boolean(speakVideoUrl);
  const showListenVid =
    !showSpeakVid &&
    assistantState === "LISTENING" &&
    Boolean(listenVideoUrl);
  const showIdleVid = !showSpeakVid && !showListenVid;

  return (
    <div className="relative flex flex-col items-center justify-center w-full">
      {/* Orb | Female | Video সুইচার (ভিডিওর মতো ঠিক উপরে) */}
      <div className="flex items-center gap-1 rounded-full bg-[#041216]/90 border border-emerald-500/35 p-0.5 mb-1.5 z-20">
        {(
          [
            { id: "orb", label: "Orb" },
            { id: "female", label: "Female" },
            { id: "video", label: "Video" }
          ] as const
        ).map((tab) => {
          const active = avatarStyle === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => onChangeAvatarStyle(tab.id)}
              className={`px-3 py-0.5 rounded-full text-[10px] font-semibold tracking-wide transition ${
                active
                  ? "bg-cyan-400/20 text-cyan-300 border border-cyan-400/60 shadow-[0_0_10px_rgba(0,240,255,0.3)]"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* মেইন হলোগ্রাফিক ফ্রেম */}
      <div className="relative w-[210px] h-[210px] flex items-center justify-center">
        <canvas
          ref={canvasRef}
          className="absolute inset-0 w-[210px] h-[210px] pointer-events-none"
        />

        {mode === "girlfriend" && (
          <div className="absolute inset-0 pointer-events-none overflow-hidden">
            <span
              className="absolute left-[14%] bottom-[22%] text-xs animate-float-heart"
              style={{ animationDelay: "0s" }}
            >
              💖
            </span>
            <span
              className="absolute right-[14%] bottom-[28%] text-xs animate-float-heart"
              style={{ animationDelay: "1.5s" }}
            >
              ✨
            </span>
          </div>
        )}

        {/* Video মোড (যদি ভিডিও আপলোড করা থাকে) */}
        {avatarStyle === "video" && hasUploadedVideos ? (
          <div
            className="relative w-[142px] h-[142px] rounded-full overflow-hidden border-2 bg-black"
            style={{
              borderColor: palette.secondary,
              boxShadow: `0 0 24px ${palette.glow}`
            }}
          >
            {idleVideoUrl && (
              <video
                ref={idleVideoRef}
                src={idleVideoUrl}
                loop
                muted
                playsInline
                autoPlay
                className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-300 ${
                  showIdleVid ? "opacity-100" : "opacity-0"
                }`}
              />
            )}
            {listenVideoUrl && (
              <video
                ref={listenVideoRef}
                src={listenVideoUrl}
                loop
                muted
                playsInline
                autoPlay
                className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-300 ${
                  showListenVid ? "opacity-100" : "opacity-0"
                }`}
              />
            )}
            {speakVideoUrl && (
              <video
                ref={speakVideoRef}
                src={speakVideoUrl}
                loop
                muted
                playsInline
                autoPlay
                className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-300 ${
                  showSpeakVid ? "opacity-100" : "opacity-0"
                }`}
              />
            )}
          </div>
        ) : avatarStyle !== "orb" ? (
          /* সাইবার হলোগ্রাফিক মেয়ে অবতার (Female / Video fallback) */
          <div
            ref={femaleGroupRef}
            className="relative w-[140px] h-[140px] rounded-full overflow-hidden flex items-center justify-center border border-cyan-400/35 bg-[#031018]/80"
            style={{ boxShadow: `0 0 28px ${palette.glow}` }}
          >
            <svg
              viewBox="0 0 200 200"
              className="w-full h-full"
              xmlns="http://www.w3.org/2000/svg"
            >
              <defs>
                <radialGradient id="holoBg" cx="50%" cy="42%" r="55%">
                  <stop offset="0%" stopColor={palette.secondary} stopOpacity="0.32" />
                  <stop offset="100%" stopColor="#020b12" stopOpacity="0.95" />
                </radialGradient>
                <linearGradient id="holoEdge" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor={palette.secondary} />
                  <stop offset="100%" stopColor={palette.primary} />
                </linearGradient>
                <linearGradient id="holoBody" x1="0%" y1="0%" x2="0%" y2="100%">
                  <stop offset="0%" stopColor={palette.secondary} stopOpacity="0.28" />
                  <stop offset="100%" stopColor={palette.primary} stopOpacity="0.06" />
                </linearGradient>
              </defs>

              <rect width="200" height="200" fill="url(#holoBg)" />

              {/* পেছনের প্রবাহিত চুলের হলোগ্রাম আভা */}
              <path
                d="M62,74 C48,108 46,156 58,195 L142,195 C154,156 152,108 138,74 C128,44 72,44 62,74 Z"
                fill="url(#holoBody)"
                stroke="url(#holoEdge)"
                strokeWidth="1.5"
              />

              {/* কাঁধ ও সাইবার কলার */}
              <path
                d="M36,198 C44,162 66,148 86,144 L100,156 L114,144 C134,148 156,162 164,198 Z"
                fill="url(#holoBody)"
                stroke="url(#holoEdge)"
                strokeWidth="1.8"
              />
              {/* গলা */}
              <path
                d="M90,124 L90,146 Q100,154 110,146 L110,124"
                fill="rgba(0, 240, 255, 0.1)"
                stroke="url(#holoEdge)"
                strokeWidth="1.4"
              />
              {/* হার্ট কোর */}
              <circle
                cx="100"
                cy="168"
                r="7"
                fill="none"
                stroke={palette.secondary}
                strokeWidth="1.6"
              />
              <circle cx="100" cy="168" r="3" fill={palette.secondary} />

              {/* মুখের নিখুঁত কন্ট্যুর */}
              <path
                d="M72,78 C72,50 128,50 128,78 C128,106 113,126 100,126 C87,126 72,106 72,78 Z"
                fill="rgba(8, 28, 38, 0.88)"
                stroke="url(#holoEdge)"
                strokeWidth="1.8"
              />

              {/* চুল / ফ্রিঞ্জ */}
              <path
                d="M68,84 C66,52 84,38 100,38 C116,38 134,52 132,84 C126,64 116,56 104,58 C95,68 84,70 68,84 Z"
                fill="rgba(0, 240, 255, 0.16)"
                stroke="url(#holoEdge)"
                strokeWidth="1.3"
              />

              {/* গ্লোয়িং চোখ */}
              <g
                ref={eyePulseRef}
                style={{ transformOrigin: "100px 88px", transition: "transform 0.08s" }}
              >
                <path
                  d="M79,84 Q86,80 93,84"
                  fill="none"
                  stroke={palette.secondary}
                  strokeWidth="1.6"
                  strokeLinecap="round"
                />
                <ellipse cx="86" cy="89" rx="5.2" ry="3.2" fill="#e0faff" />
                <circle cx="86" cy="89" r="2" fill={palette.primary} />

                <path
                  d="M107,84 Q114,80 121,84"
                  fill="none"
                  stroke={palette.secondary}
                  strokeWidth="1.6"
                  strokeLinecap="round"
                />
                <ellipse cx="114" cy="89" rx="5.2" ry="3.2" fill="#e0faff" />
                <circle cx="114" cy="89" r="2" fill={palette.primary} />
              </g>

              {/* নাকের হালকা হাইলাইট */}
              <path
                d="M100,90 L98.5,99 L101.5,100"
                fill="none"
                stroke={palette.secondary}
                strokeWidth="1.1"
                opacity="0.7"
              />

              {/* অডিও-রিয়্যাক্টিভ গ্লোয়িং ঠোঁট */}
              <ellipse
                ref={mouthGlowRef}
                cx="100"
                cy="110"
                rx="6.5"
                ry="1"
                fill={palette.secondary}
                opacity="0.6"
              />

              {/* হলোগ্রাফিক হেডসেট আর্ক */}
              <circle cx="70" cy="90" r="3" fill={palette.secondary} />
              <circle cx="130" cy="90" r="3" fill={palette.secondary} />
            </svg>

            {avatarStyle === "video" && !hasUploadedVideos && (
              <span className="absolute bottom-2 text-[9px] bg-black/75 text-amber-300 px-2 py-0.5 rounded-full border border-amber-400/35">
                SETTING-এ ভিডিও দিন
              </span>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
};
