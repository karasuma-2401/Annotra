export type WorkflowEvent = {
  at: number;
  actor: string;
  action: string;
  reason: string;
  rev: number;
  step: number;
};

export type WorkflowState = {
  token: string;
  actions: string[];
  history: WorkflowEvent[];
  notice: string;
};

type ActionTone = "primary" | "warn" | "danger" | "neutral";

type ActionMeta = {
  label: string;
  description: string;
  tone: ActionTone;
  reasonRequired: boolean;
  destructiveStep2: boolean;
  confirmWarning?: string;
  confirmCheckLabel?: string;
  submitLabel: string;
};

export const WORKFLOW_ACTIONS: Record<string, ActionMeta> = {
  recall: {
    label: "Thu hồi",
    description:
      "Thu hồi lượt vừa nộp để tiếp tục chỉnh sửa. Lý do là tùy chọn.",
    tone: "neutral",
    reasonRequired: false,
    destructiveStep2: false,
    submitLabel: "Xác nhận thu hồi",
  },
  return: {
    label: "Trả về sửa",
    description:
      "Trả mẫu về bước 1 để người gán chỉnh sửa lại trước khi duyệt tiếp.",
    tone: "danger",
    reasonRequired: true,
    destructiveStep2: true,
    confirmWarning:
      "Thao tác này sẽ hủy hiệu lực kết quả bước 2 hiện tại để trả mẫu về bước 1 chỉnh sửa.",
    confirmCheckLabel:
      "Tôi hiểu bước 2 hiện tại sẽ bị hủy hiệu lực và xác nhận trả về sửa.",
    submitLabel: "Xác nhận trả về sửa",
  },
  request: {
    label: "Yêu cầu mở khóa",
    description:
      "Gửi yêu cầu mở khóa tới quản trị viên kèm lý do cần chỉnh sửa mẫu này.",
    tone: "primary",
    reasonRequired: true,
    destructiveStep2: false,
    submitLabel: "Gửi yêu cầu mở khóa",
  },
  reopen1: {
    label: "Mở lại bước 1",
    description:
      "Quản trị viên mở lại bước 1 để người gán chỉnh sửa trực tiếp.",
    tone: "danger",
    reasonRequired: true,
    destructiveStep2: true,
    confirmWarning:
      "Mở lại bước 1 sẽ hủy hiệu lực kết quả bước 2 hiện tại để gán lại từ bước 1.",
    confirmCheckLabel:
      "Tôi hiểu bước 2 hiện tại sẽ bị hủy hiệu lực và xác nhận mở lại bước 1.",
    submitLabel: "Xác nhận mở lại bước 1",
  },
  reopen2: {
    label: "Mở lại bước 2",
    description:
      "Quản trị viên mở lại bước 2 để người duyệt chỉnh sửa lại kết quả.",
    tone: "warn",
    reasonRequired: true,
    destructiveStep2: false,
    submitLabel: "Xác nhận mở lại bước 2",
  },
  fork1: {
    label: "Tạo phiên bản mới từ bước 1",
    description:
      "Tạo phiên bản mới từ bước 1 cho quyết định đã chốt. Phiên bản cũ đã chốt vẫn được lưu giữ nguyên vẹn.",
    tone: "danger",
    reasonRequired: true,
    destructiveStep2: true,
    confirmWarning:
      "Phiên bản cũ đã chốt được bảo toàn, nhưng bước 2 ở phiên bản mới sẽ bị hủy hiệu lực để làm lại từ bước 1.",
    confirmCheckLabel:
      "Tôi hiểu bước 2 ở phiên bản mới sẽ bị hủy hiệu lực (bản cũ vẫn được giữ) và xác nhận tiếp tục.",
    submitLabel: "Xác nhận tạo phiên bản từ bước 1",
  },
  fork2: {
    label: "Tạo phiên bản mới từ bước 2",
    description:
      "Tạo phiên bản mới từ bước 2 cho quyết định đã chốt để duyệt lại. Phiên bản cũ đã chốt vẫn được lưu giữ nguyên vẹn.",
    tone: "primary",
    reasonRequired: true,
    destructiveStep2: false,
    submitLabel: "Tạo phiên bản từ bước 2",
  },
  deny: {
    label: "Từ chối yêu cầu",
    description:
      "Từ chối yêu cầu mở khóa hiện tại và giữ nguyên trạng thái mẫu.",
    tone: "danger",
    reasonRequired: true,
    destructiveStep2: false,
    submitLabel: "Xác nhận từ chối yêu cầu",
  },
};

export const HISTORY_LABELS: Record<string, string> = {
  ...Object.fromEntries(
    Object.entries(WORKFLOW_ACTIONS).map(([k, v]) => [k, v.label]),
  ),
  draft: "Nháp",
  resolve: "Chốt quyết định",
  submit: "Nộp bài",
  submit1: "Nộp bước 1",
  submit2: "Nộp bước 2",
  seal: "Chốt phiên bản",
  transfer: "Chuyển giao",
  assign: "Phân công",
  start: "Bắt đầu",
  create: "Khởi tạo",
};

export function historyTone(action: string): ActionTone {
  if (action in WORKFLOW_ACTIONS) return WORKFLOW_ACTIONS[action].tone;
  if (
    action === "seal" ||
    action === "resolve" ||
    action.startsWith("submit")
  ) {
    return "primary";
  }
  return "neutral";
}

export function formatUnixTime(at: number, withSeconds = false): string {
  if (!Number.isFinite(at) || at <= 0) return "—";
  const date = new Date(at * 1000);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    ...(withSeconds ? { second: "2-digit" } : {}),
    hour12: false,
  }).format(date);
}

export function formatStep(step: number): string {
  if (!Number.isFinite(step) || step <= 0) return "";
  return `Bước ${step}`;
}
