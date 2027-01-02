import React, { useState, useEffect, useRef } from "react";
import {
  Download,
  Sparkles,
  X,
  Loader2,
  AlertCircle,
  CheckCircle2,
  FileJson,
  FileArchive,
  FileSpreadsheet,
  FileCode2,
  Webhook,
  Play,
  Upload,
} from "lucide-react";
import { request } from "../../shared/session";
import { useLocale } from "../../shared/i18n";
import { CustomSelect } from "../../shared/CustomSelect";
import { type ProjectSummary } from "./types";

type ExportFmt = "rescuepair" | "yolo" | "coco" | "voc" | "csv";

export function ExportImportModal({
  project,
  sampleIds,
  open,
  onClose,
  onUpdated,
}: {
  project: ProjectSummary | null;
  sampleIds: string[];
  open: boolean;
  onClose: () => void;
  onUpdated: () => void;
}) {
  const { lang } = useLocale();
  const [tab, setTab] = useState<"export" | "ai">("export");
  const [downloading, setDownloading] = useState<ExportFmt | null>(null);
  const [jsonText, setJsonText] = useState("");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [testSample, setTestSample] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open || !project) return;
    setError("");
    setNotice("");
    setDownloading(null);
    setBusy(false);
    setWebhookUrl(project.schema?.ml_webhook_url || "");
    setTestSample(sampleIds[0] || "");
  }, [open, project?.id]);

  if (!open || !project) return null;

  async function handleExport(fmt: ExportFmt) {
    if (!project || downloading) return;
    setDownloading(fmt);
    setError("");
    setNotice("");
    try {
      const resp = await fetch(
        `/api/projects/${encodeURIComponent(project.id)}/export?format=${fmt}`,
        {
          credentials: "same-origin",
          headers: { "X-Studio": "1" },
        },
      );
      if (!resp.ok) {
        const text = await resp.text();
        throw new Error(text || `HTTP ${resp.status}`);
      }
      const blob = await resp.blob();
      const cd = resp.headers.get("content-disposition") || "";
      const match = cd.match(/filename="([^"]+)"/);
      const ext =
        fmt === "coco" || fmt === "rescuepair"
          ? "json"
          : fmt === "csv"
            ? "csv"
            : "zip";
      const fileName = match?.[1] || `${project.id}-${fmt}.${ext}`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setNotice(
        lang === "en" ? `Downloaded ${fileName}` : `Đã tải xuống ${fileName}`,
      );
    } catch (err) {
      setError((err as Error).message || "Export failed");
    } finally {
      setDownloading(null);
    }
  }

  async function handleImportJson() {
    if (!project || !jsonText.trim() || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const parsed = JSON.parse(jsonText);
      const res = await request(
        `projects/${encodeURIComponent(project.id)}/predictions`,
        parsed,
      );
      setNotice(
        lang === "en"
          ? `Imported ${res.total_boxes} AI box(es) across ${res.updated_samples} sample(s).`
          : `Đã nạp ${res.total_boxes} khung gợi ý AI cho ${res.updated_samples} mẫu.`,
      );
      setJsonText("");
      onUpdated();
    } catch (err) {
      setError((err as Error).message || "Invalid JSON");
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveWebhook() {
    if (!project || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const nextSchema = {
        ...project.schema,
        ml_webhook_url: webhookUrl.trim(),
      };
      const resp = await fetch(
        `/api/projects/${encodeURIComponent(project.id)}`,
        {
          method: "PATCH",
          credentials: "same-origin",
          headers: {
            "Content-Type": "application/json",
            "X-Studio": "1",
          },
          body: JSON.stringify({ schema: nextSchema }),
        },
      );
      if (!resp.ok) {
        const body = await resp.json().catch(() => ({}));
        throw new Error(body.detail || `HTTP ${resp.status}`);
      }
      setNotice(
        lang === "en" ? "Saved ML Webhook URL." : "Đã lưu địa chỉ ML Webhook.",
      );
      onUpdated();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleRunWebhook() {
    if (!project || !testSample || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await request(
        `projects/${encodeURIComponent(project.id)}/predict/${encodeURIComponent(testSample)}`,
        {},
      );
      setNotice(
        lang === "en"
          ? `Webhook returned ${res.boxes} prediction(s) for ${res.sample_id}.`
          : `Webhook đã trả về ${res.boxes} gợi ý cho mẫu ${res.sample_id}.`,
      );
      onUpdated();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const firstClass = project.schema?.classes?.[0]?.name || "object";
  const exampleSample = sampleIds[0] || "sample_01";
  const exampleSnippet = JSON.stringify(
    [
      {
        sample_id: exampleSample,
        cls: firstClass,
        xy: [20, 20, 120, 90],
        shape:
          project.schema?.task_type === "obb"
            ? "obb"
            : project.schema?.task_type === "keypoint"
              ? "keypoint"
              : "bbox",
        confidence: 0.91,
      },
    ],
    null,
    2,
  );

  const isRescuePair =
    !!project.is_rescuepair ||
    project.schema?.template === "rescuepair_audit" ||
    !!project.is_legacy;
  const isPairLayout = project.schema?.image_layout === "pair";

  const exportCards: {
    id: ExportFmt;
    title: string;
    ext: string;
    desc: string;
    icon: React.ReactNode;
  }[] = [
    ...(isRescuePair
      ? [
          {
            id: "rescuepair" as const,
            title: "RescuePair JSON (v2.1)",
            ext: ".json",
            desc:
              lang === "en"
                ? "Canonical SPEC-04 schema: before/after objects, ignore regions, match_before, generation_status"
                : "Chuẩn label-schema v2.1: before/after, vùng ignore, match_before, generation_status và bước duyệt",
            icon: <FileJson size={18} aria-hidden="true" />,
          },
        ]
      : []),
    {
      id: "yolo",
      title: "YOLO (Ultralytics)",
      ext: ".zip",
      desc: isPairLayout
        ? lang === "en"
          ? "After-only labels/*.txt (excluding ignore regions) + data.yaml + classes.txt"
          : "Chỉ xuất nhãn ảnh After (loại bỏ vùng ignore) kèm data.yaml và classes.txt"
        : lang === "en"
          ? "labels/*.txt + data.yaml + classes.txt (BBox, Polygon Seg & OBB)"
          : "Gồm labels/*.txt + data.yaml + classes.txt (hỗ trợ BBox, Polygon và OBB)",
      icon: <FileArchive size={18} aria-hidden="true" />,
    },
    {
      id: "coco",
      title: "MS COCO JSON",
      ext: ".json",
      desc:
        lang === "en"
          ? "Standard COCO format with bbox, polygon segmentation & keypoints"
          : "Chuẩn COCO đầy đủ images, categories, bbox, segmentation và keypoints",
      icon: <FileJson size={18} aria-hidden="true" />,
    },
    {
      id: "voc",
      title: "Pascal VOC XML",
      ext: ".zip",
      desc:
        lang === "en"
          ? "One standard .xml file per annotated image"
          : "Mỗi ảnh một tệp .xml chuẩn Pascal VOC",
      icon: <FileCode2 size={18} aria-hidden="true" />,
    },
    {
      id: "csv",
      title: "CSV Table",
      ext: ".csv",
      desc:
        lang === "en"
          ? "Spreadsheet-ready rows for Excel, Pandas or classification datasets"
          : "Bảng phẳng dễ mở bằng Excel, Pandas hoặc bài toán phân loại ảnh",
      icon: <FileSpreadsheet size={18} aria-hidden="true" />,
    },
  ];

  return (
    <div
      className="proj-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy && !downloading) onClose();
      }}
    >
      <div
        className="proj-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={
          lang === "en"
            ? "Export & AI Pre-Annotations"
            : "Xuất dữ liệu và Gợi ý AI"
        }
      >
        <header className="proj-dialog-head">
          <div>
            <h3>
              <Download size={16} aria-hidden="true" />
              <span>
                {lang === "en"
                  ? "Export & AI Assist"
                  : "Xuất chuẩn CV và Gợi ý AI"}{" "}
                · {project.name}
              </span>
            </h3>
            <div className="proj-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={tab === "export"}
                className={"proj-tab" + (tab === "export" ? " is-active" : "")}
                onClick={() => {
                  setTab("export");
                  setError("");
                  setNotice("");
                }}
              >
                <Download size={13} />
                <span>
                  {lang === "en" ? "Export Dataset" : "Xuất chuẩn CV"}
                </span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "ai"}
                className={"proj-tab" + (tab === "ai" ? " is-active" : "")}
                onClick={() => {
                  setTab("ai");
                  setError("");
                  setNotice("");
                }}
              >
                <Sparkles size={13} />
                <span>
                  {lang === "en"
                    ? "AI Predictions & Webhook"
                    : "Nạp gợi ý AI và Webhook"}
                </span>
              </button>
            </div>
          </div>
          <button
            type="button"
            className="proj-icon-btn"
            aria-label={lang === "en" ? "Close" : "Đóng"}
            disabled={busy || !!downloading}
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </header>

        <div className="proj-dialog-body">
          {error && (
            <div className="proj-alert is-error" role="alert">
              <AlertCircle size={15} aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}
          {notice && (
            <div className="proj-alert is-ok" role="status">
              <CheckCircle2 size={15} aria-hidden="true" />
              <span>{notice}</span>
            </div>
          )}

          {tab === "export" ? (
            <div className="proj-step-content">
              <small className="proj-muted-hint">
                {lang === "en"
                  ? `Exports all submitted samples (${project.completed_count}/${project.sample_count} completed).`
                  : `Xuất toàn bộ các mẫu đã hoàn tất (${project.completed_count}/${project.sample_count} mẫu đã nộp).`}
              </small>
              <div className="export-grid">
                {exportCards.map((card) => (
                  <div key={card.id} className="export-card">
                    <div className="export-card-top">
                      {card.icon}
                      <div>
                        <strong>{card.title}</strong>
                        <span className="export-ext">{card.ext}</span>
                      </div>
                    </div>
                    <p>{card.desc}</p>
                    <button
                      type="button"
                      className="proj-btn is-primary is-sm"
                      disabled={!!downloading}
                      onClick={() => void handleExport(card.id)}
                    >
                      {downloading === card.id ? (
                        <Loader2 size={13} className="rp-spin" />
                      ) : (
                        <Download size={13} />
                      )}
                      <span>
                        {lang === "en"
                          ? `Download ${card.id === "rescuepair" ? "RescuePair" : card.id.toUpperCase()}`
                          : `Tải ${card.id === "rescuepair" ? "RescuePair" : card.id.toUpperCase()}`}
                      </span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ) : project.is_legacy ? (
            <div className="proj-alert is-error">
              <AlertCircle size={15} aria-hidden="true" />
              <span>
                {lang === "en"
                  ? "The default read-only manifest project uses pre-bundled proposals. Create a new project to import web AI predictions or connect an ML Webhook."
                  : "Dự án manifest mặc định chỉ đọc. Hãy tạo dự án mới để nạp gợi ý AI JSON hoặc kết nối ML Webhook trên web."}
              </span>
            </div>
          ) : (
            <div className="proj-step-content">
              <div className="proj-section-head">
                <span className="proj-section-label">
                  {lang === "en"
                    ? "1. Import AI Predictions JSON"
                    : "1. Nạp tệp gợi ý AI (JSON)"}
                </span>
                <button
                  type="button"
                  className="proj-btn is-sm"
                  onClick={() => fileRef.current?.click()}
                >
                  <Upload size={13} />
                  <span>
                    {lang === "en" ? "Load .json file" : "Chọn file .json"}
                  </span>
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  aria-label={
                    lang === "en"
                      ? "Load JSON predictions file"
                      : "Chọn file JSON gợi ý AI"
                  }
                  accept=".json,application/json"
                  style={{ display: "none" }}
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      setJsonText(await f.text());
                    }
                    e.target.value = "";
                  }}
                />
              </div>

              <textarea
                aria-label={
                  lang === "en"
                    ? "AI predictions JSON"
                    : "Nội dung JSON gợi ý AI"
                }
                className="ai-textarea"
                rows={5}
                value={jsonText}
                placeholder={exampleSnippet}
                onChange={(e) => setJsonText(e.target.value)}
              />
              <div className="proj-section-head">
                <button
                  type="button"
                  className="proj-text-btn"
                  onClick={() => setJsonText(exampleSnippet)}
                >
                  {lang === "en" ? "Insert sample JSON" : "Điền JSON mẫu"}
                </button>
                <button
                  type="button"
                  className="proj-btn is-primary is-sm"
                  disabled={busy || !jsonText.trim()}
                  onClick={() => void handleImportJson()}
                >
                  {busy ? (
                    <Loader2 size={13} className="rp-spin" />
                  ) : (
                    <Sparkles size={13} />
                  )}
                  <span>
                    {lang === "en" ? "Import predictions" : "Nạp gợi ý AI"}
                  </span>
                </button>
              </div>

              <hr className="proj-divider" />

              <span className="proj-section-label">
                <Webhook
                  size={13}
                  style={{ verticalAlign: "-2px", marginRight: 5 }}
                />
                {lang === "en"
                  ? "2. Bring-Your-Own Model Webhook (YOLO / SAM / GroundingDINO)"
                  : "2. Kết nối Model Webhook riêng (YOLO / SAM / GroundingDINO)"}
              </span>
              <div className="ai-webhook-row">
                <input
                  type="url"
                  aria-label="ML Webhook URL"
                  value={webhookUrl}
                  placeholder="https://my-model-server.example.com/predict"
                  onChange={(e) => setWebhookUrl(e.target.value)}
                />
                <button
                  type="button"
                  className="proj-btn is-sm"
                  disabled={busy}
                  onClick={() => void handleSaveWebhook()}
                >
                  {lang === "en" ? "Save URL" : "Lưu URL"}
                </button>
              </div>

              {sampleIds.length > 0 && webhookUrl.trim() && (
                <div className="ai-webhook-row">
                  <CustomSelect
                    ariaLabel={
                      lang === "en"
                        ? "Sample for webhook"
                        : "Mẫu chạy thử Webhook"
                    }
                    value={testSample}
                    onChange={setTestSample}
                    options={sampleIds.map((id) => ({ value: id, label: id }))}
                  />
                  <button
                    type="button"
                    className="proj-btn is-primary is-sm"
                    disabled={busy || !testSample}
                    onClick={() => void handleRunWebhook()}
                  >
                    <Play size={13} />
                    <span>
                      {lang === "en" ? "Run on sample" : "Chạy trên mẫu này"}
                    </span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        <footer className="proj-dialog-foot">
          <button
            type="button"
            className="proj-btn"
            disabled={busy || !!downloading}
            onClick={onClose}
          >
            {lang === "en" ? "Close" : "Đóng"}
          </button>
        </footer>
      </div>
    </div>
  );
}
