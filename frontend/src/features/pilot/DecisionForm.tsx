import { findDraftBox } from "./decisions";
import {
  ClipboardCheck,
  Lock,
  Loader2,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  AlertTriangle,
} from "lucide-react";
import type { useDecisions } from "./useDecisions";

export function DecisionForm({
  model,
  isMergeMode,
  leftPickedCount,
  rightPickedCount,
  isConfirming,
  isSubmitting,
}: {
  model: ReturnType<typeof useDecisions>;
  isMergeMode: boolean;
  leftPickedCount: number;
  rightPickedCount: number;
  isConfirming: boolean;
  isSubmitting: boolean;
}) {
  const {
    decisionActionError,
    setConfirmingDecisionId,
    activeDecisionItem,
    activeDraft,
    activeDisplayPicks,
    activeMergeWarnings,
    selectDecisionChoice,
    selectMergeBase,
    resetMergePicksToBase,
    updateActiveReason,
    handleSubmitDecision,
  } = model;
  if (!activeDecisionItem) return null;
  return (
    <>
      {activeDecisionItem.decision !== null ? (
        <div
          className="pilot-decision-box is-locked"
          aria-label="Quyết định đã khóa"
        >
          <div className="pilot-decision-head">
            <h4>
              <Lock size={14} aria-hidden="true" />
              <span>Quyết định quản trị đã khóa (bất biến)</span>
            </h4>
            <span className="pilot-badge pilot-badge-ok">
              Không thể thay đổi
            </span>
          </div>
          <dl className="pilot-locked-meta">
            <dt>Phương án chọn:</dt>
            <dd>
              <strong>
                {activeDecisionItem.decision.choice === "merged"
                  ? "Ghép từng khung"
                  : activeDecisionItem.decision.choice === "left"
                    ? `Bên trái (${activeDecisionItem.a})`
                    : `Bên phải (${activeDecisionItem.b})`}
              </strong>{" "}
              <span className="pilot-mono">
                ({activeDecisionItem.decision.choice})
              </span>
            </dd>

            {activeDecisionItem.decision.choice === "merged" && (
              <>
                <dt>Bản nền (trường ngoài khung):</dt>
                <dd>
                  <strong>
                    {activeDecisionItem.decision.base === "right"
                      ? `Bên phải (${activeDecisionItem.b})`
                      : activeDecisionItem.decision.base === "left"
                        ? `Bên trái (${activeDecisionItem.a})`
                        : "—"}
                  </strong>{" "}
                  {activeDecisionItem.decision.base && (
                    <span className="pilot-mono">
                      ({activeDecisionItem.decision.base})
                    </span>
                  )}
                </dd>

                <dt>Khung đã chọn (picks):</dt>
                <dd>
                  {(activeDecisionItem.decision.picks?.length ?? 0) === 0 ? (
                    <span className="pilot-mono">0 khung (picks: [])</span>
                  ) : (
                    <div className="pilot-picks-list">
                      {(activeDecisionItem.decision.picks ?? []).map(
                        ([side, idx], pickIdx) => {
                          const pickedBox = findDraftBox(
                            activeDecisionItem,
                            side,
                            idx,
                          );
                          return (
                            <span
                              key={`${side}-${idx}-${pickIdx}`}
                              className="pilot-badge pilot-badge-ok pilot-mono"
                            >
                              {side === "left" ? "Trái" : "Phải"} #{idx}
                              {pickedBox
                                ? ` · ${
                                    pickedBox.id.trim() ||
                                    pickedBox.cls ||
                                    "khung"
                                  }${
                                    pickedBox.cls && pickedBox.id.trim()
                                      ? ` (${pickedBox.cls})`
                                      : ""
                                  }`
                                : ""}
                            </span>
                          );
                        },
                      )}
                    </div>
                  )}
                </dd>
              </>
            )}

            <dt>Lý do:</dt>
            <dd>{activeDecisionItem.decision.reason}</dd>
          </dl>
        </div>
      ) : (
        <form
          className="pilot-decision-box"
          onSubmit={(e) => void handleSubmitDecision(e)}
        >
          <div className="pilot-decision-head">
            <h4>
              <ClipboardCheck size={14} aria-hidden="true" />
              <span>Chốt quyết định cuối cùng</span>
            </h4>
            <span className="pilot-badge pilot-badge-warn">Chưa chốt</span>
          </div>

          <div
            className="pilot-choice-row"
            role="radiogroup"
            aria-label="Chọn bản ghi cuối cùng"
          >
            <button
              type="button"
              role="radio"
              aria-checked={activeDraft.choice === "left"}
              className={`pilot-choice-card${
                activeDraft.choice === "left" ? " is-selected" : ""
              }`}
              disabled={isSubmitting}
              onClick={() => selectDecisionChoice("left")}
            >
              <span className="pilot-choice-radio" aria-hidden="true" />
              <span className="pilot-choice-info">
                <strong>
                  Chọn bên trái · {activeDecisionItem.a || "Người 1"}
                </strong>
                <span className="pilot-mono">
                  {activeDecisionItem.left.boxes.length} khung
                </span>
              </span>
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={activeDraft.choice === "right"}
              className={`pilot-choice-card${
                activeDraft.choice === "right" ? " is-selected" : ""
              }`}
              disabled={isSubmitting}
              onClick={() => selectDecisionChoice("right")}
            >
              <span className="pilot-choice-radio" aria-hidden="true" />
              <span className="pilot-choice-info">
                <strong>
                  Chọn bên phải · {activeDecisionItem.b || "Người 2"}
                </strong>
                <span className="pilot-mono">
                  {activeDecisionItem.right.boxes.length} khung
                </span>
              </span>
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={activeDraft.choice === "merged"}
              className={`pilot-choice-card${
                activeDraft.choice === "merged" ? " is-selected" : ""
              }`}
              disabled={isSubmitting}
              onClick={() => selectDecisionChoice("merged")}
            >
              <span className="pilot-choice-radio" aria-hidden="true" />
              <span className="pilot-choice-info">
                <strong>Ghép từng khung</strong>
                <span className="pilot-mono">
                  {activeDraft.choice === "merged"
                    ? `${activeDisplayPicks.length} khung (Trái ${leftPickedCount} · Phải ${rightPickedCount})`
                    : "Chọn từng ô ở hai bên"}
                </span>
              </span>
            </button>
          </div>

          {isMergeMode && (
            <div className="pilot-merge-config">
              <div className="pilot-merge-config-head">
                <span className="pilot-merge-config-title">
                  Bản nền (giữ view, lý do, trạng thái, ghi chú ngoài khung)
                </span>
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

              <div
                className="pilot-choice-row is-two-col"
                role="radiogroup"
                aria-label="Chọn bản nền cho quyết định ghép"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={activeDraft.base === "left"}
                  className={`pilot-choice-card${
                    activeDraft.base === "left" ? " is-selected" : ""
                  }`}
                  disabled={isSubmitting}
                  onClick={() => selectMergeBase("left")}
                >
                  <span className="pilot-choice-radio" aria-hidden="true" />
                  <span className="pilot-choice-info">
                    <strong>
                      Bản nền trái · {activeDecisionItem.a || "Người 1"}
                    </strong>
                    <span className="pilot-mono">
                      {leftPickedCount} khung đang chọn từ trái
                    </span>
                  </span>
                </button>

                <button
                  type="button"
                  role="radio"
                  aria-checked={activeDraft.base === "right"}
                  className={`pilot-choice-card${
                    activeDraft.base === "right" ? " is-selected" : ""
                  }`}
                  disabled={isSubmitting}
                  onClick={() => selectMergeBase("right")}
                >
                  <span className="pilot-choice-radio" aria-hidden="true" />
                  <span className="pilot-choice-info">
                    <strong>
                      Bản nền phải · {activeDecisionItem.b || "Người 2"}
                    </strong>
                    <span className="pilot-mono">
                      {rightPickedCount} khung đang chọn từ phải
                    </span>
                  </span>
                </button>
              </div>

              <div className="pilot-decision-hint">
                Đánh dấu ô chọn ở bảng hai bên (bao gồm cả đề xuất bị từ chối).
                Chọn khung trùng nguồn số hoặc trùng ID sẽ tự thay thế khung cũ;
                bỏ chọn thủ công được phép và máy chủ sẽ kiểm tra liên kết match
                cùng đủ quyết định đề xuất.
              </div>

              {activeMergeWarnings.length > 0 && (
                <div className="pilot-alert pilot-alert-warn" role="status">
                  <AlertTriangle size={15} aria-hidden="true" />
                  <div className="pilot-alert-body">
                    <strong>Lưu ý kiểm tra ghép khung:</strong>{" "}
                    {activeMergeWarnings.join(" ")}
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="pilot-field">
            <label htmlFor="pilot-decision-reason">
              Lý do quyết định
              <span className="pilot-field-required" aria-hidden="true">
                *
              </span>
            </label>
            <textarea
              id="pilot-decision-reason"
              className="pilot-textarea"
              required
              placeholder="Nêu rõ lý do chọn phương án này (ví dụ: khung chính xác hơn, đủ đối tượng bị che khuất, đúng quy ước nhãn)…"
              value={activeDraft.reason}
              disabled={isSubmitting}
              onChange={(e) => updateActiveReason(e.target.value)}
            />
          </div>

          {decisionActionError && (
            <div className="pilot-alert pilot-alert-danger" role="alert">
              <AlertCircle size={15} aria-hidden="true" />
              <div className="pilot-alert-body">{decisionActionError}</div>
            </div>
          )}

          {isConfirming ? (
            <div
              className="pilot-confirm-box"
              role="region"
              aria-label="Xác nhận chốt quyết định vĩnh viễn"
            >
              <div className="pilot-confirm-head">
                <AlertTriangle size={16} aria-hidden="true" />
                <div>
                  <strong>Xác nhận chốt vĩnh viễn quyết định này?</strong> Thao
                  tác này không thể hoàn tác sau khi lưu.
                  <div style={{ marginTop: 4 }}>
                    Phương án:{" "}
                    <strong>
                      {activeDraft.choice === "merged"
                        ? `Ghép từng khung · ${activeDisplayPicks.length} khung (Trái ${leftPickedCount} · Phải ${rightPickedCount}) · Bản nền ${
                            activeDraft.base === "right"
                              ? `Bên phải (${activeDecisionItem.b || "Người 2"})`
                              : `Bên trái (${activeDecisionItem.a || "Người 1"})`
                          }`
                        : activeDraft.choice === "left"
                          ? `Bên trái (${activeDecisionItem.a || "Người 1"})`
                          : `Bên phải (${activeDecisionItem.b || "Người 2"})`}
                    </strong>
                  </div>
                </div>
              </div>
              <div className="pilot-confirm-actions">
                <button
                  type="button"
                  className="pilot-btn pilot-btn-sm"
                  disabled={isSubmitting}
                  onClick={() => setConfirmingDecisionId(null)}
                >
                  Quay lại
                </button>
                <button
                  type="submit"
                  className="pilot-btn pilot-btn-primary pilot-btn-sm"
                  disabled={isSubmitting}
                >
                  {isSubmitting ? (
                    <Loader2
                      size={14}
                      className="pilot-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <Lock size={13} aria-hidden="true" />
                  )}
                  <span>
                    {isSubmitting ? "Đang lưu…" : "Xác nhận chốt vĩnh viễn"}
                  </span>
                </button>
              </div>
            </div>
          ) : (
            <div className="pilot-decision-actions">
              <span className="pilot-decision-hint">
                <Lock size={12} aria-hidden="true" />
                Quyết định sau khi lưu sẽ bị khóa vĩnh viễn và không thể chỉnh
                sửa.
              </span>
              <button
                type="submit"
                className="pilot-btn pilot-btn-primary"
                disabled={
                  isSubmitting ||
                  (activeDraft.choice !== "left" &&
                    activeDraft.choice !== "right" &&
                    activeDraft.choice !== "merged") ||
                  !activeDraft.reason.trim()
                }
              >
                {isSubmitting ? (
                  <Loader2
                    size={14}
                    className="pilot-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <CheckCircle2 size={14} aria-hidden="true" />
                )}
                <span>{isSubmitting ? "Đang lưu…" : "Chốt quyết định"}</span>
              </button>
            </div>
          )}
        </form>
      )}
    </>
  );
}
