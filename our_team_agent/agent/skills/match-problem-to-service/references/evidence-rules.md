# Evidence rules

## Signal categories (from task T08)

| Category | What it means | Counts as a problem? |
|---|---|---|
| `gap` | Something visibly missing or broken on the site: no online booking, an outdated notice, a phone-only process, a missing services list | Yes |
| `customer_pain` | The business itself mentions waits, missed calls, full schedules, frequent questions | Yes |
| `growth` | A new location, new services, hiring, "accepting new clients" | Yes, as pressure that a process may not keep up with |
| `offering` | What the business sells | No: context only |
| `size` | Several locations, a team page, many services | No: context only |

## Turning quotes into one problem

1. Prefer a problem shown by **two or more** quotes, or by one `gap` or `customer_pain` quote that states it directly.
2. A `growth` quote alone supports only a hedged hypothesis ("may be stretching its front desk").
3. Write what the quote shows, not what you imagine behind it. "The site asks patients to call to book" is evidence; "they are losing patients" is not.
4. Use "may", "appears" or "suggests" whenever the quote is indirect.
5. Never use the words all, every, always, never, only or guaranteed unless the quote itself uses them. Never add a number that is not in a quote. Code flags these as over-claims and downgrades the match.

## When to say not enough evidence

- Only `offering` and `size` quotes, with no problem shown.
- Quotes about something no listed service could address.
- Quotes that contradict each other on the key point.
