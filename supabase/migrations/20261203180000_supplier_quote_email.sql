create table public.supplier_quote_contacts (
 id uuid primary key default gen_random_uuid(), org_id uuid not null,
 name text not null check(length(name) between 1 and 200),
 email text not null check(length(email) between 3 and 254),
 unique(org_id,email)
);
alter table public.supplier_quote_contacts enable row level security;
create policy supplier_contacts_company on public.supplier_quote_contacts for all to authenticated
using (org_id in (select org_id from public.profiles where id=auth.uid()))
with check (org_id in (select org_id from public.profiles where id=auth.uid()));
grant select,insert,update,delete on public.supplier_quote_contacts to authenticated;
create table public.supplier_quote_emails (
 id uuid primary key, org_id uuid not null, sender_id uuid not null,
 recipient text not null, subject text not null, message text not null,
 filename text not null, pdf text not null, provider_id text unique,
 status text not null default 'pending', created_at timestamptz not null default now()
);
alter table public.supplier_quote_emails enable row level security;
create policy supplier_emails_company on public.supplier_quote_emails for select to authenticated
using (org_id in (select org_id from public.profiles where id=auth.uid()));
revoke all on public.supplier_quote_emails from anon,authenticated;
grant select on public.supplier_quote_emails to authenticated;
grant all on public.supplier_quote_emails to service_role;
create index supplier_quote_emails_org_date on public.supplier_quote_emails(org_id,created_at);
create function public.reserve_supplier_quote(p_id uuid,p_org uuid,p_sender uuid,p_recipient text,p_subject text,p_message text,p_filename text,p_pdf text)
returns public.supplier_quote_emails language plpgsql security invoker set search_path=public as $$
declare r public.supplier_quote_emails;
begin
 perform pg_advisory_xact_lock(hashtextextended(p_org::text,0));
 select * into r from public.supplier_quote_emails where id=p_id;
 if found then
   if r.org_id<>p_org or r.sender_id<>p_sender or r.recipient<>p_recipient or r.subject<>p_subject or r.message<>p_message or r.filename<>p_filename or r.pdf<>p_pdf then raise exception 'Request conflict'; end if;
   return r;
 end if;
 if (select count(*) from public.supplier_quote_emails where org_id=p_org and created_at>now()-interval '1 hour')>=30 then raise exception 'Hourly sending limit reached'; end if;
 insert into public.supplier_quote_emails(id,org_id,sender_id,recipient,subject,message,filename,pdf) values(p_id,p_org,p_sender,p_recipient,p_subject,p_message,p_filename,p_pdf) returning * into r;
 return r;
end $$;
revoke execute on function public.reserve_supplier_quote(uuid,uuid,uuid,text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.reserve_supplier_quote(uuid,uuid,uuid,text,text,text,text,text) to service_role;
