import { hasMeaningfulDifference, newLabel } from "./AnnotraDiff";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
} from "react";
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Copy,
  Download,
  FileJson,
  FileText,
  Filter,
  GitCompare,
  Inbox,
  Layers,
  Loader2,
  Lock,
  RefreshCw,
  Search,
  Send,
  Users,
  X,
} from "lucide-react";
import "./pilot.css";

export interface PilotProps {
  onReload?: () => Promise<void> | void;
}

type PilotTab = "preflight" | "plan" | "decisions" | "locked";

interface PreflightResult {
  count: number;
  boxes: number;
  independent: number;
}

interface PlanRow {
  id: string;
  a: string;
  b: string;
  mode: string;
}

interface PlanPayload {
  rows: PlanRow[];
  pending: number;
}

type BoxAttrValue = boolean | number | string | null;

interface DraftBox {
  originalIndex: number;
  id: string;
  source: number | null;
  cls: string;
  xy: number[];
  side: string;
  decision: string;
  new: string;
  occ: BoxAttrValue;
  valid: BoxAttrValue;
  match: string;
  notes: string;
}

interface Draft {
  boxes: DraftBox[];
  view: string;
  reason: string;
  notes: string;
  status: string;
}

type DecisionSide = "left" | "right";
type DecisionChoice = DecisionSide | "merged";
type MergePick = [DecisionSide, number];

interface AdminDecision {
  choice: DecisionChoice;
  reason: string;
  base?: DecisionSide;
  picks?: MergePick[];
}

interface DecisionItem {
  parents?: number[];
  id: string;
  mode: string;
  batch: string;
  a: string;
  b: string;
  left: Draft;
  right: Draft;
  decision: AdminDecision | null;
}

interface DecisionFormDraft {
  choice: DecisionChoice | "";
  reason: string;
  base: DecisionSide;
  picks: MergePick[];
  picksInitialized: boolean;
  picksCustomized: boolean;
}

interface LockedDownloadMeta {
  filename: string;
  bytes: number;
  at: Date;
  recordCount: number | null;
  jsonText: string;
}

const cliCommand = "python dataset.py manifest.json --batch Pilot";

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

function isRecord(value: unknown): value is Record<string, unknown> {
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

function asNullableNumber(value: unknown): number | null {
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

function formatOcc(value: BoxAttrValue): string {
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

function formatValid(value: BoxAttrValue): string {
  if (value === null) return "—";
  if (typeof value === "boolean") return value ? "Hợp lệ" : "Không hợp lệ";
  if (typeof value === "number") return String(value);
  const key = value.trim().toLowerCase();
  if (key === "true" || key === "valid" || key === "yes") return "Hợp lệ";
  if (key === "false" || key === "invalid" || key === "no") return "Không hợp lệ";
  if (key === "uncertain") return "Chưa chắc";
  return value;
}

function isRejectedDecision(decision: string): boolean {
  const key = decision.trim().toLowerCase();
  return key === "reject" || key === "rejected" || key === "delete" || key === "deleted";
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

function boxDecisionBadgeClass(decision: string): string {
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

function formatMode(mode: string): string {
  const key = mode.trim().toLowerCase();
  return MODE_LABELS[key] ?? (mode || "—");
}

function formatStatus(status: string): string {
  const key = status.trim().toLowerCase();
  return STATUS_LABELS[key] ?? (status || "—");
}

function formatBoxDecision(decision: string): string {
  const key = decision.trim().toLowerCase();
  return BOX_DECISION_LABELS[key] ?? (decision || "—");
}

function formatSide(side: string): string {
  const key = side.trim().toLowerCase();
  return SIDE_LABELS[key] ?? (side || "—");
}

function formatCoords(xy: number[]): string {
  if (!xy.length) return "—";
  return (
    "[" +
    xy
      .map((n) => (Number.isInteger(n) ? String(n) : String(Number(n.toFixed(3)))))
      .join(", ") +
    "]"
  );
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatTime(date: Date): string {
  return new Intl.DateTimeFormat("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(date);
}

function makeTimestampSlug(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(
    date.getHours(),
  )}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

function readFileText(file: File): Promise<string> {
  if (typeof file.text === "function") {
    return file.text();
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
    reader.onerror = () => reject(new Error("Không thể đọc nội dung tệp đã chọn."));
    reader.readAsText(file);
  });
}

function triggerJsonDownload(jsonText: string, filename: string): number {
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

function extractErrorMessage(parsed: unknown, status: number, fallbackText: string): string {
  if (isRecord(parsed)) {
    const detail = parsed.detail;
    if (typeof detail === "string" && detail.trim()) {
      return detail.trim();
    }
    if (Array.isArray(detail) && detail.length > 0) {
      const parts = detail
        .map((entry) => {
          if (typeof entry === "string") return entry;
          if (isRecord(entry) && typeof entry.msg === "string") return entry.msg;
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

async function apiFetch<T = unknown>(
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

function normalizeMergePicks(raw: unknown): MergePick[] {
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

function normalizeDecision(raw: unknown): AdminDecision | null {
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

function normalizeDecisionsPayload(raw: unknown): DecisionItem[] {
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
    parents: Array.isArray(entry.parents) ? entry.parents.map(Number) : undefined,
    left: normalizeDraft(entry.left),
    right: normalizeDraft(entry.right),
    decision: normalizeDecision(entry.decision),
  }));
}

function normalizePlanPayload(raw: unknown): PlanPayload {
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

function normalizePreflightResult(raw: unknown): PreflightResult {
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

function validatePreflightItems(items: unknown[]): string | null {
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

function countByField(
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

function buildComparisonRows(
  leftCounts: Record<string, number>,
  rightCounts: Record<string, number>,
) {
  const keys = Array.from(
    new Set([...Object.keys(leftCounts), ...Object.keys(rightCounts)]),
  ).sort((a, b) => a.localeCompare(b, "vi"));
  return keys.map((key) => {
    const leftVal = leftCounts[key] ?? 0;
    const rightVal = rightCounts[key] ?? 0;
    return { key, leftVal, rightVal, diff: leftVal - rightVal };
  });
}

function findDraftBox(
  item: DecisionItem,
  side: DecisionSide,
  originalIndex: number,
): DraftBox | undefined {
  const boxes = side === "left" ? item.left.boxes : item.right.boxes;
  return boxes.find((b) => b.originalIndex === originalIndex);
}

function buildDefaultPicks(item: DecisionItem, base: DecisionSide): MergePick[] {
  const boxes = base === "left" ? item.left.boxes : item.right.boxes;
  const picks: MergePick[] = [];
  const seenSources = new Set<number>();
  const seenIds = new Set<string>();
  for (const box of boxes) {
    if (box.source !== null) {
      if (seenSources.has(box.source)) continue;
      seenSources.add(box.source);
    }
    const trimmedId = box.id.trim();
    if (trimmedId) {
      if (seenIds.has(trimmedId)) continue;
      seenIds.add(trimmedId);
    }
    picks.push([base, box.originalIndex]);
  }
  return picks;
}

function isBoxPicked(
  picks: MergePick[],
  side: DecisionSide,
  originalIndex: number,
): boolean {
  return picks.some(([s, idx]) => s === side && idx === originalIndex);
}

function toggleMergePick(
  item: DecisionItem,
  currentPicks: MergePick[],
  side: DecisionSide,
  originalIndex: number,
): MergePick[] {
  if (isBoxPicked(currentPicks, side, originalIndex)) {
    return currentPicks.filter(
      ([s, idx]) => !(s === side && idx === originalIndex),
    );
  }
  const targetBox = findDraftBox(item, side, originalIndex);
  if (!targetBox) return currentPicks;

  const targetSource = targetBox.source;
  const targetId = targetBox.id.trim();

  const filtered = currentPicks.filter(([s, idx]) => {
    const existing = findDraftBox(item, s, idx);
    if (!existing) return true;
    if (
      targetSource !== null &&
      existing.source !== null &&
      existing.source === targetSource
    ) {
      return false;
    }
    const existingId = existing.id.trim();
    if (targetId && existingId && existingId === targetId) {
      return false;
    }
    return true;
  });

  return [...filtered, [side, originalIndex]];
}

function getMergeValidationWarnings(
  item: DecisionItem,
  picks: MergePick[],
): string[] {
  const warnings: string[] = [];
  const allSources = new Set<number>();
  for (const box of item.left.boxes) {
    if (box.source !== null) allSources.add(box.source);
  }
  for (const box of item.right.boxes) {
    if (box.source !== null) allSources.add(box.source);
  }

  const pickedBoxes: Array<{ side: DecisionSide; box: DraftBox }> = [];
  const pickedSources = new Set<number>();
  const pickedById = new Map<string, { side: DecisionSide; box: DraftBox }>();

  for (const [side, idx] of picks) {
    const box = findDraftBox(item, side, idx);
    if (!box) continue;
    pickedBoxes.push({ side, box });
    if (box.source !== null) pickedSources.add(box.source);
    const trimmedId = box.id.trim();
    if (trimmedId) pickedById.set(trimmedId, { side, box });
  }

  const missingSources = Array.from(allSources)
    .filter((src) => !pickedSources.has(src))
    .sort((a, b) => a - b);
  if (missingSources.length > 0) {
    warnings.push(
      `Thiếu quyết định đề xuất (source): ${missingSources.map((s) => `#${s}`).join(", ")}.`,
    );
  }

  for (const { box } of pickedBoxes) {
    const matchTarget = box.match.trim();
    if (!matchTarget) continue;
    const label = box.id.trim() || `#${box.originalIndex}`;
    const targetEntry = pickedById.get(matchTarget);
    if (!targetEntry) {
      warnings.push(
        `Khung ${label} liên kết match tới "${matchTarget}" nhưng khung đích chưa được chọn.`,
      );
      continue;
    }
    const ownId = box.id.trim();
    if (
      ownId &&
      targetEntry.box.match.trim() &&
      targetEntry.box.match.trim() !== ownId
    ) {
      warnings.push(
        `Liên kết match giữa "${ownId}" và "${matchTarget}" không khớp hai chiều.`,
      );
    }
  }

  return warnings;
}

function emptyDecisionDraft(): DecisionFormDraft {
  return {
    choice: "",
    reason: "",
    base: "left",
    picks: [],
    picksInitialized: false,
    picksCustomized: false,
  };
}

function countRecordsInLocked(payload: unknown): number | null {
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

export function Pilot({ onReload }: PilotProps) {
  const [open, setOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<PilotTab>("preflight");

  // Tab 1: Preflight
  const [preflightFileName, setPreflightFileName] = useState("");
  const [preflightFileSize, setPreflightFileSize] = useState(0);
  const [preflightPayload, setPreflightPayload] = useState<unknown[] | null>(null);
  const [preflightResult, setPreflightResult] = useState<PreflightResult | null>(null);
  const [preflightLoading, setPreflightLoading] = useState(false);
  const [preflightError, setPreflightError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [copiedCli, setCopiedCli] = useState(false);

  // Tab 2: Plan
  const [plan, setPlan] = useState<PlanPayload | null>(null);
  const [planLoading, setPlanLoading] = useState(false);
  const [planApplying, setPlanApplying] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);
  const [planNotice, setPlanNotice] = useState<string | null>(null);

  // Tab 3: Decisions (Calibration + Conflict Review)
  const [decisions, setDecisions] = useState<DecisionItem[] | null>(null);
  const [decisionsLoading, setDecisionsLoading] = useState(false);
  const [decisionsError, setDecisionsError] = useState<string | null>(null);
  const [decisionActionError, setDecisionActionError] = useState<string | null>(null);
  const [decisionActionNotice, setDecisionActionNotice] = useState<string | null>(null);
  const [decisionSubmittingId, setDecisionSubmittingId] = useState<string | null>(null);
  const [selectedDecisionId, setSelectedDecisionId] = useState<string | null>(null);
  const [modeFilter, setModeFilter] = useState<"all" | "independent" | "two">("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "pending" | "decided">("all");
  const [onlyDiff, setOnlyDiff] = useState(false);
  const [decisionSearch, setDecisionSearch] = useState("");
  const [formDrafts, setFormDrafts] = useState<Record<string, DecisionFormDraft>>({});
  const [confirmingDecisionId, setConfirmingDecisionId] = useState<string | null>(null);

  // Tab 4: Locked Export
  const [lockedLoading, setLockedLoading] = useState(false);
  const [lockedError, setLockedError] = useState<string | null>(null);
  const [lockedMeta, setLockedMeta] = useState<LockedDownloadMeta | null>(null);
  const [showLockedPreview, setShowLockedPreview] = useState(false);
  const [copiedLockedJson, setCopiedLockedJson] = useState(false);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const timersRef = useRef<number[]>([]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const id of timers) {
        window.clearTimeout(id);
      }
    };
  }, []);

  const scheduleReset = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(fn, ms);
    timersRef.current.push(id);
  }, []);

  const closeDialog = useCallback(() => {
    setConfirmingDecisionId(null);
    setOpen(false);
    window.requestAnimationFrame(() => {
      triggerRef.current?.focus();
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    dialogRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        if (confirmingDecisionId !== null) {
          setConfirmingDecisionId(null);
        } else {
          closeDialog();
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, closeDialog, confirmingDecisionId]);

  // --- Tab 1: Preflight actions ---
  const runPreflight = useCallback(async (items: unknown[]) => {
    setPreflightLoading(true);
    setPreflightError(null);
    setPreflightResult(null);
    try {
      const raw = await apiFetch<unknown>("/api/preflight", {
        method: "POST",
        body: items,
      });
      setPreflightResult(normalizePreflightResult(raw));
    } catch (err) {
      setPreflightError(
        err instanceof Error && err.message
          ? err.message
          : "Không thể kiểm tra bộ dữ liệu. Vui lòng thử lại.",
      );
    } finally {
      setPreflightLoading(false);
    }
  }, []);

  const handleSelectedFile = useCallback(
    async (file: File | null) => {
      if (!file) return;
      setPreflightFileName(file.name);
      setPreflightFileSize(file.size);
      setPreflightError(null);
      setPreflightResult(null);
      setPreflightPayload(null);

      try {
        const text = await readFileText(file);
        let parsed: unknown;
        try {
          parsed = JSON.parse(text);
        } catch {
          setPreflightError(
            "Tệp không phải JSON hợp lệ. Vui lòng kiểm tra lại cú pháp tệp bộ dữ liệu.",
          );
          return;
        }
        if (!Array.isArray(parsed)) {
          setPreflightError(
            "Nội dung tệp phải là một mảng JSON ([...]) chứa các mẫu dữ liệu.",
          );
          return;
        }
        const validationError = validatePreflightItems(parsed);
        if (validationError) {
          setPreflightError(validationError);
          return;
        }
        setPreflightPayload(parsed);
        await runPreflight(parsed);
      } catch (err) {
        setPreflightError(
          err instanceof Error && err.message
            ? err.message
            : "Không thể đọc tệp đã chọn.",
        );
      }
    },
    [runPreflight],
  );

  const handleFileChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0] ?? null;
      event.target.value = "";
      void handleSelectedFile(file);
    },
    [handleSelectedFile],
  );

  const handleDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      setIsDragging(false);
      const file = event.dataTransfer.files?.[0] ?? null;
      void handleSelectedFile(file);
    },
    [handleSelectedFile],
  );

  const handleCopyCli = useCallback(async () => {
    if (!navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(cliCommand);
      setCopiedCli(true);
      scheduleReset(() => setCopiedCli(false), 1800);
    } catch {
      // Ignore clipboard permission errors
    }
  }, [scheduleReset]);

  // --- Tab 2: Plan actions ---
  const loadPlan = useCallback(async () => {
    setPlanLoading(true);
    setPlanError(null);
    try {
      const raw = await apiFetch<unknown>("/api/plan", { method: "GET" });
      setPlan(normalizePlanPayload(raw));
    } catch (err) {
      setPlanError(
        err instanceof Error && err.message
          ? err.message
          : "Không thể tải phương án phân công tự động.",
      );
    } finally {
      setPlanLoading(false);
    }
  }, []);

  const applyPlan = useCallback(async () => {
    if (!plan || plan.rows.length === 0 || planApplying) return;
    setPlanApplying(true);
    setPlanError(null);
    setPlanNotice(null);
    const appliedCount = plan.rows.length;
    try {
      await apiFetch<unknown>("/api/plan", {
        method: "POST",
        body: { rows: plan.rows },
      });
      setPlanNotice(`Đã áp dụng phân công tự động cho ${appliedCount} mẫu.`);
      if (onReload) {
        await Promise.resolve(onReload());
      }
      await loadPlan();
    } catch (err) {
      setPlanError(
        err instanceof Error && err.message
          ? err.message
          : "Không thể áp dụng phương án phân công.",
      );
    } finally {
      setPlanApplying(false);
    }
  }, [plan, planApplying, onReload, loadPlan]);

  // --- Tab 3: Decisions actions ---
  const loadDecisions = useCallback(async () => {
    setDecisionsLoading(true);
    setDecisionsError(null);
    try {
      const raw = await apiFetch<unknown>("/api/decisions", { method: "GET" });
      const items = normalizeDecisionsPayload(raw);
      setDecisions(items);
      setSelectedDecisionId((prev) => {
        if (prev && items.some((item) => item.id === prev)) return prev;
        return items[0]?.id ?? null;
      });
    } catch (err) {
      setDecisionsError(
        err instanceof Error && err.message
          ? err.message
          : "Không thể tải danh sách hiệu chuẩn và đối chiếu xung đột.",
      );
    } finally {
      setDecisionsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    if (activeTab === "plan" && plan === null && !planLoading && !planError) {
      void loadPlan();
    }
    if (
      activeTab === "decisions" &&
      decisions === null &&
      !decisionsLoading &&
      !decisionsError
    ) {
      void loadDecisions();
    }
  }, [
    open,
    activeTab,
    plan,
    planLoading,
    planError,
    loadPlan,
    decisions,
    decisionsLoading,
    decisionsError,
    loadDecisions,
  ]);

  const planSummary = useMemo(() => {
    const rows = plan?.rows ?? [];
    let independent = 0;
    let twoStep = 0;
    const perMember = new Map<string, number>();
    for (const r of rows) {
      if (r.mode === "independent") independent += 1;
      else twoStep += 1;
      if (r.a) perMember.set(r.a, (perMember.get(r.a) ?? 0) + 1);
      if (r.b) perMember.set(r.b, (perMember.get(r.b) ?? 0) + 1);
    }
    const members = Array.from(perMember.entries()).sort(
      (x, y) => y[1] - x[1] || x[0].localeCompare(y[0], "vi"),
    );
    return { independent, twoStep, members };
  }, [plan]);

  const decisionStats = useMemo(() => {
    const list = decisions ?? [];
    let independent = 0;
    let decided = 0;
    let pending = 0;
    for (const item of list) {
      if (item.mode === "independent") independent += 1;
      if (item.decision) decided += 1;
      else pending += 1;
    }
    return { total: list.length, independent, decided, pending };
  }, [decisions]);

  const filteredDecisions = useMemo(() => {
    const list = decisions ?? [];
    const q = decisionSearch.trim().toLowerCase();
    return list.filter((item) => {
      if (modeFilter === "independent" && item.mode !== "independent") return false;
      if (modeFilter === "two" && item.mode === "independent") return false;
      if (statusFilter === "pending" && item.decision !== null) return false;
      if (statusFilter === "decided" && item.decision === null) return false;
      if (onlyDiff && !hasMeaningfulDifference(item)) return false;
      if (q) {
        const hay = `${item.id} ${item.batch} ${item.a} ${item.b} ${item.mode}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [decisions, modeFilter, statusFilter, onlyDiff, decisionSearch]);

  const activeDecisionItem = useMemo(() => {
    if (!filteredDecisions.length) return null;
    if (selectedDecisionId) {
      const match = filteredDecisions.find((item) => item.id === selectedDecisionId);
      if (match) return match;
    }
    return filteredDecisions[0];
  }, [filteredDecisions, selectedDecisionId]);

  const activeDraft: DecisionFormDraft = useMemo(() => {
    if (!activeDecisionItem) return emptyDecisionDraft();
    return formDrafts[activeDecisionItem.id] ?? emptyDecisionDraft();
  }, [activeDecisionItem, formDrafts]);

  const activeDisplayPicks: MergePick[] = useMemo(() => {
    if (!activeDecisionItem) return [];
    if (activeDecisionItem.decision !== null) {
      return activeDecisionItem.decision.choice === "merged"
        ? activeDecisionItem.decision.picks ?? []
        : [];
    }
    if (activeDraft.choice === "merged") {
      return activeDraft.picksInitialized
        ? activeDraft.picks
        : buildDefaultPicks(activeDecisionItem, activeDraft.base);
    }
    if (activeDraft.choice === "right") {
      return buildDefaultPicks(activeDecisionItem, "right");
    }
    return buildDefaultPicks(activeDecisionItem, activeDraft.base);
  }, [activeDecisionItem, activeDraft]);

  const activeMergeWarnings = useMemo(() => {
    if (
      !activeDecisionItem ||
      activeDecisionItem.decision !== null ||
      activeDraft.choice !== "merged"
    ) {
      return [];
    }
    return getMergeValidationWarnings(activeDecisionItem, activeDisplayPicks);
  }, [activeDecisionItem, activeDraft.choice, activeDisplayPicks]);

  const selectDecisionChoice = useCallback(
    (nextChoice: DecisionChoice) => {
      if (!activeDecisionItem || activeDecisionItem.decision !== null) return;
      const item = activeDecisionItem;
      const id = item.id;
      setDecisionActionError(null);
      setConfirmingDecisionId(null);
      setFormDrafts((prev) => {
        const cur = prev[id] ?? emptyDecisionDraft();
        if (nextChoice === "merged") {
          const picks = cur.picksInitialized
            ? cur.picks
            : buildDefaultPicks(item, cur.base);
          return {
            ...prev,
            [id]: {
              ...cur,
              choice: "merged",
              picks,
              picksInitialized: true,
            },
          };
        }
        return {
          ...prev,
          [id]: {
            ...cur,
            choice: nextChoice,
          },
        };
      });
    },
    [activeDecisionItem],
  );

  const selectMergeBase = useCallback(
    (nextBase: DecisionSide) => {
      if (!activeDecisionItem || activeDecisionItem.decision !== null) return;
      const item = activeDecisionItem;
      const id = item.id;
      setDecisionActionError(null);
      setConfirmingDecisionId(null);
      setFormDrafts((prev) => {
        const cur = prev[id] ?? emptyDecisionDraft();
        const shouldReset = !cur.picksInitialized || !cur.picksCustomized;
        return {
          ...prev,
          [id]: {
            ...cur,
            choice: "merged",
            base: nextBase,
            picks: shouldReset ? buildDefaultPicks(item, nextBase) : cur.picks,
            picksInitialized: true,
          },
        };
      });
    },
    [activeDecisionItem],
  );

  const resetMergePicksToBase = useCallback(() => {
    if (!activeDecisionItem || activeDecisionItem.decision !== null) return;
    const item = activeDecisionItem;
    const id = item.id;
    setDecisionActionError(null);
    setConfirmingDecisionId(null);
    setFormDrafts((prev) => {
      const cur = prev[id] ?? emptyDecisionDraft();
      return {
        ...prev,
        [id]: {
          ...cur,
          choice: "merged",
          picks: buildDefaultPicks(item, cur.base),
          picksInitialized: true,
          picksCustomized: false,
        },
      };
    });
  }, [activeDecisionItem]);

  const handleToggleBoxPick = useCallback(
    (side: DecisionSide, originalIndex: number) => {
      if (!activeDecisionItem || activeDecisionItem.decision !== null) return;
      const item = activeDecisionItem;
      const id = item.id;
      setDecisionActionError(null);
      setConfirmingDecisionId(null);
      setFormDrafts((prev) => {
        const cur = prev[id] ?? emptyDecisionDraft();
        const startBase: DecisionSide =
          cur.choice === "merged"
            ? cur.base
            : cur.choice === "right"
              ? "right"
              : cur.base;
        const startPicks =
          cur.choice === "merged" && cur.picksInitialized
            ? cur.picks
            : buildDefaultPicks(item, startBase);
        const nextPicks = toggleMergePick(item, startPicks, side, originalIndex);
        return {
          ...prev,
          [id]: {
            ...cur,
            choice: "merged",
            base: startBase,
            picks: nextPicks,
            picksInitialized: true,
            picksCustomized: true,
          },
        };
      });
    },
    [activeDecisionItem],
  );

  const updateActiveReason = useCallback(
    (reason: string) => {
      if (!activeDecisionItem) return;
      const id = activeDecisionItem.id;
      setDecisionActionError(null);
      setConfirmingDecisionId(null);
      setFormDrafts((prev) => {
        const cur = prev[id] ?? emptyDecisionDraft();
        return {
          ...prev,
          [id]: {
            ...cur,
            reason,
          },
        };
      });
    },
    [activeDecisionItem],
  );

  const handleSubmitDecision = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (!activeDecisionItem || activeDecisionItem.decision !== null) return;
      const id = activeDecisionItem.id;
      const draft = formDrafts[id] ?? emptyDecisionDraft();
      if (
        draft.choice !== "left" &&
        draft.choice !== "right" &&
        draft.choice !== "merged"
      ) {
        setDecisionActionError(
          "Vui lòng chọn phương án Bên trái, Bên phải hoặc Ghép từng khung.",
        );
        return;
      }
      const trimmedReason = draft.reason.trim();
      if (!trimmedReason) {
        setDecisionActionError("Lý do quyết định là bắt buộc. Vui lòng nhập lý do.");
        return;
      }

      if (confirmingDecisionId !== id) {
        setDecisionActionError(null);
        setConfirmingDecisionId(id);
        return;
      }

      const mergedPicks =
        draft.choice === "merged"
          ? draft.picksInitialized
            ? draft.picks
            : buildDefaultPicks(activeDecisionItem, draft.base)
          : undefined;

      const payload =
        draft.choice === "merged"
          ? {
              choice: "merged" as const,
              reason: trimmedReason,
              base: draft.base,
              picks: mergedPicks ?? [],
            }
          : {
              choice: draft.choice,
              reason: trimmedReason,
            };

      setDecisionSubmittingId(id);
      setDecisionActionError(null);
      setDecisionActionNotice(null);

      try {
        const raw = await apiFetch<unknown>(
          `/api/decisions/${encodeURIComponent(id)}`,
          {
            method: "POST",
            body: { ...payload, parents: activeDecisionItem.parents },
          },
        );
        const fallbackDecision: AdminDecision =
          draft.choice === "merged"
            ? {
                choice: "merged",
                reason: trimmedReason,
                base: draft.base,
                picks: mergedPicks ?? [],
              }
            : {
                choice: draft.choice,
                reason: trimmedReason,
              };
        const savedDecision: AdminDecision =
          normalizeDecision(isRecord(raw) && "decision" in raw ? raw.decision : raw) ??
          fallbackDecision;

        setDecisions((prev) =>
          prev
            ? prev.map((item) =>
                item.id === id ? { ...item, decision: savedDecision } : item,
              )
            : prev,
        );
        setConfirmingDecisionId(null);
        const choiceSummary =
          savedDecision.choice === "merged"
            ? `Ghép từng khung · ${savedDecision.picks?.length ?? 0} khung · nền ${
                savedDecision.base === "right"
                  ? `Bên phải (${activeDecisionItem.b})`
                  : `Bên trái (${activeDecisionItem.a})`
              }`
            : savedDecision.choice === "left"
              ? `Bên trái · ${activeDecisionItem.a}`
              : `Bên phải · ${activeDecisionItem.b}`;
        setDecisionActionNotice(`Đã chốt quyết định cho mẫu ${id} (${choiceSummary}).`);
      } catch (err) {
        setConfirmingDecisionId(null);
        setDecisionActionError(
          err instanceof Error && err.message
            ? err.message
            : "Không thể lưu quyết định. Vui lòng thử lại.",
        );
      } finally {
        setDecisionSubmittingId(null);
      }
    },
    [activeDecisionItem, formDrafts, confirmingDecisionId],
  );

  // --- Tab 4: Locked Export ---
  const handleDownloadLocked = useCallback(async () => {
    setLockedLoading(true);
    setLockedError(null);
    try {
      const res = await fetch("/api/locked", {
        method: "GET",
        headers: {
          "X-Studio": "1",
        },
        cache: "no-store",
      });
      const rawText = await res.text();
      let parsed: unknown = null;
      if (rawText.trim()) {
        try {
          parsed = JSON.parse(rawText);
        } catch {
          if (!res.ok) {
            throw new Error(extractErrorMessage(null, res.status, rawText));
          }
          throw new Error("Phản hồi từ máy chủ không phải định dạng JSON hợp lệ.");
        }
      }
      if (!res.ok) {
        throw new Error(extractErrorMessage(parsed, res.status, rawText));
      }
      const now = new Date();
      const filename = `annotra-locked-sandbox-${makeTimestampSlug(now)}.json`;
      const bytes = triggerJsonDownload(rawText, filename);
      setLockedMeta({
        filename,
        bytes,
        at: now,
        recordCount: countRecordsInLocked(parsed),
        jsonText: rawText,
      });
    } catch (err) {
      setLockedError(
        err instanceof Error && err.message
          ? err.message
          : "Chưa thể tải dữ liệu khóa. Hãy đảm bảo mọi mẫu đã hoàn tất và chốt quyết định.",
      );
    } finally {
      setLockedLoading(false);
    }
  }, []);

  const handleCopyLockedJson = useCallback(async () => {
    if (!lockedMeta || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(lockedMeta.jsonText);
      setCopiedLockedJson(true);
      scheduleReset(() => setCopiedLockedJson(false), 1800);
    } catch {
      // Ignore clipboard permission errors
    }
  }, [lockedMeta, scheduleReset]);

  // Derived comparison matrices for active decision item
  const activeComparison = useMemo(() => {
    if (!activeDecisionItem) return null;
    const leftBoxes = activeDecisionItem.left.boxes;
    const rightBoxes = activeDecisionItem.right.boxes;
    const byClass = buildComparisonRows(
      countByField(leftBoxes, (b) => b.cls),
      countByField(rightBoxes, (b) => b.cls),
    );
    const bySide = buildComparisonRows(
      countByField(leftBoxes, (b) => b.side),
      countByField(rightBoxes, (b) => b.side),
    );
    const byDecision = buildComparisonRows(
      countByField(leftBoxes, (b) => b.decision),
      countByField(rightBoxes, (b) => b.decision),
    );
    const draftFields = [
      {
        key: "view",
        label: "Chế độ xem (view)",
        leftVal: activeDecisionItem.left.view.trim(),
        rightVal: activeDecisionItem.right.view.trim(),
        displayLeft: activeDecisionItem.left.view.trim() || "—",
        displayRight: activeDecisionItem.right.view.trim() || "—",
      },
      {
        key: "status",
        label: "Trạng thái (status)",
        leftVal: activeDecisionItem.left.status.trim(),
        rightVal: activeDecisionItem.right.status.trim(),
        displayLeft: activeDecisionItem.left.status.trim()
          ? formatStatus(activeDecisionItem.left.status)
          : "—",
        displayRight: activeDecisionItem.right.status.trim()
          ? formatStatus(activeDecisionItem.right.status)
          : "—",
      },
      {
        key: "reason",
        label: "Lý do bản nháp (reason)",
        leftVal: activeDecisionItem.left.reason.trim(),
        rightVal: activeDecisionItem.right.reason.trim(),
        displayLeft: activeDecisionItem.left.reason.trim() || "—",
        displayRight: activeDecisionItem.right.reason.trim() || "—",
      },
      {
        key: "notes",
        label: "Ghi chú bản nháp (notes)",
        leftVal: activeDecisionItem.left.notes.trim(),
        rightVal: activeDecisionItem.right.notes.trim(),
        displayLeft: activeDecisionItem.left.notes.trim() || "—",
        displayRight: activeDecisionItem.right.notes.trim() || "—",
      },
    ].map((row) => ({
      ...row,
      isDiff: row.leftVal !== row.rightVal,
    }));
    return {
      leftTotal: leftBoxes.length,
      rightTotal: rightBoxes.length,
      totalDiff: leftBoxes.length - rightBoxes.length,
      hasDiff: hasMeaningfulDifference(activeDecisionItem),
      draftFields,
      byClass,
      bySide,
      byDecision,
    };
  }, [activeDecisionItem]);

  return (
    <div className="pilot-root">
      <button
        ref={triggerRef}
        type="button"
        className="pilot-trigger"
        aria-expanded={open}
        aria-controls="pilot-admin-dialog"
        onClick={() => (open ? closeDialog() : setOpen(true))}
      >
        <ClipboardCheck size={14} aria-hidden="true" />
        <span>Điều phối</span>
      </button>

      {open && (
        <>
          <div
            className="pilot-backdrop"
            aria-hidden="true"
            onClick={closeDialog}
          />
          <div
            id="pilot-admin-dialog"
            ref={dialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby="pilot-dialog-title"
            className="pilot-dialog"
          >
            <header className="pilot-header">
              <div className="pilot-header-left">
                <h2 id="pilot-dialog-title" className="pilot-title">
                  <ClipboardCheck size={16} aria-hidden="true" />
                  <span>Điều phối thử nghiệm</span>
                </h2>
                <span className="pilot-subtitle">
                  Kiểm tra dữ liệu, phân công tự động, hiệu chuẩn xung đột và xuất gói khóa
                </span>
              </div>
              <div className="pilot-header-actions">
                <button
                  type="button"
                  className="pilot-btn pilot-btn-sm"
                  onClick={closeDialog}
                  aria-label="Đóng hộp thoại điều phối"
                  title="Đóng (Esc)"
                >
                  <X size={14} aria-hidden="true" />
                  <span>Đóng</span>
                </button>
              </div>
            </header>

            <nav
              className="pilot-tabs"
              role="tablist"
              aria-label="Các chức năng điều phối"
            >
              <button
                type="button"
                role="tab"
                id="pilot-tab-preflight"
                aria-selected={activeTab === "preflight"}
                aria-controls="pilot-panel-preflight"
                className="pilot-tab"
                onClick={() => setActiveTab("preflight")}
              >
                <FileJson size={14} aria-hidden="true" />
                <span>Kiểm tra dữ liệu</span>
                {preflightResult && (
                  <span className="pilot-tab-badge pilot-mono">
                    {preflightResult.count}
                  </span>
                )}
              </button>

              <button
                type="button"
                role="tab"
                id="pilot-tab-plan"
                aria-selected={activeTab === "plan"}
                aria-controls="pilot-panel-plan"
                className="pilot-tab"
                onClick={() => setActiveTab("plan")}
              >
                <Users size={14} aria-hidden="true" />
                <span>Phân công tự động</span>
                {plan !== null && (
                  <span className="pilot-tab-badge pilot-mono">
                    {plan.rows.length}
                  </span>
                )}
              </button>

              <button
                type="button"
                role="tab"
                id="pilot-tab-decisions"
                aria-selected={activeTab === "decisions"}
                aria-controls="pilot-panel-decisions"
                className="pilot-tab"
                onClick={() => setActiveTab("decisions")}
              >
                <GitCompare size={14} aria-hidden="true" />
                <span>Hiệu chuẩn &amp; Xung đột</span>
                {decisions !== null && (
                  <span className="pilot-tab-badge pilot-mono">
                    {decisionStats.pending > 0
                      ? decisionStats.pending
                      : decisionStats.total}
                  </span>
                )}
              </button>

              <button
                type="button"
                role="tab"
                id="pilot-tab-locked"
                aria-selected={activeTab === "locked"}
                aria-controls="pilot-panel-locked"
                className="pilot-tab"
                onClick={() => setActiveTab("locked")}
              >
                <Lock size={14} aria-hidden="true" />
                <span>Xuất dữ liệu khóa</span>
              </button>
            </nav>

            {/* ================= TAB 1: PREFLIGHT ================= */}
            {activeTab === "preflight" && (
              <div
                id="pilot-panel-preflight"
                role="tabpanel"
                aria-labelledby="pilot-tab-preflight"
                className="pilot-body"
              >
                <div className="pilot-section-bar">
                  <div className="pilot-section-title">
                    <h3>Kiểm tra trước khi nhập bộ dữ liệu</h3>
                    <p>
                      Chọn tệp JSON chứa mảng mẫu dữ liệu (mỗi mẫu cần có{" "}
                      <code className="pilot-mono">images.*.size</code> và{" "}
                      <code className="pilot-mono">images.*.sha256</code>) để kiểm tra hợp lệ qua máy chủ trước khi vận hành viên nhập bằng CLI.
                    </p>
                  </div>
                </div>

                <div
                  className={`pilot-dropzone${isDragging ? " is-dragging" : ""}`}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={handleDrop}
                >
                  <div className="pilot-dropzone-icon" aria-hidden="true">
                    <FileJson size={20} />
                  </div>
                  <div className="pilot-dropzone-title">
                    {preflightFileName
                      ? `Tệp đã chọn: ${preflightFileName}`
                      : "Chọn hoặc kéo thả tệp bộ dữ liệu (.json)"}
                  </div>
                  <div className="pilot-dropzone-sub">
                    {preflightFileName ? (
                      <span>
                        Dung lượng {formatBytes(preflightFileSize)}
                        {preflightPayload
                          ? ` · ${preflightPayload.length} phần tử trong mảng JSON`
                          : ""}
                      </span>
                    ) : (
                      <span>
                        Tệp phải là một mảng JSON hợp lệ và mỗi mẫu có đủ{" "}
                        <code className="pilot-mono">images.*.size</code>,{" "}
                        <code className="pilot-mono">images.*.sha256</code>. Hệ thống chỉ kiểm tra cấu trúc và thống kê, không tự ghi đè dữ liệu dự án.
                      </span>
                    )}
                  </div>

                  <input
                    ref={fileInputRef}
                    id="pilot-preflight-file"
                    type="file"
                    accept=".json,application/json"
                    className="pilot-file-input"
                    aria-label="Chọn tệp JSON bộ dữ liệu"
                    onChange={handleFileChange}
                  />

                  <div className="pilot-file-actions">
                    <button
                      type="button"
                      className="pilot-btn pilot-btn-primary"
                      disabled={preflightLoading}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      {preflightLoading ? (
                        <Loader2 size={14} className="pilot-spin" aria-hidden="true" />
                      ) : (
                        <FileJson size={14} aria-hidden="true" />
                      )}
                      <span>
                        {preflightLoading
                          ? "Đang kiểm tra…"
                          : preflightFileName
                            ? "Chọn tệp khác"
                            : "Chọn tệp JSON"}
                      </span>
                    </button>

                    {preflightPayload && (
                      <button
                        type="button"
                        className="pilot-btn"
                        disabled={preflightLoading}
                        onClick={() => void runPreflight(preflightPayload)}
                      >
                        <RefreshCw
                          size={13}
                          className={preflightLoading ? "pilot-spin" : undefined}
                          aria-hidden="true"
                        />
                        <span>Kiểm tra lại</span>
                      </button>
                    )}
                  </div>
                </div>

                {preflightError && (
                  <div className="pilot-alert pilot-alert-danger" role="alert">
                    <AlertCircle size={15} aria-hidden="true" />
                    <div className="pilot-alert-body">
                      <strong>Kiểm tra không đạt:</strong> {preflightError}
                    </div>
                  </div>
                )}

                {preflightResult && (
                  <>
                    <div className="pilot-alert pilot-alert-ok" role="status">
                      <CheckCircle2 size={15} aria-hidden="true" />
                      <div className="pilot-alert-body">
                        <strong>Bộ dữ liệu hợp lệ.</strong> Đã xác thực thành công{" "}
                        <span className="pilot-mono">{preflightResult.count}</span> mẫu với{" "}
                        <span className="pilot-mono">{preflightResult.boxes}</span> khung đối tượng.
                      </div>
                    </div>

                    <div className="pilot-kpi-grid">
                      <div className="pilot-kpi">
                        <span className="pilot-kpi-label">
                          <Layers size={12} aria-hidden="true" />
                          Tổng số mẫu
                        </span>
                        <span className="pilot-kpi-value pilot-mono">
                          {preflightResult.count}
                        </span>
                        <span className="pilot-kpi-sub">Số bản ghi hợp lệ</span>
                      </div>

                      <div className="pilot-kpi">
                        <span className="pilot-kpi-label">
                          <FileText size={12} aria-hidden="true" />
                          Tổng số khung
                        </span>
                        <span className="pilot-kpi-value pilot-mono">
                          {preflightResult.boxes}
                        </span>
                        <span className="pilot-kpi-sub">
                          Trung bình{" "}
                          {preflightResult.count > 0
                            ? (preflightResult.boxes / preflightResult.count).toFixed(1)
                            : "0"}{" "}
                          khung/mẫu
                        </span>
                      </div>

                      <div className="pilot-kpi">
                        <span className="pilot-kpi-label">
                          <GitCompare size={12} aria-hidden="true" />
                          Mẫu độc lập (hiệu chuẩn)
                        </span>
                        <span className="pilot-kpi-value pilot-mono">
                          {preflightResult.independent}
                        </span>
                        <span className="pilot-kpi-sub">
                          {preflightResult.count > 0
                            ? `${Math.round(
                                (preflightResult.independent / preflightResult.count) * 100,
                              )}% tổng bộ dữ liệu`
                            : "0% tổng bộ dữ liệu"}
                        </span>
                      </div>
                    </div>
                  </>
                )}

                <div className="pilot-card">
                  <div className="pilot-card-head">
                    <h4 className="pilot-card-title">
                      <ArrowRight size={14} aria-hidden="true" />
                      <span>Nhập bộ dữ liệu qua công cụ dòng lệnh (CLI)</span>
                    </h4>
                    <span className="pilot-badge">Chỉ dành cho vận hành viên</span>
                  </div>
                  <div className="pilot-card-body">
                    <div className="pilot-alert pilot-alert-info">
                      <AlertTriangle size={15} aria-hidden="true" />
                      <div className="pilot-alert-body">
                        Giao diện quản trị chỉ thực hiện bước kiểm tra trước nhập. Sau khi kiểm tra đạt, vận hành viên thực hiện nhập dữ liệu trực tiếp trên máy chủ bằng tiện ích{" "}
                        <code className="pilot-mono">dataset.py</code>. Nếu dùng tùy chọn{" "}
                        <code className="pilot-mono">--calibration</code> để tạo bản sao mù hiệu chuẩn (blind copy), cần chỉ định tường minh{" "}
                        <code className="pilot-mono">split</code> là{" "}
                        <code className="pilot-mono">pilot</code>,{" "}
                        <code className="pilot-mono">train</code> hoặc{" "}
                        <code className="pilot-mono">dev</code>.
                      </div>
                    </div>

                    <div className="pilot-cli-box">
                      <code className="pilot-cli-code pilot-mono">{cliCommand}</code>
                      <button
                        type="button"
                        className="pilot-btn pilot-btn-sm"
                        onClick={() => void handleCopyCli()}
                      >
                        {copiedCli ? (
                          <Check size={13} aria-hidden="true" />
                        ) : (
                          <Copy size={13} aria-hidden="true" />
                        )}
                        <span>{copiedCli ? "Đã sao chép" : "Sao chép lệnh"}</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* ================= TAB 2: AUTO-ASSIGNMENT PLAN ================= */}
            {activeTab === "plan" && (
              <div
                id="pilot-panel-plan"
                role="tabpanel"
                aria-labelledby="pilot-tab-plan"
                className="pilot-body"
              >
                <div className="pilot-section-bar">
                  <div className="pilot-section-title">
                    <h3>Xem trước phân công tự động</h3>
                    <p>
                      Tự động ghép cặp người gán và người thứ hai cho toàn bộ các mẫu chưa giao.
                    </p>
                  </div>
                  <div className="pilot-header-actions">
                    <button
                      type="button"
                      className="pilot-btn"
                      disabled={planLoading || planApplying}
                      onClick={() => {
                        setPlanNotice(null);
                        void loadPlan();
                      }}
                    >
                      <RefreshCw
                        size={13}
                        className={planLoading ? "pilot-spin" : undefined}
                        aria-hidden="true"
                      />
                      <span>{planLoading ? "Đang tải…" : "Tải lại phương án"}</span>
                    </button>
                    <button
                      type="button"
                      className="pilot-btn pilot-btn-primary"
                      disabled={
                        planLoading ||
                        planApplying ||
                        !plan ||
                        plan.rows.length === 0
                      }
                      onClick={() => void applyPlan()}
                    >
                      {planApplying ? (
                        <Loader2 size={14} className="pilot-spin" aria-hidden="true" />
                      ) : (
                        <Send size={13} aria-hidden="true" />
                      )}
                      <span>
                        {planApplying
                          ? "Đang áp dụng…"
                          : `Áp dụng phân công${
                              plan && plan.rows.length > 0
                                ? ` (${plan.rows.length})`
                                : ""
                            }`}
                      </span>
                    </button>
                  </div>
                </div>

                {planError && (
                  <div className="pilot-alert pilot-alert-danger" role="alert">
                    <AlertCircle size={15} aria-hidden="true" />
                    <div className="pilot-alert-body">
                      <strong>Lỗi phân công tự động:</strong> {planError}
                    </div>
                  </div>
                )}

                {planNotice && (
                  <div className="pilot-alert pilot-alert-ok" role="status">
                    <CheckCircle2 size={15} aria-hidden="true" />
                    <div className="pilot-alert-body">{planNotice}</div>
                  </div>
                )}

                {planLoading && !plan ? (
                  <div className="pilot-empty">
                    <Loader2 size={20} className="pilot-spin" aria-hidden="true" />
                    <div className="pilot-empty-title">
                      Đang tính toán phương án phân công…
                    </div>
                    <div className="pilot-empty-sub">
                      Hệ thống đang phân bổ cân bằng các mẫu chưa giao theo vai trò thành viên.
                    </div>
                  </div>
                ) : plan ? (
                  <>
                    <div className="pilot-kpi-grid">
                      <div className="pilot-kpi">
                        <span className="pilot-kpi-label">
                          <Send size={12} aria-hidden="true" />
                          Sẵn sàng phân công
                        </span>
                        <span className="pilot-kpi-value pilot-mono">
                          {plan.rows.length}
                        </span>
                        <span className="pilot-kpi-sub">
                          {planSummary.independent} độc lập · {planSummary.twoStep} hai bước
                        </span>
                      </div>

                      <div className="pilot-kpi">
                        <span className="pilot-kpi-label">
                          <AlertTriangle size={12} aria-hidden="true" />
                          Chưa thể phân công
                        </span>
                        <span className="pilot-kpi-value pilot-mono">
                          {plan.pending}
                        </span>
                        <span className="pilot-kpi-sub">
                          {plan.pending > 0
                            ? "Cần thêm thành viên đủ điều kiện"
                            : "Không có mẫu tồn đọng"}
                        </span>
                      </div>

                      <div className="pilot-kpi">
                        <span className="pilot-kpi-label">
                          <Users size={12} aria-hidden="true" />
                          Thành viên tham gia
                        </span>
                        <span className="pilot-kpi-value pilot-mono">
                          {planSummary.members.length}
                        </span>
                        <span className="pilot-kpi-sub">
                          Được phân bổ trong đợt này
                        </span>
                      </div>
                    </div>

                    {plan.pending > 0 && (
                      <div className="pilot-alert pilot-alert-warn">
                        <AlertTriangle size={15} aria-hidden="true" />
                        <div className="pilot-alert-body">
                          Còn <strong className="pilot-mono">{plan.pending}</strong> mẫu chưa thể ghép cặp tự động. Hãy kiểm tra lại trạng thái kích hoạt và vai trò của các thành viên.
                        </div>
                      </div>
                    )}

                    {planSummary.members.length > 0 && (
                      <div className="pilot-card">
                        <div className="pilot-card-head">
                          <h4 className="pilot-card-title">
                            <Users size={14} aria-hidden="true" />
                            <span>Phân bổ dự kiến theo thành viên</span>
                          </h4>
                        </div>
                        <div className="pilot-card-body">
                          <div className="pilot-member-pills">
                            {planSummary.members.map(([name, count]) => (
                              <span key={name} className="pilot-member-pill">
                                <span>{name}</span>
                                <strong className="pilot-mono">+{count}</strong>
                              </span>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}

                    {plan.rows.length === 0 ? (
                      <div className="pilot-empty">
                        <Inbox size={22} aria-hidden="true" />
                        <div className="pilot-empty-title">
                          {plan.pending > 0
                            ? "Chưa thể lập phương án cho các mẫu còn lại"
                            : "Không có mẫu chưa phân công"}
                        </div>
                        <div className="pilot-empty-sub">
                          {plan.pending > 0
                            ? "Vui lòng kích hoạt thêm thành viên hoặc kiểm tra phân quyền gán nhãn / duyệt."
                            : "Tất cả mẫu dữ liệu hiện tại đã được phân công đầy đủ."}
                        </div>
                      </div>
                    ) : (
                      <div className="pilot-table-wrap">
                        <table className="pilot-table">
                          <thead>
                            <tr>
                              <th>#</th>
                              <th>Mã ảnh</th>
                              <th>Quy trình</th>
                              <th>Người 1</th>
                              <th>Người 2</th>
                            </tr>
                          </thead>
                          <tbody>
                            {plan.rows.map((row, idx) => (
                              <tr key={row.id}>
                                <td className="pilot-mono">{idx + 1}</td>
                                <td className="pilot-mono">{row.id}</td>
                                <td>
                                  <span
                                    className={
                                      "pilot-badge" +
                                      (row.mode === "independent"
                                        ? " pilot-badge-accent"
                                        : "")
                                    }
                                  >
                                    {formatMode(row.mode)}
                                  </span>
                                </td>
                                <td>{row.a || "—"}</td>
                                <td>{row.b || "—"}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </>
                ) : null}
              </div>
            )}

            {/* ================= TAB 3: CALIBRATION & CONFLICT REVIEW ================= */}
            {activeTab === "decisions" && (
              <div
                id="pilot-panel-decisions"
                role="tabpanel"
                aria-labelledby="pilot-tab-decisions"
                className="pilot-body pilot-body-split"
              >
                <div className="pilot-decisions-toolbar">
                  <div className="pilot-filter-group">
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 4,
                        fontSize: 12,
                        color: "var(--pl-text-muted)",
                        marginRight: 2,
                      }}
                    >
                      <Filter size={13} aria-hidden="true" />
                      Quy trình:
                    </span>
                    <button
                      type="button"
                      className={`pilot-chip${modeFilter === "all" ? " is-active" : ""}`}
                      aria-pressed={modeFilter === "all"}
                      onClick={() => setModeFilter("all")}
                    >
                      Tất cả ({decisionStats.total})
                    </button>
                    <button
                      type="button"
                      className={`pilot-chip${
                        modeFilter === "independent" ? " is-active" : ""
                      }`}
                      aria-pressed={modeFilter === "independent"}
                      onClick={() => setModeFilter("independent")}
                    >
                      Hiệu chuẩn độc lập ({decisionStats.independent})
                    </button>
                    <button
                      type="button"
                      className={`pilot-chip${modeFilter === "two" ? " is-active" : ""}`}
                      aria-pressed={modeFilter === "two"}
                      onClick={() => setModeFilter("two")}
                    >
                      Hai bước ({decisionStats.total - decisionStats.independent})
                    </button>
                  </div>

                  <div className="pilot-filter-group">
                    <button
                      type="button"
                      className={`pilot-chip${
                        statusFilter === "pending" ? " is-active" : ""
                      }`}
                      aria-pressed={statusFilter === "pending"}
                      onClick={() =>
                        setStatusFilter((prev) =>
                          prev === "pending" ? "all" : "pending",
                        )
                      }
                    >
                      Chờ quyết định ({decisionStats.pending})
                    </button>
                    <button
                      type="button"
                      className={`pilot-chip${
                        statusFilter === "decided" ? " is-active" : ""
                      }`}
                      aria-pressed={statusFilter === "decided"}
                      onClick={() =>
                        setStatusFilter((prev) =>
                          prev === "decided" ? "all" : "decided",
                        )
                      }
                    >
                      Đã chốt ({decisionStats.decided})
                    </button>
                    <button
                      type="button"
                      className={`pilot-chip${onlyDiff ? " is-active" : ""}`}
                      aria-pressed={onlyDiff}
                      onClick={() => setOnlyDiff((prev) => !prev)}
                    >
                      Chỉ mẫu khác biệt
                    </button>

                    <div className="pilot-search-wrap">
                      <Search aria-hidden="true" />
                      <input
                        type="search"
                        className="pilot-input"
                        placeholder="Tìm mã ảnh, lô, người làm…"
                        aria-label="Tìm kiếm mẫu đối chiếu"
                        value={decisionSearch}
                        onChange={(e) => setDecisionSearch(e.target.value)}
                      />
                    </div>

                    <button
                      type="button"
                      className="pilot-btn pilot-btn-sm"
                      disabled={decisionsLoading}
                      onClick={() => {
                        setDecisionActionError(null);
                        setDecisionActionNotice(null);
                        setConfirmingDecisionId(null);
                        void loadDecisions();
                      }}
                    >
                      <RefreshCw
                        size={13}
                        className={decisionsLoading ? "pilot-spin" : undefined}
                        aria-hidden="true"
                      />
                      <span>Làm mới</span>
                    </button>
                  </div>
                </div>

                {decisionsError && (
                  <div style={{ padding: "12px 16px 0" }}>
                    <div className="pilot-alert pilot-alert-danger" role="alert">
                      <AlertCircle size={15} aria-hidden="true" />
                      <div className="pilot-alert-body">
                        <strong>Không thể tải danh sách đối chiếu:</strong> {decisionsError}
                      </div>
                      <button
                        type="button"
                        className="pilot-btn pilot-btn-sm"
                        onClick={() => void loadDecisions()}
                      >
                        Thử lại
                      </button>
                    </div>
                  </div>
                )}

                {decisionsLoading && decisions === null ? (
                  <div className="pilot-empty" style={{ flex: 1 }}>
                    <Loader2 size={20} className="pilot-spin" aria-hidden="true" />
                    <div className="pilot-empty-title">
                      Đang tải các cặp đã nộp đủ hai lượt…
                    </div>
                  </div>
                ) : filteredDecisions.length === 0 ? (
                  <div className="pilot-empty" style={{ flex: 1 }}>
                    <Inbox size={22} aria-hidden="true" />
                    <div className="pilot-empty-title">
                      {decisionStats.total === 0
                        ? "Chưa có cặp mẫu nào nộp đủ hai lượt"
                        : "Không có mẫu phù hợp với bộ lọc hiện tại"}
                    </div>
                    <div className="pilot-empty-sub">
                      {decisionStats.total === 0
                        ? "Chỉ các mẫu đã được cả hai người nộp hoàn chỉnh mới xuất hiện tại đây để hiệu chuẩn và xử lý xung đột."
                        : "Thử bỏ bớt bộ lọc quy trình, trạng thái hoặc từ khóa tìm kiếm."}
                    </div>
                    {decisionStats.total > 0 && (
                      <button
                        type="button"
                        className="pilot-btn pilot-btn-sm"
                        onClick={() => {
                          setModeFilter("all");
                          setStatusFilter("all");
                          setOnlyDiff(false);
                          setDecisionSearch("");
                        }}
                      >
                        Xóa bộ lọc
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="pilot-decisions-split">
                    <div
                      className="pilot-decisions-list"
                      role="listbox"
                      aria-label="Danh sách cặp mẫu đối chiếu"
                    >
                      {filteredDecisions.map((item) => {
                        const isSelected = activeDecisionItem?.id === item.id;
                        const diff = hasMeaningfulDifference(item);
                        return (
                          <button
                            key={item.id}
                            type="button"
                            role="option"
                            aria-selected={isSelected}
                            className={`pilot-list-item${isSelected ? " is-selected" : ""}`}
                            onClick={() => {
                              setSelectedDecisionId(item.id);
                              setDecisionActionError(null);
                              setDecisionActionNotice(null);
                              setConfirmingDecisionId(null);
                            }}
                          >
                            <div className="pilot-list-top">
                              <span className="pilot-list-id pilot-mono">
                                {item.id}
                              </span>
                              {item.decision ? (
                                <span className="pilot-badge pilot-badge-ok">
                                  <Lock size={10} aria-hidden="true" />
                                  {item.decision.choice === "merged"
                                    ? "Đã chốt · Ghép"
                                    : "Đã chốt"}
                                </span>
                              ) : (
                                <span className="pilot-badge pilot-badge-warn">
                                  Chờ chốt
                                </span>
                              )}
                            </div>

                            <div className="pilot-list-meta">
                              <span>
                                {item.a || "Trái"} vs {item.b || "Phải"}
                              </span>
                              <span className="pilot-mono">
                                {item.left.boxes.length} / {item.right.boxes.length} khung
                              </span>
                            </div>

                            <div className="pilot-list-meta">
                              <span
                                className={
                                  "pilot-badge" +
                                  (item.mode === "independent"
                                    ? " pilot-badge-accent"
                                    : "")
                                }
                              >
                                {formatMode(item.mode)}
                              </span>
                              {item.batch && (
                                <span className="pilot-mono">Lô {item.batch}</span>
                              )}
                              {diff && (
                                <span className="pilot-badge pilot-badge-warn">
                                  Khác biệt
                                </span>
                              )}
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    {activeDecisionItem && activeComparison && (() => {
                      const isPending = activeDecisionItem.decision === null;
                      const isMergeMode = isPending && activeDraft.choice === "merged";
                      const isLockedMerged =
                        activeDecisionItem.decision?.choice === "merged";
                      const leftPickedCount = activeDisplayPicks.filter(
                        ([s]) => s === "left",
                      ).length;
                      const rightPickedCount = activeDisplayPicks.filter(
                        ([s]) => s === "right",
                      ).length;
                      const isConfirming =
                        isPending && confirmingDecisionId === activeDecisionItem.id;
                      const isSubmitting =
                        decisionSubmittingId === activeDecisionItem.id;
                      const draftDiffMap = {
                        view:
                          activeDecisionItem.left.view.trim() !==
                          activeDecisionItem.right.view.trim(),
                        status:
                          activeDecisionItem.left.status.trim() !==
                          activeDecisionItem.right.status.trim(),
                        reason:
                          activeDecisionItem.left.reason.trim() !==
                          activeDecisionItem.right.reason.trim(),
                        notes:
                          activeDecisionItem.left.notes.trim() !==
                          activeDecisionItem.right.notes.trim(),
                      };

                      return (
                      <div className="pilot-decisions-detail">
                        <div className="pilot-detail-head">
                          <div className="pilot-detail-title-row">
                            <h3 className="pilot-detail-title pilot-mono">
                              {activeDecisionItem.id}
                            </h3>
                            <span
                              className={
                                "pilot-badge" +
                                (activeDecisionItem.mode === "independent"
                                  ? " pilot-badge-accent"
                                  : "")
                              }
                            >
                              {formatMode(activeDecisionItem.mode)}
                            </span>
                            {activeDecisionItem.batch && (
                              <span className="pilot-badge pilot-mono">
                                Lô {activeDecisionItem.batch}
                              </span>
                            )}
                            {activeDecisionItem.decision ? (
                              <span className="pilot-badge pilot-badge-ok">
                                <Lock size={11} aria-hidden="true" />
                                Đã chốt:{" "}
                                {activeDecisionItem.decision.choice === "merged"
                                  ? `Ghép khung (${
                                      activeDecisionItem.decision.picks?.length ?? 0
                                    } khung · nền ${
                                      activeDecisionItem.decision.base === "right"
                                        ? `Bên phải`
                                        : activeDecisionItem.decision.base === "left"
                                          ? `Bên trái`
                                          : "—"
                                    })`
                                  : activeDecisionItem.decision.choice === "left"
                                    ? `Bên trái (${activeDecisionItem.a})`
                                    : `Bên phải (${activeDecisionItem.b})`}
                              </span>
                            ) : (
                              <span className="pilot-badge pilot-badge-warn">
                                Chưa quyết định
                              </span>
                            )}
                          </div>
                        </div>

                        {decisionActionError && !isPending && (
                          <div className="pilot-alert pilot-alert-danger" role="alert">
                            <AlertCircle size={15} aria-hidden="true" />
                            <div className="pilot-alert-body">
                              {decisionActionError}
                            </div>
                          </div>
                        )}

                        {decisionActionNotice && (
                          <div className="pilot-alert pilot-alert-ok" role="status">
                            <CheckCircle2 size={15} aria-hidden="true" />
                            <div className="pilot-alert-body">
                              {decisionActionNotice}
                            </div>
                          </div>
                        )}

                        {/* Counts & draft metadata comparison summary */}
                        <div className="pilot-card">
                          <div className="pilot-card-head">
                            <h4 className="pilot-card-title">
                              <GitCompare size={14} aria-hidden="true" />
                              <span>Đối chiếu chi tiết giữa hai lượt</span>
                            </h4>
                            <span
                              className={
                                "pilot-badge pilot-mono" +
                                (activeComparison.hasDiff
                                  ? " pilot-badge-warn"
                                  : " pilot-badge-ok")
                              }
                            >
                              Trái {activeComparison.leftTotal} · Phải{" "}
                              {activeComparison.rightTotal}
                              {activeComparison.totalDiff !== 0
                                ? ` (Δ ${
                                    activeComparison.totalDiff > 0 ? "+" : ""
                                  }${activeComparison.totalDiff})`
                                : activeComparison.hasDiff
                                  ? " (Có khác biệt)"
                                  : " (Khớp hoàn toàn)"}
                            </span>
                          </div>
                          <div className="pilot-table-wrap" style={{ border: "none", borderRadius: 0, maxHeight: 240 }}>
                            <table className="pilot-table">
                              <thead>
                                <tr>
                                  <th>Nhóm thống kê</th>
                                  <th>Giá trị</th>
                                  <th className="is-num">
                                    Bên trái ({activeDecisionItem.a || "A"})
                                  </th>
                                  <th className="is-num">
                                    Bên phải ({activeDecisionItem.b || "B"})
                                  </th>
                                  <th className="is-num">Chênh lệch</th>
                                </tr>
                              </thead>
                              <tbody>
                                <tr
                                  className={
                                    activeComparison.totalDiff !== 0 ? "is-diff" : undefined
                                  }
                                >
                                  <td>
                                    <strong>Tổng khung</strong>
                                  </td>
                                  <td>Tất cả</td>
                                  <td className="is-num pilot-mono">
                                    <strong>{activeComparison.leftTotal}</strong>
                                  </td>
                                  <td className="is-num pilot-mono">
                                    <strong>{activeComparison.rightTotal}</strong>
                                  </td>
                                  <td className="is-num pilot-mono">
                                    {activeComparison.totalDiff > 0
                                      ? `+${activeComparison.totalDiff}`
                                      : activeComparison.totalDiff}
                                  </td>
                                </tr>

                                {activeComparison.draftFields.map((field) => (
                                  <tr
                                    key={`draft-${field.key}`}
                                    className={field.isDiff ? "is-diff" : undefined}
                                  >
                                    <td>Bản nháp</td>
                                    <td>{field.label}</td>
                                    <td className="is-num">{field.displayLeft}</td>
                                    <td className="is-num">{field.displayRight}</td>
                                    <td className="is-num">
                                      {field.isDiff ? "Khác" : "Khớp"}
                                    </td>
                                  </tr>
                                ))}

                                {activeComparison.byClass.map((row) => (
                                  <tr
                                    key={`cls-${row.key}`}
                                    className={row.diff !== 0 ? "is-diff" : undefined}
                                  >
                                    <td>Nhãn (cls)</td>
                                    <td className="pilot-mono">{row.key}</td>
                                    <td className="is-num pilot-mono">{row.leftVal}</td>
                                    <td className="is-num pilot-mono">{row.rightVal}</td>
                                    <td className="is-num pilot-mono">
                                      {row.diff > 0 ? `+${row.diff}` : row.diff}
                                    </td>
                                  </tr>
                                ))}

                                {activeComparison.bySide.map((row) => (
                                  <tr
                                    key={`side-${row.key}`}
                                    className={row.diff !== 0 ? "is-diff" : undefined}
                                  >
                                    <td>Mặt (side)</td>
                                    <td>{formatSide(row.key)}</td>
                                    <td className="is-num pilot-mono">{row.leftVal}</td>
                                    <td className="is-num pilot-mono">{row.rightVal}</td>
                                    <td className="is-num pilot-mono">
                                      {row.diff > 0 ? `+${row.diff}` : row.diff}
                                    </td>
                                  </tr>
                                ))}

                                {activeComparison.byDecision.map((row) => (
                                  <tr
                                    key={`dec-${row.key}`}
                                    className={row.diff !== 0 ? "is-diff" : undefined}
                                  >
                                    <td>Thao tác khung</td>
                                    <td>{formatBoxDecision(row.key)}</td>
                                    <td className="is-num pilot-mono">{row.leftVal}</td>
                                    <td className="is-num pilot-mono">{row.rightVal}</td>
                                    <td className="is-num pilot-mono">
                                      {row.diff > 0 ? `+${row.diff}` : row.diff}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>

                        {isMergeMode && (
                          <div className="pilot-merge-bar" role="status">
                            <div className="pilot-merge-bar-info">
                              <span className="pilot-badge pilot-badge-accent">
                                <Layers size={11} aria-hidden="true" />
                                Chế độ ghép từng khung
                              </span>
                              <span>
                                Bản nền:{" "}
                                <strong>
                                  {activeDraft.base === "left"
                                    ? `Bên trái (${activeDecisionItem.a || "Người 1"})`
                                    : `Bên phải (${activeDecisionItem.b || "Người 2"})`}
                                </strong>
                              </span>
                              <span className="pilot-mono">
                                Đã chọn {activeDisplayPicks.length} khung (Trái{" "}
                                {leftPickedCount} · Phải {rightPickedCount})
                              </span>
                            </div>
                            <button
                              type="button"
                              className="pilot-btn pilot-btn-sm"
                              disabled={isSubmitting}
                              onClick={resetMergePicksToBase}
                            >
                              <RefreshCw size={12} aria-hidden="true" />
                              <span>Chọn lại theo bản nền</span>
                            </button>
                          </div>
                        )}

                        {/* Side-by-side Draft cards */}
                        <div className="pilot-compare-grid">
                          {(
                            [
                              {
                                key: "left" as const,
                                title: "Bên trái",
                                actor: activeDecisionItem.a,
                                draft: activeDecisionItem.left,
                                pickedCount: leftPickedCount,
                              },
                              {
                                key: "right" as const,
                                title: "Bên phải",
                                actor: activeDecisionItem.b,
                                draft: activeDecisionItem.right,
                                pickedCount: rightPickedCount,
                              },
                            ] as const
                          ).map((side) => {
                            const isChosen =
                              activeDecisionItem.decision?.choice === side.key;
                            const isBaseSide =
                              (isLockedMerged &&
                                activeDecisionItem.decision?.base === side.key) ||
                              (isMergeMode && activeDraft.base === side.key);
                            const classCounts = countByField(
                              side.draft.boxes,
                              (b) => b.cls,
                            );
                            const showSelectionCol = isPending || isLockedMerged;
                            return (
                              <section
                                key={side.key}
                                className={`pilot-side-card${
                                  isChosen ? " is-chosen" : ""
                                }`}
                                aria-label={`${side.title} - ${side.actor}`}
                              >
                                <div className="pilot-side-head">
                                  <span className="pilot-side-label">
                                    <span>
                                      {side.title} · {side.actor || "—"}
                                    </span>
                                    {isChosen && (
                                      <span className="pilot-badge pilot-badge-ok">
                                        <Check size={10} aria-hidden="true" />
                                        Được chọn
                                      </span>
                                    )}
                                    {isBaseSide && (
                                      <span className="pilot-badge pilot-badge-info">
                                        Bản nền
                                      </span>
                                    )}
                                  </span>
                                  <div className="pilot-mini-counts">
                                    {(isMergeMode || isLockedMerged) && (
                                      <span className="pilot-badge pilot-badge-accent pilot-mono">
                                        Chọn {side.pickedCount}/{side.draft.boxes.length}
                                      </span>
                                    )}
                                    <span className="pilot-badge pilot-mono">
                                      {side.draft.boxes.length} khung
                                    </span>
                                    {side.draft.status && (
                                      <span className="pilot-badge pilot-badge-info">
                                        {formatStatus(side.draft.status)}
                                      </span>
                                    )}
                                  </div>
                                </div>

                                <div className="pilot-side-body">
                                  <div className="pilot-draft-meta">
                                    <div
                                      className={`pilot-draft-meta-item${
                                        draftDiffMap.view ? " is-diff" : ""
                                      }`}
                                    >
                                      <span className="pilot-draft-meta-label">
                                        Chế độ xem (view)
                                      </span>
                                      <span className="pilot-draft-meta-val pilot-mono">
                                        {side.draft.view.trim() || "—"}
                                      </span>
                                    </div>
                                    <div
                                      className={`pilot-draft-meta-item${
                                        draftDiffMap.status ? " is-diff" : ""
                                      }`}
                                    >
                                      <span className="pilot-draft-meta-label">
                                        Trạng thái (status)
                                      </span>
                                      <span className="pilot-draft-meta-val">
                                        {side.draft.status.trim()
                                          ? formatStatus(side.draft.status)
                                          : "—"}
                                      </span>
                                    </div>
                                    <div
                                      className={`pilot-draft-meta-item is-full${
                                        draftDiffMap.reason ? " is-diff" : ""
                                      }`}
                                    >
                                      <span className="pilot-draft-meta-label">
                                        Lý do bản nháp (reason)
                                      </span>
                                      <span className="pilot-draft-meta-val">
                                        {side.draft.reason.trim() || "—"}
                                      </span>
                                    </div>
                                  </div>

                                  {Object.keys(classCounts).length > 0 && (
                                    <div className="pilot-mini-counts">
                                      {Object.entries(classCounts).map(
                                        ([cls, cnt]) => (
                                          <span
                                            key={cls}
                                            className="pilot-badge pilot-mono"
                                          >
                                            {cls}: {cnt}
                                          </span>
                                        ),
                                      )}
                                    </div>
                                  )}

                                  {side.draft.boxes.length === 0 ? (
                                    <div className="pilot-notes-block pilot-notes-empty">
                                      Không có khung đối tượng nào.
                                    </div>
                                  ) : (
                                    <div
                                      className="pilot-table-wrap"
                                      style={{ maxHeight: 300 }}
                                    >
                                      <table className="pilot-table pilot-box-table">
                                        <thead>
                                          <tr>
                                            {showSelectionCol && (
                                              <th className="pilot-box-check-col">
                                                Chọn
                                              </th>
                                            )}
                                            <th>#</th>
                                            <th>Khung &amp; Định danh</th>
                                            <th>Tọa độ &amp; Thuộc tính</th>
                                          </tr>
                                        </thead>
                                        <tbody>
                                          {side.draft.boxes.map((box) => {
                                            const picked = isBoxPicked(
                                              activeDisplayPicks,
                                              side.key,
                                              box.originalIndex,
                                            );
                                            const rejected = isRejectedDecision(
                                              box.decision,
                                            );
                                            const rowClass = [
                                              picked
                                                ? isLockedMerged
                                                  ? "is-picked-locked"
                                                  : "is-picked"
                                                : "",
                                              rejected ? "is-rejected" : "",
                                            ]
                                              .filter(Boolean)
                                              .join(" ");
                                            const occHighlighted =
                                              box.occ === true ||
                                              (typeof box.occ === "number" &&
                                                box.occ > 0) ||
                                              (typeof box.occ === "string" &&
                                                !["false", "no", "none", "0"].includes(
                                                  box.occ.trim().toLowerCase(),
                                                ));
                                            const validState =
                                              box.valid === false ||
                                              (typeof box.valid === "string" &&
                                                ["false", "invalid", "no"].includes(
                                                  box.valid.trim().toLowerCase(),
                                                ))
                                                ? "is-danger"
                                                : box.valid === true ||
                                                    (typeof box.valid === "string" &&
                                                      ["true", "valid", "yes"].includes(
                                                        box.valid.trim().toLowerCase(),
                                                      ))
                                                  ? "is-ok"
                                                  : "";
                                            return (
                                              <tr
                                                key={`${side.key}-${box.originalIndex}`}
                                                className={rowClass || undefined}
                                              >
                                                {showSelectionCol && (
                                                  <td className="pilot-box-check-col">
                                                    {isPending ? (
                                                      <input
                                                        type="checkbox"
                                                        className="pilot-box-check"
                                                        checked={picked}
                                                        disabled={isSubmitting}
                                                        aria-label={`Chọn khung #${box.originalIndex} ${side.title} (${box.id || box.cls || "khung"})`}
                                                        onChange={() =>
                                                          handleToggleBoxPick(
                                                            side.key,
                                                            box.originalIndex,
                                                          )
                                                        }
                                                      />
                                                    ) : picked ? (
                                                      <span
                                                        className="pilot-badge pilot-badge-ok"
                                                        title="Khung được chọn trong bản ghép"
                                                        aria-label="Đã chọn"
                                                      >
                                                        <Check
                                                          size={10}
                                                          aria-hidden="true"
                                                        />
                                                      </span>
                                                    ) : (
                                                      <span
                                                        style={{
                                                          color: "var(--pl-text-muted)",
                                                        }}
                                                      >
                                                        —
                                                      </span>
                                                    )}
                                                  </td>
                                                )}
                                                <td className="pilot-mono">
                                                  #{box.originalIndex}
                                                </td>
                                                <td>
                                                  <div className="pilot-box-main">
                                                    <div className="pilot-box-top">
                                                      <strong className="pilot-mono">
                                                        {box.cls || "—"}
                                                      </strong>
                                                      <span className="pilot-badge">
                                                        {formatSide(box.side)}
                                                      </span>
                                                      <span
                                                        className={boxDecisionBadgeClass(
                                                          box.decision,
                                                        )}
                                                      >
                                                        {formatBoxDecision(box.decision)}
                                                      </span>
                                                    </div>
                                                    <div className="pilot-box-sub pilot-mono">
                                                      <span>
                                                        ID: {box.id.trim() || "—"}
                                                      </span>
                                                      <span>
                                                        {box.source !== null
                                                          ? `Nguồn #${box.source}`
                                                          : "Nguồn: null"}
                                                      </span>
                                                    </div>
                                                  </div>
                                                </td>
                                                <td>
                                                  <div className="pilot-box-main">
                                                    <div className="pilot-box-xy pilot-mono">
                                                      {formatCoords(box.xy)}
                                                    </div>
                                                    <div className="pilot-box-meta-row">
                                                      <span
                                                        className={`pilot-box-kv${
                                                          box.new === "true" ? " is-accent" : ""
                                                        }`}
                                                      >
                                                        Mới:{" "}
                                                        <strong>
                                                          {newLabel(box.new)}
                                                        </strong>
                                                      </span>
                                                      <span
                                                        className={`pilot-box-kv${
                                                          occHighlighted
                                                            ? " is-warn"
                                                            : ""
                                                        }`}
                                                      >
                                                        Che khuất:{" "}
                                                        <strong>
                                                          {formatOcc(box.occ)}
                                                        </strong>
                                                      </span>
                                                      <span
                                                        className={`pilot-box-kv${
                                                          validState
                                                            ? ` ${validState}`
                                                            : ""
                                                        }`}
                                                      >
                                                        Hợp lệ:{" "}
                                                        <strong>
                                                          {formatValid(box.valid)}
                                                        </strong>
                                                      </span>
                                                      <span
                                                        className={`pilot-box-kv pilot-mono${
                                                          box.match.trim()
                                                            ? " is-info"
                                                            : ""
                                                        }`}
                                                      >
                                                        Khớp:{" "}
                                                        <strong>
                                                          {box.match.trim() || "—"}
                                                        </strong>
                                                      </span>
                                                    </div>
                                                    <div className="pilot-box-note">
                                                      Ghi chú:{" "}
                                                      {box.notes.trim() || "—"}
                                                    </div>
                                                  </div>
                                                </td>
                                              </tr>
                                            );
                                          })}
                                        </tbody>
                                      </table>
                                    </div>
                                  )}

                                  <div>
                                    <div
                                      style={{
                                        fontSize: 11.5,
                                        fontWeight: 600,
                                        color: "var(--pl-text-muted)",
                                        marginBottom: 4,
                                      }}
                                    >
                                      Ghi chú bản nháp (notes)
                                    </div>
                                    <p
                                      className={
                                        "pilot-notes-block" +
                                        (!side.draft.notes.trim()
                                          ? " pilot-notes-empty"
                                          : "") +
                                        (draftDiffMap.notes ? " is-diff" : "")
                                      }
                                    >
                                      {side.draft.notes.trim() || "Không có ghi chú."}
                                    </p>
                                  </div>
                                </div>
                              </section>
                            );
                          })}
                        </div>

                        {/* Immutable decision view OR decision submission form */}
                        {activeDecisionItem.decision !== null ? (
                          <div
                            className="pilot-decision-box is-locked"
                            aria-label="Quyết định đã khóa"
                          >
                            <div className="pilot-decision-head">
                              <h4>
                                <Lock size={14} aria-hidden="true" />
                                <span>Quyết định quản trị đã khóa (bất biến)</span>
                              </h4>
                              <span className="pilot-badge pilot-badge-ok">
                                Không thể thay đổi
                              </span>
                            </div>
                            <dl className="pilot-locked-meta">
                              <dt>Phương án chọn:</dt>
                              <dd>
                                <strong>
                                  {activeDecisionItem.decision.choice === "merged"
                                    ? "Ghép từng khung"
                                    : activeDecisionItem.decision.choice === "left"
                                      ? `Bên trái (${activeDecisionItem.a})`
                                      : `Bên phải (${activeDecisionItem.b})`}
                                </strong>{" "}
                                <span className="pilot-mono">
                                  ({activeDecisionItem.decision.choice})
                                </span>
                              </dd>

                              {activeDecisionItem.decision.choice === "merged" && (
                                <>
                                  <dt>Bản nền (trường ngoài khung):</dt>
                                  <dd>
                                    <strong>
                                      {activeDecisionItem.decision.base === "right"
                                        ? `Bên phải (${activeDecisionItem.b})`
                                        : activeDecisionItem.decision.base === "left"
                                          ? `Bên trái (${activeDecisionItem.a})`
                                          : "—"}
                                    </strong>{" "}
                                    {activeDecisionItem.decision.base && (
                                      <span className="pilot-mono">
                                        ({activeDecisionItem.decision.base})
                                      </span>
                                    )}
                                  </dd>

                                  <dt>Khung đã chọn (picks):</dt>
                                  <dd>
                                    {(activeDecisionItem.decision.picks?.length ?? 0) ===
                                    0 ? (
                                      <span className="pilot-mono">
                                        0 khung (picks: [])
                                      </span>
                                    ) : (
                                      <div className="pilot-picks-list">
                                        {(
                                          activeDecisionItem.decision.picks ?? []
                                        ).map(([side, idx], pickIdx) => {
                                          const pickedBox = findDraftBox(
                                            activeDecisionItem,
                                            side,
                                            idx,
                                          );
                                          return (
                                            <span
                                              key={`${side}-${idx}-${pickIdx}`}
                                              className="pilot-badge pilot-badge-ok pilot-mono"
                                            >
                                              {side === "left" ? "Trái" : "Phải"} #
                                              {idx}
                                              {pickedBox
                                                ? ` · ${
                                                    pickedBox.id.trim() ||
                                                    pickedBox.cls ||
                                                    "khung"
                                                  }${
                                                    pickedBox.cls &&
                                                    pickedBox.id.trim()
                                                      ? ` (${pickedBox.cls})`
                                                      : ""
                                                  }`
                                                : ""}
                                            </span>
                                          );
                                        })}
                                      </div>
                                    )}
                                  </dd>
                                </>
                              )}

                              <dt>Lý do:</dt>
                              <dd>{activeDecisionItem.decision.reason}</dd>
                            </dl>
                          </div>
                        ) : (
                          <form
                            className="pilot-decision-box"
                            onSubmit={(e) => void handleSubmitDecision(e)}
                          >
                            <div className="pilot-decision-head">
                              <h4>
                                <ClipboardCheck size={14} aria-hidden="true" />
                                <span>Chốt quyết định cuối cùng</span>
                              </h4>
                              <span className="pilot-badge pilot-badge-warn">
                                Chưa chốt
                              </span>
                            </div>

                            <div
                              className="pilot-choice-row"
                              role="radiogroup"
                              aria-label="Chọn bản ghi cuối cùng"
                            >
                              <button
                                type="button"
                                role="radio"
                                aria-checked={activeDraft.choice === "left"}
                                className={`pilot-choice-card${
                                  activeDraft.choice === "left"
                                    ? " is-selected"
                                    : ""
                                }`}
                                disabled={isSubmitting}
                                onClick={() => selectDecisionChoice("left")}
                              >
                                <span className="pilot-choice-radio" aria-hidden="true" />
                                <span className="pilot-choice-info">
                                  <strong>
                                    Chọn bên trái · {activeDecisionItem.a || "Người 1"}
                                  </strong>
                                  <span className="pilot-mono">
                                    {activeDecisionItem.left.boxes.length} khung
                                  </span>
                                </span>
                              </button>

                              <button
                                type="button"
                                role="radio"
                                aria-checked={activeDraft.choice === "right"}
                                className={`pilot-choice-card${
                                  activeDraft.choice === "right"
                                    ? " is-selected"
                                    : ""
                                }`}
                                disabled={isSubmitting}
                                onClick={() => selectDecisionChoice("right")}
                              >
                                <span className="pilot-choice-radio" aria-hidden="true" />
                                <span className="pilot-choice-info">
                                  <strong>
                                    Chọn bên phải · {activeDecisionItem.b || "Người 2"}
                                  </strong>
                                  <span className="pilot-mono">
                                    {activeDecisionItem.right.boxes.length} khung
                                  </span>
                                </span>
                              </button>

                              <button
                                type="button"
                                role="radio"
                                aria-checked={activeDraft.choice === "merged"}
                                className={`pilot-choice-card${
                                  activeDraft.choice === "merged"
                                    ? " is-selected"
                                    : ""
                                }`}
                                disabled={isSubmitting}
                                onClick={() => selectDecisionChoice("merged")}
                              >
                                <span className="pilot-choice-radio" aria-hidden="true" />
                                <span className="pilot-choice-info">
                                  <strong>Ghép từng khung</strong>
                                  <span className="pilot-mono">
                                    {activeDraft.choice === "merged"
                                      ? `${activeDisplayPicks.length} khung (Trái ${leftPickedCount} · Phải ${rightPickedCount})`
                                      : "Chọn từng ô ở hai bên"}
                                  </span>
                                </span>
                              </button>
                            </div>

                            {isMergeMode && (
                              <div className="pilot-merge-config">
                                <div className="pilot-merge-config-head">
                                  <span className="pilot-merge-config-title">
                                    Bản nền (giữ view, lý do, trạng thái, ghi chú ngoài khung)
                                  </span>
                                  <button
                                    type="button"
                                    className="pilot-btn pilot-btn-sm"
                                    disabled={isSubmitting}
                                    onClick={resetMergePicksToBase}
                                  >
                                    <RefreshCw size={12} aria-hidden="true" />
                                    <span>Chọn lại theo bản nền</span>
                                  </button>
                                </div>

                                <div
                                  className="pilot-choice-row is-two-col"
                                  role="radiogroup"
                                  aria-label="Chọn bản nền cho quyết định ghép"
                                >
                                  <button
                                    type="button"
                                    role="radio"
                                    aria-checked={activeDraft.base === "left"}
                                    className={`pilot-choice-card${
                                      activeDraft.base === "left"
                                        ? " is-selected"
                                        : ""
                                    }`}
                                    disabled={isSubmitting}
                                    onClick={() => selectMergeBase("left")}
                                  >
                                    <span
                                      className="pilot-choice-radio"
                                      aria-hidden="true"
                                    />
                                    <span className="pilot-choice-info">
                                      <strong>
                                        Bản nền trái ·{" "}
                                        {activeDecisionItem.a || "Người 1"}
                                      </strong>
                                      <span className="pilot-mono">
                                        {leftPickedCount} khung đang chọn từ trái
                                      </span>
                                    </span>
                                  </button>

                                  <button
                                    type="button"
                                    role="radio"
                                    aria-checked={activeDraft.base === "right"}
                                    className={`pilot-choice-card${
                                      activeDraft.base === "right"
                                        ? " is-selected"
                                        : ""
                                    }`}
                                    disabled={isSubmitting}
                                    onClick={() => selectMergeBase("right")}
                                  >
                                    <span
                                      className="pilot-choice-radio"
                                      aria-hidden="true"
                                    />
                                    <span className="pilot-choice-info">
                                      <strong>
                                        Bản nền phải ·{" "}
                                        {activeDecisionItem.b || "Người 2"}
                                      </strong>
                                      <span className="pilot-mono">
                                        {rightPickedCount} khung đang chọn từ phải
                                      </span>
                                    </span>
                                  </button>
                                </div>

                                <div className="pilot-decision-hint">
                                  Đánh dấu ô chọn ở bảng hai bên (bao gồm cả đề xuất bị từ chối). Chọn khung trùng nguồn số hoặc trùng ID sẽ tự thay thế khung cũ; bỏ chọn thủ công được phép và máy chủ sẽ kiểm tra liên kết match cùng đủ quyết định đề xuất.
                                </div>

                                {activeMergeWarnings.length > 0 && (
                                  <div
                                    className="pilot-alert pilot-alert-warn"
                                    role="status"
                                  >
                                    <AlertTriangle size={15} aria-hidden="true" />
                                    <div className="pilot-alert-body">
                                      <strong>Lưu ý kiểm tra ghép khung:</strong>{" "}
                                      {activeMergeWarnings.join(" ")}
                                    </div>
                                  </div>
                                )}
                              </div>
                            )}

                            <div className="pilot-field">
                              <label htmlFor="pilot-decision-reason">
                                Lý do quyết định
                                <span className="pilot-field-required" aria-hidden="true">
                                  *
                                </span>
                              </label>
                              <textarea
                                id="pilot-decision-reason"
                                className="pilot-textarea"
                                required
                                placeholder="Nêu rõ lý do chọn phương án này (ví dụ: khung chính xác hơn, đủ đối tượng bị che khuất, đúng quy ước nhãn)…"
                                value={activeDraft.reason}
                                disabled={isSubmitting}
                                onChange={(e) => updateActiveReason(e.target.value)}
                              />
                            </div>

                            {decisionActionError && (
                              <div className="pilot-alert pilot-alert-danger" role="alert">
                                <AlertCircle size={15} aria-hidden="true" />
                                <div className="pilot-alert-body">
                                  {decisionActionError}
                                </div>
                              </div>
                            )}

                            {isConfirming ? (
                              <div
                                className="pilot-confirm-box"
                                role="region"
                                aria-label="Xác nhận chốt quyết định vĩnh viễn"
                              >
                                <div className="pilot-confirm-head">
                                  <AlertTriangle size={16} aria-hidden="true" />
                                  <div>
                                    <strong>
                                      Xác nhận chốt vĩnh viễn quyết định này?
                                    </strong>{" "}
                                    Thao tác này không thể hoàn tác sau khi lưu.
                                    <div style={{ marginTop: 4 }}>
                                      Phương án:{" "}
                                      <strong>
                                        {activeDraft.choice === "merged"
                                          ? `Ghép từng khung · ${activeDisplayPicks.length} khung (Trái ${leftPickedCount} · Phải ${rightPickedCount}) · Bản nền ${
                                              activeDraft.base === "right"
                                                ? `Bên phải (${activeDecisionItem.b || "Người 2"})`
                                                : `Bên trái (${activeDecisionItem.a || "Người 1"})`
                                            }`
                                          : activeDraft.choice === "left"
                                            ? `Bên trái (${activeDecisionItem.a || "Người 1"})`
                                            : `Bên phải (${activeDecisionItem.b || "Người 2"})`}
                                      </strong>
                                    </div>
                                  </div>
                                </div>
                                <div className="pilot-confirm-actions">
                                  <button
                                    type="button"
                                    className="pilot-btn pilot-btn-sm"
                                    disabled={isSubmitting}
                                    onClick={() => setConfirmingDecisionId(null)}
                                  >
                                    Quay lại
                                  </button>
                                  <button
                                    type="submit"
                                    className="pilot-btn pilot-btn-primary pilot-btn-sm"
                                    disabled={isSubmitting}
                                  >
                                    {isSubmitting ? (
                                      <Loader2
                                        size={14}
                                        className="pilot-spin"
                                        aria-hidden="true"
                                      />
                                    ) : (
                                      <Lock size={13} aria-hidden="true" />
                                    )}
                                    <span>
                                      {isSubmitting
                                        ? "Đang lưu…"
                                        : "Xác nhận chốt vĩnh viễn"}
                                    </span>
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div className="pilot-decision-actions">
                                <span className="pilot-decision-hint">
                                  <Lock size={12} aria-hidden="true" />
                                  Quyết định sau khi lưu sẽ bị khóa vĩnh viễn và không thể chỉnh sửa.
                                </span>
                                <button
                                  type="submit"
                                  className="pilot-btn pilot-btn-primary"
                                  disabled={
                                    isSubmitting ||
                                    (activeDraft.choice !== "left" &&
                                      activeDraft.choice !== "right" &&
                                      activeDraft.choice !== "merged") ||
                                    !activeDraft.reason.trim()
                                  }
                                >
                                  {isSubmitting ? (
                                    <Loader2
                                      size={14}
                                      className="pilot-spin"
                                      aria-hidden="true"
                                    />
                                  ) : (
                                    <CheckCircle2 size={14} aria-hidden="true" />
                                  )}
                                  <span>
                                    {isSubmitting
                                      ? "Đang lưu…"
                                      : "Chốt quyết định"}
                                  </span>
                                </button>
                              </div>
                            )}
                          </form>
                        )}
                      </div>
                      );
                    })()}
                  </div>
                )}
              </div>
            )}

            {/* ================= TAB 4: LOCKED SANDBOX JSON EXPORT ================= */}
            {activeTab === "locked" && (
              <div
                id="pilot-panel-locked"
                role="tabpanel"
                aria-labelledby="pilot-tab-locked"
                className="pilot-body"
              >
                <div className="pilot-export-hero">
                  <div className="pilot-export-copy">
                    <h3>
                      <Lock size={16} aria-hidden="true" />
                      <span>Xuất JSON thử nghiệm đã khóa (Sandbox)</span>
                    </h3>
                    <p>
                      Tải về tệp JSON tổng hợp kết quả thử nghiệm đã khóa sau khi toàn bộ mẫu đã hoàn tất hai lượt và tất cả quyết định xung đột đã được chốt.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="pilot-btn pilot-btn-primary"
                    disabled={lockedLoading}
                    onClick={() => void handleDownloadLocked()}
                  >
                    {lockedLoading ? (
                      <Loader2 size={14} className="pilot-spin" aria-hidden="true" />
                    ) : (
                      <Download size={14} aria-hidden="true" />
                    )}
                    <span>
                      {lockedLoading
                        ? "Đang tải tệp khóa…"
                        : "Tải xuống JSON đã khóa"}
                    </span>
                  </button>
                </div>

                {decisions !== null && decisionStats.pending > 0 && (
                  <div className="pilot-alert pilot-alert-warn">
                    <AlertTriangle size={15} aria-hidden="true" />
                    <div className="pilot-alert-body">
                      Hiện vẫn còn{" "}
                      <strong className="pilot-mono">{decisionStats.pending}</strong>{" "}
                      cặp mẫu chờ chốt quyết định trong mục{" "}
                      <strong>Hiệu chuẩn &amp; Xung đột</strong>. Máy chủ có thể từ chối xuất cho đến khi hoàn tất.
                    </div>
                    <button
                      type="button"
                      className="pilot-btn pilot-btn-sm"
                      onClick={() => setActiveTab("decisions")}
                    >
                      Đi tới Hiệu chuẩn
                    </button>
                  </div>
                )}

                {lockedError && (
                  <div className="pilot-alert pilot-alert-danger" role="alert">
                    <AlertCircle size={15} aria-hidden="true" />
                    <div className="pilot-alert-body">
                      <strong>Chưa thể xuất dữ liệu khóa:</strong> {lockedError}
                    </div>
                  </div>
                )}

                {lockedMeta && (
                  <div className="pilot-card">
                    <div className="pilot-card-head">
                      <h4 className="pilot-card-title">
                        <CheckCircle2 size={14} aria-hidden="true" />
                        <span>Đã tải xuống tệp JSON khóa</span>
                      </h4>
                      <div className="pilot-header-actions">
                        <button
                          type="button"
                          className="pilot-btn pilot-btn-sm"
                          onClick={() =>
                            triggerJsonDownload(
                              lockedMeta.jsonText,
                              lockedMeta.filename,
                            )
                          }
                        >
                          <Download size={13} aria-hidden="true" />
                          <span>Tải lại tệp</span>
                        </button>
                        <button
                          type="button"
                          className="pilot-btn pilot-btn-sm"
                          onClick={() => void handleCopyLockedJson()}
                        >
                          {copiedLockedJson ? (
                            <Check size={13} aria-hidden="true" />
                          ) : (
                            <Copy size={13} aria-hidden="true" />
                          )}
                          <span>
                            {copiedLockedJson ? "Đã sao chép" : "Sao chép JSON"}
                          </span>
                        </button>
                        <button
                          type="button"
                          className="pilot-btn pilot-btn-sm"
                          onClick={() => setShowLockedPreview((prev) => !prev)}
                        >
                          {showLockedPreview ? (
                            <ChevronUp size={13} aria-hidden="true" />
                          ) : (
                            <ChevronDown size={13} aria-hidden="true" />
                          )}
                          <span>
                            {showLockedPreview ? "Ẩn xem trước" : "Xem trước JSON"}
                          </span>
                        </button>
                      </div>
                    </div>
                    <div className="pilot-card-body">
                      <div className="pilot-kpi-grid">
                        <div className="pilot-kpi">
                          <span className="pilot-kpi-label">Tên tệp</span>
                          <span
                            className="pilot-mono"
                            style={{ fontSize: 12.5, fontWeight: 600, overflowWrap: "anywhere" }}
                          >
                            {lockedMeta.filename}
                          </span>
                        </div>
                        <div className="pilot-kpi">
                          <span className="pilot-kpi-label">Dung lượng</span>
                          <span className="pilot-kpi-value pilot-mono">
                            {formatBytes(lockedMeta.bytes)}
                          </span>
                        </div>
                        <div className="pilot-kpi">
                          <span className="pilot-kpi-label">Thời điểm xuất</span>
                          <span className="pilot-kpi-value pilot-mono">
                            {formatTime(lockedMeta.at)}
                          </span>
                        </div>
                        {lockedMeta.recordCount !== null && (
                          <div className="pilot-kpi">
                            <span className="pilot-kpi-label">Số bản ghi</span>
                            <span className="pilot-kpi-value pilot-mono">
                              {lockedMeta.recordCount}
                            </span>
                          </div>
                        )}
                      </div>

                      {showLockedPreview && (
                        <pre className="pilot-json-preview pilot-mono">
                          {lockedMeta.jsonText}
                        </pre>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

export default Pilot;
