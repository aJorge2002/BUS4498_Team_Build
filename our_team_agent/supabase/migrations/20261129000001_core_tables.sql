-- Gambit, stage 1: who may use the app, the settings it reads, and what it remembers.
-- Every table: row-level security on, nothing granted by default, then exactly what the website needs.

-- People ---------------------------------------------------------------------------------------
create table public.reviewers (
  user_id      uuid primary key references auth.users(id) on delete restrict,
  display_name text not null check (length(display_name) between 1 and 80),
  role         text not null check (role in ('owner', 'reviewer', 'consultant')),
  created_at   timestamptz not null default now()
);
comment on table public.reviewers is 'One row per person allowed to use Gambit. Sign-ups are off; the owner adds accounts.';

create table public.reviewer_invites (
  email        text primary key check (email = lower(email) and email like '%@%'),
  display_name text not null,
  role         text not null check (role in ('owner', 'reviewer', 'consultant'))
);
comment on table public.reviewer_invites is 'Emails the owner has approved. A matching Supabase account becomes a reviewers row.';

create or replace function public.claim_reviewer_invite() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.reviewers (user_id, display_name, role)
  select new.id, i.display_name, i.role from public.reviewer_invites i where i.email = lower(new.email)
  on conflict (user_id) do nothing;
  return new;
end $$;
create trigger gambit_claim_invite after insert on auth.users
  for each row execute function public.claim_reviewer_invite();

create or replace function public.link_existing_user_to_invite() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.reviewers (user_id, display_name, role)
  select u.id, new.display_name, new.role from auth.users u where lower(u.email) = new.email
  on conflict (user_id) do update set role = excluded.role, display_name = excluded.display_name;
  return new;
end $$;
create trigger gambit_link_invite after insert or update on public.reviewer_invites
  for each row execute function public.link_existing_user_to_invite();

create or replace function public.my_role() returns text
language sql stable security definer set search_path = '' as $$
  select role from public.reviewers where user_id = (select auth.uid())
$$;
create or replace function public.is_member() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.reviewers where user_id = (select auth.uid()))
$$;
create or replace function public.is_reviewer() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.reviewers where user_id = (select auth.uid()) and role in ('owner', 'reviewer'))
$$;

-- Knowledge a person keeps current ------------------------------------------------------------
create table public.settings (
  key        text primary key,
  label      text not null,
  kind       text not null check (kind in ('switch', 'number', 'json', 'text')),
  value      jsonb not null,
  reason     text not null check (length(reason) >= 3),
  changed_by uuid references public.reviewers(user_id),
  changed_at timestamptz not null default now()
);
comment on table public.settings is 'Switches and limits a reviewer may change, with a reason. The agent reads them on every run.';

-- What happened ---------------------------------------------------------------------------------
create table public.runs (
  id             uuid primary key default gen_random_uuid(),
  created_by     uuid not null references public.reviewers(user_id),
  industry       text not null check (length(industry) between 2 and 60),
  city           text not null check (length(city) between 2 and 80),
  services       text[] not null check (cardinality(services) between 1 and 20),
  business_limit int not null check (business_limit between 1 and 10),
  website        text,
  notes          text check (notes is null or length(notes) <= 300),
  status         text not null default 'running'
                 check (status in ('running', 'needs_review', 'held', 'skipped_duplicate', 'no_results', 'error')),
  reasons        text[] not null default '{}',
  found_via      text,
  models         jsonb not null default '{}',
  candidates     jsonb not null default '[]',
  next_index     int not null default 0,
  checked        text[] not null default '{}',
  lessons_used   bigint[] not null default '{}',
  ms             int not null default 0,
  input_tokens   int not null default 0,
  output_tokens  int not null default 0,
  cost_usd       numeric(10, 5) not null default 0,
  started_at     timestamptz not null default now(),
  finished_at    timestamptz
);
comment on table public.runs is 'One row per market sweep. The candidates queue lets the website step through it one business at a time.';

create table public.run_events (
  id      bigint generated always as identity primary key,
  run_id  uuid not null references public.runs(id) on delete restrict,
  at      timestamptz not null default now(),
  step    text not null,
  message text not null,
  data    jsonb
);
create index run_events_run_idx on public.run_events (run_id, id);
comment on table public.run_events is 'The live agent trail: every search, page choice (with its reason), skip, check and lesson used.';

create table public.prospects (
  id              uuid primary key default gen_random_uuid(),
  run_id          uuid not null references public.runs(id) on delete restrict,
  site_key        text not null,
  business_name   text not null,
  website         text not null,
  found_via       text not null check (found_via in ('Tavily', 'OpenStreetMap', 'Consultant')),
  source_url      text,
  industry        text not null,
  city            text not null,
  status          text not null check (status in ('needs_review', 'held', 'approved', 'rejected', 'exported')),
  hold_reason     text,
  review_deadline timestamptz not null,
  hypothesis      text,
  matched_service text,
  match_strength  text check (match_strength in ('strong', 'partial', 'none')),
  why             text,
  caution         text,
  claims          jsonb not null default '[]',
  signals         jsonb not null default '[]',
  pages           jsonb not null default '[]',
  scores          jsonb,
  total_score     numeric(5, 1),
  rank            int,
  contact_email   text,
  contact_phone   text check (contact_phone is null or contact_phone ~ '^[0-9+(). -]{7,25}$'),
  contact_page    text,
  flags           text[] not null default '{}',
  lessons_applied bigint[] not null default '{}',
  checked         text[] not null default '{}',
  skill_name      text not null,
  skill_version   text not null,
  model_used      jsonb not null default '{}',
  reviewed_by     uuid references public.reviewers(user_id),
  reviewed_at     timestamptz,
  review_note     text,
  original        jsonb,
  created_at      timestamptz not null default now(),
  -- Never research the same business twice.
  constraint prospects_site_key_unique unique (site_key),
  -- Business-level contacts only: a role address, never a person's own email.
  constraint business_email_only check (contact_email is null or contact_email ~* '^(info|contact|contactus|hello|hi|office|admin|appointment|appointments|frontdesk|reception|support|sales|booking|bookings|book|service|services|team|mail|inquiries|enquiries|inquiry|enquiry|help|care|patients|clinic|studio|shop|orders|general|welcome|schedule|scheduling)@[^@[:space:]]+[.][^@[:space:]]+$'),
  -- The agent never approves its own work: a decision always names a reviewer and a time.
  constraint decided_by_reviewer check (status not in ('approved', 'rejected', 'exported') or (reviewed_by is not null and reviewed_at is not null)),
  constraint reject_needs_reason check (status <> 'rejected' or length(coalesce(review_note, '')) >= 5),
  constraint held_has_reason check (status <> 'held' or hold_reason is not null)
);
comment on table public.prospects is 'One row per business researched, ever. UNIQUE site_key is the memory that stops a second research.';

create or replace function public.guard_prospect_status() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r text;
begin
  if new.status in ('approved', 'rejected') and new.status is distinct from old.status then
    select role into r from public.reviewers where user_id = new.reviewed_by;
    if r is null or r not in ('owner', 'reviewer') then
      raise exception 'Only a listed reviewer can approve or reject a prospect';
    end if;
  end if;
  if new.status = 'exported' and old.status not in ('approved', 'exported') then
    raise exception 'Only an approved prospect can be exported';
  end if;
  if old.status in ('approved', 'exported') and new.status in ('needs_review', 'held') then
    raise exception 'A decided prospect cannot go back to the queue';
  end if;
  return new;
end $$;
create trigger gambit_guard_prospect before update on public.prospects
  for each row execute function public.guard_prospect_status();

create table public.audit_log (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  actor       uuid references public.reviewers(user_id),
  action      text not null check (action in ('approve', 'edit_approve', 'reject', 'export', 'setting_change', 'lesson_on', 'lesson_off', 'report')),
  prospect_id uuid references public.prospects(id) on delete restrict,
  detail      jsonb not null default '{}',
  -- One click, one record: the website sends a fresh request id with every decision.
  request_id  uuid not null unique
);
comment on table public.audit_log is 'Who decided what, and when. Every approval, rejection, export, settings change and lesson switch.';

-- Lessons it learns -------------------------------------------------------------------------------
create table public.lessons (
  id           bigint generated always as identity primary key,
  lesson       text not null check (length(lesson) between 10 and 300),
  topic        text not null,
  learned_from uuid not null references public.prospects(id) on delete restrict,
  outcome      text not null check (outcome in ('rejected')),
  written_by   text not null check (written_by in ('model', 'reviewer_reason')),
  created_at   timestamptz not null default now(),
  active       boolean not null default true,
  expires_at   timestamptz not null,
  switched_by  uuid references public.reviewers(user_id),
  switched_at  timestamptz,
  used_count   int not null default 0,
  constraint one_lesson_per_outcome unique (learned_from, outcome)
);
comment on table public.lessons is 'Lessons learned from reviewer rejections. They can only add caution. Reviewers can switch any one off.';

-- Mistake reports ------------------------------------------------------------------------------
create table public.reports (
  id          bigint generated always as identity primary key,
  prospect_id uuid references public.prospects(id) on delete restrict,
  run_id      uuid references public.runs(id) on delete restrict,
  reported_by uuid not null references public.reviewers(user_id),
  note        text not null check (length(note) between 3 and 1000),
  created_at  timestamptz not null default now(),
  check (prospect_id is not null or run_id is not null)
);
comment on table public.reports is 'Blame-free problem reports. Only reviewers can read them; a report changes nothing by itself.';

-- Flood protection and caches (operational, not business records) -------------------------------
create table public.request_log (
  id       bigint generated always as identity primary key,
  at       timestamptz not null default now(),
  ip_hash  text not null,
  kind     text not null check (kind in ('dry_run', 'run', 'step', 'refused')),
  cost_usd numeric(10, 5) not null default 0
);
create index request_log_ip_idx on public.request_log (ip_hash, at);
create index request_log_at_idx on public.request_log (at);

create table public.osm_cache (
  cache_key  text primary key,
  body       jsonb not null,
  fetched_at timestamptz not null default now()
);

-- Row-level security and grants --------------------------------------------------------------------
alter table public.reviewers        enable row level security;
alter table public.reviewer_invites enable row level security;
alter table public.settings         enable row level security;
alter table public.runs             enable row level security;
alter table public.run_events       enable row level security;
alter table public.prospects        enable row level security;
alter table public.audit_log        enable row level security;
alter table public.lessons          enable row level security;
alter table public.reports          enable row level security;
alter table public.request_log      enable row level security;
alter table public.osm_cache        enable row level security;

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;

-- The website only reads. Every write goes through the agent Edge Function, which checks sign-in.
grant select on public.reviewers, public.settings, public.runs, public.run_events, public.prospects,
                public.audit_log, public.lessons, public.reports to authenticated;

create policy members_read_reviewers  on public.reviewers  for select to authenticated using ((select public.is_member()));
create policy members_read_settings   on public.settings   for select to authenticated using ((select public.is_member()));
create policy members_read_runs       on public.runs       for select to authenticated using ((select public.is_member()));
create policy members_read_events     on public.run_events for select to authenticated using ((select public.is_member()));
create policy members_read_prospects  on public.prospects  for select to authenticated using ((select public.is_member()));
create policy members_read_audit      on public.audit_log  for select to authenticated using ((select public.is_member()));
create policy members_read_lessons    on public.lessons    for select to authenticated using ((select public.is_member()));
create policy reviewers_read_reports  on public.reports    for select to authenticated using ((select public.is_reviewer()));
-- reviewer_invites, request_log and osm_cache: no policy, so only the server key can touch them.

revoke execute on function public.claim_reviewer_invite() from public, anon, authenticated;
revoke execute on function public.link_existing_user_to_invite() from public, anon, authenticated;
revoke execute on function public.guard_prospect_status() from public, anon, authenticated;
