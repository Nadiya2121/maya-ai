import { getEffectiveConfig } from "../config/apiConfig";
import {
  pickAndUploadLargeVideoNative,
  subscribeUploadProgress,
  type UploadProgressPayload
} from "./deviceBridge";

export type MediaMode =
  | "auto"
  | "cartoon"
  | "photo"
  | "video"
  | "movie"
  | "custom";
export type DubLang = "bn" | "hi" | "en";

export interface GeneratedVideoItem {
  id: string;
  topic: string;
  mp4Url: string;
  createdAt: string;
  mediaMode?: string;
}

export interface VideoJobUpdate {
  status: "starting" | "building" | "ready" | "error";
  topic: string;
  message: string;
  mp4Url?: string;
  progressPct?: number;
  stageLabel?: string;
  previewImage?: string;
  previewDialogue?: string;
  runUrl?: string;
  elapsedSec?: number;
}

export interface CustomClipInfo {
  name: string;
  sha: string;
  size: number;
}

const VIDEO_HISTORY_KEY = "maya_generated_videos_v1";
const DELETED_VIDEOS_KEY = "maya_deleted_video_ids_v1";

function normalizeRepo(raw: string): string {
  return raw
    .trim()
    .replace(/^https?:\/\/github\.com\//i, "")
    .replace(/\.git$/i, "")
    .replace(/^\/+|\/+$/g, "");
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const parts: string[] = [];
  const chunkSize = 0x4000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    parts.push(String.fromCharCode(...bytes.subarray(i, i + chunkSize)));
  }
  return btoa(parts.join(""));
}

function makeShortLabel(raw: string, fallback: string): string {
  const firstLine =
    raw
      .split(/\r?\n/)
      .map((s) => s.trim())
      .find(Boolean) || fallback;
  return firstLine.length > 48 ? `${firstLine.slice(0, 45)}...` : firstLine;
}

function getDeletedIds(): Set<string> {
  try {
    const raw = localStorage.getItem(DELETED_VIDEOS_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return new Set(Array.isArray(arr) ? arr.map(String) : []);
  } catch {
    return new Set();
  }
}

function markDeletedId(id: string) {
  const set = getDeletedIds();
  set.add(id);
  localStorage.setItem(
    DELETED_VIDEOS_KEY,
    JSON.stringify(Array.from(set).slice(-40))
  );
}

export function getSavedVideos(): GeneratedVideoItem[] {
  try {
    const raw = localStorage.getItem(VIDEO_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveVideoItem(item: GeneratedVideoItem): GeneratedVideoItem[] {
  const current = getSavedVideos().filter((v) => v.id !== item.id);
  const next = [item, ...current].slice(0, 12);
  localStorage.setItem(VIDEO_HISTORY_KEY, JSON.stringify(next));
  return next;
}

async function ghJson(url: string, token: string, init?: RequestInit) {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
      ...(init?.headers || {})
    }
  });
  let data: any = null;
  try {
    data = await res.json();
  } catch {}
  return { ok: res.ok, status: res.status, data };
}

export async function syncVideosFromGitHub(): Promise<GeneratedVideoItem[]> {
  const cfg = getEffectiveConfig();
  const token = cfg.githubToken;
  const videoRepo = normalizeRepo(cfg.githubVideoRepo);
  const existing = getSavedVideos();
  if (!token || !videoRepo) return existing;

  try {
    const res = await ghJson(
      `https://api.github.com/repos/${videoRepo}/releases?per_page=12`,
      token
    );
    if (!res.ok || !Array.isArray(res.data)) return existing;

    const deleted = getDeletedIds();
    const byId = new Map<string, GeneratedVideoItem>();
    for (const v of existing) {
      byId.set(v.id, v);
    }

    const synced: GeneratedVideoItem[] = [];
    for (const rel of res.data) {
      const tag = String(rel.tag_name || "");
      if (!tag.startsWith("video-")) continue;
      const vidId = tag.replace(/^video-/, "");
      if (!vidId || deleted.has(vidId)) continue;

      const asset = Array.isArray(rel.assets)
        ? rel.assets.find((a: any) => a.name === "maya_short_video.mp4")
        : null;
      if (!asset?.browser_download_url) continue;

      const prev = byId.get(vidId);
      const createdAt =
        prev?.createdAt ||
        new Date(rel.created_at || Date.now()).toLocaleTimeString("bn-BD", {
          hour: "2-digit",
          minute: "2-digit"
        });
      const topic =
        prev?.topic ||
        makeShortLabel(
          String(rel.body || rel.name || "Maya Video"),
          "Maya Video"
        );
      synced.push({
        id: vidId,
        topic,
        mp4Url: asset.browser_download_url,
        createdAt,
        mediaMode: prev?.mediaMode
      });
    }

    if (synced.length > 0) {
      const merged = [...synced];
      for (const oldItem of existing) {
        if (
          !merged.some((m) => m.id === oldItem.id) &&
          !deleted.has(oldItem.id)
        ) {
          merged.push(oldItem);
        }
      }
      const trimmed = merged.slice(0, 12);
      localStorage.setItem(VIDEO_HISTORY_KEY, JSON.stringify(trimmed));
      return trimmed;
    }
  } catch {}
  return existing;
}

export async function deleteGeneratedVideo(
  videoId: string
): Promise<{ videos: GeneratedVideoItem[]; githubDeleted: boolean }> {
  markDeletedId(videoId);
  const next = getSavedVideos().filter((v) => v.id !== videoId);
  localStorage.setItem(VIDEO_HISTORY_KEY, JSON.stringify(next));

  const cfg = getEffectiveConfig();
  const token = cfg.githubToken;
  const videoRepo = normalizeRepo(cfg.githubVideoRepo);
  let githubDeleted = false;

  if (token && videoRepo && videoId) {
    try {
      const tag = `video-${videoId}`;
      const rel = await ghJson(
        `https://api.github.com/repos/${videoRepo}/releases/tags/${tag}`,
        token
      );
      if (rel.ok && rel.data?.id) {
        await ghJson(
          `https://api.github.com/repos/${videoRepo}/releases/${rel.data.id}`,
          token,
          { method: "DELETE" }
        );
      }
      await ghJson(
        `https://api.github.com/repos/${videoRepo}/git/refs/tags/${tag}`,
        token,
        { method: "DELETE" }
      );
      githubDeleted = true;
    } catch {}
  }

  return { videos: next, githubDeleted };
}

export async function uploadLargeVideoWithProgress(
  onProgress: (p: UploadProgressPayload) => void
): Promise<{
  success: boolean;
  assetId?: string;
  fileName?: string;
  error?: string;
}> {
  const cfg = getEffectiveConfig();
  const token = cfg.githubToken;
  const videoRepo = normalizeRepo(cfg.githubVideoRepo);
  if (!token || !videoRepo) {
    return {
      success: false,
      error: "SETTING-এ GitHub Token এবং Video Studio Repo বসানো নেই।"
    };
  }

  const handle = await subscribeUploadProgress(onProgress);
  try {
    const res = await pickAndUploadLargeVideoNative(videoRepo, token);
    return {
      success: res.success,
      assetId: res.assetId,
      fileName: res.fileName,
      error: res.error
    };
  } finally {
    if (handle) {
      await handle.remove();
    }
  }
}

export async function listCustomClipsInStudio(): Promise<CustomClipInfo[]> {
  const cfg = getEffectiveConfig();
  const token = cfg.githubToken;
  const videoRepo = normalizeRepo(cfg.githubVideoRepo);
  if (!token || !videoRepo) return [];

  try {
    const res = await ghJson(
      `https://api.github.com/repos/${videoRepo}/contents/custom_clips`,
      token
    );
    if (!res.ok || !Array.isArray(res.data)) return [];
    return res.data
      .filter((f: any) => f.type === "file")
      .map((f: any) => ({ name: f.name, sha: f.sha, size: f.size || 0 }));
  } catch {
    return [];
  }
}

export async function uploadCustomClipToStudio(
  file: File
): Promise<{ success: boolean; message?: string; error?: string }> {
  const cfg = getEffectiveConfig();
  const token = cfg.githubToken;
  const videoRepo = normalizeRepo(cfg.githubVideoRepo);

  if (!token || !videoRepo) {
    return {
      success: false,
      error: "SETTING-এ GitHub Token এবং Video Studio Repo বসানো নেই।"
    };
  }
  if (file.size > 20 * 1024 * 1024) {
    return {
      success: false,
      error:
        "কাস্টম ক্লিপ ২০MB-এর ছোট হতে হবে (বড় ভিডিওর জন্য ডাবিং বা Google Drive ব্যবহার করুন)।"
    };
  }

  try {
    const buf = await file.arrayBuffer();
    const b64 = arrayBufferToBase64(buf);
    const extMatch = /\.(mp4|mov|webm|mkv)$/i.exec(file.name);
    const ext = extMatch ? extMatch[1].toLowerCase() : "mp4";
    const fileName = `clip_${Date.now()}.${ext}`;

    const putRes = await ghJson(
      `https://api.github.com/repos/${videoRepo}/contents/custom_clips/${fileName}`,
      token,
      {
        method: "PUT",
        body: JSON.stringify({
          message: `Upload custom clip ${fileName}`,
          content: b64
        })
      }
    );

    if (!putRes.ok) {
      return {
        success: false,
        error: putRes.data?.message || "ক্লিপ আপলোড করা যায়নি।"
      };
    }

    return {
      success: true,
      message: `✅ ক্লিপ আপলোড হয়েছে (${fileName})!`
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : String(err)
    };
  }
}

export async function clearCustomClipsInStudio(): Promise<{
  success: boolean;
  message: string;
}> {
  const cfg = getEffectiveConfig();
  const token = cfg.githubToken;
  const videoRepo = normalizeRepo(cfg.githubVideoRepo);
  if (!token || !videoRepo) {
    return { success: false, message: "GitHub সেটিংস পাওয়া যায়নি।" };
  }

  const clips = await listCustomClipsInStudio();
  if (clips.length === 0) {
    return { success: true, message: "কোনো কাস্টম ক্লিপ নেই।" };
  }

  for (const clip of clips) {
    await ghJson(
      `https://api.github.com/repos/${videoRepo}/contents/custom_clips/${clip.name}`,
      token,
      {
        method: "DELETE",
        body: JSON.stringify({
          message: `Remove custom clip ${clip.name}`,
          sha: clip.sha
        })
      }
    );
  }
  return {
    success: true,
    message: `🧹 ${clips.length}টি কাস্টম ক্লিপ মুছে ফেলা হয়েছে।`
  };
}

export async function triggerAndWatchShortVideo(
  topic: string,
  mediaMode: MediaMode,
  onUpdate: (u: VideoJobUpdate) => void,
  customScript?: string
): Promise<{ success: boolean; message?: string; error?: string }> {
  const cfg = getEffectiveConfig();
  const token = cfg.githubToken;
  const videoRepo = normalizeRepo(cfg.githubVideoRepo);

  if (!token || !videoRepo) {
    return {
      success: false,
      error: "SETTING-এ GitHub Token ও Video Studio Repo সেভ করা নেই।"
    };
  }

  const rawText = (customScript || topic).trim() || "আজকের সবচেয়ে অবাক করা খবর";
  const isLongScript =
    Boolean(customScript?.trim()) ||
    rawText.length >= 160 ||
    rawText.includes("\n");
  const topicLabel = makeShortLabel(
    topic.trim() || rawText,
    mediaMode === "cartoon" ? "২ডি কার্টুন গল্প" : "নতুন ভিডিও"
  );

  onUpdate({
    status: "starting",
    topic: topicLabel,
    progressPct: 3,
    elapsedSec: 1,
    stageLabel: "🚀 স্টুডিওতে অর্ডার পাঠানো হচ্ছে...",
    message: `🎬 "${topicLabel}" (${mediaMode}) নিয়ে ভিডিওর অর্ডার পাঠানো হচ্ছে...`
  });

  const repoInfo = await ghJson(
    `https://api.github.com/repos/${videoRepo}`,
    token
  );
  if (!repoInfo.ok) {
    const errMsg =
      repoInfo.data?.message || `GitHub রিপো '${videoRepo}' পাওয়া যায়নি।`;
    onUpdate({
      status: "error",
      topic: topicLabel,
      progressPct: 0,
      message: "⚠️ " + errMsg
    });
    return { success: false, error: errMsg };
  }
  const branch = repoInfo.data?.default_branch || "main";

  const startedAt = Date.now();
  const dispatch = await ghJson(
    `https://api.github.com/repos/${videoRepo}/actions/workflows/make-video.yml/dispatches`,
    token,
    {
      method: "POST",
      body: JSON.stringify({
        ref: branch,
        inputs: {
          topic: isLongScript ? topicLabel : rawText,
          media_mode: mediaMode || "auto",
          script_text: isLongScript ? rawText : ""
        }
      })
    }
  );

  if (!dispatch.ok) {
    const errMsg = dispatch.data?.message || "ভিডিও ওয়ার্কফ্লো চালু করা যায়নি।";
    onUpdate({
      status: "error",
      topic: topicLabel,
      progressPct: 0,
      message: "⚠️ " + errMsg
    });
    return { success: false, error: errMsg };
  }

  onUpdate({
    status: "building",
    topic: topicLabel,
    progressPct: 6,
    elapsedSec: 2,
    stageLabel: "⏳ GitHub ক্লাউড সার্ভার চালু হচ্ছে...",
    message:
      mediaMode === "cartoon"
        ? "🎨 ২ডি কার্টুন তৈরি শুরু হয়েছে (প্রায় ২–৫ মিনিট লাগবে)..."
        : "🎬 ভিডিও তৈরি শুরু হয়েছে (প্রায় ২–৩ মিনিট লাগবে)..."
  });

  void pollWorkflowRun(
    videoRepo,
    token,
    "make-video.yml",
    "Create Maya Short Video",
    topicLabel,
    mediaMode,
    startedAt,
    onUpdate
  );

  return {
    success: true,
    message: `"${topicLabel}" নিয়ে ভিডিও তৈরি শুরু হয়েছে! লাইভ প্রিভিউ উইন্ডোতে প্রগ্রেস দেখতে পাবেন।`
  };
}

export async function triggerAndWatchDubbing(
  params: {
    videoUrl?: string;
    assetId?: string;
    targetLang: DubLang;
    addSubtitles: boolean;
    keepBgAudio: boolean;
    title?: string;
  },
  onUpdate: (u: VideoJobUpdate) => void
): Promise<{ success: boolean; message?: string; error?: string }> {
  const cfg = getEffectiveConfig();
  const token = cfg.githubToken;
  const videoRepo = normalizeRepo(cfg.githubVideoRepo);

  if (!token || !videoRepo) {
    return {
      success: false,
      error: "SETTING-এ GitHub Token ও Video Studio Repo সেভ করা নেই।"
    };
  }
  if (!params.videoUrl && !params.assetId) {
    return {
      success: false,
      error: "ডাবিং করার জন্য Google Drive লিংক দিন বা ফোন থেকে ভিডিও বাছাই করুন।"
    };
  }

  const label = params.title || `ডাবিং (${params.targetLang.toUpperCase()})`;
  onUpdate({
    status: "starting",
    topic: label,
    progressPct: 4,
    elapsedSec: 1,
    stageLabel: "🎙️ ডাবিং অর্ডার পাঠানো হচ্ছে...",
    message: `🎙️ "${label}" ডাবিং শুরু করা হচ্ছে...`
  });

  const repoInfo = await ghJson(
    `https://api.github.com/repos/${videoRepo}`,
    token
  );
  if (!repoInfo.ok) {
    const errMsg =
      repoInfo.data?.message || `GitHub রিপো '${videoRepo}' পাওয়া যায়নি।`;
    onUpdate({
      status: "error",
      topic: label,
      progressPct: 0,
      message: "⚠️ " + errMsg
    });
    return { success: false, error: errMsg };
  }
  const branch = repoInfo.data?.default_branch || "main";

  const startedAt = Date.now();
  const dispatch = await ghJson(
    `https://api.github.com/repos/${videoRepo}/actions/workflows/dub-video.yml/dispatches`,
    token,
    {
      method: "POST",
      body: JSON.stringify({
        ref: branch,
        inputs: {
          video_url: params.videoUrl || "",
          asset_id: params.assetId || "",
          target_lang: params.targetLang || "bn",
          add_subtitles: params.addSubtitles ? "true" : "false",
          keep_bg_audio: params.keepBgAudio ? "true" : "false",
          title: label
        }
      })
    }
  );

  if (!dispatch.ok) {
    const errMsg = dispatch.data?.message || "ডাবিং ওয়ার্কফ্লো চালু করা যায়নি।";
    onUpdate({
      status: "error",
      topic: label,
      progressPct: 0,
      message: "⚠️ " + errMsg
    });
    return { success: false, error: errMsg };
  }

  onUpdate({
    status: "building",
    topic: label,
    progressPct: 10,
    elapsedSec: 2,
    stageLabel: "⏳ ডাবিং সার্ভার চালু হচ্ছে...",
    message: "🎙️ AI ডাবিং হচ্ছে (বড় ভিডিও হলে ২–৫ মিনিট লাগতে পারে)..."
  });

  void pollWorkflowRun(
    videoRepo,
    token,
    "dub-video.yml",
    "Dub Video with Maya AI",
    label,
    `dub-${params.targetLang}`,
    startedAt,
    onUpdate
  );

  return {
    success: true,
    message:
      "ভিডিও ডাবিং শুরু হয়েছে! লাইভ উইন্ডোতে ধাপগুলো দেখতে পাবেন এবং শেষ হলেই ডাউনলোড করতে পারবেন।"
  };
}

function mapStepToProgress(
  stepName: string,
  elapsedSec: number
): { pct: number; label: string } {
  const s = stepName.toLowerCase();
  if (s.includes("checkout") || s.includes("setup python")) {
    return { pct: 10, label: "⚙️ সার্ভার ও Python চালু হচ্ছে..." };
  }
  if (s.includes("ffmpeg") || s.includes("fonts")) {
    return { pct: 14, label: "🔤 FFmpeg ও বাংলা ফন্ট ইনস্টল হচ্ছে..." };
  }
  if (s.includes("dependencies") || s.includes("playwright")) {
    return { pct: 18, label: "🌐 ব্রাউজার ও কার্টুন ইঞ্জিন সেটআপ হচ্ছে..." };
  }
  if (s.includes("generate maya")) {
    const est = Math.min(72, 22 + Math.floor(elapsedSec / 6));
    return { pct: est, label: "🎨 গল্প, ব্যাকগ্রাউন্ড ও কার্টুন তৈরি হচ্ছে..." };
  }
  if (s.includes("dubbing")) {
    const est = Math.min(82, 25 + Math.floor(elapsedSec / 4));
    return { pct: est, label: "🎙️ অডিও অনুবাদ ও ডাবিং মিক্সিং হচ্ছে..." };
  }
  if (s.includes("clean up")) {
    return { pct: 90, label: "🧹 অস্থায়ী ফাইল পরিষ্কার করা হচ্ছে..." };
  }
  if (s.includes("publish") || s.includes("upload")) {
    return { pct: 96, label: "📦 ফাইনাল MP4 ভিডিও আপলোড হচ্ছে..." };
  }
  return {
    pct: Math.min(50, 12 + Math.floor(elapsedSec / 5)),
    label: `⏳ ${stepName}...`
  };
}

async function pollWorkflowRun(
  videoRepo: string,
  token: string,
  workflowFile: string,
  workflowName: string,
  topicLabel: string,
  modeTag: string,
  startedAt: number,
  onUpdate: (u: VideoJobUpdate) => void
) {
  let targetRunId: number | null = null;
  let lastPreviewImage = "";
  let lastDialogue = "";
  let lastPct = 6;
  let lastRunUrl = "";

  for (let attempt = 0; attempt < 195; attempt++) {
    await new Promise((r) => setTimeout(r, attempt === 0 ? 4500 : 5500));
    const elapsedSec = Math.max(1, Math.round((Date.now() - startedAt) / 1000));

    try {
      if (!targetRunId) {
        const listRes = await ghJson(
          `https://api.github.com/repos/${videoRepo}/actions/runs?event=workflow_dispatch&per_page=8`,
          token
        );
        const runs = listRes.data?.workflow_runs || [];
        const matched = runs.find((r: any) => {
          const created = new Date(r.created_at).getTime();
          return (
            created >= startedAt - 20000 &&
            (r.path?.includes(workflowFile) || r.name === workflowName)
          );
        });
        if (matched) {
          targetRunId = matched.id;
          lastRunUrl = matched.html_url || "";
        }
        continue;
      }

      const [runRes, jobsRes, liveRes] = await Promise.all([
        ghJson(
          `https://api.github.com/repos/${videoRepo}/actions/runs/${targetRunId}`,
          token
        ),
        ghJson(
          `https://api.github.com/repos/${videoRepo}/actions/runs/${targetRunId}/jobs`,
          token
        ),
        workflowFile === "make-video.yml"
          ? ghJson(
              `https://api.github.com/repos/${videoRepo}/releases/tags/live-preview?t=${Date.now()}`,
              token
            )
          : Promise.resolve({ ok: false, status: 404, data: null })
      ]);

      const run = runRes.data;
      if (!run) continue;
      if (run.html_url) lastRunUrl = run.html_url;

      const jobs = jobsRes.data?.jobs || [];
      const steps = jobs[0]?.steps || [];

      if (run.status === "completed") {
        if (run.conclusion === "success") {
          const mp4Url = `https://github.com/${videoRepo}/releases/download/video-${targetRunId}/maya_short_video.mp4`;
          saveVideoItem({
            id: String(targetRunId),
            topic: topicLabel,
            mp4Url,
            mediaMode: modeTag,
            createdAt: new Date().toLocaleTimeString("bn-BD", {
              hour: "2-digit",
              minute: "2-digit"
            })
          });
          onUpdate({
            status: "ready",
            topic: topicLabel,
            mp4Url,
            progressPct: 100,
            stageLabel: "✅ ভিডিও সম্পূর্ণ তৈরি হয়েছে!",
            previewImage: lastPreviewImage,
            previewDialogue: lastDialogue,
            runUrl: lastRunUrl,
            elapsedSec,
            message: `✅ "${topicLabel}" রেডি! নিচের প্লেয়ার থেকে দেখুন বা ডাউনলোড করুন।`
          });
          return;
        } else {
          const failedStep = steps.find(
            (s: any) => s.conclusion === "failure"
          )?.name;
          onUpdate({
            status: "error",
            topic: topicLabel,
            progressPct: lastPct,
            stageLabel: failedStep
              ? `⚠️ ব্যর্থ ধাপ: ${failedStep}`
              : "⚠️ কাজটি ব্যর্থ হয়েছে",
            previewImage: lastPreviewImage,
            runUrl: lastRunUrl,
            elapsedSec,
            message: `⚠️ কাজটি ব্যর্থ হয়েছে (${failedStep || run.conclusion || "failed"})।`
          });
          return;
        }
      }

      let pct = lastPct;
      let stageLabel = "⏳ কাজ চলছে...";

      const activeStep = steps.find((s: any) => s.status === "in_progress");
      if (activeStep?.name) {
        const mapped = mapStepToProgress(activeStep.name, elapsedSec);
        pct = Math.max(pct, mapped.pct);
        stageLabel = mapped.label;
      }

      if (liveRes.ok && liveRes.data?.body) {
        try {
          const live = JSON.parse(liveRes.data.body);
          if (String(live.run_id) === String(targetRunId)) {
            if (typeof live.pct === "number") {
              pct = Math.max(pct, Math.min(99, live.pct));
            }
            if (live.label) {
              stageLabel = live.label;
            }
            if (live.dialogue) {
              lastDialogue = live.dialogue;
            }
            if (live.thumb_b64) {
              lastPreviewImage = `data:image/jpeg;base64,${live.thumb_b64}`;
            }
          }
        } catch {}
      }

      lastPct = pct;
      onUpdate({
        status: "building",
        topic: topicLabel,
        progressPct: pct,
        stageLabel,
        previewImage: lastPreviewImage,
        previewDialogue: lastDialogue,
        runUrl: lastRunUrl,
        elapsedSec,
        message: `${stageLabel} (${pct}%)`
      });
    } catch {}
  }

  const finalElapsed = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
  onUpdate({
    status: "error",
    topic: topicLabel,
    progressPct: lastPct,
    stageLabel: "⚠️ সময় বেশি লাগছে — Logs ↗ দেখে নিন",
    previewImage: lastPreviewImage,
    previewDialogue: lastDialogue,
    runUrl: lastRunUrl,
    elapsedSec: finalElapsed,
    message:
      "⚠️ ভিডিও তৈরিতে প্রত্যাশার চেয়ে বেশি সময় লাগছে—GitHub Actions চেক করুন।"
  });
}
