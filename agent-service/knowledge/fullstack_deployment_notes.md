# Full-Stack AI Service Integration Guide

## Recommended Three-Tier Architecture
When combining **Next.js / React.js**, **Node.js**, and **Python** for an AI agent product:

- **Frontend (Next.js + React.js)**: Renders interactive prompt workflows, real-time agent pipeline progress via Server-Sent Events (SSE), source citation cards, and editable task boards.
- **API Gateway / BFF (Node.js + Express)**: Handles request validation, user session/run persistence, task state mutations, rate limiting, and SSE streaming proxy between the browser and Python backend.
- **AI Engine (Python + FastAPI)**: Runs the multi-agent orchestration graph, retrieval over markdown/JSON documents, tool execution, and optional external LLM API calls (`OPENAI_API_KEY` or `GEMINI_API_KEY`).

## Streaming Progress with SSE
Using Server-Sent Events (`text/event-stream`) from Python through Node.js to React lets the UI display each agent transition (`planner` -> `researcher` -> `critic` -> `synthesizer`) without polling or complex WebSocket boilerplate.

## Resilience & Fallbacks
- Always validate agent JSON payloads with strict schemas (Pydantic in Python, structural validation in Node.js).
- Support a deterministic local execution mode when external LLM keys are absent so demos, automated tests, and CI pipelines remain reliable.
