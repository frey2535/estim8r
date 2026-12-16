import assert from "node:assert/strict";
import { createAuthEventScheduler, createAuthRefreshCoordinator, withAuthTimeout } from "./authRefresh.js";

const nextTask = () => new Promise(resolve => setTimeout(resolve, 5));

// Reproduce the lock-sensitive SDK behavior: a Supabase call from inside
// the auth callback (even in a microtask) can block the client indefinitely.
let locked = true;
let calls = 0;
const events = [];
const scheduler = createAuthEventScheduler((event, userId) => {
  assert.equal(locked, false, "must not call SDK while auth notification lock is held");
  calls += 1;
  events.push([event, userId]);
});
scheduler.notify("INITIAL_SESSION", "employee");
scheduler.notify("SIGNED_IN", "employee");
scheduler.notify("TOKEN_REFRESHED", "employee");
assert.equal(calls, 0);
await Promise.resolve();
assert.equal(calls, 0, "defer past the callback's microtasks");
locked = false;
await nextTask();
assert.deepEqual(events, [["TOKEN_REFRESHED", "employee"]], "coalesce repeated notifications");
scheduler.notify("SIGNED_IN", "employee");
scheduler.notify("SIGNED_OUT");
await nextTask();
assert.deepEqual(events.at(-1), ["SIGNED_OUT", undefined], "latest sign-out wins");
scheduler.notify("SIGNED_IN", "employee");
scheduler.dispose();
await nextTask();
assert.equal(calls, 2, "unmount cancels pending event work");

const coordinator = createAuthRefreshCoordinator();
const deferred = () => {
  let resolve;
  const promise = new Promise(r => { resolve = r; });
  return { promise, resolve };
};
const first = deferred();
let committed = "";
let count = 0;
const slow = coordinator.run(async ({ isCurrent }) => {
  count += 1;
  await first.promise;
  if (isCurrent()) committed = "old";
});
await Promise.resolve();
const joined = coordinator.run(async () => { count += 1; }, { silent: true });
assert.equal(joined, slow, "focus/token refresh joins active foreground check");
assert.equal(count, 1);
const signIn = coordinator.run(async ({ isCurrent, silent }) => {
  assert.equal(silent, false);
  if (isCurrent()) committed = "new";
});
await signIn;
first.resolve();
await slow;
assert.equal(committed, "new", "late previous account must not overwrite newer sign-in");

const pending = deferred();
const late = coordinator.run(async ({ isCurrent }) => {
  await pending.promise;
  if (isCurrent()) committed = "restored";
}, { silent: true });
await Promise.resolve();
coordinator.invalidate();
committed = "signed-out";
pending.resolve();
await late;
assert.equal(committed, "signed-out", "logout invalidates in-flight auth checks");

const startup = deferred();
const oldStartup = coordinator.run(async () => startup.promise);
await Promise.resolve();
const grant = coordinator.run(async ({ silent }) => {
  assert.equal(silent, false, "forced grant check preserves foreground loading ownership");
  return "company grant";
}, { silent: true, force: true });
assert.equal(await grant, "company grant");
startup.resolve();
await oldStartup;
assert.equal(await withAuthTimeout(Promise.resolve("ok"), 50, "timeout"), "ok");
await assert.rejects(withAuthTimeout(new Promise(() => {}), 10, "entitlement timed out"), /entitlement timed out/);
console.log("Auth event, concurrency, logout, Buildr grant and timeout regressions passed");
