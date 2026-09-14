import {
  EXTENSION_IMPORT_CHANNEL,
  EXTENSION_IMPORT_PROTOCOL_VERSION,
  createExtensionBridgeState,
} from "@quixi/core/contracts";
import type {
  AdoptableFile,
  ExtensionBridgeHandle,
  ExtensionStage,
  HostFile,
  PageToExtensionMessage,
} from "@quixi/core/contracts";
import type { WebTransfers } from "./transfers.ts";

/** Product §24, web transport: the shared receiver machine fed from
 * `window.postMessage` on this origin (the extension's injected bridge) with
 * replies posted back to the same window. Staging and digest verification run
 * on the host's disk transfers; the verified stage is adopted as an ordinary
 * selected file. */
export function createExtensionBridge(options: {
  transfers: WebTransfers;
  register: (file: AdoptableFile) => HostFile;
  releaseFile: (fileId: string) => void;
  target?: Pick<Window, "addEventListener" | "removeEventListener" | "postMessage">;
  origin?: () => string;
}): ExtensionBridgeHandle {
  const target = options.target ?? window;
  const origin = options.origin ?? (() => location.origin);
  const stage: ExtensionStage = {
    begin: (requestId, declaration) => options.transfers.begin(requestId, declaration),
    write: (chunk) => options.transfers.write(chunk),
    finish: async (requestId, transferId, expected) => { await options.transfers.finish(requestId, transferId, expected); },
    release: (requestId, transferId) => options.transfers.release(transferId),
    adopt: async (requestId, transferId, file) => {
      const staged = await options.transfers.disk.file(transferId);
      const adoptable: AdoptableFile = {
        name: file.name, mediaType: file.mediaType, byteLength: file.byteLength,
        read: async (start, end) => new Uint8Array(await staged.slice(start, end).arrayBuffer()),
      };
      return options.register(adoptable);
    },
  };
  const machine = createExtensionBridgeState({
    stage,
    post: (message: PageToExtensionMessage) => {
      try { target.postMessage({ ...message, channel: EXTENSION_IMPORT_CHANNEL, version: EXTENSION_IMPORT_PROTOCOL_VERSION }, origin()); } catch { /* the extension side may be gone */ }
    },
    releaseFile: (fileId) => options.releaseFile(fileId),
  });
  const listener = (event: MessageEvent) => {
    // The content script posts from this same window on this origin.
    if (event.origin !== origin() || event.source !== (target as unknown as Window)) return;
    machine.deliver(event.data);
  };
  target.addEventListener("message", listener as EventListener);
  const dispose = machine.dispose;
  return {
    ...machine,
    dispose: async () => {
      target.removeEventListener("message", listener as EventListener);
      await dispose();
    },
  };
}
