---
name: ui-redesign
description: >-
  Reference-driven UI design and visual verification workflow for QuixiChat.
  Use when designing, redesigning, or auditing chat layout, composer, sidebar,
  provider cards, or message rendering.
---

# UI Redesign & Visual Audit

## Steps

1. **Inspect reference implementations before editing:**
   - Check `/Users/eric/quixi-desk` and `/Users/eric/open-webui` for proven interaction patterns (composer pill, inline prompt edit, collapsible reasoning trace, sidebar hierarchy, action bars).
   - Match Claude and ChatGPT dark charcoal visual restraint: clean `52px` header, centered empty state, floating pill composer, hover/subtle icon action bars, slide-over details drawer.
2. **Eliminate anti-patterns during any UI sweep:**
   - No raw HTML `<details>` clutter (`Chat details`, `Supported files`, `Original provider content`, `More options`) sitting open or boxy in the main chat flow.
   - No visible `View source` links inside `.user-bubble` or `.quixi-reasoning`.
   - No onboarding/setup banners inside an active chat view.
   - Keep `Enter` = send and `Shift+Enter` = newline unconditionally.
3. **Verify visually in a real browser:**
   - Run `npm run test:ux:live` and inspect every screenshot in `test-results/ux-live/` with `read_file`.
   - Check empty state, active streaming with expanded `Thinking…`, completed message with code blocks, and inline prompt edit state.
4. **Run app browser regression suites:**
   - `npm run test:app:chat-files:browser`
   - `npm run test:app:onboarding:browser`
   - `node packages/app/tests/browser/provider-registry-run.mjs`
