import React, { useState } from "react";
import {
  MapPin,
  Tag,
  CheckCircle2,
  RotateCcw,
  Trash2,
  Plus,
  Send,
  X,
} from "lucide-react";
import { useLocale } from "../../shared/i18n";
import { type SampleComment } from "../projects/types";

export const PRESET_TAGS = [
  "hard_case",
  "blurry",
  "golden_qa",
  "edge_case",
  "needs_rework",
  "qa_approved",
];

export function CommentsTagsPane({
  tags,
  comments,
  pinMode,
  pendingPin,
  activeCommentId,
  currentUser,
  isAdmin,
  busy,
  onTogglePinMode,
  onCancelPendingPin,
  onAddComment,
  onToggleResolve,
  onDeleteComment,
  onSelectComment,
  onUpdateTags,
}: {
  tags: string[];
  comments: SampleComment[];
  pinMode: boolean;
  pendingPin: { side: string; x: number; y: number } | null;
  activeCommentId: string;
  currentUser: string;
  isAdmin: boolean;
  busy: boolean;
  onTogglePinMode: () => void;
  onCancelPendingPin: () => void;
  onAddComment: (
    body: string,
    pin: { side: string; x: number; y: number } | null,
  ) => Promise<void>;
  onToggleResolve: (comment: SampleComment) => Promise<void>;
  onDeleteComment: (commentId: string) => Promise<void>;
  onSelectComment: (comment: SampleComment) => void;
  onUpdateTags: (nextTags: string[]) => Promise<void>;
}) {
  const { lang } = useLocale();
  const [newTag, setNewTag] = useState("");
  const [commentBody, setCommentBody] = useState("");
  const [submitting, setSubmitting] = useState(false);

  function toggleTag(tag: string) {
    const exists = tags.includes(tag);
    const next = exists ? tags.filter((t) => t !== tag) : [...tags, tag];
    void onUpdateTags(next);
  }

  function submitCustomTag(e: React.FormEvent) {
    e.preventDefault();
    const clean = newTag.trim();
    if (!clean) return;
    if (!tags.includes(clean)) {
      void onUpdateTags([...tags, clean]);
    }
    setNewTag("");
  }

  async function submitComment(e: React.FormEvent) {
    e.preventDefault();
    const body = commentBody.trim();
    if (!body || submitting) return;
    setSubmitting(true);
    try {
      await onAddComment(body, pendingPin);
      setCommentBody("");
    } finally {
      setSubmitting(false);
    }
  }

  const openCount = comments.filter((c) => !c.resolved).length;

  return (
    <div className="insp-tab-pane comments-pane">
      {/* Sample Tags */}
      <section className="ct-section" aria-label="Thẻ mẫu ảnh">
        <div className="ct-head">
          <h4>
            <Tag size={13} aria-hidden="true" />
            <span>{lang === "en" ? "Sample Tags" : "Thẻ mẫu (Tags)"}</span>
          </h4>
          <span className="ct-count">{tags.length}</span>
        </div>

        <div className="ct-tag-presets">
          {PRESET_TAGS.map((tag) => {
            const active = tags.includes(tag);
            return (
              <button
                key={tag}
                type="button"
                className={
                  "ct-tag-chip" +
                  (active ? " is-active" : "") +
                  (tag === "qa_approved"
                    ? " is-ok"
                    : tag === "needs_rework"
                      ? " is-warn"
                      : "")
                }
                disabled={busy}
                aria-pressed={active}
                onClick={() => toggleTag(tag)}
              >
                <span>{tag}</span>
              </button>
            );
          })}
          {tags
            .filter((t) => !PRESET_TAGS.includes(t))
            .map((tag) => (
              <button
                key={tag}
                type="button"
                className="ct-tag-chip is-active"
                disabled={busy}
                onClick={() => toggleTag(tag)}
                title={lang === "en" ? "Click to remove" : "Bấm để gỡ thẻ"}
              >
                <span>{tag}</span>
                <X size={10} aria-hidden="true" />
              </button>
            ))}
        </div>

        <form className="ct-tag-form" onSubmit={submitCustomTag}>
          <input
            type="text"
            aria-label={lang === "en" ? "Add custom tag" : "Thêm thẻ tùy chỉnh"}
            placeholder={
              lang === "en" ? "Custom tag…" : "Nhập thẻ mới (vd: night_rain)…"
            }
            maxLength={32}
            value={newTag}
            onChange={(e) => setNewTag(e.target.value)}
          />
          <button
            type="submit"
            className="proj-btn is-sm"
            aria-label={lang === "en" ? "Add tag" : "Thêm thẻ"}
            disabled={busy || !newTag.trim()}
          >
            <Plus size={12} />
          </button>
        </form>
      </section>

      {/* Pinned Comments */}
      <section className="ct-section" aria-label="Ghi chú ghim trên ảnh">
        <div className="ct-head">
          <h4>
            <MapPin size={13} aria-hidden="true" />
            <span>
              {lang === "en"
                ? `Pinned Comments (${openCount} open)`
                : `Ghi chú ghim (${openCount} mở)`}
            </span>
          </h4>
          <button
            type="button"
            className={"proj-btn is-sm" + (pinMode ? " is-primary" : "")}
            aria-pressed={pinMode}
            onClick={onTogglePinMode}
            title={
              lang === "en"
                ? "Click on image to drop a comment pin (M)"
                : "Bấm lên ảnh để ghim ghi chú tại tọa độ (M)"
            }
          >
            <MapPin size={12} aria-hidden="true" />
            <span>{pinMode ? "Đang ghim…" : "Ghim ảnh"}</span>
          </button>
        </div>

        <form
          className="ct-comment-form"
          onSubmit={(e) => void submitComment(e)}
        >
          {pendingPin && (
            <div className="ct-pending-pin">
              <MapPin size={12} aria-hidden="true" />
              <span>
                Ghim tại <code>{pendingPin.side}</code> (
                {Math.round(pendingPin.x * 100)}%,{" "}
                {Math.round(pendingPin.y * 100)}%)
              </span>
              <button
                type="button"
                aria-label="Bỏ tọa độ ghim"
                onClick={onCancelPendingPin}
              >
                <X size={11} />
              </button>
            </div>
          )}
          <textarea
            rows={2}
            aria-label={
              lang === "en" ? "Write a comment" : "Nhập nội dung ghi chú"
            }
            placeholder={
              pendingPin
                ? "Nhập ghi chú cho vị trí vừa ghim…"
                : "Viết bình luận cho mẫu này (hoặc bấm Ghim ảnh để chọn tọa độ)…"
            }
            value={commentBody}
            onChange={(e) => setCommentBody(e.target.value)}
          />
          <button
            type="submit"
            className="proj-btn is-sm is-primary"
            disabled={submitting || !commentBody.trim()}
          >
            <Send size={12} aria-hidden="true" />
            <span>{lang === "en" ? "Post comment" : "Gửi ghi chú"}</span>
          </button>
        </form>

        {comments.length === 0 ? (
          <p className="ct-empty">
            {lang === "en"
              ? "No comments yet. Press M or click Pin to place a marker on the image."
              : "Chưa có ghi chú nào. Bấm phím M hoặc nút Ghim ảnh để đánh dấu trực tiếp trên ảnh."}
          </p>
        ) : (
          <ul className="ct-comment-list">
            {comments.map((cm, idx) => {
              const isSel = cm.id === activeCommentId;
              const canDel = isAdmin || cm.author === currentUser;
              return (
                <li
                  key={cm.id}
                  className={
                    "ct-comment-item" +
                    (cm.resolved ? " is-resolved" : "") +
                    (isSel ? " is-active" : "")
                  }
                  onClick={() => onSelectComment(cm)}
                >
                  <div className="ct-comment-top">
                    <span
                      className={
                        "ct-pin-num" + (cm.resolved ? " is-resolved" : "")
                      }
                    >
                      {cm.x !== null ? `#${idx + 1}` : "•"}
                    </span>
                    <strong>{cm.author}</strong>
                    {cm.x !== null && (
                      <small className="ct-pin-coord">
                        {cm.side} ({Math.round(cm.x * 100)}%,
                        {Math.round((cm.y ?? 0) * 100)}%)
                      </small>
                    )}
                  </div>
                  <p className="ct-comment-body">{cm.body}</p>
                  <div className="ct-comment-actions">
                    <button
                      type="button"
                      className="ct-mini-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        void onToggleResolve(cm);
                      }}
                    >
                      {cm.resolved ? (
                        <>
                          <RotateCcw size={11} />
                          <span>Mở lại</span>
                        </>
                      ) : (
                        <>
                          <CheckCircle2 size={11} />
                          <span>Đã xử lý</span>
                        </>
                      )}
                    </button>
                    {canDel && (
                      <button
                        type="button"
                        className="ct-mini-btn is-danger"
                        aria-label="Xóa ghi chú"
                        onClick={(e) => {
                          e.stopPropagation();
                          void onDeleteComment(cm.id);
                        }}
                      >
                        <Trash2 size={11} />
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
