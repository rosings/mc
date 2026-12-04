import type { User } from "@supabase/supabase-js";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { flushPending, guestDataCount, setStorageUser, setSyncErrorHandler, syncFromServer } from "./storage";
import { supabase } from "./supabase";

type SyncState = "idle" | "syncing" | "error";

interface AuthValue {
  user: User | null;
  /** true until the stored session has been checked */
  loading: boolean;
  sync: SyncState;
  syncError: string | null;
  /** bumps whenever the local data was replaced by a sync, so pages re-read storage */
  dataVersion: number;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
  resync: () => void;
}

const AuthContext = createContext<AuthValue | null>(null);

/** Where Google/Supabase should send the user back to: this page, without any hash route. */
function redirectUrl() {
  return window.location.origin + window.location.pathname;
}

/** Remove `?code=…` (PKCE) or error params after the OAuth round trip. */
function cleanUrl() {
  const u = new URL(window.location.href);
  let changed = false;
  for (const k of ["code", "error", "error_code", "error_description"]) {
    if (u.searchParams.has(k)) {
      u.searchParams.delete(k);
      changed = true;
    }
  }
  if (changed) window.history.replaceState(null, "", u.toString());
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [sync, setSync] = useState<SyncState>("idle");
  const [syncError, setSyncError] = useState<string | null>(null);
  const [dataVersion, setDataVersion] = useState(0);
  const syncedFor = useRef<string | null>(null);

  const runSync = useCallback(async (u: User) => {
    setSync("syncing");
    setSyncError(null);
    try {
      const guest = guestDataCount();
      const importGuest =
        guest > 0 &&
        window.confirm(
          `${guest} test result${guest === 1 ? " is" : "s are"} saved in this browser without an account.\n\n` +
            `Add ${guest === 1 ? "it" : "them"} to ${u.email ?? "your account"}?`,
        );
      await syncFromServer(importGuest);
      setSync("idle");
    } catch (e) {
      setSync("error");
      setSyncError(e instanceof Error ? e.message : String(e));
    }
    setDataVersion((v) => v + 1);
  }, []);

  useEffect(() => {
    setSyncErrorHandler((msg) => {
      setSync("error");
      setSyncError(msg);
    });

    const apply = (u: User | null) => {
      setStorageUser(u?.id ?? null);
      setUser(u);
      setLoading(false);
      setDataVersion((v) => v + 1);
      if (u && syncedFor.current !== u.id) {
        syncedFor.current = u.id;
        void runSync(u);
      }
      if (!u) {
        syncedFor.current = null;
        setSync("idle");
        setSyncError(null);
      }
    };

    supabase.auth.getSession().then(({ data }) => {
      cleanUrl();
      apply(data.session?.user ?? null);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      // defer: calling supabase from inside this callback can deadlock the auth lock
      setTimeout(() => apply(session?.user ?? null), 0);
    });
    return () => {
      sub.subscription.unsubscribe();
      setSyncErrorHandler(null);
    };
  }, [runSync]);

  const signIn = useCallback(async () => {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: redirectUrl() },
    });
    if (error) window.alert(`Sign-in failed: ${error.message}`);
  }, []);

  const signOut = useCallback(async () => {
    flushPending();
    await supabase.auth.signOut();
  }, []);

  const resync = useCallback(() => {
    if (user) void runSync(user);
  }, [user, runSync]);

  return (
    <AuthContext.Provider value={{ user, loading, sync, syncError, dataVersion, signIn, signOut, resync }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthValue {
  const v = useContext(AuthContext);
  if (!v) throw new Error("useAuth must be used inside <AuthProvider>");
  return v;
}
