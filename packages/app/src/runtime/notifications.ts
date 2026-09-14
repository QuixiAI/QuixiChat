import type { CapabilityState, HostClient } from "@quixi/core/contracts";

/** Product §6.1/§8 (plan 05): the notification state one long-job panel
 * shows. The user opts in per job — the click is the permission gesture the
 * web host requires — and a completion posts exactly one notification, only
 * while the page is hidden, so a user watching the panel is never
 * interrupted. Notification action routing is deliberately not wired (both
 * hosts refuse a non-null action). */
export interface JobNotificationState {
  capability: CapabilityState | null;
  optedIn: boolean;
  busy: boolean;
  error: string | null;
}

export const initialJobNotificationState: JobNotificationState = { capability: null, optedIn: false, busy: false, error: null };

export interface JobNotifier {
  read(): JobNotificationState;
  refresh(): Promise<void>;
  optIn(): Promise<void>;
  completed(title: string, body: string): Promise<void>;
}

export function createJobNotifier(host: Pick<HostClient, "capabilities" | "notify" | "requestNotificationPermission">): JobNotifier {
  let state = initialJobNotificationState;
  const patch = (change: Partial<JobNotificationState>) => { state = { ...state, ...change }; };
  const readCapability = async () => {
    const capabilities = await host.capabilities();
    patch({ capability: capabilities.notifications });
  };
  return {
    read: (): JobNotificationState => state,
    async refresh() {
      try { await readCapability(); } catch { /* the capability read failed; the panel shows the null state */ }
    },
    /** Idempotent: an already-granted host opts in without a request. */
    async optIn() {
      if (state.optedIn) return;
      patch({ busy: true, error: null });
      try {
        if (!state.capability) await readCapability();
        const capability = state.capability;
        if (!capability?.available && capability?.permission === "prompt") await host.requestNotificationPermission();
        await readCapability();
        if (state.capability?.available) patch({ optedIn: true });
        else patch({ error: state.capability?.reason ?? "Notifications are unavailable on this host." });
      } catch (error) {
        patch({ error: error instanceof Error ? error.message : String(error) });
      } finally {
        patch({ busy: false });
      }
    },
    /** One completion notification while hidden; never throws into the job. */
    async completed(title: string, body: string) {
      if (!state.optedIn || !state.capability?.available) return;
      if (typeof document === "undefined" || document.visibilityState !== "hidden") return;
      try {
        await host.notify(crypto.randomUUID(), { title, body, action: null });
      } catch (error) {
        patch({ error: error instanceof Error ? error.message : String(error) });
      }
    },
  };
}
