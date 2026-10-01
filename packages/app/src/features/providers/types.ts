import type { CapabilityState, HostClient, ProviderBinding, RegionalProcessingEvidence } from '@quixi/core/contracts';
import type { AccountHealth, ModelDescription, ProviderAdapter, ReviewedCatalog } from '@quixi/providers';
export interface ProviderConnection {
  id: string; label: string; binding: ProviderBinding; catalog: ReviewedCatalog;
  /** Operator configuration supplies the actual relay identity/origin through HostClient capabilities. */
  relayAuthorizationRequired: boolean;
  setup?: import('./registry.ts').ProviderEndpointSettings | undefined;
  authMethods?: readonly ('api-key' | 'oauth')[] | undefined;
  oauth?: { configurationId: string; scopes: string[] } | undefined;
  providerType?: string | undefined;
  discoverModels?: boolean | undefined;
  modelListing?: { path: string; format: 'openai' | 'ollama' } | undefined;
  processingRegion?: "us" | "eu";
}
export interface ConfiguredConnection { id: string; label: string; adapter: ProviderAdapter; models: readonly ModelDescription[]; privacy: string | null; regionalProcessing?: RegionalProcessingEvidence }
export interface CredentialVault {
  status(): { enabled: boolean; locked: boolean };
  enable(password: string): Promise<void>; unlock(password: string): Promise<void>; lock(): Promise<void>; forget(): Promise<void>;
}
export interface ProviderSettingsOptions {
  vault?: CredentialVault;
  modelCache?: import("./model-cache.ts").ModelCache;
  credentialScope?(binding: ProviderBinding): Promise<string | null>;

  host: HostClient; connections: readonly ProviderConnection[]; credentialCapability: CapabilityState;
  onChange(providers: readonly ConfiguredConnection[]): void;
  configureConnection?(id: string, settings: import('./registry.ts').ProviderEndpointSettings): Promise<ProviderConnection>;
  addLocalConnection?(settings: import('./registry.ts').ProviderEndpointSettings): Promise<ProviderConnection>;
  removeLocalConnection?(id: string): Promise<void>;
  /** Clock shared by adapter observations and background refresh scheduling. */
  now?(): number;
  setRelayAuthorization?(destinationId: string, value: Uint8Array | null): Promise<void>;
}
/** What the provider listed during the last connection check. */
export interface ModelDiscovery {
  total: number; reviewed: string[]; unreviewed: string[];
  /** False when the provider reported more pages than the check followed or a listing it could not continue. */
  complete: boolean; pages: number; stale?: boolean; savedAt?: number;
}
export interface ConnectionView {
  id: string; label: string; connected: boolean; busy: boolean; health: AccountHealth | null; discovery: ModelDiscovery | null;
  error: string | null; capability: CapabilityState; privacy: string | null; origin: string | null; relayIdentity: string | null;
  catalog: ReviewedCatalog; relayAuthorizationRequired: boolean;
  setup?: import('./registry.ts').ProviderEndpointSettings | undefined;
  authMethods?: readonly ('api-key' | 'oauth')[] | undefined;
  oauth?: { configurationId: string; scopes: string[] } | undefined;
  providerType?: string | undefined;
  discoverModels?: boolean | undefined;
  modelListing?: { path: string; format: 'openai' | 'ollama' } | undefined;
  processingRegion?: "us" | "eu";
  regionalProcessing: RegionalProcessingEvidence | null;
  regionalEligibility: { confirmed: boolean; images: boolean };
}
export interface ProviderSettingsSnapshot {
  loading: boolean; persistence: 'session'|'native'|null; credentialCapability: CapabilityState;
  connections: readonly ConnectionView[]; error: string|null;
}
