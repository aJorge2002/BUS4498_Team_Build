# Rank Scored Opportunities Task Specification

```yaml
# BASIC INFORMATION
task_id: "T15"
task_name: "Rank Scored Opportunities"
task_owner: "Team Gambit (Adrian Jorge, owner; Pedro Calvillo)"

# Agent Inference Configuration
Provider: None (ranking happens in code)
Model: "Not applicable"
Role: Not applicable. Code sorts scored prospects with a fixed rule.
Maximum inference requests per task run: "0"
On inference failure or exhausted limits: Not applicable. If ranking fails, prospects are queued unranked and the trail says so.
```

## 1. Task Goal

- **Objective:** Put the run's scored prospects in a clear order so the reviewer starts with the most promising, without changing any score.

## 2. Inbound Inputs

### Input 1

- **Input name:** scored_prospects
- **What it contains:** Each prospect's five criterion scores and total, or its held reason.
- **Source:** T14: Score the Opportunity.

## 3. Tool Permissions and Boundaries

### Task-Wide Limits

- **Total task timeout:** 5 seconds per run.
- **Maximum tool calls:** 2 (sort, save ranks).

### Tool 1

- **Tool name:** rank_prospects
- **Tool type:** TypeScript function and one database update.
- **Supports these permitted subtasks:** rank_by_total
- **Allowed use:** Sort the run's scored prospects and save `rank` (1 = best) on each.
- **Prohibited use:** Changing a score, a status or a held reason; ranking held prospects.
- **Approval required:** None within the allowed use.
- **Timeout per call:** 3 seconds.
- **Maximum retries per call:** 1.
- **Retry conditions and failure response:** Retry once after 1 second on a database error; then leave prospects unranked (shown in score order in the queue) and log "ranks not saved".

## 4. How the Agent Should Reason

### Permitted Subtask 1

- **Subtask name:** rank_by_total
- **Subtask description:** Sorts by total score (highest first); ties go to the higher likely-need score, then the higher contact-ease score, then the business name A-Z. Held prospects are listed after ranked ones, unranked, with their reasons.
- **Subtask boundary:** The order is recomputed if a reviewer changes the weights; scores themselves never change here.
- **Retry limits:** 1.

- **Decision guidance:** Fixed rule, no judgment.

## 5. When to Stop or Hand Off to a Human

- **Stop successfully when:** Every scored prospect in the run has a rank.
- **Hand off early when:** Never: ranking only orders the queue.
- **Hand off to:** The review queue (T20) in all cases.

Stop at the first applicable budget limit or handoff condition. While awaiting review, take no further autonomous action.

## 6. Outbound Deliverable

- **Status:** Completed.
- **Result or recommendation:** The ranked list (rank, business, total) plus the held prospects with reasons.
- **Evidence summary:** The tie-break used, when one was needed.
- **Subtasks performed:** rank_by_total.
- **Unresolved issues:** None, or "ranks not saved".
- **Handoff note:** Not applicable.
- **Next task or recipient:** T20: Review and Approve Result.
