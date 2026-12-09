import { useEffect, useState, useSyncExternalStore } from 'react';
import type { ProviderSettingsController } from './controller.ts';
import { ProviderLogo } from './ProviderLogo.tsx';
import { isLocalProvider } from './registry.ts';
import { observedHealth } from './health.ts';
import { regionalLabel } from '@quixi/providers';
import { useFocusRecovery } from '../accessibility/useFocusRecovery.ts';
import './providers.css';
const privacyLabels:Record<string,string>={local:'Local',direct_provider:'Direct provider',quixi_relay:'Quixi relay',self_hosted_remote:'Self-hosted remote',custom_remote:'Custom remote'};
/** The composition root owns controller disposal; navigating away does not disconnect chat. */
export function ProviderSettingsPanel({controller,onImport}:{controller:ProviderSettingsController;onImport?:()=>void}) {
  const focus=useFocusRecovery();
  const [expanded, setExpanded] = useState<string | null>(null);
  const [addingLocal, setAddingLocal] = useState(false);
  const [auth, setAuth] = useState<Record<string, string>>({});
  const state=useSyncExternalStore(controller.subscribe,controller.getSnapshot,controller.getSnapshot);
  useEffect(()=>{void controller.initialize();},[controller]);
  const vault=controller.vaultStatus();
  const busy=state.loading||state.connections.some(value=>value.busy);
  return <section ref={focus.rootRef} onFocusCapture={focus.onFocusCapture} className="quixi-providers" aria-label="Provider connections">
    <h1 ref={focus.anchorRef} tabIndex={-1} className="focus-anchor">Provider connections</h1>
    {state.connections.some(connection => !!connection.origin) && <><p>{state.persistence==='native'?'Credentials are kept in this device’s OS keychain.':state.persistence==='session'?vault?.enabled?'Unlock saved connections after reopening.':'Credentials stay in memory for this browser session. Reloading requires reconnecting.':'Checking credential storage…'}</p>
</>}
    {vault && <details className="provider-vault"><summary>{vault.enabled ? vault.locked ? 'Unlock saved connections' : 'Saved connections' : 'Remember API keys'}</summary>
      <p>{vault.enabled ? 'API keys are encrypted with your passphrase on this device.' : 'Save API keys encrypted with a passphrase, so you can reconnect after reopening. Without it, keys last for this session.'}</p>
      {(!vault.enabled || vault.locked) && <form onSubmit={event=>{event.preventDefault();const field=event.currentTarget.elements.namedItem('passphrase') as HTMLInputElement;const password=field.value;field.value='';void controller.vaultAction(vault.enabled?'unlock':'enable',password);}}><label>Passphrase<input name="passphrase" type="password" required minLength={12} maxLength={1024} autoComplete={vault.enabled?'current-password':'new-password'}/></label><button disabled={busy}>{vault.enabled?'Unlock connections':'Save encrypted keys'}</button></form>}
      {vault.enabled && !vault.locked && <button disabled={busy} onClick={()=>void controller.vaultAction('lock')}>Lock connections</button>}
      {vault.enabled && <button disabled={busy} onClick={()=>void controller.vaultAction('forget')}>Forget saved keys</button>}
    </details>}
    {!state.credentialCapability.available&&<p role="status">{state.credentialCapability.reason}</p>}
    {state.error&&<><p role="alert">{state.error}</p><button disabled={busy} onClick={()=>void controller.initialize()}>Retry connection setup</button></>}
    <div className="provider-grid">
    {state.connections.map(connection=>{const health=observedHealth(controller.health(connection.id))??connection.health;return <article key={connection.id} className="quixi-provider-card">
      <details className="provider-setup-entry" open={expanded === connection.id}>
      <summary onClick={event => { event.preventDefault(); setExpanded(current => current === connection.id ? null : connection.id); }}><ProviderLogo id={connection.providerType ?? (connection.id.startsWith('local-') ? 'local' : connection.id)} /><h2 className="provider-entry-name">{connection.label}</h2><span className="provider-entry-method">{connection.id === 'local' || connection.id.startsWith('local-') ? 'Local or remote' : isLocalProvider(connection.id) ? 'API key optional' : connection.oauth ? 'API key or sign-in' : 'API key'}{connection.connected ? ' · Connected' : ''}</span></summary>
      {connection.connected && <p>Connected{health ? ` · ${health.status.replaceAll('_', ' ')}` : ''}</p>}
      {connection.oauth && <label>Sign-in method<select value={auth[connection.id] ?? 'api-key'} onChange={event => setAuth(current => ({ ...current, [connection.id]: event.target.value }))}><option value="api-key">API key</option><option value="oauth">OAuth</option></select></label>}
      {auth[connection.id] === 'oauth' && (connection.oauth ? <button disabled={busy || connection.connected} onClick={() => void controller.signIn(connection.id)}>Sign in with {connection.label}</button> : <p role="status">OAuth isn’t available for {connection.label} in this build yet. Use an API key.</p>)}
      {connection.origin && <p className="muted">{privacyLabels[connection.privacy??'']??'Transport'} · {connection.origin}</p>}
      {connection.relayIdentity&&<p>The relay operated by {connection.relayIdentity} receives request content and the provider credential needed to forward it.</p>}
      {connection.processingRegion&&<div className="quixi-regional-processing">
        <p>Processing region: {regionalLabel(connection.processingRegion)}. This connection uses {connection.relayAuthorizationRequired?'a regional relay and provider route':'a registered direct provider route'} for submitted content; it is not a guarantee about all account data or data at rest.</p>
        {connection.relayAuthorizationRequired&&<p>The relay’s processing region is declared by its operator. This site checks that declaration against its reviewed configuration before each request; it does not independently verify physical location.</p>}
        {connection.regionalProcessing&&<p>Route reviewed {new Date(connection.regionalProcessing.reviewedAt).toISOString().slice(0,10)} for {connection.catalog.model.name}. <a href={connection.regionalProcessing.sourceUrl} target="_blank" rel="noreferrer">Provider processing requirements</a>.</p>}
        <p>Confirm your API key’s eligibility with OpenAI, including the required regional retention controls. Eligible Global-project keys can also use this route. A successful connection check does not verify eligibility.</p>
        <label><input type="checkbox" checked={connection.regionalEligibility.confirmed} disabled={busy||!connection.connected||!connection.capability.available} onChange={event=>void controller.setRegionalEligibility(connection.id,event.target.checked)}/>I confirmed this credential is eligible for regional processing</label>
        <label><input type="checkbox" checked={connection.regionalEligibility.images} disabled={busy||!connection.regionalEligibility.confirmed} onChange={event=>void controller.setRegionalEligibility(connection.id,true,event.target.checked)}/>I confirmed regional image-processing eligibility</label>
        <p>Text and retained tool records become available after the first confirmation. Images require the separate confirmation, including enhanced retention approval where required. Confirmations last for this session and are cleared when the credential is reopened or replaced. Changing a confirmation prevents new requests; it does not retract content already sent.</p>
        <p role="status">{connection.regionalEligibility.confirmed?`Eligibility: user-confirmed for text${connection.regionalEligibility.images?' and images':''}.`:'Confirm eligibility to make this connection available in chat.'}</p>
      </div>}
      {!connection.origin && !controller.canConfigure && <p>Connection setup for this provider has not been enabled on this host yet.</p>}
      {!connection.capability.available&&connection.capability.reason&&<p role="status">{connection.capability.reason}</p>}
      {health?.reason&&health.reason!==connection.error&&<p>{health.reason}{health.evidence==='generation'?' (from the last chat response)':''}</p>}
      {connection.error&&<p role="alert">{connection.error}</p>}
      {connection.relayAuthorizationRequired&&<form onSubmit={event=>{event.preventDefault();const field=event.currentTarget.elements.namedItem('relayToken') as HTMLInputElement;const bytes=new TextEncoder().encode(field.value);field.value='';void controller.relay(connection.id,bytes);}}>
        <label>Relay authorization token<input name="relayToken" type="password" autoComplete="off" maxLength={16_384} required disabled={busy}/></label>
        <button disabled={busy} type="submit">Authorize relay</button>
        <button disabled={busy} type="button" onClick={()=>void controller.relay(connection.id,null)}>Clear relay authorization</button>
      </form>}
      {auth[connection.id] !== 'oauth' && <form onSubmit={event=>{
        event.preventDefault(); const fields = new FormData(event.currentTarget);
        const field = event.currentTarget.elements.namedItem('apiKey') as HTMLInputElement;
        const bytes = new TextEncoder().encode(field.value || (isLocalProvider(connection.id) ? '__quixi_no_auth__' : '')); field.value = '';
        const settings = controller.canConfigure && connection.setup && !connection.connected ? { baseUrl: String(fields.get('baseUrl')), ...(fields.has('name') ? { name: String(fields.get('name')) } : {}), ...(fields.has('wire') ? {wire:String(fields.get('wire')) as 'chat-completions'|'responses'|'gemini'} : {}) } : undefined;
        void controller.connect(connection.id, bytes, settings);
      }}>
        {connection.setup && controller.canConfigure && <>
          {isLocalProvider(connection.id) && <label>Name<input name="name" defaultValue={connection.label} maxLength={80} disabled={busy || connection.connected}/></label>}
          {(connection.id==='openai'||connection.id==='gemini'||connection.id==='local'||connection.id.startsWith('local-')) && <details><summary>Advanced connection settings</summary><label>API format<select name="wire" aria-label="API format" defaultValue={connection.setup.wire??'chat-completions'} disabled={busy||connection.connected} onChange={event=>{const field=event.currentTarget.form?.elements.namedItem('baseUrl') as HTMLInputElement|null;if(field&&connection.id==='gemini')field.value=event.target.value==='gemini'?'https://generativelanguage.googleapis.com/v1beta':'https://generativelanguage.googleapis.com/v1beta/openai';}}><option value="chat-completions">Chat Completions</option><option value="responses">Responses</option>{connection.id==='gemini'&&<option value="gemini">Gemini native</option>}</select></label></details>}
          <label>Base URL<input name="baseUrl" type="url" defaultValue={connection.setup.baseUrl} required disabled={busy || connection.connected}/></label>
        </>}
        <label>{isLocalProvider(connection.id) ? 'API key (optional)' : 'API key'}<input name="apiKey" type="password" autoComplete="off" maxLength={16_384} required={!isLocalProvider(connection.id)} disabled={busy||!state.credentialCapability.available||(!connection.origin&&!controller.canConfigure)}/></label>
        <button disabled={busy||!state.credentialCapability.available||(!connection.origin&&!controller.canConfigure)} type="submit">{connection.busy ? 'Connecting…' : connection.connected?'Replace credential':'Connect'}</button>
      </form>}
      {connection.discoverModels && connection.connected && <div className="provider-model-status" role="status">
        {connection.discovery ? connection.discovery.total ? `${connection.discovery.total} models available${connection.discovery.complete ? '' : ' (partial list)'}. Choose a model in chat.` : 'No models were returned. Install or enable a model on this provider, then refresh.' : connection.busy ? 'Loading models…' : 'Models could not be loaded. Check the connection and refresh.'}
      </div>}
      {connection.discovery?.stale && <p role="status">Showing previously loaded models. Refresh to check availability.</p>}
      {connection.discoverModels && connection.connected && <button disabled={busy} onClick={() => void controller.check(connection.id)}>Refresh models</button>}
      {connection.id === 'local' && controller.canAddLocal && <>
        <button onClick={() => setAddingLocal(!addingLocal)} disabled={busy}>{addingLocal ? 'Cancel adding endpoint' : 'Add another endpoint'}</button>
        {addingLocal && <form onSubmit={event => { event.preventDefault(); const fields = new FormData(event.currentTarget); void controller.addLocal({ name: String(fields.get('name')), baseUrl: String(fields.get('baseUrl')) }).then(() => { if (!controller.getSnapshot().error) setAddingLocal(false); }); }}>
          <label>Endpoint name<input name="name" required maxLength={80} placeholder="For example, Home server"/></label>
          <label>Endpoint URL<input name="baseUrl" type="url" required placeholder="http://localhost:8080/v1"/></label>
          <button disabled={busy} type="submit">Add endpoint</button>
        </form>}
      </>}
      {connection.id.startsWith('local-') && <button disabled={busy} onClick={() => void controller.removeLocal(connection.id)}>Remove endpoint</button>}
      <details className="provider-details"><summary>Connection details and models</summary>
      {!connection.discoverModels&&connection.discovery&&<p className="quixi-provider-discovery">Provider lists {connection.discovery.total.toLocaleString()} {connection.discovery.total===1?'model':'models'}{connection.discovery.complete?'':' (listing incomplete)'} · {connection.discovery.reviewed.length} reviewed and selectable{connection.discovery.unreviewed.length?` · ${connection.discovery.unreviewed.length} unreviewed: ${connection.discovery.unreviewed.slice(0,24).join(', ')}${connection.discovery.unreviewed.length>24?', …':''}`:''}. Unreviewed models are not selectable until their capabilities and pricing are reviewed.</p>}
      <div className="quixi-provider-actions">
        <button disabled={busy||!connection.connected||!connection.capability.available} onClick={()=>void controller.check(connection.id)}>Check connection</button>
        <button disabled={busy||!connection.origin} onClick={()=>void controller.reopen(connection.id)}>Reopen connection</button>
        <button disabled={busy||!connection.connected} onClick={()=>void controller.disconnect(connection.id)}>Disconnect</button>
      </div>

      {!connection.discoverModels && (connection.catalog.review.reviewedAt > 0 ? <details><summary>{connection.catalog.model.name} — capabilities and limits</summary>
        <p>Reviewed model: {connection.catalog.model.id}. Context: {connection.catalog.model.capabilities.contextWindow?.toLocaleString()??'unknown'} tokens. Maximum output: {connection.catalog.model.capabilities.maxOutputTokens?.toLocaleString()??'unknown'} tokens.</p>
        <p>Provider tool records can be retained, but tools are not invoked by this chat.</p>
        {connection.catalog.limitations.map((value,index)=><p key={value}>{connection.processingRegion&&index===0
          ? 'This regional connection supports text after account eligibility confirmation. PNG, JPEG, GIF and WebP images also require image eligibility confirmation and share a 2.5 MiB raw request limit. Encoded JSON is limited to 4 MiB. File inputs, including PDFs, are unavailable because the reviewed regional route covers only text and images.'
          : value}</p>)}
        <p>Source reviewed {new Date(connection.catalog.review.reviewedAt).toISOString().slice(0,10)}: <a href={connection.catalog.model.provenance.sourceUrl??undefined} target="_blank" rel="noreferrer">Provider model documentation</a>.</p>
      </details> : <p>Text chat using your selected model. Model limits and pricing are not configured.</p>)}
      {!connection.discoverModels&&!connection.processingRegion&&connection.catalog.additionalModels?.map(entry=><details key={entry.model.id}>
        <summary>{entry.model.name} — capabilities and limits</summary>
        <p>Reviewed model: {entry.model.id}. Context: {entry.model.capabilities.contextWindow?.toLocaleString()??'unknown'} tokens. Maximum output: {entry.model.capabilities.maxOutputTokens?.toLocaleString()??'unknown'} tokens.</p>
        {entry.limitations.map(value=><p key={value}>{value}</p>)}
        <p>Source reviewed {new Date(entry.model.provenance.observedAt).toISOString().slice(0,10)}: <a href={entry.model.provenance.sourceUrl??undefined} target="_blank" rel="noreferrer">Provider model documentation</a>.</p>
      </details>)}
      </details>
      </details>
    </article>;})}
    </div>
  </section>;
}
