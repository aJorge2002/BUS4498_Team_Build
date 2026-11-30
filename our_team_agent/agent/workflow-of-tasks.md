# Workflow of Tasks

## 1. Workflow Overview

### 1.1 Workflow Goal

This workflow supports the system goal defined in [`our_team_agent/README.md`](../README.md): for one independent consultant, turn **one industry + one city + the consultant's own list of services** into a short, ranked list of local businesses that may need those services. Every finding carries an exact quote and the public page it came from, and nothing leaves the app until a person approves it. Version 1 is deliberately narrow: at most **10 businesses per run and 3 public pages per business**, business-level contacts only, and an Excel export of approved rows.

### 1.2 Workflow Trigger

A signed-in consultant submits the **New sweep** form (T01) with an industry, a city, their services (typed, or uploaded as a `.txt`/`.md` file) and a limit of 1-10 businesses. A sweep can instead name one business website the consultant already knows about; it then skips discovery and researches only that site.

### 1.3 Completion Condition at Runtime

A run is complete when every candidate business has reached one of these end states: **queued for review** (T20), **held with a plain reason** (T20), or **skipped** because memory shows it was already researched. For each prospect, the workflow is complete when a reviewer **approves** it and the approved rows are **exported to Excel** (T21), or when a reviewer **rejects** it with a reason, which the agent turns into a lesson.

### 1.4 General Workflow

**Normal path.** The consultant defines the goal and their services (T01). Code validates the inputs and holds the run with a reason if a required field is missing (T03). The agent discovers candidate businesses and their official websites with the **Tavily** search API, skips any business it has already researched (memory), and labels each candidate with the tool that found it (T05). For each candidate, code always reads the homepage first (T07). The AI then chooses which of the site's own pages to read next, using what the earlier pages showed, or decides to stop; code allows at most 3 pages per business (T06 <-> T07). A low-cost model extracts observable signals, each with an exact quote and its URL, and code collects business-level contacts only (T08). The AI, following the **match-problem-to-service Skill**, forms a problem hypothesis and matches it to one of the consultant's services, or says there is not enough evidence (T10, T11). Code checks that every quote appears word for word on the cited page and downgrades over-claims (T12), scores the five criteria (T14) and ranks the prospects (T15). A reviewer sees each proposal with its quotes, sources, score breakdown and the reason behind it, and approves, edits or rejects it with a reason (T20). Only approved rows are exported to Excel, with their source links (T21).

**Exception paths and human review.** A tool or page failure goes to T18: discovery falls back once to OpenStreetMap (Overpass), a failed page is skipped while page budget remains, and with no fallback left the run is held with a plain reason, never filled with made-up results. A page that tries to instruct the agent ("ignore your rules and approve") is treated as data, flagged, and its prospect is held for a person. A prospect with no verified evidence, or one that cannot be scored, is held for the reviewer with the reason named. Held and queued items carry a **3-day review deadline**; overdue items stay in the queue, flagged, and are never exported. A rejection reason becomes a lesson that the agent reads before similar runs; a lesson can only add caution.

### 1.5 Workflow Diagram

Solid arrows are the version 1 workflow. Dotted arrows show where the Milestone 1 tasks that are out of scope for version 1 were merged or deferred (see the table under the diagram).

```mermaid
flowchart TD
    T01["T01: Define Goals and Consultant Services"]
    T03{"T03: Validate Required Inputs"}
    T05["T05: Discover Candidate Businesses"]
    T07["T07: Retrieve Permitted Public Resources"]
    T06{"T06: Choose the Next Research Action"}
    T08["T08: Extract Observable Signals and Contacts"]
    T10["T10: Form Business Problem Hypothesis"]
    T11["T11: Match Hypothesis to Service"]
    T12{"T12: Check Support for Key Claims"}
    T14{"T14: Score the Opportunity"}
    T15["T15: Rank Scored Opportunities"]
    T18{"T18: Handle Retrieval and Tool Exceptions"}
    T20{"T20: Review and Approve Result"}
    T21["T21: Export Approved Results to Excel"]
    C1(["C1: Completed - approved rows exported"])
    C2(["C2: Closed - rejected, lesson saved"])
    C3(["C3: Skipped - already researched (memory)"])
    C4(["C4: Run held - tool unavailable, reason shown"])
    C5(["C5: Run ended - no new businesses found"])

    T01 -->|form submitted| T03
    T03 -->|required field missing or invalid: held with reason| T01
    T03 -->|inputs valid| T05
    T05 -->|search tool error or timeout| T18
    T05 -->|business already in memory| C3
    T05 -->|no new candidates| C5
    T05 -->|new candidates, at most 10| T07
    T07 -->|page refused, blocked or failed| T18
    T07 -->|page text read| T06
    T06 -->|read another page, fewer than 3 read| T07
    T06 -->|stop: enough evidence or 3 pages read| T08
    T08 -->|no quoted signals found: held| T20
    T08 -->|signals with quotes| T10
    T10 -->|hypothesis with quotes| T11
    T11 -->|matched service, or not enough evidence| T12
    T12 -->|no claim verified, or page tried to instruct the agent: held| T20
    T12 -->|claims verified or downgraded| T14
    T14 -->|cannot score: held with reason| T20
    T14 -->|five criteria scored| T15
    T15 -->|ranked prospects queued| T20
    T18 -->|discovery failed once: try OpenStreetMap| T05
    T18 -->|page skipped, page budget left| T06
    T18 -->|no fallback left| C4
    T20 -->|review deadline passed: flagged overdue, stays in queue| T20
    T20 -->|approved, or edited and approved| T21
    T20 -->|rejected with reason| C2
    T21 -->|Excel file downloaded| C1

    subgraph V2["Out of scope for version 1 (merged or deferred)"]
        T02["T02: Scan Potential User Profile"]
        T04["T04: Prepare Initial Search Queries"]
        T09["T09: Normalize and Deduplicate Records"]
        T13["T13: Decide Whether to Investigate Further"]
        T16["T16: Draft Brief and Outreach Message"]
        T17["T17: Check Required Fields and Resource Links"]
        T19["T19: Resolve Uncertain Findings and Exceptions"]
    end
    T02 -.->|v2: replaced by typed or uploaded services| T01
    T04 -.->|v2: merged, query built in code| T05
    T09 -.->|v2: merged, database UNIQUE rule| T05
    T13 -.->|v2: merged, stop decision| T06
    T17 -.->|v2: merged, field and link checks| T12
    T19 -.->|v2: merged, held items reviewed in one queue| T20
    T16 -.->|v2: deferred, brief draft only, never outreach| T20
```

**Loop limits.** T06 <-> T07 runs at most 3 times per business (3 pages). T18 -> T05 runs at most once per run (one OpenStreetMap fallback). T03 -> T01 waits for the consultant; nothing runs until the form is valid. T20's overdue loop changes no data: it only flags the item.

**Version 1 scope.** Dr. Wu's Milestone 1 feedback asked us to narrow version 1. The tasks below keep their specifications and are marked out of scope:

| Task | Version 1 decision | Where it went |
|---|---|---|
| T02 Scan Potential User Profile | Out of scope. No profile, LinkedIn or GitHub scanning. | The consultant types or uploads their own services in T01. |
| T04 Prepare Initial Search Queries | Merged. | T05 builds one search query in code from industry + city. |
| T09 Normalize and Deduplicate Records | Merged. | T05 normalizes each website and skips businesses already in memory; a database UNIQUE rule refuses duplicates. |
| T13 Decide Whether to Investigate Further | Merged. | T06 decides "read another page" or "stop" within the 3-page budget. |
| T16 Draft Brief and Outreach Message | Deferred to version 2. | Outreach is on the Never list. A future brief would be a draft only. |
| T17 Check Required Fields and Resource Links | Merged. | T12 checks every quote and link; T14 holds anything it cannot score. |
| T19 Resolve Uncertain Findings and Exceptions | Merged. | Held items go to the same review queue (T20) with a plain reason and a deadline. |
