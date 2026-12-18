import assert from "node:assert/strict";
import { isSkippableCompanyActivationError } from "./companyActivation.js";

assert.equal(isSkippableCompanyActivationError({ code: "PGRST202" }), true);
assert.equal(isSkippableCompanyActivationError({ status: 404 }), true);
assert.equal(isSkippableCompanyActivationError({ code: "42883", message: "function min(uuid) does not exist" }), true);
assert.equal(isSkippableCompanyActivationError({ message: "permission denied" }), false);

console.log("company activation checks passed");