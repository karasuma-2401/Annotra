import { type Box, type ShapeType, clip } from "./Viewer";

const STORAGE_KEY = "annotra_box_clipboard_v1";

export type NormalizedBoxClip = {
  cls: string;
  shape: ShapeType;
  xy: [number, number, number, number];
  points?: [number, number][];
  angle?: number;
  attrs?: Record<string, string | boolean>;
};

type ClipboardPayload = {
  sourceSample: string;
  sourceSide: string;
  copiedAt: number;
  items: NormalizedBoxClip[];
};

export function copyBoxesToClipboard(
  sampleId: string,
  side: string,
  boxes: Box[],
  size: number[],
): number {
  const [w, h] = size;
  if (!w || !h || !boxes.length) return 0;
  const items: NormalizedBoxClip[] = boxes.map((b) => ({
    cls: b.cls,
    shape: (b.shape as ShapeType) || "bbox",
    xy: [
      clip(b.xy[0] / w, 0, 1),
      clip(b.xy[1] / h, 0, 1),
      clip(b.xy[2] / w, 0, 1),
      clip(b.xy[3] / h, 0, 1),
    ],
    points: b.points?.map(([px, py]): [number, number] => [
      clip(px / w, 0, 1),
      clip(py / h, 0, 1),
    ]),
    angle: b.angle ?? 0,
    attrs: b.attrs ? { ...b.attrs } : undefined,
  }));
  const payload: ClipboardPayload = {
    sourceSample: sampleId,
    sourceSide: side,
    copiedAt: Date.now(),
    items,
  };
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }
  return items.length;
}

export function pasteBoxesFromClipboard(
  targetSample: string,
  targetSide: string,
  targetSize: number[],
  validClasses: string[],
  fallbackClass: string,
): Box[] {
  const [w, h] = targetSize;
  if (!w || !h) return [];
  let payload: ClipboardPayload | null = null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    payload = JSON.parse(raw) as ClipboardPayload;
  } catch {
    return [];
  }
  if (!payload || !Array.isArray(payload.items) || !payload.items.length) {
    return [];
  }
  const sameCanvas =
    payload.sourceSample === targetSample && payload.sourceSide === targetSide;
  const nudge = sameCanvas
    ? Math.min(12, Math.max(4, Math.round(w * 0.012)))
    : 0;
  const validSet = new Set(validClasses);

  return payload.items.map((item) => {
    const x1 = clip(Math.round(item.xy[0] * w) + nudge, 0, Math.max(0, w - 2));
    const y1 = clip(Math.round(item.xy[1] * h) + nudge, 0, Math.max(0, h - 2));
    const x2 = clip(Math.round(item.xy[2] * w) + nudge, Math.min(w, x1 + 2), w);
    const y2 = clip(Math.round(item.xy[3] * h) + nudge, Math.min(h, y1 + 2), h);
    const pts = item.points?.map(([px, py]): [number, number] => [
      clip(Math.round(px * w) + nudge, 0, w),
      clip(Math.round(py * h) + nudge, 0, h),
    ]);
    const cls = validSet.has(item.cls) ? item.cls : fallbackClass;
    return {
      id: targetSide + "-" + crypto.randomUUID(),
      side: targetSide,
      cls,
      xy: [x1, y1, x2, y2],
      shape: item.shape || "bbox",
      points: pts,
      angle: item.angle ?? 0,
      source: null,
      decision: "manual",
      new: "",
      valid: "",
      occ: "",
      match: "",
      notes: "",
      attrs: item.attrs ? { ...item.attrs } : undefined,
    };
  });
}
