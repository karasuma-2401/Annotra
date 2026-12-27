import React, { useState, useRef, useEffect } from "react";

import { type Task, type Draft, type SaveIssue } from "./types";

import { base, type Box, orderSides, Viewer, colors } from "./Viewer";

import { identity, request } from "../../shared/session";

import { api, ApiError } from "./api";

import {
  getCachedImage,
  loadImage,
  pinTaskImages,
  prefetchTaskImages,
  unpinTaskImages,
} from "./imageCache";

import { get, del, set } from "idb-keyval";

import { download } from "../../shared/download";

import {
  Loader2,
  AlertCircle,
  PanelLeft,
  MousePointer2,
  SquareDashed,
  Hand,
  Undo2,
  Redo2,
  Grid3X3,
  Eye,
  Link2,
  RotateCcw,
  History,
  Play,
  Pause,
  HelpCircle,
  X,
  Check,
  Minimize,
  Maximize,
  PanelRight,
  Bell,
  Download,
  ChevronLeft,
  ChevronRight,
  ArrowRight,
  Copy,
  Trash2,
} from "lucide-react";

import { Tool } from "../../shared/Tool";

import { Tooltip, Popover, Button } from "@radix-ui/themes";

import { WorkflowDialog } from "../workflow/WorkflowDialog";

type Props = {
  current: string;
  project: string;
  sides?: string[];
  prefetch?: { id: string; sides?: string[] }[];
  right: boolean;
  left: boolean;
  modalOpen: boolean;
  fullscreen: boolean;
  toggleFullscreen: () => void;
  idx: number;
  total: number;
  flush: React.MutableRefObject<() => Promise<boolean>>;
  toggle: () => void;
  inspector: () => void;
  prev: () => void;
  next: () => void;
  done: () => Promise<void>;
  onDraftSaved?: () => void;
  onWorkflowDone: () => Promise<boolean>;
};

export function Editor(p: Props) {
  const [t, T] = useState<Task>();
  const [d, D] = useState<Draft>();
  const [urls, U] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const side of p.sides ?? []) {
      const hit = getCachedImage(p.project, identity.name, p.current, side);
      if (hit) initial[side] = hit;
    }
    return initial;
  });
  const [msg, M] = useState("Đang tải…");
  const [locked, lock] = useState(false);
  const [busy, B] = useState(false);
  const [sel, S] = useState("");
  const [mode, modeSet] = useState("select");
  const [cls, C] = useState("");
  const [grid, G] = useState(false);
  const [show, H] = useState(true);
  const [sync, Y] = useState(true);
  const [focus, Z] = useState("");
  const [cam, V] = useState<Record<string, typeof base>>({});
  const [prompt, P] = useState("");
  const [paused, A] = useState(false);
  const [seconds, tick] = useState(0);
  const [saveIssue, setSaveIssue] = useState<SaveIssue | null>(null);
  const [confirmReload, setConfirmReload] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [hasDirty, setHasDirty] = useState(false);
  const [workflowOpen, setWorkflowOpen] = useState(false);
  const [isOffline, setIsOffline] = useState(
    () => typeof navigator !== "undefined" && navigator.onLine === false,
  );

  const hist = useRef<Draft[]>([]);
  const future = useRef<Draft[]>([]);
  const rev = useRef(0);
  const latest = useRef<Draft | undefined>(undefined);
  const dirty = useRef(false);
  const saving = useRef<Promise<boolean> | null>(null);
  const start = useRef(Date.now());
  const pause = useRef(0);
  const duration = useRef(0);
  const liveRef = useRef(true);
  const saveIssueRef = useRef<SaveIssue | null>(null);
  const reloadingRef = useRef(false);
  const urlsRef = useRef<Record<string, string>>({});
  const workflowTriggerRef = useRef<HTMLButtonElement | null>(null);

  function setIssue(next: SaveIssue | null) {
    saveIssueRef.current = next;
    setSaveIssue(next);
  }

  function setReloadingState(next: boolean) {
    reloadingRef.current = next;
    setReloading(next);
  }

  const cache = [p.project, identity.name, p.current].join("/");
  const path = "/task/" + encodeURIComponent(p.current);

  function elapsed() {
    return (
      duration.current + ((pause.current || Date.now()) - start.current) / 1000
    );
  }

  useEffect(() => {
    let live = true;
    liveRef.current = true;
    const pinnedSides = new Set<string>(p.sides ?? []);
    if (pinnedSides.size) {
      pinTaskImages(p.project, identity.name, p.current, [...pinnedSides]);
    }
    const imageJobs = new Map<string, Promise<string>>();

    function ensureSide(side: string): Promise<string> {
      pinnedSides.add(side);
      let job = imageJobs.get(side);
      if (!job) {
        job = loadImage(p.project, identity.name, p.current, side, true);
        imageJobs.set(side, job);
      }
      return job;
    }

    // Start downloading known sides in parallel with task metadata at t=0.
    for (const side of p.sides ?? []) {
      void ensureSide(side)
        .then((url) => {
          if (!live) return;
          urlsRef.current = { ...urlsRef.current, [side]: url };
          U((prev) => (prev[side] === url ? prev : { ...prev, [side]: url }));
        })
        .catch(() => {});
    }

    (async () => {
      const [task, backup] = await Promise.all([
        api(path) as Promise<Task>,
        get(cache).catch(() => undefined),
      ]);
      if (!live) return;

      const taskSides = Object.keys(task.sizes);
      const sideJobs = taskSides.map((side) =>
        ensureSide(side).then((url) => {
          if (!live) return;
          urlsRef.current = { ...urlsRef.current, [side]: url };
          U((prev) => (prev[side] === url ? prev : { ...prev, [side]: url }));
        }),
      );

      rev.current = task.rev;
      let data = task.data;
      if (backup && !task.final) {
        if (backup.rev === task.rev && confirm("Khôi phục bản nháp cục bộ?")) {
          data = backup.data;
          dirty.current = true;
        } else if (
          backup.rev !== task.rev &&
          confirm("Có bản cục bộ khác phiên bản. Tải bản này để đối chiếu?")
        ) {
          download(backup, "recovery");
        }
      }

      if (data.revealed) {
        if (typeof task.instruction === "string") {
          P(task.instruction);
        } else {
          void api("/instruction/" + encodeURIComponent(p.current))
            .then((text) => {
              if (live) P(text);
            })
            .catch(() => {});
        }
      }

      // Render workspace & boxes immediately without waiting for heavy PNG transfers.
      T(task);
      D(data);
      latest.current = data;
      setHasDirty(dirty.current);
      C(task.classes[0] || "");
      S(data.boxes.find((o) => o.decision !== "rejected")?.id || "");
      lock(task.final);
      duration.current = data.seconds;
      start.current = Date.now();
      tick(data.seconds);
      M(task.final ? "Đã nộp" : dirty.current ? "Đã phục hồi" : "Đã tải");

      await Promise.all(sideJobs);
      if (live && p.prefetch?.length) {
        prefetchTaskImages(p.project, identity.name, p.prefetch);
      }
    })().catch((e) => {
      if (live) M((e as Error).message);
    });

    const warn = (e: BeforeUnloadEvent) => {
      if (dirty.current || saving.current || saveIssueRef.current !== null) {
        e.preventDefault();
        e.returnValue = true;
      }
    };
    const onOffline = () => setIsOffline(true);
    const onOnline = () => setIsOffline(false);
    window.addEventListener("beforeunload", warn);
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    return () => {
      live = false;
      liveRef.current = false;
      window.removeEventListener("beforeunload", warn);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
      unpinTaskImages(p.project, identity.name, p.current, [...pinnedSides]);
      urlsRef.current = {};
    };
  }, []);

  async function save(submit = false, force = false): Promise<boolean> {
    if (!latest.current || locked) return true;
    if (reloadingRef.current) return false;
    if (saveIssueRef.current?.kind === "conflict") return false;
    if (saving.current) {
      if (!(await saving.current)) return false;
      return save(submit, force);
    }
    if (!dirty.current && !submit && !force) return true;
    const snapshot = latest.current;
    const body = { ...snapshot, seconds: elapsed() };
    M("Đang lưu…");
    const job = (async () => {
      try {
        rev.current = await api(
          path + "?rev=" + rev.current + "&submit=" + submit,
          body,
        );
        if (snapshot === latest.current) {
          dirty.current = false;
          if (liveRef.current) setHasDirty(false);
          await del(cache).catch(() => M("Kiểm tra nháp cục bộ"));
        } else {
          await set(cache, {
            rev: rev.current,
            data: { ...latest.current, seconds: elapsed() },
          }).catch(() => M("Không lưu được nháp cục bộ"));
        }
        if (liveRef.current) {
          setConfirmReload(false);
          setIssue(null);
          M(submit ? "Đã nộp" : "Đã lưu · v" + rev.current);
          if (!submit) p.onDraftSaved?.();
        }
        return true;
      } catch (e) {
        if (
          latest.current &&
          (dirty.current || (e instanceof ApiError && e.status === 409))
        ) {
          set(cache, {
            rev: rev.current,
            data: { ...latest.current, seconds: elapsed() },
          }).catch(() => {});
        }
        if (liveRef.current) {
          if (e instanceof ApiError && e.status === 409) {
            setConfirmReload(false);
            setIssue({
              kind: "conflict",
              detail: e.detail,
              submit,
            });
            M("Xung đột phiên bản (409)");
          } else if (e instanceof ApiError) {
            setIssue({
              kind: "error",
              status: e.status,
              detail: e.message,
              submit,
            });
            M(e.message);
          } else {
            const offlineNow =
              typeof navigator !== "undefined" && navigator.onLine === false;
            setIsOffline(offlineNow);
            setIssue({
              kind: "network",
              detail: "",
              submit,
            });
            M(offlineNow ? "Chưa lưu · Ngoại tuyến" : "Chưa lưu · Lỗi kết nối");
          }
        }
        return false;
      } finally {
        saving.current = null;
      }
    })();
    saving.current = job;
    return job;
  }

  async function retrySave() {
    if (locked || busy || reloadingRef.current || saving.current) return;
    const issue = saveIssueRef.current;
    if (!issue || issue.kind === "conflict") return;
    setRetrying(true);
    try {
      if (issue.submit && !dirty.current && !paused) {
        await submit();
      } else {
        await save(false, true);
      }
    } finally {
      if (liveRef.current) setRetrying(false);
    }
  }

  async function reloadServer(successMessage?: string): Promise<boolean> {
    if (reloadingRef.current || saving.current) return false;
    setReloadingState(true);
    M(successMessage ? "Đang cập nhật mẫu…" : "Đang tải bản máy chủ…");
    try {
      const task: Task = await api(path);
      const nextAssets: Record<string, string> = { ...urlsRef.current };
      const missingSides = Object.keys(task.sizes).filter(
        (side) => !nextAssets[side],
      );
      if (missingSides.length) {
        const fetched = await Promise.all(
          missingSides.map(async (side) => [
            side,
            await loadImage(p.project, identity.name, p.current, side, true),
          ]),
        );
        for (const [side, url] of fetched) {
          nextAssets[side] = url;
        }
      }
      let nextPrompt = "";
      if (task.data.revealed) {
        nextPrompt =
          typeof task.instruction === "string"
            ? task.instruction
            : await api("/instruction/" + encodeURIComponent(p.current));
      }
      if (!liveRef.current) {
        return false;
      }
      if (missingSides.length) {
        urlsRef.current = nextAssets;
        U(nextAssets);
      }
      rev.current = task.rev;
      hist.current = [];
      future.current = [];
      dirty.current = false;
      setHasDirty(false);
      latest.current = task.data;
      await del(cache).catch(() => {});
      T(task);
      D(task.data);
      P(nextPrompt);
      C(task.classes[0] || "");
      S(task.data.boxes.find((o) => o.decision !== "rejected")?.id || "");
      if (focus && !(focus in task.sizes)) Z("");
      lock(task.final);
      duration.current = task.data.seconds;
      start.current = Date.now();
      pause.current = 0;
      A(false);
      tick(task.data.seconds);
      setConfirmReload(false);
      setIssue(null);
      M(
        successMessage
          ? successMessage + (task.final ? " · Đã khóa" : " · v" + task.rev)
          : task.final
            ? "Đã nộp"
            : "Đã tải bản máy chủ · v" + task.rev,
      );
      return true;
    } catch (e) {
      if (!liveRef.current) return false;
      setConfirmReload(false);
      const errText =
        e instanceof ApiError
          ? e.message
          : typeof navigator !== "undefined" && navigator.onLine === false
            ? "Đang ngoại tuyến"
            : "Lỗi kết nối";
      const prev = saveIssueRef.current;
      if (prev?.kind === "conflict") {
        setIssue({
          kind: "conflict",
          detail: prev.detail,
          submit: prev.submit,
          reloadError: "Chưa tải được bản máy chủ (" + errText + ")",
        });
        M("Xung đột phiên bản (409)");
      } else {
        T(undefined);
        D(undefined);
        latest.current = undefined;
        dirty.current = false;
        setHasDirty(false);
        setIssue(null);
        M(
          (successMessage
            ? successMessage + " thành công, nhưng chưa tải lại được mẫu"
            : "Chưa tải được bản máy chủ") +
            " (" +
            errText +
            ").",
        );
      }
      return false;
    } finally {
      if (liveRef.current) setReloadingState(false);
    }
  }

  async function openWorkflow(trigger: HTMLButtonElement | null) {
    if (busy || reloadingRef.current) return;
    workflowTriggerRef.current = trigger;
    if (
      !locked &&
      (dirty.current || saving.current) &&
      saveIssueRef.current?.kind !== "conflict"
    ) {
      await save();
    }
    if (liveRef.current) setWorkflowOpen(true);
  }

  function closeWorkflow() {
    setWorkflowOpen(false);
    const trigger = workflowTriggerRef.current;
    workflowTriggerRef.current = null;
    if (trigger && trigger.isConnected) {
      window.requestAnimationFrame(() => trigger.focus());
    }
  }

  p.flush.current = async () => {
    if (busy || reloadingRef.current) return false;
    if (saveIssueRef.current?.kind === "conflict") return false;
    do {
      if (!(await save())) return false;
    } while (dirty.current && !locked);
    return true;
  };

  useEffect(() => {
    if (!d || locked || busy || saveIssue || !dirty.current) return;
    const id = setTimeout(() => void save(), 500);
    return () => clearTimeout(id);
  }, [d, locked, busy, saveIssue]);

  useEffect(() => {
    if (!d || locked || busy) return;
    const id = setInterval(() => tick(elapsed()), 1000);
    return () => clearInterval(id);
  }, [!!d, locked]);

  function change(data: Draft, record = true) {
    if (!d || locked || busy || paused || reloadingRef.current) return;
    if (record) {
      hist.current = [...hist.current.slice(-69), d];
      future.current = [];
    }
    latest.current = data;
    dirty.current = true;
    setHasDirty(true);
    D(data);
    if (
      saveIssueRef.current?.kind === "error" &&
      saveIssueRef.current.status !== 401
    ) {
      setIssue(null);
    }
    if (!saveIssueRef.current) {
      M("Chưa đồng bộ");
    }
    set(cache, {
      rev: rev.current,
      data: { ...data, seconds: elapsed() },
    }).catch(() => M("Không lưu được nháp cục bộ"));
  }

  function undo(back = true) {
    if (!d || locked || busy || paused || reloadingRef.current) return;
    const stack = back ? hist : future;
    const other = back ? future : hist;
    const value = stack.current.pop();
    if (value) {
      other.current.push(d);
      change(value, false);
    }
  }

  function togglePause() {
    if (locked || busy) return;
    if (paused) {
      const gap = Date.now() - pause.current;
      if (gap > 120000) start.current += gap;
      pause.current = 0;
    } else {
      pause.current = Date.now();
    }
    A(!paused);
  }

  async function submit() {
    if (
      locked ||
      busy ||
      paused ||
      reloadingRef.current ||
      saveIssueRef.current?.kind === "conflict"
    )
      return;
    B(true);
    try {
      if ((await save()) && (await save(true))) {
        lock(true);
        await p.done();
      }
    } catch (e) {
      M(String(e));
    } finally {
      B(false);
    }
  }

  const o = d?.boxes.find((b) => b.id === sel);

  function patch(values: Partial<Box>) {
    if (!d || !o) return;
    const updated = { ...o, ...values };
    if (("cls" in values || "xy" in values) && o.source !== null) {
      updated.decision = "modified";
    }
    if (updated.new !== "false" || (values.cls && values.cls !== o.cls)) {
      updated.match = "";
    }
    change({ ...d, boxes: d.boxes.map((b) => (b === o ? updated : b)) });
  }

  function edit(side: string, id: string, xy: number[]) {
    if (!d || !t) return;
    if (id) {
      const b = d.boxes.find((box) => box.id === id);
      if (b) {
        change({
          ...d,
          boxes: d.boxes.map((v) =>
            v === b
              ? {
                  ...b,
                  xy,
                  decision: b.source === null ? "manual" : "modified",
                }
              : v,
          ),
        });
      }
      return;
    }
    const key = side + "-" + crypto.randomUUID();
    const newBox: Box = {
      side,
      id: key,
      xy,
      cls,
      source: null,
      decision: "manual",
      new: "",
      valid: "",
      occ: "",
      match: "",
      notes: "",
    };
    change({ ...d, boxes: [...d.boxes, newBox] });
    S(key);
    modeSet("select");
    H(true);
  }

  function remove() {
    if (d && o) {
      if (o.source !== null) patch({ decision: "rejected" });
      else change({ ...d, boxes: d.boxes.filter((b) => b !== o) });
      S("");
    }
  }

  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        !t ||
        !d ||
        workflowOpen ||
        p.modalOpen ||
        e.defaultPrevented ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement ||
        (e.target instanceof HTMLElement &&
          !!e.target.closest("dialog, .ws-inbox-popover"))
      ) {
        return;
      }
      const k = e.key.toLowerCase();
      if (e.metaKey || e.altKey) return;
      if (e.key === "?" && !e.ctrlKey) {
        e.preventDefault();
        setHelpOpen((open) => !open);
        return;
      }
      if (e.ctrlKey) {
        if (k === "enter") void submit();
        else if (k === "z" || k === "y") undo(k === "z" && !e.shiftKey);
        else return;
        e.preventDefault();
        return;
      }
      if (k === "b") {
        modeSet("draw");
        H(true);
      }
      if (k === "v") modeSet("select");
      if (k === "g") G(!grid);
      if (k === "h") H(!show);
      if (k === "escape") {
        if (helpOpen) return;
        if (focus || sel || mode !== "select") {
          Z("");
          S("");
          modeSet("select");
        } else if (p.fullscreen) {
          p.toggleFullscreen();
        }
      }
      if (k === "delete") remove();
      if (/^[1-5]$/.test(k)) {
        const pickedCls = t.classes[+k - 1];
        if (pickedCls) {
          C(pickedCls);
          if (o && mode === "select") patch({ cls: pickedCls });
        }
      }
      if (k === "f" && t.sizes.before && t.sizes.after) {
        Z(focus === "after" ? "before" : "after");
      }
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });

  if (!t || !d) {
    const isInitialLoad = msg === "Đang tải…";
    return (
      <div
        className={"center-state" + (!isInitialLoad ? " is-error" : "")}
        role={isInitialLoad ? "status" : "alert"}
      >
        {isInitialLoad ? (
          <Loader2 size={18} className="rp-spin" />
        ) : (
          <AlertCircle size={20} />
        )}
        <p>{msg}</p>
        {!isInitialLoad && (
          <button
            type="button"
            className="nav-btn"
            onClick={() => location.reload()}
          >
            Thử lại
          </button>
        )}
      </div>
    );
  }

  const frozen = locked || busy || paused || reloading;
  const sides = orderSides(t.sizes);
  const real = !!t.sizes.real;
  const paired = !!(t.sizes.before && t.sizes.after);
  const taskNotice = (t.notice || "").trim();
  const hasUnsaved =
    !locked && (hasDirty || !!saving.current || saveIssue !== null);
  const unsavedWarning = hasUnsaved
    ? saveIssue?.kind === "conflict"
      ? "Đang có xung đột phiên bản (HTTP 409) với thay đổi cục bộ chưa lưu. Hãy tải nháp hoặc xử lý xung đột trước khi thực hiện thao tác phiên bản."
      : "Đang có chỉnh sửa chưa lưu lên máy chủ. Hãy lưu nháp trước khi thực hiện thao tác phiên bản."
    : undefined;

  function view(side: string, v: typeof base) {
    V(
      sync
        ? Object.fromEntries(sides.map((s) => [s, v]))
        : { ...cam, [side]: v },
    );
  }

  const pending = d.boxes.filter((b) => b.decision === "pending").length;
  const activeBoxes = d.boxes.filter((b) => b.decision !== "rejected");
  const completeBoxes = activeBoxes.filter(
    (b) => !!b.cls && !!b.valid && !!b.occ && (b.side !== "after" || !!b.new),
  ).length;
  const conclusionReady = real ? !!d.view : d.revealed && !!d.status;
  const shortcuts: { keys: string[]; label: string }[] = [
    { keys: ["V"], label: "Chế độ chọn khung" },
    { keys: ["B"], label: "Chế độ vẽ khung (bật hiện khung)" },
    { keys: ["1–5"], label: "Chọn lớp; đổi lớp khung đang chọn" },
    { keys: ["G"], label: "Bật / tắt lưới 3×3" },
    { keys: ["H"], label: "Ẩn / hiện khung gán nhãn" },
    ...(paired
      ? [{ keys: ["F"], label: "Phóng riêng luân phiên TRƯỚC / SAU" }]
      : []),
    { keys: ["Delete"], label: "Xóa khung vẽ tay hoặc loại gợi ý" },
    { keys: ["Esc"], label: "Thoát phóng riêng, bỏ chọn, về chế độ Chọn" },
    { keys: ["Ctrl", "Z"], label: "Hoàn tác" },
    { keys: ["Ctrl", "Y"], label: "Làm lại (hoặc Ctrl + Shift + Z)" },
    { keys: ["Ctrl", "Enter"], label: "Nộp & tiếp" },
    { keys: ["?"], label: "Mở / đóng bảng phím tắt & hướng dẫn" },
    { keys: ["Cuộn chuột"], label: "Thu phóng tại vị trí con trỏ" },
    { keys: ["Shift + kéo"], label: "Kéo ảnh (hoặc dùng nút giữa chuột)" },
  ];
  const checklist: {
    done: boolean;
    tone: "ok" | "warn" | "neutral";
    title: string;
    badge: string;
    detail: string;
  }[] = [
    {
      done: pending === 0,
      tone: pending === 0 ? "ok" : "warn",
      title: "Duyệt khung gợi ý",
      badge: pending === 0 ? "0 chờ" : `${pending} chờ`,
      detail: "Giữ, chỉnh sửa hoặc loại hết khung trạng thái Chờ.",
    },
    {
      done: activeBoxes.length > 0 && completeBoxes === activeBoxes.length,
      tone:
        activeBoxes.length === 0
          ? "neutral"
          : completeBoxes === activeBoxes.length
            ? "ok"
            : "warn",
      title: "Thuộc tính khung giữ lại",
      badge: activeBoxes.length
        ? `${completeBoxes}/${activeBoxes.length}`
        : "0 khung",
      detail: real
        ? "Kiểm tra Lớp, Đối tượng cứu hộ và Che khuất cho từng khung."
        : "Kiểm tra Lớp, Đối tượng cứu hộ, Che khuất; với ảnh SAU chọn Nguồn gốc và Liên kết Before nếu Có sẵn.",
    },
    {
      done: d.scanned,
      tone: d.scanned ? "ok" : "warn",
      title: "Rà soát toàn bộ ảnh",
      badge: d.scanned ? "Đã đánh dấu" : "Chưa",
      detail: real
        ? 'Đánh dấu ô "Đã rà toàn bộ ảnh" trong mục Kết luận.'
        : 'Đánh dấu ô "Đã rà toàn bộ hai ảnh" trong mục Kết luận.',
    },
    {
      done: conclusionReady,
      tone: conclusionReady ? "ok" : "warn",
      title: "Hoàn tất mục Kết luận",
      badge: conclusionReady
        ? "Đã chọn"
        : !real && !d.revealed
          ? "Chưa mở"
          : "Chưa chọn",
      detail: real
        ? 'Chọn mục "Góc nhìn" cho mẫu ảnh thật.'
        : 'Nhấn "Xem yêu cầu & kết luận", đọc yêu cầu và chọn "Kết quả sinh".',
    },
    ...(t.step === "reviewed"
      ? [
          {
            done: !!d.reason.trim(),
            tone: d.reason.trim() ? ("ok" as const) : ("neutral" as const),
            title: "Lý do chỉnh sửa bước 2",
            badge: d.reason.trim() ? "Đã ghi" : "Khi sửa",
            detail:
              'Điền ô "Kết luận / lý do sửa bước 2" nếu có thay đổi so với bước 1.',
          },
        ]
      : []),
    {
      done: !saveIssue,
      tone: !saveIssue ? "ok" : "warn",
      title: "Đồng bộ trước khi nộp",
      badge: !saveIssue ? "Sẵn sàng" : "Cần xử lý",
      detail:
        'Kiểm tra thanh trạng thái không còn lỗi lưu hoặc xung đột phiên bản rồi nhấn "Nộp & tiếp".',
    },
  ];
  const timerText =
    Math.floor(seconds / 60) +
    ":" +
    String(Math.floor(seconds % 60)).padStart(2, "0");
  const checklistDone = checklist.filter((item) => item.done).length;
  const checklistTotal = checklist.length;
  const checklistAllDone = checklistDone === checklistTotal;
  const modeMeta =
    mode === "draw"
      ? { label: "Vẽ khung", key: "B", Icon: SquareDashed }
      : mode === "pan"
        ? { label: "Kéo ảnh", key: "Shift", Icon: Hand }
        : { label: "Chọn khung", key: "V", Icon: MousePointer2 };
  const zoomPercent = Math.round((cam[focus || sides[0]] || base).z * 100);
  const msgClass =
    saveIssue?.kind === "conflict" ||
    saveIssue?.kind === "error" ||
    msg.includes("Error")
      ? "is-error"
      : saveIssue?.kind === "network" ||
          msg === "Chưa đồng bộ" ||
          msg.includes("Không lưu")
        ? "is-unsynced"
        : msg.startsWith("Đã lưu") ||
            msg.startsWith("Đã tải bản máy chủ") ||
            msg === "Đã nộp"
          ? "is-saved"
          : "";

  const field = (
    title: string,
    value: string,
    opts: string[],
    on: (v: string) => void,
    names = opts,
  ) => (
    <label className="field">
      <span>{title}</span>
      <select value={value} onChange={(e) => on(e.target.value)}>
        <option value="">Chọn…</option>
        {opts.map((v, i) => (
          <option value={v} key={v}>
            {names[i]}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <>
      <article className="editor-column">
        <div className="editor-bar">
          <div className="editor-meta">
            <Tool
              icon={<PanelLeft />}
              label={
                p.left ? "Ẩn danh sách phân công" : "Hiện danh sách phân công"
              }
              active={p.left}
              click={p.toggle}
            />
            <strong className="task-id" title={t.id}>
              {t.id}
            </strong>
            <span className="meta-tag">{t.ontology}</span>
            <small className="meta-step">
              {t.step === "reviewed"
                ? "Bước 2"
                : t.step === "step1"
                  ? "Bước 1"
                  : "Độc lập"}
            </small>
            {locked && <span className="meta-locked">Đã khóa</span>}
          </div>

          <div className="tool-deck">
            <div
              className="tool-group is-modes"
              role="group"
              aria-label="Công cụ tương tác"
            >
              {(["select", "draw", "pan"] as const).map((m, i) => (
                <Tool
                  key={m}
                  label={
                    [
                      "Chọn & chỉnh sửa khung",
                      "Vẽ khung mới",
                      "Di chuyển ảnh (hoặc giữ Shift + kéo)",
                    ][i]
                  }
                  shortcut={["V", "B", "Shift"][i]}
                  icon={[<MousePointer2 />, <SquareDashed />, <Hand />][i]}
                  active={mode === m}
                  click={() => {
                    modeSet(m);
                    if (m === "draw") {
                      H(true);
                      S("");
                    }
                  }}
                />
              ))}
            </div>

            <div
              className="tool-group is-history"
              role="group"
              aria-label="Lịch sử thao tác"
            >
              <Tool
                icon={<Undo2 />}
                label="Hoàn tác thao tác"
                shortcut="Ctrl+Z"
                click={() => undo()}
                disabled={!hist.current.length || frozen}
              />
              <Tool
                icon={<Redo2 />}
                label="Làm lại thao tác"
                shortcut="Ctrl+Y"
                click={() => undo(false)}
                disabled={!future.current.length || frozen}
              />
            </div>

            <div
              className="tool-group is-view"
              role="group"
              aria-label="Hiển thị và thu phóng"
            >
              <Tool
                icon={<Grid3X3 />}
                active={grid}
                label={
                  grid ? "Tắt lưới căn chỉnh 3×3" : "Bật lưới căn chỉnh 3×3"
                }
                shortcut="G"
                click={() => G(!grid)}
              />
              <Tool
                icon={<Eye />}
                active={show}
                label={show ? "Ẩn khung gán nhãn" : "Hiện khung gán nhãn"}
                shortcut="H"
                click={() => H(!show)}
              />
              <Tool
                icon={<Link2 />}
                active={sync}
                label={
                  sync
                    ? "Tắt đồng bộ thu phóng hai ảnh"
                    : "Đồng bộ thu phóng hai ảnh"
                }
                click={() => {
                  if (!sync) {
                    V(
                      Object.fromEntries(
                        sides.map((s) => [s, cam[focus || sides[0]] || base]),
                      ),
                    );
                  }
                  Y(!sync);
                }}
              />
              <span className="ws-toolbar-sep" aria-hidden="true" />
              <Tool
                icon={<RotateCcw />}
                label="Đặt lại thu phóng vừa khung"
                click={() => V({})}
              />
              <Tooltip content="Tỷ lệ thu phóng hiện tại · Cuộn chuột để thu phóng">
                <span className="zoom-readout">{zoomPercent}%</span>
              </Tooltip>
            </div>
          </div>

          <div className="editor-right-controls">
            <Tooltip
              content={
                locked
                  ? "Phiên bản · Thu hồi hoặc gửi yêu cầu mở khóa"
                  : "Lịch sử phiên bản & thao tác quy trình"
              }
            >
              <button
                type="button"
                className={
                  "editor-wf-btn" +
                  (taskNotice ? " has-notice" : locked ? " is-locked" : "")
                }
                aria-haspopup="dialog"
                disabled={busy || reloading}
                onClick={(e) => void openWorkflow(e.currentTarget)}
              >
                <History aria-hidden="true" />
                <span>Phiên bản</span>
                {taskNotice && (
                  <span className="wf-btn-dot" aria-hidden="true" />
                )}
              </button>
            </Tooltip>

            <div
              className="ws-ctrl-group"
              role="group"
              aria-label="Thời gian thực hiện"
            >
              <Tooltip content="Thời gian thực hiện mẫu hiện tại">
                <span
                  className={"timer-readout" + (paused ? " is-paused" : "")}
                >
                  {timerText}
                </span>
              </Tooltip>
              <Tool
                icon={paused ? <Play /> : <Pause />}
                label={paused ? "Tiếp tục tính giờ" : "Tạm dừng tính giờ"}
                disabled={locked || busy}
                click={togglePause}
              />
            </div>

            <div
              className="tool-group is-utility"
              role="group"
              aria-label="Trợ giúp và bố cục"
            >
              <Popover.Root open={helpOpen} onOpenChange={setHelpOpen}>
                <Tooltip
                  content={
                    <span className="ws-tip">
                      <span>Phím tắt & danh sách kiểm tra</span>
                      <kbd className="ws-tip-kbd">?</kbd>
                    </span>
                  }
                >
                  <span className="ws-tooltip-wrap">
                    <Popover.Trigger>
                      <button
                        type="button"
                        aria-label="Phím tắt & hướng dẫn (?)"
                        className={"icon-btn" + (helpOpen ? " active" : "")}
                      >
                        <HelpCircle />
                      </button>
                    </Popover.Trigger>
                  </span>
                </Tooltip>
                <Popover.Content
                  align="end"
                  side="bottom"
                  sideOffset={8}
                  collisionPadding={12}
                  className="help-popover"
                >
                  <div className="help-head">
                    <div>
                      <h4>Phím tắt & hướng dẫn</h4>
                      <small>
                        Đối chiếu phím thực tế và danh sách kiểm tra trước khi
                        nộp
                      </small>
                    </div>
                    <Popover.Close>
                      <button
                        type="button"
                        className="icon-btn help-close"
                        aria-label="Đóng"
                        title="Đóng (Esc)"
                      >
                        <X />
                      </button>
                    </Popover.Close>
                  </div>
                  <div className="help-grid">
                    <section className="help-section">
                      <h5>Phím tắt & thao tác</h5>
                      <ul className="shortcut-list">
                        {shortcuts.map((item) => (
                          <li
                            key={item.keys.join("+")}
                            className="shortcut-row"
                          >
                            <span className="shortcut-keys">
                              {item.keys.map((part, idx) => (
                                <React.Fragment key={part}>
                                  {idx > 0 && (
                                    <span className="key-plus">+</span>
                                  )}
                                  <kbd>{part}</kbd>
                                </React.Fragment>
                              ))}
                            </span>
                            <span className="shortcut-label">{item.label}</span>
                          </li>
                        ))}
                      </ul>
                    </section>
                    <section className="help-section">
                      <h5>Kiểm tra trước khi nộp</h5>
                      <ul className="checklist">
                        {checklist.map((item) => (
                          <li
                            key={item.title}
                            className={
                              "checklist-item is-" +
                              item.tone +
                              (item.done ? " is-done" : "")
                            }
                          >
                            <span className="checklist-mark" aria-hidden="true">
                              {item.done ? <Check /> : null}
                            </span>
                            <div className="checklist-copy">
                              <div className="checklist-top">
                                <strong>{item.title}</strong>
                                <span
                                  className={"checklist-badge is-" + item.tone}
                                >
                                  {item.badge}
                                </span>
                              </div>
                              <p>{item.detail}</p>
                            </div>
                          </li>
                        ))}
                      </ul>
                    </section>
                  </div>
                </Popover.Content>
              </Popover.Root>
              <Tool
                icon={p.fullscreen ? <Minimize /> : <Maximize />}
                label={
                  p.fullscreen
                    ? "Thoát chế độ toàn màn hình"
                    : "Mở chế độ toàn màn hình"
                }
                shortcut={p.fullscreen ? "Esc" : undefined}
                active={p.fullscreen}
                click={p.toggleFullscreen}
              />
              <Tool
                icon={<PanelRight />}
                label={p.right ? "Ẩn bảng thuộc tính" : "Hiện bảng thuộc tính"}
                active={p.right}
                click={p.inspector}
              />
            </div>
          </div>
        </div>

        {taskNotice && (
          <div className="task-notice" role="status" aria-live="polite">
            <div className="task-notice-body">
              <Bell aria-hidden="true" />
              <span className="task-notice-label">Thông báo</span>
              <span className="task-notice-text">{taskNotice}</span>
            </div>
            <button
              type="button"
              className="task-notice-btn"
              aria-haspopup="dialog"
              disabled={busy || reloading}
              onClick={(e) => void openWorkflow(e.currentTarget)}
            >
              <History aria-hidden="true" />
              <span>Xem lịch sử</span>
            </button>
          </div>
        )}

        <div className="stage">
          {paused ? (
            <div className="stage-pause">
              <Pause size={22} />
              <p>Đang nghỉ</p>
              <small>Thời gian đã ghi nhận: {timerText}</small>
              <Button variant="soft" size="2" onClick={togglePause}>
                <Play size={14} />
                Tiếp tục làm việc
              </Button>
            </div>
          ) : (
            sides
              .filter((side) => !focus || focus === side)
              .map((side) => (
                <Viewer
                  key={side}
                  name={side}
                  url={urls[side]}
                  size={t.sizes[side]}
                  boxes={d.boxes.filter(
                    (b) => b.side === side && b.decision !== "rejected",
                  )}
                  selected={sel}
                  classes={t.classes}
                  grid={grid}
                  show={show}
                  focus={!!focus}
                  expand={() => Z(focus ? "" : side)}
                  cam={cam[side] || base}
                  view={(v) => view(side, v)}
                  mode={mode}
                  pick={S}
                  edit={(id, xy) => edit(side, id, xy)}
                  readonly={frozen}
                />
              ))
          )}
        </div>

        <div className="palette-bar">
          <span
            className={"palette-mode-pill is-" + mode}
            title={`Chế độ hiện tại: ${modeMeta.label} (${modeMeta.key})`}
          >
            <modeMeta.Icon size={12} aria-hidden="true" />
            <span>{modeMeta.label}</span>
            <kbd>{modeMeta.key}</kbd>
          </span>
          <div className="palette-items">
            {t.classes.map((c, i) => (
              <button
                type="button"
                key={c}
                className={"palette-btn" + (cls === c ? " chosen" : "")}
                style={
                  {
                    "--cls-color": colors[i] || "#eceff4",
                  } as React.CSSProperties
                }
                onClick={() => {
                  C(c);
                  modeSet("draw");
                  H(true);
                  S("");
                }}
              >
                <span className="palette-swatch" aria-hidden="true" />
                <span className="palette-key">{i + 1}</span> <span>{c}</span>
              </button>
            ))}
          </div>
          <span className="palette-hint">
            {paired
              ? "F: phóng riêng · Cuộn: thu phóng · Shift+kéo: di chuyển"
              : "Cuộn: thu phóng · Shift+kéo: di chuyển"}
          </span>
        </div>

        {saveIssue && (
          <div
            className={
              "save-recovery " +
              (saveIssue.kind === "conflict"
                ? "is-conflict"
                : saveIssue.kind === "network"
                  ? "is-network"
                  : "is-error")
            }
            role="alert"
            aria-live="assertive"
          >
            <div className="save-recovery-body">
              <AlertCircle aria-hidden="true" />
              <span className="save-recovery-text">
                {saveIssue.kind === "conflict"
                  ? confirmReload
                    ? "Xác nhận tải bản máy chủ? Các thay đổi cục bộ chưa lưu sẽ bị thay thế."
                    : saveIssue.reloadError
                      ? "Xung đột phiên bản (HTTP 409) · " +
                        saveIssue.reloadError +
                        " · Bản cục bộ vẫn được giữ."
                      : "Xung đột phiên bản (HTTP 409) · Máy chủ đã có bản mới hơn; bản cục bộ vẫn được giữ."
                  : saveIssue.kind === "network"
                    ? isOffline
                      ? "Đang ngoại tuyến · Đã giữ chỉnh sửa cục bộ, chưa lưu lên máy chủ."
                      : "Lỗi kết nối khi lưu · Đã giữ chỉnh sửa cục bộ."
                    : saveIssue.detail}
              </span>
            </div>

            <div className="save-recovery-actions">
              {saveIssue.kind === "conflict" ? (
                confirmReload ? (
                  <>
                    <button
                      type="button"
                      className="recovery-btn"
                      disabled={reloading}
                      onClick={() => download(d, "draft-" + t.id)}
                    >
                      <Download />
                      <span>Tải nháp</span>
                    </button>
                    <button
                      type="button"
                      className="recovery-btn"
                      disabled={reloading}
                      onClick={() => setConfirmReload(false)}
                    >
                      <span>Hủy</span>
                    </button>
                    <button
                      type="button"
                      className="recovery-btn is-danger"
                      disabled={reloading}
                      onClick={() => void reloadServer()}
                    >
                      {reloading ? (
                        <Loader2 className="rp-spin" />
                      ) : (
                        <RotateCcw />
                      )}
                      <span>Xác nhận tải bản máy chủ</span>
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      className="recovery-btn"
                      onClick={() => download(d, "draft-" + t.id)}
                    >
                      <Download />
                      <span>Tải nháp</span>
                    </button>
                    <button
                      type="button"
                      className="recovery-btn is-warn"
                      onClick={() => setConfirmReload(true)}
                    >
                      <RotateCcw />
                      <span>Tải bản máy chủ</span>
                    </button>
                  </>
                )
              ) : (
                <>
                  <button
                    type="button"
                    className="recovery-btn is-primary"
                    disabled={retrying || busy}
                    onClick={() => void retrySave()}
                  >
                    {retrying ? <Loader2 className="rp-spin" /> : <RotateCcw />}
                    <span>Thử lưu lại</span>
                  </button>
                  <button
                    type="button"
                    className="recovery-btn"
                    onClick={() => download(d, "draft-" + t.id)}
                  >
                    <Download />
                    <span>Tải nháp</span>
                  </button>
                </>
              )}
            </div>
          </div>
        )}

        <footer className="editor-footer">
          <div className={"message " + msgClass} role="status">
            <span className="message-text">{msg}</span>
            {!saveIssue && msg.includes("Error") && (
              <button
                type="button"
                className="nav-btn"
                onClick={() => download(d, "draft-" + t.id)}
              >
                Tải nháp
              </button>
            )}
          </div>
          {!locked && (
            <button
              type="button"
              className={
                "footer-readiness" + (checklistAllDone ? " is-ready" : "")
              }
              title="Mở danh sách kiểm tra trước khi nộp (?)"
              aria-expanded={helpOpen}
              onClick={() => setHelpOpen((open) => !open)}
            >
              {checklistAllDone ? (
                <Check size={12} aria-hidden="true" />
              ) : (
                <AlertCircle size={12} aria-hidden="true" />
              )}
              <span>
                Kiểm tra {checklistDone}/{checklistTotal}
              </span>
            </button>
          )}
          <div className="footer-actions">
            <div
              className="footer-nav-group"
              role="group"
              aria-label="Điều hướng mẫu"
            >
              <button
                type="button"
                className="nav-btn"
                disabled={p.idx <= 0 || busy || reloading}
                onClick={p.prev}
              >
                <ChevronLeft />
                <span>Trước</span>
              </button>
              {p.total > 0 && (
                <span
                  className="footer-nav-pos"
                  aria-label={`Mẫu ${p.idx + 1} trên ${p.total}`}
                >
                  {p.idx + 1}/{p.total}
                </span>
              )}
              <button
                type="button"
                className="nav-btn"
                onClick={p.next}
                disabled={busy || reloading || p.idx >= p.total - 1}
              >
                <span>Sau</span>
                <ChevronRight />
              </button>
            </div>
            <Button
              size="2"
              disabled={frozen || saveIssue?.kind === "conflict"}
              onClick={() => void submit()}
            >
              {busy && <Loader2 size={14} className="rp-spin" />}
              {locked ? "Đã nộp" : "Nộp & tiếp"}
              {!busy && <ArrowRight size={15} />}
            </Button>
          </div>
        </footer>
      </article>

      {p.right && (
        <aside className="inspector">
          <div className="panel-head">
            <h3>Đối tượng</h3>
            <span className={"pending-label" + (pending ? " has-pending" : "")}>
              {pending} chờ duyệt
            </span>
          </div>

          {t.run && (
            <div className="run-meta">
              {t.run === "simulated-from-reviewed-boxes"
                ? "Gợi ý mô phỏng · L200"
                : t.run}
            </div>
          )}

          <div className="objects">
            {d.boxes.map((b, i) => {
              const sidePrefix =
                b.side === "before" ? "B" : b.side === "real" ? "R" : "A";
              const sideIndex =
                d.boxes
                  .slice(0, i)
                  .filter((a) => a.side === b.side && a.decision !== "rejected")
                  .length + 1;
              const decisionLabel =
                {
                  accepted: "Giữ",
                  manual: "Vẽ",
                  modified: "Sửa",
                  pending: "Chờ",
                  rejected: "Loại",
                }[b.decision] || b.decision;
              return (
                <button
                  type="button"
                  key={b.id}
                  className={
                    "object-row" +
                    (sel === b.id ? " active" : "") +
                    (b.decision === "rejected" ? " is-rejected" : "")
                  }
                  onClick={() => {
                    S(b.id);
                    modeSet("select");
                    if (focus) Z(b.side);
                  }}
                >
                  <strong
                    className="object-tag"
                    style={{
                      backgroundColor:
                        b.valid === "ambiguous"
                          ? "#cfd5df"
                          : colors[t.classes.indexOf(b.cls)] || "#cfd5df",
                    }}
                  >
                    {sidePrefix}
                    {sideIndex}
                  </strong>
                  <span className="object-cls">{b.cls}</span>
                  <small className={"object-decision " + b.decision}>
                    {decisionLabel}
                  </small>
                </button>
              );
            })}
            {!d.boxes.length && (
              <small className="objects-empty">
                Chọn lớp rồi kéo trên ảnh để vẽ.
              </small>
            )}
          </div>

          <div className="inspector-body">
            <fieldset disabled={frozen}>
              {o ? (
                <div className="inspector-section is-selected-box">
                  <div className="object-actions">
                    {o.source !== null && (
                      <Button
                        variant="soft"
                        size="1"
                        onClick={() =>
                          patch({
                            decision: "accepted",
                            xy: t.proposals[o.source!].xy,
                            cls: t.proposals[o.source!].cls,
                            match: o.match,
                          })
                        }
                      >
                        {o.decision === "modified" ? "Khôi phục" : "Giữ gợi ý"}
                      </Button>
                    )}
                    <Tool
                      icon={<Copy />}
                      label="Sao chép"
                      click={() => edit(o.side, "", o.xy)}
                    />
                    <button
                      type="button"
                      className="danger-btn push"
                      onClick={remove}
                    >
                      <Trash2 />
                      <span>{o.source === null ? "Xóa" : "Loại"}</span>
                    </button>
                  </div>

                  {o.decision !== "rejected" ? (
                    <>
                      {field(
                        "Lớp",
                        o.cls,
                        t.classes,
                        (v) => v && patch({ cls: v }),
                      )}

                      <div className="coords" key={o.id + o.xy.join()}>
                        {o.xy.map((v, i) => (
                          <label className="field" key={i}>
                            <span>{["X₁", "Y₁", "X₂", "Y₂"][i]}</span>
                            <input
                              type="number"
                              defaultValue={v}
                              onBlur={(e) => {
                                const q = [...o.xy];
                                q[i] = Number(e.target.value);
                                const [w, h] = t.sizes[o.side];
                                if (
                                  q[0] >= 0 &&
                                  q[1] >= 0 &&
                                  q[2] <= w &&
                                  q[3] <= h &&
                                  q[2] > q[0] &&
                                  q[3] > q[1]
                                ) {
                                  if (q[i] !== v) patch({ xy: q });
                                } else {
                                  e.target.value = String(v);
                                }
                              }}
                            />
                          </label>
                        ))}
                      </div>

                      {d.boxes.some(
                        (b) =>
                          b !== o &&
                          b.side === o.side &&
                          b.decision !== "rejected" &&
                          String(b.xy) === String(o.xy),
                      ) && (
                        <small className="inline-warn">
                          ⚠ Có khung trùng tọa độ
                        </small>
                      )}

                      {field(
                        "Đối tượng cứu hộ",
                        o.valid,
                        ["true", "false", "ambiguous"],
                        (valid) => patch({ valid }),
                        ["Hợp lệ", "Không hợp lệ", "Ignore · Chưa rõ"],
                      )}

                      {o.side === "after" &&
                        field(
                          "Nguồn gốc",
                          o.new,
                          ["true", "false", "ambiguous"],
                          (v) => patch({ new: v }),
                          ["Mới thêm", "Có sẵn", "Chưa rõ"],
                        )}

                      {o.side === "after" &&
                        o.new === "false" &&
                        field(
                          "Liên kết Before",
                          o.match,
                          d.boxes
                            .filter(
                              (b) =>
                                b.side === "before" &&
                                b.valid === "true" &&
                                b.cls === o.cls &&
                                b.decision !== "rejected",
                            )
                            .map((b) => b.id),
                          (match) => patch({ match }),
                          d.boxes
                            .filter(
                              (b) =>
                                b.side === "before" &&
                                b.decision !== "rejected",
                            )
                            .map((b, i) => ({ b, i }))
                            .filter(
                              ({ b }) => b.valid === "true" && b.cls === o.cls,
                            )
                            .map(({ i }) => "B" + (i + 1)),
                        )}

                      {field(
                        "Che khuất",
                        o.occ,
                        ["none", "partial", "heavy"],
                        (occ) => patch({ occ }),
                        ["Không", "Một phần", "Nhiều"],
                      )}

                      <input
                        placeholder="Ghi chú đối tượng"
                        value={o.notes}
                        onChange={(e) => patch({ notes: e.target.value })}
                      />
                    </>
                  ) : (
                    <p className="inline-note">
                      Đề xuất này đã bị loại. Dùng nút Giữ gợi ý để khôi phục.
                    </p>
                  )}
                </div>
              ) : (
                d.boxes.length > 0 && (
                  <div className="inspector-section">
                    <p className="inline-note">
                      Chọn đối tượng trên ảnh hoặc trong danh sách để chỉnh
                      thuộc tính.
                    </p>
                  </div>
                )
              )}

              <div className="inspector-section">
                <h3 className="section-title">Kết luận</h3>
                <label className="check-row">
                  <input
                    type="checkbox"
                    checked={d.scanned}
                    onChange={() => change({ ...d, scanned: !d.scanned })}
                  />
                  <span>Đã rà toàn bộ {real ? "ảnh" : "hai ảnh"}</span>
                </label>

                {real ? (
                  field(
                    "Góc nhìn",
                    d.view,
                    ["ground", "elevated", "aerial"],
                    (view) => change({ ...d, view }),
                  )
                ) : !d.revealed ? (
                  <Button
                    variant="soft"
                    size="2"
                    disabled={!d.scanned}
                    onClick={async () => {
                      try {
                        P(
                          await api("/instruction/" + encodeURIComponent(t.id)),
                        );
                        change({ ...latest.current!, revealed: true });
                      } catch (e) {
                        M(String(e));
                      }
                    }}
                  >
                    Xem yêu cầu & kết luận
                  </Button>
                ) : (
                  <>
                    <div className="prompt-callout">{prompt}</div>
                    {field(
                      "Kết quả sinh",
                      d.status,
                      [
                        "valid",
                        "missing_requested_object",
                        "invalid_object",
                        "severe_scene_corruption",
                        "ambiguous",
                      ],
                      (status) => change({ ...d, status }),
                    )}
                  </>
                )}

                <input
                  value={d.notes}
                  placeholder="Ghi chú mẫu"
                  onChange={(e) => change({ ...d, notes: e.target.value })}
                />

                {t.step === "reviewed" && (
                  <input
                    value={d.reason}
                    placeholder="Kết luận / lý do sửa bước 2"
                    onChange={(e) => change({ ...d, reason: e.target.value })}
                  />
                )}
              </div>
            </fieldset>
          </div>
        </aside>
      )}
      {workflowOpen && (
        <WorkflowDialog
          taskKey={p.current}
          request={request}
          unsavedWarning={unsavedWarning}
          onFlushUnsaved={
            hasUnsaved && saveIssue?.kind !== "conflict"
              ? async () => await p.flush.current()
              : undefined
          }
          onBeforeAction={async () => {
            if (locked) return null;
            if (reloadingRef.current || busy) {
              return "Đang đồng bộ dữ liệu, vui lòng chờ hoàn tất.";
            }
            if (saveIssueRef.current?.kind === "conflict") {
              return "Đang có xung đột phiên bản (HTTP 409). Hãy xử lý xung đột trước khi thực hiện thao tác.";
            }
            if (
              dirty.current ||
              saving.current ||
              saveIssueRef.current !== null
            ) {
              const ok = await p.flush.current();
              if (!ok) {
                return "Không thể lưu thay đổi hiện tại. Hãy tải nháp hoặc thử lưu lại trước khi thực hiện thao tác.";
              }
            }
            return null;
          }}
          onClose={closeWorkflow}
          onSuccess={async (_action, label) => {
            const stillPresent = await p.onWorkflowDone();
            if (!liveRef.current) return;
            if (stillPresent) {
              await reloadServer(label);
            }
            if (liveRef.current) {
              closeWorkflow();
            }
          }}
        />
      )}
    </>
  );
}
