import { providerRegistry, isLocalProvider, type ProviderConnection, type ProviderEndpointSettings } from '@quixi/app/features/providers';
import type { HostClient } from '@quixi/core/contracts';
import type { WebDestination } from './host/index.ts';
const storageKey = 'quixi.provider-endpoints.v1';
const localAutoConnectKey = 'quixi.local-autoconnect.v1';
const NO_AUTH_MARKER = '__quixi_no_auth__';
export function validateEndpoint(id: string, settings: ProviderEndpointSettings): ProviderEndpointSettings {
  if (typeof settings?.baseUrl !== 'string') throw new Error('Enter a base URL.');
  const trimmed = settings.baseUrl.trim();
  const normalized = isLocalProvider(id) && /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:\/|$)/i.test(trimmed)
    ? `http://${trimmed}`
    : trimmed;
  let url: URL;
  try {
    url = new URL(normalized);
  } catch {
    throw new Error('Enter a valid URL (for example, http://localhost:11434/v1).');
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.username || url.password || url.search || url.hash || /[\\\s]/.test(normalized) || (url.protocol !== 'https:' && !(isLocalProvider(id) && local && url.protocol === 'http:'))) throw new Error('Use HTTPS, or a localhost HTTP URL.');
  const name = settings.name?.trim();
  if (name && (name.length > 80 || /[\x00-\x1f]/.test(name))) throw new Error('Use a name of up to 80 characters.');
  if(settings.wire && !['chat-completions','responses','gemini'].includes(settings.wire))throw new Error('Unknown API protocol.');
  return { ...(settings.wire ? {wire:settings.wire}:{}), baseUrl: url.href.replace(/\/$/, ''), ...(name ? { name } : {}) };
}
export async function directConnection(source: ProviderConnection, settings: ProviderEndpointSettings): Promise<{ connection: ProviderConnection; destination: WebDestination }> {
  settings = validateEndpoint(source.id, settings);
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([source.id, settings])))), value => value.toString(16).padStart(2, '0')).join('').slice(0, 24);
  const url = new URL(settings.baseUrl);
  const anthropic = source.id === 'anthropic';
  const binding = { providerId: source.id, accountId: 'primary', destinationId: `user-${source.id}-${hash}`, transportId: `user-${source.id}-${hash}` };
  const routes: WebDestination['routes'] = [{ path: '/v1/models', methods: ['GET'], headers: anthropic ? ['anthropic-version'] : [], ...(anthropic ? { query: ['after_id', 'before_id', 'limit'] } : {}) },
    { path: anthropic ? '/v1/messages' : '/v1/chat/completions', methods: ['POST'], headers: anthropic ? ['content-type', 'anthropic-version'] : ['content-type'] },
    ...(anthropic ? [{ path: '/v1/messages/count_tokens', methods: ['POST' as const], headers: ['content-type', 'anthropic-version'] }] : [])];
  for (const route of routes) route.upstreamPath = url.pathname.replace(/\/$/, '') + route.path.slice(3);
  if (source.modelListing?.format === 'ollama') { routes[0]!.path = '/api/tags'; routes[0]!.upstreamPath = url.pathname.replace(/\/?v1\/?$/, '').replace(/\/$/, '') + '/api/tags'; }
  if(settings.wire==='responses')routes.push({path:'/v1/responses',methods:['POST'],headers:['content-type'],upstreamPath:url.pathname.replace(/\/$/,'')+'/responses'});
  if(settings.wire==='gemini'){routes[0]={path:'/v1/models',methods:['GET'],headers:[],query:['pageSize','pageToken'],upstreamPath:url.pathname.replace(/\/$/,'')+'/models'};for(const [path,suffix] of [['/v1/gemini/stream','streamGenerateContent'],['/v1/gemini/count','countTokens']])routes.push({path:path!,methods:['POST'],headers:['content-type'],query:['model','alt'],upstreamPath:url.pathname.replace(/\/$/,'')+'/models/__model__:'+suffix,modelPath:true});}
  const nativePrefix = url.pathname.replace(/\/?v1\/?$/, '').replace(/\/$/, '');
  if (source.providerType === 'ollama') routes.push({path:'/api/show',methods:['POST'],headers:['content-type'],upstreamPath:nativePrefix+'/api/show'});
  if (source.providerType === 'llamacpp') routes.push({path:'/props',methods:['GET'],headers:[],upstreamPath:nativePrefix+'/props'});
  if (source.providerType === 'lmstudio') routes.push({path:'/api/v1/models',methods:['GET'],headers:[],upstreamPath:nativePrefix+'/api/v1/models'});
  return { connection: { ...source, setup: settings, label: settings.name || source.label, binding, oauth: source.binding.destinationId === binding.destinationId ? source.oauth : undefined, relayAuthorizationRequired: false },
    destination: { binding, baseUrl: url.origin, routes, credential: { header: anthropic ? 'x-api-key' : settings.wire==='gemini' ? 'x-goog-api-key' : 'Authorization', prefix: anthropic || settings.wire==='gemini' ? '' : 'Bearer ' }, transport: { kind: 'browser_direct', privacy: ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ? 'local' : 'direct_provider', relayIdentity: null }, allowInsecureLoopback: isLocalProvider(source.id), omitCredential: isLocalProvider(source.id), ...(anthropic ? { fixedHeaders: { 'anthropic-dangerous-direct-browser-access': 'true' } } : {}) } };
}
/** Only endpoint choices persist. Keys remain in the host's session secret store. */
export async function userProviderSetup(existing: ProviderConnection[], register: (destination: WebDestination) => void) {
  const connections = providerRegistry(existing);
  let saved: Record<string, ProviderEndpointSettings> = {};
  try { const value = JSON.parse(localStorage.getItem(storageKey) ?? '{}'); if (value && typeof value === 'object' && !Array.isArray(value)) saved = value; } catch { /* Bad saved settings must not block history. */ }
  for (const id of Object.keys(saved)) {
    if (!/^local-[a-f0-9-]{36}$/.test(id) || connections.length >= 32) continue;
    const template = connections.find(value => value.id === 'local')!;
    connections.push({ ...template, id, label: saved[id]?.name || 'Local / Custom endpoint' });
  }
  for (const source of connections) {
    if (!saved[source.id] && !source.setup) continue;
    try { const result = await directConnection(source, saved[source.id] ?? source.setup!); register(result.destination); Object.assign(source, result.connection); } catch { /* Keep the setup entry editable. */ }
  }
  return { connections,
    async addLocalConnection(settings: ProviderEndpointSettings) {
      if (connections.length >= 32) throw new Error('You can configure up to 32 provider connections.');
      const id = `local-${crypto.randomUUID()}`;
      const template = connections.find(value => value.id === 'local')!;
      const result = await directConnection({ ...template, id, label: settings.name || 'Local / Custom endpoint' }, settings);
      register(result.destination);
      const next = { ...saved, [id]: result.connection.setup! };
      localStorage.setItem(storageKey, JSON.stringify(next)); saved = next;
      connections.push(result.connection);
      return result.connection;
    },
    async removeLocalConnection(id: string) {
      if (!id.startsWith('local-')) throw new Error('Only additional compatible endpoints can be removed.');
      const next = { ...saved }; delete next[id];
      localStorage.setItem(storageKey, JSON.stringify(next)); saved = next;
      try {
        const raw = localStorage.getItem(localAutoConnectKey);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            localStorage.setItem(localAutoConnectKey, JSON.stringify(parsed.filter(value => value !== id)));
          }
        }
      } catch { /* Ignore corrupted auto-connect storage. */ }
      const index = connections.findIndex(value => value.id === id);
      if (index >= 0) connections.splice(index, 1);
    },
    async configureConnection(id: string, settings: ProviderEndpointSettings) {
    const source = connections.find(value => value.id === id);
    if (!source) throw new Error('Unknown provider.');
    const result = await directConnection(source, settings);
    register(result.destination);
    const next = { ...saved, [id]: result.connection.setup! };
    localStorage.setItem(storageKey, JSON.stringify(next));
    saved = next; Object.assign(source, result.connection);
    return result.connection;
  } };
}

/** Auto-reconnects no-auth local providers (Ollama, LM Studio, llama.cpp, vLLM)
 * across page reloads without persisting any real API keys. */
export async function withLocalAutoConnect<T extends HostClient>(
  host: T,
  connections: readonly ProviderConnection[],
  vaultLocked: boolean,
): Promise<T> {
  const readIds = (): Set<string> => {
    try {
      const raw = localStorage.getItem(localAutoConnectKey);
      if (raw !== null) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return new Set(parsed.filter((v): v is string => typeof v === 'string'));
      }
      // First upgrade: auto-connect any local endpoint already saved in provider-endpoints.
      const savedEndpoints = JSON.parse(localStorage.getItem(storageKey) ?? '{}');
      if (savedEndpoints && typeof savedEndpoints === 'object' && !Array.isArray(savedEndpoints)) {
        return new Set(Object.keys(savedEndpoints).filter(id => isLocalProvider(id)));
      }
    } catch { /* Ignore corrupted storage. */ }
    return new Set();
  };
  const writeIds = (ids: Set<string>) => {
    try { localStorage.setItem(localAutoConnectKey, JSON.stringify([...ids])); } catch { /* Ignore quota errors. */ }
  };
  const ids = readIds();
  const markerBytes = new TextEncoder().encode(NO_AUTH_MARKER);
  const isNoAuthBytes = (value: Uint8Array) => value.length === markerBytes.length && value.every((b, i) => b === markerBytes[i]);

  if (!vaultLocked) {
    for (const connection of connections) {
      if (!isLocalProvider(connection.id) || !ids.has(connection.id)) continue;
      try {
        const existing = await host.openSecret(crypto.randomUUID(), connection.binding);
        if (!existing) await host.storeSecret(crypto.randomUUID(), connection.binding, markerBytes.slice(), null);
      } catch { /* Keep the connection manually connectable if seeding fails. */ }
    }
  }

  return {
    ...host,
    async storeSecret(requestId, binding, value, replace) {
      const noAuth = isLocalProvider(binding.providerId) && isNoAuthBytes(value);
      const handle = await host.storeSecret(requestId, binding, value, replace);
      if (isLocalProvider(binding.providerId)) {
        const current = readIds();
        if (noAuth) current.add(binding.providerId);
        else current.delete(binding.providerId);
        writeIds(current);
      }
      return handle;
    },
    async deleteSecret(requestId, handle) {
      await host.deleteSecret(requestId, handle);
      if (isLocalProvider(handle.binding.providerId)) {
        const current = readIds();
        if (current.delete(handle.binding.providerId)) writeIds(current);
      }
    },
  };
}
