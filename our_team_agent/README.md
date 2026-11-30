# Gambit agent (`our_team_agent`)

## System goal (version 1, narrowed)

For one independent consultant, turn **one industry + one city + the consultant's own list of services** into a ranked list of **at most 10** local businesses that may need those services. The agent reads **at most 3 public pages** of each business's official website, backs every finding with an exact quote and its link, and hands every proposal to a person, who approves, edits or rejects it before anything is exported to Excel.

## Who is better off

Independent consultants who sell services to local businesses. Today they spend hours per prospect on manual web searches and reading websites; Gambit gives them a checked short list in minutes.

## Legal and ethical limits (from Dr. Wu's Milestone 1 feedback)

- Official APIs (Tavily, OpenStreetMap) and **official business websites whose robots.txt allows access**. Public pages only; GET requests only.
- **No LinkedIn, GitHub or personal-profile scanning.** The consultant types or uploads their own services.
- **Business-level contacts only:** general email, main phone, contact page.
- **No outreach.** Gambit never contacts a business. Any future outreach by the consultant must follow CAN-SPAM.
- Full rules: [docs/data-collection-rules.md](docs/data-collection-rules.md).

## Where things are

- Workflow and tasks: [agent/workflow-of-tasks.md](agent/workflow-of-tasks.md), [agent/task-summary.md](agent/task-summary.md), [agent/task-specs/](agent/task-specs/)
- The Skill: [agent/skills/match-problem-to-service/SKILL.md](agent/skills/match-problem-to-service/SKILL.md)
- Plans (they win over the specs where they differ): [runtime/](runtime/)
- Website: [index.html](index.html), [app.js](app.js), [styles.css](styles.css), [config.js](config.js)
- Backend: [supabase/migrations/](supabase/migrations/), [supabase/functions/agent/](supabase/functions/agent/)
- Reference rules: [docs/](docs/)
