import {
  Layers,
  CheckCircle2,
  ClipboardCheck,
  GitCompare,
  Clock,
  Users,
  History,
  FileJson,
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
  const completionPercent = rows.length
    ? Math.round((stageCounts.done / rows.length) * 100)
    : 0;
  const tabs = [
    ["progress", "Tiến độ lô", Layers, rows.length],
    ["review", "Trung tâm duyệt", ClipboardCheck, stageCounts.review],
    ["operations", "Vận hành & AI", Users, members.length],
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
          <span className="insights-kpi-sub">
            {stageCounts.done} / {rows.length} hoàn tất
          </span>
        </div>

        <button
          type="button"
          className="insights-kpi insights-kpi-clickable"
          onClick={() => {
            openReview();
          }}
        >
          <span className="insights-kpi-label">
            <ClipboardCheck size={12} aria-hidden="true" />
            Đang chờ duyệt
          </span>
          <span className="insights-kpi-value">{stageCounts.review}</span>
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
            {members.length} thành viên · {totalMemberSubmitted} lượt nộp
          </span>
        </div>
      </div>

      <div
        className="insights-tabs"
        role="tablist"
        aria-label="Các mục quản trị báo cáo"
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
