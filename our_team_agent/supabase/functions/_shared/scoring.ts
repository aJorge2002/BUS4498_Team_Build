// T14 and T15: scoring and ranking in code (docs/scoring-rules.md). Same evidence, same score.
import type { Claim } from "./claimChecks.ts";

export const CRITERIA = ["likely_need", "potential_value", "connection_potential", "contact_ease", "consultant_fit"] as const;
export type Criterion = typeof CRITERIA[number];
export type Weights = Record<Criterion, number>;
export const DEFAULT_WEIGHTS: Weights = {
  likely_need: 30, potential_value: 20, connection_potential: 15, contact_ease: 15, consultant_fit: 20,
};
export const CRITERION_LABEL: Record<Criterion, string> = {
  likely_need: "Likely need", potential_value: "Potential value", connection_potential: "Connection potential",
  contact_ease: "Contact ease", consultant_fit: "Consultant fit",
};

export function validWeights(w: unknown): w is Weights {
  if (!w || typeof w !== "object") return false;
  const o = w as Record<string, unknown>;
  let sum = 0;
  for (const c of CRITERIA) {
    const v = o[c];
    if (typeof v !== "number" || !Number.isFinite(v) || v < 5 || v > 50) return false;
    sum += v;
  }
  return Math.abs(sum - 100) < 0.001;
}

export type ScoreInput = {
  pagesRead: number;
  claims: Claim[];
  sizeHintsVerified: number;
  cityNamed: boolean;
  industryMatch: boolean;
  contacts: { email: string | null; phone: string | null; page: string | null };
  matchStrength: "strong" | "partial" | "none";
};
export type ScoreResult =
  | { ok: true; scores: Record<Criterion, { score: number; why: string }>; total: number }
  | { ok: false; reason: string };

const NEED = new Set(["growth", "gap", "customer_pain"]);
const bucket = (n: number) => (n >= 3 ? 4 : n === 2 ? 3 : n === 1 ? 2 : 0);

export function scoreOpportunity(x: ScoreInput, weights: Weights): ScoreResult {
  const signals = x.claims.filter((c) => c.kind === "signal");
  const verifiedAny = x.claims.filter((c) => c.badge === "verified");
  if (x.pagesRead === 0) return { ok: false, reason: "can't score: no public page could be read" };
  if (verifiedAny.length === 0) return { ok: false, reason: "can't score: no claim could be verified on the page" };

  const needVerified = signals.filter((c) => NEED.has(c.category || "") && c.badge === "verified").length;
  const needPartly = signals.filter((c) => NEED.has(c.category || "") && c.badge === "partly").length;
  const needCount = needVerified + Math.floor(needPartly / 2);
  const likely = bucket(needCount);
  const fit = x.matchStrength === "strong" ? 4 : x.matchStrength === "partial" ? 2 : 0;
  if (fit === 0 && likely === 0) return { ok: false, reason: "can't score: no service fits and no need is shown" };

  const value = x.sizeHintsVerified >= 3 ? 4 : x.sizeHintsVerified === 2 ? 3 : x.sizeHintsVerified === 1 ? 2 : 1;
  const conn = x.cityNamed && x.industryMatch ? 4 : x.cityNamed || x.industryMatch ? 2 : 0;
  const ch = [x.contacts.email, x.contacts.phone, x.contacts.page].filter(Boolean).length;
  const contact = ch === 3 ? 4 : ch === 2 ? 3 : (x.contacts.email || x.contacts.phone) ? 2 : x.contacts.page ? 1 : 0;

  const scores: Record<Criterion, { score: number; why: string }> = {
    likely_need: { score: likely, why: `${needVerified} verified need signal(s)${needPartly ? `, ${needPartly} partly supported` : ""}` },
    potential_value: { score: value, why: `${x.sizeHintsVerified} verified size hint(s)` },
    connection_potential: {
      score: conn,
      why: `${x.cityNamed ? "the pages name the city" : "the pages do not name the city"}; ${x.industryMatch ? "in the sweep's industry" : "industry not confirmed on the pages"}`,
    },
    contact_ease: {
      score: contact,
      why: [x.contacts.email && "role email", x.contacts.phone && "main phone", x.contacts.page && "contact page"].filter(Boolean).join(", ") || "no business contact found",
    },
    consultant_fit: { score: fit, why: `match ${x.matchStrength} after claim checks and lessons` },
  };
  let total = 0;
  for (const c of CRITERIA) total += (scores[c].score / 4) * weights[c];
  return { ok: true, scores, total: Math.round(total * 10) / 10 };
}

export type Rankable = { id: string; business_name: string; total_score: number | null; scores: Record<string, { score: number }> | null };

/** Highest total first; ties: likely need, then contact ease, then name. Held (no total) go last, unranked. */
export function rank<T extends Rankable>(items: T[]): (T & { rank: number | null })[] {
  const scored = items.filter((i) => i.total_score !== null);
  const held = items.filter((i) => i.total_score === null);
  scored.sort((a, b) =>
    (b.total_score! - a.total_score!) ||
    ((b.scores?.likely_need?.score ?? 0) - (a.scores?.likely_need?.score ?? 0)) ||
    ((b.scores?.contact_ease?.score ?? 0) - (a.scores?.contact_ease?.score ?? 0)) ||
    a.business_name.localeCompare(b.business_name)
  );
  return [...scored.map((s, i) => ({ ...s, rank: i + 1 })), ...held.map((h) => ({ ...h, rank: null }))];
}
