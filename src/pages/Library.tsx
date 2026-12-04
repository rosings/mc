import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import AwHeader, { DarkCard } from "../components/AwHeader";
import { useAuth } from "../lib/auth";
import { loadCatalog } from "../lib/data";
import { examsInProgress, getScores, type ScoreRecord } from "../lib/storage";
import type { ExamMeta } from "../lib/types";

const LEVEL_ORDER = ["Regionals", "Provincials", "ICDC", "Collegiate"];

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
    loadCatalog().then(setExams, (e) => setError(String(e)));
  }, []);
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

  const finishedCount = scores.size;
  const avg = allScores.length ? Math.round(allScores.reduce((s, x) => s + x.percent, 0) / allScores.length) : null;
  const best = allScores.length ? Math.max(...allScores.map((s) => s.percent)) : null;

  return (
    <div className="aw-library">
      <AwHeader pageName="Your Progress and Test Selection" />
      <div className="bg-light aw-section">
        <div>
          <DarkCard title="Your Progress">
            <div className="row">
              <div className="col-6 col-sm-3">
                <strong><u>Tests Available</u></strong><br />
                {exams ? exams.length : "…"}
              </div>
              <div className="col-6 col-sm-3">
                <strong><u>Tests Finished</u></strong><br />
                {finishedCount}
              </div>
              <div className="col-6 col-sm-3 pt-2 pt-sm-0">
                <strong><u>Average Score</u></strong><br />
                {avg === null ? "—" : `${avg}%`}
              </div>
              <div className="col-6 col-sm-3 pt-2 pt-sm-0">
                <strong><u>Best Score</u></strong><br />
                {best === null ? "—" : `${best}%`}
              </div>
            </div>
          </DarkCard>
        </div>
      </div>

      <div className="container-fluid">
        <div className="alert alert-info mt-3">
          <b>NOTE:</b> Once you click on a link to select a test, you will be taken to an instruction page before the
          test starts
        </div>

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
                          {last ? <b> (Finished)</b> : started ? <b> (Started)</b> : null}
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

export function scoreClass(p: number) {
  return p >= 80 ? "text-success" : p >= 70 ? "text-warning" : "text-danger";
}
