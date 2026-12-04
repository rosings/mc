import { createClient } from "@supabase/supabase-js";

// The publishable key is meant to ship in client code; row-level security on the
// `attempts` table is what keeps each user's data private. Override per build with
// VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY if you point at another project.
const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL || "https://rwguvbjqvjfvocfqvnwv.supabase.co";
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || "sb_publishable_frtRueUziM98PasuxAwRnw_67MVryeb";

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: {
    // PKCE returns `?code=` in the query string, which doesn't collide with HashRouter's `#/…` routes.
    flowType: "pkce",
    detectSessionInUrl: true,
    persistSession: true,
    autoRefreshToken: true,
  },
  global: {
    // keepalive lets the final progress save finish when the tab is closed
    // (browsers reject keepalive bodies over 64 KB, so big uploads go without it)
    fetch: (input, init) => {
      const body = init?.body;
      const small = body == null || (typeof body === "string" && body.length < 60_000);
      return fetch(input, small ? { ...init, keepalive: true } : init);
    },
  },
});

export interface AttemptRow {
  id: string;
  exam_id: string;
  status: "in_progress" | "finished";
  attempt: unknown;
  score: unknown | null;
  updated_at?: string;
}
