"use client";

import { useState } from "react";
import { CheckSquare, Circle, Clock } from "lucide-react";
import type { TaskItem, TaskStatus } from "@/lib/types";

interface TaskBoardProps {
  runId: string;
  tasks: TaskItem[];
  onStatusChange: (runId: string, taskId: string, status: TaskStatus) => Promise<void>;
}

const NEXT_STATUS: Record<TaskStatus, TaskStatus> = {
  todo: "in_progress",
  in_progress: "done",
  done: "todo",
};

export function TaskBoard({ runId, tasks, onStatusChange }: TaskBoardProps) {
  const [filter, setFilter] = useState<"all" | TaskStatus>("all");
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const doneCount = tasks.filter((t) => t.status === "done").length;
  const visible = filter === "all" ? tasks : tasks.filter((t) => t.status === filter);

  const handleToggle = async (task: TaskItem) => {
    setUpdatingId(task.id);
    try {
      await onStatusChange(runId, task.id, NEXT_STATUS[task.status]);
    } finally {
      setUpdatingId(null);
    }
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
      <div className="composer-controls">
        <div className="muted">
          Action Items synced to Node.js Gateway:{" "}
          <strong style={{ color: "var(--text)" }}>
            {doneCount}/{tasks.length} completed
          </strong>
        </div>
        <div style={{ display: "flex", gap: "6px" }}>
          {(["all", "todo", "in_progress", "done"] as const).map((status) => (
            <button
              key={status}
              type="button"
              className={`chip ${filter === status ? "active" : ""}`}
              style={
                filter === status
                  ? { borderColor: "var(--accent)", color: "var(--accent)" }
                  : undefined
              }
              onClick={() => setFilter(status)}
            >
              {status.replace("_", " ")}
            </button>
          ))}
        </div>
      </div>

      {visible.length === 0 ? (
        <p className="muted">No tasks match the selected filter.</p>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
          {visible.map((task) => (
            <div key={task.id} className="task-row">
              <div className="task-left">
                <button
                  type="button"
                  className="btn btn-icon"
                  disabled={updatingId === task.id}
                  onClick={() => handleToggle(task)}
                  title="Cycle status: todo -> in_progress -> done"
                >
                  {task.status === "done" ? (
                    <CheckSquare size={16} color="#34d399" />
                  ) : task.status === "in_progress" ? (
                    <Clock size={16} color="#fbbf24" />
                  ) : (
                    <Circle size={16} color="#94a3b8" />
                  )}
                </button>
                <div>
                  <div
                    style={{
                      fontSize: "0.9rem",
                      textDecoration: task.status === "done" ? "line-through" : "none",
                      color: task.status === "done" ? "var(--text-muted)" : "var(--text)",
                    }}
                  >
                    {task.title}
                  </div>
                  <div className="muted mono" style={{ fontSize: "0.72rem" }}>
                    owner: {task.owner_role} · status: {task.status}
                  </div>
                </div>
              </div>
              <span className={`priority-pill priority-${task.priority}`}>
                {task.priority}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
