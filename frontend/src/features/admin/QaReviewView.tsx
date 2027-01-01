import { useState } from "react";
import {
  ShieldCheck,
  Eye,
  CheckCircle2,
  CornerUpLeft,
  MessageSquare,
  AlertTriangle,
  Loader2,
  RefreshCw,
} from "lucide-react";
import { useLocale } from "../../shared/i18n";
import { type QaQueueItem, type QaQueueResponse } from "../projects/types";

const RETURN_REASONS = [
  "Thiếu đối tượng",
  "Sai lớp nhãn",
  "Khung lệch biên",
  "Ảnh mờ / không đạt",
];

type QaFilter =
  | "all"
  | "pending_review"
  | "needs_rework"
  | "open_comments"
  | "low_iaa"
  | "approved";

export function QaReviewView({
  queue,
  loading,
  busy,
  onReload,
  onOpenSample,
  onApprove,
  onReturn,
}: {
  queue: QaQueueResponse | null;
  loading: boolean;
  busy: boolean;
  onReload: () => void;
  onOpenSample: (sampleId: string) => void;
  onApprove: (item: QaQueueItem) => void;
  onReturn: (item: QaQueueItem, reason: string) => void;
}) {
  const { lang } = useLocale();
  const [filter, setFilter] = useState<QaFilter>("all");
  const [returningId, setReturningId] = useState("");
  const [customReason, setCustomReason] = useState("");

  if (loading && !queue) {
    return (
      <section className="pro-hub">
        <div className="table-empty">
          <Loader2 size={16} className="rp-spin" />
          <p>{lang === "en" ? "Loading QA Queue…" : "Đang tải hàng đợi QA…"}</p>
        </div>
      </section>
    );
  }

  if (!queue) return null;

  const items = queue.items.filter((it) => {
    if (filter === "all") return true;
    if (filter === "pending_review") return it.qa_state === "pending_review";
    if (filter === "needs_rework") return it.qa_state === "needs_rework";
    if (filter === "approved") return it.qa_state === "approved";
    if (filter === "open_comments") return it.open_comments > 0;
    if (filter === "low_iaa")
      return queue.supports_iaa && it.iaa_score !== null && it.iaa_score < 0.7;
    return true;
  });

  const filters: { id: QaFilter; label: string; count: number }[] = [
    {
      id: "all",
      label: lang === "en" ? "All" : "Tất cả",
      count: queue.counts.total,
    },
    {
      id: "pending_review",
      label: lang === "en" ? "Pending QA" : "Chờ duyệt QA",
      count: queue.counts.pending_review,
    },
    {
      id: "needs_rework",
      label: lang === "en" ? "Needs rework" : "Cần sửa lại",
      count: queue.counts.needs_rework,
    },
    {
      id: "open_comments",
      label: lang === "en" ? "Open comments" : "Có ghi chú mở",
      count: queue.counts.open_comments,
    },
    ...(queue.supports_iaa
      ? [
          {
            id: "low_iaa" as const,
            label: "IAA < 70%",
            count: queue.counts.low_iaa,
          },
        ]
      : []),
    {
      id: "approved",
      label: lang === "en" ? "Approved" : "Đã duyệt QA",
      count: queue.counts.approved,
    },
  ];

  const qaBadgeLabel: Record<QaQueueItem["qa_state"], string> = {
    approved: lang === "en" ? "QA Approved" : "Đã duyệt QA",
    needs_rework: lang === "en" ? "Needs rework" : "Cần sửa lại",
    pending_review: lang === "en" ? "Pending QA" : "Chờ duyệt QA",
    draft: lang === "en" ? "In progress" : "Đang làm",
    todo: lang === "en" ? "Assigned" : "Đã giao",
    unassigned: lang === "en" ? "Unassigned" : "Chưa giao",
  };

  return (
    <section className="pro-hub" aria-label="Hàng đợi duyệt QA">
      <div className="pro-hub-head">
        <div>
          <h1>
            <ShieldCheck size={18} aria-hidden="true" />{" "}
            {lang === "en" ? "QA Review Queue" : "Hàng đợi duyệt QA"}
          </h1>
          <small>
            {queue.supports_iaa
              ? lang === "en"
                ? "Consensus (IAA) workflow active — showing agreement scores alongside comments and rework flags."
                : "Quy trình Độc lập (IAA) đang bật — hỗ trợ lọc mẫu IAA thấp, ghi chú mở và duyệt nhanh."
              : lang === "en"
                ? `Workflow: ${queue.workflow} — inspect completed samples, resolve pinned comments, approve or return with 1 click.`
                : `Quy trình hiện tại: ${queue.workflow === "single" ? "1 bước" : "2 bước"} — kiểm tra nhanh mẫu đã làm, duyệt hoặc trả lại kèm lý do.`}
          </small>
        </div>
        <button
          type="button"
          className="proj-btn is-sm"
          disabled={loading}
          onClick={onReload}
        >
          <RefreshCw size={13} className={loading ? "rp-spin" : undefined} />
          <span>{lang === "en" ? "Refresh" : "Làm mới"}</span>
        </button>
      </div>

      <div
        className="qa-filter-pills"
        role="tablist"
        aria-label="Bộ lọc hàng đợi QA"
      >
        {filters.map((f) => (
          <button
            key={f.id}
            type="button"
            role="tab"
            aria-selected={filter === f.id}
            className={"qa-pill" + (filter === f.id ? " is-active" : "")}
            onClick={() => setFilter(f.id)}
          >
            <span>{f.label}</span>
            <strong>{f.count}</strong>
          </button>
        ))}
      </div>

      {items.length === 0 ? (
        <div className="trash-empty">
          {lang === "en"
            ? "No samples match this QA filter."
            : "Không có mẫu nào thuộc bộ lọc QA này."}
        </div>
      ) : (
        <div className="qa-list">
          {items.map((item) => (
            <article key={item.id} className="qa-row">
              <div className="qa-row-main">
                <div className="qa-row-top">
                  <strong className="trash-mono">{item.id}</strong>
                  <span className={`qa-state-pill is-${item.qa_state}`}>
                    {qaBadgeLabel[item.qa_state]}
                  </span>
                  <span className="qa-meta-pill">{item.box_count} khung</span>
                  {item.open_comments > 0 && (
                    <span className="qa-meta-pill is-warn">
                      <MessageSquare size={11} aria-hidden="true" />
                      {item.open_comments} ghi chú mở
                    </span>
                  )}
                  {queue.supports_iaa && item.iaa_score !== null && (
                    <span
                      className={
                        "qa-meta-pill" +
                        (item.iaa_score < 0.7 ? " is-danger" : " is-ok")
                      }
                    >
                      {item.iaa_score < 0.7 && (
                        <AlertTriangle size={11} aria-hidden="true" />
                      )}
                      IAA {Math.round(item.iaa_score * 100)}%
                    </span>
                  )}
                </div>
                <div className="qa-row-sub">
                  <span>
                    Phân công: <strong>{item.a || "—"}</strong>
                    {item.b ? ` → ${item.b}` : ""}
                  </span>
                  {item.tags.length > 0 && (
                    <span className="qa-tag-list">
                      {item.tags.map((tg) => (
                        <span key={tg} className="qa-tag">
                          #{tg}
                        </span>
                      ))}
                    </span>
                  )}
                </div>

                {returningId === item.id && (
                  <div className="qa-return-box">
                    <div className="qa-reason-chips">
                      {RETURN_REASONS.map((r) => (
                        <button
                          key={r}
                          type="button"
                          className="qa-reason-chip"
                          disabled={busy}
                          onClick={() => {
                            onReturn(item, r);
                            setReturningId("");
                            setCustomReason("");
                          }}
                        >
                          {r}
                        </button>
                      ))}
                    </div>
                    <div className="qa-reason-input-row">
                      <input
                        type="text"
                        aria-label="Lý do trả lại tùy chỉnh"
                        placeholder="Hoặc nhập lý do trả lại cụ thể…"
                        value={customReason}
                        onChange={(e) => setCustomReason(e.target.value)}
                      />
                      <button
                        type="button"
                        className="proj-btn is-sm is-danger"
                        disabled={busy || !customReason.trim()}
                        onClick={() => {
                          onReturn(item, customReason.trim());
                          setReturningId("");
                          setCustomReason("");
                        }}
                      >
                        Gửi trả lại
                      </button>
                      <button
                        type="button"
                        className="proj-btn is-sm"
                        onClick={() => {
                          setReturningId("");
                          setCustomReason("");
                        }}
                      >
                        Hủy
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="qa-row-actions">
                <button
                  type="button"
                  className="proj-btn is-sm"
                  disabled={busy}
                  onClick={() => onOpenSample(item.id)}
                >
                  <Eye size={13} />
                  <span>Mở Editor</span>
                </button>
                <button
                  type="button"
                  className="proj-btn is-sm is-primary"
                  disabled={busy || item.qa_state === "approved"}
                  onClick={() => onApprove(item)}
                >
                  <CheckCircle2 size={13} />
                  <span>Duyệt QA</span>
                </button>
                <button
                  type="button"
                  className="proj-btn is-sm"
                  disabled={busy}
                  onClick={() =>
                    setReturningId(returningId === item.id ? "" : item.id)
                  }
                >
                  <CornerUpLeft size={13} />
                  <span>Trả lại</span>
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
