import { useEffect, useState } from "react";
import {
  Eye,
  Trash2,
  Loader2,
  Tag,
  Image as ImageIcon,
  MessageSquare,
} from "lucide-react";
import { useLocale } from "../../shared/i18n";
import { colors } from "../editor/Viewer";
import { type GalleryCard, type ProjectSummary } from "./types";

function ThumbMedia({
  projectId,
  card,
  classColors,
}: {
  projectId: string;
  card: GalleryCard;
  classColors: Record<string, string>;
}) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    let live = true;
    let objUrl = "";
    fetch(
      `/api/image/${encodeURIComponent(card.id)}/${encodeURIComponent(card.thumb_side)}`,
      {
        headers: { "X-Project": projectId },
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
  }, [projectId, card.id, card.thumb_side]);

  const [w, h] = card.size.length === 2 ? card.size : [100, 100];
  const strokeW = Math.max(w, h) / 140;

  return (
    <div className="gal-thumb-box">
      {url ? (
        <img src={url} alt={card.id} />
      ) : (
        <div className="gal-thumb-empty" aria-hidden="true">
          <ImageIcon size={20} />
        </div>
      )}
      {url && card.overlays.length > 0 && (
        <svg
          className="gal-thumb-svg"
          viewBox={`0 0 ${w} ${h}`}
          preserveAspectRatio="xMidYMid meet"
          aria-hidden="true"
        >
          {card.overlays.map((ov, i) => {
            const col =
              classColors[ov.cls] || colors[i % colors.length] || "#f0b429";
            const [x1, y1, x2, y2] = ov.xy;
            if (ov.shape === "polygon" && ov.points && ov.points.length >= 3) {
              return (
                <polygon
                  key={i}
                  points={ov.points.map((p) => `${p[0]},${p[1]}`).join(" ")}
                  fill={col}
                  fillOpacity={0.22}
                  stroke={col}
                  strokeWidth={strokeW}
                />
              );
            }
            if (ov.shape === "keypoint") {
              const kx = ov.points?.[0]?.[0] ?? (x1 + x2) / 2;
              const ky = ov.points?.[0]?.[1] ?? (y1 + y2) / 2;
              return (
                <circle
                  key={i}
                  cx={kx}
                  cy={ky}
                  r={strokeW * 2.2}
                  fill={col}
                  stroke="#0d0f12"
                  strokeWidth={strokeW * 0.5}
                />
              );
            }
            const cx = (x1 + x2) / 2;
            const cy = (y1 + y2) / 2;
            return (
              <rect
                key={i}
                x={x1}
                y={y1}
                width={Math.max(1, x2 - x1)}
                height={Math.max(1, y2 - y1)}
                transform={
                  ov.shape === "obb"
                    ? `rotate(${ov.angle || 0} ${cx} ${cy})`
                    : undefined
                }
                fill={col}
                fillOpacity={0.14}
                stroke={col}
                strokeWidth={strokeW}
              />
            );
          })}
        </svg>
      )}
    </div>
  );
}

export function DatasetGallery({
  project,
  cards,
  loading,
  selected,
  classFilter,
  onClassFilterChange,
  onToggleSelect,
  onOpenSample,
  onDeleteSample,
}: {
  project: ProjectSummary;
  cards: GalleryCard[];
  loading: boolean;
  selected: Record<string, number>;
  classFilter: string;
  onClassFilterChange: (cls: string) => void;
  onToggleSelect: (card: GalleryCard) => void;
  onOpenSample: (card: GalleryCard) => void;
  onDeleteSample?: (card: GalleryCard) => void;
}) {
  const { lang } = useLocale();
  const [tagFilter, setTagFilter] = useState("");
  const allTags = Array.from(
    new Set(cards.flatMap((c) => c.tags || [])),
  ).sort();
  const classColors = Object.fromEntries(
    (project.schema?.classes || []).map((c, i) => [
      c.name,
      c.color || colors[i % colors.length],
    ]),
  );

  const stageLabel: Record<GalleryCard["stage"], string> = {
    done: lang === "en" ? "Done" : "Hoàn tất",
    review: lang === "en" ? "Review" : "Chờ duyệt",
    draft: lang === "en" ? "In progress" : "Đang làm",
    todo: lang === "en" ? "Assigned" : "Đã giao",
    unassigned: lang === "en" ? "Unassigned" : "Chưa giao",
  };

  const filtered = cards.filter((c) => {
    if (tagFilter && !(c.tags || []).includes(tagFilter)) return false;
    if (!classFilter) return true;
    if (classFilter === "__empty__") {
      return c.box_count === 0 && c.labels.length === 0;
    }
    return c.classes.includes(classFilter);
  });

  if (loading && !cards.length) {
    return (
      <div className="table-empty">
        <Loader2 size={16} className="rp-spin" />
        <p>
          {lang === "en" ? "Loading thumbnail gallery…" : "Đang tải lưới ảnh…"}
        </p>
      </div>
    );
  }

  return (
    <div className="gal-wrap">
      <div className="gal-filter-bar">
        <Tag size={13} aria-hidden="true" />
        <select
          aria-label={lang === "en" ? "Filter by class" : "Lọc theo lớp nhãn"}
          value={classFilter}
          onChange={(e) => onClassFilterChange(e.target.value)}
        >
          <option value="">
            {lang === "en" ? "All classes" : "Tất cả lớp nhãn"}
          </option>
          <option value="__empty__">
            {lang === "en" ? "Unlabeled / Empty (0)" : "Ảnh chưa có nhãn (0)"}
          </option>
          {(project.schema?.classes || []).map((c) => (
            <option key={c.name} value={c.name}>
              {c.name}
            </option>
          ))}
        </select>
        {allTags.length > 0 && (
          <select
            aria-label={lang === "en" ? "Filter by tag" : "Lọc theo thẻ mẫu"}
            value={tagFilter}
            onChange={(e) => setTagFilter(e.target.value)}
          >
            <option value="">
              {lang === "en" ? "All tags" : "Tất cả thẻ (Tags)"}
            </option>
            {allTags.map((tg) => (
              <option key={tg} value={tg}>
                #{tg}
              </option>
            ))}
          </select>
        )}
        <span className="gal-count">
          {filtered.length}/{cards.length}{" "}
          {lang === "en" ? "samples" : "mẫu ảnh"}
        </span>
      </div>

      {filtered.length === 0 ? (
        <div className="table-empty">
          <p>
            {lang === "en"
              ? "No samples match this filter."
              : "Không có mẫu ảnh nào khớp bộ lọc."}
          </p>
        </div>
      ) : (
        <div className="gal-grid">
          {filtered.map((card) => {
            const isSel = card.id in selected;
            return (
              <article
                key={card.id}
                className={"gal-card" + (isSel ? " is-selected" : "")}
              >
                <div
                  className="gal-card-top"
                  onClick={() => onOpenSample(card)}
                  role="button"
                  tabIndex={0}
                  aria-label={`Mở mẫu ${card.id} trong Editor`}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onOpenSample(card);
                    }
                  }}
                >
                  <ThumbMedia
                    projectId={project.id}
                    card={card}
                    classColors={classColors}
                  />
                  <span className={`gal-stage is-${card.stage}`}>
                    {stageLabel[card.stage]}
                  </span>
                  <span className="gal-count-pill">
                    {card.labels.length > 0
                      ? `${card.labels.length} nhãn`
                      : `${card.box_count} khung`}
                  </span>
                  {(card.open_comments ?? 0) > 0 && (
                    <span className="gal-comment-pill" title="Ghi chú đang mở">
                      <MessageSquare size={10} aria-hidden="true" />
                      {card.open_comments}
                    </span>
                  )}
                </div>
                {(card.tags?.length ?? 0) > 0 && (
                  <div className="gal-tags-row">
                    {card.tags!.slice(0, 3).map((tg) => (
                      <span key={tg} className="gal-tag-chip">
                        #{tg}
                      </span>
                    ))}
                  </div>
                )}
                <div className="gal-card-foot">
                  <label
                    className="gal-check"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <input
                      type="checkbox"
                      aria-label={`Chọn ${card.id}`}
                      checked={isSel}
                      disabled={card.started}
                      onChange={() => onToggleSelect(card)}
                    />
                    <span className="gal-id" title={card.id}>
                      {card.id}
                    </span>
                  </label>
                  <div className="gal-foot-actions">
                    <button
                      type="button"
                      className="gal-icon-btn"
                      aria-label={`Mở ${card.id}`}
                      title={
                        lang === "en" ? "Open in Editor" : "Mở xem / gán nhãn"
                      }
                      onClick={() => onOpenSample(card)}
                    >
                      <Eye size={13} />
                    </button>
                    {onDeleteSample && !project.is_legacy && (
                      <button
                        type="button"
                        className="gal-icon-btn is-danger"
                        aria-label={`Xóa mẫu ${card.id}`}
                        title={
                          lang === "en"
                            ? "Move sample to Trash"
                            : "Đưa mẫu vào thùng rác"
                        }
                        onClick={() => onDeleteSample(card)}
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
