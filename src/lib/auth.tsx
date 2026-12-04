import type { User } from "@supabase/supabase-js";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { flushPending, guestDataCount, setStorageUser, setSyncErrorHandler, syncFromServer } from "./storage";
import { supabase } from "./supabase";

type SyncState = "idle" | "syncing" | "error";

interface AuthValue {
  user: User | null;
  /** true until the stored session (and its access-code approval) has been checked */
  loading: boolean;
  /** whether the signed-in user has entered a valid access code */
  approved: boolean;
  sync: SyncState;
  syncError: string | null;
  /** bumps whenever the local data was replaced by a sync, so pages re-read storage */
  dataVersion: number;
  /** Checks the access code, then starts Google sign-in. Returns an error message if the code is wrong. */
  signIn: (code: string) => Promise<string | null>;
  /** For a signed-in user who hasn't entered a code yet. Returns an error message if the code is wrong. */
  submitCode: (code: string) => Promise<string | null>;
  signOut: () => Promise<void>;
  resync: () => void;
}

const AuthContext = createContext<AuthValue | null>(null);

/** Code typed before the Google redirect, redeemed once we're back with a session. */
const PENDING_CODE_KEY = "pendingAccessCode";
const BAD_CODE = "That access code isn't valid.";

/** Redeems a pending code if there is one, otherwise checks existing approval. */
async function checkApproval(): Promise<boolean> {
  const pending = sessionStorage.getItem(PENDING_CODE_KEY);
  sessionStorage.removeItem(PENDING_CODE_KEY);
  if (pending) {
    const { data, error } = await supabase.rpc("redeem_access_code", { p_code: pending });
    if (!error && data === true) return true;
  }
  const { data, error } = await supabase.rpc("is_approved");
  return !error && data === true;
}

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
  const [approved, setApproved] = useState(false);
  const [sync, setSync] = useState<SyncState>("idle");
  const [syncError, setSyncError] = useState<string | null>(null);
  const [dataVersion, setDataVersion] = useState(0);
  const syncedFor = useRef<string | null>(null);
  const approvalCheck = useRef<{ id: string; result: Promise<boolean> } | null>(null);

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

    const apply = async (u: User | null) => {
      if (u) {
        // one approval check per user, shared by concurrent session events
        if (approvalCheck.current?.id !== u.id) approvalCheck.current = { id: u.id, result: checkApproval() };
        setApproved(await approvalCheck.current.result);
      } else {
        approvalCheck.current = null;
        setApproved(false);
      }
      setStorageUser(u?.id ?? null);
      setUser(u);
      setLoading(false);
      setDataVersion((v) => v + 1);
      if (!u) {
        syncedFor.current = null;
        setSync("idle");
        setSyncError(null);
      }
    };

    supabase.auth.getSession().then(({ data }) => {
      cleanUrl();
      void apply(data.session?.user ?? null);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      // defer: calling supabase from inside this callback can deadlock the auth lock
      setTimeout(() => void apply(session?.user ?? null), 0);
    });
    return () => {
      sub.subscription.unsubscribe();
      setSyncErrorHandler(null);
    };
  }, [runSync]);

  // sync only once the user is approved (row-level security rejects unapproved users)
  useEffect(() => {
    if (user && approved && syncedFor.current !== user.id) {
      syncedFor.current = user.id;
      void runSync(user);
    }
  }, [user, approved, runSync]);

  const signIn = useCallback(async (code: string) => {
    const { data: ok, error: checkError } = await supabase.rpc("check_access_code", { p_code: code });
    if (checkError) return `Couldn't check the access code: ${checkError.message}`;
    if (ok !== true) return BAD_CODE;
    sessionStorage.setItem(PENDING_CODE_KEY, code);
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: redirectUrl() },
    });
    if (error) {
      sessionStorage.removeItem(PENDING_CODE_KEY);
      return `Sign-in failed: ${error.message}`;
    }
    return null;
  }, []);

  const submitCode = useCallback(async (code: string) => {
    const { data, error } = await supabase.rpc("redeem_access_code", { p_code: code });
    if (error) return `Couldn't check the access code: ${error.message}`;
    if (data !== true) return BAD_CODE;
    if (approvalCheck.current) approvalCheck.current.result = Promise.resolve(true);
    setApproved(true);
    return null;
  }, []);

  const signOut = useCallback(async () => {
    flushPending();
    await supabase.auth.signOut();
  }, []);

  const resync = useCallback(() => {
    if (user) void runSync(user);
  }, [user, runSync]);

  return (
    <AuthContext.Provider value={{ user, loading, approved, sync, syncError, dataVersion, signIn, submitCode, signOut, resync }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthValue {
  const v = useContext(AuthContext);
  if (!v) throw new Error("useAuth must be used inside <AuthProvider>");
  return v;
}
