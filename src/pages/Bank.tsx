import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import AwHeader, { DarkCard } from "../components/AwHeader";
import QuestionCard from "../components/QuestionCard";
import { areaName } from "../lib/areas";
import { useAuth } from "../lib/auth";
import { loadBank, MASTERY_STREAK, type BankEntry } from "../lib/bank";
import { clearInProgress, getInProgress, newId, saveInProgress } from "../lib/storage";
import { BANK_ID, type Attempt, type Mode, type QuestionRef } from "../lib/types";

type Reason = "any" | "missed" | "flagged";
const SIZES = [10, 25, 50, 100];

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Questions that most need practice first: shortest correct streak, then missed most often. Ties are random. */
function pick(entries: BankEntry[], size: number): BankEntry[] {
  const ranked = shuffle(entries).sort((a, b) => a.streak - b.streak || b.missed - a.missed);
  return shuffle(ranked.slice(0, size));
}

export default function Bank() {
  const navigate = useNavigate();
  const { dataVersion, sync } = useAuth();
  const [entries, setEntries] = useState<BankEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cluster, setCluster] = useState("");
  const [area, setArea] = useState("");
  const [reason, setReason] = useState<Reason>("any");
  const [showMastered, setShowMastered] = useState(false);
  const [size, setSize] = useState(25);
  const [mode, setMode] = useState<Mode>("practice");
  const inProgress = useMemo(() => getInProgress(BANK_ID), [dataVersion]);

  useEffect(() => {
    if (sync === "syncing") return; // wait for the account's results
    loadBank().then(setEntries, (e) => setError(e instanceof Error ? e.message : String(e)));
  }, [dataVersion, sync]);

  const clusters = useMemo(() => [...new Set((entries ?? []).map((e) => e.cluster))].sort(), [entries]);
  const areas = useMemo(
    () =>
      [...new Set((entries ?? []).map((e) => e.q.pi?.area || ""))]
        .filter(Boolean)
        .sort((a, b) => areaName(a).localeCompare(areaName(b))),
    [entries],
  );

  const matching = useMemo(
    () =>
      (entries ?? []).filter(
        (e) =>
          (!cluster || e.cluster === cluster) &&
          (!area || (e.q.pi?.area || "") === area) &&
          (reason === "any" || (reason === "missed" ? e.missed > 0 : e.flagged > 0)),
      ),
    [entries, cluster, area, reason],
  );
  const toReview = matching.filter((e) => !e.mastered);
  const mastered = matching.length - toReview.length;
  const listed = [...(showMastered ? matching : toReview)].sort(
    (a, b) => Number(a.mastered) - Number(b.mastered) || a.streak - b.streak || b.missed - a.missed || b.lastSeen - a.lastSeen,
  );
  const quizCount = Math.min(size, toReview.length);

  const start = () => {
    const chosen = pick(toReview, size);
    if (!chosen.length) return;
    const refs: Record<number, QuestionRef> = {};
    chosen.forEach((e, i) => (refs[i + 1] = e.ref));
    const attempt: Attempt = {
      id: newId(),
      examId: BANK_ID,
      mode,
      order: chosen.map((_, i) => i + 1),
      answers: {},
      trail: {},
      flags: [],
      current: 0,
      startedAt: Date.now(),
      timeLimitSec: null,
      elapsedSec: 0,
      refs,
    };
    if (inProgress) clearInProgress(BANK_ID);
    saveInProgress(attempt);
    navigate(`/exam/${BANK_ID}`, { state: { start: true } });
  };

  return (
    <div>
      <AwHeader pageName="Missed & Flagged Questions" />
      <div className="container-fluid aw-section">
        <p>
          Every question you've answered wrong, left blank, or marked for review, across all your tests. A question
          counts as mastered once you answer it correctly {MASTERY_STREAK} times in a row without marking it.
        </p>
        {error && <div className="alert alert-danger">{error}</div>}

        {!entries ? (
          !error && <p>Loading your questions…</p>
        ) : entries.length === 0 ? (
          <DarkCard title="Nothing to review yet">
            <p className="mb-0">
              Questions you miss or mark for review will show up here after you finish a test.{" "}
              <Link to="/" className="font-weight-bold">Take a test</Link>
            </p>
          </DarkCard>
        ) : (
          <>
            <DarkCard title="Practice These Questions">
              <div className="form-row">
                <div className="form-group col-md-4">
                  <label htmlFor="bank-cluster">Cluster</label>
                  <select id="bank-cluster" className="form-control" value={cluster} onChange={(e) => setCluster(e.target.value)}>
                    <option value="">All clusters</option>
                    {clusters.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </div>
                <div className="form-group col-md-4">
                  <label htmlFor="bank-area">Instructional area</label>
                  <select id="bank-area" className="form-control" value={area} onChange={(e) => setArea(e.target.value)}>
                    <option value="">All areas</option>
                    {areas.map((a) => (
                      <option key={a} value={a}>{areaName(a)}</option>
                    ))}
                  </select>
                </div>
                <div className="form-group col-md-4">
                  <label htmlFor="bank-reason">Show</label>
                  <select id="bank-reason" className="form-control" value={reason} onChange={(e) => setReason(e.target.value as Reason)}>
                    <option value="any">Missed or marked for review</option>
                    <option value="missed">Missed</option>
                    <option value="flagged">Marked for review</option>
                  </select>
                </div>
              </div>

              <p>
                <b>{toReview.length}</b> question{toReview.length === 1 ? "" : "s"} to review
                {mastered > 0 && <>, {mastered} mastered</>}.
              </p>

              {toReview.length > 0 && (
                <>
                  <div className="form-row align-items-end">
                    <div className="form-group col-md-3">
                      <label htmlFor="bank-size">Questions</label>
                      <select id="bank-size" className="form-control" value={size} onChange={(e) => setSize(Number(e.target.value))}>
                        {SIZES.map((s) => (
                          <option key={s} value={s}>{s}</option>
                        ))}
                      </select>
                    </div>
                    <div className="form-group col-md-9 aw-options">
                      <label className="mb-1">
                        <input type="radio" name="bank-mode" checked={mode === "practice"} onChange={() => setMode("practice")} />{" "}
                        <b>Practice mode</b>: see the answer and rationale after each question
                      </label>
                      <label className="mb-1">
                        <input type="radio" name="bank-mode" checked={mode === "test"} onChange={() => setMode("test")} />{" "}
                        <b>Test mode</b>: see answers after you submit
                      </label>
                    </div>
                  </div>
                  {inProgress && (
                    <div className="alert alert-warning">
                      You have a Missed &amp; Flagged quiz in progress ({Object.keys(inProgress.answers).length} of{" "}
                      {inProgress.order.length} answered).{" "}
                      <Link to={`/exam/${BANK_ID}`} state={{ start: true }} className="font-weight-bold">Resume it</Link>, or
                      start a new one below to discard it.
                    </div>
                  )}
                  <button className="btn btn-dark font-weight-bold" onClick={start}>
                    START QUIZ ({quizCount} question{quizCount === 1 ? "" : "s"})
                  </button>
                  <small className="text-muted ml-2">Untimed. Questions you've missed most come first.</small>
                </>
              )}
            </DarkCard>

            <DarkCard title="Your Questions">
              <label className="mb-3">
                <input type="checkbox" checked={showMastered} onChange={(e) => setShowMastered(e.target.checked)} /> Show
                mastered questions
              </label>
              {listed.length === 0 && <p className="mb-0">No questions match these filters.</p>}
              {listed.map((e) => (
                <BankRow key={e.key} e={e} />
              ))}
            </DarkCard>
          </>
        )}

        <p className="mt-3">
          <Link to="/" className="font-weight-bold">← Back to Test List</Link>
        </p>
      </div>
    </div>
  );
}

function BankRow({ e }: { e: BankEntry }) {
  const [open, setOpen] = useState(false);
  const stem = e.q.stem.length > 140 ? e.q.stem.slice(0, 140) + "…" : e.q.stem;
  return (
    <div className="aw-bank-row">
      <button type="button" className="btn btn-link text-left p-0 aw-bank-toggle" onClick={() => setOpen(!open)}>
        {open ? "▾" : "▸"} {stem}
      </button>
      <div className="small text-muted">
        {e.examName} · Q{e.ref.n}
        {e.q.pi?.area ? ` · ${areaName(e.q.pi.area)}` : ""} · missed {e.missed} of {e.seen}
        {e.flagged > 0 && ` · marked ${e.flagged}×`}
        {e.mastered ? (
          <span className="badge badge-success ml-1">Mastered</span>
        ) : e.streak > 0 ? (
          <span className="badge badge-info ml-1">{e.streak} right in a row</span>
        ) : null}
      </div>
      {open && (
        <div className="mt-2">
          <QuestionCard q={e.q} number={e.ref.n} chosen={e.lastChosen} reveal />
          <small className="text-muted">Highlighted answer: your most recent one.</small>
        </div>
      )}
    </div>
  );
}
