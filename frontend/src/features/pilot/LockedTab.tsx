import { triggerJsonBlobDownload, formatBytes } from "../../shared/download";
import { type PilotTab, type DecisionItem } from "./types";
import { formatTime } from "./pilotData";
import {
  Lock,
  Loader2,
  AlertCircle,
  CheckCircle2,
  AlertTriangle,
  Check,
  Copy,
  Download,
  ChevronUp,
  ChevronDown,
} from "lucide-react";
import type { useDecisions } from "./useDecisions";
import type { useLocked } from "./useLocked";

export function LockedTab({
  model,
  decisions,
  decisionStats,
  setActiveTab,
}: {
  model: ReturnType<typeof useLocked>;
  decisions: DecisionItem[] | null;
  decisionStats: ReturnType<typeof useDecisions>["decisionStats"];
  setActiveTab: (tab: PilotTab) => void;
}) {
  const {
    lockedLoading,
    lockedError,
    lockedMeta,
    showLockedPreview,
    setShowLockedPreview,
    copiedLockedJson,
    handleDownloadLocked,
    handleCopyLockedJson,
  } = model;
  return (
    <div
      id="pilot-panel-locked"
      role="tabpanel"
      aria-labelledby="pilot-tab-locked"
      className="pilot-body"
    >
      <div className="pilot-export-hero">
        <div className="pilot-export-copy">
          <h3>
            <Lock size={16} aria-hidden="true" />
            <span>Xuất JSON thử nghiệm đã khóa (Sandbox)</span>
          </h3>
          <p>
            Tải về tệp JSON tổng hợp kết quả thử nghiệm đã khóa sau khi toàn bộ
            mẫu đã hoàn tất hai lượt và tất cả quyết định xung đột đã được chốt.
          </p>
        </div>
        <button
          type="button"
          className="pilot-btn pilot-btn-primary"
          disabled={lockedLoading}
          onClick={() => void handleDownloadLocked()}
        >
          {lockedLoading ? (
            <Loader2 size={14} className="pilot-spin" aria-hidden="true" />
          ) : (
            <Download size={14} aria-hidden="true" />
          )}
          <span>
            {lockedLoading ? "Đang tải tệp khóa…" : "Tải xuống JSON đã khóa"}
          </span>
        </button>
      </div>

      {decisions !== null && decisionStats.pending > 0 && (
        <div className="pilot-alert pilot-alert-warn">
          <AlertTriangle size={15} aria-hidden="true" />
          <div className="pilot-alert-body">
            Hiện vẫn còn{" "}
            <strong className="pilot-mono">{decisionStats.pending}</strong> cặp
            mẫu chờ chốt quyết định trong mục{" "}
            <strong>Hiệu chuẩn &amp; Xung đột</strong>. Máy chủ có thể từ chối
            xuất cho đến khi hoàn tất.
          </div>
          <button
            type="button"
            className="pilot-btn pilot-btn-sm"
            onClick={() => setActiveTab("decisions")}
          >
            Đi tới Hiệu chuẩn
          </button>
        </div>
      )}

      {lockedError && (
        <div className="pilot-alert pilot-alert-danger" role="alert">
          <AlertCircle size={15} aria-hidden="true" />
          <div className="pilot-alert-body">
            <strong>Chưa thể xuất dữ liệu khóa:</strong> {lockedError}
          </div>
        </div>
      )}

      {lockedMeta && (
        <div className="pilot-card">
          <div className="pilot-card-head">
            <h4 className="pilot-card-title">
              <CheckCircle2 size={14} aria-hidden="true" />
              <span>Đã tải xuống tệp JSON khóa</span>
            </h4>
            <div className="pilot-header-actions">
              <button
                type="button"
                className="pilot-btn pilot-btn-sm"
                onClick={() =>
                  triggerJsonBlobDownload(
                    lockedMeta.jsonText,
                    lockedMeta.filename,
                  )
                }
              >
                <Download size={13} aria-hidden="true" />
                <span>Tải lại tệp</span>
              </button>
              <button
                type="button"
                className="pilot-btn pilot-btn-sm"
                onClick={() => void handleCopyLockedJson()}
              >
                {copiedLockedJson ? (
                  <Check size={13} aria-hidden="true" />
                ) : (
                  <Copy size={13} aria-hidden="true" />
                )}
                <span>
                  {copiedLockedJson ? "Đã sao chép" : "Sao chép JSON"}
                </span>
              </button>
              <button
                type="button"
                className="pilot-btn pilot-btn-sm"
                onClick={() => setShowLockedPreview((prev) => !prev)}
              >
                {showLockedPreview ? (
                  <ChevronUp size={13} aria-hidden="true" />
                ) : (
                  <ChevronDown size={13} aria-hidden="true" />
                )}
                <span>
                  {showLockedPreview ? "Ẩn xem trước" : "Xem trước JSON"}
                </span>
              </button>
            </div>
          </div>
          <div className="pilot-card-body">
            <div className="pilot-kpi-grid">
              <div className="pilot-kpi">
                <span className="pilot-kpi-label">Tên tệp</span>
                <span
                  className="pilot-mono"
                  style={{
                    fontSize: 12.5,
                    fontWeight: 600,
                    overflowWrap: "anywhere",
                  }}
                >
                  {lockedMeta.filename}
                </span>
              </div>
              <div className="pilot-kpi">
                <span className="pilot-kpi-label">Dung lượng</span>
                <span className="pilot-kpi-value pilot-mono">
                  {formatBytes(lockedMeta.bytes)}
                </span>
              </div>
              <div className="pilot-kpi">
                <span className="pilot-kpi-label">Thời điểm xuất</span>
                <span className="pilot-kpi-value pilot-mono">
                  {formatTime(lockedMeta.at)}
                </span>
              </div>
              {lockedMeta.recordCount !== null && (
                <div className="pilot-kpi">
                  <span className="pilot-kpi-label">Số bản ghi</span>
                  <span className="pilot-kpi-value pilot-mono">
                    {lockedMeta.recordCount}
                  </span>
                </div>
              )}
            </div>

            {showLockedPreview && (
              <pre className="pilot-json-preview pilot-mono">
                {lockedMeta.jsonText}
              </pre>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
