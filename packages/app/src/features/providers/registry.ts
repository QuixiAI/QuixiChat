import { initialProviderCatalogs, unknownCapabilities, type ReviewedCatalog } from '@quixi/providers';
import type { ProviderConnection } from './types.ts';

/** Quick presets for local and custom OpenAI-compatible servers. */
export const localServerPresets = [
  { id: 'ollama', label: 'Ollama (localhost:11434)', baseUrl: 'http://localhost:11434/v1' },
  { id: 'lmstudio', label: 'LM Studio (localhost:1234)', baseUrl: 'http://localhost:1234/v1' },
  { id: 'llamacpp', label: 'llama.cpp (localhost:8080)', baseUrl: 'http://localhost:8080/v1' },
  { id: 'vllm', label: 'vLLM (localhost:8000)', baseUrl: 'http://localhost:8000/v1' },
] as const;

/** Product choices, independent of transport availability. OAuth registrations are supplied by the host. */
export const providerDefinitions = [
  { id: 'openai', label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', oauth: true },
  { id: 'anthropic', label: 'Anthropic', baseUrl: 'https://api.anthropic.com/v1', oauth: true },
  { id: 'grok', label: 'Grok', baseUrl: 'https://api.x.ai/v1', oauth: false },
  { id: 'gemini', label: 'Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta', oauth: false },
  { id: 'local', label: 'Local / Custom', baseUrl: 'http://localhost:11434/v1', oauth: false },
  { id: 'openrouter', label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', oauth: false },
  { id: 'deepseek', label: 'Deepseek', baseUrl: 'https://api.deepseek.com/v1', oauth: true },
  { id: 'zai', label: 'Z.ai', baseUrl: 'https://api.z.ai/api/paas/v4', oauth: true },
  { id: 'kimi', label: 'Kimi', baseUrl: 'https://api.moonshot.ai/v1', oauth: true },
  { id: 'mistral', label: 'Mistral', baseUrl: 'https://api.mistral.ai/v1', oauth: false },
  { id: 'groq', label: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', oauth: false },
  { id: 'qwen', label: 'Qwen', baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1', oauth: false },
] as const;
export interface ProviderEndpointSettings { baseUrl: string; name?: string; wire?: 'chat-completions'|'responses'|'gemini'; }
export const isLocalProvider = (id: string) => id === 'local' || id.startsWith('local-') || id === 'ollama' || id === 'lmstudio' || id === 'llamacpp';
/** User-selected compatible models have a conservative text profile, never invented pricing or multimodal support. */
export function compatibleCatalog(modelId: string): ReviewedCatalog {
  const capabilities = { ...unknownCapabilities, inputModalities: ['text' as const], outputModalities: ['text' as const], streaming: 'supported' as const, systemPromptMode: 'system' as const, parameters: ['maxOutputTokens' as const] };
  return { providerId: 'openai', review: { profile: 'openai-chat-completions-v1', reviewedAt: 0, sources: [] },
    model: { id: modelId, name: modelId || 'Choose a model', protocol: 'openai-compatible', capabilities, pricing: null, provenance: { source: 'operator_catalog', sourceUrl: null, observedAt: 0 }, raw: null },
    adapterCapabilities: capabilities, limitations: ['User-configured OpenAI-compatible text model. Pricing and context limits are unknown.'] };
}
export function providerRegistry(existing: readonly ProviderConnection[] = []): ProviderConnection[] {
  const catalogs = initialProviderCatalogs();
  const primary = providerDefinitions.map(definition => {
    const saved = existing.find(connection => connection.id === definition.id);
    const catalog = saved?.catalog ?? catalogs.find(value => value.providerId === definition.id) ?? compatibleCatalog('');
    return { ...saved, id: definition.id, label: definition.label, catalog,
      binding: saved?.binding ?? { providerId: definition.id, accountId: 'primary', destinationId: `quixi-${definition.id}-direct`, transportId: `quixi-${definition.id}-direct` },
      relayAuthorizationRequired: saved?.relayAuthorizationRequired ?? false,
      providerType: definition.id,
      discoverModels: true,
      setup: { baseUrl: definition.baseUrl, ...(definition.id==='gemini'?{wire:'gemini' as const}:definition.id==='openai'?{wire:'responses' as const}:{}), ...saved?.setup },
      authMethods: definition.oauth ? ['api-key', 'oauth'] as const : ['api-key'] as const,
    };
  });
  return [...primary, ...existing.filter(connection => !providerDefinitions.some(value => value.id === connection.id))];
}
