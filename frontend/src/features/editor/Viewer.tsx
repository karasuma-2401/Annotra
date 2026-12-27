import React, { useState, useRef } from "react";

import { Minimize2, Maximize2, Loader2 } from "lucide-react";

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
  classes: string[];
  grid: boolean;
  show: boolean;
  focus: boolean;
  expand: () => void;
  cam: typeof base;
  view: (v: typeof base) => void;
  mode: string;
  pick: (id: string) => void;
  edit: (id: string, xy: number[]) => void;
  readonly: boolean;
};

export function Viewer(p: Props) {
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
    if (e.button === 1 || p.mode === "pan" || e.shiftKey) kind = "pan";
    else if (a < 0 || a > w || b < 0 || b > h) return;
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
    const [l, t, r, b] = d.q;
    if (d.kind === "move") {
      const dx = clip(i - d.a, -l, w - r);
      const dy = clip(j - d.b, -t, h - b);
      set([l + dx, t + dy, r + dx, b + dy]);
      return;
    }
    const u = clip(i, 0, w);
    const v = clip(j, 0, h);
    if (d.kind === "draw") {
      set([Math.min(l, u), Math.min(t, v), Math.max(l, u), Math.max(t, v)]);
    } else {
      set([
        d.kind.includes("l") ? Math.min(r - 1, u) : l,
        d.kind.includes("t") ? Math.min(b - 1, v) : t,
        d.kind.includes("r") ? Math.max(l + 1, u) : r,
        d.kind.includes("b") ? Math.max(t + 1, v) : b,
      ]);
    }
  }

  const s = w / 520 / z;
  const sideLabel =
    p.name === "before" ? "TRƯỚC" : p.name === "after" ? "SAU" : "ẢNH THẬT";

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
          title="Phóng riêng"
          aria-label="Phóng riêng"
          onClick={p.expand}
        >
          {p.focus ? <Minimize2 /> : <Maximize2 />}
        </button>
      </div>
      <svg
        className={"photo " + p.mode}
        viewBox={[(x - 0.5 / z) * w, (y - 0.5 / z) * h, w / z, h / z].join(" ")}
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
              d={"M" + (n * w) / 3 + " 0v" + h + "M0 " + (n * h) / 3 + "h" + w}
            />
          ))}
        {p.show &&
          p.boxes.map((o, i) => {
            const active = o.id === p.selected;
            const [a, b, c, d] =
              preview && drag.current?.id === o.id ? preview : o.xy;
            const color =
              o.valid === "ambiguous"
                ? "#cfd5df"
                : colors[p.classes.indexOf(o.cls)] || "#eceff4";
            const numText = String(i + 1);
            const labelText = active ? `${numText} ${o.cls}` : numText;
            const tagW = active
              ? Math.max(36, labelText.length * 6.8 + 12)
              : Math.max(20, numText.length * 7.2 + 9);
            const tagY = b - 18 * s >= 0 ? b - 18 * s : b + 2 * s;
            return (
              <g key={o.id}>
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
                  strokeDasharray={o.decision === "pending" ? 5 * s : undefined}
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
      {!p.url && (
        <div className="viewer-loading" role="status" aria-live="polite">
          <Loader2 size={16} className="rp-spin" aria-hidden="true" />
          <span>Đang tải ảnh…</span>
        </div>
      )}
    </section>
  );
}
