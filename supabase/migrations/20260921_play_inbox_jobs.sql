-- Private queue: browser/anon clients cannot read client inquiries or claim work.
create table if not exists public.play_inbox_jobs (
  id uuid primary key default gen_random_uuid(),
  email_id uuid not null unique references public.processed_emails(id),
  subject text not null,
  status text not null default 'queued' check (status in ('queued','processing','ready','needs_review','failed')),
  token text not null unique default replace(gen_random_uuid()::text, '-', ''),
  attempts integer not null default 0,
  lease_id uuid,
  lease_until timestamptz,
  error text,
  result jsonb,
  reply text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.play_inbox_jobs enable row level security;
revoke all on public.play_inbox_jobs from anon, authenticated;
grant all on public.play_inbox_jobs to service_role;
create index if not exists play_inbox_jobs_pending on public.play_inbox_jobs(status, created_at);
create or replace function public.enqueue_play_inbox_jobs(since_at timestamptz)
returns void language sql security definer set search_path = public as $$
  insert into public.play_inbox_jobs(email_id, subject)
  select e.id, e.subject from public.processed_emails e
  where e.folder='INBOX' and (to_jsonb(e)->>'archived_at') is null and e.received_at >= since_at
    and e.subject ilike 'Nauja media plano užklausa%'
    and not exists (select 1 from public.play_inbox_jobs j where j.email_id=e.id)
  order by e.received_at limit 200
  on conflict (email_id) do nothing;
$$;
revoke all on function public.enqueue_play_inbox_jobs(timestamptz) from public, anon, authenticated;
grant execute on function public.enqueue_play_inbox_jobs(timestamptz) to service_role;
create or replace function public.claim_play_inbox_job()
returns setof public.play_inbox_jobs language sql security definer set search_path = public as $$
  update public.play_inbox_jobs set status='processing', attempts=attempts+1,
    lease_id=gen_random_uuid(), lease_until=now()+interval '5 minutes', updated_at=now()
  where id = (
    select id from public.play_inbox_jobs
    where (status='queued' or (status='processing' and lease_until < now())) and attempts < 3
      and email_id in (select id from public.processed_emails where folder='INBOX')
    order by created_at for update skip locked limit 1
  ) returning *;
$$;
revoke all on function public.claim_play_inbox_job() from public, anon, authenticated;
grant execute on function public.claim_play_inbox_job() to service_role;
