# Interface and chat-file UX review — 2026-09-17

## Data and scope

Live review used Edge Profile 2 at 127.0.0.1:5173, with synthetic conversations and files. The original browser profile and user archive were untouched. Reviewed conversation reading/composing, import, provider setup, documents, export, storage, preferences, portability, semantic search, and a 400px phone viewport in Edge. Warm Reading and Terminal themes were checked; the test profile was returned to Warm Reading.

## Chat is the primary file path

The user's correction supersedes the earlier document-library emphasis:

- Main navigation no longer advertises Documents, semantic indexing, portability or storage diagnostics.
- Standalone ingestion is under Preferences → Advanced tools → Files & indexing. The landing action is Chat about a file.
- The composer accepts supported files through its picker or drag-and-drop. Original bytes are retained when the message is saved.
- UTF-8 text, Markdown, CSV, JSON and XML files are carried as text in the model request, including when continuing a saved conversation. Their original File records remain unchanged.
- Text and PDF attachments register searchable document identities in the same canonical transaction as the user message. No second upload is needed.
- PDF text extraction runs serially in the background. Saved document identities are rediscovered when the app reopens. Deliberately cleared or cancelled extraction is not automatically restarted.
- Search results refresh while lexical indexing is pending. A browser test exposed the prior race where an early empty result stayed empty after indexing finished.
- File results open a reader with Back to search; ingestion controls are not shown in that path.

## Other UX fixes

- Library returns to its landing view even with a selected conversation.
- Phone navigation opens under a fixed header; Close stays visible, Escape closes it, and keyboard focus enters the menu.
- Secondary conversation tools, message actions, response settings and diagnostics are expandable.
- Preferences have clear groups and larger controls. Backup and readable export formats have explanatory cards.
- Missing attachments are identified immediately and unavailable downloads are disabled.
- Empty PDF lists use the full width; unused pagination is hidden. The incorrect blanket semantic-search-unavailable message was removed.
- Search previews are compact; duplicate empty-result messages and the landing panel are hidden during search.
- The stale Ready to save heading is cleared after export handoff.
- Provider cards, document text, content buttons, code and attachment badges follow the theme palette.

## Live verification

- Imported the synthetic layout-table-code.pdf, extracted text, searched for cobalt and opened page 1.
- Saved a portable test backup to /tmp/quixi-portable-70e8a235-ac4a-47a4-a12b-69dcece5b3e2.tar; verified its 957,952-byte file on disk.
- Quoted a message into the composer, then cleared the test draft.
- Attached synthetic JSON directly in chat, verified the staged file, then removed the unsent test attachment.
- Closed the Quixi tab, reopened it in the same isolated Edge profile, and verified the saved library and PDF search results.
- Observed no runtime errors in the Edge console during the review (development and browser advisory messages remained).

## Automated verification

- TypeScript checks and web production build passed; existing bundle-size warnings remain.
- Onboarding/mobile navigation: six checks per engine, Chromium and WebKit.
- New chat-files browser proof uses a synthetic local provider, never a live account. It covers text picker input, CSV drop, outgoing request text, original attachment preservation, automatic PDF extraction/indexing, search-result reading, advanced-only ingestion, and close/reopen persistence.
- Document/controller checks: 40 passed. Attachment checks: 26 passed. Library refresh checks: 22 passed. Archive controller checks: 23 passed. Content checks: 7 passed.
- Reproduce the new proof with npm run test:app:chat-files:browser. Result: test-results/app-chat-files-browser.json.

## Remaining capability limits

- Word files are not parsed yet. The UI states this explicitly.
- Image/audio contents do not gain OCR/transcription in this change; filenames are searchable and model-specific image/audio input remains capability-gated.
- Chat attachments retain the existing 2.5 MiB total request bound. Standalone PDF ingestion retains its separate 32 MiB bound.
- Search-by-meaning remains opt-in; ordinary text indexing is automatic.
- The live site has no configured provider transport, so end-to-end sending was verified with the isolated local test provider, not a real external account.
- This change does not add automatic retrieval of other files into outgoing prompts; it establishes the chat-first attachment and indexing path.

## Normal-chat interface pass

The follow-up review focuses on ordinary chat rather than archive administration:

- The sidebar prioritizes new conversations and saved chats. Import, export, providers and preferences sit below the conversation list. Title and archive filters are collapsed until needed; inactive paging controls are absent.
- Library search no longer sits above every conversation. A single Chat details disclosure contains metadata, editing and branch controls. The third provider-information column is removed.
- The transcript scrolls in its own region. The composer stays visible without covering messages, on desktop and mobile. Attachment and send actions share a compact footer; response, routing, comparison and maintenance controls live under More options.
- One model picker groups models by provider and changes the next response within the current conversation. Explicit choices are saved in the conversation's routing profile. Compatibility checks, transformation warnings and consequential-switch review remain enforced.
- Plain prose no longer repeats a source-view button. Formatted content retains source access. Response provenance and usage details move into message actions. Missing imported attachments display one compact, truthful card instead of duplicate names and unusable buttons.
- New conversations receive a local title from the first message (or first attachment), without a naming request to a provider. The title and first user turn commit together; generation accounts for both thread-state changes. Existing/imported/custom titles are preserved.
- Unsent text drafts survive switching conversations within the current session. Navigation with unsent attachments or active work is stopped with an explanation. The home link changes views without reloading the browser and losing session credentials.
- Provider connection setup keeps credential entry visible and groups model catalog/diagnostic material in a disclosure. Existing appearance and keyboard preferences are retained. Branding reads “Sovereign chat.”

The chat-files runner now also runs chat-ux.mjs: eleven workflow checks per engine. The additional checks send to two synthetic local provider protocols in one conversation, assert the second request contains the earlier user/assistant messages, restore drafts, inspect desktop/mobile layout bounds, exercise dark appearance and mobile keyboard navigation, download a portable archive, and reopen the profile to confirm the saved messages and provider/model choice. Screenshots are in test-results/chat-ux. These fixtures do not contact an external provider or use the user's credentials.

The follow-up also reran the 22 library checks, 89 switching checks, seven content checks, onboarding/browser checks, TypeScript and the web build. The live Edge review used the existing isolated Profile 2 and covered library, saved conversations, compact attachment references, imports and preferences. Existing user data in the original profile was not changed. Unsent drafts are session-only; saved messages and selected models are persistent. The capability limits listed above still apply.

## Screen-by-screen utility audit

Reviewed setup, Library/search, chat, Providers, Imports, Export/Restore, Preferences, portability, Documents, semantic indexing, Storage & backups, diagnostics, and all three integrity tools. Removed global storage badges, duplicate desktop headings, welcome shortcut cards, repeated local-storage reassurance, completed setup timestamps, empty saved-job sections, speculative import estimates, idle notification prompts, unavailable provider cards, empty pagination, duplicate diagnostic headings, and algorithm/schema details outside diagnostics. Connection configuration details now appear only in Providers. Prompt token counting appears only for a supported protocol; zero attachment-exclusion counts are absent.

Useful controls, accessibility status announcements, actual failures, recovery actions, backup warnings and explicit archive replacement review remain. Export notification opt-in now works during a running job without competing for its work lock (covered by a new regression check). Restore review no longer repeats validation progress or shows schema/byte counters; partial-response information appears when relevant.

Verification: 17 chat/files/UX/utility browser checks per engine, six onboarding checks per engine, and three production export/restore checks per engine passed in Chromium and WebKit. The production restore proof downloads a real backup, validates it, opens replacement review and reopens the saved review; it does not activate replacement. Archive controller suite: 24 passed. TypeScript, web build and whitespace validation passed; existing bundle-size advisories remain. Screenshot review covered the screens under test-results/utility-audit. Browser reports: test-results/app-chat-files-browser.json and test-results/utility-restore.json. All automated work used disposable profiles and synthetic history; existing user data was untouched. The external-provider capability limits above still apply.

## Provider-first landing

Startup now waits for saved provider credentials to reopen, then shows Providers when no connection exists. A connected installation keeps its Library landing. This is an initial-route choice, so explicit navigation to Library, imports or saved chats remains available without a provider and is not overridden by later connection updates. The browser utility proof checks provider-first startup, reload and explicit Library access; chat proofs still cover connecting and continuing existing conversations. The 17 checks per engine passed in Chromium and WebKit, as did TypeScript and the web build.
