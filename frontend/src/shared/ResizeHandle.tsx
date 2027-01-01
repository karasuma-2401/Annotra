import React, { useCallback, useEffect, useRef, useState } from "react";
import { useLocale } from "./i18n";

const STORAGE_KEY = "annotra_layout_sizes_v1";

export type LayoutSizes = {
  rail: number;
  people: number;
  queue: number;
  inspector: number;
  pairSplit: number; // percentage 25..75
};

export const DEFAULT_LAYOUT_SIZES: LayoutSizes = {
  rail: 162,
  people: 308,
  queue: 228,
  inspector: 284,
  pairSplit: 50,
};

const BOUNDS: Record<keyof LayoutSizes, [number, number]> = {
  rail: [128, 250],
  people: [220, 480],
  queue: [176, 420],
  inspector: [248, 540],
  pairSplit: [25, 75],
};

function clampSize(key: keyof LayoutSizes, val: number): number {
  const [min, max] = BOUNDS[key];
  return Math.round(Math.min(max, Math.max(min, val)));
}

function readStoredSizes(): LayoutSizes {
  if (typeof window === "undefined") return { ...DEFAULT_LAYOUT_SIZES };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_LAYOUT_SIZES };
    const parsed = JSON.parse(raw) as Partial<LayoutSizes>;
    return {
      rail:
        typeof parsed.rail === "number"
          ? clampSize("rail", parsed.rail)
          : DEFAULT_LAYOUT_SIZES.rail,
      people:
        typeof parsed.people === "number"
          ? clampSize("people", parsed.people)
          : DEFAULT_LAYOUT_SIZES.people,
      queue:
        typeof parsed.queue === "number"
          ? clampSize("queue", parsed.queue)
          : DEFAULT_LAYOUT_SIZES.queue,
      inspector:
        typeof parsed.inspector === "number"
          ? clampSize("inspector", parsed.inspector)
          : DEFAULT_LAYOUT_SIZES.inspector,
      pairSplit:
        typeof parsed.pairSplit === "number"
          ? clampSize("pairSplit", parsed.pairSplit)
          : DEFAULT_LAYOUT_SIZES.pairSplit,
    };
  } catch {
    return { ...DEFAULT_LAYOUT_SIZES };
  }
}

function writeStoredSizes(next: LayoutSizes) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

export function useLayoutSizes() {
  const [sizes, setSizes] = useState<LayoutSizes>(readStoredSizes);

  const setPanel = useCallback((key: keyof LayoutSizes, value: number) => {
    setSizes((prev) => {
      const clamped = clampSize(key, value);
      if (prev[key] === clamped) return prev;
      const next = { ...prev, [key]: clamped };
      writeStoredSizes(next);
      return next;
    });
  }, []);

  const resetPanel = useCallback((key: keyof LayoutSizes) => {
    setSizes((prev) => {
      const next = { ...prev, [key]: DEFAULT_LAYOUT_SIZES[key] };
      writeStoredSizes(next);
      return next;
    });
  }, []);

  const resetAll = useCallback(() => {
    const next = { ...DEFAULT_LAYOUT_SIZES };
    setSizes(next);
    writeStoredSizes(next);
  }, []);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEY) setSizes(readStoredSizes());
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  return { sizes, setPanel, resetPanel, resetAll };
}

export function ResizeHandle({
  ariaLabel,
  value,
  min,
  max,
  invert = false,
  mode = "px",
  containerRef,
  onChange,
  onReset,
  className = "",
}: {
  ariaLabel: string;
  value: number;
  min: number;
  max: number;
  invert?: boolean;
  mode?: "px" | "percent";
  containerRef?: React.RefObject<HTMLElement | null>;
  onChange: (next: number) => void;
  onReset: () => void;
  className?: string;
}) {
  const { lang } = useLocale();
  const [dragging, setDragging] = useState(false);
  const startRef = useRef<{
    x: number;
    initVal: number;
    totalW: number;
  } | null>(null);

  const tip =
    lang === "en"
      ? "Drag to resize · Double-click to reset"
      : "Kéo để tùy chỉnh độ rộng · Nháy đúp để đặt lại mặc định";

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={ariaLabel}
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      title={tip}
      className={
        "pro-resize-handle" +
        (dragging ? " is-dragging" : "") +
        (className ? " " + className : "")
      }
      onDoubleClick={(e) => {
        e.preventDefault();
        onReset();
      }}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 24 : 10;
        const delta = invert ? -step : step;
        if (e.key === "ArrowRight") {
          e.preventDefault();
          onChange(Math.min(max, Math.max(min, value + delta)));
        } else if (e.key === "ArrowLeft") {
          e.preventDefault();
          onChange(Math.min(max, Math.max(min, value - delta)));
        } else if (e.key === "Home") {
          e.preventDefault();
          onReset();
        }
      }}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        const totalW =
          mode === "percent"
            ? containerRef?.current?.getBoundingClientRect().width || 1000
            : 1;
        startRef.current = { x: e.clientX, initVal: value, totalW };
        setDragging(true);
        document.body.style.cursor = "col-resize";
        document.body.style.userSelect = "none";
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const st = startRef.current;
        if (!st) return;
        const dx = (e.clientX - st.x) * (invert ? -1 : 1);
        const delta =
          mode === "percent" ? (dx / Math.max(1, st.totalW)) * 100 : dx;
        onChange(Math.min(max, Math.max(min, Math.round(st.initVal + delta))));
      }}
      onPointerUp={(e) => {
        if (!startRef.current) return;
        startRef.current = null;
        setDragging(false);
        document.body.style.cursor = "";
        document.body.style.userSelect = "";
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      }}
      onPointerCancel={() => {
        startRef.current = null;
        setDragging(false);
        document.body.style.cursor = "";
        document.body.style.userSelect = "";
      }}
    >
      <span className="pro-resize-grip" aria-hidden="true" />
    </div>
  );
}
