import { useState, useEffect, useRef } from "react";
import { Play, Pause, ArrowLeftRight, Loader2 } from "lucide-react";
import { useLocale } from "../../shared/i18n";
import { type Box, base, clip, colors } from "./Viewer";

export type PairViewMode = "side" | "slider" | "flicker";

type Props = {
  mode: "slider" | "flicker";
  beforeUrl: string;
  afterUrl: string;
  size: number[];
  boxes: Box[];
  classes: string[];
  classColors?: Record<string, string>;
  show: boolean;
  hiddenClasses?: Set<string>;
  minConfidence?: number;
  cam?: typeof base;
  onView?: (v: typeof base) => void;
  imageFilter?: string;
  fillOpacity?: number;
};

export function PairCompareView({
  mode,
  beforeUrl,
  afterUrl,
  size,
  boxes,
  classes,
  classColors,
  show,
  hiddenClasses,
  minConfidence = 0,
  cam = base,
  onView,
  imageFilter,
  fillOpacity = 14,
}: Props) {
  const { t, lang } = useLocale();
  const [split, setSplit] = useState(50);
  const [activeSide, setActiveSide] = useState<"before" | "after">("after");
  const [autoFlicker, setAutoFlicker] = useState(false);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const dragging = useRef(false);

  const [w, h] = size;

  useEffect(() => {
    if (mode !== "flicker" || !autoFlicker) return;
    const id = window.setInterval(() => {
      setActiveSide((prev) => (prev === "before" ? "after" : "before"));
    }, 650);
    return () => window.clearInterval(id);
  }, [mode, autoFlicker]);

  useEffect(() => {
    if (mode !== "flicker") setAutoFlicker(false);
  }, [mode]);

  function updateSplitFromClientX(clientX: number) {
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (!rect.width) return;
    const pct = Math.min(
      100,
      Math.max(0, ((clientX - rect.left) / rect.width) * 100),
    );
    setSplit(Math.round(pct * 10) / 10);
  }

  const visibleBoxes = boxes.filter(
    (b) =>
      b.decision !== "rejected" &&
      (!hiddenClasses || !hiddenClasses.has(b.cls)) &&
      (b.confidence == null || b.confidence >= minConfidence),
  );

  const s = Math.max(w, h) / 600;
  const fillAlpha = clip(fillOpacity / 100, 0, 0.7);
  const zoomStyle: React.CSSProperties = {
    transform:
      cam.z > 1
        ? `scale(${cam.z}) translate(${(0.5 - cam.x) * 100}%, ${(0.5 - cam.y) * 100}%)`
        : undefined,
    transformOrigin: "center center",
  };
  const imgStyle: React.CSSProperties = {
    ...(imageFilter ? { filter: imageFilter } : {}),
  };

  function renderOverlay(side: "before" | "after") {
    if (!show) return null;
    const list = visibleBoxes.filter((b) => b.side === side);
    return (
      <svg
        className="pair-compare-svg"
        viewBox={`0 0 ${w} ${h}`}
        preserveAspectRatio="xMidYMid meet"
        aria-hidden="true"
      >
        {list.map((o) => {
          const color =
            classColors?.[o.cls] ||
            colors[classes.indexOf(o.cls) % colors.length] ||
            "#eceff4";
          const [a, b, c, d] = o.xy;
          if (o.shape === "polygon" && o.points && o.points.length >= 3) {
            return (
              <polygon
                key={o.id}
                points={o.points.map((pt) => `${pt[0]},${pt[1]}`).join(" ")}
                fill={color}
                fillOpacity={fillAlpha}
                stroke={color}
                strokeWidth={2 * s}
              />
            );
          }
          if (o.shape === "keypoint") {
            const kx = o.points?.[0]?.[0] ?? (a + c) / 2;
            const ky = o.points?.[0]?.[1] ?? (b + d) / 2;
            return (
              <circle
                key={o.id}
                cx={kx}
                cy={ky}
                r={7 * s}
                fill={color}
                fillOpacity={0.35}
                stroke={color}
                strokeWidth={2 * s}
              />
            );
          }
          const cx = (a + c) / 2;
          const cy = (b + d) / 2;
          return (
            <rect
              key={o.id}
              x={a}
              y={b}
              width={c - a}
              height={d - b}
              transform={
                o.shape === "obb"
                  ? `rotate(${o.angle || 0} ${cx} ${cy})`
                  : undefined
              }
              fill={color}
              fillOpacity={fillAlpha}
              stroke={color}
              strokeWidth={2 * s}
            />
          );
        })}
      </svg>
    );
  }

  return (
    <section
      className="viewer pair-compare"
      data-compare-mode={mode}
      aria-label={
        mode === "slider"
          ? lang === "en"
            ? "Before / After slider comparison"
            : "So sánh thanh trượt Trước / Sau"
          : lang === "en"
            ? "Before / After flicker comparison"
            : "So sánh chớp Trước / Sau"
      }
    >
      <div className="caption pair-compare-caption">
        <span className="side-indicator" aria-hidden="true" />
        <strong>
          {mode === "slider"
            ? lang === "en"
              ? "SLIDER COMPARE"
              : "THANH TRƯỢT TRƯỚC / SAU"
            : lang === "en"
              ? "FLICKER COMPARE"
              : "CHỚP ĐỐI CHIẾU"}
        </strong>
        <span className="caption-dim">
          {w} × {h}
        </span>

        {mode === "slider" ? (
          <div className="pair-compare-controls">
            <input
              type="range"
              aria-label={
                lang === "en" ? "Split position" : "Vị trí thanh trượt"
              }
              min={0}
              max={100}
              value={Math.round(split)}
              onChange={(e) => setSplit(Number(e.target.value))}
              className="pair-split-range"
            />
            <span className="caption-dim">{Math.round(split)}%</span>
          </div>
        ) : (
          <div className="pair-compare-controls">
            <button
              type="button"
              className={
                "pair-flicker-pill" +
                (activeSide === "before" ? " is-active" : "")
              }
              onClick={() => {
                setAutoFlicker(false);
                setActiveSide("before");
              }}
            >
              {t("sideBefore")}
            </button>
            <button
              type="button"
              className={
                "pair-flicker-pill" +
                (activeSide === "after" ? " is-active" : "")
              }
              onClick={() => {
                setAutoFlicker(false);
                setActiveSide("after");
              }}
            >
              {t("sideAfter")}
            </button>
            <button
              type="button"
              className={
                "pair-flicker-pill is-auto" + (autoFlicker ? " is-active" : "")
              }
              onClick={() => setAutoFlicker((v) => !v)}
            >
              {autoFlicker ? <Pause size={12} /> : <Play size={12} />}
              <span>
                {autoFlicker
                  ? lang === "en"
                    ? "Stop"
                    : "Dừng"
                  : lang === "en"
                    ? "Auto"
                    : "Tự chớp"}
              </span>
            </button>
          </div>
        )}
      </div>

      <div
        ref={stageRef}
        className="viewer-stage pair-compare-stage"
        onWheel={(e) => {
          if (!onView) return;
          const k = clip(cam.z * (e.deltaY > 0 ? 1 / 1.2 : 1.2), 1, 16);
          onView(k === 1 ? base : { x: cam.x, y: cam.y, z: k });
        }}
        onPointerDown={(e) => {
          if (mode === "slider") {
            dragging.current = true;
            updateSplitFromClientX(e.clientX);
            e.currentTarget.setPointerCapture(e.pointerId);
          } else {
            setAutoFlicker(false);
            setActiveSide((prev) => (prev === "before" ? "after" : "before"));
          }
        }}
        onPointerMove={(e) => {
          if (mode === "slider" && dragging.current) {
            updateSplitFromClientX(e.clientX);
          }
        }}
        onPointerUp={() => {
          dragging.current = false;
        }}
        onPointerCancel={() => {
          dragging.current = false;
        }}
      >
        {(!beforeUrl || !afterUrl) && (
          <div className="viewer-loading" role="status">
            <Loader2 size={16} className="rp-spin" aria-hidden="true" />
            <span>{t("loadingImage")}</span>
          </div>
        )}

        {mode === "slider" ? (
          <>
            <div className="pair-layer" style={zoomStyle}>
              {afterUrl && (
                <img
                  src={afterUrl}
                  alt={t("sideAfter")}
                  style={imgStyle}
                  draggable={false}
                />
              )}
              {renderOverlay("after")}
              <span className="pair-corner-tag is-after">{t("sideAfter")}</span>
            </div>

            <div
              className="pair-layer is-clipped"
              style={{
                ...zoomStyle,
                clipPath: `inset(0 ${100 - split}% 0 0)`,
              }}
            >
              {beforeUrl && (
                <img
                  src={beforeUrl}
                  alt={t("sideBefore")}
                  style={imgStyle}
                  draggable={false}
                />
              )}
              {renderOverlay("before")}
              <span className="pair-corner-tag is-before">
                {t("sideBefore")}
              </span>
            </div>

            <div
              className="pair-slider-line"
              style={{ left: `${split}%` }}
              aria-hidden="true"
            >
              <span className="pair-slider-handle">
                <ArrowLeftRight size={14} />
              </span>
            </div>
          </>
        ) : (
          <div className="pair-layer" style={zoomStyle}>
            {(activeSide === "before" ? beforeUrl : afterUrl) && (
              <img
                src={activeSide === "before" ? beforeUrl : afterUrl}
                alt={activeSide === "before" ? t("sideBefore") : t("sideAfter")}
                style={imgStyle}
                draggable={false}
              />
            )}
            {renderOverlay(activeSide)}
            <span
              className={
                "pair-corner-tag " +
                (activeSide === "before" ? "is-before" : "is-after")
              }
            >
              {activeSide === "before" ? t("sideBefore") : t("sideAfter")} ·{" "}
              {lang === "en" ? "Click to toggle" : "Bấm để chuyển"}
            </span>
          </div>
        )}
      </div>
    </section>
  );
}
