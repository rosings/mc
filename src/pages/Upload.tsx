import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import AwHeader, { DarkCard } from "../components/AwHeader";
import { useAuth } from "../lib/auth";
import { deleteUpload, loadCatalog, redeemLibraryCode, saveUpload } from "../lib/data";
import type { Converted } from "../lib/import/browser";
import { CLUSTERS, LEVELS, STAGES, examTitle } from "../lib/import/meta";
import { LETTERS, type ExamMeta } from "../lib/types";
import { examName } from "./Library";

interface Item {
  key: string;
  files: string[];
  /** the exam PDF's name (used as the source name) */
  name: string;
  state: "converting" | "ready" | "failed" | "saving" | "saved";
  result?: Converted;
  error?: string;
  form: { cluster: string; level: string; stage: string; year: string };
  savedId?: string;
}

const emptyForm = { cluster: "", level: "", stage: "", year: "" };

export default function Upload() {
  const { user } = useAuth();
  const [items, setItems] = useState<Item[]>([]);
  const [catalog, setCatalog] = useState<ExamMeta[] | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const refresh = () =>
    loadCatalog().then(
      (c) => {
        setCatalog(c);
        setCatalogError(null);
      },
      (e) => setCatalogError(e instanceof Error ? e.message : String(e)),
    );
  useEffect(() => void refresh(), []);

  const update = (key: string, patch: Partial<Item> | ((i: Item) => Partial<Item>)) =>
    setItems((xs) => xs.map((x) => (x.key === key ? { ...x, ...(typeof patch === "function" ? patch(x) : patch) } : x)));

  const onFiles = async (list: FileList | null) => {
    const files = [...(list ?? [])].filter((f) => /\.pdf$/i.test(f.name) || f.type === "application/pdf");
    if (fileInput.current) fileInput.current.value = "";
    if (!files.length) return;
    const { convertPdf, pairFiles } = await import("../lib/import/browser");
    for (const { main, key } of pairFiles(files)) {
      const id = `${Date.now()}-${Math.random()}`;
      setItems((xs) => [
        { key: id, files: [main.name, ...(key ? [key.name] : [])], name: main.name, state: "converting", form: emptyForm },
        ...xs,
      ]);
      try {
        const r = await convertPdf(main, key);
        const m = r.meta;
        update(id, {
          state: r.fatal ? "failed" : "ready",
          result: r,
          error: r.fatal ?? undefined,
          form: {
            cluster: m.cluster ?? "",
            level: m.level ?? "",
            stage: m.stage ?? (m.level && m.level !== "Collegiate" ? m.level : ""),
            year: m.year ? String(m.year) : "",
          },
        });
      } catch (e) {
        update(id, { state: "failed", error: `Couldn't read this PDF: ${e instanceof Error ? e.message : String(e)}` });
      }
    }
  };

  const save = async (item: Item) => {
    if (!user || !item.result) return;
    const f = item.form;
    const level = f.level;
    const stage = level === "Collegiate" ? f.stage : level;
    const year = Number(f.year);
    update(item.key, { state: "saving", error: undefined });
    try {
      const all = await loadCatalog();
      const same = all.filter((e) => e.cluster === f.cluster.trim() && e.level === level && e.stage === stage && e.year === year);
      const variant = same.length ? Math.max(...same.map((e) => e.variant)) + 1 : 1;
      const id = await saveUpload(user.id, {
        cluster: f.cluster.trim(),
        level,
        stage,
        year,
        variant,
        title: examTitle(level, stage, year, variant),
        testNumber: item.result.meta.testNumber,
        sourceName: item.name,
        questions: item.result.questions,
      });
      update(item.key, { state: "saved", savedId: id });
      void refresh();
    } catch (e) {
      update(item.key, { state: "ready", error: `Couldn't save: ${e instanceof Error ? e.message : String(e)}` });
    }
  };

  const uploads = useMemo(
    () => (catalog ?? []).filter((e) => e.uploaded).sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? "")),
    [catalog],
  );

  const remove = async (e: ExamMeta) => {
    if (!window.confirm(`Delete "${examName(e)}" and its results from your portal? This can't be undone.`)) return;
    try {
      await deleteUpload(e.id);
      void refresh();
    } catch (err) {
      window.alert(`Couldn't delete: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  return (
    <>
      <AwHeader pageName="Upload Tests" />
      <div className="container-fluid aw-section">
        <p className="mb-3">
          <Link to="/" className="font-weight-bold">← Back to Test List</Link>
        </p>

        <DarkCard title="Add MC tests from PDF">
          <p>
            Choose one or more DECA cluster exam PDFs. The questions, answer key, and rationales are read in your
            browser and saved to your account. If an answer key is a separate PDF, select it together with the exam.
            Files with “key” in the name are paired automatically.
          </p>
          <input
            ref={fileInput}
            type="file"
            accept=".pdf,application/pdf"
            multiple
            className="form-control-file"
            onChange={(e) => void onFiles(e.target.files)}
          />
          <small className="form-text text-muted">
            Scanned (image-only) PDFs can't be read. By uploading, you confirm you have the right to use the file
            and agree to the terms below.
          </small>
        </DarkCard>

        {items.map((item) => (
          <UploadItem
            key={item.key}
            item={item}
            clusters={[...new Set([...CLUSTERS, ...(catalog ?? []).map((e) => e.cluster)])].sort()}
            onChange={(form) => update(item.key, { form })}
            onSave={() => void save(item)}
            onDiscard={() => setItems((xs) => xs.filter((x) => x.key !== item.key))}
          />
        ))}

        <DarkCard title="Your uploaded tests">
          {catalogError && <div className="alert alert-danger">{catalogError}</div>}
          {!catalog ? (
            !catalogError && <p className="mb-0">Loading…</p>
          ) : uploads.length === 0 ? (
            <p className="mb-0">You haven't uploaded any tests yet.</p>
          ) : (
            <table className="tablePT">
              <tbody>
                {uploads.map((e, i) => (
                  <tr key={e.id} style={{ background: i % 2 ? "#e6e7ea" : "white" }}>
                    <td>
                      {examName(e)}
                      <small className="text-muted d-block">
                        {e.questionCount} questions{e.sourceName ? ` · ${e.sourceName}` : ""}
                      </small>
                    </td>
                    <td className="tablePT-actions">
                      <Link className="btn btn-dark" to={`/exam/${e.id}`}>Select</Link>{" "}
                      <button className="btn btn-outline-danger" onClick={() => void remove(e)}>Delete</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </DarkCard>

        <section className="aw-disclaimer" aria-label="Terms and disclaimer">
          <h2>Terms &amp; Disclaimer</h2>
          <p>
            <strong>Not affiliated.</strong> This is an independent, non-commercial study tool made by students. It is
            not affiliated with, endorsed by, or sponsored by DECA Inc., MBA Research and Curriculum Center, or any
            chartered association. DECA and related names and marks belong to their respective owners and are used
            here only to describe the material.
          </p>
          <p>
            <strong>Your uploads.</strong> You may upload only material you own or are otherwise permitted to use, such
            as tests you legitimately received through your chapter, school, or competition. You are solely responsible
            for the files you upload and for complying with copyright law and any terms under which you obtained them.
            Uploaded tests are stored privately in your account for your personal, non-commercial study and are not
            shared with other users. Do not use this site to copy, sell, publish, or redistribute test materials.
          </p>
          <p>
            <strong>Copyright.</strong> All test questions, answer keys, and rationales remain the property of their
            copyright holders. No ownership is claimed over any third-party content. If you are a rights holder and
            believe material on this site infringes your rights, please contact the site administrators through the
            project's GitHub repository, and the material will be reviewed and removed promptly where appropriate.
          </p>
          <p>
            <strong>No warranty.</strong> Questions are converted automatically and may contain errors, missing items,
            or incorrect answers. The site is provided “as is” without warranties of any kind, and its makers are not
            liable for any loss or damage arising from its use. Practice results do not predict competition
            performance. Access may be changed, limited, or removed at any time.
          </p>
          <p className="mb-0">
            <strong>Privacy.</strong> Your PDFs are converted in your browser; only the extracted questions and your
            practice results are saved to your account. You can delete your uploaded tests at any time above.
          </p>
        </section>

        <SecretCode onUnlocked={() => void refresh()} />
      </div>
    </>
  );
}

function UploadItem({
  item,
  clusters,
  onChange,
  onSave,
  onDiscard,
}: {
  item: Item;
  clusters: string[];
  onChange: (f: Item["form"]) => void;
  onSave: () => void;
  onDiscard: () => void;
}) {
  const [showIssues, setShowIssues] = useState(false);
  const r = item.result;
  const f = item.form;
  const set = (k: keyof Item["form"]) => (e: { target: { value: string } }) => onChange({ ...f, [k]: e.target.value });
  const year = Number(f.year);
  const valid =
    f.cluster.trim() !== "" &&
    (LEVELS as readonly string[]).includes(f.level) &&
    (f.level !== "Collegiate" || f.stage !== "") &&
    Number.isInteger(year) &&
    year >= 1990 &&
    year <= 2100;
  const title = item.files.join(" + ");

  if (item.state === "converting")
    return (
      <DarkCard title={title}>
        <p className="mb-0">Reading the PDF…</p>
      </DarkCard>
    );

  if (item.state === "failed")
    return (
      <DarkCard title={title}>
        <div className="alert alert-danger">{item.error}</div>
        <button className="btn btn-secondary" onClick={onDiscard}>Dismiss</button>
      </DarkCard>
    );

  if (item.state === "saved")
    return (
      <DarkCard title={title}>
        <div className="alert alert-success mb-0">
          Saved to your tests. <Link to={`/exam/${item.savedId}`} className="font-weight-bold">Take it now</Link> or find
          it in the <Link to="/">test list</Link>.
        </div>
      </DarkCard>
    );

  if (!r) return null;
  const figures = r.questions.filter((q) => q.images?.length).length;
  const first = r.questions[0];
  const missing = (v: string) => (v ? "" : " is-invalid");

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (valid) onSave();
  };

  return (
    <DarkCard title={title}>
      <p>
        Found <b>{r.questions.length} questions</b> with answers and rationales
        {figures ? `, ${figures} with figures or tables` : ""}.
      </p>
      {r.dropped.length > 0 && (
        <div className="alert alert-warning">
          {r.dropped.length} question{r.dropped.length === 1 ? "" : "s"} couldn't be read completely and{" "}
          {r.dropped.length === 1 ? "was" : "were"} left out: {r.dropped.join(", ")}.
        </div>
      )}
      {r.errors.length > 0 && (
        <p>
          <button type="button" className="btn btn-link btn-sm p-0" onClick={() => setShowIssues((s) => !s)}>
            {showIssues ? "Hide" : "Show"} conversion details ({r.errors.length})
          </button>
        </p>
      )}
      {showIssues && (
        <ul className="small">
          {r.errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}

      <form onSubmit={submit}>
        <div className="form-row">
          <div className="form-group col-md-5">
            <label htmlFor={`${item.key}-cluster`}>Cluster</label>
            <input
              id={`${item.key}-cluster`}
              className={`form-control${missing(f.cluster.trim())}`}
              list={`${item.key}-clusters`}
              value={f.cluster}
              onChange={set("cluster")}
            />
            <datalist id={`${item.key}-clusters`}>
              {clusters.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </div>
          <div className="form-group col-md-3">
            <label htmlFor={`${item.key}-level`}>Level</label>
            <select id={`${item.key}-level`} className={`form-control${missing(f.level)}`} value={f.level} onChange={set("level")}>
              <option value="">Choose…</option>
              {LEVELS.map((l) => (
                <option key={l}>{l}</option>
              ))}
            </select>
          </div>
          {f.level === "Collegiate" && (
            <div className="form-group col-md-2">
              <label htmlFor={`${item.key}-stage`}>Stage</label>
              <select id={`${item.key}-stage`} className={`form-control${missing(f.stage)}`} value={f.stage} onChange={set("stage")}>
                <option value="">Choose…</option>
                {STAGES.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </div>
          )}
          <div className="form-group col-md-2">
            <label htmlFor={`${item.key}-year`}>Year</label>
            <input
              id={`${item.key}-year`}
              type="number"
              min={1990}
              max={2100}
              className={`form-control${missing(f.year)}`}
              value={f.year}
              onChange={set("year")}
            />
          </div>
        </div>
        <small className="form-text text-muted mb-3">
          {r.meta.notes.length
            ? `Filled in from the PDF (${r.meta.notes.join(", ")}). Check these before saving.`
            : "These couldn't be detected from the PDF. Please fill them in."}
        </small>

        {first && (
          <div className="aw-upload-preview mb-3">
            <small className="text-muted d-block mb-1">First question</small>
            <div>
              {first.n}. {first.stem}
            </div>
            <ol type="A" className="mb-1">
              {LETTERS.map((l) => (
                <li key={l} className={l === first.answer ? "font-weight-bold" : ""}>
                  {first.choices[l]}
                </li>
              ))}
            </ol>
          </div>
        )}

        {item.error && <div className="alert alert-danger">{item.error}</div>}
        <button type="submit" className="btn btn-primary" disabled={!valid || item.state === "saving"}>
          {item.state === "saving" ? "Saving…" : "Save to My Tests"}
        </button>{" "}
        <button type="button" className="btn btn-secondary" onClick={onDiscard} disabled={item.state === "saving"}>
          Discard
        </button>
      </form>
    </DarkCard>
  );
}

/** A deliberately understated box: the right code adds the shared test library to the portal. */
function SecretCode({ onUnlocked }: { onUnlocked: () => void }) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!code.trim()) return;
    setBusy(true);
    setMsg(null);
    try {
      const r = await redeemLibraryCode(code);
      if (r.status === "invalid") setMsg({ ok: false, text: "Nothing happened." });
      else if (r.status === "full") setMsg({ ok: false, text: "That code has already been used up." });
      else {
        const { added } = r;
        setMsg({
          ok: true,
          text: added > 0 ? `Unlocked! ${added} test${added === 1 ? " was" : "s were"} added to your portal.` : "You already have everything this code unlocks.",
        });
        setCode("");
        onUnlocked();
      }
    } catch (err) {
      setMsg({ ok: false, text: `Couldn't check the code: ${err instanceof Error ? err.message : String(err)}` });
    }
    setBusy(false);
  };

  return (
    <div className="aw-secret text-right">
      {!open ? (
        <button type="button" className="btn btn-link btn-sm aw-secret-toggle" onClick={() => setOpen(true)} aria-label="Enter a code">
          ···
        </button>
      ) : (
        <form className="form-inline justify-content-end" onSubmit={(e) => void submit(e)}>
          <input
            className="form-control form-control-sm mr-2"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="Code"
            aria-label="Code"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            autoFocus
          />
          <button type="submit" className="btn btn-sm btn-outline-secondary" disabled={busy}>
            {busy ? "…" : "Enter"}
          </button>
        </form>
      )}
      {msg && <small className={`d-block mt-1 ${msg.ok ? "text-success" : "text-muted"}`}>{msg.text}</small>}
    </div>
  );
}
