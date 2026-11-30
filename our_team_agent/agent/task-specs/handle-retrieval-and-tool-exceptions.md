# Handle Retrieval and Tool Exceptions Task Specification

```yaml
# BASIC INFORMATION
task_id: "T18"
task_name: "Handle Retrieval and Tool Exceptions"
task_owner: "Team Gambit (Adrian Jorge, owner; Pedro Calvillo)"

# Agent Inference Configuration
Provider: None (fixed rules in the agent Edge Function)
Model: "Not applicable"
Role: Not applicable. Code decides between one labelled fallback, skipping a page, or holding with a reason. It never invents a result.
Maximum inference requests per task run: "0"
On inference failure or exhausted limits: Not applicable.
```

## 1. Task Goal

- **Objective:** When a tool or a page fails, keep the run honest: use the one allowed fallback if there is one, skip a failed page while budget remains, and otherwise hold with a plain reason. "Tool down" must never turn into a made-up result.

## 2. Inbound Inputs

### Input 1

- **Input name:** failure_report
- **What it contains:** Which task failed (T05 discovery or T07 page), the tool, the error or refusal reason, and what has already been tried this run.
- **Source:** T05: Discover Candidate Businesses; T07: Retrieve Permitted Public Resources.

### Input 2

- **Input name:** fallback_settings
- **What it contains:** The `allow_osm_fallback` setting and the page budget left for the business.
- **Source:** The Gambit database; the run state.

## 3. Tool Permissions and Boundaries

### Task-Wide Limits

- **Total task timeout:** 2 seconds per decision (the fallback's own time counts in T05).
- **Maximum tool calls:** 1 decision per failure; at most 1 discovery fallback per run.

### Tool 1

- **Tool name:** decide_exception_route
- **Tool type:** TypeScript rules.
- **Supports these permitted subtasks:** use_labelled_fallback, skip_failed_page, hold_with_reason
- **Allowed use:** Choose one route and log it in the run trail with the reason.
- **Prohibited use:** Retrying a failed site; trying a second fallback; filling in results; marking a run complete when it is held.
- **Approval required:** None within the allowed use.
- **Timeout per call:** 1 second.
- **Maximum retries per call:** 0.
- **Retry conditions and failure response:** If the decision itself fails, hold the run with "an internal error stopped the run; nothing was guessed".

## 4. How the Agent Should Reason

### Permitted Subtask 1

- **Subtask name:** use_labelled_fallback
- **Subtask description:** Discovery failed (Tavily error, timeout or missing key) and `allow_osm_fallback` is on and not yet used: return to T05 with OpenStreetMap; every result is labelled "found via OpenStreetMap".
- **Subtask boundary:** Once per run.
- **Retry limits:** 0.

### Permitted Subtask 2

- **Subtask name:** skip_failed_page
- **Subtask description:** A page was refused or failed and the business has page budget left: return to T06 without that page (it counts against the budget).
- **Subtask boundary:** A failed homepage with no other page known holds the prospect ("no public page could be read").
- **Retry limits:** 0.

### Permitted Subtask 3

- **Subtask name:** hold_with_reason
- **Subtask description:** No fallback is left: the run ends **held** (C4) with a plain reason, for example "Search tool unavailable (Tavily timed out) and the map fallback is switched off. Nothing was researched."
- **Subtask boundary:** The consultant sees the reason on the Run page; nothing is saved as a prospect.
- **Retry limits:** 0.

- **Decision guidance:** Fixed order: fallback if allowed and unused; else skip the page if budget remains; else hold.

## 5. When to Stop or Hand Off to a Human

- **Stop successfully when:** One route is chosen and logged.
- **Hand off early when:** The route is hold_with_reason.
- **Hand off to:** The consultant (run held, reason shown); held prospects go to the review queue (T20).

Stop at the first applicable budget limit or handoff condition. While awaiting review, take no further autonomous action.

## 6. Outbound Deliverable

- **Status:** Completed (fallback or skip) or escalated (held).
- **Result or recommendation:** The route taken.
- **Evidence summary:** The original error and the rule that chose the route.
- **Subtasks performed:** The one route taken.
- **Unresolved issues:** The failed tool or page.
- **Handoff note:** For a hold, what failed and what the consultant can do (try later, or a reviewer can turn the fallback on).
- **Next task or recipient:** T05 (fallback), T06 (skip a page), or the consultant / T20 (held).
