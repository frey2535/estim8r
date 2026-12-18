-- PostgreSQL has no min(uuid). Resolve a single invitation org via text ordering.
create or replace function public.estim8r_invitation_org_for_email(p_email text)
returns uuid language sql stable security definer set search_path = public as $$
  select i.org_id
  from public.estim8r_company_invitations i
  where lower(trim(i.email)) = lower(trim(p_email))
  order by i.org_id::text
  limit 1;
$$;
revoke all on function public.estim8r_invitation_org_for_email(text) from public, anon;
grant execute on function public.estim8r_invitation_org_for_email(text) to authenticated;

create or replace function public.estim8r_accept_company_invitation()
returns boolean language plpgsql security definer set search_path = public as $$
declare v_email text; v_confirmed timestamptz; v_org uuid; v_existing uuid; v_matches integer;
begin
 if auth.uid() is null then raise exception 'Sign in first'; end if;
 select lower(u.email),u.email_confirmed_at into v_email,v_confirmed
 from auth.users u where u.id=auth.uid();
 if v_confirmed is null then raise exception 'Verify your email before joining a company'; end if;
 select p.org_id into v_existing from public.profiles p where p.id=auth.uid();
 if v_existing is not null then raise exception 'Account already belongs to an organization'; end if;
 select count(*) into v_matches
 from public.estim8r_company_invitations i where i.email=v_email;
 if v_matches <> 1 then raise exception 'Exactly one company invitation is required'; end if;
 v_org := public.estim8r_invitation_org_for_email(v_email);
 update public.profiles p set org_id=v_org where p.id=auth.uid() and p.org_id is null;
 if not found then raise exception 'Account profile missing or company already assigned'; end if;
 delete from public.estim8r_company_invitations i where i.org_id=v_org and i.email=v_email;
 return true;
end $$;

create or replace function public.estim8r_activate_invited_employee()
returns boolean language plpgsql security definer set search_path = public as $$
declare v_uid uuid:=auth.uid();v_email text;v_confirmed timestamptz;v_org uuid;v_count integer;v_current uuid;
begin
 if v_uid is null then raise exception 'Authentication required'; end if;
 select lower(trim(email)),email_confirmed_at into v_email,v_confirmed from auth.users where id=v_uid;
 if v_confirmed is null then return false; end if;
 select org_id into v_current from public.profiles where id=v_uid;
 if not found or v_current is not null then return false; end if;
 select count(*) into v_count from public.estim8r_company_invitations i
 where lower(trim(i.email))=v_email
 and not exists(select 1 from public.estim8r_company_access_blocks b where b.org_id=i.org_id and b.email=v_email);
 if v_count<>1 then return false; end if;
 v_org := public.estim8r_invitation_org_for_email(v_email);
 update public.profiles set org_id=v_org where id=v_uid and org_id is null;
 if not found then return false; end if;
 delete from public.estim8r_company_invitations where org_id=v_org and lower(trim(email))=v_email;
 return true;
end $$;

notify pgrst, 'reload schema';