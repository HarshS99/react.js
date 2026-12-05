from __future__ import annotations

import json
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse

from .knowledge_base import KnowledgeBase
from .llm_client import resolve_provider
from .models import AgentRunRequest, AgentRunResponse, KnowledgeDoc, KnowledgeDocCreate
from .orchestrator import MultiAgentOrchestrator


DEFAULT_KNOWLEDGE_DIR = Path(__file__).resolve().parent.parent / "knowledge"


def create_app(
    knowledge_dir: Path | None = None, step_delay_s: float = 0.04
) -> FastAPI:
    app = FastAPI(title="Almanet Multi-Agent Service", version="1.0.0")
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_methods=["*"],
        allow_headers=["*"],
    )

    kb = KnowledgeBase(knowledge_dir or DEFAULT_KNOWLEDGE_DIR)
    orchestrator = MultiAgentOrchestrator(kb, step_delay_s=step_delay_s)

    @app.get("/health")
    def health() -> dict[str, object]:
        return {
            "status": "ok",
            "provider": resolve_provider("auto"),
            "docs_count": len(kb.list_docs()),
        }

    @app.get("/knowledge", response_model=list[KnowledgeDoc])
    def list_knowledge() -> list[KnowledgeDoc]:
        return kb.list_docs()

    @app.post("/knowledge", response_model=KnowledgeDoc, status_code=201)
    def add_knowledge(payload: KnowledgeDocCreate) -> KnowledgeDoc:
        return kb.add_doc(payload)

    @app.delete("/knowledge/{doc_id}")
    def delete_knowledge(doc_id: str) -> dict[str, str]:
        if not kb.delete_doc(doc_id):
            raise HTTPException(
                status_code=404,
                detail="User document not found or built-in documents cannot be deleted.",
            )
        return {"deleted": doc_id}

    @app.post("/agents/run", response_model=AgentRunResponse)
    async def run_agents(payload: AgentRunRequest) -> AgentRunResponse:
        return await orchestrator.run(payload)

    @app.post("/agents/stream")
    async def stream_agents(payload: AgentRunRequest) -> StreamingResponse:
        async def event_generator():
            async for item in orchestrator.stream_run(payload):
                yield f"event: {item['event']}\ndata: {json.dumps(item['data'])}\n\n"

        return StreamingResponse(event_generator(), media_type="text/event-stream")

    return app


app = create_app()
