#!/usr/bin/env tsx
/**
 * Grading-scheme benchmark: sends each PDF the way the iOS app does (ClaudeGrading.swift) and
 * scores the breakdown against scripts/benchmark-expected.ts, for several models side by side.
 *
 *   npx tsx scripts/benchmark-grading.ts --models claude-opus-5-5,claude-sonnet-5-5,claude-haiku-5-5
 *
 * The prompt is read from the Swift source so it can't drift; the schema below mirrors it.
 * Needs ANTHROPIC_API_KEY in .env.local.
 */
import * as fs from "fs";
import * as path from "path";
import { loadEnvConfig } from "@next/env";
import { BENCH } from "./benchmark-expected";

const ROOT = path.resolve(__dirname, "..");
loadEnvConfig(ROOT);
const args = process.argv.slice(2);
const flag = (n: string, d: string) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const HOME = process.env.HOME ?? "~";
const dir = flag("--dir", path.join(HOME, "Downloads/syllabus"));
const swift = flag("--swift", path.join(HOME, "Desktop/Kyber Test/Kyber Test/ClaudeGrading.swift"));
const out = path.resolve(ROOT, flag("--out", "debug/bench/grading"));
const effort = flag("--effort", "medium");
const models = flag("--models", "claude-opus-5-5,claude-sonnet-5-5,claude-haiku-5-5").split(",");
/** The server's own path: text first, page images when needed. Uses the server's model. */
const viaLib = args.includes("--lib");
const concurrency = Number(flag("--concurrency", "4")); // per model

const PRICE: Record<string, [number, number]> = {
  "claude-opus-5-5": [4, 20], "claude-sonnet-5-5": [2, 10], "claude-haiku-5-5": [0.1, 0.5],
};

const block = fs.readFileSync(swift, "utf-8").match(/static let systemPrompt = """\n([\s\S]*?)\n\s*"""/);
if (!block) throw new Error("systemPrompt not found in " + swift);
const system = block[1].replace(/^ {4}/gm, "").replace(/\\\n/g, "").replace(/\\"/g, '"');

const obj = (properties: Record<string, unknown>) =>
  ({ type: "object", properties, required: Object.keys(properties), additionalProperties: false });
const str = { type: "string" }, num = { type: "number" };
const arr = (items: unknown) => ({ type: "array", items });
const schema = obj({
  courses: arr(obj({
    code: str, title: str,
    schemes: arr(obj({
      label: str,
      items: arr(obj({
        name: str,
        weight: { ...num, description: "Percent of the final grade." },
        kind: { type: "string", enum: ["single", "several", "ongoing"] },
        minimum: { ...num, description: "Least percent needed on this item to pass the course; 0 if none." },
        minimum_quote: str, note: str,
      })),
    })),
    pass_groups: arr(obj({
      label: { type: "string", description: 'Short name of the part, e.g. "Lecture part", "Lab part", "Exams".' },
      items: arr(str), minimum: num, quote: str,
    })),
  })),
});

interface Item { name: string; weight: number; minimum: number; minimum_quote: string; note: string }
interface Row { file: string; ms: number; input: number; output: number; error?: string; matched: number; expected: number; extra: number; sumOk: boolean; rules: string; missing: string[]; via?: string }

async function one(model: string, file: string): Promise<Row> {
  const exp = BENCH[file] ?? { components: [], rules: [] };
  const row: Row = { file, ms: 0, input: 0, output: 0, matched: 0, expected: exp.components.length, extra: 0, sumOk: false, rules: "", missing: [] };
  const started = Date.now();
  try {
    let answer: any;
    if (viaLib) {
      const { extractGrading } = await import("../src/lib/parser/grading");
      const { getClient } = await import("../src/lib/parser");
      answer = await extractGrading(fs.readFileSync(path.join(dir, file)), "application/pdf", getClient(), (u) => {
        row.input += u.input; row.output += u.output; row.via = (row.via ? row.via + "+" : "") + u.source;
      });
      row.ms = Date.now() - started;
    } else {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      signal: AbortSignal.timeout(150_000), // the app's own timeout
      headers: {
        "content-type": "application/json", "x-api-key": process.env.ANTHROPIC_API_KEY ?? "",
        "anthropic-version": "2026-10-21",
      },
      // The app also asks for a server-side fallback; left out so each score is one model's own.
      body: JSON.stringify({
        model, max_tokens: 16000, system,
        messages: [{ role: "user", content: [
          { type: "document", source: { type: "base64", media_type: "application/pdf", data: fs.readFileSync(path.join(dir, file)).toString("base64") } },
          { type: "text", text: "Extract the grading scheme of every course in this syllabus." },
        ] }],
        output_config: { effort, format: { type: "json_schema", schema } },
      }),
    });
    const j = await res.json() as any;
    row.ms = Date.now() - started;
    if (!res.ok) throw new Error(`${res.status} ${j.error?.message}`);
    row.input = (j.usage.input_tokens ?? 0) + (j.usage.cache_read_input_tokens ?? 0) + (j.usage.cache_creation_input_tokens ?? 0);
    row.output = j.usage.output_tokens;
    if (j.stop_reason !== "end_turn") throw new Error(`stop_reason ${j.stop_reason}`);
    answer = JSON.parse(j.content.find((b: any) => b.type === "text").text);
    }
    fs.mkdirSync(path.join(out, model), { recursive: true });
    fs.writeFileSync(path.join(out, model, file.replace(/\.pdf$/i, ".json")), JSON.stringify(answer, null, 2));
    // Best scheme of any course: a syllabus with several breakdowns is right if one matches.
    const schemes: Item[][] = answer.courses.flatMap((c: any) => c.schemes.map((s: any) => s.items));
    let best = -1;
    for (const items of schemes) {
      const used = new Set<number>(); const missing: string[] = [];
      for (const e of exp.components) {
        const hit = items.findIndex((x, i) => !used.has(i) && e.re.test(x.name) && Math.abs(x.weight - e.weight) < 0.051);
        if (hit >= 0) { used.add(hit); continue; }
        const group = items.map((x, i) => ({ x, i })).filter(({ x, i }) => !used.has(i) && e.re.test(x.name));
        if (group.length > 1 && Math.abs(group.reduce((s, g) => s + g.x.weight, 0) - e.weight) < 0.051) group.forEach((g) => used.add(g.i));
        else missing.push(`${e.label} ${e.weight}%`);
      }
      const matched = exp.components.length - missing.length;
      if (matched > best) {
        best = matched;
        Object.assign(row, { matched, missing, extra: items.length - used.size, sumOk: Math.abs(items.reduce((s, x) => s + x.weight, 0) - 100) <= 2 });
      }
    }
    const ruleText = JSON.stringify(answer);
    row.rules = `${(exp.rules ?? []).filter((r) => r.test(ruleText)).length}/${exp.rules?.length ?? 0}`;
  } catch (e) {
    row.ms = Date.now() - started;
    row.error = e instanceof Error ? e.message : String(e);
  }
  return row;
}

async function main() {
  fs.mkdirSync(out, { recursive: true });
  const files = args.includes("--all") ? fs.readdirSync(dir).filter((f) => /\.pdf$/i.test(f)).sort() : Object.keys(BENCH).filter((f) => fs.existsSync(path.join(dir, f)));
  const all = await Promise.all(models.map(async (model) => {
    const rows: Row[] = []; let next = 0;
    await Promise.all(Array.from({ length: concurrency }, async () => { while (next < files.length) rows.push(await one(model, files[next++])); }));
    return { model, rows: rows.sort((a, b) => a.file.localeCompare(b.file)) };
  }));
  for (const { model, rows } of all) {
    const sum = (f: (r: Row) => number) => rows.reduce((n, r) => n + f(r), 0);
    const [pi, po] = PRICE[model] ?? [NaN, NaN];
    const cost = (sum((r) => r.input) * pi + sum((r) => r.output) * po) / 1e6;
    const lat = rows.map((r) => r.ms).sort((a, b) => a - b);
    console.log(`\n=== ${model}: grades ${sum((r) => r.matched)}/${sum((r) => r.expected)}, extras ${sum((r) => r.extra)}, sums ok ${rows.filter((r) => r.sumOk).length}/${rows.length}, ` +
      `errors ${rows.filter((r) => r.error).length}, in ${sum((r) => r.input)}, out ${sum((r) => r.output)}, $${(cost / rows.length).toFixed(4)}/syllabus, median ${lat[lat.length >> 1]}ms, max ${lat[lat.length - 1]}ms`);
    for (const r of rows) console.log(`  ${r.file.padEnd(44)} ${r.matched}/${r.expected} extra ${r.extra} rules ${r.rules || "-"} ${r.ms}ms ${r.via ?? ""} ${r.error ?? ""}${r.missing.length ? " missing: " + r.missing.join("; ") : ""}`);
  }
  fs.writeFileSync(path.join(out, "summary.json"), JSON.stringify(all, null, 2));
}
main().catch((e) => { console.error(e); process.exit(1); });
