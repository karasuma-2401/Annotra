import {
  type Stage,
  STAGE_LABEL,
  type AdminTab,
  type InsightsPayload,
  type InsightComparison,
  formatActionLabel,
  formatModeLabel,
  formatUnixSeconds,
  formatStatusLabel,
} from "./report";
import { Fragment } from "react";
import {
  ChevronDown,
  X,
  ClipboardCheck,
  GitCompare,
  Search,
  ChevronRight,
} from "lucide-react";
import { StageBadge } from "./StageBadge";
import type { useReview } from "./useReview";

export function ReviewTab({
  model,
  stageCounts,
  uniqueBatches,
  eligibleComparisonById,
  audit,
  setCompSearch,
  setActiveTab,
}: {
  model: ReturnType<typeof useReview>;
  stageCounts: Record<Stage, number>;
  uniqueBatches: string[];
  eligibleComparisonById: Map<string, InsightComparison>;
  audit: InsightsPayload["audit"];
  setCompSearch: (s: string) => void;
  setActiveTab: (tab: AdminTab) => void;
}) {
  const {
    reviewStageFocus,
    setReviewStageFocus,
    reviewSearch,
    setReviewSearch,
    reviewBatchFilter,
    setReviewBatchFilter,
    expandedReviewId,
    setExpandedReviewId,
    reviewRows,
  } = model;
  return (
    <>
      <div className="insights-stage-pills">
        {(["review", "draft", "todo", "unassigned", "done"] as const).map(
          (stage) => (
            <button
              key={stage}
              type="button"
              className={`insights-stage-pill-btn ${
                reviewStageFocus === stage ? "insights-stage-pill-active" : ""
              }`}
              onClick={() => {
                setReviewStageFocus(stage);
                setExpandedReviewId(null);
              }}
            >
              <span>{STAGE_LABEL[stage]}</span>
              <span className="insights-tab-count">{stageCounts[stage]}</span>
            </button>
          ),
        )}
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
            Không có mục nào ở trạng thái {STAGE_LABEL[reviewStageFocus]}
          </div>
          <div className="insights-empty-sub">
            Chọn nhóm trạng thái khác hoặc điều chỉnh bộ lọc để kiểm tra hàng
            đợi vận hành.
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
                            <ChevronDown size={14} aria-hidden="true" />
                          ) : (
                            <ChevronRight size={14} aria-hidden="true" />
                          )}
                        </button>
                      </td>
                      <td className="insights-mono">{row.id}</td>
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
                            <span className="insights-tag">B: {row.b}</span>
                          )}
                        </div>
                      </td>
                      <td className="insights-mono">{row.version || "—"}</td>
                      <td className="insights-num">{row.images}</td>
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
                                Trạng thái: <StageBadge stage={row.stage} />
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
                                Hoạt động gần nhất ({itemAudit.length})
                              </div>
                              {itemAudit.length === 0 ? (
                                <span className="insights-muted">
                                  Chưa có bản ghi nhật ký cho mục này.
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
                                    · <strong>{ev.actor || "—"}</strong>:{" "}
                                    {formatActionLabel(ev.action)}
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
                                    {formatStatusLabel(pair.left.status)}
                                  </strong>{" "}
                                  · Phía B:{" "}
                                  <strong>
                                    {formatStatusLabel(pair.right.status)}
                                  </strong>
                                </div>
                                <div>
                                  <button
                                    type="button"
                                    className="insights-btn"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setCompSearch(row.id);
                                      setActiveTab("comparisons");
                                    }}
                                  >
                                    <GitCompare size={12} />
                                    <span>Xem đối chiếu số lượng</span>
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
  );
}
