import { getEffectiveConfig } from "../config/apiConfig";

export interface GeneratedVideoItem {
  id: string;
  topic: string;
  mp4Url: string;
  createdAt: string;
}

export interface VideoJobUpdate {
  status: "starting" | "building" | "ready" | "error";
  topic: string;
  message: string;
  mp4Url?: string;
}

const VIDEO_HISTORY_KEY = "maya_generated_videos_v1";

function normalizeRepo(raw: string): string {
  return raw
    .trim()
    .replace(/^https?:\/\/github\.com\//i, "")
    .replace(/\.git$/i, "")
    .replace(/^\/+|\/+$/g, "");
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
  const next = [item, ...current].slice(0, 8);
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

export async function triggerAndWatchShortVideo(
  topic: string,
  onUpdate: (u: VideoJobUpdate) => void
): Promise<{ success: boolean; message?: string; error?: string }> {
  const cfg = getEffectiveConfig();
  const token = cfg.githubToken;
  const videoRepo = normalizeRepo(cfg.githubVideoRepo);

  if (!token) {
    return {
      success: false,
      error:
        "ভিডিও বানাতে SETTING-এ গিয়ে একবার GitHub Token সেভ করতে হবে।"
    };
  }
  if (!videoRepo) {
    return {
      success: false,
      error:
        "SETTING-এ GitHub Repo (যেমন Nadiya2121/maya-video-studio) বসানো নেই।"
    };
  }

  const cleanTopic = topic.trim() || "আজকের সবচেয়ে অবাক করা খবর";
  onUpdate({
    status: "starting",
    topic: cleanTopic,
    message: `🎬 "${cleanTopic}" নিয়ে ভিডিওর অর্ডার পাঠানো হচ্ছে...`
  });

  // ১. রিপোর সঠিক ব্রাঞ্চ (main/master) চেক করা
  const repoInfo = await ghJson(
    `https://api.github.com/repos/${videoRepo}`,
    token
  );
  if (!repoInfo.ok) {
    const errMsg =
      repoInfo.data?.message ||
      `GitHub রিপো '${videoRepo}' পাওয়া যায়নি।`;
    onUpdate({ status: "error", topic: cleanTopic, message: "⚠️ " + errMsg });
    return { success: false, error: errMsg };
  }
  const branch = repoInfo.data?.default_branch || "main";

  // ২. make-video.yml ওয়ার্কফ্লো চালু করা
  const startedAt = Date.now();
  const dispatch = await ghJson(
    `https://api.github.com/repos/${videoRepo}/actions/workflows/make-video.yml/dispatches`,
    token,
    {
      method: "POST",
      body: JSON.stringify({
        ref: branch,
        inputs: { topic: cleanTopic }
      })
    }
  );

  if (!dispatch.ok) {
    const errMsg =
      dispatch.data?.message ||
      "ভিডিও ওয়ার্কফ্লো চালু করা যায়নি (টোকেনে repo ও workflow পারমিশন আছে কিনা দেখুন)।";
    onUpdate({ status: "error", topic: cleanTopic, message: "⚠️ " + errMsg });
    return { success: false, error: errMsg };
  }

  onUpdate({
    status: "building",
    topic: cleanTopic,
    message: "🎬 ভিডিও তৈরি শুরু হয়েছে (প্রায় ১.৫–২ মিনিট লাগবে)..."
  });

  // ৩. ব্যাকগ্রাউন্ডে পোলিং শুরু (অ্যাপ ব্লক না করেই চলবে)
  void pollVideoRun(videoRepo, token, cleanTopic, startedAt, onUpdate);

  return {
    success: true,
    message: `"${cleanTopic}" নিয়ে ভিডিও তৈরি শুরু হয়েছে! প্রায় ২ মিনিটের মধ্যে রেডি হলেই অ্যাপের স্ক্রিনে চলে আসবে।`
  };
}

async function pollVideoRun(
  videoRepo: string,
  token: string,
  topic: string,
  startedAt: number,
  onUpdate: (u: VideoJobUpdate) => void
) {
  let targetRunId: number | null = null;

  // সর্বোচ্চ ~৫ মিনিট (৩৫ বার x ৯ সেকেন্ড) চেক করবে
  for (let attempt = 0; attempt < 35; attempt++) {
    await new Promise((r) => setTimeout(r, attempt === 0 ? 5000 : 9000));

    try {
      if (!targetRunId) {
        const listRes = await ghJson(
          `https://api.github.com/repos/${videoRepo}/actions/runs?event=workflow_dispatch&per_page=5`,
          token
        );
        const runs = listRes.data?.workflow_runs || [];
        const matched = runs.find((r: any) => {
          const created = new Date(r.created_at).getTime();
          return (
            created >= startedAt - 15000 &&
            (r.path?.includes("make-video.yml") ||
              r.name?.includes("Create Maya Short Video"))
          );
        });
        if (matched) {
          targetRunId = matched.id;
        }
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
            topic,
            mp4Url,
            createdAt: new Date().toLocaleTimeString("bn-BD", {
              hour: "2-digit",
              minute: "2-digit"
            })
          });
          onUpdate({
            status: "ready",
            topic,
            mp4Url,
            message: `✅ "${topic}" ভিডিও রেডি! নিচের কার্ড থেকে দেখুন বা ডাউনলোড করুন।`
          });
          return;
        } else {
          onUpdate({
            status: "error",
            topic,
            message: `⚠️ ভিডিও তৈরি ব্যর্থ হয়েছে (${run.conclusion || "failed"})।`
          });
          return;
        }
      }
    } catch {
      // সাময়িক নেটওয়ার্কে পোলিং চালিয়ে যাবে
    }
  }

  onUpdate({
    status: "error",
    topic,
    message: "⚠️ ভিডিও তৈরিতে প্রত্যাশার চেয়ে বেশি সময় লাগছে—GitHub Actions চেক করুন।"
  });
}
