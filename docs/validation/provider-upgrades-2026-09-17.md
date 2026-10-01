# Provider upgrades and OpenRouter repair — 2026-09-17

## OpenRouter failure

The public catalog fetched from `https://openrouter.ai/api/v1/models` contained 445 models, 738,471 bytes and 35,423 JSON nodes. Discovery incorrectly passed the entire catalog through the single-stream-event parser, whose structural limit is 20,000 nodes. That produced “Provider event structure exceeds parser bounds” despite a valid catalog.

Discovery now has its own bounded parser: 8 MiB, 250,000 nodes, depth 32, with the existing 2,048-model limit. Stream-event limits remain unchanged. The actual public catalog passes through the provider adapter and reports 445 models and healthy discovery. This verifies catalog loading, not a paid generation or the user's API key. Repeated health and connection error text is displayed once.

Regression coverage uses a 600-model catalog larger than 1 MiB and checks malformed, excessive, and deeply nested input. The browser workflow uses 502 OpenRouter models and completes a synthetic chat with one of them.

## Implemented reference-inspired behavior

- Fourteen provider tiles, including Gemini, Mistral, Groq and llama.cpp. Provider setup has no model-ID field; chat owns model selection. The compatible provider supports named local or remote endpoints.
- Provider request profiles choose token parameter names, optional request fields, reasoning controls, content encoding and local-server idle timeouts.
- Passive capability discovery uses hosted metadata, Ollama `/api/show`, llama.cpp `/props` and LM Studio native model metadata. Unknown limits stay unknown. Discovered loading/availability information is shown when supplied; discovery never downloads or loads a model.
- Model catalogs are cached by endpoint/credential scope, marked stale while refreshing, and refreshed in the background. Cache failure does not prevent chat.
- Fresh OpenAI connections default to Responses; fresh Gemini connections default to native streaming and token counting. Advanced connection settings retain compatible alternatives; saved compatible configurations retain their format. Native envelopes normalize into Quixi's existing events and raw response retention.
- Outgoing history projections normalize tool IDs and validate tool/result pairing without rewriting owned chat history. Unsupported native inputs are rejected explicitly. Existing reasoning compatibility checks remain in force.
- HTTP 429/503 responses can retry at most twice before any output, respecting bounded Retry-After. Partial output and ambiguous transport failures are never automatically replayed.
- Browser API-key persistence is opt-in and passphrase encrypted (AES-GCM, PBKDF2-SHA256). Locking removes active handles; reopening requires unlocking. Wrong passwords and stale-tab writes preserve stored ciphertext. Host credential mutation failures roll back the saved change. Desktop host persistence remains the existing implementation.
- Configured OAuth supports PKCE and single-flight, rotating session token refresh. Sign-in is visible only when a trusted provider registration exists. Refresh tokens remain session-only.

Design evidence is in [the nine-project reference review](provider-reference-review-2026-09-17.md). Implementations were written for Quixi's existing archive and host contracts rather than copying reference application identities or orchestration.

## OAuth setup and remaining boundaries

Register an approved browser public client in `apps/web/src/provider-oauth.ts`, or supply equivalent JSON through the trusted build setting `VITE_QUIXI_OAUTH_CONFIG`. Entries are keyed by provider ID and use `WebOAuthConfiguration` without `binding`; startup binds them to the configured destination. Include the approved issuer, authorization/token endpoints, public client ID, callback URI, scopes, registration ID and timeout required by that type. No client secret belongs in this build. Standard registrations bind on initial startup; changing an endpoint requires a restart before OAuth rebinds.

No production provider client registrations are included. Website or subscription login does not establish authorization for a provider's API. Provider-specific device authorization or nonstandard exchanges still require a host implementation when applicable. Native Responses/Gemini mapping is covered with synthetic protocol fixtures; live paid requests were not made. Opaque Responses reasoning items and Gemini thought signatures are retained as raw evidence but are not implemented as native signed continuation replay. Audio-native mapping, embeddings, managed server installation, model downloads and cloud enterprise authentication are outside these implemented chat connection paths.

Protocol references: [OpenAI Responses](https://developers.openai.com/api/reference/typescript/resources/beta/subresources/responses/methods/create), [Gemini generation](https://ai.google.dev/api/generate-content).

## Verification

- Provider regression suite: 108 passed, including catalog bounds, native mappings, history projection and retries.
- Provider controller suite: 35 passed.
- Browser host suite: 32 passed; additional native-model path validation: 2 passed (Chromium and WebKit).
- Existing OAuth browser checks: 44 passed; added refresh concurrency checks: 2 passed.
- Credential vault tests: 3 passed, including encrypted reopen and failed-host rollback.
- Production-entry workflows passed in disposable Chromium and WebKit profiles: provider setup, discovery, 15 synthetic replies while switching providers in one conversation, wrong-passphrase recovery, encrypted-key reopen, endpoint removal, responsive tiles and zero page errors.
- Public OpenRouter catalog loaded through the actual adapter: 445 models, complete, healthy.
- Type checking, production web build and whitespace checks passed. Build retains the existing large-chunk advisory.

The workflows used separate temporary profiles and synthetic credentials; existing user archives and credentials were not edited. Reports/screenshots are generated under `test-results/provider-registry` and `test-results/provider-registry.json`.
