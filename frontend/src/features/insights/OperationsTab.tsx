import { type InsightsPayload, formatDuration } from "./report";
import { Clock, Users, ArrowUpDown, Cpu } from "lucide-react";
import type { useOperations } from "./useOperations";

export function OperationsTab({
  model,
  members,
}: {
  model: ReturnType<typeof useOperations>;
  members: InsightsPayload["members"];
}) {
  const {
    totalMemberSeconds,
    maxMemberSeconds,
    sortedMembers,
    toggleMemberSort,
    decisionEntries,
    totalDecisions,
  } = model;
  return (
    <div className="insights-two-col">
      <div className="insights-section-card">
        <div className="insights-section-head">
          <h3 className="insights-section-title">
            <Clock size={14} aria-hidden="true" />
            <span>Thời gian &amp; lượt nộp theo thành viên</span>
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
                      <ArrowUpDown size={11} aria-hidden="true" />
                    </button>
                  </th>
                  <th className="insights-num">
                    <button
                      type="button"
                      className="insights-sort-btn"
                      onClick={() => toggleMemberSort("submitted")}
                    >
                      <span>Đã nộp</span>
                      <ArrowUpDown size={11} aria-hidden="true" />
                    </button>
                  </th>
                  <th className="insights-num">
                    <button
                      type="button"
                      className="insights-sort-btn"
                      onClick={() => toggleMemberSort("seconds")}
                    >
                      <span>Tổng thời gian</span>
                      <ArrowUpDown size={11} aria-hidden="true" />
                    </button>
                  </th>
                  <th className="insights-num">
                    <button
                      type="button"
                      className="insights-sort-btn"
                      onClick={() => toggleMemberSort("avg")}
                    >
                      <span>TB / lượt</span>
                      <ArrowUpDown size={11} aria-hidden="true" />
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
                      ? Math.round((member.seconds / maxMemberSeconds) * 100)
                      : 0;
                  return (
                    <tr key={member.name}>
                      <td style={{ fontWeight: 550 }}>{member.name || "—"}</td>
                      <td className="insights-num">{member.submitted}</td>
                      <td className="insights-num">
                        {formatDuration(member.seconds)}
                      </td>
                      <td className="insights-num insights-muted">
                        {avgSec !== null ? formatDuration(avgSec) : "—"}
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
              Chỉ ghi nhận số lượng thao tác vận hành với gợi ý AI, không tính
              điểm đánh giá khoa học.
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
                    ? Math.round((item.count / totalDecisions) * 100)
                    : 0;
                return (
                  <div key={item.key} className="insights-decision-item">
                    <div className="insights-decision-row">
                      <span className="insights-decision-name">
                        <span>{item.label}</span>
                      </span>
                      <span className="insights-decision-val">
                        {item.count}{" "}
                        <span className="insights-muted">({pct}%)</span>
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
  );
}
