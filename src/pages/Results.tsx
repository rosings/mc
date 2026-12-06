import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import AreaBreakdown from "../components/AreaBreakdown";
import AwHeader, { DarkCard } from "../components/AwHeader";
import QuestionCard from "../components/QuestionCard";
import ScoreProgression from "../components/ScoreProgression";
import { fmt } from "../components/Timer";
import { useAuth } from "../lib/auth";
import { loadExam } from "../lib/data";
import { grade } from "../lib/grade";
import { getAttempt } from "../lib/storage";
import type { Exam } from "../lib/types";
import { examName } from "./Library";

type Filter = "all" | "incorrect" | "correct" | "flagged" | "unanswered";

export default function Results() {
  const { attemptId = "" } = useParams();
  const { loading, sync, dataVersion } = useAuth();
  const attempt = useMemo(() => getAttempt(attemptId), [attemptId, dataVersion]);
  const [exam, setExam] = useState<Exam | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [area, setArea] = useState<string | null>(null);
  const [examError, setExamError] = useState<string | null>(null);

  useEffect(() => {
    if (attempt) loadExam(attempt.examId).then(setExam, (e) => setExamError(e instanceof Error ? e.message : String(e)));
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
  };
  const shown = result.perQuestion.filter((r) => {
    if (area !== null && (r.q.pi?.area || "") !== area) return false;
    switch (filter) {
      case "incorrect": return !r.correct;
      case "correct": return r.correct;
      case "flagged": return r.flagged;
      case "unanswered": return !r.chosen;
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
              <Link className="btn btn-primary" to={`/exam/${exam.id}`}>Retake</Link>{" "}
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

        <AreaBreakdown areas={result.byArea} selected={area} onSelect={setArea} />

        <DarkCard title="Review Your Answers">
          <div className="aw-filters mb-3">
            {(Object.keys(counts) as Filter[]).map((f) => (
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
          {shown.map((r) => (
            <div key={r.q.n} className="TestQuesContainer">
              {r.flagged && <span className="badge badge-warning float-right">Marked for review</span>}
              <QuestionCard q={r.q} number={r.index + 1} chosen={r.chosen} reveal />
            </div>
          ))}
        </DarkCard>
        <p className="mt-3">
          <Link to="/" className="font-weight-bold">← Back to Test List</Link>
        </p>
      </div>
    </>
  );
}
