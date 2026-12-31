import { type Box } from "./Viewer";

export type BoxDiffKind = "unchanged" | "added" | "modified" | "removed";

export type BoxDiffSummary = {
  byId: Record<string, { kind: BoxDiffKind; before?: Box }>;
  removed: Box[];
  counts: { added: number; modified: number; removed: number };
};

function sameBox(a: Box, b: Box): boolean {
  if (a.cls !== b.cls || a.side !== b.side) return false;
  if (
    a.valid !== b.valid ||
    a.new !== b.new ||
    a.occ !== b.occ ||
    a.match !== b.match
  ) {
    return false;
  }
  for (let i = 0; i < 4; i++) {
    if (Math.abs((a.xy[i] ?? 0) - (b.xy[i] ?? 0)) > 1) return false;
  }
  return true;
}

export function computeStep1Diff(
  currentBoxes: Box[],
  baselineBoxes: Box[] | null | undefined,
): BoxDiffSummary {
  const byId: Record<string, { kind: BoxDiffKind; before?: Box }> = {};
  const removed: Box[] = [];
  const counts = { added: 0, modified: 0, removed: 0 };

  if (!baselineBoxes) {
    return { byId, removed, counts };
  }

  const baseActive = baselineBoxes.filter((b) => b.decision !== "rejected");
  const curActive = currentBoxes.filter((b) => b.decision !== "rejected");

  const baseById = new Map(baseActive.map((b) => [b.id, b]));
  const curById = new Map(curActive.map((b) => [b.id, b]));

  for (const box of curActive) {
    const prev = baseById.get(box.id);
    if (!prev) {
      byId[box.id] = { kind: "added" };
      counts.added++;
    } else if (!sameBox(box, prev)) {
      byId[box.id] = { kind: "modified", before: prev };
      counts.modified++;
    } else {
      byId[box.id] = { kind: "unchanged", before: prev };
    }
  }

  for (const prev of baseActive) {
    if (!curById.has(prev.id)) {
      removed.push(prev);
      counts.removed++;
    }
  }

  return { byId, removed, counts };
}
