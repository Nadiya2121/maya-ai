import { GoogleGenAI } from "@google/genai";
import { getEffectiveConfig } from "../config/apiConfig";
import {
  listLocalProjectFiles,
  readLocalProjectFile,
  writeLocalProjectFile,
  type ToolExecutionResult
} from "./deviceBridge";

const DEVELOPER_TOOL_NAMES = new Set([
  "listLocalFiles",
  "readLocalFile",
  "writeLocalFile",
  "fixLocalCodeWithAI",
  "githubListFiles",
  "githubReadFile",
  "githubEditCodeWithAI",
  "scanProjectBugs"
]);

export function isDeveloperTool(name: string): boolean {
  return DEVELOPER_TOOL_NAMES.has(name);
}

function utf8ToBase64(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let bin = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(bin);
}

function base64ToUtf8(b64: string): string {
  const bin = atob(b64.replace(/\s/g, ""));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

function normalizeRepo(raw: string): string {
  return raw
    .trim()
    .replace(/^https?:\/\/github\.com\//i, "")
    .replace(/\.git$/i, "")
    .replace(/^\/+|\/+$/g, "");
}

function parseCodeEditResponse(rawText: string): {
  summary: string;
  code: string | null;
} {
  const summaryMatch = /SUMMARY:\s*([\s\S]*?)(?=<<<MAYA_CODE_START>>>|$)/i.exec(
    rawText
  );
  const codeMatch =
    /<<<MAYA_CODE_START>>>\s*([\s\S]*?)\s*<<<MAYA_CODE_END>>>/i.exec(rawText);

  const summary = summaryMatch
    ? summaryMatch[1].trim()
    : "কোড আপডেট করা হয়েছে।";
  let code = codeMatch ? codeMatch[1] : null;
  if (code) {
    code = code
      .replace(/^```[a-zA-Z0-9_-]*\n?/, "")
      .replace(/\n?```$/, "");
  }
  return { summary, code };
}

async function callGeminiCodeModel(prompt: string): Promise<string> {
  const cfg = getEffectiveConfig();
  if (!cfg.geminiApiKey) {
    throw new Error("Gemini API Key বসানো নেই।");
  }

  const ai = new GoogleGenAI({ apiKey: cfg.geminiApiKey });
  const candidates = Array.from(
    new Set([
      cfg.geminiCodeModel || "gemini-3.5-flash-lite",
      "gemini-3.5-flash-lite",
      "gemini-2.5-flash-lite",
      "gemini-2.5-flash"
    ])
  );

  let lastErr: unknown = null;
  for (const model of candidates) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: prompt
      });
      return response.text || "";
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const isModelNotFound =
        msg.includes("404") ||
        msg.includes("NOT_FOUND") ||
        msg.includes("no longer available");
      if (!isModelNotFound) {
        throw err;
      }
      console.warn(`[DeveloperAgent] Model ${model} unavailable, trying next...`);
    }
  }
  throw lastErr instanceof Error
    ? lastErr
    : new Error("কোনো Gemini কোড মডেল পাওয়া যায়নি।");
}

async function generateUpdatedCodeWithGemini(params: {
  filePath: string;
  existingCode: string;
  fileList: string[];
  instruction: string;
}): Promise<{ summary: string; code: string }> {
  const prompt = `You are Maya's Senior Code Engineer.
Project files: ${params.fileList.slice(0, 60).join(", ") || "Unknown"}
Target file: ${params.filePath}

User request / bug to fix:
${params.instruction}

Existing file content (empty if creating a new file):
<<<EXISTING_CODE>>>
${params.existingCode}
<<<END_EXISTING_CODE>>>

Rules:
1. Return the COMPLETE, ready-to-save updated code for '${params.filePath}' (never return partial snippets or '...' placeholders).
2. Fix any syntax errors, logic bugs, or missing imports cleanly.
3. Respond in this EXACT format:
SUMMARY: <2 short sentences in Bengali explaining what you fixed or added>
<<<MAYA_CODE_START>>>
<FULL FILE CONTENT HERE>
<<<MAYA_CODE_END>>>`;

  const rawText = await callGeminiCodeModel(prompt);
  const parsed = parseCodeEditResponse(rawText);
  if (!parsed.code) {
    throw new Error("AI থেকে সম্পূর্ণ কোড পাওয়া যায়নি, আবার চেষ্টা করুন।");
  }
  return { summary: parsed.summary, code: parsed.code };
}

export async function executeDeveloperTool(
  toolName: string,
  args: Record<string, unknown>
): Promise<ToolExecutionResult> {
  console.log(`[DeveloperAgent] Running ${toolName}`, args);

  try {
    switch (toolName) {
      case "listLocalFiles":
        return await listLocalProjectFiles();

      case "readLocalFile": {
        const filePath = String(args.filePath || "").trim();
        if (!filePath) {
          return {
            success: false,
            action: "readLocalFile",
            error: "filePath is required."
          };
        }
        return await readLocalProjectFile(filePath);
      }

      case "writeLocalFile": {
        const filePath = String(args.filePath || "").trim();
        const content = String(args.content ?? "");
        if (!filePath) {
          return {
            success: false,
            action: "writeLocalFile",
            error: "filePath is required."
          };
        }
        return await writeLocalProjectFile(filePath, content);
      }

      case "fixLocalCodeWithAI":
        return await handleFixLocalCode(
          String(args.filePath || "").trim(),
          String(args.instruction || "").trim()
        );

      case "githubListFiles":
        return await handleGithubListFiles();

      case "githubReadFile":
        return await handleGithubReadFile(String(args.filePath || "").trim());

      case "githubEditCodeWithAI":
        return await handleGithubEditCode(
          String(args.filePath || "").trim(),
          String(args.instruction || "").trim(),
          String(args.commitMessage || "").trim()
        );

      case "scanProjectBugs":
        return await handleScanProjectBugs(
          String(args.source || "auto").trim().toLowerCase(),
          String(args.focus || "").trim()
        );

      default:
        return {
          success: false,
          action: toolName,
          error: `Unknown developer tool: ${toolName}`
        };
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[DeveloperAgent] Error in ${toolName}:`, err);
    return { success: false, action: toolName, error: msg };
  }
}

async function handleFixLocalCode(
  filePath: string,
  instruction: string
): Promise<ToolExecutionResult> {
  if (!filePath || !instruction) {
    return {
      success: false,
      action: "fixLocalCodeWithAI",
      error: "filePath and instruction are required."
    };
  }

  const listRes = await listLocalProjectFiles();
  if (!listRes.success) {
    return listRes;
  }

  const readRes = await readLocalProjectFile(filePath);
  const existingCode = readRes.success && readRes.content ? readRes.content : "";

  const updated = await generateUpdatedCodeWithGemini({
    filePath,
    existingCode,
    fileList: listRes.files || [],
    instruction
  });

  const writeRes = await writeLocalProjectFile(filePath, updated.code);
  if (!writeRes.success) return writeRes;

  return {
    success: true,
    action: "fixLocalCodeWithAI",
    message: `${filePath} সেভ হয়েছে! ${updated.summary}`
  };
}

function getGithubCreds(requireToken: boolean) {
  const cfg = getEffectiveConfig();
  const repo = normalizeRepo(cfg.githubRepo);
  const token = cfg.githubToken;
  const branch = cfg.githubBranch || "main";
  if (!repo) {
    throw new Error(
      "Settings-এ GitHub Repo (যেমন Nadiya2121/maya-ai) সেভ করা নেই।"
    );
  }
  if (requireToken && !token) {
    throw new Error(
      "সরাসরি GitHub-এ ফাইল Edit ও Save করতে Settings-এ GitHub Token বসানো প্রয়োজন।"
    );
  }
  return { repo, token, branch };
}

async function githubFetch(url: string, token: string, init?: RequestInit) {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "Content-Type": "application/json"
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return await fetch(url, {
    ...init,
    headers: {
      ...headers,
      ...((init?.headers as Record<string, string>) || {})
    }
  });
}

async function handleGithubListFiles(): Promise<ToolExecutionResult> {
  const { repo, token, branch } = getGithubCreds(false);
  const res = await githubFetch(
    `https://api.github.com/repos/${repo}/git/trees/${encodeURIComponent(
      branch
    )}?recursive=1`,
    token
  );
  const data = await res.json();
  if (!res.ok) {
    return {
      success: false,
      action: "githubListFiles",
      error: data?.message || "GitHub file list failed."
    };
  }

  const files: string[] = (data.tree || [])
    .filter(
      (item: { type: string; path: string }) =>
        item.type === "blob" &&
        !item.path.startsWith("node_modules/") &&
        !item.path.startsWith("dist/") &&
        !item.path.startsWith(".git/")
    )
    .map((item: { path: string }) => item.path)
    .slice(0, 120);

  return {
    success: true,
    action: "githubListFiles",
    files,
    message: `Found ${files.length} files in ${repo} (${branch}).`
  };
}

async function handleGithubReadFile(
  filePath: string
): Promise<ToolExecutionResult & { sha?: string }> {
  if (!filePath) {
    return {
      success: false,
      action: "githubReadFile",
      error: "filePath is required."
    };
  }
  const { repo, token, branch } = getGithubCreds(false);
  const cleanPath = filePath.replace(/^\/+/, "");
  const res = await githubFetch(
    `https://api.github.com/repos/${repo}/contents/${cleanPath}?ref=${encodeURIComponent(
      branch
    )}`,
    token
  );
  const data = await res.json();
  if (!res.ok) {
    return {
      success: false,
      action: "githubReadFile",
      error: data?.message || `File '${cleanPath}' not found on GitHub.`
    };
  }

  const content = data.content ? base64ToUtf8(data.content) : "";
  return {
    success: true,
    action: "githubReadFile",
    content,
    sha: data.sha,
    message: `Read ${cleanPath} from GitHub.`
  };
}

async function handleGithubEditCode(
  filePath: string,
  instruction: string,
  commitMessage: string
): Promise<ToolExecutionResult> {
  if (!filePath || !instruction) {
    return {
      success: false,
      action: "githubEditCodeWithAI",
      error: "filePath and instruction are required."
    };
  }
  const { repo, token, branch } = getGithubCreds(true);
  const cleanPath = filePath.replace(/^\/+/, "");

  const listRes = await handleGithubListFiles();
  const existing = await handleGithubReadFile(cleanPath);
  const existingCode = existing.success && existing.content ? existing.content : "";

  const updated = await generateUpdatedCodeWithGemini({
    filePath: cleanPath,
    existingCode,
    fileList: listRes.files || [],
    instruction
  });

  const bodyPayload: Record<string, string> = {
    message: commitMessage || `Maya AI: update ${cleanPath}`,
    content: utf8ToBase64(updated.code),
    branch
  };
  if (existing.sha) {
    bodyPayload.sha = existing.sha;
  }

  const putRes = await githubFetch(
    `https://api.github.com/repos/${repo}/contents/${cleanPath}`,
    token,
    {
      method: "PUT",
      body: JSON.stringify(bodyPayload)
    }
  );
  const putData = await putRes.json();
  if (!putRes.ok) {
    return {
      success: false,
      action: "githubEditCodeWithAI",
      error: putData?.message || "GitHub commit failed."
    };
  }

  return {
    success: true,
    action: "githubEditCodeWithAI",
    message: `GitHub-এ ${cleanPath} আপডেট ও সেভ হয়েছে! ${updated.summary}`
  };
}

async function handleScanProjectBugs(
  source: string,
  focus: string
): Promise<ToolExecutionResult> {
  let useGithub = source === "github";
  let listRes: ToolExecutionResult;

  if (source === "local") {
    listRes = await listLocalProjectFiles();
  } else if (source === "github") {
    listRes = await handleGithubListFiles();
  } else {
    listRes = await listLocalProjectFiles();
    if (!listRes.success) {
      useGithub = true;
      listRes = await handleGithubListFiles();
    }
  }

  if (!listRes.success) {
    return {
      success: false,
      action: "scanProjectBugs",
      error:
        listRes.error ||
        "কোনো প্রজেক্ট ফোল্ডার বা GitHub Repo পাওয়া যায়নি। Settings থেকে সিলেক্ট করুন।"
    };
  }

  const allFiles = listRes.files || [];
  if (allFiles.length === 0) {
    return {
      success: true,
      action: "scanProjectBugs",
      message:
        "ফোল্ডারটি এখন একদম খালি! আমাকে বললেই আমি এখানে নতুন কোড ও ফাইল তৈরি করে সেভ করে দিতে পারি।"
    };
  }

  const codeFiles = allFiles.filter((f) =>
    /\.(tsx?|jsx?|html|css|json|java|py|yml)$/i.test(f)
  );

  const picked: string[] = [];
  if (focus) {
    const fLower = focus.toLowerCase();
    for (const f of codeFiles) {
      if (f.toLowerCase().includes(fLower) && picked.length < 4) {
        picked.push(f);
      }
    }
  }
  for (const f of codeFiles) {
    if (!picked.includes(f) && picked.length < 5) {
      picked.push(f);
    }
  }

  const snippets: string[] = [];
  for (const path of picked) {
    const r = useGithub
      ? await handleGithubReadFile(path)
      : await readLocalProjectFile(path);
    if (r.success && r.content) {
      snippets.push(
        `--- FILE: ${path} ---\n${r.content.slice(0, 4500)}`
      );
    }
  }

  const analysisText = await callGeminiCodeModel(
    `You are Maya, analyzing the user's software project.
All project files (${allFiles.length}): ${allFiles.slice(0, 60).join(", ")}
User focus/question: ${focus || "Find bugs, missing features, or improvements."}

Key file contents:
${snippets.join("\n\n")}

Give a clear, short, practical diagnosis in Bengali: mention exact file names, any bugs found, and suggest what you can edit next.`
  );

  return {
    success: true,
    action: "scanProjectBugs",
    message: analysisText || "প্রজেক্ট স্ক্যান সম্পন্ন হয়েছে।"
  };
}
