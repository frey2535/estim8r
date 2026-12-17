const MAX_SESSIONS = 12;
const MAX_MESSAGES = 80;

export function cursorSessionName(date = new Date()) {
  const stamp = date.toLocaleString("en-US", {
    month: "numeric",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  });
  return `Cursor ${stamp}`;
}

function normalizeMessage(message) {
  const screenshot = typeof message?.screenshot === "string" && message.screenshot.startsWith("data:image/")
    ? message.screenshot
    : "";
  return {
    id: String(message?.id || `msg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`),
    role: message?.role === "user" ? "user" : "assistant",
    content: String(message?.content || message?.text || "").slice(0, 20000),
    prUrl: String(message?.prUrl || message?.pr_url || ""),
    screenshot,
  };
}

export function createCursorSession(partial = {}, now = Date.now()) {
  return {
    id: String(partial.id || `cursor-${now}-${Math.random().toString(36).slice(2, 8)}`),
    name: String(partial.name || cursorSessionName(new Date(now))),
    createdAt: Number(partial.createdAt) || now,
    messages: Array.isArray(partial.messages) ? partial.messages.map(normalizeMessage) : [],
    agentId: String(partial.agentId || ""),
    runId: String(partial.runId || ""),
    status: String(partial.status || ""),
    url: String(partial.url || ""),
    prUrl: String(partial.prUrl || ""),
    error: String(partial.error || ""),
  };
}

export function emptyAgentState() {
  return { open: false, activeId: "", input: "", attachShot: true, sessions: [] };
}

function persistableMessage(message) {
  return { ...normalizeMessage(message), screenshot: "" };
}

export function readAgentState(storage, key) {
  if (!storage || !key) return null;
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.v !== 1 || !Array.isArray(parsed.sessions)) return null;
    const sessions = parsed.sessions.slice(-MAX_SESSIONS).map((session) => createCursorSession(session));
    const activeId = sessions.some((session) => session.id === parsed.activeId) ? parsed.activeId : (sessions[0]?.id || "");
    return {
      open: Boolean(parsed.open),
      activeId,
      input: String(parsed.input || "").slice(0, 12000),
      attachShot: parsed.attachShot !== false,
      sessions,
    };
  } catch {
    return null;
  }
}

export function writeAgentState(storage, key, state) {
  if (!storage || !key) return;
  const sessions = (state?.sessions || []).slice(-MAX_SESSIONS).map((session) => ({
    ...createCursorSession(session),
    messages: (session.messages || []).slice(-MAX_MESSAGES).map(persistableMessage),
  }));
  try {
    storage.setItem(key, JSON.stringify({
      v: 1,
      open: Boolean(state?.open),
      activeId: String(state?.activeId || ""),
      input: String(state?.input || "").slice(0, 12000),
      attachShot: state?.attachShot !== false,
      sessions,
    }));
  } catch {
    /* quota / private mode */
  }
}

/**
 * One previous single-thread chat becomes the first tab.
 * @param {any[]} messages
 * @param {any} work
 */
export function migrateLegacyChat(messages, work) {
  const rows = Array.isArray(messages) ? messages : [];
  const agentId = String(work?.agentId || "");
  if (!rows.length && !agentId) return null;
  return createCursorSession({
    messages: rows.map((item) => ({
      id: item?.id,
      role: item?.role,
      content: item?.text || item?.content,
      prUrl: item?.prUrl,
    })),
    agentId,
    runId: work?.runId,
    status: work?.status,
    url: work?.url,
    prUrl: work?.prUrl,
    createdAt: rows[0]?.createdAt,
  });
}
