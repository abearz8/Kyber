// The database side of background AI jobs and the daily reschedule limit: Supabase functions from
// supabase/migrations/20261231000000_ai_jobs.sql in the iOS repo, called as the student (their own
// token), so row-level security applies and no service key is needed here.

export class JobsNotSetUp extends Error {}

export async function callRpc<T>(token: string, name: string, args: Record<string, unknown>): Promise<T> {
  const url = process.env.SUPABASE_URL;
  const anon = process.env.SUPABASE_ANON_KEY;
  if (!url || !anon) throw new JobsNotSetUp("SUPABASE_URL / SUPABASE_ANON_KEY are not configured");
  const res = await fetch(`${url}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: { apikey: anon, authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(args),
  });
  const text = await res.text();
  if (!res.ok) {
    // PGRST202: no such function, so the migration hasn't been run yet.
    if (res.status === 404 && text.includes("PGRST202")) throw new JobsNotSetUp(`${name} is missing`);
    throw new Error(`${name} failed (${res.status})`);
  }
  return (text ? JSON.parse(text) : null) as T;
}

export interface JobStart {
  state: "start" | "running" | "done" | "failed" | "limit";
  result?: unknown;
  error?: string;
  used?: number;
  limit?: number;
}

/** `fingerprint` identifies the exact request: the same id can be tried again, but only with the same content. */
export const startJob = (token: string, id: string, kind: string, tz: string, fingerprint: string) =>
  callRpc<JobStart>(token, "start_ai_job", { p_id: id, p_kind: kind, p_tz: tz, p_fingerprint: fingerprint });

/** Saves the outcome, trying twice: losing it would mean paying for the same work again. */
export async function finishJob(token: string, id: string, ok: boolean, result: unknown, error: string | null) {
  const args = { p_id: id, p_ok: ok, p_result: result ?? null, p_error: error };
  try {
    await callRpc(token, "finish_ai_job", args);
  } catch {
    await new Promise((r) => setTimeout(r, 1000));
    await callRpc(token, "finish_ai_job", args);
  }
}
