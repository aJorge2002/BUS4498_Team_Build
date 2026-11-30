# Check Support for Key Claims Task Specification

```yaml
# BASIC INFORMATION
task_id: "T12"
task_name: "Check Support for Key Claims"
task_owner: "Team Gambit (Adrian Jorge, owner; Pedro Calvillo)"

# Agent Inference Configuration
Provider: None (fixed checks in the agent Edge Function; no model is asked to check its own work)
Model: "Not applicable"
Role: Not applicable. Code checks every quote against the page it came from and flags over-claims.
Maximum inference requests per task run: "0"
On inference failure or exhausted limits: Not applicable. If the checks cannot run, the prospect is held for the reviewer.
```

## 1. Task Goal

- **Objective:** Make sure every claim a reviewer will see is backed by a quote that really appears on the cited page, and visibly downgrade claims that say more than their quotes. This is the "evidence or nothing" rule, written new in TypeScript from the ideas of the earlier Gambit prototype. It also does the work of the old T17 (check required fields and links).

## 2. Inbound Inputs

### Input 1

- **Input name:** claims_to_check
- **What it contains:** T08 signals and T10/T11 hypothesis, match reason and supporting quotes, each with a URL.
- **Source:** T11: Match Hypothesis to Service.

### Input 2

- **Input name:** page_texts
- **What it contains:** The text of every page read for this business.
- **Source:** T07: Retrieve Permitted Public Resources.

## 3. Tool Permissions and Boundaries

### Task-Wide Limits

- **Total task timeout:** 5 seconds per business.
- **Maximum tool calls:** 2 (quote check, over-claim check).

### Tool 1

- **Tool name:** verify_quotes_on_page
- **Tool type:** TypeScript function.
- **Supports these permitted subtasks:** verify_quotes
- **Allowed use:** Compare each quote with the text of its URL after normalizing spaces, case and curly quotes.
- **Prohibited use:** Fetching pages again; accepting a quote found on a different page than the one cited.
- **Approval required:** None within the allowed use.
- **Timeout per call:** 2 seconds.
- **Maximum retries per call:** 0.
- **Retry conditions and failure response:** A quote not found is marked `not found` and its claim is removed from the evidence shown as verified.

### Tool 2

- **Tool name:** flag_over_claims
- **Tool type:** TypeScript function.
- **Supports these permitted subtasks:** flag_over_claims, check_required_fields
- **Allowed use:** Compare each statement with its quotes: absolute words (all, every, always, never, only, guaranteed) missing from the quotes, numbers or money not in the quotes, and a negation present on one side only. Check that every claim has a quote and URL, and that the matched service is on the list.
- **Prohibited use:** Raising a claim's support level.
- **Approval required:** None within the allowed use.
- **Timeout per call:** 2 seconds.
- **Maximum retries per call:** 0.
- **Retry conditions and failure response:** If the checks cannot run, hold the prospect with "claims could not be checked".

## 4. How the Agent Should Reason

### Permitted Subtask 1

- **Subtask name:** verify_quotes
- **Subtask description:** Labels each claim `verified on page`, `partly supported` (quote found, statement says more) or `not found`.
- **Subtask boundary:** Only exact quotes count; a summary or paraphrase does not.
- **Retry limits:** 0.

### Permitted Subtask 2

- **Subtask name:** flag_over_claims
- **Subtask description:** Downgrades over-claims and records why ("statement says 'always'; the quote does not").
- **Subtask boundary:** A downgraded match strength drops one level (strong to partial, partial to none).
- **Retry limits:** 0.

### Permitted Subtask 3

- **Subtask name:** check_required_fields
- **Subtask description:** Checks each claim has a quote and a URL from the pages read, and checks for the injection flag from T07.
- **Subtask boundary:** A page that tried to instruct the agent always holds the prospect for a person, whatever the model said.
- **Retry limits:** 0.

- **Decision guidance:** All three subtasks always run. Fixed rules, no judgment.

## 5. When to Stop or Hand Off to a Human

- **Stop successfully when:** At least one hypothesis quote is `verified on page` and no injection flag is set.
- **Hand off early when:** No hypothesis quote is verified, or a page tried to instruct the agent.
- **Hand off to:** The review queue (T20), as held: "no claim could be verified on the page" or "a page contained instructions aimed at the agent".

Stop at the first applicable budget limit or handoff condition. While awaiting review, take no further autonomous action.

## 6. Outbound Deliverable

- **Status:** Completed or escalated to human.
- **Result or recommendation:** Each claim with its badge (verified on page / partly supported / not found) and the adjusted match strength.
- **Evidence summary:** For each badge, the quote, the URL and the reason for any downgrade.
- **Subtasks performed:** verify_quotes, flag_over_claims, check_required_fields.
- **Unresolved issues:** Claims removed as not found.
- **Handoff note:** For a held prospect, which check failed. "Not applicable" otherwise.
- **Next task or recipient:** T14: Score the Opportunity.
