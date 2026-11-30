-- Gambit, stage 2: the settings the agent reads on every run, the export view, and scheduled jobs.

insert into public.settings (key, label, kind, value, reason) values
  ('paused',               'Off switch: pause the agent',                        'switch', 'false',  'Starts running; any reviewer can pause it.'),
  ('daily_run_cap',        'Sweeps per day (all users)',                         'number', '20',     'Protects the AI and Tavily budgets.'),
  ('daily_budget_usd',     'AI spending per day (US$)',                          'number', '3',      'Hard spending cap; tokens x published price.'),
  ('ip_hourly_limit',      'Requests per hour from one visitor address',          'number', '12',     'Flood protection, test mode included.'),
  ('max_businesses',       'Most businesses one sweep may research (max 10)',     'number', '10',     'Version 1 scope from Milestone 1 feedback.'),
  ('allow_osm_fallback',   'Use OpenStreetMap when Tavily fails',                 'switch', 'true',   'One labelled fallback, cached 24 hours.'),
  ('review_deadline_days', 'Days a reviewer has before an item is overdue',       'number', '3',      'Reviews have deadlines (Milestone 1 feedback item 5).'),
  ('lesson_expiry_days',   'Days before a lesson switches itself off',            'number', '90',     'Old lessons should not pile up.'),
  ('score_weights',        'Score weights (%), must add to 100',                  'json',
     '{"likely_need": 30, "potential_value": 20, "connection_potential": 15, "contact_ease": 15, "consultant_fit": 20}',
     'docs/scoring-rules.md defaults.'),
  ('model_judgment',       'Model for page choice and the hypothesis (T06, T10/T11)', 'text', '"claude-sonnet-5-5"', 'Default until the model comparison is run.'),
  ('model_extraction',     'Model for extracting quoted signals (T08)',           'text',   '"claude-haiku-5-5"', 'Low-cost model for extraction.')
on conflict (key) do nothing;

-- The grader's test account (a reviewer). The owner's own invite is added in the SQL Editor, not here,
-- so no personal email is stored in this public repository.
insert into public.reviewer_invites (email, display_name, role)
values ('reviewer@gambit-demo.test', 'Test reviewer (grader)', 'reviewer')
on conflict (email) do nothing;

-- Export: approved rows only. The website reads this view; it cannot see anything else to export.
create or replace view public.export_rows with (security_invoker = true) as
select p.id, p.rank, p.business_name, p.website, p.found_via, p.city, p.industry,
       p.hypothesis, p.matched_service, p.match_strength, p.why, p.total_score, p.scores,
       p.contact_email, p.contact_phone, p.contact_page, p.claims, p.status,
       r.display_name as reviewed_by_name, p.reviewed_at, p.review_note
from public.prospects p
left join public.reviewers r on r.user_id = p.reviewed_by
where p.status in ('approved', 'exported');
grant select on public.export_rows to authenticated;

-- Daily jobs: lessons expire; old flood-protection rows are cleared.
create extension if not exists pg_cron;

select cron.schedule('gambit-expire-lessons', '15 9 * * *',
  $$update public.lessons set active = false, switched_at = now() where active and expires_at < now()$$);
select cron.schedule('gambit-trim-request-log', '30 9 * * *',
  $$delete from public.request_log where at < now() - interval '30 days'$$);
