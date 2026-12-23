import {
  type Stage,
  STAGE_LABEL,
  type AdminTab,
  type InsightsPayload,
  type RowSortKey,
  type SortDir,
  type MemberSortKey,
  type ReleaseDownloadState,
  normalizeInsights,
  type InsightRow,
  STAGE_RANK,
  isSideComplete,
  type InsightComparison,
  formatDecisionLabel,
  formatActionLabel,
  slugifyFilePart,
  makeTimestampSlug,
  isRecord,
  triggerJsonBlobDownload,
  formatBytes,
  formatTimeShort,
  formatDuration,
  STAGE_ORDER,
  formatModeLabel,
  formatUnixSeconds,
  formatStatusLabel,
} from "./report";

import {
  useState,
  useRef,
  useEffect,
  useCallback,
  useMemo,
  Fragment,
} from "react";

import {
  BarChart3,
  ChevronUp,
  ChevronDown,
  RefreshCw,
  Download,
  X,
  AlertCircle,
  Layers,
  CheckCircle2,
  ClipboardCheck,
  GitCompare,
  Clock,
  Users,
  History,
  FileJson,
  Search,
  Filter,
  Inbox,
  ArrowUpDown,
  ChevronRight,
  Cpu,
  Check,
  Copy,
} from "lucide-react";

function StageBadge({ stage }: { stage: Stage }) {
  return (
    <span className={`insights-badge insights-stage-${stage}`}>
      <span className="insights-badge-dot" aria-hidden="true" />
      {STAGE_LABEL[stage]}
    </span>
  );
}

export default function Insights({
  request,
}: {
  request: (path: string, data?: unknown) => Promise<any>;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<AdminTab>("progress");
  const [data, setData] = useState<InsightsPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  // Tab 1: Progress filters & sorting
  const [searchQuery, setSearchQuery] = useState("");
  const [batchFilter, setBatchFilter] = useState("all");
  const [stageFilter, setStageFilter] = useState<"all" | Stage>("all");
  const [modeFilter, setModeFilter] = useState("all");
  const [runFilter, setRunFilter] = useState<"all" | "with_run" | "no_run">(
    "all",
  );
  const [rowSortKey, setRowSortKey] = useState<RowSortKey>("batch");
  const [rowSortDir, setRowSortDir] = useState<SortDir>("asc");

  // Tab 2: Review Center
  const [reviewStageFocus, setReviewStageFocus] = useState<Stage>("review");
  const [reviewSearch, setReviewSearch] = useState("");
  const [reviewBatchFilter, setReviewBatchFilter] = useState("all");
  const [expandedReviewId, setExpandedReviewId] = useState<string | null>(null);

  // Tab 3: Operations sorting
  const [memberSortKey, setMemberSortKey] = useState<MemberSortKey>("seconds");
  const [memberSortDir, setMemberSortDir] = useState<SortDir>("desc");

  // Tab 4: Comparisons filters
  const [compSearch, setCompSearch] = useState("");
  const [onlyCountDiff, setOnlyCountDiff] = useState(false);

  // Tab 5: Audit log filters
  const [auditSearch, setAuditSearch] = useState("");
  const [auditActorFilter, setAuditActorFilter] = useState("all");
  const [auditActionFilter, setAuditActionFilter] = useState("all");
  const [auditSortDir, setAuditSortDir] = useState<SortDir>("desc");

  // Tab 6: Release export
  const [releaseLoading, setReleaseLoading] = useState(false);
  const [releaseError, setReleaseError] = useState<string | null>(null);
  const [lastRelease, setLastRelease] = useState<ReleaseDownloadState | null>(
    null,
  );
  const [snapshotNotice, setSnapshotNotice] = useState<string | null>(null);
  const [showReleasePreview, setShowReleasePreview] = useState(false);
  const [copiedJson, setCopiedJson] = useState(false);

  const reqSeqRef = useRef(0);
  const copyTimerRef = useRef<number | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const handleClose = useCallback(() => {
    setIsOpen(false);
    window.requestAnimationFrame(() => {
      triggerRef.current?.focus();
    });
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    panelRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        handleClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, handleClose]);

  const fetchInsights = useCallback(async () => {
    const seq = ++reqSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const raw: unknown = await request("insights");
      if (seq !== reqSeqRef.current) return;
      const normalized = normalizeInsights(raw);
      setData(normalized);
      setLastUpdated(new Date());
    } catch (err: unknown) {
      if (seq !== reqSeqRef.current) return;
      const message =
        err instanceof Error && err.message
          ? err.message
          : "Không thể tải dữ liệu báo cáo. Vui lòng thử lại.";
      setError(message);
    } finally {
      if (seq === reqSeqRef.current) {
        setLoading(false);
      }
    }
  }, [request]);

  const handleToggleOpen = useCallback(() => {
    if (isOpen) {
      handleClose();
      return;
    }
    setIsOpen(true);
    void fetchInsights();
  }, [isOpen, handleClose, fetchInsights]);

  // Derived collections
  const rows = data?.rows ?? [];
  const members = data?.members ?? [];
  const decisions = data?.decisions ?? {};
  const comparisons = data?.comparisons ?? [];
  const audit = data?.audit ?? [];

  const rowById = useMemo(() => {
    const map = new Map<string, InsightRow>();
    for (const row of rows) {
      map.set(row.id, row);
    }
    return map;
  }, [rows]);

  const stageCounts = useMemo(() => {
    const counts: Record<Stage, number> = {
      unassigned: 0,
      todo: 0,
      draft: 0,
      review: 0,
      done: 0,
    };
    for (const row of rows) {
      counts[row.stage] += 1;
    }
    return counts;
  }, [rows]);

  const totalImages = useMemo(
    () => rows.reduce((acc, row) => acc + row.images, 0),
    [rows],
  );

  const uniqueBatches = useMemo(() => {
    const set = new Set<string>();
    for (const row of rows) {
      if (row.batch) set.add(row.batch);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "vi"));
  }, [rows]);

  const uniqueModes = useMemo(() => {
    const set = new Set<string>();
    for (const row of rows) {
      if (row.mode) set.add(row.mode);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "vi"));
  }, [rows]);

  const batchSummaries = useMemo(() => {
    const map = new Map<
      string,
      {
        batch: string;
        total: number;
        images: number;
        counts: Record<Stage, number>;
      }
    >();
    for (const row of rows) {
      const key = row.batch || "(Không có lô)";
      let entry = map.get(key);
      if (!entry) {
        entry = {
          batch: key,
          total: 0,
          images: 0,
          counts: { unassigned: 0, todo: 0, draft: 0, review: 0, done: 0 },
        };
        map.set(key, entry);
      }
      entry.total += 1;
      entry.images += row.images;
      entry.counts[row.stage] += 1;
    }
    return Array.from(map.values()).sort((a, b) =>
      a.batch.localeCompare(b.batch, "vi"),
    );
  }, [rows]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = rows.filter((row) => {
      if (batchFilter !== "all") {
        const rowBatch = row.batch || "(Không có lô)";
        if (rowBatch !== batchFilter) return false;
      }
      if (stageFilter !== "all" && row.stage !== stageFilter) return false;
      if (modeFilter !== "all" && row.mode !== modeFilter) return false;
      if (runFilter === "with_run" && !row.run) return false;
      if (runFilter === "no_run" && row.run) return false;
      if (q) {
        const hay =
          `${row.id} ${row.batch} ${row.mode} ${row.a} ${row.b} ${row.version} ${row.run ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sorted = [...list].sort((x, y) => {
      let cmp = 0;
      switch (rowSortKey) {
        case "id":
          cmp = x.id.localeCompare(y.id, "vi", { numeric: true });
          break;
        case "batch":
          cmp =
            x.batch.localeCompare(y.batch, "vi", { numeric: true }) ||
            x.id.localeCompare(y.id, "vi", { numeric: true });
          break;
        case "stage":
          cmp = STAGE_RANK[x.stage] - STAGE_RANK[y.stage];
          break;
        case "version":
          cmp = x.version.localeCompare(y.version, "vi", { numeric: true });
          break;
        case "images":
          cmp = x.images - y.images;
          break;
      }
      return rowSortDir === "asc" ? cmp : -cmp;
    });
    return sorted;
  }, [
    rows,
    batchFilter,
    stageFilter,
    modeFilter,
    runFilter,
    searchQuery,
    rowSortKey,
    rowSortDir,
  ]);

  const hasActiveProgressFilters =
    searchQuery.trim() !== "" ||
    batchFilter !== "all" ||
    stageFilter !== "all" ||
    modeFilter !== "all" ||
    runFilter !== "all";

  const resetProgressFilters = useCallback(() => {
    setSearchQuery("");
    setBatchFilter("all");
    setStageFilter("all");
    setModeFilter("all");
    setRunFilter("all");
  }, []);

  const toggleRowSort = useCallback(
    (key: RowSortKey) => {
      if (rowSortKey === key) {
        setRowSortDir((prevDir) => (prevDir === "asc" ? "desc" : "asc"));
      } else {
        setRowSortKey(key);
        setRowSortDir("asc");
      }
    },
    [rowSortKey],
  );

  // Independent comparisons: strictly ONLY pairs where BOTH left & right are complete
  const eligibleComparisons = useMemo(() => {
    return comparisons.filter(
      (c) => isSideComplete(c.left.status) && isSideComplete(c.right.status),
    );
  }, [comparisons]);

  const hiddenComparisonsCount =
    comparisons.length - eligibleComparisons.length;

  const eligibleComparisonById = useMemo(() => {
    const map = new Map<string, InsightComparison>();
    for (const c of eligibleComparisons) {
      map.set(c.id, c);
    }
    return map;
  }, [eligibleComparisons]);

  const preparedComparisons = useMemo(() => {
    const q = compSearch.trim().toLowerCase();
    return eligibleComparisons
      .map((item) => {
        const keys = Array.from(
          new Set([
            ...Object.keys(item.left.counts),
            ...Object.keys(item.right.counts),
          ]),
        ).sort((a, b) => a.localeCompare(b, "vi"));

        const entries = keys.map((key) => {
          const leftVal = item.left.counts[key] ?? 0;
          const rightVal = item.right.counts[key] ?? 0;
          return { key, leftVal, rightVal, diff: leftVal - rightVal };
        });

        const totalLeft = entries.reduce((acc, e) => acc + e.leftVal, 0);
        const totalRight = entries.reduce((acc, e) => acc + e.rightVal, 0);
        const hasDiff = entries.some((e) => e.diff !== 0);
        const linkedRow = rowById.get(item.id) ?? null;

        return {
          item,
          entries,
          totalLeft,
          totalRight,
          totalDiff: totalLeft - totalRight,
          hasDiff,
          linkedRow,
        };
      })
      .filter((entry) => {
        if (onlyCountDiff && !entry.hasDiff) return false;
        if (q) {
          const rowPart = entry.linkedRow
            ? `${entry.linkedRow.batch} ${entry.linkedRow.a} ${entry.linkedRow.b}`
            : "";
          const keyPart = entry.entries.map((e) => e.key).join(" ");
          const hay = `${entry.item.id} ${rowPart} ${keyPart}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
  }, [eligibleComparisons, compSearch, onlyCountDiff, rowById]);

  // Review Center list
  const reviewRows = useMemo(() => {
    const q = reviewSearch.trim().toLowerCase();
    return rows.filter((row) => {
      if (row.stage !== reviewStageFocus) return false;
      if (reviewBatchFilter !== "all" && row.batch !== reviewBatchFilter) {
        return false;
      }
      if (q) {
        const hay =
          `${row.id} ${row.batch} ${row.mode} ${row.a} ${row.b} ${row.run ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rows, reviewStageFocus, reviewBatchFilter, reviewSearch]);

  // Operations: members + AI decisions
  const totalMemberSeconds = useMemo(
    () => members.reduce((acc, m) => acc + m.seconds, 0),
    [members],
  );

  const totalMemberSubmitted = useMemo(
    () => members.reduce((acc, m) => acc + m.submitted, 0),
    [members],
  );

  const maxMemberSeconds = useMemo(
    () => members.reduce((max, m) => (m.seconds > max ? m.seconds : max), 0),
    [members],
  );

  const sortedMembers = useMemo(() => {
    return [...members].sort((x, y) => {
      let cmp = 0;
      const xAvg = x.submitted > 0 ? x.seconds / x.submitted : 0;
      const yAvg = y.submitted > 0 ? y.seconds / y.submitted : 0;
      switch (memberSortKey) {
        case "name":
          cmp = x.name.localeCompare(y.name, "vi");
          break;
        case "submitted":
          cmp = x.submitted - y.submitted;
          break;
        case "seconds":
          cmp = x.seconds - y.seconds;
          break;
        case "avg":
          cmp = xAvg - yAvg;
          break;
      }
      return memberSortDir === "asc" ? cmp : -cmp;
    });
  }, [members, memberSortKey, memberSortDir]);

  const toggleMemberSort = useCallback(
    (key: MemberSortKey) => {
      if (memberSortKey === key) {
        setMemberSortDir((prevDir) => (prevDir === "asc" ? "desc" : "asc"));
      } else {
        setMemberSortKey(key);
        setMemberSortDir(key === "name" ? "asc" : "desc");
      }
    },
    [memberSortKey],
  );

  const decisionEntries = useMemo(() => {
    const entries = Object.entries(decisions).map(([key, count]) => ({
      key,
      count: Math.max(0, count),
      label: formatDecisionLabel(key),
    }));
    entries.sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
    return entries;
  }, [decisions]);

  const totalDecisions = useMemo(
    () => decisionEntries.reduce((acc, item) => acc + item.count, 0),
    [decisionEntries],
  );

  // Audit log
  const auditActors = useMemo(() => {
    const set = new Set<string>();
    for (const item of audit) {
      if (item.actor) set.add(item.actor);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "vi"));
  }, [audit]);

  const auditActions = useMemo(() => {
    const set = new Set<string>();
    for (const item of audit) {
      if (item.action) set.add(item.action);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "vi"));
  }, [audit]);

  const filteredAudit = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    const list = audit.filter((entry) => {
      if (auditActorFilter !== "all" && entry.actor !== auditActorFilter) {
        return false;
      }
      if (auditActionFilter !== "all" && entry.action !== auditActionFilter) {
        return false;
      }
      if (q) {
        const hay =
          `${entry.actor} ${entry.action} ${formatActionLabel(entry.action)} ${entry.target}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) =>
      auditSortDir === "desc" ? b.at - a.at : a.at - b.at,
    );
  }, [audit, auditActorFilter, auditActionFilter, auditSearch, auditSortDir]);

  // Export submitted pairs as a downloadable JSON file
  const handleDownloadRelease = useCallback(async () => {
    setReleaseLoading(true);
    setReleaseError(null);
    try {
      const result: unknown = await request("release");
      const now = new Date();
      const versionTag = slugifyFilePart(
        (data?.project ?? "").trim().slice(0, 10),
      );
      let filename = `annotra-${versionTag}-pilot-${makeTimestampSlug(now)}.json`;
      let jsonText: string;

      if (result instanceof Blob) {
        jsonText = await result.text();
      } else if (typeof result === "string") {
        jsonText = result;
      } else {
        if (
          isRecord(result) &&
          typeof result.filename === "string" &&
          result.filename.trim() !== ""
        ) {
          filename = result.filename.trim().endsWith(".json")
            ? result.filename.trim()
            : `${result.filename.trim()}.json`;
        }
        jsonText = JSON.stringify(result ?? {}, null, 2);
      }

      const bytes = triggerJsonBlobDownload(jsonText, filename);
      setLastRelease({
        filename,
        bytes,
        at: now,
        jsonText,
      });
    } catch (err: unknown) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : "Không thể xuất tệp dữ liệu. Vui lòng thử lại.";
      setReleaseError(message);
    } finally {
      setReleaseLoading(false);
    }
  }, [request, data?.project]);

  const handleDownloadInsightsSnapshot = useCallback(() => {
    if (!data) return;
    const now = new Date();
    const versionTag = slugifyFilePart(data.project.trim().slice(0, 10));
    const filename = `annotra-${versionTag}-bao-cao-${makeTimestampSlug(now)}.json`;
    const jsonText = JSON.stringify(data, null, 2);
    const bytes = triggerJsonBlobDownload(jsonText, filename);
    setSnapshotNotice(
      `Đã tải tệp ${filename} (${formatBytes(bytes)}) lúc ${formatTimeShort(now)}.`,
    );
  }, [data]);

  const handleCopyReleaseJson = useCallback(async () => {
    if (!lastRelease || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(lastRelease.jsonText);
      setCopiedJson(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedJson(false);
      }, 2000);
    } catch {
      // Ignore clipboard permission failures gracefully.
    }
  }, [lastRelease]);

  const completionPercent =
    rows.length > 0 ? Math.round((stageCounts.done / rows.length) * 100) : 0;

  const projectChecksum = data?.project.trim() ?? "";
  const projectVersionLabel = projectChecksum
    ? `Phiên bản ${projectChecksum.slice(0, 10)}`
    : "";

  return (
    <section className="insights-root" aria-label="Báo cáo và xuất dữ liệu">
      <div className="insights-trigger-row">
        <button
          ref={triggerRef}
          type="button"
          className="insights-trigger"
          aria-expanded={isOpen}
          aria-controls="insights-admin-panel"
          onClick={handleToggleOpen}
        >
          <BarChart3 size={14} aria-hidden="true" />
          <span>Báo cáo</span>
          {data && (
            <span className="insights-trigger-badge">
              {stageCounts.done}/{rows.length}
            </span>
          )}
          {isOpen ? (
            <ChevronUp size={14} aria-hidden="true" />
          ) : (
            <ChevronDown size={14} aria-hidden="true" />
          )}
        </button>
      </div>

      {isOpen && (
        <>
          <div
            className="insights-backdrop"
            aria-hidden="true"
            onClick={handleClose}
          />
          <div
            id="insights-admin-panel"
            ref={panelRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby="insights-panel-title"
            className="insights-panel"
          >
            <div className="insights-header">
              <div className="insights-header-left">
                <h2 id="insights-panel-title" className="insights-title">
                  <BarChart3 size={15} aria-hidden="true" />
                  <span>Báo cáo vận hành</span>
                </h2>
                {projectVersionLabel && (
                  <span
                    className="insights-project-pill insights-mono"
                    title={projectChecksum}
                  >
                    {projectVersionLabel}
                  </span>
                )}
                {lastUpdated && (
                  <span className="insights-meta-text">
                    Cập nhật lúc {formatTimeShort(lastUpdated)}
                  </span>
                )}
              </div>

              <div className="insights-header-actions">
                <button
                  type="button"
                  className="insights-btn"
                  onClick={() => void fetchInsights()}
                  disabled={loading}
                >
                  <RefreshCw
                    size={13}
                    className={loading ? "insights-spin" : undefined}
                    aria-hidden="true"
                  />
                  <span>{loading ? "Đang tải…" : "Làm mới"}</span>
                </button>
                <button
                  type="button"
                  className="insights-btn insights-btn-primary"
                  onClick={() => void handleDownloadRelease()}
                  disabled={releaseLoading || loading}
                  title="Xuất các cặp mẫu đã nộp đầy đủ cả hai lượt (chỉ dùng cho thử nghiệm)"
                >
                  <Download size={13} aria-hidden="true" />
                  <span>{releaseLoading ? "Đang xuất…" : "Xuất dữ liệu"}</span>
                </button>
                <button
                  type="button"
                  className="insights-btn insights-btn-close"
                  onClick={handleClose}
                  aria-label="Đóng bảng báo cáo"
                  title="Đóng (Esc)"
                >
                  <X size={14} aria-hidden="true" />
                  <span>Đóng</span>
                </button>
              </div>
            </div>

            {error && (
              <div className="insights-alert-strip">
                <div
                  className="insights-notice insights-notice-danger"
                  role="alert"
                >
                  <AlertCircle
                    size={15}
                    style={{ flexShrink: 0, marginTop: 1 }}
                  />
                  <div style={{ flex: 1 }}>
                    <strong>Không tải được dữ liệu:</strong> {error}
                  </div>
                  <button
                    type="button"
                    className="insights-btn"
                    onClick={() => void fetchInsights()}
                  >
                    Thử lại
                  </button>
                </div>
              </div>
            )}

            {!data && loading && !error && (
              <div className="insights-body">
                <div className="insights-empty">
                  <RefreshCw size={20} className="insights-spin" />
                  <div className="insights-empty-title">
                    Đang tải báo cáo vận hành…
                  </div>
                  <div className="insights-empty-sub">
                    Đang tổng hợp tiến độ theo lô, hàng đợi duyệt và nhật ký
                    hoạt động.
                  </div>
                </div>
              </div>
            )}

            {data && (
              <>
                <div className="insights-kpis">
                  <div className="insights-kpi">
                    <span className="insights-kpi-label">
                      <Layers size={12} aria-hidden="true" />
                      Tổng mục dữ liệu
                    </span>
                    <span className="insights-kpi-value">{rows.length}</span>
                    <span className="insights-kpi-sub">
                      {uniqueBatches.length} lô · {totalImages} ảnh
                    </span>
                  </div>

                  <div className="insights-kpi">
                    <span className="insights-kpi-label">
                      <CheckCircle2 size={12} aria-hidden="true" />
                      Tiến độ hoàn tất
                    </span>
                    <span className="insights-kpi-value">
                      {completionPercent}%
                    </span>
                    <span className="insights-kpi-sub">
                      {stageCounts.done} / {rows.length} hoàn tất
                    </span>
                  </div>

                  <button
                    type="button"
                    className="insights-kpi insights-kpi-clickable"
                    onClick={() => {
                      setReviewStageFocus("review");
                      setActiveTab("review");
                    }}
                  >
                    <span className="insights-kpi-label">
                      <ClipboardCheck size={12} aria-hidden="true" />
                      Đang chờ duyệt
                    </span>
                    <span className="insights-kpi-value">
                      {stageCounts.review}
                    </span>
                    <span className="insights-kpi-sub">Mở Trung tâm duyệt</span>
                  </button>

                  <button
                    type="button"
                    className="insights-kpi insights-kpi-clickable"
                    onClick={() => setActiveTab("comparisons")}
                  >
                    <span className="insights-kpi-label">
                      <GitCompare size={12} aria-hidden="true" />
                      Cặp đối chiếu đủ điều kiện
                    </span>
                    <span className="insights-kpi-value">
                      {eligibleComparisons.length}
                    </span>
                    <span className="insights-kpi-sub">
                      {hiddenComparisonsCount > 0
                        ? `${hiddenComparisonsCount} cặp chưa hoàn tất 2 phía`
                        : "Tất cả cặp đã hoàn tất 2 phía"}
                    </span>
                  </button>

                  <div className="insights-kpi">
                    <span className="insights-kpi-label">
                      <Clock size={12} aria-hidden="true" />
                      Thời gian gán nhãn
                    </span>
                    <span className="insights-kpi-value">
                      {formatDuration(totalMemberSeconds)}
                    </span>
                    <span className="insights-kpi-sub">
                      {members.length} thành viên · {totalMemberSubmitted} lượt
                      nộp
                    </span>
                  </div>
                </div>

                <div
                  className="insights-tabs"
                  role="tablist"
                  aria-label="Các mục quản trị báo cáo"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === "progress"}
                    className={`insights-tab ${
                      activeTab === "progress" ? "insights-tab-active" : ""
                    }`}
                    onClick={() => setActiveTab("progress")}
                  >
                    <Layers size={13} aria-hidden="true" />
                    <span>Tiến độ lô</span>
                    <span className="insights-tab-count">{rows.length}</span>
                  </button>

                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === "review"}
                    className={`insights-tab ${
                      activeTab === "review" ? "insights-tab-active" : ""
                    }`}
                    onClick={() => setActiveTab("review")}
                  >
                    <ClipboardCheck size={13} aria-hidden="true" />
                    <span>Trung tâm duyệt</span>
                    <span className="insights-tab-count">
                      {stageCounts.review}
                    </span>
                  </button>

                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === "operations"}
                    className={`insights-tab ${
                      activeTab === "operations" ? "insights-tab-active" : ""
                    }`}
                    onClick={() => setActiveTab("operations")}
                  >
                    <Users size={13} aria-hidden="true" />
                    <span>Vận hành &amp; AI</span>
                    <span className="insights-tab-count">{members.length}</span>
                  </button>

                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === "comparisons"}
                    className={`insights-tab ${
                      activeTab === "comparisons" ? "insights-tab-active" : ""
                    }`}
                    onClick={() => setActiveTab("comparisons")}
                  >
                    <GitCompare size={13} aria-hidden="true" />
                    <span>Đối chiếu độc lập</span>
                    <span className="insights-tab-count">
                      {eligibleComparisons.length}
                    </span>
                  </button>

                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === "audit"}
                    className={`insights-tab ${
                      activeTab === "audit" ? "insights-tab-active" : ""
                    }`}
                    onClick={() => setActiveTab("audit")}
                  >
                    <History size={13} aria-hidden="true" />
                    <span>Nhật ký</span>
                    <span className="insights-tab-count">{audit.length}</span>
                  </button>

                  <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === "export"}
                    className={`insights-tab ${
                      activeTab === "export" ? "insights-tab-active" : ""
                    }`}
                    onClick={() => setActiveTab("export")}
                  >
                    <FileJson size={13} aria-hidden="true" />
                    <span>Xuất dữ liệu</span>
                  </button>
                </div>

                <div className="insights-body" role="tabpanel">
                  {/* TAB 1: BATCH PROGRESS TABLE & FILTERS */}
                  {activeTab === "progress" && (
                    <>
                      {batchSummaries.length > 0 && (
                        <div className="insights-batch-grid">
                          {batchSummaries.map((b) => {
                            const donePct =
                              b.total > 0
                                ? Math.round((b.counts.done / b.total) * 100)
                                : 0;
                            const isSelected = batchFilter === b.batch;
                            return (
                              <button
                                key={b.batch}
                                type="button"
                                className={`insights-batch-card ${
                                  isSelected ? "insights-batch-card-active" : ""
                                }`}
                                onClick={() =>
                                  setBatchFilter((prev) =>
                                    prev === b.batch ? "all" : b.batch,
                                  )
                                }
                                title={`Lọc theo lô ${b.batch}`}
                              >
                                <div className="insights-batch-top">
                                  <span className="insights-batch-name">
                                    {b.batch}
                                  </span>
                                  <span className="insights-batch-pct">
                                    {donePct}%
                                  </span>
                                </div>
                                <div
                                  className="insights-progress-track"
                                  aria-label={`Hoàn tất ${b.counts.done} trên ${b.total}`}
                                >
                                  {b.counts.done > 0 && (
                                    <div
                                      className="insights-seg-done"
                                      style={{
                                        width: `${(b.counts.done / b.total) * 100}%`,
                                      }}
                                    />
                                  )}
                                  {b.counts.review > 0 && (
                                    <div
                                      className="insights-seg-review"
                                      style={{
                                        width: `${(b.counts.review / b.total) * 100}%`,
                                      }}
                                    />
                                  )}
                                  {b.counts.draft > 0 && (
                                    <div
                                      className="insights-seg-draft"
                                      style={{
                                        width: `${(b.counts.draft / b.total) * 100}%`,
                                      }}
                                    />
                                  )}
                                  {b.counts.todo > 0 && (
                                    <div
                                      className="insights-seg-todo"
                                      style={{
                                        width: `${(b.counts.todo / b.total) * 100}%`,
                                      }}
                                    />
                                  )}
                                  {b.counts.unassigned > 0 && (
                                    <div
                                      className="insights-seg-unassigned"
                                      style={{
                                        width: `${(b.counts.unassigned / b.total) * 100}%`,
                                      }}
                                    />
                                  )}
                                </div>
                                <div className="insights-batch-meta">
                                  <span>{b.total} mục</span>
                                  <span>·</span>
                                  <span>{b.images} ảnh</span>
                                  {b.counts.review > 0 && (
                                    <>
                                      <span>·</span>
                                      <span>{b.counts.review} chờ duyệt</span>
                                    </>
                                  )}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      )}

                      <div className="insights-toolbar">
                        <div className="insights-search-box">
                          <Search
                            size={13}
                            className="insights-search-icon"
                            aria-hidden="true"
                          />
                          <input
                            type="text"
                            className="insights-input"
                            placeholder="Tìm mã mẫu, lô, người thực hiện, lượt chạy…"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            aria-label="Tìm kiếm mẫu dữ liệu"
                          />
                          {searchQuery && (
                            <button
                              type="button"
                              className="insights-search-clear"
                              onClick={() => setSearchQuery("")}
                              aria-label="Xóa từ khóa tìm kiếm"
                            >
                              <X size={12} />
                            </button>
                          )}
                        </div>

                        <select
                          className="insights-select"
                          value={batchFilter}
                          onChange={(e) => setBatchFilter(e.target.value)}
                          aria-label="Lọc theo lô"
                        >
                          <option value="all">Tất cả lô</option>
                          {batchSummaries.map((b) => (
                            <option key={b.batch} value={b.batch}>
                              {b.batch} ({b.total})
                            </option>
                          ))}
                        </select>

                        <select
                          className="insights-select"
                          value={stageFilter}
                          onChange={(e) =>
                            setStageFilter(e.target.value as "all" | Stage)
                          }
                          aria-label="Lọc theo trạng thái"
                        >
                          <option value="all">Tất cả trạng thái</option>
                          {STAGE_ORDER.map((stage) => (
                            <option key={stage} value={stage}>
                              {STAGE_LABEL[stage]} ({stageCounts[stage]})
                            </option>
                          ))}
                        </select>

                        {uniqueModes.length > 0 && (
                          <select
                            className="insights-select"
                            value={modeFilter}
                            onChange={(e) => setModeFilter(e.target.value)}
                            aria-label="Lọc theo quy trình"
                          >
                            <option value="all">Tất cả quy trình</option>
                            {uniqueModes.map((m) => (
                              <option key={m} value={m}>
                                {formatModeLabel(m)}
                              </option>
                            ))}
                          </select>
                        )}

                        <select
                          className="insights-select"
                          value={runFilter}
                          onChange={(e) =>
                            setRunFilter(
                              e.target.value as "all" | "with_run" | "no_run",
                            )
                          }
                          aria-label="Lọc theo lượt chạy"
                        >
                          <option value="all">Mọi lượt chạy</option>
                          <option value="with_run">Đã có lượt chạy</option>
                          <option value="no_run">Chưa có lượt chạy</option>
                        </select>

                        <div className="insights-toolbar-right">
                          {hasActiveProgressFilters && (
                            <button
                              type="button"
                              className="insights-btn insights-btn-ghost"
                              onClick={resetProgressFilters}
                            >
                              <Filter size={12} aria-hidden="true" />
                              <span>Xóa lọc</span>
                            </button>
                          )}
                          <span className="insights-count-label">
                            Hiển thị {filteredRows.length} / {rows.length}
                          </span>
                        </div>
                      </div>

                      {filteredRows.length === 0 ? (
                        <div className="insights-empty">
                          <Inbox size={20} aria-hidden="true" />
                          <div className="insights-empty-title">
                            {rows.length === 0
                              ? "Chưa có mẫu dữ liệu nào"
                              : "Không có mẫu nào khớp bộ lọc"}
                          </div>
                          <div className="insights-empty-sub">
                            {rows.length === 0
                              ? "Tiến độ từng lô sẽ hiển thị tại đây khi có dữ liệu."
                              : "Thử thay đổi hoặc xóa bộ lọc để xem toàn bộ danh sách."}
                          </div>
                        </div>
                      ) : (
                        <div className="insights-table-wrap">
                          <table className="insights-table">
                            <thead>
                              <tr>
                                <th>
                                  <button
                                    type="button"
                                    className="insights-sort-btn"
                                    onClick={() => toggleRowSort("id")}
                                  >
                                    <span>Mã</span>
                                    <ArrowUpDown size={11} aria-hidden="true" />
                                  </button>
                                </th>
                                <th>
                                  <button
                                    type="button"
                                    className="insights-sort-btn"
                                    onClick={() => toggleRowSort("batch")}
                                  >
                                    <span>Lô</span>
                                    <ArrowUpDown size={11} aria-hidden="true" />
                                  </button>
                                </th>
                                <th>Quy trình</th>
                                <th>Phân công (A / B)</th>
                                <th>
                                  <button
                                    type="button"
                                    className="insights-sort-btn"
                                    onClick={() => toggleRowSort("stage")}
                                  >
                                    <span>Trạng thái</span>
                                    <ArrowUpDown size={11} aria-hidden="true" />
                                  </button>
                                </th>
                                <th>
                                  <button
                                    type="button"
                                    className="insights-sort-btn"
                                    onClick={() => toggleRowSort("version")}
                                  >
                                    <span>Phiên bản</span>
                                    <ArrowUpDown size={11} aria-hidden="true" />
                                  </button>
                                </th>
                                <th className="insights-num">
                                  <button
                                    type="button"
                                    className="insights-sort-btn"
                                    onClick={() => toggleRowSort("images")}
                                  >
                                    <span>Ảnh</span>
                                    <ArrowUpDown size={11} aria-hidden="true" />
                                  </button>
                                </th>
                                <th>Lượt chạy</th>
                              </tr>
                            </thead>
                            <tbody>
                              {filteredRows.map((row) => (
                                <tr
                                  key={`${row.id}-${row.batch}-${row.version}`}
                                >
                                  <td className="insights-mono">
                                    <span
                                      className="insights-truncate"
                                      title={row.id}
                                    >
                                      {row.id || "—"}
                                    </span>
                                  </td>
                                  <td>
                                    <span
                                      className="insights-truncate"
                                      title={row.batch}
                                    >
                                      {row.batch || (
                                        <span className="insights-muted">
                                          —
                                        </span>
                                      )}
                                    </span>
                                  </td>
                                  <td>
                                    {row.mode ? (
                                      <span className="insights-tag">
                                        {formatModeLabel(row.mode)}
                                      </span>
                                    ) : (
                                      <span className="insights-muted">—</span>
                                    )}
                                  </td>
                                  <td>
                                    <div className="insights-assignees">
                                      <span
                                        className="insights-tag"
                                        title="Người thực hiện A"
                                      >
                                        A: {row.a || "—"}
                                      </span>
                                      {row.b && (
                                        <span
                                          className="insights-tag"
                                          title="Người thực hiện B"
                                        >
                                          B: {row.b}
                                        </span>
                                      )}
                                    </div>
                                  </td>
                                  <td>
                                    <StageBadge stage={row.stage} />
                                  </td>
                                  <td className="insights-mono">
                                    {row.version || "—"}
                                  </td>
                                  <td className="insights-num">{row.images}</td>
                                  <td className="insights-mono">
                                    {row.run ? (
                                      <span
                                        className="insights-truncate"
                                        title={row.run}
                                      >
                                        {row.run}
                                      </span>
                                    ) : (
                                      <span className="insights-muted">—</span>
                                    )}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </>
                  )}

                  {/* TAB 2: REVIEW CENTER */}
                  {activeTab === "review" && (
                    <>
                      <div className="insights-stage-pills">
                        {(
                          [
                            "review",
                            "draft",
                            "todo",
                            "unassigned",
                            "done",
                          ] as const
                        ).map((stage) => (
                          <button
                            key={stage}
                            type="button"
                            className={`insights-stage-pill-btn ${
                              reviewStageFocus === stage
                                ? "insights-stage-pill-active"
                                : ""
                            }`}
                            onClick={() => {
                              setReviewStageFocus(stage);
                              setExpandedReviewId(null);
                            }}
                          >
                            <span>{STAGE_LABEL[stage]}</span>
                            <span className="insights-tab-count">
                              {stageCounts[stage]}
                            </span>
                          </button>
                        ))}
                      </div>

                      <div className="insights-toolbar">
                        <div className="insights-search-box">
                          <Search
                            size={13}
                            className="insights-search-icon"
                            aria-hidden="true"
                          />
                          <input
                            type="text"
                            className="insights-input"
                            placeholder="Tìm mã mẫu, người thực hiện, lượt chạy…"
                            value={reviewSearch}
                            onChange={(e) => setReviewSearch(e.target.value)}
                            aria-label="Tìm trong Trung tâm duyệt"
                          />
                          {reviewSearch && (
                            <button
                              type="button"
                              className="insights-search-clear"
                              onClick={() => setReviewSearch("")}
                              aria-label="Xóa tìm kiếm"
                            >
                              <X size={12} />
                            </button>
                          )}
                        </div>

                        <select
                          className="insights-select"
                          value={reviewBatchFilter}
                          onChange={(e) => setReviewBatchFilter(e.target.value)}
                          aria-label="Lọc lô trong Trung tâm duyệt"
                        >
                          <option value="all">Tất cả lô</option>
                          {uniqueBatches.map((batch) => (
                            <option key={batch} value={batch}>
                              {batch}
                            </option>
                          ))}
                        </select>

                        <div className="insights-toolbar-right">
                          <span className="insights-count-label">
                            {reviewRows.length} mục ở trạng thái{" "}
                            <strong>{STAGE_LABEL[reviewStageFocus]}</strong>
                          </span>
                        </div>
                      </div>

                      {reviewRows.length === 0 ? (
                        <div className="insights-empty">
                          <ClipboardCheck size={20} aria-hidden="true" />
                          <div className="insights-empty-title">
                            Không có mục nào ở trạng thái{" "}
                            {STAGE_LABEL[reviewStageFocus]}
                          </div>
                          <div className="insights-empty-sub">
                            Chọn nhóm trạng thái khác hoặc điều chỉnh bộ lọc để
                            kiểm tra hàng đợi vận hành.
                          </div>
                        </div>
                      ) : (
                        <div className="insights-table-wrap">
                          <table className="insights-table">
                            <thead>
                              <tr>
                                <th className="insights-col-expand" />
                                <th>Mã</th>
                                <th>Lô</th>
                                <th>Quy trình</th>
                                <th>Phân công</th>
                                <th>Phiên bản</th>
                                <th className="insights-num">Ảnh</th>
                                <th>Đối chiếu 2 phía</th>
                              </tr>
                            </thead>
                            <tbody>
                              {reviewRows.map((row, rowIdx) => {
                                const rowKey = `${row.id}-${row.batch}-${row.version}-${rowIdx}`;
                                const isExpanded = expandedReviewId === row.id;
                                const pair = eligibleComparisonById.get(row.id);
                                const itemAudit = isExpanded
                                  ? audit
                                      .filter((a) => a.target === row.id)
                                      .sort((x, y) => y.at - x.at)
                                      .slice(0, 5)
                                  : [];

                                return (
                                  <Fragment key={rowKey}>
                                    <tr
                                      style={{ cursor: "pointer" }}
                                      onClick={() =>
                                        setExpandedReviewId((prev) =>
                                          prev === row.id ? null : row.id,
                                        )
                                      }
                                    >
                                      <td className="insights-col-expand">
                                        <button
                                          type="button"
                                          className="insights-expand-btn"
                                          aria-expanded={isExpanded}
                                          aria-label={
                                            isExpanded
                                              ? `Thu gọn chi tiết ${row.id}`
                                              : `Mở rộng chi tiết ${row.id}`
                                          }
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setExpandedReviewId((prev) =>
                                              prev === row.id ? null : row.id,
                                            );
                                          }}
                                        >
                                          {isExpanded ? (
                                            <ChevronDown
                                              size={14}
                                              aria-hidden="true"
                                            />
                                          ) : (
                                            <ChevronRight
                                              size={14}
                                              aria-hidden="true"
                                            />
                                          )}
                                        </button>
                                      </td>
                                      <td className="insights-mono">
                                        {row.id}
                                      </td>
                                      <td>{row.batch || "—"}</td>
                                      <td>
                                        {row.mode ? (
                                          <span className="insights-tag">
                                            {formatModeLabel(row.mode)}
                                          </span>
                                        ) : (
                                          "—"
                                        )}
                                      </td>
                                      <td>
                                        <div className="insights-assignees">
                                          <span className="insights-tag">
                                            A: {row.a || "—"}
                                          </span>
                                          {row.b && (
                                            <span className="insights-tag">
                                              B: {row.b}
                                            </span>
                                          )}
                                        </div>
                                      </td>
                                      <td className="insights-mono">
                                        {row.version || "—"}
                                      </td>
                                      <td className="insights-num">
                                        {row.images}
                                      </td>
                                      <td>
                                        {pair ? (
                                          <span className="insights-badge insights-stage-done">
                                            <span className="insights-badge-dot" />
                                            Đủ 2 phía
                                          </span>
                                        ) : (
                                          <span className="insights-muted">
                                            Chưa đủ / đơn lẻ
                                          </span>
                                        )}
                                      </td>
                                    </tr>
                                    {isExpanded && (
                                      <tr className="insights-review-detail-row">
                                        <td colSpan={8}>
                                          <div className="insights-review-detail">
                                            <div className="insights-detail-box">
                                              <div className="insights-detail-title">
                                                Thông tin vận hành
                                              </div>
                                              <div>
                                                Trạng thái:{" "}
                                                <StageBadge stage={row.stage} />
                                              </div>
                                              <div>
                                                Lượt chạy:{" "}
                                                <span className="insights-mono">
                                                  {row.run ?? "Chưa có"}
                                                </span>
                                              </div>
                                              <div>
                                                Phiên bản:{" "}
                                                <span className="insights-mono">
                                                  {row.version || "—"}
                                                </span>
                                              </div>
                                            </div>

                                            <div className="insights-detail-box">
                                              <div className="insights-detail-title">
                                                Hoạt động gần nhất (
                                                {itemAudit.length})
                                              </div>
                                              {itemAudit.length === 0 ? (
                                                <span className="insights-muted">
                                                  Chưa có bản ghi nhật ký cho
                                                  mục này.
                                                </span>
                                              ) : (
                                                itemAudit.map((ev, idx) => (
                                                  <div
                                                    key={`${ev.at}-${idx}`}
                                                    style={{ fontSize: 11.5 }}
                                                  >
                                                    <span className="insights-muted">
                                                      {formatUnixSeconds(ev.at)}
                                                    </span>{" "}
                                                    ·{" "}
                                                    <strong>
                                                      {ev.actor || "—"}
                                                    </strong>
                                                    :{" "}
                                                    {formatActionLabel(
                                                      ev.action,
                                                    )}
                                                  </div>
                                                ))
                                              )}
                                            </div>

                                            {pair && (
                                              <div className="insights-detail-box">
                                                <div className="insights-detail-title">
                                                  Cặp đối chiếu đã hoàn tất
                                                </div>
                                                <div style={{ fontSize: 12 }}>
                                                  Phía A:{" "}
                                                  <strong>
                                                    {formatStatusLabel(
                                                      pair.left.status,
                                                    )}
                                                  </strong>{" "}
                                                  · Phía B:{" "}
                                                  <strong>
                                                    {formatStatusLabel(
                                                      pair.right.status,
                                                    )}
                                                  </strong>
                                                </div>
                                                <div>
                                                  <button
                                                    type="button"
                                                    className="insights-btn"
                                                    onClick={(e) => {
                                                      e.stopPropagation();
                                                      setCompSearch(row.id);
                                                      setActiveTab(
                                                        "comparisons",
                                                      );
                                                    }}
                                                  >
                                                    <GitCompare size={12} />
                                                    <span>
                                                      Xem đối chiếu số lượng
                                                    </span>
                                                  </button>
                                                </div>
                                              </div>
                                            )}
                                          </div>
                                        </td>
                                      </tr>
                                    )}
                                  </Fragment>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </>
                  )}

                  {/* TAB 3: ANNOTATION TIME + AI DECISION COUNTS (OPERATIONAL ONLY) */}
                  {activeTab === "operations" && (
                    <div className="insights-two-col">
                      <div className="insights-section-card">
                        <div className="insights-section-head">
                          <h3 className="insights-section-title">
                            <Clock size={14} aria-hidden="true" />
                            <span>
                              Thời gian &amp; lượt nộp theo thành viên
                            </span>
                          </h3>
                          <span className="insights-meta-text">
                            Tổng: {formatDuration(totalMemberSeconds)}
                          </span>
                        </div>

                        {members.length === 0 ? (
                          <div className="insights-section-body">
                            <div className="insights-empty">
                              <Users size={18} aria-hidden="true" />
                              <div className="insights-empty-title">
                                Chưa có dữ liệu thành viên
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div
                            className="insights-table-wrap"
                            style={{ border: "none", borderRadius: 0 }}
                          >
                            <table className="insights-table">
                              <thead>
                                <tr>
                                  <th>
                                    <button
                                      type="button"
                                      className="insights-sort-btn"
                                      onClick={() => toggleMemberSort("name")}
                                    >
                                      <span>Thành viên</span>
                                      <ArrowUpDown
                                        size={11}
                                        aria-hidden="true"
                                      />
                                    </button>
                                  </th>
                                  <th className="insights-num">
                                    <button
                                      type="button"
                                      className="insights-sort-btn"
                                      onClick={() =>
                                        toggleMemberSort("submitted")
                                      }
                                    >
                                      <span>Đã nộp</span>
                                      <ArrowUpDown
                                        size={11}
                                        aria-hidden="true"
                                      />
                                    </button>
                                  </th>
                                  <th className="insights-num">
                                    <button
                                      type="button"
                                      className="insights-sort-btn"
                                      onClick={() =>
                                        toggleMemberSort("seconds")
                                      }
                                    >
                                      <span>Tổng thời gian</span>
                                      <ArrowUpDown
                                        size={11}
                                        aria-hidden="true"
                                      />
                                    </button>
                                  </th>
                                  <th className="insights-num">
                                    <button
                                      type="button"
                                      className="insights-sort-btn"
                                      onClick={() => toggleMemberSort("avg")}
                                    >
                                      <span>TB / lượt</span>
                                      <ArrowUpDown
                                        size={11}
                                        aria-hidden="true"
                                      />
                                    </button>
                                  </th>
                                  <th style={{ width: 92 }}>Tỷ trọng</th>
                                </tr>
                              </thead>
                              <tbody>
                                {sortedMembers.map((member) => {
                                  const avgSec =
                                    member.submitted > 0
                                      ? member.seconds / member.submitted
                                      : null;
                                  const ratio =
                                    maxMemberSeconds > 0
                                      ? Math.round(
                                          (member.seconds / maxMemberSeconds) *
                                            100,
                                        )
                                      : 0;
                                  return (
                                    <tr key={member.name}>
                                      <td style={{ fontWeight: 550 }}>
                                        {member.name || "—"}
                                      </td>
                                      <td className="insights-num">
                                        {member.submitted}
                                      </td>
                                      <td className="insights-num">
                                        {formatDuration(member.seconds)}
                                      </td>
                                      <td className="insights-num insights-muted">
                                        {avgSec !== null
                                          ? formatDuration(avgSec)
                                          : "—"}
                                      </td>
                                      <td>
                                        <div
                                          className="insights-bar-track"
                                          title={`${formatDuration(member.seconds)}`}
                                        >
                                          <div
                                            className="insights-bar-fill"
                                            style={{ width: `${ratio}%` }}
                                          />
                                        </div>
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>

                      <div className="insights-section-card">
                        <div className="insights-section-head">
                          <h3 className="insights-section-title">
                            <Cpu size={14} aria-hidden="true" />
                            <span>Số lượt quyết định gợi ý AI</span>
                          </h3>
                          <span className="insights-meta-text">
                            Tổng: {totalDecisions} lượt
                          </span>
                        </div>

                        <div className="insights-section-body">
                          <div className="insights-notice">
                            <span>
                              Chỉ ghi nhận số lượng thao tác vận hành với gợi ý
                              AI, không tính điểm đánh giá khoa học.
                            </span>
                          </div>

                          {decisionEntries.length === 0 ? (
                            <div className="insights-empty">
                              <Cpu size={18} aria-hidden="true" />
                              <div className="insights-empty-title">
                                Chưa có ghi nhận quyết định AI
                              </div>
                            </div>
                          ) : (
                            <div className="insights-decision-list">
                              {decisionEntries.map((item) => {
                                const pct =
                                  totalDecisions > 0
                                    ? Math.round(
                                        (item.count / totalDecisions) * 100,
                                      )
                                    : 0;
                                return (
                                  <div
                                    key={item.key}
                                    className="insights-decision-item"
                                  >
                                    <div className="insights-decision-row">
                                      <span className="insights-decision-name">
                                        <span>{item.label}</span>
                                      </span>
                                      <span className="insights-decision-val">
                                        {item.count}{" "}
                                        <span className="insights-muted">
                                          ({pct}%)
                                        </span>
                                      </span>
                                    </div>
                                    <div className="insights-bar-track">
                                      <div
                                        className="insights-bar-fill"
                                        style={{ width: `${pct}%` }}
                                      />
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* TAB 4: INDEPENDENT COMPARISON (ONLY BOTH COMPLETE PAIRS) */}
                  {activeTab === "comparisons" && (
                    <>
                      <div
                        className={`insights-notice ${
                          hiddenComparisonsCount > 0
                            ? "insights-notice-warn"
                            : ""
                        }`}
                      >
                        <GitCompare
                          size={15}
                          style={{ flexShrink: 0, marginTop: 1 }}
                          aria-hidden="true"
                        />
                        <div>
                          Chỉ hiển thị các cặp đã{" "}
                          <strong>hoàn tất độc lập ở cả hai phía</strong> (
                          {eligibleComparisons.length}/{comparisons.length} cặp
                          đủ điều kiện
                          {hiddenComparisonsCount > 0
                            ? `; ${hiddenComparisonsCount} cặp chưa hoàn tất được ẩn để giữ tính độc lập`
                            : ""}
                          ). Bảng chỉ đối chiếu số lượng nhãn giữa hai người
                          thực hiện.
                        </div>
                      </div>

                      <div className="insights-toolbar">
                        <div className="insights-search-box">
                          <Search
                            size={13}
                            className="insights-search-icon"
                            aria-hidden="true"
                          />
                          <input
                            type="text"
                            className="insights-input"
                            placeholder="Tìm theo mã cặp, lô, nhãn đếm..."
                            value={compSearch}
                            onChange={(e) => setCompSearch(e.target.value)}
                            aria-label="Tìm cặp đối chiếu"
                          />
                          {compSearch && (
                            <button
                              type="button"
                              className="insights-search-clear"
                              onClick={() => setCompSearch("")}
                              aria-label="Xóa tìm kiếm đối chiếu"
                            >
                              <X size={12} />
                            </button>
                          )}
                        </div>

                        <label className="insights-check-label">
                          <input
                            type="checkbox"
                            checked={onlyCountDiff}
                            onChange={(e) => setOnlyCountDiff(e.target.checked)}
                          />
                          <span>Chỉ hiện cặp có chênh lệch số lượng</span>
                        </label>

                        <div className="insights-toolbar-right">
                          <span className="insights-count-label">
                            Hiển thị {preparedComparisons.length} /{" "}
                            {eligibleComparisons.length} cặp
                          </span>
                        </div>
                      </div>

                      {preparedComparisons.length === 0 ? (
                        <div className="insights-empty">
                          <GitCompare size={20} aria-hidden="true" />
                          <div className="insights-empty-title">
                            {eligibleComparisons.length === 0
                              ? "Chưa có cặp nào hoàn tất ở cả hai phía"
                              : "Không có cặp đối chiếu phù hợp bộ lọc"}
                          </div>
                          <div className="insights-empty-sub">
                            {eligibleComparisons.length === 0
                              ? "Các cặp chỉ xuất hiện tại đây sau khi cả hai người thực hiện độc lập hoàn tất."
                              : "Thử bỏ bộ lọc tìm kiếm hoặc tắt tùy chọn chỉ hiện cặp chênh lệch."}
                          </div>
                        </div>
                      ) : (
                        <div className="insights-comp-list">
                          {preparedComparisons.map((pair) => (
                            <div
                              key={pair.item.id}
                              className="insights-comp-card"
                            >
                              <div className="insights-comp-head">
                                <div className="insights-comp-title">
                                  <span className="insights-mono">
                                    {pair.item.id}
                                  </span>
                                  {pair.linkedRow?.batch && (
                                    <span className="insights-tag">
                                      Lô: {pair.linkedRow.batch}
                                    </span>
                                  )}
                                  <span className="insights-badge insights-stage-done">
                                    <span className="insights-badge-dot" />
                                    Phía A:{" "}
                                    {formatStatusLabel(pair.item.left.status)}
                                  </span>
                                  <span className="insights-badge insights-stage-done">
                                    <span className="insights-badge-dot" />
                                    Phía B:{" "}
                                    {formatStatusLabel(pair.item.right.status)}
                                  </span>
                                </div>
                                <div>
                                  {pair.hasDiff ? (
                                    <span className="insights-badge insights-stage-draft">
                                      Có chênh lệch số lượng
                                    </span>
                                  ) : (
                                    <span className="insights-badge insights-stage-done">
                                      Khớp số lượng
                                    </span>
                                  )}
                                </div>
                              </div>

                              {pair.entries.length === 0 ? (
                                <div
                                  style={{
                                    padding: "10px 12px",
                                    fontSize: 12,
                                  }}
                                  className="insights-muted"
                                >
                                  Cả hai phía đều không có mục đếm nào.
                                </div>
                              ) : (
                                <div
                                  className="insights-table-wrap"
                                  style={{ border: "none", borderRadius: 0 }}
                                >
                                  <table className="insights-table">
                                    <thead>
                                      <tr>
                                        <th>Hạng mục đếm</th>
                                        <th className="insights-num">
                                          Phía A
                                          {pair.linkedRow?.a
                                            ? ` (${pair.linkedRow.a})`
                                            : ""}
                                        </th>
                                        <th className="insights-num">
                                          Phía B
                                          {pair.linkedRow?.b
                                            ? ` (${pair.linkedRow.b})`
                                            : ""}
                                        </th>
                                        <th className="insights-num">
                                          Chênh lệch (A − B)
                                        </th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {pair.entries.map((row) => (
                                        <tr key={row.key}>
                                          <td>{row.key}</td>
                                          <td className="insights-num">
                                            {row.leftVal}
                                          </td>
                                          <td className="insights-num">
                                            {row.rightVal}
                                          </td>
                                          <td
                                            className={`insights-num ${
                                              row.diff === 0
                                                ? "insights-delta-zero"
                                                : "insights-delta-diff"
                                            }`}
                                          >
                                            {row.diff > 0
                                              ? `+${row.diff}`
                                              : row.diff}
                                          </td>
                                        </tr>
                                      ))}
                                      <tr style={{ fontWeight: 650 }}>
                                        <td>Tổng số lượng</td>
                                        <td className="insights-num">
                                          {pair.totalLeft}
                                        </td>
                                        <td className="insights-num">
                                          {pair.totalRight}
                                        </td>
                                        <td
                                          className={`insights-num ${
                                            pair.totalDiff === 0
                                              ? "insights-delta-zero"
                                              : "insights-delta-diff"
                                          }`}
                                        >
                                          {pair.totalDiff > 0
                                            ? `+${pair.totalDiff}`
                                            : pair.totalDiff}
                                        </td>
                                      </tr>
                                    </tbody>
                                  </table>
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </>
                  )}

                  {/* TAB 5: AUDIT LOG */}
                  {activeTab === "audit" && (
                    <>
                      <div className="insights-toolbar">
                        <div className="insights-search-box">
                          <Search
                            size={13}
                            className="insights-search-icon"
                            aria-hidden="true"
                          />
                          <input
                            type="text"
                            className="insights-input"
                            placeholder="Tìm người thực hiện, hành động, đối tượng..."
                            value={auditSearch}
                            onChange={(e) => setAuditSearch(e.target.value)}
                            aria-label="Tìm trong nhật ký"
                          />
                          {auditSearch && (
                            <button
                              type="button"
                              className="insights-search-clear"
                              onClick={() => setAuditSearch("")}
                              aria-label="Xóa tìm kiếm nhật ký"
                            >
                              <X size={12} />
                            </button>
                          )}
                        </div>

                        <select
                          className="insights-select"
                          value={auditActorFilter}
                          onChange={(e) => setAuditActorFilter(e.target.value)}
                          aria-label="Lọc theo người thực hiện"
                        >
                          <option value="all">Tất cả người thực hiện</option>
                          {auditActors.map((actor) => (
                            <option key={actor} value={actor}>
                              {actor}
                            </option>
                          ))}
                        </select>

                        <select
                          className="insights-select"
                          value={auditActionFilter}
                          onChange={(e) => setAuditActionFilter(e.target.value)}
                          aria-label="Lọc theo hành động"
                        >
                          <option value="all">Tất cả hành động</option>
                          {auditActions.map((action) => (
                            <option key={action} value={action}>
                              {formatActionLabel(action)}
                            </option>
                          ))}
                        </select>

                        <div className="insights-toolbar-right">
                          <button
                            type="button"
                            className="insights-btn"
                            onClick={() =>
                              setAuditSortDir((prev) =>
                                prev === "desc" ? "asc" : "desc",
                              )
                            }
                          >
                            <ArrowUpDown size={12} aria-hidden="true" />
                            <span>
                              {auditSortDir === "desc"
                                ? "Mới nhất trước"
                                : "Cũ nhất trước"}
                            </span>
                          </button>
                          <span className="insights-count-label">
                            {filteredAudit.length} / {audit.length} sự kiện
                          </span>
                        </div>
                      </div>

                      {filteredAudit.length === 0 ? (
                        <div className="insights-empty">
                          <History size={20} aria-hidden="true" />
                          <div className="insights-empty-title">
                            {audit.length === 0
                              ? "Chưa có bản ghi nhật ký hoạt động"
                              : "Không có sự kiện khớp bộ lọc"}
                          </div>
                        </div>
                      ) : (
                        <div className="insights-table-wrap">
                          <table className="insights-table">
                            <thead>
                              <tr>
                                <th>Thời gian</th>
                                <th>Người thực hiện</th>
                                <th>Hành động</th>
                                <th>Đối tượng</th>
                              </tr>
                            </thead>
                            <tbody>
                              {filteredAudit.map((entry, idx) => (
                                <tr
                                  key={`${entry.at}-${entry.actor}-${entry.target}-${idx}`}
                                >
                                  <td className="insights-mono">
                                    {formatUnixSeconds(entry.at)}
                                  </td>
                                  <td style={{ fontWeight: 550 }}>
                                    {entry.actor || "—"}
                                  </td>
                                  <td>
                                    <span className="insights-tag">
                                      {formatActionLabel(entry.action)}
                                    </span>
                                  </td>
                                  <td className="insights-mono">
                                    {entry.target || "—"}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </>
                  )}

                  {/* TAB 6: EXPORT SUBMITTED PAIRS & REPORT SNAPSHOT */}
                  {activeTab === "export" && (
                    <>
                      <div className="insights-notice insights-notice-warn">
                        <AlertCircle
                          size={15}
                          style={{ flexShrink: 0, marginTop: 1 }}
                          aria-hidden="true"
                        />
                        <div>
                          <strong>Lưu ý phạm vi xuất dữ liệu:</strong> Tệp xuất
                          chỉ bao gồm các cặp mẫu đã được nộp đầy đủ ở cả hai
                          lượt thực hiện. Dữ liệu này chỉ phục vụ giai đoạn thử
                          nghiệm,{" "}
                          <strong>không phải bộ nhãn chuẩn chính thức</strong>.
                        </div>
                      </div>

                      <div className="insights-export-grid">
                        <div className="insights-export-card">
                          <div>
                            <h3 className="insights-export-title">
                              <Download size={14} aria-hidden="true" />
                              <span>Xuất dữ liệu cặp đã nộp</span>
                            </h3>
                            <p className="insights-export-desc">
                              Tải tệp JSON gồm các cặp mẫu đã hoàn tất và nộp
                              đầy đủ ở cả hai lượt. Chỉ dùng cho mục đích thử
                              nghiệm, không thay thế bộ nhãn chuẩn chính thức.
                            </p>
                          </div>

                          <div className="insights-export-actions">
                            <button
                              type="button"
                              className="insights-btn insights-btn-primary"
                              onClick={() => void handleDownloadRelease()}
                              disabled={releaseLoading}
                            >
                              <Download size={13} aria-hidden="true" />
                              <span>
                                {releaseLoading
                                  ? "Đang chuẩn bị tệp…"
                                  : "Tải tệp dữ liệu"}
                              </span>
                            </button>
                            {lastRelease && (
                              <>
                                <button
                                  type="button"
                                  className="insights-btn"
                                  onClick={() =>
                                    setShowReleasePreview((prev) => !prev)
                                  }
                                >
                                  <span>
                                    {showReleasePreview
                                      ? "Ẩn nội dung"
                                      : "Xem nội dung"}
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  className="insights-btn"
                                  onClick={() => void handleCopyReleaseJson()}
                                >
                                  {copiedJson ? (
                                    <Check size={12} aria-hidden="true" />
                                  ) : (
                                    <Copy size={12} aria-hidden="true" />
                                  )}
                                  <span>
                                    {copiedJson ? "Đã sao chép" : "Sao chép"}
                                  </span>
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="insights-export-card">
                          <div>
                            <h3 className="insights-export-title">
                              <FileJson size={14} aria-hidden="true" />
                              <span>Lưu bản tổng hợp báo cáo</span>
                            </h3>
                            <p className="insights-export-desc">
                              Tải tệp JSON lưu lại số liệu tiến độ đang hiển thị
                              ({rows.length} mẫu, {members.length} thành viên,{" "}
                              {audit.length} mục nhật ký) để theo dõi nội bộ.
                            </p>
                          </div>

                          <div className="insights-export-actions">
                            <button
                              type="button"
                              className="insights-btn"
                              onClick={handleDownloadInsightsSnapshot}
                            >
                              <FileJson size={13} aria-hidden="true" />
                              <span>Tải báo cáo tổng hợp</span>
                            </button>
                          </div>
                        </div>
                      </div>

                      {releaseError && (
                        <div
                          className="insights-notice insights-notice-danger"
                          role="alert"
                        >
                          <AlertCircle
                            size={15}
                            style={{ flexShrink: 0, marginTop: 1 }}
                          />
                          <span>{releaseError}</span>
                        </div>
                      )}

                      {lastRelease && (
                        <div className="insights-notice insights-notice-ok">
                          <CheckCircle2
                            size={15}
                            style={{ flexShrink: 0, marginTop: 1 }}
                          />
                          <div style={{ flex: 1 }}>
                            Đã tải tệp{" "}
                            <strong className="insights-mono">
                              {lastRelease.filename}
                            </strong>{" "}
                            ({formatBytes(lastRelease.bytes)}) lúc{" "}
                            {formatTimeShort(lastRelease.at)}.
                          </div>
                          <button
                            type="button"
                            className="insights-btn"
                            onClick={() =>
                              triggerJsonBlobDownload(
                                lastRelease.jsonText,
                                lastRelease.filename,
                              )
                            }
                          >
                            <Download size={12} />
                            <span>Tải lại</span>
                          </button>
                        </div>
                      )}

                      {snapshotNotice && (
                        <div className="insights-notice">
                          <FileJson
                            size={14}
                            style={{ flexShrink: 0, marginTop: 1 }}
                          />
                          <span>{snapshotNotice}</span>
                        </div>
                      )}

                      {lastRelease && showReleasePreview && (
                        <pre className="insights-json-preview">
                          {lastRelease.jsonText.length > 20000
                            ? `${lastRelease.jsonText.slice(
                                0,
                                20000,
                              )}\n... (đã rút gọn hiển thị, tệp tải xuống chứa đầy đủ ${formatBytes(
                                lastRelease.bytes,
                              )})`
                            : lastRelease.jsonText}
                        </pre>
                      )}
                    </>
                  )}
                </div>
              </>
            )}
          </div>
        </>
      )}
    </section>
  );
}
