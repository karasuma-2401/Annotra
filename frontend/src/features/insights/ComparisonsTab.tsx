import {
  type IaaSummary,
  type InsightComparison,
  formatStatusLabel,
} from "./report";
import { X, GitCompare, Search } from "lucide-react";
import { useLocale } from "../../shared/i18n";
import type { useComparisons } from "./useComparisons";

export function ComparisonsTab({
  model,
  hiddenComparisonsCount,
  eligibleComparisons,
  comparisons,
  iaa,
}: {
  model: ReturnType<typeof useComparisons>;
  hiddenComparisonsCount: number;
  eligibleComparisons: InsightComparison[];
  comparisons: InsightComparison[];
  iaa?: IaaSummary | null;
}) {
  const { lang } = useLocale();
  const fmtPct = (v: number | null | undefined) =>
    v == null ? "—" : `${(v * 100).toFixed(1)}%`;
  const fmtDec = (v: number | null | undefined) =>
    v == null ? "—" : v.toFixed(3);
  const {
    compSearch,
    setCompSearch,
    onlyCountDiff,
    setOnlyCountDiff,
    preparedComparisons,
  } = model;
  return (
    <>
      <div
        className={`insights-notice ${
          hiddenComparisonsCount > 0 ? "insights-notice-warn" : ""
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
          {eligibleComparisons.length}/{comparisons.length} cặp đủ điều kiện
          {hiddenComparisonsCount > 0
            ? `; ${hiddenComparisonsCount} cặp chưa hoàn tất được ẩn để giữ tính độc lập`
            : ""}
          ). Bảng chỉ đối chiếu số lượng nhãn giữa hai người thực hiện.
        </div>
      </div>

      {iaa && iaa.pair_count > 0 && (
        <div
          className="insights-iaa-strip"
          aria-label={
            lang === "en"
              ? "Inter-Annotator Agreement (IAA)"
              : "Chỉ số đồng thuận khoa học (IAA)"
          }
        >
          <div className="insights-iaa-card">
            <span className="insights-iaa-label">
              {lang === "en" ? "Mean Box IoU" : "IoU trung bình"}
            </span>
            <strong className="insights-iaa-val">{fmtPct(iaa.mean_iou)}</strong>
          </div>
          <div className="insights-iaa-card">
            <span className="insights-iaa-label">
              Box F1 @{iaa.iou_threshold}
            </span>
            <strong className="insights-iaa-val">{fmtPct(iaa.micro_f1)}</strong>
          </div>
          <div className="insights-iaa-card">
            <span className="insights-iaa-label">Cohen&apos;s Kappa (κ)</span>
            <strong className="insights-iaa-val">
              {fmtDec(iaa.cohen_kappa)}
            </strong>
          </div>
          <div className="insights-iaa-card">
            <span className="insights-iaa-label">
              {lang === "en" ? "Label Agreement" : "Khớp kết luận"}
            </span>
            <strong className="insights-iaa-val">
              {fmtPct(iaa.status_agreement)}
            </strong>
          </div>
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
            Hiển thị {preparedComparisons.length} / {eligibleComparisons.length}{" "}
            cặp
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
            <div key={pair.item.id} className="insights-comp-card">
              <div className="insights-comp-head">
                <div className="insights-comp-title">
                  <span className="insights-mono">{pair.item.id}</span>
                  {pair.linkedRow?.batch && (
                    <span className="insights-tag">
                      Lô: {pair.linkedRow.batch}
                    </span>
                  )}
                  <span className="insights-badge insights-stage-done">
                    <span className="insights-badge-dot" />
                    Phía A: {formatStatusLabel(pair.item.left.status)}
                  </span>
                  <span className="insights-badge insights-stage-done">
                    <span className="insights-badge-dot" />
                    Phía B: {formatStatusLabel(pair.item.right.status)}
                  </span>
                </div>
                <div>
                  {pair.item.iaa && (
                    <span
                      className="insights-badge insights-iaa-pill"
                      style={{ marginRight: 6 }}
                    >
                      IoU {(pair.item.iaa.mean_iou * 100).toFixed(0)}% · F1{" "}
                      {(pair.item.iaa.f1 * 100).toFixed(0)}%
                    </span>
                  )}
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
                          {pair.linkedRow?.a ? ` (${pair.linkedRow.a})` : ""}
                        </th>
                        <th className="insights-num">
                          Phía B
                          {pair.linkedRow?.b ? ` (${pair.linkedRow.b})` : ""}
                        </th>
                        <th className="insights-num">Chênh lệch (A − B)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pair.entries.map((row) => (
                        <tr key={row.key}>
                          <td>{row.key}</td>
                          <td className="insights-num">{row.leftVal}</td>
                          <td className="insights-num">{row.rightVal}</td>
                          <td
                            className={`insights-num ${
                              row.diff === 0
                                ? "insights-delta-zero"
                                : "insights-delta-diff"
                            }`}
                          >
                            {row.diff > 0 ? `+${row.diff}` : row.diff}
                          </td>
                        </tr>
                      ))}
                      <tr style={{ fontWeight: 650 }}>
                        <td>Tổng số lượng</td>
                        <td className="insights-num">{pair.totalLeft}</td>
                        <td className="insights-num">{pair.totalRight}</td>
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
  );
}
