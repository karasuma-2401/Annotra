import React, { useState, useRef, useEffect, useMemo } from "react";

import {
  type Task,
  type Draft,
  type SaveIssue,
  type DisplayAdjustments,
  DEFAULT_DISPLAY,
} from "./types";

import {
  base,
  clip,
  type Box,
  type ShapeEditPayload,
  type ShapeType,
  orderSides,
  Viewer,
  colors,
} from "./Viewer";

import { PairCompareView, type PairViewMode } from "./PairCompareView";

import { copyBoxesToClipboard, pasteBoxesFromClipboard } from "./clipboard";

import { simplifyClosedPolygon } from "./rdp";

import { CommentsTagsPane } from "./CommentsTagsPane";

import { GuidelinesDrawer } from "../projects/GuidelinesDrawer";

import { type SampleComment } from "../projects/types";

import { useProUi } from "../../shared/ProUi";

import { ResizeHandle, useLayoutSizes } from "../../shared/ResizeHandle";

import { identity, request } from "../../shared/session";

import { useLocale } from "../../shared/i18n";

import { api, ApiError } from "./api";

import {
  getCachedImage,
  loadImage,
  pinTaskImages,
  prefetchTaskImages,
  unpinTaskImages,
} from "./imageCache";

import { computeStep1Diff } from "./reviewDiff";

import { ObjectInspector } from "./ObjectInspector";

import { SampleSummary } from "./SampleSummary";

import { ClassificationPanel } from "./ClassificationPanel";

import { get, del, set } from "idb-keyval";

import { download } from "../../shared/download";

import {
  Loader2,
  AlertCircle,
  PanelLeft,
  MousePointer2,
  SquareDashed,
  Pentagon,
  RotateCw,
  Crosshair,
  Columns2,
  SlidersHorizontal,
  Zap,
  Hand,
  Undo2,
  Redo2,
  Grid3X3,
  Eye,
  Focus,
  Link2,
  RotateCcw,
  History,
  GitCompare,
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
  CornerUpLeft,
  Plus,
  Minus,
  SunMedium,
  BookOpen,
  MapPin,
  Film,
  Scan,
  Wand2,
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
  readOnlyPreview?: boolean;
  filmstrip?: { id: string; state?: string; thumbSide?: string }[];
  onJump?: (id: string) => void;
};

export function Editor(p: Props) {
  const { t: tr, lang } = useLocale();
  const { toast } = useProUi();
  const {
    sizes: layoutSizes,
    setPanel: setLayoutPanel,
    resetPanel: resetLayoutPanel,
  } = useLayoutSizes();
  const stageRef = useRef<HTMLDivElement | null>(null);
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
  const [hoveredId, setHoveredId] = useState("");
  const [mode, modeSet] = useState("select");
  const [drawShape, setDrawShape] = useState<ShapeType>("bbox");
  const [pairView, setPairView] = useState<PairViewMode>("side");
  const [minConfidence, setMinConfidence] = useState(0);
  const [spacePan, setSpacePan] = useState(false);
  const [cls, C] = useState("");
  const [grid, G] = useState(false);
  const [show, H] = useState(true);
  const [focusDim, setFocusDim] = useState(false);
  const [hiddenClasses, setHiddenClasses] = useState<Set<string>>(
    () => new Set(),
  );
  const [showDiff, setShowDiff] = useState(false);
  const [inspTab, setInspTab] = useState<"objects" | "summary" | "comments">(
    "objects",
  );
  const [crosshair, setCrosshair] = useState(false);
  const [display, setDisplay] = useState<DisplayAdjustments>(DEFAULT_DISPLAY);
  const [displayOpen, setDisplayOpen] = useState(false);
  const [lockedIds, setLockedIds] = useState<Set<string>>(() => new Set());
  const [filmstripOpen, setFilmstripOpen] = useState(false);
  const [guidelinesOpen, setGuidelinesOpen] = useState(false);
  const [guidelinesText, setGuidelinesText] = useState("");
  const [sampleTags, setSampleTags] = useState<string[]>([]);
  const [comments, setComments] = useState<SampleComment[]>([]);
  const [pinMode, setPinMode] = useState(false);
  const [pendingPin, setPendingPin] = useState<{
    side: string;
    x: number;
    y: number;
  } | null>(null);
  const [activeCommentId, setActiveCommentId] = useState("");
  const [samMode, setSamMode] = useState(false);
  const [samBusy, setSamBusy] = useState(false);
  const [samDraft, setSamDraft] = useState<{
    side: string;
    rawPoints: [number, number][];
  } | null>(null);
  const [samTolerance, setSamTolerance] = useState(3.5);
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
  const [activeOthers, setActiveOthers] = useState<string[]>([]);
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
      setSampleTags(task.tags ?? []);
      setGuidelinesText(task.guidelines ?? task.schema?.guidelines ?? "");
      void request(
        `projects/${encodeURIComponent(p.project)}/samples/${encodeURIComponent(p.current)}/comments`,
      )
        .then((list: SampleComment[]) => {
          if (live && Array.isArray(list)) setComments(list);
        })
        .catch(() => {});
      latest.current = data;
      setHasDirty(dirty.current);
      C(task.classes[0] || "");
      const tt = task.schema?.task_type;
      setDrawShape(
        tt === "segmentation"
          ? "polygon"
          : tt === "obb"
            ? "obb"
            : tt === "keypoint"
              ? "keypoint"
              : "bbox",
      );
      setPairView("side");
      setMinConfidence(0);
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
    if (locked) return true;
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

  useEffect(() => {
    let live = true;
    const ping = () => {
      void request(
        "presence/" + encodeURIComponent(p.current),
        {},
        {
          project: p.project,
        },
      )
        .then((res: { active_others?: string[] }) => {
          if (live && Array.isArray(res?.active_others)) {
            setActiveOthers(res.active_others);
          }
        })
        .catch(() => {});
    };
    ping();
    const timer = window.setInterval(ping, 20000);
    return () => {
      live = false;
      window.clearInterval(timer);
      void request("presence/" + encodeURIComponent(p.current), undefined, {
        method: "DELETE",
        project: p.project,
      }).catch(() => {});
    };
  }, [p.current, p.project]);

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
    if (t && d) {
      const isRescuePair =
        t.is_rescuepair ??
        (t.is_legacy !== false || t.schema?.template === "rescuepair_audit");
      const needsReveal = t.has_instruction ?? t.is_legacy !== false;
      const isClf = t.schema?.task_type === "classification";
      const hasPending = d.boxes.some((b) => b.decision === "pending");
      const activeList = d.boxes.filter((b) => b.decision !== "rejected");
      const boxesReady =
        isClf ||
        (isRescuePair
          ? activeList.every(
              (b) =>
                !!b.cls &&
                !!b.valid &&
                !!b.occ &&
                (b.side !== "after" || b.valid === "false" || !!b.new),
            )
          : true);
      const isReal = !!t.sizes.real;
      const summaryMissingNow = isRescuePair
        ? !d.scanned ||
          (isReal ? !d.view : (needsReveal && !d.revealed) || !d.status) ||
          (t.step === "reviewed" && !d.reason.trim())
        : (!!t.schema?.require_scan && !d.scanned) ||
          (t.step === "reviewed" &&
            !!t.schema?.require_step2_reason &&
            !d.reason.trim()) ||
          (t.schema?.sample_attributes ?? []).some((attr) => {
            if (!attr.required) return false;
            const val = d.attrs?.[attr.key];
            return attr.type === "boolean"
              ? typeof val !== "boolean"
              : !String(val ?? "").trim();
          });
      if (!hasPending && boxesReady && summaryMissingNow) {
        if (!p.right) p.inspector();
        setInspTab("summary");
      }
    }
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

  function patchBox(target: Box, values: Partial<Box>) {
    if (!d) return;
    const updated = { ...target, ...values };
    if (
      !("decision" in values) &&
      ("cls" in values ||
        "xy" in values ||
        "points" in values ||
        "angle" in values) &&
      target.source !== null
    ) {
      updated.decision = "modified";
    }
    if (updated.new !== "false" || (values.cls && values.cls !== target.cls)) {
      updated.match = "";
    }
    change({ ...d, boxes: d.boxes.map((b) => (b === target ? updated : b)) });
  }

  function patch(values: Partial<Box>) {
    if (o) patchBox(o, values);
  }

  function acceptBox(target: Box) {
    if (!t || target.source === null) return;
    const prop = t.proposals[target.source];
    if (!prop) return;
    patchBox(target, {
      decision: "accepted",
      xy: prop.xy,
      cls: prop.cls,
      match: target.match,
    });
  }

  function removeBox(target: Box) {
    if (!d) return;
    if (target.source !== null) patchBox(target, { decision: "rejected" });
    else change({ ...d, boxes: d.boxes.filter((b) => b !== target) });
    if (sel === target.id) S("");
  }

  function toggleClassVisibility(name: string) {
    setHiddenClasses((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }

  function cycleBox(backwards: boolean) {
    if (!d) return;
    const candidates = d.boxes.filter(
      (b) =>
        b.decision !== "rejected" &&
        (!hiddenClasses.size || !hiddenClasses.has(b.cls)),
    );
    if (!candidates.length) return;
    const pendingList = candidates.filter((b) => b.decision === "pending");
    const list = pendingList.length ? pendingList : candidates;
    const curIdx = list.findIndex((b) => b.id === sel);
    const nextIdx =
      curIdx === -1
        ? backwards
          ? list.length - 1
          : 0
        : (curIdx + (backwards ? -1 : 1) + list.length) % list.length;
    const target = list[nextIdx];
    S(target.id);
    modeSet("select");
    if (focus) Z(target.side);
    setInspTab("objects");
  }

  function editShape(side: string, id: string, payload: ShapeEditPayload) {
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
                  xy: payload.xy,
                  shape: payload.shape,
                  points: payload.points ?? b.points,
                  angle: payload.angle ?? b.angle,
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
      xy: payload.xy,
      shape: payload.shape,
      points: payload.points,
      angle: payload.angle ?? 0,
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
    setInspTab("objects");
  }

  function edit(side: string, id: string, xy: number[]) {
    editShape(side, id, { xy, shape: drawShape });
  }

  function toggleClassificationLabel(label: string) {
    if (!d || !t || locked || busy || paused) return;
    const currentLabels = d.labels ?? [];
    const multi = !!t.schema?.multi_label;
    const next = currentLabels.includes(label)
      ? currentLabels.filter((x) => x !== label)
      : multi
        ? [...currentLabels, label]
        : [label];
    change({ ...d, labels: next });
  }

  function remove() {
    if (o && !lockedIds.has(o.id)) removeBox(o);
  }

  function toggleBoxLock(box: Box) {
    setLockedIds((prev) => {
      const next = new Set(prev);
      if (next.has(box.id)) next.delete(box.id);
      else next.add(box.id);
      return next;
    });
  }

  function zoomBy(factor: number) {
    if (!t) return;
    const targetSide = focus || orderSides(t.sizes)[0];
    if (!targetSide) return;
    const cur = cam[targetSide] || base;
    const nextZ = clip(cur.z * factor, 1, 16);
    view(targetSide, nextZ === 1 ? base : { ...cur, z: nextZ });
  }

  function handleCopyBoxes() {
    if (!t || !d) return;
    const targetSide = o?.side || focus || orderSides(t.sizes)[0];
    const size = t.sizes[targetSide];
    if (!size) return;
    const toCopy = o
      ? [o]
      : d.boxes.filter(
          (b) => b.side === targetSide && b.decision !== "rejected",
        );
    const n = copyBoxesToClipboard(t.id, targetSide, toCopy, size);
    if (n > 0) {
      toast(
        lang === "en"
          ? `Copied ${n} box(es) (normalized)`
          : `Đã sao chép ${n} khung (chuẩn hóa tỷ lệ)`,
        "info",
      );
    }
  }

  function handlePasteBoxes() {
    if (!t || !d || frozen) return;
    const targetSide = focus || orderSides(t.sizes)[0];
    const size = t.sizes[targetSide];
    if (!size) return;
    const pasted = pasteBoxesFromClipboard(
      t.id,
      targetSide,
      size,
      t.classes,
      cls || t.classes[0] || "",
    );
    if (!pasted.length) {
      toast(
        lang === "en"
          ? "Clipboard is empty"
          : "Chưa có khung nào trong bộ nhớ tạm",
        "warn",
      );
      return;
    }
    change({ ...d, boxes: [...d.boxes, ...pasted] });
    S(pasted[pasted.length - 1].id);
    modeSet("select");
    H(true);
    setInspTab("objects");
    toast(
      lang === "en"
        ? `Pasted ${pasted.length} box(es)`
        : `Đã dán ${pasted.length} khung sang mẫu hiện tại`,
      "ok",
    );
  }

  async function handleAddComment(
    body: string,
    pin: { side: string; x: number; y: number } | null,
  ) {
    if (!t) return;
    const side = pin?.side || focus || orderSides(t.sizes)[0] || "real";
    const created: SampleComment = await request(
      `projects/${encodeURIComponent(p.project)}/samples/${encodeURIComponent(p.current)}/comments`,
      {
        side,
        x: pin ? pin.x : null,
        y: pin ? pin.y : null,
        body,
      },
    );
    setComments((prev) => [...prev, created]);
    setPendingPin(null);
    setPinMode(false);
    setActiveCommentId(created.id);
    toast(lang === "en" ? "Comment added" : "Đã thêm ghi chú ghim", "ok");
  }

  async function handleToggleResolveComment(cm: SampleComment) {
    const updated: SampleComment = await request(
      `projects/${encodeURIComponent(p.project)}/comments/${encodeURIComponent(cm.id)}`,
      { resolved: !cm.resolved },
      { method: "PATCH" },
    );
    setComments((prev) => prev.map((x) => (x.id === cm.id ? updated : x)));
  }

  async function handleDeleteComment(commentId: string) {
    await request(
      `projects/${encodeURIComponent(p.project)}/comments/${encodeURIComponent(commentId)}`,
      undefined,
      { method: "DELETE" },
    );
    setComments((prev) => prev.filter((x) => x.id !== commentId));
    if (activeCommentId === commentId) setActiveCommentId("");
  }

  async function handleUpdateTags(nextTags: string[]) {
    const res: { tags: string[] } = await request(
      `projects/${encodeURIComponent(p.project)}/samples/${encodeURIComponent(p.current)}/tags`,
      { tags: nextTags },
      { method: "PUT" },
    );
    setSampleTags(res.tags);
  }

  async function handleSamClick(side: string, xNorm: number, yNorm: number) {
    if (samBusy || frozen) return;
    setSamBusy(true);
    try {
      const res: { points: [number, number][] } = await request(
        `projects/${encodeURIComponent(p.project)}/sam-segment/${encodeURIComponent(p.current)}`,
        { side, x: xNorm, y: yNorm, tolerance: 34 },
      );
      if (Array.isArray(res.points) && res.points.length >= 3) {
        setSamDraft({ side, rawPoints: res.points });
      }
    } catch (err) {
      toast((err as Error).message || "Lỗi tách biên SAM", "error");
    } finally {
      setSamBusy(false);
    }
  }

  const samSimplified = useMemo(
    () =>
      samDraft ? simplifyClosedPolygon(samDraft.rawPoints, samTolerance) : null,
    [samDraft, samTolerance],
  );

  function commitSamPolygon() {
    if (!samDraft || !samSimplified || samSimplified.length < 3 || !t) return;
    const size = t.sizes[samDraft.side] || [1, 1];
    const xs = samSimplified.map((pt) => pt[0]);
    const ys = samSimplified.map((pt) => pt[1]);
    const xy = [
      clip(Math.min(...xs), 0, size[0]),
      clip(Math.min(...ys), 0, size[1]),
      clip(Math.max(...xs), 0, size[0]),
      clip(Math.max(...ys), 0, size[1]),
    ];
    editShape(samDraft.side, "", {
      xy,
      shape: "polygon",
      points: samSimplified,
    });
    setSamDraft(null);
    setSamMode(false);
    toast(
      `Đã chốt đa giác SAM (${samSimplified.length} đỉnh sau rút gọn RDP).`,
      "ok",
    );
  }

  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        !t ||
        !d ||
        workflowOpen ||
        guidelinesOpen ||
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
        else if (k === "c") handleCopyBoxes();
        else if (k === "v") handlePasteBoxes();
        else return;
        e.preventDefault();
        return;
      }
      if (e.code === "Space" && !e.repeat) {
        e.preventDefault();
        setSpacePan(true);
        return;
      }
      if (k === "tab") {
        e.preventDefault();
        cycleBox(e.shiftKey);
        return;
      }
      if (k === "[") {
        e.preventDefault();
        if (p.idx > 0 && !busy && !reloading) p.prev();
        return;
      }
      if (k === "]") {
        e.preventDefault();
        if (p.idx < p.total - 1 && !busy && !reloading) p.next();
        return;
      }
      if (k === "a" && o && o.source !== null && !locked && !busy && !paused) {
        e.preventDefault();
        acceptBox(o);
        return;
      }
      if (k === "c") {
        setCrosshair((v) => !v);
        return;
      }
      if (k === "m") {
        setSamMode(false);
        setPinMode((v) => !v);
        if (!p.right) p.inspector();
        setInspTab("comments");
        return;
      }
      if (k === "s" && !isClassification && !frozen) {
        setPinMode(false);
        setSamMode((v) => !v);
        H(true);
        return;
      }
      if (k === "d") {
        setFocusDim((v) => !v);
        return;
      }
      if (k === "b") {
        setPinMode(false);
        setSamMode(false);
        modeSet("draw");
        H(true);
      }
      if (k === "v") {
        setPinMode(false);
        setSamMode(false);
        modeSet("select");
      }
      if (k === "g") G(!grid);
      if (k === "h") H(!show);
      if (k === "escape") {
        if (helpOpen) return;
        if (samDraft) {
          setSamDraft(null);
        } else if (samMode) {
          setSamMode(false);
        } else if (pinMode) {
          setPinMode(false);
          setPendingPin(null);
        } else if (focus || sel || mode !== "select") {
          Z("");
          S("");
          modeSet("select");
        } else if (p.fullscreen) {
          p.toggleFullscreen();
        }
      }
      if (k === "delete") remove();
      if (/^[1-9]$/.test(k)) {
        const pickedCls = t.classes[+k - 1];
        if (pickedCls) {
          if (t.schema?.task_type === "classification") {
            toggleClassificationLabel(pickedCls);
          } else {
            C(pickedCls);
            if (o && mode === "select") patch({ cls: pickedCls });
          }
        }
      }
      if (k === "f" && t.sizes.before && t.sizes.after) {
        Z(focus === "after" ? "before" : "after");
      }
    }
    function keyUp(e: KeyboardEvent) {
      if (e.code === "Space") setSpacePan(false);
    }
    function blur() {
      setSpacePan(false);
    }
    window.addEventListener("keydown", key);
    window.addEventListener("keyup", keyUp);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("keyup", keyUp);
      window.removeEventListener("blur", blur);
    };
  });

  const step1Diff = useMemo(
    () => computeStep1Diff(d?.boxes ?? [], t?.baseline_boxes),
    [d?.boxes, t?.baseline_boxes],
  );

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

  const frozen = locked || busy || paused || reloading || !!p.readOnlyPreview;
  const sides = orderSides(t.sizes);
  const real = !!t.sizes.real;
  const paired = !!(t.sizes.before && t.sizes.after);
  const isRescuePair =
    t.is_rescuepair ??
    (t.is_legacy !== false || t.schema?.template === "rescuepair_audit");
  const needsReveal = t.has_instruction ?? t.is_legacy !== false;
  const isClassification = t.schema?.task_type === "classification";
  const classColors = Object.fromEntries(
    t.classes.map((name, i) => [
      name,
      t.schema?.classes?.[i]?.color || colors[i % colors.length] || "#eceff4",
    ]),
  );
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
  const completeBoxes = isRescuePair
    ? activeBoxes.filter(
        (b) =>
          !!b.cls &&
          !!b.valid &&
          !!b.occ &&
          (b.side !== "after" || b.valid === "false" || !!b.new),
      ).length
    : activeBoxes.length;
  const conclusionReady = isRescuePair
    ? real
      ? !!d.view
      : (!needsReveal || d.revealed) && !!d.status
    : (t.schema?.sample_attributes ?? []).every((attr) => {
        if (!attr.required) return true;
        const val = d.attrs?.[attr.key];
        return attr.type === "boolean"
          ? typeof val === "boolean"
          : !!String(val ?? "").trim();
      });
  const shortcuts: { keys: string[]; label: string }[] = [
    { keys: ["V"], label: "Chế độ chọn khung" },
    { keys: ["B"], label: "Chế độ vẽ khung (bật hiện khung)" },
    { keys: ["1–5"], label: "Chọn lớp; đổi lớp khung đang chọn" },
    { keys: ["G"], label: "Bật / tắt lưới 3×3" },
    { keys: ["H"], label: "Ẩn / hiện khung gán nhãn" },
    { keys: ["D"], label: "Bật / tắt chế độ Tập trung (làm mờ khung khác)" },
    { keys: ["Tab"], label: "Nhảy sang khung chờ duyệt / khung tiếp theo" },
    { keys: ["A"], label: "Giữ gợi ý đang chọn" },
    { keys: ["[", "]"], label: "Chuyển sang mẫu Trước / Sau" },
    ...(paired
      ? [{ keys: ["F"], label: "Phóng riêng luân phiên TRƯỚC / SAU" }]
      : []),
    { keys: ["Delete"], label: "Xóa khung vẽ tay hoặc loại gợi ý" },
    { keys: ["Esc"], label: "Thoát phóng riêng, bỏ chọn, về chế độ Chọn" },
    { keys: ["Ctrl", "Z"], label: "Hoàn tác" },
    { keys: ["Ctrl", "Y"], label: "Làm lại (hoặc Ctrl + Shift + Z)" },
    { keys: ["Ctrl", "Enter"], label: "Nộp và tiếp" },
    { keys: ["?"], label: "Mở / đóng bảng phím tắt và hướng dẫn" },
    { keys: ["Cuộn chuột"], label: "Thu phóng tại vị trí con trỏ" },
    { keys: ["Space / Shift + kéo"], label: "Kéo ảnh (hoặc nút giữa chuột)" },
  ];
  const checklist: {
    done: boolean;
    tone: "ok" | "warn" | "neutral";
    title: string;
    badge: string;
    detail: string;
  }[] = isRescuePair
    ? [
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
            : 'Nhấn "Xem yêu cầu và kết luận", đọc yêu cầu và chọn "Kết quả sinh".',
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
            'Kiểm tra thanh trạng thái không còn lỗi lưu hoặc xung đột phiên bản rồi nhấn "Nộp và tiếp".',
        },
      ]
    : [
        ...(isClassification
          ? [
              {
                done: (d.labels ?? []).length > 0,
                tone:
                  (d.labels ?? []).length > 0
                    ? ("ok" as const)
                    : ("warn" as const),
                title: "Chọn nhãn phân loại",
                badge: `${(d.labels ?? []).length} nhãn`,
                detail: "Chọn ít nhất một nhãn phân loại cho ảnh hiện tại.",
              },
            ]
          : [
              {
                done: pending === 0,
                tone: pending === 0 ? ("ok" as const) : ("warn" as const),
                title: "Đối tượng trên ảnh",
                badge: `${activeBoxes.length} khung`,
                detail: "Kiểm tra các khung đã vẽ và thuộc tính bắt buộc.",
              },
            ]),
        ...(t.schema?.sample_attributes?.some((a) => a.required) ||
        t.schema?.require_scan
          ? [
              {
                done: conclusionReady && (!t.schema?.require_scan || d.scanned),
                tone:
                  conclusionReady && (!t.schema?.require_scan || d.scanned)
                    ? ("ok" as const)
                    : ("warn" as const),
                title: "Thuộc tính cấp mẫu",
                badge: conclusionReady ? "Đủ" : "Thiếu",
                detail: "Điền đủ các trường bắt buộc trong tab Tổng kết.",
              },
            ]
          : []),
        {
          done: !saveIssue,
          tone: !saveIssue ? ("ok" as const) : ("warn" as const),
          title: "Đồng bộ trước khi nộp",
          badge: !saveIssue ? "Sẵn sàng" : "Cần xử lý",
          detail: "Đảm bảo không còn lỗi đồng bộ trước khi nộp mẫu.",
        },
      ];
  const timerText =
    Math.floor(seconds / 60) +
    ":" +
    String(Math.floor(seconds % 60)).padStart(2, "0");
  const checklistDone = checklist.filter((item) => item.done).length;
  const checklistTotal = checklist.length;
  const checklistAllDone = checklistDone === checklistTotal;
  const summaryMissing = isRescuePair
    ? !d.scanned ||
      !conclusionReady ||
      (t.step === "reviewed" && !d.reason.trim())
    : (!!t.schema?.require_scan && !d.scanned) ||
      !conclusionReady ||
      (t.step === "reviewed" &&
        !!t.schema?.require_step2_reason &&
        !d.reason.trim());
  const zoomPercent = Math.round((cam[focus || sides[0]] || base).z * 100);
  const displayModified =
    display.brightness !== 100 ||
    display.contrast !== 100 ||
    display.saturation !== 100 ||
    display.invert ||
    display.fillOpacity !== 14;
  const imageFilter =
    display.brightness !== 100 ||
    display.contrast !== 100 ||
    display.saturation !== 100 ||
    display.invert
      ? `brightness(${display.brightness}%) contrast(${display.contrast}%) saturate(${display.saturation}%)${display.invert ? " invert(1)" : ""}`
      : undefined;
  const openCommentsCount = comments.filter((c) => !c.resolved).length;
  const diffChanges =
    step1Diff.counts.added +
    step1Diff.counts.modified +
    step1Diff.counts.removed;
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

  return (
    <>
      <article className="editor-column">
        <div className="editor-bar">
          <div className="editor-meta">
            <Tool
              icon={<PanelLeft />}
              label={p.left ? tr("hideQueue") : tr("showQueue")}
              active={p.left}
              click={p.toggle}
            />
            <strong className="task-id" title={t.id}>
              {t.id}
            </strong>
            <small
              className={
                "meta-step" + (t.step === "reviewed" ? " is-review" : "")
              }
            >
              {t.step === "reviewed"
                ? tr("step2")
                : t.step === "step1"
                  ? tr("step1")
                  : tr("stepIndependent")}
            </small>
            {locked && <span className="meta-locked">{tr("lockedBadge")}</span>}
          </div>

          <div className="tool-deck">
            <div
              className="tool-group is-history"
              role="group"
              aria-label="Lịch sử thao tác"
            >
              <Tool
                icon={<Undo2 />}
                label={tr("undo")}
                shortcut="Ctrl+Z"
                click={() => undo()}
                disabled={!hist.current.length || frozen}
              />
              <Tool
                icon={<Redo2 />}
                label={tr("redo")}
                shortcut="Ctrl+Y"
                click={() => undo(false)}
                disabled={!future.current.length || frozen}
              />
            </div>

            <div
              className="tool-group is-view"
              role="group"
              aria-label="Thu phóng"
            >
              <Tool
                icon={<Minus />}
                label={lang === "en" ? "Zoom out (−)" : "Thu phóng (−)"}
                click={() => zoomBy(1 / 1.25)}
                disabled={zoomPercent <= 100}
              />
              <Tooltip content={tr("zoomTip")}>
                <button
                  type="button"
                  className="zoom-readout-btn"
                  aria-label={tr("resetZoom")}
                  title={tr("resetZoom")}
                  onClick={() => V({})}
                >
                  {zoomPercent}%
                </button>
              </Tooltip>
              <Tool
                icon={<Plus />}
                label={lang === "en" ? "Zoom in (+)" : "Thu phóng (+)"}
                click={() => zoomBy(1.25)}
              />
              <Popover.Root open={displayOpen} onOpenChange={setDisplayOpen}>
                <Tooltip
                  content={
                    lang === "en"
                      ? "Display adjustments (Brightness / Contrast / Fill)"
                      : "Chỉnh hiển thị ảnh (Sáng / Tương phản / Độ đậm khung)"
                  }
                >
                  <span className="ws-tooltip-wrap">
                    <Popover.Trigger>
                      <button
                        type="button"
                        aria-label={
                          lang === "en"
                            ? "Image display adjustments"
                            : "Chỉnh hiển thị ảnh"
                        }
                        className={
                          "icon-btn" +
                          (displayOpen || displayModified ? " active" : "")
                        }
                      >
                        <SunMedium />
                      </button>
                    </Popover.Trigger>
                  </span>
                </Tooltip>
                <Popover.Content
                  align="center"
                  side="bottom"
                  sideOffset={8}
                  className="display-popover"
                >
                  <div className="disp-head">
                    <strong>
                      {lang === "en" ? "Display Adjustments" : "Chỉnh hiển thị"}
                    </strong>
                    <button
                      type="button"
                      className="disp-reset"
                      onClick={() => setDisplay(DEFAULT_DISPLAY)}
                    >
                      <RotateCcw size={11} />
                      <span>Reset</span>
                    </button>
                  </div>
                  <label className="disp-row">
                    <span>
                      {lang === "en" ? "Brightness" : "Độ sáng"}{" "}
                      <b>{display.brightness}%</b>
                    </span>
                    <input
                      type="range"
                      min={40}
                      max={200}
                      value={display.brightness}
                      onChange={(e) =>
                        setDisplay((prev) => ({
                          ...prev,
                          brightness: Number(e.target.value),
                        }))
                      }
                    />
                  </label>
                  <label className="disp-row">
                    <span>
                      {lang === "en" ? "Contrast" : "Tương phản"}{" "}
                      <b>{display.contrast}%</b>
                    </span>
                    <input
                      type="range"
                      min={40}
                      max={200}
                      value={display.contrast}
                      onChange={(e) =>
                        setDisplay((prev) => ({
                          ...prev,
                          contrast: Number(e.target.value),
                        }))
                      }
                    />
                  </label>
                  <label className="disp-row">
                    <span>
                      {lang === "en" ? "Saturation" : "Độ bão hòa"}{" "}
                      <b>{display.saturation}%</b>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={200}
                      value={display.saturation}
                      onChange={(e) =>
                        setDisplay((prev) => ({
                          ...prev,
                          saturation: Number(e.target.value),
                        }))
                      }
                    />
                  </label>
                  <label className="disp-row">
                    <span>
                      {lang === "en" ? "Label Fill" : "Độ phủ màu nhãn"}{" "}
                      <b>{display.fillOpacity}%</b>
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={60}
                      value={display.fillOpacity}
                      onChange={(e) =>
                        setDisplay((prev) => ({
                          ...prev,
                          fillOpacity: Number(e.target.value),
                        }))
                      }
                    />
                  </label>
                  <label className="disp-check">
                    <input
                      type="checkbox"
                      checked={display.invert}
                      onChange={(e) =>
                        setDisplay((prev) => ({
                          ...prev,
                          invert: e.target.checked,
                        }))
                      }
                    />
                    <span>
                      {lang === "en"
                        ? "Invert colors (X-ray / night mode)"
                        : "Đảo ngược màu ảnh"}
                    </span>
                  </label>
                </Popover.Content>
              </Popover.Root>
            </div>

            {paired && (
              <div
                className="pair-view-switcher"
                role="group"
                aria-label="Chế độ xem cặp ảnh"
              >
                {(
                  [
                    ["side", <Columns2 size={13} />, "Song song"],
                    ["slider", <SlidersHorizontal size={13} />, "Thanh trượt"],
                    ["flicker", <Zap size={13} />, "Chớp"],
                  ] as const
                ).map(([vMode, icon, label]) => (
                  <button
                    key={vMode}
                    type="button"
                    className={
                      "pair-view-btn" + (pairView === vMode ? " is-active" : "")
                    }
                    aria-pressed={pairView === vMode}
                    onClick={() => setPairView(vMode)}
                  >
                    {icon}
                    <span>{label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="editor-right-controls">
            <button
              type="button"
              className={
                "editor-wf-btn" + (guidelinesText.trim() ? " has-guide" : "")
              }
              title={
                lang === "en"
                  ? "Open project annotation guidelines"
                  : "Mở hướng dẫn gán nhãn của dự án"
              }
              onClick={() => setGuidelinesOpen(true)}
            >
              <BookOpen aria-hidden="true" />
              <span>{lang === "en" ? "Guidelines" : "Hướng dẫn"}</span>
            </button>
            <Tooltip
              content={locked ? tr("versionsTipLocked") : tr("versionsTipOpen")}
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
                <span>{tr("versions")}</span>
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
              <Tooltip content={tr("timerTip")}>
                <span
                  className={"timer-readout" + (paused ? " is-paused" : "")}
                >
                  {timerText}
                </span>
              </Tooltip>
              <Tool
                icon={paused ? <Play /> : <Pause />}
                label={paused ? tr("timerResume") : tr("timerPause")}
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
                      <span>{tr("helpTitle")}</span>
                      <kbd className="ws-tip-kbd">?</kbd>
                    </span>
                  }
                >
                  <span className="ws-tooltip-wrap">
                    <Popover.Trigger>
                      <button
                        type="button"
                        aria-label={tr("helpLabel")}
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
                      <h4>{tr("helpTitle")}</h4>
                      <small>{tr("helpSubtitle")}</small>
                    </div>
                    <Popover.Close>
                      <button
                        type="button"
                        className="icon-btn help-close"
                        aria-label={tr("close")}
                        title={`${tr("close")} (Esc)`}
                      >
                        <X />
                      </button>
                    </Popover.Close>
                  </div>
                  <div className="help-grid">
                    <section className="help-section">
                      <h5>{tr("shortcutsHeading")}</h5>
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
                      <h5>{tr("checklistHeading")}</h5>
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
                  p.fullscreen ? tr("fullscreenExit") : tr("fullscreenEnter")
                }
                shortcut={p.fullscreen ? "Esc" : undefined}
                active={p.fullscreen}
                click={p.toggleFullscreen}
              />
              <Tool
                icon={<PanelRight />}
                label={p.right ? tr("hideInspector") : tr("showInspector")}
                active={p.right}
                click={p.inspector}
              />
            </div>
          </div>
        </div>

        {t.step === "reviewed" && !locked && (
          <div
            className="review-bar"
            role="region"
            aria-label={tr("reviewBannerTitle")}
          >
            <div className="review-bar-info">
              <span className="review-bar-badge">
                {tr("reviewBannerTitle")}
              </span>
              {t.baseline_boxes && (
                <span className="review-diff-stats">
                  {diffChanges === 0 ? (
                    tr("reviewNoChanges")
                  ) : (
                    <>
                      {step1Diff.counts.added > 0 && (
                        <span className="diff-chip is-add">
                          +{step1Diff.counts.added}
                        </span>
                      )}
                      {step1Diff.counts.modified > 0 && (
                        <span className="diff-chip is-mod">
                          ~{step1Diff.counts.modified}
                        </span>
                      )}
                      {step1Diff.counts.removed > 0 && (
                        <span className="diff-chip is-rem">
                          −{step1Diff.counts.removed}
                        </span>
                      )}
                    </>
                  )}
                </span>
              )}
            </div>
            <div className="review-bar-actions">
              {t.baseline_boxes && (
                <button
                  type="button"
                  className={"review-btn" + (showDiff ? " is-active" : "")}
                  aria-pressed={showDiff}
                  title={tr("reviewDiffTip")}
                  onClick={() => setShowDiff((v) => !v)}
                >
                  <GitCompare size={13} aria-hidden="true" />
                  <span>{tr("reviewDiffToggle")}</span>
                </button>
              )}
              <button
                type="button"
                className="review-btn is-warn"
                title={tr("reviewReturnTip")}
                disabled={busy || reloading}
                onClick={(e) => void openWorkflow(e.currentTarget)}
              >
                <CornerUpLeft size={13} aria-hidden="true" />
                <span>{tr("reviewReturnBtn")}</span>
              </button>
              <button
                type="button"
                className="review-btn is-approve"
                disabled={frozen || saveIssue?.kind === "conflict"}
                onClick={() => void submit()}
              >
                <Check size={13} aria-hidden="true" />
                <span>{tr("reviewApproveBtn")}</span>
              </button>
            </div>
          </div>
        )}

        {activeOthers.length > 0 && (
          <div className="presence-banner" role="status" aria-live="polite">
            <AlertCircle size={14} aria-hidden="true" />
            <span>
              Đang có người khác mở mẫu này:{" "}
              <strong>{activeOthers.join(", ")}</strong> — lưu cẩn thận tránh
              xung đột phiên bản.
            </span>
          </div>
        )}

        {taskNotice && (
          <div className="task-notice" role="status" aria-live="polite">
            <div className="task-notice-body">
              <Bell aria-hidden="true" />
              <span className="task-notice-label">{tr("noticeLabel")}</span>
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
              <span>{tr("viewHistory")}</span>
            </button>
          </div>
        )}

        <div className="canvas-shell">
          {(!isClassification || paired) && (
            <nav className="tool-rail" aria-label="Công cụ vẽ và lớp">
              {!isClassification && (
                <>
                  <div className="rail-group">
                    {(["select", "draw", "pan"] as const).map((m, i) => (
                      <Tool
                        key={m}
                        label={
                          [tr("toolSelect"), tr("toolDraw"), tr("toolPan")][i]
                        }
                        shortcut={["V", "B", "Space"][i]}
                        icon={
                          [
                            <MousePointer2 />,
                            drawShape === "polygon" ? (
                              <Pentagon />
                            ) : drawShape === "obb" ? (
                              <RotateCw />
                            ) : drawShape === "keypoint" ? (
                              <Crosshair />
                            ) : (
                              <SquareDashed />
                            ),
                            <Hand />,
                          ][i]
                        }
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

                  {!isRescuePair && (
                    <>
                      <span className="rail-sep" aria-hidden="true" />
                      <div
                        className="rail-group"
                        role="group"
                        aria-label="Hình học gán nhãn"
                      >
                        {(
                          [
                            ["bbox", <SquareDashed />, "Hộp (BBox)"],
                            ["polygon", <Pentagon />, "Đa giác (Polygon)"],
                            ["obb", <RotateCw />, "Hộp xoay (OBB)"],
                            ["keypoint", <Crosshair />, "Điểm (Keypoint)"],
                          ] as const
                        ).map(([sh, icon, label]) => (
                          <Tool
                            key={sh}
                            icon={icon}
                            label={label}
                            active={drawShape === sh}
                            click={() => {
                              setDrawShape(sh);
                              modeSet("draw");
                              H(true);
                              S("");
                            }}
                          />
                        ))}
                      </div>
                    </>
                  )}

                  <span className="rail-sep" aria-hidden="true" />
                </>
              )}

              <div className="rail-group">
                {!isClassification && (
                  <>
                    <Tool
                      icon={<Focus />}
                      active={focusDim}
                      label={focusDim ? tr("focusOff") : tr("focusOn")}
                      shortcut="D"
                      click={() => setFocusDim((v) => !v)}
                    />
                    <Tool
                      icon={<Grid3X3 />}
                      active={grid}
                      label={grid ? tr("gridOff") : tr("gridOn")}
                      shortcut="G"
                      click={() => G(!grid)}
                    />
                    <Tool
                      icon={<Scan />}
                      active={crosshair}
                      label={
                        crosshair
                          ? lang === "en"
                            ? "Hide crosshair"
                            : "Tắt đường gióng chữ thập"
                          : lang === "en"
                            ? "Show crosshair"
                            : "Bật đường gióng chữ thập"
                      }
                      shortcut="C"
                      click={() => setCrosshair((v) => !v)}
                    />
                    <Tool
                      icon={<Eye />}
                      active={show}
                      label={show ? tr("boxesHide") : tr("boxesShow")}
                      shortcut="H"
                      click={() => H(!show)}
                    />
                    <Tool
                      icon={<MapPin />}
                      active={pinMode}
                      label={
                        lang === "en"
                          ? "Pin comment on image"
                          : "Ghim ghi chú lên ảnh"
                      }
                      shortcut="M"
                      click={() => {
                        setSamMode(false);
                        setPinMode((v) => !v);
                        if (!p.right) p.inspector();
                        setInspTab("comments");
                      }}
                    />
                    <Tool
                      icon={<Wand2 />}
                      active={samMode}
                      disabled={frozen}
                      label={
                        lang === "en"
                          ? "Smart SAM Click-to-Polygon + RDP"
                          : "Tách biên thông minh SAM + Rút gọn RDP"
                      }
                      shortcut="S"
                      click={() => {
                        setPinMode(false);
                        setSamMode((v) => !v);
                        H(true);
                      }}
                    />
                  </>
                )}
                {paired && (
                  <Tool
                    icon={<Link2 />}
                    active={sync}
                    label={sync ? tr("syncOff") : tr("syncOn")}
                    click={() => {
                      if (!sync) {
                        V(
                          Object.fromEntries(
                            sides.map((s) => [
                              s,
                              cam[focus || sides[0]] || base,
                            ]),
                          ),
                        );
                      }
                      Y(!sync);
                    }}
                  />
                )}
              </div>

              {!isClassification && (
                <>
                  <span className="rail-sep" aria-hidden="true" />

                  <div
                    className="rail-classes"
                    role="group"
                    aria-label={tr("classesAria")}
                  >
                    {t.classes.map((c, i) => {
                      const isHidden = hiddenClasses.has(c);
                      return (
                        <Tooltip key={c} content={`${i + 1} · ${c}`}>
                          <button
                            type="button"
                            className={
                              "rail-class-btn" +
                              (cls === c ? " chosen" : "") +
                              (isHidden ? " is-hidden" : "")
                            }
                            style={
                              {
                                "--cls-color": classColors[c] || "#eceff4",
                              } as React.CSSProperties
                            }
                            aria-label={`${i + 1} ${c}`}
                            onClick={() => {
                              C(c);
                              modeSet("draw");
                              H(true);
                              S("");
                            }}
                          >
                            <span className="rail-swatch" aria-hidden="true" />
                            <span className="rail-key">{i + 1}</span>
                          </button>
                        </Tooltip>
                      );
                    })}
                  </div>
                </>
              )}
            </nav>
          )}

          <div className="stage" ref={stageRef}>
            {paused ? (
              <div className="stage-pause">
                <Pause size={22} />
                <p>{tr("pausedTitle")}</p>
                <small>
                  {tr("pausedElapsed")} {timerText}
                </small>
                <Button variant="soft" size="2" onClick={togglePause}>
                  <Play size={14} />
                  {tr("resumeWork")}
                </Button>
              </div>
            ) : paired && pairView !== "side" ? (
              <PairCompareView
                mode={pairView}
                beforeUrl={urls.before || ""}
                afterUrl={urls.after || ""}
                size={t.sizes.after || t.sizes.before}
                boxes={d.boxes}
                classes={t.classes}
                classColors={classColors}
                show={show}
                hiddenClasses={hiddenClasses}
                minConfidence={minConfidence}
                cam={cam.after || cam.before || base}
                onView={(v) => view("after", v)}
                imageFilter={imageFilter}
                fillOpacity={display.fillOpacity}
              />
            ) : (
              (() => {
                const visibleSides = sides.filter(
                  (side) => !focus || focus === side,
                );
                const splitPair = visibleSides.length === 2;
                return visibleSides.map((side, sIdx) => (
                  <React.Fragment key={side}>
                    {splitPair && sIdx === 1 && (
                      <ResizeHandle
                        ariaLabel={
                          lang === "en"
                            ? "Resize Before/After split"
                            : "Thay đổi tỷ lệ chia ảnh Trước / Sau"
                        }
                        value={layoutSizes.pairSplit}
                        min={25}
                        max={75}
                        mode="percent"
                        containerRef={stageRef}
                        onChange={(v) => setLayoutPanel("pairSplit", v)}
                        onReset={() => resetLayoutPanel("pairSplit")}
                      />
                    )}
                    <Viewer
                      name={side}
                      className={
                        splitPair
                          ? sIdx === 0
                            ? "is-pair-lead"
                            : "is-pair-trail"
                          : undefined
                      }
                      style={
                        splitPair && sIdx === 0
                          ? ({
                              "--pair-split": `${layoutSizes.pairSplit}%`,
                            } as React.CSSProperties)
                          : undefined
                      }
                      url={urls[side]}
                      size={t.sizes[side]}
                      boxes={
                        isClassification
                          ? []
                          : d.boxes.filter(
                              (b) =>
                                b.side === side && b.decision !== "rejected",
                            )
                      }
                      selected={sel}
                      hovered={hoveredId}
                      focusDim={focusDim}
                      hiddenClasses={hiddenClasses}
                      minConfidence={minConfidence}
                      drawShape={drawShape}
                      showDiff={showDiff && t.step === "reviewed"}
                      diffById={step1Diff.byId}
                      removedBoxes={step1Diff.removed.filter(
                        (b) => b.side === side,
                      )}
                      classes={t.classes}
                      classColors={classColors}
                      disableDrawing={isClassification}
                      grid={grid}
                      crosshair={crosshair}
                      imageFilter={imageFilter}
                      fillOpacity={display.fillOpacity}
                      lockedIds={lockedIds}
                      onToggleLock={toggleBoxLock}
                      comments={comments}
                      pinMode={pinMode}
                      activeCommentId={activeCommentId}
                      onPlacePin={(xNorm, yNorm) => {
                        setPendingPin({ side, x: xNorm, y: yNorm });
                        if (!p.right) p.inspector();
                        setInspTab("comments");
                      }}
                      onSelectComment={(cid) => {
                        setActiveCommentId(cid);
                        if (!p.right) p.inspector();
                        setInspTab("comments");
                      }}
                      samMode={samMode}
                      samPreview={
                        samDraft?.side === side ? samSimplified : null
                      }
                      onSamClick={(xNorm, yNorm) =>
                        void handleSamClick(side, xNorm, yNorm)
                      }
                      show={show}
                      focus={!!focus}
                      expand={() => Z(focus ? "" : side)}
                      cam={cam[side] || base}
                      view={(v) => view(side, v)}
                      mode={isClassification ? "pan" : mode}
                      spacePan={spacePan}
                      pick={(id) => {
                        S(id);
                        if (id) setInspTab("objects");
                      }}
                      onHover={setHoveredId}
                      edit={(id, xy) => edit(side, id, xy)}
                      onEditShape={(id, payload) =>
                        editShape(side, id, payload)
                      }
                      onQuickAccept={(box) => acceptBox(box)}
                      onQuickRemove={(box) => removeBox(box)}
                      onQuickClass={(box, nextCls) =>
                        patchBox(box, { cls: nextCls })
                      }
                      readonly={frozen}
                    />
                  </React.Fragment>
                ));
              })()
            )}
          </div>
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

        {samDraft && samSimplified && (
          <div
            className="sam-rdp-bar"
            role="region"
            aria-label="Rút gọn đa giác SAM RDP"
          >
            <Wand2 size={14} aria-hidden="true" />
            <strong>
              SAM Polygon: {samDraft.rawPoints.length} → {samSimplified.length}{" "}
              đỉnh
            </strong>
            <label className="sam-rdp-slider">
              <span>Độ mượt RDP ({samTolerance.toFixed(1)}px)</span>
              <input
                type="range"
                min={0}
                max={12}
                step={0.5}
                value={samTolerance}
                onChange={(e) => setSamTolerance(Number(e.target.value))}
              />
            </label>
            <button
              type="button"
              className="proj-btn is-sm is-primary"
              onClick={commitSamPolygon}
            >
              <Check size={13} />
              <span>Chốt thành Polygon</span>
            </button>
            <button
              type="button"
              className="proj-btn is-sm"
              onClick={() => setSamDraft(null)}
            >
              Hủy
            </button>
          </div>
        )}

        {filmstripOpen && p.filmstrip && p.filmstrip.length > 1 && p.onJump && (
          <div className="editor-filmstrip" aria-label="Dải chọn nhanh mẫu">
            {p.filmstrip.map((item, i) => (
              <button
                key={item.id}
                type="button"
                className={
                  "film-chip" +
                  (item.id === p.current ? " is-current" : "") +
                  (item.state ? ` is-${item.state}` : "")
                }
                disabled={busy || reloading}
                onClick={() => p.onJump?.(item.id)}
              >
                <span className="film-idx">{i + 1}</span>
                <span className="film-id">{item.id}</span>
              </button>
            ))}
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
                {tr("readinessLabel")} {checklistDone}/{checklistTotal}
              </span>
            </button>
          )}
          <div className="footer-actions">
            {p.filmstrip && p.filmstrip.length > 1 && p.onJump && (
              <button
                type="button"
                className={"nav-btn" + (filmstripOpen ? " is-active" : "")}
                aria-pressed={filmstripOpen}
                title={
                  lang === "en"
                    ? "Toggle quick sample filmstrip"
                    : "Bật / tắt dải chuyển mẫu nhanh"
                }
                onClick={() => setFilmstripOpen((v) => !v)}
              >
                <Film size={13} aria-hidden="true" />
                <span>Filmstrip</span>
              </button>
            )}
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
                <span>{tr("prev")}</span>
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
                <span>{tr("next")}</span>
                <ChevronRight />
              </button>
            </div>
            <Button
              size="2"
              disabled={frozen || saveIssue?.kind === "conflict"}
              onClick={() => void submit()}
            >
              {busy && <Loader2 size={14} className="rp-spin" />}
              {locked ? tr("submitted") : tr("submitAndNext")}
              {!busy && <ArrowRight size={15} />}
            </Button>
          </div>
        </footer>
      </article>

      {p.right && (
        <>
          <ResizeHandle
            ariaLabel={
              lang === "en"
                ? "Resize right inspector panel"
                : "Thay đổi độ rộng bảng thuộc tính bên phải"
            }
            value={layoutSizes.inspector}
            min={248}
            max={540}
            invert
            onChange={(v) => setLayoutPanel("inspector", v)}
            onReset={() => resetLayoutPanel("inspector")}
          />
          <aside
            className="inspector"
            style={
              {
                "--inspector-w": `${layoutSizes.inspector}px`,
              } as React.CSSProperties
            }
          >
            <div
              className="insp-tabs"
              role="tablist"
              aria-label="Bảng thuộc tính"
            >
              <button
                type="button"
                role="tab"
                aria-selected={inspTab === "objects"}
                className={
                  "insp-tab" + (inspTab === "objects" ? " is-active" : "")
                }
                onClick={() => setInspTab("objects")}
              >
                <span>
                  {isClassification ? tr("classField") : tr("tabObjects")}
                </span>
                <span
                  className={"insp-tab-badge" + (pending > 0 ? " is-warn" : "")}
                >
                  {isClassification
                    ? (d.labels ?? []).length
                    : pending > 0
                      ? `${pending} ${tr("pendingCount")}`
                      : activeBoxes.length}
                </span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={inspTab === "summary"}
                className={
                  "insp-tab" + (inspTab === "summary" ? " is-active" : "")
                }
                onClick={() => setInspTab("summary")}
              >
                <span>{tr("tabSummary")}</span>
                {summaryMissing && !locked && (
                  <span className="insp-tab-dot" aria-hidden="true" />
                )}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={inspTab === "comments"}
                className={
                  "insp-tab" + (inspTab === "comments" ? " is-active" : "")
                }
                onClick={() => setInspTab("comments")}
              >
                <span>{lang === "en" ? "Notes" : "Ghi chú"}</span>
                {(openCommentsCount > 0 || sampleTags.length > 0) && (
                  <span
                    className={
                      "insp-tab-badge" +
                      (openCommentsCount > 0 ? " is-warn" : "")
                    }
                  >
                    {openCommentsCount || sampleTags.length}
                  </span>
                )}
              </button>
              <button
                type="button"
                className="insp-mobile-close"
                aria-label={tr("hideInspector")}
                title={tr("hideInspector")}
                onClick={p.inspector}
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>

            {inspTab === "objects" ? (
              isClassification ? (
                <ClassificationPanel
                  task={t}
                  draft={d}
                  frozen={frozen}
                  onToggleLabel={toggleClassificationLabel}
                />
              ) : (
                <ObjectInspector
                  task={t}
                  draft={d}
                  selectedId={sel}
                  hoveredId={hoveredId}
                  activeClass={cls}
                  hiddenClasses={hiddenClasses}
                  lockedIds={lockedIds}
                  onToggleLock={toggleBoxLock}
                  minConfidence={minConfidence}
                  onMinConfidenceChange={setMinConfidence}
                  frozen={frozen}
                  onSelect={(id, side) => {
                    S(id);
                    modeSet("select");
                    if (focus) Z(side);
                  }}
                  onHover={setHoveredId}
                  onPickClass={(name) => {
                    C(name);
                    modeSet("draw");
                    H(true);
                    S("");
                  }}
                  onToggleClassVisibility={toggleClassVisibility}
                  onAcceptProposal={() => {
                    if (o) acceptBox(o);
                  }}
                  onDuplicate={() => {
                    if (o)
                      editShape(o.side, "", {
                        xy: o.xy,
                        shape: o.shape || "bbox",
                        points: o.points,
                        angle: o.angle,
                      });
                  }}
                  onRemove={remove}
                  onPatch={patch}
                />
              )
            ) : inspTab === "summary" ? (
              <SampleSummary
                task={t}
                draft={d}
                real={real}
                prompt={prompt}
                frozen={frozen}
                onChange={(next) => change(next)}
                onRevealPrompt={async () => {
                  try {
                    P(await api("/instruction/" + encodeURIComponent(t.id)));
                    change({ ...latest.current!, revealed: true });
                  } catch (e) {
                    M(String(e));
                  }
                }}
              />
            ) : (
              <CommentsTagsPane
                tags={sampleTags}
                comments={comments}
                pinMode={pinMode}
                pendingPin={pendingPin}
                activeCommentId={activeCommentId}
                currentUser={identity.name}
                isAdmin={identity.role === "admin"}
                busy={busy}
                onTogglePinMode={() => setPinMode((v) => !v)}
                onCancelPendingPin={() => setPendingPin(null)}
                onAddComment={handleAddComment}
                onToggleResolve={handleToggleResolveComment}
                onDeleteComment={handleDeleteComment}
                onSelectComment={(cm) => {
                  setActiveCommentId(cm.id);
                  if (focus && cm.side !== focus) Z(cm.side);
                }}
                onUpdateTags={handleUpdateTags}
              />
            )}
          </aside>
        </>
      )}
      <GuidelinesDrawer
        open={guidelinesOpen}
        projectId={p.project}
        guidelines={guidelinesText}
        canEdit={identity.role === "admin"}
        onClose={() => setGuidelinesOpen(false)}
        onSaved={(next) => {
          setGuidelinesText(next);
          toast(
            lang === "en" ? "Guidelines saved" : "Đã lưu hướng dẫn dự án",
            "ok",
          );
        }}
      />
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
