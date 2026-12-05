"use client";

import { useState } from "react";
import { AlertTriangle, BookOpen, Check, Copy, ShieldCheck } from "lucide-react";
import type { AgentRun } from "@/lib/types";

interface BriefViewProps {
  run: AgentRun;
}

export function BriefView({ run }: BriefViewProps) {
  const [copied, setCopied] = useState(false);

  const handleCopyMarkdown = async () => {
    const md = [
      `# ${run.goal}`,
      "",
      `> Provider: ${run.provider} | Confidence: ${Math.round(run.verification.confidence * 100)}% | Duration: ${run.total_duration_ms} ms`,
      "",
      "## Executive Summary",
      run.executive_summary,
      "",
      "## Key Findings",
      ...run.key_findings.map((f) => `- ${f}`),
      "",
      "## Action Items",
      ...run.tasks.map(
        (t) => `- [${t.status === "done" ? "x" : " "}] (${t.priority}) ${t.title} — *${t.owner_role}*`
      ),
    ].join("\n");

    await navigator.clipboard.writeText(md);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const confidencePct = Math.round(run.verification.confidence * 100);

  return (
    <div className="brief-grid">
      <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
        <div className="card-box">
          <div className="section-header">
            <h3 className="section-title">Executive Brief</h3>
            <button type="button" className="btn btn-icon" onClick={handleCopyMarkdown}>
              {copied ? <Check size={14} color="#34d399" /> : <Copy size={14} />}
              {copied ? "Copied" : "Copy Markdown"}
            </button>
          </div>
          <p style={{ margin: "0 0 12px", fontSize: "0.95rem" }}>
            {run.executive_summary}
          </p>
          <div className="muted mono" style={{ fontSize: "0.74rem" }}>
            engine: {run.provider} · total latency: {run.total_duration_ms.toFixed(1)} ms
          </div>
        </div>

        <div className="card-box">
          <h3 className="section-title">Grounded Key Findings</h3>
          <ul className="findings-list">
            {run.key_findings.map((finding, idx) => (
              <li key={idx}>{finding}</li>
            ))}
          </ul>
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
        <div className="card-box">
          <div className="section-header">
            <h3 className="section-title">
              <ShieldCheck size={15} color="#34d399" /> Critic Verification
            </h3>
            <span className="mono" style={{ fontSize: "0.86rem", fontWeight: 700 }}>
              {confidencePct}%
            </span>
          </div>
          <div className="confidence-bar">
            <div className="confidence-fill" style={{ width: `${confidencePct}%` }} />
          </div>
          <p className="muted" style={{ margin: "4px 0 8px" }}>
            {run.verification.coverage_notes}
          </p>
          <div className="muted mono" style={{ fontSize: "0.74rem" }}>
            sub-questions answered: {run.verification.answered_subquestions}/
            {run.verification.total_subquestions} · grounded claims:{" "}
            {run.verification.grounded_claims}
          </div>
          {run.verification.gaps.length > 0 && (
            <div style={{ marginTop: "10px", display: "flex", flexDirection: "column", gap: "6px" }}>
              {run.verification.gaps.map((gap, i) => (
                <div
                  key={i}
                  style={{
                    display: "flex",
                    gap: "7px",
                    alignItems: "flex-start",
                    fontSize: "0.8rem",
                    color: "#fde68a",
                  }}
                >
                  <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: "2px" }} />
                  <span>{gap}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card-box">
          <h3 className="section-title">
            <BookOpen size={14} /> Grounded Citations ({run.citations.length})
          </h3>
          {run.citations.length === 0 ? (
            <p className="muted" style={{ margin: "8px 0 0" }}>
              No knowledge base snippets matched this query. Add a document in the Knowledge tab to ground future runs.
            </p>
          ) : (
            run.citations.map((cite) => (
              <div key={cite.doc_id} className="citation-card">
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    gap: "8px",
                    fontSize: "0.82rem",
                    fontWeight: 600,
                    marginBottom: "4px",
                  }}
                >
                  <span>{cite.title}</span>
                  <span className="mono muted" style={{ fontSize: "0.72rem" }}>
                    score {cite.score}
                  </span>
                </div>
                <p className="muted" style={{ margin: 0, fontSize: "0.8rem" }}>
                  {cite.snippet}
                </p>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
