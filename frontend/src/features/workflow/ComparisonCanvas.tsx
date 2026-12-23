import {
  type ImageState,
  type DiffEntry,
  type VersionBox,
  type Camera,
  clip,
  BASE_CAM,
  getSideLabel,
  normRect,
  COLOR_REJECTED,
  COLOR_A,
  COLOR_B,
} from "./comparison";

import React, {
  useState,
  useRef,
  useCallback,
  useEffect,
  useMemo,
} from "react";

import {
  Minimize2,
  Maximize2,
  Loader2,
  AlertCircle,
  RefreshCw,
} from "lucide-react";

type SideStageProps = {
  side: string;
  size: [number, number];
  image: ImageState | undefined;
  entries: DiffEntry[];
  rejectedA: VersionBox[];
  rejectedB: VersionBox[];
  showA: boolean;
  showB: boolean;
  showRejected: boolean;
  onlyDiffs: boolean;
  selectedKey: string;
  hoveredKey: string;
  cam: Camera;
  focused: boolean;
  canExpand: boolean;
  onExpand: () => void;
  onCamChange: (next: Camera) => void;
  onSelect: (key: string) => void;
  onHover: (key: string) => void;
  onRetryImage: (side: string) => void;
};

export function SideStage({
  side,
  size,
  image,
  entries,
  rejectedA,
  rejectedB,
  showA,
  showB,
  showRejected,
  onlyDiffs,
  selectedKey,
  hoveredKey,
  cam,
  focused,
  canExpand,
  onExpand,
  onCamChange,
  onSelect,
  onHover,
  onRetryImage,
}: SideStageProps) {
  const [w, h] = size;
  const { x, y, z } = cam;
  const [pos, setPos] = useState("—");
  const [dragging, setDragging] = useState(false);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const camRef = useRef<Camera>(cam);
  const onCamChangeRef = useRef(onCamChange);
  const justDraggedRef = useRef(false);
  const dragRef = useRef<{
    pointerId: number;
    clientX: number;
    clientY: number;
    cam: Camera;
    moved: boolean;
  } | null>(null);

  camRef.current = cam;
  onCamChangeRef.current = onCamChange;

  const clientToImage = useCallback(
    (
      svg: SVGSVGElement,
      clientX: number,
      clientY: number,
    ): [number, number] => {
      const ctm = svg.getScreenCTM();
      if (!ctm) return [0, 0];
      const pt = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
      return [Math.round(pt.x), Math.round(pt.y)];
    },
    [],
  );

  // Non-passive wheel listener so zooming over the SVG never scrolls the dialog body
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e: WheelEvent) => {
      if (dragRef.current) return;
      e.preventDefault();
      const cur = camRef.current;
      const [px, py] = clientToImage(svg, e.clientX, e.clientY);
      const nextZ = clip(cur.z * (e.deltaY > 0 ? 1 / 1.22 : 1.22), 1, 16);
      if (nextZ <= 1.01) {
        onCamChangeRef.current(BASE_CAM);
      } else {
        onCamChangeRef.current({
          x: clip(cur.x + (px / w - cur.x) * (1 - cur.z / nextZ)),
          y: clip(cur.y + (py / h - cur.y) * (1 - cur.z / nextZ)),
          z: nextZ,
        });
      }
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, [clientToImage, w, h]);

  const visibleEntries = useMemo(
    () => (onlyDiffs ? entries.filter((e) => e.kind !== "unchanged") : entries),
    [entries, onlyDiffs],
  );

  const countA = useMemo(
    () => entries.reduce((acc, e) => acc + (e.a ? 1 : 0), 0),
    [entries],
  );
  const countB = useMemo(
    () => entries.reduce((acc, e) => acc + (e.b ? 1 : 0), 0),
    [entries],
  );

  const s = Math.max(w, h) / 560 / z;
  const activeKey = hoveredKey || selectedKey;

  const orderedEntries = useMemo(() => {
    if (!activeKey) return visibleEntries;
    const rest: DiffEntry[] = [];
    const top: DiffEntry[] = [];
    for (const item of visibleEntries) {
      if (item.key === activeKey) top.push(item);
      else rest.push(item);
    }
    return [...rest, ...top];
  }, [visibleEntries, activeKey]);

  function handlePointerDown(e: React.PointerEvent<SVGSVGElement>) {
    if (e.button === 2) return;
    if (z <= 1 && e.button !== 1) return;
    dragRef.current = {
      pointerId: e.pointerId,
      clientX: e.clientX,
      clientY: e.clientY,
      cam,
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function handlePointerMove(e: React.PointerEvent<SVGSVGElement>) {
    const svg = e.currentTarget;
    const [px, py] = clientToImage(svg, e.clientX, e.clientY);
    setPos(`${clip(px, 0, w)} × ${clip(py, 0, h)}`);

    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.clientX;
    const dy = e.clientY - d.clientY;
    if (!d.moved && Math.hypot(dx, dy) >= 3) {
      d.moved = true;
      setDragging(true);
    }
    if (!d.moved) return;
    const ctm = svg.getScreenCTM();
    if (!ctm || ctm.a === 0) return;
    const scale = ctm.a;
    onCamChange({
      x: clip(d.cam.x - dx / scale / w),
      y: clip(d.cam.y - dy / scale / h),
      z: d.cam.z,
    });
  }

  function handlePointerUp(e: React.PointerEvent<SVGSVGElement>) {
    const d = dragRef.current;
    dragRef.current = null;
    if (d?.moved) justDraggedRef.current = true;
    if (dragging) setDragging(false);
    if (d && e.currentTarget.hasPointerCapture(d.pointerId)) {
      e.currentTarget.releasePointerCapture(d.pointerId);
    }
  }

  function handleSvgClick(e: React.MouseEvent<SVGSVGElement>) {
    if (justDraggedRef.current) {
      justDraggedRef.current = false;
      return;
    }
    if (dragging) return;
    const target = e.target as SVGElement | null;
    const key = target?.dataset?.entryKey;
    if (key) {
      onSelect(key === selectedKey ? "" : key);
    } else if (selectedKey) {
      onSelect("");
    }
  }

  const viewBox = [(x - 0.5 / z) * w, (y - 0.5 / z) * h, w / z, h / z].join(
    " ",
  );

  return (
    <section
      className="cmp-viewer"
      data-side={side}
      data-focused={focused ? "true" : undefined}
    >
      <div className="cmp-caption">
        <span className="cmp-side-dot" aria-hidden="true" />
        <strong>{getSideLabel(side)}</strong>
        <span className="cmp-caption-dim mono">
          {w}×{h}
        </span>
        <span
          className="cmp-caption-counts mono"
          title="Số khung hoạt động theo phiên bản"
        >
          <span className="is-a">A:{countA}</span>
          <span className="cmp-sep">·</span>
          <span className="is-b">B:{countB}</span>
        </span>
        <span className="cmp-caption-pos mono">{pos}</span>
        {canExpand && (
          <button
            type="button"
            className="cmp-caption-btn"
            title={focused ? "Thu về xem song song" : "Phóng riêng ảnh này"}
            aria-label={
              focused ? "Thu về xem song song" : "Phóng riêng ảnh này"
            }
            onClick={onExpand}
          >
            {focused ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
          </button>
        )}
      </div>

      <div className="cmp-canvas-wrap">
        <svg
          ref={svgRef}
          className={
            "cmp-svg" +
            (z > 1 ? " is-pannable" : "") +
            (dragging ? " is-dragging" : "")
          }
          viewBox={viewBox}
          role="img"
          aria-label={`So sánh khung đối tượng ảnh ${getSideLabel(side)}`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={() => {
            dragRef.current = null;
            setDragging(false);
          }}
          onPointerLeave={() => {
            if (!dragRef.current) setPos("—");
          }}
          onClick={handleSvgClick}
        >
          {image?.status === "ready" ? (
            <image
              href={image.url}
              x={0}
              y={0}
              width={w}
              height={h}
              preserveAspectRatio="none"
            />
          ) : (
            <rect x={0} y={0} width={w} height={h} fill="#11141a" />
          )}

          {showRejected &&
            showA &&
            rejectedA
              .filter((b) => b.side === side)
              .map((box) => {
                const [x1, y1, x2, y2] = normRect(box.xy);
                return (
                  <g key={`rejA-${box.id}`} pointerEvents="none" opacity={0.52}>
                    <rect
                      x={x1}
                      y={y1}
                      width={Math.max(1, x2 - x1)}
                      height={Math.max(1, y2 - y1)}
                      fill="none"
                      stroke="rgba(0,0,0,0.75)"
                      strokeWidth={2.2 * s}
                    />
                    <rect
                      x={x1}
                      y={y1}
                      width={Math.max(1, x2 - x1)}
                      height={Math.max(1, y2 - y1)}
                      fill="none"
                      stroke={COLOR_REJECTED}
                      strokeWidth={1.2 * s}
                      strokeDasharray={`${3 * s} ${3 * s}`}
                    />
                  </g>
                );
              })}

          {showRejected &&
            showB &&
            rejectedB
              .filter((b) => b.side === side)
              .map((box) => {
                const [x1, y1, x2, y2] = normRect(box.xy);
                return (
                  <g key={`rejB-${box.id}`} pointerEvents="none" opacity={0.52}>
                    <rect
                      x={x1}
                      y={y1}
                      width={Math.max(1, x2 - x1)}
                      height={Math.max(1, y2 - y1)}
                      fill="none"
                      stroke="rgba(0,0,0,0.75)"
                      strokeWidth={2.2 * s}
                    />
                    <rect
                      x={x1}
                      y={y1}
                      width={Math.max(1, x2 - x1)}
                      height={Math.max(1, y2 - y1)}
                      fill="none"
                      stroke={COLOR_REJECTED}
                      strokeWidth={1.2 * s}
                      strokeDasharray={`${2 * s} ${2 * s}`}
                    />
                  </g>
                );
              })}

          {orderedEntries.map((entry) => {
            const isSelected = entry.key === selectedKey;
            const isHovered = entry.key === hoveredKey;
            const isHighlighted = isSelected || isHovered;
            const dimmed = !!activeKey && !isHighlighted;
            const opacity = dimmed ? 0.32 : 1;

            const rectA = entry.a ? normRect(entry.a.xy) : null;
            const rectB = entry.b ? normRect(entry.b.xy) : null;

            const showLabelA = entry.a && showA;
            const showLabelB = entry.b && showB;
            const labelTextA =
              entry.a &&
              (isHighlighted
                ? `A${entry.indexA ?? ""} ${entry.a.cls || "—"}`
                : `A${entry.indexA ?? ""}`);
            const labelTextB =
              entry.b &&
              (isHighlighted
                ? `B${entry.indexB ?? ""} ${entry.b.cls || "—"}`
                : `B${entry.indexB ?? ""}`);

            const tagWA = labelTextA
              ? Math.max(22, labelTextA.length * 6.4 + 9)
              : 0;
            const tagWB = labelTextB
              ? Math.max(22, labelTextB.length * 6.4 + 9)
              : 0;

            return (
              <g
                key={entry.key}
                opacity={opacity}
                onPointerEnter={() => onHover(entry.key)}
                onPointerLeave={() => onHover("")}
                style={{ cursor: "pointer" }}
              >
                {/* Layer A */}
                {rectA && showA && (
                  <>
                    <rect
                      pointerEvents="none"
                      x={rectA[0]}
                      y={rectA[1]}
                      width={Math.max(1, rectA[2] - rectA[0])}
                      height={Math.max(1, rectA[3] - rectA[1])}
                      fill="none"
                      stroke="rgba(7, 10, 16, 0.85)"
                      strokeWidth={(isHighlighted ? 4.4 : 3.2) * s}
                    />
                    <rect
                      data-entry-key={entry.key}
                      x={rectA[0]}
                      y={rectA[1]}
                      width={Math.max(1, rectA[2] - rectA[0])}
                      height={Math.max(1, rectA[3] - rectA[1])}
                      fill={COLOR_A}
                      fillOpacity={isHighlighted ? 0.14 : 0.03}
                      stroke={COLOR_A}
                      strokeWidth={(isHighlighted ? 2.5 : 1.7) * s}
                      strokeDasharray={
                        showB ? `${6 * s} ${3.5 * s}` : undefined
                      }
                    />
                    {showLabelA && labelTextA && (
                      <g
                        pointerEvents="none"
                        transform={`translate(${rectA[0]},${
                          rectA[1] - 17 * s >= 0
                            ? rectA[1] - 17 * s
                            : rectA[1] + 2 * s
                        }) scale(${s})`}
                      >
                        <rect
                          width={tagWA}
                          height="16"
                          rx="2"
                          fill={COLOR_A}
                          stroke="rgba(7, 10, 16, 0.72)"
                          strokeWidth="0.9"
                        />
                        <text
                          x="4.5"
                          y="11.5"
                          fontSize="10"
                          fontWeight="700"
                          fill="#08131d"
                        >
                          {labelTextA}
                        </text>
                      </g>
                    )}
                  </>
                )}

                {/* Layer B */}
                {rectB && showB && (
                  <>
                    <rect
                      pointerEvents="none"
                      x={rectB[0]}
                      y={rectB[1]}
                      width={Math.max(1, rectB[2] - rectB[0])}
                      height={Math.max(1, rectB[3] - rectB[1])}
                      fill="none"
                      stroke="rgba(7, 10, 16, 0.85)"
                      strokeWidth={(isHighlighted ? 4.4 : 3.2) * s}
                    />
                    <rect
                      data-entry-key={entry.key}
                      x={rectB[0]}
                      y={rectB[1]}
                      width={Math.max(1, rectB[2] - rectB[0])}
                      height={Math.max(1, rectB[3] - rectB[1])}
                      fill={COLOR_B}
                      fillOpacity={isHighlighted ? 0.14 : 0.03}
                      stroke={COLOR_B}
                      strokeWidth={(isHighlighted ? 2.5 : 1.8) * s}
                    />
                    {showLabelB && labelTextB && (
                      <g
                        pointerEvents="none"
                        transform={`translate(${
                          showA && rectA
                            ? Math.max(0, rectB[2] - tagWB * s)
                            : rectB[0]
                        },${
                          rectB[1] - 17 * s >= 0
                            ? rectB[1] - 17 * s
                            : rectB[1] + 2 * s
                        }) scale(${s})`}
                      >
                        <rect
                          width={tagWB}
                          height="16"
                          rx="2"
                          fill={COLOR_B}
                          stroke="rgba(7, 10, 16, 0.72)"
                          strokeWidth="0.9"
                        />
                        <text
                          x="4.5"
                          y="11.5"
                          fontSize="10"
                          fontWeight="700"
                          fill="#180b04"
                        >
                          {labelTextB}
                        </text>
                      </g>
                    )}
                  </>
                )}

                {/* Displacement vector when highlighted & coordinates shifted */}
                {isHighlighted &&
                  showA &&
                  showB &&
                  rectA &&
                  rectB &&
                  entry.coordChanged &&
                  (() => {
                    const cxA = (rectA[0] + rectA[2]) / 2;
                    const cyA = (rectA[1] + rectA[3]) / 2;
                    const cxB = (rectB[0] + rectB[2]) / 2;
                    const cyB = (rectB[1] + rectB[3]) / 2;
                    if (Math.hypot(cxB - cxA, cyB - cyA) < 1) return null;
                    return (
                      <g pointerEvents="none">
                        <line
                          x1={cxA}
                          y1={cyA}
                          x2={cxB}
                          y2={cyB}
                          stroke="rgba(7, 10, 16, 0.85)"
                          strokeWidth={3.2 * s}
                        />
                        <line
                          x1={cxA}
                          y1={cyA}
                          x2={cxB}
                          y2={cyB}
                          stroke="#ffffff"
                          strokeWidth={1.5 * s}
                          strokeDasharray={`${3 * s} ${2.5 * s}`}
                        />
                        <circle
                          cx={cxA}
                          cy={cyA}
                          r={3.2 * s}
                          fill={COLOR_A}
                          stroke="#070a10"
                          strokeWidth={1.1 * s}
                        />
                        <circle
                          cx={cxB}
                          cy={cyB}
                          r={3.2 * s}
                          fill={COLOR_B}
                          stroke="#070a10"
                          strokeWidth={1.1 * s}
                        />
                      </g>
                    );
                  })()}
              </g>
            );
          })}
        </svg>

        {(!image || image.status === "loading") && (
          <div className="cmp-img-overlay" role="status">
            <Loader2 size={16} className="rp-spin" aria-hidden="true" />
            <span>Đang tải ảnh gốc…</span>
          </div>
        )}

        {image?.status === "error" && (
          <div className="cmp-img-overlay is-error" role="alert">
            <AlertCircle size={16} aria-hidden="true" />
            <span>{image.error}</span>
            <button
              type="button"
              className="wf-inline-btn"
              onClick={() => onRetryImage(side)}
            >
              <RefreshCw size={12} aria-hidden="true" />
              <span>Thử tải lại ảnh</span>
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
