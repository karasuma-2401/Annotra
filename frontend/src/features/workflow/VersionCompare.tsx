import { type WorkflowEvent } from "./actions";
import { CustomSelect } from "../../shared/CustomSelect";

import {
  useMemo,
  useState,
  useId,
  useRef,
  useCallback,
  useEffect,
} from "react";

import {
  extractComparableRevisions,
  type SlotState,
  type ImageState,
  type DiffFilter,
  type Camera,
  type VersionSnapshot,
  type ComparableRevision,
  parseSnapshot,
  normRect,
  orderSides,
  getSideLabel,
  buildDiffEntries,
  BASE_CAM,
  clip,
  formatRevisionOption,
  formatRevisionShort,
  formatDelta,
  getSideShort,
  formatNum,
  DECISION_LABELS,
} from "./comparison";

import {
  AlertCircle,
  Loader2,
  ArrowLeftRight,
  Eye,
  EyeOff,
  ZoomOut,
  ZoomIn,
  RotateCcw,
  Link2,
  RefreshCw,
} from "lucide-react";

import { SideStage } from "./ComparisonCanvas";

export type VersionCompareProps = {
  taskKey: string;
  history: WorkflowEvent[];
  request: (path: string, data?: unknown) => Promise<any>;
  refreshKey?: number;
};

export function VersionCompare({
  taskKey,
  history,
  request,
  refreshKey = 0,
}: VersionCompareProps) {
  const revisions = useMemo(
    () => extractComparableRevisions(history),
    [history],
  );

  const [revAKey, setRevAKey] = useState("");
  const [revBKey, setRevBKey] = useState("");

  const [slotA, setSlotA] = useState<SlotState>({
    status: "idle",
    data: null,
    error: "",
  });
  const [slotB, setSlotB] = useState<SlotState>({
    status: "idle",
    data: null,
    error: "",
  });

  const [images, setImages] = useState<Record<string, ImageState>>({});
  const [showA, setShowA] = useState(true);
  const [showB, setShowB] = useState(true);
  const [showRejected, setShowRejected] = useState(false);
  const [onlyDiffs, setOnlyDiffs] = useState(false);
  const [diffFilter, setDiffFilter] = useState<DiffFilter>("all");
  const [selectedKey, setSelectedKey] = useState("");
  const [hoveredKey, setHoveredKey] = useState("");
  const [focusSide, setFocusSide] = useState("");
  const [syncZoom, setSyncZoom] = useState(true);
  const [cams, setCams] = useState<Record<string, Camera>>({});
  const [retryNonceA, setRetryNonceA] = useState(0);
  const [retryNonceB, setRetryNonceB] = useState(0);

  const selectAId = useId();
  const selectBId = useId();

  const mountedRef = useRef(true);
  const requestRef = useRef(request);
  requestRef.current = request;

  const activeScopeRef = useRef("");
  const seqARef = useRef(0);
  const seqBRef = useRef(0);
  const snapshotCacheRef = useRef<Map<string, VersionSnapshot>>(new Map());
  const inFlightSnapshotsRef = useRef<Map<string, Promise<VersionSnapshot>>>(
    new Map(),
  );
  const blobUrlsRef = useRef<Set<string>>(new Set());
  const sideBlobMapRef = useRef<Map<string, string>>(new Map());
  const imageControllersRef = useRef<Map<string, AbortController>>(new Map());

  const revokeAllBlobsAndAbort = useCallback(() => {
    for (const ctrl of imageControllersRef.current.values()) {
      ctrl.abort();
    }
    imageControllersRef.current.clear();
    for (const url of blobUrlsRef.current) {
      URL.revokeObjectURL(url);
    }
    blobUrlsRef.current.clear();
    sideBlobMapRef.current.clear();
  }, []);

  // Track mount/unmount and clear caches + revoke blobs on taskKey/refreshKey change
  useEffect(() => {
    mountedRef.current = true;
    const scope = `${taskKey}\0${refreshKey}`;
    activeScopeRef.current = scope;
    snapshotCacheRef.current.clear();
    inFlightSnapshotsRef.current.clear();
    revokeAllBlobsAndAbort();
    setImages({});
    setCams({});
    setFocusSide("");
    setSelectedKey("");
    setHoveredKey("");

    return () => {
      mountedRef.current = false;
      activeScopeRef.current = "";
      snapshotCacheRef.current.clear();
      inFlightSnapshotsRef.current.clear();
      revokeAllBlobsAndAbort();
    };
  }, [taskKey, refreshKey, revokeAllBlobsAndAbort]);

  // Pick newest two revisions by default (A = second newest, B = newest)
  useEffect(() => {
    if (revisions.length >= 2) {
      setRevAKey((prev) =>
        prev && revisions.some((r) => r.key === prev) ? prev : revisions[1].key,
      );
      setRevBKey((prev) =>
        prev && revisions.some((r) => r.key === prev) ? prev : revisions[0].key,
      );
    } else if (revisions.length === 1) {
      setRevAKey(revisions[0].key);
      setRevBKey("");
    } else {
      setRevAKey("");
      setRevBKey("");
    }
  }, [revisions]);

  const revA = useMemo(
    () => revisions.find((r) => r.key === revAKey) ?? null,
    [revisions, revAKey],
  );
  const revB = useMemo(
    () => revisions.find((r) => r.key === revBKey) ?? null,
    [revisions, revBKey],
  );

  const fetchVersionSnapshot = useCallback(
    async (
      rev: ComparableRevision,
      scope: string,
      bypassCache: boolean,
    ): Promise<VersionSnapshot> => {
      const cacheKey = `${scope}\0${rev.key}`;
      if (!bypassCache) {
        const cached = snapshotCacheRef.current.get(cacheKey);
        if (cached) return cached;
        const pending = inFlightSnapshotsRef.current.get(cacheKey);
        if (pending) return pending;
      }

      const path =
        "versions/" +
        encodeURIComponent(taskKey) +
        "?actor=" +
        encodeURIComponent(rev.actor) +
        "&rev=" +
        rev.rev;

      const promise = requestRef
        .current(path)
        .then((raw) => {
          const parsed = parseSnapshot(raw);
          if (activeScopeRef.current === scope) {
            snapshotCacheRef.current.set(cacheKey, parsed);
          }
          return parsed;
        })
        .finally(() => {
          inFlightSnapshotsRef.current.delete(cacheKey);
        });

      inFlightSnapshotsRef.current.set(cacheKey, promise);
      return promise;
    },
    [taskKey],
  );

  // Load Version A on demand with race guard
  useEffect(() => {
    const seq = ++seqARef.current;
    const scope = `${taskKey}\0${refreshKey}`;
    if (!revA) {
      setSlotA({ status: "idle", data: null, error: "" });
      return;
    }

    const cacheKey = `${scope}\0${revA.key}`;
    const cached =
      retryNonceA === 0 ? snapshotCacheRef.current.get(cacheKey) : undefined;
    if (cached) {
      setSlotA({ status: "ready", data: cached, error: "" });
      return;
    }

    setSlotA((prev) => ({ status: "loading", data: prev.data, error: "" }));
    void fetchVersionSnapshot(revA, scope, retryNonceA > 0)
      .then((data) => {
        if (
          !mountedRef.current ||
          seq !== seqARef.current ||
          activeScopeRef.current !== scope
        ) {
          return;
        }
        setSlotA({ status: "ready", data, error: "" });
      })
      .catch((err) => {
        if (
          !mountedRef.current ||
          seq !== seqARef.current ||
          activeScopeRef.current !== scope
        ) {
          return;
        }
        setSlotA({
          status: "error",
          data: null,
          error:
            err instanceof Error && err.message
              ? err.message
              : "Không thể tải dữ liệu Bản A.",
        });
      });
  }, [revA, taskKey, refreshKey, retryNonceA, fetchVersionSnapshot]);

  // Load Version B on demand with race guard
  useEffect(() => {
    const seq = ++seqBRef.current;
    const scope = `${taskKey}\0${refreshKey}`;
    if (!revB) {
      setSlotB({ status: "idle", data: null, error: "" });
      return;
    }

    const cacheKey = `${scope}\0${revB.key}`;
    const cached =
      retryNonceB === 0 ? snapshotCacheRef.current.get(cacheKey) : undefined;
    if (cached) {
      setSlotB({ status: "ready", data: cached, error: "" });
      return;
    }

    setSlotB((prev) => ({ status: "loading", data: prev.data, error: "" }));
    void fetchVersionSnapshot(revB, scope, retryNonceB > 0)
      .then((data) => {
        if (
          !mountedRef.current ||
          seq !== seqBRef.current ||
          activeScopeRef.current !== scope
        ) {
          return;
        }
        setSlotB({ status: "ready", data, error: "" });
      })
      .catch((err) => {
        if (
          !mountedRef.current ||
          seq !== seqBRef.current ||
          activeScopeRef.current !== scope
        ) {
          return;
        }
        setSlotB({
          status: "error",
          data: null,
          error:
            err instanceof Error && err.message
              ? err.message
              : "Không thể tải dữ liệu Bản B.",
        });
      });
  }, [revB, taskKey, refreshKey, retryNonceB, fetchVersionSnapshot]);

  // Merge original image sizes from loaded snapshots
  const mergedSizes = useMemo(() => {
    const map: Record<string, [number, number]> = {};
    if (slotA.data?.sizes) {
      for (const [side, dim] of Object.entries(slotA.data.sizes)) {
        map[side] = dim;
      }
    }
    if (slotB.data?.sizes) {
      for (const [side, dim] of Object.entries(slotB.data.sizes)) {
        map[side] = dim;
      }
    }
    // Fallback if a box references a side missing from sizes
    const allBoxes = [
      ...(slotA.data?.boxes ?? []),
      ...(slotB.data?.boxes ?? []),
    ];
    for (const box of allBoxes) {
      if (!map[box.side]) {
        const [, , x2, y2] = normRect(box.xy);
        const cur = map[box.side];
        map[box.side] = [
          Math.max(cur?.[0] ?? 512, Math.ceil(x2 + 16)),
          Math.max(cur?.[1] ?? 512, Math.ceil(y2 + 16)),
        ];
      }
    }
    return map;
  }, [slotA.data, slotB.data]);

  const sides = useMemo(
    () => orderSides(Object.keys(mergedSizes)),
    [mergedSizes],
  );
  const sidesKey = sides.join("\0");

  const loadSideImage = useCallback(
    (side: string, force = false) => {
      const scope = `${taskKey}\0${refreshKey}`;
      if (!force) {
        if (
          sideBlobMapRef.current.has(side) ||
          imageControllersRef.current.has(side)
        ) {
          return;
        }
      } else {
        const prevCtrl = imageControllersRef.current.get(side);
        if (prevCtrl) {
          prevCtrl.abort();
          imageControllersRef.current.delete(side);
        }
        const prevUrl = sideBlobMapRef.current.get(side);
        if (prevUrl) {
          URL.revokeObjectURL(prevUrl);
          blobUrlsRef.current.delete(prevUrl);
          sideBlobMapRef.current.delete(side);
        }
      }

      const controller = new AbortController();
      imageControllersRef.current.set(side, controller);
      setImages((prev) => ({ ...prev, [side]: { status: "loading" } }));

      const url =
        "/api/versions/" +
        encodeURIComponent(taskKey) +
        "/image/" +
        encodeURIComponent(side);

      void (async () => {
        try {
          const res = await fetch(url, {
            method: "GET",
            headers: { "X-Studio": "1" },
            credentials: "same-origin",
            cache: "no-store",
            signal: controller.signal,
          });
          if (!res.ok) {
            const payload = await res.json().catch(() => null);
            const detail =
              payload && typeof payload.detail === "string"
                ? payload.detail
                : "";
            throw new Error(
              detail ||
                `Không tải được ảnh ${getSideLabel(side)} (HTTP ${res.status})`,
            );
          }
          const blob = await res.blob();
          if (blob.size === 0) {
            throw new Error(`Ảnh ${getSideLabel(side)} rỗng.`);
          }
          const objectUrl = URL.createObjectURL(blob);
          if (
            controller.signal.aborted ||
            !mountedRef.current ||
            activeScopeRef.current !== scope
          ) {
            URL.revokeObjectURL(objectUrl);
            return;
          }
          const existing = sideBlobMapRef.current.get(side);
          if (existing && existing !== objectUrl) {
            URL.revokeObjectURL(existing);
            blobUrlsRef.current.delete(existing);
          }
          blobUrlsRef.current.add(objectUrl);
          sideBlobMapRef.current.set(side, objectUrl);
          setImages((prev) => ({
            ...prev,
            [side]: { status: "ready", url: objectUrl },
          }));
        } catch (err) {
          if (
            controller.signal.aborted ||
            !mountedRef.current ||
            activeScopeRef.current !== scope
          ) {
            return;
          }
          setImages((prev) => ({
            ...prev,
            [side]: {
              status: "error",
              error:
                err instanceof Error && err.message
                  ? err.message
                  : `Lỗi tải ảnh ${getSideLabel(side)}.`,
            },
          }));
        } finally {
          if (imageControllersRef.current.get(side) === controller) {
            imageControllersRef.current.delete(side);
          }
        }
      })();
    },
    [taskKey, refreshKey],
  );

  // Fetch original image for each discovered side on demand
  useEffect(() => {
    if (!sidesKey) return;
    for (const side of sidesKey.split("\0")) {
      loadSideImage(side, false);
    }
  }, [sidesKey, loadSideImage]);

  // Clear focusSide if it no longer exists
  useEffect(() => {
    if (focusSide && !sides.includes(focusSide)) {
      setFocusSide("");
    }
  }, [focusSide, sides]);

  const { entries, rejectedA, rejectedB } = useMemo(
    () => buildDiffEntries(slotA.data, slotB.data, sides),
    [slotA.data, slotB.data, sides],
  );

  // Clear stale selection when revision pair changes
  useEffect(() => {
    if (selectedKey && !entries.some((e) => e.key === selectedKey)) {
      setSelectedKey("");
    }
  }, [entries, selectedKey]);

  const counts = useMemo(() => {
    let added = 0;
    let removed = 0;
    let changed = 0;
    let unchanged = 0;
    let classChanged = 0;
    let coordChanged = 0;
    for (const e of entries) {
      if (e.kind === "added") added++;
      else if (e.kind === "removed") removed++;
      else if (e.kind === "changed") {
        changed++;
        if (e.classChanged) classChanged++;
        if (e.coordChanged) coordChanged++;
      } else {
        unchanged++;
      }
    }
    return {
      total: entries.length,
      added,
      removed,
      changed,
      unchanged,
      classChanged,
      coordChanged,
      rejected: rejectedA.length + rejectedB.length,
    };
  }, [entries, rejectedA.length, rejectedB.length]);

  const filteredEntries = useMemo(() => {
    if (diffFilter === "all") {
      return onlyDiffs
        ? entries.filter((e) => e.kind !== "unchanged")
        : entries;
    }
    return entries.filter((e) => e.kind === diffFilter);
  }, [entries, diffFilter, onlyDiffs]);

  const activeZoom = useMemo(() => {
    if (!sides.length) return 1;
    const refSide =
      focusSide && sides.includes(focusSide) ? focusSide : sides[0];
    return cams[refSide]?.z ?? 1;
  }, [cams, sides, focusSide]);

  const updateSideCam = useCallback(
    (side: string, next: Camera) => {
      setCams((prev) => {
        if (syncZoom && sides.length > 1) {
          const updated: Record<string, Camera> = {};
          for (const s of sides) updated[s] = next;
          return updated;
        }
        return { ...prev, [side]: next };
      });
    },
    [syncZoom, sides],
  );

  const stepZoom = useCallback(
    (factor: number) => {
      if (!sides.length) return;
      setCams((prev) => {
        const targets = syncZoom || !focusSide ? sides : [focusSide];
        const next: Record<string, Camera> = { ...prev };
        for (const s of targets) {
          const cur = prev[s] ?? BASE_CAM;
          const z = clip(cur.z * factor, 1, 16);
          next[s] = z <= 1.01 ? BASE_CAM : { ...cur, z };
        }
        return next;
      });
    },
    [sides, syncZoom, focusSide],
  );

  const resetZoom = useCallback(() => {
    setCams({});
  }, []);

  const swapRevisions = useCallback(() => {
    if (!revAKey && !revBKey) return;
    setRevAKey(revBKey);
    setRevBKey(revAKey);
    setRetryNonceA(0);
    setRetryNonceB(0);
    setSelectedKey("");
  }, [revAKey, revBKey]);

  const selectEntry = useCallback(
    (key: string) => {
      setSelectedKey(key);
      if (!key) return;
      const entry = entries.find((e) => e.key === key);
      if (entry && focusSide && entry.side !== focusSide) {
        setFocusSide(entry.side);
      }
    },
    [entries, focusSide],
  );

  // Keyboard shortcuts when comparing (ignored while typing in form controls)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        target?.isContentEditable
      ) {
        return;
      }

      if (e.key === "1") {
        e.preventDefault();
        setShowA((v) => !v);
      } else if (e.key === "2") {
        e.preventDefault();
        setShowB((v) => !v);
      } else if (e.key === "d" || e.key === "D") {
        e.preventDefault();
        setOnlyDiffs((v) => {
          const next = !v;
          if (next) {
            setDiffFilter((f) => (f === "unchanged" ? "all" : f));
          }
          return next;
        });
      } else if (e.key === "x" || e.key === "X") {
        if (revisions.length >= 2) {
          e.preventDefault();
          swapRevisions();
        }
      } else if (e.key === "+" || e.key === "=") {
        e.preventDefault();
        stepZoom(1.25);
      } else if (e.key === "-") {
        e.preventDefault();
        stepZoom(1 / 1.25);
      } else if (e.key === "0") {
        e.preventDefault();
        resetZoom();
      } else if (e.key === "[" || e.key === "]") {
        if (!filteredEntries.length) return;
        e.preventDefault();
        const curIdx = filteredEntries.findIndex(
          (item) => item.key === selectedKey,
        );
        const nextIdx =
          e.key === "]"
            ? curIdx < 0 || curIdx >= filteredEntries.length - 1
              ? 0
              : curIdx + 1
            : curIdx <= 0
              ? filteredEntries.length - 1
              : curIdx - 1;
        selectEntry(filteredEntries[nextIdx].key);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    revisions.length,
    swapRevisions,
    stepZoom,
    resetZoom,
    filteredEntries,
    selectedKey,
    selectEntry,
  ]);

  const sameRevision = !!revA && !!revB && revA.key === revB.key;
  const visibleSides =
    focusSide && sides.includes(focusSide) ? [focusSide] : sides;
  const isInitialLoading =
    (slotA.status === "loading" && !slotA.data) ||
    (slotB.status === "loading" && !slotB.data);

  if (revisions.length === 0) {
    return (
      <div className="cmp-empty-state">
        <AlertCircle size={18} aria-hidden="true" />
        <strong>Chưa có phiên bản để so sánh</strong>
        <p>
          Cần ít nhất hai mốc lưu nháp hoặc nộp bài trong lịch sử để đối chiếu
          khung đối tượng trực quan.
        </p>
      </div>
    );
  }

  return (
    <div className="cmp-root">
      {/* Compact Revision Pickers & Layer/Zoom Controls */}
      <div className="cmp-toolbar">
        <div className="cmp-pickers">
          <div className="cmp-picker is-a">
            <label htmlFor={selectAId} className="cmp-picker-label">
              <span className="cmp-swatch is-a" aria-hidden="true" />
              <span>Bản A</span>
            </label>
            <CustomSelect
              id={selectAId}
              ariaLabel="Bản A"
              value={revAKey}
              onChange={(v) => {
                setRevAKey(v);
                setRetryNonceA(0);
              }}
              options={revisions.map((r) => ({
                value: r.key,
                label: formatRevisionOption(r),
              }))}
            />
            {slotA.status === "loading" && (
              <Loader2
                size={13}
                className="rp-spin cmp-picker-spin"
                aria-label="Đang tải Bản A"
              />
            )}
          </div>

          <button
            type="button"
            className="cmp-swap-btn"
            disabled={revisions.length < 2}
            title="Đảo Bản A ↔ Bản B (phím X)"
            aria-label="Đảo Bản A và Bản B"
            onClick={swapRevisions}
          >
            <ArrowLeftRight size={13} aria-hidden="true" />
          </button>

          <div className="cmp-picker is-b">
            <label htmlFor={selectBId} className="cmp-picker-label">
              <span className="cmp-swatch is-b" aria-hidden="true" />
              <span>Bản B</span>
            </label>
            <CustomSelect
              id={selectBId}
              ariaLabel="Bản B"
              value={revBKey}
              disabled={revisions.length < 2}
              placeholder="Cần thêm 1 phiên bản…"
              onChange={(v) => {
                setRevBKey(v);
                setRetryNonceB(0);
              }}
              options={
                revisions.length < 2
                  ? [{ value: "", label: "Cần thêm 1 phiên bản…" }]
                  : revisions.map((r) => ({
                      value: r.key,
                      label: formatRevisionOption(r),
                    }))
              }
            />
            {slotB.status === "loading" && (
              <Loader2
                size={13}
                className="rp-spin cmp-picker-spin"
                aria-label="Đang tải Bản B"
              />
            )}
          </div>
        </div>

        <div className="cmp-controls">
          <div
            className="cmp-layer-group"
            role="group"
            aria-label="Bật tắt lớp khung"
          >
            <button
              type="button"
              className={"cmp-toggle is-a" + (showA ? " is-on" : "")}
              aria-pressed={showA}
              title={`Bật/tắt lớp Bản A (${formatRevisionShort(revA)}) · phím 1`}
              onClick={() => setShowA((v) => !v)}
            >
              {showA ? (
                <Eye size={12} aria-hidden="true" />
              ) : (
                <EyeOff size={12} aria-hidden="true" />
              )}
              <span className="cmp-line-sample is-a" aria-hidden="true" />
              <span>Bản A</span>
              <span className="cmp-mini-count mono">
                {slotA.data
                  ? slotA.data.boxes.filter((b) => b.decision !== "rejected")
                      .length
                  : "—"}
              </span>
            </button>

            <button
              type="button"
              className={"cmp-toggle is-b" + (showB ? " is-on" : "")}
              aria-pressed={showB}
              disabled={!revB}
              title={`Bật/tắt lớp Bản B (${formatRevisionShort(revB)}) · phím 2`}
              onClick={() => setShowB((v) => !v)}
            >
              {showB ? (
                <Eye size={12} aria-hidden="true" />
              ) : (
                <EyeOff size={12} aria-hidden="true" />
              )}
              <span className="cmp-line-sample is-b" aria-hidden="true" />
              <span>Bản B</span>
              <span className="cmp-mini-count mono">
                {slotB.data
                  ? slotB.data.boxes.filter((b) => b.decision !== "rejected")
                      .length
                  : "—"}
              </span>
            </button>

            <button
              type="button"
              className={"cmp-toggle" + (onlyDiffs ? " is-on is-accent" : "")}
              aria-pressed={onlyDiffs}
              disabled={!revB || sameRevision}
              title="Chỉ hiển thị khung có thay đổi (phím D)"
              onClick={() => {
                setOnlyDiffs((v) => {
                  const next = !v;
                  if (next && diffFilter === "unchanged") {
                    setDiffFilter("all");
                  }
                  return next;
                });
              }}
            >
              <span>Chỉ khác biệt</span>
            </button>

            {counts.rejected > 0 && (
              <button
                type="button"
                className={"cmp-toggle" + (showRejected ? " is-on" : "")}
                aria-pressed={showRejected}
                title="Hiển thị các khung đã đánh dấu loại"
                onClick={() => setShowRejected((v) => !v)}
              >
                <span>Khung loại</span>
                <span className="cmp-mini-count mono">{counts.rejected}</span>
              </button>
            )}
          </div>

          <div
            className="cmp-zoom-group"
            role="group"
            aria-label="Thu phóng ảnh"
          >
            <button
              type="button"
              className="cmp-icon-btn"
              disabled={activeZoom <= 1}
              title="Thu nhỏ (phím -)"
              aria-label="Thu nhỏ"
              onClick={() => stepZoom(1 / 1.25)}
            >
              <ZoomOut size={13} aria-hidden="true" />
            </button>
            <span className="cmp-zoom-val mono">
              {Math.round(activeZoom * 100)}%
            </span>
            <button
              type="button"
              className="cmp-icon-btn"
              disabled={activeZoom >= 16}
              title="Phóng to (phím +)"
              aria-label="Phóng to"
              onClick={() => stepZoom(1.25)}
            >
              <ZoomIn size={13} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="cmp-icon-btn"
              disabled={activeZoom <= 1}
              title="Vừa khung (phím 0)"
              aria-label="Đặt lại thu phóng"
              onClick={resetZoom}
            >
              <RotateCcw size={12} aria-hidden="true" />
            </button>
            {sides.length > 1 && (
              <button
                type="button"
                className={"cmp-icon-btn" + (syncZoom ? " is-active" : "")}
                aria-pressed={syncZoom}
                title={
                  syncZoom
                    ? "Đang đồng bộ thu phóng hai ảnh"
                    : "Bật đồng bộ thu phóng hai ảnh"
                }
                aria-label="Đồng bộ thu phóng hai ảnh"
                onClick={() => setSyncZoom((v) => !v)}
              >
                <Link2 size={13} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Inline status/error notices */}
      {revisions.length === 1 && (
        <div className="cmp-notice is-info" role="status">
          <AlertCircle size={14} aria-hidden="true" />
          <span>
            Hiện chỉ có 1 phiên bản khả dụng ({formatRevisionShort(revA)}). Đang
            hiển thị khung của bản này; cần thêm phiên bản để đối chiếu khác
            biệt.
          </span>
        </div>
      )}

      {sameRevision && (
        <div className="cmp-notice is-info" role="status">
          <AlertCircle size={14} aria-hidden="true" />
          <span>
            Bản A và Bản B đang chọn cùng một phiên bản (
            {formatRevisionShort(revA)}) — không có khác biệt.
          </span>
        </div>
      )}

      {(slotA.status === "error" || slotB.status === "error") && (
        <div className="cmp-errors">
          {slotA.status === "error" && (
            <div className="cmp-notice is-error" role="alert">
              <AlertCircle size={14} aria-hidden="true" />
              <span>
                <strong>Bản A:</strong> {slotA.error}
              </span>
              <button
                type="button"
                className="wf-inline-btn"
                onClick={() => setRetryNonceA((n) => n + 1)}
              >
                <RefreshCw size={12} aria-hidden="true" />
                <span>Thử lại</span>
              </button>
            </div>
          )}
          {slotB.status === "error" && (
            <div className="cmp-notice is-error" role="alert">
              <AlertCircle size={14} aria-hidden="true" />
              <span>
                <strong>Bản B:</strong> {slotB.error}
              </span>
              <button
                type="button"
                className="wf-inline-btn"
                onClick={() => setRetryNonceB((n) => n + 1)}
              >
                <RefreshCw size={12} aria-hidden="true" />
                <span>Thử lại</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Main Split: Visual Stage + Differences Inspector */}
      <div className="cmp-workspace">
        <div className="cmp-stage-col">
          {isInitialLoading && sides.length === 0 ? (
            <div className="cmp-stage-loading" role="status">
              <Loader2 size={18} className="rp-spin" aria-hidden="true" />
              <span>Đang tải dữ liệu phiên bản…</span>
            </div>
          ) : sides.length === 0 ? (
            <div className="cmp-stage-loading">
              <AlertCircle size={16} aria-hidden="true" />
              <span>Chưa có dữ liệu ảnh cho phiên bản đã chọn.</span>
            </div>
          ) : (
            <div
              className={
                "cmp-stage" +
                (visibleSides.length === 1 ? " is-single" : " is-pair")
              }
            >
              {visibleSides.map((side) => (
                <SideStage
                  key={side}
                  side={side}
                  size={mergedSizes[side]}
                  image={images[side]}
                  entries={entries.filter((e) => e.side === side)}
                  rejectedA={rejectedA}
                  rejectedB={rejectedB}
                  showA={showA}
                  showB={showB}
                  showRejected={showRejected}
                  onlyDiffs={onlyDiffs}
                  selectedKey={selectedKey}
                  hoveredKey={hoveredKey}
                  cam={cams[side] ?? BASE_CAM}
                  focused={focusSide === side}
                  canExpand={sides.length > 1}
                  onExpand={() =>
                    setFocusSide((prev) => (prev === side ? "" : side))
                  }
                  onCamChange={(next) => updateSideCam(side, next)}
                  onSelect={selectEntry}
                  onHover={setHoveredKey}
                  onRetryImage={(s) => loadSideImage(s, true)}
                />
              ))}
            </div>
          )}

          <div className="cmp-legend-bar">
            <span className="cmp-legend-item">
              <span className="cmp-line-sample is-a" aria-hidden="true" />
              <span>Bản A ({formatRevisionShort(revA)}) · nét đứt</span>
            </span>
            {revB && (
              <span className="cmp-legend-item">
                <span className="cmp-line-sample is-b" aria-hidden="true" />
                <span>Bản B ({formatRevisionShort(revB)}) · nét liền</span>
              </span>
            )}
            <span className="cmp-legend-hint">
              Cuộn: thu phóng · Kéo: dịch chuyển · Phím 1/2/D/X/0/[/]
            </span>
          </div>
        </div>

        {/* Compact Diff Summary & List */}
        <aside
          className="cmp-panel"
          aria-label="Chi tiết khác biệt khung đối tượng"
        >
          <div className="cmp-panel-head">
            <h3>Khác biệt</h3>
            <span className="cmp-panel-meta mono">
              {counts.added + counts.removed + counts.changed}/{counts.total}{" "}
              thay đổi
            </span>
          </div>

          <div
            className="cmp-stats"
            role="group"
            aria-label="Lọc loại khác biệt"
          >
            <button
              type="button"
              className={
                "cmp-stat" + (diffFilter === "all" ? " is-active" : "")
              }
              aria-pressed={diffFilter === "all"}
              onClick={() => setDiffFilter("all")}
            >
              <span>Tất cả</span>
              <strong className="mono">{counts.total}</strong>
            </button>
            <button
              type="button"
              className={
                "cmp-stat is-added" +
                (diffFilter === "added" ? " is-active" : "")
              }
              aria-pressed={diffFilter === "added"}
              onClick={() =>
                setDiffFilter((f) => (f === "added" ? "all" : "added"))
              }
            >
              <span>+Thêm</span>
              <strong className="mono">{counts.added}</strong>
            </button>
            <button
              type="button"
              className={
                "cmp-stat is-removed" +
                (diffFilter === "removed" ? " is-active" : "")
              }
              aria-pressed={diffFilter === "removed"}
              onClick={() =>
                setDiffFilter((f) => (f === "removed" ? "all" : "removed"))
              }
            >
              <span>−Bỏ</span>
              <strong className="mono">{counts.removed}</strong>
            </button>
            <button
              type="button"
              className={
                "cmp-stat is-changed" +
                (diffFilter === "changed" ? " is-active" : "")
              }
              aria-pressed={diffFilter === "changed"}
              onClick={() =>
                setDiffFilter((f) => (f === "changed" ? "all" : "changed"))
              }
            >
              <span>~Sửa</span>
              <strong className="mono">{counts.changed}</strong>
            </button>
            <button
              type="button"
              className={
                "cmp-stat is-same" +
                (diffFilter === "unchanged" ? " is-active" : "")
              }
              aria-pressed={diffFilter === "unchanged"}
              onClick={() => {
                setDiffFilter((f) => {
                  const next = f === "unchanged" ? "all" : "unchanged";
                  if (next === "unchanged") setOnlyDiffs(false);
                  return next;
                });
              }}
            >
              <span>=Giữ</span>
              <strong className="mono">{counts.unchanged}</strong>
            </button>
          </div>

          {(counts.classChanged > 0 || counts.coordChanged > 0) && (
            <div className="cmp-subsummary">
              {counts.classChanged > 0 && (
                <span>
                  Đổi nhãn:{" "}
                  <strong className="mono">{counts.classChanged}</strong>
                </span>
              )}
              {counts.coordChanged > 0 && (
                <span>
                  Đổi tọa độ:{" "}
                  <strong className="mono">{counts.coordChanged}</strong>
                </span>
              )}
            </div>
          )}

          <div className="cmp-diff-list">
            {filteredEntries.length === 0 ? (
              <p className="cmp-diff-empty">
                {entries.length === 0
                  ? "Không có khung đối tượng nào trong hai phiên bản này."
                  : "Không có mục phù hợp với bộ lọc hiện tại."}
              </p>
            ) : (
              filteredEntries.map((entry) => {
                const isSelected = entry.key === selectedKey;
                const rectA = entry.a ? normRect(entry.a.xy) : null;
                const rectB = entry.b ? normRect(entry.b.xy) : null;
                const badgeLabel =
                  entry.kind === "added"
                    ? "Mới thêm"
                    : entry.kind === "removed"
                      ? "Đã bỏ"
                      : entry.kind === "unchanged"
                        ? "Giữ nguyên"
                        : entry.classChanged && entry.coordChanged
                          ? "Đổi nhãn và tọa độ"
                          : entry.classChanged
                            ? "Đổi nhãn"
                            : "Đổi tọa độ";

                const deltas: string[] = [];
                if (entry.coordChanged) {
                  if (Math.abs(entry.dcx) >= 0.5)
                    deltas.push(`Δx ${formatDelta(entry.dcx)}`);
                  if (Math.abs(entry.dcy) >= 0.5)
                    deltas.push(`Δy ${formatDelta(entry.dcy)}`);
                  if (Math.abs(entry.dw) >= 0.5)
                    deltas.push(`Δw ${formatDelta(entry.dw)}`);
                  if (Math.abs(entry.dh) >= 0.5)
                    deltas.push(`Δh ${formatDelta(entry.dh)}`);
                  if (deltas.length === 0) {
                    deltas.push(
                      `Δ(${formatDelta(entry.dx1)},${formatDelta(entry.dy1)},${formatDelta(entry.dx2)},${formatDelta(entry.dy2)})`,
                    );
                  }
                }

                return (
                  <button
                    key={entry.key}
                    type="button"
                    aria-pressed={isSelected}
                    className={
                      "cmp-diff-item is-" +
                      entry.kind +
                      (isSelected ? " is-selected" : "")
                    }
                    onClick={() => selectEntry(isSelected ? "" : entry.key)}
                    onMouseEnter={() => setHoveredKey(entry.key)}
                    onMouseLeave={() => setHoveredKey("")}
                  >
                    <div className="cmp-diff-top">
                      <span className="cmp-side-chip" data-side={entry.side}>
                        {getSideShort(entry.side)}
                      </span>
                      <span className={"cmp-kind-badge is-" + entry.kind}>
                        {badgeLabel}
                      </span>
                      {entry.iou !== null && entry.coordChanged && (
                        <span
                          className="cmp-iou-badge mono"
                          title="Độ chồng khớp IoU giữa Bản A và Bản B"
                        >
                          IoU {Math.round(entry.iou * 100)}%
                        </span>
                      )}
                      <span className="cmp-idx-tags mono">
                        {entry.indexA !== null && (
                          <span className="is-a">A{entry.indexA}</span>
                        )}
                        {entry.indexB !== null && (
                          <span className="is-b">B{entry.indexB}</span>
                        )}
                      </span>
                    </div>

                    <div className="cmp-diff-cls">
                      {entry.classChanged && entry.a && entry.b ? (
                        <>
                          <span className="cmp-cls-old">
                            {entry.a.cls || "—"}
                          </span>
                          <span className="cmp-cls-arrow" aria-hidden="true">
                            →
                          </span>
                          <span className="cmp-cls-new">
                            {entry.b.cls || "—"}
                          </span>
                        </>
                      ) : (
                        <span className="cmp-cls-same">
                          {(entry.b ?? entry.a)?.cls || "—"}
                        </span>
                      )}
                    </div>

                    <div className="cmp-diff-coords mono">
                      {rectA && (!rectB || entry.coordChanged) && (
                        <div className="cmp-coord-line">
                          <span className="cmp-coord-ver is-a">A</span>
                          <span>
                            [{formatNum(rectA[0])}, {formatNum(rectA[1])},{" "}
                            {formatNum(rectA[2])}, {formatNum(rectA[3])}]
                          </span>
                          <span className="cmp-coord-wh">
                            {formatNum(rectA[2] - rectA[0])}×
                            {formatNum(rectA[3] - rectA[1])}
                          </span>
                        </div>
                      )}
                      {rectB && (
                        <div className="cmp-coord-line">
                          <span className="cmp-coord-ver is-b">
                            {rectA && !entry.coordChanged ? "A=B" : "B"}
                          </span>
                          <span>
                            [{formatNum(rectB[0])}, {formatNum(rectB[1])},{" "}
                            {formatNum(rectB[2])}, {formatNum(rectB[3])}]
                          </span>
                          <span className="cmp-coord-wh">
                            {formatNum(rectB[2] - rectB[0])}×
                            {formatNum(rectB[3] - rectB[1])}
                          </span>
                        </div>
                      )}
                    </div>

                    {deltas.length > 0 && (
                      <div className="cmp-deltas mono">
                        {deltas.map((d) => (
                          <span key={d} className="cmp-delta-chip">
                            {d}
                          </span>
                        ))}
                      </div>
                    )}

                    {(entry.note ||
                      (entry.a &&
                        entry.b &&
                        entry.a.decision !== entry.b.decision)) && (
                      <div className="cmp-diff-note">
                        {entry.a &&
                          entry.b &&
                          entry.a.decision !== entry.b.decision && (
                            <span>
                              Trạng thái:{" "}
                              {DECISION_LABELS[entry.a.decision] ||
                                entry.a.decision ||
                                "—"}{" "}
                              →{" "}
                              {DECISION_LABELS[entry.b.decision] ||
                                entry.b.decision ||
                                "—"}
                            </span>
                          )}
                        {entry.note && <span>{entry.note}</span>}
                      </div>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
