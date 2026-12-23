import {
  countByField,
  formatStatus,
  formatSide,
  formatBoxDecision,
  isRejectedDecision,
  boxDecisionBadgeClass,
  formatCoords,
  formatOcc,
  formatValid,
} from "./pilotData";
import { newLabel } from "./annotationDiff";
import { isBoxPicked } from "./decisions";
import { Check } from "lucide-react";
import type { useDecisions } from "./useDecisions";

export function DraftComparison({
  model,
  isPending,
  isMergeMode,
  isLockedMerged,
  leftPickedCount,
  rightPickedCount,
  isSubmitting,
  draftDiffMap,
}: {
  model: ReturnType<typeof useDecisions>;
  isPending: boolean;
  isMergeMode: boolean;
  isLockedMerged: boolean;
  leftPickedCount: number;
  rightPickedCount: number;
  isSubmitting: boolean;
  draftDiffMap: Record<"status" | "reason" | "notes" | "view", boolean>;
}) {
  const {
    activeDecisionItem,
    activeDraft,
    activeDisplayPicks,
    handleToggleBoxPick,
  } = model;
  if (!activeDecisionItem) return null;
  return (
    <div className="pilot-compare-grid">
      {(
        [
          {
            key: "left" as const,
            title: "Bên trái",
            actor: activeDecisionItem.a,
            draft: activeDecisionItem.left,
            pickedCount: leftPickedCount,
          },
          {
            key: "right" as const,
            title: "Bên phải",
            actor: activeDecisionItem.b,
            draft: activeDecisionItem.right,
            pickedCount: rightPickedCount,
          },
        ] as const
      ).map((side) => {
        const isChosen = activeDecisionItem.decision?.choice === side.key;
        const isBaseSide =
          (isLockedMerged && activeDecisionItem.decision?.base === side.key) ||
          (isMergeMode && activeDraft.base === side.key);
        const classCounts = countByField(side.draft.boxes, (b) => b.cls);
        const showSelectionCol = isPending || isLockedMerged;
        return (
          <section
            key={side.key}
            className={`pilot-side-card${isChosen ? " is-chosen" : ""}`}
            aria-label={`${side.title} - ${side.actor}`}
          >
            <div className="pilot-side-head">
              <span className="pilot-side-label">
                <span>
                  {side.title} · {side.actor || "—"}
                </span>
                {isChosen && (
                  <span className="pilot-badge pilot-badge-ok">
                    <Check size={10} aria-hidden="true" />
                    Được chọn
                  </span>
                )}
                {isBaseSide && (
                  <span className="pilot-badge pilot-badge-info">Bản nền</span>
                )}
              </span>
              <div className="pilot-mini-counts">
                {(isMergeMode || isLockedMerged) && (
                  <span className="pilot-badge pilot-badge-accent pilot-mono">
                    Chọn {side.pickedCount}/{side.draft.boxes.length}
                  </span>
                )}
                <span className="pilot-badge pilot-mono">
                  {side.draft.boxes.length} khung
                </span>
                {side.draft.status && (
                  <span className="pilot-badge pilot-badge-info">
                    {formatStatus(side.draft.status)}
                  </span>
                )}
              </div>
            </div>

            <div className="pilot-side-body">
              <div className="pilot-draft-meta">
                <div
                  className={`pilot-draft-meta-item${
                    draftDiffMap.view ? " is-diff" : ""
                  }`}
                >
                  <span className="pilot-draft-meta-label">
                    Chế độ xem (view)
                  </span>
                  <span className="pilot-draft-meta-val pilot-mono">
                    {side.draft.view.trim() || "—"}
                  </span>
                </div>
                <div
                  className={`pilot-draft-meta-item${
                    draftDiffMap.status ? " is-diff" : ""
                  }`}
                >
                  <span className="pilot-draft-meta-label">
                    Trạng thái (status)
                  </span>
                  <span className="pilot-draft-meta-val">
                    {side.draft.status.trim()
                      ? formatStatus(side.draft.status)
                      : "—"}
                  </span>
                </div>
                <div
                  className={`pilot-draft-meta-item is-full${
                    draftDiffMap.reason ? " is-diff" : ""
                  }`}
                >
                  <span className="pilot-draft-meta-label">
                    Lý do bản nháp (reason)
                  </span>
                  <span className="pilot-draft-meta-val">
                    {side.draft.reason.trim() || "—"}
                  </span>
                </div>
              </div>

              {Object.keys(classCounts).length > 0 && (
                <div className="pilot-mini-counts">
                  {Object.entries(classCounts).map(([cls, cnt]) => (
                    <span key={cls} className="pilot-badge pilot-mono">
                      {cls}: {cnt}
                    </span>
                  ))}
                </div>
              )}

              {side.draft.boxes.length === 0 ? (
                <div className="pilot-notes-block pilot-notes-empty">
                  Không có khung đối tượng nào.
                </div>
              ) : (
                <div className="pilot-table-wrap" style={{ maxHeight: 300 }}>
                  <table className="pilot-table pilot-box-table">
                    <thead>
                      <tr>
                        {showSelectionCol && (
                          <th className="pilot-box-check-col">Chọn</th>
                        )}
                        <th>#</th>
                        <th>Khung &amp; Định danh</th>
                        <th>Tọa độ &amp; Thuộc tính</th>
                      </tr>
                    </thead>
                    <tbody>
                      {side.draft.boxes.map((box) => {
                        const picked = isBoxPicked(
                          activeDisplayPicks,
                          side.key,
                          box.originalIndex,
                        );
                        const rejected = isRejectedDecision(box.decision);
                        const rowClass = [
                          picked
                            ? isLockedMerged
                              ? "is-picked-locked"
                              : "is-picked"
                            : "",
                          rejected ? "is-rejected" : "",
                        ]
                          .filter(Boolean)
                          .join(" ");
                        const occHighlighted =
                          box.occ === true ||
                          (typeof box.occ === "number" && box.occ > 0) ||
                          (typeof box.occ === "string" &&
                            !["false", "no", "none", "0"].includes(
                              box.occ.trim().toLowerCase(),
                            ));
                        const validState =
                          box.valid === false ||
                          (typeof box.valid === "string" &&
                            ["false", "invalid", "no"].includes(
                              box.valid.trim().toLowerCase(),
                            ))
                            ? "is-danger"
                            : box.valid === true ||
                                (typeof box.valid === "string" &&
                                  ["true", "valid", "yes"].includes(
                                    box.valid.trim().toLowerCase(),
                                  ))
                              ? "is-ok"
                              : "";
                        return (
                          <tr
                            key={`${side.key}-${box.originalIndex}`}
                            className={rowClass || undefined}
                          >
                            {showSelectionCol && (
                              <td className="pilot-box-check-col">
                                {isPending ? (
                                  <input
                                    type="checkbox"
                                    className="pilot-box-check"
                                    checked={picked}
                                    disabled={isSubmitting}
                                    aria-label={`Chọn khung #${box.originalIndex} ${side.title} (${box.id || box.cls || "khung"})`}
                                    onChange={() =>
                                      handleToggleBoxPick(
                                        side.key,
                                        box.originalIndex,
                                      )
                                    }
                                  />
                                ) : picked ? (
                                  <span
                                    className="pilot-badge pilot-badge-ok"
                                    title="Khung được chọn trong bản ghép"
                                    aria-label="Đã chọn"
                                  >
                                    <Check size={10} aria-hidden="true" />
                                  </span>
                                ) : (
                                  <span
                                    style={{
                                      color: "var(--pl-text-muted)",
                                    }}
                                  >
                                    —
                                  </span>
                                )}
                              </td>
                            )}
                            <td className="pilot-mono">#{box.originalIndex}</td>
                            <td>
                              <div className="pilot-box-main">
                                <div className="pilot-box-top">
                                  <strong className="pilot-mono">
                                    {box.cls || "—"}
                                  </strong>
                                  <span className="pilot-badge">
                                    {formatSide(box.side)}
                                  </span>
                                  <span
                                    className={boxDecisionBadgeClass(
                                      box.decision,
                                    )}
                                  >
                                    {formatBoxDecision(box.decision)}
                                  </span>
                                </div>
                                <div className="pilot-box-sub pilot-mono">
                                  <span>ID: {box.id.trim() || "—"}</span>
                                  <span>
                                    {box.source !== null
                                      ? `Nguồn #${box.source}`
                                      : "Nguồn: null"}
                                  </span>
                                </div>
                              </div>
                            </td>
                            <td>
                              <div className="pilot-box-main">
                                <div className="pilot-box-xy pilot-mono">
                                  {formatCoords(box.xy)}
                                </div>
                                <div className="pilot-box-meta-row">
                                  <span
                                    className={`pilot-box-kv${
                                      box.new === "true" ? " is-accent" : ""
                                    }`}
                                  >
                                    Mới: <strong>{newLabel(box.new)}</strong>
                                  </span>
                                  <span
                                    className={`pilot-box-kv${
                                      occHighlighted ? " is-warn" : ""
                                    }`}
                                  >
                                    Che khuất:{" "}
                                    <strong>{formatOcc(box.occ)}</strong>
                                  </span>
                                  <span
                                    className={`pilot-box-kv${
                                      validState ? ` ${validState}` : ""
                                    }`}
                                  >
                                    Hợp lệ:{" "}
                                    <strong>{formatValid(box.valid)}</strong>
                                  </span>
                                  <span
                                    className={`pilot-box-kv pilot-mono${
                                      box.match.trim() ? " is-info" : ""
                                    }`}
                                  >
                                    Khớp:{" "}
                                    <strong>{box.match.trim() || "—"}</strong>
                                  </span>
                                </div>
                                <div className="pilot-box-note">
                                  Ghi chú: {box.notes.trim() || "—"}
                                </div>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              <div>
                <div
                  style={{
                    fontSize: 11.5,
                    fontWeight: 600,
                    color: "var(--pl-text-muted)",
                    marginBottom: 4,
                  }}
                >
                  Ghi chú bản nháp (notes)
                </div>
                <p
                  className={
                    "pilot-notes-block" +
                    (!side.draft.notes.trim() ? " pilot-notes-empty" : "") +
                    (draftDiffMap.notes ? " is-diff" : "")
                  }
                >
                  {side.draft.notes.trim() || "Không có ghi chú."}
                </p>
              </div>
            </div>
          </section>
        );
      })}
    </div>
  );
}
