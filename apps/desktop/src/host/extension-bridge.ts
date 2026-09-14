import { createExtensionBridgeState } from "@quixi/core/contracts";
import type {
  ByteChunk,
  ChunkAcknowledgement,
  ExtensionBridgeHandle,
  ExtensionStage,
  HostFile,
} from "@quixi/core/contracts";

/** Product §6.1/§24, desktop pairing (ADR 0035 amendment): a Chromium
 * extension cannot script this WKWebView, so the native host answers a
 * bounded loopback relay and this adapter feeds the shared receiver machine
 * from it. Offers still need this session's pairing code and an explicit
 * accept; bytes stage through the native `file_save` transfers and the
 * verified stage is adopted as an ordinary native file grant. */
export async function createDesktopExtensionBridge(options: {
  call: <T>(operation: string, payload?: unknown) => Promise<T>;
  writeNativeChunk: (chunk: ByteChunk) => Promise<ChunkAcknowledgement>;
}): Promise<ExtensionBridgeHandle & { readonly origin: string; receiverOrigin(): string }> {
  const relay = await options.call<{ port: number; origin: string }>("extensionBridgeStart", {});
  const NATIVE_CHUNK = 65_536;
  /** Native writes are bounded to 64 KiB while one protocol chunk may carry
   * 256 KiB; each transfer's native sequence continues across sub-writes. */
  const nativeSequences = new Map<string, number>();
  const stage: ExtensionStage = {
    begin: (requestId, declaration) => options.call<{ transferId: string }>("beginTransfer", { requestId, declaration }),
    write: async chunk => {
      let sequence = nativeSequences.get(chunk.transferId) ?? 0;
      let offset = chunk.offset;
      let committed = 0;
      const total = chunk.bytes.byteLength;
      for (let position = 0; position < total || (total === 0 && position === 0); position += NATIVE_CHUNK) {
        const slice = chunk.bytes.subarray(position, Math.min(total, position + NATIVE_CHUNK));
        const final = chunk.final && position + NATIVE_CHUNK >= total;
        const ack = await options.writeNativeChunk({ transferId: chunk.transferId, sequence, offset, bytes: slice.length > 0 ? slice : new Uint8Array(0), final });
        sequence += 1;
        offset = ack.committedOffset;
        committed = ack.committedOffset;
        if (total === 0) break;
      }
      nativeSequences.set(chunk.transferId, sequence);
      return { transferId: chunk.transferId, sequence: chunk.sequence, committedOffset: committed || offset };
    },
    finish: (requestId, transferId, expected) => options.call("finishTransfer", { requestId, transferId, expected }),
    release: (requestId, transferId) => options.call("releaseTransfer", { requestId, transferId }).then(() => undefined),
    adopt: async (requestId, transferId, file) => {
      const adoptedFile = await options.call<{ fileId: string; byteLength: number }>("adoptStagedTransfer", { requestId, transferId });
      const hostFile: HostFile = { id: adoptedFile.fileId, name: file.name, mediaType: file.mediaType, byteLength: file.byteLength };
      return hostFile;
    },
  };
  const machine = createExtensionBridgeState({
    stage,
    post: message => { void options.call("extensionBridgePut", { message }).catch(() => { /* the relay may be stopped */ }); },
    releaseFile: fileId => { void options.call("releaseFile", { requestId: crypto.randomUUID(), fileId }).catch(() => { /* already released */ }); },
  });
  const decode = (base64: string): ArrayBuffer => {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
    return bytes.buffer;
  };
  let taking = true;
  const takeLoop = async () => {
    while (taking) {
      try {
        const result = await options.call<{ messages: unknown[]; stopped: boolean }>("extensionBridgeTake", { waitMs: 15_000 });
        if (result.stopped) break;
        for (const raw of result.messages) {
          const message = raw as Record<string, unknown> | null;
          if (!message || typeof message.kind !== "string") continue;
          if (message.kind === "chunk" && typeof message.bytesBase64 === "string") {
            const { bytesBase64, ...rest } = message;
            machine.deliver({ ...rest, bytes: decode(bytesBase64) });
          } else {
            machine.deliver(message);
          }
        }
      } catch {
        break; // the host session closed or the relay stopped
      }
    }
    taking = false;
  };
  void takeLoop();
  const dispose = machine.dispose;
  return {
    ...machine,
    origin: relay.origin,
    receiverOrigin: () => relay.origin,
    dispose: async () => {
      taking = false;
      await dispose();
    },
  };
}
