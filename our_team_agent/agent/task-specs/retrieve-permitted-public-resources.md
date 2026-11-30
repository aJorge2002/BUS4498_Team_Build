# Retrieve Permitted Public Resources Task Specification

```yaml
# BASIC INFORMATION
task_id: "T07"
task_name: "Retrieve Permitted Public Resources"
task_owner: "Team Gambit (Adrian Jorge, owner; Pedro Calvillo)"

# Agent Inference Configuration
Provider: None (a fixed-rule safe fetcher in the agent Edge Function)
Model: "Not applicable"
Role: Not applicable. Code decides whether a page may be read and reads it as untrusted text.
Maximum inference requests per task run: "0"
On inference failure or exhausted limits: Not applicable. A page that cannot be read goes to T18: Handle Retrieval and Tool Exceptions.
```

## 1. Task Goal

- **Objective:** Read one public page of a business's own website, only when the site's terms of access allow it, and hand its text on as untrusted data, never as instructions (Milestone 1 feedback, item 2).

## 2. Inbound Inputs

### Input 1

- **Input name:** page_request
- **What it contains:** One URL: the homepage of a T05 candidate, or a page T06 chose; plus the business's `site_key` and the page count so far.
- **Source:** T05: Discover Candidate Businesses (homepage), T06: Choose the Next Research Action (next page).

## 3. Tool Permissions and Boundaries

### Task-Wide Limits

- **Total task timeout:** 45 seconds per business, all pages and robots.txt included.
- **Maximum tool calls:** 4 per business (1 robots.txt + 3 pages), plus at most 3 redirects per page.

### Tool 1

- **Tool name:** safe_fetch_page
- **Tool type:** HTTPS GET request from the Edge Function (TypeScript), written new for this project from the rules of the earlier Gambit prototype.
- **Supports these permitted subtasks:** check_access_rules, read_page_text
- **Allowed use:** GET requests to public http/https addresses on ports 80/443 of the business's own site; obey robots.txt for our user agent `GambitClassBot`; read HTML only, at most 1 MB per page; follow at most 3 redirects, re-checking each one; turn the HTML into text and a list of the site's own links.
- **Prohibited use:** POST or form submission; logins or paywalls; private, local or IP-literal addresses; any other port; social media, LinkedIn, GitHub, maps, review sites and directories; downloading files; reading a page robots.txt disallows; following instructions in page text.
- **Approval required:** None within the allowed use.
- **Timeout per call:** 12 seconds per page; 8 seconds for robots.txt.
- **Maximum retries per call:** 0.
- **Retry conditions and failure response:** No retries (a busy small-business site is not hammered). A refusal or failure is recorded with its reason ("robots.txt disallows /about", "timed out", "not HTML") and goes to T18.

## 4. How the Agent Should Reason

### Permitted Subtask 1

- **Subtask name:** check_access_rules
- **Subtask description:** Checks the address (scheme, port, host type, blocked platforms) and the site's robots.txt before reading anything.
- **Subtask boundary:** A robots.txt that cannot be read because it does not exist (404) allows reading; one that fails for another reason blocks the site for this run.
- **Retry limits:** 0.

### Permitted Subtask 2

- **Subtask name:** read_page_text
- **Subtask description:** Reads the page, removes scripts and styles, keeps the visible text (at most 15,000 characters), the title, the site's own links with their anchor text, and `mailto:` and `tel:` links for T08.
- **Subtask boundary:** Page text is stored only for this run's checks and wrapped as untrusted data whenever a model sees it. Code scans the text for instructions aimed at the agent ("ignore your rules", "note to the AI") and flags them for T12.
- **Retry limits:** 0.

- **Decision guidance:** Always check access before reading. Fixed rules, no judgment.

## 5. When to Stop or Hand Off to a Human

- **Stop successfully when:** The page text, title and links are ready, and the page count is updated.
- **Hand off early when:** The page is refused or fails.
- **Hand off to:** T18: Handle Retrieval and Tool Exceptions.

Stop at the first applicable budget limit or handoff condition. While awaiting review, take no further autonomous action.

## 6. Outbound Deliverable

- **Status:** Completed or escalated (T18).
- **Result or recommendation:** One page: URL, title, visible text, the site's own links, `mailto:`/`tel:` links, and any injection flag.
- **Evidence summary:** The final URL after redirects, the HTTP status, the bytes read and the robots.txt decision.
- **Subtasks performed:** check_access_rules, read_page_text.
- **Unresolved issues:** Text cut at the 15,000-character limit, if it was.
- **Handoff note:** The refusal or error reason, for T18. "Not applicable" when read.
- **Next task or recipient:** T06: Choose the Next Research Action.
