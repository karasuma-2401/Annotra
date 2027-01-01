import React, { useEffect, useState } from "react";
import { BookOpen, X, Pencil, Check, Eye, Loader2 } from "lucide-react";
import { useLocale } from "../../shared/i18n";
import { request } from "../../shared/session";

function renderInline(text: string): React.ReactNode[] {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return <code key={idx}>{part.slice(1, -1)}</code>;
    }
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return <strong key={idx}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
      return <em key={idx}>{part.slice(1, -1)}</em>;
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

export function SafeMarkdown({ content }: { content: string }) {
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  const blocks: React.ReactNode[] = [];
  let listItems: string[] = [];
  let keyIdx = 0;

  function flushList() {
    if (!listItems.length) return;
    blocks.push(
      <ul key={"ul-" + keyIdx++}>
        {listItems.map((item, i) => (
          <li key={i}>{renderInline(item)}</li>
        ))}
      </ul>,
    );
    listItems = [];
  }

  for (const raw of lines) {
    const line = raw.trim();
    if (!line) {
      flushList();
      continue;
    }
    if (line.startsWith("- ") || line.startsWith("* ")) {
      listItems.push(line.slice(2));
      continue;
    }
    flushList();
    if (line.startsWith("### ")) {
      blocks.push(
        <h4 key={"h4-" + keyIdx++}>{renderInline(line.slice(4))}</h4>,
      );
    } else if (line.startsWith("## ")) {
      blocks.push(
        <h3 key={"h3-" + keyIdx++}>{renderInline(line.slice(3))}</h3>,
      );
    } else if (line.startsWith("# ")) {
      blocks.push(
        <h2 key={"h2-" + keyIdx++}>{renderInline(line.slice(2))}</h2>,
      );
    } else if (line.startsWith("> ")) {
      blocks.push(
        <blockquote key={"bq-" + keyIdx++}>
          {renderInline(line.slice(2))}
        </blockquote>,
      );
    } else {
      blocks.push(<p key={"p-" + keyIdx++}>{renderInline(line)}</p>);
    }
  }
  flushList();
  return <div className="md-body">{blocks}</div>;
}

export function GuidelinesDrawer({
  open,
  projectId,
  projectName,
  guidelines,
  canEdit,
  onClose,
  onSaved,
}: {
  open: boolean;
  projectId: string;
  projectName?: string;
  guidelines: string;
  canEdit: boolean;
  onClose: () => void;
  onSaved?: (next: string) => void;
}) {
  const { lang } = useLocale();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(guidelines);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    setDraft(guidelines);
    setErr("");
    if (!open) setEditing(false);
  }, [guidelines, open]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  async function saveGuidelines() {
    if (saving) return;
    setSaving(true);
    setErr("");
    try {
      const res: { guidelines: string } = await request(
        `projects/${encodeURIComponent(projectId)}/guidelines`,
        { guidelines: draft },
        { method: "PUT" },
      );
      onSaved?.(res.guidelines);
      setEditing(false);
    } catch (e) {
      setErr((e as Error).message || "Không lưu được hướng dẫn.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="guide-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside
        className="guide-drawer"
        role="dialog"
        aria-modal="true"
        aria-label={
          lang === "en" ? "Annotation guidelines" : "Hướng dẫn gán nhãn"
        }
      >
        <header className="guide-head">
          <div className="guide-title">
            <BookOpen size={16} aria-hidden="true" />
            <div>
              <h3>
                {lang === "en" ? "Annotation Guidelines" : "Hướng dẫn gán nhãn"}
              </h3>
              {projectName && <small>{projectName}</small>}
            </div>
          </div>
          <div className="guide-head-actions">
            {canEdit && (
              <button
                type="button"
                className={"proj-btn is-sm" + (editing ? " is-primary" : "")}
                onClick={() => setEditing((v) => !v)}
              >
                {editing ? <Eye size={13} /> : <Pencil size={13} />}
                <span>
                  {editing
                    ? lang === "en"
                      ? "Preview"
                      : "Xem trước"
                    : lang === "en"
                      ? "Edit"
                      : "Chỉnh sửa"}
                </span>
              </button>
            )}
            <button
              type="button"
              className="proj-icon-btn"
              aria-label={lang === "en" ? "Close guidelines" : "Đóng hướng dẫn"}
              onClick={onClose}
            >
              <X size={15} />
            </button>
          </div>
        </header>

        <div className="guide-content">
          {editing ? (
            <div className="guide-editor">
              <label className="guide-editor-label">
                <span>
                  {lang === "en"
                    ? "Markdown guidelines (supports # headings, **bold**, `code`, - lists, > quotes):"
                    : "Nội dung Markdown (hỗ trợ # tiêu đề, **đậm**, `code`, - danh sách, > trích dẫn):"}
                </span>
                <textarea
                  rows={16}
                  value={draft}
                  placeholder={
                    lang === "en"
                      ? "# Labeling Rules\n- Draw tight boxes around every visible target.\n- Use `hard_case` tag for occluded objects."
                      : "# Quy tắc gán nhãn\n- Kẻ khung ôm sát biên vật thể nhìn thấy.\n- Gắn thẻ `hard_case` khi vật thể bị che khuất nặng."
                  }
                  onChange={(e) => setDraft(e.target.value)}
                />
              </label>
              {err && (
                <div className="guide-err" role="alert">
                  {err}
                </div>
              )}
              <div className="guide-editor-foot">
                <button
                  type="button"
                  className="proj-btn is-sm"
                  disabled={saving}
                  onClick={() => {
                    setDraft(guidelines);
                    setEditing(false);
                  }}
                >
                  {lang === "en" ? "Cancel" : "Hủy"}
                </button>
                <button
                  type="button"
                  className="proj-btn is-sm is-primary"
                  disabled={saving}
                  onClick={() => void saveGuidelines()}
                >
                  {saving ? (
                    <Loader2 size={13} className="rp-spin" />
                  ) : (
                    <Check size={13} />
                  )}
                  <span>
                    {lang === "en" ? "Save guidelines" : "Lưu hướng dẫn"}
                  </span>
                </button>
              </div>
            </div>
          ) : draft.trim() ? (
            <SafeMarkdown content={draft} />
          ) : (
            <div className="guide-empty">
              <BookOpen size={24} aria-hidden="true" />
              <p>
                {lang === "en"
                  ? "No annotation guidelines written for this project yet."
                  : "Dự án chưa có tài liệu hướng dẫn gán nhãn."}
              </p>
              {canEdit && (
                <button
                  type="button"
                  className="proj-btn is-sm is-primary"
                  onClick={() => setEditing(true)}
                >
                  <Pencil size={13} />
                  <span>
                    {lang === "en" ? "Write guidelines" : "Viết hướng dẫn ngay"}
                  </span>
                </button>
              )}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
