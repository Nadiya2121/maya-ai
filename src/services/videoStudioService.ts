import { getEffectiveConfig } from "../config/apiConfig";
import {
  pickAndUploadLargeVideoNative,
  subscribeUploadProgress,
  type UploadProgressPayload
} from "./deviceBridge";

export type MediaMode = "auto" | "photo" | "video" | "movie" | "custom";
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
}

export interface CustomClipInfo {
  name: string;
  sha: string;
  size: number;
}

const VIDEO_HISTORY_KEY = "maya_generated_videos_v1";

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
  const next = [item, ...current].slice(0, 10);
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

export async function deleteGeneratedVideo(
  videoId: string
): Promise<{ videos: GeneratedVideoItem[]; githubDeleted: boolean }> {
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
      error: "কাস্টম ক্লিপ ২০MB-এর ছোট হতে হবে (বড় ভিডিওর জন্য ডাবিং বা Google Drive ব্যবহার করুন)।"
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
  return { success: true, message: `🧹 ${clips.length}টি কাস্টম ক্লিপ মুছে ফেলা হয়েছে।` };
}

export async function triggerAndWatchShortVideo(
  topic: string,
  mediaMode: MediaMode,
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

  const cleanTopic = topic.trim() || "আজকের সবচেয়ে অবাক করা খবর";
  onUpdate({
    status: "starting",
    topic: cleanTopic,
    message: `🎬 "${cleanTopic}" (${mediaMode}) নিয়ে ভিডিওর অর্ডার পাঠানো হচ্ছে...`
  });

  const repoInfo = await ghJson(
    `https://api.github.com/repos/${videoRepo}`,
    token
  );
  if (!repoInfo.ok) {
    const errMsg = repoInfo.data?.message || `GitHub রিপো '${videoRepo}' পাওয়া যায়নি।`;
    onUpdate({ status: "error", topic: cleanTopic, message: "⚠️ " + errMsg });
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
        inputs: { topic: cleanTopic, media_mode: mediaMode || "auto" }
      })
    }
  );

  if (!dispatch.ok) {
    const errMsg = dispatch.data?.message || "ভিডিও ওয়ার্কফ্লো চালু করা যায়নি।";
    onUpdate({ status: "error", topic: cleanTopic, message: "⚠️ " + errMsg });
    return { success: false, error: errMsg };
  }

  onUpdate({
    status: "building",
    topic: cleanTopic,
    message: "🎬 ভিডিও তৈরি শুরু হয়েছে (প্রায় ১.৫–২ মিনিট লাগবে)..."
  });

  void pollWorkflowRun(
    videoRepo,
    token,
    "make-video.yml",
    "Create Maya Short Video",
    cleanTopic,
    mediaMode,
    startedAt,
    onUpdate
  );

  return {
    success: true,
    message: `"${cleanTopic}" নিয়ে ভিডিও তৈরি শুরু হয়েছে! প্রায় ২ মিনিটেই রেডি হয়ে যাবে।`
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
    message: `🎙️ "${label}" ডাবিং শুরু করা হচ্ছে...`
  });

  const repoInfo = await ghJson(`https://api.github.com/repos/${videoRepo}`, token);
  if (!repoInfo.ok) {
    const errMsg = repoInfo.data?.message || `GitHub রিপো '${videoRepo}' পাওয়া যায়নি।`;
    onUpdate({ status: "error", topic: label, message: "⚠️ " + errMsg });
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
    onUpdate({ status: "error", topic: label, message: "⚠️ " + errMsg });
    return { success: false, error: errMsg };
  }

  onUpdate({
    status: "building",
    topic: label,
    message: "🎙️ AI ডাবিং হচ্ছে (বড় ভিডিও হলে ২–৪ মিনিট লাগতে পারে)..."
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
    message: `ভিডিও ডাবিং শুরু হয়েছে! শেষ হলেই অ্যাপের ভেতরেই ডাউনলোড করতে পারবেন।`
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

  for (let attempt = 0; attempt < 55; attempt++) {
    await new Promise((r) => setTimeout(r, attempt === 0 ? 5000 : 9000));

    try {
      if (!targetRunId) {
        const listRes = await ghJson(
          `https://api.github.com/repos/${videoRepo}/actions/runs?event=workflow_dispatch&per_page=6`,
          token
        );
        const runs = listRes.data?.workflow_runs || [];
        const matched = runs.find((r: any) => {
          const created = new Date(r.created_at).getTime();
          return (
            created >= startedAt - 15000 &&
            (r.path?.includes(workflowFile) || r.name === workflowName)
          );
        });
        if (matched) targetRunId = matched.id;
        continue;
      }

      const runRes = await ghJson(
        `https://api.github.com/repos/${videoRepo}/actions/runs/${targetRunId}`,
        token
      );
      const run = runRes.data;
      if (!run) continue;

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
            message: `✅ "${topicLabel}" রেডি! নিচের কার্ড থেকে দেখুন বা ডাউনলোড করুন।`
          });
          return;
        } else {
          onUpdate({
            status: "error",
            topic: topicLabel,
            message: `⚠️ কাজটি ব্যর্থ হয়েছে (${run.conclusion || "failed"})।`
          });
          return;
        }
      }
    } catch {}
  }

  onUpdate({
    status: "error",
    topic: topicLabel,
    message: "⚠️ ভিডিও তৈরিতে প্রত্যাশার চেয়ে বেশি সময় লাগছে—GitHub Actions চেক করুন।"
  });
}
