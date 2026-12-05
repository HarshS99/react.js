"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  Bot,
  Database,
  FileText,
  History,
  ListChecks,
  Play,
  Square,
  Trash2,
} from "lucide-react";

import { AgentPipeline } from "@/components/AgentPipeline";
import { BriefView } from "@/components/BriefView";
import { KnowledgePanel } from "@/components/KnowledgePanel";
import { TaskBoard } from "@/components/TaskBoard";
import {
  addKnowledgeDoc,
  deleteKnowledgeDoc,
  deleteRun,
  fetchHealth,
  fetchKnowledge,
  fetchRuns,
  streamAgentRun,
  updateTaskStatus,
} from "@/lib/api";
import type {
  AgentRole,
  AgentRun,
  AgentStepTrace,
  ExecutionMode,
  HealthStatus,
  KnowledgeDoc,
  TaskStatus,
  ToolCallTrace,
} from "@/lib/types";

const STARTER_PROMPTS = [
  {
    label: "Three-tier architecture + cost calc",
    goal: "Design a Next.js, Node.js, and Python multi-agent system with SSE streaming and calculate 4000 * 0.15 / 1000000 + 1200 * 0.60 / 1000000",
    notes: "Target internship deliverable with automated tests and clear fallback behavior.",
  },
  {
    label: "Agent evaluation benchmarks",
    goal: "What evaluation metrics, latency targets, and groundedness checks should our multi-agent assistant track?",
    notes: "Focus on P95 latency, citation coverage, and tool reliability.",
  },
  {
    label: "Production resilience plan",
    goal: "Recommend reliability patterns for Node.js gateway timeouts, Pydantic validation, and local fallback modes",
    notes: "Keep local demos working even when external LLM keys are omitted.",
  },
];

type ActiveTab = "brief" | "pipeline" | "tasks" | "knowledge";

export default function HomePage() {
  const [goal, setGoal] = useState(STARTER_PROMPTS[0].goal);
  const [contextNotes, setContextNotes] = useState(STARTER_PROMPTS[0].notes);
  const [showNotes, setShowNotes] = useState(true);
  const [mode, setMode] = useState<ExecutionMode>("auto");

  const [health, setHealth] = useState<HealthStatus>({ status: "offline" });
  const [runs, setRuns] = useState<AgentRun[]>([]);
  const [selectedRun, setSelectedRun] = useState<AgentRun | null>(null);
  const [docs, setDocs] = useState<KnowledgeDoc[]>([]);

  const [activeTab, setActiveTab] = useState<ActiveTab>("brief");
  const [isRunning, setIsRunning] = useState(false);
  const [activeAgent, setActiveAgent] = useState<AgentRole | null>(null);
  const [liveSteps, setLiveSteps] = useState<AgentStepTrace[]>([]);
  const [liveToolCalls, setLiveToolCalls] = useState<ToolCallTrace[]>([]);
  const [error, setError] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  const loadWorkspaceData = useCallback(async () => {
    try {
      const [h, savedRuns, kbDocs] = await Promise.all([
        fetchHealth().catch((): HealthStatus => ({ status: "offline" })),
        fetchRuns().catch((): AgentRun[] => []),
        fetchKnowledge().catch((): KnowledgeDoc[] => []),
      ]);
      setHealth(h);
      setRuns(savedRuns);
      setDocs(kbDocs);
      if (savedRuns.length > 0) {
        setSelectedRun((prev) => prev || savedRuns[0]);
      }
    } catch {
      setHealth({ status: "offline" });
    }
  }, []);

  useEffect(() => {
    loadWorkspaceData();
  }, [loadWorkspaceData]);

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    if (goal.trim().length < 3) {
      setError("Please enter a goal of at least 3 characters.");
      return;
    }

    setError(null);
    setIsRunning(true);
    setActiveTab("pipeline");
    setActiveAgent("planner");
    setLiveSteps([]);
    setLiveToolCalls([]);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await streamAgentRun(
        { goal: goal.trim(), mode, context_notes: contextNotes.trim(), max_tasks: 6 },
        {
          onAgentStarted: (evt) => setActiveAgent(evt.agent),
          onToolCall: (trace) => setLiveToolCalls((prev) => [...prev, trace]),
          onAgentCompleted: (step) => setLiveSteps((prev) => [...prev, step]),
          onRunCompleted: (completedRun) => {
            setSelectedRun(completedRun);
            setRuns((prev) => [
              completedRun,
              ...prev.filter((r) => r.run_id !== completedRun.run_id),
            ]);
            setActiveTab("brief");
            setActiveAgent(null);
          },
          onError: (msg) => setError(msg),
        },
        controller.signal
      );
      const updatedHealth = await fetchHealth().catch((): HealthStatus => ({ status: "offline" }));
      setHealth(updatedHealth);
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        setError(err instanceof Error ? err.message : "Failed to run multi-agent workflow.");
      }
    } finally {
      setIsRunning(false);
      setActiveAgent(null);
      abortRef.current = null;
    }
  };

  const handleStop = () => {
    abortRef.current?.abort();
    setIsRunning(false);
    setActiveAgent(null);
  };

  const handleTaskStatusChange = async (
    runId: string,
    taskId: string,
    status: TaskStatus
  ) => {
    const updated = await updateTaskStatus(runId, taskId, status);
    setSelectedRun(updated.run);
    setRuns((prev) => prev.map((r) => (r.run_id === runId ? updated.run : r)));
  };

  const handleDeleteRun = async (runId: string) => {
    await deleteRun(runId);
    setRuns((prev) => {
      const next = prev.filter((r) => r.run_id !== runId);
      if (selectedRun?.run_id === runId) {
        setSelectedRun(next[0] || null);
      }
      return next;
    });
  };

  const handleAddDoc = async (payload: {
    title: string;
    content: string;
    tags: string[];
  }) => {
    const created = await addKnowledgeDoc(payload);
    setDocs((prev) => [...prev, created]);
  };

  const handleDeleteDoc = async (docId: string) => {
    await deleteKnowledgeDoc(docId);
    setDocs((prev) => prev.filter((d) => d.id !== docId));
  };

  const gatewayDot =
    health.status === "ok"
      ? "dot-ok"
      : health.status === "degraded"
        ? "dot-warn"
        : "dot-err";

  const agentDot =
    health.agent_service?.status === "ok" ? "dot-ok" : "dot-err";

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">
            <Bot size={20} />
          </div>
          <div>
            <h1>Almanet Multi-Agent Research & Task Assistant</h1>
            <p>Next.js + React UI · Node.js Express Gateway · Python FastAPI Agent Engine</p>
          </div>
        </div>
        <div className="status-pills">
          <span className="pill">
            <span className={`dot ${gatewayDot}`} />
            Gateway: {health.status}
          </span>
          <span className="pill">
            <span className={`dot ${agentDot}`} />
            Python Agents: {health.agent_service?.status || "offline"}
          </span>
          <span className="pill">
            provider: {health.agent_service?.provider || "local"}
          </span>
        </div>
      </header>

      <div className="workspace-grid">
        <aside className="sidebar">
          <div className="panel">
            <div className="section-header">
              <h2 className="section-title">
                <History size={14} /> Run History ({runs.length})
              </h2>
            </div>
            {runs.length === 0 ? (
              <p className="muted" style={{ margin: 0 }}>
                No runs saved yet. Launch a prompt to stream and persist your first multi-agent run.
              </p>
            ) : (
              <div className="history-list">
                {runs.map((run) => {
                  const isActive = selectedRun?.run_id === run.run_id;
                  return (
                    <div
                      key={run.run_id}
                      className={`history-item ${isActive ? "active" : ""}`}
                      onClick={() => {
                        setSelectedRun(run);
                        setError(null);
                      }}
                    >
                      <div className="history-goal">{run.goal}</div>
                      <div className="history-meta">
                        <span>{Math.round(run.verification.confidence * 100)}% conf</span>
                        <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                          {run.tasks.length} tasks
                          <button
                            type="button"
                            className="btn btn-icon"
                            style={{ padding: "2px 5px" }}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteRun(run.run_id);
                            }}
                            title="Delete run"
                          >
                            <Trash2 size={12} color="#fb7185" />
                          </button>
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="panel">
            <div className="section-header">
              <h2 className="section-title">
                <Database size={14} /> Knowledge Base
              </h2>
              <span className="muted mono">{docs.length} docs</span>
            </div>
            <p className="muted" style={{ margin: "0 0 10px" }}>
              Python ResearcherAgent searches indexed markdown notes & custom specs via TF-IDF.
            </p>
            <button
              type="button"
              className="btn"
              style={{ width: "100%", justifyContent: "center" }}
              onClick={() => setActiveTab("knowledge")}
            >
              <Database size={15} /> Manage Knowledge Docs
            </button>
          </div>
        </aside>

        <main className="main-column">
          <form onSubmit={handleRun} className="panel composer">
            <div className="section-header" style={{ marginBottom: 0 }}>
              <h2 className="section-title">Research Goal / Task Prompt</h2>
              <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                <label className="muted" htmlFor="mode-select">
                  Mode:
                </label>
                <select
                  id="mode-select"
                  className="select"
                  value={mode}
                  onChange={(e) => setMode(e.target.value as ExecutionMode)}
                >
                  <option value="auto">Auto (LLM if key set, else Local)</option>
                  <option value="local">Local Multi-Agent Engine</option>
                  <option value="llm">Prefer External LLM</option>
                </select>
              </div>
            </div>

            <textarea
              className="textarea"
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              placeholder="Ask the Planner, Researcher, Critic, and Synthesizer agents to investigate a question or plan a build..."
            />

            {showNotes && (
              <textarea
                className="textarea"
                style={{ minHeight: "58px" }}
                value={contextNotes}
                onChange={(e) => setContextNotes(e.target.value)}
                placeholder="Optional context notes, constraints, or metrics..."
              />
            )}

            <div className="composer-controls">
              <div className="starter-chips">
                {STARTER_PROMPTS.map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    className="chip"
                    onClick={() => {
                      setGoal(preset.goal);
                      setContextNotes(preset.notes);
                    }}
                  >
                    {preset.label}
                  </button>
                ))}
                <button
                  type="button"
                  className="chip"
                  onClick={() => setShowNotes((v) => !v)}
                >
                  {showNotes ? "Hide context notes" : "+ Add context notes"}
                </button>
              </div>

              {isRunning ? (
                <button type="button" className="btn" onClick={handleStop}>
                  <Square size={14} color="#fb7185" /> Stop Stream
                </button>
              ) : (
                <button type="submit" className="btn btn-primary">
                  <Play size={15} /> Run Agents
                </button>
              )}
            </div>

            {error && <div className="error-banner">{error}</div>}
          </form>

          <section className="panel" style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
            <div className="tabs">
              <button
                type="button"
                className={`tab-btn ${activeTab === "brief" ? "active" : ""}`}
                onClick={() => setActiveTab("brief")}
              >
                <FileText size={15} /> Brief & Citations
              </button>
              <button
                type="button"
                className={`tab-btn ${activeTab === "pipeline" ? "active" : ""}`}
                onClick={() => setActiveTab("pipeline")}
              >
                <Activity size={15} /> Agent Pipeline & Tools
              </button>
              <button
                type="button"
                className={`tab-btn ${activeTab === "tasks" ? "active" : ""}`}
                onClick={() => setActiveTab("tasks")}
              >
                <ListChecks size={15} /> Task Board (
                {selectedRun ? selectedRun.tasks.length : 0})
              </button>
              <button
                type="button"
                className={`tab-btn ${activeTab === "knowledge" ? "active" : ""}`}
                onClick={() => setActiveTab("knowledge")}
              >
                <Database size={15} /> Knowledge Base ({docs.length})
              </button>
            </div>

            {activeTab === "knowledge" ? (
              <KnowledgePanel
                docs={docs}
                onAdd={handleAddDoc}
                onDelete={handleDeleteDoc}
              />
            ) : activeTab === "pipeline" ? (
              <AgentPipeline
                activeAgent={activeAgent}
                steps={isRunning ? liveSteps : selectedRun?.steps || liveSteps}
                liveToolCalls={liveToolCalls}
                isRunning={isRunning}
              />
            ) : !selectedRun ? (
              <p className="muted" style={{ margin: "6px 0" }}>
                Click <strong>Run Agents</strong> above to execute the 4-stage multi-agent workflow and populate this workspace.
              </p>
            ) : activeTab === "brief" ? (
              <BriefView run={selectedRun} />
            ) : (
              <TaskBoard
                runId={selectedRun.run_id}
                tasks={selectedRun.tasks}
                onStatusChange={handleTaskStatusChange}
              />
            )}
          </section>
        </main>
      </div>
    </div>
  );
}
