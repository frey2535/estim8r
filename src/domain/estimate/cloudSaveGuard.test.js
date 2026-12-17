import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createCloudSaveGuard, equivalentEstimatePayload, isCloudPoolUnavailable, isEstimateRevisionConflict } from "./cloudSaveGuard.js";

assert(isEstimateRevisionConflict({ code: "PT409" }));
assert(isEstimateRevisionConflict({ code: "40001", message: "Estimate changed on another device. Reload before saving." }));
assert(!isEstimateRevisionConflict({ code: "40001", message: "real transaction serialization failure" }));
assert(isCloudPoolUnavailable({ code: "PGRST003", message: "Timed out acquiring connection from connection pool." }));
assert(!isCloudPoolUnavailable({ code: "401" }));
assert(equivalentEstimatePayload({ a: 1, nested: { x: 2, y: 3 } }, { nested: { y: 3, x: 2 }, a: 1 }));
assert(!equivalentEstimatePayload({ lines: [1, 2] }, { lines: [2, 1] }));

let time = 1000;
const gate = createCloudSaveGuard(() => time);
assert(gate.start("a"));
assert(!gate.start("a"), "only one in-flight write per estimate");
gate.finish("a");
gate.conflict("a");
for (let i = 0; i < 100; i++) assert(!gate.start("a"), "no automatic retry after stale revision");
assert(gate.start("b"), "other estimates are not blocked by an isolated conflict");
gate.finish("b");
gate.reconcile("a");
assert(gate.start("a"), "verified remote reconciliation allows the next save");
gate.finish("a");
gate.unavailable();
assert(!gate.start("a") && !gate.start("b"), "back off all writes during pool exhaustion");
time += 30000;
assert(gate.start("b"), "subsequent user save can retry after cooldown");

const migration = readFileSync(new URL("../../../supabase/migrations/20261216221500_estimate_conflict_http_409.sql", import.meta.url), "utf8");
assert(migration.includes("using errcode = ''PT409''"));
assert(migration.includes("EXECUTE replace(v_definition, v_old, v_new)"));
assert(migration.includes("Unexpected estim8r_save_snapshot definition"));
assert(!/drop table|delete from|alter table/i.test(migration));
console.log("Cloud save conflict, single-flight, cooldown, and SQLSTATE migration regressions passed.");
