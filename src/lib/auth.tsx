import type { User } from "@supabase/supabase-js";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { recordAccess } from "./access";
import { resetExamCache } from "./data";
import { flushPending, guestDataCount, setStorageUser, setSyncErrorHandler, syncFromServer } from "./storage";
import { supabase } from "./supabase";

type SyncState = "idle" | "syncing" | "error";

interface AuthValue {
  user: User | null;
  /** true until the stored session (and its access-code approval) has been checked */
  loading: boolean;
  /** whether the signed-in user has entered a valid access code */
  approved: boolean;
  /** whether the signed-in user still has to agree to the current Terms of Use */
  needsTerms: boolean;
  sync: SyncState;
  syncError: string | null;
  /** bumps whenever the local data was replaced by a sync, so pages re-read storage */
  dataVersion: number;
  /** Starts Google sign-in. */
  signIn: () => Promise<void>;
  /** For a signed-in user who hasn't entered a valid code yet. Returns an error message if the code is rejected. */
  submitCode: (code: string) => Promise<string | null>;
  /** Records the signed-in user's agreement to the current terms. Returns an error message on failure. */
  acceptTerms: () => Promise<string | null>;
  signOut: () => Promise<void>;
  resync: () => void;
}

const AuthContext = createContext<AuthValue | null>(null);

const BAD_CODE = "That access code isn't valid.";
const FULL_CODE = "That access code has reached its limit of uses.";

/** Maps a redeem_access_code result to an error message (null = approved). */
function redeemError(result: unknown): string | null {
  return result === "ok" ? null : result === "full" ? FULL_CODE : BAD_CODE;
}

/** Version of the terms users agree to: the "Last updated" date in DISCLAIMER.md. Change it to ask everyone again. */
export const TERMS_VERSION = "2026-12-06";

/** Whether the signed-in user still has to agree to the terms. Errs on the side of asking. */
async function checkNeedsTerms(): Promise<boolean> {
  const { data, error } = await supabase.rpc("needs_terms", { p_version: TERMS_VERSION });
  return error ? true : data === true;
}

/** Whether the signed-in user has redeemed a currently active access code. */
async function checkApproval(): Promise<boolean> {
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
  const [needsTerms, setNeedsTerms] = useState(false);
  const [sync, setSync] = useState<SyncState>("idle");
  const [syncError, setSyncError] = useState<string | null>(null);
  const [dataVersion, setDataVersion] = useState(0);
  const syncedFor = useRef<string | null>(null);
  const accessFor = useRef<string | null>(null);
  const approvalCheck = useRef<{ id: string; result: Promise<[boolean, boolean]> } | null>(null);
  const examsFor = useRef<string | null>(null);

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
        // one approval/terms check per user, shared by concurrent session events
        if (approvalCheck.current?.id !== u.id)
          approvalCheck.current = { id: u.id, result: Promise.all([checkApproval(), checkNeedsTerms()]) };
        const [ok, terms] = await approvalCheck.current.result;
        setApproved(ok);
        setNeedsTerms(terms);
      } else {
        approvalCheck.current = null;
        setApproved(false);
        setNeedsTerms(false);
      }
      setStorageUser(u?.id ?? null);
      if ((u?.id ?? null) !== examsFor.current) {
        // each account sees only the tests in its own portal
        examsFor.current = u?.id ?? null;
        resetExamCache();
      }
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

  // sync only once the user is approved (row-level security rejects unapproved users) and has agreed to the terms
  useEffect(() => {
    if (user && approved && !needsTerms && syncedFor.current !== user.id) {
      syncedFor.current = user.id;
      void runSync(user);
    }
  }, [user, approved, needsTerms, runSync]);

  // record the visit once the user has agreed to the terms
  useEffect(() => {
    if (!user) accessFor.current = null;
    else if (!needsTerms && accessFor.current !== user.id) {
      accessFor.current = user.id;
      void recordAccess(user.id);
    }
  }, [user, needsTerms]);

  const signIn = useCallback(async () => {
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: redirectUrl() },
    });
    if (error) window.alert(`Sign-in failed: ${error.message}`);
  }, []);

  const submitCode = useCallback(async (code: string) => {
    const { data, error } = await supabase.rpc("redeem_access_code", { p_code: code });
    if (error) return `Couldn't check the access code: ${error.message}`;
    const err = redeemError(data);
    if (err) return err;
    const check = approvalCheck.current;
    if (check) check.result = check.result.then(([, t]): [boolean, boolean] => [true, t]);
    setApproved(true);
    return null;
  }, []);

  const acceptTerms = useCallback(async () => {
    const { error } = await supabase.rpc("accept_terms", {
      p_version: TERMS_VERSION,
      p_user_agent: navigator.userAgent,
    });
    if (error) return `Couldn't record your agreement: ${error.message}`;
    const check = approvalCheck.current;
    if (check) check.result = check.result.then(([a]): [boolean, boolean] => [a, false]);
    setNeedsTerms(false);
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
    <AuthContext.Provider value={{
        user,
        loading,
        approved,
        needsTerms,
        sync,
        syncError,
        dataVersion,
        signIn,
        submitCode,
        acceptTerms,
        signOut,
        resync,
      }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthValue {
  const v = useContext(AuthContext);
  if (!v) throw new Error("useAuth must be used inside <AuthProvider>");
  return v;
}
