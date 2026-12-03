create table public.supplier_price_history (
 id uuid primary key default gen_random_uuid(),
 org_id uuid not null,
 supplier text not null check (length(trim(supplier))>0),
 supplier_agent text,
 agent_email text,
 quote_reference text,
 quote_received_at timestamptz not null,
 quote_date date,
 valid_until date,
 manufacturer text,
 part_number text not null check (length(trim(part_number))>0),
 description text,
 quantity numeric check(quantity>0),
 quoted_unit text not null,
 quoted_price numeric not null check(quoted_price>=0),
 price_basis numeric not null default 1 check(price_basis>0),
 currency text not null default 'USD',
 source_file text,
 source_hash text not null,
 source_row integer not null check(source_row>0),
 created_at timestamptz not null default now(),
 unique(org_id,source_hash,source_row)
);
alter table public.supplier_price_history enable row level security;
create policy "company supplier price history read" on public.supplier_price_history for select to authenticated
using(org_id=(select org_id from public.profiles where id=auth.uid()));
create policy "company supplier price history insert" on public.supplier_price_history for insert to authenticated
with check(org_id=(select org_id from public.profiles where id=auth.uid()));
revoke all on public.supplier_price_history from anon,authenticated;
grant select,insert on public.supplier_price_history to authenticated;
create index supplier_price_history_lookup on public.supplier_price_history(org_id,upper(trim(part_number)),quote_received_at desc);
