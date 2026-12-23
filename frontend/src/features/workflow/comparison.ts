import { type WorkflowEvent } from "./actions";

export type ComparableRevision = {
  key: string;
  actor: string;
  rev: number;
  action: "draft" | "submit";
  at: number;
  step: number;
  reason: string;
};

export type VersionBox = {
  id: string;
  side: string;
  cls: string;
  xy: [number, number, number, number];
  decision: string;
};

export type VersionSnapshot = {
  sizes: Record<string, [number, number]>;
  boxes: VersionBox[];
};

export type SlotState = {
  status: "idle" | "loading" | "ready" | "error";
  data: VersionSnapshot | null;
  error: string;
};

export type ImageState =
  | { status: "loading" }
  | { status: "ready"; url: string }
  | { status: "error"; error: string };

export type Camera = { x: number; y: number; z: number };

type DiffKind = "added" | "removed" | "changed" | "unchanged";

export type DiffFilter = "all" | DiffKind;

export type DiffEntry = {
  key: string;
  side: string;
  kind: DiffKind;
  matchBy: "id" | "iou" | "none";
  a: VersionBox | null;
  b: VersionBox | null;
  indexA: number | null;
  indexB: number | null;
  classChanged: boolean;
  coordChanged: boolean;
  iou: number | null;
  dx1: number;
  dy1: number;
  dx2: number;
  dy2: number;
  dw: number;
  dh: number;
  dcx: number;
  dcy: number;
  note: string;
};

export const BASE_CAM: Camera = { x: 0.5, y: 0.5, z: 1 };

export const COLOR_A = "#38bdf8";

export const COLOR_B = "#fb923c";

export const COLOR_REJECTED = "#94a3b8";

export const DECISION_LABELS: Record<string, string> = {
  accepted: "Giữ",
  manual: "Vẽ",
  modified: "Sửa",
  pending: "Chờ",
  rejected: "Loại",
};

export function clip(value: number, min = 0, max = 1): number {
  return Math.min(max, Math.max(min, value));
}

export function orderSides(sides: Iterable<string>): string[] {
  const rank = (side: string) =>
    side === "before" ? 0 : side === "after" ? 1 : side === "real" ? 2 : 3;
  return Array.from(new Set(sides)).sort((a, b) => {
    const diff = rank(a) - rank(b);
    return diff !== 0 ? diff : a.localeCompare(b);
  });
}

export function getSideLabel(side: string): string {
  if (side === "before") return "TRƯỚC";
  if (side === "after") return "SAU";
  if (side === "real") return "ẢNH THẬT";
  return side.toUpperCase();
}

export function getSideShort(side: string): string {
  if (side === "before") return "Trước";
  if (side === "after") return "Sau";
  if (side === "real") return "Thật";
  return side;
}

function formatShortTime(at: number): string {
  if (!Number.isFinite(at) || at <= 0) return "";
  const date = new Date(at * 1000);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

export function formatRevisionOption(rev: ComparableRevision): string {
  const parts = [
    `v${rev.rev}`,
    rev.actor,
    rev.action === "submit" ? "Nộp bài" : "Nháp",
  ];
  if (rev.step > 0) parts.push(`B${rev.step}`);
  const time = formatShortTime(rev.at);
  if (time) parts.push(time);
  return parts.join(" · ");
}

export function formatRevisionShort(rev: ComparableRevision | null): string {
  if (!rev) return "Chưa chọn";
  return `v${rev.rev} · ${rev.actor}`;
}

export function formatNum(value: number): string {
  if (!Number.isFinite(value)) return "0";
  return Math.abs(value - Math.round(value)) < 0.05
    ? String(Math.round(value))
    : value.toFixed(1);
}

export function formatDelta(value: number): string {
  const rounded =
    Math.abs(value - Math.round(value)) < 0.05
      ? Math.round(value)
      : Number(value.toFixed(1));
  if (rounded === 0) return "0";
  return rounded > 0 ? `+${rounded}` : `−${Math.abs(rounded)}`;
}

export function normRect(
  xy: [number, number, number, number],
): [number, number, number, number] {
  const x1 = Math.min(xy[0], xy[2]);
  const y1 = Math.min(xy[1], xy[3]);
  const x2 = Math.max(xy[0], xy[2]);
  const y2 = Math.max(xy[1], xy[3]);
  return [x1, y1, x2, y2];
}

function computeIoU(
  aXy: [number, number, number, number],
  bXy: [number, number, number, number],
): number {
  const [ax1, ay1, ax2, ay2] = normRect(aXy);
  const [bx1, by1, bx2, by2] = normRect(bXy);
  const ix1 = Math.max(ax1, bx1);
  const iy1 = Math.max(ay1, by1);
  const ix2 = Math.min(ax2, bx2);
  const iy2 = Math.min(ay2, by2);
  const iw = Math.max(0, ix2 - ix1);
  const ih = Math.max(0, iy2 - iy1);
  const inter = iw * ih;
  if (inter <= 0) return 0;
  const areaA = Math.max(0, ax2 - ax1) * Math.max(0, ay2 - ay1);
  const areaB = Math.max(0, bx2 - bx1) * Math.max(0, by2 - by1);
  const union = areaA + areaB - inter;
  return union > 0 ? inter / union : 0;
}

export function parseSnapshot(raw: unknown): VersionSnapshot {
  const obj =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const sizes: Record<string, [number, number]> = {};
  if (obj.sizes && typeof obj.sizes === "object" && !Array.isArray(obj.sizes)) {
    for (const [side, dim] of Object.entries(
      obj.sizes as Record<string, unknown>,
    )) {
      if (
        Array.isArray(dim) &&
        dim.length >= 2 &&
        typeof dim[0] === "number" &&
        typeof dim[1] === "number" &&
        Number.isFinite(dim[0]) &&
        Number.isFinite(dim[1]) &&
        dim[0] > 0 &&
        dim[1] > 0
      ) {
        sizes[side] = [dim[0], dim[1]];
      }
    }
  }

  const boxes: VersionBox[] = [];
  if (Array.isArray(obj.boxes)) {
    obj.boxes.forEach((item, index) => {
      if (!item || typeof item !== "object") return;
      const b = item as Record<string, unknown>;
      const xyRaw = b.xy;
      if (
        !Array.isArray(xyRaw) ||
        xyRaw.length < 4 ||
        !xyRaw
          .slice(0, 4)
          .every((n) => typeof n === "number" && Number.isFinite(n))
      ) {
        return;
      }
      const side = typeof b.side === "string" && b.side ? b.side : "real";
      const id =
        typeof b.id === "string" && b.id ? b.id : `box-${side}-${index}`;
      const cls = typeof b.cls === "string" ? b.cls : "";
      const decision = typeof b.decision === "string" ? b.decision : "";
      boxes.push({
        id,
        side,
        cls,
        xy: [
          xyRaw[0] as number,
          xyRaw[1] as number,
          xyRaw[2] as number,
          xyRaw[3] as number,
        ],
        decision,
      });
    });
  }

  return { sizes, boxes };
}

export function extractComparableRevisions(
  history: WorkflowEvent[],
): ComparableRevision[] {
  const byKey = new Map<string, ComparableRevision & { order: number }>();

  history.forEach((ev, index) => {
    if (ev.action !== "draft" && ev.action !== "submit") return;
    const actor = typeof ev.actor === "string" ? ev.actor.trim() : "";
    if (!actor) return;
    if (typeof ev.rev !== "number" || !Number.isFinite(ev.rev)) return;

    const key = `${actor}\0${ev.rev}`;
    const at = typeof ev.at === "number" && Number.isFinite(ev.at) ? ev.at : 0;
    const step =
      typeof ev.step === "number" && Number.isFinite(ev.step) ? ev.step : 0;
    const reason = typeof ev.reason === "string" ? ev.reason.trim() : "";
    const candidate = {
      key,
      actor,
      rev: ev.rev,
      action: ev.action as "draft" | "submit",
      at,
      step,
      reason,
      order: index,
    };

    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, candidate);
      return;
    }

    const isBetter =
      candidate.at > prev.at ||
      (candidate.at === prev.at &&
        candidate.action === "submit" &&
        prev.action !== "submit") ||
      (candidate.at === prev.at &&
        candidate.action === prev.action &&
        candidate.order > prev.order);
    if (isBetter) {
      byKey.set(key, candidate);
    }
  });

  return Array.from(byKey.values())
    .sort((a, b) => {
      if (b.at !== a.at) return b.at - a.at;
      if (b.rev !== a.rev) return b.rev - a.rev;
      if (a.action !== b.action) return a.action === "submit" ? -1 : 1;
      return b.order - a.order;
    })
    .map(({ order: _order, ...rest }) => rest);
}

export function buildDiffEntries(
  snapA: VersionSnapshot | null,
  snapB: VersionSnapshot | null,
  sides: string[],
): {
  entries: DiffEntry[];
  indexMapA: Map<string, number>;
  indexMapB: Map<string, number>;
  rejectedA: VersionBox[];
  rejectedB: VersionBox[];
} {
  const allA = snapA?.boxes ?? [];
  const allB = snapB?.boxes ?? [];
  const activeA = allA.filter((b) => b.decision !== "rejected");
  const activeB = allB.filter((b) => b.decision !== "rejected");
  const rejectedA = allA.filter((b) => b.decision === "rejected");
  const rejectedB = allB.filter((b) => b.decision === "rejected");

  const rejectedIdsA = new Set(rejectedA.map((b) => b.id));
  const rejectedIdsB = new Set(rejectedB.map((b) => b.id));

  const indexMapA = new Map<string, number>();
  const indexMapB = new Map<string, number>();

  for (const side of sides) {
    let idxA = 1;
    for (const box of activeA) {
      if (box.side === side) indexMapA.set(box.id, idxA++);
    }
    let idxB = 1;
    for (const box of activeB) {
      if (box.side === side) indexMapB.set(box.id, idxB++);
    }
  }

  const entries: DiffEntry[] = [];

  for (const side of sides) {
    const listA = activeA.filter((b) => b.side === side);
    const listB = activeB.filter((b) => b.side === side);

    const matchedA = new Set<string>();
    const matchedB = new Set<string>();
    const mapBById = new Map<string, VersionBox>();
    for (const b of listB) mapBById.set(b.id, b);

    const pairs: Array<{
      a: VersionBox;
      b: VersionBox;
      matchBy: "id" | "iou";
    }> = [];

    // 1. Exact ID match on the same side
    for (const a of listA) {
      const b = mapBById.get(a.id);
      if (b && !matchedB.has(b.id)) {
        matchedA.add(a.id);
        matchedB.add(b.id);
        pairs.push({ a, b, matchBy: "id" });
      }
    }

    // 2. Greedy spatial IoU match for remaining boxes (e.g. different actors / redrawn)
    const remA = listA.filter((a) => !matchedA.has(a.id));
    const remB = listB.filter((b) => !matchedB.has(b.id));
    if (remA.length > 0 && remB.length > 0) {
      const candidates: Array<{
        a: VersionBox;
        b: VersionBox;
        iou: number;
        sameCls: boolean;
      }> = [];
      for (const a of remA) {
        for (const b of remB) {
          const iou = computeIoU(a.xy, b.xy);
          if (iou >= 0.35) {
            candidates.push({ a, b, iou, sameCls: a.cls === b.cls });
          }
        }
      }
      candidates.sort((u, v) => {
        if (Math.abs(v.iou - u.iou) > 0.03) return v.iou - u.iou;
        if (u.sameCls !== v.sameCls) return u.sameCls ? -1 : 1;
        return v.iou - u.iou;
      });
      for (const c of candidates) {
        if (matchedA.has(c.a.id) || matchedB.has(c.b.id)) continue;
        matchedA.add(c.a.id);
        matchedB.add(c.b.id);
        pairs.push({ a: c.a, b: c.b, matchBy: "iou" });
      }
    }

    for (const { a, b, matchBy } of pairs) {
      const [ax1, ay1, ax2, ay2] = normRect(a.xy);
      const [bx1, by1, bx2, by2] = normRect(b.xy);
      const dx1 = bx1 - ax1;
      const dy1 = by1 - ay1;
      const dx2 = bx2 - ax2;
      const dy2 = by2 - ay2;
      const dw = bx2 - bx1 - (ax2 - ax1);
      const dh = by2 - by1 - (ay2 - ay1);
      const dcx = (bx1 + bx2) / 2 - (ax1 + ax2) / 2;
      const dcy = (by1 + by2) / 2 - (ay1 + ay2) / 2;
      const maxDelta = Math.max(
        Math.abs(dx1),
        Math.abs(dy1),
        Math.abs(dx2),
        Math.abs(dy2),
      );
      const classChanged = a.cls !== b.cls;
      const coordChanged = maxDelta > 0.05;
      const iou = computeIoU(a.xy, b.xy);
      const kind: DiffKind =
        classChanged || coordChanged ? "changed" : "unchanged";

      entries.push({
        key: `${side}::${a.id}::${b.id}`,
        side,
        kind,
        matchBy,
        a,
        b,
        indexA: indexMapA.get(a.id) ?? null,
        indexB: indexMapB.get(b.id) ?? null,
        classChanged,
        coordChanged,
        iou,
        dx1,
        dy1,
        dx2,
        dy2,
        dw,
        dh,
        dcx,
        dcy,
        note: matchBy === "iou" ? "Khớp theo vị trí" : "",
      });
    }

    for (const a of listA) {
      if (matchedA.has(a.id)) continue;
      entries.push({
        key: `${side}::A::${a.id}`,
        side,
        kind: "removed",
        matchBy: "none",
        a,
        b: null,
        indexA: indexMapA.get(a.id) ?? null,
        indexB: null,
        classChanged: false,
        coordChanged: false,
        iou: null,
        dx1: 0,
        dy1: 0,
        dx2: 0,
        dy2: 0,
        dw: 0,
        dh: 0,
        dcx: 0,
        dcy: 0,
        note: rejectedIdsB.has(a.id) ? "Đã đánh dấu loại ở Bản B" : "",
      });
    }

    for (const b of listB) {
      if (matchedB.has(b.id)) continue;
      entries.push({
        key: `${side}::B::${b.id}`,
        side,
        kind: "added",
        matchBy: "none",
        a: null,
        b,
        indexA: null,
        indexB: indexMapB.get(b.id) ?? null,
        classChanged: false,
        coordChanged: false,
        iou: null,
        dx1: 0,
        dy1: 0,
        dx2: 0,
        dy2: 0,
        dw: 0,
        dh: 0,
        dcx: 0,
        dcy: 0,
        note: rejectedIdsA.has(b.id)
          ? "Khôi phục từ khung đã loại ở Bản A"
          : "",
      });
    }
  }

  const kindOrder: Record<DiffKind, number> = {
    changed: 0,
    added: 1,
    removed: 2,
    unchanged: 3,
  };
  const sideOrder = new Map(sides.map((s, idx) => [s, idx]));

  entries.sort((u, v) => {
    const ko = kindOrder[u.kind] - kindOrder[v.kind];
    if (ko !== 0) return ko;
    const so = (sideOrder.get(u.side) ?? 9) - (sideOrder.get(v.side) ?? 9);
    if (so !== 0) return so;
    return (u.indexB ?? u.indexA ?? 0) - (v.indexB ?? v.indexA ?? 0);
  });

  return { entries, indexMapA, indexMapB, rejectedA, rejectedB };
}
