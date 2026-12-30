"use client";

// Supabase sign-in for the web app. Same accounts as the iOS app.
//
// Off unless NEXT_PUBLIC_WEB_AUTH=1 (plus the public Supabase URL and key) is set at build time, so
// the beta keeps working without accounts until launch. Turn on REQUIRE_AUTH=1 on the server only
// after a build with this on is live.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";

export const webAuthEnabled = process.env.NEXT_PUBLIC_WEB_AUTH === "1" && !!url && !!key;

let client: SupabaseClient | null = null;

/** The browser client, or null when web sign-in is off. Refreshes its own tokens. */
export function supabase(): SupabaseClient | null {
  if (!webAuthEnabled || typeof window === "undefined") return null;
  client ??= createClient(url, key);
  return client;
}

/** Headers for our own API routes: the signed-in user's token, or nothing. */
export async function authHeaders(): Promise<Record<string, string>> {
  const { data } = (await supabase()?.auth.getSession()) ?? { data: null };
  const token = data?.session?.access_token;
  return token ? { Authorization: `Bearer ${token}` } : {};
}
