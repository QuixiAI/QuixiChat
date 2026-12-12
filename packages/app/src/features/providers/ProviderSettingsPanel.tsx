import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ProviderSettingsController } from './controller.ts';
import { ProviderLogo } from './ProviderLogo.tsx';
import { isLocalProvider, localServerPresets } from './registry.ts';
import { observedHealth } from './health.ts';
import { regionalLabel } from '@quixi/providers';
import { useFocusRecovery } from '../accessibility/useFocusRecovery.ts';
import './providers.css';
const privacyLabels:Record<string,string>={local:'Local',direct_provider:'Direct provider',quixi_relay:'Quixi relay',self_hosted_remote:'Self-hosted remote',custom_remote:'Custom remote'};
const providerKeyUrls: Record<string, string> = {
  openai: 'https://platform.openai.com/api-keys',
  anthropic: 'https://console.anthropic.com/settings/keys',
  grok: 'https://console.x.ai/',
  gemini: 'https://aistudio.google.com/apikey',
};
function normalizeLocalUrl(raw: string): string {
  const trimmed = raw.trim();
  if (/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?(?:\/|$)/i.test(trimmed)) return `http://${trimmed}`;
  return trimmed;
}
function shortHost(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(normalizeLocalUrl(raw));
    return parsed.host || null;
  } catch {
    return null;
  }
}
/** The composition root owns controller disposal; navigating away does not disconnect chat. */
export function ProviderSettingsPanel({controller,onImport,onStartChat}:{controller:ProviderSettingsController;onImport?:()=>void;onStartChat?:(providerId:string)=>void}) {
  const focus=useFocusRecovery();
  const vaultRef = useRef<HTMLDetailsElement | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [addingLocal, setAddingLocal] = useState(false);
  const [addingFromHeader, setAddingFromHeader] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [auth, setAuth] = useState<Record<string, string>>({});
  const state=useSyncExternalStore(controller.subscribe,controller.getSnapshot,controller.getSnapshot);
  useEffect(()=>{void controller.initialize();},[controller]);
  useEffect(() => {
    if (!expanded) return;
    const card = document.querySelector(`[data-provider-id="${CSS.escape(expanded)}"]`);
    if (card instanceof HTMLElement) card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [expanded]);
  const vault=controller.vaultStatus();
  const busy=state.loading||state.connections.some(value=>value.busy);
  const hasConnected=state.connections.some(connection=>connection.connected);
  const openVault = () => {
    const el = vaultRef.current;
    if (!el) return;
    el.open = true;
    el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    const input = el.querySelector('input[name="passphrase"]');
    if (input instanceof HTMLInputElement) input.focus();
  };
  return <section ref={focus.rootRef} onFocusCapture={focus.onFocusCapture} className="quixi-providers" aria-label="Provider connections">
    <div className="providers-header">
      <div>
        <h1 ref={focus.anchorRef} tabIndex={-1} className="focus-anchor">Provider connections</h1>
        {vault?.enabled && vault.locked ? (
          <p className="providers-subtitle">Welcome back — unlock your saved connections to continue chatting.</p>
        ) : !hasConnected ? (
          <p className="providers-subtitle">Your AI conversations, all in one place — owned by you. Connect an account to start chatting and bring your history with you.</p>
        ) : state.connections.some(connection => !!connection.origin) && (
          <p className="providers-subtitle">{state.persistence==='native'?'Credentials are kept in this device’s OS keychain.':state.persistence==='session'?vault?.enabled?'Unlock saved connections after reopening.':'Connections stay saved in this browser across reloads. Add a passphrase below to lock them when you close Quixi.':'Checking credential storage…'}</p>
        )}
      </div>
      {controller.canAddLocal && <button type="button" className="provider-btn-primary provider-add-trigger" disabled={busy} onClick={() => { setAddingFromHeader(open => !open); setNotice(null); }}>{addingFromHeader ? 'Close' : '+ Add endpoint'}</button>}
    </div>
    {notice && <div className="provider-notice" role="status"><span>{notice}</span><button type="button" className="provider-notice-dismiss" aria-label="Dismiss notice" onClick={() => setNotice(null)}>×</button></div>}
    {addingFromHeader && controller.canAddLocal && <form className="provider-add-sheet" onSubmit={async event => {
      event.preventDefault();
      const form = event.currentTarget;
      const fields = new FormData(form);
      const name = String(fields.get('name') ?? '').trim();
      const baseUrl = normalizeLocalUrl(String(fields.get('baseUrl') ?? ''));
      const apiKeyField = form.elements.namedItem('apiKey') as HTMLInputElement | null;
      const apiKeyValue = apiKeyField?.value ?? '';
      if (apiKeyField) apiKeyField.value = '';
      const createdId = await controller.addLocal({ name, baseUrl });
      if (createdId) {
        setAddingFromHeader(false);
        setExpanded(createdId);
        const bytes = new TextEncoder().encode(apiKeyValue || '__quixi_no_auth__');
        await controller.connect(createdId, bytes);
        setNotice(`Added "${name || shortHost(baseUrl) || 'Local endpoint'}".`);
      }
    }}>
      <div className="provider-add-sheet-head">
        <h2>Add local or custom endpoint</h2>
        <p className="muted">Connect Ollama, vLLM, LM Studio, llama.cpp, or any OpenAI-compatible server.</p>
      </div>
      <div className="provider-form-grid">
        <label>Server preset
          <select aria-label="New endpoint preset" defaultValue="" disabled={busy} onChange={event => {
            const preset = localServerPresets.find(item => item.id === event.target.value);
            const urlField = event.currentTarget.form?.elements.namedItem('baseUrl') as HTMLInputElement | null;
            const nameField = event.currentTarget.form?.elements.namedItem('name') as HTMLInputElement | null;
            if (preset && urlField) urlField.value = preset.baseUrl;
            if (preset && nameField && !nameField.value.trim()) nameField.value = preset.label.split(' ')[0] ?? preset.label;
          }}>
            <option value="">Custom OpenAI-compatible URL</option>
            {localServerPresets.map(preset => <option key={preset.id} value={preset.id}>{preset.label}</option>)}
          </select>
        </label>
        <label>Endpoint name<input name="name" required maxLength={80} placeholder="For example, qwen4 or Home server" disabled={busy}/></label>
        <label>Endpoint URL<input name="baseUrl" type="text" inputMode="url" required placeholder="http://localhost:8000/v1" disabled={busy}/></label>
        <label>API key (optional)<input name="apiKey" type="password" autoComplete="off" maxLength={16_384} placeholder="Leave blank if not required" disabled={busy}/></label>
      </div>
      <div className="provider-add-sheet-actions">
        <button className="provider-btn-primary" disabled={busy} type="submit">Add &amp; connect</button>
        <button className="provider-btn-secondary" disabled={busy} type="button" onClick={() => setAddingFromHeader(false)}>Cancel</button>
      </div>
    </form>}
    {vault && <details ref={vaultRef} className="provider-vault" open={vault.enabled && vault.locked ? true : undefined}><summary>{vault.enabled ? vault.locked ? 'Unlock saved connections' : 'Saved connections' : 'Remember API keys'}</summary>
      <p>{vault.enabled ? 'API keys are encrypted with your passphrase on this device.' : 'Connections already stay saved in this browser. Optionally add a passphrase to lock them whenever you close Quixi.'}</p>
      {(!vault.enabled || vault.locked) && <form onSubmit={event=>{event.preventDefault();const field=event.currentTarget.elements.namedItem('passphrase') as HTMLInputElement;const password=field.value;field.value='';void controller.vaultAction(vault.enabled?'unlock':'enable',password);}}><label>Passphrase<input name="passphrase" type="password" required minLength={12} maxLength={1024} autoComplete={vault.enabled?'current-password':'new-password'}/></label><button className="provider-btn-primary" disabled={busy}>{vault.enabled?'Unlock connections':'Save encrypted keys'}</button></form>}
      {vault.enabled && !vault.locked && <button className="provider-btn-secondary" disabled={busy} onClick={()=>void controller.vaultAction('lock')}>Lock connections</button>}
      {vault.enabled && <button className="provider-btn-danger" disabled={busy} onClick={()=>void controller.vaultAction('forget')}>Forget saved keys</button>}
    </details>}
    {!state.credentialCapability.available&&<p role="status">{state.credentialCapability.reason}</p>}
    {state.error&&<div className="provider-error-banner"><p role="alert">{state.error}</p><button className="provider-btn-secondary" disabled={busy} onClick={()=>void controller.initialize()}>Retry connection setup</button></div>}
    <div className="provider-grid">
    {state.connections.map(connection=>{
      const health=observedHealth(controller.health(connection.id))??connection.health;
      const localCard = connection.id === 'local' || connection.id.startsWith('local-');
      const hostSubtitle = localCard ? shortHost(connection.setup?.baseUrl ?? connection.origin) : null;
      const isOffline = connection.connected && (health?.status === 'offline' || !!connection.error);
      const keyUrl = providerKeyUrls[connection.id];
      const canStartChat = !!onStartChat && connection.connected && !isOffline && (!connection.discoverModels || (connection.discovery?.total ?? 0) > 0);
      const isLocal = isLocalProvider(connection.id);
      const hasWireSetting = connection.id === 'openai' || connection.id === 'gemini' || connection.id === 'local' || connection.id.startsWith('local-');
      const showVaultNudge = connection.connected && !isLocal && !!vault && !vault.enabled;
      const connectForm = <>
        {connection.oauth && <label>Sign-in method<select value={auth[connection.id] ?? 'api-key'} onChange={event => setAuth(current => ({ ...current, [connection.id]: event.target.value }))}><option value="api-key">API key</option><option value="oauth">OAuth</option></select></label>}
        {auth[connection.id] === 'oauth' && (connection.oauth ? <button className="provider-btn-primary" disabled={busy || connection.connected} onClick={() => void controller.signIn(connection.id)}>Sign in with {connection.label}</button> : <p role="status">OAuth isn’t available for {connection.label} in this build yet. Use an API key.</p>)}
        {auth[connection.id] !== 'oauth' && <form className="provider-connect-form" onSubmit={event=>{
          event.preventDefault(); const fields = new FormData(event.currentTarget);
          const field = event.currentTarget.elements.namedItem('apiKey') as HTMLInputElement;
          const bytes = new TextEncoder().encode(field.value || (isLocal ? '__quixi_no_auth__' : '')); field.value = '';
          const rawUrl = String(fields.get('baseUrl') ?? '');
          const settings = controller.canConfigure && connection.setup && !connection.connected ? { baseUrl: isLocal ? normalizeLocalUrl(rawUrl) : rawUrl, ...(fields.has('name') ? { name: String(fields.get('name')) } : {}), ...(fields.has('wire') ? {wire:String(fields.get('wire')) as 'chat-completions'|'responses'|'gemini'} : {}) } : undefined;
          void controller.connect(connection.id, bytes, settings);
        }}>
          {connection.setup && controller.canConfigure && isLocal && <>
            <label>Name<input name="name" defaultValue={connection.label} maxLength={80} disabled={busy || connection.connected}/></label>
            {!connection.connected && <label>Server preset<select aria-label="Server preset" defaultValue="" disabled={busy} onChange={event => { const preset = localServerPresets.find(item => item.id === event.target.value); const field = event.currentTarget.form?.elements.namedItem('baseUrl') as HTMLInputElement | null; if (preset && field) field.value = preset.baseUrl; }}><option value="">Custom OpenAI-compatible URL</option>{localServerPresets.map(preset => <option key={preset.id} value={preset.id}>{preset.label}</option>)}</select></label>}
            <label>Base URL<input name="baseUrl" type="text" inputMode="url" defaultValue={connection.setup.baseUrl} required disabled={busy || connection.connected}/></label>
          </>}
          <label>{isLocal ? 'API key (optional)' : 'API key'}<input name="apiKey" type="password" autoComplete="off" maxLength={16_384} required={!isLocal} placeholder={isLocal ? 'Optional' : 'Enter API key'} disabled={busy||!state.credentialCapability.available||(!connection.origin&&!controller.canConfigure)}/></label>
          <button className="provider-btn-primary" disabled={busy||!state.credentialCapability.available||(!connection.origin&&!controller.canConfigure)} type="submit">{connection.busy ? 'Connecting…' : connection.connected?'Replace credential':'Connect'}</button>
          {connection.setup && controller.canConfigure && (!isLocal || hasWireSetting) && <details className="provider-advanced">
            <summary>Advanced connection settings</summary>
            <div className="provider-advanced-fields">
              {!isLocal && <label>Base URL<input name="baseUrl" type="url" inputMode="url" defaultValue={connection.setup.baseUrl} required disabled={busy || connection.connected}/></label>}
              {hasWireSetting && <label>API format<select name="wire" aria-label="API format" defaultValue={connection.setup.wire??'chat-completions'} disabled={busy||connection.connected} onChange={event=>{const field=event.currentTarget.form?.elements.namedItem('baseUrl') as HTMLInputElement|null;if(field&&connection.id==='gemini')field.value=event.target.value==='gemini'?'https://generativelanguage.googleapis.com/v1beta':'https://generativelanguage.googleapis.com/v1beta/openai';}}><option value="chat-completions">Chat Completions</option><option value="responses">Responses</option>{connection.id==='gemini'&&<option value="gemini">Gemini native</option>}</select></label>}
            </div>
          </details>}
        </form>}
      </>;
      return <article key={connection.id} data-provider-id={connection.id} className={`quixi-provider-card${connection.connected ? (isOffline ? ' quixi-provider-card-offline' : ' quixi-provider-card-connected') : ''}`}>
      <details className="provider-setup-entry" open={expanded === connection.id}>
      <summary onClick={event => { event.preventDefault(); setExpanded(current => current === connection.id ? null : connection.id); }}>
        <ProviderLogo id={connection.providerType ?? (connection.id.startsWith('local-') ? 'local' : connection.id)} />
        <h2 className="provider-entry-name">{connection.label}</h2>
        <span className="provider-entry-method">
          {connection.connected && <span className={`provider-status-dot${isOffline ? ' is-offline' : ''}`} aria-hidden="true" />}
          {localCard ? (hostSubtitle && connection.id.startsWith('local-') ? hostSubtitle : 'Local or custom') : isLocalProvider(connection.id) ? 'API key optional' : connection.oauth ? 'API key or sign-in' : 'API key'}
          {connection.connected ? (isOffline ? ' · Offline' : ' · Connected') : ''}
        </span>
      </summary>
      {connection.connected && <div className="provider-status-row">
        <span className={`provider-status-pill${isOffline ? ' is-offline' : ''}`}>
          <span className={`provider-status-dot${isOffline ? ' is-offline' : ''}`} aria-hidden="true" />
          Connected{health ? ` · ${health.status.replaceAll('_', ' ')}` : ''}
        </span>
        {connection.origin && <span className="muted provider-origin-chip">{privacyLabels[connection.privacy??'']??'Transport'} · {connection.origin}</span>}
      </div>}
      {!connection.connected && isLocal && connection.origin && <p className="muted provider-origin-line">{privacyLabels[connection.privacy??'']??'Transport'} · {connection.origin}</p>}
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
      {health?.reason&&health.reason!==connection.error&&<p className="provider-health-note">{health.reason}{health.evidence==='generation'?' (from the last chat response)':''}</p>}
      {connection.error&&<p className="provider-error-alert" role="alert">{connection.error}</p>}
      {connection.relayAuthorizationRequired&&<form onSubmit={event=>{event.preventDefault();const field=event.currentTarget.elements.namedItem('relayToken') as HTMLInputElement;const bytes=new TextEncoder().encode(field.value);field.value='';void controller.relay(connection.id,bytes);}}>
        <label>Relay authorization token<input name="relayToken" type="password" autoComplete="off" maxLength={16_384} required disabled={busy}/></label>
        <button className="provider-btn-primary" disabled={busy} type="submit">Authorize relay</button>
        <button className="provider-btn-secondary" disabled={busy} type="button" onClick={()=>void controller.relay(connection.id,null)}>Clear relay authorization</button>
      </form>}
      {!connection.connected && connectForm}
      {!connection.connected && keyUrl && <div className="provider-card-assist">
        <a className="provider-assist-link" href={keyUrl} target="_blank" rel="noreferrer">Get {connection.label} API key ↗</a>
        {onImport && <button type="button" className="provider-link-btn" onClick={onImport}>Bring your {connection.label} history →</button>}
      </div>}
      {connection.discoverModels && connection.connected && <div className="provider-model-status" role="status">
        {connection.discovery ? connection.discovery.total ? `${connection.discovery.total} ${connection.discovery.total === 1 ? 'model' : 'models'} available${connection.discovery.complete ? '' : ' (partial list)'}. Choose a model in chat.` : 'No models were returned. Install or enable a model on this provider, then refresh.' : connection.busy ? 'Loading models…' : 'Models could not be loaded. Check the connection and refresh.'}
      </div>}
      {connection.discovery?.stale && <p className="muted" role="status">Showing previously loaded models. Refresh to check availability.</p>}
      <div className="provider-quick-actions">
        {canStartChat && <button type="button" className="provider-btn-primary" disabled={busy} onClick={() => onStartChat(connection.id)}>Start chatting →</button>}
        {connection.discoverModels && connection.connected && <button type="button" className="provider-btn-secondary" disabled={busy} onClick={() => void controller.check(connection.id)}>Refresh models</button>}
        {connection.connected && <button type="button" className="provider-btn-secondary" disabled={busy} onClick={()=>void controller.disconnect(connection.id)}>Disconnect</button>}
        {connection.id === 'local' && controller.canAddLocal && <button type="button" className="provider-btn-secondary" onClick={() => setAddingLocal(!addingLocal)} disabled={busy}>{addingLocal ? 'Cancel adding endpoint' : 'Add another endpoint'}</button>}
        {connection.id.startsWith('local-') && <button type="button" className="provider-btn-danger" disabled={busy} onClick={() => {
          const label = connection.label;
          void controller.removeLocal(connection.id).then(() => {
            if (!controller.getSnapshot().error) {
              setExpanded(current => current === connection.id ? null : current);
              setNotice(`Removed "${label}".`);
            }
          });
        }}>Remove endpoint</button>}
      </div>
      {showVaultNudge && <div className="provider-vault-nudge" role="note">
        <span>Keep your API keys encrypted on this device across reloads.</span>
        <button type="button" className="provider-link-btn" onClick={openVault}>Remember API keys</button>
      </div>}
      {connection.connected && <details className="provider-edit-details" open={isOffline || undefined}>
        <summary>Edit connection</summary>
        {connectForm}
        {isLocalProvider(connection.id) && connection.setup && controller.canConfigure && <p className="muted provider-edit-hint">Disconnect to change the name or Base URL.</p>}
      </details>}
      {connection.id === 'local' && controller.canAddLocal && addingLocal && <form className="provider-inline-add" onSubmit={async event => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        const name = String(fields.get('name') ?? '').trim();
        const baseUrl = normalizeLocalUrl(String(fields.get('baseUrl') ?? ''));
        const createdId = await controller.addLocal({ name, baseUrl });
        if (createdId && !controller.getSnapshot().error) {
          setAddingLocal(false);
          setExpanded(createdId);
          setNotice(`Added "${name}". Click Connect to load models.`);
        }
      }}>
        <label>Endpoint name<input name="name" required maxLength={80} placeholder="For example, Home server"/></label>
        <label>Endpoint URL<input name="baseUrl" type="text" inputMode="url" required placeholder="http://localhost:8080/v1"/></label>
        <button className="provider-btn-primary" disabled={busy} type="submit">Add endpoint</button>
      </form>}
      <details className="provider-details"><summary>Connection details and models</summary>
      {!connection.discoverModels&&connection.discovery&&<p className="quixi-provider-discovery">Provider lists {connection.discovery.total.toLocaleString()} {connection.discovery.total===1?'model':'models'}{connection.discovery.complete?'':' (listing incomplete)'} · {connection.discovery.reviewed.length} reviewed and selectable{connection.discovery.unreviewed.length?` · ${connection.discovery.unreviewed.length} unreviewed: ${connection.discovery.unreviewed.slice(0,24).join(', ')}${connection.discovery.unreviewed.length>24?', …':''}`:''}. Unreviewed models are not selectable until their capabilities and pricing are reviewed.</p>}
      <div className="quixi-provider-actions">
        <button type="button" className="provider-btn-secondary" disabled={busy||!connection.connected||!connection.capability.available} onClick={()=>void controller.check(connection.id)}>Check connection</button>
        <button type="button" className="provider-btn-secondary" disabled={busy||!connection.origin} onClick={()=>void controller.reopen(connection.id)}>Reopen connection</button>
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
