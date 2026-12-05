import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import AccountBox from "./AccountBox";

export const SITE_TITLE = "DECA MC Practice";

/** White title strip + dark page-name bar, as on AnswerWrite's non-test pages. */
export default function AwHeader({ pageName, right }: { pageName: ReactNode; right?: ReactNode }) {
  return (
    <>
      <div id="TheHeader" className="row no-gutters aw-header">
        <div className="col-sm-3 d-none d-sm-block" />
        <div className="col-sm-6 col-12 text-center">
          <Link to="/" className="aw-title-link">
            <h3 className="aw-title">{SITE_TITLE}</h3>
          </Link>
        </div>
        <div className="col-sm-3 col-12 aw-header-right">{right ?? <AccountBox />}</div>
      </div>
      <div className="row no-gutters aw-pagebar">
        <div className="col-12 text-center p-0">
          <h3 id="jsPageName">{pageName}</h3>
        </div>
      </div>
    </>
  );
}

/** Bootstrap card with the dark header used throughout AnswerWrite. */
export function DarkCard({ title, children, className = "" }: { title: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={`card ${className}`}>
      <div className="card-header bg-dark">
        <h5 className="card-title text-white mb-0">{title}</h5>
      </div>
      <div className="card-body">{children}</div>
    </div>
  );
}
