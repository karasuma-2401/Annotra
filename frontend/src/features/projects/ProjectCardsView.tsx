import { useEffect, useState } from "react";
import {
  FolderPlus,
  Settings,
  Download,
  Trash2,
  RotateCcw,
  ArrowRight,
  Image as ImageIcon,
  CheckCircle2,
  Layers,
} from "lucide-react";
import { useLocale } from "../../shared/i18n";
import { getCapabilities } from "./capabilities";
import { type ProjectSummary, type TrashedSample } from "./types";

function CoverImage({ project }: { project: ProjectSummary }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!project.cover_key || !project.cover_side) {
      setUrl("");
      return;
    }
    let live = true;
    let objUrl = "";
    fetch(
      `/api/image/${encodeURIComponent(project.cover_key)}/${encodeURIComponent(project.cover_side)}`,
      {
        headers: { "X-Project": project.id },
        cache: "force-cache",
      },
    )
      .then((res) => (res.ok ? res.blob() : null))
      .then((blob) => {
        if (!live || !blob) return;
        objUrl = URL.createObjectURL(blob);
        setUrl(objUrl);
      })
      .catch(() => {});
    return () => {
      live = false;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [project.id, project.cover_key, project.cover_side]);

  if (!url) {
    return (
      <div className="proj-card-placeholder" aria-hidden="true">
        <ImageIcon size={24} />
      </div>
    );
  }
  return <img src={url} alt={project.name} className="proj-card-img" />;
}

export function ProjectCardsView({
  projects,
  activeId,
  onSelect,
  onCreate,
  onOpenSettings,
  onOpenExport,
  onTrash,
}: {
  projects: ProjectSummary[];
  activeId: string;
  onSelect: (projectId: string) => void;
  onCreate: () => void;
  onOpenSettings: (projectId: string) => void;
  onOpenExport: (projectId: string) => void;
  onTrash: (project: ProjectSummary) => void;
}) {
  const { lang } = useLocale();
  const activeProjects = projects.filter((p) => !p.deleted_at);

  return (
    <section className="pro-hub" aria-label="Danh sách dự án">
      <div className="pro-hub-head">
        <div>
          <h1>{lang === "en" ? "Projects" : "Không gian dự án"}</h1>
          <small>
            {lang === "en"
              ? `${activeProjects.length} active project(s)`
              : `${activeProjects.length} dự án đang hoạt động`}
          </small>
        </div>
        <button
          type="button"
          className="proj-btn is-primary"
          onClick={onCreate}
        >
          <FolderPlus size={14} aria-hidden="true" />
          <span>{lang === "en" ? "New project" : "Tạo dự án mới"}</span>
        </button>
      </div>

      <div className="proj-cards-grid">
        {activeProjects.map((p) => {
          const cap = p.capabilities || getCapabilities(p.schema?.task_type);
          const pct = p.sample_count
            ? Math.round((100 * p.completed_count) / p.sample_count)
            : 0;
          const isCurrent = p.id === activeId;
          return (
            <article
              key={p.id}
              className={"proj-card" + (isCurrent ? " is-current" : "")}
            >
              <div
                className="proj-card-media"
                onClick={() => onSelect(p.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelect(p.id);
                  }
                }}
                aria-label={`Mở dự án ${p.name}`}
              >
                <CoverImage project={p} />
                <span className="proj-card-modality">
                  {lang === "en" ? cap.label_en : cap.label_vi}
                </span>
                {isCurrent && (
                  <span className="proj-card-active-pill">
                    <CheckCircle2 size={11} aria-hidden="true" />
                    <span>{lang === "en" ? "Active" : "Đang mở"}</span>
                  </span>
                )}
              </div>
              <div className="proj-card-body">
                <div className="proj-card-title-row">
                  <strong title={p.name}>{p.name}</strong>
                  <span className="proj-card-wf">
                    {p.workflow === "single"
                      ? lang === "en"
                        ? "1-Step"
                        : "1 bước"
                      : p.workflow === "consensus"
                        ? "IAA"
                        : lang === "en"
                          ? "2-Step"
                          : "2 bước"}
                  </span>
                </div>
                {p.description && (
                  <p className="proj-card-desc">{p.description}</p>
                )}
                <div className="proj-card-stats">
                  <span>
                    {p.completed_count}/{p.sample_count}{" "}
                    {lang === "en" ? "done" : "hoàn tất"}
                  </span>
                  <strong>{pct}%</strong>
                </div>
                <div className="proj-card-bar" aria-hidden="true">
                  <div style={{ width: `${pct}%` }} />
                </div>
                <div className="proj-card-actions">
                  <button
                    type="button"
                    className="proj-btn is-sm is-primary"
                    onClick={() => onSelect(p.id)}
                  >
                    <span>{lang === "en" ? "Open" : "Mở"}</span>
                    <ArrowRight size={12} />
                  </button>
                  <button
                    type="button"
                    className="proj-icon-btn"
                    aria-label={`Cài đặt ${p.name}`}
                    title={lang === "en" ? "Settings" : "Cài đặt dự án"}
                    onClick={() => onOpenSettings(p.id)}
                  >
                    <Settings size={14} />
                  </button>
                  <button
                    type="button"
                    className="proj-icon-btn"
                    aria-label={`Xuất dữ liệu ${p.name}`}
                    title={lang === "en" ? "Export & AI" : "Xuất và AI"}
                    onClick={() => onOpenExport(p.id)}
                  >
                    <Download size={14} />
                  </button>
                  <button
                    type="button"
                    className="proj-icon-btn is-danger-icon"
                    aria-label={`Chuyển ${p.name} vào thùng rác`}
                    title={
                      lang === "en" ? "Move to Trash" : "Đưa vào thùng rác"
                    }
                    onClick={() => onTrash(p)}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            </article>
          );
        })}

        <button type="button" className="proj-card-new" onClick={onCreate}>
          <FolderPlus size={24} aria-hidden="true" />
          <strong>
            {lang === "en" ? "Create new project" : "Tạo dự án mới"}
          </strong>
          <small>
            {lang === "en"
              ? "BBox · Polygon · OBB · Keypoint · Classification · Pair"
              : "BBox · Polygon · OBB · Keypoint · Phân loại · Cặp ảnh"}
          </small>
        </button>
      </div>
    </section>
  );
}

export function TrashView({
  trashedProjects,
  activeProject,
  trashedSamples,
  busy,
  onRestoreProject,
  onPurgeProject,
  onRestoreSample,
  onPurgeSample,
}: {
  trashedProjects: ProjectSummary[];
  activeProject: ProjectSummary | null;
  trashedSamples: TrashedSample[];
  busy: boolean;
  onRestoreProject: (p: ProjectSummary) => void;
  onPurgeProject: (p: ProjectSummary) => void;
  onRestoreSample: (sampleId: string) => void;
  onPurgeSample: (sampleId: string) => void;
}) {
  const { lang } = useLocale();
  const fmtDate = (ts?: number | null) =>
    ts
      ? new Intl.DateTimeFormat(lang === "en" ? "en-US" : "vi-VN", {
          dateStyle: "short",
          timeStyle: "short",
        }).format(new Date(ts * 1000))
      : "—";

  return (
    <section className="pro-hub" aria-label="Thùng rác">
      <div className="pro-hub-head">
        <div>
          <h1>
            {lang === "en" ? "Trash & Recovery" : "Thùng rác và Khôi phục"}
          </h1>
          <small>
            {lang === "en"
              ? "Restore soft-deleted projects or samples, or permanently purge them to free storage."
              : "Khôi phục nhanh dự án hoặc mẫu ảnh đã xóa mềm, hoặc xóa vĩnh viễn để giải phóng dung lượng lưu trữ."}
          </small>
        </div>
      </div>

      <div className="trash-section">
        <h2>
          <Layers size={14} aria-hidden="true" />
          <span>
            {lang === "en"
              ? `Deleted Projects (${trashedProjects.length})`
              : `Dự án trong thùng rác (${trashedProjects.length})`}
          </span>
        </h2>
        {trashedProjects.length === 0 ? (
          <div className="trash-empty">
            {lang === "en"
              ? "No deleted projects."
              : "Chưa có dự án nào trong thùng rác."}
          </div>
        ) : (
          <div className="trash-list">
            {trashedProjects.map((p) => (
              <div key={p.id} className="trash-row">
                <div className="trash-row-info">
                  <strong>{p.name}</strong>
                  <small>
                    {p.sample_count} {lang === "en" ? "samples" : "mẫu"} ·{" "}
                    {lang === "en" ? "Deleted" : "Xóa lúc"}{" "}
                    {fmtDate(p.deleted_at)}
                  </small>
                </div>
                <div className="trash-row-actions">
                  <button
                    type="button"
                    className="proj-btn is-sm"
                    disabled={busy}
                    onClick={() => onRestoreProject(p)}
                  >
                    <RotateCcw size={13} />
                    <span>{lang === "en" ? "Restore" : "Khôi phục"}</span>
                  </button>
                  <button
                    type="button"
                    className="proj-btn is-danger is-sm"
                    disabled={busy}
                    onClick={() => onPurgeProject(p)}
                  >
                    <Trash2 size={13} />
                    <span>
                      {lang === "en" ? "Delete forever" : "Xóa vĩnh viễn"}
                    </span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {activeProject && !activeProject.is_legacy && (
        <div className="trash-section">
          <h2>
            <ImageIcon size={14} aria-hidden="true" />
            <span>
              {lang === "en"
                ? `Deleted Samples in "${activeProject.name}" (${trashedSamples.length})`
                : `Mẫu ảnh đã xóa trong "${activeProject.name}" (${trashedSamples.length})`}
            </span>
          </h2>
          {trashedSamples.length === 0 ? (
            <div className="trash-empty">
              {lang === "en"
                ? "No deleted samples in the current project."
                : "Không có mẫu ảnh nào trong thùng rác của dự án hiện tại."}
            </div>
          ) : (
            <div className="trash-list">
              {trashedSamples.map((s) => (
                <div key={s.id} className="trash-row">
                  <div className="trash-row-info">
                    <strong className="trash-mono">{s.id}</strong>
                    <small>
                      {lang === "en" ? "Deleted" : "Xóa lúc"}{" "}
                      {fmtDate(s.deleted_at)}
                    </small>
                  </div>
                  <div className="trash-row-actions">
                    <button
                      type="button"
                      className="proj-btn is-sm"
                      disabled={busy}
                      onClick={() => onRestoreSample(s.id)}
                    >
                      <RotateCcw size={13} />
                      <span>{lang === "en" ? "Restore" : "Khôi phục"}</span>
                    </button>
                    <button
                      type="button"
                      className="proj-btn is-danger is-sm"
                      disabled={busy}
                      onClick={() => onPurgeSample(s.id)}
                    >
                      <Trash2 size={13} />
                      <span>
                        {lang === "en" ? "Delete forever" : "Xóa vĩnh viễn"}
                      </span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
