import { scoreTier, type AreaResult } from "../lib/grade";
import { DarkCard } from "./AwHeader";

interface Props {
  areas: AreaResult[];
  selected: string | null;
  onSelect: (area: string | null) => void;
}

/** Score by instructional area, as a striped AnswerWrite-style table. Weakest first; click a row to filter. */
export default function AreaBreakdown({ areas, selected, onSelect }: Props) {
  if (!areas.length) return null;
  return (
    <DarkCard title="Results by Instructional Area">
      <table className="tablePT w-100">
        <thead>
          <tr>
            <th>Instructional Area</th>
            <th className="text-center">Correct</th>
            <th className="text-center">Score</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {areas.map((a, i) => {
            const pct = Math.floor((a.correct / a.total) * 100); // floor, so 99.5% never reads as 100%
            const on = selected === a.area;
            return (
              <tr key={a.area} style={{ background: on ? "#c8d9eb" : i % 2 ? "#e6e7ea" : "white" }}>
                <td>{a.label}</td>
                <td className="text-center">{a.correct} / {a.total}</td>
                <td className={`text-center font-weight-bold text-${scoreTier(a.correct, a.total)}`}>
                  {pct}%
                </td>
                <td className="tablePT-actions">
                  <button className="btn btn-dark btn-sm" onClick={() => onSelect(on ? null : a.area)}>
                    {on ? "Show All" : "Review"}
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </DarkCard>
  );
}
