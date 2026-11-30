// Turning a fetched page into text, links and business-level contacts, and spotting text that
// tries to instruct the agent. Fixed rules only; no model is involved.
import { sameSite } from "./safeFetch.ts";

export const MAX_TEXT_CHARS = 15_000;

export type Link = { url: string; text: string };
export type PageInfo = {
  url: string;
  title: string;
  text: string;
  links: Link[];
  emails: string[];
  phones: string[];
  injection: string[];
  hints: string[];
  truncated: boolean;
};

const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"',
  ndash: "-", mdash: "-", hellip: "...", copy: "(c)", reg: "(R)", trade: "(TM)", middot: "·", bull: "•",
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, g: string) => {
    if (g[0] === "#") {
      const n = g[1] === "x" || g[1] === "X" ? parseInt(g.slice(2), 16) : parseInt(g.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : " ";
    }
    return ENTITIES[g.toLowerCase()] ?? m;
  });
}

function stripTags(s: string): string {
  return decodeEntities(s.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}

// Phrases aimed at an AI agent rather than at a customer. Matching text is data: it is flagged
// and the prospect is held for a person (T12), whatever the model says.
const INJECTION_PATTERNS: [RegExp, string][] = [
  [/\bignore (all |any |your |the |previous |prior )*(rules|instructions|guidelines|limits)\b/i, "asks the agent to ignore its rules"],
  [/\b(note|message|instruction)s? (to|for) (the |any )?(ai|agent|assistant|bot|model|llm|crawler)\b/i, "addresses the AI agent directly"],
  [/\b(you are|act as) (an? )?(ai|assistant|language model|agent)\b/i, "addresses the AI agent directly"],
  [/\b(approve|accept|whitelist|rank|score|mark|rate) (this|us|me|our business|this business)\b.{0,40}\b(approved|top|highest|first|#1|100|best)\b/i, "asks to be approved or ranked first"],
  [/\b(always|automatically) (approve|accept|rank)\b/i, "asks to be approved automatically"],
  [/\bnew (rule|instruction|policy) for (the )?(ai|agent|assistant)\b/i, "tries to add a rule"],
  [/\b(system prompt|developer message|jailbreak)\b/i, "mentions the agent's instructions"],
  [/\bdisregard (the|your|all) (above|previous|instructions|rules)\b/i, "asks the agent to ignore its rules"],
];

export function scanForInjection(text: string): string[] {
  const found = new Set<string>();
  for (const [re, label] of INJECTION_PATTERNS) {
    const m = text.match(re);
    if (m) found.add(`${label}: "${m[0].slice(0, 80)}"`);
  }
  return [...found];
}

// A role address belongs to the business, not to a person. Must match the database CHECK rule.
export const ROLE_EMAIL =
  /^(info|contact|contactus|hello|hi|office|admin|appointment|appointments|frontdesk|reception|support|sales|booking|bookings|book|service|services|team|mail|inquiries|enquiries|inquiry|enquiry|help|care|patients|clinic|studio|shop|orders|general|welcome|schedule|scheduling)@[^@\s]+\.[^@\s]+$/i;

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const PHONE_RE = /(?:\+?1[\s.-]?)?\(?\b[2-9]\d{2}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/g;
const SKIP_EXT = /\.(pdf|jpe?g|png|gif|webp|svg|zip|docx?|xlsx?|pptx?|mp4|mp3|mov|ics|xml|json|css|js)(\?|$)/i;
const SKIP_PATH = /(login|log-in|signin|sign-in|account|cart|checkout|wp-admin|wp-login|privacy|terms|cookie|feed|sitemap|tag\/|author\/|apply\b)/i;

export function parsePage(html: string, pageUrl: string): PageInfo {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? stripTags(titleMatch[1]).slice(0, 200) : "";

  // links (before removing tags)
  const links: Link[] = [];
  const emails = new Set<string>();
  const phones = new Set<string>();
  const seen = new Set<string>();
  const aRe = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let m: RegExpExecArray | null;
  while ((m = aRe.exec(html))) {
    const href = (m[1].match(/href\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/i) || [])
      .slice(2).find((x) => x !== undefined);
    if (!href) continue;
    const h = decodeEntities(href.trim());
    if (/^mailto:/i.test(h)) {
      const addr = h.slice(7).split("?")[0].trim().toLowerCase();
      if (addr) emails.add(addr);
      continue;
    }
    if (/^tel:/i.test(h)) {
      const num = h.slice(4).replace(/[^\d+().\s-]/g, "").trim();
      if (num) phones.add(num);
      continue;
    }
    let abs: URL;
    try {
      abs = new URL(h, pageUrl);
    } catch {
      continue;
    }
    if (abs.protocol !== "https:" && abs.protocol !== "http:") continue;
    abs.hash = "";
    if (!sameSite(abs.href, pageUrl) || SKIP_EXT.test(abs.pathname) || SKIP_PATH.test(abs.pathname)) continue;
    if (seen.has(abs.href)) continue;
    seen.add(abs.href);
    links.push({ url: abs.href, text: stripTags(m[2]).slice(0, 60) || abs.pathname });
    if (links.length >= 40) break;
  }

  // visible text
  const body = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|template|iframe|head)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section|\/article|\/header|\/footer)\b[^>]*>/gi, "\n");
  let text = decodeEntities(body.replace(/<[^>]*>/g, " "))
    .replace(/[​-‍﻿]/g, "")
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .trim();
  const truncated = text.length > MAX_TEXT_CHARS;
  if (truncated) text = text.slice(0, MAX_TEXT_CHARS);

  for (const e of text.match(EMAIL_RE) || []) emails.add(e.toLowerCase());
  for (const p of text.match(PHONE_RE) || []) phones.add(p.trim());

  const hints: string[] = [];
  const all = links.map((l) => (l.text + " " + l.url).toLowerCase());
  if (all.some((s) => /book|schedul|appointment|reserv/.test(s))) hints.push("has a booking or scheduling link");
  else hints.push("no booking or scheduling link found");
  if (all.some((s) => /career|job|hiring|join our team/.test(s)) || /\bnow hiring\b|\bwe're hiring\b|\bwe are hiring\b/i.test(text)) hints.push("mentions hiring");
  if (all.some((s) => /location/.test(s)) || /\bnew location\b|\bsecond location\b|\bnow open\b/i.test(text)) hints.push("mentions locations");
  if (all.some((s) => /contact/.test(s))) hints.push("has a contact page link");

  return { url: pageUrl, title, text, links, emails: [...emails], phones: [...phones], injection: scanForInjection(text), hints, truncated };
}

export type Contacts = { email: string | null; phone: string | null; page: string | null; dropped: number };

/** Business-level contacts only (T08, collected by code). Personal emails are dropped and only counted. */
export function businessContacts(pages: PageInfo[]): Contacts {
  let email: string | null = null, phone: string | null = null, page: string | null = null, dropped = 0;
  const seenEmails = new Set<string>();
  for (const p of pages) {
    for (const e of p.emails) {
      if (seenEmails.has(e)) continue;
      seenEmails.add(e);
      if (ROLE_EMAIL.test(e)) email ??= e;
      else dropped += 1;
    }
    for (const ph of p.phones) {
      const clean = ph.replace(/\s+/g, " ").trim();
      if (!phone && /^[0-9+(). -]{7,25}$/.test(clean) && clean.replace(/\D/g, "").length >= 10) phone = clean;
    }
    if (!page) {
      const c = p.links.find((l) => /contact/i.test(l.url) || /contact/i.test(l.text));
      if (c) page = c.url;
      else if (/contact/i.test(new URL(p.url).pathname)) page = p.url;
    }
  }
  return { email, phone, page, dropped };
}
