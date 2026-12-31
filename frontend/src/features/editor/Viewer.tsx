import React, { useState, useRef } from "react";

import { Minimize2, Maximize2, Loader2, Check, Trash2 } from "lucide-react";

import { useLocale } from "../../shared/i18n";

import { type BoxDiffKind } from "./reviewDiff";

export type Box = {
  id: string;
  side: string;
  cls: string;
  xy: number[];
  source: number | null;
  decision: string;
  new: string;
  valid: string;
  match: string;
  occ: string;
  notes: string;
  attrs?: Record<string, string | boolean>;
};

export const colors = ["#f0b429", "#2ec4b6", "#a78bfa", "#f46873", "#4ea8de"];

export const base = { x: 0.5, y: 0.5, z: 1 };

export const clip = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));

export function orderSides(sizes: Record<string, number[]>): string[] {
  const rank = (side: string) =>
    side === "before" ? 0 : side === "after" ? 1 : 2;
  return Object.keys(sizes).sort((a, b) => rank(a) - rank(b));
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
  showDiff?: boolean;
  diffById?: Record<string, { kind: BoxDiffKind; before?: Box }>;
  removedBoxes?: Box[];
  classes: string[];
  classColors?: Record<string, string>;
  disableDrawing?: boolean;
  grid: boolean;
  show: boolean;
  focus: boolean;
  expand: () => void;
  cam: typeof base;
  view: (v: typeof base) => void;
  mode: string;
  spacePan?: boolean;
  pick: (id: string) => void;
  onHover?: (id: string) => void;
  edit: (id: string, xy: number[]) => void;
  onQuickAccept?: (box: Box) => void;
  onQuickRemove?: (box: Box) => void;
  onQuickClass?: (box: Box, cls: string) => void;
  readonly: boolean;
};

export function Viewer(p: Props) {
  const { t } = useLocale();
  const [w, h] = p.size;
  const { x, y, z } = p.cam;
  const [pos, setPos] = useState("—");
  const [preview, set] = useState<number[] | null>(null);
  const drag = useRef<{
    id: string;
    kind: string;
    a: number;
    b: number;
    q: number[];
    client: number[];
    cam: typeof base;
  } | null>(null);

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
    if (e.button === 1 || p.mode === "pan" || p.spacePan || e.shiftKey)
      kind = "pan";
    else if (p.disableDrawing) {
      kind = "pan";
    } else if (a < 0 || a > w || b < 0 || b > h) return;
    else if (p.mode === "draw") {
      kind = "draw";
      id = "";
    } else if (!id) {
      p.pick("");
      return;
    }
    if (kind !== "pan") {
      p.pick(id);
      if (p.readonly) return;
    }
    drag.current = {
      a,
      b,
      id,
      kind,
      q: p.boxes.find((o) => o.id === id)?.xy || [a, b, a, b],
      client: [e.clientX, e.clientY],
      cam: p.cam,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function move(e: React.PointerEvent<SVGSVGElement>) {
    const [i, j] = point(e);
    const d = drag.current;
    setPos(clip(i, 0, w) + " × " + clip(j, 0, h));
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
    if (d.kind === "move") {
      const dx = clip(i - d.a, -l, w - r);
      const dy = clip(j - d.b, -tY, h - b);
      set([l + dx, tY + dy, r + dx, b + dy]);
    } else if (d.kind === "draw") {
      const cx = clip(i, 0, w);
      const cy = clip(j, 0, h);
      set([
        Math.min(d.a, cx),
        Math.min(d.b, cy),
        Math.max(d.a, cx),
        Math.max(d.b, cy),
      ]);
    } else {
      const [x1, y1, x2, y2] = [
        d.kind[0] === "l" ? clip(i, 0, w) : l,
        d.kind[1] === "t" ? clip(j, 0, h) : tY,
        d.kind[0] === "r" ? clip(i, 0, w) : r,
        d.kind[1] === "b" ? clip(j, 0, h) : b,
      ];
      set([
        Math.min(x1, x2),
        Math.min(y1, y2),
        Math.max(x1, x2),
        Math.max(y1, y2),
      ]);
    }
  }

  const s = Math.max(w, h) / 600 / z;
  const sideLabel =
    p.name === "before"
      ? t("sideBefore")
      : p.name === "after"
        ? t("sideAfter")
        : t("sideReal");

  const visibleBoxes = p.boxes.filter(
    (b) => !p.hiddenClasses || !p.hiddenClasses.has(b.cls),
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
    const pctX = clip(((cx - viewX) / viewW) * 100, 14, 86);
    const pctY = clip(((by1 - viewY) / viewH) * 100, 6, 86);
    const placeBelow = pctY < 14 && by2 < viewY + viewH * 0.85;
    quickBarStyle = {
      left: `${pctX}%`,
      top: placeBelow
        ? `${clip(((by2 - viewY) / viewH) * 100, 12, 92)}%`
        : `${pctY}%`,
      transform: placeBelow
        ? "translate(-50%, 8px)"
        : "translate(-50%, calc(-100% - 8px))",
    };
  }

  const effectiveMode = p.spacePan ? "pan" : p.mode;

  return (
    <section
      className="viewer"
      data-side={p.name}
      data-focused={p.focus ? "true" : undefined}
    >
      <div className="caption">
        <span className="side-indicator" aria-hidden="true" />
        <strong>{sideLabel}</strong>
        <span className="caption-dim">
          {w} × {h}
        </span>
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
          onPointerLeave={() => {
            if (!drag.current) setPos("—");
          }}
          onPointerCancel={() => {
            drag.current = null;
            set(null);
          }}
          onPointerUp={() => {
            const d = drag.current;
            if (
              d &&
              preview &&
              preview[2] > preview[0] &&
              preview[3] > preview[1]
            ) {
              p.edit(d.id, preview);
            }
            drag.current = null;
            set(null);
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
          {p.url && <image href={p.url} width={w} height={h} />}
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
              const [a, b, c, d] =
                preview && drag.current?.id === o.id ? preview : o.xy;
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
              const labelText = active
                ? `${diffPrefix}${numText} ${o.cls}`
                : `${diffPrefix}${numText}`;
              const tagW = active
                ? Math.max(36, labelText.length * 6.8 + 12)
                : Math.max(20, labelText.length * 7.2 + 9);
              const tagY = b - 18 * s >= 0 ? b - 18 * s : b + 2 * s;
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
                    fillOpacity={active ? 0.14 : 0.02}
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
                </g>
              );
            })}
          {preview && !drag.current?.id && (
            <g pointerEvents="none">
              <rect
                x={preview[0]}
                y={preview[1]}
                width={preview[2] - preview[0]}
                height={preview[3] - preview[1]}
                fill="rgba(236, 133, 88, 0.14)"
                stroke="rgba(0, 0, 0, 0.75)"
                strokeWidth={2.4 * s}
              />
              <rect
                x={preview[0]}
                y={preview[1]}
                width={preview[2] - preview[0]}
                height={preview[3] - preview[1]}
                fill="none"
                stroke="#ffffff"
                strokeWidth={1.2 * s}
                strokeDasharray={4 * s}
              />
            </g>
          )}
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
            {p.onQuickRemove && (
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
