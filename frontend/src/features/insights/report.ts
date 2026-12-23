export type Stage = "unassigned" | "todo" | "draft" | "review" | "done";

export interface InsightRow {
  id: string;
  mode: string;
  batch: string;
  a: string;
  b: string;
  stage: Stage;
  version: string;
  images: number;
  run: string | null;
}

interface InsightMember {
  name: string;
  submitted: number;
  seconds: number;
}

interface ComparisonSide {
  status: string;
  counts: Record<string, number>;
}

export interface InsightComparison {
  id: string;
  left: ComparisonSide;
  right: ComparisonSide;
}

interface InsightAuditEntry {
  at: number;
  actor: string;
  action: string;
  target: string;
}

export interface InsightsPayload {
  project: string;
  rows: InsightRow[];
  members: InsightMember[];
  decisions: Record<string, number>;
  comparisons: InsightComparison[];
  audit: InsightAuditEntry[];
}

export type AdminTab =
  "progress" | "review" | "operations" | "comparisons" | "audit" | "export";

export type RowSortKey = "id" | "batch" | "stage" | "version" | "images";

export type MemberSortKey = "name" | "submitted" | "seconds" | "avg";

export type SortDir = "asc" | "desc";

export interface ReleaseDownloadState {
  filename: string;
  bytes: number;
  at: Date;
  jsonText: string;
}

export const STAGE_ORDER: readonly Stage[] = [
  "unassigned",
  "todo",
  "draft",
  "review",
  "done",
];

export const STAGE_LABEL: Record<Stage, string> = {
  unassigned: "Chưa phân công",
  todo: "Chờ thực hiện",
  draft: "Bản nháp",
  review: "Chờ duyệt",
  done: "Hoàn tất",
};

export const STAGE_RANK: Record<Stage, number> = {
  unassigned: 0,
  todo: 1,
  draft: 2,
  review: 3,
  done: 4,
};

const COMPLETE_STATUSES = new Set([
  "done",
  "complete",
  "completed",
  "finished",
  "submitted",
]);

const DECISION_LABELS: Record<string, string> = {
  accept: "Chấp nhận",
  accepted: "Chấp nhận",
  approve: "Phê duyệt",
  approved: "Phê duyệt",
  reject: "Từ chối",
  rejected: "Từ chối",
  edit: "Chỉnh sửa",
  edited: "Chỉnh sửa",
  modified: "Chỉnh sửa",
  override: "Ghi đè thủ công",
  overridden: "Ghi đè thủ công",
  manual: "Vẽ thủ công",
  pending: "Chờ xử lý",
  skip: "Bỏ qua",
  skipped: "Bỏ qua",
  keep: "Giữ nguyên",
  kept: "Giữ nguyên",
  unchanged: "Giữ nguyên",
  dismiss: "Bỏ qua gợi ý",
  dismissed: "Bỏ qua gợi ý",
  added: "Thêm mới",
  deleted: "Đã xóa",
};

const MODE_LABELS: Record<string, string> = {
  independent: "Độc lập",
  assisted: "Có gợi ý",
  two: "Hai bước",
  two_step: "Hai bước",
  "two-step": "Hai bước",
  review: "Hai bước",
  blank: "Trống",
  empty: "Trống",
  manual: "Thủ công",
};

const STATUS_LABELS: Record<string, string> = {
  done: "Hoàn tất",
  complete: "Hoàn tất",
  completed: "Hoàn tất",
  finished: "Hoàn tất",
  submitted: "Đã nộp",
  draft: "Bản nháp",
  todo: "Chờ thực hiện",
  review: "Chờ duyệt",
  pending: "Chờ xử lý",
  unassigned: "Chưa phân công",
};

const ACTION_LABELS: Record<string, string> = {
  assign: "Giao việc",
  reassign: "Điều chuyển",
  submit: "Nộp bài",
  save: "Lưu nháp",
  review: "Duyệt",
  approve: "Phê duyệt",
  reject: "Từ chối",
  login: "Đăng nhập",
  logout: "Đăng xuất",
  invite: "Tạo mã mời",
  join: "Kích hoạt tài khoản",
  lock: "Khóa tài khoản",
  unlock: "Mở khóa tài khoản",
  toggle: "Đổi trạng thái tài khoản",
  release: "Xuất dữ liệu",
  export: "Xuất dữ liệu",
};

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}

function asNullableString(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const text = asString(value).trim();
  return text.length > 0 ? text : null;
}

function asNumber(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function asStage(value: unknown): Stage {
  if (typeof value === "string") {
    const lower = value.trim().toLowerCase();
    if (
      lower === "unassigned" ||
      lower === "todo" ||
      lower === "draft" ||
      lower === "review" ||
      lower === "done"
    ) {
      return lower;
    }
  }
  return "unassigned";
}

function asNumberRecord(value: unknown): Record<string, number> {
  if (!isRecord(value)) return {};
  const result: Record<string, number> = {};
  for (const [k, v] of Object.entries(value)) {
    const num = asNumber(v);
    result[k] = num;
  }
  return result;
}

export function normalizeInsights(raw: unknown): InsightsPayload {
  if (!isRecord(raw)) {
    throw new Error("Dữ liệu báo cáo không đúng định dạng.");
  }

  const rowsRaw = Array.isArray(raw.rows) ? raw.rows : [];
  const rows: InsightRow[] = rowsRaw.filter(isRecord).map((r) => ({
    id: asString(r.id),
    mode: asString(r.mode),
    batch: asString(r.batch),
    a: asString(r.a),
    b: asString(r.b),
    stage: asStage(r.stage),
    version: asString(r.version),
    images: Math.max(0, asNumber(r.images)),
    run: asNullableString(r.run),
  }));

  const membersRaw = Array.isArray(raw.members) ? raw.members : [];
  const members: InsightMember[] = membersRaw.filter(isRecord).map((m) => ({
    name: asString(m.name),
    submitted: Math.max(0, asNumber(m.submitted)),
    seconds: Math.max(0, asNumber(m.seconds)),
  }));

  const decisions = asNumberRecord(raw.decisions);

  const comparisonsRaw = Array.isArray(raw.comparisons) ? raw.comparisons : [];
  const comparisons: InsightComparison[] = comparisonsRaw
    .filter(isRecord)
    .map((c) => {
      const leftRaw = isRecord(c.left) ? c.left : {};
      const rightRaw = isRecord(c.right) ? c.right : {};
      return {
        id: asString(c.id),
        left: {
          status: asString(leftRaw.status),
          counts: asNumberRecord(leftRaw.counts),
        },
        right: {
          status: asString(rightRaw.status),
          counts: asNumberRecord(rightRaw.counts),
        },
      };
    });

  const auditRaw = Array.isArray(raw.audit) ? raw.audit : [];
  const audit: InsightAuditEntry[] = auditRaw.filter(isRecord).map((a) => ({
    at: asNumber(a.at),
    actor: asString(a.actor),
    action: asString(a.action),
    target: asString(a.target),
  }));

  return {
    project: asString(raw.project),
    rows,
    members,
    decisions,
    comparisons,
    audit,
  };
}

export function isSideComplete(status: string): boolean {
  return COMPLETE_STATUSES.has(status.trim().toLowerCase());
}

export function formatDuration(totalSeconds: number): string {
  const sec = Math.max(0, Math.round(totalSeconds));
  if (sec === 0) return "0 giây";
  const hours = Math.floor(sec / 3600);
  const minutes = Math.floor((sec % 3600) / 60);
  const seconds = sec % 60;
  const parts: string[] = [];
  if (hours > 0) parts.push(`${hours}g`);
  if (minutes > 0) parts.push(`${minutes}p`);
  if (seconds > 0 || parts.length === 0) parts.push(`${seconds}s`);
  return parts.join(" ");
}

export function formatUnixSeconds(unixSeconds: number): string {
  if (!Number.isFinite(unixSeconds) || unixSeconds <= 0) return "—";
  const date = new Date(unixSeconds * 1000);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("vi-VN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(date);
}

export function formatTimeShort(date: Date): string {
  return new Intl.DateTimeFormat("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(date);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function slugifyFilePart(input: string): string {
  const cleaned = input
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
  return cleaned || "pilot";
}

export function makeTimestampSlug(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(
    date.getDate(),
  )}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;
}

export function triggerJsonBlobDownload(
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

export function formatDecisionLabel(key: string): string {
  return DECISION_LABELS[key.trim().toLowerCase()] ?? key;
}

export function formatModeLabel(mode: string): string {
  if (!mode) return "";
  return MODE_LABELS[mode.trim().toLowerCase()] ?? mode;
}

export function formatStatusLabel(status: string): string {
  if (!status) return "—";
  return STATUS_LABELS[status.trim().toLowerCase()] ?? status;
}

export function formatActionLabel(action: string): string {
  if (!action) return "—";
  return ACTION_LABELS[action.trim().toLowerCase()] ?? action;
}
