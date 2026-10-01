# Provider setup and discovery

Historical setup checkpoint. See [the completed provider upgrades and OpenRouter repair](provider-upgrades-2026-09-17.md) for current credential persistence, native protocols, discovery enrichment, OAuth visibility and validation.

The Providers screen shows 14 logo tiles: OpenAI compatible (vLLM logo), Ollama, LM Studio, llama.cpp, OpenRouter, OpenAI, Anthropic, Deepseek, Z.ai, Kimi, Gemini, Mistral, Groq and Qwen. Connect with a base URL and key; models are discovered automatically and selected in chat. The compatible tile supports multiple named local or remote endpoints. Internal local IDs remain stable for saved settings. HTTP is supported on loopback; remote endpoints require HTTPS.

Only endpoint names and URLs persist in browser settings. API keys use the existing session secret store. No user archive was changed. Changing a connected endpoint requires disconnecting first. Privacy classification follows the endpoint hostname rather than the provider tile.

Discovery uses each base URL's /models endpoint, with native /api/tags for Ollama and pagination for Anthropic. Unknown models receive conservative text streaming capabilities; context limits and pricing remain unknown. Existing reviewed profiles are retained when available. Empty lists and failed discovery have explicit recovery through Refresh models. Browser-direct access depends on provider CORS. Live keys were not available; synthetic verification does not establish live account access.

Reference evidence: OpenClaw's provider-self-hosted-setup separates provider instances from model choices; its Ollama model discovery uses /api/tags. Its LM Studio implementation also has native discovery and loaded-instance management; Quixi currently uses LM Studio's compatible /v1/models endpoint without model-loading controls.

## OAuth extension points

`apps/web/src/provider-oauth.ts` exports `providerOAuthRegistrations`. Fill in the provider-approved authorization endpoint, token endpoint, issuer, public client ID, redirect URI, scopes, timeout and registration ID. First save that provider's endpoint configuration in the UI, then reopen the app so the OAuth registration binds to its saved destination. The existing host owns PKCE, one-use state, popup/callback checks, cancellation and session token storage. Use the existing web OAuth callback page. Never put a client secret in the browser build.

The shared `ProviderConnection.oauth` field links a provider to its host registration; `ProviderSettingsController.signIn` validates the returned binding before publishing its adapter. Changing endpoint settings clears the old OAuth link until startup binds the new configuration. A provider-specific device flow or nonstandard token exchange should be implemented behind the host boundary rather than in the React panel.

No production OAuth registration is supplied or asserted to work. Selecting OAuth on OpenAI, Anthropic, Deepseek, Z.ai or Kimi explicitly says it is not available in this build and offers API key instead. Website/subscription login must not be assumed to authorize that provider's chat API.

## Sources

- [Gemini compatible API](https://ai.google.dev/gemini-api/docs/openai)
- [Mistral models](https://docs.mistral.ai/api/endpoint/models)
- [Groq models](https://console.groq.com/docs/models)

## Verification

The provider registry browser runner exercises production web code in disposable Chromium and WebKit profiles with intercepted synthetic requests. It covers 14 logo tiles, model discovery, native Ollama lists, paginated Anthropic lists, empty/error recovery, an additional remote compatible endpoint, 15 streamed replies while switching connections in one conversation, reload persistence and endpoint removal. Keys are absent from saved settings. Screenshots and report are under test-results/provider-registry.

The preceding provider controller suite passed 35 tests, adapter suite 98 tests, and chat/files/UX checks passed 17 per browser engine. TypeScript and the production web build pass.
