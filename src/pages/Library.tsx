import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import AwHeader from "../components/AwHeader";
import { useAuth } from "../lib/auth";
import { scoreTier } from "../lib/grade";
import { loadCatalog } from "../lib/data";
import { examsInProgress, getScores, type ScoreRecord } from "../lib/storage";
import type { ExamMeta } from "../lib/types";

const LEVEL_ORDER = ["Collegiate", "ICDC", "Provincials", "Regionals"];

export function examName(e: { cluster: string; title: string }) {
  return `${e.cluster} Exam (${e.title})`;
}

export default function Library() {
  const [exams, setExams] = useState<ExamMeta[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cluster, setCluster] = useState(() => localStorage.getItem("deca-mc:filter-cluster") ?? "");
  const [level, setLevel] = useState("");
  const [query, setQuery] = useState("");
  const { dataVersion } = useAuth();

  useEffect(() => {
    loadCatalog().then(setExams, (e) => setError(e instanceof Error ? e.message : String(e)));
  }, [dataVersion]);
  useEffect(() => {
    localStorage.setItem("deca-mc:filter-cluster", cluster);
  }, [cluster]);

  const allScores = useMemo(() => getScores().filter((s) => !s.subset), [dataVersion]);
  const scores = useMemo(() => {
    const m = new Map<string, ScoreRecord[]>();
    for (const s of allScores) m.set(s.examId, [...(m.get(s.examId) ?? []), s]);
    return m;
  }, [allScores]);
  const inProgress = useMemo(() => examsInProgress(), [dataVersion]);
  const clusters = useMemo(() => [...new Set(exams?.map((e) => e.cluster))].sort(), [exams]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (exams ?? [])
      .filter(
        (e) =>
          (!cluster || e.cluster === cluster) &&
          (!level || e.level === level) &&
          (!q || examName(e).toLowerCase().includes(q)),
      )
      .sort(
        (a, b) =>
          a.cluster.localeCompare(b.cluster) ||
          LEVEL_ORDER.indexOf(a.level) - LEVEL_ORDER.indexOf(b.level) ||
          b.year - a.year ||
          a.variant - b.variant,
      );
  }, [exams, cluster, level, query]);

  return (
    <div className="aw-library">
      <AwHeader pageName="Your Progress and Test Selection" />
      <div className="container-fluid">
        <div className="d-flex align-items-start mt-3">
          <div className="alert alert-info flex-grow-1 mb-0">
            <b>NOTE:</b> Once you click on a link to select a test, you will be taken to an instruction page before the
            test starts
          </div>
          <Link className="btn btn-primary ml-3 aw-upload-btn" to="/upload">Upload Tests</Link>
        </div>
        <div className="mb-3" />

        {error && <div className="alert alert-danger">{error}</div>}

        <div className="card mb-4">
          <div className="card-header">
            <h5 className="card-title mb-2">Please select a test to take</h5>
            <div className="form-row">
              <div className="col-sm-4 mb-1">
                <select className="form-control form-control-sm" value={cluster} onChange={(e) => setCluster(e.target.value)}>
                  <option value="">All clusters</option>
                  {clusters.map((c) => <option key={c}>{c}</option>)}
                </select>
              </div>
              <div className="col-sm-3 mb-1">
                <select className="form-control form-control-sm" value={level} onChange={(e) => setLevel(e.target.value)}>
                  <option value="">All levels</option>
                  {LEVEL_ORDER.map((l) => <option key={l}>{l}</option>)}
                </select>
              </div>
              <div className="col-sm-5 mb-1">
                <input className="form-control form-control-sm" placeholder="Search…" value={query} onChange={(e) => setQuery(e.target.value)} />
              </div>
            </div>
          </div>
          <div className="card-body p-0">
            {!exams ? (
              <p className="p-3 mb-0">Loading tests…</p>
            ) : exams.length === 0 ? (
              <p className="p-3 mb-0">
                You don't have any tests yet. <Link to="/upload" className="font-weight-bold">Upload a PDF of an MC test</Link>{" "}
                to add it to your portal.
              </p>
            ) : filtered.length === 0 ? (
              <p className="p-3 mb-0">No tests match these filters.</p>
            ) : (
              <table className="tablePT">
                <tbody>
                  {filtered.map((e, i) => {
                    const s = scores.get(e.id);
                    const last = s?.reduce((a, b) => (a.finishedAt > b.finishedAt ? a : b));
                    const started = inProgress.has(e.id);
                    return (
                      <tr key={e.id} style={{ background: i % 2 ? "#e6e7ea" : "white" }}>
                        <td>
                          {examName(e)}
                          {last ? <b style={{ color: "#000" }}> (Finished {last.correct}/{last.total})</b> : started ? <b> (Started)</b> : null}
                          {s && (
                            <div className="aw-progress small" title="Scores of your full attempts, oldest first">
                              {s.length > 5 && "… → "}
                              {[...s].sort((a, b) => a.finishedAt - b.finishedAt).slice(-5).map((x, j, arr) => (
                                <span key={x.attemptId}>
                                  <span className={`font-weight-bold text-${scoreTier(x.correct, x.total)}`}>
                                    {Math.floor((x.correct / x.total) * 100)}%
                                  </span>
                                  {j < arr.length - 1 && " → "}
                                </span>
                              ))}
                              {s.length > 1 && <span className="text-muted"> ({s.length} attempts)</span>}
                            </div>
                          )}
                        </td>
                        <td className="tablePT-actions">
                          {last ? (
                            <>
                              <Link className="btn btn-primary" to={`/exam/${e.id}`}>{started ? "Resume" : "Retake"}</Link>{" "}
                              <Link className="btn btn-dark" to={`/results/${last.attemptId}`}>Show Test Results</Link>
                            </>
                          ) : (
                            <Link className="btn btn-dark" to={`/exam/${e.id}`}>{started ? "Resume" : "Select"}</Link>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
