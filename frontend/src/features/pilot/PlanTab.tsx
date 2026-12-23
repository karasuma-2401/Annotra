import { formatMode } from "./pilotData";
import {
  Users,
  Loader2,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  AlertTriangle,
  Send,
  Inbox,
} from "lucide-react";
import type { usePlan } from "./usePlan";

export function PlanTab({ model }: { model: ReturnType<typeof usePlan> }) {
  const {
    plan,
    planLoading,
    planApplying,
    planError,
    planNotice,
    setPlanNotice,
    loadPlan,
    applyPlan,
    planSummary,
  } = model;
  return (
    <div
      id="pilot-panel-plan"
      role="tabpanel"
      aria-labelledby="pilot-tab-plan"
      className="pilot-body"
    >
      <div className="pilot-section-bar">
        <div className="pilot-section-title">
          <h3>Xem trước phân công tự động</h3>
          <p>
            Tự động ghép cặp người gán và người thứ hai cho toàn bộ các mẫu chưa
            giao.
          </p>
        </div>
        <div className="pilot-header-actions">
          <button
            type="button"
            className="pilot-btn"
            disabled={planLoading || planApplying}
            onClick={() => {
              setPlanNotice(null);
              void loadPlan();
            }}
          >
            <RefreshCw
              size={13}
              className={planLoading ? "pilot-spin" : undefined}
              aria-hidden="true"
            />
            <span>{planLoading ? "Đang tải…" : "Tải lại phương án"}</span>
          </button>
          <button
            type="button"
            className="pilot-btn pilot-btn-primary"
            disabled={
              planLoading || planApplying || !plan || plan.rows.length === 0
            }
            onClick={() => void applyPlan()}
          >
            {planApplying ? (
              <Loader2 size={14} className="pilot-spin" aria-hidden="true" />
            ) : (
              <Send size={13} aria-hidden="true" />
            )}
            <span>
              {planApplying
                ? "Đang áp dụng…"
                : `Áp dụng phân công${
                    plan && plan.rows.length > 0 ? ` (${plan.rows.length})` : ""
                  }`}
            </span>
          </button>
        </div>
      </div>

      {planError && (
        <div className="pilot-alert pilot-alert-danger" role="alert">
          <AlertCircle size={15} aria-hidden="true" />
          <div className="pilot-alert-body">
            <strong>Lỗi phân công tự động:</strong> {planError}
          </div>
        </div>
      )}

      {planNotice && (
        <div className="pilot-alert pilot-alert-ok" role="status">
          <CheckCircle2 size={15} aria-hidden="true" />
          <div className="pilot-alert-body">{planNotice}</div>
        </div>
      )}

      {planLoading && !plan ? (
        <div className="pilot-empty">
          <Loader2 size={20} className="pilot-spin" aria-hidden="true" />
          <div className="pilot-empty-title">
            Đang tính toán phương án phân công…
          </div>
          <div className="pilot-empty-sub">
            Hệ thống đang phân bổ cân bằng các mẫu chưa giao theo vai trò thành
            viên.
          </div>
        </div>
      ) : plan ? (
        <>
          <div className="pilot-kpi-grid">
            <div className="pilot-kpi">
              <span className="pilot-kpi-label">
                <Send size={12} aria-hidden="true" />
                Sẵn sàng phân công
              </span>
              <span className="pilot-kpi-value pilot-mono">
                {plan.rows.length}
              </span>
              <span className="pilot-kpi-sub">
                {planSummary.independent} độc lập · {planSummary.twoStep} hai
                bước
              </span>
            </div>

            <div className="pilot-kpi">
              <span className="pilot-kpi-label">
                <AlertTriangle size={12} aria-hidden="true" />
                Chưa thể phân công
              </span>
              <span className="pilot-kpi-value pilot-mono">{plan.pending}</span>
              <span className="pilot-kpi-sub">
                {plan.pending > 0
                  ? "Cần thêm thành viên đủ điều kiện"
                  : "Không có mẫu tồn đọng"}
              </span>
            </div>

            <div className="pilot-kpi">
              <span className="pilot-kpi-label">
                <Users size={12} aria-hidden="true" />
                Thành viên tham gia
              </span>
              <span className="pilot-kpi-value pilot-mono">
                {planSummary.members.length}
              </span>
              <span className="pilot-kpi-sub">Được phân bổ trong đợt này</span>
            </div>
          </div>

          {plan.pending > 0 && (
            <div className="pilot-alert pilot-alert-warn">
              <AlertTriangle size={15} aria-hidden="true" />
              <div className="pilot-alert-body">
                Còn <strong className="pilot-mono">{plan.pending}</strong> mẫu
                chưa thể ghép cặp tự động. Hãy kiểm tra lại trạng thái kích hoạt
                và vai trò của các thành viên.
              </div>
            </div>
          )}

          {planSummary.members.length > 0 && (
            <div className="pilot-card">
              <div className="pilot-card-head">
                <h4 className="pilot-card-title">
                  <Users size={14} aria-hidden="true" />
                  <span>Phân bổ dự kiến theo thành viên</span>
                </h4>
              </div>
              <div className="pilot-card-body">
                <div className="pilot-member-pills">
                  {planSummary.members.map(([name, count]) => (
                    <span key={name} className="pilot-member-pill">
                      <span>{name}</span>
                      <strong className="pilot-mono">+{count}</strong>
                    </span>
                  ))}
                </div>
              </div>
            </div>
          )}

          {plan.rows.length === 0 ? (
            <div className="pilot-empty">
              <Inbox size={22} aria-hidden="true" />
              <div className="pilot-empty-title">
                {plan.pending > 0
                  ? "Chưa thể lập phương án cho các mẫu còn lại"
                  : "Không có mẫu chưa phân công"}
              </div>
              <div className="pilot-empty-sub">
                {plan.pending > 0
                  ? "Vui lòng kích hoạt thêm thành viên hoặc kiểm tra phân quyền gán nhãn / duyệt."
                  : "Tất cả mẫu dữ liệu hiện tại đã được phân công đầy đủ."}
              </div>
            </div>
          ) : (
            <div className="pilot-table-wrap">
              <table className="pilot-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Mã ảnh</th>
                    <th>Quy trình</th>
                    <th>Người 1</th>
                    <th>Người 2</th>
                  </tr>
                </thead>
                <tbody>
                  {plan.rows.map((row, idx) => (
                    <tr key={row.id}>
                      <td className="pilot-mono">{idx + 1}</td>
                      <td className="pilot-mono">{row.id}</td>
                      <td>
                        <span
                          className={
                            "pilot-badge" +
                            (row.mode === "independent"
                              ? " pilot-badge-accent"
                              : "")
                          }
                        >
                          {formatMode(row.mode)}
                        </span>
                      </td>
                      <td>{row.a || "—"}</td>
                      <td>{row.b || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : null}
    </div>
  );
}
