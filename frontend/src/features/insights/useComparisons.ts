import { type InsightRow, type InsightComparison } from "./report";
import { useState, useMemo } from "react";

export function useComparisons(
  eligibleComparisons: InsightComparison[],
  rowById: Map<string, InsightRow>,
) {
  const [compSearch, setCompSearch] = useState("");
  const [onlyCountDiff, setOnlyCountDiff] = useState(false);
  const preparedComparisons = useMemo(() => {
    const q = compSearch.trim().toLowerCase();
    return eligibleComparisons
      .map((item) => {
        const keys = Array.from(
          new Set([
            ...Object.keys(item.left.counts),
            ...Object.keys(item.right.counts),
          ]),
        ).sort((a, b) => a.localeCompare(b, "vi"));

        const entries = keys.map((key) => {
          const leftVal = item.left.counts[key] ?? 0;
          const rightVal = item.right.counts[key] ?? 0;
          return { key, leftVal, rightVal, diff: leftVal - rightVal };
        });

        const totalLeft = entries.reduce((acc, e) => acc + e.leftVal, 0);
        const totalRight = entries.reduce((acc, e) => acc + e.rightVal, 0);
        const hasDiff = entries.some((e) => e.diff !== 0);
        const linkedRow = rowById.get(item.id) ?? null;

        return {
          item,
          entries,
          totalLeft,
          totalRight,
          totalDiff: totalLeft - totalRight,
          hasDiff,
          linkedRow,
        };
      })
      .filter((entry) => {
        if (onlyCountDiff && !entry.hasDiff) return false;
        if (q) {
          const rowPart = entry.linkedRow
            ? `${entry.linkedRow.batch} ${entry.linkedRow.a} ${entry.linkedRow.b}`
            : "";
          const keyPart = entry.entries.map((e) => e.key).join(" ");
          const hay = `${entry.item.id} ${rowPart} ${keyPart}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
  }, [eligibleComparisons, compSearch, onlyCountDiff, rowById]);
  return {
    compSearch,
    setCompSearch,
    onlyCountDiff,
    setOnlyCountDiff,
    preparedComparisons,
  };
}
