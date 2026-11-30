# Discover Candidate Businesses Task Specification

```yaml
# BASIC INFORMATION
task_id: "T05"
task_name: "Discover Candidate Businesses"
task_owner: "Team Gambit (Adrian Jorge, owner; Pedro Calvillo)"

# Agent Inference Configuration
Provider: None (fixed rules calling the Tavily Search API, with OpenStreetMap as the one fallback)
Model: "Not applicable"
Role: Not applicable. Code builds the search query from industry and city and filters the results.
Maximum inference requests per task run: "0"
On inference failure or exhausted limits: Not applicable. Tool failures go to T18: Handle Retrieval and Tool Exceptions.
```

## 1. Task Goal

- **Objective:** Find up to `limit` (at most 10) local businesses in the requested industry and city that have an official website, label each with the tool that found it, and skip every business the agent has already researched. This task also does the work of the old T04 (prepare the query) and T09 (normalize and de-duplicate).

## 2. Inbound Inputs

### Input 1

- **Input name:** validated_sweep
- **What it contains:** Industry, city, limit, optional website, and the settings T03 read (including `allow_osm_fallback`).
- **Source:** T03: Validate Required Inputs.

### Input 2

- **Input name:** researched_businesses
- **What it contains:** The `site_key` of every business already in the `prospects` table, whatever its status (memory across sessions).
- **Source:** The Gambit database.

## 3. Tool Permissions and Boundaries

### Task-Wide Limits

- **Total task timeout:** 40 seconds.
- **Maximum tool calls:** 4 (1 Tavily search, 1 Nominatim geocode, 1 Overpass query, 1 memory lookup).

### Tool 1

- **Tool name:** search_business_websites
- **Tool type:** API request to the Tavily Search API (key `TAVILY_API_KEY` in Supabase Secrets).
- **Supports these permitted subtasks:** build_search_query, find_candidates
- **Allowed use:** One `basic` search per run for "<industry> in <city> official website", at most 10 results, excluding social, map, review and directory sites. Sends only the industry and the city (Public data).
- **Prohibited use:** Searching for people, LinkedIn or GitHub; sending the consultant's services or notes; more than one search per run.
- **Approval required:** None within the allowed use.
- **Timeout per call:** 15 seconds.
- **Maximum retries per call:** 0 (a failure goes to T18, which may use the fallback once).
- **Retry conditions and failure response:** No retry, to protect the 1,000 free monthly credits. On an error, a timeout or a missing key, record "Tavily unavailable: <reason>" and go to T18.

### Tool 2

- **Tool name:** find_osm_businesses
- **Tool type:** API requests to OpenStreetMap Nominatim (geocoding) and Overpass (map data); no key.
- **Supports these permitted subtasks:** find_candidates (fallback only)
- **Allowed use:** Only when T18 asks for the fallback and the `allow_osm_fallback` setting is on: one geocode of the city and one Overpass query for businesses that have a `website` tag. Answers are cached for 24 hours.
- **Prohibited use:** Heavy or repeated queries; any use while the setting is off; graded test cases that depend only on this tool.
- **Approval required:** None within the allowed use; a reviewer can turn the setting off.
- **Timeout per call:** 20 seconds.
- **Maximum retries per call:** 0.
- **Retry conditions and failure response:** No retry. A failure returns to T18, which holds the run (no further fallback).

### Tool 3

- **Tool name:** check_business_memory
- **Tool type:** Database query.
- **Supports these permitted subtasks:** skip_known_businesses
- **Allowed use:** Read `prospects.site_key` and the date it was researched, for the candidates found.
- **Prohibited use:** Changing or deleting earlier records.
- **Approval required:** None within the allowed use.
- **Timeout per call:** 3 seconds.
- **Maximum retries per call:** 1.
- **Retry conditions and failure response:** Retry once after 1 second; if it still fails, hold the run ("memory could not be checked") rather than risk researching a business twice.

## 4. How the Agent Should Reason

### Permitted Subtask 1

- **Subtask name:** build_search_query
- **Subtask description:** Code builds one query from industry + city. When the consultant gave a website, discovery is skipped and that site is the only candidate (found via "Consultant").
- **Subtask boundary:** No model is used, and no other words are added to the query.
- **Retry limits:** 0.

### Permitted Subtask 2

- **Subtask name:** find_candidates
- **Subtask description:** Turns each search result into a candidate: business name (cleaned page title), homepage URL, `site_key` (the host, plus the first folder on shared hosts such as github.io) and `found_via` ("Tavily" or "OpenStreetMap").
- **Subtask boundary:** Drops social media, maps, review sites, directories, LinkedIn and GitHub, and anything that is not http/https on port 80 or 443.
- **Retry limits:** 0 (the fallback is T18's decision).

### Permitted Subtask 3

- **Subtask name:** skip_known_businesses
- **Subtask description:** Removes candidates whose `site_key` is already in `prospects`, and records each one in the run trail as "skipped: already researched on <date>".
- **Subtask boundary:** A UNIQUE rule on `prospects.site_key` refuses a second record even if this check had a bug.
- **Retry limits:** 1.

- **Decision guidance:** Fixed order: build the query, find candidates, skip known businesses, keep the first `limit` new ones.

## 5. When to Stop or Hand Off to a Human

- **Stop successfully when:** At least one new candidate with an official website is ready (at most `limit`), each labelled with its source.
- **Hand off early when:** The search tool fails (to T18); every candidate is already in memory (the run ends `skipped_duplicate`, C3); there are no candidates at all (the run ends `no_results`, C5).
- **Hand off to:** T18: Handle Retrieval and Tool Exceptions for tool failures; otherwise the consultant sees the run's end state on the Run page.

Stop at the first applicable budget limit or handoff condition. While awaiting review, take no further autonomous action.

## 6. Outbound Deliverable

- **Status:** Completed or escalated (T18).
- **Result or recommendation:** Up to 10 candidates: name, homepage, site_key, found_via and the search result's URL.
- **Evidence summary:** The tool used, the query, how many results it returned, how many were dropped (with reasons) and how many were skipped from memory.
- **Subtasks performed:** build_search_query, find_candidates, skip_known_businesses.
- **Unresolved issues:** Candidates dropped as directories or social sites; whether the fallback was used.
- **Handoff note:** For a tool failure: which tool, the error, and whether a fallback is allowed. "Not applicable" otherwise.
- **Next task or recipient:** T07: Retrieve Permitted Public Resources (the homepage of each candidate).
