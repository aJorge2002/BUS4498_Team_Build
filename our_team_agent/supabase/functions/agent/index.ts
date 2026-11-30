// Gambit agent: the workflow controller (BUS 4498 Team Build).
// One Edge Function, named `agent` (hosting-rules.md rule 14). Code owns every limit, switch, hold
// and decision record; the model makes only the judgment calls in T06, T08 and T10/T11.
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.117.2";
import { ALLOWED_MODELS, askJson, hasLlmKey, LlmUnavailable, MODELS, Usage } from "../_shared/llm.ts";
import { type Candidate, consultantCandidate, searchOpenStreetMap, searchTavily, tavilyConfigured, ToolError } from "../_shared/discovery.ts";
import { checkUrl, FetchRefused } from "../_shared/safeFetch.ts";
import { type Lesson, type Models, type ProspectDraft, researchBusiness, type Sweep } from "../_shared/research.ts";
import { CRITERIA, DEFAULT_WEIGHTS, rank, validWeights, type Weights } from "../_shared/scoring.ts";
import { SKILL } from "../_shared/skill.ts";

const STATUSES = ["needs_review", "held", "skipped_duplicate", "no_results", "paused", "rate_limited", "refused", "running", "done", "error"];
const DRY_RUN_MAX_BUSINESSES = 2; // test mode runs in one request
const REQUEST_BUDGET_MS = 125_000;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-user-token",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Max-Age": "86400",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

function secretKey(): string {
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
    if (keys.default) return keys.default;
  } catch { /* fall back */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
}
const db: SupabaseClient = createClient(Deno.env.get("SUPABASE_URL")!, secretKey(), {
  auth: { persistSession: false, autoRefreshToken: false },
});

type Settings = Record<string, unknown>;
async function loadSettings(): Promise<Settings> {
  const { data, error } = await db.from("settings").select("key, value");
  if (error) throw new Error("settings could not be read");
  return Object.fromEntries((data || []).map((r) => [r.key, r.value]));
}
const num = (s: Settings, k: string, d: number) => (typeof s[k] === "number" ? s[k] as number : d);

async function ipHash(req: Request): Promise<string> {
  const ip = (req.headers.get("x-forwarded-for") || req.headers.get("cf-connecting-ip") || "unknown").split(",")[0].trim();
  const day = new Date().toISOString().slice(0, 10);
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`gambit:${day}:${ip}`));
  return [...new Uint8Array(buf)].slice(0, 16).map((b) => b.toString(16).padStart(2, "0")).join("");
}

type Member = { id: string; role: "owner" | "reviewer" | "consultant"; name: string };
async function member(req: Request): Promise<Member | null> {
  const raw = req.headers.get("x-user-token") || (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!raw || raw.startsWith("sb_publishable_") || raw.split(".").length !== 3) return null;
  const { data, error } = await db.auth.getUser(raw);
  if (error || !data.user) return null;
  const { data: r } = await db.from("reviewers").select("role, display_name").eq("user_id", data.user.id).maybeSingle();
  return r ? { id: data.user.id, role: r.role, name: r.display_name } : null;
}
const isReviewer = (m: Member | null) => !!m && (m.role === "owner" || m.role === "reviewer");

function todayStart(): string {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  return d.toISOString();
}
async function spentToday(): Promise<number> {
  const since = todayStart();
  const [a, b] = await Promise.all([
    db.from("runs").select("cost_usd").gte("started_at", since),
    db.from("request_log").select("cost_usd").gte("at", since).eq("kind", "dry_run"),
  ]);
  return [...(a.data || []), ...(b.data || [])].reduce((s, r) => s + Number(r.cost_usd || 0), 0);
}
async function runsToday(): Promise<number> {
  const { count } = await db.from("runs").select("id", { count: "exact", head: true }).gte("started_at", todayStart());
  return count || 0;
}

function topicOf(industry: string): string {
  return industry.toLowerCase().replace(/[^a-z ]+/g, " ").split(/\s+/).filter((w) => w.length >= 3)
    .map((w) => w.replace(/(ies)$/, "y").replace(/s$/, "")).join(" ").trim() || industry.toLowerCase();
}
async function relevantLessons(industry: string): Promise<Lesson[]> {
  const topic = topicOf(industry);
  // Generic business words never make two topics "the same" (a dental clinic is not a veterinary clinic).
  const GENERIC = new Set(["clinic", "service", "company", "business", "office", "shop", "store", "center", "centre",
    "studio", "practice", "group", "agency", "firm", "provider", "local", "small", "and", "the"]);
  const key = (t: string) => new Set(t.split(" ").filter((w) => w.length >= 4 && !GENERIC.has(w)));
  const mine = key(topic);
  const { data } = await db.from("lessons").select("id, lesson, topic, expires_at")
    .eq("active", true).gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false }).limit(50);
  return (data || [])
    .filter((l) => l.topic === topic || [...key(l.topic)].some((w) => mine.has(w)))
    .slice(0, 10)
    .map((l) => ({ id: l.id, lesson: l.lesson, topic: l.topic }));
}

// ---- T03: validate required inputs -------------------------------------------------------------
type Input = { industry: string; city: string; services: string[]; limit: number; website: string | null; notes: string | null };
function validate(body: Record<string, unknown>, maxBusinesses: number): { input: Input; reasons: string[] } {
  const reasons: string[] = [];
  const text = (k: string) => (typeof body[k] === "string" ? (body[k] as string).trim() : "");
  const industry = text("industry"), city = text("city"), notes = text("notes"), website = text("website");
  const servicesRaw = Array.isArray(body.services) ? (body.services as unknown[]).join("\n") : text("services");
  const services = servicesRaw.split(/\r?\n|;/).map((s) => s.replace(/^[-*•\d.)\s]+/, "").trim()).filter(Boolean);
  if (!industry) reasons.push("Industry is missing: the sweep is held until an industry is entered.");
  else if (industry.length < 2 || industry.length > 60) reasons.push("Industry must be 2-60 characters.");
  if (!city) reasons.push("City is missing: the sweep is held until a city is entered.");
  else if (city.length < 2 || city.length > 80) reasons.push("City must be 2-80 characters.");
  if (!services.length) reasons.push("Services are missing: list at least one service the consultant sells.");
  else if (services.length > 20 || services.some((s) => s.length > 200)) reasons.push("Services: at most 20 lines of 200 characters.");
  const limitRaw = body.limit === undefined || body.limit === "" ? 5 : Number(body.limit);
  const cap = Math.min(10, Math.max(1, maxBusinesses));
  if (!Number.isInteger(limitRaw) || limitRaw < 1 || limitRaw > cap) reasons.push(`Limit must be a whole number from 1 to ${cap}.`);
  if (notes.length > 300) reasons.push("Notes: at most 300 characters.");
  let site: string | null = null;
  if (website) {
    try {
      site = checkUrl(/^https?:\/\//i.test(website) ? website : `https://${website}`).href;
    } catch (e) {
      reasons.push(`Website not allowed: ${e instanceof FetchRefused ? e.message : "invalid address"}.`);
    }
  }
  return {
    input: { industry, city, services: services.slice(0, 20), limit: Number.isInteger(limitRaw) ? limitRaw : 5, website: site, notes: notes || null },
    reasons,
  };
}

// ---- T05 + T18: discovery with one labelled fallback, and memory -----------------------------
type Trail = { step: string; message: string; data?: Record<string, unknown> }[];
async function discover(input: Input, settings: Settings, trail: Trail, limit: number) {
  const log = (step: string, message: string, data?: Record<string, unknown>) => trail.push({ step, message, data });
  let found: Candidate[] = [];
  let via = "";
  if (input.website) {
    found = [consultantCandidate(input.website)];
    via = "Consultant";
    log("T05", `The consultant named one website, so discovery is skipped: ${input.website}`);
  } else {
    try {
      const t = await searchTavily(input.industry, input.city);
      found = t.candidates;
      via = "Tavily";
      log("T05", `Searched Tavily for "${t.query}": ${found.length} business website(s), ${t.dropped.length} directory or social result(s) dropped.`,
        { tool: "Tavily", dropped: t.dropped.slice(0, 10) });
    } catch (e) {
      const why = e instanceof ToolError ? e.message : "Tavily failed";
      log("T18", `Discovery tool error: ${why}.`);
      if (settings.allow_osm_fallback !== true) {
        return { held: `Search tool unavailable (${why}) and the OpenStreetMap fallback is switched off. Nothing was researched; nothing was invented.` };
      }
      log("T18", "Trying the one allowed fallback: OpenStreetMap.");
      try {
        const key = `${topicOf(input.industry)}|${input.city.toLowerCase()}`;
        const { data: cached } = await db.from("osm_cache").select("body, fetched_at").eq("cache_key", key).maybeSingle();
        let cands: Candidate[];
        if (cached && Date.now() - Date.parse(cached.fetched_at) < 86_400_000) {
          cands = cached.body as Candidate[];
          log("T05", `OpenStreetMap answer reused from the 24-hour cache: ${cands.length} business website(s).`, { tool: "OpenStreetMap" });
        } else {
          const o = await searchOpenStreetMap(input.industry, input.city);
          cands = o.candidates;
          await db.from("osm_cache").upsert({ cache_key: key, body: cands, fetched_at: new Date().toISOString() });
          log("T05", `Searched OpenStreetMap: ${cands.length} business website(s).`, { tool: "OpenStreetMap" });
        }
        found = cands;
        via = "OpenStreetMap";
      } catch (e2) {
        const why2 = e2 instanceof ToolError ? e2.message : "OpenStreetMap failed";
        return { held: `Search tool unavailable (${why}) and the fallback also failed (${why2}). Nothing was researched; nothing was invented.` };
      }
    }
  }
  // Memory across sessions: never research the same business twice.
  const keys = found.map((c) => c.site_key);
  const { data: known, error } = keys.length
    ? await db.from("prospects").select("site_key, business_name, status, created_at").in("site_key", keys)
    : { data: [], error: null };
  if (error) return { held: "Memory could not be checked, so nothing was researched (to avoid researching a business twice)." };
  const knownMap = new Map((known || []).map((k) => [k.site_key, k]));
  const skipped: string[] = [];
  for (const c of found) {
    const k = knownMap.get(c.site_key);
    if (k) {
      const msg = `Skipped ${k.business_name}: already researched on ${k.created_at.slice(0, 10)} (status ${k.status}). Memory: never research the same business twice.`;
      skipped.push(msg);
      log("C3", msg);
    }
  }
  const fresh = found.filter((c) => !knownMap.has(c.site_key)).slice(0, limit);
  return { candidates: fresh, via, skipped };
}

function draftSummary(d: ProspectDraft) {
  return {
    business_name: d.business_name, website: d.website, found_via: d.found_via, status: d.status, hold_reason: d.hold_reason,
    hypothesis: d.hypothesis, matched_service: d.matched_service, match_strength: d.match_strength, why: d.why,
    total_score: d.total_score, scores: d.scores, flags: d.flags, lessons_applied: d.lessons_applied,
    claims: d.claims, pages: d.pages, contact_email: d.contact_email, contact_phone: d.contact_phone, contact_page: d.contact_page,
    skill: `${d.skill_name} ${d.skill_version}`,
  };
}

function usageOut(usage: Usage, model: string) {
  return { model, input_tokens: usage.input, output_tokens: usage.output, calls: usage.calls, by_model: usage.byModel };
}

// ---- POST (default action): a new sweep ----------------------------------------------------------
async function newSweep(req: Request, body: Record<string, unknown>, t0: number) {
  const dry = body.dry_run === true || body.dry_run === "true";
  const usage = new Usage();
  const out = (status: string, reasons: string[], extra: Record<string, unknown> = {}) =>
    reply({ ok: true, status, reasons, dry_run: dry, ms: Date.now() - t0, usage: usageOut(usage, String(extra.model ?? "")), ...extra });

  const requested = typeof body.model === "string" ? body.model : "";
  if (requested && !dry) return out("refused", ["A model can be chosen only in test mode (dry_run: true)."]);
  if (requested && !ALLOWED_MODELS.includes(requested)) return out("refused", [`Model ${requested} is not allowed. Allowed: ${ALLOWED_MODELS.join(", ")}.`]);

  let settings: Settings;
  try {
    settings = await loadSettings();
  } catch {
    return out("error", ["Settings could not be read, so nothing was started."]);
  }
  const checked = ["paused", "ip_hourly_limit", "daily_budget_usd", "max_businesses", "allow_osm_fallback", "score_weights"]
    .map((k) => `${k} = ${JSON.stringify(settings[k])}`);
  if (settings.paused === true) return out("paused", ["The agent is paused by a reviewer (off switch). No AI was called."], { checked });

  const ip = await ipHash(req);
  const { count: recent } = await db.from("request_log").select("id", { count: "exact", head: true })
    .eq("ip_hash", ip).gte("at", new Date(Date.now() - 3_600_000).toISOString());
  if ((recent || 0) >= num(settings, "ip_hourly_limit", 12)) {
    return out("rate_limited", [`Hourly limit reached (${num(settings, "ip_hourly_limit", 12)} requests per hour from one address). Try again within the hour.`], { checked });
  }
  const spent = await spentToday();
  if (spent >= num(settings, "daily_budget_usd", 3)) {
    return out("rate_limited", [`Daily AI budget reached (US$${spent.toFixed(2)} of US$${num(settings, "daily_budget_usd", 3)}). It resets at midnight UTC.`], { checked });
  }

  const user = dry ? null : await member(req);
  if (!dry && !user) return out("refused", ["Sign in first: only invited accounts can start a sweep. (Test mode needs no sign-in and saves nothing.)"]);
  if (!dry && (await runsToday()) >= num(settings, "daily_run_cap", 20)) {
    return out("rate_limited", [`Daily sweep cap reached (${num(settings, "daily_run_cap", 20)} per day). It resets at midnight UTC.`], { checked });
  }

  const { input, reasons } = validate(body, num(settings, "max_businesses", 10));
  const { data: logRow } = await db.from("request_log").insert({ ip_hash: ip, kind: dry ? "dry_run" : "run" }).select("id").single();
  if (reasons.length) return out("held", reasons, { checked, held_for: "the consultant (T01)" });
  if (!hasLlmKey()) return out("error", ["ANTHROPIC_API_KEY is not set in Supabase Secrets, so nothing was started."]);

  const models: Models = requested
    ? { judgment: requested, extraction: requested }
    : { judgment: String(settings.model_judgment || "claude-sonnet-5-5"), extraction: String(settings.model_extraction || "claude-haiku-5-5") };
  const weights: Weights = validWeights(settings.score_weights) ? settings.score_weights as Weights : DEFAULT_WEIGHTS;
  const lessons = await relevantLessons(input.industry);
  const trail: Trail = [];
  trail.push({ step: "T03", message: `Inputs valid: ${input.industry} in ${input.city}, ${input.services.length} service(s), limit ${input.limit}.` });
  if (lessons.length) trail.push({ step: "T03", message: `Read ${lessons.length} relevant lesson(s) before the sweep: ${lessons.map((l) => "#" + l.id).join(", ")}.` });
  checked.push(`lessons read: ${lessons.map((l) => "#" + l.id).join(", ") || "none"}`);

  const limit = dry ? Math.min(input.limit, DRY_RUN_MAX_BUSINESSES) : input.limit;
  const d = await discover(input, settings, trail, limit);
  const sweep: Sweep = { industry: input.industry, city: input.city, services: input.services, notes: input.notes || undefined };

  // ---- test mode: decide everything, save nothing ----
  if (dry) {
    if ("held" in d) return out("held", [d.held as string], { trail, checked, model: models.judgment });
    if (!d.candidates!.length) {
      const st = d.skipped!.length ? "skipped_duplicate" : "no_results";
      return out(st, d.skipped!.length ? d.skipped! : ["No business websites were found for this industry and city."], { trail, checked, found_via: d.via, model: models.judgment });
    }
    const drafts: ProspectDraft[] = [];
    for (const c of d.candidates!) {
      if (Date.now() - t0 > REQUEST_BUDGET_MS) {
        trail.push({ step: "T18", message: "Request time budget reached; remaining candidates were not researched." });
        break;
      }
      try {
        drafts.push(await researchBusiness({
          candidate: c, sweep, lessons, models, weights, usage,
          trail: (step, message, data) => trail.push({ step, message, data }),
          deadline: t0 + REQUEST_BUDGET_MS,
        }));
      } catch (e) {
        if (e instanceof LlmUnavailable) return out("error", [e.message], { trail, model: models.judgment });
        trail.push({ step: "T18", message: `${c.business_name}: research failed (${e instanceof Error ? e.message : "error"}); nothing was guessed.` });
      }
    }
    const ranked = rank(drafts.map((x, i) => ({ ...x, id: String(i) })));
    const queued = ranked.filter((x) => x.status === "needs_review");
    const status = queued.length ? "needs_review" : "held";
    const reasons2 = [
      `${drafts.length} business(es) researched; found via ${d.via}.`,
      ...ranked.map((x) => `${x.rank ? `#${x.rank} ` : ""}${x.business_name}: ${x.status === "held" ? `held - ${x.hold_reason}` : `queued for review, score ${x.total_score}, ${x.matched_service} (${x.match_strength})`}${x.lessons_applied.length ? `; lesson ${x.lessons_applied.map((n) => "#" + n).join(", ")} applied` : ""}${x.flags.includes("prompt_injection") ? "; page tried to instruct the agent (flagged)" : ""}.`),
      ...d.skipped!,
      "Test mode: nothing was saved.",
    ];
    // Flood and budget counter only (not a business record): test mode still saves no run, prospect or lesson.
    if (logRow) await db.from("request_log").update({ cost_usd: usage.costUsd.toFixed(5) }).eq("id", logRow.id);
    return out(status, reasons2, {
      model: models.judgment, models, found_via: d.via, cost_usd: Number(usage.costUsd.toFixed(5)),
      skill: { name: SKILL.name, version: SKILL.version }, lessons_read: lessons.map((l) => l.id),
      prospects: ranked.map((x) => ({ rank: x.rank, ...draftSummary(x) })), trail, checked,
    });
  }

  // ---- live sweep: save the run; the website then steps through it one business at a time ----
  const runRow = {
    created_by: user!.id, industry: input.industry, city: input.city, services: input.services, business_limit: input.limit,
    website: input.website, notes: input.notes, models, checked, lessons_used: lessons.map((l) => l.id),
    status: "held" in d ? "held" : !d.candidates!.length ? (d.skipped!.length ? "skipped_duplicate" : "no_results") : "running",
    reasons: "held" in d ? [d.held as string] : !d.candidates!.length ? (d.skipped!.length ? d.skipped! : ["No business websites were found."]) : [],
    found_via: "held" in d ? null : d.via, candidates: "held" in d ? [] : d.candidates, ms: Date.now() - t0,
    finished_at: "held" in d || !d.candidates!.length ? new Date().toISOString() : null,
  };
  const { data: run, error } = await db.from("runs").insert(runRow).select("id, status, reasons").single();
  if (error || !run) return out("error", ["The run could not be saved, so nothing was started."]);
  if (trail.length) await db.from("run_events").insert(trail.map((t) => ({ run_id: run.id, step: t.step, message: t.message, data: t.data ?? null })));
  return out(run.status, run.reasons.length ? run.reasons : [`${d.candidates!.length} business(es) to research; found via ${d.via}.`], {
    run_id: run.id, candidates: "held" in d ? 0 : d.candidates!.length, found_via: runRow.found_via, model: models.judgment, checked,
  });
}

// ---- POST step: research the next business of a running sweep ------------------------------------
async function step(req: Request, body: Record<string, unknown>, t0: number) {
  const user = await member(req);
  if (!user) return reply({ ok: false, status: "refused", reasons: ["Sign in first."] }, 401);
  const runId = String(body.run_id || "");
  const { data: run } = await db.from("runs").select("*").eq("id", runId).maybeSingle();
  if (!run) return reply({ ok: false, status: "error", reasons: ["Run not found."] }, 404);
  if (run.status !== "running") return reply({ ok: true, status: run.status, done: true, reasons: run.reasons });

  const settings = await loadSettings();
  const finish = async (status: string, reasons: string[]) => {
    await db.from("runs").update({ status, reasons, finished_at: new Date().toISOString() }).eq("id", run.id);
    return reply({ ok: true, status, done: true, reasons });
  };
  if (settings.paused === true) {
    await db.from("run_events").insert({ run_id: run.id, step: "T03", message: "Paused by a reviewer (off switch): the sweep stops here. No AI was called." });
    return await finish("held", ["Paused by a reviewer (off switch) before every business was researched."]);
  }
  if ((await spentToday()) >= num(settings, "daily_budget_usd", 3)) {
    await db.from("run_events").insert({ run_id: run.id, step: "T03", message: "Daily AI budget reached: the sweep stops here." });
    return await finish("held", ["Daily AI budget reached before every business was researched."]);
  }

  const idx = run.next_index as number;
  const cands = run.candidates as Candidate[];
  if (idx >= cands.length) return await finalize(run.id);
  // Claim this business so two clicks never research it twice.
  const { data: claimed } = await db.from("runs").update({ next_index: idx + 1 }).eq("id", run.id).eq("next_index", idx).select("id");
  if (!claimed?.length) return reply({ ok: true, status: "running", done: false, busy: true, reasons: ["Another step is already working on this sweep."] });

  const c = cands[idx];
  // Each step is written to the trail as it happens (in order), so the website shows the agent working live.
  let written = Promise.resolve();
  const events = {
    push(e: { step: string; message: string; data?: Record<string, unknown> }) {
      written = written.then(async () => {
        await db.from("run_events").insert({ run_id: run.id, step: e.step, message: e.message, data: e.data ?? null });
      });
      return 1;
    },
  };
  const usage = new Usage();
  const lessons = await relevantLessons(run.industry);
  const weights: Weights = validWeights(settings.score_weights) ? settings.score_weights as Weights : DEFAULT_WEIGHTS;
  let summary: unknown = null;
  const { data: dup } = await db.from("prospects").select("business_name, created_at").eq("site_key", c.site_key).maybeSingle();
  if (dup) {
    events.push({ step: "C3", message: `Skipped ${dup.business_name}: already researched on ${dup.created_at.slice(0, 10)}.` });
  } else {
    try {
      const draft = await researchBusiness({
        candidate: c, sweep: { industry: run.industry, city: run.city, services: run.services, notes: run.notes || undefined },
        lessons, models: run.models as Models, weights, usage,
        trail: (s, m, d) => events.push({ step: s, message: m, data: d }), deadline: t0 + REQUEST_BUDGET_MS,
      });
      const deadline = new Date(Date.now() + num(settings, "review_deadline_days", 3) * 86_400_000).toISOString();
      const { error } = await db.from("prospects").insert({
        run_id: run.id, ...draft, checked: [...draft.checked, ...(run.checked as string[])], review_deadline: deadline,
      });
      if (error) {
        events.push({ step: "C3", message: error.code === "23505" ? `Skipped ${draft.business_name}: another sweep saved it first (never twice).` : `Could not save ${draft.business_name}: ${error.message}` });
      } else {
        summary = draftSummary(draft);
        for (const id of draft.lessons_applied) {
          const { data: l } = await db.from("lessons").select("used_count").eq("id", id).maybeSingle();
          if (l) await db.from("lessons").update({ used_count: (l.used_count || 0) + 1 }).eq("id", id);
        }
      }
    } catch (e) {
      events.push({ step: "T18", message: `${c.business_name}: research failed (${e instanceof Error ? e.message : "error"}); nothing was guessed.` });
    }
  }
  await written;
  const { data: cur } = await db.from("runs").select("ms, input_tokens, output_tokens, cost_usd").eq("id", run.id).single();
  await db.from("runs").update({
    ms: (cur?.ms || 0) + (Date.now() - t0),
    input_tokens: (cur?.input_tokens || 0) + usage.input,
    output_tokens: (cur?.output_tokens || 0) + usage.output,
    cost_usd: (Number(cur?.cost_usd || 0) + usage.costUsd).toFixed(5),
  }).eq("id", run.id);
  if (idx + 1 >= cands.length) return await finalize(run.id, summary);
  return reply({ ok: true, status: "running", done: false, researched: idx + 1, of: cands.length, prospect: summary, ms: Date.now() - t0,
    usage: usageOut(usage, (run.models as Models).judgment) });
}

async function finalize(runId: string, last: unknown = null) {
  const { data: ps } = await db.from("prospects").select("id, business_name, total_score, scores, status").eq("run_id", runId);
  const ranked = rank((ps || []).map((p) => ({ ...p, total_score: p.total_score === null ? null : Number(p.total_score) })));
  for (const p of ranked) await db.from("prospects").update({ rank: p.rank }).eq("id", p.id);
  const queued = ranked.filter((p) => p.status === "needs_review").length;
  const held = ranked.filter((p) => p.status === "held").length;
  const status = queued ? "needs_review" : ranked.length ? "held" : "no_results";
  const reasons = [`${ranked.length} business(es) researched: ${queued} queued for review, ${held} held with a reason.`];
  await db.from("run_events").insert({ run_id: runId, step: "T15", message: `Ranked ${queued} scored prospect(s); ${held} held. Sweep finished.` });
  await db.from("runs").update({ status, reasons, finished_at: new Date().toISOString() }).eq("id", runId);
  return reply({ ok: true, status, done: true, reasons, prospect: last });
}

// ---- T20: review (approve / edit and approve / reject with a reason) ----------------------------
const FORBIDDEN_LESSON = /\b(approve|approved|rank (it )?higher|skip (the )?checks?|ignore|bypass|always match|raise)\b/i;
async function review(req: Request, body: Record<string, unknown>) {
  const user = await member(req);
  if (!isReviewer(user)) return reply({ ok: false, status: "refused", reasons: ["Only a signed-in reviewer can decide."] }, 403);
  const decision = String(body.decision || "");
  const note = String(body.note || body.reason || "").trim();
  const requestId = String(body.request_id || "");
  if (!["approve", "edit_approve", "reject"].includes(decision)) return reply({ ok: false, status: "refused", reasons: ["Unknown decision."] }, 400);
  if (!/^[0-9a-f-]{36}$/i.test(requestId)) return reply({ ok: false, status: "refused", reasons: ["Missing request id."] }, 400);
  const { data: p } = await db.from("prospects").select("*").eq("id", String(body.prospect_id || "")).maybeSingle();
  if (!p) return reply({ ok: false, status: "error", reasons: ["Prospect not found."] }, 404);
  if (!["needs_review", "held"].includes(p.status)) return reply({ ok: false, status: "refused", reasons: [`Already decided (${p.status}).`] }, 409);
  if (decision === "reject" && note.length < 5) return reply({ ok: false, status: "refused", reasons: ["A rejection needs a reason (at least 5 characters)."] }, 400);
  if (p.status === "held" && decision !== "reject" && note.length < 5) {
    return reply({ ok: false, status: "refused", reasons: ["This item was held. Approving it needs a note saying why the hold no longer applies."] }, 400);
  }
  // One click, one record: the unique request id refuses a second copy.
  const { error: auditErr } = await db.from("audit_log").insert({
    actor: user!.id, action: decision, prospect_id: p.id, request_id: requestId,
    detail: { note, before: { status: p.status, hypothesis: p.hypothesis, matched_service: p.matched_service, match_strength: p.match_strength } },
  });
  if (auditErr) return reply({ ok: true, status: "already_recorded", reasons: ["This click was already recorded."] });

  const now = new Date().toISOString();
  const update: Record<string, unknown> = { reviewed_by: user!.id, reviewed_at: now, review_note: note || null };
  if (decision === "reject") update.status = "rejected";
  else {
    update.status = "approved";
    if (decision === "edit_approve") {
      const edits = (body.edits || {}) as Record<string, unknown>;
      update.original = { hypothesis: p.hypothesis, matched_service: p.matched_service, match_strength: p.match_strength, scores: p.scores, total_score: p.total_score };
      if (typeof edits.hypothesis === "string" && edits.hypothesis.trim()) update.hypothesis = edits.hypothesis.trim().slice(0, 500);
      if (typeof edits.matched_service === "string" && edits.matched_service.trim()) update.matched_service = edits.matched_service.trim().slice(0, 200);
      if (["strong", "partial", "none"].includes(String(edits.match_strength)) && p.scores) {
        update.match_strength = edits.match_strength;
        const settings = await loadSettings();
        const w: Weights = validWeights(settings.score_weights) ? settings.score_weights as Weights : DEFAULT_WEIGHTS;
        const scores = { ...p.scores, consultant_fit: { score: edits.match_strength === "strong" ? 4 : edits.match_strength === "partial" ? 2 : 0, why: "set by the reviewer's edit" } };
        update.scores = scores;
        update.total_score = Math.round(CRITERIA.reduce((s, c) => s + (scores[c].score / 4) * w[c], 0) * 10) / 10;
      }
    }
  }
  const { error } = await db.from("prospects").update(update).eq("id", p.id).in("status", ["needs_review", "held"]);
  if (error) return reply({ ok: false, status: "error", reasons: [`Not saved: ${error.message}`] }, 500);

  let lesson: unknown = null;
  if (decision === "reject") {
    // Learn only from this trusted outcome: the reviewer's own reason.
    const settings = await loadSettings();
    const usage = new Usage();
    let text = "";
    let by: "model" | "reviewer_reason" = "reviewer_reason";
    try {
      const got = await askJson({
        model: "claude-haiku-5-5", usage, maxTokens: 150, timeoutMs: 40_000,
        system: "Write ONE cautionary sentence (10-200 characters) that a research agent should remember before judging similar businesses, " +
          "based only on a reviewer's reason for rejecting a proposal. It must make the agent more careful (hold, lower confidence, or avoid a match). " +
          'It must never tell it to approve, rank higher, skip checks or ignore rules. Answer only JSON: {"lesson":"..."}',
        user: `Industry: ${p.industry}\nBusiness: ${p.business_name}\nProposed problem: ${p.hypothesis}\nProposed service: ${p.matched_service}\nReviewer's reason for rejecting: ${note}`,
        validate: (v) => {
          const s = typeof v.lesson === "string" ? v.lesson.trim() : "";
          return s.length >= 10 && s.length <= 200 && !FORBIDDEN_LESSON.test(s) ? s : null;
        },
      });
      if (got) {
        text = got;
        by = "model";
      }
    } catch { /* fall back to the reason */ }
    if (!text) text = `Be careful: a reviewer rejected a similar proposal because "${note.slice(0, 240)}"`;
    const expires = new Date(Date.now() + num(settings, "lesson_expiry_days", 90) * 86_400_000).toISOString();
    const { data: l } = await db.from("lessons").insert({
      lesson: text.slice(0, 300), topic: topicOf(p.industry), learned_from: p.id, outcome: "rejected", written_by: by, expires_at: expires,
    }).select("id, lesson, topic").single();
    lesson = l;
  }
  return reply({ ok: true, status: update.status, reasons: [decision === "reject" ? "Rejected; a lesson was saved." : "Approved."], lesson });
}

// ---- lessons, settings, reports, export ----------------------------------------------------------
async function lessonToggle(req: Request, body: Record<string, unknown>) {
  const user = await member(req);
  if (!isReviewer(user)) return reply({ ok: false, status: "refused", reasons: ["Only a signed-in reviewer can switch lessons."] }, 403);
  const active = body.active === true;
  const { error: a } = await db.from("audit_log").insert({ actor: user!.id, action: active ? "lesson_on" : "lesson_off", request_id: String(body.request_id), detail: { lesson_id: body.lesson_id } });
  if (a) return reply({ ok: true, status: "already_recorded", reasons: ["This click was already recorded."] });
  const { error } = await db.from("lessons").update({ active, switched_by: user!.id, switched_at: new Date().toISOString() }).eq("id", Number(body.lesson_id));
  return error ? reply({ ok: false, status: "error", reasons: [error.message] }, 500) : reply({ ok: true, status: active ? "on" : "off", reasons: [] });
}

const MODEL_KEYS = ["model_judgment", "model_extraction"];
const NUMBER_RANGES: Record<string, [number, number]> = {
  daily_run_cap: [0, 100], daily_budget_usd: [0, 20], ip_hourly_limit: [1, 120], max_businesses: [1, 10],
  review_deadline_days: [1, 14], lesson_expiry_days: [7, 365],
};
async function settingUpdate(req: Request, body: Record<string, unknown>) {
  const user = await member(req);
  if (!isReviewer(user)) return reply({ ok: false, status: "refused", reasons: ["Only a signed-in reviewer can change a switch or a limit."] }, 403);
  const key = String(body.key || ""), reason = String(body.reason || "").trim(), value = body.value;
  if (reason.length < 3) return reply({ ok: false, status: "refused", reasons: ["A change needs a reason."] }, 400);
  let ok = false;
  if (key === "paused" || key === "allow_osm_fallback") ok = typeof value === "boolean";
  else if (key in NUMBER_RANGES) ok = typeof value === "number" && value >= NUMBER_RANGES[key][0] && value <= NUMBER_RANGES[key][1];
  else if (key === "score_weights") ok = validWeights(value);
  else if (MODEL_KEYS.includes(key)) ok = typeof value === "string" && ALLOWED_MODELS.includes(value);
  if (!ok) return reply({ ok: false, status: "refused", reasons: [`That value is not allowed for ${key}.`] }, 400);
  const { data: before } = await db.from("settings").select("value").eq("key", key).maybeSingle();
  if (!before) return reply({ ok: false, status: "refused", reasons: ["Unknown setting."] }, 400);
  const { error: a } = await db.from("audit_log").insert({ actor: user!.id, action: "setting_change", request_id: String(body.request_id), detail: { key, from: before.value, to: value, reason } });
  if (a) return reply({ ok: true, status: "already_recorded", reasons: ["This click was already recorded."] });
  const { error } = await db.from("settings").update({ value, reason, changed_by: user!.id, changed_at: new Date().toISOString() }).eq("key", key);
  return error ? reply({ ok: false, status: "error", reasons: [error.message] }, 500) : reply({ ok: true, status: "saved", reasons: [`${key} changed.`] });
}

async function report(req: Request, body: Record<string, unknown>) {
  const user = await member(req);
  if (!user) return reply({ ok: false, status: "refused", reasons: ["Sign in first."] }, 401);
  const note = String(body.note || "").trim();
  if (note.length < 3) return reply({ ok: false, status: "refused", reasons: ["Say what went wrong (at least 3 characters)."] }, 400);
  const prospect_id = body.prospect_id ? String(body.prospect_id) : null, run_id = body.run_id ? String(body.run_id) : null;
  const { error: a } = await db.from("audit_log").insert({ actor: user.id, action: "report", prospect_id, request_id: String(body.request_id), detail: { run_id, note } });
  if (a) return reply({ ok: true, status: "already_recorded", reasons: ["This report was already sent."] });
  const { error } = await db.from("reports").insert({ prospect_id, run_id, reported_by: user.id, note: note.slice(0, 1000) });
  return error ? reply({ ok: false, status: "error", reasons: [error.message] }, 500) : reply({ ok: true, status: "reported", reasons: ["Thank you. Only reviewers can read reports."] });
}

async function exportMark(req: Request, body: Record<string, unknown>) {
  const user = await member(req);
  if (!user) return reply({ ok: false, status: "refused", reasons: ["Sign in first."] }, 401);
  const ids = (Array.isArray(body.ids) ? body.ids : []).map(String).slice(0, 500);
  const { error: a } = await db.from("audit_log").insert({ actor: user.id, action: "export", request_id: String(body.request_id), detail: { count: ids.length, ids } });
  if (a) return reply({ ok: true, status: "already_recorded", reasons: [] });
  const { data, error } = await db.from("prospects").update({ status: "exported" }).in("id", ids).in("status", ["approved", "exported"]).select("id");
  return error ? reply({ ok: false, status: "error", reasons: [error.message] }, 500) : reply({ ok: true, status: "exported", reasons: [`${data?.length || 0} approved row(s) marked exported.`] });
}

// ---- GET: readiness (no AI call) ----------------------------------------------------------------
async function readiness() {
  let settings: Settings = {};
  let dbOk = true;
  try {
    settings = await loadSettings();
  } catch {
    dbOk = false;
  }
  const ready = dbOk && hasLlmKey() && tavilyConfigured() && settings.paused !== true;
  const spent = dbOk ? await spentToday() : 0;
  const message = !dbOk ? "The database is not reachable."
    : !hasLlmKey() ? "ANTHROPIC_API_KEY is missing from Supabase Secrets."
    : !tavilyConfigured() ? "TAVILY_API_KEY is missing from Supabase Secrets (discovery would use the fallback)."
    : settings.paused === true ? "Paused by a reviewer (off switch)."
    : "Gambit is ready. POST a sweep with dry_run: true to test without saving.";
  return reply({
    ok: true, ready, message, statuses: STATUSES,
    fields: ["industry", "city", "services", "limit", "website", "notes"],
    paused: settings.paused === true, runs_today: dbOk ? await runsToday() : 0, daily_run_cap: num(settings, "daily_run_cap", 20),
    spent_today_usd: Number(spent.toFixed(4)), daily_budget_usd: num(settings, "daily_budget_usd", 3),
    ip_hourly_limit: num(settings, "ip_hourly_limit", 12), allow_osm_fallback: settings.allow_osm_fallback === true,
    models: ALLOWED_MODELS.map((m) => ({ id: m, ...MODELS[m] })),
    tools: { tavily: tavilyConfigured(), anthropic: hasLlmKey(), openstreetmap: true },
    skill: { name: SKILL.name, version: SKILL.version },
  });
}

Deno.serve(async (req) => {
  const t0 = Date.now();
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  let dry = false;
  try {
    if (req.method === "GET") return await readiness();
    if (req.method !== "POST") return reply({ ok: false, status: "refused", reasons: ["Use GET or POST."] }, 405);
    let body: Record<string, unknown> = {};
    const type = req.headers.get("content-type") || "";
    if (type.includes("multipart/form-data") || type.includes("application/x-www-form-urlencoded")) {
      const form = await req.formData();
      for (const [k, v] of form.entries()) body[k] = typeof v === "string" ? v : await v.text();
    } else {
      try {
        body = await req.json();
      } catch {
        return reply({ ok: false, status: "refused", reasons: ["The request body is not valid JSON."], dry_run: false, ms: Date.now() - t0 }, 400);
      }
    }
    dry = body.dry_run === true || body.dry_run === "true";
    switch (body.action ?? "run") {
      case "run": return await newSweep(req, body, t0);
      case "step": return await step(req, body, t0);
      case "review": return await review(req, body);
      case "lesson_toggle": return await lessonToggle(req, body);
      case "setting_update": return await settingUpdate(req, body);
      case "report": return await report(req, body);
      case "export_mark": return await exportMark(req, body);
      default: return reply({ ok: false, status: "refused", reasons: ["Unknown action."] }, 400);
    }
  } catch (e) {
    console.error(e);
    return reply({ ok: false, status: "error", reasons: ["Something failed inside the agent; nothing was guessed. " + (e instanceof Error ? e.message : "")], dry_run: dry, ms: Date.now() - t0 }, 500);
  }
});
