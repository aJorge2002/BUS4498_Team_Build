# Score the Opportunity Task Specification

```yaml
# BASIC INFORMATION
task_id: "T14"
task_name: "Score the Opportunity"
task_owner: "Team Gambit (Adrian Jorge, owner; Pedro Calvillo)"

# Agent Inference Configuration
Provider: None (scoring happens in code, as Dr. Wu's Milestone 1 feedback requires)
Model: "Not applicable"
Role: Not applicable. Code turns verified evidence into five 0-4 scores with fixed rules and weights.
Maximum inference requests per task run: "0"
On inference failure or exhausted limits: Not applicable. A prospect that cannot be scored is held for the reviewer.
```

## 1. Task Goal

- **Objective:** Give each prospect a score from 0 to 100 built from five criteria, each scored 0-4 from **verified** evidence only, so that the same evidence always gets the same score and a reviewer can see exactly why. Full rules: [`docs/scoring-rules.md`](../../docs/scoring-rules.md).

## 2. Inbound Inputs

### Input 1

- **Input name:** checked_evidence
- **What it contains:** Signals and hypothesis quotes with their T12 badges, the adjusted match strength, size hints, business contacts, pages read, and the city text found on the pages.
- **Source:** T12: Check Support for Key Claims.

### Input 2

- **Input name:** scoring_weights
- **What it contains:** The weights row of the `settings` table (default: likely need 30%, potential value 20%, connection potential 15%, contact ease 15%, consultant fit 20%; they must add to 100%).
- **Source:** The Gambit database (only signed-in reviewers may change it, with a reason).

## 3. Tool Permissions and Boundaries

### Task-Wide Limits

- **Total task timeout:** 2 seconds per business.
- **Maximum tool calls:** 1.

### Tool 1

- **Tool name:** score_opportunity
- **Tool type:** TypeScript function (`_shared/scoring.ts`).
- **Supports these permitted subtasks:** score_five_criteria, apply_cannot_score_rule
- **Allowed use:** Count verified evidence and apply the rules and weights below.
- **Prohibited use:** Using `not found` claims; using a model's opinion as a score; raising a score because of a lesson.
- **Approval required:** None within the allowed use.
- **Timeout per call:** 1 second.
- **Maximum retries per call:** 0.
- **Retry conditions and failure response:** If the function fails, hold the prospect with "score could not be calculated".

## 4. How the Agent Should Reason

### Permitted Subtask 1

- **Subtask name:** score_five_criteria
- **Subtask description:** Scores each criterion 0-4 (0 = no evidence, 4 = strong evidence):

| Criterion | Weight | 0 | 1 | 2 | 3 | 4 |
|---|---|---|---|---|---|---|
| Likely need | 30% | no verified growth, gap or customer-pain signal | - | 1 such signal | 2 signals | 3 or more |
| Potential value | 20% | - | no verified size hint | 1 size hint (for example several locations, a team page, 5+ services) | 2 size hints | 3 or more |
| Connection potential | 15% | neither | - | the page text names the sweep's city, or the business is in the consultant's industry, but not both | - | both |
| Contact ease | 15% | no business contact | contact page only | email or phone | two of email, phone, contact page | all three |
| Consultant fit | 20% | match `none` | - | match `partial` | - | match `strong` (after T12 downgrades and lesson cautions) |

  Total = sum of (score / 4 x weight), shown as 0-100 with one decimal.
- **Subtask boundary:** Only verified evidence counts; partly supported evidence counts in "likely need" at half value (rounded down).
- **Retry limits:** 0.

### Permitted Subtask 2

- **Subtask name:** apply_cannot_score_rule
- **Subtask description:** A prospect **cannot be scored** when no page was read, when it has no verified signal at all, or when its consultant fit is `none` **and** its likely need is 0. It is held with the reason "can't score: <which rule>", and no total is shown.
- **Subtask boundary:** A held prospect is never ranked above scored ones and never exported until a reviewer decides.
- **Retry limits:** 0.

- **Decision guidance:** Fixed rules, no judgment. Both subtasks always run.

## 5. When to Stop or Hand Off to a Human

- **Stop successfully when:** All five criteria have a 0-4 score and a total.
- **Hand off early when:** The can't-score rule applies.
- **Hand off to:** The review queue (T20), as held, with the reason.

Stop at the first applicable budget limit or handoff condition. While awaiting review, take no further autonomous action.

## 6. Outbound Deliverable

- **Status:** Completed or escalated to human.
- **Result or recommendation:** Five criterion scores, the weights used and the total (0-100), or "undetermined: can't score".
- **Evidence summary:** For each criterion, the evidence counted (shown as the score breakdown in the review card).
- **Subtasks performed:** score_five_criteria, apply_cannot_score_rule.
- **Unresolved issues:** Criteria scored 0 because evidence was missing.
- **Handoff note:** Which can't-score rule applied. "Not applicable" otherwise.
- **Next task or recipient:** T15: Rank Scored Opportunities.
