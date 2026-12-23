import { triggerJsonBlobDownload, formatBytes } from "../../shared/download";
import { type InsightsPayload, formatTimeShort } from "./report";
import {
  Download,
  AlertCircle,
  CheckCircle2,
  FileJson,
  Check,
  Copy,
} from "lucide-react";
import type { useExport } from "./useExport";

export function ExportTab({
  model,
  rows,
  members,
  audit,
}: {
  model: ReturnType<typeof useExport>;
  rows: InsightsPayload["rows"];
  members: InsightsPayload["members"];
  audit: InsightsPayload["audit"];
}) {
  const {
    releaseLoading,
    releaseError,
    lastRelease,
    snapshotNotice,
    showReleasePreview,
    setShowReleasePreview,
    copiedJson,
    handleDownloadRelease,
    handleDownloadInsightsSnapshot,
    handleCopyReleaseJson,
  } = model;
  return (
    <>
      <div className="insights-notice insights-notice-warn">
        <AlertCircle
          size={15}
          style={{ flexShrink: 0, marginTop: 1 }}
          aria-hidden="true"
        />
        <div>
          <strong>Lưu ý phạm vi xuất dữ liệu:</strong> Tệp xuất chỉ bao gồm các
          cặp mẫu đã được nộp đầy đủ ở cả hai lượt thực hiện. Dữ liệu này chỉ
          phục vụ giai đoạn thử nghiệm,{" "}
          <strong>không phải bộ nhãn chuẩn chính thức</strong>.
        </div>
      </div>

      <div className="insights-export-grid">
        <div className="insights-export-card">
          <div>
            <h3 className="insights-export-title">
              <Download size={14} aria-hidden="true" />
              <span>Xuất dữ liệu cặp đã nộp</span>
            </h3>
            <p className="insights-export-desc">
              Tải tệp JSON gồm các cặp mẫu đã hoàn tất và nộp đầy đủ ở cả hai
              lượt. Chỉ dùng cho mục đích thử nghiệm, không thay thế bộ nhãn
              chuẩn chính thức.
            </p>
          </div>

          <div className="insights-export-actions">
            <button
              type="button"
              className="insights-btn insights-btn-primary"
              onClick={() => void handleDownloadRelease()}
              disabled={releaseLoading}
            >
              <Download size={13} aria-hidden="true" />
              <span>
                {releaseLoading ? "Đang chuẩn bị tệp…" : "Tải tệp dữ liệu"}
              </span>
            </button>
            {lastRelease && (
              <>
                <button
                  type="button"
                  className="insights-btn"
                  onClick={() => setShowReleasePreview((prev) => !prev)}
                >
                  <span>
                    {showReleasePreview ? "Ẩn nội dung" : "Xem nội dung"}
                  </span>
                </button>
                <button
                  type="button"
                  className="insights-btn"
                  onClick={() => void handleCopyReleaseJson()}
                >
                  {copiedJson ? (
                    <Check size={12} aria-hidden="true" />
                  ) : (
                    <Copy size={12} aria-hidden="true" />
                  )}
                  <span>{copiedJson ? "Đã sao chép" : "Sao chép"}</span>
                </button>
              </>
            )}
          </div>
        </div>

        <div className="insights-export-card">
          <div>
            <h3 className="insights-export-title">
              <FileJson size={14} aria-hidden="true" />
              <span>Lưu bản tổng hợp báo cáo</span>
            </h3>
            <p className="insights-export-desc">
              Tải tệp JSON lưu lại số liệu tiến độ đang hiển thị ({rows.length}{" "}
              mẫu, {members.length} thành viên, {audit.length} mục nhật ký) để
              theo dõi nội bộ.
            </p>
          </div>

          <div className="insights-export-actions">
            <button
              type="button"
              className="insights-btn"
              onClick={handleDownloadInsightsSnapshot}
            >
              <FileJson size={13} aria-hidden="true" />
              <span>Tải báo cáo tổng hợp</span>
            </button>
          </div>
        </div>
      </div>

      {releaseError && (
        <div className="insights-notice insights-notice-danger" role="alert">
          <AlertCircle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>{releaseError}</span>
        </div>
      )}

      {lastRelease && (
        <div className="insights-notice insights-notice-ok">
          <CheckCircle2 size={15} style={{ flexShrink: 0, marginTop: 1 }} />
          <div style={{ flex: 1 }}>
            Đã tải tệp{" "}
            <strong className="insights-mono">{lastRelease.filename}</strong> (
            {formatBytes(lastRelease.bytes)}) lúc{" "}
            {formatTimeShort(lastRelease.at)}.
          </div>
          <button
            type="button"
            className="insights-btn"
            onClick={() =>
              triggerJsonBlobDownload(
                lastRelease.jsonText,
                lastRelease.filename,
              )
            }
          >
            <Download size={12} />
            <span>Tải lại</span>
          </button>
        </div>
      )}

      {snapshotNotice && (
        <div className="insights-notice">
          <FileJson size={14} style={{ flexShrink: 0, marginTop: 1 }} />
          <span>{snapshotNotice}</span>
        </div>
      )}

      {lastRelease && showReleasePreview && (
        <pre className="insights-json-preview">
          {lastRelease.jsonText.length > 20000
            ? `${lastRelease.jsonText.slice(
                0,
                20000,
              )}\n... (đã rút gọn hiển thị, tệp tải xuống chứa đầy đủ ${formatBytes(
                lastRelease.bytes,
              )})`
            : lastRelease.jsonText}
        </pre>
      )}
    </>
  );
}
