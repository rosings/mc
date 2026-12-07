import { supabase } from "./supabase";
import type { Exam, ExamMeta, Question } from "./types";

/*
 * Exams are stored in Supabase (table `exams`). Row-level security returns only the
 * exams in the signed-in user's portal: their own uploads plus any library exams they
 * have unlocked (table `user_exams`).
 */

const base = import.meta.env.BASE_URL;
const META_COLUMNS = "id, owner, cluster, level, stage, year, variant, title, question_count, source_name, created_at";

let catalog: Promise<ExamMeta[]> | null = null;
const exams = new Map<string, Promise<Exam>>();

interface MetaRow {
  id: string;
  owner: string | null;
  cluster: string;
  level: string;
  stage: string;
  year: number;
  variant: number;
  title: string;
  question_count: number;
  source_name: string | null;
  created_at: string;
}

function toMeta(r: MetaRow): ExamMeta {
  return {
    id: r.id,
    cluster: r.cluster,
    level: r.level,
    stage: r.stage,
    year: r.year,
    variant: r.variant,
    title: r.title,
    questionCount: r.question_count,
    uploaded: r.owner !== null,
    sourceName: r.source_name,
    createdAt: r.created_at,
  };
}

/** Drop cached exams (after sign-in/out, an upload, or unlocking the library). */
export function resetExamCache(): void {
  catalog = null;
  exams.clear();
}

export function loadCatalog(): Promise<ExamMeta[]> {
  catalog ??= (async () => {
    const { data, error } = await supabase.from("exams").select(META_COLUMNS);
    if (error) throw new Error(`Couldn't load your tests: ${error.message}`);
    return (data as MetaRow[]).map(toMeta);
  })();
  catalog.catch(() => (catalog = null));
  return catalog;
}

export function loadExam(id: string): Promise<Exam> {
  let p = exams.get(id);
  if (!p) {
    p = (async () => {
      const { data, error } = await supabase.from("exams").select(`${META_COLUMNS}, test_number, questions`).eq("id", id).maybeSingle();
      if (error) throw new Error(`Couldn't load this test: ${error.message}`);
      if (!data) throw new Error("This test isn't in your portal.");
      const row = data as MetaRow & { test_number: string | null; questions: Question[] };
      const { questionCount: _, ...meta } = toMeta(row);
      return { ...meta, testNumber: row.test_number, questions: row.questions };
    })();
    p.catch(() => exams.delete(id));
    exams.set(id, p);
  }
  return p;
}

export interface NewExam {
  cluster: string;
  level: string;
  stage: string;
  year: number;
  variant: number;
  title: string;
  testNumber: string | null;
  sourceName: string;
  questions: Question[];
}

/** Saves an uploaded exam for the signed-in user. Returns the new exam's id. */
export async function saveUpload(userId: string, e: NewExam): Promise<string> {
  const id = `u-${crypto.randomUUID()}`;
  const { error } = await supabase.from("exams").insert({
    id,
    owner: userId,
    cluster: e.cluster,
    level: e.level,
    stage: e.stage,
    year: e.year,
    variant: e.variant,
    title: e.title,
    test_number: e.testNumber,
    question_count: e.questions.length,
    questions: e.questions,
    source_name: e.sourceName,
  });
  if (error) throw new Error(error.message);
  resetExamCache();
  return id;
}

export async function deleteUpload(id: string): Promise<void> {
  const { error } = await supabase.from("exams").delete().eq("id", id);
  if (error) throw new Error(error.message);
  // results for a deleted test can't be shown any more
  await supabase.from("attempts").delete().eq("exam_id", id);
  resetExamCache();
}

export type RedeemResult = { status: "ok"; added: number } | { status: "full" } | { status: "invalid" };

/** "ok" with how many tests were added, "full" if the code has hit its use limit, or "invalid". */
export async function redeemLibraryCode(code: string): Promise<RedeemResult> {
  const { data, error } = await supabase.rpc("redeem_library_code", { p_code: code });
  if (error) throw new Error(error.message);
  const r = data as { status: string; added?: number };
  if (r.status === "full") return { status: "full" };
  if (r.status !== "ok") return { status: "invalid" };
  resetExamCache();
  return { status: "ok", added: r.added ?? 0 };
}

/** Images are stored inline as data URLs; app assets are relative to the site base. */
export function assetUrl(path: string): string {
  return /^(data:|blob:|https?:)/.test(path) ? path : `${base}${path}`;
}
