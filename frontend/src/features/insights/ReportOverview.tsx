import {
  Layers,
  CheckCircle2,
  ClipboardCheck,
  GitCompare,
  Clock,
  Users,
  History,
  FileJson,
  ArrowRight,
} from "lucide-react";
import { type AdminTab, formatDuration } from "./report";
import type { useReportSummary } from "./useReportSummary";
import type { useOperations } from "./useOperations";

type Props = {
  summary: ReturnType<typeof useReportSummary>;
  operations: ReturnType<typeof useOperations>;
  activeTab: AdminTab;
  setActiveTab: (tab: AdminTab) => void;
  openReview: () => void;
};
export function ReportOverview({
  summary,
  operations,
  activeTab,
  setActiveTab,
  openReview,
}: Props) {
  const {
    rows,
    stageCounts,
    eligibleComparisons,
    uniqueBatches,
    totalImages,
    hiddenComparisonsCount,
    members,
    audit,
  } = summary;
  const { totalMemberSeconds, totalMemberSubmitted } = operations;
  const doneCount = stageCounts.done;
  const reviewCount = stageCounts.review;
  const draftCount = stageCounts.draft ?? 0;
  const todoCount = stageCounts.todo ?? 0;
  const unassignedCount = stageCounts.unassigned ?? 0;
  const totalRows = rows.length;
  const completionPercent = totalRows
    ? Math.round((doneCount / totalRows) * 100)
    : 0;
  const reviewPercent = totalRows
    ? Math.round((reviewCount / totalRows) * 100)
    : 0;
  const totalComparisons = eligibleComparisons.length + hiddenComparisonsCount;
  const eligiblePercent = totalComparisons
    ? Math.round((eligibleComparisons.length / totalComparisons) * 100)
    : 0;
  const avgSubmitSeconds =
    totalMemberSubmitted > 0
      ? Math.round(totalMemberSeconds / totalMemberSubmitted)
      : 0;
  const accountedStages =
    doneCount + reviewCount + draftCount + todoCount + unassignedCount;
  const remainingUnclassified = Math.max(0, totalRows - accountedStages);
  const pipelineStages = [
    {
      key: "done",
      label: "Hoàn tất",
      count: doneCount,
      segClass: "insights-seg-done",
    },
    {
      key: "review",
      label: "Chờ duyệt",
      count: reviewCount,
      segClass: "insights-seg-review",
    },
    {
      key: "draft",
      label: "Đang làm",
      count: draftCount,
      segClass: "insights-seg-draft",
    },
    {
      key: "todo",
      label: "Chưa làm",
      count: todoCount,
      segClass: "insights-seg-todo",
    },
    {
      key: "unassigned",
      label: "Chưa giao",
      count: unassignedCount + remainingUnclassified,
      segClass: "insights-seg-unassigned",
    },
  ];
  const tabs = [
    ["progress", "Tiến độ lô", Layers, rows.length],
    ["review", "Trung tâm duyệt", ClipboardCheck, stageCounts.review],
    ["operations", "Vận hành và AI", Users, members.length],
    [
      "comparisons",
      "Đối chiếu độc lập",
      GitCompare,
      eligibleComparisons.length,
    ],
    ["audit", "Nhật ký", History, audit.length],
    ["export", "Xuất dữ liệu", FileJson, null],
  ] as const;
  return (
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
          <span className="insights-kpi-value">{completionPercent}%</span>
          <span className="insights-kpi-meter" aria-hidden="true">
            <span
              className="insights-kpi-meter-fill insights-seg-done"
              style={{ width: `${completionPercent}%` }}
            />
          </span>
          <span className="insights-kpi-sub">
            {stageCounts.done} / {rows.length} hoàn tất
          </span>
        </div>

        <button
          type="button"
          className={
            "insights-kpi insights-kpi-clickable" +
            (stageCounts.review > 0 ? " is-attention" : "")
          }
          onClick={() => {
            openReview();
          }}
        >
          <span className="insights-kpi-label">
            <ClipboardCheck size={12} aria-hidden="true" />
            Đang chờ duyệt
          </span>
          <span className="insights-kpi-value">{stageCounts.review}</span>
          <span className="insights-kpi-meter" aria-hidden="true">
            <span
              className="insights-kpi-meter-fill insights-seg-review"
              style={{ width: `${reviewPercent}%` }}
            />
          </span>
          <span className="insights-kpi-sub insights-kpi-action-sub">
            <span>Mở Trung tâm duyệt</span>
            <ArrowRight size={11} aria-hidden="true" />
          </span>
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
          <span className="insights-kpi-meter" aria-hidden="true">
            <span
              className="insights-kpi-meter-fill insights-seg-todo"
              style={{ width: `${eligiblePercent}%` }}
            />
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
            {members.length} thành viên · {totalMemberSubmitted} lượt nộp
            {avgSubmitSeconds > 0
              ? ` · ~${formatDuration(avgSubmitSeconds)}/lượt`
              : ""}
          </span>
        </div>
      </div>

      {totalRows > 0 && (
        <div className="insights-pipeline">
          <div
            className="insights-progress-track"
            role="progressbar"
            aria-valuenow={completionPercent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={`Phân bổ giai đoạn: ${doneCount}/${totalRows} hoàn tất (${completionPercent}%)`}
          >
            {pipelineStages.map(
              (stage) =>
                stage.count > 0 && (
                  <span
                    key={stage.key}
                    className={stage.segClass}
                    style={{ width: `${(stage.count / totalRows) * 100}%` }}
                    title={`${stage.label}: ${stage.count} (${Math.round((stage.count / totalRows) * 100)}%)`}
                  />
                ),
            )}
          </div>
          <div className="insights-pipeline-legend">
            {pipelineStages.map((stage) => (
              <span
                key={stage.key}
                className={
                  "insights-pipeline-item" +
                  (stage.count === 0 ? " is-zero" : "")
                }
              >
                <span
                  className={"insights-pipeline-dot " + stage.segClass}
                  aria-hidden="true"
                />
                <span>{stage.label}</span>
                <strong>{stage.count}</strong>
              </span>
            ))}
          </div>
        </div>
      )}

      <div
        className="insights-tabs"
        role="tablist"
        aria-label="Các mục quản trị báo cáo"
        onKeyDown={(e) => {
          const idx = tabs.findIndex(([id]) => id === activeTab);
          let next = -1;
          if (e.key === "ArrowRight") next = (idx + 1) % tabs.length;
          else if (e.key === "ArrowLeft")
            next = (idx - 1 + tabs.length) % tabs.length;
          else if (e.key === "Home") next = 0;
          else if (e.key === "End") next = tabs.length - 1;
          if (next >= 0) {
            e.preventDefault();
            setActiveTab(tabs[next][0]);
            const buttons =
              e.currentTarget.querySelectorAll<HTMLButtonElement>(
                '[role="tab"]',
              );
            buttons[next]?.focus();
          }
        }}
      >
        {tabs.map(([id, label, Icon, count]) => (
          <button
            type="button"
            role="tab"
            key={id}
            id={"report-" + id}
            aria-controls="report-panel"
            aria-selected={activeTab === id}
            tabIndex={activeTab === id ? 0 : -1}
            className={
              "insights-tab" + (activeTab === id ? " insights-tab-active" : "")
            }
            onClick={() => setActiveTab(id)}
          >
            <Icon size={13} aria-hidden="true" />
            <span>{label}</span>
            {count !== null && (
              <span className="insights-tab-count">{count}</span>
            )}
          </button>
        ))}
      </div>
    </>
  );
}
