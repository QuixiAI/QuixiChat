# QuixiChat Agent Rules

These rules apply to every task in `/Users/eric/QuixiChat`.

## 1. Product & UX Standard

- **Reference bar:** Match the visual quality, ergonomics, and conventions of **Claude**, **ChatGPT**, **OpenWebUI** (`/Users/eric/open-webui`), and **QuixiDesk** (`/Users/eric/quixi-desk`).
- **Non-negotiable chat ergonomics:**
  - `Enter` sends; `Shift+Enter` inserts a newline. Never make basic chat ergonomics depend on a buried setting.
  - Draft clears immediately on send; composer auto-grows and auto-focuses on new/opened chats.
  - Inline prompt editing (`Edit` -> edit in place -> `Enter` / `Send` regenerates immediately).
  - Reasoning traces (`delta.reasoning`, `delta.reasoning_content`, `delta.thinking`) stream live inside a single collapsible `Thinking…` -> `Reasoning` block that stays open if the user expands it mid-stream.
  - Saved no-auth local providers (Ollama, LM Studio, llama.cpp, vLLM) auto-reconnect across reloads unless explicitly disconnected.
  - Keep message chrome clean: no stray `<details>` boxes, no visible `View source` inside user bubbles or reasoning blocks, no setup banners in active chats.
- **No artificial limits:** Do not impose arbitrary user-facing caps (e.g. 64-part UI truncation, 1024-token default output limits on reasoning models, 30s connect timeouts for cold-loading local models, or arbitrary part-page limits). Challenge defensive defaults in the codebase when they degrade real usage.
- **Scope boundary:** Multi-provider chat import (ChatGPT, Claude, Gemini, Grok) belongs in **v1**. Chat/Work mode toggle belongs in **v2** (`docs/plans/v2.md` §16.5).

## 2. Definition of Done (Mandatory Verification)

Unit tests alone **never** prove a UI, interaction, provider, or streaming change works. Before reporting any user-facing change complete:

1. **Run typecheck/build:** `npm run check` (or targeted `npm run typecheck` + relevant package tests).
2. **Run live browser verification:**
   - For any UI, composer, provider, or streaming change, run `npm run test:ux:live`.
   - For local-model / streaming changes, also run `npm run test:ux:local` against your active local OpenAI-compatible server (set `LOCAL_URL`, `LOCAL_MODEL`, `LOCAL_PROMPT`).
3. **Reproduce the user's exact workload:** If the user reports a bug with a specific prompt, model, or provider, reproduce that **exact** prompt against that **real** provider before and after fixing. Never substitute a tiny toy prompt to declare a streaming or long-output bug fixed.
4. **Visually inspect screenshots:** Open the generated screenshots in `test-results/ux-live/` with `read_file` and verify layout, typography, spacing, and absence of clutter before replying.
5. **Do a full sweep:** When fixing a reported UX bug, check adjacent states (reload, empty state, streaming state, completed state, error state, dark mode) so the user does not have to find the next obvious bug one screenshot at a time.

## 3. Observability & Error Handling

- Never swallow provider or storage errors into generic `"Response failed."` states without logging diagnostic detail (`console.warn` with `[quixi:*]` prefix including provider, model, status, error code, and message).
- Keep raw stream provenance intact in `@quixi/providers` (`generation.ts`) while coalescing tiny network chunks at the host transfer boundary (`apps/web/src/host/transfers.ts`).

## 4. Key Commands

| Purpose | Command |
| :--- | :--- |
| Full check (SQLite + typecheck + web/desktop/ext builds) | `npm run check` |
| Live UX & streaming verification (mock server, >100 parts) | `npm run test:ux:live` |
| Live local-server verification (`LOCAL_URL`, `LOCAL_MODEL`, `LOCAL_PROMPT`) | `npm run test:ux:local` |
| Web host transfer/HTTP/OPFS tests | `npm run test:host:web` |
| Provider adapter & generation tests | `npm run test:providers` |
| App browser suites | `npm run test:app:chat-files:browser`, `npm run test:app:onboarding:browser`, `node packages/app/tests/browser/provider-registry-run.mjs` |
| Playwright E2E suite | `npm run test:e2e` |

## 5. Workspace Skills

Use the project skills under `.agents/skills/` when relevant:
- `verify-live-ux` — Run and inspect the live browser UX & streaming verification harness.
- `reproduce-provider-bug` — Capture exact HTTP request/response, SSE chunks, part counts, and console diagnostics against real providers.
- `ui-redesign` — Reference-driven UI design and visual audit workflow.
