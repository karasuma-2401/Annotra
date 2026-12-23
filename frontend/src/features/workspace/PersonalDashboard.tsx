import { type WorkspaceJob } from "./types";

import {
  useState,
  useRef,
  useId,
  useEffect,
  useCallback,
  useMemo,
} from "react";

import { Tooltip } from "@radix-ui/themes";

import {
  ClipboardCheck,
  RefreshCw,
  X,
  Loader2,
  ArrowRight,
  Search,
  AlertCircle,
  Inbox,
} from "lucide-react";

import { createPortal } from "react-dom";

/* =========================================================
   2. Personal Dashboard ("Công việc")
   ========================================================= */
type DashFilter = "all" | "remaining" | "returned" | "review" | "done";

function modeLabel(job: WorkspaceJob): string {
  if (job.review) return "Bước 2";
  if (job.mode === "independent") return "Độc lập";
  if (job.mode === "assisted") return "Gợi ý";
  return "Trống";
}

function stateLabel(state: string): string {
  if (state === "done") return "Đã nộp";
  if (state === "draft") return "Đang làm";
  return "Chưa làm";
}

function taskPriority(job: WorkspaceJob): number {
  if (job.returned && job.state !== "done") return 0;
  if (job.state === "draft") return 1;
  if (job.state !== "done") return 2;
  if (job.returned) return 3;
  return 4;
}

export type PersonalDashboardProps = {
  tasks: WorkspaceJob[];
  current: string;
  project: string;
  actor: string;
  onRefresh: () => Promise<WorkspaceJob[]>;
  onSelectTask: (id: string) => Promise<boolean>;
  onOpenChange?: (open: boolean) => void;
};

export function PersonalDashboard({
  tasks,
  current,
  project,
  actor,
  onRefresh,
  onSelectTask,
  onOpenChange,
}: PersonalDashboardProps) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<DashFilter>("all");
  const [query, setQuery] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [jumpingId, setJumpingId] = useState("");
  const [err, setErr] = useState("");

  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const liveRef = useRef(true);
  const closingRef = useRef(false);
  const titleId = useId();

  useEffect(() => {
    liveRef.current = true;
    return () => {
      liveRef.current = false;
    };
  }, []);

  const closeDialog = useCallback(() => {
    closingRef.current = true;
    setOpen(false);
    setErr("");
    setJumpingId("");
    onOpenChange?.(false);
    const trigger = triggerRef.current;
    if (trigger && trigger.isConnected) {
      window.requestAnimationFrame(() => trigger.focus());
    }
  }, [onOpenChange]);

  const doRefresh = useCallback(async () => {
    setRefreshing(true);
    setErr("");
    try {
      await onRefresh();
    } catch (e) {
      if (liveRef.current) {
        setErr(
          e instanceof Error && e.message
            ? e.message
            : "Không thể làm mới danh sách công việc.",
        );
      }
    } finally {
      if (liveRef.current) setRefreshing(false);
    }
  }, [onRefresh]);

  const openDialog = useCallback(() => {
    setOpen(true);
    setErr("");
    onOpenChange?.(true);
    void doRefresh();
  }, [doRefresh, onOpenChange]);

  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    closingRef.current = false;
    if (!dialog.open) {
      if (typeof dialog.showModal === "function") {
        dialog.showModal();
      } else {
        dialog.setAttribute("open", "");
      }
    }
    return () => {
      closingRef.current = true;
      if (dialog.open) dialog.close();
    };
  }, [open]);

  const counts = useMemo(() => {
    let done = 0;
    let draft = 0;
    let todo = 0;
    let returned = 0;
    let returnedActive = 0;
    let review = 0;
    let reviewPending = 0;
    for (const t of tasks) {
      if (t.state === "done") done++;
      else if (t.state === "draft") draft++;
      else todo++;
      if (t.returned) {
        returned++;
        if (t.state !== "done") returnedActive++;
      }
      if (t.review) {
        review++;
        if (t.state !== "done") reviewPending++;
      }
    }
    const remaining = tasks.length - done;
    const pct = tasks.length ? Math.round((done / tasks.length) * 100) : 0;
    return {
      total: tasks.length,
      done,
      draft,
      todo,
      remaining,
      returned,
      returnedActive,
      review,
      reviewPending,
      pct,
    };
  }, [tasks]);

  const nextCandidate = useMemo(() => {
    const candidates = tasks
      .filter((t) => t.state !== "done" && t.id !== current)
      .sort((a, b) => taskPriority(a) - taskPriority(b));
    return candidates[0] || null;
  }, [tasks, current]);

  const filteredTasks = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tasks
      .filter((t) => {
        if (q && !t.id.toLowerCase().includes(q)) return false;
        if (filter === "remaining") return t.state !== "done";
        if (filter === "returned") return !!t.returned;
        if (filter === "review") return !!t.review;
        if (filter === "done") return t.state === "done";
        return true;
      })
      .sort((a, b) => taskPriority(a) - taskPriority(b));
  }, [tasks, filter, query]);

  async function handleJump(id: string) {
    if (!id || jumpingId) return;
    if (id === current) {
      closeDialog();
      return;
    }
    setJumpingId(id);
    setErr("");
    try {
      const ok = await onSelectTask(id);
      if (!liveRef.current) return;
      if (ok) {
        closeDialog();
      } else {
        setErr(
          "Chưa thể chuyển mẫu do mẫu hiện tại đang bận, có thay đổi chưa lưu hoặc xung đột phiên bản.",
        );
      }
    } catch (e) {
      if (liveRef.current) {
        setErr(
          e instanceof Error && e.message
            ? e.message
            : "Không thể chuyển sang mẫu đã chọn.",
        );
      }
    } finally {
      if (liveRef.current) setJumpingId("");
    }
  }

  const triggerTooltip =
    counts.returned > 0
      ? `Bảng công việc cá nhân · ${counts.returned} mẫu trả về sửa`
      : "Bảng công việc cá nhân";

  return (
    <>
      <Tooltip content={triggerTooltip}>
        <button
          ref={triggerRef}
          type="button"
          className={"ws-header-btn" + (open ? " is-active" : "")}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={openDialog}
        >
          <ClipboardCheck aria-hidden="true" />
          <span>Công việc</span>
          {counts.returned > 0 && (
            <span
              className="ws-header-badge"
              aria-label={`${counts.returned} mẫu trả về sửa`}
            >
              {counts.returned}
            </span>
          )}
        </button>
      </Tooltip>

      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <dialog
            ref={dialogRef}
            className="ws-dash-dialog"
            aria-labelledby={titleId}
            onCancel={(e) => {
              e.preventDefault();
              if (!jumpingId) closeDialog();
            }}
            onClose={() => {
              if (!closingRef.current && !jumpingId) closeDialog();
            }}
            onClick={(e) => {
              if (e.target === e.currentTarget && !jumpingId) closeDialog();
            }}
          >
            <div className="ws-dash-surface">
              <div className="ws-dash-head">
                <div className="ws-dash-title-wrap">
                  <ClipboardCheck aria-hidden="true" />
                  <h2 id={titleId}>Công việc của tôi</h2>
                  {project && (
                    <span className="ws-dash-meta" title={project}>
                      {project}
                    </span>
                  )}
                  {actor && <span className="ws-dash-meta">{actor}</span>}
                </div>
                <div className="ws-dash-actions">
                  <button
                    type="button"
                    className="ws-icon-btn"
                    title="Làm mới danh sách"
                    aria-label="Làm mới danh sách"
                    disabled={refreshing || !!jumpingId}
                    onClick={() => void doRefresh()}
                  >
                    <RefreshCw
                      className={refreshing ? "rp-spin" : undefined}
                      aria-hidden="true"
                    />
                  </button>
                  <button
                    type="button"
                    className="ws-icon-btn"
                    title="Đóng (Esc)"
                    aria-label="Đóng bảng công việc"
                    disabled={!!jumpingId}
                    onClick={closeDialog}
                  >
                    <X aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="ws-dash-summary">
                <div className="ws-progress-top">
                  <div className="ws-progress-copy">
                    <span className="ws-progress-label">
                      Tiến độ hoàn thành
                    </span>
                    <span className="ws-progress-num">
                      {counts.done}/{counts.total} ({counts.pct}%)
                    </span>
                  </div>
                  {nextCandidate && (
                    <button
                      type="button"
                      className="ws-dash-next-btn"
                      disabled={!!jumpingId}
                      onClick={() => void handleJump(nextCandidate.id)}
                    >
                      {jumpingId === nextCandidate.id ? (
                        <Loader2 className="rp-spin" aria-hidden="true" />
                      ) : (
                        <ArrowRight aria-hidden="true" />
                      )}
                      <span>
                        {nextCandidate.returned
                          ? "Mở mẫu trả về"
                          : "Tiếp tục mẫu kế"}
                      </span>
                    </button>
                  )}
                </div>

                <div
                  className="ws-progress-bar"
                  role="progressbar"
                  aria-valuenow={counts.pct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label="Tiến độ hoàn thành công việc"
                >
                  <div
                    className="ws-progress-fill"
                    style={{ width: `${counts.pct}%` }}
                  />
                </div>

                <div className="ws-stat-grid">
                  <button
                    type="button"
                    className={
                      "ws-stat-card" +
                      (filter === "remaining" ? " is-active" : "")
                    }
                    onClick={() => setFilter("remaining")}
                  >
                    <span className="ws-stat-label">Còn lại</span>
                    <span className="ws-stat-value">{counts.remaining}</span>
                    <span className="ws-stat-sub">
                      {counts.draft} đang làm · {counts.todo} chưa làm
                    </span>
                  </button>

                  <button
                    type="button"
                    className={
                      "ws-stat-card" +
                      (counts.returned > 0 ? " is-warn" : "") +
                      (filter === "returned" ? " is-active" : "")
                    }
                    onClick={() => setFilter("returned")}
                  >
                    <span className="ws-stat-label">Trả về sửa</span>
                    <span className="ws-stat-value">{counts.returned}</span>
                    <span className="ws-stat-sub">
                      {counts.returnedActive > 0
                        ? `${counts.returnedActive} cần xử lý`
                        : "Không có tồn đọng"}
                    </span>
                  </button>

                  <button
                    type="button"
                    className={
                      "ws-stat-card" + (filter === "review" ? " is-active" : "")
                    }
                    onClick={() => setFilter("review")}
                  >
                    <span className="ws-stat-label">Duyệt bước 2</span>
                    <span className="ws-stat-value">{counts.review}</span>
                    <span className="ws-stat-sub">
                      {counts.reviewPending} chờ duyệt
                    </span>
                  </button>

                  <button
                    type="button"
                    className={
                      "ws-stat-card" + (filter === "done" ? " is-active" : "")
                    }
                    onClick={() => setFilter("done")}
                  >
                    <span className="ws-stat-label">Đã nộp</span>
                    <span className="ws-stat-value">{counts.done}</span>
                    <span className="ws-stat-sub">
                      Trên tổng {counts.total} mẫu
                    </span>
                  </button>
                </div>
              </div>

              <div className="ws-dash-controls">
                <div
                  className="ws-dash-tabs"
                  role="tablist"
                  aria-label="Lọc danh sách công việc"
                >
                  {(
                    [
                      ["all", "Tất cả", counts.total],
                      ["remaining", "Còn lại", counts.remaining],
                      ["returned", "Trả về", counts.returned],
                      ["review", "Bước 2", counts.review],
                      ["done", "Đã nộp", counts.done],
                    ] as const
                  ).map(([key, label, count]) => (
                    <button
                      key={key}
                      type="button"
                      role="tab"
                      aria-selected={filter === key}
                      className={
                        "ws-dash-tab" + (filter === key ? " is-active" : "")
                      }
                      onClick={() => setFilter(key)}
                    >
                      <span>{label}</span>
                      <span className="ws-dash-tab-count">{count}</span>
                    </button>
                  ))}
                </div>

                <div className="ws-dash-search">
                  <Search aria-hidden="true" />
                  <input
                    type="search"
                    placeholder="Tìm mã ảnh…"
                    aria-label="Tìm mã ảnh trong bảng công việc"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </div>
              </div>

              {err && (
                <div className="ws-alert" role="alert">
                  <AlertCircle aria-hidden="true" />
                  <span>{err}</span>
                </div>
              )}

              <div className="ws-dash-list">
                {filteredTasks.map((t) => {
                  const isCurrent = t.id === current;
                  const isJumping = jumpingId === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      disabled={!!jumpingId}
                      className={
                        "ws-task-row" +
                        (isCurrent ? " is-current" : "") +
                        (t.returned ? " is-returned" : "")
                      }
                      onClick={() => void handleJump(t.id)}
                    >
                      <span
                        className={"state-dot " + t.state}
                        aria-hidden="true"
                      />
                      <span className="ws-task-id" title={t.id}>
                        {t.id}
                      </span>
                      {isCurrent && (
                        <span className="ws-pill is-accent">Đang mở</span>
                      )}
                      {t.returned && (
                        <span className="ws-returned-pill">Trả về sửa</span>
                      )}
                      <span className="ws-task-tags">
                        <span
                          className={"ws-pill" + (t.review ? " is-info" : "")}
                        >
                          {modeLabel(t)}
                        </span>
                        <span className="ws-task-state">
                          {stateLabel(t.state)}
                        </span>
                        {isJumping ? (
                          <Loader2
                            className="ws-task-arrow rp-spin"
                            aria-hidden="true"
                          />
                        ) : (
                          <ArrowRight
                            className="ws-task-arrow"
                            aria-hidden="true"
                          />
                        )}
                      </span>
                    </button>
                  );
                })}

                {!filteredTasks.length && (
                  <div className="ws-empty">
                    <Inbox aria-hidden="true" />
                    <span>Không có mẫu phù hợp với bộ lọc hiện tại.</span>
                  </div>
                )}
              </div>

              <div className="ws-dash-foot">
                <span>
                  Hiển thị {filteredTasks.length}/{tasks.length} mẫu
                </span>
                <span>Nhấn mẫu để lưu nháp và chuyển an toàn</span>
              </div>
            </div>
          </dialog>,
          document.body,
        )}
    </>
  );
}
