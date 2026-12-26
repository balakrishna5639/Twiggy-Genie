---
name: eval-runner
description: Build and run the evaluation script over the sample intents and report honest metrics. Use when writing evals, changing the agent prompt or model, or updating the README.
---
# Evals

- One command (npm run eval). Run all 40 intents if quota allows, never fewer than 25.
- Each intent gets a fresh user through /api/eval/token and runs end to end against the real agent and tools.
- Judge from database state (cart, order), not the wording of replies.
- Report task success, constraint violations (target 0), average tool calls, latency (p50, p95), tokens and cost, model name and date.
- Save per-intent traces as JSON. Retry rate-limit errors with backoff and report them separately.
- Never edit expected outcomes or special-case intent text.
- Keep a short log of one failure: what happened, the cause, the fix, before and after. The walkthrough asks for it.
