import { useEffect, useSyncExternalStore } from "react";
import type { ExportController } from "./controller.ts";
import { useFocusRecovery } from '../accessibility/useFocusRecovery.ts';
const phaseNames = {
  snapshot: "Preparing a consistent copy",
  encoding: "Building archive files",
  receiving: "Receiving archive",
  container_validation: "Checking archive files",
  schema_validation: "Checking database format",
  record_validation: "Checking history",
  blob_validation: "Checking attachments",
  ready: "Ready to save",
  cleanup: "Cleaning temporary files",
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
      <h1 id="exports-title" ref={focus.anchorRef} tabIndex={-1} className="focus-anchor">Export your history</h1>
      <div className="actions export-formats">
        <div><h2>Quixi backup</h2><p>Conversations and available files, ready to restore in Quixi. API keys are not included.</p><button
          className="primary"
          disabled={state.busy || state.saving}
          onClick={() => void controller.prepare("portable")}
        >
          Prepare Quixi archive
        </button></div>
        <div><h2>Readable files</h2><p>Use Markdown and JSONL outside Quixi.</p>
        <button
          disabled={state.busy || state.saving}
          onClick={() => void controller.prepare("open")}
        >
          Prepare open export
        </button></div>
        {state.cancellable && (
          <button onClick={() => controller.cancel()}>
            Cancel preparation
          </button>
        )}
      </div>
      {state.busy && state.notifications.capability && !state.notifications.optedIn && (state.notifications.capability.available || state.notifications.capability.permission === "prompt") && (
        <p>
          <button
            data-testid="export-notify-optin"
            disabled={state.notifications.busy}
            onClick={() => void controller.enableNotifications()}
          >
            Notify me when the export finishes
          </button>
        </p>
      )}
      {state.busy && state.notifications.optedIn && (
        <p data-testid="export-notify-armed" role="status">
          You’ll be notified when the export finishes.
        </p>
      )}
      {state.notifications.error && (
        <p role="alert">{state.notifications.error}</p>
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
        <div className="actions">
          <button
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
        <p className="error" role="alert">
          {state.error}
        </p>
      )}
      {state.notice && <p role="status">{state.notice}</p>}
      {(state.jobs.length > 0 || state.error) && <section aria-label="Saved archive work">
        <h2>Saved archive work</h2>
        <p>
          Resume unfinished exports or restore a saved backup.
        </p>
        <button
          disabled={state.busy || state.saving}
          onClick={() => void controller.refreshJobs()}
        >
          Refresh archive work
        </button>
        <ul>
          {state.jobs.map((job) => (
            <li key={job.jobId}>
              {job.kind === "export"
                ? job.format === "portable"
                  ? "Quixi archive"
                  : "Open export"
                : "Restore candidate"}{" "}
              · {job.state} · {job.jobId.slice(0, 8)}{" "}
              <div className="actions">
                {job.kind === "export" && job.state === "ready" && (
                  <button
                    disabled={state.busy || state.saving || state.prepared}
                    onClick={() => void controller.resume(job.jobId)}
                  >
                    Prepare saved export download
                  </button>
                )}
                {job.kind === 'restore' && job.state === 'ready' && onReviewRestore && (
                  <button disabled={state.busy || state.saving} onClick={() => onReviewRestore(job.jobId)}>Review saved restore</button>
                )}
                <button
                  disabled={state.busy || state.saving}
                  onClick={() => void controller.releaseJob(job.jobId)}
                >
                  Release archive work
                </button>
              </div>
              {job.failure && <p>{job.failure.reason}</p>}
            </li>
          ))}
        </ul>
        {state.nextJobId && (
          <button
            disabled={state.busy || state.saving}
            onClick={() => void controller.nextJobs()}
          >
            Next archive work
          </button>
        )}
      </section>}
      {state.retained.length > 0 && (
        <section aria-label="Temporary browser downloads">
          <h2>Temporary browser downloads</h2>
          <p>
            Your browser does not report when a download finishes. Keep its
            temporary copy until you have checked the saved file.
          </p>
          <ul>
            {state.retained.map((file) => (
              <li key={file.id}>
                {file.name} · {file.byteLength.toLocaleString()} bytes{" "}
                <button
                  disabled={state.busy || state.saving}
                  onClick={() => void controller.clearDownload(file.id)}
                >
                  I checked the download — clear temporary copy
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </section>
  );
}
