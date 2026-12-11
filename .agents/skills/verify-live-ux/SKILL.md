---
name: verify-live-ux
description: >-
  Run the QuixiChat live Playwright UX and streaming verification harness against
  the running web app (mock Ollama with >100 parts and/or real local Ollama) and
  visually inspect captured screenshots. Use before finishing any UI, composer,
  provider, or streaming change.
---

# Verify Live UX

Run this workflow before reporting any UI, interaction, provider, or streaming task complete.

## Steps

1. **Ensure the web dev server is reachable** at `http://127.0.0.1:5173/` (the harness will auto-start Vite if nothing is listening, or reuse an existing dev server).
2. **Run the deterministic live UX suite:**
   ```bash
   npm run test:ux:live
   ```
   This verifies in real Chromium:
   - Connecting via `Local / Custom`, reloading the page, and auto-reconnecting without clicking Connect again.
   - `Shift+Enter` inserts a newline; `Enter` sends and immediately clears the composer draft.
   - Streaming >120 chunks (past the historical 64-part boundary) with `Thinking…` expanded mid-stream, verifying it stays open, grows continuously, hides `View source` inside `.quixi-reasoning` and `.user-bubble`, and finishes cleanly as `Reasoning` + formatted code block.
   - Inline prompt editing (`Edit` -> edit -> `Enter`) regenerates the response.
   - Zero `pageerror`s and zero unexpected console errors.
3. **If the change touches streaming, providers, or local models**, also run against the active local OpenAI-compatible server:
   ```bash
   LOCAL_URL="http://localhost:<port>/v1" LOCAL_MODEL="<model>" LOCAL_PROMPT="<prompt>" npm run test:ux:local
   ```
4. **Visually inspect screenshots** written to `test-results/ux-live/` using `read_file`:
   - `test-results/ux-live/mock-complete.png`
   - `test-results/ux-live/mock-edited.png`
   - `test-results/ux-live/ollama-complete.png` (when `test:ux:ollama` was run)
5. **Fix anything visibly off** (misalignment, stray `<details>`, clipped buttons, raw unformatted chrome) before reporting back.
