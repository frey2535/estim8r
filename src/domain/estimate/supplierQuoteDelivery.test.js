import fs from "node:fs";
import assert from "node:assert/strict";

const edge = fs.readFileSync("supabase/functions/send-supplier-quote/index.ts", "utf8");
const client = fs.readFileSync("src/components/estimate/EstimateSupplyQuotePreview.jsx", "utf8");

assert.match(edge, /Access-Control-Allow-Origin/);
assert.match(edge, /Access-Control-Allow-Headers[^\n]*x-supabase-client-platform/);
assert.match(edge, /if\(req\.method === "OPTIONS"\)/);
assert.match(edge, /Deno\.env\.get\("RESEND_API_KEY"\)/);
assert.match(edge, /Deno\.env\.get\("SUPPLIER_QUOTE_FROM"\)/);
assert.match(edge, /Deno\.env\.get\("SUPABASE_SERVICE_ROLE_KEY"\)/);
assert.match(edge, /reserve_supplier_quote/);
assert.match(edge, /Idempotency-Key/);
assert.match(edge, /supplier_quote_emails/);
assert.match(edge, /response\.ok/);
assert.match(client, /functions\.invoke\("send-supplier-quote"/);
assert.match(client, /sendAttempt\.current\.id/);
assert.match(client, /FunctionsFetchError/);
assert.match(client, /FunctionsRelayError/);
assert.match(client, /FunctionsHttpError/);
assert.match(client, /Supplier email service returned HTTP/);

console.log("supplier quote delivery contract checks passed");
