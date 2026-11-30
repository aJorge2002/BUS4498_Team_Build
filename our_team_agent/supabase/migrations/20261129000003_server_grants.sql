-- Gambit, stage 3: the agent function's server key (service_role) needs explicit access, because this
-- project does not grant new tables to the API automatically. The website roles stay read-only.
grant usage on schema public to service_role;
grant select, insert, update on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
grant delete on public.request_log, public.osm_cache to service_role;
grant select on public.export_rows to service_role;
grant execute on function public.my_role(), public.is_member(), public.is_reviewer() to authenticated, service_role;
