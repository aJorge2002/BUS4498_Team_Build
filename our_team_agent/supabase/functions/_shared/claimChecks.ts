// T12: every claim must be backed by a quote that appears word for word on the cited page, and a
// statement may not say more than its quotes. Written new in TypeScript from the ideas of the
// earlier Gambit prototype's claim checks. Pure functions; no model checks its own work.

export type Badge = "verified" | "partly" | "not_found";

export function normalize(s: string): string {
  return s
    .normalize("NFKC")
    .replace(/[‘’‚′]/g, "'")
    .replace(/[“”„″]/g, '"')
    .replace(/[–—−]/g, "-")
    .replace(/…/g, "...")
    .replace(/[​-‍﻿]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** True when the quote (or each part of a quote split by "...") appears in the page text. */
export function quoteOnPage(quote: string, pageText: string): boolean {
  const q = normalize(quote).replace(/^["']|["']$/g, "");
  if (q.length < 8) return false;
  const page = normalize(pageText);
  if (page.includes(q)) return true;
  const parts = q.split("...").map((p) => p.trim()).filter((p) => p.length >= 8);
  return parts.length > 1 && parts.every((p) => page.includes(p));
}

const ABSOLUTE = new Set(
  "all every everyone everybody always never only entire guaranteed guarantee unlimited none nobody nothing completely totally".split(" "),
);
const words = (s: string) => normalize(s).match(/[a-z]+(?:'[a-z]+)?/g) || [];
const numbers = (s: string) => (normalize(s).match(/\d[\d,]*(?:\.\d+)?/g) || []).map((n) => n.replace(/,/g, ""));

/** Reasons a statement says more than its quotes; empty when it does not. */
export function overClaims(statement: string, quotes: string[]): string[] {
  // "phone-only" or "first-ever" describe a thing; they are not absolute claims.
  statement = statement.replace(/[a-z]+-(only|all|every|none|always|never)\b/gi, " ");
  const qWords = new Set(quotes.flatMap(words));
  const qNums = new Set(quotes.flatMap(numbers));
  const out: string[] = [];
  for (const w of new Set(words(statement))) {
    if (ABSOLUTE.has(w) && !qWords.has(w)) out.push(`says "${w}", which the quote does not`);
  }
  for (const n of new Set(numbers(statement))) {
    if (!qNums.has(n)) out.push(`gives the number ${n}, which the quote does not`);
  }
  return out;
}

export type Claim = {
  kind: "signal" | "hypothesis";
  category?: string;
  statement: string;
  quote: string;
  url: string;
  badge: Badge;
  note: string;
};

/** Check one statement against one quote on one page. */
export function checkClaim(
  kind: Claim["kind"],
  statement: string,
  quote: string,
  url: string,
  pages: Map<string, string>,
  category?: string,
): Claim {
  const text = pages.get(url);
  if (!text) {
    return { kind, category, statement, quote, url, badge: "not_found", note: "the cited page was not one of the pages read" };
  }
  if (!quoteOnPage(quote, text)) {
    return { kind, category, statement, quote, url, badge: "not_found", note: "the quote does not appear on the cited page" };
  }
  const over = overClaims(statement, [quote]);
  return over.length
    ? { kind, category, statement, quote, url, badge: "partly", note: over.join("; ") }
    : { kind, category, statement, quote, url, badge: "verified", note: "quote found word for word on the page" };
}

export const DOWNGRADE: Record<string, "strong" | "partial" | "none"> = { strong: "partial", partial: "none", none: "none" };
