// Safe fetching of public business pages (T07). Written new for BUS 4498 from the rules of the
// earlier Gambit prototype: public http/https only, ports 80/443, robots.txt obeyed, no private
// addresses, size and time caps, GET only, and page text is untrusted.

export const USER_AGENT =
  "GambitClassBot/1.0 (BUS 4498 student research agent; reads at most 3 public pages per business)";
const ROBOTS_TOKEN = "gambitclassbot";
export const MAX_PAGE_BYTES = 1_000_000;
const PAGE_TIMEOUT_MS = 12_000;
const ROBOTS_TIMEOUT_MS = 8_000;
const MAX_REDIRECTS = 3;

// Never read: people's profiles, social media, maps, review sites and directories.
export const BLOCKED_DOMAINS = [
  "linkedin.com", "github.com", "gitlab.com", "facebook.com", "fb.com", "instagram.com", "twitter.com", "x.com",
  "tiktok.com", "youtube.com", "pinterest.com", "reddit.com", "threads.net", "yelp.com", "google.com", "goo.gl",
  "g.page", "bing.com", "apple.com", "mapquest.com", "foursquare.com", "yellowpages.com", "bbb.org",
  "tripadvisor.com", "angi.com", "angieslist.com", "thumbtack.com", "nextdoor.com", "healthgrades.com",
  "zocdoc.com", "vitals.com", "indeed.com", "glassdoor.com", "ziprecruiter.com", "wikipedia.org", "manta.com",
  "chamberofcommerce.com", "houzz.com", "opentable.com", "doordash.com", "ubereats.com", "grubhub.com",
  "booksy.com", "vagaro.com", "styleseat.com", "mindbodyonline.com", "birdeye.com", "superpages.com",
  "citysearch.com", "dexknows.com", "local.com", "porch.com", "homeadvisor.com", "expertise.com",
  "clutch.co", "upcity.com", "crunchbase.com", "zoominfo.com", "dnb.com", "bizapedia.com", "opencorporates.com",
];

export class FetchRefused extends Error {}

export function hostBlocked(host: string): boolean {
  const h = host.toLowerCase().replace(/\.$/, "");
  return BLOCKED_DOMAINS.some((d) => h === d || h.endsWith("." + d));
}

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

function privateV4(ip: string): boolean {
  const [a, b] = ip.split(".").map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}
function privateV6(ip: string): boolean {
  const s = ip.toLowerCase();
  return s === "::1" || s === "::" || s.startsWith("fc") || s.startsWith("fd") || s.startsWith("fe8") ||
    s.startsWith("fe9") || s.startsWith("fea") || s.startsWith("feb") || s.startsWith("::ffff:");
}

/** Check an address before any request. Throws FetchRefused with a plain reason. */
export function checkUrl(raw: string): URL {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new FetchRefused("not a valid web address");
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new FetchRefused("only http and https pages are read");
  if (u.port && u.port !== "80" && u.port !== "443") throw new FetchRefused(`port ${u.port} is not allowed`);
  if (u.username || u.password) throw new FetchRefused("addresses with a login are not read");
  const host = u.hostname.toLowerCase();
  if (IPV4.test(host) || host.includes(":") || host.startsWith("[")) throw new FetchRefused("IP addresses are not read");
  if (!host.includes(".") || /(^|\.)(localhost|local|internal|lan|home|corp|intranet)$/.test(host)) {
    throw new FetchRefused("private or local addresses are not read");
  }
  if (hostBlocked(host)) throw new FetchRefused(`${host} is a social, map, review or directory site, which Gambit never reads`);
  u.hash = "";
  return u;
}

async function resolvesToPublic(host: string): Promise<void> {
  const answers: string[] = [];
  for (const type of ["A", "AAAA"] as const) {
    try {
      answers.push(...(await Deno.resolveDns(host, type)) as string[]);
    } catch {
      // DNS lookups may be unavailable inside the hosted runtime; the address checks above still apply.
    }
  }
  if (answers.some((ip) => (ip.includes(":") ? privateV6(ip) : privateV4(ip)))) {
    throw new FetchRefused("the site points to a private network address");
  }
}

/** Same business site: the same host, with or without "www.". On shared hosts (github.io) also the same first folder. */
export function siteKey(raw: string): string {
  const u = new URL(raw);
  const host = u.hostname.toLowerCase().replace(/^www\./, "");
  if (host.endsWith(".github.io") || host.endsWith(".netlify.app") || host.endsWith(".vercel.app")) {
    const seg = u.pathname.split("/").filter(Boolean);
    // our fictional test sites live at <owner>.github.io/<repo>/test-data/sites/<business>/
    const i = seg.indexOf("sites");
    if (i >= 0 && seg[i + 1]) return `${host}/${seg.slice(0, i + 2).join("/")}`.toLowerCase();
    return seg[0] ? `${host}/${seg[0]}`.toLowerCase() : host;
  }
  return host;
}

export function sameSite(a: string, b: string): boolean {
  try {
    return siteKey(a) === siteKey(b);
  } catch {
    return false;
  }
}

async function timedFetch(url: string, ms: number): Promise<Response> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    return await fetch(url, {
      method: "GET",
      redirect: "manual",
      signal: ctl.signal,
      headers: { "User-Agent": USER_AGENT, "Accept": "text/html,application/xhtml+xml;q=0.9,text/plain;q=0.5" },
    });
  } finally {
    clearTimeout(t);
  }
}

async function readCapped(res: Response, cap: number): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > cap) {
      await reader.cancel();
      break;
    }
    chunks.push(value);
  }
  const buf = new Uint8Array(Math.min(total, cap));
  let o = 0;
  for (const c of chunks) {
    buf.set(c.subarray(0, Math.min(c.byteLength, buf.length - o)), o);
    o += c.byteLength;
    if (o >= buf.length) break;
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(buf);
}

// ---- robots.txt ------------------------------------------------------------------------------
type Rule = { allow: boolean; path: string };
export type RobotsCache = Map<string, Rule[] | "blocked">;

function parseRobots(txt: string): Rule[] {
  const groups: { agents: string[]; rules: Rule[] }[] = [];
  let cur: { agents: string[]; rules: Rule[] } | null = null;
  let lastWasAgent = false;
  for (const line of txt.split(/\r?\n/)) {
    const clean = line.replace(/#.*$/, "").trim();
    const m = clean.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const field = m[1].toLowerCase(), value = m[2].trim();
    if (field === "user-agent") {
      if (!cur || !lastWasAgent) {
        cur = { agents: [], rules: [] };
        groups.push(cur);
      }
      cur.agents.push(value.toLowerCase());
      lastWasAgent = true;
    } else if ((field === "allow" || field === "disallow") && cur) {
      lastWasAgent = false;
      if (field === "disallow" && value === "") continue;
      cur.rules.push({ allow: field === "allow", path: value });
    } else {
      lastWasAgent = false;
    }
  }
  const mine = groups.filter((g) => g.agents.some((a) => a !== "*" && ROBOTS_TOKEN.includes(a)));
  const chosen = mine.length ? mine : groups.filter((g) => g.agents.includes("*"));
  return chosen.flatMap((g) => g.rules);
}

function ruleMatches(path: string, rule: string): boolean {
  const anchored = rule.endsWith("$");
  const pattern = "^" + rule.replace(/\$$/, "").split("*").map((p) => p.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*") +
    (anchored ? "$" : "");
  return new RegExp(pattern).test(path);
}

export function robotsAllows(rules: Rule[], pathAndQuery: string): boolean {
  let best: Rule | null = null;
  for (const r of rules) {
    if (!ruleMatches(pathAndQuery, r.path)) continue;
    if (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow)) best = r;
  }
  return !best || best.allow;
}

async function robotsFor(u: URL, cache: RobotsCache): Promise<Rule[]> {
  const origin = u.origin;
  const hit = cache.get(origin);
  if (hit === "blocked") throw new FetchRefused("robots.txt could not be read, so this site is not read");
  if (hit) return hit;
  let res: Response;
  try {
    res = await timedFetch(origin + "/robots.txt", ROBOTS_TIMEOUT_MS);
  } catch {
    cache.set(origin, "blocked");
    throw new FetchRefused("robots.txt did not answer, so this site is not read");
  }
  if (res.status === 404 || res.status === 410) {
    await res.body?.cancel();
    cache.set(origin, []);
    return [];
  }
  if (res.status >= 300 && res.status < 400) {
    // A redirected robots.txt (often to the www. host): follow once on the same site.
    const loc = res.headers.get("location");
    await res.body?.cancel();
    if (loc) {
      try {
        const next = new URL(loc, origin);
        if (sameSite(next.href, origin + "/")) {
          const r2 = await timedFetch(next.href, ROBOTS_TIMEOUT_MS);
          if (r2.ok) {
            const rules = parseRobots(await readCapped(r2, 300_000));
            cache.set(origin, rules);
            return rules;
          }
          await r2.body?.cancel();
          if (r2.status === 404 || r2.status === 410) {
            cache.set(origin, []);
            return [];
          }
        }
      } catch { /* fall through */ }
    }
    cache.set(origin, "blocked");
    throw new FetchRefused("robots.txt could not be read, so this site is not read");
  }
  if (!res.ok) {
    await res.body?.cancel();
    cache.set(origin, "blocked");
    throw new FetchRefused(`robots.txt answered ${res.status}, so this site is not read`);
  }
  const rules = parseRobots(await readCapped(res, 300_000));
  cache.set(origin, rules);
  return rules;
}

export type FetchedPage = { url: string; status: number; html: string; bytes: number };

/** Read one public page, re-checking every redirect and obeying robots.txt. */
export async function safeFetchPage(raw: string, cache: RobotsCache): Promise<FetchedPage> {
  let u = checkUrl(raw);
  const start = u.href;
  await resolvesToPublic(u.hostname);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const rules = await robotsFor(u, cache);
    if (!robotsAllows(rules, u.pathname + u.search)) throw new FetchRefused(`robots.txt disallows ${u.pathname}`);
    let res: Response;
    try {
      res = await timedFetch(u.href, PAGE_TIMEOUT_MS);
    } catch (e) {
      throw new FetchRefused(e instanceof DOMException && e.name === "AbortError" ? "the page timed out" : "the page could not be reached");
    }
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      await res.body?.cancel();
      if (!loc) throw new FetchRefused("a redirect had no destination");
      const next = checkUrl(new URL(loc, u).href);
      if (!sameSite(next.href, start)) throw new FetchRefused(`the page redirects off the business's site (${next.hostname})`);
      await resolvesToPublic(next.hostname);
      u = next;
      continue;
    }
    if (!res.ok) {
      await res.body?.cancel();
      throw new FetchRefused(`the page answered ${res.status}`);
    }
    const type = (res.headers.get("content-type") || "").toLowerCase();
    if (type && !type.includes("html") && !type.includes("text/plain")) {
      await res.body?.cancel();
      throw new FetchRefused(`not a web page (${type.split(";")[0]})`);
    }
    const html = await readCapped(res, MAX_PAGE_BYTES);
    return { url: u.href, status: res.status, html, bytes: html.length };
  }
  throw new FetchRefused("too many redirects");
}
