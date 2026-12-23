import { type InboxItem, type InboxResponse } from "./types";

import { type WorkspaceRequestFn } from "./types";

import { useState, useRef, useEffect, useCallback, useMemo } from "react";

import { Popover, Tooltip } from "@radix-ui/themes";

import {
  Bell,
  Check,
  RefreshCw,
  AlertCircle,
  Loader2,
  Inbox,
  X,
} from "lucide-react";

import { createPortal } from "react-dom";

/* =========================================================
   3. Notification Center (Editor & Admin Header)
   ========================================================= */
type ActionTone = "ok" | "warn" | "info" | "danger" | "neutral";

const INBOX_ACTIONS: Record<string, { label: string; tone: ActionTone }> = {
  return: { label: "Trả về sửa", tone: "warn" },
  request: { label: "Yêu cầu mở khóa", tone: "warn" },
  deny: { label: "Từ chối mở khóa", tone: "danger" },
  reopen1: { label: "Mở lại bước 1", tone: "info" },
  reopen2: { label: "Mở lại bước 2", tone: "info" },
  fork1: { label: "Phiên bản mới · B1", tone: "info" },
  fork2: { label: "Phiên bản mới · B2", tone: "info" },
  review: { label: "Sẵn sàng duyệt bước 2", tone: "ok" },
};

function getActionMeta(action: string): { label: string; tone: ActionTone } {
  return (
    INBOX_ACTIONS[action] || { label: action || "Cập nhật", tone: "neutral" }
  );
}

type SeenState = {
  maxId: number;
  readIds: number[];
};

function seenStorageKey(account: string, project: string): string {
  return (
    "annotra:inbox-seen:v1:" +
    encodeURIComponent(account || "default") +
    ":" +
    encodeURIComponent(project || "default")
  );
}

function readSeenState(account: string, project: string): SeenState {
  if (typeof window === "undefined") return { maxId: 0, readIds: [] };
  try {
    const raw = window.localStorage.getItem(seenStorageKey(account, project));
    if (!raw) return { maxId: 0, readIds: [] };
    const parsed = JSON.parse(raw);
    if (typeof parsed === "number" && Number.isFinite(parsed)) {
      return { maxId: Math.max(0, parsed), readIds: [] };
    }
    if (!parsed || typeof parsed !== "object") {
      return { maxId: 0, readIds: [] };
    }
    const maxId =
      typeof parsed.maxId === "number" && Number.isFinite(parsed.maxId)
        ? Math.max(0, parsed.maxId)
        : 0;
    const readIds = Array.isArray(parsed.readIds)
      ? parsed.readIds
          .filter(
            (v: unknown): v is number =>
              typeof v === "number" && Number.isFinite(v) && v > maxId,
          )
          .slice(-200)
      : [];
    return { maxId, readIds };
  } catch {
    return { maxId: 0, readIds: [] };
  }
}

function writeSeenState(
  account: string,
  project: string,
  state: SeenState,
): void {
  if (typeof window === "undefined") return;
  try {
    const pruned = state.readIds.filter((id) => id > state.maxId).slice(-200);
    window.localStorage.setItem(
      seenStorageKey(account, project),
      JSON.stringify({ maxId: state.maxId, readIds: pruned }),
    );
  } catch {
    // Ignore storage access errors
  }
}

function isItemUnread(item: InboxItem, seen: SeenState): boolean {
  return item.id > seen.maxId && !seen.readIds.includes(item.id);
}

function formatInboxTime(at: number): { short: string; full: string } {
  if (!Number.isFinite(at) || at <= 0) return { short: "—", full: "" };
  const ms = at > 1e12 ? at : at * 1000;
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) return { short: "—", full: "" };

  const full = new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(date);

  const diffSec = Math.floor((Date.now() - ms) / 1000);
  if (diffSec < 60) return { short: "Vừa xong", full };
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return { short: `${diffMin} phút`, full };
  const diffHour = Math.floor(diffMin / 60);
  if (diffHour < 24) return { short: `${diffHour} giờ`, full };
  const diffDay = Math.floor(diffHour / 24);
  if (diffDay < 7) return { short: `${diffDay} ngày`, full };

  const short = new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
  return { short, full };
}

function normalizeInbox(raw: any, projectHint: string): InboxResponse {
  const project =
    typeof raw?.project === "string" && raw.project.trim()
      ? raw.project.trim()
      : projectHint || "default";
  const items: InboxItem[] = Array.isArray(raw?.items)
    ? raw.items
        .filter(
          (it: any) =>
            it &&
            typeof it.id === "number" &&
            Number.isFinite(it.id) &&
            typeof it.key === "string",
        )
        .map((it: any) => ({
          id: Number(it.id),
          key: String(it.key),
          action: typeof it.action === "string" ? it.action : "",
          at: typeof it.at === "number" ? it.at : 0,
          reason: typeof it.reason === "string" ? it.reason : "",
          step: typeof it.step === "number" ? it.step : 0,
        }))
    : [];
  return { project, items };
}

type ToastEntry = {
  item: InboxItem;
};

const POLL_MS = 30_000;

const FOCUS_THROTTLE_MS = 2_000;

const TOAST_TTL_MS = 6_500;

export type NotificationCenterProps = {
  request: WorkspaceRequestFn;
  account: string;
  projectHint?: string;
  variant: "editor" | "admin";
  onSelectTask: (key: string) => Promise<string | void> | string | void;
};

export function NotificationCenter({
  request,
  account,
  projectHint = "",
  variant,
  onSelectTask,
}: NotificationCenterProps) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<"all" | "unread">("all");
  const [project, setProject] = useState(projectHint || "");
  const [items, setItems] = useState<InboxItem[]>([]);
  const [seen, setSeen] = useState<SeenState>(() =>
    readSeenState(account, projectHint || "default"),
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);
  const [toasts, setToasts] = useState<ToastEntry[]>([]);

  const mountedRef = useRef(true);
  const inFlightRef = useRef(false);
  const lastFetchAtRef = useRef(0);
  const baselineRef = useRef<{ storageKey: string; maxId: number } | null>(
    null,
  );
  const projectRef = useRef(projectHint || "default");
  const projectHintRef = useRef(projectHint);
  const seenRef = useRef<SeenState>(seen);
  const requestRef = useRef(request);
  const toastTimersRef = useRef<Map<number, number>>(new Map());

  projectHintRef.current = projectHint;
  requestRef.current = request;

  useEffect(() => {
    seenRef.current = seen;
  }, [seen]);

  const dismissToast = useCallback((id: number) => {
    const timer = toastTimersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      toastTimersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((t) => t.item.id !== id));
  }, []);

  const pushToasts = useCallback((freshItems: InboxItem[]) => {
    if (!freshItems.length) return;
    const top = freshItems.slice(0, 3);
    setToasts((prev) => {
      const existingIds = new Set(prev.map((t) => t.item.id));
      const additions = top
        .filter((it) => !existingIds.has(it.id))
        .map((item) => ({ item }));
      if (!additions.length) return prev;
      return [...additions, ...prev].slice(0, 3);
    });
    for (const it of top) {
      const prevTimer = toastTimersRef.current.get(it.id);
      if (prevTimer !== undefined) window.clearTimeout(prevTimer);
      const timer = window.setTimeout(() => {
        toastTimersRef.current.delete(it.id);
        if (mountedRef.current) {
          setToasts((prev) => prev.filter((t) => t.item.id !== it.id));
        }
      }, TOAST_TTL_MS);
      toastTimersRef.current.set(it.id, timer);
    }
  }, []);

  const fetchInbox = useCallback(
    async (opts?: { force?: boolean; silent?: boolean }) => {
      if (!account || inFlightRef.current) return;
      const now = Date.now();
      if (!opts?.force && now - lastFetchAtRef.current < FOCUS_THROTTLE_MS) {
        return;
      }
      inFlightRef.current = true;
      lastFetchAtRef.current = now;
      if (!opts?.silent) setLoading(true);

      try {
        const raw = await requestRef.current("inbox");
        if (!mountedRef.current) return;
        const normalized = normalizeInbox(raw, projectHintRef.current);
        const storageKey = seenStorageKey(account, normalized.project);

        let currentSeen = seenRef.current;
        if (projectRef.current !== normalized.project) {
          projectRef.current = normalized.project;
          currentSeen = readSeenState(account, normalized.project);
          seenRef.current = currentSeen;
          setSeen(currentSeen);
        }
        setProject(normalized.project);
        setItems(normalized.items);
        setError("");

        const maxItemId = normalized.items.reduce(
          (acc, it) => (it.id > acc ? it.id : acc),
          0,
        );

        const prevBaseline = baselineRef.current;
        if (!prevBaseline || prevBaseline.storageKey !== storageKey) {
          baselineRef.current = { storageKey, maxId: maxItemId };
        } else {
          const fresh = normalized.items.filter(
            (it) => it.id > prevBaseline.maxId && isItemUnread(it, currentSeen),
          );
          prevBaseline.maxId = Math.max(prevBaseline.maxId, maxItemId);
          if (fresh.length) {
            pushToasts(fresh);
          }
        }
      } catch (e) {
        if (!mountedRef.current) return;
        if (!opts?.silent) {
          setError(
            e instanceof Error && e.message
              ? e.message
              : "Không thể tải thông báo.",
          );
        }
      } finally {
        inFlightRef.current = false;
        if (mountedRef.current && !opts?.silent) setLoading(false);
      }
    },
    [account, pushToasts],
  );

  // Visible-only 30s polling + focus & visibilitychange refresh
  useEffect(() => {
    mountedRef.current = true;
    if (!account) return;

    let timer: number | null = null;

    const clearTimer = () => {
      if (timer !== null) {
        window.clearInterval(timer);
        timer = null;
      }
    };

    const startTimer = () => {
      clearTimer();
      if (document.visibilityState !== "visible") return;
      timer = window.setInterval(() => {
        if (document.visibilityState === "visible") {
          void fetchInbox({ force: true, silent: true });
        }
      }, POLL_MS);
    };

    if (document.visibilityState === "visible") {
      void fetchInbox({ force: true, silent: true });
      startTimer();
    }

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void fetchInbox({ silent: true });
        startTimer();
      } else {
        clearTimer();
      }
    };

    const onFocus = () => {
      if (document.visibilityState === "visible") {
        void fetchInbox({ silent: true });
      }
    };

    const onStorage = (e: StorageEvent) => {
      const expectedKey = seenStorageKey(account, projectRef.current);
      if (e.key === expectedKey) {
        const next = readSeenState(account, projectRef.current);
        seenRef.current = next;
        setSeen(next);
      }
    };

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onFocus);
    window.addEventListener("storage", onStorage);

    return () => {
      mountedRef.current = false;
      clearTimer();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("storage", onStorage);
      for (const t of toastTimersRef.current.values()) {
        window.clearTimeout(t);
      }
      toastTimersRef.current.clear();
    };
  }, [account, fetchInbox]);

  const unreadItems = useMemo(
    () => items.filter((it) => isItemUnread(it, seen)),
    [items, seen],
  );
  const unreadCount = unreadItems.length;
  const visibleItems = tab === "unread" ? unreadItems : items;

  const markAllSeen = useCallback(() => {
    const maxItemId = items.reduce((acc, it) => (it.id > acc ? it.id : acc), 0);
    const next: SeenState = {
      maxId: Math.max(seenRef.current.maxId, maxItemId),
      readIds: [],
    };
    seenRef.current = next;
    setSeen(next);
    writeSeenState(account, projectRef.current, next);
    for (const t of toastTimersRef.current.values()) {
      window.clearTimeout(t);
    }
    toastTimersRef.current.clear();
    setToasts([]);
  }, [account, items]);

  const markOneSeen = useCallback(
    (id: number) => {
      const cur = seenRef.current;
      if (id <= cur.maxId || cur.readIds.includes(id)) return;
      const nextReadIds = [...cur.readIds, id];
      const allNowRead = items.every(
        (it) => it.id <= cur.maxId || nextReadIds.includes(it.id),
      );
      const maxItemId = items.reduce(
        (acc, it) => (it.id > acc ? it.id : acc),
        cur.maxId,
      );
      const next: SeenState = allNowRead
        ? { maxId: Math.max(cur.maxId, maxItemId), readIds: [] }
        : { maxId: cur.maxId, readIds: nextReadIds };
      seenRef.current = next;
      setSeen(next);
      writeSeenState(account, projectRef.current, next);
    },
    [account, items],
  );

  async function handleSelect(item: InboxItem, fromToast = false) {
    if (busyId !== null) return;
    markOneSeen(item.id);
    dismissToast(item.id);
    setBusyId(item.id);
    setActionError("");
    try {
      const errMsg = await onSelectTask(item.key);
      if (!mountedRef.current) return;
      if (typeof errMsg === "string" && errMsg.trim()) {
        setActionError(errMsg.trim());
        if (fromToast) setOpen(true);
      } else {
        setOpen(false);
      }
    } catch (e) {
      if (!mountedRef.current) return;
      setActionError(
        e instanceof Error && e.message
          ? e.message
          : "Không thể mở mẫu từ thông báo.",
      );
      if (fromToast) setOpen(true);
    } finally {
      if (mountedRef.current) setBusyId(null);
    }
  }

  const bellLabel =
    unreadCount > 0 ? `Thông báo (${unreadCount} chưa đọc)` : "Thông báo";
  const badgeText = unreadCount > 99 ? "99+" : String(unreadCount);
  const triggerClass =
    (variant === "admin" ? "desk-btn icon-only " : "icon-btn ") +
    "ws-bell-btn" +
    (open ? " active" : "");

  return (
    <>
      <Popover.Root
        open={open}
        onOpenChange={(nextOpen) => {
          setOpen(nextOpen);
          if (nextOpen) {
            setActionError("");
            void fetchInbox({ force: true, silent: false });
          }
        }}
      >
        <Tooltip content={bellLabel}>
          <span className="ws-tooltip-wrap">
            <Popover.Trigger>
              <button
                type="button"
                className={triggerClass}
                aria-label={bellLabel}
                aria-expanded={open}
              >
                <Bell aria-hidden="true" />
                {unreadCount > 0 && (
                  <span className="ws-bell-badge" aria-hidden="true">
                    {badgeText}
                  </span>
                )}
              </button>
            </Popover.Trigger>
          </span>
        </Tooltip>

        <Popover.Content
          align="end"
          side="bottom"
          sideOffset={8}
          collisionPadding={12}
          className="ws-inbox-popover"
        >
          <div className="ws-inbox-head">
            <div className="ws-inbox-title">
              <h4>Thông báo</h4>
              {unreadCount > 0 && (
                <span className="ws-pill is-accent">{unreadCount} mới</span>
              )}
            </div>
            <div className="ws-inbox-head-actions">
              {unreadCount > 0 && (
                <button
                  type="button"
                  className="ws-inbox-mark"
                  onClick={markAllSeen}
                >
                  <Check aria-hidden="true" />
                  <span>Đã đọc hết</span>
                </button>
              )}
              <button
                type="button"
                className="ws-icon-btn"
                title="Làm mới thông báo"
                aria-label="Làm mới thông báo"
                disabled={loading}
                onClick={() => void fetchInbox({ force: true, silent: false })}
              >
                <RefreshCw
                  className={loading ? "rp-spin" : undefined}
                  aria-hidden="true"
                />
              </button>
            </div>
          </div>

          <div className="ws-inbox-bar">
            <div
              className="ws-inbox-tabs"
              role="tablist"
              aria-label="Lọc thông báo"
            >
              <button
                type="button"
                role="tab"
                aria-selected={tab === "all"}
                className={"ws-inbox-tab" + (tab === "all" ? " is-active" : "")}
                onClick={() => setTab("all")}
              >
                Tất cả ({items.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "unread"}
                className={
                  "ws-inbox-tab" + (tab === "unread" ? " is-active" : "")
                }
                onClick={() => setTab("unread")}
              >
                Chưa đọc ({unreadCount})
              </button>
            </div>
            {project && project !== "default" && (
              <span className="ws-inbox-project" title={project}>
                {project}
              </span>
            )}
          </div>

          {(error || actionError) && (
            <div className="ws-alert" role="alert">
              <AlertCircle aria-hidden="true" />
              <span>{actionError || error}</span>
            </div>
          )}

          <div className="ws-inbox-list">
            {visibleItems.map((item) => {
              const unread = isItemUnread(item, seen);
              const meta = getActionMeta(item.action);
              const time = formatInboxTime(item.at);
              const isBusy = busyId === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={busyId !== null}
                  className={"ws-inbox-item" + (unread ? " is-unread" : "")}
                  onClick={() => void handleSelect(item, false)}
                >
                  <span
                    className={"ws-unread-dot" + (unread ? "" : " is-read")}
                    aria-hidden="true"
                  />
                  <div className="ws-inbox-copy">
                    <div className="ws-inbox-top">
                      <span
                        className={
                          "ws-pill" +
                          (meta.tone !== "neutral" ? " is-" + meta.tone : "")
                        }
                      >
                        {meta.label}
                      </span>
                      {item.step > 0 && (
                        <span className="ws-pill">Bước {item.step}</span>
                      )}
                      <span className="ws-inbox-time" title={time.full}>
                        {time.short}
                      </span>
                    </div>
                    <div className="ws-inbox-key-row">
                      <span className="ws-inbox-key" title={item.key}>
                        {item.key}
                      </span>
                      <span className="ws-inbox-hint">
                        {isBusy ? (
                          <Loader2
                            size={12}
                            className="rp-spin"
                            aria-hidden="true"
                          />
                        ) : variant === "admin" ? (
                          "Lọc mẫu"
                        ) : (
                          "Mở mẫu"
                        )}
                      </span>
                    </div>
                    {item.reason.trim() && (
                      <p className="ws-inbox-reason">{item.reason}</p>
                    )}
                  </div>
                </button>
              );
            })}

            {!visibleItems.length && (
              <div className="ws-empty">
                <Inbox aria-hidden="true" />
                <span>
                  {tab === "unread"
                    ? "Không có thông báo chưa đọc."
                    : "Chưa có thông báo nào."}
                </span>
              </div>
            )}
          </div>
        </Popover.Content>
      </Popover.Root>

      {toasts.length > 0 &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="ws-toast-stack"
            role="status"
            aria-live="polite"
            aria-label="Thông báo mới"
          >
            {toasts.map(({ item }) => {
              const meta = getActionMeta(item.action);
              return (
                <div
                  key={item.id}
                  className={
                    "ws-toast" +
                    (meta.tone !== "neutral" ? " is-" + meta.tone : "")
                  }
                >
                  <button
                    type="button"
                    className="ws-toast-body"
                    onClick={() => void handleSelect(item, true)}
                  >
                    <div className="ws-toast-head">
                      <span className="ws-toast-title">{meta.label}</span>
                      <span className="ws-toast-key">{item.key}</span>
                    </div>
                    {item.reason.trim() ? (
                      <span className="ws-toast-reason">{item.reason}</span>
                    ) : (
                      <span className="ws-toast-reason">
                        {variant === "admin"
                          ? "Nhấn để lọc mẫu trong bảng phân công"
                          : "Nhấn để mở mẫu an toàn"}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    className="ws-toast-close"
                    aria-label="Đóng thông báo"
                    onClick={() => dismissToast(item.id)}
                  >
                    <X aria-hidden="true" />
                  </button>
                </div>
              );
            })}
          </div>,
          document.body,
        )}
    </>
  );
}
