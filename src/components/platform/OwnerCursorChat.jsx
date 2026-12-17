import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { useAuth } from "@/lib/AuthContext";
import { supabase } from "@/api/supabaseClient";
import { CURSOR_CHAT_STORAGE, canUseOwnerCursorChat } from "@/lib/ownerCursorChat";
import { collectOwnerChatEvidence, installOwnerChatEvidence } from "@/lib/ownerChatEvidence";
import SisterCursorAgentPanel, { SisterCursorAgentLauncher } from "@/components/platform/SisterCursorAgentPanel";
import {
  createCursorSession,
  emptyAgentState,
  migrateLegacyChat,
  readAgentState,
  writeAgentState,
} from "@/lib/sisterCursorAgent/sessions";

const STATE_KEY = "estim8r.cursor.agent.state";
const PANEL_KEY = "estim8r.cursor.agent.panel";
const WORK_STORAGE = "estim8r.ownerAgent.work";
const OPEN_KEY = "estim8r.cursor.chatOpen";
const ACTIVE_WORK = new Set(["CREATING", "RUNNING", "WAITING_FOR_BACKGROUND_WORK", "ACTIVE"]);
const MODEL_LABEL = "composer-2.5";

function readJson(storage, key) {
  try {
    const value = JSON.parse(storage.getItem(key) || "null");
    return value && typeof value === "object" ? value : null;
  } catch {
    return null;
  }
}

function loadInitialState() {
  try {
    const stored = readAgentState(sessionStorage, STATE_KEY);
    if (stored?.sessions?.length) return stored;
    const legacy = readJson(sessionStorage, CURSOR_CHAT_STORAGE);
    const work = readJson(sessionStorage, WORK_STORAGE) || {};
    const migrated = migrateLegacyChat(legacy?.messages, work);
    const open = sessionStorage.getItem(OPEN_KEY) === "1";
    if (!migrated) return { ...emptyAgentState(), open };
    return { open, activeId: migrated.id, input: "", attachShot: true, sessions: [migrated] };
  } catch {
    return emptyAgentState();
  }
}

async function captureScreen() {
  const root = document.body;
  const { default: html2canvas } = await import("html2canvas");
  const canvas = await html2canvas(root, {
    backgroundColor: "#ffffff",
    logging: false,
    useCORS: false,
    scale: Math.min(1, 1280 / Math.max(root.clientWidth, 1)),
    onclone: (clonedDocument) => {
      clonedDocument.querySelectorAll("[data-sister-cursor-agent], input, textarea, select, [contenteditable], [data-private], [data-sensitive]").forEach((el) => {
        el.style.setProperty("visibility", "hidden", "important");
      });
    },
  });
  return canvas.toDataURL("image/jpeg", 0.72);
}

function workError(error, detail) {
  const status = error?.context?.status;
  const hint = status === 401 ? "Supabase authentication was rejected."
    : status === 403 ? "Supabase identity is not authorized."
    : status === 404 ? "Function is missing from the configured Supabase project."
    : status === 503 ? "Work mode is missing CURSOR_API_KEY or the owner allow-list on the function."
    : status === 502 ? "The work agent could not be started."
    : "Inspect the Edge Function logs and browser network request.";
  return `Work request failed${status ? ` (HTTP ${status})` : ""}: ${detail || hint}`;
}

export default function OwnerCursorChat() {
  const { user, isAuthenticated } = useAuth();
  const location = useLocation();
  const allowed = isAuthenticated && canUseOwnerCursorChat(user);
  const [state, setState] = useState(loadInitialState);
  const [busy, setBusy] = useState(false);
  const [streamText, setStreamText] = useState("");
  const [configured, setConfigured] = useState(true);
  const [configMessage, setConfigMessage] = useState("");
  const reportedWork = useRef("");
  const stateRef = useRef(state);
  stateRef.current = state;

  const active = state.sessions.find((session) => session.id === state.activeId) || null;

  useEffect(() => { if (allowed) installOwnerChatEvidence(); }, [allowed]);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try { writeAgentState(sessionStorage, STATE_KEY, stateRef.current); } catch { /* private mode */ }
    }, 200);
    return () => window.clearTimeout(timer);
  }, [state]);
  useEffect(() => {
    const onOpen = () => setState((current) => ({ ...current, open: true }));
    window.addEventListener("estim8r-open-owner-cursor-chat", onOpen);
    return () => window.removeEventListener("estim8r-open-owner-cursor-chat", onOpen);
  }, []);

  function patchActive(patch) {
    setState((current) => ({
      ...current,
      sessions: current.sessions.map((session) => (
        session.id === current.activeId ? { ...session, ...patch(session) } : session
      )),
    }));
  }

  async function invoke(body) {
    if (!supabase) throw new Error("Sign-in service is not configured.");
    const { data: sessionData } = await supabase.auth.getSession();
    const token = sessionData?.session?.access_token;
    if (!token) throw new Error("Sign in again to use work mode.");
    const { data, error } = await supabase.functions.invoke("owner-agent-chat", {
      headers: { Authorization: `Bearer ${token}` },
      body,
    });
    if (error) {
      let detail = "";
      try {
        const payload = error.context && typeof error.context.json === "function" ? await error.context.json() : null;
        detail = typeof payload?.error === "string" ? payload.error.slice(0, 240) : "";
      } catch { /* Gateway errors may not return JSON. */ }
      if (error.context?.status === 404 && detail.includes("not the Estim8r agent")) {
        patchActive(() => ({ agentId: "", runId: "", status: "" }));
      }
      if (error.context?.status === 503) {
        setConfigured(false);
        setConfigMessage(detail || "Work mode is not configured.");
      }
      throw new Error(workError(error, detail));
    }
    return data;
  }

  async function refreshStatus() {
    if (!supabase) return;
    const current = stateRef.current.sessions.find((session) => session.id === stateRef.current.activeId);
    try {
      const data = await invoke({
        action: current?.agentId && current?.runId ? "status" : "turn",
        message: current?.agentId ? undefined : "work mode ping",
        agentId: current?.agentId || "",
        runId: current?.runId || "",
      });
      setConfigured(true);
      setConfigMessage("");
      if (current?.agentId && data?.answer && !ACTIVE_WORK.has(data.status)) {
        const key = `${data.runId}:${data.status}:${data.prUrl}:${data.answer}`;
        if (reportedWork.current !== key) {
          reportedWork.current = key;
          patchActive((session) => ({
            agentId: data.agentId || session.agentId,
            runId: data.runId || session.runId,
            status: data.status || "",
            url: data.url || session.url,
            prUrl: data.prUrl || session.prUrl,
            error: "",
            messages: session.messages.some((item) => item.content === data.answer)
              ? session.messages
              : [...session.messages, { id: `msg-${Date.now()}`, role: "assistant", content: data.answer, prUrl: data.prUrl || "" }],
          }));
        }
      }
    } catch (error) {
      if (!String(error.message || "").includes("HTTP 503")) {
        patchActive(() => ({ error: error.message }));
      }
    }
  }

  useEffect(() => {
    if (!state.open || !allowed) return undefined;
    refreshStatus();
    return undefined;
    // Refresh once when the panel opens. Later polls cover an active run.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.open, allowed]);

  useEffect(() => {
    if (!allowed || !ACTIVE_WORK.has(active?.status) || !active?.agentId || !active?.runId) return undefined;
    let cancelled = false;
    const timer = window.setInterval(async () => {
      try {
        const data = await invoke({ action: "status", agentId: active.agentId, runId: active.runId });
        if (cancelled || !data?.answer) return;
        const key = `${active.id}:${data.runId}:${data.status}:${data.prUrl}`;
        patchActive((session) => {
          const finished = !ACTIVE_WORK.has(data.status);
          const already = session.messages.some((item) => item.content === data.answer);
          return {
            agentId: data.agentId || session.agentId,
            runId: data.runId || session.runId,
            status: data.status || "",
            url: data.url || session.url,
            prUrl: data.prUrl || session.prUrl,
            messages: finished && !already && reportedWork.current !== key
              ? [...session.messages, { id: `msg-${Date.now()}`, role: "assistant", content: data.answer, prUrl: data.prUrl || "" }]
              : session.messages,
          };
        });
        if (!ACTIVE_WORK.has(data.status)) {
          reportedWork.current = key;
          setStreamText("");
        }
      } catch { /* The next poll retries a transient status failure. */ }
    }, 8000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [allowed, active?.id, active?.agentId, active?.runId, active?.status]);

  function newSession() {
    const current = stateRef.current;
    const existing = current.sessions.find((session) => session.id === current.activeId);
    if (existing && !existing.messages.length && !existing.agentId) return;
    const created = createCursorSession();
    setState((prev) => ({ ...prev, activeId: created.id, input: "", sessions: [...prev.sessions, created] }));
    setStreamText("");
  }

  async function send() {
    const text = stateRef.current.input.trim();
    if (!text || busy) return;
    let sessionId = stateRef.current.activeId;
    let saved = stateRef.current.sessions.find((session) => session.id === sessionId);
    if (!saved) {
      saved = createCursorSession();
      sessionId = saved.id;
      setState((prev) => ({ ...prev, activeId: saved.id, sessions: [...prev.sessions, saved] }));
    }
    setBusy(true);
    setStreamText("");
    let screenshot = "";
    try {
      if (stateRef.current.attachShot) screenshot = await captureScreen();
      const history = (saved.messages || []).slice(-8).map(({ role, content }) => ({ role, text: content }));
      const userMessage = { id: `msg-${Date.now()}`, role: "user", content: text, screenshot };
      setState((prev) => ({
        ...prev,
        input: "",
        sessions: prev.sessions.map((session) => (
          session.id === sessionId ? { ...session, error: "", messages: [...session.messages, userMessage] } : session
        )),
      }));
      const evidence = collectOwnerChatEvidence(location.pathname);
      const data = await invoke({
        action: "turn",
        message: text,
        history,
        context: {
          ...evidence,
          screenshotAttached: Boolean(screenshot),
          screenshotNote: screenshot ? "Owner attached a viewport screenshot in the chat. Inputs were hidden. The image itself is not in this payload." : "",
        },
        agentId: saved.agentId || "",
        runId: saved.runId || "",
      });
      if (!data?.answer) throw new Error(data?.error || "The work agent did not return a status.");
      setConfigured(true);
      setState((prev) => ({
        ...prev,
        sessions: prev.sessions.map((session) => (
          session.id === sessionId
            ? {
              ...session,
              agentId: data.agentId || "",
              runId: data.runId || "",
              status: data.status || "",
              url: data.url || "",
              prUrl: data.prUrl || "",
              error: "",
              messages: [...session.messages, { id: `msg-${Date.now()}-a`, role: "assistant", content: data.answer, prUrl: data.prUrl || "" }],
            }
            : session
        )),
      }));
      if (!ACTIVE_WORK.has(data.status)) setStreamText("");
    } catch (error) {
      setStreamText("");
      setState((prev) => ({
        ...prev,
        sessions: prev.sessions.map((session) => (
          session.id === sessionId ? { ...session, error: `${error.message} No code change was made.` } : session
        )),
      }));
    } finally {
      setBusy(false);
    }
  }

  if (!allowed) return null;
  if (!state.open) return <SisterCursorAgentLauncher onOpen={() => setState((current) => ({ ...current, open: true }))} />;

  return (
    <SisterCursorAgentPanel
      title="Estim8r Cursor Agent"
      screenLabel={location.pathname}
      modelLabel={MODEL_LABEL}
      configured={configured}
      configMessage={configMessage}
      sessions={state.sessions}
      activeSessionId={state.activeId}
      messages={active?.messages || []}
      streamText={busy ? "Work mode is running. I am inspecting Estim8r and applying the correction." : streamText}
      error={active?.error || ""}
      prUrl={active?.prUrl || ""}
      agentUrl={active?.url || ""}
      attachShot={state.attachShot}
      input={state.input}
      busy={busy}
      emptyHint="Ask for a fix. The agent sees this screen, console and network errors, and the live estimate or takeoff — then opens a GitHub pull request on Estim8r."
      panelStorageKey={PANEL_KEY}
      onOpenChange={(open) => setState((current) => ({ ...current, open }))}
      onRefresh={() => { refreshStatus(); }}
      onNew={newSession}
      onSelectSession={(id) => { setStreamText(""); setState((current) => ({ ...current, activeId: id })); }}
      onAttachShot={(attachShot) => setState((current) => ({ ...current, attachShot }))}
      onInput={(input) => setState((current) => ({ ...current, input }))}
      onSend={send}
    />
  );
}
