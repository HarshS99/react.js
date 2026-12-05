"use client";

import { useState } from "react";
import { Database, Plus, Trash2 } from "lucide-react";
import type { KnowledgeDoc } from "@/lib/types";

interface KnowledgePanelProps {
  docs: KnowledgeDoc[];
  onAdd: (payload: { title: string; content: string; tags: string[] }) => Promise<void>;
  onDelete: (docId: string) => Promise<void>;
}

export function KnowledgePanel({ docs, onAdd, onDelete }: KnowledgePanelProps) {
  const [title, setTitle] = useState("");
  const [tagsRaw, setTagsRaw] = useState("");
  const [content, setContent] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (title.trim().length < 2 || content.trim().length < 10) {
      setError("Enter a title (2+ chars) and document content (10+ chars).");
      return;
    }

    setSubmitting(true);
    try {
      const tags = tagsRaw
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);
      await onAdd({ title: title.trim(), content: content.trim(), tags });
      setTitle("");
      setTagsRaw("");
      setContent("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save document.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
      <form onSubmit={handleSubmit} className="card-box" style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
        <div className="section-header" style={{ marginBottom: 0 }}>
          <h3 className="section-title">
            <Plus size={14} /> Add Document to Python Researcher Knowledge Base
          </h3>
        </div>
        {error && <div className="error-banner">{error}</div>}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
          <input
            className="input"
            placeholder="Document title (e.g., Q4 Architecture Spec)"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
          <input
            className="input"
            placeholder="Tags (comma-separated, e.g., api, roadmap)"
            value={tagsRaw}
            onChange={(e) => setTagsRaw(e.target.value)}
          />
        </div>
        <textarea
          className="textarea"
          placeholder="Paste notes, specs, or metrics here so the Researcher Agent can cite them immediately..."
          value={content}
          onChange={(e) => setContent(e.target.value)}
        />
        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <button type="submit" className="btn btn-primary" disabled={submitting}>
            <Plus size={15} /> {submitting ? "Indexing..." : "Index Document"}
          </button>
        </div>
      </form>

      <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
        <h3 className="section-title">
          <Database size={14} /> Indexed Documents ({docs.length})
        </h3>
        {docs.map((doc) => (
          <div key={doc.id} className="card-box">
            <div className="section-header">
              <div>
                <div style={{ fontWeight: 600, fontSize: "0.94rem" }}>{doc.title}</div>
                <div className="muted mono" style={{ fontSize: "0.73rem" }}>
                  {doc.source} · {doc.word_count} words
                  {doc.tags.length > 0 ? ` · tags: ${doc.tags.join(", ")}` : ""}
                </div>
              </div>
              {doc.source === "user" && (
                <button
                  type="button"
                  className="btn btn-icon"
                  onClick={() => onDelete(doc.id)}
                  title="Delete custom document"
                >
                  <Trash2 size={14} color="#fb7185" />
                </button>
              )}
            </div>
            <p className="muted" style={{ margin: 0, whiteSpace: "pre-wrap" }}>
              {doc.content.length > 320 ? `${doc.content.slice(0, 320)}...` : doc.content}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}
