import { useSyncExternalStore } from "react";
import type { ArchiveActivationReceipt } from "@quixi/core/contracts";
import type { RestoreController } from "./restore-controller.ts";
import { useFocusRecovery } from '../accessibility/useFocusRecovery.ts';
import '../diagnostics/diagnostics.css';

const phases = {
  snapshot: "Preparing archive",
  encoding: "Preparing archive",
  receiving: "Reading selected file",
  container_validation: "Checking archive files",
  schema_validation: "Checking database format",
  record_validation: "Checking history",
  blob_validation: "Verifying available attachment bytes",
  ready: "Candidate validated",
  cleanup: "Cleaning temporary work",
};
/** Opening belongs to the parent app session and runs after controller work has
 * ended. It may dispose this controller without awaiting its own active job. */
export function RestorePanel({
  controller,
  onOpenRestored,
}: {
  controller: RestoreController;
  onOpenRestored: (receipt: ArchiveActivationReceipt) => void;
}) {
  const focus = useFocusRecovery();
  const state = useSyncExternalStore(
    controller.subscribe,
    controller.getSnapshot,
  );
  const candidate = state.review?.candidate ?? state.job?.candidate;
  const dispatched = state.activationArgs !== null;
  return (
    <section className="page-card restore-page" aria-labelledby="restore-title" ref={focus.rootRef} onFocusCapture={focus.onFocusCapture}>
      <div className="archive-section-card">
        <div className="archive-section-head">
          <div>
            <h2 id="restore-title" ref={focus.anchorRef} tabIndex={-1} className="focus-anchor">Restore a Quixi archive</h2>
            <p>Choose a Quixi backup. You’ll review it before replacing your current archive.</p>
          </div>
          <div className="actions">
            <button
              disabled={!!state.busy || dispatched}
              onClick={() => void controller.choose()}
            >
              Choose portable archive
            </button>
            {(state.busy === "choosing" || state.busy === "staging") && (
              <button onClick={() => controller.cancel()}>
                Cancel restore preparation
              </button>
            )}
          </div>
        </div>
        {state.job && !candidate && (
          <div className="restore-progress">
            <div className="restore-phase" role="status" aria-atomic="true"><h3>{phases[state.job.phase]}</h3></div>
            <p>
              {state.job.completedRecords.toLocaleString()} records checked ·{" "}
              {state.job.completedBytes.toLocaleString()} bytes processed
              {state.job.totalBytes !== null
                ? ` of ${state.job.totalBytes.toLocaleString()}`
                : ""}
            </p>
          </div>
        )}
        {candidate && (
          <section className="archive-review-card" aria-label="Restore candidate review">
            <h3>{state.review ? "Review replacement" : "Validated candidate"}</h3>
            <p>{state.sourceName ?? "Previously validated portable archive"}</p>
            <dl className="archive-metrics">
              <div className="archive-metric-tile">
                <dt>History records</dt>
                <dd>{candidate.canonicalRecords.toLocaleString()}</dd>
              </div>
              <div className="archive-metric-tile">
                <dt>Available stored files</dt>
                <dd>{candidate.blobCount.toLocaleString()}</dd>
              </div>
              {candidate.streamingGenerations > 0 && (
                <div className="archive-metric-tile">
                  <dt>Unfinished responses</dt>
                  <dd>{candidate.streamingGenerations.toLocaleString()}</dd>
                </div>
              )}
            </dl>
            {candidate.streamingGenerations > 0 && <p>Saved partial responses are kept. Provider requests are not resumed.</p>}
            {state.review && (
              <p>
                This replaces your current archive. The previous archive will be kept. If your history changes before replacement, review it again.
              </p>
            )}
            {!dispatched && (
              <div className="actions archive-actions-row">
                <button
                  disabled={!!state.busy}
                  onClick={() => void controller.prepareReview()}
                >
                  {state.review ? "Review again" : "Prepare replacement review"}
                </button>
                {state.review && (
                  <button
                    className="primary"
                    disabled={!!state.busy}
                    onClick={() => void controller.activate()}
                  >
                    I reviewed this candidate — replace active archive
                  </button>
                )}
                <button
                  disabled={!!state.busy}
                  onClick={() => void controller.release()}
                >
                  Release restore work
                </button>
              </div>
            )}
          </section>
        )}
        {dispatched && !state.committedReceipt && (
          <div className="archive-review-card">
            <p>
              This replacement review is retained while its outcome is checked. A
              second replacement will not be sent.
            </p>
            <div className="archive-actions-row">
              <button
                disabled={!!state.busy}
                onClick={() => void controller.checkActivation()}
              >
                Check activation outcome
              </button>
            </div>
          </div>
        )}
        {state.committedReceipt && (
          <div className="actions archive-actions-row">
            <button
              className="primary"
              disabled={!!state.busy}
              onClick={() => onOpenRestored(state.committedReceipt!)}
            >
              Open restored archive
            </button>
          </div>
        )}
        {state.error && (
          <p className="error archive-error" role="alert">
            {state.error}
          </p>
        )}
        {state.notice && state.notice !== "Review the candidate below. Replacement requires the separate confirmation button." && <p className="archive-notice" role="status">{state.notice}</p>}
      </div>
    </section>
  );
}
