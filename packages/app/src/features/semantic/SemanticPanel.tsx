import type { SemanticController, SemanticSnapshot } from "./controller.ts";
import { useFocusRecovery } from "../accessibility/useFocusRecovery.ts";
import "../preferences/preferences.css";

const megabytes = (bytes: number) => `${(bytes / 1_048_576).toFixed(bytes < 10_485_760 ? 1 : 0)} MB`;
const duration = (seconds: number) => seconds < 60 ? `~${seconds}s` : seconds < 3600 ? `~${Math.round(seconds / 60)}m` : `~${Math.floor(seconds / 3600)}h ${Math.round((seconds % 3600) / 60)}m`;
export function backendLabel(snapshot: SemanticSnapshot): string {
  if (snapshot.runtime === "loading") return "Loading the local model…";
  if (snapshot.runtime === "failed") return "Unavailable";
  if (snapshot.runtime === "no-host-assets") return "Not provided by this host";
  if (!snapshot.report) return "Not loaded";
  const route = snapshot.report.route;
  if (route.startsWith("wasm-simd")) return "WASM SIMD · CPU";
  if (route.startsWith("wasm-scalar")) return "WASM scalar · CPU";
  if (/half|f16/.test(route)) return "WebGPU · FP16";
  if (route.startsWith("webgpu")) return "WebGPU · FP32";
  return route;
}
/** Product §72/§73: one status block and the five explicit controls. */
export function SemanticPanel({ controller, snapshot }: { controller: SemanticController; snapshot: SemanticSnapshot }) {
  const focus = useFocusRecovery();
  const status = snapshot.status;
  const disabled = snapshot.busy;
  const hostless = snapshot.runtime === "no-host-assets";
  const total = status ? status.indexedChunks + status.pendingChunks : 0;
  const bannerTone = snapshot.runtime === "failed" ? "is-danger" : status?.state === "paused" ? "is-warn" : "";
  return <section className="page-card quixi-semantic-page" aria-label="Semantic search" ref={focus.rootRef} onFocusCapture={focus.onFocusCapture}>
    <div className="settings-header">
      <div className="settings-header-copy">
        <h1 ref={focus.anchorRef} tabIndex={-1} className="focus-anchor">Semantic search</h1>
        <p className="settings-subtitle">On-device vector indexing for finding conversations and files by meaning.</p>
      </div>
    </div>
    <div className="semantic-card">
      {(!status || status.state === "disabled") ? <>
        <p>Find conversations and files even when you don’t remember the exact words. Requires a local model download.</p>
        {hostless && <p role="alert" className="settings-alert">This host does not provide the local embedding model, so semantic search cannot be enabled here. Exact search keeps working.</p>}
        <div className="actions">
          <button className="settings-btn-primary" disabled={disabled || hostless} onClick={() => void controller.enable()}>Enable local semantic search</button>
        </div>
      </> : <>
        <p role="status" className={`semantic-status-banner ${bannerTone}`}>{snapshot.runtime === "failed" ? "Search by meaning is unavailable. Resume to try loading the model again." : status.state === "paused" ? "Indexing is paused." : snapshot.runtime === "ready" ? status.pendingChunks ? "Updating your search index…" : "Your search index is up to date." : "The search index is saved; the local model is not running yet."}</p>
        <details className="settings-disclosure"><summary>Index status &amp; technical details</summary><dl className="semantic-status">
          <dt>Indexed</dt><dd data-testid="semantic-indexed">{status.indexedChunks.toLocaleString()} / {total.toLocaleString()} chunks</dd>
          <dt>Backend</dt><dd data-testid="semantic-backend">{backendLabel(snapshot)}</dd>
          {snapshot.chunksPerSecond !== null && <><dt>Current speed</dt><dd>{snapshot.chunksPerSecond.toFixed(1)} entries/sec</dd></>}
          {status.pendingChunks > 0 && snapshot.estimatedRemainingSeconds !== null && <><dt>Estimated remaining</dt><dd>{duration(snapshot.estimatedRemainingSeconds)}</dd></>}
          <dt>Index size</dt><dd>{megabytes(status.vectorBytes)} ({status.vectors.toLocaleString()} vectors)</dd>
        </dl>
        </details>
        <div className="actions">
          {status.state === "enrolled" && snapshot.runtime !== "failed" && <button className="settings-btn-secondary" disabled={disabled} onClick={() => void controller.pause()}>Pause</button>}
          {(status.state === "paused" || snapshot.runtime === "failed") && <button className="settings-btn-primary" disabled={disabled || hostless} onClick={() => void controller.resume()}>Resume</button>}
          {snapshot.runtime !== "not-loaded" && snapshot.runtime !== "no-host-assets" && <button className="settings-btn-secondary" disabled={disabled} onClick={() => void controller.disable()}>Disable</button>}
          <button className="settings-btn-secondary" disabled={disabled || hostless} onClick={() => void controller.rebuild()}>Rebuild semantic index</button>
          <button className="settings-btn-danger" disabled={disabled} onClick={() => void controller.deleteIndex()}>Delete semantic index</button>
        </div>
        <p className="semantic-footnote">Deleting the semantic index never deletes your history; exact search stays available throughout.</p>
      </>}
      {(snapshot.busy || snapshot.indexer?.lastError) && <p role="status" className="muted">{snapshot.busy ? "Updating search…" : `Indexing problem: ${snapshot.indexer?.lastError}`}</p>}
      {snapshot.error && <p role="alert" className="settings-alert">{snapshot.error}</p>}
    </div>
  </section>;
}
