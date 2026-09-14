# Local v1 feature gate

Date: 2026-09-14. Plan: [24](../plans/24_validate_scale_and_release_hosts.md)
task "Complete the local v1 feature gate with plans 12–14 and 23". Traceability:
[traceability.md](traceability.md).

## What this gate is

One consolidated, dated run that the local v1 feature set — compare/critique
and bulk migration (12), onboarding, themes and accessibility (13), documents
(14), and recovery through Quixi Doctor (23) — passes its automated
qualification on the current tree on this machine, in both engines where the
scenario is browser-based. OCR is optional and out of scope; the
semantic-enabled gate is plan 24's separate semantic task; provider-live and
user-session items are named exclusions below.

Environment: macOS 26.6.2 (Darwin 25.6.0, arm64), Node v22.23.1, Playwright
1.63.0 Chromium and WebKit; run under concurrent development load (the ninth
1M-message stress run held the machine — timings are not release numbers and
none are claimed here).

## Consolidated run (2026-09-14, all passing)

| Family | Scenario | Result |
| --- | --- | --- |
| Shared application (chat, providers, switching, compare, portability, themes, archives, search) | `npm run test:app:browser` | 101 checks per engine (Chromium, WebKit) |
| Onboarding (five steps, storage status, capability marks) | `npm run test:app:onboarding:browser` | 8 checks per engine |
| Documents (PDF open, navigation, dense/malformed/encrypted/1,001-page recovery) | `npm run test:app:documents:browser` | 16 checks per engine ([document-ui-browser.json](../../packages/app/src/features/documents/tests/browser/results/document-ui-browser.json)) |
| Recovery — Quixi Doctor, diagnostics, storage health | `npm run test:app:storage-health:browser` | 19 checks per engine |
| Switching/routing (12/10) | `npm run test:app:switching` | 89 tests |
| Summaries/compaction review (12/10) | `npm run test:app:summaries` | 31 tests |
| Migration review (12) | `npm run test:app:migration` | 4 tests |
| Interaction preferences incl. themes (13) | `npm run test:app:preferences` | 12 tests |
| Startup failure and schema recovery (03/23) | `npm run test:app:startup` | 4 tests |
| Document storage source (14) | `npm run test:app:documents` | 38 tests |

The underlying per-family qualification records these scenarios consolidate
live in the linked validation documents; this gate is the dated cross-family
re-run on one tree, not new evidence for any single family.

## Explicit exclusions (verified elsewhere or owned elsewhere, not silently green)

- **Screen-reader session** (plan 13's open criterion): a human VoiceOver/NVDA
  session, HUMAN_DO item 8. The automated audits (accessible names, contrast,
  landmarks, focus) are part of the shared-app proof above.
- **Live providers** (plans 05/06/10): controlled fixtures only here;
  HUMAN_DO item 1.
- **Semantic-enabled gate**: plan 24's semantic task gates plans 16–22
  separately; every scenario above runs product-core without enrolment.
- **Other hosts** (installed Safari, Windows, Linux): plan 24's host gates,
  HUMAN_DO items 6–7.
- **Official provider export captures and the real extension run**:
  HUMAN_DO items 3–4.
- **Release archive at scale**: the 1M-message export/restore is the
  in-flight ninth stress run, recorded in [storage-stress.md](storage-stress.md)
  when it lands.
