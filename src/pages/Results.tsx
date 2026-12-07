import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import AreaBreakdown from "../components/AreaBreakdown";
import AwHeader, { DarkCard } from "../components/AwHeader";
import QuestionCard from "../components/QuestionCard";
import ScoreProgression from "../components/ScoreProgression";
import { fmt } from "../components/Timer";
import { useAuth } from "../lib/auth";
import { changeKind, grade, type ChangeKind, type ChangeSummary } from "../lib/grade";
import { getAttempt } from "../lib/storage";
import type { Exam } from "../lib/types";
import { examName, loadAttemptExam } from "../lib/bank";

type Filter = "all" | "incorrect" | "correct" | "flagged" | "unanswered" | "changed";

const CHANGE_LABEL: Record<ChangeKind, string> = {
  wrongToRight: "Wrong → right",
  rightToWrong: "Right → wrong",
  wrongToWrong: "Wrong → another wrong answer",
  changedBack: "Changed back to the answer you had at review",
};
const CHANGE_BADGE: Record<ChangeKind, string> = {
  wrongToRight: "badge-success",
  rightToWrong: "badge-danger",
  wrongToWrong: "badge-secondary",
  changedBack: "badge-light border",
};

function AnswerChanges({ c, onShow }: { c: ChangeSummary; onShow: () => void }) {
  if (!c.reviewed)
    return (
      <DarkCard title="Answer Changes">
        <p className="mb-0">
          Answer changes are counted after you reach the review screen. This attempt ended before you got there.
        </p>
      </DarkCard>
    );
  if (c.questions === 0)
    return (
      <DarkCard title="Answer Changes">
        <p className="mb-0">You didn't change any answers after reaching the review screen.</p>
      </DarkCard>
    );
  const verdict =
    c.net > 0
      ? <span className="text-success font-weight-bold">gained you {c.net} point{c.net === 1 ? "" : "s"}</span>
      : c.net < 0
        ? <span className="text-danger font-weight-bold">cost you {-c.net} point{c.net === -1 ? "" : "s"}</span>
        : <b>made no difference to your score</b>;
  return (
    <DarkCard title="Answer Changes">
      <p>
        After reaching the review screen, you changed answers {c.switches} time{c.switches === 1 ? "" : "s"} on{" "}
        {c.questions} question{c.questions === 1 ? "" : "s"}. Changing answers {verdict}.
      </p>
      <table className="table table-sm table-bordered aw-stats mb-2">
        <tbody>
          {(Object.keys(CHANGE_LABEL) as ChangeKind[]).map((k) => (
            <tr key={k}>
              <th>{CHANGE_LABEL[k]}</th>
              <td className={k === "wrongToRight" ? "correctAnswer" : k === "rightToWrong" ? "incorrectAnswer" : ""}>{c[k]}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <button className="btn btn-secondary btn-sm" onClick={onShow}>Show changed questions</button>
    </DarkCard>
  );
}

export default function Results() {
  const { attemptId = "" } = useParams();
  const { loading, sync, dataVersion } = useAuth();
  const attempt = useMemo(() => getAttempt(attemptId), [attemptId, dataVersion]);
  const [exam, setExam] = useState<Exam | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [area, setArea] = useState<string | null>(null);
  const [examError, setExamError] = useState<string | null>(null);

  useEffect(() => {
    if (attempt) loadAttemptExam(attempt).then(setExam, (e) => setExamError(e instanceof Error ? e.message : String(e)));
  }, [attempt]);

  const result = useMemo(() => (exam && attempt ? grade(exam, attempt) : null), [exam, attempt]);

  if (!attempt && (loading || sync === "syncing")) return <AwHeader pageName="Loading…" />;
  if (!attempt)
    return (
      <>
        <AwHeader pageName="Test Results" />
        <div className="container-fluid pt-3">
          <div className="alert alert-danger">Attempt not found.</div>
          <Link to="/" className="font-weight-bold">← Back to Test List</Link>
        </div>
      </>
    );
  if (examError)
    return (
      <>
        <AwHeader pageName="Test Results" />
        <div className="container-fluid pt-3">
          <div className="alert alert-danger">{examError}</div>
          <Link to="/" className="font-weight-bold">← Back to Test List</Link>
        </div>
      </>
    );
  if (!exam || !result) return <AwHeader pageName="Loading…" />;

  const counts = {
    all: result.total,
    incorrect: result.perQuestion.filter((r) => !r.correct).length,
    correct: result.correct,
    flagged: result.perQuestion.filter((r) => r.flagged).length,
    unanswered: result.perQuestion.filter((r) => !r.chosen).length,
    changed: result.changes.questions,
  };
  // practice mode locks each answer once it's revealed, so there are no changes to report
  const showChanges = result.changes.tracked && attempt.mode === "test";
  const filters = (Object.keys(counts) as Filter[]).filter((f) => f !== "changed" || showChanges);
  const bank = !!attempt.refs;
  const shown = result.perQuestion.filter((r) => {
    if (area !== null && (r.q.pi?.area || "") !== area) return false;
    switch (filter) {
      case "incorrect": return !r.correct;
      case "correct": return r.correct;
      case "flagged": return r.flagged;
      case "unanswered": return !r.chosen;
      case "changed": return changeKind(r) !== null;
      default: return true;
    }
  });

  return (
    <>
      <AwHeader pageName={`${examName(exam)}${attempt.subset ? " — Missed Questions" : ""} — Test Results`} />
      <div className="container-fluid aw-section">
        <DarkCard title="Your Score">
          <div className="row align-items-center">
            <div className="col-sm-3 text-center">
              <div className="aw-score">{result.correct}/{result.total}</div>
            </div>
            <div className="col-sm-9">
              <table className="table table-sm table-bordered mb-2 aw-stats">
                <tbody>
                  <tr>
                    <th>Correct</th><td className="correctAnswer">{result.correct}</td>
                    <th>Incorrect</th><td className="incorrectAnswer">{result.total - result.correct - counts.unanswered}</td>
                    <th>Unanswered</th><td>{counts.unanswered}</td>
                    <th>Time Used</th><td>{fmt(attempt.elapsedSec)}</td>
                  </tr>
                </tbody>
              </table>
              {bank ? (
                <Link className="btn btn-primary" to="/bank">Missed &amp; Flagged</Link>
              ) : (
                <Link className="btn btn-primary" to={`/exam/${exam.id}`}>Retake</Link>
              )}{" "}
              {counts.incorrect > 0 && (
                <Link className="btn btn-dark" to={`/exam/${exam.id}?retake=${attempt.id}`}>
                  Retake {counts.incorrect} Missed
                </Link>
              )}{" "}
              <Link className="btn btn-secondary" to="/">Back to Test List</Link>
            </div>
          </div>
        </DarkCard>

        <ScoreProgression attempt={attempt} />

        {showChanges && (
          <AnswerChanges
            c={result.changes}
            onShow={() => {
              setFilter("changed");
              document.getElementById("review-answers")?.scrollIntoView({ behavior: "smooth" });
            }}
          />
        )}

        <AreaBreakdown areas={result.byArea} selected={area} onSelect={setArea} />

        <div id="review-answers" />
        <DarkCard title="Review Your Answers">
          <div className="aw-filters mb-3">
            {filters.map((f) => (
              <button
                key={f}
                className={`btn ${filter === f ? "btn-dark" : "btn-secondary"}`}
                onClick={() => setFilter(f)}
              >
                {f[0].toUpperCase() + f.slice(1)} ({counts[f]})
              </button>
            ))}
          </div>
          {area !== null && (
            <p>
              Showing area: <b>{result.byArea.find((x) => x.area === area)?.label}</b>{" "}
              <button className="btn btn-link btn-sm p-0" onClick={() => setArea(null)}>(show all areas)</button>
            </p>
          )}
          <div id="TT">
            <strong>PLEASE NOTE:</strong>
            <ul>
              <li>
                Questions answered incorrectly have an asterisk (<span className="text-red">*</span>) to their left and
                are highlighted in <span className="text-red">RED</span>.
              </li>
              <li>
                The correct answer(s) have a double asterisk (<span className="text-green">**</span>) to their right and
                are highlighted in <span className="text-green">GREEN</span>.
              </li>
            </ul>
          </div>
          {shown.length === 0 && <p>No questions in this view.</p>}
          {shown.map((r) => {
            const kind = showChanges ? changeKind(r) : null;
            return (
              <div key={r.q.n} className="TestQuesContainer">
                <div className="float-right text-right">
                  {r.flagged && <span className="badge badge-warning ml-1">Marked for review</span>}
                  {kind && (
                    <span className={`badge ${CHANGE_BADGE[kind]} ml-1`} title={CHANGE_LABEL[kind]}>
                      Changed: {r.trail!.join(" → ")}
                    </span>
                  )}
                </div>
                {r.q.from && <small className="text-muted d-block">From {r.q.from}</small>}
                <QuestionCard q={r.q} number={r.index + 1} chosen={r.chosen} reveal />
              </div>
            );
          })}
        </DarkCard>
        <p className="mt-3">
          <Link to="/" className="font-weight-bold">← Back to Test List</Link>
        </p>
      </div>
    </>
  );
}
