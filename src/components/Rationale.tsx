import { areaName } from "../lib/areas";
import type { Letter, Question } from "../lib/types";

export default function Rationale({ q, chosen }: { q: Question; chosen: Letter | null }) {
  const correct = chosen === q.answer;
  return (
    <div className={`aw-rationale ${correct ? "ok" : "bad"}`}>
      <div className="aw-rationale-head">
        <strong className={correct ? "text-success" : "text-danger"}>
          {chosen === null ? "Not answered" : correct ? "Correct" : "Incorrect"}
        </strong>{" "}
        — Correct answer: <strong>{q.answer}</strong>
      </div>
      <p className="mb-1">
        <strong>Rationale: </strong>
        {q.rationale}
      </p>
      {q.pi && (q.pi.code || q.pi.text) && (
        <div className="small">
          <strong>Performance Indicator: </strong>
          {q.pi.code && <code className="text-dark">{q.pi.code}</code>} {q.pi.code ? areaName(q.pi.area) : q.pi.area}
          {q.pi.text && q.pi.text !== q.pi.area && <> — {q.pi.text}</>}
        </div>
      )}
      {q.sources.length > 0 && (
        <details className="small mt-1">
          <summary>Sources</summary>
          <ul className="mb-0">
            {q.sources.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
