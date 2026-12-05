from __future__ import annotations

import asyncio
import re
import time
import uuid
from collections.abc import AsyncIterator
from typing import Any

from .knowledge_base import KnowledgeBase
from .llm_client import resolve_provider, synthesize_with_llm
from .models import (
    AgentRunRequest,
    AgentRunResponse,
    AgentStepTrace,
    Citation,
    TaskItem,
    ToolCallTrace,
    VerificationReport,
)
from .tools import (
    analyze_context_notes,
    extract_action_tasks,
    extract_math_expressions,
    run_knowledge_search,
    safe_calculate,
)


def _decompose_goal(goal: str) -> list[str]:
    parts = [
        p.strip(" ?.")
        for p in re.split(r"\b(?:and|then|plus)\b|[?;]+", goal, flags=re.IGNORECASE)
        if len(p.strip()) >= 6
    ]
    subquestions = parts[:3] if len(parts) >= 2 else [goal.strip()]
    if len(subquestions) == 1:
        subquestions.append(f"What implementation steps and risks apply to: {goal.strip()[:80]}")
    return subquestions


class MultiAgentOrchestrator:
    """Executes the 4-stage Planner -> Researcher -> Critic -> Synthesizer pipeline."""

    def __init__(self, kb: KnowledgeBase, step_delay_s: float = 0.04):
        self.kb = kb
        self.step_delay_s = step_delay_s

    async def stream_run(self, req: AgentRunRequest) -> AsyncIterator[dict[str, Any]]:
        run_id = f"run-{uuid.uuid4().hex[:10]}"
        pipeline_start = time.perf_counter()
        provider_hint = resolve_provider(req.mode)
        steps: list[AgentStepTrace] = []

        yield {
            "event": "run_started",
            "data": {"run_id": run_id, "goal": req.goal, "provider": provider_hint},
        }

        # 1. Planner Agent
        yield {
            "event": "agent_started",
            "data": {"agent": "planner", "title": "Planner Agent — Goal Decomposition"},
        }
        t0 = time.perf_counter()
        subquestions = _decompose_goal(req.goal)
        math_exprs = extract_math_expressions(f"{req.goal} {req.context_notes}")
        planned_tools = ["workspace_knowledge_search", "task_extractor"]
        if req.context_notes.strip():
            planned_tools.append("context_note_analyzer")
        if math_exprs:
            planned_tools.append("safe_calculator")

        if self.step_delay_s > 0:
            await asyncio.sleep(self.step_delay_s)

        planner_step = AgentStepTrace(
            agent="planner",
            title="Planner Agent — Goal Decomposition",
            summary=f"Decomposed goal into {len(subquestions)} sub-question(s) and selected {len(planned_tools)} tool(s).",
            duration_ms=round((time.perf_counter() - t0) * 1000, 2),
            details={"subquestions": subquestions, "planned_tools": planned_tools},
        )
        steps.append(planner_step)
        yield {"event": "agent_completed", "data": planner_step.model_dump()}

        # 2. Researcher Agent (Tool Execution)
        yield {
            "event": "agent_started",
            "data": {"agent": "researcher", "title": "Researcher Agent — Tool Execution & Retrieval"},
        }
        t1 = time.perf_counter()
        research_traces: list[ToolCallTrace] = []
        citation_map: dict[str, Citation] = {}

        for subq in subquestions:
            found, trace = run_knowledge_search(self.kb, subq, top_k=3)
            research_traces.append(trace)
            yield {"event": "tool_call", "data": {"agent": "researcher", **trace.model_dump()}}
            for item in found:
                existing = citation_map.get(item.doc_id)
                if not existing or item.score > existing.score:
                    citation_map[item.doc_id] = item

        note_highlights, note_trace = analyze_context_notes(req.context_notes, req.goal)
        research_traces.append(note_trace)
        yield {"event": "tool_call", "data": {"agent": "researcher", **note_trace.model_dump()}}

        math_results: list[dict[str, Any]] = []
        for expr in math_exprs[:3]:
            try:
                value, calc_trace = safe_calculate(expr)
                math_results.append({"expression": expr, "result": value})
                research_traces.append(calc_trace)
                yield {"event": "tool_call", "data": {"agent": "researcher", **calc_trace.model_dump()}}
            except ValueError:
                pass

        citations = sorted(citation_map.values(), key=lambda c: c.score, reverse=True)[:4]
        if self.step_delay_s > 0:
            await asyncio.sleep(self.step_delay_s)

        researcher_step = AgentStepTrace(
            agent="researcher",
            title="Researcher Agent — Tool Execution & Retrieval",
            summary=(
                f"Executed {len(research_traces)} tool call(s); retrieved {len(citations)} "
                f"source(s) and {len(note_highlights)} note highlight(s)."
            ),
            duration_ms=round((time.perf_counter() - t1) * 1000, 2),
            tool_calls=research_traces,
            details={
                "citations_count": len(citations),
                "math_results": math_results,
            },
        )
        steps.append(researcher_step)
        yield {"event": "agent_completed", "data": researcher_step.model_dump()}

        # 3. Critic / Verifier Agent
        yield {
            "event": "agent_started",
            "data": {"agent": "critic", "title": "Critic Agent — Evidence Verification"},
        }
        t2 = time.perf_counter()
        gaps: list[str] = []
        if not citations:
            gaps.append("No matching local knowledge base documents were found for this topic.")
        if not req.context_notes.strip() and len(citations) < 2:
            gaps.append("Adding custom context notes or documents would improve domain specificity.")
        if req.mode == "llm" and provider_hint == "local-multi-agent-engine":
            gaps.append("Live LLM mode requested, but no OPENAI_API_KEY or GEMINI_API_KEY is set; used local engine.")

        answered_count = len(subquestions) if (citations or note_highlights or math_results) else 0
        raw_confidence = 0.42 + min(len(citations), 3) * 0.14 + (0.1 if note_highlights else 0.0) + (0.08 if math_results else 0.0)
        confidence = round(min(max(raw_confidence, 0.35), 0.96), 2)

        verification = VerificationReport(
            confidence=confidence,
            grounded_claims=len(citations) + len(note_highlights) + len(math_results),
            total_subquestions=len(subquestions),
            answered_subquestions=answered_count,
            coverage_notes=(
                f"Verified {len(citations)} knowledge citation(s), {len(note_highlights)} context note(s), "
                f"and {len(math_results)} computed metric(s)."
            ),
            gaps=gaps,
        )

        if self.step_delay_s > 0:
            await asyncio.sleep(self.step_delay_s)

        critic_step = AgentStepTrace(
            agent="critic",
            title="Critic Agent — Evidence Verification",
            summary=f"Rated confidence at {int(confidence * 100)}% with {len(gaps)} noted gap(s).",
            duration_ms=round((time.perf_counter() - t2) * 1000, 2),
            details=verification.model_dump(),
        )
        steps.append(critic_step)
        yield {"event": "agent_completed", "data": critic_step.model_dump()}

        # 4. Synthesizer Agent
        yield {
            "event": "agent_started",
            "data": {"agent": "synthesizer", "title": "Synthesizer Agent — Brief & Action Plan"},
        }
        t3 = time.perf_counter()
        llm_payload, actual_provider = await synthesize_with_llm(
            req.goal, citations, note_highlights, math_results, req.mode
        )

        synth_traces: list[ToolCallTrace] = []
        if llm_payload and isinstance(llm_payload.get("executive_summary"), str):
            executive_summary = llm_payload["executive_summary"].strip()
            key_findings = [
                str(item).strip()
                for item in llm_payload.get("key_findings", [])
                if str(item).strip()
            ][:5]
            raw_tasks = llm_payload.get("tasks", [])
            tasks = [
                TaskItem(
                    id=f"task-{idx}",
                    title=str(item.get("title", "")).strip() or f"Follow up step {idx}",
                    priority=item.get("priority", "medium")
                    if item.get("priority") in {"high", "medium", "low"}
                    else "medium",
                    owner_role=str(item.get("owner_role", "Developer")),
                    status="todo",
                )
                for idx, item in enumerate(raw_tasks[: req.max_tasks], start=1)
                if isinstance(item, dict)
            ]
            if not tasks:
                tasks, task_trace = extract_action_tasks(req.goal, key_findings, req.max_tasks)
                synth_traces.append(task_trace)
        else:
            key_findings = []
            for cite in citations[:3]:
                key_findings.append(f"[{cite.title}] {cite.snippet}")
            for note in note_highlights[:2]:
                key_findings.append(f"[User Context] {note}")
            for calc in math_results:
                key_findings.append(f"[Calculated] {calc['expression']} = {calc['result']}")
            if not key_findings:
                key_findings.append(
                    f"Scoped initial execution plan for '{req.goal}' across {len(subquestions)} sub-question(s); add documents to deepen citations."
                )

            tasks, task_trace = extract_action_tasks(req.goal, key_findings, req.max_tasks)
            synth_traces.append(task_trace)
            yield {"event": "tool_call", "data": {"agent": "synthesizer", **task_trace.model_dump()}}

            top_sources = ", ".join(c.title for c in citations[:2]) or "user prompt analysis"
            executive_summary = (
                f"Completed multi-agent analysis for '{req.goal}' using {actual_provider}. "
                f"Grounded {len(key_findings)} finding(s) primarily from {top_sources} "
                f"and generated {len(tasks)} prioritized action item(s) at {int(confidence * 100)}% confidence."
            )

        if self.step_delay_s > 0:
            await asyncio.sleep(self.step_delay_s)

        synthesizer_step = AgentStepTrace(
            agent="synthesizer",
            title="Synthesizer Agent — Brief & Action Plan",
            summary=f"Produced executive brief, {len(key_findings)} finding(s), and {len(tasks)} task(s) via {actual_provider}.",
            duration_ms=round((time.perf_counter() - t3) * 1000, 2),
            tool_calls=synth_traces,
            details={"provider": actual_provider, "tasks_generated": len(tasks)},
        )
        steps.append(synthesizer_step)
        yield {"event": "agent_completed", "data": synthesizer_step.model_dump()}

        total_ms = round((time.perf_counter() - pipeline_start) * 1000, 2)
        response = AgentRunResponse(
            run_id=run_id,
            goal=req.goal,
            provider=actual_provider,
            executive_summary=executive_summary,
            key_findings=key_findings,
            citations=citations,
            verification=verification,
            tasks=tasks,
            steps=steps,
            total_duration_ms=total_ms,
        )
        yield {"event": "run_completed", "data": response.model_dump()}

    async def run(self, req: AgentRunRequest) -> AgentRunResponse:
        final_payload: dict[str, Any] | None = None
        async for item in self.stream_run(req):
            if item["event"] == "run_completed":
                final_payload = item["data"]
        assert final_payload is not None
        return AgentRunResponse.model_validate(final_payload)
