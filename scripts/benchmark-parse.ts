#!/usr/bin/env tsx
/**
 * Syllabus parser benchmark: runs every PDF in a folder through the parser,
 * records latency / tokens / stop reasons, and scores the output against
 * scripts/benchmark-expected.ts.
 *
 *   npx tsx scripts/benchmark-parse.ts --dir ~/Downloads/syllabus --out debug/bench/candidate
 *   npx tsx scripts/benchmark-parse.ts --dir … --lib debug/baseline-lib --out debug/bench/baseline
 *   npx tsx scripts/benchmark-parse.ts --score debug/bench/candidate     # re-score saved output, no API calls
 *
 * --lib points at a copy of src/lib (default: src/lib), so a snapshot of the old
 * parser can be measured on the same files and model configuration.
 * Needs ANTHROPIC_API_KEY in .env.local (see docs/CONTEXT.md for the shadowing caveat).
 */

import * as fs from "fs";
import * as path from "path";
import * as crypto from "crypto";
import { AsyncLocalStorage } from "async_hooks";
import { loadEnvConfig } from "@next/env";
import { BENCH, type BenchCase } from "./benchmark-expected";

const ROOT = path.resolve(__dirname, "..");
loadEnvConfig(ROOT);

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const expandHome = (p: string) => p.replace(/^~(?=$|\/)/, process.env.HOME ?? "~");

// ── usage capture: every Anthropic HTTP call is attributed to the file being parsed ──
interface CallRecord { model: string; input: number; output: number; cacheRead: number; cacheWrite: number; stop: string; ms: number; status: number }
const calls = new AsyncLocalStorage<CallRecord[]>();
const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const started = Date.now();
  const res = await realFetch(input, init);
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const bucket = calls.getStore();
  if (bucket && url.includes("api.anthropic.com")) {
    try {
      const j = await res.clone().json();
      bucket.push({
        model: j.model ?? "?",
        input: j.usage?.input_tokens ?? 0,
        output: j.usage?.output_tokens ?? 0,
        cacheRead: j.usage?.cache_read_input_tokens ?? 0,
        cacheWrite: j.usage?.cache_creation_input_tokens ?? 0,
        stop: j.stop_reason ?? (j.error ? `error:${j.error.type}` : "?"),
        ms: Date.now() - started,
        status: res.status,
      });
    } catch { /* streaming or non-JSON */ }
  }
  return res;
}) as typeof fetch;

// $ per million tokens (input, output) — claude-api pricing as of Dec 2026.
const PRICE: Record<string, [number, number]> = {
  "claude-haiku-4-5": [1, 5],
  "claude-sonnet-4-6": [3, 15],
  "claude-haiku-5-5": [0.1, 0.5], // prompts up to 100k tokens
  "claude-sonnet-5-5": [2, 10],
  "claude-opus-5-5": [4, 20],
};
function cost(r: CallRecord): number {
  const key = Object.keys(PRICE).find((k) => r.model.startsWith(k));
  const [pi, po] = key ? PRICE[key] : [3, 15];
  return (r.input * pi + r.cacheWrite * pi * 1.25 + r.cacheRead * pi * 0.1 + r.output * po) / 1e6;
}

// ── scoring ──
type AnyCourse = Record<string, any>;
const norm = (s: string) => (s || "").toLowerCase();

interface Score {
  file: string;
  compExpected: number; compMatched: number; compExtra: number; weightSum: number; sumOk: boolean;
  bonusExpected: number; bonusSeparate: number; bonusLeaked: number;
  datesExpected: number; datesExtracted: number; datesDelivered: number; datesSourceYear: number;
  tentativeExpected: number; tentativeFlagged: number;
  forbidden: number; rulesExpected: number; rulesFound: number;
  meetingsInvented: boolean; codeOk: boolean;
  unscheduledKept: number;
  missing: string[];
}

function isBonus(comp: AnyCourse): boolean {
  return comp.bonus === true;
}

function scoreComponents(course: AnyCourse, exp: BenchCase, missing: string[]) {
  const comps: AnyCourse[] = (course.gradeComponents ?? []).filter((x: AnyCourse) => !isBonus(x));
  const used = new Set<number>();
  let matched = 0;
  for (const e of exp.components) {
    let hit = comps.findIndex((x, i) => !used.has(i) && e.re.test(x.name) && Math.abs(x.weight - e.weight) < 0.051);
    if (hit >= 0) { used.add(hit); matched++; continue; }
    // A line of the grade table split into its pieces (4 × 7% assignments) still counts.
    const group = comps.map((x, i) => ({ x, i })).filter(({ x, i }) => !used.has(i) && e.re.test(x.name));
    const sum = group.reduce((s, g) => s + g.x.weight, 0);
    if (group.length > 1 && Math.abs(sum - e.weight) < 0.051) { group.forEach((g) => used.add(g.i)); matched++; continue; }
    missing.push(`grade: ${e.label} ${e.weight}%`);
  }
  const weightSum = Math.round(comps.reduce((s, x) => s + (x.weight || 0), 0) * 100) / 100;
  const bonusComps: AnyCourse[] = [...(course.gradeComponents ?? []).filter(isBonus), ...(course.bonusComponents ?? [])];
  const bonusSeparate = exp.bonus.filter((b) => bonusComps.some((x) => Math.abs(x.weight - b) < 0.051)).length;
  const bonusLeaked = comps.filter((x) => /bonus|extra credit|research particip/i.test(x.name)).length;
  return { matched, extra: comps.length - used.size, weightSum, bonusSeparate, bonusLeaked };
}

function dateMatches(actual: string | undefined, expected: string, requireYear: boolean): boolean {
  if (!actual) return false;
  if (expected.startsWith("--")) return actual.slice(4) === expected.slice(1);
  return requireYear ? actual === expected : actual.slice(5) === expected.slice(5);
}

function eventDate(e: AnyCourse): string | undefined {
  return e.sourceDate || e.date;
}

function scoreDates(raw: AnyCourse | null, course: AnyCourse, exp: BenchCase, missing: string[]) {
  const rawEvents: AnyCourse[] = raw?.events ?? [];
  const events: AnyCourse[] = course.events ?? [];
  let extracted = 0, delivered = 0, sourceYear = 0, tentFlag = 0;
  for (const e of exp.dates) {
    const inRaw = rawEvents.some((x) => e.re.test(x.title ?? "") && dateMatches(x.date, e.date, true));
    if (inRaw) extracted++;
    const hit = events.find((x) => e.re.test(x.title ?? "") && dateMatches(x.date, e.date, false));
    if (hit) delivered++;
    else missing.push(`date: ${e.label} ${e.date}${inRaw ? " (extracted, lost in normalize)" : ""}`);
    const src = events.find((x) => e.re.test(x.title ?? "") && dateMatches(eventDate(x), e.date, true));
    if (src) sourceYear++;
    if (e.tentative && (hit?.estimated || hit?.dateStatus === "tentative" || /tentative|subject to change/i.test(hit?.dateNote ?? ""))) tentFlag++;
  }
  return { extracted, delivered, sourceYear, tentFlag };
}

function scoreCourse(file: string, raw: AnyCourse | null, course: AnyCourse): Score | null {
  const exp = BENCH[file];
  if (!exp) return null;
  const missing: string[] = [];
  const comps = scoreComponents(course, exp, missing);
  const dates = scoreDates(raw, course, exp, missing);
  const events: AnyCourse[] = course.events ?? [];
  const forbidden = (exp.forbiddenEvents ?? []).reduce(
    (n, re) => n + events.filter((e) => re.test(e.title ?? "") && (e.weight ?? 0) > 0).length, 0);
  const ruleText = JSON.stringify([course.gradeComponents, course.policies, course.tips, course.gradeRules ?? []]);
  const rulesFound = (exp.rules ?? []).filter((re) => re.test(ruleText)).length;
  const minimums = (course.gradeComponents ?? []).some((x: AnyCourse) => (x.minimum ?? 0) > 0);
  if (exp.rules?.length && !rulesFound) missing.push("rule: pass/minimum rule not surfaced");
  return {
    file,
    compExpected: exp.components.length, compMatched: comps.matched, compExtra: comps.extra,
    weightSum: comps.weightSum, sumOk: Math.abs(comps.weightSum - 100) <= 0.5,
    bonusExpected: exp.bonus.length, bonusSeparate: comps.bonusSeparate, bonusLeaked: comps.bonusLeaked,
    datesExpected: exp.dates.length, datesExtracted: dates.extracted, datesDelivered: dates.delivered, datesSourceYear: dates.sourceYear,
    tentativeExpected: exp.dates.filter((x) => x.tentative).length, tentativeFlagged: dates.tentFlag,
    forbidden, rulesExpected: exp.rules?.length ?? 0, rulesFound: minimums && rulesFound === 0 ? 1 : rulesFound,
    meetingsInvented: !!exp.noMeetings && !!course.classMeetings && (course.classMeetings.days ?? []).length > 0,
    codeOk: exp.code.test(course.code ?? ""),
    unscheduledKept: (course.unscheduled ?? []).length,
    missing,
  };
}

function report(dir: string) {
  const metrics = JSON.parse(fs.readFileSync(path.join(dir, "metrics.json"), "utf-8")) as Record<string, any>[];
  const rows: Score[] = [];
  for (const m of metrics) {
    const base = path.join(dir, m.slug);
    if (!fs.existsSync(path.join(base, "course.json"))) continue;
    const course = JSON.parse(fs.readFileSync(path.join(base, "course.json"), "utf-8"));
    const raw = fs.existsSync(path.join(base, "raw.json")) ? JSON.parse(fs.readFileSync(path.join(base, "raw.json"), "utf-8")) : null;
    const s = scoreCourse(m.file, raw, course);
    if (s) rows.push(s);
  }
  const sum = (k: keyof Score) => rows.reduce((n, r) => n + (Number(r[k]) || 0), 0);
  console.log(`\n=== ${dir}`);
  console.log("file".padEnd(46), "grades  extra sum    bonus  dates(extr/deliv/srcYr) tent  forb rules code");
  for (const r of rows) {
    console.log(
      r.file.padEnd(46),
      `${r.compMatched}/${r.compExpected}`.padEnd(7), String(r.compExtra).padEnd(5), `${r.weightSum}${r.sumOk ? "" : "!"}`.padEnd(6),
      `${r.bonusSeparate}/${r.bonusExpected}${r.bonusLeaked ? " leak" + r.bonusLeaked : ""}`.padEnd(7),
      `${r.datesExtracted}/${r.datesDelivered}/${r.datesSourceYear} of ${r.datesExpected}`.padEnd(24),
      `${r.tentativeFlagged}/${r.tentativeExpected}`.padEnd(5), String(r.forbidden).padEnd(5),
      `${r.rulesFound}/${r.rulesExpected}`.padEnd(6), r.codeOk ? "ok" : "BAD",
      r.meetingsInvented ? " INVENTED-MEETINGS" : "",
    );
    for (const miss of r.missing) console.log("   ·", miss);
  }
  const lat = metrics.map((m) => m.ms).sort((a, b) => a - b);
  const pct = (p: number) => lat[Math.min(lat.length - 1, Math.floor(p * lat.length))];
  const totals = {
    files: metrics.length,
    failures: metrics.filter((m) => m.error).length,
    gradeRecall: `${sum("compMatched")}/${sum("compExpected")}`,
    gradeExtras: sum("compExtra"),
    sumsAt100: `${rows.filter((r) => r.sumOk).length}/${rows.length}`,
    bonusSeparate: `${sum("bonusSeparate")}/${sum("bonusExpected")}`,
    bonusLeaked: sum("bonusLeaked"),
    datesExtracted: `${sum("datesExtracted")}/${sum("datesExpected")}`,
    datesDelivered: `${sum("datesDelivered")}/${sum("datesExpected")}`,
    datesWithSourceYear: `${sum("datesSourceYear")}/${sum("datesExpected")}`,
    tentativeFlagged: `${sum("tentativeFlagged")}/${sum("tentativeExpected")}`,
    rulesSurfaced: `${sum("rulesFound")}/${sum("rulesExpected")}`,
    forbiddenGraded: sum("forbidden"),
    inventedMeetings: rows.filter((r) => r.meetingsInvented).length,
    unscheduledKept: sum("unscheduledKept"),
    p50ms: pct(0.5), p95ms: pct(0.95),
    inputTokens: metrics.reduce((n, m) => n + m.input, 0),
    outputTokens: metrics.reduce((n, m) => n + m.output, 0),
    requests: metrics.reduce((n, m) => n + m.requests, 0),
    truncated: metrics.filter((m) => m.stops.includes("max_tokens")).length,
    costUSD: Math.round(metrics.reduce((n, m) => n + m.cost, 0) * 10000) / 10000,
  };
  console.log("\nTOTALS", JSON.stringify(totals, null, 2));
  fs.writeFileSync(path.join(dir, "score.json"), JSON.stringify({ totals, rows }, null, 2));
}

async function run() {
  const dir = expandHome(flag("--dir") ?? path.join(process.env.HOME ?? "", "Downloads/syllabus"));
  const out = path.resolve(ROOT, flag("--out") ?? "debug/bench/candidate");
  const lib = path.resolve(ROOT, flag("--lib") ?? "src/lib");
  const only = flag("--only");
  const concurrency = Number(flag("--concurrency") ?? 4);
  const { parseBytesDebug } = await import(path.join(lib, "parser/index.ts"));
  fs.mkdirSync(out, { recursive: true });
  const files = fs.readdirSync(dir).filter((f) => f.toLowerCase().endsWith(".pdf") && (!only || f.includes(only))).sort();
  const metrics: Record<string, any>[] = [];
  let next = 0;
  async function worker() {
    while (next < files.length) {
      const file = files[next++];
      const data = fs.readFileSync(path.join(dir, file));
      const slug = file.replace(/\.pdf$/i, "");
      const bucket: CallRecord[] = [];
      const started = Date.now();
      let error: string | undefined;
      await calls.run(bucket, async () => {
        try {
          const dbg = await parseBytesDebug(data, file, undefined, { preserveSourceDates: true });
          const base = path.join(out, slug);
          fs.mkdirSync(base, { recursive: true });
          fs.writeFileSync(path.join(base, "raw.json"), JSON.stringify(dbg.raw, null, 2));
          fs.writeFileSync(path.join(base, "course.json"), JSON.stringify(dbg.course, null, 2));
          fs.writeFileSync(path.join(base, "content.txt"), dbg.content.kind === "text" ? dbg.content.text : "(pdf/vision path)");
        } catch (e) {
          error = e instanceof Error ? e.message : String(e);
        }
      });
      const ms = Date.now() - started;
      const m = {
        file, slug, ms, error,
        sha256: crypto.createHash("sha256").update(data).digest("hex").slice(0, 16),
        requests: bucket.length,
        input: bucket.reduce((n, r) => n + r.input + r.cacheRead + r.cacheWrite, 0),
        output: bucket.reduce((n, r) => n + r.output, 0),
        cost: bucket.reduce((n, r) => n + cost(r), 0),
        stops: bucket.map((r) => r.stop),
        models: [...new Set(bucket.map((r) => r.model))],
      };
      metrics.push(m);
      console.log(`${error ? "✗" : "✓"} ${file} ${ms}ms in=${m.input} out=${m.output} stops=${m.stops.join(",")} ${error ?? ""}`);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, files.length) }, worker));
  metrics.sort((a, b) => a.file.localeCompare(b.file));
  fs.writeFileSync(path.join(out, "metrics.json"), JSON.stringify(metrics, null, 2));
  report(out);
}

const scoreDir = flag("--score");
if (scoreDir) report(path.resolve(ROOT, scoreDir));
else run().catch((e) => { console.error(e); process.exit(1); });
