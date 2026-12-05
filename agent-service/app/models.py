from __future__ import annotations

from typing import Any, Literal
from pydantic import BaseModel, Field


AgentRole = Literal["planner", "researcher", "critic", "synthesizer"]
ExecutionMode = Literal["auto", "local", "llm"]
TaskStatus = Literal["todo", "in_progress", "done"]
TaskPriority = Literal["high", "medium", "low"]


class ToolCallTrace(BaseModel):
    tool_name: str
    input: dict[str, Any]
    output_summary: str
    duration_ms: float
    status: Literal["success", "error"] = "success"


class AgentStepTrace(BaseModel):
    agent: AgentRole
    title: str
    status: Literal["completed", "failed"] = "completed"
    summary: str
    duration_ms: float
    tool_calls: list[ToolCallTrace] = Field(default_factory=list)
    details: dict[str, Any] = Field(default_factory=dict)


class Citation(BaseModel):
    doc_id: str
    title: str
    snippet: str
    score: float


class TaskItem(BaseModel):
    id: str
    title: str
    priority: TaskPriority = "medium"
    owner_role: str = "Developer"
    status: TaskStatus = "todo"


class VerificationReport(BaseModel):
    confidence: float = Field(ge=0.0, le=1.0)
    grounded_claims: int
    total_subquestions: int
    answered_subquestions: int
    coverage_notes: str
    gaps: list[str] = Field(default_factory=list)


class AgentRunRequest(BaseModel):
    goal: str = Field(..., min_length=3, max_length=4000)
    mode: ExecutionMode = "auto"
    context_notes: str = Field(default="", max_length=12000)
    max_tasks: int = Field(default=6, ge=1, le=12)


class AgentRunResponse(BaseModel):
    run_id: str
    goal: str
    provider: str
    executive_summary: str
    key_findings: list[str]
    citations: list[Citation]
    verification: VerificationReport
    tasks: list[TaskItem]
    steps: list[AgentStepTrace]
    total_duration_ms: float


class KnowledgeDocCreate(BaseModel):
    title: str = Field(..., min_length=2, max_length=160)
    content: str = Field(..., min_length=10, max_length=30000)
    tags: list[str] = Field(default_factory=list)


class KnowledgeDoc(BaseModel):
    id: str
    title: str
    content: str
    tags: list[str] = Field(default_factory=list)
    source: Literal["builtin", "user"] = "builtin"
    word_count: int = 0
