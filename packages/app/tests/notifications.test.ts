import test from "node:test";
import assert from "node:assert/strict";
import { createJobNotifier } from "../src/runtime/notifications.ts";
import type { CapabilityState, HostClient } from "@quixi/core/contracts";

type Permission = "default" | "denied" | "granted";

/** Fake host with a mutable notification permission, visibility and calls. */
function fixture(options: { exists: boolean; permission?: Permission; visibility?: "visible" | "hidden"; notifyError?: Error | null }) {
  let permission: Permission = options.permission ?? "default";
  let permissionRequests = 0;
  const notified: Array<{ title: string; body: string; action: unknown }> = [];
  const host: Pick<HostClient, "capabilities" | "notify" | "requestNotificationPermission"> = {
    async capabilities() {
      return {
        host: "web",
        secretPersistence: "session",
        notifications: options.exists
          ? ({ available: permission === "granted", permission: permission === "default" ? "prompt" : permission, reason: permission === "granted" ? null : "Enable notifications through an explicit permission action." } satisfies CapabilityState)
          : ({ available: false, permission: "not_required", reason: "This browser does not expose system notifications." } satisfies CapabilityState),
      } as Awaited<ReturnType<HostClient["capabilities"]>>;
    },
    async notify(requestId, notification) {
      void requestId;
      if (options.notifyError) throw options.notifyError;
      notified.push({ title: notification.title, body: notification.body, action: notification.action });
    },
    async requestNotificationPermission() {
      permissionRequests += 1;
      return permission;
    },
  };
  const document = { visibilityState: options.visibility ?? "hidden" };
  const scope = { document } as unknown as typeof globalThis;
  const originalDocument = globalThis.document;
  Object.defineProperty(globalThis, "document", { value: scope.document, configurable: true });
  return {
    host,
    notified,
    get permissionRequests() { return permissionRequests; },
    setPermission(value: Permission) { permission = value; },
    restore() { Object.defineProperty(globalThis, "document", { value: originalDocument, configurable: true }); },
  };
}

test("refresh reads the host capability; opt-in without a permission gate arms directly", async () => {
  const f = fixture({ exists: true, permission: "granted" });
  try {
    const notifier = createJobNotifier(f.host);
    await notifier.refresh();
    assert.equal(notifier.read().capability?.available, true);
    assert.equal(notifier.read().optedIn, false);
    await notifier.optIn();
    assert.equal(f.permissionRequests, 0, "an already-granted host must not re-request");
    assert.equal(notifier.read().optedIn, true);
  } finally { f.restore(); }
});

test("opt-in on a prompting host requests permission once and arms only on grant", async () => {
  const f = fixture({ exists: true, permission: "default" });
  try {
    const notifier = createJobNotifier(f.host);
    await notifier.refresh();
    await notifier.optIn();
    assert.equal(f.permissionRequests, 1);
    assert.equal(notifier.read().optedIn, false, "default permission must not arm");
    assert.match(notifier.read().error ?? "", /explicit permission action/);
    f.setPermission("granted");
    await notifier.optIn();
    // A second click re-requests (the first was dismissed); with permission
    // now granted the request resolves without a prompt and arms.
    assert.equal(f.permissionRequests, 2);
    assert.equal(notifier.read().optedIn, true);
    assert.equal(notifier.read().error, null);
  } finally { f.restore(); }
});

test("completion notifies once, only while hidden, only when armed and available", async () => {
  const f = fixture({ exists: true, permission: "granted", visibility: "hidden" });
  try {
    const notifier = createJobNotifier(f.host);
    await notifier.refresh();
    await notifier.completed("Export ready", "body");
    assert.equal(f.notified.length, 0, "not opted in");
    await notifier.optIn();
    await notifier.completed("Export ready", "The export finished.");
    assert.deepEqual(f.notified, [{ title: "Export ready", body: "The export finished.", action: null }]);
    await notifier.completed("Export ready", "second");
    assert.equal(f.notified.length, 2, "one notification per completion");
  } finally { f.restore(); }
});

test("a visible page never notifies", async () => {
  const f = fixture({ exists: true, permission: "granted", visibility: "visible" });
  try {
    const notifier = createJobNotifier(f.host);
    await notifier.refresh();
    await notifier.optIn();
    await notifier.completed("Export ready", "body");
    assert.equal(f.notified.length, 0);
  } finally { f.restore(); }
});

test("a host without notifications never arms and reports the host reason", async () => {
  const f = fixture({ exists: false });
  try {
    const notifier = createJobNotifier(f.host);
    await notifier.refresh();
    await notifier.optIn();
    assert.equal(notifier.read().optedIn, false);
    assert.equal(f.permissionRequests, 0);
    assert.match(notifier.read().error ?? "", /does not expose system notifications/);
  } finally { f.restore(); }
});

test("a failing notify surfaces its error and never throws into the job", async () => {
  const f = fixture({ exists: true, permission: "granted", visibility: "hidden", notifyError: Object.assign(new Error("permission was revoked"), { code: "UNSUPPORTED" }) });
  try {
    const notifier = createJobNotifier(f.host);
    await notifier.refresh();
    await notifier.optIn();
    await notifier.completed("Export ready", "body");
    assert.equal(f.notified.length, 0);
    assert.match(notifier.read().error ?? "", /revoked/);
  } finally { f.restore(); }
});
