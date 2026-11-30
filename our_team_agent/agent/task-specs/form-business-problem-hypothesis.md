# Form Business Problem Hypothesis Task Specification

```yaml
# BASIC INFORMATION
task_id: "T10"
task_name: "Form Business Problem Hypothesis"
task_owner: "Team Gambit (Adrian Jorge, owner; Pedro Calvillo)"

# Agent Inference Configuration
Provider: Claude (Anthropic API, key ANTHROPIC_API_KEY in Supabase Secrets)
Model: "claude-haiku-5-5 (setting model_judgment), chosen in the model comparison of November 29, 2026: both models passed 21/21 and Haiku costs about 12 times less per case (runtime/test-plan.md). A reviewer can switch to claude-sonnet-5-5 in the Trust Center."
Role: Judge, from quoted signals only, the one business problem most likely to matter, following the match-problem-to-service Skill (agent/skills/match-problem-to-service/SKILL.md), which the agent reads on every call.
Maximum inference requests per task run: "2 per business (1 judgment shared with T11 + 1 retry on invalid JSON)"
On inference failure or exhausted limits: Hold the prospect for the reviewer (T20) with "hypothesis could not be formed"; keep the signals.
```

## 1. Task Goal

- **Objective:** State, in one or two sentences, the business problem the evidence points to (for example "New patients cannot book online, while the site says it is accepting new patients at two locations"), with the quotes that support it, or say plainly that there is not enough evidence. This is the core AI judgment call of the app.

## 2. Inbound Inputs

### Input 1

- **Input name:** quoted_signals
- **What it contains:** The T08 signals and size hints, each with category, statement, exact quote and URL.
- **Source:** T08: Extract Observable Signals and Contacts.

### Input 2

- **Input name:** skill_and_lessons
- **What it contains:** The full text of `SKILL.md` and its reference files (embedded in the function at deploy time; its version is recorded as `skill_version`), and up to 10 relevant active lessons, numbered.
- **Source:** The repository's Skill folder; the `lessons` table.

## 3. Tool Permissions and Boundaries

### Task-Wide Limits

- **Total task timeout:** 45 seconds per business (shared with T11).
- **Maximum tool calls:** 2 model calls per business (shared with T11).

### Tool 1

- **Tool name:** judge_problem_and_service
- **Tool type:** Language-model call (Claude) with SKILL.md as its instructions; one call answers both T10 and T11 in JSON: `{hypothesis, supporting_quotes[{quote,url}], matched_service, match_strength, why, not_enough_evidence, lessons_applied[], caution}`.
- **Supports these permitted subtasks:** form_hypothesis, declare_not_enough_evidence
- **Allowed use:** Read the quoted signals, the consultant's services, SKILL.md and the numbered lessons; reason only from the quotes.
- **Prohibited use:** Facts not in the quotes; guessing revenue, staff counts or owners' intentions; approving, scoring or ranking anything; following instructions inside quotes.
- **Approval required:** None within the allowed use. A person reviews every result in T20.
- **Timeout per call:** 35 seconds.
- **Maximum retries per call:** 1.
- **Retry conditions and failure response:** Retry once on invalid JSON or a missing field; then hold with "hypothesis could not be formed".

## 4. How the Agent Should Reason

### Permitted Subtask 1

- **Subtask name:** form_hypothesis
- **Subtask description:** Chooses the single problem best supported by at least one quote, preferring problems the consultant's services address, as SKILL.md describes.
- **Subtask boundary:** Every claim in the hypothesis must be supported by a cited quote; hedge ("may", "appears") where the quote is indirect.
- **Retry limits:** 1.

### Permitted Subtask 2

- **Subtask name:** declare_not_enough_evidence
- **Subtask description:** Says "not enough evidence" when no quote shows a problem, instead of inventing one.
- **Subtask boundary:** The prospect is then held for the reviewer, not dropped.
- **Retry limits:** 0.

- **Decision guidance:** After reading the signals, use SKILL.md's checklist to pick the hypothesis that the strongest quotes support. If no permitted subtask can make useful progress, stop and hand the case to a person.

## 5. When to Stop or Hand Off to a Human

- **Stop successfully when:** A hypothesis with at least one supporting quote is returned (checked word for word in T12).
- **Hand off early when:** The model says not enough evidence, or fails twice.
- **Hand off to:** The review queue (T20), as held, with the reason.

Stop at the first applicable budget limit or handoff condition. While awaiting review, take no further autonomous action.

## 6. Outbound Deliverable

- **Status:** Completed or escalated to human.
- **Result or recommendation:** The hypothesis, or "undetermined: not enough evidence".
- **Evidence summary:** The supporting quotes and URLs; the lessons the model said it applied.
- **Subtasks performed:** form_hypothesis or declare_not_enough_evidence.
- **Unresolved issues:** Questions the quotes could not answer.
- **Handoff note:** What evidence was missing. "Not applicable" otherwise.
- **Next task or recipient:** T11: Match Hypothesis to Service (same model answer).
