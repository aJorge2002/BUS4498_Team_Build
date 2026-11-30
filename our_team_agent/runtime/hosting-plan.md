# Hosting plan

Written in plain words with the BUS 4498 Agent Builder Kit. Our AI assistant turns it into a GitHub Pages website and a Supabase backend, following `runtime/hosting-rules.md`. Where this plan and our task specifications disagree, this plan wins.

## Our project

- GitHub repository: https://github.com/aJorge2002/BUS4498_Team_Build
- Our agent’s folder: `our_team_agent` (our plans are in `our_team_agent/runtime/`)
- Supabase project: https://pwhmxccxzowhyovbceiw.supabase.co (project `bus4498-gambit`, organization BUS4498 Gambit)
- Owner of the repository and the Supabase project: Adrian Jorge
- Teammate: Pedro Calvillo, a collaborator on GitHub and a Developer in the Supabase organization
- We say “I’m working on it” and “pushed” in: our team group chat. One of us works at a time.

## What our agent does

Gambit runs a market sweep for an independent consultant: from one industry, one city and the consultant's own services, it finds up to 10 local businesses with the Tavily search API, reads up to 3 public pages of each official website (choosing each next page from what it found), and proposes a problem hypothesis matched to one of the consultant's services, backed by exact quotes. Code checks the quotes, scores and ranks the prospects; a reviewer approves, edits or rejects each one, and only approved prospects export to Excel.

## Our tasks

Use the tasks in our task specifications: `our_team_agent/agent/workflow-of-tasks.md` and `our_team_agent/agent/task-specs/`. Version 1 runs T01, T03, T05, T06, T07, T08, T10, T11, T12, T14, T15, T18, T20 and T21; T02, T04, T09, T13, T16, T17 and T19 are marked out of scope there.

| # | Task | What it does | Who does it | When it runs |
|---|---|---|---|---|
| 1 | T01 Define Goals and Consultant Services | The New sweep form: industry, city, services, limit | A person | When someone submits something |
| 2 | T03 Validate Required Inputs | Holds a sweep with a reason if a field is missing; checks the off switch and the caps | Code (a fixed rule) | After another task |
| 3 | T05 Discover Candidate Businesses | Tavily search (OpenStreetMap fallback); skips businesses already researched | Code (a fixed rule) | After another task |
| 4 | T06 Choose the Next Research Action | Picks the next page to read (at most 3) or stops | The AI | After another task |
| 5 | T07 Retrieve Permitted Public Resources | Safe fetch of public pages, robots.txt obeyed | Code (a fixed rule) | After another task |
| 6 | T08 Extract Observable Signals and Contacts | Quoted signals (AI); business-level contacts (code) | The AI | After another task |
| 7 | T10/T11 Form Hypothesis and Match to Service | Judgment with the match-problem-to-service Skill | The AI | After another task |
| 8 | T12 Check Support for Key Claims | Quotes must appear word for word; over-claims downgraded | Code (a fixed rule) | After another task |
| 9 | T14/T15 Score and Rank | Five criteria, weights from settings | Code (a fixed rule) | After another task |
| 10 | T18 Handle Retrieval and Tool Exceptions | One labelled fallback, skip a page, or hold | Code (a fixed rule) | After another task |
| 11 | T20 Review and Approve Result | Approve / edit / reject with a reason; lesson after a rejection | A person | After a person decides |
| 12 | T21 Export Approved Results to Excel | Approved rows only, with source links | Code (a fixed rule) | After a person decides |

## Who can see or change what

Visitors who are not signed in see only the sign-in page and the Trust Center (the rules in plain English and today's budget). Signed-in accounts with a role (owner, reviewer, consultant; sign-ups are off) can run sweeps and see runs, prospects, evidence and lessons. Only reviewers and the owner can approve, edit or reject prospects, switch lessons off, change settings (with a reason), pause the agent and read problem reports. The agent's code writes runs, prospects, lessons and the audit log with the server key; the website only reads, through row-level security.

## External tools and applications

| # | Tool or application | What the agent uses it for | What it does with it | Most sensitive data it touches | How it connects |
|---|---|---|---|---|---|
| 1 | Tavily Search API | Find candidate businesses and their official websites (T05) | Reads from it | Public (industry and city only) | An API key (in Supabase Secrets) |
| 2 | OpenStreetMap Nominatim + Overpass | Fallback discovery, once per sweep, cached, when the setting allows (T05/T18) | Reads from it | Public (city and industry) | No key needed (public API, with a descriptive user agent) |
| 3 | Business websites (public pages) | Read up to 3 pages per business, obeying robots.txt (T07) | Reads from it | Public | No key: GET requests from the Edge Function |

## Files people upload

The consultant's services list as a `.txt` or `.md` file (at most 20 KB). It is read in the browser and copied into the form; the file is not uploaded or stored.
