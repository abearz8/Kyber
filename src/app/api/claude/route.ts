import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { tokenFromRequest, userFromRequest, rateLimited } from "@/lib/auth";
import { callRpc, JobsNotSetUp } from "@/lib/jobs";

// Proxy for the Kyber iOS app's Claude calls ("Tell Kyber what's changed" and the grading-scheme
// read of each uploaded syllabus). The app sends a normal Messages API body; this route checks
// the student's Supabase token, pins the model, and adds the API key, which never ships in the app.

export const maxDuration = 180;

const ALLOWED_MODELS = new Set(
  (process.env.CLAUDE_ALLOWED_MODELS || "claude-opus-5-5,claude-sonnet-5-5,claude-haiku-5-5")
    .split(",")
    .map((m) => m.trim())
);
const MAX_BODY_BYTES = 20 * 1024 * 1024; // syllabus PDFs go up as base64 documents
const MAX_TOKENS_CAP = 16_000;

export async function POST(req: NextRequest): Promise<NextResponse> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return NextResponse.json({ error: { message: "Claude isn't configured on the server" } }, { status: 500 });

  const user = await userFromRequest(req).catch(() => null);
  if (!user) return NextResponse.json({ error: { message: "Sign in again to use Kyber." } }, { status: 401 });

  if (rateLimited(`claude:${user.id}`, Number(process.env.CLAUDE_PER_HOUR || 60), 60 * 60_000)) {
    return NextResponse.json({ error: { message: "rate limit: try again in a few minutes" } }, { status: 429 });
  }

  const raw = await req.text();
  if (raw.length > MAX_BODY_BYTES) {
    return NextResponse.json({ error: { message: "Request too large" } }, { status: 413 });
  }

  let body: Record<string, unknown>;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: { message: "Bad JSON" } }, { status: 400 });
  }
  if (typeof body.model !== "string" || !ALLOWED_MODELS.has(body.model)) {
    body.model = process.env.CLAUDE_MODEL || "claude-opus-5-5";
  }
  if (typeof body.max_tokens !== "number" || body.max_tokens > MAX_TOKENS_CAP) body.max_tokens = MAX_TOKENS_CAP;
  delete body.stream; // the app reads one JSON reply

  // Builds before 21 reschedule through here, as a conversation with tools. Its first turn takes one of
  // the day's three reschedules, so an older app can't get around the limit.
  const messages = Array.isArray(body.messages) ? body.messages : [];
  if (Array.isArray(body.tools) && body.tools.length > 0 && !messages.some((m) => m?.role === "assistant")) {
    const tz = /\(([A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)*)\)/.exec(JSON.stringify(messages[0] ?? ""))?.[1] ?? "UTC";
    try {
      const quota = await callRpc<{ allowed: boolean }>(tokenFromRequest(req), "use_reschedule", { p_id: randomUUID(), p_tz: tz });
      if (!quota.allowed) {
        return NextResponse.json({ error: { message: "you've used today's three reschedules" } }, { status: 429 });
      }
    } catch (e) {
      if (!(e instanceof JobsNotSetUp)) {
        return NextResponse.json({ error: { message: "try again in a minute" } }, { status: 503 });
      }
    }
  }
  body.metadata = { user_id: user.id };

  const upstream = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": key,
      "anthropic-version": req.headers.get("anthropic-version") || "2026-10-21",
      ...(req.headers.get("anthropic-beta") ? { "anthropic-beta": req.headers.get("anthropic-beta") as string } : {}),
    },
    body: JSON.stringify(body),
  });

  const text = await upstream.text();
  return new NextResponse(text, {
    status: upstream.status,
    headers: { "content-type": upstream.headers.get("content-type") || "application/json" },
  });
}
