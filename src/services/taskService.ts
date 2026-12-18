const TASKS_STORAGE_KEY = "maya_today_tasks_v1";

export interface TaskItem {
  id: string;
  title: string;
  done: boolean;
  createdAt: string;
}

export function getTasks(): TaskItem[] {
  try {
    const raw = localStorage.getItem(TASKS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveTasks(tasks: TaskItem[]): void {
  localStorage.setItem(TASKS_STORAGE_KEY, JSON.stringify(tasks));
}

export function addTask(title: string): {
  added: boolean;
  tasks: TaskItem[];
  task?: TaskItem;
} {
  const clean = title.trim();
  if (!clean) return { added: false, tasks: getTasks() };

  const current = getTasks();
  const exists = current.some(
    (t) => t.title.toLowerCase() === clean.toLowerCase() && !t.done
  );
  if (exists) return { added: false, tasks: current };

  const task: TaskItem = {
    id: String(Date.now()),
    title: clean,
    done: false,
    createdAt: new Date().toLocaleTimeString("bn-BD", {
      hour: "2-digit",
      minute: "2-digit"
    })
  };
  const next = [task, ...current].slice(0, 30);
  saveTasks(next);
  return { added: true, tasks: next, task };
}

export function completeTaskByQuery(query: string): {
  updated: boolean;
  tasks: TaskItem[];
  task?: TaskItem;
} {
  const q = query.trim().toLowerCase();
  const current = getTasks();
  let target: TaskItem | undefined;

  const next = current.map((t) => {
    if (!target && (t.id === query || t.title.toLowerCase().includes(q))) {
      target = { ...t, done: true };
      return target;
    }
    return t;
  });

  if (target) {
    saveTasks(next);
    return { updated: true, tasks: next, task: target };
  }
  return { updated: false, tasks: current };
}

export function toggleTaskById(id: string): TaskItem[] {
  const next = getTasks().map((t) =>
    t.id === id ? { ...t, done: !t.done } : t
  );
  saveTasks(next);
  return next;
}

export function deleteTaskById(id: string): TaskItem[] {
  const next = getTasks().filter((t) => t.id !== id);
  saveTasks(next);
  return next;
}

export function formatTasksForPrompt(): string {
  const list = getTasks();
  if (list.length === 0) return "No tasks added for today yet.";
  return list
    .map((t, i) => `${i + 1}. [${t.done ? "DONE" : "OPEN"}] ${t.title}`)
    .join("\n");
}
