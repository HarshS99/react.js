# Multi-Agent Architecture Patterns

## Core Agent Roles
A production multi-agent research and task system typically splits reasoning across specialized agents rather than relying on a single monolithic prompt:

1. **Planner Agent**: Breaks an ambiguous user goal into explicit sub-questions, constraints, and an execution plan specifying which tools are needed.
2. **Researcher Agent (Tool Executor)**: Invokes deterministic tools—such as local knowledge search, document readers, calculators, or web APIs—to collect grounded evidence and record citations.
3. **Critic / Verifier Agent**: Audits retrieved evidence against the original prompt, checks for missing angles, resolves conflicts, and assigns a confidence score.
4. **Synthesizer Agent**: Formats the verified evidence into an executive summary, grounded findings with citations, and concrete action items with priorities.

## Why Separate Agents Matter
- **Observability**: Each stage emits structured inputs, outputs, latencies, and tool traces so developers can debug hallucinations or retrieval failures.
- **Reliability**: Deterministic Python tools handle math, parsing, and retrieval, while LLMs focus on planning and synthesis.
- **Latency & Cost**: Lightweight steps can run deterministic heuristics or smaller models, reserving heavier reasoning for synthesis and verification.
