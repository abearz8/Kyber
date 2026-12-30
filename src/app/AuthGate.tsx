"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { useStore } from "@/hooks/useStore";
import { supabase, webAuthEnabled } from "@/lib/webAuth";
import SignInScreen, { NewPasswordScreen } from "@/components/auth/SignInScreen";
import MobileShell from "@/components/shared/MobileShell";

/** Which account the semester saved in this browser belongs to. */
const OWNER_KEY = "kyber-owner-v1";

interface AuthValue { email: string | null; signOut: () => Promise<void> }
const AuthContext = createContext<AuthValue>({ email: null, signOut: async () => {} });
export const useAuth = () => useContext(AuthContext);

/** Shows the sign-in screen until there's a session. Passes straight through when web sign-in is off. */
export default function AuthGate({ children }: { children: ReactNode }) {
  return webAuthEnabled ? <Gate>{children}</Gate> : <>{children}</>;
}

function Gate({ children }: { children: ReactNode }) {
  const { dispatch, hydrated } = useStore();
  const [session, setSession] = useState<Session | null | undefined>(undefined); // undefined: still loading
  const [recovering, setRecovering] = useState(false);
  const [ready, setReady] = useState(false);
  const userId = session?.user.id;

  useEffect(() => {
    const auth = supabase()!.auth;
    const { data } = auth.onAuthStateChange((event, next) => {
      if (event === "PASSWORD_RECOVERY") setRecovering(true);
      setSession(next);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  // One browser, two students: never show the last account's semester to the next one.
  useEffect(() => {
    if (!userId) { setReady(false); return; }
    if (!hydrated) return;
    const owner = localStorage.getItem(OWNER_KEY);
    if (owner && owner !== userId) dispatch({ type: "RESET" });
    localStorage.setItem(OWNER_KEY, userId);
    setReady(true);
  }, [userId, hydrated, dispatch]);

  if (session === null) return <MobileShell><SignInScreen /></MobileShell>;
  if (!session || !ready) return <MobileShell>{null}</MobileShell>;
  if (recovering) return <MobileShell><NewPasswordScreen onDone={() => setRecovering(false)} /></MobileShell>;

  const value: AuthValue = {
    email: session.user.email ?? null,
    signOut: async () => { await supabase()!.auth.signOut({ scope: "local" }); },
  };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
