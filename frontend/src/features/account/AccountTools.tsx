import {
  useRef,
  useId,
  useState,
  useCallback,
  useEffect,
  type MouseEvent,
  type KeyboardEvent,
  useMemo,
  type FormEvent,
} from "react";

import {
  User,
  X,
  History,
  Lock,
  RefreshCw,
  AlertTriangle,
  FileText,
  EyeOff,
  Eye,
  CheckCircle2,
} from "lucide-react";

import { useLocale } from "../../shared/i18n";

type RequestFn = (path: string, data?: unknown) => Promise<any>;

export interface AccountToolsProps {
  request: RequestFn;
  task?: string;
  flush?: () => Promise<boolean>;
}

export interface RecoveryProps {
  name: string;
  request: RequestFn;
}

interface SnapshotBox {
  side?: unknown;
  cls?: unknown;
  xy?: unknown;
  decision?: unknown;
}

interface SnapshotData {
  boxes?: SnapshotBox[];
  notes?: unknown;
}

interface HistoryEntry {
  rev: number | string;
  at: number;
  final?: boolean;
  boxes?: number | SnapshotBox[];
  notes?: unknown;
  data?: SnapshotData | null;
}

type AccountTab = "history" | "password";

const MIN_PASSWORD_LEN = 12;

const MAX_PASSWORD_LEN = 128;

export function formatError(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message.trim().length > 0) {
    return err.message.trim();
  }
  if (typeof err === "string" && err.trim().length > 0) {
    return err.trim();
  }
  if (
    err !== null &&
    typeof err === "object" &&
    "message" in err &&
    typeof (err as { message?: unknown }).message === "string"
  ) {
    const msg = (err as { message: string }).message.trim();
    if (msg.length > 0) return msg;
  }
  return fallback;
}

function formatUnixSeconds(at: number): string {
  if (typeof at !== "number" || !Number.isFinite(at) || at <= 0) {
    return "—";
  }
  try {
    return new Intl.DateTimeFormat("vi-VN", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    }).format(new Date(at * 1000));
  } catch {
    return new Date(at * 1000).toISOString();
  }
}

function formatCellValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "boolean") return value ? "Có" : "Không";
  if (typeof value === "number") {
    return Number.isInteger(value)
      ? String(value)
      : String(Number(value.toFixed(3)));
  }
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function formatCoords(xy: unknown): string {
  if (xy === null || xy === undefined) return "—";
  if (Array.isArray(xy)) {
    if (xy.length === 0) return "—";
    return xy
      .map((v) =>
        typeof v === "number" && Number.isFinite(v)
          ? Number.isInteger(v)
            ? String(v)
            : String(Number(v.toFixed(2)))
          : formatCellValue(v),
      )
      .join(", ");
  }
  return formatCellValue(xy);
}

function extractBoxes(entry: HistoryEntry): SnapshotBox[] {
  if (Array.isArray(entry.data?.boxes)) {
    return entry.data.boxes;
  }
  if (Array.isArray(entry.boxes)) {
    return entry.boxes;
  }
  return [];
}

function extractBoxCount(entry: HistoryEntry): number {
  if (typeof entry.boxes === "number" && Number.isFinite(entry.boxes)) {
    return entry.boxes;
  }
  return extractBoxes(entry).length;
}

function extractNotesText(entry: HistoryEntry): string {
  if (typeof entry.data?.notes === "string" && entry.data.notes.length > 0) {
    return entry.data.notes;
  }
  if (typeof entry.notes === "string") {
    return entry.notes;
  }
  if (typeof entry.data?.notes === "string") {
    return entry.data.notes;
  }
  if (
    entry.notes !== null &&
    entry.notes !== undefined &&
    typeof entry.notes !== "boolean" &&
    typeof entry.notes !== "number"
  ) {
    return String(entry.notes);
  }
  if (entry.data?.notes !== null && entry.data?.notes !== undefined) {
    return String(entry.data.notes);
  }
  return "";
}

function hasNotesIndicator(entry: HistoryEntry): boolean {
  if (extractNotesText(entry).trim().length > 0) return true;
  if (typeof entry.notes === "boolean") return entry.notes;
  if (typeof entry.notes === "number") return entry.notes > 0;
  return false;
}

function normalizeHistory(raw: unknown): HistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((item): item is HistoryEntry => {
    return item !== null && typeof item === "object" && "rev" in item;
  });
}

export function AccountTools({
  request,
  task,
  flush,
}: {
  request: (path: string, data?: unknown) => Promise<any>;
  task?: string;
  flush?: () => Promise<boolean>;
}) {
  const { lang } = useLocale();
  const hasTask = typeof task === "string" && task.trim().length > 0;
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const historyTabRef = useRef<HTMLButtonElement | null>(null);
  const passwordTabRef = useRef<HTMLButtonElement | null>(null);
  const requestRef = useRef(request);
  requestRef.current = request;

  const titleId = useId();
  const historyTabId = useId();
  const passwordTabId = useId();
  const historyPanelId = useId();
  const passwordPanelId = useId();
  const currentPwId = useId();
  const newPwId = useId();
  const confirmPwId = useId();

  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<AccountTab>(hasTask ? "history" : "password");

  const [historyItems, setHistoryItems] = useState<HistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [selectedRev, setSelectedRev] = useState<number | string | null>(null);
  const historyReqSeqRef = useRef(0);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [pwSubmitting, setPwSubmitting] = useState(false);
  const [pwReloading, setPwReloading] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);

  const busy = pwSubmitting || pwReloading;

  const resetPasswordForm = useCallback(() => {
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setShowCurrent(false);
    setShowNew(false);
    setShowConfirm(false);
    setPwError(null);
  }, []);

  const loadHistory = useCallback(async () => {
    if (!hasTask || !task) return;
    const seq = ++historyReqSeqRef.current;
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const res: unknown = await requestRef.current(
        "history/" + encodeURIComponent(task),
      );
      if (seq !== historyReqSeqRef.current) return;
      const list = normalizeHistory(res);
      setHistoryItems(list);
      setSelectedRev((prev) => {
        if (prev !== null && list.some((item) => item.rev === prev)) {
          return prev;
        }
        const first = list[0];
        return first ? first.rev : null;
      });
    } catch (err) {
      if (seq !== historyReqSeqRef.current) return;
      setHistoryItems([]);
      setSelectedRev(null);
      setHistoryError(formatError(err, "Không thể tải lịch sử lưu."));
    } finally {
      if (seq === historyReqSeqRef.current) {
        setHistoryLoading(false);
      }
    }
  }, [hasTask, task]);

  useEffect(() => {
    setHistoryItems([]);
    setSelectedRev(null);
    setHistoryError(null);
  }, [task]);

  useEffect(() => {
    if (!hasTask && tab === "history") {
      setTab("password");
    }
  }, [hasTask, tab]);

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

  useEffect(() => {
    if (open && hasTask && tab === "history") {
      void loadHistory();
    }
  }, [open, hasTask, tab, loadHistory]);

  const handleOpen = () => {
    setTab(hasTask ? "history" : "password");
    setPwError(null);
    setOpen(true);
  };

  const handleClose = useCallback(() => {
    if (busy) return;
    setOpen(false);
    resetPasswordForm();
  }, [busy, resetPasswordForm]);

  const handleDialogClose = () => {
    setOpen(false);
    resetPasswordForm();
  };

  const handleBackdropClick = (e: MouseEvent<HTMLDialogElement>) => {
    if (e.target === e.currentTarget && !busy) {
      handleClose();
    }
  };

  const handleTabKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!hasTask || busy) return;
    if (
      e.key === "ArrowRight" ||
      e.key === "ArrowLeft" ||
      e.key === "Home" ||
      e.key === "End"
    ) {
      e.preventDefault();
      let nextTab: AccountTab;
      if (e.key === "Home") {
        nextTab = "history";
      } else if (e.key === "End") {
        nextTab = "password";
      } else {
        nextTab = tab === "history" ? "password" : "history";
      }
      setTab(nextTab);
      if (nextTab === "history") {
        historyTabRef.current?.focus();
      } else {
        passwordTabRef.current?.focus();
      }
    }
  };

  const selectedEntry = useMemo(() => {
    if (historyItems.length === 0) return null;
    if (selectedRev !== null) {
      const match = historyItems.find((item) => item.rev === selectedRev);
      if (match) return match;
    }
    return historyItems[0] ?? null;
  }, [historyItems, selectedRev]);

  const selectedBoxes = useMemo(
    () => (selectedEntry ? extractBoxes(selectedEntry) : []),
    [selectedEntry],
  );

  const selectedNotes = useMemo(
    () => (selectedEntry ? extractNotesText(selectedEntry) : ""),
    [selectedEntry],
  );

  const newPwLenValid =
    newPassword.length >= MIN_PASSWORD_LEN &&
    newPassword.length <= MAX_PASSWORD_LEN;
  const confirmMismatch =
    confirmPassword.length > 0 && newPassword !== confirmPassword;

  const handlePasswordSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;

    setPwError(null);

    if (currentPassword.length === 0) {
      setPwError("Vui lòng nhập mật khẩu hiện tại.");
      return;
    }
    if (currentPassword.length > MAX_PASSWORD_LEN) {
      setPwError(
        `Mật khẩu hiện tại không được vượt quá ${MAX_PASSWORD_LEN} ký tự.`,
      );
      return;
    }
    if (
      newPassword.length < MIN_PASSWORD_LEN ||
      newPassword.length > MAX_PASSWORD_LEN
    ) {
      setPwError(
        `Mật khẩu mới phải từ ${MIN_PASSWORD_LEN} đến ${MAX_PASSWORD_LEN} ký tự.`,
      );
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwError("Mật khẩu xác nhận không khớp.");
      return;
    }
    if (newPassword === currentPassword) {
      setPwError("Mật khẩu mới phải khác mật khẩu hiện tại.");
      return;
    }

    setPwSubmitting(true);
    try {
      if (flush) {
        let flushed = false;
        try {
          flushed = await flush();
        } catch (flushErr) {
          setPwError(
            formatError(
              flushErr,
              "Không thể lưu các thay đổi chưa đồng bộ. Vui lòng thử lại trước khi đổi mật khẩu.",
            ),
          );
          return;
        }
        if (!flushed) {
          setPwError(
            "Không thể lưu các thay đổi hiện tại. Đã hủy đổi mật khẩu để tránh mất dữ liệu.",
          );
          return;
        }
      }

      await request("password", {
        current: currentPassword,
        replacement: newPassword,
      });

      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPwReloading(true);
      window.location.reload();
    } catch (err) {
      setPwError(
        formatError(
          err,
          "Không thể đổi mật khẩu. Vui lòng kiểm tra lại thông tin.",
        ),
      );
    } finally {
      setPwSubmitting(false);
    }
  };

  return (
    <span className="at-scope">
      <button
        type="button"
        className="at-trigger at-trigger-compact"
        onClick={handleOpen}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <User size={14} aria-hidden="true" />
        <span>{lang === "en" ? "Account" : "Tài khoản"}</span>
      </button>

      <dialog
        ref={dialogRef}
        className={`at-dialog${hasTask ? " at-dialog-wide" : ""}`}
        aria-labelledby={titleId}
        onClose={handleDialogClose}
        onCancel={(e) => {
          if (busy) {
            e.preventDefault();
          }
        }}
        onClick={handleBackdropClick}
      >
        <div className="at-surface">
          <div className="at-header">
            <div className="at-header-title-wrap">
              <User size={16} aria-hidden="true" />
              <h2 id={titleId} className="at-title">
                Tài khoản
              </h2>
              {hasTask && task ? (
                <span className="at-task-pill" title={task}>
                  {task}
                </span>
              ) : null}
            </div>
            <button
              type="button"
              className="at-icon-btn"
              onClick={handleClose}
              disabled={busy}
              aria-label="Đóng hộp thoại"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>

          {hasTask ? (
            <div
              className="at-tablist"
              role="tablist"
              aria-label="Mục tài khoản"
              onKeyDown={handleTabKeyDown}
            >
              <button
                ref={historyTabRef}
                id={historyTabId}
                type="button"
                role="tab"
                className="at-tab"
                aria-selected={tab === "history"}
                aria-controls={historyPanelId}
                tabIndex={tab === "history" ? 0 : -1}
                disabled={busy}
                onClick={() => setTab("history")}
              >
                <History size={14} aria-hidden="true" />
                <span>Lịch sử</span>
              </button>
              <button
                ref={passwordTabRef}
                id={passwordTabId}
                type="button"
                role="tab"
                className="at-tab"
                aria-selected={tab === "password"}
                aria-controls={passwordPanelId}
                tabIndex={tab === "password" ? 0 : -1}
                disabled={busy}
                onClick={() => setTab("password")}
              >
                <Lock size={14} aria-hidden="true" />
                <span>Đổi mật khẩu</span>
              </button>
            </div>
          ) : null}

          {hasTask && tab === "history" ? (
            <div
              id={historyPanelId}
              role="tabpanel"
              aria-labelledby={historyTabId}
              className="at-body-flush"
            >
              <div className="at-history-bar">
                <span>
                  {historyLoading
                    ? "Đang tải lịch sử bản lưu…"
                    : `${historyItems.length} bản lưu`}
                </span>
                <button
                  type="button"
                  className="at-btn at-btn-ghost"
                  onClick={() => void loadHistory()}
                  disabled={historyLoading}
                >
                  <RefreshCw
                    size={13}
                    className={historyLoading ? "at-spin" : ""}
                    aria-hidden="true"
                  />
                  <span>Tải lại</span>
                </button>
              </div>

              {historyError ? (
                <div className="at-body">
                  <div className="at-alert at-alert-danger" role="alert">
                    <AlertTriangle size={15} aria-hidden="true" />
                    <div>
                      <div>{historyError}</div>
                    </div>
                  </div>
                </div>
              ) : historyLoading && historyItems.length === 0 ? (
                <div className="at-empty">Đang tải danh sách lịch sử…</div>
              ) : historyItems.length === 0 ? (
                <div className="at-empty">
                  Chưa có lịch sử lưu cho tác vụ này.
                </div>
              ) : (
                <div className="at-history-split">
                  <ul className="at-rev-list" aria-label="Danh sách phiên bản">
                    {historyItems.map((entry) => {
                      const isSelected = selectedEntry?.rev === entry.rev;
                      const boxCount = extractBoxCount(entry);
                      const hasNote = hasNotesIndicator(entry);
                      return (
                        <li key={String(entry.rev)} className="at-rev-li">
                          <button
                            type="button"
                            className="at-rev-item"
                            {...(isSelected
                              ? { "aria-current": "true" as const }
                              : {})}
                            onClick={() => setSelectedRev(entry.rev)}
                          >
                            <div className="at-rev-top">
                              <span className="at-rev-id">
                                Bản #{String(entry.rev)}
                              </span>
                              {entry.final ? (
                                <span className="at-badge at-badge-success">
                                  Hoàn tất
                                </span>
                              ) : (
                                <span className="at-badge">Bản nháp</span>
                              )}
                            </div>
                            <div className="at-rev-time">
                              {formatUnixSeconds(entry.at)}
                            </div>
                            <div className="at-rev-meta">
                              <span>{boxCount} khung</span>
                              {hasNote ? <span>· Có ghi chú</span> : null}
                            </div>
                          </button>
                        </li>
                      );
                    })}
                  </ul>

                  <div className="at-snapshot-pane">
                    {selectedEntry ? (
                      <>
                        <div className="at-snapshot-head">
                          <div className="at-snapshot-title">
                            <span className="at-mono">
                              Bản #{String(selectedEntry.rev)}
                            </span>
                            {selectedEntry.final ? (
                              <span className="at-badge at-badge-success">
                                Hoàn tất
                              </span>
                            ) : (
                              <span className="at-badge">Bản nháp</span>
                            )}
                          </div>
                          <span className="at-rev-time">
                            {formatUnixSeconds(selectedEntry.at)}
                          </span>
                        </div>

                        <div>
                          <h3 className="at-section-label">
                            Khung dữ liệu ({selectedBoxes.length})
                          </h3>
                          {selectedBoxes.length === 0 ? (
                            <div className="at-empty-compact">
                              Không có khung dữ liệu trong bản lưu này.
                            </div>
                          ) : (
                            <div className="at-table-wrap">
                              <table className="at-table">
                                <thead>
                                  <tr>
                                    <th>#</th>
                                    <th>Bên</th>
                                    <th>Nhãn</th>
                                    <th>Tọa độ</th>
                                    <th>Quyết định</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {selectedBoxes.map((box, idx) => (
                                    <tr key={idx}>
                                      <td className="at-mono">{idx + 1}</td>
                                      <td>{formatCellValue(box?.side)}</td>
                                      <td>{formatCellValue(box?.cls)}</td>
                                      <td className="at-mono">
                                        {formatCoords(box?.xy)}
                                      </td>
                                      <td>{formatCellValue(box?.decision)}</td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </div>

                        <div>
                          <h3 className="at-section-label">
                            <FileText size={13} aria-hidden="true" />
                            <span>Ghi chú</span>
                          </h3>
                          {selectedNotes.trim().length > 0 ? (
                            <pre className="at-notes-box">{selectedNotes}</pre>
                          ) : (
                            <div className="at-empty-compact">
                              Không có ghi chú.
                            </div>
                          )}
                        </div>
                      </>
                    ) : (
                      <div className="at-empty">
                        Chọn một bản lưu để xem chi tiết.
                      </div>
                    )}
                  </div>
                </div>
              )}

              <div className="at-footer">
                <button
                  type="button"
                  className="at-btn at-btn-secondary"
                  onClick={handleClose}
                >
                  Đóng
                </button>
              </div>
            </div>
          ) : (
            <div
              id={passwordPanelId}
              {...(hasTask
                ? { role: "tabpanel", "aria-labelledby": passwordTabId }
                : {})}
              className="at-body-flush"
            >
              <form
                className="at-form-shell"
                onSubmit={(e) => void handlePasswordSubmit(e)}
                noValidate
              >
                <div className="at-body">
                  <div className="at-form">
                    <div className="at-alert">
                      <Lock size={15} aria-hidden="true" />
                      <span>
                        Đổi mật khẩu sẽ kết thúc phiên đăng nhập hiện tại và tải
                        lại trang.
                        {flush
                          ? " Các thay đổi đang làm sẽ được lưu trước khi thực hiện."
                          : ""}
                      </span>
                    </div>

                    <div className="at-field">
                      <label htmlFor={currentPwId} className="at-label">
                        Mật khẩu hiện tại
                      </label>
                      <div className="at-input-wrap">
                        <input
                          id={currentPwId}
                          type={showCurrent ? "text" : "password"}
                          className="at-input"
                          autoComplete="current-password"
                          maxLength={MAX_PASSWORD_LEN}
                          value={currentPassword}
                          disabled={busy}
                          onChange={(e) => setCurrentPassword(e.target.value)}
                          required
                        />
                        <button
                          type="button"
                          className="at-icon-btn at-input-eye"
                          onClick={() => setShowCurrent((v) => !v)}
                          disabled={busy}
                          aria-label={
                            showCurrent
                              ? "Ẩn mật khẩu hiện tại"
                              : "Hiện mật khẩu hiện tại"
                          }
                        >
                          {showCurrent ? (
                            <EyeOff size={15} aria-hidden="true" />
                          ) : (
                            <Eye size={15} aria-hidden="true" />
                          )}
                        </button>
                      </div>
                    </div>

                    <div className="at-field">
                      <div className="at-label-row">
                        <label htmlFor={newPwId} className="at-label">
                          Mật khẩu mới
                        </label>
                        <span
                          className={`at-counter${
                            newPassword.length === 0
                              ? ""
                              : newPwLenValid
                                ? " at-counter-ok"
                                : " at-counter-bad"
                          }`}
                        >
                          {newPassword.length}/{MAX_PASSWORD_LEN}
                        </span>
                      </div>
                      <div className="at-input-wrap">
                        <input
                          id={newPwId}
                          type={showNew ? "text" : "password"}
                          className="at-input"
                          autoComplete="new-password"
                          minLength={MIN_PASSWORD_LEN}
                          maxLength={MAX_PASSWORD_LEN}
                          value={newPassword}
                          disabled={busy}
                          aria-invalid={
                            newPassword.length > 0 && !newPwLenValid
                          }
                          onChange={(e) => setNewPassword(e.target.value)}
                          required
                        />
                        <button
                          type="button"
                          className="at-icon-btn at-input-eye"
                          onClick={() => setShowNew((v) => !v)}
                          disabled={busy}
                          aria-label={
                            showNew ? "Ẩn mật khẩu mới" : "Hiện mật khẩu mới"
                          }
                        >
                          {showNew ? (
                            <EyeOff size={15} aria-hidden="true" />
                          ) : (
                            <Eye size={15} aria-hidden="true" />
                          )}
                        </button>
                      </div>
                      <span className="at-hint">
                        Độ dài từ {MIN_PASSWORD_LEN} đến {MAX_PASSWORD_LEN} ký
                        tự.
                      </span>
                    </div>

                    <div className="at-field">
                      <label htmlFor={confirmPwId} className="at-label">
                        Xác nhận mật khẩu mới
                      </label>
                      <div className="at-input-wrap">
                        <input
                          id={confirmPwId}
                          type={showConfirm ? "text" : "password"}
                          className="at-input"
                          autoComplete="new-password"
                          minLength={MIN_PASSWORD_LEN}
                          maxLength={MAX_PASSWORD_LEN}
                          value={confirmPassword}
                          disabled={busy}
                          aria-invalid={confirmMismatch}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          required
                        />
                        <button
                          type="button"
                          className="at-icon-btn at-input-eye"
                          onClick={() => setShowConfirm((v) => !v)}
                          disabled={busy}
                          aria-label={
                            showConfirm
                              ? "Ẩn mật khẩu xác nhận"
                              : "Hiện mật khẩu xác nhận"
                          }
                        >
                          {showConfirm ? (
                            <EyeOff size={15} aria-hidden="true" />
                          ) : (
                            <Eye size={15} aria-hidden="true" />
                          )}
                        </button>
                      </div>
                      {confirmMismatch ? (
                        <span className="at-hint at-hint-error">
                          Mật khẩu xác nhận chưa khớp.
                        </span>
                      ) : null}
                    </div>

                    {pwError ? (
                      <div className="at-alert at-alert-danger" role="alert">
                        <AlertTriangle size={15} aria-hidden="true" />
                        <span>{pwError}</span>
                      </div>
                    ) : null}

                    {pwReloading ? (
                      <div className="at-alert at-alert-success" role="status">
                        <CheckCircle2 size={15} aria-hidden="true" />
                        <span>
                          Đổi mật khẩu thành công. Đang tải lại trang…
                        </span>
                      </div>
                    ) : null}
                  </div>
                </div>

                <div className="at-footer">
                  <button
                    type="button"
                    className="at-btn at-btn-secondary"
                    onClick={handleClose}
                    disabled={busy}
                  >
                    Đóng
                  </button>
                  <button
                    type="submit"
                    className="at-btn at-btn-primary"
                    disabled={busy}
                  >
                    {pwSubmitting
                      ? "Đang xử lý…"
                      : pwReloading
                        ? "Đang tải lại…"
                        : "Cập nhật mật khẩu"}
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      </dialog>
    </span>
  );
}
