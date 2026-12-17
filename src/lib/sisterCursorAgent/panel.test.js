import assert from "node:assert/strict";
import {
  clampPanelGeometry,
  defaultPanelGeometry,
  PANEL_MIN_TOP,
  PANEL_MIN_W,
} from "./panel.js";

const viewport = { innerWidth: 1200, innerHeight: 800 };

const def = defaultPanelGeometry(viewport);
assert.ok(def.w >= PANEL_MIN_W);
assert.ok(def.x + def.w <= 1200);
assert.ok(def.y + def.h <= 800);

const clamped = clampPanelGeometry({ x: -100, y: 9999, w: 2000, h: 2000 }, viewport);
assert.equal(clamped.x, 12);
assert.ok(clamped.w <= 900);

const topLocked = clampPanelGeometry({ x: 100, y: 0, w: 400, h: 400 }, viewport);
assert.ok(topLocked.y >= PANEL_MIN_TOP);

console.log("sister cursor agent panel tests passed");
