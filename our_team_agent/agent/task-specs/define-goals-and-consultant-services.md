# Define Goals and Consultant Services Task Specification

```yaml
# BASIC INFORMATION
task_id: "T01"
task_name: "Define Goals and Consultant Services"
task_owner: "The consultant running the sweep (a signed-in Gambit user)"

# Agent Inference Configuration
Provider: None (a person fills in a form; no model is called)
Model: "Not applicable"
Role: Not applicable. The consultant supplies the goal; the agent never guesses it.
Maximum inference requests per task run: "0"
On inference failure or exhausted limits: Not applicable. If the form cannot be sent, it stays open with the consultant and nothing downstream starts.
```

## 1. Task Goal

- **Objective:** Capture, in one form, what the consultant wants this sweep to find: one industry, one city, the services they sell and how many businesses to research. The consultant's own description of their services replaces any profile scanning (Milestone 1 feedback, item 2).

## 2. Inbound Inputs

### Input 1

- **Input name:** sweep_form
- **What it contains:** `industry` (text, 2-60 characters, for example "dental clinics"); `city` (text, 2-80 characters, for example "San Luis Obispo, CA"); `services` (1-20 lines, one service per line, typed or loaded from an uploaded `.txt` or `.md` file of at most 20 KB); `limit` (whole number 1-10, default 5); optional `website` (one business homepage, which skips discovery); optional `notes` (up to 300 characters).
- **Source:** The signed-in consultant, on the **New sweep** page of the Gambit website.

### Input 2

- **Input name:** sample_services_list
- **What it contains:** A fictional services list the consultant may load to try the app (`test-data/services-web-consultant.txt`; described in `our_team_agent/docs/consultant-profile.md`).
- **Source:** The Gambit repository (made-up data only).

## 3. Tool Permissions and Boundaries

### Task-Wide Limits

- **Total task timeout:** None while the consultant types; sending the form is one request with a 30-second limit.
- **Maximum tool calls:** 1 (one request to the `agent` Edge Function).

### Tool 1

- **Tool name:** submit_sweep_form
- **Tool type:** Website form that sends one HTTPS request to the `agent` Edge Function.
- **Supports these permitted subtasks:** collect_sweep_goal, load_services_file
- **Allowed use:** Read the form fields and an uploaded `.txt`/`.md` services file in the browser; send them to the `agent` function with the consultant's sign-in token.
- **Prohibited use:** Any other file type; reading a LinkedIn, GitHub or other profile; storing a personal contact of the consultant; sending while signed out.
- **Approval required:** None within the allowed use. Sending the form is the consultant's own decision.
- **Timeout per call:** 30 seconds.
- **Maximum retries per call:** 0.
- **Retry conditions and failure response:** No automatic retry, so a sweep never starts twice. On a network error the form keeps every field and shows "Not sent. Nothing was started."

## 4. How the Agent Should Reason

### Permitted Subtask 1

- **Subtask name:** collect_sweep_goal
- **Subtask description:** The consultant enters industry, city, services and limit; the page shows the version 1 limits (10 businesses, 3 pages each) beside the fields.
- **Subtask boundary:** Only the fields above. The page never suggests an industry or a city.
- **Retry limits:** 0.

### Permitted Subtask 2

- **Subtask name:** load_services_file
- **Subtask description:** The browser reads an uploaded `.txt`/`.md` file and copies its lines into the services box, so the consultant sees and can edit them before sending.
- **Subtask boundary:** Plain-text files of 20 KB or less; the file itself is never uploaded or stored.
- **Retry limits:** 0.

- **Decision guidance:** This is a person's task. The app only shows the fields, the limits and any problem with what was typed.

## 5. When to Stop or Hand Off to a Human

- **Stop successfully when:** The consultant clicks **Start sweep** and the request reaches T03.
- **Hand off early when:** Not applicable: the consultant is the human. A signed-out visitor is asked to sign in first.
- **Hand off to:** The consultant (the form stays on screen).

Stop at the first applicable budget limit or handoff condition. While awaiting review, take no further autonomous action.

## 6. Outbound Deliverable

- **Status:** Completed (form sent) or not sent.
- **Result or recommendation:** A sweep request with industry, city, services, limit and the optional website and notes.
- **Evidence summary:** The values exactly as the consultant typed or loaded them.
- **Subtasks performed:** collect_sweep_goal, plus load_services_file when a file was used.
- **Unresolved issues:** None; checking happens in T03.
- **Handoff note:** Not applicable.
- **Next task or recipient:** T03: Validate Required Inputs.
