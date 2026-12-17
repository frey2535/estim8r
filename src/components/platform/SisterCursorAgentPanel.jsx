import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Bot,
  ExternalLink,
  Loader2,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  X,
} from "lucide-react";
import {
  clampPanelGeometry,
  defaultPanelGeometry,
  readPanelGeometry,
  writePanelGeometry,
} from "@/lib/sisterCursorAgent/panel";

/**
 * Shared floating Cursor agent chrome used by the sister apps.
 * Drag the header to move it. Drag the corner to resize it.
 */
export default function SisterCursorAgentPanel({
  title = "Cursor Agent",
  screenLabel = "/",
  modelLabel = "composer-2.5",
  configured = true,
  configMessage = "",
  sessions = [],
  activeSessionId = "",
  messages = [],
  streamText = "",
  error = "",
  prUrl = "",
  agentUrl = "",
  attachShot = true,
  input = "",
  busy = false,
  emptyHint = "Ask for a fix. The agent sees this screen, then opens a GitHub pull request.",
  onOpenChange,
  onRefresh,
  onNew,
  onSelectSession,
  onAttachShot,
  onInput,
  onSend,
  panelStorageKey = "sister.cursor.agent.panel",
  testId = "owner-cursor-chat",
}) {
  const panelRef = useRef(null);
  const endRef = useRef(null);
  const dragRef = useRef(null);
  const resizeRef = useRef(null);
  const [panelGeom, setPanelGeom] = useState(() => {
    try {
      return readPanelGeometry(localStorage, panelStorageKey) || defaultPanelGeometry();
    } catch {
      return defaultPanelGeometry();
    }
  });

  useEffect(() => {
    const onResize = () => setPanelGeom((prev) => clampPanelGeometry(prev));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    const onMove = (event) => {
      if (dragRef.current) {
        const { startX, startY, originX, originY } = dragRef.current;
        setPanelGeom((prev) => clampPanelGeometry({
          ...prev,
          x: originX + (event.clientX - startX),
          y: originY + (event.clientY - startY),
        }));
        event.preventDefault();
        return;
      }
      if (resizeRef.current) {
        const { startX, startY, originW, originH } = resizeRef.current;
        setPanelGeom((prev) => clampPanelGeometry({
          ...prev,
          w: originW + (event.clientX - startX),
          h: originH + (event.clientY - startY),
        }));
        event.preventDefault();
      }
    };
    const onUp = () => {
      if (!dragRef.current && !resizeRef.current) return;
      dragRef.current = null;
      resizeRef.current = null;
      setPanelGeom((prev) => {
        try { writePanelGeometry(localStorage, panelStorageKey, prev); } catch { /* private mode */ }
        return prev;
      });
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [panelStorageKey]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, streamText]);

  const startDrag = (event) => {
    if (event.button !== 0 || event.target.closest("button, a")) return;
    dragRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      originX: panelGeom.x,
      originY: panelGeom.y,
    };
    panelRef.current?.setPointerCapture?.(event.pointerId);
    event.preventDefault();
  };

  const startResize = (event) => {
    if (event.button !== 0) return;
    resizeRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      originW: panelGeom.w,
      originH: panelGeom.h,
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
    event.preventDefault();
    event.stopPropagation();
  };

  if (!onOpenChange) return null;

  return (
    <div
      ref={panelRef}
      data-testid={testId}
      data-sister-cursor-agent="true"
      className="fixed z-[200] flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
      style={{
        left: panelGeom.x,
        top: panelGeom.y,
        width: panelGeom.w,
        height: panelGeom.h,
        maxWidth: "calc(100vw - 1rem)",
        maxHeight: "calc(100vh - 1rem)",
      }}
    >
      <div
        role="toolbar"
        aria-label={`Move ${title} panel`}
        onPointerDown={startDrag}
        className="flex cursor-grab select-none items-center justify-between gap-2 bg-slate-900 px-4 py-3 text-white touch-none active:cursor-grabbing"
      >
        <div className="flex min-w-0 items-center gap-2">
          <Bot className="h-4 w-4 shrink-0 text-orange-300" />
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold">{title}</p>
            <p className="truncate text-[11px] text-slate-300">Screen: {screenLabel}</p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button type="button" onClick={onRefresh} className="rounded-lg p-1.5 hover:bg-white/10" title="Refresh">
            <RefreshCw className="h-4 w-4" />
          </button>
          <button type="button" onClick={() => onOpenChange(false)} className="rounded-lg p-1.5 hover:bg-white/10" aria-label="Close assistant">
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {configured === false && (
        <div className="flex gap-2 border-b border-amber-100 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{configMessage || "Set CURSOR_API_KEY on the server."}</span>
        </div>
      )}
      {configured !== false && (
        <div className="border-b border-emerald-100 bg-emerald-50 px-3 py-1.5 text-[11px] text-emerald-900">
          Model: {modelLabel} · Cursor Models pool only · not Other Models
        </div>
      )}

      <div className="flex gap-1 overflow-x-auto border-b px-2 py-2">
        <button
          type="button"
          disabled={busy || configured === false}
          onClick={onNew}
          className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-orange-500 px-2 py-1 text-xs text-white disabled:opacity-50"
        >
          <Plus className="h-3 w-3" /> New
        </button>
        {sessions.map((session) => (
          <button
            key={session.id}
            type="button"
            onClick={() => onSelectSession?.(session.id)}
            className={`shrink-0 rounded-lg border px-2 py-1 text-xs ${
              session.id === activeSessionId ? "border-slate-900 bg-slate-900 text-white" : "bg-white text-slate-600"
            }`}
          >
            {session.name || "Session"}
          </button>
        ))}
      </div>

      <div className="flex-1 space-y-3 overflow-y-auto bg-slate-50 px-3 py-3">
        {!messages.length && !streamText && (
          <p className="text-xs text-slate-500">{emptyHint}</p>
        )}
        {messages.map((message) => (
          <div
            key={message.id}
            className={`whitespace-pre-wrap rounded-xl px-3 py-2 text-sm ${
              message.role === "user"
                ? "ml-6 bg-orange-500 text-white"
                : "mr-4 border border-slate-200 bg-white text-slate-800"
            }`}
          >
            {message.content}
            {message.screenshot && (
              <img src={message.screenshot} alt="Screenshot attached to this request" className="mt-2 max-h-28 w-full rounded-lg object-contain" />
            )}
            {message.prUrl && (
              <a href={message.prUrl} target="_blank" rel="noreferrer" className="mt-2 flex items-center gap-1 text-xs text-blue-600 hover:underline">
                <ExternalLink className="h-3 w-3" /> Open PR
              </a>
            )}
          </div>
        ))}
        {streamText && (
          <div className="mr-4 whitespace-pre-wrap rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800">
            {streamText}
            <span className="ml-0.5 inline-block h-3 w-1.5 animate-pulse bg-orange-400 align-middle" />
          </div>
        )}
        <div ref={endRef} />
      </div>

      {error && <p className="border-t border-red-100 bg-red-50 px-3 py-1.5 text-xs text-red-600">{error}</p>}
      {prUrl && (
        <a href={prUrl} target="_blank" rel="noreferrer" className="flex items-center gap-1 border-t border-emerald-100 bg-emerald-50 px-3 py-1.5 text-xs text-emerald-800 hover:underline">
          <ExternalLink className="h-3 w-3" /> Latest PR: {prUrl}
        </a>
      )}
      {agentUrl && (
        <a href={agentUrl} target="_blank" rel="noreferrer" className="flex items-center gap-1 border-t border-slate-100 bg-white px-3 py-1.5 text-xs text-slate-600 hover:underline">
          <ExternalLink className="h-3 w-3" /> Open agent
        </a>
      )}

      <div className="space-y-2 border-t bg-white p-2">
        <label className="flex items-center gap-2 px-1 text-[11px] text-slate-500">
          <input type="checkbox" checked={attachShot} onChange={(event) => onAttachShot?.(event.target.checked)} />
          Attach screenshot of current screen
        </label>
        <div className="flex gap-2">
          <textarea
            data-testid="owner-cursor-chat-input"
            value={input}
            onChange={(event) => onInput?.(event.target.value)}
            rows={2}
            placeholder="Describe the bug or change…"
            className="flex-1 resize-none rounded-xl border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-400"
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                onSend?.();
              }
            }}
          />
          <button
            type="button"
            disabled={busy || !input.trim() || configured === false}
            onClick={() => onSend?.()}
            className="self-end rounded-xl bg-slate-900 px-3 py-2 text-white disabled:opacity-50"
            aria-label="Send"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          </button>
        </div>
      </div>
      <button
        type="button"
        aria-label="Resize agent panel"
        onPointerDown={startResize}
        title="Drag to resize"
        className="absolute bottom-0 right-0 z-10 h-5 w-5 cursor-nwse-resize touch-none rounded-br-2xl border-l border-t border-slate-200 bg-slate-100 hover:bg-slate-200"
      />
    </div>
  );
}

export function SisterCursorAgentLauncher({ onOpen }) {
  return (
    <button
      type="button"
      data-testid="owner-cursor-chat-open"
      onClick={onOpen}
      className="fixed bottom-20 right-4 z-[60] flex items-center gap-2 rounded-full bg-slate-900 px-4 py-3 text-white shadow-lg hover:bg-slate-800"
      title="Cursor agent"
    >
      <Sparkles className="h-4 w-4 text-orange-300" />
      <span className="text-sm font-semibold">Cursor Agent</span>
    </button>
  );
}
