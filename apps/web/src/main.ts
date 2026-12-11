import { browserModelCache } from '@quixi/app/features/providers';
import { withCredentialVault } from './credential-vault.ts';
import { sameArchiveSelection } from "@quixi/core/contracts";
import type { ArchiveSelection } from "@quixi/core/contracts";
import { mountApp, mountStartupFailure } from "@quixi/app";
import { archiveActivationStatus, openActiveStorageClient, readArchiveSelection, reconcilePreviousArchiveOperations, reconcilePreviousArchiveExtraction } from "@quixi/storage/client";
import { createWebHost } from "./host/index.ts";
import { configuredWebProviders } from "./configuration.ts";
import { registerProviderOAuth } from './provider-oauth.ts';
import type { WebDestination } from './host/index.ts';
import { userProviderSetup, withLocalAutoConnect } from './provider-setup.ts';
const root = document.querySelector<HTMLElement>("#app");
if (!root) throw new Error("Missing application root");
if (location.pathname === "/storage-proof") mountApp(root);
else void (async () => {
  const configuration = configuredWebProviders(
    import.meta.env.VITE_QUIXI_RELAY_CONFIG,
  );
  const destinations = [...configuration.destinations];
  let registerDestination = (destination: WebDestination) => { destinations.push(destination); };
  const providerSetup = await userProviderSetup(configuration.connections, destination => registerDestination(destination));
  const {host: vaultedHost, vault, credentialScope} = withCredentialVault(createWebHost({ destinations, oauthConfigurations: registerProviderOAuth(providerSetup.connections, import.meta.env.VITE_QUIXI_OAUTH_CONFIG) }));
  registerDestination = vaultedHost.registerDestination;
  const host = await withLocalAutoConnect(vaultedHost, providerSetup.connections, vault.status().locked);
  let storage: Awaited<ReturnType<typeof openActiveStorageClient>> | undefined;
  let unmount: (() => Promise<void>) | undefined;
  let failureView: (() => void) | undefined;
  let reopening = false;
  const openSelectedArchive = async (expected?: ArchiveSelection) => {
    if (reopening) return;
    reopening = true;
    let next: Awaited<ReturnType<typeof openActiveStorageClient>> | undefined;
    try {
      next = await openActiveStorageClient();
      if (expected && !sameArchiveSelection(next.selection, expected)) throw new Error('The active archive changed again. Review the selected archive before opening it.');
      await unmount?.();
      failureView?.();
      failureView = undefined;
      await storage?.close();
      storage = next;
      const selectedStorage = next;
      unmount = mountApp(root, {
    archiveId: selectedStorage.archiveId,
    archiveSession: { selection: selectedStorage.selection, activationStatus: archiveActivationStatus, reconcilePreviousOperations: ids => reconcilePreviousArchiveOperations(selectedStorage, ids), reconcilePreviousExtractionOperation: pending => reconcilePreviousArchiveExtraction(selectedStorage, pending), onSelectionChange: listener => selectedStorage.onSelectionChange(listener), openSelectedArchive },
    storage: selectedStorage,
    embedding: { modelUrl: '/models/arctic-xs.qxmodel' },
    host,
    startupNotice: configuration.notice,
    temporaryDownloads: {
      list: host.listTemporaryDownloads,
      clear: (id) => host.clearTemporaryDownload(crypto.randomUUID(), id),
    },
    providerSettings: {
      vault, credentialScope, modelCache: browserModelCache(localStorage),
      connections: providerSetup.connections,
      configureConnection: providerSetup.configureConnection,
      addLocalConnection: providerSetup.addLocalConnection,
      removeLocalConnection: providerSetup.removeLocalConnection,
      credentialCapability: {
        available: true,
        permission: "not_required",
        reason: null,
      },
      setRelayAuthorization: host.setRelayAuthorization,
    },
      });
      next = undefined;
    } finally {
      if (next) await next.close();
      reopening = false;
    }
  };
  // A failed open keeps the archive untouched and shows the typed outcome with
  // a retry; a later successful open unmounts that view before the app mounts.
  const attempt = async (): Promise<void> => {
    try {
      await openSelectedArchive();
    } catch (error) {
      // Offer the byte-level rescue export only for the literal selected
      // archive; when even the selection cannot be read there is nothing to name.
      let archiveId: string | null = null;
      try { archiveId = (await readArchiveSelection()).archiveId; } catch { archiveId = null; }
      failureView?.();
      failureView = mountStartupFailure(root, {
        error,
        retry: attempt,
        ...(archiveId ? { rescue: { archiveId, host, temporaryDownloads: {
          list: host.listTemporaryDownloads,
          clear: (id: string) => host.clearTemporaryDownload(crypto.randomUUID(), id),
        } } } : {}),
      });
    }
  };
  await attempt();
})().catch(error => {
  root.textContent = `Could not open Quixi: ${error instanceof Error ? error.message : String(error)}`;
});
