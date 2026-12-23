import React, { useState, useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import {
  History,
  X,
  RefreshCw,
  AlertCircle,
  Loader2,
  Bell,
  Info,
  Clock,
  Check,
  Send,
} from "lucide-react";

export type WorkflowEvent = {
  at: number;
  actor: string;
  action: string;
  reason: string;
  rev: number;
  step: number;
};

export type WorkflowState = {
  token: string;
  actions: string[];
  history: WorkflowEvent[];
  notice: string;
};

type ActionTone = "primary" | "warn" | "danger" | "neutral";

type ActionMeta = {
  label: string;
  description: string;
  tone: ActionTone;
  reasonRequired: boolean;
  destructiveStep2: boolean;
  confirmWarning?: string;
  confirmCheckLabel?: string;
  submitLabel: string;
};

export const WORKFLOW_ACTIONS: Record<string, ActionMeta> = {
  recall: {
    label: "Thu hồi",
    description:
      "Thu hồi lượt vừa nộp để tiếp tục chỉnh sửa. Lý do là tùy chọn.",
    tone: "neutral",
    reasonRequired: false,
    destructiveStep2: false,
    submitLabel: "Xác nhận thu hồi",
  },
  return: {
    label: "Trả về sửa",
    description:
      "Trả mẫu về bước 1 để người gán chỉnh sửa lại trước khi duyệt tiếp.",
    tone: "danger",
    reasonRequired: true,
    destructiveStep2: true,
    confirmWarning:
      "Thao tác này sẽ hủy hiệu lực kết quả bước 2 hiện tại để trả mẫu về bước 1 chỉnh sửa.",
    confirmCheckLabel:
      "Tôi hiểu bước 2 hiện tại sẽ bị hủy hiệu lực và xác nhận trả về sửa.",
    submitLabel: "Xác nhận trả về sửa",
  },
  request: {
    label: "Yêu cầu mở khóa",
    description:
      "Gửi yêu cầu mở khóa tới quản trị viên kèm lý do cần chỉnh sửa mẫu này.",
    tone: "primary",
    reasonRequired: true,
    destructiveStep2: false,
    submitLabel: "Gửi yêu cầu mở khóa",
  },
  reopen1: {
    label: "Mở lại bước 1",
    description:
      "Quản trị viên mở lại bước 1 để người gán chỉnh sửa trực tiếp.",
    tone: "danger",
    reasonRequired: true,
    destructiveStep2: true,
    confirmWarning:
      "Mở lại bước 1 sẽ hủy hiệu lực kết quả bước 2 hiện tại để gán lại từ bước 1.",
    confirmCheckLabel:
      "Tôi hiểu bước 2 hiện tại sẽ bị hủy hiệu lực và xác nhận mở lại bước 1.",
    submitLabel: "Xác nhận mở lại bước 1",
  },
  reopen2: {
    label: "Mở lại bước 2",
    description:
      "Quản trị viên mở lại bước 2 để người duyệt chỉnh sửa lại kết quả.",
    tone: "warn",
    reasonRequired: true,
    destructiveStep2: false,
    submitLabel: "Xác nhận mở lại bước 2",
  },
  fork1: {
    label: "Tạo phiên bản mới từ bước 1",
    description:
      "Tạo phiên bản mới từ bước 1 cho quyết định đã chốt. Phiên bản cũ đã chốt vẫn được lưu giữ nguyên vẹn.",
    tone: "danger",
    reasonRequired: true,
    destructiveStep2: true,
    confirmWarning:
      "Phiên bản cũ đã chốt được bảo toàn, nhưng bước 2 ở phiên bản mới sẽ bị hủy hiệu lực để làm lại từ bước 1.",
    confirmCheckLabel:
      "Tôi hiểu bước 2 ở phiên bản mới sẽ bị hủy hiệu lực (bản cũ vẫn được giữ) và xác nhận tiếp tục.",
    submitLabel: "Xác nhận tạo phiên bản từ bước 1",
  },
  fork2: {
    label: "Tạo phiên bản mới từ bước 2",
    description:
      "Tạo phiên bản mới từ bước 2 cho quyết định đã chốt để duyệt lại. Phiên bản cũ đã chốt vẫn được lưu giữ nguyên vẹn.",
    tone: "primary",
    reasonRequired: true,
    destructiveStep2: false,
    submitLabel: "Tạo phiên bản từ bước 2",
  },
  deny: {
    label: "Từ chối yêu cầu",
    description:
      "Từ chối yêu cầu mở khóa hiện tại và giữ nguyên trạng thái mẫu.",
    tone: "danger",
    reasonRequired: true,
    destructiveStep2: false,
    submitLabel: "Xác nhận từ chối yêu cầu",
  },
};

const HISTORY_LABELS: Record<string, string> = {
  ...Object.fromEntries(
    Object.entries(WORKFLOW_ACTIONS).map(([k, v]) => [k, v.label]),
  ),
  draft: "Nháp",
  resolve: "Chốt quyết định",
  submit: "Nộp bài",
  submit1: "Nộp bước 1",
  submit2: "Nộp bước 2",
  seal: "Chốt phiên bản",
  transfer: "Chuyển giao",
  assign: "Phân công",
  start: "Bắt đầu",
  create: "Khởi tạo",
};

function historyTone(action: string): ActionTone {
  if (action in WORKFLOW_ACTIONS) return WORKFLOW_ACTIONS[action].tone;
  if (
    action === "seal" ||
    action === "resolve" ||
    action.startsWith("submit")
  ) {
    return "primary";
  }
  return "neutral";
}

function formatUnixTime(at: number, withSeconds = false): string {
  if (!Number.isFinite(at) || at <= 0) return "—";
  const date = new Date(at * 1000);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    ...(withSeconds ? { second: "2-digit" } : {}),
    hour12: false,
  }).format(date);
}

function formatStep(step: number): string {
  if (!Number.isFinite(step) || step <= 0) return "";
  return `Bước ${step}`;
}

export type WorkflowDialogProps = {
  taskKey: string;
  request: (path: string, data?: unknown) => Promise<any>;
  onClose: () => void;
  onSuccess: (action: string, label: string) => Promise<void>;
  unsavedWarning?: string;
  onFlushUnsaved?: () => Promise<boolean>;
  onBeforeAction?: () => Promise<string | null>;
};

export function WorkflowDialog({
  taskKey,
  request,
  onClose,
  onSuccess,
  unsavedWarning,
  onFlushUnsaved,
  onBeforeAction,
}: WorkflowDialogProps) {
  const [state, setState] = useState<WorkflowState | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [selected, setSelected] = useState("");
  const [reason, setReason] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [flushing, setFlushing] = useState(false);
  const [submitError, setSubmitError] = useState("");

  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const liveRef = useRef(true);
  const programmaticCloseRef = useRef(false);
  const titleId = useId();
  const reasonId = useId();
  const confirmId = useId();

  const endpoint = "workflow/" + encodeURIComponent(taskKey);

  async function loadState(silent = false) {
    if (!silent) {
      setLoading(true);
      setLoadError("");
    }
    try {
      const raw = await request(endpoint);
      if (!liveRef.current) return;
      const next: WorkflowState = {
        token: typeof raw?.token === "string" ? raw.token : "",
        actions: Array.isArray(raw?.actions)
          ? raw.actions.filter(
              (item: unknown): item is string => typeof item === "string",
            )
          : [],
        history: Array.isArray(raw?.history) ? raw.history : [],
        notice: typeof raw?.notice === "string" ? raw.notice : "",
      };
      setState(next);
      const validActions = next.actions.filter((a) => a in WORKFLOW_ACTIONS);
      setSelected((prev) => {
        if (prev && validActions.includes(prev)) return prev;
        return validActions.length === 1 ? validActions[0] : "";
      });
      if (!silent) setLoadError("");
    } catch (e) {
      if (!liveRef.current) return;
      if (!silent) {
        setLoadError(
          e instanceof Error && e.message
            ? e.message
            : "Không thể tải thông tin phiên bản.",
        );
      }
    } finally {
      if (liveRef.current && !silent) setLoading(false);
    }
  }

  useEffect(() => {
    liveRef.current = true;
    void loadState(false);
    return () => {
      liveRef.current = false;
    };
  }, [taskKey]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    programmaticCloseRef.current = false;
    if (!dialog.open) {
      if (typeof dialog.showModal === "function") {
        dialog.showModal();
      } else {
        dialog.setAttribute("open", "");
      }
    }
    return () => {
      programmaticCloseRef.current = true;
      if (dialog.open) dialog.close();
    };
  }, []);

  function pickAction(action: string) {
    if (submitting) return;
    if (selected === action) return;
    setSelected(action);
    setConfirmed(false);
    setSubmitError("");
  }

  const authorizedActions = state
    ? state.actions.filter((a) => a in WORKFLOW_ACTIONS)
    : [];
  const activeMeta =
    selected && authorizedActions.includes(selected)
      ? WORKFLOW_ACTIONS[selected]
      : null;
  const trimmedReason = reason.trim();
  const reasonMissing = !!activeMeta?.reasonRequired && !trimmedReason;
  const confirmMissing = !!activeMeta?.destructiveStep2 && !confirmed;
  const blockedByUnsaved = !!unsavedWarning;
  const canSubmit =
    !loading &&
    !submitting &&
    !flushing &&
    !blockedByUnsaved &&
    !!state &&
    !!activeMeta &&
    !reasonMissing &&
    !confirmMissing;

  async function handleFlushUnsaved() {
    if (!onFlushUnsaved || flushing || submitting) return;
    setFlushing(true);
    setSubmitError("");
    try {
      const ok = await onFlushUnsaved();
      if (!ok && liveRef.current) {
        setSubmitError(
          "Chưa lưu được bản nháp hiện tại. Hãy kiểm tra trạng thái lưu ở trình gán nhãn.",
        );
      }
    } finally {
      if (liveRef.current) setFlushing(false);
    }
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!state || !activeMeta || submitting || flushing) return;
    if (blockedByUnsaved) {
      setSubmitError(unsavedWarning);
      return;
    }
    if (activeMeta.reasonRequired && !trimmedReason) {
      setSubmitError("Vui lòng nhập lý do trước khi thực hiện.");
      return;
    }
    if (activeMeta.destructiveStep2 && !confirmed) {
      setSubmitError(
        "Vui lòng xác nhận việc hủy hiệu lực bước 2 trước khi tiếp tục.",
      );
      return;
    }

    setSubmitting(true);
    setSubmitError("");
    try {
      if (onBeforeAction) {
        const guardError = await onBeforeAction();
        if (guardError) {
          if (liveRef.current) setSubmitError(guardError);
          return;
        }
      }
      await request(endpoint, {
        action: selected,
        reason: trimmedReason,
        token: state.token,
      });
      await onSuccess(selected, activeMeta.label);
    } catch (err) {
      if (!liveRef.current) return;
      setSubmitError(
        err instanceof Error && err.message
          ? err.message
          : "Thao tác phiên bản chưa thành công.",
      );
      // Silently refresh workflow token & actions in case state changed on server
      void loadState(true);
    } finally {
      if (liveRef.current) setSubmitting(false);
    }
  }

  if (typeof document === "undefined") return null;

  const dialogNotice = state?.notice.trim() || "";

  return createPortal(
    <dialog
      ref={dialogRef}
      className="wf-dialog"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        if (!submitting && !flushing) onClose();
      }}
      onClose={() => {
        if (programmaticCloseRef.current) return;
        if (!submitting && !flushing) onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting && !flushing) {
          onClose();
        }
      }}
    >
      <div className="wf-surface">
        <div className="wf-head">
          <div className="wf-head-title">
            <History size={15} aria-hidden="true" />
            <h2 id={titleId}>Phiên bản</h2>
            <span className="wf-task-id" title={taskKey}>
              {taskKey}
            </span>
          </div>
          <div className="wf-head-actions">
            <button
              type="button"
              className="wf-icon-btn"
              aria-label="Làm mới thông tin phiên bản"
              title="Làm mới"
              disabled={loading || submitting}
              onClick={() => void loadState(false)}
            >
              <RefreshCw
                size={14}
                className={loading ? "rp-spin" : undefined}
                aria-hidden="true"
              />
            </button>
            <button
              type="button"
              className="wf-icon-btn"
              aria-label="Đóng hộp thoại phiên bản"
              title="Đóng (Esc)"
              disabled={submitting || flushing}
              onClick={onClose}
            >
              <X size={15} aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="wf-body">
          {unsavedWarning && (
            <div className="wf-banner is-warn" role="alert">
              <AlertCircle size={15} aria-hidden="true" />
              <div className="wf-banner-copy">
                <strong>Chỉnh sửa chưa được lưu</strong>
                <span>{unsavedWarning}</span>
              </div>
              {onFlushUnsaved && (
                <button
                  type="button"
                  className="wf-inline-btn"
                  disabled={flushing || submitting}
                  onClick={() => void handleFlushUnsaved()}
                >
                  {flushing ? (
                    <Loader2
                      size={12}
                      className="rp-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <Check size={12} aria-hidden="true" />
                  )}
                  <span>{flushing ? "Đang lưu…" : "Lưu nháp ngay"}</span>
                </button>
              )}
            </div>
          )}

          {loading && !state ? (
            <div className="wf-loading" role="status">
              <Loader2 size={16} className="rp-spin" aria-hidden="true" />
              <span>Đang tải trạng thái phiên bản…</span>
            </div>
          ) : loadError && !state ? (
            <div className="wf-banner is-error" role="alert">
              <AlertCircle size={15} aria-hidden="true" />
              <div className="wf-banner-copy">
                <strong>Không tải được dữ liệu</strong>
                <span>{loadError}</span>
              </div>
              <button
                type="button"
                className="wf-inline-btn"
                onClick={() => void loadState(false)}
              >
                <RefreshCw size={12} aria-hidden="true" />
                <span>Thử lại</span>
              </button>
            </div>
          ) : state ? (
            <>
              {dialogNotice && (
                <div className="wf-banner is-notice" role="status">
                  <Bell size={15} aria-hidden="true" />
                  <div className="wf-banner-copy">
                    <strong>Thông báo</strong>
                    <span>{dialogNotice}</span>
                  </div>
                </div>
              )}

              <section className="wf-section">
                <div className="wf-section-head">
                  <h3>Thao tác phiên bản</h3>
                  {authorizedActions.length > 0 && (
                    <span className="wf-count">
                      {authorizedActions.length} khả dụng
                    </span>
                  )}
                </div>

                {authorizedActions.length === 0 ? (
                  <p className="wf-empty-note">
                    Hiện không có thao tác phiên bản khả dụng cho tài khoản của
                    bạn ở trạng thái này.
                  </p>
                ) : (
                  <>
                    <div
                      className="wf-action-grid"
                      role="group"
                      aria-label="Chọn thao tác phiên bản"
                    >
                      {authorizedActions.map((action) => {
                        const meta = WORKFLOW_ACTIONS[action];
                        const isActive = selected === action;
                        return (
                          <button
                            key={action}
                            type="button"
                            disabled={submitting}
                            aria-pressed={isActive}
                            className={
                              "wf-action-btn tone-" +
                              meta.tone +
                              (isActive ? " is-selected" : "")
                            }
                            onClick={() => pickAction(action)}
                          >
                            <span>{meta.label}</span>
                            {meta.destructiveStep2 && (
                              <span
                                className="wf-action-tag"
                                title="Hủy hiệu lực bước 2"
                              >
                                Hủy B2
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>

                    {activeMeta && (
                      <form
                        className="wf-form"
                        onSubmit={(e) => void handleSubmit(e)}
                        noValidate
                      >
                        <div className="wf-form-desc">
                          <Info size={14} aria-hidden="true" />
                          <span>{activeMeta.description}</span>
                        </div>

                        <div className="wf-field">
                          <div className="wf-field-head">
                            <label htmlFor={reasonId}>Lý do</label>
                            <span
                              className={
                                "wf-req-tag" +
                                (activeMeta.reasonRequired
                                  ? " is-required"
                                  : "")
                              }
                            >
                              {activeMeta.reasonRequired
                                ? "Bắt buộc"
                                : "Tùy chọn"}
                            </span>
                          </div>
                          <textarea
                            id={reasonId}
                            rows={2}
                            maxLength={500}
                            disabled={submitting || blockedByUnsaved}
                            required={activeMeta.reasonRequired}
                            placeholder={
                              activeMeta.reasonRequired
                                ? "Nhập lý do cụ thể để lưu vào lịch sử phiên bản…"
                                : "Ghi chú thêm (không bắt buộc)…"
                            }
                            value={reason}
                            onChange={(e) => {
                              setReason(e.target.value);
                              if (submitError) setSubmitError("");
                            }}
                          />
                        </div>

                        {activeMeta.destructiveStep2 && (
                          <div className="wf-confirm-box" role="region">
                            <div className="wf-confirm-warn">
                              <AlertCircle size={14} aria-hidden="true" />
                              <span>{activeMeta.confirmWarning}</span>
                            </div>
                            <label
                              className="wf-confirm-check"
                              htmlFor={confirmId}
                            >
                              <input
                                id={confirmId}
                                type="checkbox"
                                checked={confirmed}
                                disabled={submitting || blockedByUnsaved}
                                onChange={(e) => {
                                  setConfirmed(e.target.checked);
                                  if (submitError) setSubmitError("");
                                }}
                              />
                              <span>{activeMeta.confirmCheckLabel}</span>
                            </label>
                          </div>
                        )}

                        {submitError && (
                          <div className="wf-banner is-error" role="alert">
                            <AlertCircle size={14} aria-hidden="true" />
                            <span>{submitError}</span>
                          </div>
                        )}

                        <div className="wf-form-actions">
                          {authorizedActions.length > 1 && (
                            <button
                              type="button"
                              className="wf-btn-secondary"
                              disabled={submitting}
                              onClick={() => {
                                setSelected("");
                                setConfirmed(false);
                                setSubmitError("");
                              }}
                            >
                              Bỏ chọn
                            </button>
                          )}
                          <button
                            type="submit"
                            disabled={!canSubmit}
                            className={
                              "wf-btn-submit tone-" + activeMeta.tone
                            }
                          >
                            {submitting ? (
                              <Loader2
                                size={14}
                                className="rp-spin"
                                aria-hidden="true"
                              />
                            ) : (
                              <Send size={13} aria-hidden="true" />
                            )}
                            <span>
                              {submitting
                                ? "Đang xử lý…"
                                : activeMeta.submitLabel}
                            </span>
                          </button>
                        </div>
                      </form>
                    )}
                  </>
                )}
              </section>

              <section className="wf-section">
                <div className="wf-section-head">
                  <h3>Lịch sử phiên bản</h3>
                  <span className="wf-count">{state.history.length} mục</span>
                </div>

                {state.history.length === 0 ? (
                  <p className="wf-empty-note">Chưa có lịch sử phiên bản.</p>
                ) : (
                  <ol className="wf-history">
                    {state.history.map((ev, index) => {
                      const actionLabel =
                        HISTORY_LABELS[ev.action] || ev.action || "Cập nhật";
                      const stepLabel = formatStep(ev.step);
                      const hasRev =
                        typeof ev.rev === "number" && Number.isFinite(ev.rev);
                      return (
                        <li
                          key={`${ev.at}-${ev.actor}-${ev.action}-${index}`}
                          className="wf-event"
                        >
                          <div className="wf-event-top">
                            <span
                              className={
                                "wf-event-badge tone-" + historyTone(ev.action)
                              }
                            >
                              {actionLabel}
                            </span>
                            {hasRev && (
                              <span className="wf-event-meta mono">
                                v{ev.rev}
                              </span>
                            )}
                            {stepLabel && (
                              <span className="wf-event-meta">{stepLabel}</span>
                            )}
                            <span
                              className="wf-event-time"
                              title={formatUnixTime(ev.at, true)}
                            >
                              <Clock size={11} aria-hidden="true" />
                              {formatUnixTime(ev.at, false)}
                            </span>
                          </div>
                          <div className="wf-event-actor">
                            <strong>{ev.actor || "Hệ thống"}</strong>
                            {ev.reason?.trim() ? (
                              <span className="wf-event-reason">
                                {ev.reason.trim()}
                              </span>
                            ) : null}
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </section>
            </>
          ) : null}
        </div>

        <div className="wf-footer">
          <button
            type="button"
            className="wf-btn-secondary"
            disabled={submitting || flushing}
            onClick={onClose}
          >
            Đóng
          </button>
        </div>
      </div>
    </dialog>,
    document.body,
  );
}
