-- Repair environments where the original photo storage migration was not applied.
insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('estim8r-estimate-photos','estim8r-estimate-photos',false,15728640,null)
on conflict (id) do update set public=false,file_size_limit=15728640,allowed_mime_types=null;

drop policy if exists "estim8r company photo read" on storage.objects;
create policy "estim8r company photo read" on storage.objects for select to authenticated
using (bucket_id='estim8r-estimate-photos' and (storage.foldername(name))[1]=(select org_id::text from public.profiles where id=auth.uid()));

drop policy if exists "estim8r company photo upload" on storage.objects;
create policy "estim8r company photo upload" on storage.objects for insert to authenticated
with check (bucket_id='estim8r-estimate-photos' and (storage.foldername(name))[1]=(select org_id::text from public.profiles where id=auth.uid()));

drop policy if exists "estim8r company photo delete" on storage.objects;
create policy "estim8r company photo delete" on storage.objects for delete to authenticated
using (bucket_id='estim8r-estimate-photos' and (storage.foldername(name))[1]=(select org_id::text from public.profiles where id=auth.uid()));
