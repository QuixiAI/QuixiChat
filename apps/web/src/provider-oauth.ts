import type { ProviderConnection } from '@quixi/app/features/providers';
import type { WebOAuthConfiguration } from './host/oauth.ts';

/** Fill in only provider-approved public-client registrations whose access tokens
 * authorize the configured chat API. Website login is not necessarily API OAuth.
 * The existing host handles PKCE, state, callback validation, cancellation and
 * session-only token storage. No client secret belongs in this browser bundle. */
export const providerOAuthRegistrations: Partial<Record<string, Omit<WebOAuthConfiguration, 'binding'>>> = {};

export function registerProviderOAuth(connections: ProviderConnection[], configuration?: string): WebOAuthConfiguration[] {
  const configured: typeof providerOAuthRegistrations = { ...providerOAuthRegistrations };
  if(configuration) {
    if(configuration.length>65536)throw new Error('OAuth configuration exceeds its limit.');
    const parsed=JSON.parse(configuration);
    if(!parsed||typeof parsed!=='object'||Array.isArray(parsed)||Object.keys(parsed).length>32)throw new Error('Invalid OAuth configuration.');
    for(const [provider,value] of Object.entries(parsed))configured[provider]=value as Omit<WebOAuthConfiguration,'binding'>;
  }
  const registrations: WebOAuthConfiguration[] = [];
  for (const connection of connections) {
    const registration = configured[connection.id];
    if (!registration || connection.relayAuthorizationRequired) continue;
    connection.oauth = { configurationId: registration.id, scopes: [...registration.allowedScopes] };
    registrations.push({ ...registration, binding: connection.binding });
  }
  return registrations;
}
