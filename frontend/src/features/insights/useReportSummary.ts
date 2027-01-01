import { useMemo } from "react";
import {
  type InsightsPayload,
  type Stage,
  type InsightRow,
  isSideComplete,
  type InsightComparison,
} from "./report";
const EMPTY: Pick<
  InsightsPayload,
  "rows" | "members" | "decisions" | "comparisons" | "audit"
> = { rows: [], members: [], decisions: {}, comparisons: [], audit: [] };
export function useReportSummary(data: InsightsPayload | null) {
  const { rows, members, decisions, comparisons, audit } = data ?? EMPTY;
  const rowById = useMemo(() => {
    const map = new Map<string, InsightRow>();
    for (const row of rows) {
      map.set(row.id, row);
    }
    return map;
  }, [rows]);
  const stageCounts = useMemo(() => {
    const counts: Record<Stage, number> = {
      unassigned: 0,
      todo: 0,
      draft: 0,
      review: 0,
      done: 0,
    };
    for (const row of rows) {
      counts[row.stage] += 1;
    }
    return counts;
  }, [rows]);
  const totalImages = useMemo(
    () => rows.reduce((acc, row) => acc + row.images, 0),
    [rows],
  );
  const uniqueBatches = useMemo(() => {
    const set = new Set<string>();
    for (const row of rows) {
      if (row.batch) set.add(row.batch);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "vi"));
  }, [rows]);
  const uniqueModes = useMemo(() => {
    const set = new Set<string>();
    for (const row of rows) {
      if (row.mode) set.add(row.mode);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "vi"));
  }, [rows]);
  const eligibleComparisons = useMemo(() => {
    return comparisons.filter(
      (c) =>
        (isSideComplete(c.left.status) && isSideComplete(c.right.status)) ||
        rowById.get(c.id)?.stage === "done",
    );
  }, [comparisons, rowById]);
  const hiddenComparisonsCount =
    comparisons.length - eligibleComparisons.length;
  const eligibleComparisonById = useMemo(() => {
    const map = new Map<string, InsightComparison>();
    for (const c of eligibleComparisons) {
      map.set(c.id, c);
    }
    return map;
  }, [eligibleComparisons]);
  return {
    rows,
    members,
    decisions,
    comparisons,
    audit,
    rowById,
    stageCounts,
    totalImages,
    uniqueBatches,
    uniqueModes,
    eligibleComparisons,
    hiddenComparisonsCount,
    eligibleComparisonById,
  };
}
