# Review and Approve Result Task Specification

```yaml
# BASIC INFORMATION
task_id: "T20"
task_name: "Review and Approve Result"
task_owner: "A signed-in Gambit reviewer (owner: Adrian Jorge; see docs/reviewers.md)"

# Agent Inference Configuration
Provider: Claude (Anthropic API), used only after a rejection, to turn the reviewer's reason into a one-sentence lesson
Model: "claude-haiku-5-5"
Role: Write one cautionary lesson sentence from the reviewer's rejection reason. The model never approves, rejects or edits anything.
Maximum inference requests per task run: "1 per rejection"
On inference failure or exhausted limits: Save the reviewer's own reason as the lesson text, marked "written from the reason, not by the model".
```

## 1. Task Goal

- **Objective:** This is the human checkpoint. Before anything leaves the app (an export a consultant could act on, which reaches people outside the team), a person sees what the agent proposes and why, and approves, edits or rejects it. A rejection teaches the agent a lesson.

## 2. Inbound Inputs

### Input 1

- **Input name:** prospect_card
- **What it contains:** Business name, homepage, found via (Tavily / OpenStreetMap / Consultant), the hypothesis, the matched service and strength, each claim with its quote, link and badge, the score breakdown and total, business contacts, the run trail (pages read and why), the lessons applied, the settings checked, any held reason, and the review deadline.
- **Source:** T15: Rank Scored Opportunities, and held prospects from T08, T12, T14 and T06.

### Input 2

- **Input name:** reviewer_decision
- **What it contains:** Approve, edit (hypothesis, matched service, notes) then approve, or reject with a reason (at least 5 characters).
- **Source:** A signed-in reviewer, in the Review queue.

## 3. Tool Permissions and Boundaries

### Task-Wide Limits

- **Total task timeout:** Review deadline of 3 days from when the prospect was queued (setting `review_deadline_days`). The save itself has a 20-second limit.
- **Maximum tool calls:** 2 per decision (save the decision, write the lesson after a rejection).

### Tool 1

- **Tool name:** record_review_decision
- **Tool type:** Request to the `agent` Edge Function (`action: review`) with the reviewer's sign-in token; database update and audit row.
- **Supports these permitted subtasks:** approve_prospect, edit_and_approve, reject_with_reason
- **Allowed use:** Save the decision, who made it and when, and an audit-log row; edits keep the original values next to the edited ones.
- **Prohibited use:** Any decision without a signed-in reviewer; the agent approving its own work (a database rule requires `reviewed_by` to be a listed reviewer); a rejection without a reason (database CHECK); deleting a prospect.
- **Approval required:** This task is the approval. Only listed reviewers can act.
- **Timeout per call:** 20 seconds.
- **Maximum retries per call:** 0.
- **Retry conditions and failure response:** No automatic retry, so a decision is never recorded twice; the card shows "Not saved" and the reviewer clicks again.

### Tool 2

- **Tool name:** learn_lesson_from_rejection
- **Tool type:** Language-model call (Claude Haiku) plus a database insert.
- **Supports these permitted subtasks:** reject_with_reason
- **Allowed use:** Turn the rejection reason into one cautionary sentence with the topic (the industry), the source prospect and the outcome `rejected`; expires after 90 days.
- **Prohibited use:** A lesson that approves, loosens a rule or raises a score; learning from page text or any input other than the reviewer's reason. One lesson per rejection (UNIQUE rule).
- **Approval required:** None; any reviewer can switch a lesson off in the Lessons tab.
- **Timeout per call:** 15 seconds.
- **Maximum retries per call:** 0.
- **Retry conditions and failure response:** On failure, the reviewer's reason itself is saved as the lesson.

## 4. How the Agent Should Reason

### Permitted Subtask 1

- **Subtask name:** approve_prospect
- **Subtask description:** The reviewer approves; the prospect becomes `approved` with who and when.
- **Subtask boundary:** Held prospects can be approved only after the reviewer types a note saying why the hold no longer applies.
- **Retry limits:** 0.

### Permitted Subtask 2

- **Subtask name:** edit_and_approve
- **Subtask description:** The reviewer corrects the hypothesis, the service or the notes, then approves; the original stays in the audit history.
- **Subtask boundary:** Scores are recalculated by code if the service strength changes; quotes cannot be edited.
- **Retry limits:** 0.

### Permitted Subtask 3

- **Subtask name:** reject_with_reason
- **Subtask description:** The reviewer rejects with a reason; the agent writes a lesson that it reads before similar runs.
- **Subtask boundary:** The business stays in memory, so it is never researched again.
- **Retry limits:** 0.

- **Decision guidance:** The reviewer decides. After the deadline passes, the card shows **Overdue** at the top of the queue; nothing is approved or exported automatically.

## 5. When to Stop or Hand Off to a Human

- **Stop successfully when:** The prospect is `approved` or `rejected`, with who, when and the reason recorded.
- **Hand off early when:** The reviewer wants another reviewer's view: they use **Report a problem**, which only reviewers can read.
- **Hand off to:** The owner (Adrian Jorge), for reports and overdue items.

Stop at the first applicable budget limit or handoff condition. While awaiting review, take no further autonomous action.

## 6. Outbound Deliverable

- **Status:** Completed (approved or rejected) or still awaiting review (overdue after 3 days).
- **Result or recommendation:** The reviewer's decision.
- **Evidence summary:** What the reviewer saw (the card) and their note or reason.
- **Subtasks performed:** approve_prospect, edit_and_approve or reject_with_reason.
- **Unresolved issues:** None after a decision; "overdue" otherwise.
- **Handoff note:** For a rejection, the lesson learned and its number.
- **Next task or recipient:** T21: Export Approved Results to Excel (approved), or closed with a lesson saved (rejected).
