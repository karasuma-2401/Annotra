import { formatSide, formatBoxDecision } from "./pilotData";
import { GitCompare } from "lucide-react";
import type { useDecisions } from "./useDecisions";

export function DecisionSummary({
  model,
}: {
  model: ReturnType<typeof useDecisions>;
}) {
  const { activeDecisionItem, activeComparison } = model;
  if (!activeDecisionItem || !activeComparison) return null;
  return (
    <div className="pilot-card">
      <div className="pilot-card-head">
        <h4 className="pilot-card-title">
          <GitCompare size={14} aria-hidden="true" />
          <span>Đối chiếu chi tiết giữa hai lượt</span>
        </h4>
        <span
          className={
            "pilot-badge pilot-mono" +
            (activeComparison.hasDiff ? " pilot-badge-warn" : " pilot-badge-ok")
          }
        >
          Trái {activeComparison.leftTotal} · Phải {activeComparison.rightTotal}
          {activeComparison.totalDiff !== 0
            ? ` (Δ ${
                activeComparison.totalDiff > 0 ? "+" : ""
              }${activeComparison.totalDiff})`
            : activeComparison.hasDiff
              ? " (Có khác biệt)"
              : " (Khớp hoàn toàn)"}
        </span>
      </div>
      <div
        className="pilot-table-wrap"
        style={{
          border: "none",
          borderRadius: 0,
          maxHeight: 240,
        }}
      >
        <table className="pilot-table">
          <thead>
            <tr>
              <th>Nhóm thống kê</th>
              <th>Giá trị</th>
              <th className="is-num">
                Bên trái ({activeDecisionItem.a || "A"})
              </th>
              <th className="is-num">
                Bên phải ({activeDecisionItem.b || "B"})
              </th>
              <th className="is-num">Chênh lệch</th>
            </tr>
          </thead>
          <tbody>
            <tr
              className={
                activeComparison.totalDiff !== 0 ? "is-diff" : undefined
              }
            >
              <td>
                <strong>Tổng khung</strong>
              </td>
              <td>Tất cả</td>
              <td className="is-num pilot-mono">
                <strong>{activeComparison.leftTotal}</strong>
              </td>
              <td className="is-num pilot-mono">
                <strong>{activeComparison.rightTotal}</strong>
              </td>
              <td className="is-num pilot-mono">
                {activeComparison.totalDiff > 0
                  ? `+${activeComparison.totalDiff}`
                  : activeComparison.totalDiff}
              </td>
            </tr>

            {activeComparison.draftFields.map((field) => (
              <tr
                key={`draft-${field.key}`}
                className={field.isDiff ? "is-diff" : undefined}
              >
                <td>Bản nháp</td>
                <td>{field.label}</td>
                <td className="is-num">{field.displayLeft}</td>
                <td className="is-num">{field.displayRight}</td>
                <td className="is-num">{field.isDiff ? "Khác" : "Khớp"}</td>
              </tr>
            ))}

            {activeComparison.byClass.map((row) => (
              <tr
                key={`cls-${row.key}`}
                className={row.diff !== 0 ? "is-diff" : undefined}
              >
                <td>Nhãn (cls)</td>
                <td className="pilot-mono">{row.key}</td>
                <td className="is-num pilot-mono">{row.leftVal}</td>
                <td className="is-num pilot-mono">{row.rightVal}</td>
                <td className="is-num pilot-mono">
                  {row.diff > 0 ? `+${row.diff}` : row.diff}
                </td>
              </tr>
            ))}

            {activeComparison.bySide.map((row) => (
              <tr
                key={`side-${row.key}`}
                className={row.diff !== 0 ? "is-diff" : undefined}
              >
                <td>Mặt (side)</td>
                <td>{formatSide(row.key)}</td>
                <td className="is-num pilot-mono">{row.leftVal}</td>
                <td className="is-num pilot-mono">{row.rightVal}</td>
                <td className="is-num pilot-mono">
                  {row.diff > 0 ? `+${row.diff}` : row.diff}
                </td>
              </tr>
            ))}

            {activeComparison.byDecision.map((row) => (
              <tr
                key={`dec-${row.key}`}
                className={row.diff !== 0 ? "is-diff" : undefined}
              >
                <td>Thao tác khung</td>
                <td>{formatBoxDecision(row.key)}</td>
                <td className="is-num pilot-mono">{row.leftVal}</td>
                <td className="is-num pilot-mono">{row.rightVal}</td>
                <td className="is-num pilot-mono">
                  {row.diff > 0 ? `+${row.diff}` : row.diff}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
