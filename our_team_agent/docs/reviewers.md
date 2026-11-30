# Reviewers and roles

| Role | Who | What they can do |
|---|---|---|
| **Owner** | Adrian Jorge | Everything a reviewer can, plus deciding who may review. Answers for the agent (permission rule 11). |
| **Reviewer** | Pedro Calvillo; the grader's test account (see `HANDOFF.md`) | Run sweeps, approve / edit / reject prospects, switch lessons off, change settings (with a reason), read problem reports, pause the agent. |
| **Consultant** | Any other invited account | Run sweeps and see results; cannot approve, change settings or read reports. |

- Accounts are created by the owner in Supabase (Authentication -> Users -> Add user). **Sign-ups are off**, so nobody can create their own account.
- A signed-in account with no row in the `reviewers` table can do nothing.
- Every approval, rejection, edit, settings change and lesson switch records **who** and **when** (`audit_log`).
- A sign-off is a click in the app. A chat message or an email is never a sign-off.
