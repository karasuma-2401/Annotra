import {
  type Stage,
  STAGE_LABEL,
  type InsightsPayload,
  STAGE_ORDER,
  formatModeLabel,
} from "./report";
import { X, Search, Filter, Inbox, ArrowUpDown } from "lucide-react";
import { StageBadge } from "./StageBadge";
import type { useProgress } from "./useProgress";

export function ProgressTab({
  model,
  stageCounts,
  uniqueModes,
  rows,
}: {
  model: ReturnType<typeof useProgress>;
  stageCounts: Record<Stage, number>;
  uniqueModes: string[];
  rows: InsightsPayload["rows"];
}) {
  const {
    searchQuery,
    setSearchQuery,
    batchFilter,
    setBatchFilter,
    stageFilter,
    setStageFilter,
    modeFilter,
    setModeFilter,
    runFilter,
    setRunFilter,
    batchSummaries,
    filteredRows,
    hasActiveProgressFilters,
    resetProgressFilters,
    toggleRowSort,
  } = model;
  return (
    <>
      {batchSummaries.length > 0 && (
        <div className="insights-batch-grid">
          {batchSummaries.map((b) => {
            const donePct =
              b.total > 0 ? Math.round((b.counts.done / b.total) * 100) : 0;
            const isSelected = batchFilter === b.batch;
            return (
              <button
                key={b.batch}
                type="button"
                className={`insights-batch-card ${
                  isSelected ? "insights-batch-card-active" : ""
                }`}
                onClick={() =>
                  setBatchFilter((prev) => (prev === b.batch ? "all" : b.batch))
                }
                title={`Lọc theo lô ${b.batch}`}
              >
                <div className="insights-batch-top">
                  <span className="insights-batch-name">{b.batch}</span>
                  <span className="insights-batch-pct">{donePct}%</span>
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
          onChange={(e) => setStageFilter(e.target.value as "all" | Stage)}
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
            setRunFilter(e.target.value as "all" | "with_run" | "no_run")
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
                <tr key={`${row.id}-${row.batch}-${row.version}`}>
                  <td className="insights-mono">
                    <span className="insights-truncate" title={row.id}>
                      {row.id || "—"}
                    </span>
                  </td>
                  <td>
                    <span className="insights-truncate" title={row.batch}>
                      {row.batch || <span className="insights-muted">—</span>}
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
                      <span className="insights-tag" title="Người thực hiện A">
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
                  <td className="insights-mono">{row.version || "—"}</td>
                  <td className="insights-num">{row.images}</td>
                  <td className="insights-mono">
                    {row.run ? (
                      <span className="insights-truncate" title={row.run}>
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
  );
}
