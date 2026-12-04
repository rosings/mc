interface Props {
  unanswered: number;
  flagged: number;
  onCancel: () => void;
  onConfirm: () => void;
}

/** Confirmation dialog styled like AnswerWrite's jQuery-UI dialogs (black title bar). */
export default function SubmitDialog({ unanswered, flagged, onCancel, onConfirm }: Props) {
  return (
    <div className="aw-modal-backdrop" onClick={onCancel}>
      <div className="aw-dialog" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="aw-dialog-titlebar">Submit Test</div>
        <div className="aw-dialog-body">
          {unanswered === 0 && flagged === 0 ? (
            <p>All questions have been answered.</p>
          ) : (
            <ul>
              {unanswered > 0 && (
                <li className="UnansweredQuestions">
                  {unanswered} unanswered question{unanswered > 1 ? "s" : ""} (counted as incorrect)
                </li>
              )}
              {flagged > 0 && <li>{flagged} question{flagged > 1 ? "s" : ""} marked for review</li>}
            </ul>
          )}
          <p className="mb-0">
            Click <b>Submit Test</b> <i className="text-danger">ONLY ONCE</i> to submit your test.
          </p>
        </div>
        <div className="aw-dialog-buttons">
          <button className="btn btn-success" onClick={onConfirm} autoFocus>Submit Test</button>
          <button className="btn btn-secondary" onClick={onCancel}>Keep Working</button>
        </div>
      </div>
    </div>
  );
}
