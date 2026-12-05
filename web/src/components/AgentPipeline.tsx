"use client";

import { CheckCircle2, Clock, Loader2, Wrench } from "lucide-react";
import type { AgentRole, AgentStepTrace, ToolCallTrace } from "@/lib/types";

const STAGE_ORDER: Array<{ role: AgentRole; label: string; subtitle: string }> = [
  { role: "planner", label: "Planner", subtitle: "Decomposes goal & picks tools" },
  { role: "researcher", label: "Researcher", subtitle: "Executes KB search & math tools" },
  { role: "critic", label: "Critic", subtitle: "Audits grounding & gaps" },
  { role: "synthesizer", label: "Synthesizer", subtitle: "Builds brief & action items" },
];

interface AgentPipelineProps {
  activeAgent: AgentRole | null;
  steps: AgentStepTrace[];
  liveToolCalls: ToolCallTrace[];
  isRunning: boolean;
}

export function AgentPipeline({
  activeAgent,
  steps,
  liveToolCalls,
  isRunning,
}: AgentPipelineProps) {
  const stepByAgent = new Map(steps.map((s) => [s.agent, s]));
  const aggregatedTools =
    steps.flatMap((s) => s.tool_calls).length > 0
      ? steps.flatMap((s) =>
          s.tool_calls.map((tc) => ({ ...tc, agent: s.agent }))
        )
      : liveToolCalls;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
      <div className="pipeline-grid">
        {STAGE_ORDER.map((stage) => {
          const completed = stepByAgent.get(stage.role);
          const running = isRunning && activeAgent === stage.role && !completed;
          const cardClass = completed
            ? "agent-card completed"
            : running
              ? "agent-card running"
              : "agent-card";

          return (
            <div key={stage.role} className={cardClass}>
              <div className="agent-badge">
                <span>{stage.label}</span>
                {completed ? (
                  <CheckCircle2 size={15} color="#34d399" />
                ) : running ? (
                  <Loader2 size={15} color="#38bdf8" className="spin" />
                ) : (
                  <Clock size={14} color="#64748b" />
                )}
              </div>
              <div style={{ fontSize: "0.84rem", fontWeight: 500 }}>
                {completed ? completed.summary : stage.subtitle}
              </div>
              <div className="muted mono" style={{ fontSize: "0.72rem", marginTop: "auto" }}>
                {completed
                  ? `${completed.duration_ms.toFixed(1)} ms`
                  : running
                    ? "Running..."
                    : "Waiting"}
              </div>
            </div>
          );
        })}
      </div>

      <div className="card-box">
        <div className="section-header">
          <h3 className="section-title">
            <Wrench size={14} /> Tool Execution Trace ({aggregatedTools.length})
          </h3>
        </div>
        {aggregatedTools.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            Run an agent query to inspect real-time tool inputs, outputs, and execution timings.
          </p>
        ) : (
          <div className="tool-trace-list">
            {aggregatedTools.map((trace, idx) => (
              <div key={`${trace.tool_name}-${idx}`} className="tool-trace">
                <div className="tool-trace-top">
                  <span>
                    {trace.agent ? `[${trace.agent}] ` : ""}
                    {trace.tool_name}
                  </span>
                  <span className="muted">{trace.duration_ms.toFixed(2)} ms</span>
                </div>
                <div style={{ marginBottom: "4px" }}>{trace.output_summary}</div>
                <div className="muted mono" style={{ fontSize: "0.73rem" }}>
                  input: {JSON.stringify(trace.input)}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
