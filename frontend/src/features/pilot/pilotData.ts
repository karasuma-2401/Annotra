import {
  type BoxAttrValue,
  type Draft,
  type DraftBox,
  type AdminDecision,
  type DecisionItem,
  type PlanPayload,
  type PlanRow,
  type PreflightResult,
} from "./types";

import type { MergePick } from "./types";

export const cliCommand =
  "python -m scripts.data.dataset manifest.json --batch Pilot";

const MODE_LABELS: Record<string, string> = {
  independent: "Độc lập",
  two: "Hai bước",
  two_step: "Hai bước",
  "two-step": "Hai bước",
  review: "Hai bước",
  assisted: "Có gợi ý",
};

const STATUS_LABELS: Record<string, string> = {
  submitted: "Đã nộp",
  done: "Hoàn tất",
  complete: "Hoàn tất",
  completed: "Hoàn tất",
  draft: "Bản nháp",
  review: "Chờ duyệt",
  todo: "Chờ làm",
};

const BOX_DECISION_LABELS: Record<string, string> = {
  accept: "Chấp nhận",
  accepted: "Chấp nhận",
  approve: "Phê duyệt",
  approved: "Phê duyệt",
  reject: "Từ chối",
  rejected: "Từ chối",
  edit: "Chỉnh sửa",
  edited: "Chỉnh sửa",
  modified: "Chỉnh sửa",
  manual: "Vẽ thủ công",
  added: "Thêm mới",
  keep: "Giữ nguyên",
  kept: "Giữ nguyên",
  skip: "Bỏ qua",
  pending: "Chờ xử lý",
};

const SIDE_LABELS: Record<string, string> = {
  before: "Trước",
  after: "Sau",
  pre: "Trước",
  post: "Sau",
  left: "Trái",
  right: "Phải",
};

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}

function asNumber(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

export function asNullableNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function asBoxAttrValue(value: unknown): BoxAttrValue {
  if (typeof value === "boolean") return value;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed ? trimmed : null;
  }
  return null;
}

function asMatchString(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (Array.isArray(value)) {
    return value
      .map((entry) => asString(entry).trim())
      .filter(Boolean)
      .join(", ");
  }
  return "";
}

function asScalarText(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "boolean") return value ? "true" : "false";
  if (value !== null && value !== undefined) {
    try {
      return JSON.stringify(value);
    } catch {
      return "";
    }
  }
  return "";
}

export function formatOcc(value: BoxAttrValue): string {
  if (value === null) return "—";
  if (typeof value === "boolean") return value ? "Có" : "Không";
  if (typeof value === "number") return String(value);
  const key = value.trim().toLowerCase();
  if (key === "true" || key === "yes") return "Có";
  if (key === "false" || key === "no" || key === "none") return "Không";
  if (key === "partial") return "Một phần";
  if (key === "heavy") return "Nặng";
  if (key === "full") return "Hoàn toàn";
  return value;
}

export function formatValid(value: BoxAttrValue): string {
  if (value === null) return "—";
  if (typeof value === "boolean") return value ? "Hợp lệ" : "Không hợp lệ";
  if (typeof value === "number") return String(value);
  const key = value.trim().toLowerCase();
  if (key === "true" || key === "valid" || key === "yes") return "Hợp lệ";
  if (key === "false" || key === "invalid" || key === "no")
    return "Không hợp lệ";
  if (key === "uncertain") return "Chưa chắc";
  return value;
}

export function isRejectedDecision(decision: string): boolean {
  const key = decision.trim().toLowerCase();
  return (
    key === "reject" ||
    key === "rejected" ||
    key === "delete" ||
    key === "deleted"
  );
}

function isAcceptedDecision(decision: string): boolean {
  const key = decision.trim().toLowerCase();
  return (
    key === "accept" ||
    key === "accepted" ||
    key === "approve" ||
    key === "approved" ||
    key === "keep" ||
    key === "kept"
  );
}

export function boxDecisionBadgeClass(decision: string): string {
  if (!decision.trim()) return "pilot-badge";
  if (isRejectedDecision(decision)) return "pilot-badge pilot-badge-danger";
  if (isAcceptedDecision(decision)) return "pilot-badge pilot-badge-ok";
  const key = decision.trim().toLowerCase();
  if (key === "edit" || key === "edited" || key === "modified") {
    return "pilot-badge pilot-badge-warn";
  }
  if (key === "manual" || key === "added" || key === "new") {
    return "pilot-badge pilot-badge-info";
  }
  return "pilot-badge";
}

export function formatMode(mode: string): string {
  const key = mode.trim().toLowerCase();
  return MODE_LABELS[key] ?? (mode || "—");
}

export function formatStatus(status: string): string {
  const key = status.trim().toLowerCase();
  return STATUS_LABELS[key] ?? (status || "—");
}

export function formatBoxDecision(decision: string): string {
  const key = decision.trim().toLowerCase();
  return BOX_DECISION_LABELS[key] ?? (decision || "—");
}

export function formatSide(side: string): string {
  const key = side.trim().toLowerCase();
  return SIDE_LABELS[key] ?? (side || "—");
}

export function formatCoords(xy: number[]): string {
  if (!xy.length) return "—";
  return (
    "[" +
    xy
      .map((n) =>
        Number.isInteger(n) ? String(n) : String(Number(n.toFixed(3))),
      )
      .join(", ") +
    "]"
  );
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatTime(date: Date): string {
  return new Intl.DateTimeFormat("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(date);
}

export function makeTimestampSlug(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(
    date.getHours(),
  )}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

export function readFileText(file: File): Promise<string> {
  if (typeof file.text === "function") {
    return file.text();
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      resolve(typeof reader.result === "string" ? reader.result : "");
    reader.onerror = () =>
      reject(new Error("Không thể đọc nội dung tệp đã chọn."));
    reader.readAsText(file);
  });
}

export function triggerJsonDownload(
  jsonText: string,
  filename: string,
): number {
  const blob = new Blob([jsonText], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1500);
  return blob.size;
}

export function extractErrorMessage(
  parsed: unknown,
  status: number,
  fallbackText: string,
): string {
  if (isRecord(parsed)) {
    const detail = parsed.detail;
    if (typeof detail === "string" && detail.trim()) {
      return detail.trim();
    }
    if (Array.isArray(detail) && detail.length > 0) {
      const parts = detail
        .map((entry) => {
          if (typeof entry === "string") return entry;
          if (isRecord(entry) && typeof entry.msg === "string")
            return entry.msg;
          return "";
        })
        .filter(Boolean);
      if (parts.length > 0) return parts.join("; ");
    }
    if (typeof parsed.error === "string" && parsed.error.trim()) {
      return parsed.error.trim();
    }
    if (typeof parsed.message === "string" && parsed.message.trim()) {
      return parsed.message.trim();
    }
  }
  if (fallbackText.trim()) return fallbackText.trim();
  return `Yêu cầu thất bại (mã ${status}).`;
}

export async function apiFetch<T = unknown>(
  url: string,
  options?: { method?: "GET" | "POST"; body?: unknown },
): Promise<T> {
  const method = options?.method ?? "GET";
  const headers: Record<string, string> = {
    "X-Studio": "1",
  };
  let body: string | undefined;
  if (method === "POST") {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(options?.body ?? {});
  }

  const res = await fetch(url, {
    method,
    headers,
    body,
    cache: "no-store",
  });

  const text = await res.text();
  let parsed: unknown = null;
  if (text.trim()) {
    try {
      parsed = JSON.parse(text);
    } catch {
      if (!res.ok) {
        throw new Error(extractErrorMessage(null, res.status, text));
      }
      throw new Error("Phản hồi từ máy chủ không phải định dạng JSON hợp lệ.");
    }
  }

  if (!res.ok) {
    throw new Error(extractErrorMessage(parsed, res.status, text));
  }

  return parsed as T;
}

function normalizeDraft(raw: unknown): Draft {
  if (!isRecord(raw)) {
    return { boxes: [], view: "", reason: "", notes: "", status: "" };
  }
  const boxesRaw = Array.isArray(raw.boxes) ? raw.boxes : [];
  const boxes: DraftBox[] = [];
  boxesRaw.forEach((b, idx) => {
    if (!isRecord(b)) return;
    boxes.push({
      originalIndex: idx,
      id: asString(b.id),
      source: asNullableNumber(b.source),
      cls: asString(b.cls),
      xy: Array.isArray(b.xy) ? b.xy.map((v) => asNumber(v)) : [],
      side: asString(b.side),
      decision: asString(b.decision),
      new: asString(b.new),
      occ: asBoxAttrValue(b.occ),
      valid: asBoxAttrValue(b.valid),
      match: asMatchString(b.match),
      notes: asString(b.notes),
    });
  });
  return {
    boxes,
    view: asScalarText(raw.view),
    reason: asString(raw.reason),
    notes: asString(raw.notes),
    status: asString(raw.status),
  };
}

export function normalizeDecision(raw: unknown): AdminDecision | null {
  if (!isRecord(raw)) return null;
  if (raw.choice === "left" || raw.choice === "right") {
    return {
      choice: raw.choice,
      reason: asString(raw.reason),
    };
  }
  if (raw.choice === "merged") {
    const base =
      raw.base === "left" || raw.base === "right" ? raw.base : undefined;
    return {
      choice: "merged",
      reason: asString(raw.reason),
      base,
      picks: normalizeMergePicks(raw.picks),
    };
  }
  return null;
}

export function normalizeDecisionsPayload(raw: unknown): DecisionItem[] {
  const list = Array.isArray(raw)
    ? raw
    : isRecord(raw) && Array.isArray(raw.items)
      ? raw.items
      : isRecord(raw) && Array.isArray(raw.rows)
        ? raw.rows
        : null;
  if (!list) {
    throw new Error("Dữ liệu đối chiếu quyết định không đúng định dạng.");
  }
  return list.filter(isRecord).map((entry) => ({
    id: asString(entry.id),
    mode: asString(entry.mode),
    batch: asString(entry.batch),
    a: asString(entry.a),
    b: asString(entry.b),
    parents: Array.isArray(entry.parents)
      ? entry.parents.map(Number)
      : undefined,
    left: normalizeDraft(entry.left),
    right: normalizeDraft(entry.right),
    decision: normalizeDecision(entry.decision),
  }));
}

export function normalizePlanPayload(raw: unknown): PlanPayload {
  if (!isRecord(raw)) {
    throw new Error("Dữ liệu phương án phân công không đúng định dạng.");
  }
  const rowsRaw = Array.isArray(raw.rows) ? raw.rows : [];
  const rows: PlanRow[] = rowsRaw.filter(isRecord).map((r) => ({
    id: asString(r.id),
    a: asString(r.a),
    b: asString(r.b),
    mode: asString(r.mode),
  }));
  return {
    rows,
    pending: Math.max(0, asNumber(raw.pending)),
  };
}

export function normalizePreflightResult(raw: unknown): PreflightResult {
  if (!isRecord(raw)) {
    throw new Error("Kết quả kiểm tra dữ liệu không đúng định dạng.");
  }
  return {
    count: Math.max(0, asNumber(raw.count)),
    boxes: Math.max(0, asNumber(raw.boxes)),
    independent: Math.max(0, asNumber(raw.independent)),
  };
}

function isValidImageSize(size: unknown): boolean {
  if (typeof size === "number") {
    return Number.isFinite(size) && size > 0;
  }
  if (Array.isArray(size)) {
    return (
      size.length === 2 &&
      size.every((n) => typeof n === "number" && Number.isFinite(n) && n > 0)
    );
  }
  if (isRecord(size)) {
    const w = size.width ?? size.w;
    const h = size.height ?? size.h;
    return (
      typeof w === "number" &&
      Number.isFinite(w) &&
      w > 0 &&
      typeof h === "number" &&
      Number.isFinite(h) &&
      h > 0
    );
  }
  return false;
}

export function validatePreflightItems(items: unknown[]): string | null {
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    if (!isRecord(item)) {
      return `Phần tử thứ ${i + 1} không phải đối tượng JSON hợp lệ.`;
    }
    const label = asString(item.id) || `#${i + 1}`;
    if (!isRecord(item.images)) {
      return `Mẫu ${label} thiếu trường images (yêu cầu images.*.size và images.*.sha256).`;
    }
    const entries = Object.entries(item.images);
    if (entries.length === 0) {
      return `Mẫu ${label} có trường images rỗng (yêu cầu ít nhất một ảnh kèm size và sha256).`;
    }
    for (const [key, img] of entries) {
      if (!isRecord(img)) {
        return `Mẫu ${label} có images.${key} không hợp lệ (cần đối tượng chứa size và sha256).`;
      }
      if (!isValidImageSize(img.size)) {
        return `Mẫu ${label} thiếu hoặc sai định dạng images.${key}.size.`;
      }
      if (typeof img.sha256 !== "string" || !img.sha256.trim()) {
        return `Mẫu ${label} thiếu hoặc sai định dạng images.${key}.sha256.`;
      }
    }
  }
  return null;
}

export function countByField(
  boxes: DraftBox[],
  getter: (box: DraftBox) => string,
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const box of boxes) {
    const key = getter(box).trim() || "(Trống)";
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

export function countRecordsInLocked(payload: unknown): number | null {
  if (Array.isArray(payload)) return payload.length;
  if (isRecord(payload)) {
    for (const key of ["rows", "items", "records", "tasks", "pairs", "data"]) {
      if (Array.isArray(payload[key])) {
        return (payload[key] as unknown[]).length;
      }
    }
  }
  return null;
}

export function normalizeMergePicks(raw: unknown): MergePick[] {
  if (!Array.isArray(raw)) return [];
  const picks: MergePick[] = [];
  for (const entry of raw) {
    if (!Array.isArray(entry) || entry.length < 2) continue;
    const side = entry[0];
    const index = asNullableNumber(entry[1]);
    if (
      (side === "left" || side === "right") &&
      index !== null &&
      Number.isInteger(index) &&
      index >= 0
    ) {
      picks.push([side, index]);
    }
  }
  return picks;
}
