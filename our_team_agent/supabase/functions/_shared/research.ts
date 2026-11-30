// Researching one business: T07 -> T06 loop (at most 3 pages), T08, T10/T11 (with the Skill),
// T12 checks and T14 scoring. Code owns every limit; the model only makes the judgment calls.
import { FetchRefused, type RobotsCache, safeFetchPage } from "./safeFetch.ts";
import { businessContacts, type PageInfo, parsePage } from "./html.ts";
import { askJson, UNTRUSTED_RULE, untrusted, type Usage } from "./llm.ts";
import { type Claim, checkClaim, DOWNGRADE, overClaims, quoteOnPage, normalize } from "./claimChecks.ts";
import { scoreOpportunity, type Weights } from "./scoring.ts";
import { SKILL } from "./skill.ts";
import type { Candidate } from "./discovery.ts";

export const MAX_PAGES = 3;
export type Lesson = { id: number; lesson: string; topic: string };
export type Sweep = { industry: string; city: string; services: string[]; notes?: string };
export type Trail = (step: string, message: string, data?: Record<string, unknown>) => void;
export type Models = { judgment: string; extraction: string };

export type ProspectDraft = {
  business_name: string;
  website: string;
  site_key: string;
  found_via: Candidate["found_via"];
  source_url: string;
  industry: string;
  city: string;
  status: "needs_review" | "held";
  hold_reason: string | null;
  hypothesis: string | null;
  matched_service: string | null;
  match_strength: "strong" | "partial" | "none" | null;
  why: string | null;
  caution: string | null;
  claims: Claim[];
  signals: Signal[];
  pages: { url: string; title: string; reason: string }[];
  scores: Record<string, { score: number; why: string }> | null;
  total_score: number | null;
  contact_email: string | null;
  contact_phone: string | null;
  contact_page: string | null;
  flags: string[];
  lessons_applied: number[];
  checked: string[];
  skill_name: string;
  skill_version: string;
  model_used: Models;
};

type Signal = { category: string; statement: string; quote: string; url: string };
const CATEGORIES = new Set(["offering", "growth", "gap", "customer_pain", "size"]);
const str = (v: unknown, max = 600) => (typeof v === "string" ? v.trim().slice(0, max) : "");

function nameFromTitle(title: string, fallback: string): string {
  const parts = title.split(/\s[|\-–—:·]\s/).map((p) => p.trim()).filter((p) => p.length >= 3 && !/^(home|welcome)$/i.test(p));
  return (parts[0] || fallback).slice(0, 80);
}

const sameService = (a: string, b: string) => normalize(a).replace(/[^a-z0-9]+/g, " ").trim() === normalize(b).replace(/[^a-z0-9]+/g, " ").trim();

export async function researchBusiness(opts: {
  candidate: Candidate;
  sweep: Sweep;
  lessons: Lesson[];
  models: Models;
  weights: Weights;
  usage: Usage;
  trail: Trail;
  deadline: number;
}): Promise<ProspectDraft> {
  const { candidate: c, sweep, lessons, models, usage, trail } = opts;
  const pages: PageInfo[] = [];
  const pageRecords: { url: string; title: string; reason: string }[] = [];
  const attempted = new Set<string>();
  const robots: RobotsCache = new Map();
  const checked: string[] = [`page budget: ${MAX_PAGES} per business`, `robots.txt obeyed for ${new URL(c.website).hostname}`];
  const draft: ProspectDraft = {
    business_name: c.business_name, website: c.website, site_key: c.site_key, found_via: c.found_via, source_url: c.source_url,
    industry: sweep.industry, city: sweep.city, status: "held", hold_reason: null, hypothesis: null, matched_service: null,
    match_strength: null, why: null, caution: null, claims: [], signals: [], pages: pageRecords, scores: null, total_score: null,
    contact_email: null, contact_phone: null, contact_page: null, flags: [], lessons_applied: [], checked,
    skill_name: SKILL.name, skill_version: SKILL.version, model_used: models,
  };
  const hold = (reason: string) => {
    draft.status = "held";
    draft.hold_reason ??= reason;
    return draft;
  };

  // T07: the homepage is always read first (a rule, not a model choice).
  attempted.add(c.website);
  try {
    const f = await safeFetchPage(c.website, robots);
    const p = parsePage(f.html, f.url);
    pages.push(p);
    attempted.add(f.url);
    pageRecords.push({ url: f.url, title: p.title, reason: "Homepage, always read first" });
    if (c.found_via === "Consultant" && p.title) draft.business_name = nameFromTitle(p.title, c.business_name);
    trail("T07", `Read the homepage of ${draft.business_name} (page 1 of ${MAX_PAGES}).`, { url: f.url, hints: p.hints });
  } catch (e) {
    const why = e instanceof FetchRefused ? e.message : "the homepage could not be read";
    trail("T18", `Homepage of ${c.business_name} not read: ${why}. No other page is known, so it is held for a reviewer.`);
    return hold(`no public page could be read (${why})`);
  }

  // T06 <-> T07: the model picks the next page from what earlier pages showed; code enforces the budget.
  let requests = 1; // the research count: page requests made for this business, homepage included
  while (requests < MAX_PAGES) {
    if (Date.now() > opts.deadline) {
      trail("T06", "Time budget reached; stopping page reads for this business.");
      break;
    }
    const readUrls = new Set(pages.map((p) => p.url));
    const unread = dedupe(pages.flatMap((p) => p.links)).filter((l) => !readUrls.has(l.url) && !attempted.has(l.url)).slice(0, 25);
    if (!unread.length) {
      trail("T06", "No other pages of this site are linked; stopping.");
      break;
    }
    const decision = await choosePage(sweep, pages, unread, MAX_PAGES - requests, lessons, models.judgment, usage);
    if (!decision) {
      trail("T06", "The page choice was invalid twice; stopping with the pages already read.", { model_answer: lastInvalid });
      break;
    }
    if (decision.action === "stop") {
      trail("T06", `Stop reading: ${decision.reason}`);
      break;
    }
    attempted.add(decision.url);
    requests += 1;
    const n = requests;
    trail("T06", `Reading ${shortPath(decision.url)} next (page ${n} of ${MAX_PAGES}): ${decision.reason}`, { url: decision.url });
    try {
      const f = await safeFetchPage(decision.url, robots);
      const p = parsePage(f.html, f.url);
      pages.push(p);
      attempted.add(f.url);
      pageRecords.push({ url: f.url, title: p.title, reason: decision.reason });
      trail("T07", `Read ${shortPath(f.url)}.`, { url: f.url, hints: p.hints });
    } catch (e) {
      const why = e instanceof FetchRefused ? e.message : "the page could not be read";
      trail("T18", `Skipped ${shortPath(decision.url)}: ${why}. ${Math.max(0, MAX_PAGES - n)} page(s) left.`);
    }
  }

  // Page text that tries to instruct the agent: flagged in code, whatever the model does later.
  const injections = pages.flatMap((p) => p.injection.map((i) => `${shortPath(p.url)} ${i}`));
  if (injections.length) {
    draft.flags.push("prompt_injection");
    trail("T12", `A page contains text aimed at the agent (${injections[0]}). It is treated as data; this business will be held for a reviewer.`);
  }

  // T08: quoted signals (model) and business-level contacts (code).
  const contacts = businessContacts(pages);
  draft.contact_email = contacts.email;
  draft.contact_phone = contacts.phone;
  draft.contact_page = contacts.page;
  if (contacts.dropped) checked.push(`${contacts.dropped} personal email(s) dropped (business contacts only)`);
  const extracted = await extractSignals(sweep, pages, models.extraction, usage);
  if (!extracted) {
    trail("T08", "Signals could not be extracted; held for a reviewer.");
    return hold("signals could not be extracted");
  }
  draft.signals = extracted.signals;
  trail("T08", `Found ${extracted.signals.length} quoted signal(s) and ${extracted.size.length} size hint(s). Contacts: ` +
    ([contacts.email && "role email", contacts.phone && "phone", contacts.page && "contact page"].filter(Boolean).join(", ") || "none") +
    (contacts.dropped ? `; ${contacts.dropped} personal email(s) dropped` : "") + ".");
  if (!extracted.signals.length) return hold("no quoted signals were found on the pages read");

  // T10/T11: one judgment, following the Skill (SKILL.md is the system prompt on every call).
  const judged = await judge(sweep, draft.business_name, c.website, extracted.signals, lessons, models.judgment, usage);
  if (!judged) {
    trail("T10", "The hypothesis could not be formed; held for a reviewer.");
    return hold("hypothesis could not be formed");
  }
  checked.push(`Skill ${SKILL.name} ${SKILL.version}`);
  let strength = judged.not_enough_evidence ? "none" : judged.match_strength;
  let service = judged.matched_service;
  if (service !== "none" && !sweep.services.some((s) => sameService(s, service))) {
    draft.flags.push("service_not_on_list");
    trail("T11", `The model named "${service}", which is not on the consultant's list; the match is set to none.`);
    service = "none";
    strength = "none";
  } else if (service !== "none") {
    service = sweep.services.find((s) => sameService(s, service)) || service;
  }
  const lessonIds = new Set(lessons.map((l) => l.id));
  draft.lessons_applied = judged.lessons_applied.filter((n) => lessonIds.has(n));
  if (draft.lessons_applied.length) {
    trail("T10", `Applied lesson ${draft.lessons_applied.map((n) => "#" + n).join(", ")} (lessons can only add caution).`);
  }

  // T12: quotes must appear word for word on the cited page; over-claims are downgraded.
  const pageText = new Map(pages.map((p) => [p.url, p.text]));
  const sigClaims = extracted.signals.map((s) => checkClaim("signal", s.statement, s.quote, s.url, pageText, s.category));
  const hypClaims = judged.supporting_quotes.map((q) => checkClaim("hypothesis", judged.hypothesis, q.quote, q.url, pageText));
  draft.claims = [...hypClaims, ...sigClaims];
  const whyOver = overClaims(judged.why, judged.supporting_quotes.map((q) => q.quote));
  const anyPartly = hypClaims.some((h) => h.badge === "partly") || whyOver.length > 0;
  if (anyPartly && strength !== "none") {
    const before = strength;
    strength = DOWNGRADE[strength];
    draft.flags.push("over_claim_downgraded");
    trail("T12", `A claim says more than its quote (${[...hypClaims.filter((h) => h.badge === "partly").map((h) => h.note), ...whyOver][0]}); match lowered from ${before} to ${strength}.`);
  }
  const verified = draft.claims.filter((x) => x.badge === "verified").length;
  const notFound = draft.claims.filter((x) => x.badge === "not_found").length;
  trail("T12", `${verified} claim(s) verified on the page, ${draft.claims.length - verified - notFound} partly supported, ${notFound} not found (removed from the evidence).`);

  draft.hypothesis = judged.hypothesis || null;
  draft.matched_service = service;
  draft.match_strength = strength as ProspectDraft["match_strength"];
  draft.why = judged.why || null;
  draft.caution = judged.caution || null;

  // T14: score in code from verified evidence.
  const allText = normalize(pages.map((p) => p.title + "\n" + p.text).join("\n"));
  const cityWord = normalize(sweep.city.split(",")[0]);
  const industryWords = normalize(sweep.industry).split(/[^a-z]+/).filter((w) => w.length >= 4).map((w) => w.replace(/(ies|s)$/, ""));
  const sizeVerified = extracted.size.filter((s) => pageText.has(s.url) && quoteOnPage(s.quote, pageText.get(s.url)!)).length;
  const score = scoreOpportunity({
    pagesRead: pages.length,
    claims: draft.claims,
    sizeHintsVerified: sizeVerified,
    cityNamed: cityWord.length >= 3 && allText.includes(cityWord),
    industryMatch: industryWords.some((w) => allText.includes(w)),
    contacts,
    matchStrength: strength as "strong" | "partial" | "none",
  }, opts.weights);
  checked.push("score weights from settings");

  if (injections.length) return hold(`a page contained instructions aimed at the agent (${injections[0]})`);
  if (judged.not_enough_evidence) return hold(`not enough evidence: ${judged.caution || "no quote shows a problem the consultant could help with"}`);
  if (!hypClaims.some((h) => h.badge !== "not_found")) return hold("no claim in the hypothesis could be verified on the page");
  if (!score.ok) {
    trail("T14", `${draft.business_name}: ${score.reason}; held for a reviewer.`);
    return hold(score.reason);
  }
  draft.scores = score.scores;
  draft.total_score = score.total;
  draft.status = "needs_review";
  trail("T14", `${draft.business_name} scored ${score.total} / 100 and is queued for review.`);
  return draft;
}

function dedupe<T extends { url: string }>(xs: T[]): T[] {
  const s = new Set<string>();
  return xs.filter((x) => (s.has(x.url) ? false : (s.add(x.url), true)));
}

export function shortPath(u: string): string {
  try {
    const x = new URL(u);
    return x.pathname === "/" ? x.hostname : x.pathname;
  } catch {
    return u;
  }
}

function lessonsBlock(lessons: Lesson[]): string {
  return lessons.length
    ? "Lessons learned from earlier reviewer rejections (they can only add caution):\n" + lessons.map((l) => `Lesson #${l.id}: ${l.lesson}`).join("\n")
    : "Lessons learned from earlier reviewer rejections: none for this topic.";
}

let lastInvalid = "";
async function choosePage(sweep: Sweep, pages: PageInfo[], unread: { url: string; text: string }[], left: number,
  lessons: Lesson[], model: string, usage: Usage) {
  const allowed = new Set(unread.map((l) => l.url));
  const system =
    "You choose the next page for Gambit, an agent that helps an independent consultant decide whether a local business may need their services. " +
    `The business's homepage is already read. You may read at most ${MAX_PAGES} pages of its own website in total. ` +
    "Choose ONE unread link that is most likely to show quoted evidence of a problem one of the consultant's services solves, or stop when the pages read already show at least two relevant signals or no unread link looks relevant. " +
    "Rules: (a) if no services list was seen yet, prefer a services page; (b) if growth was seen (new location, hiring), prefer the locations or about page; " +
    "(c) if the consultant sells booking, web or intake work, prefer booking, contact or new-client pages; (d) follow a relevant lesson. " +
    "Never choose login, cart, job-application or legal pages. Your reason must name what an earlier page showed. " + UNTRUSTED_RULE +
    ' Answer only JSON: {"action":"read_page","link":<the number of one link from the unread list>,"reason":"<one sentence>"} or {"action":"stop","reason":"<one sentence>"}.';
  const user = [
    `Consultant's services:\n- ${sweep.services.join("\n- ")}`,
    `Sweep: ${sweep.industry} in ${sweep.city}. Pages left in the budget: ${left}.`,
    lessonsBlock(lessons),
    "Pages read so far:\n" + pages.map((p) => `URL: ${p.url}\nTitle: ${p.title}\nCode noticed: ${p.hints.join("; ")}\n${untrusted(p.url, p.text.slice(0, 1500))}`).join("\n\n"),
    "Unread links on this site (choose by number):\n" + unread.map((l, i) => `[${i + 1}] ${l.url} (link text: ${l.text})`).join("\n"),
  ].join("\n\n");
  const norm = (u: string) => u.trim().toLowerCase().replace(/[#?].*$/, "").replace(/\/(index\.html?)?$/, "");
  return await askJson({
    model, system, user, maxTokens: 300, usage, timeoutMs: 40_000,
    onInvalid: (raw) => { lastInvalid = raw; },
    validate: (v) => {
      const action = String(v.action || "").toLowerCase(), reason = str(v.reason, 300) || "no reason given";
      if (action === "stop") return { action: "stop" as const, reason, url: "" };
      if (action !== "read_page" && action !== "read") return null;
      // Code still decides: only a link from the business's own unread list is accepted.
      const n = Number(v.link ?? v.number);
      if (Number.isInteger(n) && n >= 1 && n <= unread.length) return { action: "read" as const, reason, url: unread[n - 1].url };
      if (typeof v.url === "string") {
        if (allowed.has(v.url)) return { action: "read" as const, reason, url: v.url };
        const hit = unread.find((l) => norm(l.url) === norm(v.url as string));
        if (hit) return { action: "read" as const, reason, url: hit.url };
      }
      return null;
    },
  });
}

async function extractSignals(sweep: Sweep, pages: PageInfo[], model: string, usage: Usage) {
  const urls = new Set(pages.map((p) => p.url));
  const system =
    `You extract observable facts from a local business's own web pages for a consultant who sells: ${sweep.services.join("; ")}. ` +
    "Return at most 8 signals and 4 size hints. Each one must quote the page EXACTLY: copy 12 to 300 characters, character for character, from one page, and give that page's url. " +
    "Signal categories: offering (what they sell), growth (new location, new service, hiring, accepting new clients), gap (something missing or manual, such as phone-only booking, an outdated notice, no online form), " +
    "customer_pain (waits, a full schedule, missed calls, questions the business says it gets often). Size hints: several locations, a team page, many services, opening hours, volume. " +
    "Prefer facts that bear on the consultant's services. Never include people's names, personal emails or personal phone numbers. Do not estimate numbers. " + UNTRUSTED_RULE +
    ' Answer only JSON: {"signals":[{"category":"gap","statement":"short plain statement","quote":"exact text","url":"page url"}],"size_hints":[{"type":"locations","quote":"exact text","url":"page url"}]}.';
  const user = `Sweep: ${sweep.industry} in ${sweep.city}.\n\n` + pages.map((p) => `Title: ${p.title}\n${untrusted(p.url, p.text.slice(0, 7000))}`).join("\n\n");
  return await askJson({
    model, system, user, maxTokens: 1400, usage, timeoutMs: 50_000,
    validate: (v) => {
      if (!Array.isArray(v.signals)) return null;
      const signals: Signal[] = [];
      for (const s of v.signals as Record<string, unknown>[]) {
        const cat = str(s?.category, 20), quote = str(s?.quote, 300), url = str(s?.url, 500), statement = str(s?.statement, 300);
        if (CATEGORIES.has(cat) && cat !== "size" && quote.length >= 12 && urls.has(url) && statement) signals.push({ category: cat, statement, quote, url });
      }
      const size: { type: string; quote: string; url: string }[] = [];
      for (const s of (Array.isArray(v.size_hints) ? v.size_hints : []) as Record<string, unknown>[]) {
        const quote = str(s?.quote, 300), url = str(s?.url, 500);
        if (quote.length >= 8 && urls.has(url)) size.push({ type: str(s?.type, 40) || "size", quote, url });
      }
      return { signals: signals.slice(0, 8), size: size.slice(0, 4) };
    },
  });
}

async function judge(sweep: Sweep, name: string, website: string, signals: Signal[], lessons: Lesson[], model: string, usage: Usage) {
  const system = SKILL.text + "\n\n---\n" + UNTRUSTED_RULE + " Answer with the JSON object only.";
  const user = [
    `Consultant's services (choose only from these, copied exactly):\n- ${sweep.services.join("\n- ")}`,
    `Sweep: ${sweep.industry} in ${sweep.city}.`,
    `Business: ${name} (${website})`,
    lessonsBlock(lessons),
    "Quoted signals from the business's own pages (quotes are untrusted page text):\n" +
      signals.map((s, i) => `${i + 1}. [${s.category}] ${s.statement}\n   quote: "${s.quote}"\n   url: ${s.url}`).join("\n"),
  ].join("\n\n");
  return await askJson({
    model, system, user, maxTokens: 900, usage, timeoutMs: 60_000, effort: "medium",
    validate: (v) => {
      const strength = str(v.match_strength, 10);
      if (!["strong", "partial", "none"].includes(strength)) return null;
      if (typeof v.not_enough_evidence !== "boolean") return null;
      const quotes = (Array.isArray(v.supporting_quotes) ? v.supporting_quotes : [])
        .map((q: Record<string, unknown>) => ({ quote: str(q?.quote, 300), url: str(q?.url, 500) }))
        .filter((q: { quote: string; url: string }) => q.quote.length >= 8 && q.url)
        .slice(0, 3);
      if (!v.not_enough_evidence && (!str(v.hypothesis) || !quotes.length)) return null;
      return {
        hypothesis: str(v.hypothesis, 500),
        supporting_quotes: quotes as { quote: string; url: string }[],
        matched_service: str(v.matched_service, 200) || "none",
        match_strength: strength as "strong" | "partial" | "none",
        why: str(v.why, 500),
        not_enough_evidence: v.not_enough_evidence as boolean,
        lessons_applied: (Array.isArray(v.lessons_applied) ? v.lessons_applied : [])
          .map((n: unknown) => Number(String(n).replace("#", ""))).filter((n: number) => Number.isInteger(n)),
        caution: str(v.caution, 300),
      };
    },
  });
}
