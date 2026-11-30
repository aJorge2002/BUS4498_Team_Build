# Validate Required Inputs Task Specification

```yaml
# BASIC INFORMATION
task_id: "T03"
task_name: "Validate Required Inputs"
task_owner: "Team Gambit (Adrian Jorge, owner; Pedro Calvillo)"

# Agent Inference Configuration
Provider: None (fixed rules in the agent Edge Function)
Model: "Not applicable"
Role: Not applicable. Validation is code, so the same input always gets the same answer.
Maximum inference requests per task run: "0"
On inference failure or exhausted limits: Not applicable. Any failure holds the request with a reason for the consultant.
```

## 1. Task Goal

- **Objective:** Make sure a sweep has everything it needs before any tool or model is used, and hold it with a plain reason naming the missing or invalid field when it does not. The agent never fills in a missing field itself (permission rule 5).

## 2. Inbound Inputs

### Input 1

- **Input name:** sweep_request
- **What it contains:** The T01 fields (`industry`, `city`, `services`, `limit`, optional `website`, optional `notes`), plus `dry_run` and `model` when the request comes from a test button.
- **Source:** T01: Define Goals and Consultant Services, or a Kit test button (test mode).

### Input 2

- **Input name:** run_settings
- **What it contains:** The `settings` rows `paused`, `daily_run_cap`, `ip_hourly_limit`, `daily_budget_usd` and `max_businesses`.
- **Source:** The Gambit database (changed only by signed-in reviewers, with a reason).

## 3. Tool Permissions and Boundaries

### Task-Wide Limits

- **Total task timeout:** 5 seconds.
- **Maximum tool calls:** 3 (read settings, count today's runs and spending, count this address's recent requests).

### Tool 1

- **Tool name:** validate_sweep_request
- **Tool type:** TypeScript rules in the `agent` Edge Function.
- **Supports these permitted subtasks:** check_required_fields, check_limits_and_switches
- **Allowed use:** Read the request and the settings; answer `held` with reasons, `paused` or `rate_limited`, or pass the request on.
- **Prohibited use:** Guessing or defaulting a missing city or industry; accepting a `model` outside test mode or outside the two listed models; raising any limit.
- **Approval required:** None within the allowed use.
- **Timeout per call:** 2 seconds.
- **Maximum retries per call:** 0.
- **Retry conditions and failure response:** No retries. If a rule cannot run, the answer is `error` with "Nothing was started", and nothing runs.

### Tool 2

- **Tool name:** read_run_settings
- **Tool type:** Database query (Supabase, server key inside the function only).
- **Supports these permitted subtasks:** check_limits_and_switches
- **Allowed use:** Read `settings`; count today's runs and spending; count this hashed IP address's requests in the last hour.
- **Prohibited use:** Changing any setting.
- **Approval required:** None within the allowed use.
- **Timeout per call:** 3 seconds.
- **Maximum retries per call:** 1.
- **Retry conditions and failure response:** Retry once after 1 second on a connection error; then stop with `error` and start nothing.

## 4. How the Agent Should Reason

### Permitted Subtask 1

- **Subtask name:** check_required_fields
- **Subtask description:** Checks that industry, city and at least one service are present and within length limits, that `limit` is a whole number 1-10, and that `website`, when given, is a public http/https address on port 80 or 443.
- **Subtask boundary:** Each problem becomes a reason that names the field, for example "City is missing: the sweep is held until a city is entered." A missing city is held even when a website is given, because the city is used for scoring.
- **Retry limits:** 0.

### Permitted Subtask 2

- **Subtask name:** check_limits_and_switches
- **Subtask description:** Checks the off switch (`paused`), the daily run cap, the hourly per-address limit, the daily spending cap and, in test mode, that `model` is `claude-haiku-5-5` or `claude-sonnet-5-5`.
- **Subtask boundary:** Paused answers `paused` and calls no AI. A reached cap answers `rate_limited` with the cap's name and when it resets.
- **Retry limits:** 0.

- **Decision guidance:** Both subtasks always run in this order; the first failing check decides the status. Fixed rules, no judgment.

## 5. When to Stop or Hand Off to a Human

- **Stop successfully when:** Every check passes; the run moves to T05 with the validated fields and the list of settings it read.
- **Hand off early when:** A required field is missing or invalid (`held`), the agent is paused (`paused`), or a limit is reached (`rate_limited`).
- **Hand off to:** The consultant, on the New sweep form, with the reasons beside the fields (back to T01).

Stop at the first applicable budget limit or handoff condition. While awaiting review, take no further autonomous action.

## 6. Outbound Deliverable

- **Status:** Completed, or escalated to the consultant as `held`, `paused` or `rate_limited`.
- **Result or recommendation:** The validated sweep request, or "undetermined" when held.
- **Evidence summary:** The settings read and each check passed or failed (saved as `checked` on the run and returned in `reasons`).
- **Subtasks performed:** check_required_fields, check_limits_and_switches.
- **Unresolved issues:** The missing or invalid fields, if any.
- **Handoff note:** Names each missing field and what the consultant must enter; "Not applicable" when valid.
- **Next task or recipient:** T05: Discover Candidate Businesses, or back to T01 when held.
