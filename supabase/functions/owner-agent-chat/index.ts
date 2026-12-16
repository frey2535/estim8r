import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  ACTIVE_STATUSES,
  agentOwnsEstim8r,
  answerFromView,
  buildWorkPrompt,
  createAgentBody,
  cursorErrorMessage,
  followUpBody,
  isAgentId,
  isRunId,
  isWorkModeLivenessMessage,
  publicAgentView,
  resolveWorkRepo,
  runFromCursorBody,
  steerBody,
  workModeLivenessAnswer,
} from "./workMode.js";

const headers = {
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Origin": Deno.env.get("ESTIM8R_APP_ORIGIN") || "https://estim8r.currentflowconsulting.org",
  "Content-Type": "application/json",
};
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers });

type WorkPayload = {
  action?: unknown;
  message?: unknown;
  context?: unknown;
  history?: unknown;
  agentId?: unknown;
  runId?: unknown;
};

async function cursorJson(apiKey: string, path: string, init: RequestInit = {}) {
  const response = await fetch(`https://api.cursor.com${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      Accept: "application/json",
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...(init.headers || {}),
    },
  });
  const body = await response.json().catch(() => null);
  return { response, body };
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (request.method !== "POST") return json(405, { error: "Method not allowed" });
  const jwt = request.headers.get("authorization")?.match(/^Bearer (.+)$/i)?.[1];
  if (!jwt) return json(401, { error: "Sign in required" });
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const apiKey = Deno.env.get("CURSOR_API_KEY");
  const allowed = (Deno.env.get("ESTIM8R_AGENT_OWNER_EMAILS") || "")
    .split(",").map((item) => item.trim().toLowerCase()).filter(Boolean);
  if (!supabaseUrl || !anonKey || !allowed.length) return json(503, { error: "AI agent is not configured" });
  if (!apiKey) return json(503, { error: "Work mode is not configured. Set CURSOR_API_KEY on the owner-agent-chat function." });
  const auth = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: `Bearer ${jwt}` } } });
  const { data, error } = await auth.auth.getUser(jwt);
  if (error || !data.user?.email || !allowed.includes(data.user.email.toLowerCase())) {
    return json(403, { error: "Owner access required" });
  }

  let payload: WorkPayload;
  try { payload = await request.json(); } catch { return json(400, { error: "Invalid JSON" }); }
  const repo = resolveWorkRepo(Deno.env.get("ESTIM8R_AGENT_REPO"));
  const action = payload.action === "status" ? "status" : "turn";
  const agentId = isAgentId(payload.agentId) ? String(payload.agentId) : "";
  const runId = isRunId(payload.runId) ? String(payload.runId) : "";

  try {
    if (action === "status") {
      if (!agentId || !runId) return json(400, { error: "Work agent id is required" });
      return await statusResponse(apiKey, repo, agentId, runId);
    }

    const question = typeof payload.message === "string" ? payload.message.trim().slice(0, 4000) : "";
    if (!question) return json(400, { error: "Message required" });

    if (isWorkModeLivenessMessage(question)) {
      if (agentId && runId) {
        return await statusResponse(apiKey, repo, agentId, runId);
      }
      const answer = workModeLivenessAnswer({ configured: Boolean(apiKey) });
      return json(200, { mode: "work", agentId: "", runId: "", status: "READY", url: "", result: "", prUrl: "", answer });
    }

    const history = Array.isArray(payload.history) ? payload.history.slice(-8)
      .filter((item) => item && (item.role === "user" || item.role === "assistant") && typeof item.text === "string")
      .map((item) => ({ role: item.role, content: item.text.slice(0, 2000) })) : [];
    const prompt = buildWorkPrompt({ message: question, context: payload.context, history });

    if (agentId) {
      const current = await readAgent(apiKey, repo, agentId, runId);
      if (current instanceof Response) return current;
      const busy = ACTIVE_STATUSES.has(String(current.run?.status || ""));
      const sent = await cursorJson(
        apiKey,
        `/v1/agents/${agentId}/runs`,
        { method: "POST", body: JSON.stringify(busy ? steerBody(prompt) : followUpBody(prompt)) },
      );
      if (sent.response.status === 409) {
        const view = publicAgentView(current);
        return json(200, { ...view, answer: answerFromView({ ...view, result: "" }) });
      }
      if (!sent.response.ok && sent.response.status !== 202) {
        return json(502, { error: cursorErrorMessage(sent.response.status, sent.body) });
      }
      const view = publicAgentView({
        agent: sent.body?.agent || current.agent,
        run: runFromCursorBody(sent.body, busy ? current.run : { ...current.run, status: "CREATING", result: "" }),
      });
      return json(200, { ...view, answer: answerFromView({ ...view, result: "" }) });
    }

    const created = await cursorJson(apiKey, "/v1/agents", {
      method: "POST",
      body: JSON.stringify(createAgentBody({
        prompt,
        repo,
        name: `Estim8r: ${question.replace(/\s+/g, " ").slice(0, 70)}`,
      })),
    });
    if (!created.response.ok) return json(502, { error: cursorErrorMessage(created.response.status, created.body) });
    const createdAgent = created.body?.agent;
    if (Array.isArray(createdAgent?.repos) && !agentOwnsEstim8r(createdAgent, repo)) {
      return json(502, { error: "Work agent was not bound to Estim8r." });
    }
    const view = publicAgentView({ agent: createdAgent, run: created.body?.run });
    return json(200, { ...view, answer: answerFromView(view) });
  } catch {
    return json(504, { error: "Work agent request timed out or could not connect" });
  }
});

async function readAgent(apiKey: string, repo: string, agentId: string, runId: string) {
  const agentResult = await cursorJson(apiKey, `/v1/agents/${agentId}`);
  if (!agentResult.response.ok) return json(502, { error: cursorErrorMessage(agentResult.response.status, agentResult.body) });
  if (!agentOwnsEstim8r(agentResult.body, repo)) return json(404, { error: "That work agent is not the Estim8r agent." });
  const resolvedRunId = runId || (isRunId(agentResult.body?.latestRunId) ? String(agentResult.body.latestRunId) : "");
  if (!resolvedRunId) return { agent: agentResult.body, run: null };
  const runResult = await cursorJson(apiKey, `/v1/agents/${agentId}/runs/${resolvedRunId}`);
  if (!runResult.response.ok) return json(502, { error: cursorErrorMessage(runResult.response.status, runResult.body) });
  return { agent: agentResult.body, run: runResult.body };
}

async function statusResponse(apiKey: string, repo: string, agentId: string, runId: string) {
  const current = await readAgent(apiKey, repo, agentId, runId);
  if (current instanceof Response) return current;
  const view = publicAgentView(current);
  return json(200, { ...view, answer: answerFromView(view) });
}
