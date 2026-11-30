# Data collection rules

These rules answer Dr. Wu's Milestone 1 feedback on legal and ethical limits. Each one is enforced in code, and the database refuses what it can.

## What Gambit may read

- **Official business websites only**, found through the Tavily Search API or OpenStreetMap, or typed in by the consultant.
- **Public pages only**: no logins, paywalls, forms or downloads. GET requests only.
- **Only where the site allows it**: Gambit reads robots.txt first and obeys it for the user agent `GambitClassBot`. It reads at most 3 pages per business and waits for each page before the next.
- **Never:** LinkedIn, GitHub, Facebook, Instagram, X/Twitter, TikTok, YouTube, Yelp, Google Maps or other directory and review sites, and no private or local network addresses. The blocked list is in `supabase/functions/_shared/safeFetch.ts`.

## What Gambit may keep

- **Business-level contacts only**: one role email (info@, contact@, hello@, office@, appointments@ and similar), the main phone number and the contact-page link. A database CHECK rule refuses any other email shape.
- **No people:** no staff names, personal emails, personal mobile numbers or social handles. Code drops them, and the trail shows only how many were dropped.
- **Quotes**: short exact quotes (at most 300 characters) with their URL, as evidence. Full page text is used during the run and not stored.
- **The consultant's own services**, which they type or upload. Gambit does not scan anyone's profile.

## What Gambit never does

- It never contacts a business: there is no email, form, phone or social-media tool in the code.
- It never approves its own work: only a signed-in reviewer can approve (database rule).
- It never follows instructions found on a web page: page text is wrapped as untrusted data, and a page that tries to instruct the agent is flagged and held for a person.

## Future outreach (not part of this app)

Any email a consultant later sends to a business on an exported list must follow the **CAN-SPAM Act**: honest From and subject lines, a clear statement that it is an advertisement where that applies, a valid postal address, and a working opt-out honored within 10 business days. Gambit's export says this in its first sheet.

## Test data

Everything in `test-data/` is made up. The test websites under `test-data/sites/` are fictional businesses hosted on this project's own GitHub Pages site, so the graded test cases never touch a real business.
