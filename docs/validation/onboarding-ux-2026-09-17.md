# Onboarding UX verification — 2026-09-17

Verified in Microsoft Edge at `http://127.0.0.1:5173/`, using a new unsigned-in **Profile 2**. The original Edge profile and its Quixi archive were not modified. Existing unrelated workspace edits were preserved.

## Observed problems and fixes

- The five-step wizard led with internal storage details and duplicated the landing page. Replaced it with import and provider choices, with storage, extension pairing and semantic search in optional disclosures.
- “Install browser extension” only navigated to pairing. Renamed the action to describe pairing an installed extension.
- Setup counted registered provider definitions as connected accounts (two reported while zero were usable). It now uses live configured adapters and explains unavailable host connections. Unavailable providers no longer offer unusable credential forms; an import action remains available.
- Opening an imported conversation hid setup, while Preferences disabled the only way to resume it. Explicit return/finish controls and a usable Continue setup action now work with a selected conversation.
- A shared global flex style squeezed the import form into one horizontal row. The import panel now lays out fields and actions vertically, with optional storage details and an explicit required-label hint.
- Completed imports now put a direct reading action above the form.
- Finishing after appearance changes used a stale shared preference revision. Completion now reads the current revision before saving; failures still keep setup available.
- Claude exports have no source active-branch field. They previously opened as an empty conversation despite containing messages. Newly created Claude imports select a local reading leaf, checkpointed before work resolution and recorded as a separate import notice. Source metadata and all branches remain intact. Reimport still preserves existing local state; older imports with no selected branch receive an accurate branch-selection prompt.
- Removed the observed missing-favicon 404 by providing the application icon.

## Direct Edge checks

1. Imported the repository’s synthetic ChatGPT export and opened Comet design.
2. Reproduced the empty-view bug using the synthetic Claude export.
3. After the fix, imported a uniquely identified copy named Onboarding verification — Garden. The Read action immediately displayed both “Suggest a fictional garden.” and “Design a small herb garden.”
4. Returned to setup while this conversation was selected, visited Providers, and verified the unavailable state and import alternative.
5. Changed the timestamp preference, resumed setup, and finished successfully on the first click.
6. Closed the Quixi tab, opened a new tab at the same URL in Profile 2, and verified all three test conversations remained. Setup stayed hidden, the preference remained enabled, and Preferences showed the saved completion timestamp.
7. Reopened the verification conversation and confirmed both messages remained readable.
8. Inspected the reopened page’s DevTools console: no runtime errors; only the React development-tools informational message. DevTools still reported advisory Issues separately.
9. Visual inspection confirmed the two-choice setup and vertically arranged import form.

## Automated checks

- `npm run typecheck`: passed.
- `npm run test:app:onboarding`: 4 passed, including shared-preference revision and failed-save recovery.
- `npm run test:importers`: 22 passed, including out-of-order Claude branches, interruption recovery and reimport preservation.
- `npm run test:app:onboarding:browser`: 5 scenario checks each in Chromium and WebKit; completion survives persistent-profile reopening, setup resumes with a selected conversation, and optional semantic enabling does not prematurely finish setup.
- `npm run build --workspace @quixi/web`: passed, with existing bundle-size warnings.

## Scope

Success here is readable imported history, not a live provider response. This local site has no configured provider transport, and no credentials were supplied or transmitted. The UI now states that limitation directly. Persistent storage was declined by Edge; Quixi continued working and the tab-reopen persistence check passed. No user archive was cleared, restored over, or migrated by these checks.
