import { isRecord } from "../../shared/values";
import {
  type DecisionItem,
  type DecisionFormDraft,
  type MergePick,
  type DecisionChoice,
  type DecisionSide,
  type AdminDecision,
} from "./types";
import { useState, useCallback, useMemo, type FormEvent } from "react";
import {
  apiFetch,
  normalizeDecisionsPayload,
  normalizeDecision,
  countByField,
  formatStatus,
} from "./pilotData";
import { hasMeaningfulDifference } from "./annotationDiff";
import {
  emptyDecisionDraft,
  buildDefaultPicks,
  getMergeValidationWarnings,
  toggleMergePick,
  buildComparisonRows,
} from "./decisions";

// Merge picks reference box indices, so never reuse them across submissions.
function draftKey(item: DecisionItem) {
  return JSON.stringify([item.id, item.a, item.b, item.parents]);
}

export function useDecisions() {
  const [decisions, setDecisions] = useState<DecisionItem[] | null>(null);
  const [decisionsLoading, setDecisionsLoading] = useState(false);
  const [decisionsError, setDecisionsError] = useState<string | null>(null);
  const [decisionActionError, setDecisionActionError] = useState<string | null>(
    null,
  );
  const [decisionActionNotice, setDecisionActionNotice] = useState<
    string | null
  >(null);
  const [decisionSubmittingId, setDecisionSubmittingId] = useState<
    string | null
  >(null);
  const [selectedDecisionId, setSelectedDecisionId] = useState<string | null>(
    null,
  );
  const [modeFilter, setModeFilter] = useState<"all" | "independent" | "two">(
    "all",
  );
  const [statusFilter, setStatusFilter] = useState<
    "all" | "pending" | "decided"
  >("all");
  const [onlyDiff, setOnlyDiff] = useState(false);
  const [decisionSearch, setDecisionSearch] = useState("");
  const [formDrafts, setFormDrafts] = useState<
    Record<string, DecisionFormDraft>
  >({});
  const [confirmingDecisionId, setConfirmingDecisionId] = useState<
    string | null
  >(null);
  const loadDecisions = useCallback(async () => {
    setDecisionsLoading(true);
    setDecisionsError(null);
    try {
      const raw = await apiFetch<unknown>("/api/decisions", { method: "GET" });
      const items = normalizeDecisionsPayload(raw);
      setConfirmingDecisionId(null);
      const currentKeys = new Set(
        items.filter((item) => !item.decision).map(draftKey),
      );
      setFormDrafts((prev) =>
        Object.fromEntries(
          Object.entries(prev).filter(([key]) => currentKeys.has(key)),
        ),
      );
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
      if (modeFilter === "independent" && item.mode !== "independent")
        return false;
      if (modeFilter === "two" && item.mode === "independent") return false;
      if (statusFilter === "pending" && item.decision !== null) return false;
      if (statusFilter === "decided" && item.decision === null) return false;
      if (onlyDiff && !hasMeaningfulDifference(item)) return false;
      if (q) {
        const hay =
          `${item.id} ${item.batch} ${item.a} ${item.b} ${item.mode}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [decisions, modeFilter, statusFilter, onlyDiff, decisionSearch]);
  const activeDecisionItem = useMemo(() => {
    if (!filteredDecisions.length) return null;
    if (selectedDecisionId) {
      const match = filteredDecisions.find(
        (item) => item.id === selectedDecisionId,
      );
      if (match) return match;
    }
    return filteredDecisions[0];
  }, [filteredDecisions, selectedDecisionId]);
  const activeDraft: DecisionFormDraft = useMemo(() => {
    if (!activeDecisionItem) return emptyDecisionDraft();
    return formDrafts[draftKey(activeDecisionItem)] ?? emptyDecisionDraft();
  }, [activeDecisionItem, formDrafts]);
  const activeDisplayPicks: MergePick[] = useMemo(() => {
    if (!activeDecisionItem) return [];
    if (activeDecisionItem.decision !== null) {
      return activeDecisionItem.decision.choice === "merged"
        ? (activeDecisionItem.decision.picks ?? [])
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
      const id = draftKey(item);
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
      const id = draftKey(item);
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
    const id = draftKey(item);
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
      const id = draftKey(item);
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
        const nextPicks = toggleMergePick(
          item,
          startPicks,
          side,
          originalIndex,
        );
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
      const id = draftKey(activeDecisionItem);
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
      const draft =
        formDrafts[draftKey(activeDecisionItem)] ?? emptyDecisionDraft();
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
        setDecisionActionError(
          "Lý do quyết định là bắt buộc. Vui lòng nhập lý do.",
        );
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
          normalizeDecision(
            isRecord(raw) && "decision" in raw ? raw.decision : raw,
          ) ?? fallbackDecision;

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
        setDecisionActionNotice(
          `Đã chốt quyết định cho mẫu ${id} (${choiceSummary}).`,
        );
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
  return {
    decisions,
    decisionsLoading,
    decisionsError,
    decisionActionError,
    setDecisionActionError,
    decisionActionNotice,
    setDecisionActionNotice,
    decisionSubmittingId,
    setSelectedDecisionId,
    modeFilter,
    setModeFilter,
    statusFilter,
    setStatusFilter,
    onlyDiff,
    setOnlyDiff,
    decisionSearch,
    setDecisionSearch,
    confirmingDecisionId,
    setConfirmingDecisionId,
    loadDecisions,
    decisionStats,
    filteredDecisions,
    activeDecisionItem,
    activeDraft,
    activeDisplayPicks,
    activeMergeWarnings,
    selectDecisionChoice,
    selectMergeBase,
    resetMergePicksToBase,
    handleToggleBoxPick,
    updateActiveReason,
    handleSubmitDecision,
    activeComparison,
  };
}
