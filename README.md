# DECA MC Practice

An exam app for DECA cluster exams. Users upload PDFs of MC tests, which are converted in the browser and saved to their account. They can then take each exam timed (test mode) or with instant feedback (practice mode). Each answer is graded and shows the official rationale and performance indicator.

No exam content is stored in this repository. Every exam lives in Supabase and is visible only to the accounts it belongs to.

## Run it

```
npm install
npm run dev          # opens on http://localhost:5173
```

`npm run build` writes a static site to `dist/`, which `npm run preview` serves.

## Uploading tests

The **Upload Tests** page (`#/upload`, linked from the test list) takes one or more PDFs.
- `src/lib/import/` converts them in the browser with pdf.js:
  - `pdf.ts` rebuilds the visual text lines and finds figures and tables (embedded images, drawn tables, or stems that refer to "the following table/chart…").
  - `parse.ts` reads the numbered questions and then the descriptive KEY: answer letter, rationale, and the `SOURCE: XX:###` performance indicator.
  - `meta.ts` guesses the cluster from the cover page and the year from the copyright line. For the level it uses the file name, then DECA's per-year test-number sequence (about 7 Regionals, then 7 Provincials, then Collegiate and ICDC), then the cover text.
  - `browser.ts` crops figures to PNG data URLs. A key in a separate PDF is paired with its exam when both are selected together (files with "key" in the name).
- The user checks or edits the detected cluster, level, and year, then saves. Questions that couldn't be read completely are left out, and the page lists them.
- Scanned (image-only) PDFs aren't supported.
- `npm test` covers grading and the parser.

## App structure

The UI copies AnswerWrite's look (from the saved pages in `../answerwrite/`). It uses Bootstrap 4, a white logo header with a dark page-name bar, dark card headers, and AnswerWrite's status icons and calculator styling. The icons and logo are copied into `public/aw/`.

- `src/pages/Library.tsx`: "Test Selection" table of the tests in the user's portal, with cluster/level/search filters and Select/Retake/Show Test Results buttons.
- `src/pages/Upload.tsx`: PDF upload and conversion, and the user's uploaded tests (with delete).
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

Project `rwguvbjqvjfvocfqvnwv`. The schema for exams is in `supabase/migrations/`.
- `public.exams`: one row per exam (metadata and a `questions` jsonb array, with figures inlined as data URLs). `owner` is the uploader, or null for the shared library.
- `public.user_exams`: the exams in each user's portal. Clients can only read it. Rows are added by a trigger when a user uploads. Nothing removes a row except an uploader deleting their own upload, so an exam a user has obtained stays in their portal.
- `public.attempts`: one row per attempt: `user_id, id, exam_id, status ('in_progress'|'finished'), attempt jsonb, score jsonb, updated_at`. A trigger stops a late in-progress save from reopening a finished attempt.
- `public.user_devices` and `public.user_access`: a security record of the browsers and IP addresses each account is used from, written by `record_access()` (`src/lib/access.ts`) at most every 30 minutes per account and browser. Saving test progress or results also records access through a trigger on `attempts`, so tabs running an older version of the site are covered. Clients can't read them. In the SQL editor, `public.user_access_summary` shows the first, last, and most used IP and device per account.
- Row-level security on every table limits users to their own rows, and to approved users (`is_approved()`). The access-code requirement is currently off (every signed-in user is approved); see `supabase/migrations/20261205000000_open_access.sql` to restore it.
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

1. Push the project to GitHub on `main`.
2. In the repo, go to Settings → Pages → Source and pick **GitHub Actions**. `.github/workflows/deploy.yml` then tests, builds, and publishes `dist/` on every push.
3. Add the Pages URL to the Supabase URL Configuration and the Google origins above.

Netlify, Cloudflare Pages, and Vercel also work with build command `npm run build` and output directory `dist`.

Use of the site is governed by the [Terms of Use and Legal Disclaimer](DISCLAIMER.md), shown in the app at `#/legal` and linked from every page.

Exam content is © MBA Research and Curriculum Center. Keep it out of this repository: it belongs in Supabase, behind each user's account.
