import { DecisionDetail } from "./DecisionDetail";
import { formatMode } from "./pilotData";
import { hasMeaningfulDifference } from "./annotationDiff";
import {
  Lock,
  Loader2,
  RefreshCw,
  AlertCircle,
  Inbox,
  Filter,
  Search,
} from "lucide-react";
import type { useDecisions } from "./useDecisions";

export function DecisionsTab({
  model,
}: {
  model: ReturnType<typeof useDecisions>;
}) {
  const {
    decisions,
    decisionsLoading,
    decisionsError,
    setDecisionActionError,
    setDecisionActionNotice,
    setSelectedDecisionId,
    modeFilter,
    setModeFilter,
    statusFilter,
    setStatusFilter,
    onlyDiff,
    setOnlyDiff,
    decisionSearch,
    setDecisionSearch,
    setConfirmingDecisionId,
    loadDecisions,
    decisionStats,
    filteredDecisions,
    activeDecisionItem,
  } = model;
  return (
    <div
      id="pilot-panel-decisions"
      role="tabpanel"
      aria-labelledby="pilot-tab-decisions"
      className="pilot-body pilot-body-split"
    >
      <div className="pilot-decisions-toolbar">
        <div className="pilot-filter-group">
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              fontSize: 12,
              color: "var(--pl-text-muted)",
              marginRight: 2,
            }}
          >
            <Filter size={13} aria-hidden="true" />
            Quy trình:
          </span>
          <button
            type="button"
            className={`pilot-chip${modeFilter === "all" ? " is-active" : ""}`}
            aria-pressed={modeFilter === "all"}
            onClick={() => setModeFilter("all")}
          >
            Tất cả ({decisionStats.total})
          </button>
          <button
            type="button"
            className={`pilot-chip${
              modeFilter === "independent" ? " is-active" : ""
            }`}
            aria-pressed={modeFilter === "independent"}
            onClick={() => setModeFilter("independent")}
          >
            Hiệu chuẩn độc lập ({decisionStats.independent})
          </button>
          <button
            type="button"
            className={`pilot-chip${modeFilter === "two" ? " is-active" : ""}`}
            aria-pressed={modeFilter === "two"}
            onClick={() => setModeFilter("two")}
          >
            Hai bước ({decisionStats.total - decisionStats.independent})
          </button>
        </div>

        <div className="pilot-filter-group">
          <button
            type="button"
            className={`pilot-chip${
              statusFilter === "pending" ? " is-active" : ""
            }`}
            aria-pressed={statusFilter === "pending"}
            onClick={() =>
              setStatusFilter((prev) =>
                prev === "pending" ? "all" : "pending",
              )
            }
          >
            Chờ quyết định ({decisionStats.pending})
          </button>
          <button
            type="button"
            className={`pilot-chip${
              statusFilter === "decided" ? " is-active" : ""
            }`}
            aria-pressed={statusFilter === "decided"}
            onClick={() =>
              setStatusFilter((prev) =>
                prev === "decided" ? "all" : "decided",
              )
            }
          >
            Đã chốt ({decisionStats.decided})
          </button>
          <button
            type="button"
            className={`pilot-chip${onlyDiff ? " is-active" : ""}`}
            aria-pressed={onlyDiff}
            onClick={() => setOnlyDiff((prev) => !prev)}
          >
            Chỉ mẫu khác biệt
          </button>

          <div className="pilot-search-wrap">
            <Search aria-hidden="true" />
            <input
              type="search"
              className="pilot-input"
              placeholder="Tìm mã ảnh, lô, người làm…"
              aria-label="Tìm kiếm mẫu đối chiếu"
              value={decisionSearch}
              onChange={(e) => setDecisionSearch(e.target.value)}
            />
          </div>

          <button
            type="button"
            className="pilot-btn pilot-btn-sm"
            disabled={decisionsLoading}
            onClick={() => {
              setDecisionActionError(null);
              setDecisionActionNotice(null);
              setConfirmingDecisionId(null);
              void loadDecisions();
            }}
          >
            <RefreshCw
              size={13}
              className={decisionsLoading ? "pilot-spin" : undefined}
              aria-hidden="true"
            />
            <span>Làm mới</span>
          </button>
        </div>
      </div>

      {decisionsError && (
        <div style={{ padding: "12px 16px 0" }}>
          <div className="pilot-alert pilot-alert-danger" role="alert">
            <AlertCircle size={15} aria-hidden="true" />
            <div className="pilot-alert-body">
              <strong>Không thể tải danh sách đối chiếu:</strong>{" "}
              {decisionsError}
            </div>
            <button
              type="button"
              className="pilot-btn pilot-btn-sm"
              onClick={() => void loadDecisions()}
            >
              Thử lại
            </button>
          </div>
        </div>
      )}

      {decisionsLoading && decisions === null ? (
        <div className="pilot-empty" style={{ flex: 1 }}>
          <Loader2 size={20} className="pilot-spin" aria-hidden="true" />
          <div className="pilot-empty-title">
            Đang tải các cặp đã nộp đủ hai lượt…
          </div>
        </div>
      ) : filteredDecisions.length === 0 ? (
        <div className="pilot-empty" style={{ flex: 1 }}>
          <Inbox size={22} aria-hidden="true" />
          <div className="pilot-empty-title">
            {decisionStats.total === 0
              ? "Chưa có cặp mẫu nào nộp đủ hai lượt"
              : "Không có mẫu phù hợp với bộ lọc hiện tại"}
          </div>
          <div className="pilot-empty-sub">
            {decisionStats.total === 0
              ? "Chỉ các mẫu đã được cả hai người nộp hoàn chỉnh mới xuất hiện tại đây để hiệu chuẩn và xử lý xung đột."
              : "Thử bỏ bớt bộ lọc quy trình, trạng thái hoặc từ khóa tìm kiếm."}
          </div>
          {decisionStats.total > 0 && (
            <button
              type="button"
              className="pilot-btn pilot-btn-sm"
              onClick={() => {
                setModeFilter("all");
                setStatusFilter("all");
                setOnlyDiff(false);
                setDecisionSearch("");
              }}
            >
              Xóa bộ lọc
            </button>
          )}
        </div>
      ) : (
        <div className="pilot-decisions-split">
          <div
            className="pilot-decisions-list"
            role="listbox"
            aria-label="Danh sách cặp mẫu đối chiếu"
          >
            {filteredDecisions.map((item) => {
              const isSelected = activeDecisionItem?.id === item.id;
              const diff = hasMeaningfulDifference(item);
              return (
                <button
                  key={item.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  className={`pilot-list-item${isSelected ? " is-selected" : ""}`}
                  onClick={() => {
                    setSelectedDecisionId(item.id);
                    setDecisionActionError(null);
                    setDecisionActionNotice(null);
                    setConfirmingDecisionId(null);
                  }}
                >
                  <div className="pilot-list-top">
                    <span className="pilot-list-id pilot-mono" title={item.id}>
                      {item.id}
                    </span>
                    {item.decision ? (
                      <span className="pilot-badge pilot-badge-ok">
                        <Lock size={10} aria-hidden="true" />
                        {item.decision.choice === "merged"
                          ? "Đã chốt · Ghép"
                          : "Đã chốt"}
                      </span>
                    ) : (
                      <span className="pilot-badge pilot-badge-warn">
                        Chờ chốt
                      </span>
                    )}
                  </div>

                  <div className="pilot-list-meta">
                    <span>
                      {item.a || "Trái"} vs {item.b || "Phải"}
                    </span>
                    <span className="pilot-mono">
                      {item.left.boxes.length} / {item.right.boxes.length} khung
                    </span>
                  </div>

                  <div className="pilot-list-meta">
                    <span
                      className={
                        "pilot-badge" +
                        (item.mode === "independent"
                          ? " pilot-badge-accent"
                          : "")
                      }
                    >
                      {formatMode(item.mode)}
                    </span>
                    {item.batch && (
                      <span className="pilot-mono">Lô {item.batch}</span>
                    )}
                    {diff && (
                      <span className="pilot-badge pilot-badge-warn">
                        Khác biệt
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          <DecisionDetail model={model} />
        </div>
      )}
    </div>
  );
}
