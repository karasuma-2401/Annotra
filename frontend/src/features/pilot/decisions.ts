import {
  type MergePick,
  type DecisionItem,
  type DecisionSide,
  type DraftBox,
  type DecisionFormDraft,
} from "./types";

export function buildComparisonRows(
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

export function findDraftBox(
  item: DecisionItem,
  side: DecisionSide,
  originalIndex: number,
): DraftBox | undefined {
  const boxes = side === "left" ? item.left.boxes : item.right.boxes;
  return boxes.find((b) => b.originalIndex === originalIndex);
}

export function buildDefaultPicks(
  item: DecisionItem,
  base: DecisionSide,
): MergePick[] {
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

export function isBoxPicked(
  picks: MergePick[],
  side: DecisionSide,
  originalIndex: number,
): boolean {
  return picks.some(([s, idx]) => s === side && idx === originalIndex);
}

export function toggleMergePick(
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

export function getMergeValidationWarnings(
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

export function emptyDecisionDraft(): DecisionFormDraft {
  return {
    choice: "",
    reason: "",
    base: "left",
    picks: [],
    picksInitialized: false,
    picksCustomized: false,
  };
}
