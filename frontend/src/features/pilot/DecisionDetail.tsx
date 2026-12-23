import { formatMode } from "./pilotData";
import type { useDecisions } from "./useDecisions";
import { DecisionSummary } from "./DecisionSummary";
import { DraftComparison } from "./DraftComparison";
import { DecisionForm } from "./DecisionForm";
import {
  Lock,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  Layers,
} from "lucide-react";
export function DecisionDetail({
  model,
}: {
  model: ReturnType<typeof useDecisions>;
}) {
  const {
    activeComparison,
    decisionActionError,
    decisionActionNotice,
    decisionSubmittingId,
    confirmingDecisionId,
    activeDecisionItem,
    activeDraft,
    activeDisplayPicks,
    resetMergePicksToBase,
  } = model;
  if (!activeDecisionItem || !activeComparison) return null;
  const isPending = activeDecisionItem.decision === null;
  const isMergeMode = isPending && activeDraft.choice === "merged";
  const isLockedMerged = activeDecisionItem.decision?.choice === "merged";
  const leftPickedCount = activeDisplayPicks.filter(
    ([s]) => s === "left",
  ).length;
  const rightPickedCount = activeDisplayPicks.filter(
    ([s]) => s === "right",
  ).length;
  const isConfirming =
    isPending && confirmingDecisionId === activeDecisionItem.id;
  const isSubmitting = decisionSubmittingId === activeDecisionItem.id;
  const draftDiffMap = {
    view:
      activeDecisionItem.left.view.trim() !==
      activeDecisionItem.right.view.trim(),
    status:
      activeDecisionItem.left.status.trim() !==
      activeDecisionItem.right.status.trim(),
    reason:
      activeDecisionItem.left.reason.trim() !==
      activeDecisionItem.right.reason.trim(),
    notes:
      activeDecisionItem.left.notes.trim() !==
      activeDecisionItem.right.notes.trim(),
  };

  return (
    <div className="pilot-decisions-detail">
      <div className="pilot-detail-head">
        <div className="pilot-detail-title-row">
          <h3 className="pilot-detail-title pilot-mono">
            {activeDecisionItem.id}
          </h3>
          <span
            className={
              "pilot-badge" +
              (activeDecisionItem.mode === "independent"
                ? " pilot-badge-accent"
                : "")
            }
          >
            {formatMode(activeDecisionItem.mode)}
          </span>
          {activeDecisionItem.batch && (
            <span className="pilot-badge pilot-mono">
              Lô {activeDecisionItem.batch}
            </span>
          )}
          {activeDecisionItem.decision ? (
            <span className="pilot-badge pilot-badge-ok">
              <Lock size={11} aria-hidden="true" />
              Đã chốt:{" "}
              {activeDecisionItem.decision.choice === "merged"
                ? `Ghép khung (${
                    activeDecisionItem.decision.picks?.length ?? 0
                  } khung · nền ${
                    activeDecisionItem.decision.base === "right"
                      ? `Bên phải`
                      : activeDecisionItem.decision.base === "left"
                        ? `Bên trái`
                        : "—"
                  })`
                : activeDecisionItem.decision.choice === "left"
                  ? `Bên trái (${activeDecisionItem.a})`
                  : `Bên phải (${activeDecisionItem.b})`}
            </span>
          ) : (
            <span className="pilot-badge pilot-badge-warn">
              Chưa quyết định
            </span>
          )}
        </div>
      </div>

      {decisionActionError && !isPending && (
        <div className="pilot-alert pilot-alert-danger" role="alert">
          <AlertCircle size={15} aria-hidden="true" />
          <div className="pilot-alert-body">{decisionActionError}</div>
        </div>
      )}

      {decisionActionNotice && (
        <div className="pilot-alert pilot-alert-ok" role="status">
          <CheckCircle2 size={15} aria-hidden="true" />
          <div className="pilot-alert-body">{decisionActionNotice}</div>
        </div>
      )}

      {/* Counts & draft metadata comparison summary */}
      <DecisionSummary model={model} />

      {isMergeMode && (
        <div className="pilot-merge-bar" role="status">
          <div className="pilot-merge-bar-info">
            <span className="pilot-badge pilot-badge-accent">
              <Layers size={11} aria-hidden="true" />
              Chế độ ghép từng khung
            </span>
            <span>
              Bản nền:{" "}
              <strong>
                {activeDraft.base === "left"
                  ? `Bên trái (${activeDecisionItem.a || "Người 1"})`
                  : `Bên phải (${activeDecisionItem.b || "Người 2"})`}
              </strong>
            </span>
            <span className="pilot-mono">
              Đã chọn {activeDisplayPicks.length} khung (Trái {leftPickedCount}{" "}
              · Phải {rightPickedCount})
            </span>
          </div>
          <button
            type="button"
            className="pilot-btn pilot-btn-sm"
            disabled={isSubmitting}
            onClick={resetMergePicksToBase}
          >
            <RefreshCw size={12} aria-hidden="true" />
            <span>Chọn lại theo bản nền</span>
          </button>
        </div>
      )}

      {/* Side-by-side Draft cards */}
      <DraftComparison
        model={model}
        isPending={isPending}
        isMergeMode={isMergeMode}
        isLockedMerged={isLockedMerged}
        leftPickedCount={leftPickedCount}
        rightPickedCount={rightPickedCount}
        isSubmitting={isSubmitting}
        draftDiffMap={draftDiffMap}
      />

      {/* Immutable decision view OR decision submission form */}
      <DecisionForm
        model={model}
        isMergeMode={isMergeMode}
        leftPickedCount={leftPickedCount}
        rightPickedCount={rightPickedCount}
        isConfirming={isConfirming}
        isSubmitting={isSubmitting}
      />
    </div>
  );
}
