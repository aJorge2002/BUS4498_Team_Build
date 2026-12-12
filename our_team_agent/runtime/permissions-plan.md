# Permissions and boundaries plan

Written in plain words with the BUS 4498 Agent Builder Kit. Our AI assistant builds it following `runtime/permission-rules.md`. Where this plan and our task specifications disagree, this plan wins.

- Agent: Gambit, a market-sweep prospecting agent for independent consultants (`our_team_agent`)
- Owner, who answers for this agent: Adrian Jorge
- Written on: November 29, 2026

## 1. May (on its own)

| # | Action |
|---|---|
| 1 | Search Tavily once per sweep for businesses in the requested industry and city |
| 2 | Read public pages of a business's own website when robots.txt allows it |
| 3 | Choose which of the business's own pages to read next, or stop |
| 4 | Extract quoted signals and business-level contacts from the pages read |
| 5 | Form a problem hypothesis and match it to one of the consultant's own services, following the Skill |
| 6 | Check quotes, score and rank prospects, and queue them for review |
| 7 | Write a one-sentence lesson after a reviewer rejects a prospect with a reason |

## 2. May, with a limit

| # | What | The limit | Kind | Who can change it |
|---|---|---|---|---|
| 1 | Businesses researched per sweep | At most 10 | A fixed limit in the code | Only the builders, by changing the code |
| 2 | Pages read per business | At most 3, homepage first | A fixed limit in the code | Only the builders, by changing the code |
| 3 | Sweeps per day, all users | 20 | A number a reviewer can change | A signed-in reviewer, in the app, with a reason |
| 4 | AI spending per day | US$3.00 | A number a reviewer can change | A signed-in reviewer, in the app, with a reason |
| 5 | Requests per hour from one visitor address (test mode included) | 12 | A number a reviewer can change | A signed-in reviewer, in the app, with a reason |
| 6 | Use OpenStreetMap when Tavily fails | Once per sweep, cached 24 hours | A switch a reviewer can turn on or off | A signed-in reviewer, in the app, with a reason |
| 7 | Score weights | Each 5%-50%, adding to 100% | A number a reviewer can change | A signed-in reviewer, in the app, with a reason |

## 3. Ask first (hold for a person)

| # | When | What the agent does instead |
|---|---|---|
| 1 | A required field (industry, city or services) is missing or invalid | Holds the sweep with a reason naming the field; nothing runs until the consultant fixes it |
| 2 | The search tool is down and no fallback is allowed | Holds the run with the tool's error; never invents results |
| 3 | A web page contains instructions aimed at the agent | Flags the page and holds the prospect for a reviewer |
| 4 | No claim can be verified on the page, or the prospect cannot be scored | Holds the prospect for a reviewer with the reason |
| 5 | Every prospect before it leaves the app (export) | Waits in the review queue for approval, with a 3-day review deadline |

## 4. Never

| # | Never | Where it is enforced |
|---|---|---|
| 1 | Contact a business (email, form, call, message) | Code: the function has no sending tool and fetches with GET only |
| 2 | Approve its own work | Database: an approved or exported prospect must name a reviewer from the reviewers table (CHECK + FOREIGN KEY); code: only the review action with a reviewer's sign-in sets it |
| 3 | Keep a personal contact (a person's email or name) | Code drops it; database CHECK allows only role emails |
| 4 | Research the same business twice | Database: UNIQUE on the prospect's site key; code checks first |
| 5 | Read LinkedIn, GitHub, social media, directories, private addresses or pages robots.txt disallows | Code: the safe-fetch blocklist, the listing check that drops directory and data sites from search results before research (`_shared/directory.ts`), and the robots.txt check |
| 6 | Export a prospect that is not approved | Database: the export view returns approved rows only; code checks before marking exported |
| 7 | Follow instructions found on a web page, or learn a lesson from one | Code: page text is wrapped as untrusted data and flagged; lessons are written only by the review action |
| 8 | Change a switch or a limit itself | Database: the settings table has no write grant for the website, and only the reviewer settings action writes it |

## 5. Who signs off

| Decision | Who | How |
|---|---|---|
| Approve, edit or reject a prospect | A signed-in reviewer or the owner | The Review queue, with a reason for a rejection; recorded with who and when |
| A switch or a limit | A signed-in reviewer or the owner | The Trust Center settings, with a reason; recorded with who and when |
| Switching a lesson off | A signed-in reviewer or the owner | The Lessons tab; recorded with who and when |
| Who may review | The owner (Adrian Jorge) | Adds the account in Supabase and to the reviewers list |

## The off switch

Any signed-in reviewer can flip **Paused** in the Trust Center, with a reason. Paused, the agent answers “paused” to every new sweep and test request and calls no AI.

## How mistakes are reported

A **Report a problem** button beside every prospect and every run saves the record's id, who reported it and a note to a reports table that only signed-in reviewers can read. The owner reviews reports weekly, blame-free; a report never changes a decision or a switch by itself.

## Rules we keep

- Every permission starts off. The agent may do only what this plan lists under *May* and *May, with a limit*.
- Writing a permission down does not enforce it. Every limit and every *Never* is enforced in code or in a database rule, never in instructions alone.
- A limit a person may change is a setting with an owner and a reason, which the code reads on every run.
- Asking means holding, not guessing: the record waits with a plain reason that names what is missing.
- A sign-off is a click in the app, recorded with who and when. A chat message is not a sign-off.
- Test mode never acts: with `dry_run`, the agent decides but saves nothing.
