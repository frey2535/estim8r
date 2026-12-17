import assert from "node:assert/strict";
import {
  createCursorSession,
  cursorSessionName,
  migrateLegacyChat,
  readAgentState,
  writeAgentState,
} from "./sessions.js";

const named = cursorSessionName(new Date("2026-10-14T20:18:29Z"));
assert.match(named, /^Cursor \d{1,2}\/\d{1,2}\/2026, \d{1,2}:18:29 [AP]M$/);

const memory = new Map();
const storage = {
  getItem: (key) => memory.get(key) ?? null,
  setItem: (key, value) => memory.set(key, value),
};

const session = createCursorSession({
  id: "cursor-1",
  messages: [{ role: "user", content: "fix the spinner", screenshot: "data:image/jpeg;base64,abc" }],
  agentId: "bc-11111111-1111-1111-1111-111111111111",
});
writeAgentState(storage, "agent", {
  open: true,
  activeId: session.id,
  input: "next",
  attachShot: false,
  sessions: [session],
});
const restored = readAgentState(storage, "agent");
assert.equal(restored.open, true);
assert.equal(restored.attachShot, false);
assert.equal(restored.sessions[0].messages[0].content, "fix the spinner");
assert.equal(restored.sessions[0].messages[0].screenshot, "", "screenshots stay on screen and are not stored");

const migrated = migrateLegacyChat(
  [{ role: "user", text: "old thread" }],
  { agentId: "bc-22222222-2222-2222-2222-222222222222", status: "RUNNING" },
);
assert.equal(migrated.messages[0].content, "old thread");
assert.equal(migrated.status, "RUNNING");
assert.equal(migrateLegacyChat([], {}), null);

console.log("sister cursor agent session tests passed");
