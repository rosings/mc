import { Link } from "react-router-dom";
import { scoreTier } from "../lib/grade";
import { getScores, type ScoreRecord } from "../lib/storage";
import type { Attempt } from "../lib/types";
import { DarkCard } from "./AwHeader";

const date = (ms: number) =>
  new Date(ms).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const pct = (s: ScoreRecord) => Math.floor((s.correct / s.total) * 1000) / 10;

function Change({ now, before }: { now: number; before?: number }) {
  if (before === undefined) return <>—</>;
  const d = Math.round((now - before) * 10) / 10;
  if (d === 0) return <span className="text-muted">±0</span>;
  return <span className={d > 0 ? "text-success" : "text-danger"}>{d > 0 ? `▲ +${d}` : `▼ ${d}`}</span>;
}

/**
 * Two progression tables for the results page:
 *  - every full attempt at this exam, in order, with the change from the previous one;
 *  - the chain of "retake missed" sub-quizzes that started from one full attempt.
 */
export default function ScoreProgression({ attempt }: { attempt: Attempt }) {
  const all = getScores().filter((s) => s.examId === attempt.examId).sort((a, b) => a.finishedAt - b.finishedAt);
  const tests = all.filter((s) => !s.subset);
  const rootId = attempt.subset ? attempt.rootId : attempt.id;
  const root = tests.find((s) => s.attemptId === rootId);
  const retakes = rootId ? all.filter((s) => s.subset && s.rootId === rootId) : [];

  return (
    <>
      {tests.length > 1 && (
        <DarkCard title="Test Score Progression">
          <table className="tablePT w-100">
            <thead>
              <tr>
                <th className="text-center">Attempt</th>
                <th>Finished</th>
                <th className="text-center">Correct</th>
                <th className="text-center">Score</th>
                <th className="text-center">Change</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {tests.map((s, i) => {
                const on = s.attemptId === rootId;
                return (
                  <tr key={s.attemptId} style={{ background: on ? "#c8d9eb" : i % 2 ? "#e6e7ea" : "white" }}>
                    <td className="text-center">#{i + 1}</td>
                    <td>{date(s.finishedAt)}</td>
                    <td className="text-center">{s.correct} / {s.total}</td>
                    <td className={`text-center font-weight-bold text-${scoreTier(s.correct, s.total)}`}>{pct(s)}%</td>
                    <td className="text-center"><Change now={pct(s)} before={i ? pct(tests[i - 1]) : undefined} /></td>
                    <td className="tablePT-actions">
                      {s.attemptId === attempt.id ? (
                        <b>This attempt</b>
                      ) : (
                        <Link className="btn btn-dark btn-sm" to={`/results/${s.attemptId}`}>View Results</Link>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="mt-2 mb-0">
            Best: <b>{Math.max(...tests.map(pct))}%</b> · First → latest:{" "}
            <b>{pct(tests[0])}% → {pct(tests[tests.length - 1])}%</b>
          </p>
        </DarkCard>
      )}

      {(retakes.length > 0 || attempt.subset) && (
        <DarkCard title="Missed Question Retake Progression">
          {!root || (attempt.subset && !attempt.rootId) ? (
            <p className="mb-0">
              This retake was taken before retake tracking was added, so it can't be linked to its original test.
            </p>
          ) : (
            <table className="tablePT w-100">
              <thead>
                <tr>
                  <th>Round</th>
                  <th>Finished</th>
                  <th className="text-center">Questions</th>
                  <th className="text-center">Correct</th>
                  <th className="text-center">Still Missed</th>
                  <th className="text-center">Score</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {[root, ...retakes].map((s, i) => (
                  <tr key={s.attemptId} style={{ background: s.attemptId === attempt.id ? "#c8d9eb" : i % 2 ? "#e6e7ea" : "white" }}>
                    <td>{i === 0 ? "Original test" : `Retake ${i}`}</td>
                    <td>{date(s.finishedAt)}</td>
                    <td className="text-center">{s.total}</td>
                    <td className="text-center">{s.correct}</td>
                    <td className={`text-center font-weight-bold ${s.total - s.correct ? "text-danger" : "text-success"}`}>
                      {s.total - s.correct}
                    </td>
                    <td className={`text-center font-weight-bold text-${scoreTier(s.correct, s.total)}`}>{pct(s)}%</td>
                    <td className="tablePT-actions">
                      {s.attemptId === attempt.id ? (
                        <b>This attempt</b>
                      ) : (
                        <Link className="btn btn-dark btn-sm" to={`/results/${s.attemptId}`}>View Results</Link>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </DarkCard>
      )}
    </>
  );
}
