const MEMORY_STORAGE_KEY = "maya_persistent_memories_v1";
const MAX_MEMORIES = 35;

export interface MemoryItem {
  id: string;
  fact: string;
  createdAt: string;
}

export function getMemories(): MemoryItem[] {
  try {
    const raw = localStorage.getItem(MEMORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function addMemory(fact: string): { added: boolean; memories: MemoryItem[] } {
  const clean = fact.trim();
  if (!clean) return { added: false, memories: getMemories() };

  const current = getMemories();
  const duplicate = current.some(
    (m) => m.fact.toLowerCase() === clean.toLowerCase()
  );
  if (duplicate) {
    return { added: false, memories: current };
  }

  const next: MemoryItem[] = [
    {
      id: String(Date.now()),
      fact: clean,
      createdAt: new Date().toLocaleDateString("bn-BD")
    },
    ...current
  ].slice(0, MAX_MEMORIES);

  localStorage.setItem(MEMORY_STORAGE_KEY, JSON.stringify(next));
  return { added: true, memories: next };
}

export function clearMemories(): void {
  localStorage.removeItem(MEMORY_STORAGE_KEY);
}

export function formatMemoriesForPrompt(): string {
  const list = getMemories();
  if (list.length === 0) return "No saved user memories yet.";
  return list.map((m, i) => `${i + 1}. ${m.fact}`).join("\n");
}
