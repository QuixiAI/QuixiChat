import type { JsonObject } from '@quixi/core/model';
import { unknownCapabilities, type ModelDescription } from './types.ts';
export interface RequestProfile {
  reasoningField?: 'reasoning_effort'|'reasoning';
  wire?: import("./native-wire.ts").Wire;
  maxTokensField: 'max_tokens' | 'max_completion_tokens';
  sendStore: boolean;
  streamingUsage: boolean;
  stringContent: boolean;
  idleMs: number;
}
/** Transport behavior belongs to the connection, not guessed from its hostname. */
export function providerProfile(type: string): RequestProfile {
  return { maxTokensField: type === 'openai' ? 'max_completion_tokens' : 'max_tokens', sendStore: type === 'openai', streamingUsage: !['gemini'].includes(type), stringContent: false, idleMs: ['local','ollama','lmstudio','llamacpp'].includes(type) ? 120000 : 30000 };
}
const record = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
const positive = (...values: unknown[]): number | null => values.find(value => typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= 100_000_000) as number ?? null;
export function discoveredModel(model: ModelDescription, type: string, extra: JsonObject = {}): ModelDescription | null {
  const raw = { ...model.raw, ...extra }, caps = record(raw.capabilities), architecture = record(raw.architecture);
  const methods = raw.supportedGenerationMethods;
  if (raw.type === 'embedding' || raw.type === 'embeddings' || caps.completion_chat === false || (Array.isArray(methods) && !methods.includes('generateContent')) || (type === 'lmstudio' && raw.type && raw.type !== 'llm')) return null;
  const reviewed = model.provenance.source === 'operator_catalog';
  const c = structuredClone(reviewed ? model.capabilities : unknownCapabilities);
  const profile = { ...providerProfile(type), ...model.requestProfile };
  c.inputModalities = reviewed ? c.inputModalities : ['text']; c.outputModalities = reviewed ? c.outputModalities : ['text'];
  c.streaming = 'supported'; c.systemPromptMode = model.protocol === 'anthropic' ? 'top_level' : c.systemPromptMode === 'developer' ? 'developer' : 'system';
  const listed = Array.isArray(raw.supported_parameters) ? raw.supported_parameters : [];
  const nativeCaps = Array.isArray(raw.capabilities) ? raw.capabilities : [];
  const template = record(raw.chat_template_caps), modalities = record(raw.modalities);
  const inputs = Array.isArray(architecture.input_modalities) ? architecture.input_modalities : Array.isArray(raw.input_modalities) ? raw.input_modalities : [];
  const vision = inputs.includes('image') || nativeCaps.includes('vision') || caps.vision === true || modalities.vision === true || record(raw.vision).supported === true;
  if (vision) { c.inputModalities = [...new Set([...c.inputModalities, 'image' as const])]; c.images = 'supported'; }
  if (caps.function_calling === true || nativeCaps.includes('tools') || listed.includes('tools') || template.supports_tool_calls === true) c.tools = 'supported';
  if (nativeCaps.includes('thinking') || listed.includes('reasoning') || listed.includes('reasoning_effort') || caps.reasoning === true) c.reasoning = 'supported';
  const params = new Set(c.parameters); params.add('maxOutputTokens');
  for (const [wire, app] of [['temperature','temperature'],['top_p','topP'],['stop','stopSequences']] as const) if (listed.includes(wire) || ['ollama','llamacpp','lmstudio'].includes(type)) params.add(app);
  if(listed.includes('reasoning_effort')||template.supports_reasoning_effort===true||type==='openrouter'&&listed.includes('reasoning')) {params.add('reasoningEffort');profile.reasoningField=type==='openrouter'?'reasoning':'reasoning_effort';}
  c.parameters = [...params];
  const modelInfo = record(raw.model_info), settings = record(raw.default_generation_settings);
  c.contextWindow = positive(settings.n_ctx, raw.n_ctx, raw.context_length, raw.context_window, raw.inputTokenLimit, raw.max_context_length, ...Object.entries(modelInfo).filter(([key]) => key.endsWith('.context_length')).map(([,value]) => value), c.contextWindow);
  c.maxOutputTokens = positive(raw.max_output_tokens, raw.outputTokenLimit, record(raw.top_provider).max_completion_tokens, c.maxOutputTokens);
  if (c.maxOutputTokens && c.contextWindow) c.maxOutputTokens = Math.min(c.maxOutputTokens, c.contextWindow);
  if (typeof template.supports_typed_content === 'boolean') profile.stringContent = !template.supports_typed_content;
  if (template.supports_reasoning_effort === true) c.reasoning = 'supported';
  if(profile.wire==='responses')c.parameters=c.parameters.filter(p=>p!=='stopSequences');
  const status = record(raw.status).value ?? raw.state;
  return { ...model, raw: raw as JsonObject, capabilities: c, requestProfile: profile, ...(typeof status === 'string' && ['loaded','loading','unloaded','sleeping','downloading','not-loaded'].includes(status) ? { availability: status } : {}) };
}
