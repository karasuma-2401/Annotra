import {
  useRef,
  useId,
  useState,
  useCallback,
  useEffect,
  type MouseEvent,
} from "react";

import { formatError } from "./AccountTools";

import { buildInviteLink, buildRecoveryMessage } from "../../shared/inviteLink";

import {
  KeyRound,
  AlertTriangle,
  CheckCircle2,
  X,
  Clock,
  Check,
  Copy,
  Link2,
  MessageSquare,
} from "lucide-react";

export function Recovery({
  name,
  request,
}: {
  name: string;
  request: (path: string, data?: unknown) => Promise<any>;
}) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const titleId = useId();
  const confirmCheckId = useId();

  const [open, setOpen] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [copiedTarget, setCopiedTarget] = useState<string | null>(null);
  const [copyFailed, setCopyFailed] = useState(false);

  const clearRecoveryState = useCallback(() => {
    setConfirmed(false);
    setError(null);
    setCode(null);
    setCopiedTarget(null);
    setCopyFailed(false);
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  const handleOpen = () => {
    clearRecoveryState();
    setOpen(true);
  };

  const handleClose = () => {
    if (submitting) return;
    setOpen(false);
    clearRecoveryState();
  };

  const handleDialogClose = () => {
    setOpen(false);
    clearRecoveryState();
  };

  const handleBackdropClick = (e: MouseEvent<HTMLDialogElement>) => {
    if (e.target === e.currentTarget && !submitting && code === null) {
      handleClose();
    }
  };

  const handleConfirmRecover = async () => {
    if (!confirmed || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res: unknown = await request(
        "members/" + encodeURIComponent(name) + "/recover",
        {},
      );
      const issuedCode =
        res !== null &&
        typeof res === "object" &&
        "code" in res &&
        typeof (res as { code?: unknown }).code === "string"
          ? (res as { code: string }).code
          : "";
      if (issuedCode.length === 0) {
        setError("Máy chủ không trả về mã khôi phục hợp lệ.");
        return;
      }
      setCode(issuedCode);
    } catch (err) {
      setError(formatError(err, "Không thể cấp lại mã khôi phục."));
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopy = async (
    target: "link" | "message" | "code",
    text: string,
  ) => {
    setCopyFailed(false);
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        setCopiedTarget(target);
        if (copyTimerRef.current !== null) {
          window.clearTimeout(copyTimerRef.current);
        }
        copyTimerRef.current = window.setTimeout(() => {
          setCopiedTarget(null);
          copyTimerRef.current = null;
        }, 2000);
      } else {
        setCopyFailed(true);
      }
    } catch {
      setCopyFailed(true);
    }
  };

  return (
    <span className="at-scope">
      <button
        type="button"
        className="at-trigger at-trigger-compact at-trigger-danger"
        onClick={handleOpen}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <KeyRound size={13} aria-hidden="true" />
        <span>Cấp lại mã</span>
      </button>

      <dialog
        ref={dialogRef}
        className="at-dialog"
        aria-labelledby={titleId}
        onClose={handleDialogClose}
        onCancel={(e) => {
          if (submitting) {
            e.preventDefault();
          }
        }}
        onClick={handleBackdropClick}
      >
        <div className="at-surface">
          <div className="at-header">
            <div className="at-header-title-wrap">
              {code === null ? (
                <AlertTriangle size={16} aria-hidden="true" />
              ) : (
                <CheckCircle2 size={16} aria-hidden="true" />
              )}
              <h2 id={titleId} className="at-title">
                {code === null ? "Xác nhận cấp lại mã" : "Mã khôi phục mới"}
              </h2>
            </div>
            <button
              type="button"
              className="at-icon-btn"
              onClick={handleClose}
              disabled={submitting}
              aria-label="Đóng hộp thoại"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>

          {code === null ? (
            <>
              <div className="at-body">
                <div className="at-form">
                  <div className="at-alert at-alert-danger" role="alert">
                    <AlertTriangle size={16} aria-hidden="true" />
                    <div>
                      <div>
                        Cấp lại mã khôi phục cho tài khoản{" "}
                        <strong className="at-mono">{name}</strong> sẽ làm gián
                        đoạn quyền truy cập hiện tại và vô hiệu hóa mã cũ ngay
                        lập tức.
                      </div>
                      <div style={{ marginTop: 4 }}>
                        Mã mới chỉ dùng một lần và hết hạn sau 1 giờ.
                      </div>
                    </div>
                  </div>

                  <label htmlFor={confirmCheckId} className="at-check-row">
                    <input
                      id={confirmCheckId}
                      type="checkbox"
                      className="at-checkbox"
                      checked={confirmed}
                      disabled={submitting}
                      onChange={(e) => setConfirmed(e.target.checked)}
                    />
                    <span>
                      Tôi hiểu thao tác này gây gián đoạn và xác nhận cấp lại mã
                      cho <strong className="at-mono">{name}</strong>.
                    </span>
                  </label>

                  {error ? (
                    <div className="at-alert at-alert-danger" role="alert">
                      <AlertTriangle size={15} aria-hidden="true" />
                      <span>{error}</span>
                    </div>
                  ) : null}
                </div>
              </div>

              <div className="at-footer">
                <button
                  type="button"
                  className="at-btn at-btn-secondary"
                  onClick={handleClose}
                  disabled={submitting}
                >
                  Hủy
                </button>
                <button
                  type="button"
                  className="at-btn at-btn-danger"
                  onClick={() => void handleConfirmRecover()}
                  disabled={!confirmed || submitting}
                >
                  {submitting ? "Đang cấp mã…" : "Xác nhận cấp lại mã"}
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="at-body">
                <div className="at-form">
                  <div className="at-meta-row">
                    <span className="at-badge at-badge-accent">
                      Tài khoản: <span className="at-mono">{name}</span>
                    </span>
                    <span className="at-badge at-badge-warn">
                      <Clock size={11} aria-hidden="true" />
                      Dùng 1 lần · Hết hạn sau 1 giờ
                    </span>
                  </div>

                  <div className="at-code-card">
                    <code className="at-code-value">{code}</code>
                    <button
                      type="button"
                      className="at-btn at-btn-primary"
                      onClick={() =>
                        void handleCopy("link", buildInviteLink(name, code))
                      }
                    >
                      {copiedTarget === "link" ? (
                        <>
                          <Check size={14} aria-hidden="true" />
                          <span>Đã chép link</span>
                        </>
                      ) : (
                        <>
                          <Link2 size={14} aria-hidden="true" />
                          <span>Chép link khôi phục</span>
                        </>
                      )}
                    </button>
                  </div>

                  <div className="at-meta-row">
                    <button
                      type="button"
                      className="at-btn at-btn-secondary"
                      onClick={() =>
                        void handleCopy(
                          "message",
                          buildRecoveryMessage(name, code),
                        )
                      }
                    >
                      {copiedTarget === "message" ? (
                        <>
                          <Check size={13} aria-hidden="true" />
                          <span>Đã chép tin nhắn</span>
                        </>
                      ) : (
                        <>
                          <MessageSquare size={13} aria-hidden="true" />
                          <span>Chép tin nhắn</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      className="at-btn at-btn-secondary"
                      onClick={() => void handleCopy("code", code)}
                    >
                      {copiedTarget === "code" ? (
                        <>
                          <Check size={13} aria-hidden="true" />
                          <span>Đã chép mã</span>
                        </>
                      ) : (
                        <>
                          <Copy size={13} aria-hidden="true" />
                          <span>Chép mã</span>
                        </>
                      )}
                    </button>
                  </div>

                  {copyFailed ? (
                    <span className="at-hint">
                      Không thể tự động sao chép. Vui lòng chọn và sao chép mã
                      thủ công.
                    </span>
                  ) : null}

                  <div className="at-alert at-alert-warn">
                    <AlertTriangle size={15} aria-hidden="true" />
                    <span>
                      Mã này chỉ hiển thị duy nhất lần này và không được lưu
                      lại. Hãy chuyển cho người dùng trước khi đóng hộp thoại.
                    </span>
                  </div>
                </div>
              </div>

              <div className="at-footer">
                <button
                  type="button"
                  className="at-btn at-btn-primary"
                  onClick={handleClose}
                >
                  Đóng
                </button>
              </div>
            </>
          )}
        </div>
      </dialog>
    </span>
  );
}
