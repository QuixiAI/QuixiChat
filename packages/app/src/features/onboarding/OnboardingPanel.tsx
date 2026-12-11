import { Icon } from "../shell/icons.tsx";
import { ProviderLogo } from "../providers/ProviderLogo.tsx";
import type { OnboardingController, OnboardingSnapshot, StorageStatus as StorageStatusValue } from "./controller.ts";
import type { SemanticController, SemanticSnapshot } from "../semantic/controller.ts";
import "./onboarding.css";

const quickConnectLabs = [
  { id: "openai", label: "OpenAI", product: "ChatGPT" },
  { id: "anthropic", label: "Anthropic", product: "Claude" },
  { id: "grok", label: "Grok", product: "xAI" },
  { id: "gemini", label: "Gemini", product: "Google" },
] as const;

const sizes = (bytes: number) => bytes < 1024 ** 2 ? `${(bytes / 1024).toFixed(0)} KB` : bytes < 1024 ** 3 ? `${(bytes / 1024 ** 2).toFixed(1)} MB` : `${(bytes / 1024 ** 3).toFixed(1)} GB`;
/** Product §13/§14: actual persistence grant, quota, and where the data lives. */
export function StorageStatus({ status, busy, onRequestPersistence, onExportBackup, notice }: { status: StorageStatusValue | null; busy: boolean; onRequestPersistence: () => void; onExportBackup: () => void; notice?: string | null }) {
  if (!status) return <p role="status">Reading storage status…</p>;
  const granted = status.persisted === true || status.persistence?.permission === "granted";
  const requestable = status.persistence?.available === true && !granted;
  return <dl className="storage-status" aria-label="Storage status">
    <dt>Local storage</dt><dd>{status.usage === null || status.quota === null ? "Usage and quota are not reported by this browser." : `${sizes(status.usage)} used of about ${sizes(status.quota)} available`}</dd>
    <dt>Persistent storage</dt>
    <dd data-testid="storage-persistence">
      {status.host === "desktop" ? "Not subject to browser eviction" : granted ? "✓ Granted" : status.persisted === false || status.persistence?.permission === "prompt" ? "Standard browser storage — request persistent storage to protect history from browser cleanup." : status.persistence?.reason ?? "Unknown"}
      {requestable && <div className="actions"><button disabled={busy} onClick={onRequestPersistence}>Request persistent storage</button></div>}
    </dd>
    <dt>Backup</dt><dd><span>Export a backup file so you can restore your history if browser data is cleared.</span> <button disabled={busy} onClick={onExportBackup}>Export backup</button></dd>
    {notice && <><dt>Result</dt><dd role="status">{notice}</dd></>}
  </dl>;
}
export interface OnboardingNavigation { imports(): void; exports(): void; providers(): void; semantic(): void; extension(): void }
/** First run is a choice of useful tasks, not a prerequisite checklist. */
export function OnboardingPanel({ controller, snapshot, semantic, semanticState, navigate, providersConfigured, providersAvailable, hasHistory }: { controller: OnboardingController; snapshot: OnboardingSnapshot; semantic: SemanticController; semanticState: SemanticSnapshot; navigate: OnboardingNavigation; providersConfigured: number; providersAvailable?: boolean | null; hasHistory?: boolean }) {
  const storage = snapshot.storage;
  const semanticAvailable = snapshot.semantic.hostProvidesModel && snapshot.semantic.wasmSimd && snapshot.semantic.modelAvailability !== "missing";
  const enabled = semanticState.status?.state !== undefined && semanticState.status.state !== "disabled";
  return <section className="onboarding" aria-labelledby="onboarding-title">
    <div className="onboarding-heading">
      <div className="onboarding-badge"><span className="onboarding-badge-dot" aria-hidden="true" />Local-first workspace</div>
      <h1 id="onboarding-title">Your conversations, together.</h1>
      <p className="onboarding-lead">Your AI conversations, all in one place — owned by you. Connect an account to start chatting and bring your history with you.</p>
    </div>
    <div className="onboarding-labs-section" aria-label="Quick-connect providers">
      <div className="onboarding-labs">
        {quickConnectLabs.map((lab) => (
          <button key={lab.id} type="button" className="onboarding-lab-card" onClick={navigate.providers}>
            <ProviderLogo id={lab.id} />
            <span className="onboarding-lab-text">
              <strong>{lab.label}</strong>
              <span className="onboarding-lab-product">{lab.product}</span>
            </span>
          </button>
        ))}
      </div>
      <div className="onboarding-labs-local">
        <button type="button" className="onboarding-local-pill" onClick={navigate.providers}>
          <ProviderLogo id="local" />
          <span>Local / Custom</span>
          <span className="onboarding-local-hint">Ollama, vLLM, LM Studio</span>
        </button>
      </div>
    </div>
    <div className="onboarding-choices">
      <button className="onboarding-choice" aria-label="Import your history" onClick={navigate.imports}>
        <span className="suggestion-icon"><Icon name="upload" /></span>
        <strong>Import your history</strong>
        <span>Bring your ChatGPT, Claude, Grok, or Gemini conversations into one searchable library.</span>
      </button>
      <button className="onboarding-choice" aria-label={providersConfigured ? "Manage your providers" : "Connect a provider"} onClick={navigate.providers}>
        <span className="suggestion-icon"><Icon name="plug" /></span>
        <strong>{providersConfigured ? "Manage your providers" : "Connect a provider"}</strong>
        <span>{providersConfigured ? `${providersConfigured} connected. Choose a provider to continue your conversations.` : providersAvailable === false ? "Chat is unavailable on this site right now. You can still import and read your history." : "Use your own API account to start chatting. You can connect it later."}</span>
      </button>
    </div>
    {hasHistory && <p className="onboarding-success" role="status">Your library has conversations ready to read. Finish setup to explore them.</p>}
    <div className="onboarding-groups">
      <details className="onboarding-options">
        <summary>More ways to bring your history</summary>
        <p>Restore a Quixi backup, or pair an already installed Quixi extension.</p>
        <div className="actions"><button onClick={navigate.exports}>Import Quixi archive</button><button onClick={navigate.extension}>Pair browser extension</button></div>
      </details>
      <details className="onboarding-options">
        <summary><span>Search by meaning <span className="muted">· Optional</span></span></summary>
        <p>Find conversations even when you don’t remember the exact words. The model runs on this device. Text search already works without it.</p>
        {enabled ? <><p role="status">Search by meaning is enabled.</p><button onClick={navigate.semantic}>Manage semantic search</button></> : <button disabled={snapshot.busy || semanticState.busy || !semanticAvailable} onClick={() => void semantic.enable()}>{semanticState.busy ? "Preparing local search…" : "Enable local semantic search"}</button>}
        {!semanticAvailable && <p>This device’s local search model is unavailable. Text search is still available.</p>}
        {semanticState.error && <p role="alert" className="onboarding-error">{semanticState.error} You can finish setup and use text search.</p>}
      </details>
      <details className="onboarding-options">
        <summary>Storage &amp; backups</summary>
        <p>Your history stays on this device. Request persistent storage or export a backup anytime.</p>
        <StorageStatus status={storage} busy={snapshot.busy} onRequestPersistence={() => void controller.requestPersistentStorage()} onExportBackup={navigate.exports} notice={snapshot.notice} />
      </details>
    </div>
    {snapshot.error && <p role="alert" className="onboarding-error">{snapshot.error}</p>}
    <div className="onboarding-footer">
      <button className={hasHistory || providersConfigured ? "primary" : ""} disabled={snapshot.busy} onClick={() => void controller.complete()}>{snapshot.busy ? "Saving…" : hasHistory || providersConfigured ? "Finish setup" : "Explore Quixi"}</button>
    </div>
  </section>;
}
