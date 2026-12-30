"use client";

import { useState, type CSSProperties, type FormEvent } from "react";
import OnboardingFrame from "@/components/onboarding/OnboardingFrame";
import { OutlineButton, PrimaryButton, TextLink } from "@/components/shared/ui";
import { supabase } from "@/lib/webAuth";

type Mode = "signIn" | "signUp" | "reset";

const input: CSSProperties = {
  width: "100%", height: 52, borderRadius: 14, border: "1.5px solid var(--line)", background: "var(--surface)",
  padding: "0 16px", fontSize: 17, color: "var(--ink)", fontFamily: "inherit",
};
const note: CSSProperties = { fontSize: 15, fontWeight: 500, textAlign: "center", margin: 0, lineHeight: 1.45 };
const MIN_PASSWORD = 8;

/** Email and Google sign-in, account creation and password reset. Same accounts as the iOS app. */
export default function SignInScreen() {
  const [mode, setMode] = useState<Mode>("signIn");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const ok = email.includes("@") && (mode === "reset" || password.length >= (mode === "signUp" ? MIN_PASSWORD : 1));

  function go(next: Mode) { setMode(next); setError(null); setInfo(null); }

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    if (!ok || busy) return;
    setBusy(true); setError(null); setInfo(null);
    const auth = supabase()!.auth;
    const redirect = window.location.origin;
    const address = email.trim();
    try {
      if (mode === "signIn") {
        const { error } = await auth.signInWithPassword({ email: address, password });
        if (error) throw error;
      } else if (mode === "signUp") {
        const { data, error } = await auth.signUp({ email: address, password, options: { emailRedirectTo: redirect } });
        if (error) throw error;
        if (!data.session) setInfo("Check your email to confirm your account, then come back here.");
      } else {
        const { error } = await auth.resetPasswordForEmail(address, { redirectTo: redirect });
        if (error) throw error;
        setInfo("If that email has an account, a reset link is on its way.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function google() {
    setError(null);
    const { error } = await supabase()!.auth.signInWithOAuth({ provider: "google", options: { redirectTo: window.location.origin } });
    if (error) setError(error.message);
  }

  const title = mode === "signIn" ? "Welcome back." : mode === "signUp" ? "Create your account." : "Reset your password.";
  const action = mode === "signIn" ? "Sign in" : mode === "signUp" ? "Create account" : "Send reset link";

  return (
    <OnboardingFrame title={title} sub={mode === "reset" ? "We'll email you a link to set a new one." : "Use the same account as the Kyber app."}>
      <form onSubmit={submit} style={{ marginTop: 22, display: "flex", flexDirection: "column", gap: 12 }}>
        <input style={input} type="email" autoComplete="email" aria-label="Email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
        {mode !== "reset" && (
          <input
            style={input} type="password" aria-label="Password" value={password} onChange={(e) => setPassword(e.target.value)}
            autoComplete={mode === "signUp" ? "new-password" : "current-password"}
            placeholder={mode === "signUp" ? `Password (${MIN_PASSWORD}+ characters)` : "Password"}
          />
        )}
        <PrimaryButton label={busy ? "One moment…" : action} disabled={!ok || busy} />
      </form>
      {mode !== "reset" && <OutlineButton label="Continue with Google" height={52} onClick={google} style={{ marginTop: 12, width: "100%", borderRadius: 14 }} />}

      <div aria-live="polite" style={{ marginTop: 14 }}>
        {error && <p style={{ ...note, color: "#B23B3B" }}>{error}</p>}
        {info && <p style={{ ...note, color: "var(--text-2)" }}>{info}</p>}
      </div>

      <div style={{ marginTop: 14, display: "flex", flexDirection: "column", alignItems: "center", gap: 12 }}>
        {mode === "signIn" && <TextLink label="New here? Create an account" size={16} onClick={() => go("signUp")} />}
        {mode === "signIn" && <TextLink label="Forgot your password?" size={16} onClick={() => go("reset")} />}
        {mode !== "signIn" && <TextLink label="Back to sign in" size={16} onClick={() => go("signIn")} />}
        <p style={{ ...note, color: "var(--text-3)", fontSize: 14 }}>
          By continuing you agree to the <a href="https://learnkyber.com/terms" target="_blank" rel="noreferrer">Terms</a> and{" "}
          <a href="https://learnkyber.com/privacy" target="_blank" rel="noreferrer">Privacy policy</a>.
        </p>
      </div>
    </OnboardingFrame>
  );
}

/** Shown after a password-reset link signs the student in. */
export function NewPasswordScreen({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ok = password.length >= MIN_PASSWORD && !busy;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!ok) return;
    setBusy(true); setError(null);
    const { error } = await supabase()!.auth.updateUser({ password });
    setBusy(false);
    if (error) setError(error.message);
    else onDone();
  }

  return (
    <OnboardingFrame title="Set a new password.">
      <form onSubmit={submit} style={{ marginTop: 22, display: "flex", flexDirection: "column", gap: 12 }}>
        <input style={input} type="password" autoComplete="new-password" aria-label="New password" placeholder={`New password (${MIN_PASSWORD}+ characters)`} value={password} onChange={(e) => setPassword(e.target.value)} />
        <PrimaryButton label={busy ? "Saving…" : "Save password"} disabled={!ok} />
        {error && <p style={{ ...note, color: "#B23B3B" }}>{error}</p>}
      </form>
    </OnboardingFrame>
  );
}
