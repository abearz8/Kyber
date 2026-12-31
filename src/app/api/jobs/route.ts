import { createHash } from "crypto";
import { NextRequest, NextResponse, after } from "next/server";
import { getClient, parseBytes } from "@/lib/parser";
import { extractGrading } from "@/lib/parser/grading";
import { readRescheduleInput, reschedule } from "@/lib/reschedule";
import { finishJob, JobsNotSetUp, startJob } from "@/lib/jobs";
import { PALETTE } from "@/lib/types";
import { tokenFromRequest, userFromRequest } from "@/lib/auth";

// AI work that carries on when the student leaves the app. The app makes the job's id, so sending
// the same request again joins the job instead of starting (and paying for) another. The reply
// carries the result when the app is still there to hear it; either way it's saved for the app to
// collect later. The uploaded file is only ever held in memory.
//
// multipart: id, kind=syllabus, tz, colorIndex, file       JSON: id, kind=reschedule, tz, note, plan, now, studyTimes

export const maxDuration = 300;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BYTES = 12 * 1024 * 1024;

const fail = (status: number, error: string, extra: object = {}) => NextResponse.json({ error, ...extra }, { status });

export async function POST(req: NextRequest): Promise<NextResponse> {
  if (!process.env.ANTHROPIC_API_KEY) return fail(500, "Claude isn't configured on the server");
  const user = await userFromRequest(req).catch(() => null);
  if (!user) return fail(401, "Sign in again to use Kyber.");
  const token = tokenFromRequest(req);

  let id = "", kind = "", tz = "", fingerprint = "";
  let work: () => Promise<unknown>;
  try {
    if ((req.headers.get("content-type") || "").includes("multipart/form-data")) {
      const form = await req.formData();
      id = String(form.get("id") ?? "");
      kind = String(form.get("kind") ?? "");
      tz = String(form.get("tz") ?? "");
      const file = form.get("file");
      if (kind !== "syllabus" || !(file instanceof File)) return fail(400, "No file provided");
      if (file.size > MAX_BYTES) return fail(413, "That file is over 12 MB");
      const data = Buffer.from(await file.arrayBuffer());
      fingerprint = createHash("sha256").update(data).digest("hex");
      const color = PALETTE[Math.abs(Math.trunc(Number(form.get("colorIndex")) || 0)) % PALETTE.length];
      work = async () => {
        // The grading read only sharpens the breakdown, so the course stands without it.
        const [course, grading] = await Promise.all([
          parseBytes(data, file.name, color, { preserveSourceDates: true }),
          extractGrading(data, file.type, getClient()).catch((e) => {
            console.error("[jobs] grading read failed:", e instanceof Error ? e.message : e);
            return null;
          }),
        ]);
        return { courses: [course], grading };
      };
    } else {
      const body = (await req.json()) as Record<string, unknown>;
      id = String(body.id ?? "");
      kind = String(body.kind ?? "");
      tz = String(body.tz ?? "");
      const input = readRescheduleInput(body);
      if (kind !== "reschedule" || !input) return fail(400, "That note couldn't be read");
      fingerprint = createHash("sha256").update(JSON.stringify([input.note, input.plan, input.now, input.studyTimes])).digest("hex");
      work = () => reschedule(input, getClient());
    }
  } catch {
    return fail(400, "Bad request");
  }
  if (!UUID.test(id)) return fail(400, "Bad job id");

  let start;
  try {
    start = await startJob(token, id, kind, tz.slice(0, 64), fingerprint);
  } catch (e) {
    // 501 tells the app to use the older routes until the migration has been run.
    if (e instanceof JobsNotSetUp) return fail(501, "Background jobs aren't set up yet");
    console.error("[jobs] start failed:", e instanceof Error ? e.message : e);
    return fail(503, "Kyber couldn't start that. Try again in a minute.");
  }
  const quota = { used: start.used, limit: start.limit };
  switch (start.state) {
    case "limit":
      return fail(429, kind === "reschedule" ? "You've used today's reschedules." : "Too many uploads today. Try again tomorrow.", quota);
    case "done":
      return NextResponse.json({ status: "done", result: start.result ?? null });
    case "running":
      return NextResponse.json({ status: "running" }, { status: 202 });
    case "failed":
      return NextResponse.json({ status: "failed", error: start.error });
  }

  const running = (async () => {
    try {
      const result = await work();
      await finishJob(token, id, true, result, null);
      return NextResponse.json({ status: "done", result, ...quota });
    } catch (e) {
      const message = e instanceof Error ? e.message : "It didn't finish";
      console.error(`[jobs] ${kind} failed:`, message);
      await finishJob(token, id, false, null, "Kyber's reader hit a problem.").catch(() => {});
      return NextResponse.json({ status: "failed", error: "Kyber's reader hit a problem." });
    }
  })();
  // Keeps the function alive until the work is saved, even if the phone has gone.
  after(() => running.then(() => undefined));
  return running;
}
