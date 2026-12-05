# Almanet — Multi-Agent Research & Task Assistant

A full-stack AI agent workspace built with **Next.js / React.js**, **Node.js (Express)**, and **Python (FastAPI + Pydantic)** implementing a 4-stage multi-agent pipeline with real-time SSE streaming, grounded document retrieval, safe Python tool execution, and persistent task tracking.

## Architecture

```text
Next.js + React UI (:3000)
   │  REST + Server-Sent Events (SSE)
   ▼
Node.js Express API Gateway (:4000)
   │  Validation, JSON atomic persistence (runs & tasks), SSE proxy
   ▼
Python FastAPI Multi-Agent Engine (:8000)
   ├── 1. PlannerAgent      — Decomposes goals into sub-questions & selects tools
   ├── 2. ResearcherAgent   — Executes TF-IDF KB search, note analysis, AST math tool
   ├── 3. CriticAgent       — Audits coverage, computes confidence, flags gaps
   └── 4. SynthesizerAgent  — Builds executive brief, findings & tasks (Local or OpenAI/Gemini)
```

## Key Features
- **True Multi-Agent Orchestration (`agent-service/`)**: Separates planning, tool-using research, verification, and synthesis, emitting structured timing and tool traces for every step.
- **Deterministic Local Mode + Optional Live LLMs**: Runs end-to-end out of the box with zero external API keys using local TF-IDF retrieval and safe AST arithmetic evaluation (`safe_calculate`), or seamlessly upgrades synthesis via `OPENAI_API_KEY` / `GEMINI_API_KEY`.
- **Node.js Gateway & Persistence (`api-gateway/`)**: Proxies SSE streams in real time, persists completed runs atomically in JSON (`api-gateway/data/store.json`), and syncs task status mutations (`todo` -> `in_progress` -> `done`).
- **Interactive Dashboard (`web/`)**: Live pipeline visualizer, expandable tool-call trace inspector, Markdown export, interactive task board, run history sidebar, and live Knowledge Base document indexer.

## Quick Start

1. **Install dependencies** (already installed in this workspace):
   ```bash
   python3 -m venv agent-service/.venv
   agent-service/.venv/bin/pip install -r agent-service/requirements.txt
   npm --prefix api-gateway install
   npm --prefix web install
   ```

2. **Start all 3 services** (`:8000`, `:4000`, `:3000`):
   ```bash
   npm run dev
   ```
   Then open `http://127.0.0.1:3000`.

## Running Tests & Checks

```bash
# Python agent & FastAPI tests
npm run test:python

# Node.js Express gateway tests
npm run test:gateway

# Next.js TypeScript check & production build
npm run typecheck:web
npm run build:web
```
