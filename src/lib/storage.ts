import { supabase, type AttemptRow } from "./supabase";
import type { Attempt } from "./types";

/*
 * Storage model
 * -------------
 * localStorage is the synchronous working copy the pages read from. It is scoped per
 * account: guests use the original `deca-mc:*` keys, a signed-in user uses
 * `deca-mc:u:<uid>:*`, so people sharing a browser never see each other's results.
 *
 * When signed in, every change is also written to the Supabase `attempts` table (one row
 * per attempt, protected by row-level security). In-progress saves are debounced because
 * the timer updates the attempt every second. `syncFromServer` merges the server copy
 * into the local cache after sign-in. (A database trigger keeps a late in-progress save
 * from reopening an attempt that has already been finished.)
 */

let uid: string | null = null;
const prefix = () => (uid ? `deca-mc:u:${uid}:` : "deca-mc:");
const IN_PROGRESS = (examId: string) => `${prefix()}in-progress:${examId}`;
const HISTORY = () => `${prefix()}history`;
const SCORES = () => `${prefix()}scores`;

export function setStorageUser(id: string | null): void {
  if (id === uid) return;
  flushPending();
  uid = id;
}

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

/* ------------------------------------------------------------------ remote writes */

const DEBOUNCE_MS = 4000;
const pending = new Map<string, { timer: ReturnType<typeof setTimeout>; run: () => void }>();
let onSyncError: ((msg: string) => void) | null = null;
export function setSyncErrorHandler(fn: ((msg: string) => void) | null) {
  onSyncError = fn;
}

function report(error: { message: string } | null) {
  if (error) {
    console.error("[sync]", error.message);
    onSyncError?.(error.message);
  }
}

function cancelPending(attemptId: string) {
  const p = pending.get(attemptId);
  if (p) {
    clearTimeout(p.timer);
    pending.delete(attemptId);
  }
}

/** Send any debounced saves now (on sign-out, tab hide, or page close). */
export function flushPending(): void {
  for (const [id, p] of [...pending]) {
    clearTimeout(p.timer);
    pending.delete(id);
    p.run();
  }
}

if (typeof window !== "undefined") {
  window.addEventListener("pagehide", flushPending);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flushPending();
  });
}

async function pushInProgress(a: Attempt) {
  const { error } = await supabase
    .from("attempts")
    .upsert({ id: a.id, exam_id: a.examId, status: "in_progress", attempt: a, score: null, updated_at: new Date().toISOString() });
  report(error);
  if (error) return;
  // only one resumable attempt per exam
  const del = await supabase.from("attempts").delete().eq("exam_id", a.examId).eq("status", "in_progress").neq("id", a.id);
  report(del.error);
}

function queueInProgress(a: Attempt) {
  if (!uid) return;
  cancelPending(a.id);
  const run = () => void pushInProgress(a);
  pending.set(a.id, { timer: setTimeout(() => { pending.delete(a.id); run(); }, DEBOUNCE_MS), run });
}

/* ------------------------------------------------------------------ public API */

export function getInProgress(examId: string): Attempt | null {
  return read<Attempt | null>(IN_PROGRESS(examId), null);
}

export function saveInProgress(a: Attempt): void {
  localStorage.setItem(IN_PROGRESS(a.examId), JSON.stringify(a));
  queueInProgress(a);
}

export function clearInProgress(examId: string): void {
  const existing = getInProgress(examId);
  if (existing) cancelPending(existing.id);
  localStorage.removeItem(IN_PROGRESS(examId));
  if (uid) {
    void supabase
      .from("attempts")
      .delete()
      .eq("exam_id", examId)
      .eq("status", "in_progress")
      .then(({ error }) => report(error));
  }
}

export function getHistory(): Attempt[] {
  return read<Attempt[]>(HISTORY(), []);
}

/** Stored score summary per finished attempt, so the library needn't load every exam. */
export interface ScoreRecord {
  attemptId: string;
  examId: string;
  percent: number;
  correct: number;
  total: number;
  finishedAt: number;
  subset?: boolean;
  /** for a sub-quiz: the full-test attempt its chain of missed-question retakes started from */
  rootId?: string;
}

export function getScores(): ScoreRecord[] {
  return read<ScoreRecord[]>(SCORES(), []);
}

function writeLocalFinished(a: Attempt, s: ScoreRecord) {
  const h = getHistory().filter((x) => x.id !== a.id);
  h.push(a);
  localStorage.setItem(HISTORY(), JSON.stringify(h));
  const all = getScores().filter((x) => x.attemptId !== s.attemptId);
  all.push(s);
  localStorage.setItem(SCORES(), JSON.stringify(all));
}

export function saveFinished(a: Attempt, score: ScoreRecord): void {
  cancelPending(a.id);
  writeLocalFinished(a, score);
  // retakes of missed questions never occupy the in-progress slot, so don't clear a real one
  if (!a.subset) {
    localStorage.removeItem(IN_PROGRESS(a.examId));
  }
  if (uid) {
    // the upsert turns this attempt's in-progress row into a finished one
    void supabase
      .from("attempts")
      .upsert({ id: a.id, exam_id: a.examId, status: "finished", attempt: a, score, updated_at: new Date().toISOString() })
      .then(({ error }) => report(error));
  }
}

export function getAttempt(id: string): Attempt | undefined {
  return getHistory().find((a) => a.id === id);
}

export function examsInProgress(): Set<string> {
  const s = new Set<string>();
  const p = `${prefix()}in-progress:`;
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k?.startsWith(p)) s.add(k.slice(p.length));
  }
  return s;
}

export function newId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

/* ------------------------------------------------------------------ sync & guest import */

interface Snapshot {
  history: Attempt[];
  scores: ScoreRecord[];
  inProgress: Attempt[];
}

function readScope(p: string): Snapshot {
  const inProgress: Attempt[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k?.startsWith(`${p}in-progress:`)) {
      const a = read<Attempt | null>(k, null);
      if (a) inProgress.push(a);
    }
  }
  return { history: read(`${p}history`, []), scores: read(`${p}scores`, []), inProgress };
}

function clearScope(p: string) {
  const keys: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && (k === `${p}history` || k === `${p}scores` || k.startsWith(`${p}in-progress:`))) keys.push(k);
  }
  keys.forEach((k) => localStorage.removeItem(k));
}

function writeScope(p: string, s: Snapshot) {
  clearScope(p);
  localStorage.setItem(`${p}history`, JSON.stringify(s.history));
  localStorage.setItem(`${p}scores`, JSON.stringify(s.scores));
  for (const a of s.inProgress) localStorage.setItem(`${p}in-progress:${a.examId}`, JSON.stringify(a));
}

function toRows(s: Snapshot): AttemptRow[] {
  const scoreById = new Map(s.scores.map((x) => [x.attemptId, x]));
  return [
    ...s.history.map((a) => ({
      id: a.id,
      exam_id: a.examId,
      status: "finished" as const,
      attempt: a,
      score: scoreById.get(a.id) ?? null,
    })),
    ...s.inProgress.map((a) => ({ id: a.id, exam_id: a.examId, status: "in_progress" as const, attempt: a, score: null })),
  ];
}

/** Count of results saved in this browser without an account. */
export function guestDataCount(): number {
  const g = readScope("deca-mc:");
  return g.history.length + g.inProgress.length;
}

/**
 * Merge server rows with the local cache for the signed-in user, upload anything the
 * server is missing, and optionally fold in guest data (which is then removed from the
 * guest scope).
 */
export async function syncFromServer(importGuest: boolean): Promise<void> {
  if (!uid) return;
  const me = uid;
  flushPending();

  const { data, error } = await supabase.from("attempts").select("id, exam_id, status, attempt, score");
  if (error) throw error;
  if (uid !== me) return; // signed out / switched while loading

  const local = readScope(prefix());
  const guest = importGuest ? readScope("deca-mc:") : null;

  const finished = new Map<string, { a: Attempt; s: ScoreRecord | null }>();
  const progress = new Map<string, Attempt>(); // by examId

  const putProgress = (a: Attempt) => {
    if (finished.has(a.id)) return;
    const cur = progress.get(a.examId);
    // keep whichever copy is further along (or newer, for a different attempt)
    if (!cur || (cur.id === a.id ? a.elapsedSec > cur.elapsedSec : a.startedAt > cur.startedAt)) progress.set(a.examId, a);
  };

  const serverRows = (data ?? []) as AttemptRow[];
  const sources: AttemptRow[][] = [serverRows, toRows(local), guest ? toRows(guest) : []];
  for (const rows of sources)
    for (const r of rows)
      if (r.status === "finished") {
        const prev = finished.get(r.id);
        finished.set(r.id, { a: r.attempt as Attempt, s: (r.score as ScoreRecord | null) ?? prev?.s ?? null });
      }
  for (const rows of sources) for (const r of rows) if (r.status === "in_progress") putProgress(r.attempt as Attempt);
  for (const [examId, a] of progress) if (finished.has(a.id)) progress.delete(examId);

  const merged: Snapshot = {
    history: [...finished.values()].map((x) => x.a).sort((a, b) => (a.finishedAt ?? 0) - (b.finishedAt ?? 0)),
    scores: [...finished.values()].flatMap((x) => (x.s ? [x.s] : [])),
    inProgress: [...progress.values()],
  };
  writeScope(prefix(), merged);

  // upload rows the server lacks or holds an older copy of
  const serverById = new Map(serverRows.map((r) => [r.id, r]));
  const now = new Date().toISOString();
  const upload = toRows(merged)
    .filter((r) => {
      const s = serverById.get(r.id);
      if (!s) return true;
      if (s.status !== r.status) return true;
      return r.status === "in_progress" && (r.attempt as Attempt).elapsedSec > (s.attempt as Attempt).elapsedSec;
    })
    .map((r) => ({ ...r, updated_at: now }));
  const keepProgress = new Set(merged.inProgress.map((a) => a.id));
  const staleProgress = serverRows.filter((r) => r.status === "in_progress" && !keepProgress.has(r.id) && !finished.has(r.id));

  for (let i = 0; i < upload.length; i += 50) {
    const { error: e } = await supabase.from("attempts").upsert(upload.slice(i, i + 50));
    if (e) throw e;
  }
  if (staleProgress.length) {
    const { error: e } = await supabase.from("attempts").delete().in("id", staleProgress.map((r) => r.id));
    if (e) throw e;
  }
  if (guest) clearScope("deca-mc:");
}
