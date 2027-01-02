import { useState, useEffect, useRef } from "react";
import {
  FolderPlus,
  Upload,
  Layers,
  X,
  Plus,
  Trash2,
  Check,
  ArrowRight,
  ArrowLeft,
  Loader2,
  AlertCircle,
  CheckCircle2,
  FileArchive,
  Box as BoxIcon,
  Pentagon,
  RotateCw,
  Crosshair,
  Tag,
  Columns2,
  ShieldCheck,
  Settings,
} from "lucide-react";
import { request, uploadProjectFiles } from "../../shared/session";
import { useLocale } from "../../shared/i18n";
import { CustomSelect } from "../../shared/CustomSelect";
import {
  type AttributeDef,
  type ClassDef,
  type ProjectSchema,
  type ProjectSummary,
  type ProjectTemplate,
  type UploadResult,
  type WorkflowType,
} from "./types";
import { VideoExtractor } from "./VideoExtractor";

const PALETTE = [
  "#f0b429",
  "#2ec4b6",
  "#a78bfa",
  "#f46873",
  "#4ea8de",
  "#34d399",
  "#fb923c",
  "#ec4899",
  "#84cc16",
  "#06b6d4",
  "#e879f9",
  "#facc15",
  "#6366f1",
  "#14b8a6",
  "#ef4444",
  "#8b5cf6",
];

function hslToHex(h: number, s: number, l: number): string {
  const sn = s / 100;
  const ln = l / 100;
  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = ln - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const hex = (v: number) =>
    Math.round((v + m) * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

function pickNextClassColor(existing: ClassDef[]): string {
  const used = new Set(existing.map((c) => c.color.trim().toLowerCase()));
  for (const color of PALETTE) {
    if (!used.has(color.toLowerCase())) return color;
  }
  for (let step = existing.length; step < existing.length + 128; step++) {
    const hue = (step * 137.508) % 360;
    const sat = step % 2 === 0 ? 78 : 66;
    const light = step % 3 === 0 ? 58 : step % 3 === 1 ? 48 : 66;
    const candidate = hslToHex(hue, sat, light);
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
  return PALETTE[existing.length % PALETTE.length];
}

function deduplicateClassColors(list: ClassDef[]): ClassDef[] {
  const out: ClassDef[] = [];
  const used = new Set<string>();
  for (const item of list) {
    const key = item.color.trim().toLowerCase();
    if (!used.has(key)) {
      used.add(key);
      out.push(item);
    } else {
      const fresh = pickNextClassColor(out);
      used.add(fresh.toLowerCase());
      out.push({ ...item, color: fresh });
    }
  }
  return out;
}

function templateIcon(id: ProjectTemplate["id"]) {
  if (id === "instance_segmentation")
    return <Pentagon size={18} aria-hidden="true" />;
  if (id === "oriented_detection")
    return <RotateCw size={18} aria-hidden="true" />;
  if (id === "keypoint_detection")
    return <Crosshair size={18} aria-hidden="true" />;
  if (id === "image_classification")
    return <Tag size={18} aria-hidden="true" />;
  if (id === "pair_change_detection")
    return <Columns2 size={18} aria-hidden="true" />;
  if (id === "rescuepair_audit")
    return <ShieldCheck size={18} aria-hidden="true" />;
  return <BoxIcon size={18} aria-hidden="true" />;
}

export function ProjectSwitcher({
  projects,
  activeId,
  onChange,
  compact = false,
}: {
  projects: ProjectSummary[];
  activeId: string;
  onChange: (projectId: string) => void;
  compact?: boolean;
}) {
  const { lang } = useLocale();
  if (!projects.length) return null;
  return (
    <div className={"proj-switcher" + (compact ? " is-compact" : "")}>
      <Layers size={13} className="proj-switcher-icon" aria-hidden="true" />
      <CustomSelect
        ariaLabel={lang === "en" ? "Active project" : "Dự án hiện tại"}
        className="proj-switcher-select"
        value={activeId}
        onChange={onChange}
        options={projects.map((p) => ({
          value: p.id,
          label: `${p.name} (${p.completed_count}/${p.sample_count})`,
        }))}
      />
    </div>
  );
}

export function UploadDatasetModal({
  project,
  open,
  onClose,
  onUploaded,
}: {
  project: ProjectSummary | null;
  open: boolean;
  onClose: () => void;
  onUploaded: (result: UploadResult) => void;
}) {
  const { lang } = useLocale();
  const [files, setFiles] = useState<File[]>([]);
  const [failedFiles, setFailedFiles] = useState<File[]>([]);
  const [uploadTab, setUploadTab] = useState<"files" | "video">("files");
  const [uploadProgress, setUploadProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<UploadResult | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setFiles([]);
      setFailedFiles([]);
      setUploadProgress(null);
      setUploadTab("files");
      setError("");
      setResult(null);
      setBusy(false);
    }
  }, [open, project?.id]);

  if (!open || !project) return null;

  const isPair = project.schema?.image_layout === "pair";

  function appendFiles(list: FileList | null) {
    if (!list) return;
    const incoming = Array.from(list);
    setFiles((prev) => [...prev, ...incoming]);
    setError("");
    setResult(null);
  }

  async function runBatchUpload(targetFiles: File[]) {
    if (!project || !targetFiles.length || busy) return;
    setBusy(true);
    setError("");
    setFailedFiles([]);

    // Keep pairs & zip files in one coherent request; chunk large single-image uploads (10/batch, concurrency=2)
    const hasZip = targetFiles.some((f) =>
      f.name.toLowerCase().endsWith(".zip"),
    );
    const chunkSize =
      isPair || hasZip || targetFiles.length <= 10 ? targetFiles.length : 10;
    const chunks: File[][] = [];
    for (let i = 0; i < targetFiles.length; i += chunkSize) {
      chunks.push(targetFiles.slice(i, i + chunkSize));
    }

    setUploadProgress({ done: 0, total: targetFiles.length });
    const agg: UploadResult = {
      project: project.id,
      added: 0,
      keys: [],
      skipped: [],
      unpaired: [],
      total: project.sample_count,
    };
    const nextFailed: File[] = [];
    let completedFiles = 0;
    let cursor = 0;
    let lastError = "";

    const worker = async () => {
      while (cursor < chunks.length) {
        const idx = cursor++;
        const batch = chunks[idx];
        try {
          const res = await uploadProjectFiles(project.id, batch);
          agg.added += res.added;
          agg.keys.push(...res.keys);
          agg.skipped.push(...res.skipped);
          agg.unpaired.push(...res.unpaired);
          agg.total = Math.max(agg.total, res.total);
        } catch (err) {
          lastError = (err as Error).message || "Upload failed";
          nextFailed.push(...batch);
        } finally {
          completedFiles += batch.length;
          setUploadProgress({
            done: completedFiles,
            total: targetFiles.length,
          });
        }
      }
    };

    try {
      const concurrency = Math.min(2, chunks.length);
      await Promise.all(Array.from({ length: concurrency }, () => worker()));
      setFailedFiles(nextFailed);
      if (agg.added > 0 || agg.skipped.length > 0 || agg.unpaired.length > 0) {
        setResult(agg);
        onUploaded(agg);
      }
      if (nextFailed.length > 0) {
        setError(
          `${lastError} (${nextFailed.length} tệp chưa tải được — bấm Thử lại tệp lỗi).`,
        );
      } else {
        setFiles([]);
      }
    } finally {
      setBusy(false);
    }
  }

  async function submitUpload() {
    await runBatchUpload(files);
  }

  return (
    <div
      className="proj-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div
        className="proj-dialog is-narrow"
        role="dialog"
        aria-modal="true"
        aria-label={lang === "en" ? "Upload dataset" : "Tải lên dữ liệu"}
      >
        <header className="proj-dialog-head">
          <div>
            <h3>
              <Upload size={16} aria-hidden="true" />
              <span>
                {lang === "en" ? "Upload dataset" : "Tải lên dữ liệu"} ·{" "}
                {project.name}
              </span>
            </h3>
            <small>
              {isPair
                ? lang === "en"
                  ? "Drop PNG/JPEG/WEBP or .zip (up to 300 pairs, 256 MB, optional metadata.json). Pair as name_before / name_after or before/ & after/."
                  : "Kéo thả ảnh hoặc .zip (tối đa 300 cặp, 256 MB, hỗ trợ metadata.json). Đặt tên ten_before / ten_after hoặc thư mục before/ và after/."
                : lang === "en"
                  ? "Drop PNG/JPEG/WEBP images or a .zip archive (up to 600 images, 256 MB)."
                  : "Kéo thả ảnh PNG/JPEG/WEBP hoặc file .zip (tối đa 600 ảnh, 256 MB)."}
            </small>
          </div>
          <button
            type="button"
            className="proj-icon-btn"
            aria-label={lang === "en" ? "Close" : "Đóng"}
            disabled={busy}
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </header>

        <div className="proj-dialog-body">
          {!isPair && (
            <div className="upload-mode-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={uploadTab === "files"}
                className={
                  "upload-mode-tab" +
                  (uploadTab === "files" ? " is-active" : "")
                }
                onClick={() => setUploadTab("files")}
              >
                {lang === "en" ? "Images / ZIP" : "Ảnh / ZIP"}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={uploadTab === "video"}
                className={
                  "upload-mode-tab" +
                  (uploadTab === "video" ? " is-active" : "")
                }
                onClick={() => setUploadTab("video")}
              >
                {lang === "en"
                  ? "Video-to-Frames (.mp4)"
                  : "Tách khung từ Video (.mp4)"}
              </button>
            </div>
          )}

          {uploadTab === "video" && !isPair ? (
            <VideoExtractor
              onFramesExtracted={(extracted) => {
                setFiles((prev) => [...prev, ...extracted]);
                setUploadTab("files");
              }}
            />
          ) : (
            <div
              className={"proj-dropzone" + (dragOver ? " is-over" : "")}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                appendFiles(e.dataTransfer.files);
              }}
              onClick={() => inputRef.current?.click()}
            >
              <input
                ref={inputRef}
                type="file"
                aria-label={
                  lang === "en"
                    ? "Choose images or ZIP"
                    : "Chọn ảnh hoặc tệp ZIP"
                }
                multiple
                accept=".png,.jpg,.jpeg,.webp,.zip,image/png,image/jpeg,image/webp,application/zip"
                style={{ display: "none" }}
                onChange={(e) => {
                  appendFiles(e.target.files);
                  e.target.value = "";
                }}
              />
              <FileArchive size={26} aria-hidden="true" />
              <strong>
                {lang === "en"
                  ? "Click to choose images / ZIP or drag & drop here"
                  : "Bấm để chọn ảnh / file ZIP hoặc kéo thả vào đây"}
              </strong>
              <span>PNG · JPEG · WEBP · ZIP</span>
            </div>
          )}

          {uploadProgress && busy && (
            <div className="upload-progress">
              <div className="upload-progress-bar">
                <div
                  style={{
                    width: `${Math.round((uploadProgress.done / Math.max(1, uploadProgress.total)) * 100)}%`,
                  }}
                />
              </div>
              <small>
                Đang tải theo lô: {uploadProgress.done}/{uploadProgress.total}{" "}
                tệp…
              </small>
            </div>
          )}

          {failedFiles.length > 0 && !busy && (
            <div className="proj-file-summary">
              <span>{failedFiles.length} tệp bị lỗi mạng</span>
              <button
                type="button"
                className="proj-btn is-sm is-danger"
                onClick={() => void runBatchUpload(failedFiles)}
              >
                Thử lại tệp lỗi
              </button>
            </div>
          )}

          {files.length > 0 && (
            <div className="proj-file-summary">
              <span>
                {lang === "en"
                  ? `Selected ${files.length} file(s)`
                  : `Đã chọn ${files.length} tệp`}
              </span>
              <button
                type="button"
                className="proj-text-btn"
                disabled={busy}
                onClick={() => setFiles([])}
              >
                {lang === "en" ? "Clear" : "Xóa chọn"}
              </button>
            </div>
          )}

          {error && (
            <div className="proj-alert is-error" role="alert">
              <AlertCircle size={15} aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          {result && (
            <div className="proj-alert is-ok" role="status">
              <CheckCircle2 size={15} aria-hidden="true" />
              <div>
                <strong>
                  {lang === "en"
                    ? `Added ${result.added} sample(s) (total: ${result.total}).`
                    : `Đã thêm ${result.added} mẫu (tổng dự án: ${result.total}).`}
                </strong>
                {result.unpaired.length > 0 && (
                  <div className="proj-alert-sub">
                    {lang === "en" ? "Unpaired files: " : "Tệp chưa ghép cặp: "}
                    {result.unpaired.slice(0, 6).join(", ")}
                    {result.unpaired.length > 6 ? "…" : ""}
                  </div>
                )}
                {result.skipped.length > 0 && (
                  <div className="proj-alert-sub">
                    {lang === "en" ? "Skipped: " : "Bỏ qua: "}
                    {result.skipped.slice(0, 4).join("; ")}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <footer className="proj-dialog-foot">
          <button
            type="button"
            className="proj-btn"
            disabled={busy}
            onClick={onClose}
          >
            {lang === "en" ? "Close" : "Đóng"}
          </button>
          <button
            type="button"
            className="proj-btn is-primary"
            disabled={busy || !files.length}
            onClick={() => void submitUpload()}
          >
            {busy ? (
              <Loader2 size={14} className="rp-spin" />
            ) : (
              <Upload size={14} />
            )}
            <span>
              {busy
                ? lang === "en"
                  ? "Uploading…"
                  : "Đang tải lên…"
                : lang === "en"
                  ? "Upload files"
                  : "Tải lên ngay"}
            </span>
          </button>
        </footer>
      </div>
    </div>
  );
}

export function CreateProjectModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (project: ProjectSummary) => void;
}) {
  const { lang } = useLocale();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [templates, setTemplates] = useState<ProjectTemplate[]>([]);
  const [selectedTpl, setSelectedTpl] =
    useState<ProjectTemplate["id"]>("object_detection");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [workflow, setWorkflow] = useState<WorkflowType>("single");
  const [multiLabel, setMultiLabel] = useState(false);
  const [classes, setClasses] = useState<ClassDef[]>([]);
  const [objAttrs, setObjAttrs] = useState<AttributeDef[]>([]);
  const [sampleAttrs, setSampleAttrs] = useState<AttributeDef[]>([]);
  const [createdProject, setCreatedProject] = useState<ProjectSummary | null>(
    null,
  );
  const [files, setFiles] = useState<File[]>([]);
  const [uploadRes, setUploadRes] = useState<UploadResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setStep(1);
    setName("");
    setDescription("");
    setCreatedProject(null);
    setFiles([]);
    setUploadRes(null);
    setError("");
    void request("templates")
      .then((list: ProjectTemplate[]) => {
        setTemplates(list);
        const first =
          list.find((item) => item.id === "object_detection") || list[0];
        if (first) applyTemplate(first);
      })
      .catch((err) => setError((err as Error).message));
  }, [open]);

  function applyTemplate(tpl: ProjectTemplate) {
    setSelectedTpl(tpl.id);
    setWorkflow(tpl.default_workflow);
    setMultiLabel(!!tpl.schema.multi_label);
    setClasses(tpl.schema.classes.map((c) => ({ ...c })));
    setObjAttrs(
      tpl.schema.object_attributes.map((a) => ({
        ...a,
        options: [...a.options],
      })),
    );
    setSampleAttrs(
      tpl.schema.sample_attributes.map((a) => ({
        ...a,
        options: [...a.options],
      })),
    );
  }

  if (!open) return null;

  const activeTemplate = templates.find((t) => t.id === selectedTpl);
  const isClassification =
    activeTemplate?.schema.task_type === "classification";
  const isPair = activeTemplate?.schema.image_layout === "pair";
  const colorCounts = new Map<string, number>();
  for (const c of classes) {
    const k = c.color.trim().toLowerCase();
    colorCounts.set(k, (colorCounts.get(k) ?? 0) + 1);
  }
  const hasDuplicateColors = Array.from(colorCounts.values()).some(
    (cnt) => cnt > 1,
  );

  async function handleCreate() {
    if (busy || !activeTemplate) return;
    const cleanClasses = classes
      .map((c) => ({ name: c.name.trim(), color: c.color }))
      .filter((c) => c.name.length > 0);
    if (!name.trim() || name.trim().length < 2) {
      setError(
        lang === "en"
          ? "Project name must be at least 2 characters."
          : "Tên dự án cần tối thiểu 2 ký tự.",
      );
      return;
    }
    if (!cleanClasses.length) {
      setError(
        lang === "en" ? "Add at least one class." : "Cần ít nhất một lớp nhãn.",
      );
      return;
    }

    const schema: ProjectSchema = {
      ...activeTemplate.schema,
      multi_label: multiLabel,
      classes: cleanClasses,
      object_attributes: objAttrs
        .filter((a) => a.key.trim() && a.label.trim())
        .map((a) => ({
          ...a,
          key: a.key.trim(),
          label: a.label.trim(),
          options: a.options.map((o) => o.trim()).filter(Boolean),
        })),
      sample_attributes: sampleAttrs
        .filter((a) => a.key.trim() && a.label.trim())
        .map((a) => ({
          ...a,
          key: a.key.trim(),
          label: a.label.trim(),
          options: a.options.map((o) => o.trim()).filter(Boolean),
        })),
    };

    setBusy(true);
    setError("");
    try {
      const created: ProjectSummary = await request("projects", {
        name: name.trim(),
        description: description.trim(),
        template: selectedTpl,
        workflow,
        schema,
      });
      setCreatedProject(created);
      setStep(3);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleUploadStep3() {
    if (!createdProject || !files.length || busy) return;
    setBusy(true);
    setError("");
    try {
      const res: UploadResult = await uploadProjectFiles(
        createdProject.id,
        files,
      );
      setUploadRes(res);
      setFiles([]);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function addAttr(target: "object" | "sample") {
    const item: AttributeDef = {
      key: `attr_${(target === "object" ? objAttrs.length : sampleAttrs.length) + 1}`,
      label: lang === "en" ? "New attribute" : "Thuộc tính mới",
      type: "select",
      options: ["option_1", "option_2"],
      required: false,
      applies_to_side: "all",
    };
    if (target === "object") setObjAttrs((prev) => [...prev, item]);
    else setSampleAttrs((prev) => [...prev, item]);
  }

  return (
    <div
      className="proj-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) {
          if (createdProject) onCreated(createdProject);
          else onClose();
        }
      }}
    >
      <div
        className="proj-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={lang === "en" ? "Create new project" : "Tạo dự án mới"}
      >
        <header className="proj-dialog-head">
          <div>
            <h3>
              <FolderPlus size={16} aria-hidden="true" />
              <span>
                {lang === "en" ? "New annotation project" : "Tạo dự án mới"}
              </span>
            </h3>
            <div className="proj-stepper">
              {[
                lang === "en"
                  ? "1. Template & Workflow"
                  : "1. Mẫu và Quy trình",
                lang === "en"
                  ? "2. Classes & Attributes"
                  : "2. Lớp và Thuộc tính",
                lang === "en" ? "3. Upload Dataset" : "3. Tải dữ liệu",
              ].map((label, idx) => (
                <span
                  key={label}
                  className={
                    "proj-step-pill" +
                    (step === idx + 1
                      ? " is-current"
                      : step > idx + 1
                        ? " is-done"
                        : "")
                  }
                >
                  {label}
                </span>
              ))}
            </div>
          </div>
          <button
            type="button"
            className="proj-icon-btn"
            aria-label={lang === "en" ? "Close" : "Đóng"}
            disabled={busy}
            onClick={() => {
              if (createdProject) onCreated(createdProject);
              else onClose();
            }}
          >
            <X size={16} />
          </button>
        </header>

        <div className="proj-dialog-body">
          {step === 1 && (
            <div className="proj-step-content">
              <div className="proj-field-row">
                <label className="proj-field">
                  <span>{lang === "en" ? "Project name" : "Tên dự án"} *</span>
                  <input
                    value={name}
                    placeholder={
                      lang === "en"
                        ? "e.g. UAV Road Damage"
                        : "VD: Nhận diện lỗi sản phẩm"
                    }
                    onChange={(e) => setName(e.target.value)}
                  />
                </label>
                <label className="proj-field">
                  <span>{lang === "en" ? "Description" : "Mô tả ngắn"}</span>
                  <input
                    value={description}
                    placeholder={
                      lang === "en" ? "Optional summary" : "Tùy chọn"
                    }
                    onChange={(e) => setDescription(e.target.value)}
                  />
                </label>
              </div>

              <div className="proj-section-label">
                {lang === "en" ? "Choose task template" : "Chọn mẫu bài toán"}
              </div>
              <div className="proj-template-grid">
                {templates.map((tpl) => (
                  <button
                    type="button"
                    key={tpl.id}
                    className={
                      "proj-template-card" +
                      (selectedTpl === tpl.id ? " is-selected" : "")
                    }
                    onClick={() => applyTemplate(tpl)}
                  >
                    <div className="proj-template-top">
                      {templateIcon(tpl.id)}
                      <strong>
                        {lang === "en" ? tpl.name_en : tpl.name_vi}
                      </strong>
                    </div>
                    <p>
                      {lang === "en" ? tpl.description_en : tpl.description_vi}
                    </p>
                  </button>
                ))}
              </div>

              <div className="proj-section-label">
                {lang === "en" ? "Annotation workflow" : "Quy trình gán nhãn"}
              </div>
              <div className="proj-workflow-row">
                {(
                  [
                    [
                      "single",
                      lang === "en" ? "1-Step (Solo / Fast)" : "1 bước (Nhanh)",
                      lang === "en"
                        ? "1 person labels and finishes immediately."
                        : "1 người gán xong là hoàn tất ngay.",
                    ],
                    [
                      "two_step",
                      lang === "en" ? "2-Step Review" : "2 bước (Gán và Duyệt)",
                      lang === "en"
                        ? "Annotator labels, Reviewer verifies or returns."
                        : "Người 1 gán, Người 2 duyệt hoặc trả về sửa.",
                    ],
                    [
                      "consensus",
                      lang === "en"
                        ? "Double-Blind Consensus"
                        : "Độc lập (Consensus)",
                      lang === "en"
                        ? "2 people label blindly, Admin adjudicates."
                        : "2 người gán độc lập, Admin đối chiếu chốt nhãn.",
                    ],
                  ] as const
                ).map(([id, title, desc]) => (
                  <button
                    type="button"
                    key={id}
                    className={
                      "proj-wf-card" + (workflow === id ? " is-selected" : "")
                    }
                    onClick={() => setWorkflow(id)}
                  >
                    <strong>{title}</strong>
                    <small>{desc}</small>
                  </button>
                ))}
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="proj-step-content">
              <div className="proj-section-head">
                <span className="proj-section-label">
                  {lang === "en" ? "Classes / Labels" : "Danh sách lớp nhãn"}
                </span>
                <button
                  type="button"
                  className="proj-btn is-sm"
                  onClick={() =>
                    setClasses((prev) => [
                      ...prev,
                      {
                        name: `class_${prev.length + 1}`,
                        color: pickNextClassColor(prev),
                      },
                    ])
                  }
                >
                  <Plus size={13} />
                  <span>{lang === "en" ? "Add class" : "Thêm lớp"}</span>
                </button>
              </div>

              {isClassification && (
                <label className="proj-check-row">
                  <input
                    type="checkbox"
                    checked={multiLabel}
                    onChange={(e) => setMultiLabel(e.target.checked)}
                  />
                  <span>
                    {lang === "en"
                      ? "Allow selecting multiple labels per image (Multi-label)"
                      : "Cho phép chọn nhiều nhãn trên cùng 1 ảnh (Đa nhãn)"}
                  </span>
                </label>
              )}

              <div className="proj-list-editor">
                {classes.map((c, idx) => {
                  const isDupColor =
                    (colorCounts.get(c.color.trim().toLowerCase()) ?? 0) > 1;
                  return (
                    <div
                      key={idx}
                      className={
                        "proj-class-row" + (isDupColor ? " is-dup-color" : "")
                      }
                    >
                      <input
                        type="color"
                        aria-label={
                          lang === "en"
                            ? `Color for class ${idx + 1}`
                            : `Màu cho lớp ${idx + 1}`
                        }
                        value={c.color}
                        onChange={(e) =>
                          setClasses((prev) =>
                            prev.map((item, i) =>
                              i === idx
                                ? { ...item, color: e.target.value }
                                : item,
                            ),
                          )
                        }
                      />
                      <input
                        aria-label={
                          lang === "en"
                            ? `Name for class ${idx + 1}`
                            : `Tên lớp ${idx + 1}`
                        }
                        value={c.name}
                        placeholder="class_name"
                        onChange={(e) =>
                          setClasses((prev) =>
                            prev.map((item, i) =>
                              i === idx
                                ? { ...item, name: e.target.value }
                                : item,
                            ),
                          )
                        }
                      />
                      <button
                        type="button"
                        className="proj-icon-btn"
                        disabled={classes.length <= 1}
                        aria-label={lang === "en" ? "Remove class" : "Xóa lớp"}
                        onClick={() =>
                          setClasses((prev) => prev.filter((_, i) => i !== idx))
                        }
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  );
                })}
              </div>

              {hasDuplicateColors && (
                <div className="proj-alert is-warn" role="status">
                  <AlertCircle size={14} aria-hidden="true" />
                  <span style={{ flex: 1 }}>
                    {lang === "en"
                      ? "Some classes share the same color."
                      : "Có lớp đang trùng màu với nhau."}
                  </span>
                  <button
                    type="button"
                    className="proj-btn is-sm"
                    onClick={() =>
                      setClasses((prev) => deduplicateClassColors(prev))
                    }
                  >
                    {lang === "en" ? "Auto-fix colors" : "Tự tách màu"}
                  </button>
                </div>
              )}

              {!isClassification && (
                <>
                  <div className="proj-section-head">
                    <span className="proj-section-label">
                      {lang === "en"
                        ? "Object attributes (optional)"
                        : "Thuộc tính từng đối tượng (tùy chọn)"}
                    </span>
                    <button
                      type="button"
                      className="proj-btn is-sm"
                      onClick={() => addAttr("object")}
                    >
                      <Plus size={13} />
                      <span>{lang === "en" ? "Add attribute" : "Thêm"}</span>
                    </button>
                  </div>
                  <div className="proj-attr-list">
                    {objAttrs.map((attr, idx) => (
                      <div key={idx} className="proj-attr-row">
                        <input
                          value={attr.label}
                          placeholder={lang === "en" ? "Label" : "Tên hiển thị"}
                          onChange={(e) =>
                            setObjAttrs((prev) =>
                              prev.map((a, i) =>
                                i === idx ? { ...a, label: e.target.value } : a,
                              ),
                            )
                          }
                        />
                        <CustomSelect
                          ariaLabel="Kiểu thuộc tính"
                          value={attr.type}
                          onChange={(v) =>
                            setObjAttrs((prev) =>
                              prev.map((a, i) =>
                                i === idx
                                  ? {
                                      ...a,
                                      type: v as AttributeDef["type"],
                                    }
                                  : a,
                              ),
                            )
                          }
                          options={[
                            { value: "select", label: "Select" },
                            { value: "boolean", label: "Boolean" },
                            { value: "text", label: "Text" },
                          ]}
                        />
                        {attr.type === "select" && (
                          <input
                            value={attr.options.join(", ")}
                            placeholder="opt1, opt2"
                            onChange={(e) =>
                              setObjAttrs((prev) =>
                                prev.map((a, i) =>
                                  i === idx
                                    ? {
                                        ...a,
                                        options: e.target.value.split(","),
                                      }
                                    : a,
                                ),
                              )
                            }
                          />
                        )}
                        <label className="proj-mini-check">
                          <input
                            type="checkbox"
                            checked={attr.required}
                            onChange={(e) =>
                              setObjAttrs((prev) =>
                                prev.map((a, i) =>
                                  i === idx
                                    ? { ...a, required: e.target.checked }
                                    : a,
                                ),
                              )
                            }
                          />
                          <span>{lang === "en" ? "Req" : "Bắt buộc"}</span>
                        </label>
                        <button
                          type="button"
                          className="proj-icon-btn"
                          onClick={() =>
                            setObjAttrs((prev) =>
                              prev.filter((_, i) => i !== idx),
                            )
                          }
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    ))}
                  </div>
                </>
              )}

              <div className="proj-section-head">
                <span className="proj-section-label">
                  {lang === "en"
                    ? "Sample attributes (optional)"
                    : "Thuộc tính cấp mẫu (tùy chọn)"}
                </span>
                <button
                  type="button"
                  className="proj-btn is-sm"
                  onClick={() => addAttr("sample")}
                >
                  <Plus size={13} />
                  <span>{lang === "en" ? "Add attribute" : "Thêm"}</span>
                </button>
              </div>
              <div className="proj-attr-list">
                {sampleAttrs.map((attr, idx) => (
                  <div key={idx} className="proj-attr-row">
                    <input
                      value={attr.label}
                      placeholder={lang === "en" ? "Label" : "Tên hiển thị"}
                      onChange={(e) =>
                        setSampleAttrs((prev) =>
                          prev.map((a, i) =>
                            i === idx ? { ...a, label: e.target.value } : a,
                          ),
                        )
                      }
                    />
                    <CustomSelect
                      ariaLabel="Kiểu thuộc tính mẫu"
                      value={attr.type}
                      onChange={(v) =>
                        setSampleAttrs((prev) =>
                          prev.map((a, i) =>
                            i === idx
                              ? {
                                  ...a,
                                  type: v as AttributeDef["type"],
                                }
                              : a,
                          ),
                        )
                      }
                      options={[
                        { value: "select", label: "Select" },
                        { value: "boolean", label: "Boolean" },
                        { value: "text", label: "Text" },
                      ]}
                    />
                    {attr.type === "select" && (
                      <input
                        value={attr.options.join(", ")}
                        placeholder="opt1, opt2"
                        onChange={(e) =>
                          setSampleAttrs((prev) =>
                            prev.map((a, i) =>
                              i === idx
                                ? { ...a, options: e.target.value.split(",") }
                                : a,
                            ),
                          )
                        }
                      />
                    )}
                    <label className="proj-mini-check">
                      <input
                        type="checkbox"
                        checked={attr.required}
                        onChange={(e) =>
                          setSampleAttrs((prev) =>
                            prev.map((a, i) =>
                              i === idx
                                ? { ...a, required: e.target.checked }
                                : a,
                            ),
                          )
                        }
                      />
                      <span>{lang === "en" ? "Req" : "Bắt buộc"}</span>
                    </label>
                    <button
                      type="button"
                      className="proj-icon-btn"
                      onClick={() =>
                        setSampleAttrs((prev) =>
                          prev.filter((_, i) => i !== idx),
                        )
                      }
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {step === 3 && createdProject && (
            <div className="proj-step-content">
              <div className="proj-alert is-ok">
                <CheckCircle2 size={15} aria-hidden="true" />
                <span>
                  {lang === "en"
                    ? `Project "${createdProject.name}" created! Upload images or a .zip archive now (or skip and upload later).`
                    : `Đã tạo dự án "${createdProject.name}"! Bạn có thể tải ảnh / file .zip ngay bây giờ hoặc để sau.`}
                </span>
              </div>

              <div
                className="proj-dropzone"
                onClick={() => fileRef.current?.click()}
              >
                <input
                  ref={fileRef}
                  type="file"
                  multiple
                  accept=".png,.jpg,.jpeg,.webp,.zip,image/png,image/jpeg,image/webp,application/zip"
                  style={{ display: "none" }}
                  onChange={(e) => {
                    const incoming = e.target.files
                      ? Array.from(e.target.files)
                      : [];
                    if (incoming.length) {
                      setFiles((prev) => [...prev, ...incoming]);
                    }
                    e.target.value = "";
                  }}
                />
                <FileArchive size={24} aria-hidden="true" />
                <strong>
                  {lang === "en"
                    ? "Select PNG/JPEG/WEBP images or .zip"
                    : "Chọn ảnh PNG/JPEG/WEBP hoặc tệp .zip"}
                </strong>
                <span>
                  {isPair
                    ? lang === "en"
                      ? "Auto-pairs *_before.* and *_after.*"
                      : "Tự ghép cặp *_before.* và *_after.*"
                    : "PNG · JPEG · WEBP · ZIP"}
                </span>
              </div>

              {files.length > 0 && (
                <div className="proj-file-summary">
                  <span>
                    {lang === "en"
                      ? `Selected ${files.length} file(s)`
                      : `Đã chọn ${files.length} tệp`}
                  </span>
                  <button
                    type="button"
                    className="proj-btn is-primary is-sm"
                    disabled={busy}
                    onClick={() => void handleUploadStep3()}
                  >
                    {busy ? (
                      <Loader2 size={13} className="rp-spin" />
                    ) : (
                      <Upload size={13} />
                    )}
                    <span>{lang === "en" ? "Upload" : "Tải lên"}</span>
                  </button>
                </div>
              )}

              {uploadRes && (
                <div className="proj-alert is-ok" role="status">
                  <CheckCircle2 size={15} aria-hidden="true" />
                  <span>
                    {lang === "en"
                      ? `Uploaded ${uploadRes.added} sample(s).`
                      : `Đã tải lên ${uploadRes.added} mẫu thành công.`}
                  </span>
                </div>
              )}
            </div>
          )}

          {error && (
            <div className="proj-alert is-error" role="alert">
              <AlertCircle size={15} aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}
        </div>

        <footer className="proj-dialog-foot">
          {step === 1 && (
            <>
              <button type="button" className="proj-btn" onClick={onClose}>
                {lang === "en" ? "Cancel" : "Hủy"}
              </button>
              <button
                type="button"
                className="proj-btn is-primary"
                disabled={!name.trim() || name.trim().length < 2}
                onClick={() => {
                  setError("");
                  setStep(2);
                }}
              >
                <span>
                  {lang === "en" ? "Next: Classes" : "Tiếp: Cấu hình lớp"}
                </span>
                <ArrowRight size={14} />
              </button>
            </>
          )}
          {step === 2 && (
            <>
              <button
                type="button"
                className="proj-btn"
                disabled={busy}
                onClick={() => setStep(1)}
              >
                <ArrowLeft size={14} />
                <span>{lang === "en" ? "Back" : "Quay lại"}</span>
              </button>
              <button
                type="button"
                className="proj-btn is-primary"
                disabled={busy}
                onClick={() => void handleCreate()}
              >
                {busy ? (
                  <Loader2 size={14} className="rp-spin" />
                ) : (
                  <Check size={14} />
                )}
                <span>{lang === "en" ? "Create project" : "Tạo dự án"}</span>
              </button>
            </>
          )}
          {step === 3 && createdProject && (
            <button
              type="button"
              className="proj-btn is-primary"
              disabled={busy}
              onClick={() => onCreated(createdProject)}
            >
              <span>{lang === "en" ? "Open project" : "Mở dự án ngay"}</span>
              <ArrowRight size={14} />
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}

export function ProjectSettingsModal({
  project,
  open,
  onClose,
  onUpdated,
  onDeleted,
}: {
  project: ProjectSummary | null;
  open: boolean;
  onClose: () => void;
  onUpdated: (updated: ProjectSummary) => void;
  onDeleted: (deletedId: string) => void;
}) {
  const { lang } = useLocale();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [workflow, setWorkflow] = useState<WorkflowType>("single");
  const [multiLabel, setMultiLabel] = useState(false);
  const [classes, setClasses] = useState<ClassDef[]>([]);
  const [objAttrs, setObjAttrs] = useState<AttributeDef[]>([]);
  const [sampleAttrs, setSampleAttrs] = useState<AttributeDef[]>([]);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open || !project) return;
    setName(project.name || "");
    setDescription(project.description || "");
    setWorkflow(project.workflow || "single");
    setMultiLabel(!!project.schema?.multi_label);
    setClasses((project.schema?.classes || []).map((c) => ({ ...c })));
    setObjAttrs(
      (project.schema?.object_attributes || []).map((a) => ({
        ...a,
        options: [...a.options],
      })),
    );
    setSampleAttrs(
      (project.schema?.sample_attributes || []).map((a) => ({
        ...a,
        options: [...a.options],
      })),
    );
    setConfirmDelete(false);
    setDeleteConfirmText("");
    setBusy(false);
    setError("");
  }, [open, project?.id]);

  if (!open || !project) return null;

  const isLegacy = !!project.is_legacy;
  const isClassification = project.schema?.task_type === "classification";
  const colorCounts = new Map<string, number>();
  for (const c of classes) {
    const k = c.color.trim().toLowerCase();
    colorCounts.set(k, (colorCounts.get(k) ?? 0) + 1);
  }
  const hasDuplicateColors = Array.from(colorCounts.values()).some(
    (cnt) => cnt > 1,
  );

  function addAttr(target: "object" | "sample") {
    const item: AttributeDef = {
      key: `attr_${(target === "object" ? objAttrs.length : sampleAttrs.length) + 1}`,
      label: lang === "en" ? "New attribute" : "Thuộc tính mới",
      type: "select",
      options: ["option_1", "option_2"],
      required: false,
      applies_to_side: "all",
    };
    if (target === "object") setObjAttrs((prev) => [...prev, item]);
    else setSampleAttrs((prev) => [...prev, item]);
  }

  async function handleSave() {
    if (!project || busy) return;
    if (!name.trim() || name.trim().length < 2) {
      setError(
        lang === "en"
          ? "Project name must be at least 2 characters."
          : "Tên dự án cần tối thiểu 2 ký tự.",
      );
      return;
    }
    const payload: Record<string, unknown> = {
      name: name.trim(),
      description: description.trim(),
    };
    if (!isLegacy) {
      const cleanClasses = classes
        .map((c) => ({ name: c.name.trim(), color: c.color }))
        .filter((c) => c.name.length > 0);
      if (!cleanClasses.length) {
        setError(
          lang === "en"
            ? "Add at least one class."
            : "Cần ít nhất một lớp nhãn.",
        );
        return;
      }
      payload.workflow = workflow;
      payload.schema = {
        ...project.schema,
        multi_label: multiLabel,
        classes: cleanClasses,
        object_attributes: objAttrs
          .filter((a) => a.key.trim() && a.label.trim())
          .map((a) => ({
            ...a,
            key: a.key.trim(),
            label: a.label.trim(),
            options: a.options.map((o) => o.trim()).filter(Boolean),
          })),
        sample_attributes: sampleAttrs
          .filter((a) => a.key.trim() && a.label.trim())
          .map((a) => ({
            ...a,
            key: a.key.trim(),
            label: a.label.trim(),
            options: a.options.map((o) => o.trim()).filter(Boolean),
          })),
      };
    }

    setBusy(true);
    setError("");
    try {
      const updated: ProjectSummary = await request(
        `projects/${encodeURIComponent(project.id)}`,
        payload,
        { method: "PATCH" },
      );
      onUpdated(updated);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete() {
    if (!project || busy) return;
    setBusy(true);
    setError("");
    try {
      await request(`projects/${encodeURIComponent(project.id)}`, undefined, {
        method: "DELETE",
      });
      onDeleted(project.id);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <div
      className="proj-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div
        className="proj-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={lang === "en" ? "Project settings" : "Cài đặt dự án"}
      >
        <header className="proj-dialog-head">
          <div>
            <h3>
              <Settings size={16} aria-hidden="true" />
              <span>
                {lang === "en" ? "Project settings" : "Cài đặt dự án"} ·{" "}
                {project.name}
              </span>
            </h3>
            <small>
              {isLegacy
                ? lang === "en"
                  ? "Default manifest project: you can edit its display name and description."
                  : "Dự án manifest mặc định: có thể sửa tên hiển thị và mô tả."
                : lang === "en"
                  ? "Edit project metadata, workflow, classes, attributes, or delete this project."
                  : "Chỉnh sửa thông tin dự án, quy trình, danh sách lớp, thuộc tính hoặc xóa dự án."}
            </small>
          </div>
          <button
            type="button"
            className="proj-icon-btn"
            aria-label={lang === "en" ? "Close" : "Đóng"}
            disabled={busy}
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </header>

        <div className="proj-dialog-body">
          <div className="proj-step-content">
            <div className="proj-field-row">
              <label className="proj-field">
                <span>{lang === "en" ? "Project name" : "Tên dự án"} *</span>
                <input value={name} onChange={(e) => setName(e.target.value)} />
              </label>
              <label className="proj-field">
                <span>{lang === "en" ? "Description" : "Mô tả ngắn"}</span>
                <input
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </label>
            </div>

            {!isLegacy && (
              <>
                <div className="proj-section-label">
                  {lang === "en" ? "Annotation workflow" : "Quy trình gán nhãn"}
                </div>
                <div className="proj-workflow-row">
                  {(
                    [
                      [
                        "single",
                        lang === "en" ? "1-Step (Fast)" : "1 bước (Nhanh)",
                        lang === "en"
                          ? "1 person labels and finishes."
                          : "1 người gán xong là hoàn tất.",
                      ],
                      [
                        "two_step",
                        lang === "en"
                          ? "2-Step Review"
                          : "2 bước (Gán và Duyệt)",
                        lang === "en"
                          ? "Annotator + Reviewer."
                          : "Người 1 gán, Người 2 duyệt.",
                      ],
                      [
                        "consensus",
                        lang === "en" ? "Consensus" : "Độc lập (IAA)",
                        lang === "en"
                          ? "2 blind annotators + IAA."
                          : "2 người gán mù và tính IAA.",
                      ],
                    ] as const
                  ).map(([id, title, desc]) => (
                    <button
                      type="button"
                      key={id}
                      className={
                        "proj-wf-card" + (workflow === id ? " is-selected" : "")
                      }
                      onClick={() => setWorkflow(id)}
                    >
                      <strong>{title}</strong>
                      <small>{desc}</small>
                    </button>
                  ))}
                </div>

                <div className="proj-section-head">
                  <span className="proj-section-label">
                    {lang === "en" ? "Classes / Labels" : "Danh sách lớp nhãn"}
                  </span>
                  <button
                    type="button"
                    className="proj-btn is-sm"
                    onClick={() =>
                      setClasses((prev) => [
                        ...prev,
                        {
                          name: `class_${prev.length + 1}`,
                          color: pickNextClassColor(prev),
                        },
                      ])
                    }
                  >
                    <Plus size={13} />
                    <span>{lang === "en" ? "Add class" : "Thêm lớp"}</span>
                  </button>
                </div>

                {isClassification && (
                  <label className="proj-check-row">
                    <input
                      type="checkbox"
                      checked={multiLabel}
                      onChange={(e) => setMultiLabel(e.target.checked)}
                    />
                    <span>
                      {lang === "en"
                        ? "Multi-label classification"
                        : "Cho phép chọn nhiều nhãn trên cùng 1 ảnh (Đa nhãn)"}
                    </span>
                  </label>
                )}

                <div className="proj-list-editor">
                  {classes.map((c, idx) => {
                    const isDupColor =
                      (colorCounts.get(c.color.trim().toLowerCase()) ?? 0) > 1;
                    return (
                      <div
                        key={idx}
                        className={
                          "proj-class-row" + (isDupColor ? " is-dup-color" : "")
                        }
                      >
                        <input
                          type="color"
                          aria-label={
                            lang === "en"
                              ? `Color for class ${idx + 1}`
                              : `Màu cho lớp ${idx + 1}`
                          }
                          value={c.color}
                          onChange={(e) =>
                            setClasses((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? { ...item, color: e.target.value }
                                  : item,
                              ),
                            )
                          }
                        />
                        <input
                          aria-label={
                            lang === "en"
                              ? `Name for class ${idx + 1}`
                              : `Tên lớp ${idx + 1}`
                          }
                          value={c.name}
                          placeholder="class_name"
                          onChange={(e) =>
                            setClasses((prev) =>
                              prev.map((item, i) =>
                                i === idx
                                  ? { ...item, name: e.target.value }
                                  : item,
                              ),
                            )
                          }
                        />
                        <button
                          type="button"
                          className="proj-icon-btn"
                          disabled={classes.length <= 1}
                          aria-label={
                            lang === "en" ? "Remove class" : "Xóa lớp"
                          }
                          onClick={() =>
                            setClasses((prev) =>
                              prev.filter((_, i) => i !== idx),
                            )
                          }
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    );
                  })}
                </div>

                {hasDuplicateColors && (
                  <div className="proj-alert is-warn" role="status">
                    <AlertCircle size={14} aria-hidden="true" />
                    <span style={{ flex: 1 }}>
                      {lang === "en"
                        ? "Some classes share the same color."
                        : "Có lớp đang trùng màu với nhau."}
                    </span>
                    <button
                      type="button"
                      className="proj-btn is-sm"
                      onClick={() =>
                        setClasses((prev) => deduplicateClassColors(prev))
                      }
                    >
                      {lang === "en" ? "Auto-fix colors" : "Tự tách màu"}
                    </button>
                  </div>
                )}

                {!isClassification && (
                  <>
                    <div className="proj-section-head">
                      <span className="proj-section-label">
                        {lang === "en"
                          ? "Object attributes"
                          : "Thuộc tính đối tượng"}
                      </span>
                      <button
                        type="button"
                        className="proj-btn is-sm"
                        onClick={() => addAttr("object")}
                      >
                        <Plus size={13} />
                        <span>{lang === "en" ? "Add" : "Thêm"}</span>
                      </button>
                    </div>
                    <div className="proj-attr-list">
                      {objAttrs.map((attr, idx) => (
                        <div key={idx} className="proj-attr-row">
                          <input
                            aria-label="Tên thuộc tính đối tượng"
                            value={attr.label}
                            placeholder={
                              lang === "en" ? "Label" : "Tên hiển thị"
                            }
                            onChange={(e) =>
                              setObjAttrs((prev) =>
                                prev.map((a, i) =>
                                  i === idx
                                    ? { ...a, label: e.target.value }
                                    : a,
                                ),
                              )
                            }
                          />
                          <CustomSelect
                            ariaLabel="Kiểu thuộc tính đối tượng"
                            value={attr.type}
                            onChange={(v) =>
                              setObjAttrs((prev) =>
                                prev.map((a, i) =>
                                  i === idx
                                    ? {
                                        ...a,
                                        type: v as AttributeDef["type"],
                                      }
                                    : a,
                                ),
                              )
                            }
                            options={[
                              { value: "select", label: "Select" },
                              { value: "boolean", label: "Boolean" },
                              { value: "text", label: "Text" },
                            ]}
                          />
                          {attr.type === "select" && (
                            <input
                              aria-label="Giá trị thuộc tính đối tượng"
                              value={attr.options.join(", ")}
                              placeholder="opt1, opt2"
                              onChange={(e) =>
                                setObjAttrs((prev) =>
                                  prev.map((a, i) =>
                                    i === idx
                                      ? {
                                          ...a,
                                          options: e.target.value.split(","),
                                        }
                                      : a,
                                  ),
                                )
                              }
                            />
                          )}
                          <label className="proj-mini-check">
                            <input
                              type="checkbox"
                              checked={attr.required}
                              onChange={(e) =>
                                setObjAttrs((prev) =>
                                  prev.map((a, i) =>
                                    i === idx
                                      ? { ...a, required: e.target.checked }
                                      : a,
                                  ),
                                )
                              }
                            />
                            <span>{lang === "en" ? "Req" : "Bắt buộc"}</span>
                          </label>
                          <button
                            type="button"
                            className="proj-icon-btn"
                            aria-label="Xóa thuộc tính"
                            onClick={() =>
                              setObjAttrs((prev) =>
                                prev.filter((_, i) => i !== idx),
                              )
                            }
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      ))}
                    </div>
                  </>
                )}

                <div className="proj-section-head">
                  <span className="proj-section-label">
                    {lang === "en" ? "Sample attributes" : "Thuộc tính cấp mẫu"}
                  </span>
                  <button
                    type="button"
                    className="proj-btn is-sm"
                    onClick={() => addAttr("sample")}
                  >
                    <Plus size={13} />
                    <span>{lang === "en" ? "Add" : "Thêm"}</span>
                  </button>
                </div>
                <div className="proj-attr-list">
                  {sampleAttrs.map((attr, idx) => (
                    <div key={idx} className="proj-attr-row">
                      <input
                        aria-label="Tên thuộc tính cấp mẫu"
                        value={attr.label}
                        placeholder={lang === "en" ? "Label" : "Tên hiển thị"}
                        onChange={(e) =>
                          setSampleAttrs((prev) =>
                            prev.map((a, i) =>
                              i === idx ? { ...a, label: e.target.value } : a,
                            ),
                          )
                        }
                      />
                      <CustomSelect
                        ariaLabel="Kiểu thuộc tính cấp mẫu"
                        value={attr.type}
                        onChange={(v) =>
                          setSampleAttrs((prev) =>
                            prev.map((a, i) =>
                              i === idx
                                ? {
                                    ...a,
                                    type: v as AttributeDef["type"],
                                  }
                                : a,
                            ),
                          )
                        }
                        options={[
                          { value: "select", label: "Select" },
                          { value: "boolean", label: "Boolean" },
                          { value: "text", label: "Text" },
                        ]}
                      />
                      {attr.type === "select" && (
                        <input
                          aria-label="Giá trị thuộc tính cấp mẫu"
                          value={attr.options.join(", ")}
                          placeholder="opt1, opt2"
                          onChange={(e) =>
                            setSampleAttrs((prev) =>
                              prev.map((a, i) =>
                                i === idx
                                  ? { ...a, options: e.target.value.split(",") }
                                  : a,
                              ),
                            )
                          }
                        />
                      )}
                      <label className="proj-mini-check">
                        <input
                          type="checkbox"
                          checked={attr.required}
                          onChange={(e) =>
                            setSampleAttrs((prev) =>
                              prev.map((a, i) =>
                                i === idx
                                  ? { ...a, required: e.target.checked }
                                  : a,
                              ),
                            )
                          }
                        />
                        <span>{lang === "en" ? "Req" : "Bắt buộc"}</span>
                      </label>
                      <button
                        type="button"
                        className="proj-icon-btn"
                        aria-label="Xóa thuộc tính"
                        onClick={() =>
                          setSampleAttrs((prev) =>
                            prev.filter((_, i) => i !== idx),
                          )
                        }
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              </>
            )}

            <hr className="proj-divider" />

            <div
              className={
                "proj-danger-zone" + (confirmDelete ? " is-confirming" : "")
              }
            >
              <div className="proj-danger-head">
                <div>
                  <strong>
                    {lang === "en"
                      ? "Move project to Trash"
                      : "Đưa dự án vào Thùng rác"}
                  </strong>
                  <small>
                    {lang === "en"
                      ? "Soft-deletes this project into Trash. You can restore it anytime or permanently delete it there."
                      : "Xóa mềm dự án vào Thùng rác. Bạn có thể khôi phục bất cứ lúc nào hoặc xóa vĩnh viễn trong mục Thùng rác."}
                  </small>
                </div>
                {!confirmDelete && (
                  <button
                    type="button"
                    className="proj-btn is-danger is-sm"
                    disabled={busy}
                    onClick={() => {
                      setDeleteConfirmText("");
                      setConfirmDelete(true);
                    }}
                  >
                    <Trash2 size={13} />
                    <span>{lang === "en" ? "Delete" : "Xóa dự án"}</span>
                  </button>
                )}
              </div>
              {confirmDelete && (
                <div className="proj-danger-confirm">
                  <label className="proj-danger-label">
                    <span>
                      {lang === "en" ? "Type " : "Nhập chính xác tên dự án "}
                      <code>{project.name}</code>
                      {lang === "en"
                        ? " to move to Trash:"
                        : " để xác nhận xóa:"}
                    </span>
                    <input
                      type="text"
                      autoFocus
                      value={deleteConfirmText}
                      placeholder={project.name}
                      disabled={busy}
                      onChange={(e) => setDeleteConfirmText(e.target.value)}
                    />
                  </label>
                  <div className="proj-danger-actions">
                    <button
                      type="button"
                      className="proj-btn is-sm"
                      disabled={busy}
                      onClick={() => {
                        setConfirmDelete(false);
                        setDeleteConfirmText("");
                      }}
                    >
                      {lang === "en" ? "Cancel" : "Hủy"}
                    </button>
                    <button
                      type="button"
                      className="proj-btn is-danger is-sm"
                      disabled={
                        busy || deleteConfirmText.trim() !== project.name
                      }
                      onClick={() => void handleDelete()}
                    >
                      <Trash2 size={13} />
                      <span>
                        {lang === "en" ? "Move to Trash" : "Đưa vào Thùng rác"}
                      </span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {error && (
            <div className="proj-alert is-error" role="alert">
              <AlertCircle size={15} aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}
        </div>

        <footer className="proj-dialog-foot">
          <button
            type="button"
            className="proj-btn"
            disabled={busy}
            onClick={onClose}
          >
            {lang === "en" ? "Cancel" : "Hủy"}
          </button>
          <button
            type="button"
            className="proj-btn is-primary"
            disabled={busy}
            onClick={() => void handleSave()}
          >
            {busy ? (
              <Loader2 size={14} className="rp-spin" />
            ) : (
              <Check size={14} />
            )}
            <span>{lang === "en" ? "Save changes" : "Lưu thay đổi"}</span>
          </button>
        </footer>
      </div>
    </div>
  );
}
