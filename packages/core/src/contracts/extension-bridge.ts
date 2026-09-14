import {
  EXTENSION_IMPORT_CHANNEL,
  EXTENSION_IMPORT_LIMITS,
  EXTENSION_IMPORT_PROTOCOL_VERSION,
  generatePairingCode,
  parseExtensionToPageMessage,
  samePairingCode,
} from "./extension-import.ts";
import type {
  ExtensionOffer,
  ExtensionToPageMessage,
  ExtensionTransferProgress,
  PageToExtensionMessage,
} from "./extension-import.ts";
import type { ExtensionBridge, HostFile } from "./host.ts";
import type { BoundaryErrorCode, ByteChunk, ChunkAcknowledgement } from "./transfer.ts";

// Well-known runtime members the ES2022 library set does not declare; every
// supported runtime (browser WebView, Node test runner) provides them. One
// named boundary, as `generatePairingCode` does for Web Crypto.
const globalScope = globalThis as unknown as {
  setTimeout(handler: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  crypto?: { randomUUID?: () => string };
};
const randomId = (): string => {
  const uuid = globalScope.crypto?.randomUUID;
  if (!uuid) throw new Error("A UUID source is unavailable in this runtime.");
  return uuid();
};

/** Host-side staging seam for one accepted extension offer: bytes are
 * verified against the bundle digest before `adopt` hands the application an
 * ordinary host file. The web host stages on its disk transfers; the desktop
 * host stages through native file staging — the machine below is shared. */
export interface ExtensionStage {
  begin(requestId: string, declaration: { purpose: "file_save"; expectedBytes: number; expectedSha256: string }): Promise<{ transferId: string }>;
  write(chunk: ByteChunk): Promise<ChunkAcknowledgement>;
  finish(requestId: string, transferId: string, expected: { byteLength: number; sha256: string }): Promise<void>;
  /** Idempotent for an already-adopted or absent transfer. */
  release(requestId: string, transferId: string): Promise<void>;
  /** Only called after `finish` verified every byte; returns a readable host file. */
  adopt(requestId: string, transferId: string, file: { name: string; mediaType: string | null; byteLength: number }): Promise<HostFile>;
}

/** A live receiver for one page/session: the host surface plus transport feeding. */
export interface ExtensionBridgeHandle extends ExtensionBridge {
  deliver(message: unknown): void;
  dispose(): Promise<void>;
}

const failure = (code: BoundaryErrorCode, message: string, requestId: string): Error =>
  Object.assign(new Error(message), { code, requestId, operationId: null, retry: code === "UNSUPPORTED" ? "after_user_action" : "never", details: {} });

type Item = {
  offer: ExtensionOffer;
  state: ExtensionTransferProgress["state"];
  transferId: string | null;
  receivedBytes: number;
  nextSequence: number;
  reason: string | null;
  requestId: string | null;
  resolve: ((file: HostFile) => void) | undefined;
  reject: ((error: Error) => void) | undefined;
  idle?: unknown;
  fileId: string | null;
  /** Chunks are applied strictly in arrival order; concurrent handling would misread sequence numbers. */
  queue: Promise<void>;
};
/** Product §24: the receiving side of the extension transfer. Offers need
 * this session's pairing code and an explicit accept; bytes are staged through
 * the host's transfer surface and verified against the bundle digest before
 * the application can read them as an ordinary host file. Transport-agnostic:
 * the web host feeds `deliver` from `window.postMessage` and posts replies
 * back to the same window; the desktop host feeds it from a bounded native
 * loopback server and posts replies through the same pipe. */
export function createExtensionBridgeState(options: {
  stage: ExtensionStage;
  /** Replies to the extension; must never throw for a gone receiver. */
  post: (message: PageToExtensionMessage) => void;
  /** Release an adopted host file after the import outcome was reported. */
  releaseFile: (fileId: string) => void;
}): ExtensionBridgeHandle {
  const code = generatePairingCode();
  const offers = new Map<string, Item>();
  const offerListeners = new Set<(offer: ExtensionOffer) => void>();
  const progressListeners = new Set<(progress: ExtensionTransferProgress) => void>();
  let disposed = false;
  const send = (message: PageToExtensionMessage) => {
    try { options.post(message); } catch { /* the extension side may be gone */ }
  };
  /** Re-tags a kind-specific body with the channel marker; the union cannot be
   * expressed as an Omit over `PageToExtensionMessage`, so the result is
   * asserted once here at this named boundary. */
  const reply = (partial: Record<string, unknown>): PageToExtensionMessage =>
    ({ channel: EXTENSION_IMPORT_CHANNEL, version: EXTENSION_IMPORT_PROTOCOL_VERSION, ...partial }) as PageToExtensionMessage;
  const progress = (item: Item) => {
    const value: ExtensionTransferProgress = { offerId: item.offer.offerId, state: item.state, receivedBytes: item.receivedBytes, totalBytes: item.offer.bundle.file.byteLength, reason: item.reason };
    for (const listener of progressListeners) { try { listener(value); } catch { /* isolate */ } }
  };
  const arm = (item: Item) => {
    globalScope.clearTimeout(item.idle);
    item.idle = globalScope.setTimeout(() => { void fail(item, "The extension stopped sending; the transfer was abandoned.", "failed"); }, EXTENSION_IMPORT_LIMITS.idleTimeoutMs);
  };
  async function releaseStage(item: Item) {
    globalScope.clearTimeout(item.idle);
    const transferId = item.transferId; item.transferId = null;
    if (transferId) { try { await options.stage.release(item.requestId ?? item.offer.offerId, transferId); } catch { /* already released */ } }
  }
  async function fail(item: Item, reason: string, state: "failed" | "cancelled" | "rejected") {
    if (item.state === "staged" || item.state === state) return;
    item.state = state; item.reason = reason;
    await releaseStage(item);
    send(reply({ kind: state === "rejected" ? "rejected" : "failed", offerId: item.offer.offerId, reason }));
    progress(item);
    item.reject?.(failure(state === "cancelled" ? "CANCELLED" : "IO_ERROR", reason, item.requestId ?? item.offer.offerId));
    item.resolve = undefined; item.reject = undefined;
  }
  async function chunk(item: Item, message: Extract<ExtensionToPageMessage, { kind: "chunk" }>) {
    if (item.state !== "receiving" || !item.transferId) return;
    if (message.sequence !== item.nextSequence || message.offset !== item.receivedBytes) {
      // Out-of-order after a resume: tell the sender where we are.
      send(reply({ kind: "ack", offerId: item.offer.offerId, sequence: item.nextSequence - 1, committedOffset: item.receivedBytes }));
      return;
    }
    const total = item.offer.bundle.file.byteLength;
    if (item.receivedBytes + message.bytes.byteLength > total) { await fail(item, "The extension sent more bytes than the bundle declared.", "failed"); return; }
    arm(item);
    try {
      const bytes = new Uint8Array(message.bytes);
      const ack = await options.stage.write({ transferId: item.transferId, sequence: message.sequence, offset: message.offset, bytes, final: message.final });
      item.nextSequence = message.sequence + 1;
      item.receivedBytes = ack.committedOffset;
      send(reply({ kind: "ack", offerId: item.offer.offerId, sequence: message.sequence, committedOffset: item.receivedBytes }));
      progress(item);
      if (message.final) {
        if (item.receivedBytes !== total) { await fail(item, "The extension ended the transfer before every declared byte arrived.", "failed"); return; }
        item.state = "verifying"; progress(item); globalScope.clearTimeout(item.idle);
        const requestId = item.requestId ?? randomId();
        await options.stage.finish(requestId, item.transferId, { byteLength: total, sha256: item.offer.bundle.file.sha256 });
        const registered = await options.stage.adopt(requestId, item.transferId, { name: item.offer.bundle.file.name, mediaType: item.offer.bundle.file.mediaType, byteLength: total });
        item.fileId = registered.id;
        item.state = "staged"; progress(item);
        send(reply({ kind: "staged", offerId: item.offer.offerId }));
        item.resolve?.(registered); item.resolve = undefined; item.reject = undefined;
      }
    } catch (error) {
      await fail(item, error instanceof Error ? error.message : String(error), "failed");
    }
  }
  function deliver(raw: unknown) {
    if (disposed) return;
    const message = parseExtensionToPageMessage(raw);
    if (!message) return;
    const existing = offers.get(message.offerId);
    switch (message.kind) {
      case "offer": {
        if (existing) return;
        if (!samePairingCode(message.pairingCode, code)) { send(reply({ kind: "rejected", offerId: message.offerId, reason: "The pairing code does not match this Quixi page. Read the code shown under Import history and try again." })); return; }
        if (offers.size >= 8) { send(reply({ kind: "rejected", offerId: message.offerId, reason: "Too many pending offers; finish or reject one first." })); return; }
        const item: Item = { offer: { offerId: message.offerId, bundle: message.bundle, receivedAt: Date.now() }, state: "offered", transferId: null, receivedBytes: 0, nextSequence: 0, reason: null, requestId: null, fileId: null, resolve: undefined, reject: undefined, queue: Promise.resolve() };
        offers.set(message.offerId, item);
        for (const listener of offerListeners) { try { listener(item.offer); } catch { /* isolate */ } }
        progress(item);
        return;
      }
      case "resume": {
        if (!existing || !samePairingCode(message.pairingCode, code)) { send(reply({ kind: "rejected", offerId: message.offerId, reason: "This transfer is no longer open on this page; offer it again." })); return; }
        if (existing.state === "receiving") { arm(existing); send(reply({ kind: "accepted", offerId: existing.offer.offerId, maxChunkBytes: EXTENSION_IMPORT_LIMITS.maxChunkBytes, maxInFlight: EXTENSION_IMPORT_LIMITS.maxInFlight, committedOffset: existing.receivedBytes })); }
        else if (existing.state === "staged") send(reply({ kind: "staged", offerId: existing.offer.offerId }));
        else if (existing.state === "offered") progress(existing);
        else send(reply({ kind: "failed", offerId: existing.offer.offerId, reason: existing.reason ?? "The transfer ended." }));
        return;
      }
      case "chunk": if (existing) existing.queue = existing.queue.then(() => chunk(existing, message)).catch(() => {}); return;
      case "cancel": if (existing) void fail(existing, `The extension cancelled: ${message.reason}`, "cancelled"); return;
    }
  }
  const item = (offerId: string, requestId: string) => {
    const found = offers.get(offerId);
    if (!found) throw failure("NOT_FOUND", "That extension offer is no longer pending.", requestId);
    return found;
  };
  return {
    pairingCode: () => code,
    onOffer(fn) { offerListeners.add(fn); return () => { offerListeners.delete(fn); }; },
    onProgress(fn) { progressListeners.add(fn); return () => { progressListeners.delete(fn); }; },
    async accept(requestId, offerId) {
      if (disposed) throw failure("CLOSED", "Host is closed.", requestId);
      const found = item(offerId, requestId);
      if (found.state !== "offered") throw failure("CONFLICT", "This offer was already answered.", requestId);
      found.requestId = requestId;
      const transfer = await options.stage.begin(requestId, { purpose: "file_save", expectedBytes: found.offer.bundle.file.byteLength, expectedSha256: found.offer.bundle.file.sha256 });
      found.transferId = transfer.transferId;
      found.state = "receiving";
      const staged = new Promise<HostFile>((resolve, reject) => { found.resolve = resolve; found.reject = reject; });
      arm(found);
      send(reply({ kind: "accepted", offerId, maxChunkBytes: EXTENSION_IMPORT_LIMITS.maxChunkBytes, maxInFlight: EXTENSION_IMPORT_LIMITS.maxInFlight, committedOffset: 0 }));
      progress(found);
      return staged;
    },
    async reject(requestId, offerId, reason) {
      const found = item(offerId, requestId);
      await fail(found, reason || "Declined on the Quixi page.", "rejected");
      offers.delete(offerId);
    },
    async cancel(requestId, offerId) {
      const found = item(offerId, requestId);
      await fail(found, "Cancelled on the Quixi page.", "cancelled");
      offers.delete(offerId);
    },
    async report(requestId, offerId, outcome) {
      const found = item(offerId, requestId);
      send(reply({ kind: "imported", offerId, runId: outcome.runId, outcome: outcome.outcome, reason: outcome.reason }));
      if (outcome.outcome !== "paused") {
        if (found.fileId) options.releaseFile(found.fileId);
        await releaseStage(found);
        offers.delete(offerId);
      }
    },
    deliver,
    async dispose() {
      disposed = true;
      for (const found of offers.values()) { globalScope.clearTimeout(found.idle); await releaseStage(found); found.reject?.(failure("CLOSED", "Host is closed.", found.requestId ?? found.offer.offerId)); }
      offers.clear(); offerListeners.clear(); progressListeners.clear();
    },
  };
}
