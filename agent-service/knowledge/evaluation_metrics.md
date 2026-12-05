# AI Agent Evaluation Metrics & Benchmarks

## Key Quality & Operational Metrics
When evaluating a multi-agent research assistant, teams track both answer quality and runtime efficiency:

- **Groundedness / Citation Coverage**: Percentage of claims backed by retrieved sources (target: >= 85% for internal knowledge tasks).
- **Task Extraction Precision**: Relevance and actionability of generated follow-up tasks (measured via checklist completion rates).
- **End-to-End Latency (P50 / P95)**: Typical multi-agent pipeline latency targets are under 2.5 seconds in local/cached mode and under 12 seconds with external LLM calls.
- **Cost per Run**: Calculated as `(input_tokens * input_rate) + (output_tokens * output_rate)`. For example, 4,000 input tokens at $0.15/1M plus 1,200 output tokens at $0.60/1M equals `$0.00132` per run, or `$1.32` per 1,000 runs.
- **Tool Success Rate**: Ratio of tool calls returning valid structured output without timeouts or schema errors (target: >= 99%).
