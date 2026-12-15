-- Server-only durable review alerts, atomically recorded with the source change.
create table public.admin_review_outbox (
 id uuid primary key default gen_random_uuid(),
 kind text not null check(kind in ('age','identity','photo','album')),
 resource_id uuid not null,
 status text not null default 'PENDING' check(status in ('PENDING','PROCESSING','ACCEPTED','FAILED','CANCELLED')),
 created_at timestamptz not null default now(), due_at timestamptz not null default now(),
 attempts integer not null default 0, first_attempt_at timestamptz,
 lease_id uuid, lease_until timestamptz, provider_id text, payload jsonb, last_error text
);
alter table public.admin_review_outbox enable row level security;
revoke all on public.admin_review_outbox from public,anon,authenticated;
grant select,insert,update,delete on public.admin_review_outbox to service_role;
create unique index admin_review_active on public.admin_review_outbox(kind,resource_id) where status in ('PENDING','PROCESSING');
create index admin_review_due on public.admin_review_outbox(due_at) where status='PENDING';

create function public.intimo_queue_admin_review() returns trigger
language plpgsql security definer set search_path='' as $$
declare k text;
begin
 if tg_table_name='verification_reviews' then
  if new.status not in ('PENDING','REVIEW_REQUIRED') then return new; end if;
  if tg_op='UPDATE' then
   if old.status in ('PENDING','REVIEW_REQUIRED') then return new; end if;
  end if;
  k:=case new.verification_type when 'AGE' then 'age' when 'IDENTITY' then 'identity' else null end;
 elsif tg_table_name='media_objects' then
  if new.moderation_status is distinct from 'PENDING_REVIEW' or new.upload_status is distinct from 'AVAILABLE'
    or new.processing_status is distinct from 'READY' or new.media_type is distinct from 'IMAGE'
    or coalesce(new.category::text,'') in ('AGE_CHECK','MESSAGE','STORY') then return new; end if;
  if tg_op='UPDATE' then
   if old.moderation_status='PENDING_REVIEW' and old.upload_status='AVAILABLE' and old.processing_status='READY' then return new; end if;
  end if;
  k:='photo';
 else
  if new.moderation_status is distinct from 'PENDING_REVIEW' or not exists(select 1 from public.media_album_items where album_id=new.id) then return new; end if;
  if tg_op='UPDATE' then
   if old.moderation_status='PENDING_REVIEW' and old.updated_at is not distinct from new.updated_at then return new; end if;
  end if;
  k:='album';
 end if;
 if k is not null then
  insert into public.admin_review_outbox(kind,resource_id,due_at)
   values(k,new.id,now()+case when k in ('photo','album') then interval '2 minutes' else interval '0' end)
   on conflict(kind,resource_id) where status in ('PENDING','PROCESSING') do nothing;
 end if;
 return new;
end $$;
revoke all on function public.intimo_queue_admin_review() from public,anon,authenticated;
create trigger admin_review_verification after insert or update on public.verification_reviews for each row execute function public.intimo_queue_admin_review();
create trigger admin_review_photo after insert or update on public.media_objects for each row execute function public.intimo_queue_admin_review();
create trigger admin_review_album after insert or update on public.media_albums for each row execute function public.intimo_queue_admin_review();

create function public.intimo_admin_review_pending(k text,r uuid) returns boolean language plpgsql stable security invoker set search_path='' as $$
begin
 if k in ('age','identity') then return exists(select 1 from public.verification_reviews where id=r and status in ('PENDING','REVIEW_REQUIRED')); end if;
 if k='photo' then return exists(select 1 from public.media_objects where id=r and moderation_status='PENDING_REVIEW' and upload_status='AVAILABLE' and processing_status='READY'); end if;
 return exists(select 1 from public.media_albums a where a.id=r and a.moderation_status='PENDING_REVIEW' and exists(select 1 from public.media_album_items i where i.album_id=a.id));
end $$;
revoke all on function public.intimo_admin_review_pending(text,uuid) from public,anon,authenticated;
grant execute on function public.intimo_admin_review_pending(text,uuid) to service_role;

create function public.intimo_claim_admin_reviews() returns setof public.admin_review_outbox language plpgsql security invoker set search_path='' as $$
declare q public.admin_review_outbox;
begin
 for q in select * from public.admin_review_outbox where (status='PENDING' and due_at<=now()) or (status='PROCESSING' and lease_until<now()) order by due_at limit 3 for update skip locked loop
  if not public.intimo_admin_review_pending(q.kind,q.resource_id) then
   update public.admin_review_outbox set status='CANCELLED',payload=null,lease_id=null,lease_until=null where id=q.id;
  elsif q.attempts>=8 or q.first_attempt_at<now()-interval '23 hours' then
   update public.admin_review_outbox set status='FAILED',payload=null,last_error='retry_window_exhausted',lease_id=null,lease_until=null where id=q.id;
  else
   update public.admin_review_outbox set status='PROCESSING',attempts=attempts+1,first_attempt_at=coalesce(first_attempt_at,now()),lease_id=gen_random_uuid(),lease_until=now()+interval '2 minutes' where id=q.id returning * into q;
   return next q;
  end if;
 end loop;
end $$;
revoke all on function public.intimo_claim_admin_reviews() from public,anon,authenticated;
grant execute on function public.intimo_claim_admin_reviews() to service_role;

-- Idempotent initial reconciliation; no automatic replay of accepted or failed jobs.
create function public.intimo_reconcile_admin_reviews() returns integer
language plpgsql security invoker set search_path='' as $$
declare n integer;
begin
 with candidates as (
  select case verification_type when 'AGE' then 'age' else 'identity' end as kind,id from public.verification_reviews where status in ('PENDING','REVIEW_REQUIRED') and verification_type in ('AGE','IDENTITY')
  union all
  select 'photo',id from public.media_objects where moderation_status='PENDING_REVIEW' and upload_status='AVAILABLE' and processing_status='READY' and media_type='IMAGE' and coalesce(category::text,'') not in ('AGE_CHECK','MESSAGE','STORY')
  union all
  select 'album',a.id from public.media_albums a where a.moderation_status='PENDING_REVIEW' and exists(select 1 from public.media_album_items i where i.album_id=a.id)
 )
 insert into public.admin_review_outbox(kind,resource_id)
 select c.kind,c.id from candidates c where not exists(select 1 from public.admin_review_outbox q where q.kind=c.kind and q.resource_id=c.id)
 on conflict(kind,resource_id) where status in ('PENDING','PROCESSING') do nothing;
 get diagnostics n = row_count;
 return n;
end $$;
revoke all on function public.intimo_reconcile_admin_reviews() from public,anon,authenticated;
grant execute on function public.intimo_reconcile_admin_reviews() to service_role;
