import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import AwHeader, { DarkCard, SITE_TITLE } from "../components/AwHeader";
import Calculator from "../components/Calculator";
import QuestionCard, { StatusIcon, type QStatus } from "../components/QuestionCard";
import SubmitDialog from "../components/SubmitDialog";
import { fmtClock } from "../components/Timer";
import { useAuth } from "../lib/auth";
import { examName, loadAttemptExam } from "../lib/bank";
import { assetUrl, loadExam } from "../lib/data";
import { grade } from "../lib/grade";
import {
  clearInProgress,
  getAttempt,
  getInProgress,
  newId,
  saveFinished,
  saveInProgress,
} from "../lib/storage";
import type { Attempt, Exam, Letter, Mode } from "../lib/types";
import { BANK_ID, LETTERS } from "../lib/types";
import { reducer } from "../lib/attempt";

/** Drops questions an attempt can't show any more (a bank quiz whose source test was deleted). */
function fitToExam(a: Attempt, exam: Exam): Attempt {
  const have = new Set(exam.questions.map((q) => q.n));
  if (a.order.every((n) => have.has(n))) return a;
  const order = a.order.filter((n) => have.has(n));
  return { ...a, order, current: Math.min(a.current, Math.max(0, order.length - 1)) };
}

export default function ExamRunner() {
  const { id = "" } = useParams();
  const [params] = useSearchParams();
  const location = useLocation();
  useAuth(); // re-render after a sync, which can bring in a bank quiz started on another device
  const [exam, setExam] = useState<Exam | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const retakeId = params.get("retake");
  const isBank = id === BANK_ID;
  // a bank quiz has no stored test: rebuild it from the attempt that holds its questions
  const bankSource = isBank ? (retakeId ? getAttempt(retakeId) : getInProgress(BANK_ID)) ?? null : null;
  const bankKey = bankSource?.id ?? "";

  useEffect(() => {
    setExam(null);
    setAttempt(null);
    setError(null);
    if (!isBank) {
      loadExam(id).then(setExam, (e) => setError(String(e)));
      return;
    }
    if (!bankSource?.refs) {
      setError("There's no Missed & Flagged quiz in progress. Start one from the Missed & Flagged page.");
      return;
    }
    loadAttemptExam(bankSource).then((ex) => {
      setExam(ex);
      // coming straight from "Start quiz" on the bank page: skip the resume screen
      if (!retakeId && (location.state as { start?: boolean } | null)?.start) setAttempt(fitToExam(bankSource, ex));
    }, (e) => setError(String(e)));
    // bankKey stands in for bankSource, which is re-read from storage on every render (and after a sync)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, bankKey, retakeId]);

  if (error)
    return (
      <>
        <AwHeader pageName="Test Not Found" />
        <div className="container-fluid pt-3">
          <div className="alert alert-danger">{error}</div>
          <Link to={isBank ? "/bank" : "/"}>← Back to {isBank ? "Missed & Flagged" : "Test List"}</Link>
        </div>
      </>
    );
  if (!exam)
    return (
      <>
        <AwHeader pageName="Loading…" />
      </>
    );
  if (!attempt) return <Instructions exam={exam} retakeFrom={params.get("retake")} onStart={setAttempt} />;
  return <Runner key={attempt.id} exam={exam} initial={attempt} />;
}

/* ------------------------------------------------------------------ instructions (pre-test) page */

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Fixed time limit for every attempt, in minutes. */
const TIME_LIMIT_MIN = 75;

function Instructions({
  exam,
  retakeFrom,
  onStart,
}: {
  exam: Exam;
  retakeFrom: string | null;
  onStart: (a: Attempt) => void;
}) {
  useAuth(); // re-render when the signed-in user's data is synced
  const existing = getInProgress(exam.id);
  const retake = retakeFrom ? getAttempt(retakeFrom) : undefined;
  const retakeOrder = retake
    ? retake.order.filter((n) => retake.answers[n] !== exam.questions.find((q) => q.n === n)?.answer)
    : null;
  const count = retakeOrder?.length ?? exam.questions.length;
  const bank = !!exam.refs;
  const timeLimitSec = bank ? null : TIME_LIMIT_MIN * 60;

  const [mode, setMode] = useState<Mode>(retake ? "practice" : "test");
  const [shuffled, setShuffled] = useState(false);

  const start = () => {
    let order = retakeOrder ?? exam.questions.map((q) => q.n);
    if (shuffled) order = shuffle(order);
    if (!retakeOrder) clearInProgress(exam.id);
    onStart({
      id: newId(),
      examId: exam.id,
      mode,
      order,
      answers: {},
      trail: {},
      flags: [],
      current: 0,
      startedAt: Date.now(),
      timeLimitSec,
      elapsedSec: 0,
      subset: !!retakeOrder,
      ...(exam.refs && { refs: exam.refs }),
      ...(retake && { retakeOf: retake.id, rootId: (retake.subset && retake.rootId) || retake.id }),
    });
  };

  return (
    <>
      <AwHeader pageName={examName(exam) + (retakeOrder ? " — Missed Questions" : "")} />
      <div className="container-fluid aw-section">
        {existing && !retake ? (
          <div className="row justify-content-center">
            <div className="col-md-6">
              <DarkCard title="Test In Progress">
                <p>
                  You have already started this test — {Object.keys(existing.answers).length} of {existing.order.length}{" "}
                  questions answered ({existing.mode === "test" ? "Test" : "Practice"} mode).
                </p>
                <div className="text-center">
                  <button
                    className="btn btn-dark font-weight-bold"
                    onClick={() => onStart(fitToExam(bank ? existing : { ...existing, timeLimitSec }, exam))}
                  >
                    RESUME TEST
                  </button>
                </div>
              </DarkCard>
            </div>
          </div>
        ) : (
          <>
          <DarkCard title="Test Instructions">
            {retakeOrder?.length === 0 ? (
              <p className="mb-0">You didn't miss any questions on that attempt.</p>
            ) : (
              <>
                <p>
                  {bank ? "This quiz is untimed." : <>You will have <b>{TIME_LIMIT_MIN} minutes</b> to complete the test.</>}{" "}
                  There are <b>{count} questions</b>
                  {retakeOrder ? " (the questions you missed on your last attempt)" : ""}.
                </p>
                <div className="aw-options">
                  <label>
                    <input type="radio" name="mode" checked={mode === "test"} onChange={() => setMode("test")} />{" "}
                    <b>Test mode</b>: answers and rationales are shown after you submit
                  </label>
                  <label>
                    <input type="radio" name="mode" checked={mode === "practice"} onChange={() => setMode("practice")} />{" "}
                    <b>Practice mode</b>: see the correct answer and rationale after each question
                  </label>
                  <label>
                    <input type="checkbox" checked={shuffled} onChange={(e) => setShuffled(e.target.checked)} /> Shuffle
                    question order
                  </label>
                </div>
                <p className="small text-muted mt-3 mb-0">
                  Keyboard: <kbd>A</kbd>–<kbd>D</kbd> or <kbd>1</kbd>–<kbd>4</kbd> to answer, <kbd>←</kbd> <kbd>→</kbd> to move,{" "}
                  <kbd>F</kbd> to mark for review.
                </p>
              </>
            )}
          </DarkCard>

          {retakeOrder?.length !== 0 && (
            <div className="row justify-content-center">
              <div className="col-md-6">
                <DarkCard title="Start Test">
                  <div className="alert alert-warning text-center">
                    Once you click on the START TEST button, the timer will be started!
                  </div>
                  <div className="text-center">
                    <button className="btn btn-dark font-weight-bold" onClick={start}>
                      START TEST
                    </button>
                  </div>
                </DarkCard>
              </div>
            </div>
          )}
          </>
        )}

        <p className="mt-4">
          <Link to={bank ? "/bank" : "/"} className="font-weight-bold">
            ← Back to {bank ? "Missed & Flagged" : "Test List"}
          </Link>
        </p>
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ test-taking page */

function Runner({ exam, initial }: { exam: Exam; initial: Attempt }) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [a, dispatch] = useReducer(reducer, initial);
  const [confirming, setConfirming] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [showTimer, setShowTimer] = useState(true);
  const [showNote, setShowNote] = useState(true);
  const [calc, setCalc] = useState(false);
  const finished = useRef(false);
  const byN = new Map(exam.questions.map((q) => [q.n, q]));
  const n = a.order[a.current];
  const q = byN.get(n)!;
  const chosen = a.answers[n] ?? null;

  const statusOf = (qn: number): QStatus =>
    a.flags.includes(qn) ? "flagged" : a.answers[qn] ? "saved" : "unanswered";

  // persist (sub-quiz retakes are not resumable, keep the main slot free)
  useEffect(() => {
    if (!a.subset && !finished.current) saveInProgress(a);
  }, [a]);

  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === "visible") dispatch({ type: "tick" });
    }, 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [a.current, reviewing]);

  // answer changes are counted from the first time the review screen is reached
  useEffect(() => {
    if (reviewing) dispatch({ type: "reviewed" });
  }, [reviewing]);

  const finish = useCallback(() => {
    if (finished.current) return;
    finished.current = true;
    const done: Attempt = { ...a, finishedAt: Date.now() };
    const g = grade(exam, done);
    saveFinished(done, {
      attemptId: done.id,
      examId: done.examId,
      percent: g.percent,
      correct: g.correct,
      total: g.total,
      finishedAt: done.finishedAt!,
      subset: done.subset,
      rootId: done.rootId,
    });
    navigate(`/results/${done.id}`, { replace: true });
  }, [a, exam, navigate]);

  // time's up
  useEffect(() => {
    if (a.timeLimitSec !== null && a.elapsedSec >= a.timeLimitSec) finish();
  }, [a.elapsedSec, a.timeLimitSec, finish]);

  const go = (index: number) => {
    setReviewing(false);
    dispatch({ type: "go", index });
  };
  const next = () => (a.current === a.order.length - 1 ? setReviewing(true) : go(a.current + 1));
  const findUnanswered = (dir: 1 | -1) => {
    for (let i = a.current + dir; i >= 0 && i < a.order.length; i += dir) if (!a.answers[a.order[i]]) return i;
    return -1;
  };
  const nextUnanswered = () => {
    const i = findUnanswered(1);
    if (i >= 0) go(i);
    else {
      // wrap around, else everything is answered: go to review
      const first = a.order.findIndex((x) => !a.answers[x]);
      if (first >= 0 && first !== a.current) go(first);
      else setReviewing(true);
    }
  };
  const prevUnanswered = () => {
    const i = findUnanswered(-1);
    if (i >= 0) go(i);
  };

  // keyboard
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (confirming || reviewing || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLInputElement;
      if (t.tagName === "INPUT" && t.type !== "radio" && t.type !== "checkbox") return;
      const k = e.key.toUpperCase();
      const idx = "1234".indexOf(k);
      if (LETTERS.includes(k as Letter)) dispatch({ type: "answer", n, letter: k as Letter });
      else if (idx >= 0) dispatch({ type: "answer", n, letter: LETTERS[idx] });
      else if (e.key === "ArrowRight") next();
      else if (e.key === "ArrowLeft") go(a.current - 1);
      else if (k === "F") dispatch({ type: "flag", n });
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const answered = a.order.filter((x) => a.answers[x]).length;
  const unanswered = a.order.length - answered;
  const timeText =
    a.timeLimitSec === null ? fmtClock(a.elapsedSec) : fmtClock(Math.max(0, a.timeLimitSec - a.elapsedSec));
  const lowTime = a.timeLimitSec !== null && a.timeLimitSec - a.elapsedSec <= 300;

  return (
    <div className="testwrapper">
      {/* fixed header block */}
      <div className="container-fluid p-0 aw-test-fixed">
        <div id="TheHeader" className="row no-gutters aw-header">
          <div className="col-sm-3 d-none d-sm-block" />
          <div className="col-sm-6 col-12 text-center">
            <h3 className="aw-title aw-title-test">{SITE_TITLE}</h3>
          </div>
          <div className="col-12 col-md-3">
            <div className="aw-timer-row">
              <button type="button" id="TimerBtn" title="Hide/Show Timer" onClick={() => setShowTimer(!showTimer)}>
                {showTimer ? "-" : "+"}
              </button>
              {showTimer && (
                <div id="Timer" className={lowTime ? "aw-timer-low" : ""}>
                  <span className="countdown_amount">{timeText}</span>
                  <span className="countdown_descr">{a.timeLimitSec === null ? "Time Elapsed" : "Time Remaining"}</span>
                </div>
              )}
            </div>
          </div>
        </div>
        <div className="row no-gutters aw-pagebar aw-pagebar-test">
          <div className="col-12 col-md-1 text-center">
            <img
              src={assetUrl("aw/Calculator_Icon2.png")}
              alt="open calculator"
              title="Calculator"
              className="aw-calc-icon"
              onClick={() => setCalc(!calc)}
            />
          </div>
          <div className="col-12 col-md-10 text-center p-0">
            <h3 id="jsPageName" className="mb-0">
              {examName(exam)}
              {a.subset ? " — Missed Questions" : ""}
            </h3>
          </div>
          <div className="col-md-1" />
        </div>
        <div className="row no-gutters pt-3 pb-3 aw-legend">
          <div className="col-4 text-center text-white">
            Question has NOT been answered.<br />
            <StatusIcon status="unanswered" size={25} />
          </div>
          <div className="col-4 text-center text-white">
            Question is marked for review.<br />
            <StatusIcon status="flagged" size={25} />
          </div>
          <div className="col-4 text-center text-white">
            Answer HAS been saved.<br />
            <StatusIcon status="saved" size={25} />
          </div>
        </div>
      </div>

      <div id="tst-cntr" className="container-fluid">
        {showNote && (
          <div className="alert alert-danger alert-dismissible">
            <strong>PLEASE NOTE:</strong>
            <ul className="mb-0">
              <li>
                <strong>{user ? "Your answers are saved to your account as you go." : "Your answers are saved in this browser as you go."} You can leave and resume this test later.</strong>
              </li>
              <li>
                <strong>
                  Unanswered questions have a question mark (<span className="aw-darkred">?</span>) to their left in the
                  review and are highlighted in <span className="aw-darkred">DARK RED</span>.
                </strong>
              </li>
            </ul>
            <button type="button" className="close" aria-label="Close" onClick={() => setShowNote(false)}>
              <span aria-hidden="true">×</span>
            </button>
          </div>
        )}

        {reviewing ? (
          <div id="ReviewContainer">
            <div className="alert alert-info">
              <h3>Please review all your answers.</h3>
              You are unable to change your answers within the review. To change an answer, click on the underlined
              question.
            </div>
            <p>
              {unanswered > 0 ? (
                <span className="UnansweredQuestions">
                  You have {unanswered} unanswered question{unanswered === 1 ? "" : "s"}.{" "}
                </span>
              ) : null}
              When you are sure you are finished, click the <b>Submit Test</b> button to submit your test.
            </p>
            <p>
              <button className="btn btn-success btn-lg" onClick={() => setConfirming(true)}>Submit Test</button>{" "}
              <button className="btn btn-secondary" onClick={() => go(a.current)}>&lt;&lt; Back to Test</button>
            </p>
            <hr className="aw-rule" />
            {a.order.map((qn, i) => (
              <QuestionCard
                key={qn}
                q={byN.get(qn)!}
                number={i + 1}
                chosen={a.answers[qn] ?? null}
                status={statusOf(qn)}
                review
                reveal={a.mode === "practice" && !!a.answers[qn]}
                onQuestionClick={() => go(i)}
              />
            ))}
            <div id="ReviewContainer2" className="pb-5">
              <h3>If you have finished reviewing your answers, click the "Submit Test" button to submit your test.</h3>
              <button className="btn btn-success btn-lg" onClick={() => setConfirming(true)}>Submit Test</button>
            </div>
          </div>
        ) : (
          <>
            <div id="SingleTestBtnContainer" className="d-flex flex-wrap">
              <div className="aw-navcell">
                {a.current > 0 && <button className="btn btn-secondary" onClick={() => go(a.current - 1)}>&lt;&lt; Prev</button>}
              </div>
              <div className="aw-navcell">
                {findUnanswered(-1) >= 0 && (
                  <button className="btn btn-secondary" onClick={prevUnanswered}>&lt;&lt; Prev Unanswered</button>
                )}
              </div>
              <div className="aw-navcell">
                <button className="btn btn-secondary" onClick={next}>
                  {a.current === a.order.length - 1 ? "Review >>" : "Next >>"}
                </button>
              </div>
              <div className="aw-navcell">
                {unanswered > 0 && <button className="btn btn-secondary" onClick={nextUnanswered}>Next Unanswered &gt;&gt;</button>}
              </div>
              <div className="aw-navcell ml-auto text-right">
                <button className="btn btn-success" onClick={() => setReviewing(true)}>Review &amp; Submit</button>
              </div>
            </div>
            <div id="QuestionStatus" className="mb-2">
              Question {a.current + 1} of {a.order.length}
            </div>

            <QuestionCard
              q={q}
              number={a.current + 1}
              chosen={chosen}
              status={statusOf(n)}
              onChoose={(letter) => dispatch({ type: "answer", n, letter })}
              reveal={a.mode === "practice" && chosen !== null}
            />
            <label className="aw-flag">
              <input type="checkbox" checked={a.flags.includes(n)} onChange={() => dispatch({ type: "flag", n })} /> Mark
              this question for review
            </label>
          </>
        )}
      </div>

      {calc && <Calculator onClose={() => setCalc(false)} />}
      {confirming && (
        <SubmitDialog
          unanswered={unanswered}
          flagged={a.flags.length}
          onCancel={() => setConfirming(false)}
          onConfirm={finish}
        />
      )}
    </div>
  );
}
