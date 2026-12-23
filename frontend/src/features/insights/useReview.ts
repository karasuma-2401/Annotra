import { type Stage, type InsightsPayload } from "./report";
import { useState, useMemo } from "react";

export function useReview(rows: InsightsPayload["rows"]) {
  const [reviewStageFocus, setReviewStageFocus] = useState<Stage>("review");
  const [reviewSearch, setReviewSearch] = useState("");
  const [reviewBatchFilter, setReviewBatchFilter] = useState("all");
  const [expandedReviewId, setExpandedReviewId] = useState<string | null>(null);
  const reviewRows = useMemo(() => {
    const q = reviewSearch.trim().toLowerCase();
    return rows.filter((row) => {
      if (row.stage !== reviewStageFocus) return false;
      if (reviewBatchFilter !== "all" && row.batch !== reviewBatchFilter) {
        return false;
      }
      if (q) {
        const hay =
          `${row.id} ${row.batch} ${row.mode} ${row.a} ${row.b} ${row.run ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [rows, reviewStageFocus, reviewBatchFilter, reviewSearch]);
  return {
    reviewStageFocus,
    setReviewStageFocus,
    reviewSearch,
    setReviewSearch,
    reviewBatchFilter,
    setReviewBatchFilter,
    expandedReviewId,
    setExpandedReviewId,
    reviewRows,
  };
}
