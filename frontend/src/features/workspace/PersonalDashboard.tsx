import { type WorkspaceJob } from "./types";
import { useLocale } from "../../shared/i18n";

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
  const { lang } = useLocale();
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
    let draftClean = 0;
    let todoClean = 0;
    let review = 0;
    let reviewPending = 0;
    for (const t of tasks) {
      if (t.state === "done") done++;
      else if (t.state === "draft") {
        draft++;
        if (!t.returned) draftClean++;
      } else {
        todo++;
        if (!t.returned) todoClean++;
      }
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
    const total = tasks.length;
    return {
      total,
      done,
      draft,
      todo,
      draftClean,
      todoClean,
      remaining,
      returned,
      returnedActive,
      review,
      reviewPending,
      pct,
      doneWidth: total ? (done / total) * 100 : 0,
      returnedWidth: total ? (returnedActive / total) * 100 : 0,
      draftWidth: total ? (draftClean / total) * 100 : 0,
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
          <span>{lang === "en" ? "My Tasks" : "Công việc"}</span>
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
                      {/^[a-f0-9]{32,}$/i.test(project)
                        ? project.slice(0, 8)
                        : project}
                    </span>
                  )}
                  {actor && (
                    <span className="ws-dash-meta" title={actor}>
                      {actor}
                    </span>
                  )}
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
                  aria-label={`Tiến độ hoàn thành công việc: ${counts.done}/${counts.total} (${counts.pct}%)`}
                >
                  <div
                    className="ws-progress-fill"
                    style={{ width: `${counts.doneWidth}%` }}
                  />
                  {counts.returnedActive > 0 && (
                    <div
                      className="ws-progress-seg is-returned"
                      style={{ width: `${counts.returnedWidth}%` }}
                    />
                  )}
                  {counts.draftClean > 0 && (
                    <div
                      className="ws-progress-seg is-draft"
                      style={{ width: `${counts.draftWidth}%` }}
                    />
                  )}
                </div>

                <div className="ws-progress-legend">
                  <span className="ws-legend-item">
                    <span
                      className="ws-legend-dot is-done"
                      aria-hidden="true"
                    />
                    <span>Đã nộp</span>
                    <strong>{counts.done}</strong>
                  </span>
                  {counts.returnedActive > 0 && (
                    <span className="ws-legend-item is-warn">
                      <span
                        className="ws-legend-dot is-returned"
                        aria-hidden="true"
                      />
                      <span>Trả về</span>
                      <strong>{counts.returnedActive}</strong>
                    </span>
                  )}
                  <span className="ws-legend-item">
                    <span
                      className="ws-legend-dot is-draft"
                      aria-hidden="true"
                    />
                    <span>Đang làm</span>
                    <strong>{counts.draftClean}</strong>
                  </span>
                  <span className="ws-legend-item">
                    <span
                      className="ws-legend-dot is-todo"
                      aria-hidden="true"
                    />
                    <span>Chưa làm</span>
                    <strong>{counts.todoClean}</strong>
                  </span>
                </div>

                <div className="ws-stat-grid">
                  <button
                    type="button"
                    className={
                      "ws-stat-card is-accent" +
                      (filter === "remaining" ? " is-active" : "")
                    }
                    onClick={() => setFilter("remaining")}
                  >
                    <span className="ws-stat-label">Còn lại</span>
                    <span className="ws-stat-value">{counts.remaining}</span>
                    <span className="ws-stat-meter" aria-hidden="true">
                      <span
                        className="ws-stat-meter-fill is-accent"
                        style={{
                          width: `${counts.total ? (counts.remaining / counts.total) * 100 : 0}%`,
                        }}
                      />
                    </span>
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
                    <span className="ws-stat-meter" aria-hidden="true">
                      <span
                        className="ws-stat-meter-fill is-warn"
                        style={{
                          width: `${counts.total ? (counts.returned / counts.total) * 100 : 0}%`,
                        }}
                      />
                    </span>
                    <span className="ws-stat-sub">
                      {counts.returnedActive > 0
                        ? `${counts.returnedActive} cần xử lý`
                        : "Không có tồn đọng"}
                    </span>
                  </button>

                  <button
                    type="button"
                    className={
                      "ws-stat-card is-info" +
                      (filter === "review" ? " is-active" : "")
                    }
                    onClick={() => setFilter("review")}
                  >
                    <span className="ws-stat-label">Duyệt bước 2</span>
                    <span className="ws-stat-value">{counts.review}</span>
                    <span className="ws-stat-meter" aria-hidden="true">
                      <span
                        className="ws-stat-meter-fill is-info"
                        style={{
                          width: `${counts.total ? (counts.review / counts.total) * 100 : 0}%`,
                        }}
                      />
                    </span>
                    <span className="ws-stat-sub">
                      {counts.reviewPending} chờ duyệt
                    </span>
                  </button>

                  <button
                    type="button"
                    className={
                      "ws-stat-card is-ok" +
                      (filter === "done" ? " is-active" : "")
                    }
                    onClick={() => setFilter("done")}
                  >
                    <span className="ws-stat-label">Đã nộp</span>
                    <span className="ws-stat-value">{counts.done}</span>
                    <span className="ws-stat-meter" aria-hidden="true">
                      <span
                        className="ws-stat-meter-fill is-ok"
                        style={{ width: `${counts.doneWidth}%` }}
                      />
                    </span>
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
                  onKeyDown={(e) => {
                    const order: DashFilter[] = [
                      "all",
                      "remaining",
                      "returned",
                      "review",
                      "done",
                    ];
                    const idx = order.indexOf(filter);
                    let next = -1;
                    if (e.key === "ArrowRight") next = (idx + 1) % order.length;
                    else if (e.key === "ArrowLeft")
                      next = (idx - 1 + order.length) % order.length;
                    else if (e.key === "Home") next = 0;
                    else if (e.key === "End") next = order.length - 1;
                    if (next >= 0) {
                      e.preventDefault();
                      setFilter(order[next]);
                      const tabs =
                        e.currentTarget.querySelectorAll<HTMLButtonElement>(
                          '[role="tab"]',
                        );
                      tabs[next]?.focus();
                    }
                  }}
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
                      tabIndex={filter === key ? 0 : -1}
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
                      aria-current={isCurrent ? "true" : undefined}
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
                        <span className={"ws-task-state is-" + t.state}>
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
