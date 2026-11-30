# Run limits

Every limit below is enforced in code (`supabase/functions/agent/index.ts` and `_shared/`), and, where marked, in the database. Limits a reviewer may change are rows in the `settings` table, read on every run; the others are constants only the builders change.

| Limit | Value | Kind | Where it is enforced |
|---|---|---|---|
| Businesses per sweep | 1-10 (default 5) | Fixed maximum 10; reviewer may lower `max_businesses` | Code (T03) + CHECK on `runs.business_limit` |
| Pages per business | 3, homepage first | Fixed | Code (T06/T07 page counter) |
| Page size | 1 MB of HTML, 15,000 characters of text | Fixed | Code (safe fetch) |
| Redirects per page | 3, each re-checked | Fixed | Code (safe fetch) |
| Time per page | 12 s (robots.txt 8 s) | Fixed | Code |
| Tavily searches per sweep | 1 (`basic`, 10 results) | Fixed | Code (T05) |
| OpenStreetMap fallback | once per sweep, cached 24 h | Switch `allow_osm_fallback` | Code (T18) |
| AI calls per business | at most 2 page choices + 2 extraction + 2 judgment | Fixed | Code (call counter) |
| Sweeps per day (all users) | 20 | Reviewer setting `daily_run_cap` | Code (T03) counts today's `runs` |
| AI spending per day | US$3.00 | Reviewer setting `daily_budget_usd` | Code (T03) adds tokens x published price |
| Requests per hour per visitor address | 12 (test mode included) | Reviewer setting `ip_hourly_limit` | Code (T03) counts hashed addresses in `request_log` |
| Businesses per test-mode request | 2 | Fixed | Code (test mode runs in one request) |
| Review deadline | 3 days | Reviewer setting `review_deadline_days` | Code sets `review_deadline`; the queue flags overdue items |
| Lesson lifetime | 90 days | Reviewer setting `lesson_expiry_days` | `expires_at` + a daily scheduled job (pg_cron) |
| Off switch | `paused` | Reviewer setting | Code answers `paused` before any AI call |

## Prices used for the cost meter

Tokens x the published price per million tokens (October 2026, from the course's Week 11 lecture): **Claude Haiku 5.5** US$0.10 in / US$0.50 out; **Claude Sonnet 5.5** US$2 in / US$10 out. Tavily `basic` search: 1 credit (1,000 free per month).
