import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createImportController } from './controller.ts';
import type { ImportController, ImportPanelProps } from './controller.ts';
import type { ImportProvider } from '@quixi/importers';
import type { JsonObject } from '@quixi/core/model';
import { useFocusRecovery } from '../accessibility/useFocusRecovery.ts';
import './imports.css';

const sizes = (bytes: number) => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
};

/** Product §28: the extension's own discovery counts, kept in the saved report. */
const discoveredText = (value: unknown) => {
  const d = value as { conversations?: unknown; attachments?: unknown; unavailableAttachments?: unknown } | null;
  if (!d || typeof d !== 'object' || typeof d.conversations !== 'number') return '';
  return ` · discovered ${d.conversations} conversation${d.conversations === 1 ? '' : 's'}${
    typeof d.attachments === 'number'
      ? `, ${d.attachments} attachment${d.attachments === 1 ? '' : 's'}${
          typeof d.unavailableAttachments === 'number' && d.unavailableAttachments > 0
            ? ` (${d.unavailableAttachments} unavailable)`
            : ''
        }`
      : ''
  }`;
};

const phaseNames: Record<string, string> = {
  hashing: 'Checking source files',
  preserving: 'Saving content',
  scanning: 'Reading export',
  normalizing: 'Organizing conversations',
  validating: 'Checking import',
  publishing: 'Saving conversations',
  complete: 'Complete',
  paused: 'Paused',
};

const warningText: Record<string, string> = {
  reading_branch_selected: 'The export did not name an active branch. Quixi opened a reading branch; all other branches are also saved.',
  attachment_bytes_missing: 'An attachment was listed, but its file was not found.',
  unsupported_part_preserved: 'Unrecognized content was kept with its original source.',
  malformed_record_skipped: 'A malformed record was skipped. Its original source is saved and later messages were attached to the nearest valid one.',
  unsupported_or_empty_content: 'This message uses content that is not yet displayed directly. Its original source is saved.',
  metadata_display_truncated: 'A long title or detail was shortened for display. The full source is saved.',
  parent_inferred_from_export_order: 'This export had no branch link for a message. Its listed order was used.',
  heuristic_thread_identity: 'This conversation has no stable source ID. Matching uses its content.',
  source_message_revision: 'A changed source message was saved as a new revision. Its earlier version is kept.',
  source_text_not_valid_unicode: 'Text could not be safely decoded. Its original source was kept.',
  attachment_size_metadata_mismatch: 'A file’s size differs from the export metadata. Its actual size was used.',
  active_branch_unresolved: 'The export’s selected branch was unavailable. You can choose a branch in the conversation.',
};

function providerLabel(provider: string): string {
  if (provider === 'openai') return 'ChatGPT';
  if (provider === 'anthropic') return 'Claude';
  if (provider === 'gemini') return 'Gemini';
  if (provider === 'grok') return 'Grok';
  return provider;
}

interface SourceGuide {
  id: 'openai' | 'anthropic' | 'gemini' | 'grok' | 'quixi';
  name: string;
  badge: string;
  selectableProvider?: ImportProvider;
  formats: string;
  howTo: string;
}

const sourceGuides: readonly SourceGuide[] = [
  {
    id: 'openai',
    name: 'ChatGPT',
    badge: 'Direct import',
    selectableProvider: 'openai',
    formats: 'ZIP · JSON',
    howTo: 'Settings → Data Controls → Export data, then choose the downloaded ZIP or conversations.json.',
  },
  {
    id: 'anthropic',
    name: 'Claude',
    badge: 'Direct import',
    selectableProvider: 'anthropic',
    formats: 'ZIP · JSON',
    howTo: 'Settings → Privacy → Export Data, then choose the downloaded ZIP or conversations.json.',
  },
  {
    id: 'gemini',
    name: 'Gemini',
    badge: 'Direct import',
    selectableProvider: 'gemini',
    formats: 'Takeout ZIP · JSON',
    howTo: 'Export Gemini Apps Activity from Google Takeout, then choose the Takeout ZIP, MyActivity.json, or a Gemini conversations JSON.',
  },
  {
    id: 'grok',
    name: 'Grok',
    badge: 'Direct import',
    selectableProvider: 'grok',
    formats: 'ZIP · JSON',
    howTo: 'Request your account data archive in Grok settings, then choose the downloaded ZIP or prod-grok-backend.json.',
  },
  {
    id: 'quixi',
    name: 'Quixi archive',
    badge: 'Archives',
    formats: 'Quixi backup',
    howTo: 'Switch or restore full Quixi workspaces and archives anytime from Storage & Archives.',
  },
];

function groupTitle(metadata: JsonObject): string {
  const fields = metadata.fields as JsonObject | undefined;
  return String(fields?.title ?? metadata.name ?? 'Imported source').slice(0, 180);
}

function statusTone(state: string): 'success' | 'warn' | 'danger' | 'neutral' {
  if (state === 'complete' || state === 'published') return 'success';
  if (state === 'paused' || state === 'staging' || state === 'sealed') return 'warn';
  if (state === 'failed' || state === 'cancelled') return 'danger';
  return 'neutral';
}

export function ImportPanel(props: ImportPanelProps) {
  const focus = useFocusRecovery();
  const callbacks = useRef(props);
  callbacks.current = props;
  const controller = useMemo(
    () =>
      createImportController({
        ...props,
        onImportComplete: (runId) => callbacks.current.onImportComplete?.(runId),
      }),
    [props.storage, props.host, props.archiveId, props.workspaceId],
  );
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot);
  const mounted = useRef<ImportController | null>(null);
  const [provider, setProvider] = useState<ImportProvider>('openai');
  const [account, setAccount] = useState('Personal');
  const [dragOver, setDragOver] = useState(false);

  useEffect(() => {
    mounted.current = controller;
    void controller.initialize();
    return () => {
      if (mounted.current === controller) mounted.current = null;
      queueMicrotask(() => {
        if (mounted.current !== controller) void controller.dispose();
      });
    };
  }, [controller]);

  const selected = state.selectedRun;
  const progress = state.progress;
  const phase = state.discarding
    ? ''
    : state.busy
      ? progress
        ? (phaseNames[progress.phase] ?? 'Importing')
        : 'Starting import'
      : selected?.state === 'complete'
        ? 'Complete'
        : selected?.state === 'paused'
          ? 'Paused'
          : '';

  const readyGroups = state.groups.filter((group) => typeof group.report.threadId === 'string');
  const publishedCount = state.groups.filter((group) => group.state === 'published').length;
  const skippedCount = state.groups.filter((group) => group.state === 'skipped').length;
  const progressPct =
    progress && progress.totalBytes !== null && progress.totalBytes !== undefined && progress.totalBytes > 0
      ? Math.min(100, Math.round((progress.processedBytes / progress.totalBytes) * 100))
      : null;

  return (
    <section ref={focus.rootRef} onFocusCapture={focus.onFocusCapture} className="quixi-imports" aria-labelledby="import-title">
      <header className="imports-header">
        <div>
          <h1 ref={focus.anchorRef} tabIndex={-1} className="focus-anchor" id="import-title">
            Import your history
          </h1>
          <p className="imports-subtitle">
            Bring your conversations from ChatGPT, Claude, Gemini, Grok, and Quixi archives into your local workspace. Everything is processed privately on your device.
          </p>
        </div>
      </header>

      {selected?.state === 'complete' && props.onOpenThread && readyGroups.length > 0 && (
        <div className="import-success">
          <div className="import-success-head">
            <span className="import-status-pill is-success">
              <span className="import-status-dot" aria-hidden="true" />
              Ready to read
            </span>
            <strong>Your history is ready</strong>
          </div>
          <div className="import-actions">
            {readyGroups.slice(0, 3).map((group) => (
              <button
                className="primary import-btn-primary"
                key={group.groupKey}
                onClick={() => props.onOpenThread!(String(group.report.threadId))}
              >
                Read {groupTitle(group.metadata)}
              </button>
            ))}
          </div>
        </div>
      )}

      {state.error && (
        <p className="import-error" role="alert">
          {state.error}
        </p>
      )}
      {state.notice && (
        <p className="import-notice" role="status">
          {state.notice}
        </p>
      )}

      <form
        className="import-card"
        onSubmit={(event) => {
          event.preventDefault();
          void controller.start(provider, account);
        }}
      >
        <div className="import-card-head">
          <h2>Import an export file</h2>
          <p className="import-muted">Pick where your chats came from and drop in your export file.</p>
        </div>

        <div className="import-fields">
          <label className="import-provider-field">
            Provider
            <select
              value={provider}
              disabled={state.busy}
              onChange={(event) => setProvider(event.target.value as ImportProvider)}
            >
              <option value="openai">ChatGPT</option>
              <option value="anthropic">Claude</option>
              <option value="gemini">Gemini</option>
              <option value="grok">Grok</option>
            </select>
          </label>
          <label className="import-account-field">
            Source account label (required)
            <input
              required
              value={account}
              maxLength={256}
              disabled={state.busy}
              onChange={(event) => setAccount(event.target.value)}
              placeholder="Personal"
            />
          </label>
        </div>

        <div
          className={`import-dropzone${dragOver ? ' is-drag-over' : ''}${state.selectedFile ? ' has-file' : ''}`}
          onDragOver={(event) => {
            event.preventDefault();
            if (!state.busy && !state.choosing) setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragOver(false);
            if (!state.busy && !state.choosing) void controller.chooseFile();
          }}
        >
          <div className="import-dropzone-icon" aria-hidden="true">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="17 8 12 3 7 8" />
              <line x1="12" y1="3" x2="12" y2="15" />
            </svg>
          </div>

          {state.selectedFile ? (
            <div className="import-selected-file">
              <p className="import-file">
                <strong>{state.selectedFile.name}</strong>
                <span>{state.selectedFile.byteLength === null ? 'Size unavailable' : sizes(state.selectedFile.byteLength)}</span>
              </p>
              <div className="import-actions import-dropzone-actions">
                <button
                  type="button"
                  className="import-btn-secondary"
                  disabled={state.busy || state.choosing}
                  onClick={() => void controller.chooseFile()}
                >
                  {state.choosing ? 'Choosing…' : 'Choose JSON or ZIP export'}
                </button>
                <button
                  type="button"
                  className="import-btn-secondary"
                  disabled={state.busy}
                  onClick={() => void controller.clearFile()}
                >
                  Clear selected file
                </button>
              </div>
            </div>
          ) : (
            <div className="import-dropzone-empty">
              <p className="import-dropzone-title">Choose your export file</p>
              <p className="import-muted import-dropzone-hint">
                Drop your ChatGPT, Claude, Gemini, or Grok export (.zip or .json) — originals stay private on this device.
              </p>
              <div className="import-actions import-dropzone-actions">
                <button
                  type="button"
                  className="import-btn-secondary"
                  disabled={state.busy || state.choosing}
                  onClick={() => void controller.chooseFile()}
                >
                  {state.choosing ? 'Choosing…' : 'Choose JSON or ZIP export'}
                </button>
              </div>
            </div>
          )}

          {state.selectedFile && !account.trim() && (
            <p role="status" className="import-inline-hint">
              Enter a source account label above to import this file.
            </p>
          )}

          <div className="import-actions import-dropzone-footer">
            <button
              className={
                !state.busy && !state.choosing && state.selectedFile && account.trim()
                  ? 'primary import-btn-primary import-submit-btn is-ready'
                  : 'import-submit-btn is-idle'
              }
              type="submit"
              disabled={state.busy || state.choosing || !state.selectedFile || !account.trim()}
            >
              Import history
            </button>
            {state.busy && !state.discarding && (
              <button type="button" className="import-btn-secondary" onClick={() => controller.pause()}>
                Pause import
              </button>
            )}
            {state.busy &&
              state.notifications.capability &&
              !state.notifications.optedIn &&
              (state.notifications.capability.available || state.notifications.capability.permission === 'prompt') && (
                <button
                  type="button"
                  className="import-btn-secondary import-notify-btn"
                  data-testid="import-notify-optin"
                  disabled={state.notifications.busy}
                  onClick={() => void controller.enableNotifications()}
                >
                  Notify me when the import finishes
                </button>
              )}
          </div>
        </div>

        {state.busy && state.notifications.optedIn && (
          <p data-testid="import-notify-armed" role="status" className="import-muted import-notify-armed">
            You’ll be notified when the import finishes.
          </p>
        )}
        {state.notifications.error && (
          <p className="import-error" role="alert">
            {state.notifications.error}
          </p>
        )}
      </form>

      <p className="import-phase" role="status" aria-atomic="true">
        {phase}
      </p>

      {state.busy && !state.discarding && (
        <div className="import-progress">
          <div className="import-progress-head">
            <strong>{phase || 'Importing…'}</strong>
            {progressPct !== null && <span className="import-progress-pct">{progressPct}%</span>}
          </div>
          {progress?.totalBytes !== null && progress?.totalBytes !== undefined && (
            <progress
              max={Math.max(1, progress.totalBytes)}
              value={Math.min(progress.processedBytes, progress.totalBytes)}
              aria-label="Current import step"
            />
          )}
          <div className="import-progress-meta">
            {progress?.totalBytes !== null && progress?.totalBytes !== undefined && (
              <span>
                {sizes(progress.processedBytes)} of {sizes(progress.totalBytes)}
              </span>
            )}
            {progress && (progress.messages > 0 || progress.parts > 0) && (
              <span>
                {progress.messages} messages and {progress.parts} content items processed in this pass
              </span>
            )}
          </div>
        </div>
      )}

      <section
        className={`import-extension is-prominent${state.extension.offer ? ' has-offer' : ''}`}
        aria-labelledby="import-extension-title"
      >
        <div className="import-extension-head">
          <div className="import-extension-summary-main">
            <h2 id="import-extension-title" className="import-extension-title">
              Import from an installed browser extension
            </h2>
            <span
              className={`import-status-pill ${
                state.extension.offer
                  ? 'is-success'
                  : state.extension.capability?.available
                    ? 'is-success'
                    : 'is-neutral'
              }`}
            >
              {(state.extension.offer || state.extension.capability?.available) && (
                <span className="import-status-dot" aria-hidden="true" />
              )}
              {state.extension.offer
                ? 'Offer ready'
                : state.extension.capability?.available
                  ? 'Pairing ready'
                  : 'Browser extension'}
            </span>
          </div>
          <p className="import-muted">
            Pull conversations directly from your logged-in ChatGPT, Claude, Gemini, or Grok browser tab without waiting for an email export.
          </p>
        </div>
        <div className="import-extension-body">
          {state.extension.capability === null ? (
            <p className="import-muted">Checking whether this host can receive extension transfers…</p>
          ) : !state.extension.capability.available ? (
            <p className="import-muted">
              {state.extension.capability.reason ?? 'Extension transfers are unavailable on this host.'}
            </p>
          ) : (
            <>
              <p className="import-extension-instructions">
                In the Quixi extension
                {state.extension.receiverOrigin ? (
                  <>
                    {' '}
                    enter the desktop address{' '}
                    <strong className="import-code-pill" data-testid="extension-receiver-origin">
                      {state.extension.receiverOrigin}
                    </strong>{' '}
                    and the pairing code{' '}
                    <strong className="import-code-pill" data-testid="extension-pairing-code">
                      {state.extension.pairingCode}
                    </strong>
                  </>
                ) : (
                  <>
                    {' '}
                    enter this page's pairing code{' '}
                    <strong className="import-code-pill" data-testid="extension-pairing-code">
                      {state.extension.pairingCode}
                    </strong>
                  </>
                )}
                , then send a page extraction or an official export. Offers appear here for your approval; nothing is imported without it.
              </p>

              {state.extension.offer && (
                <div className="import-offer" role="group" aria-label="Extension offer">
                  <p className="import-offer-meta">
                    <strong>{state.extension.offer.bundle.file.name}</strong> ·{' '}
                    {providerLabel(state.extension.offer.bundle.provider)} ·{' '}
                    {sizes(state.extension.offer.bundle.file.byteLength)} ·{' '}
                    {state.extension.offer.bundle.discovered.conversations} conversations
                    {state.extension.offer.bundle.discovered.unavailableAttachments > 0 && (
                      <> · {state.extension.offer.bundle.discovered.unavailableAttachments} attachments unavailable</>
                    )}{' '}
                    ·{' '}
                    {state.extension.offer.bundle.extractor.source === 'page_extraction'
                      ? 'extracted from the provider page'
                      : 'official export'}
                  </p>
                  {state.extension.progress && state.extension.progress.state !== 'offered' && (
                    <p role="status" className="import-transfer-state" data-testid="extension-transfer-state">
                      {state.extension.progress.state === 'receiving'
                        ? `Receiving ${sizes(state.extension.progress.receivedBytes)} of ${sizes(state.extension.progress.totalBytes)}`
                        : state.extension.progress.state === 'verifying'
                          ? 'Verifying the received bytes…'
                          : state.extension.progress.state === 'staged'
                            ? 'Received and verified.'
                            : `${state.extension.progress.state}${
                                state.extension.progress.reason ? `: ${state.extension.progress.reason}` : ''
                              }`}
                    </p>
                  )}
                  <div className="import-actions">
                    {(!state.extension.progress || state.extension.progress.state === 'offered') && (
                      <button
                        type="button"
                        className="primary import-btn-primary"
                        disabled={state.busy || !account.trim()}
                        onClick={() => void controller.acceptOffer(account)}
                      >
                        Accept and import
                      </button>
                    )}
                    {(!state.extension.progress || state.extension.progress.state === 'offered') && (
                      <button
                        type="button"
                        className="import-btn-secondary"
                        disabled={state.busy}
                        onClick={() => void controller.rejectOffer()}
                      >
                        Decline
                      </button>
                    )}
                    {state.extension.progress?.state === 'receiving' && (
                      <button
                        type="button"
                        className="import-btn-danger"
                        onClick={() => void controller.cancelTransfer()}
                      >
                        Cancel transfer
                      </button>
                    )}
                  </div>
                  {!account.trim() && (
                    <p className="import-muted import-inline-hint">Enter a source account label above to accept.</p>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </section>

      <section className="import-sources-section" aria-labelledby="import-sources-title">
        <div className="import-section-head">
          <div>
            <h2 id="import-sources-title">Supported sources &amp; export guides</h2>
            <p className="import-muted">Select ChatGPT, Claude, Gemini, or Grok to prefill the importer above, or follow the export steps for your archive.</p>
          </div>
        </div>
        <div className="import-sources-grid">
          {sourceGuides.map((guide) => {
            const isSelected = guide.selectableProvider !== undefined && provider === guide.selectableProvider;
            return guide.selectableProvider ? (
              <button
                key={guide.id}
                type="button"
                disabled={state.busy}
                className={`import-source-card is-selectable${isSelected ? ' is-active' : ''}`}
                onClick={() => setProvider(guide.selectableProvider!)}
              >
                <div className="import-source-card-top">
                  <span className="import-source-name">{guide.name}</span>
                  <span className={`import-status-pill ${isSelected ? 'is-success' : 'is-neutral'}`}>
                    {isSelected ? 'Selected' : guide.badge}
                  </span>
                </div>
                <span className="import-source-formats">{guide.formats}</span>
                <span className="import-source-howto">{guide.howTo}</span>
              </button>
            ) : (
              <div key={guide.id} className="import-source-card">
                <div className="import-source-card-top">
                  <span className="import-source-name">{guide.name}</span>
                  <span className="import-status-pill is-neutral">{guide.badge}</span>
                </div>
                <span className="import-source-formats">{guide.formats}</span>
                <span className="import-source-howto">{guide.howTo}</span>
              </div>
            );
          })}
        </div>
      </section>

      {(state.runs.length > 0 || state.error) && (
        <section className="import-section" aria-labelledby="saved-imports-title">
          <div className="import-section-head">
            <h3 id="saved-imports-title">Saved imports</h3>
            <div className="import-actions">
              <button
                type="button"
                className="import-btn-secondary"
                disabled={state.busy}
                onClick={() => void controller.loadRuns()}
              >
                Refresh imports
              </button>
              {state.runsCursor && (
                <button
                  type="button"
                  className="import-btn-secondary"
                  disabled={state.busy}
                  onClick={() => void controller.loadRuns(state.runsCursor)}
                >
                  Next imports
                </button>
              )}
            </div>
          </div>

          {state.runs.length === 0 ? (
            <p className="import-muted">No imports on this page.</p>
          ) : (
            <ul className="import-runs">
              {state.runs.map((run) => (
                <li key={run.runId}>
                  <button
                    type="button"
                    className="import-run-item"
                    disabled={state.busy || state.reportBusy}
                    aria-pressed={selected?.runId === run.runId}
                    onClick={() => void controller.selectRun(run.runId)}
                  >
                    <span className="import-run-title">
                      {String(run.summary.sourceName ?? `${providerLabel(run.provider)} import`)}
                    </span>
                    <small className="import-run-meta">
                      {run.accountScope} · {new Date(run.recordedAt).toLocaleString()} ·{' '}
                      <span className={`import-status-pill is-${statusTone(run.state)}`}>{run.state}</span>
                    </small>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {selected && (
        <section className="import-section" aria-labelledby="import-details-title">
          <div className="import-section-head">
            <div>
              <h3 id="import-details-title">Import details</h3>
              <p className="import-details-meta">
                <span>{providerLabel(selected.provider)}</span>
                <span aria-hidden="true">·</span>
                <span>{selected.accountScope}</span>
                <span aria-hidden="true">·</span>
                <span className={`import-status-pill is-${statusTone(selected.state)}`}>{selected.state}</span>
              </p>
            </div>
          </div>

          {state.groups.length > 0 && (
            <dl className="import-stats">
              <div className="import-stat">
                <dt>Sources shown</dt>
                <dd>{state.groups.length}</dd>
              </div>
              <div className="import-stat">
                <dt>Saved conversations</dt>
                <dd>{publishedCount}</dd>
              </div>
              <div className="import-stat">
                <dt>Previously imported</dt>
                <dd>{skippedCount}</dd>
              </div>
            </dl>
          )}

          {typeof selected.summary.lastMessage === 'string' && (
            <p className="import-last-message">{selected.summary.lastMessage}</p>
          )}

          {selected.summary.method === 'extension' && (
            <p className="import-muted import-provenance" data-testid="import-extension-provenance">
              Received from the browser extension
              {typeof selected.summary.extractor === 'string'
                ? ` · extractor ${selected.summary.extractor}${
                    typeof selected.summary.extractorSource === 'string'
                      ? ` (${selected.summary.extractorSource.replaceAll('_', ' ')})`
                      : ''
                  }`
                : ''}
              {discoveredText(selected.summary.discovered)}
              {typeof selected.summary.sourceUrl === 'string' ? ` · from ${selected.summary.sourceUrl}` : ''}
            </p>
          )}

          <div className="import-actions import-details-actions">
            {selected.state !== 'complete' && selected.state !== 'cancelled' && (
              <button
                type="button"
                className="primary import-btn-primary"
                disabled={state.busy || state.choosing}
                onClick={() => void controller.resume(selected.runId)}
              >
                {typeof selected.summary.discardOperationId === 'string'
                  ? 'Finish discarding unfinished work'
                  : 'Resume selected import'}
              </button>
            )}
            {selected.state !== 'complete' && selected.state !== 'cancelled' && (
              <button
                type="button"
                className="import-btn-danger"
                disabled={state.busy || state.reportBusy}
                onClick={() => void controller.discard(selected.runId)}
              >
                Discard unfinished work
              </button>
            )}
            <button
              type="button"
              className="import-btn-secondary"
              disabled={state.busy || state.reportBusy}
              onClick={() => void controller.prepareReport()}
            >
              {state.reportBusy ? 'Preparing report…' : 'Prepare import report'}
            </button>
            {state.report && (
              <button
                type="button"
                className="primary import-btn-primary"
                onClick={() => void controller.saveReport()}
              >
                Save report ({sizes(state.report.byteLength)})
              </button>
            )}
          </div>

          <ul className="import-groups">
            {state.groups.map((group) => (
              <li key={group.groupKey} className="import-group-row">
                <div className="import-group-info">
                  <strong>{groupTitle(group.metadata)}</strong>
                  <span className={`import-status-pill is-${statusTone(group.state)}`}>
                    {group.state === 'published'
                      ? 'Conversation saved'
                      : group.state === 'skipped'
                        ? 'Previously imported'
                        : group.state === 'complete'
                          ? 'Source saved'
                          : group.state === 'sealed' || group.state === 'staging'
                            ? 'In progress'
                            : group.state}
                  </span>
                </div>
                <div className="import-actions">
                  {typeof group.report.threadId === 'string' && props.onOpenThread && (
                    <button
                      type="button"
                      className="import-btn-secondary"
                      onClick={() => props.onOpenThread!(String(group.report.threadId))}
                    >
                      Open conversation
                    </button>
                  )}
                  {typeof group.report.importSourceId === 'string' && (
                    <button
                      type="button"
                      className="import-btn-secondary"
                      disabled={state.busy}
                      onClick={() => void controller.warnings(group)}
                    >
                      Review notices
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>

          {state.groupsCursor && (
            <div className="import-actions import-more-row">
              <button
                type="button"
                className="import-btn-secondary"
                disabled={state.busy}
                onClick={() => void controller.moreGroups()}
              >
                Next sources
              </button>
            </div>
          )}

          {state.warningGroup && (
            <div className="import-notices-box" aria-label="Import notices">
              <h4>Notices for {groupTitle(state.warningGroup.metadata)}</h4>
              {state.warnings.length === 0 ? (
                <p className="import-muted">No notices on this page.</p>
              ) : (
                <ul>
                  {state.warnings.map((event) => (
                    <li key={String(event.id)}>
                      {warningText[String((event.details as JsonObject).code)] ??
                        'Additional source information was retained in the import report.'}
                    </li>
                  ))}
                </ul>
              )}
              {state.warningsCursor && (
                <button
                  type="button"
                  className="import-btn-secondary"
                  disabled={state.busy}
                  onClick={() => void controller.warnings(state.warningGroup!, state.warningsCursor)}
                >
                  Next notices
                </button>
              )}
            </div>
          )}
        </section>
      )}
    </section>
  );
}
