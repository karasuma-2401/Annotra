import { ReportOverview } from "./ReportOverview";
import { useDialogKeys } from "../../shared/useDialogKeys";
import { useReportSummary } from "./useReportSummary";
import {
  type AdminTab,
  type InsightsPayload,
  normalizeInsights,
  formatTimeShort,
} from "./report";
import { useState, useRef, useCallback } from "react";
import {
  BarChart3,
  ChevronUp,
  ChevronDown,
  RefreshCw,
  Download,
  X,
  AlertCircle,
} from "lucide-react";
import { useProgress } from "./useProgress";
import { ProgressTab } from "./ProgressTab";
import { useReview } from "./useReview";
import { ReviewTab } from "./ReviewTab";
import { useOperations } from "./useOperations";
import { OperationsTab } from "./OperationsTab";
import { useComparisons } from "./useComparisons";
import { ComparisonsTab } from "./ComparisonsTab";
import { useAudit } from "./useAudit";
import { AuditTab } from "./AuditTab";
import { useExport } from "./useExport";
import { ExportTab } from "./ExportTab";

export default function Insights({
  request,
}: {
  request: (path: string, data?: unknown) => Promise<unknown>;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<AdminTab>("progress");
  const [data, setData] = useState<InsightsPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const reqSeqRef = useRef(0);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const handleClose = useCallback(() => {
    setIsOpen(false);
    window.requestAnimationFrame(() => {
      triggerRef.current?.focus();
    });
  }, []);
  useDialogKeys(isOpen, panelRef, handleClose);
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
  const summary = useReportSummary(data);
  const {
    rows,
    members,
    decisions,
    comparisons,
    audit,
    rowById,
    stageCounts,
    uniqueBatches,
    uniqueModes,
    eligibleComparisons,
    hiddenComparisonsCount,
    eligibleComparisonById,
  } = summary;
  const progressModel = useProgress(rows);
  const reviewModel = useReview(rows);
  const { setReviewStageFocus } = reviewModel;
  const operationsModel = useOperations(members, decisions);

  const comparisonsModel = useComparisons(eligibleComparisons, rowById);
  const { setCompSearch } = comparisonsModel;
  const auditModel = useAudit(audit);
  const exportModel = useExport(request, data);
  const { releaseLoading, handleDownloadRelease } = exportModel;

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
                <ReportOverview
                  summary={summary}
                  operations={operationsModel}
                  activeTab={activeTab}
                  setActiveTab={setActiveTab}
                  openReview={() => {
                    setReviewStageFocus("review");
                    setActiveTab("review");
                  }}
                />
                <div
                  className="insights-body"
                  role="tabpanel"
                  id="report-panel"
                  aria-labelledby={"report-" + activeTab}
                >
                  {/* TAB 1: BATCH PROGRESS TABLE & FILTERS */}
                  {activeTab === "progress" && (
                    <ProgressTab
                      model={progressModel}
                      stageCounts={stageCounts}
                      uniqueModes={uniqueModes}
                      rows={rows}
                    />
                  )}

                  {/* TAB 2: REVIEW CENTER */}
                  {activeTab === "review" && (
                    <ReviewTab
                      model={reviewModel}
                      stageCounts={stageCounts}
                      uniqueBatches={uniqueBatches}
                      eligibleComparisonById={eligibleComparisonById}
                      audit={audit}
                      setCompSearch={setCompSearch}
                      setActiveTab={setActiveTab}
                    />
                  )}

                  {/* TAB 3: ANNOTATION TIME + AI DECISION COUNTS (OPERATIONAL ONLY) */}
                  {activeTab === "operations" && (
                    <OperationsTab model={operationsModel} members={members} />
                  )}

                  {/* TAB 4: INDEPENDENT COMPARISON (ONLY BOTH COMPLETE PAIRS) */}
                  {activeTab === "comparisons" && (
                    <ComparisonsTab
                      model={comparisonsModel}
                      hiddenComparisonsCount={hiddenComparisonsCount}
                      eligibleComparisons={eligibleComparisons}
                      comparisons={comparisons}
                      iaa={data.iaa}
                    />
                  )}

                  {/* TAB 5: AUDIT LOG */}
                  {activeTab === "audit" && (
                    <AuditTab model={auditModel} audit={audit} />
                  )}

                  {/* TAB 6: EXPORT SUBMITTED PAIRS & REPORT SNAPSHOT */}
                  {activeTab === "export" && (
                    <ExportTab
                      model={exportModel}
                      rows={rows}
                      members={members}
                      audit={audit}
                    />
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
