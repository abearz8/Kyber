// Verifies the Supabase access token the Kyber iOS app sends as `Authorization: Bearer …`.
// Uses Supabase's own /auth/v1/user endpoint, so there's no JWT secret to configure here.
//
// Env: SUPABASE_URL, SUPABASE_ANON_KEY (the public/publishable key).

export type KyberUser = { id: string; email?: string };

const cache = new Map<string, { user: KyberUser; until: number }>();

export function tokenFromRequest(req: Request): string {
  const header = req.headers.get("authorization") || "";
  return header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
}

export async function userFromRequest(req: Request): Promise<KyberUser | null> {
  const token = tokenFromRequest(req);
  if (!token) return null;

  const hit = cache.get(token);
  if (hit && hit.until > Date.now()) return hit.user;

  const url = process.env.SUPABASE_URL;
  const anon = process.env.SUPABASE_ANON_KEY;
  if (!url || !anon) throw new Error("SUPABASE_URL / SUPABASE_ANON_KEY are not configured");

  const res = await fetch(`${url}/auth/v1/user`, {
    headers: { apikey: anon, authorization: `Bearer ${token}` },
  });
  if (!res.ok) return null;
  const body = (await res.json()) as { id?: string; email?: string };
  if (!body.id) return null;
  const user = { id: body.id, email: body.email };
  cache.set(token, { user, until: Date.now() + 5 * 60_000 });
  if (cache.size > 5000) cache.clear();
  return user;
}

// Simple per-user, per-instance limit. Swap for Upstash/Vercel KV if you need it across instances.
const hits = new Map<string, number[]>();
export function rateLimited(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const list = (hits.get(key) || []).filter((t) => now - t < windowMs);
  list.push(now);
  hits.set(key, list);
  return list.length > max;
}
