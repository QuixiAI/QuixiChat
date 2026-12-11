import { useEffect, useSyncExternalStore } from "react";
import type { ExportController } from "./controller.ts";
import { useFocusRecovery } from '../accessibility/useFocusRecovery.ts';
import '../diagnostics/diagnostics.css';

const phaseNames = {
  snapshot: "Preparing your backup",
  encoding: "Packaging files",
  receiving: "Receiving backup",
  container_validation: "Checking backup files",
  schema_validation: "Checking backup format",
  record_validation: "Checking conversations",
  blob_validation: "Checking attachments",
  ready: "Ready to save",
  cleanup: "Cleaning up temporary files",
};

export function ExportPanel({ controller, onReviewRestore }: { controller: ExportController; onReviewRestore?: (jobId: string) => void }) {
  const focus = useFocusRecovery();
  const state = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
  );
  useEffect(() => {
    void controller.initialize();
  }, [controller]);
  return (
    <section className="page-card export-page" aria-labelledby="exports-title" ref={focus.rootRef} onFocusCapture={focus.onFocusCapture}>
      <header className="archive-page-header">
        <h1 id="exports-title" ref={focus.anchorRef} tabIndex={-1} className="focus-anchor">Export your history</h1>
        <p className="archive-subtitle">Save a full backup you can restore in Quixi anytime, or export readable copies of your conversations.</p>
      </header>
      <div className="actions export-formats">
        <div className="export-format-card">
          <div>
            <h2>Back up everything</h2>
            <p>Saves all of your conversations and attachments so you can move devices or restore later. API keys are never included.</p>
          </div>
          <div className="export-format-actions">
            <button
              className="primary"
              disabled={state.busy || state.saving}
              onClick={() => void controller.prepare("portable")}
            >
              Prepare Quixi archive
            </button>
          </div>
        </div>
        <div className="export-format-card">
          <div>
            <h2>Export readable files</h2>
            <p>Download your conversations as plain Markdown and JSON files you can read, search, or open in other apps.</p>
          </div>
          <div className="export-format-actions">
            <button
              disabled={state.busy || state.saving}
              onClick={() => void controller.prepare("open")}
            >
              Prepare open export
            </button>
          </div>
        </div>
      </div>
      {state.cancellable && (
        <div className="archive-actions-row">
          <button onClick={() => controller.cancel()}>
            Cancel preparation
          </button>
        </div>
      )}
      {state.busy && state.notifications.capability && !state.notifications.optedIn && (state.notifications.capability.available || state.notifications.capability.permission === "prompt") && (
        <div className="archive-actions-row">
          <button
            data-testid="export-notify-optin"
            disabled={state.notifications.busy}
            onClick={() => void controller.enableNotifications()}
          >
            Notify me when the export finishes
          </button>
        </div>
      )}
      {state.busy && state.notifications.optedIn && (
        <p className="archive-notice" data-testid="export-notify-armed" role="status">
          You’ll be notified when the export finishes.
        </p>
      )}
      {state.notifications.error && (
        <p className="archive-error" role="alert">{state.notifications.error}</p>
      )}
      {state.job && (
        <div className="archive-progress">
          <div className="archive-phase" role="status" aria-atomic="true"><h2>{phaseNames[state.job.phase]}</h2></div>
          <p>
            {state.job.completedRecords > 0 && <>{state.job.completedRecords.toLocaleString()} records processed · </>}
            {state.job.completedBytes.toLocaleString()} bytes written
          </p>
          {state.job.output && (
            <p>
              {state.job.output.name} ·{" "}
              {state.job.output.byteLength.toLocaleString()} bytes
            </p>
          )}
        </div>
      )}
      {state.prepared && (
        <div className="actions archive-actions-row">
          <button
            className="primary"
            disabled={state.busy || state.saving}
            onClick={() => void controller.save()}
          >
            {state.saving ? "Saving…" : "Save prepared export"}
          </button>
          <button
            disabled={state.busy || state.saving}
            onClick={() => void controller.release()}
          >
            Release prepared export
          </button>
        </div>
      )}
      {state.error && (
        <p className="error archive-error" role="alert">
          {state.error}
        </p>
      )}
      {state.notice && <p className="archive-notice" role="status">{state.notice}</p>}
      {(state.jobs.length > 0 || state.error) && (
        <section className="archive-section-card" aria-label="Saved archive work">
          <div className="archive-section-head">
            <div>
              <h2>Recent exports &amp; restores</h2>
              <p>Pick up where you left off with a prepared export or backup restore.</p>
            </div>
            <button
              disabled={state.busy || state.saving}
              onClick={() => void controller.refreshJobs()}
            >
              Refresh archive work
            </button>
          </div>
          {state.jobs.length > 0 && (
            <ul className="archive-job-list">
              {state.jobs.map((job) => (
                <li key={job.jobId} className="archive-job-item">
                  <div className="archive-job-meta">
                    <span>
                      {job.kind === "export"
                        ? job.format === "portable"
                          ? "Quixi archive"
                          : "Open export"
                        : "Restore candidate"}
                    </span>
                    <span className="archive-job-pill" data-state={job.state}>{job.state}</span>
                    <span className="archive-job-id">{job.jobId.slice(0, 8)}</span>
                  </div>
                  <div className="actions">
                    {job.kind === "export" && job.state === "ready" && (
                      <button
                        className="primary"
                        disabled={state.busy || state.saving || state.prepared}
                        onClick={() => void controller.resume(job.jobId)}
                      >
                        Prepare saved export download
                      </button>
                    )}
                    {job.kind === 'restore' && job.state === 'ready' && onReviewRestore && (
                      <button
                        className="primary"
                        disabled={state.busy || state.saving}
                        onClick={() => onReviewRestore(job.jobId)}
                      >
                        Review saved restore
                      </button>
                    )}
                    <button
                      disabled={state.busy || state.saving}
                      onClick={() => void controller.releaseJob(job.jobId)}
                    >
                      Release archive work
                    </button>
                  </div>
                  {job.failure && <p className="archive-job-failure">{job.failure.reason}</p>}
                </li>
              ))}
            </ul>
          )}
          {state.nextJobId && (
            <div className="archive-actions-row">
              <button
                disabled={state.busy || state.saving}
                onClick={() => void controller.nextJobs()}
              >
                Next archive work
              </button>
            </div>
          )}
        </section>
      )}
      {state.retained.length > 0 && (
        <section className="archive-section-card" aria-label="Temporary browser downloads">
          <h2>Temporary browser downloads</h2>
          <p>
            Keep this temporary copy until you’ve checked that your downloaded file saved cleanly.
          </p>
          <ul className="archive-job-list">
            {state.retained.map((file) => (
              <li key={file.id} className="archive-job-item">
                <div className="archive-job-meta">
                  <span>{file.name}</span>
                  <span className="archive-job-id">{file.byteLength.toLocaleString()} bytes</span>
                </div>
                <div className="actions">
                  <button
                    disabled={state.busy || state.saving}
                    onClick={() => void controller.clearDownload(file.id)}
                  >
                    I checked the download — clear temporary copy
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </section>
  );
}
