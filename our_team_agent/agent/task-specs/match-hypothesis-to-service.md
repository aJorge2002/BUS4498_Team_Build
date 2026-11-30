# Match Hypothesis to Service Task Specification

```yaml
# BASIC INFORMATION
task_id: "T11"
task_name: "Match Hypothesis to Service"
task_owner: "Team Gambit (Adrian Jorge, owner; Pedro Calvillo)"

# Agent Inference Configuration
Provider: Claude (Anthropic API, key ANTHROPIC_API_KEY in Supabase Secrets)
Model: "claude-haiku-5-5 (setting model_judgment), chosen in the model comparison of November 29, 2026: both models passed 21/21 and Haiku costs about 12 times less per case (runtime/test-plan.md). A reviewer can switch to claude-sonnet-5-5 in the Trust Center."
Role: Match the T10 hypothesis to exactly one of the consultant's own services, or to none, following the match-problem-to-service Skill, which the agent reads on every call.
Maximum inference requests per task run: "0 extra (answered in the same call as T10; that call has 1 retry)"
On inference failure or exhausted limits: Hold the prospect for the reviewer (T20) with "service match unavailable".
```

## 1. Task Goal

- **Objective:** Say which one of the consultant's services fits the problem, how strongly (`strong`, `partial` or `none`) and why, in one sentence a reviewer can check against the quotes. The consultant's list is the only allowed answer set.

## 2. Inbound Inputs

### Input 1

- **Input name:** hypothesis
- **What it contains:** The T10 hypothesis and its supporting quotes.
- **Source:** T10: Form Business Problem Hypothesis.

### Input 2

- **Input name:** consultant_services
- **What it contains:** The services the consultant typed or uploaded in T01, one per line.
- **Source:** T01: Define Goals and Consultant Services.

## 3. Tool Permissions and Boundaries

### Task-Wide Limits

- **Total task timeout:** Shared with T10 (45 seconds per business).
- **Maximum tool calls:** Shared with T10 (the same model answer), plus 1 code check.

### Tool 1

- **Tool name:** judge_problem_and_service
- **Tool type:** Language-model call (Claude), the same call as T10.
- **Supports these permitted subtasks:** choose_matching_service
- **Allowed use:** Choose one service from the list, a strength and a reason, as SKILL.md's matching rules describe.
- **Prohibited use:** Naming a service that is not on the list; promising results; drafting any message to the business.
- **Approval required:** None within the allowed use.
- **Timeout per call:** Shared with T10.
- **Maximum retries per call:** Shared with T10 (1).
- **Retry conditions and failure response:** As T10.

### Tool 2

- **Tool name:** check_service_in_list
- **Tool type:** TypeScript rule in the `agent` Edge Function.
- **Supports these permitted subtasks:** choose_matching_service
- **Allowed use:** Compare the chosen service with the consultant's list (case and spacing ignored).
- **Prohibited use:** Changing the consultant's list.
- **Approval required:** None within the allowed use.
- **Timeout per call:** 1 second.
- **Maximum retries per call:** 0.
- **Retry conditions and failure response:** A service not on the list becomes `none`, with the flag "model named a service not on the list".

## 4. How the Agent Should Reason

### Permitted Subtask 1

- **Subtask name:** choose_matching_service
- **Subtask description:** Picks the service that solves the stated problem most directly. `strong` needs a quote that shows the problem directly; `partial` means the quote suggests it; `none` means no listed service fits.
- **Subtask boundary:** One service or none. A relevant lesson may lower the strength, never raise it.
- **Retry limits:** Shared with T10.

- **Decision guidance:** Use the hypothesis and SKILL.md's matching table. If no permitted subtask can make useful progress, stop and hand the case to a person.

## 5. When to Stop or Hand Off to a Human

- **Stop successfully when:** A service (or `none`) with a strength and a reason is returned and passes the list check.
- **Hand off early when:** The model failed (see T10).
- **Hand off to:** The review queue (T20).

Stop at the first applicable budget limit or handoff condition. While awaiting review, take no further autonomous action.

## 6. Outbound Deliverable

- **Status:** Completed or escalated to human.
- **Result or recommendation:** Matched service, strength and reason.
- **Evidence summary:** The quotes the reason relies on.
- **Subtasks performed:** choose_matching_service.
- **Unresolved issues:** A strength lowered by a lesson (with the lesson's number).
- **Handoff note:** "Not applicable" unless the model failed.
- **Next task or recipient:** T12: Check Support for Key Claims.
