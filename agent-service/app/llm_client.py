from __future__ import annotations

import json
import os
from typing import Any

import httpx

from .models import Citation, ExecutionMode


def resolve_provider(mode: ExecutionMode) -> str:
    if mode == "local":
        return "local-multi-agent-engine"
    if os.getenv("OPENAI_API_KEY"):
        return f"openai:{os.getenv('OPENAI_MODEL', 'gpt-4o-mini')}"
    if os.getenv("GEMINI_API_KEY"):
        return f"gemini:{os.getenv('GEMINI_MODEL', 'gemini-2.5-flash')}"
    return "local-multi-agent-engine"


async def synthesize_with_llm(
    goal: str,
    citations: list[Citation],
    note_highlights: list[str],
    math_results: list[dict[str, Any]],
    mode: ExecutionMode,
) -> tuple[dict[str, Any] | None, str]:
    """Use an external LLM when configured and allowed; otherwise return None for local fallback."""
    provider = resolve_provider(mode)
    if provider == "local-multi-agent-engine":
        return None, provider

    evidence_lines = [
        f"- [{c.title}] (score={c.score}): {c.snippet}" for c in citations
    ]
    notes_block = "\n".join(f"- {n}" for n in note_highlights) or "None"
    math_block = (
        "\n".join(f"- {m['expression']} = {m['result']}" for m in math_results)
        or "None"
    )

    system_prompt = (
        "You are the Synthesizer Agent in a multi-agent research assistant. "
        "Return strict JSON with keys: executive_summary (string), "
        "key_findings (array of 3-5 concise strings grounded in the evidence), "
        "and tasks (array of objects with title, priority [high|medium|low], owner_role)."
    )
    user_prompt = (
        f"Goal: {goal}\n\n"
        f"Knowledge Base Evidence:\n{chr(10).join(evidence_lines) or 'None'}\n\n"
        f"User Context Notes:\n{notes_block}\n\n"
        f"Computed Calculations:\n{math_block}"
    )

    try:
        async with httpx.AsyncClient(timeout=18.0) as client:
            if provider.startswith("openai:"):
                model = provider.split(":", 1)[1]
                resp = await client.post(
                    "https://api.openai.com/v1/chat/completions",
                    headers={
                        "Authorization": f"Bearer {os.environ['OPENAI_API_KEY']}",
                        "Content-Type": "application/json",
                    },
                    json={
                        "model": model,
                        "response_format": {"type": "json_object"},
                        "messages": [
                            {"role": "system", "content": system_prompt},
                            {"role": "user", "content": user_prompt},
                        ],
                        "temperature": 0.2,
                    },
                )
                resp.raise_for_status()
                raw_text = resp.json()["choices"][0]["message"]["content"]
                return json.loads(raw_text), provider

            if provider.startswith("gemini:"):
                model = provider.split(":", 1)[1]
                api_key = os.environ["GEMINI_API_KEY"]
                resp = await client.post(
                    f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
                    params={"key": api_key},
                    json={
                        "systemInstruction": {"parts": [{"text": system_prompt}]},
                        "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
                        "generationConfig": {
                            "responseMimeType": "application/json",
                            "temperature": 0.2,
                        },
                    },
                )
                resp.raise_for_status()
                raw_text = resp.json()["candidates"][0]["content"]["parts"][0]["text"]
                return json.loads(raw_text), provider
    except Exception:
        return None, "local-multi-agent-engine"

    return None, "local-multi-agent-engine"
