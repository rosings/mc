import { Fragment, type ReactNode } from "react";
import { Link } from "react-router-dom";
import AwHeader, { DarkCard } from "../components/AwHeader";
import text from "../../DISCLAIMER.md?raw";

/** Turns bare https:// URLs into links. */
function linkify(s: string): ReactNode[] {
  return s.split(/(https:\/\/[^\s)]+)/).map((part, i) =>
    i % 2 ? (
      <a key={i} href={part} target="_blank" rel="noreferrer">
        {part}
      </a>
    ) : (
      <Fragment key={i}>{part}</Fragment>
    ),
  );
}

/** Renders DISCLAIMER.md (headings and paragraphs only), so the repo and the site share one text. */
export default function Legal() {
  const blocks = text.trim().split(/\r?\n\s*\r?\n/);
  const title = blocks[0].replace(/^#\s+/, "");
  return (
    <div>
      <AwHeader pageName="Terms of Use" right={<></>} />
      <div className="bg-light aw-section">
        <DarkCard title={title} className="aw-legal">
          {blocks.slice(1).map((b, i) =>
            b.startsWith("## ") ? (
              <h5 key={i} className="mt-4">
                {b.slice(3)}
              </h5>
            ) : (
              <p key={i}>{linkify(b.replace(/\s*\r?\n\s*/g, " "))}</p>
            ),
          )}
          <Link to="/">Back to the site</Link>
        </DarkCard>
      </div>
    </div>
  );
}

/** Small link to the terms, shown at the bottom of every page. */
export function LegalFooter() {
  return (
    <footer className="aw-footer text-center">
      <small>
        Not affiliated with or endorsed by DECA Inc. or MBA Research. For practice only; provided as is, without warranty.{" "}
        <Link to="/legal">Terms of Use &amp; Disclaimer</Link>
      </small>
    </footer>
  );
}
