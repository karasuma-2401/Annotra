import {
  type Stage,
  type InsightsPayload,
  type RowSortKey,
  type SortDir,
  STAGE_RANK,
} from "./report";
import { useState, useCallback, useMemo } from "react";

export function useProgress(rows: InsightsPayload["rows"]) {
  const [searchQuery, setSearchQuery] = useState("");
  const [batchFilter, setBatchFilter] = useState("all");
  const [stageFilter, setStageFilter] = useState<"all" | Stage>("all");
  const [modeFilter, setModeFilter] = useState("all");
  const [runFilter, setRunFilter] = useState<"all" | "with_run" | "no_run">(
    "all",
  );
  const [rowSortKey, setRowSortKey] = useState<RowSortKey>("batch");
  const [rowSortDir, setRowSortDir] = useState<SortDir>("asc");
  const batchSummaries = useMemo(() => {
    const map = new Map<
      string,
      {
        batch: string;
        total: number;
        images: number;
        counts: Record<Stage, number>;
      }
    >();
    for (const row of rows) {
      const key = row.batch || "(Không có lô)";
      let entry = map.get(key);
      if (!entry) {
        entry = {
          batch: key,
          total: 0,
          images: 0,
          counts: { unassigned: 0, todo: 0, draft: 0, review: 0, done: 0 },
        };
        map.set(key, entry);
      }
      entry.total += 1;
      entry.images += row.images;
      entry.counts[row.stage] += 1;
    }
    return Array.from(map.values()).sort((a, b) =>
      a.batch.localeCompare(b.batch, "vi"),
    );
  }, [rows]);
  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = rows.filter((row) => {
      if (batchFilter !== "all") {
        const rowBatch = row.batch || "(Không có lô)";
        if (rowBatch !== batchFilter) return false;
      }
      if (stageFilter !== "all" && row.stage !== stageFilter) return false;
      if (modeFilter !== "all" && row.mode !== modeFilter) return false;
      if (runFilter === "with_run" && !row.run) return false;
      if (runFilter === "no_run" && row.run) return false;
      if (q) {
        const hay =
          `${row.id} ${row.batch} ${row.mode} ${row.a} ${row.b} ${row.version} ${row.run ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sorted = [...list].sort((x, y) => {
      let cmp = 0;
      switch (rowSortKey) {
        case "id":
          cmp = x.id.localeCompare(y.id, "vi", { numeric: true });
          break;
        case "batch":
          cmp =
            x.batch.localeCompare(y.batch, "vi", { numeric: true }) ||
            x.id.localeCompare(y.id, "vi", { numeric: true });
          break;
        case "stage":
          cmp = STAGE_RANK[x.stage] - STAGE_RANK[y.stage];
          break;
        case "version":
          cmp = x.version.localeCompare(y.version, "vi", { numeric: true });
          break;
        case "images":
          cmp = x.images - y.images;
          break;
      }
      return rowSortDir === "asc" ? cmp : -cmp;
    });
    return sorted;
  }, [
    rows,
    batchFilter,
    stageFilter,
    modeFilter,
    runFilter,
    searchQuery,
    rowSortKey,
    rowSortDir,
  ]);
  const hasActiveProgressFilters =
    searchQuery.trim() !== "" ||
    batchFilter !== "all" ||
    stageFilter !== "all" ||
    modeFilter !== "all" ||
    runFilter !== "all";
  const resetProgressFilters = useCallback(() => {
    setSearchQuery("");
    setBatchFilter("all");
    setStageFilter("all");
    setModeFilter("all");
    setRunFilter("all");
  }, []);
  const toggleRowSort = useCallback(
    (key: RowSortKey) => {
      if (rowSortKey === key) {
        setRowSortDir((prevDir) => (prevDir === "asc" ? "desc" : "asc"));
      } else {
        setRowSortKey(key);
        setRowSortDir("asc");
      }
    },
    [rowSortKey],
  );
  return {
    searchQuery,
    setSearchQuery,
    batchFilter,
    setBatchFilter,
    stageFilter,
    setStageFilter,
    modeFilter,
    setModeFilter,
    runFilter,
    setRunFilter,
    batchSummaries,
    filteredRows,
    hasActiveProgressFilters,
    resetProgressFilters,
    toggleRowSort,
  };
}
