import assert from "node:assert/strict";
import { AuthSurface } from "../lib/authSurface.js";
import { isPlatformStaff } from "../lib/platformIdentity.js";

function postLoginPath({ platformOwner, activeSurface, userEmail, fromBuildr = false }) {
  const toAdmin = isPlatformStaff(userEmail) && !fromBuildr
    && (platformOwner || activeSurface === AuthSurface.PLATFORM);
  return toAdmin ? "/admin" : "/";
}

assert.equal(
  postLoginPath({ platformOwner: true, activeSurface: AuthSurface.PLATFORM, userEmail: "marcus.a.frey@gmail.com" }),
  "/admin",
  "platform owner login route may land on admin",
);
assert.equal(
  postLoginPath({ platformOwner: false, activeSurface: AuthSurface.COMPANY, userEmail: "marcus.a.frey@gmail.com" }),
  "/",
  "staff on company login partition must not SPA-navigate to admin",
);
assert.equal(
  postLoginPath({ platformOwner: false, activeSurface: AuthSurface.COMPANY, userEmail: "mfrey@dayoneelectric.com" }),
  "/",
  "company user stays on home",
);

console.log("login redirect checks passed");