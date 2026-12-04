import { useState } from "react";
import { assetUrl } from "../lib/data";
import { LETTERS, type Letter, type Question } from "../lib/types";
import Rationale from "./Rationale";

export type QStatus = "unanswered" | "flagged" | "saved";

export function StatusIcon({ status, size = 16 }: { status: QStatus; size?: number }) {
  const src = { unanswered: "aw/notanswered.png", flagged: "aw/notsaved.png", saved: "aw/saved.png" }[status];
  const title = {
    unanswered: "Question has NOT been answered.",
    flagged: "Question is marked for review.",
    saved: "Answer HAS been saved.",
  }[status];
  return <img src={assetUrl(src)} title={title} alt={title} width={size} height={size} className="aw-status" />;
}

interface Props {
  q: Question;
  /** 1-based number shown before the stem */
  number: number;
  chosen: Letter | null;
  onChoose?: (l: Letter) => void;
  /** mark correct/incorrect answers (asterisks + colors) and show the rationale */
  reveal?: boolean;
  status?: QStatus;
  /** review list: unanswered questions get "?" and dark red; clicking the question jumps to it */
  review?: boolean;
  onQuestionClick?: () => void;
}

function Stem({ q, number }: { q: Question; number: number }) {
  const [asText, setAsText] = useState(false);
  if (q.images?.length && !asText) {
    return (
      <>
        <span className="aw-qtext">{number}.</span>
        <div className="aw-figure">
          {q.images.map((src) => (
            <img key={src} src={assetUrl(src)} alt={q.stem} className="img-fluid" />
          ))}
          <button type="button" className="btn btn-link btn-sm p-0" onClick={() => setAsText(true)}>Show as text</button>
        </div>
      </>
    );
  }
  return (
    <>
      <span className="aw-qtext">{number}. {q.stem}</span>
      {q.images?.length ? (
        <>
          {" "}
          <button type="button" className="btn btn-link btn-sm p-0" onClick={() => setAsText(false)}>(show original layout)</button>
        </>
      ) : null}
    </>
  );
}

export default function QuestionCard({ q, number, chosen, onChoose, reveal, status, review, onQuestionClick }: Props) {
  const wrong = reveal && chosen !== q.answer;
  const unansweredInReview = review && !chosen;
  return (
    <div className={`aw-q ${unansweredInReview ? "UnansweredReview" : ""}`}>
      {status && <StatusIcon status={status} />}
      <a
        href="#"
        className={`queNav ${onQuestionClick ? "aw-underline" : ""}`}
        onClick={(e) => {
          e.preventDefault();
          onQuestionClick?.();
        }}
      >
        <span className="aw-asterisk">{wrong ? "*" : unansweredInReview ? "?" : ""}</span>
        <Stem key={q.n} q={q} number={number} />
      </a>
      <div className="aw-answers" role="radiogroup">
        {LETTERS.map((l) => {
          let cls = "DisplayAnswer";
          if (reveal && l === q.answer) cls += " aw-correct";
          else if (reveal && l === chosen) cls += " aw-incorrect";
          return (
            <label key={l} className={cls}>
              {reveal && l === chosen && l !== q.answer && <span className="aw-asterisk">*</span>}
              <input
                type="radio"
                name={`Q${q.n}`}
                checked={chosen === l}
                disabled={!onChoose}
                onChange={() => onChoose?.(l)}
              />{" "}
              {l}. {q.choices[l]}
              {reveal && l === q.answer && <span className="aw-dblasterisk"> **</span>}
            </label>
          );
        })}
      </div>
      {reveal && <Rationale q={q} chosen={chosen} />}
    </div>
  );
}
