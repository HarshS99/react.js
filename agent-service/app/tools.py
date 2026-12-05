from __future__ import annotations

import ast
import operator
import re
import time
from typing import Any

from .knowledge_base import KnowledgeBase, tokenize
from .models import Citation, TaskItem, ToolCallTrace


_BINARY_OPS: dict[type[ast.operator], Any] = {
    ast.Add: operator.add,
    ast.Sub: operator.sub,
    ast.Mult: operator.mul,
    ast.Div: operator.truediv,
    ast.FloorDiv: operator.floordiv,
    ast.Mod: operator.mod,
    ast.Pow: operator.pow,
}

_UNARY_OPS: dict[type[ast.unaryop], Any] = {
    ast.UAdd: operator.pos,
    ast.USub: operator.neg,
}

_SAFE_FUNCS: dict[str, Any] = {
    "abs": abs,
    "round": round,
    "min": min,
    "max": max,
    "sum": sum,
}


def _eval_ast(node: ast.AST) -> float:
    if isinstance(node, ast.Expression):
        return _eval_ast(node.body)
    if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)):
        return float(node.value)
    if isinstance(node, ast.BinOp) and type(node.op) in _BINARY_OPS:
        left = _eval_ast(node.left)
        right = _eval_ast(node.right)
        if isinstance(node.op, ast.Pow) and abs(right) > 12:
            raise ValueError("Exponent exceeds safe bound")
        return float(_BINARY_OPS[type(node.op)](left, right))
    if isinstance(node, ast.UnaryOp) and type(node.op) in _UNARY_OPS:
        return float(_UNARY_OPS[type(node.op)](_eval_ast(node.operand)))
    if isinstance(node, ast.Call) and isinstance(node.func, ast.Name):
        fn = _SAFE_FUNCS.get(node.func.id)
        if fn is None:
            raise ValueError(f"Unsupported function: {node.func.id}")
        args = [_eval_ast(arg) for arg in node.args]
        return float(fn(*args))
    if isinstance(node, (ast.List, ast.Tuple)):
        raise ValueError("Sequences are only valid inside sum/min/max")
    raise ValueError(f"Unsupported expression node: {type(node).__name__}")


def safe_calculate(expression: str) -> tuple[float, ToolCallTrace]:
    start = time.perf_counter()
    cleaned = expression.strip()
    try:
        parsed = ast.parse(cleaned, mode="eval")
        if (
            isinstance(parsed.body, ast.Call)
            and isinstance(parsed.body.func, ast.Name)
            and parsed.body.func.id in {"sum", "min", "max"}
            and len(parsed.body.args) == 1
            and isinstance(parsed.body.args[0], (ast.List, ast.Tuple))
        ):
            fn = _SAFE_FUNCS[parsed.body.func.id]
            values = [_eval_ast(elt) for elt in parsed.body.args[0].elts]
            result = float(fn(values))
        else:
            result = _eval_ast(parsed)
        duration = round((time.perf_counter() - start) * 1000, 2)
        formatted = int(result) if result.is_integer() else round(result, 6)
        trace = ToolCallTrace(
            tool_name="safe_calculator",
            input={"expression": cleaned},
            output_summary=f"Evaluated '{cleaned}' = {formatted}",
            duration_ms=duration,
            status="success",
        )
        return float(formatted), trace
    except Exception as exc:
        duration = round((time.perf_counter() - start) * 1000, 2)
        trace = ToolCallTrace(
            tool_name="safe_calculator",
            input={"expression": cleaned},
            output_summary=f"Calculation failed: {exc}",
            duration_ms=duration,
            status="error",
        )
        raise ValueError(str(exc)) from exc


def extract_math_expressions(text: str) -> list[str]:
    pattern = r"(?<![A-Za-z0-9_.])(?:\d+(?:\.\d+)?(?:\s*[+\-*/%]\s*\d+(?:\.\d+)?)+)(?![A-Za-z0-9_.])"
    return [match.strip() for match in re.findall(pattern, text)]


def run_knowledge_search(
    kb: KnowledgeBase, query: str, top_k: int = 4
) -> tuple[list[Citation], ToolCallTrace]:
    start = time.perf_counter()
    citations = kb.search(query, top_k=top_k)
    duration = round((time.perf_counter() - start) * 1000, 2)
    titles = ", ".join(c.title for c in citations[:3]) or "none"
    trace = ToolCallTrace(
        tool_name="workspace_knowledge_search",
        input={"query": query, "top_k": top_k},
        output_summary=f"Found {len(citations)} grounded document(s): {titles}",
        duration_ms=duration,
        status="success",
    )
    return citations, trace


def analyze_context_notes(
    context_notes: str, goal: str
) -> tuple[list[str], ToolCallTrace]:
    start = time.perf_counter()
    clean_notes = context_notes.strip()
    if not clean_notes:
        duration = round((time.perf_counter() - start) * 1000, 2)
        trace = ToolCallTrace(
            tool_name="context_note_analyzer",
            input={"chars": 0},
            output_summary="No user context notes provided.",
            duration_ms=duration,
            status="success",
        )
        return [], trace

    goal_tokens = set(tokenize(goal))
    raw_lines = [
        line.strip(" -*\t")
        for line in re.split(r"[\n.]+", clean_notes)
        if len(line.strip()) >= 8
    ]
    ranked: list[tuple[int, str]] = []
    for line in raw_lines:
        overlap = len(set(tokenize(line)) & goal_tokens)
        ranked.append((overlap, line))
    ranked.sort(key=lambda pair: pair[0], reverse=True)
    highlights = [item[1] for item in ranked[:4]]

    duration = round((time.perf_counter() - start) * 1000, 2)
    trace = ToolCallTrace(
        tool_name="context_note_analyzer",
        input={"chars": len(clean_notes), "lines_scanned": len(raw_lines)},
        output_summary=f"Extracted {len(highlights)} relevant note highlight(s).",
        duration_ms=duration,
        status="success",
    )
    return highlights, trace


def extract_action_tasks(
    goal: str, findings: list[str], max_tasks: int = 6
) -> tuple[list[TaskItem], ToolCallTrace]:
    start = time.perf_counter()
    lower = goal.lower()
    candidates: list[tuple[str, str, str]] = []

    if any(k in lower for k in ["architect", "design", "system", "stack", "next", "node", "python"]):
        candidates.extend([
            ("Define API contracts between Next.js, Node.js gateway, and Python agent service", "high", "Backend"),
            ("Implement streaming SSE progress events for multi-agent pipeline visibility", "high", "Full-Stack"),
            ("Add deterministic fallback mode alongside optional LLM provider configuration", "medium", "AI Eng"),
        ])
    if any(k in lower for k in ["metric", "eval", "cost", "latency", "benchmark", "test"]):
        candidates.extend([
            ("Instrument per-agent latency and tool success rate logging", "high", "AI Eng"),
            ("Verify grounded citation coverage and run automated API/agent tests", "high", "QA"),
        ])
    if any(k in lower for k in ["deploy", "prod", "launch", "docker", "security", "scale"]):
        candidates.extend([
            ("Configure environment secrets, health checks, and CORS boundaries", "high", "DevOps"),
            ("Set request timeouts and retry budgets on the Node.js gateway", "medium", "Backend"),
        ])

    if not candidates:
        candidates = [
            (f"Clarify scope and acceptance criteria for: {goal[:60]}", "high", "Lead"),
            ("Gather and index relevant source documents into the knowledge base", "medium", "Researcher"),
            ("Review agent verification gaps before executing downstream actions", "medium", "Reviewer"),
            ("Validate deliverables with reproducible tests and documentation", "low", "QA"),
        ]

    if len(candidates) < max_tasks and findings:
        candidates.append((
            "Convert grounded key findings into shareable team documentation",
            "low",
            "Lead",
        ))

    tasks: list[TaskItem] = []
    for idx, (title, priority, owner) in enumerate(candidates[:max_tasks], start=1):
        tasks.append(
            TaskItem(
                id=f"task-{idx}",
                title=title,
                priority=priority,  # type: ignore[arg-type]
                owner_role=owner,
                status="todo",
            )
        )

    duration = round((time.perf_counter() - start) * 1000, 2)
    trace = ToolCallTrace(
        tool_name="task_extractor",
        input={"goal_length": len(goal), "findings_count": len(findings), "max_tasks": max_tasks},
        output_summary=f"Generated {len(tasks)} prioritized action item(s).",
        duration_ms=duration,
        status="success",
    )
    return tasks, trace
