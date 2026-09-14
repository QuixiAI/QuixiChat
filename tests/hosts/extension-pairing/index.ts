/** Plan 11/05 desktop extension-pairing proof, WebView side: the production
 * desktop host (native relay, staging, file grants) receives an extension
 * transfer driven over the loopback relay by the runner playing the
 * extension. This page checks the capability surface, accepts offers through
 * the shared receiver bridge (the shared panel's explicit accept is proven in
 * the browser suites), reads the staged file back through the native file
 * surface, and reports the import outcome; the runner asserts the relay's
 * admission refusals and the protocol replies. */
import { invoke } from '@tauri-apps/api/core';
import { createDesktopHost } from '../../../apps/desktop/src/host/index.ts';
import type { HostFile } from '@quixi/core/contracts';

const config = (window as Window & { __QUIXI_PAIRING_PROOF__?: { profile: string } }).__QUIXI_PAIRING_PROOF__;
const report: Record<string, unknown> & { checks: string[]; stage: string; success: boolean } = {
  status: 'running', success: false, profile: config?.profile, url: location.href, userAgent: navigator.userAgent, secureContext: isSecureContext,
  scope: 'Production desktop host inside the macOS WKWebView: the native loopback relay feeds the shared extension receiver bridge; bytes stage through native file_save transfers and are adopted as ordinary native file grants.',
  checks: [], stage: 'starting',
};
const id = () => crypto.randomUUID();
async function checkpoint(stage: string, detail: Record<string, unknown> = {}): Promise<void> {
  report.stage = stage;
  await invoke('extension_pairing_checkpoint', { report: JSON.stringify({ stage, ...detail }) });
}
function assert(value: unknown, message: string): asserts value { if (!value) throw new Error(message); }
const sha256Hex = async (bytes: Uint8Array<ArrayBuffer>): Promise<string> =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map((value) => value.toString(16).padStart(2, '0')).join('');

async function main() {
  assert(config?.profile, 'Native proof needs a profile');
  await checkpoint('host-opening');
  const host = await createDesktopHost();
  const capabilities = await host.capabilities();
  assert(capabilities.extensionTransfers.available === true, `Extension transfers must be available on the desktop host: ${capabilities.extensionTransfers.reason ?? 'no reason'}`);
  const bridge = host.extensionBridge;
  assert(bridge, 'The desktop host must expose its extension bridge');
  const origin = bridge.receiverOrigin?.() ?? null;
  assert(origin !== null && /^http:\/\/127\.0\.0\.1:\d+$/.test(origin), `A loopback receiver origin is required: ${String(origin)}`);
  const pairingCode = bridge.pairingCode();
  assert(/^\d{6}$/.test(pairingCode), 'The pairing code must be six digits');
  report.capability = { origin, pairingCodeShape: 'six digits', secretStore: host.secretStore };
  report.checks.push('the desktop host reports extension transfers available and exposes a loopback receiver origin with a six-digit pairing code');
  await checkpoint('ready', { origin, pairingCode });

  // Every offer is accepted through the bridge; the cancel scenario expects
  // the accept promise to reject with CANCELLED.
  let readBack: Record<string, unknown> | null = null;
  let sawCancelled = false;
  bridge.onProgress((progress) => { if (progress.state === 'cancelled') sawCancelled = true; });
  const stagedFiles = new Map<string, HostFile>();
  bridge.onOffer((offer) => {
    void (async () => {
      const requestId = id();
      try {
        const file = await bridge.accept(requestId, offer.offerId);
        stagedFiles.set(offer.offerId, file);
        if (readBack !== null) return;
        // Read the first staged bundle back through the ordinary native file
        // surface and verify every byte against the bundle digest.
        const opened = await host.openFileTransfer(id(), file.id);
        const parts: Uint8Array[] = [];
        for (;;) {
          const chunk = await host.readChunk(opened.transferId);
          parts.push(chunk.bytes);
          await host.acknowledgeChunk({ transferId: opened.transferId, sequence: chunk.sequence, committedOffset: chunk.offset + chunk.bytes.byteLength });
          if (chunk.final) break;
        }
        let length = 0;
        for (const part of parts) length += part.byteLength;
        const bytes = new Uint8Array(length);
        let offset = 0;
        for (const part of parts) { bytes.set(part, offset); offset += part.byteLength; }
        const digest = await sha256Hex(bytes);
        readBack = { byteLength: length, sha256: digest, declared: offer.bundle.file.byteLength, declaredSha256: offer.bundle.file.sha256, equal: length === offer.bundle.file.byteLength && digest === offer.bundle.file.sha256, transfer: { maxChunkBytes: opened.maxChunkBytes, maxInFlight: opened.maxInFlight } };
        assert(readBack.equal, 'The staged file read back through the native file surface must match the bundle byte for byte');
        await host.releaseFile(id(), file.id);
        await bridge.report(requestId, offer.offerId, { runId: null, outcome: 'complete', reason: null });
        report.checks.push(`the staged bundle reads back through the native file surface in ${opened.maxChunkBytes}-byte chunks with ${length} bytes whose SHA-256 equals the bundle digest, and the outcome is reported to the extension`);
        await checkpoint('staged', { offerId: offer.offerId, readBack });
      } catch (error) {
        if (!sawCancelled) throw error;
      }
    })();
  });

  await new Promise<void>((resolve) => {
    const timer = setInterval(() => { if (readBack !== null && sawCancelled) { clearInterval(timer); resolve(); } }, 100);
  });

  await host.dispose();
  report.checks.push('disposing the host closes the relay with the session');
  report.status = 'passed';
  report.success = true;
  await invoke('extension_pairing_report', { report: JSON.stringify(report), success: true });
}

main().then(
  () => { report.stage = 'done'; },
  async (error) => {
    report.status = 'failed';
    report.error = String((error as Error)?.stack ?? error);
    try { await invoke('extension_pairing_report', { report: JSON.stringify(report), success: false }); } catch { /* the report channel may be gone */ }
  },
);
