export type AgentRole = "planner" | "researcher" | "critic" | "synthesizer";
export type ExecutionMode = "auto" | "local" | "llm";
export type TaskStatus = "todo" | "in_progress" | "done";
export type TaskPriority = "high" | "medium" | "low";

export interface ToolCallTrace {
  tool_name: string;
  input: Record<string, unknown>;
  output_summary: string;
  duration_ms: number;
  status: "success" | "error";
  agent?: AgentRole;
}

export interface AgentStepTrace {
  agent: AgentRole;
  title: string;
  status: "completed" | "failed";
  summary: string;
  duration_ms: number;
  tool_calls: ToolCallTrace[];
  details: Record<string, unknown>;
}

export interface Citation {
  doc_id: string;
  title: string;
  snippet: string;
  score: number;
}

export interface TaskItem {
  id: string;
  title: string;
  priority: TaskPriority;
  owner_role: string;
  status: TaskStatus;
}

export interface VerificationReport {
  confidence: number;
  grounded_claims: number;
  total_subquestions: number;
  answered_subquestions: number;
  coverage_notes: string;
  gaps: string[];
}

export interface AgentRun {
  run_id: string;
  goal: string;
  provider: string;
  executive_summary: string;
  key_findings: string[];
  citations: Citation[];
  verification: VerificationReport;
  tasks: TaskItem[];
  steps: AgentStepTrace[];
  total_duration_ms: number;
  created_at?: string;
}

export interface KnowledgeDoc {
  id: string;
  title: string;
  content: string;
  tags: string[];
  source: "builtin" | "user";
  word_count: number;
}

export interface HealthStatus {
  status: "ok" | "degraded" | "offline";
  gateway?: string;
  stored_runs?: number;
  agent_service?: {
    status: string;
    provider?: string;
    docs_count?: number;
    error?: string;
  };
}
