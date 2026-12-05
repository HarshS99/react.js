import type {
  AgentRun,
  AgentRole,
  AgentStepTrace,
  ExecutionMode,
  HealthStatus,
  KnowledgeDoc,
  TaskStatus,
  ToolCallTrace,
} from "./types";

const API_BASE = (
  process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:4000"
).replace(/\/+$/, "");

async function apiJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || data.detail || `Request failed (${res.status})`);
  }
  return data as T;
}

export function fetchHealth(): Promise<HealthStatus> {
  return apiJson<HealthStatus>("/api/health");
}

export async function fetchRuns(): Promise<AgentRun[]> {
  const data = await apiJson<{ runs: AgentRun[] }>("/api/runs");
  return data.runs;
}

export function deleteRun(runId: string): Promise<{ deleted: string }> {
  return apiJson<{ deleted: string }>(`/api/runs/${encodeURIComponent(runId)}`, {
    method: "DELETE",
  });
}

export function updateTaskStatus(
  runId: string,
  taskId: string,
  status: TaskStatus
): Promise<{ run: AgentRun; task: { id: string; status: TaskStatus } }> {
  return apiJson(
    `/api/runs/${encodeURIComponent(runId)}/tasks/${encodeURIComponent(taskId)}`,
    {
      method: "PATCH",
      body: JSON.stringify({ status }),
    }
  );
}

export async function fetchKnowledge(): Promise<KnowledgeDoc[]> {
  const data = await apiJson<{ docs: KnowledgeDoc[] }>("/api/knowledge");
  return data.docs;
}

export function addKnowledgeDoc(payload: {
  title: string;
  content: string;
  tags: string[];
}): Promise<KnowledgeDoc> {
  return apiJson<KnowledgeDoc>("/api/knowledge", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function deleteKnowledgeDoc(docId: string): Promise<{ deleted: string }> {
  return apiJson<{ deleted: string }>(
    `/api/knowledge/${encodeURIComponent(docId)}`,
    { method: "DELETE" }
  );
}

export interface StreamCallbacks {
  onRunStarted?: (payload: { run_id: string; goal: string; provider: string }) => void;
  onAgentStarted?: (payload: { agent: AgentRole; title: string }) => void;
  onToolCall?: (payload: ToolCallTrace) => void;
  onAgentCompleted?: (payload: AgentStepTrace) => void;
  onRunCompleted?: (payload: AgentRun) => void;
  onError?: (message: string) => void;
}

export async function streamAgentRun(
  payload: {
    goal: string;
    mode: ExecutionMode;
    context_notes: string;
    max_tasks: number;
  },
  callbacks: StreamCallbacks,
  signal?: AbortSignal
): Promise<void> {
  const response = await fetch(`${API_BASE}/api/runs/stream`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal,
  });

  if (!response.ok || !response.body) {
    const errBody = await response.json().catch(() => ({}));
    throw new Error(errBody.error || `Stream failed (${response.status})`);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const processBlock = (block: string) => {
    let eventName = "message";
    const dataLines: string[] = [];
    for (const line of block.split("\n")) {
      if (line.startsWith("event:")) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trim());
      }
    }
    if (dataLines.length === 0) return;

    const parsed = JSON.parse(dataLines.join("\n"));
    if (eventName === "run_started") callbacks.onRunStarted?.(parsed);
    else if (eventName === "agent_started") callbacks.onAgentStarted?.(parsed);
    else if (eventName === "tool_call") callbacks.onToolCall?.(parsed);
    else if (eventName === "agent_completed") callbacks.onAgentCompleted?.(parsed);
    else if (eventName === "run_completed") callbacks.onRunCompleted?.(parsed);
    else if (eventName === "run_error") callbacks.onError?.(parsed.error || "Unknown error");
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer = `${buffer}${decoder.decode(value, { stream: true })}`.replace(/\r\n/g, "\n");
    let idx = buffer.indexOf("\n\n");
    while (idx !== -1) {
      const block = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      if (block.trim()) processBlock(block);
      idx = buffer.indexOf("\n\n");
    }
  }

  if (buffer.trim()) {
    processBlock(buffer);
  }
}
