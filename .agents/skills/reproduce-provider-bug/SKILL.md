---
name: reproduce-provider-bug
description: >-
  Diagnose and reproduce provider connection, streaming, reasoning, timeout, or
  truncation bugs against the real provider endpoint with full HTTP, console,
  and DOM telemetry before editing code.
---

# Reproduce Provider Bug

Use this runbook whenever a user reports a provider failing, stalling, truncating, or misbehaving.

## Steps

1. **Check the real endpoint first** (e.g., `curl -s "$LOCAL_URL/models"`).
2. **Reproduce the user's exact prompt and model** using `npm run test:ux:local` with `LOCAL_URL`, `LOCAL_MODEL`, and `LOCAL_PROMPT` set to the exact values the user reported:
   ```bash
   LOCAL_URL="http://localhost:<port>/v1" LOCAL_MODEL="<exact-model>" LOCAL_PROMPT="<exact-prompt>" npm run test:ux:local
   ```
   Do **not** shrink the prompt to a 1-line test when diagnosing stalls, timeouts, or long-output issues.
3. **Inspect all four telemetry streams** printed by the harness:
   - Exact `POST` request body (`max_tokens`, `model`, `stream`, `stream_options`).
   - HTTP response status / `requestfailed` errors (watch for `connectMs` aborts on cold-loading models).
   - Browser console `[quixi:generation]` warnings and `pageerror`s.
   - Per-2-second DOM progression (`reasoningLen`, `answerLen`, `partCount`, `open`, `status`) to distinguish:
     - **Model cold-load / connect timeout** (`partCount` stays 1 until 30s/120s abort)
     - **UI pagination / rendering stall** (`partCount` freezes at a round number like 64 while stream continues)
     - **OPFS / SQLite write bottleneck** (slow steady trickle ~5 chunks/sec)
     - **Provider-side stop** (`finish_reason: "length"` -> `status: "stopped"`)
4. **Fix the root cause**, then re-run the **exact same command** and confirm it completes with `status: complete` and clean screenshot output.
5. **Run regression tests:** `npm run check`, `npm run test:host:web`, `npm run test:providers`, and `npm run test:ux:live`.
