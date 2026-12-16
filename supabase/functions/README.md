# Estim8r Edge Functions

## `owner-agent-chat`

Owner-only work mode. A signed-in platform owner message launches a Cursor cloud agent in `agent` mode against `frey2535/estim8r`. The agent inspects the repo, makes the correction, and opens a pull request. The browser never receives the Cursor API key.

Required secrets:

- `CURSOR_API_KEY` — Cursor user or service-account API key
- `ESTIM8R_AGENT_OWNER_EMAILS` — comma-separated owner emails allowed to start work mode

The Edge Function secrets page stores these values. It does not publish function code. A push to `main` that changes `supabase/functions/owner-agent-chat/` runs `.github/workflows/deploy-owner-agent.yml`, which deploys this function with the repository secret `SUPABASE_ACCESS_TOKEN`.

```bash
supabase secrets set CURSOR_API_KEY=... ESTIM8R_AGENT_OWNER_EMAILS=owner@example.com --project-ref gqdxvctvufalunaaopyj
supabase functions deploy owner-agent-chat --project-ref gqdxvctvufalunaaopyj --use-api --yes
```

## `search-supplier-catalog`

Server proxy for live distributor catalog search. The browser never receives supplier API keys.

Required secrets (set only the catalogs you use):

- `MOUSER_API_KEY`
- `DIGIKEY_CLIENT_ID`, `DIGIKEY_CLIENT_SECRET`, optional `DIGIKEY_SANDBOX`
- `NEXAR_CLIENT_ID`, `NEXAR_CLIENT_SECRET`
- `ELEMENT14_API_KEY`, optional `ELEMENT14_STORE_ID` (default `us`)

```bash
supabase functions deploy search-supplier-catalog --project-ref gqdxvctvufalunaaopyj
```

Do not run `supabase db push` of Estim8r migrations against this shared project. The function requires a signed-in `Authorization` header. Empty credentials return no prices; it does not invent them.
