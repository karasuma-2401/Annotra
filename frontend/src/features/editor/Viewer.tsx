import React, { useState, useRef, useEffect } from "react";

import {
  Minimize2,
  Maximize2,
  Loader2,
  Check,
  Trash2,
  Lock,
  Unlock,
} from "lucide-react";

import { useLocale } from "../../shared/i18n";

import { type SampleComment } from "../projects/types";

import { type BoxDiffKind } from "./reviewDiff";

export type ShapeType = "bbox" | "polygon" | "obb" | "keypoint";

export type Box = {
  id: string;
  side: string;
  cls: string;
  xy: number[];
  shape?: ShapeType;
  points?: [number, number][];
  angle?: number;
  confidence?: number | null;
  source: number | null;
  decision: string;
  new: string;
  valid: string;
  match: string;
  occ: string;
  notes: string;
  attrs?: Record<string, string | boolean>;
};

export type ShapeEditPayload = {
  xy: number[];
  shape: ShapeType;
  points?: [number, number][];
  angle?: number;
};

export const colors = ["#f0b429", "#2ec4b6", "#a78bfa", "#f46873", "#4ea8de"];

export const base = { x: 0.5, y: 0.5, z: 1 };

export const clip = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));

export function orderSides(sizes: Record<string, number[]>): string[] {
  const rank = (side: string) =>
    side === "before" ? 0 : side === "after" ? 1 : 2;
  return Object.keys(sizes).sort((a, b) => rank(a) - rank(b));
}

function boundsFromPoints(
  pts: [number, number][],
  w: number,
  h: number,
): number[] {
  const xs = pts.map((pt) => pt[0]);
  const ys = pts.map((pt) => pt[1]);
  const x1 = clip(Math.min(...xs), 0, w);
  const y1 = clip(Math.min(...ys), 0, h);
  const x2 = clip(Math.max(...xs), 0, w);
  const y2 = clip(Math.max(...ys), 0, h);
  return [
    x1,
    y1,
    Math.max(x2, Math.min(w, x1 + 1)),
    Math.max(y2, Math.min(h, y1 + 1)),
  ];
}

type Props = {
  name: string;
  url: string;
  size: number[];
  boxes: Box[];
  selected: string;
  hovered?: string;
  focusDim?: boolean;
  hiddenClasses?: Set<string>;
  minConfidence?: number;
  drawShape?: ShapeType;
  showDiff?: boolean;
  diffById?: Record<string, { kind: BoxDiffKind; before?: Box }>;
  removedBoxes?: Box[];
  classes: string[];
  classColors?: Record<string, string>;
  disableDrawing?: boolean;
  grid: boolean;
  crosshair?: boolean;
  imageFilter?: string;
  fillOpacity?: number;
  lockedIds?: Set<string>;
  onToggleLock?: (box: Box) => void;
  comments?: SampleComment[];
  pinMode?: boolean;
  activeCommentId?: string;
  onPlacePin?: (xNorm: number, yNorm: number) => void;
  onSelectComment?: (commentId: string) => void;
  samMode?: boolean;
  samPreview?: [number, number][] | null;
  onSamClick?: (xNorm: number, yNorm: number) => void;
  show: boolean;
  className?: string;
  style?: React.CSSProperties;
  focus: boolean;
  expand: () => void;
  cam: typeof base;
  view: (v: typeof base) => void;
  mode: string;
  spacePan?: boolean;
  pick: (id: string) => void;
  onHover?: (id: string) => void;
  edit: (id: string, xy: number[]) => void;
  onEditShape?: (id: string, payload: ShapeEditPayload) => void;
  onQuickAccept?: (box: Box) => void;
  onQuickRemove?: (box: Box) => void;
  onQuickClass?: (box: Box, cls: string) => void;
  readonly: boolean;
};

type DragState = {
  id: string;
  kind: string;
  shape: ShapeType;
  a: number;
  b: number;
  q: number[];
  pts: [number, number][];
  angle: number;
  vidx: number;
  client: number[];
  cam: typeof base;
};

type PreviewState = {
  xy: number[];
  shape: ShapeType;
  points?: [number, number][];
  angle?: number;
};

export function Viewer(p: Props) {
  const { t, lang } = useLocale();
  const [w, h] = p.size;
  const { x, y, z } = p.cam;
  const [pos, setPos] = useState("—");
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [polyDraft, setPolyDraft] = useState<[number, number][]>([]);
  const [cursorPt, setCursorPt] = useState<[number, number] | null>(null);
  const [shiftSnap, setShiftSnap] = useState(false);
  const drag = useRef<DragState | null>(null);

  const drawShape: ShapeType = p.drawShape || "bbox";
  const s = Math.max(w, h) / 600 / z;

  // Clear in-progress polygon draft when leaving draw mode or switching shape
  useEffect(() => {
    if (p.mode !== "draw" || drawShape !== "polygon" || p.readonly) {
      setPolyDraft([]);
    }
  }, [p.mode, drawShape, p.readonly]);

  // Keyboard shortcuts for in-progress polygon (Enter to close, Backspace to undo vertex, Esc to cancel)
  useEffect(() => {
    if (!polyDraft.length) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Enter" && polyDraft.length >= 3) {
        e.preventDefault();
        commitPolygon(polyDraft);
      } else if (e.key === "Backspace") {
        e.preventDefault();
        setPolyDraft((prev) => prev.slice(0, -1));
      } else if (e.key === "Escape") {
        e.preventDefault();
        setPolyDraft([]);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [polyDraft]);

  function commitShape(id: string, payload: ShapeEditPayload) {
    if (p.onEditShape) {
      p.onEditShape(id, payload);
    } else {
      p.edit(id, payload.xy);
    }
  }

  function commitPolygon(pts: [number, number][]) {
    if (pts.length < 3) return;
    const xy = boundsFromPoints(pts, w, h);
    if (xy[2] > xy[0] && xy[3] > xy[1]) {
      commitShape("", { xy, shape: "polygon", points: pts });
    }
    setPolyDraft([]);
  }

  function point(e: React.MouseEvent<SVGSVGElement>): [number, number] {
    const ctm = e.currentTarget.getScreenCTM();
    if (!ctm) return [0, 0];
    const v = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
    return [Math.round(v.x), Math.round(v.y)];
  }

  function start(e: React.PointerEvent<SVGSVGElement>) {
    if (drag.current || e.button === 2) return;
    const [a, b] = point(e);
    const el = e.target as SVGElement;
    let id = el.dataset.id || "";
    let kind = el.dataset.kind || "move";
    const vidx = el.dataset.vidx ? Number(el.dataset.vidx) : -1;

    // Pinned comment marker click
    if (el.dataset.pinid) {
      e.stopPropagation();
      p.onSelectComment?.(el.dataset.pinid);
      return;
    }

    // Comment Pin placement mode
    if (p.pinMode && e.button === 0 && !p.spacePan) {
      if (a >= 0 && a <= w && b >= 0 && b <= h && w > 0 && h > 0) {
        p.onPlacePin?.(clip(a / w, 0, 1), clip(b / h, 0, 1));
      }
      return;
    }

    // SAM Interactive click-to-polygon mode
    if (p.samMode && e.button === 0 && !p.spacePan && !p.readonly) {
      if (a >= 0 && a <= w && b >= 0 && b <= h && w > 0 && h > 0) {
        p.onSamClick?.(clip(a / w, 0, 1), clip(b / h, 0, 1));
      }
      return;
    }

    if (
      e.button === 1 ||
      p.mode === "pan" ||
      p.spacePan ||
      (e.shiftKey && kind !== "rotate")
    ) {
      kind = "pan";
    } else if (p.disableDrawing) {
      kind = "pan";
    } else if (a < 0 || a > w || b < 0 || b > h) {
      return;
    } else if (p.mode === "draw") {
      if (p.readonly) return;
      if (drawShape === "polygon") {
        // Close polygon if clicking close to the first vertex
        if (polyDraft.length >= 3) {
          const [fx, fy] = polyDraft[0];
          const dist = Math.hypot(a - fx, b - fy);
          if (dist <= 12 * s) {
            commitPolygon(polyDraft);
            return;
          }
        }
        setPolyDraft((prev) => [...prev, [clip(a, 0, w), clip(b, 0, h)]]);
        return;
      }
      if (drawShape === "keypoint") {
        const px = clip(a, 0, w);
        const py = clip(b, 0, h);
        const r = Math.max(4, Math.round(6 * s));
        const xy = [
          clip(px - r, 0, w),
          clip(py - r, 0, h),
          clip(px + r, 0, w),
          clip(py + r, 0, h),
        ];
        if (xy[2] <= xy[0]) xy[2] = Math.min(w, xy[0] + 2);
        if (xy[3] <= xy[1]) xy[3] = Math.min(h, xy[1] + 2);
        commitShape("", { xy, shape: "keypoint", points: [[px, py]] });
        return;
      }
      kind = "draw";
      id = "";
    } else if (!id) {
      p.pick("");
      return;
    }

    if (kind !== "pan") {
      p.pick(id);
      if (p.readonly) return;
      if (id && p.lockedIds?.has(id)) return;
    }

    const targetBox = p.boxes.find((o) => o.id === id);
    const shape: ShapeType =
      kind === "draw" ? drawShape : (targetBox?.shape as ShapeType) || "bbox";

    // Alt+Click on a polygon vertex deletes it (when > 3 vertices)
    if (
      kind === "vtx" &&
      e.altKey &&
      shape === "polygon" &&
      targetBox &&
      (targetBox.points?.length ?? 0) > 3 &&
      vidx >= 0
    ) {
      const nextPts = (targetBox.points || []).filter((_, idx) => idx !== vidx);
      commitShape(id, {
        xy: boundsFromPoints(nextPts, w, h),
        shape: "polygon",
        points: nextPts,
      });
      return;
    }

    // Click/drag on polygon edge midpoint inserts a new vertex immediately
    let initPts: [number, number][] = (targetBox?.points || []).map((pt) => [
      pt[0],
      pt[1],
    ]);
    let dragKind = kind;
    let dragVidx = vidx;
    if (kind === "ins" && shape === "polygon" && targetBox && vidx >= 0) {
      const insPt: [number, number] = [clip(a, 0, w), clip(b, 0, h)];
      initPts = [
        ...initPts.slice(0, vidx + 1),
        insPt,
        ...initPts.slice(vidx + 1),
      ];
      dragKind = "vtx";
      dragVidx = vidx + 1;
      setPreview({
        xy: boundsFromPoints(initPts, w, h),
        shape: "polygon",
        points: initPts,
      });
    }

    drag.current = {
      a,
      b,
      id,
      kind: dragKind,
      shape,
      q: targetBox?.xy || [a, b, a, b],
      pts: initPts,
      angle: targetBox?.angle || 0,
      vidx: dragVidx,
      client: [e.clientX, e.clientY],
      cam: p.cam,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function move(e: React.PointerEvent<SVGSVGElement>) {
    const [i, j] = point(e);
    const ci = clip(i, 0, w);
    const cj = clip(j, 0, h);
    setPos(ci + " × " + cj);
    if (polyDraft.length || p.crosshair) {
      setCursorPt([ci, cj]);
    }
    const d = drag.current;
    if (!d) return;

    if (d.kind === "pan") {
      const ctm = e.currentTarget.getScreenCTM();
      if (!ctm) return;
      const scale = ctm.a;
      p.view({
        x: clip(d.cam.x - (e.clientX - d.client[0]) / scale / w),
        y: clip(d.cam.y - (e.clientY - d.client[1]) / scale / h),
        z,
      });
      return;
    }

    const [l, tY, r, b] = d.q;
    if (d.kind === "rotate") {
      const cx = (l + r) / 2;
      const cy = (tY + b) / 2;
      let deg = (Math.atan2(j - cy, i - cx) * 180) / Math.PI + 90;
      if (deg > 180) deg -= 360;
      if (deg < -180) deg += 360;
      deg = e.shiftKey ? Math.round(deg / 15) * 15 : Math.round(deg);
      setShiftSnap(e.shiftKey);
      setPreview({ xy: d.q, shape: "obb", angle: deg });
      return;
    }

    if (d.kind === "vtx" && d.shape === "polygon" && d.vidx >= 0) {
      const nextPts = d.pts.map((pt, idx): [number, number] =>
        idx === d.vidx ? [ci, cj] : pt,
      );
      setPreview({
        xy: boundsFromPoints(nextPts, w, h),
        shape: "polygon",
        points: nextPts,
      });
      return;
    }

    if (d.kind === "move") {
      if (d.shape === "keypoint") {
        const half = Math.max(4, Math.round(6 * s));
        const xy = [
          clip(ci - half, 0, w),
          clip(cj - half, 0, h),
          clip(ci + half, 0, w),
          clip(cj + half, 0, h),
        ];
        if (xy[2] <= xy[0]) xy[2] = Math.min(w, xy[0] + 2);
        if (xy[3] <= xy[1]) xy[3] = Math.min(h, xy[1] + 2);
        setPreview({ xy, shape: "keypoint", points: [[ci, cj]] });
        return;
      }
      const dx = clip(i - d.a, -l, w - r);
      const dy = clip(j - d.b, -tY, h - b);
      if (d.shape === "polygon" && d.pts.length >= 3) {
        const nextPts = d.pts.map(([px, py]): [number, number] => [
          px + dx,
          py + dy,
        ]);
        setPreview({
          xy: [l + dx, tY + dy, r + dx, b + dy],
          shape: "polygon",
          points: nextPts,
        });
      } else {
        setPreview({
          xy: [l + dx, tY + dy, r + dx, b + dy],
          shape: d.shape,
          angle: d.angle,
        });
      }
      return;
    }

    if (d.kind === "draw") {
      setPreview({
        xy: [
          Math.min(d.a, ci),
          Math.min(d.b, cj),
          Math.max(d.a, ci),
          Math.max(d.b, cj),
        ],
        shape: d.shape === "obb" ? "obb" : "bbox",
        angle: 0,
      });
      return;
    }

    // Corner resize handles (lt, rt, lb, rb)
    const [x1, y1, x2, y2] = [
      d.kind[0] === "l" ? ci : l,
      d.kind[1] === "t" ? cj : tY,
      d.kind[0] === "r" ? ci : r,
      d.kind[1] === "b" ? cj : b,
    ];
    setPreview({
      xy: [
        Math.min(x1, x2),
        Math.min(y1, y2),
        Math.max(x1, x2),
        Math.max(y1, y2),
      ],
      shape: d.shape,
      angle: d.angle,
    });
  }

  const sideLabel =
    p.name === "before"
      ? t("sideBefore")
      : p.name === "after"
        ? t("sideAfter")
        : t("sideReal");

  const minConf = p.minConfidence ?? 0;
  const visibleBoxes = p.boxes.filter(
    (b) =>
      (!p.hiddenClasses || !p.hiddenClasses.has(b.cls)) &&
      (b.confidence == null || b.confidence >= minConf),
  );
  const focusTarget = p.hovered || p.selected;
  const dimInactive = !!(p.focusDim && focusTarget && visibleBoxes.length > 1);
  const selectedBox =
    !p.readonly && !drag.current
      ? visibleBoxes.find((b) => b.id === p.selected)
      : undefined;

  const viewX = (x - 0.5 / z) * w;
  const viewY = (y - 0.5 / z) * h;
  const viewW = w / z;
  const viewH = h / z;

  let quickBarStyle: React.CSSProperties | undefined;
  if (selectedBox) {
    const [bx1, by1, bx2, by2] = selectedBox.xy;
    const cx = (bx1 + bx2) / 2;
    const pctX = clip(((cx - viewX) / viewW) * 100, 12, 88);
    const pctY = clip(((by1 - viewY) / viewH) * 100, 6, 86);
    const placeBelow = pctY < 14 && by2 < viewY + viewH * 0.85;
    quickBarStyle = {
      left: `clamp(124px, ${pctX}%, calc(100% - 124px))`,
      top: placeBelow
        ? `${clip(((by2 - viewY) / viewH) * 100, 12, 92)}%`
        : `${pctY}%`,
      transform: placeBelow
        ? "translate(-50%, 8px)"
        : "translate(-50%, calc(-100% - 8px))",
    };
  }

  const effectiveMode = p.spacePan
    ? "pan"
    : p.pinMode || p.samMode
      ? "pin"
      : p.mode;
  const fillAlpha = clip((p.fillOpacity ?? 14) / 100, 0, 0.7);
  const sideComments = (p.comments || []).filter(
    (c) => c.side === p.name && c.x !== null && c.y !== null,
  );

  return (
    <section
      className={"viewer" + (p.className ? " " + p.className : "")}
      data-side={p.name}
      data-focused={p.focus ? "true" : undefined}
      style={p.style}
    >
      <div className="caption">
        <span className="side-indicator" aria-hidden="true" />
        <strong>{sideLabel}</strong>
        <span className="caption-dim">
          {w} × {h}
        </span>
        {polyDraft.length > 0 && (
          <span className="caption-poly-hint">
            {lang === "en"
              ? `Polygon: ${polyDraft.length} pts (click start / Enter to close)`
              : `Đa giác: ${polyDraft.length} điểm (bấm điểm đầu / Enter để đóng)`}
          </span>
        )}
        <span className="caption-pos">{pos}</span>
        <button
          type="button"
          className="caption-btn"
          title={t("expandSide")}
          aria-label={t("expandSide")}
          onClick={p.expand}
        >
          {p.focus ? <Minimize2 /> : <Maximize2 />}
        </button>
      </div>
      <div className="viewer-stage">
        <svg
          className={"photo " + effectiveMode}
          viewBox={[viewX, viewY, viewW, viewH].join(" ")}
          onPointerDown={start}
          onPointerMove={move}
          onDoubleClick={() => {
            if (
              p.mode === "draw" &&
              drawShape === "polygon" &&
              polyDraft.length >= 3
            ) {
              commitPolygon(polyDraft);
            }
          }}
          onPointerLeave={() => {
            if (!drag.current) setPos("—");
            setCursorPt(null);
          }}
          onPointerCancel={() => {
            drag.current = null;
            setPreview(null);
          }}
          onPointerUp={() => {
            const d = drag.current;
            if (
              d &&
              preview &&
              preview.xy[2] > preview.xy[0] &&
              preview.xy[3] > preview.xy[1]
            ) {
              commitShape(d.id, preview);
            }
            drag.current = null;
            setPreview(null);
          }}
          onWheel={(e) => {
            if (drag.current) return;
            const [a, b] = point(e);
            const k = clip(z * (e.deltaY > 0 ? 1 / 1.2 : 1.2), 1, 16);
            p.view(
              k === 1
                ? base
                : {
                    x: clip(x + (a / w - x) * (1 - z / k)),
                    y: clip(y + (b / h - y) * (1 - z / k)),
                    z: k,
                  },
            );
          }}
        >
          {p.url && (
            <image
              href={p.url}
              width={w}
              height={h}
              style={p.imageFilter ? { filter: p.imageFilter } : undefined}
            />
          )}
          {p.crosshair && cursorPt && (
            <g pointerEvents="none" className="viewer-crosshair">
              <line
                x1={cursorPt[0]}
                y1={0}
                x2={cursorPt[0]}
                y2={h}
                stroke="rgba(255, 255, 255, 0.85)"
                strokeWidth={1.1 * s}
                strokeDasharray={4 * s}
              />
              <line
                x1={0}
                y1={cursorPt[1]}
                x2={w}
                y2={cursorPt[1]}
                stroke="rgba(255, 255, 255, 0.85)"
                strokeWidth={1.1 * s}
                strokeDasharray={4 * s}
              />
              <line
                x1={cursorPt[0]}
                y1={0}
                x2={cursorPt[0]}
                y2={h}
                stroke="rgba(15, 23, 42, 0.55)"
                strokeWidth={1.1 * s}
                strokeDasharray={4 * s}
                strokeDashoffset={4 * s}
              />
              <line
                x1={0}
                y1={cursorPt[1]}
                x2={w}
                y2={cursorPt[1]}
                stroke="rgba(15, 23, 42, 0.55)"
                strokeWidth={1.1 * s}
                strokeDasharray={4 * s}
                strokeDashoffset={4 * s}
              />
            </g>
          )}
          {p.grid &&
            [1, 2].map((n) => (
              <path
                key={n}
                pointerEvents="none"
                stroke="rgba(255, 255, 255, 0.45)"
                strokeWidth={s}
                strokeDasharray={4 * s}
                d={
                  "M" + (n * w) / 3 + " 0v" + h + "M0 " + (n * h) / 3 + "h" + w
                }
              />
            ))}

          {p.show &&
            p.showDiff &&
            (p.removedBoxes ?? []).map((rb) => {
              const [ra, rby, rc, rd] = rb.xy;
              return (
                <g key={"rm-" + rb.id} pointerEvents="none" opacity={0.85}>
                  <rect
                    x={ra}
                    y={rby}
                    width={rc - ra}
                    height={rd - rby}
                    fill="rgba(239, 68, 68, 0.1)"
                    stroke="#ef4444"
                    strokeWidth={2 * s}
                    strokeDasharray={6 * s}
                  />
                  <g
                    transform={`translate(${ra},${Math.max(0, rby - 16 * s)}) scale(${s})`}
                  >
                    <rect width="34" height="15" rx="2" fill="#ef4444" />
                    <text
                      x="4"
                      y="11"
                      fontSize="9.5"
                      fontWeight="700"
                      fill="#ffffff"
                    >
                      − S1
                    </text>
                  </g>
                </g>
              );
            })}

          {p.show &&
            visibleBoxes.map((o, i) => {
              const active = o.id === p.selected;
              const isFocused = o.id === focusTarget;
              const dimmed = dimInactive && !isFocused;
              const diffInfo = p.showDiff ? p.diffById?.[o.id] : undefined;
              const isDraggingThis = preview && drag.current?.id === o.id;
              const [a, b, c, d] = isDraggingThis ? preview.xy : o.xy;
              const shape: ShapeType = (o.shape as ShapeType) || "bbox";
              const pts: [number, number][] =
                isDraggingThis && preview.points
                  ? preview.points
                  : o.points || [];
              const angle =
                isDraggingThis && preview.angle !== undefined
                  ? preview.angle
                  : o.angle || 0;
              const baseColor =
                o.valid === "ambiguous"
                  ? "#cfd5df"
                  : p.classColors?.[o.cls] ||
                    colors[p.classes.indexOf(o.cls) % colors.length] ||
                    "#eceff4";
              const color =
                diffInfo?.kind === "added"
                  ? "#22c55e"
                  : diffInfo?.kind === "modified"
                    ? "#f59e0b"
                    : baseColor;
              const numText = String(i + 1);
              const diffPrefix =
                diffInfo?.kind === "added"
                  ? "+ "
                  : diffInfo?.kind === "modified"
                    ? "~ "
                    : "";
              const confSuffix =
                o.confidence != null
                  ? ` ${Math.round(o.confidence * 100)}%`
                  : "";
              const labelText = active
                ? `${diffPrefix}${numText} ${o.cls}${confSuffix}`
                : `${diffPrefix}${numText}${confSuffix}`;
              const tagW = active
                ? Math.max(36, labelText.length * 6.8 + 12)
                : Math.max(20, labelText.length * 7.2 + 9);
              const tagY = b - 18 * s >= 0 ? b - 18 * s : b + 2 * s;

              // --- KEYPOINT SHAPE ---
              if (shape === "keypoint") {
                const kx = pts[0]?.[0] ?? (a + c) / 2;
                const ky = pts[0]?.[1] ?? (b + d) / 2;
                return (
                  <g
                    key={o.id}
                    opacity={dimmed ? 0.18 : 1}
                    onMouseEnter={() => p.onHover?.(o.id)}
                    onMouseLeave={() => p.onHover?.("")}
                  >
                    <circle
                      pointerEvents="none"
                      cx={kx}
                      cy={ky}
                      r={(active ? 9 : 7) * s}
                      fill="none"
                      stroke="rgba(0,0,0,0.8)"
                      strokeWidth={2.5 * s}
                    />
                    <circle
                      data-id={o.id}
                      data-kind="move"
                      cx={kx}
                      cy={ky}
                      r={(active ? 8 : 6) * s}
                      fill={color}
                      fillOpacity={0.35}
                      stroke={color}
                      strokeWidth={2 * s}
                      style={{ cursor: p.readonly ? "default" : "move" }}
                    />
                    <circle
                      pointerEvents="none"
                      cx={kx}
                      cy={ky}
                      r={2.2 * s}
                      fill="#ffffff"
                    />
                    <g
                      pointerEvents="none"
                      transform={`translate(${kx + 10 * s},${Math.max(0, ky - 8 * s)}) scale(${s})`}
                    >
                      <rect width={tagW} height="17" fill={color} rx="2" />
                      <text
                        x="4.5"
                        y="12.2"
                        fontSize="10.5"
                        fontWeight="700"
                        fill="#0d0f12"
                      >
                        {labelText}
                      </text>
                    </g>
                  </g>
                );
              }

              // --- POLYGON SHAPE ---
              if (shape === "polygon" && pts.length >= 3) {
                const polyStr = pts.map((pt) => `${pt[0]},${pt[1]}`).join(" ");
                return (
                  <g
                    key={o.id}
                    opacity={dimmed ? 0.18 : 1}
                    onMouseEnter={() => p.onHover?.(o.id)}
                    onMouseLeave={() => p.onHover?.("")}
                  >
                    <polygon
                      pointerEvents="none"
                      points={polyStr}
                      fill="none"
                      stroke="rgba(0,0,0,0.72)"
                      strokeWidth={(active ? 3.8 : 2.8) * s}
                    />
                    <polygon
                      data-id={o.id}
                      points={polyStr}
                      fill={color}
                      fillOpacity={
                        active ? Math.min(0.65, fillAlpha + 0.08) : fillAlpha
                      }
                      stroke={color}
                      strokeWidth={(active ? 2.2 : 1.6) * s}
                      strokeDasharray={
                        o.decision === "pending" ? 5 * s : undefined
                      }
                    />
                    <g
                      pointerEvents="none"
                      transform={`translate(${a},${tagY}) scale(${s})`}
                    >
                      <rect width={tagW} height="17" fill={color} rx="2" />
                      <text
                        x="4.5"
                        y="12.2"
                        fontSize="10.5"
                        fontWeight="700"
                        fill="#0d0f12"
                      >
                        {labelText}
                      </text>
                    </g>
                    {active &&
                      !p.readonly &&
                      !p.lockedIds?.has(o.id) &&
                      pts.map((pt, vIdx) => {
                        const nxt = pts[(vIdx + 1) % pts.length];
                        const mx = (pt[0] + nxt[0]) / 2;
                        const my = (pt[1] + nxt[1]) / 2;
                        return (
                          <circle
                            key={"ins-" + vIdx}
                            data-id={o.id}
                            data-kind="ins"
                            data-vidx={vIdx}
                            cx={mx}
                            cy={my}
                            r={3.4 * s}
                            fill={color}
                            fillOpacity={0.7}
                            stroke="#ffffff"
                            strokeWidth={1.1 * s}
                            style={{ cursor: "copy" }}
                          />
                        );
                      })}
                    {active &&
                      !p.readonly &&
                      !p.lockedIds?.has(o.id) &&
                      pts.map((pt, vIdx) => (
                        <circle
                          key={vIdx}
                          data-id={o.id}
                          data-kind="vtx"
                          data-vidx={vIdx}
                          cx={pt[0]}
                          cy={pt[1]}
                          r={4.5 * s}
                          fill="#ffffff"
                          stroke="#0d0f12"
                          strokeWidth={1.4 * s}
                          style={{ cursor: "grab" }}
                        />
                      ))}
                  </g>
                );
              }

              // --- BBOX & OBB SHAPES ---
              const cx = (a + c) / 2;
              const cy = (b + d) / 2;
              const isObb = shape === "obb";
              const rotTransform = isObb
                ? `rotate(${angle} ${cx} ${cy})`
                : undefined;

              return (
                <g
                  key={o.id}
                  opacity={dimmed ? 0.18 : 1}
                  onMouseEnter={() => p.onHover?.(o.id)}
                  onMouseLeave={() => p.onHover?.("")}
                >
                  {diffInfo?.kind === "modified" && diffInfo.before && (
                    <rect
                      pointerEvents="none"
                      x={diffInfo.before.xy[0]}
                      y={diffInfo.before.xy[1]}
                      width={diffInfo.before.xy[2] - diffInfo.before.xy[0]}
                      height={diffInfo.before.xy[3] - diffInfo.before.xy[1]}
                      fill="none"
                      stroke="#f59e0b"
                      strokeOpacity={0.55}
                      strokeWidth={1.6 * s}
                      strokeDasharray={4 * s}
                    />
                  )}
                  <g transform={rotTransform}>
                    <rect
                      pointerEvents="none"
                      x={a}
                      y={b}
                      width={c - a}
                      height={d - b}
                      fill="none"
                      stroke="rgba(0, 0, 0, 0.72)"
                      strokeWidth={(active ? 3.8 : 2.8) * s}
                    />
                    <rect
                      data-id={o.id}
                      x={a}
                      y={b}
                      width={c - a}
                      height={d - b}
                      fill={color}
                      fillOpacity={
                        active ? fillAlpha : Math.max(0.02, fillAlpha * 0.45)
                      }
                      stroke={color}
                      strokeWidth={(active ? 2.2 : 1.6) * s}
                      strokeDasharray={
                        o.decision === "pending" ? 5 * s : undefined
                      }
                    />
                    {active &&
                      !p.readonly &&
                      !p.lockedIds?.has(o.id) &&
                      ["lt", "rt", "lb", "rb"].map((k) => (
                        <rect
                          key={k}
                          data-id={o.id}
                          data-kind={k}
                          x={(k[0] === "l" ? a : c) - 4 * s}
                          y={(k[1] === "t" ? b : d) - 4 * s}
                          width={8 * s}
                          height={8 * s}
                          fill="#ffffff"
                          stroke="#0d0f12"
                          strokeWidth={1.3 * s}
                          style={{
                            cursor:
                              k === "lt" || k === "rb"
                                ? "nwse-resize"
                                : "nesw-resize",
                          }}
                        />
                      ))}
                    {isObb &&
                      active &&
                      !p.readonly &&
                      !p.lockedIds?.has(o.id) && (
                        <>
                          <line
                            pointerEvents="none"
                            x1={cx}
                            y1={b}
                            x2={cx}
                            y2={b - 20 * s}
                            stroke={color}
                            strokeWidth={1.6 * s}
                          />
                          <circle
                            data-id={o.id}
                            data-kind="rotate"
                            cx={cx}
                            cy={b - 22 * s}
                            r={5.5 * s}
                            fill={color}
                            stroke="#0d0f12"
                            strokeWidth={1.4 * s}
                            style={{ cursor: "grab" }}
                          />
                          {isDraggingThis &&
                            drag.current?.kind === "rotate" && (
                              <g
                                pointerEvents="none"
                                transform={`translate(${cx + 10 * s},${b - 32 * s}) scale(${s})`}
                              >
                                <rect
                                  width={shiftSnap ? 66 : 36}
                                  height="17"
                                  rx="3"
                                  fill="#0f172a"
                                />
                                <text
                                  x="5"
                                  y="12"
                                  fontSize="10"
                                  fontWeight="700"
                                  fill="#ffffff"
                                >
                                  {angle}°{shiftSnap ? " 15°" : ""}
                                </text>
                              </g>
                            )}
                        </>
                      )}
                  </g>
                  <g
                    pointerEvents="none"
                    transform={`translate(${a},${tagY}) scale(${s})`}
                  >
                    <rect width={tagW} height="17" fill={color} rx="2" />
                    <text
                      x="4.5"
                      y="12.2"
                      fontSize="10.5"
                      fontWeight="700"
                      fill="#0d0f12"
                    >
                      {labelText}
                    </text>
                  </g>
                </g>
              );
            })}

          {/* Live BBox / OBB drawing preview */}
          {preview && !drag.current?.id && (
            <g pointerEvents="none">
              <rect
                x={preview.xy[0]}
                y={preview.xy[1]}
                width={preview.xy[2] - preview.xy[0]}
                height={preview.xy[3] - preview.xy[1]}
                fill="rgba(236, 133, 88, 0.14)"
                stroke="rgba(0, 0, 0, 0.75)"
                strokeWidth={2.4 * s}
              />
              <rect
                x={preview.xy[0]}
                y={preview.xy[1]}
                width={preview.xy[2] - preview.xy[0]}
                height={preview.xy[3] - preview.xy[1]}
                fill="none"
                stroke="#ffffff"
                strokeWidth={1.2 * s}
                strokeDasharray={4 * s}
              />
            </g>
          )}

          {/* Live Polygon drawing preview */}
          {polyDraft.length > 0 && (
            <g pointerEvents="none">
              <polyline
                points={[...polyDraft, ...(cursorPt ? [cursorPt] : [])]
                  .map((pt) => `${pt[0]},${pt[1]}`)
                  .join(" ")}
                fill="rgba(236, 133, 88, 0.14)"
                stroke="#ffffff"
                strokeWidth={2 * s}
                strokeDasharray={4 * s}
              />
              {polyDraft.map((pt, idx) => (
                <circle
                  key={idx}
                  cx={pt[0]}
                  cy={pt[1]}
                  r={(idx === 0 && polyDraft.length >= 3 ? 6 : 4) * s}
                  fill={
                    idx === 0 && polyDraft.length >= 3 ? "#22c55e" : "#ffffff"
                  }
                  stroke="#0d0f12"
                  strokeWidth={1.5 * s}
                />
              ))}
            </g>
          )}

          {/* SAM Interactive + RDP Live Preview Polygon */}
          {p.samPreview && p.samPreview.length >= 3 && (
            <g pointerEvents="none">
              <polygon
                points={p.samPreview.map((pt) => `${pt[0]},${pt[1]}`).join(" ")}
                fill="rgba(6, 182, 212, 0.24)"
                stroke="#06b6d4"
                strokeWidth={2.4 * s}
                strokeDasharray={5 * s}
              />
              {p.samPreview.map((pt, idx) => (
                <circle
                  key={idx}
                  cx={pt[0]}
                  cy={pt[1]}
                  r={3.5 * s}
                  fill="#ffffff"
                  stroke="#0891b2"
                  strokeWidth={1.3 * s}
                />
              ))}
            </g>
          )}

          {/* Pinned Comment Markers */}
          {sideComments.map((cm, idx) => {
            const px = (cm.x ?? 0) * w;
            const py = (cm.y ?? 0) * h;
            const isSel = cm.id === p.activeCommentId;
            const fill = cm.resolved ? "#16a34a" : "#f59e0b";
            return (
              <g
                key={cm.id}
                transform={`translate(${px},${py}) scale(${s})`}
                style={{ cursor: "pointer" }}
              >
                <circle
                  data-pinid={cm.id}
                  cx="0"
                  cy="0"
                  r={isSel ? 12 : 10}
                  fill={fill}
                  stroke="#ffffff"
                  strokeWidth={isSel ? 2.5 : 1.8}
                />
                <text
                  data-pinid={cm.id}
                  x="0"
                  y="3.8"
                  textAnchor="middle"
                  fontSize="10"
                  fontWeight="700"
                  fill="#0d0f12"
                >
                  {idx + 1}
                </text>
              </g>
            );
          })}
        </svg>

        {selectedBox && quickBarStyle && (
          <div
            className="canvas-quick-bar"
            style={quickBarStyle}
            role="toolbar"
            aria-label={selectedBox.cls}
          >
            {p.onQuickClass && (
              <select
                aria-label={t("classField")}
                className="canvas-quick-select"
                value={selectedBox.cls}
                onChange={(e) => p.onQuickClass?.(selectedBox, e.target.value)}
              >
                {p.classes.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            )}
            {selectedBox.source !== null &&
              selectedBox.decision !== "accepted" &&
              p.onQuickAccept && (
                <button
                  type="button"
                  className="canvas-quick-btn is-accept"
                  title={`${t("quickAccept")} (A)`}
                  onClick={() => p.onQuickAccept?.(selectedBox)}
                >
                  <Check size={12} aria-hidden="true" />
                  <span>
                    {selectedBox.decision === "modified"
                      ? t("quickRestore")
                      : t("quickAccept")}
                  </span>
                </button>
              )}
            {p.onToggleLock && (
              <button
                type="button"
                className={
                  "canvas-quick-btn" +
                  (p.lockedIds?.has(selectedBox.id) ? " is-locked" : "")
                }
                title={
                  p.lockedIds?.has(selectedBox.id)
                    ? lang === "en"
                      ? "Unlock object"
                      : "Mở khóa đối tượng"
                    : lang === "en"
                      ? "Lock object"
                      : "Khóa đối tượng chống xê dịch"
                }
                onClick={() => p.onToggleLock?.(selectedBox)}
              >
                {p.lockedIds?.has(selectedBox.id) ? (
                  <Lock size={12} aria-hidden="true" />
                ) : (
                  <Unlock size={12} aria-hidden="true" />
                )}
              </button>
            )}
            {p.onQuickRemove && !p.lockedIds?.has(selectedBox.id) && (
              <button
                type="button"
                className="canvas-quick-btn is-danger"
                title={
                  (selectedBox.source === null
                    ? t("quickDelete")
                    : t("quickReject")) + " (Del)"
                }
                onClick={() => p.onQuickRemove?.(selectedBox)}
              >
                <Trash2 size={12} aria-hidden="true" />
              </button>
            )}
          </div>
        )}

        {!p.url && (
          <div className="viewer-loading" role="status" aria-live="polite">
            <Loader2 size={16} className="rp-spin" aria-hidden="true" />
            <span>{t("loadingImage")}</span>
          </div>
        )}
      </div>
    </section>
  );
}
