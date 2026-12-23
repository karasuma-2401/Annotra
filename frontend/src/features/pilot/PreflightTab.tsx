import { formatBytes } from "../../shared/download";
import { cliCommand } from "./pilotData";
import {
  FileJson,
  GitCompare,
  Loader2,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  Layers,
  FileText,
  ArrowRight,
  AlertTriangle,
  Check,
  Copy,
} from "lucide-react";
import type { usePreflight } from "./usePreflight";

export function PreflightTab({
  model,
}: {
  model: ReturnType<typeof usePreflight>;
}) {
  const {
    preflightFileName,
    preflightFileSize,
    preflightPayload,
    preflightResult,
    preflightLoading,
    preflightError,
    isDragging,
    setIsDragging,
    copiedCli,
    fileInputRef,
    runPreflight,
    handleFileChange,
    handleDrop,
    handleCopyCli,
  } = model;
  return (
    <div
      id="pilot-panel-preflight"
      role="tabpanel"
      aria-labelledby="pilot-tab-preflight"
      className="pilot-body"
    >
      <div className="pilot-section-bar">
        <div className="pilot-section-title">
          <h3>Kiểm tra trước khi nhập bộ dữ liệu</h3>
          <p>
            Chọn tệp JSON chứa mảng mẫu dữ liệu (mỗi mẫu cần có{" "}
            <code className="pilot-mono">images.*.size</code> và{" "}
            <code className="pilot-mono">images.*.sha256</code>) để kiểm tra hợp
            lệ qua máy chủ trước khi vận hành viên nhập bằng CLI.
          </p>
        </div>
      </div>

      <div
        className={`pilot-dropzone${isDragging ? " is-dragging" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
      >
        <div className="pilot-dropzone-icon" aria-hidden="true">
          <FileJson size={20} />
        </div>
        <div className="pilot-dropzone-title">
          {preflightFileName
            ? `Tệp đã chọn: ${preflightFileName}`
            : "Chọn hoặc kéo thả tệp bộ dữ liệu (.json)"}
        </div>
        <div className="pilot-dropzone-sub">
          {preflightFileName ? (
            <span>
              Dung lượng {formatBytes(preflightFileSize)}
              {preflightPayload
                ? ` · ${preflightPayload.length} phần tử trong mảng JSON`
                : ""}
            </span>
          ) : (
            <span>
              Tệp phải là một mảng JSON hợp lệ và mỗi mẫu có đủ{" "}
              <code className="pilot-mono">images.*.size</code>,{" "}
              <code className="pilot-mono">images.*.sha256</code>. Hệ thống chỉ
              kiểm tra cấu trúc và thống kê, không tự ghi đè dữ liệu dự án.
            </span>
          )}
        </div>

        <input
          ref={fileInputRef}
          id="pilot-preflight-file"
          type="file"
          accept=".json,application/json"
          className="pilot-file-input"
          aria-label="Chọn tệp JSON bộ dữ liệu"
          onChange={handleFileChange}
        />

        <div className="pilot-file-actions">
          <button
            type="button"
            className="pilot-btn pilot-btn-primary"
            disabled={preflightLoading}
            onClick={() => fileInputRef.current?.click()}
          >
            {preflightLoading ? (
              <Loader2 size={14} className="pilot-spin" aria-hidden="true" />
            ) : (
              <FileJson size={14} aria-hidden="true" />
            )}
            <span>
              {preflightLoading
                ? "Đang kiểm tra…"
                : preflightFileName
                  ? "Chọn tệp khác"
                  : "Chọn tệp JSON"}
            </span>
          </button>

          {preflightPayload && (
            <button
              type="button"
              className="pilot-btn"
              disabled={preflightLoading}
              onClick={() => void runPreflight(preflightPayload)}
            >
              <RefreshCw
                size={13}
                className={preflightLoading ? "pilot-spin" : undefined}
                aria-hidden="true"
              />
              <span>Kiểm tra lại</span>
            </button>
          )}
        </div>
      </div>

      {preflightError && (
        <div className="pilot-alert pilot-alert-danger" role="alert">
          <AlertCircle size={15} aria-hidden="true" />
          <div className="pilot-alert-body">
            <strong>Kiểm tra không đạt:</strong> {preflightError}
          </div>
        </div>
      )}

      {preflightResult && (
        <>
          <div className="pilot-alert pilot-alert-ok" role="status">
            <CheckCircle2 size={15} aria-hidden="true" />
            <div className="pilot-alert-body">
              <strong>Bộ dữ liệu hợp lệ.</strong> Đã xác thực thành công{" "}
              <span className="pilot-mono">{preflightResult.count}</span> mẫu
              với <span className="pilot-mono">{preflightResult.boxes}</span>{" "}
              khung đối tượng.
            </div>
          </div>

          <div className="pilot-kpi-grid">
            <div className="pilot-kpi">
              <span className="pilot-kpi-label">
                <Layers size={12} aria-hidden="true" />
                Tổng số mẫu
              </span>
              <span className="pilot-kpi-value pilot-mono">
                {preflightResult.count}
              </span>
              <span className="pilot-kpi-sub">Số bản ghi hợp lệ</span>
            </div>

            <div className="pilot-kpi">
              <span className="pilot-kpi-label">
                <FileText size={12} aria-hidden="true" />
                Tổng số khung
              </span>
              <span className="pilot-kpi-value pilot-mono">
                {preflightResult.boxes}
              </span>
              <span className="pilot-kpi-sub">
                Trung bình{" "}
                {preflightResult.count > 0
                  ? (preflightResult.boxes / preflightResult.count).toFixed(1)
                  : "0"}{" "}
                khung/mẫu
              </span>
            </div>

            <div className="pilot-kpi">
              <span className="pilot-kpi-label">
                <GitCompare size={12} aria-hidden="true" />
                Mẫu độc lập (hiệu chuẩn)
              </span>
              <span className="pilot-kpi-value pilot-mono">
                {preflightResult.independent}
              </span>
              <span className="pilot-kpi-sub">
                {preflightResult.count > 0
                  ? `${Math.round(
                      (preflightResult.independent / preflightResult.count) *
                        100,
                    )}% tổng bộ dữ liệu`
                  : "0% tổng bộ dữ liệu"}
              </span>
            </div>
          </div>
        </>
      )}

      <div className="pilot-card">
        <div className="pilot-card-head">
          <h4 className="pilot-card-title">
            <ArrowRight size={14} aria-hidden="true" />
            <span>Nhập bộ dữ liệu qua công cụ dòng lệnh (CLI)</span>
          </h4>
          <span className="pilot-badge">Chỉ dành cho vận hành viên</span>
        </div>
        <div className="pilot-card-body">
          <div className="pilot-alert pilot-alert-info">
            <AlertTriangle size={15} aria-hidden="true" />
            <div className="pilot-alert-body">
              Giao diện quản trị chỉ thực hiện bước kiểm tra trước nhập. Sau khi
              kiểm tra đạt, vận hành viên thực hiện nhập dữ liệu trực tiếp trên
              máy chủ bằng tiện ích{" "}
              <code className="pilot-mono">dataset.py</code>. Nếu dùng tùy chọn{" "}
              <code className="pilot-mono">--calibration</code> để tạo bản sao
              mù hiệu chuẩn (blind copy), cần chỉ định tường minh{" "}
              <code className="pilot-mono">split</code> là{" "}
              <code className="pilot-mono">pilot</code>,{" "}
              <code className="pilot-mono">train</code> hoặc{" "}
              <code className="pilot-mono">dev</code>.
            </div>
          </div>

          <div className="pilot-cli-box">
            <code className="pilot-cli-code pilot-mono">{cliCommand}</code>
            <button
              type="button"
              className="pilot-btn pilot-btn-sm"
              onClick={() => void handleCopyCli()}
            >
              {copiedCli ? (
                <Check size={13} aria-hidden="true" />
              ) : (
                <Copy size={13} aria-hidden="true" />
              )}
              <span>{copiedCli ? "Đã sao chép" : "Sao chép lệnh"}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
