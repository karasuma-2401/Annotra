import {
  type InsightsPayload,
  formatActionLabel,
  formatUnixSeconds,
} from "./report";
import { X, History, Search, ArrowUpDown } from "lucide-react";
import type { useAudit } from "./useAudit";

export function AuditTab({
  model,
  audit,
}: {
  model: ReturnType<typeof useAudit>;
  audit: InsightsPayload["audit"];
}) {
  const {
    auditSearch,
    setAuditSearch,
    auditActorFilter,
    setAuditActorFilter,
    auditActionFilter,
    setAuditActionFilter,
    auditSortDir,
    setAuditSortDir,
    auditActors,
    auditActions,
    filteredAudit,
  } = model;
  return (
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
              setAuditSortDir((prev) => (prev === "desc" ? "asc" : "desc"))
            }
          >
            <ArrowUpDown size={12} aria-hidden="true" />
            <span>
              {auditSortDir === "desc" ? "Mới nhất trước" : "Cũ nhất trước"}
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
                <tr key={`${entry.at}-${entry.actor}-${entry.target}-${idx}`}>
                  <td className="insights-mono">
                    {formatUnixSeconds(entry.at)}
                  </td>
                  <td style={{ fontWeight: 550 }}>{entry.actor || "—"}</td>
                  <td>
                    <span className="insights-tag">
                      {formatActionLabel(entry.action)}
                    </span>
                  </td>
                  <td className="insights-mono">{entry.target || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
