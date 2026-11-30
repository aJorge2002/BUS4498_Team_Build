# Export Approved Results to Excel Task Specification

```yaml
# BASIC INFORMATION
task_id: "T21"
task_name: "Export Approved Results to Excel"
task_owner: "The consultant or a reviewer (signed in)"

# Agent Inference Configuration
Provider: None (fixed export code)
Model: "Not applicable"
Role: Not applicable.
Maximum inference requests per task run: "0"
On inference failure or exhausted limits: Not applicable. If the export fails, nothing is marked exported.
```

## 1. Task Goal

- **Objective:** Give the consultant a clean Excel file of the **approved** prospects only, with every finding's source link, so the research can be used outside the app. The agent never contacts any business; the file is for the consultant's own planning (any future outreach must follow CAN-SPAM, see `docs/data-collection-rules.md`).

## 2. Inbound Inputs

### Input 1

- **Input name:** approved_prospects
- **What it contains:** Prospects with status `approved` (or already `exported`, for a re-download): business, homepage, found via, city, industry, hypothesis, matched service and strength, total and criterion scores, rank, business email, phone, contact page, each quote with its URL and badge, reviewer and review date.
- **Source:** The `export_rows` database view, which shows approved rows only; T20 decisions.

## 3. Tool Permissions and Boundaries

### Task-Wide Limits

- **Total task timeout:** 30 seconds.
- **Maximum tool calls:** 2 (read the view, mark exported).

### Tool 1

- **Tool name:** build_excel_file
- **Tool type:** SheetJS library in the browser (no server needed), reading the `export_rows` view.
- **Supports these permitted subtasks:** export_approved_rows
- **Allowed use:** Build a `.xlsx` with two sheets, "Prospects" and "Evidence", and download it to the signed-in user's computer.
- **Prohibited use:** Including rows that are not approved (the view cannot return them); emailing or uploading the file anywhere.
- **Approval required:** None beyond T20's approval of each row.
- **Timeout per call:** 20 seconds.
- **Maximum retries per call:** 0.
- **Retry conditions and failure response:** On failure, show "Export failed; nothing was marked exported" and keep the rows approved.

### Tool 2

- **Tool name:** mark_exported
- **Tool type:** Request to the `agent` Edge Function (`action: export_mark`) with the user's sign-in token.
- **Supports these permitted subtasks:** export_approved_rows
- **Allowed use:** Set approved rows to `exported` and write an audit row (who, when, how many).
- **Prohibited use:** Marking a row that is not approved (code check plus a database CHECK that exported rows have a reviewer).
- **Approval required:** None within the allowed use.
- **Timeout per call:** 10 seconds.
- **Maximum retries per call:** 1.
- **Retry conditions and failure response:** Retry once; if it still fails, the file is still downloaded and the rows stay `approved` (they can be exported again).

## 4. How the Agent Should Reason

### Permitted Subtask 1

- **Subtask name:** export_approved_rows
- **Subtask description:** Reads approved rows, builds the workbook in rank order, downloads it, then marks the rows exported.
- **Subtask boundary:** An empty export shows "No approved prospects yet" and downloads nothing.
- **Retry limits:** 0.

- **Decision guidance:** Fixed steps, no judgment.

## 5. When to Stop or Hand Off to a Human

- **Stop successfully when:** The file is downloaded and the rows are marked exported.
- **Hand off early when:** There are no approved rows.
- **Hand off to:** The reviewer (the Review queue).

Stop at the first applicable budget limit or handoff condition. While awaiting review, take no further autonomous action.

## 6. Outbound Deliverable

- **Status:** Completed or not exported.
- **Result or recommendation:** `gambit-approved-prospects-<date>.xlsx`.
- **Evidence summary:** The Evidence sheet: every quote with its URL and badge.
- **Subtasks performed:** export_approved_rows.
- **Unresolved issues:** None.
- **Handoff note:** Not applicable.
- **Next task or recipient:** The consultant (the file); the workflow is complete (C1).
