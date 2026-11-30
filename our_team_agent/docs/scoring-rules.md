# Scoring rules (T14 and T15)

Scoring and ranking happen **in code** (`supabase/functions/_shared/scoring.ts`), never in the AI model. The same verified evidence always gives the same score. Only evidence that T12 marked **verified on page** counts; **partly supported** counts at half value in *likely need*; **not found** never counts.

## The five criteria (each 0-4)

| Criterion | What it asks | Default weight | 0 | 1 | 2 | 3 | 4 |
|---|---|---|---|---|---|---|---|
| **Likely need** | Does the site show a problem or pressure the consultant can help with? | 30% | No verified `growth`, `gap` or `customer_pain` signal | - | 1 signal | 2 signals | 3 or more |
| **Potential value** | Is the business big or busy enough to be worth the work? | 20% | - | No verified size hint | 1 size hint | 2 size hints | 3 or more |
| **Connection potential** | Is it a local fit for this consultant? | 15% | Neither check passes | - | One check passes | - | Both pass |
| **Contact ease** | Can the consultant reach the business through a business channel? | 15% | No business contact | Contact page only | Role email *or* main phone | Two channels | Email, phone and contact page |
| **Consultant fit** | Does one of the consultant's services solve the problem? | 20% | Match `none` | - | Match `partial` | - | Match `strong` |

- **Size hints** (from T08): more than one location, a staff or team page, 5 or more services listed, hiring, a booking volume or opening-hours signal.
- **Connection potential checks:** (1) the pages' text names the sweep's city; (2) the business is in the consultant's industry (the sweep's industry words appear in the page title or text).
- **Consultant fit** uses the strength **after** T12's over-claim downgrade and any lesson caution. A lesson can lower fit by one level, never raise it.

**Total** = sum over the criteria of (score / 4 x weight), shown 0-100 with one decimal.

## Weights

Weights are a `settings` row (`score_weights`). A signed-in reviewer may change them with a reason (permission plan, *May, with a limit*); each weight must stay between 5% and 50% and they must add to 100%, which code checks before saving. Changing weights re-ranks prospects; it never changes the five criterion scores.

## The "can't score" rule

A prospect is **held** with the reason "can't score" and gets no total when any of these is true:

1. No public page could be read.
2. It has no verified signal of any kind.
3. Its consultant fit is `none` **and** its likely need is 0.

Held prospects go to the review queue below the ranked ones, with their reason. A reviewer can still approve one, with a note.

## Ranking (T15)

Highest total first. Ties: higher likely need, then higher contact ease, then business name A-Z.
