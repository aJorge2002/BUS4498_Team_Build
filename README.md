# Gambit: a prospecting agent that shows its evidence

**BUS 4498 Team Build, Fall 2026 · Team Gambit (Adrian Jorge, Pedro Calvillo)**

**Live app:** https://ajorge2002.github.io/BUS4498_Team_Build/our_team_agent/ · **How to test it:** [HANDOFF.md](HANDOFF.md)

> **Problem to be solved:** An independent consultant who wants new local clients spends hours per prospect searching the web, reading business websites and guessing who might need their services. Most of that time goes to research that is never written down or checked.

Gambit runs a **market sweep**: the consultant names one industry, one city and the services they sell. The agent finds up to 10 local businesses with the **Tavily** search API (OpenStreetMap as a labelled fallback), reads up to 3 public pages of each official website, choosing each next page from what it already found, and proposes a problem hypothesis matched to one of the consultant's services. Every claim carries an exact quote and its link, checked word for word in code. Code scores and ranks the prospects; a **reviewer approves, edits or rejects** each one, and only approved rows export to Excel. Rejections become **lessons** the agent reads before similar sweeps, and it never researches the same business twice.

## Team Charter

### Team Name

Team Gambit

### Team Members

- Adrian Jorge (owner of the agent, the repository and the Supabase project)
- Pedro Calvillo

### System Name

Gambit

### System Goal

For one independent consultant, turn one industry + one city + their own list of services into a short, ranked list of local businesses that may need those services, with every finding backed by an exact quote from the business's own public website, and with nothing leaving the app until a person approves it. The goal is to cut research from hours per prospect to minutes, without collecting personal data or contacting anyone.

### Who Is Better Off When This Works?

Independent consultants and small agencies who sell services to local businesses (web, booking, marketing, operations). Version 1 is narrowed to one industry and one city per sweep; other service professionals (accountants, brokers, contractors) are possible later users.

## What Gambit deliberately never does

- **Contact a business.** There is no email, form or messaging tool in the code.
- **Collect personal contacts.** Business-level contacts only (role email, main phone, contact page), refused by a database rule otherwise.
- **Approve its own work.** Only a signed-in reviewer can approve, recorded with who and when.
- **Scan LinkedIn, GitHub or personal profiles,** or read pages a site's robots.txt disallows.

## Architecture

```mermaid
flowchart LR
    U["Consultant / reviewer<br/>browser"] -->|"GitHub Pages<br/>index.html, app.js"| W["Gambit website"]
    W -->|"fetch + sign-in token<br/>(publishable key only)"| F["Supabase Edge Function<br/>agent"]
    F --> T["Tavily Search API<br/>(external tool)"]
    F -.->|fallback| O["OpenStreetMap<br/>Nominatim + Overpass"]
    F --> S["Safe fetch<br/>business websites<br/>robots.txt, 3 pages"]
    F --> M["Claude Haiku 5.5 / Sonnet 5.5<br/>(key in Supabase Secrets)"]
    F --> K["Skill: match-problem-to-service<br/>SKILL.md read on every judgment"]
    F <--> D[("Supabase Postgres<br/>runs, run_events, prospects,<br/>lessons, settings, audit_log, reports<br/>row-level security on every table")]
    W -->|"read with RLS"| D
```

## Repository map

| Path | What it is |
|---|---|
| [HANDOFF.md](HANDOFF.md) | How to test the app: link, test login, 5 normal + 3 edge cases |
| [our_team_agent/](our_team_agent/) | The agent: website, Supabase backend, specs, plans, Skill |
| [our_team_agent/agent/](our_team_agent/agent/) | Workflow, task summary and task specifications |
| [our_team_agent/agent/skills/match-problem-to-service/](our_team_agent/agent/skills/match-problem-to-service/) | The agent's Skill, built with the BUS4498 Skill Builder |
| [our_team_agent/runtime/](our_team_agent/runtime/) | Hosting, memory, permission and test plans, and their rules files |
| [our_team_agent/supabase/](our_team_agent/supabase/) | Database migrations and the `agent` Edge Function |
| [our_team_agent/docs/](our_team_agent/docs/) | Scoring rules, run limits, data-collection rules, reviewers |
| [test-data/](test-data/) | Fictional inputs and fictional test websites |

## Run your own copy

1. Fork this repository and turn on GitHub Pages (Settings -> Pages -> `main`, root).
2. Create a Supabase project. In Edge Functions -> Secrets add `ANTHROPIC_API_KEY` and `TAVILY_API_KEY`.
3. Apply `our_team_agent/supabase/migrations/` in order (SQL Editor, or `supabase db push`), then deploy the function: `supabase functions deploy agent --no-verify-jwt`.
4. Put your Project URL and **publishable** key in `our_team_agent/config.js`. Never put a secret key in this repository.
5. Turn off sign-ups (Authentication -> Sign In / Providers), add your reviewers under Authentication -> Users, and list them in the `reviewer_invites` table.

Builds on ideas from Adrian's earlier Gambit prototype; all code for this project was written new for BUS 4498.
