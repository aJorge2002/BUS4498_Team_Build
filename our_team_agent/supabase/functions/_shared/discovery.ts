// T05 discovery tools: Tavily Search (primary, external tool) and OpenStreetMap Nominatim + Overpass
// (one labelled fallback, cached). Only the industry and the city are ever sent.
import { BLOCKED_DOMAINS, checkUrl, FetchRefused, hostBlocked, siteKey, USER_AGENT } from "./safeFetch.ts";
import { DIRECTORY_DOMAINS, directoryReason } from "./directory.ts";

export class ToolError extends Error {
  constructor(public tool: string, message: string) {
    super(message);
  }
}

export type Candidate = {
  business_name: string;
  website: string;
  site_key: string;
  found_via: "Tavily" | "OpenStreetMap" | "Consultant";
  source_url: string;
};

async function withTimeout<T>(ms: number, fn: (s: AbortSignal) => Promise<T>): Promise<T> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    return await fn(ctl.signal);
  } finally {
    clearTimeout(t);
  }
}

export function homepageOf(raw: string): string {
  const u = new URL(raw);
  const key = siteKey(u.href);
  const slash = key.indexOf("/");
  return slash > 0 ? `${u.protocol}//${u.host}/${key.slice(slash + 1)}/`.replace(/\/+$/, "/") : `${u.protocol}//${u.host}/`;
}

function cleanName(title: string, host: string): string {
  const parts = title.split(/\s[|\-–—:·]\s|\s\|\s/).map((p) => p.trim()).filter(Boolean);
  const generic = /^(home|homepage|welcome|official site|official website)$/i;
  const best = parts.find((p) => !generic.test(p) && p.length >= 3 && p.length <= 70) || host.replace(/^www\./, "");
  return best.slice(0, 80);
}

export function tavilyConfigured(): boolean {
  return Boolean(Deno.env.get("TAVILY_API_KEY"));
}

/** One basic Tavily search per run (1 credit). */
export async function searchTavily(industry: string, city: string): Promise<{ query: string; candidates: Candidate[]; dropped: string[] }> {
  const key = Deno.env.get("TAVILY_API_KEY");
  if (!key) throw new ToolError("Tavily", "TAVILY_API_KEY is not set in Supabase Secrets");
  const query = `${industry} in ${city} official website`;
  let body: { results?: { title?: string; url?: string }[] };
  try {
    const res = await withTimeout(15_000, (signal) =>
      fetch("https://api.tavily.com/search", {
        method: "POST",
        signal,
        headers: { "Content-Type": "application/json", "Authorization": `Bearer ${key}` },
        body: JSON.stringify({
          query,
          search_depth: "basic",
          max_results: 10,
          include_answer: false,
          include_raw_content: false,
          exclude_domains: [...BLOCKED_DOMAINS, ...DIRECTORY_DOMAINS].slice(0, 150),
        }),
      }));
    if (!res.ok) throw new ToolError("Tavily", `Tavily answered ${res.status}`);
    body = await res.json();
  } catch (e) {
    if (e instanceof ToolError) throw e;
    throw new ToolError("Tavily", e instanceof DOMException && e.name === "AbortError" ? "Tavily timed out" : "Tavily could not be reached");
  }
  const c = toCandidates((body.results || []).map((r) => ({ title: r.title || "", url: r.url || "" })), "Tavily", city);
  return { query, candidates: c.candidates, dropped: c.dropped };
}

function toCandidates(rows: { title: string; url: string }[], via: Candidate["found_via"], city = "") {
  const out: Candidate[] = [];
  const dropped: string[] = [];
  const keys = new Set<string>();
  for (const r of rows) {
    try {
      const u = checkUrl(r.url);
      if (hostBlocked(u.hostname)) throw new FetchRefused("directory");
      const name = cleanName(r.title, u.hostname);
      const listing = directoryReason(u.href, r.title, name, city);
      if (listing) throw new FetchRefused(`directory or listing (${listing})`);
      const home = homepageOf(u.href);
      const key = siteKey(home);
      if (keys.has(key)) continue;
      keys.add(key);
      out.push({ business_name: name, website: home, site_key: key, found_via: via, source_url: r.url });
    } catch (e) {
      dropped.push(`${r.url}: ${e instanceof Error ? e.message : "not usable"}`);
    }
  }
  return { query: "", candidates: out, dropped };
}

// ---- OpenStreetMap fallback -------------------------------------------------------------------
const OSM_TAGS: [RegExp, string][] = [
  [/dent/i, '"amenity"="dentist"'], [/vet|animal/i, '"amenity"="veterinary"'], [/clinic|doctor|medical/i, '"amenity"="clinic"'],
  [/restaurant|diner|eatery/i, '"amenity"="restaurant"'], [/cafe|coffee/i, '"amenity"="cafe"'], [/bakery/i, '"shop"="bakery"'],
  [/gym|fitness|yoga|pilates/i, '"leisure"="fitness_centre"'], [/salon|hair|barber/i, '"shop"="hairdresser"'],
  [/law|attorney/i, '"office"="lawyer"'], [/account|bookkeep|tax/i, '"office"="accountant"'],
  [/real estate|realtor/i, '"office"="estate_agent"'], [/auto|car repair|mechanic/i, '"shop"="car_repair"'],
  [/plumb/i, '"craft"="plumber"'], [/electric/i, '"craft"="electrician"'], [/florist|flower/i, '"shop"="florist"'],
  [/winer|wine/i, '"craft"="winery"'], [/hotel|inn|lodging/i, '"tourism"="hotel"'], [/chiro/i, '"healthcare"="chiropractor"'],
  [/physio|physical therap/i, '"healthcare"="physiotherapist"'], [/optom|eye/i, '"healthcare"="optometrist"'],
];

export function osmTagFor(industry: string): string | null {
  const hit = OSM_TAGS.find(([re]) => re.test(industry));
  return hit ? hit[1] : null;
}

export async function searchOpenStreetMap(industry: string, city: string): Promise<{ candidates: Candidate[]; dropped: string[] }> {
  const tag = osmTagFor(industry);
  if (!tag) throw new ToolError("OpenStreetMap", `no map category is known for "${industry}"`);
  const headers = { "User-Agent": USER_AGENT, "Accept": "application/json" };
  let bbox: string[];
  try {
    const res = await withTimeout(10_000, (signal) =>
      fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(city)}`, { headers, signal }));
    if (!res.ok) throw new ToolError("OpenStreetMap", `Nominatim answered ${res.status}`);
    const rows = await res.json() as { boundingbox?: string[] }[];
    if (!rows[0]?.boundingbox) throw new ToolError("OpenStreetMap", `the city "${city}" was not found on the map`);
    bbox = rows[0].boundingbox; // [south, north, west, east]
  } catch (e) {
    if (e instanceof ToolError) throw e;
    throw new ToolError("OpenStreetMap", "Nominatim could not be reached");
  }
  const [s, n, w, ea] = bbox.map(Number);
  const q = `[out:json][timeout:15];nwr[${tag}]["website"](${s},${w},${n},${ea});out tags 30;`;
  try {
    const res = await withTimeout(20_000, (signal) =>
      fetch("https://overpass-api.de/api/interpreter", {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/x-www-form-urlencoded" },
        body: "data=" + encodeURIComponent(q),
        signal,
      }));
    if (!res.ok) throw new ToolError("OpenStreetMap", `Overpass answered ${res.status}`);
    const data = await res.json() as { elements?: { tags?: Record<string, string> }[] };
    const rows = (data.elements || [])
      .map((e) => ({ title: e.tags?.name || "", url: e.tags?.website || e.tags?.["contact:website"] || "" }))
      .filter((r) => r.url)
      .map((r) => ({ ...r, url: /^https?:\/\//i.test(r.url) ? r.url : `https://${r.url}` }));
    const c = toCandidates(rows, "OpenStreetMap", city);
    return { candidates: c.candidates, dropped: c.dropped };
  } catch (e) {
    if (e instanceof ToolError) throw e;
    throw new ToolError("OpenStreetMap", "Overpass could not be reached");
  }
}

/** The consultant named one website: skip discovery. */
export function consultantCandidate(website: string): Candidate {
  const u = checkUrl(website);
  const home = u.href;
  return { business_name: u.hostname.replace(/^www\./, ""), website: home, site_key: siteKey(home), found_via: "Consultant", source_url: home };
}
