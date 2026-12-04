# DECA MC Practice

A local exam app for the DECA cluster exam PDFs in the parent folder. You can take the exams timed (test mode) or with instant feedback (practice mode). Each answer is graded and shows the official rationale and performance indicator.

## Run it

```
npm install
npm run dev          # opens on http://localhost:5173
```

`npm run build` writes a static site to `dist/`, which `npm run preview` serves. The exam data is already generated in `public/data/`, so you only need the steps below if the PDFs change.

## Data pipeline

```
../<Cluster>/<Cluster>/<Level>/<Level>_<Year>.pdf
        │  scripts/extract.py  (pymupdf)
        ▼
public/data/index.json              catalog
public/data/exams/<id>.json         questions + answers + rationales
public/data/img/<id>/q<N>.png       cropped figures/tables (shown in place of the stem text)
extract_report.md                   per-exam status
```

- `npm run extract` (`python scripts/extract.py`) parses every text-based PDF.
  - It reads the question section, then the descriptive KEY: answer letter, rationale, and the `SOURCE: XX:###` performance indicator, plus other sources.
  - If an answer key is a separate `<name>_Key.pdf`, it is paired with its exam automatically.
  - Duplicate exams, such as `Provincials_2023(1).pdf`, are skipped.
- **Scanned PDFs** (no text layer) go through `python scripts/ocr_scans.py [--enhance] [--force] [filter]`:
  1. It renders the pages and runs Windows' built-in OCR (`scripts/ocr.ps1`), caching the results in `data/ocr/`.
  2. It parses that output with the same parser and repairs spelling against a vocabulary built from the text exams.
  3. It splits the key into entries by layout, and checks each answer by matching the rationale's opening against the choices.
  4. It writes a draft to `data/manual/<id>.json` and prints anything that still needs a human check.
  - `data/transcribed/<id>.questions.txt` (hand-typed question pages) replaces the OCR question text when OCR is too poor.
- **Corrections** go in `data/overrides/<id>.json` as field-level patches, for example `{"questions": {"44": {"choices": {...}, "answer": "D"}}}`. The scripts never overwrite them, and they apply to both parsed and manual exams.
- `data/skip.json` (optional) maps an exam id to the reason it is left out.

## Exams not included

- Marketing Regionals 2013 and Principles Regionals 2011 (set 1) have no answer key in the folder.
- Duplicate copies are listed in `extract_report.md`.

## App structure

The UI copies AnswerWrite's look (from the saved pages in `../answerwrite/`). It uses Bootstrap 4, a white logo header with a dark page-name bar, dark card headers, and AnswerWrite's status icons and calculator styling. The icons and logo are copied into `public/aw/`.

- `src/pages/Library.tsx`: "Test Selection" table with cluster/level/search filters, Select/Retake/Show Test Results buttons, and a progress summary.
- `src/pages/ExamRunner.tsx`:
  - Test Instructions page: mode, shuffle, and resume. Every attempt has a fixed 75-minute limit (`TIME_LIMIT_MIN`).
  - Test page:
    - fixed header with timer and calculator;
    - status legend;
    - one question at a time, with Prev/Next/Next Unanswered;
    - mark for review;
    - a review list where unanswered questions are dark red and clicking a question jumps back to it;
    - keyboard shortcuts (A–D/1–4, ←/→, F);
    - auto-submit when time runs out.
- `src/pages/Results.tsx`: score, results by instructional area, and an answer review. Wrong answers are red with `*`, correct answers green with `**`, and each question shows its rationale. Includes "retake missed".
- `src/components/`: `AwHeader` (header and dark card), `QuestionCard`, `Rationale`, `Calculator`, `SubmitDialog`, `AreaBreakdown`.
- `src/lib/grade.ts`: pure grading function (`npm test`).
- `src/lib/storage.ts`: progress and history. `localStorage` is the working copy, kept separately per account (guests use `deca-mc:*`, signed-in users `deca-mc:u:<uid>:*`). When signed in, every change is also written to Supabase. In-progress saves are debounced by 4 s and flushed when the tab is hidden or closed.
- `src/lib/auth.tsx` and `src/components/AccountBox.tsx`: Google sign-in through Supabase Auth, and the account and sync status shown in the header. After sign-in the server copy is merged with the local one, and you're asked whether to add any guest results to the account.

## Accounts and storage (Supabase)

Project `rwguvbjqvjfvocfqvnwv`. There is one table, `public.attempts`, with one row per attempt: `user_id, id, exam_id, status ('in_progress'|'finished'), attempt jsonb, score jsonb, updated_at`.
- Row-level security limits every operation to `auth.uid() = user_id`.
- A trigger stops a late in-progress save from reopening a finished attempt.
- The URL and publishable key are defaults in `src/lib/supabase.ts`. They are safe to ship in client code, and you can override them with `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`.

One-time Google setup:
1. In Google Cloud Console, go to APIs & Services → Credentials and create an OAuth client ID of type **Web application**.
   - Authorized JavaScript origins: your site origin, e.g. `https://<user>.github.io`, plus `http://localhost:5173`.
   - Authorized redirect URI: `https://rwguvbjqvjfvocfqvnwv.supabase.co/auth/v1/callback`.
2. In the Supabase dashboard, go to Authentication → Sign In / Providers → Google, turn it on, and paste the client ID and secret.
3. In the Supabase dashboard, go to Authentication → URL Configuration.
   - Site URL: the deployed URL, e.g. `https://<user>.github.io/<repo>/`.
   - Redirect URLs: add that URL and `http://localhost:5173/**`.

## Deploying (GitHub Pages)

`vite.config.ts` uses `base: "./"` and the app uses `HashRouter`, so the build works from any subpath without server rewrites. OAuth uses PKCE, which returns `?code=` in the query string, so it doesn't conflict with the `#/` routes.

1. Push the project to GitHub (any branch deploys).
2. In the repo, go to Settings → Pages → Source and pick **GitHub Actions**. `.github/workflows/deploy.yml` then tests, builds, and publishes `dist/` on every push.
3. Add the Pages URL to the Supabase URL Configuration and the Google origins above.

Netlify, Cloudflare Pages, and Vercel also work with build command `npm run build` and output directory `dist`.

The exam content is © MBA Research and Curriculum Center. It is for personal study only, so don't publish this site or the extracted data.
