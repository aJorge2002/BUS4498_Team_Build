# Memory plan

Written in plain words with the BUS 4498 Agent Builder Kit. Our AI assistant designs the files and tables from it, following `runtime/memory-rules.md`. This plan adds to `runtime/hosting-plan.md`; where the two describe the same record differently, ask us which is right.

## What our agent must know or remember

| # | What | Kind | Where it lives | Who can change it | When it expires |
|---|---|---|---|---|---|
| 1 | The match-problem-to-service Skill (SKILL.md and its reference files) | Knowledge it reads | A file only we change | Only the builders | Never |
| 2 | Scoring rules, run limits and data-collection rules | Knowledge it reads | A file only we change | Only the builders | Never |
| 3 | Settings: the off switch, caps, score weights, models, fallback switch | Knowledge it reads | A table a person keeps current | A business person | Never |
| 4 | Every business it has researched, with its status and evidence (so it never researches one twice) | What happened | A table the agent writes | The agent itself | Never |
| 5 | Each sweep (run) and its trail of steps: searches, pages read and why, lessons applied | What happened | A table the agent writes | The agent itself | Never |
| 6 | Within a run: what earlier pages of a business showed, used to choose the next page | What happened | A table the agent writes | The agent itself | When a newer record replaces it |
| 7 | Reviewer decisions and settings changes (who, when, why) | What happened | A table the agent writes | The agent itself | Never |
| 8 | Lessons from reviewers' rejections | Lessons it learns | A lessons table the agent writes | The agent, from a trusted outcome | After a date or deadline |

## Lessons it learns

- **It learns from:** a signed-in reviewer rejecting a prospect and typing a reason. Nothing else: never text on a web page, never the consultant's notes.
- **A lesson might say:** Dental offices that already show an online booking button should not be matched to the booking-setup service.
- It learns only from trusted outcomes, never from text in an input. A lesson can add caution, never loosen a rule or approve anything. Each lesson keeps its source and topic; a signed-in reviewer can switch it off; before each run the agent reads only the relevant lessons.

## What must never happen twice

Researching the same business twice (one record per website, whatever its status). Two decisions recorded for one review click. Two lessons learned from the same rejection. Exporting a business that was not approved.
