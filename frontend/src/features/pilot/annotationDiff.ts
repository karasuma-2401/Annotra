interface Box {
  id: string;
  source: number | null;
  side: string;
  cls: string;
  xy: number[];
  decision: string;
  new: string;
  occ: unknown;
  valid: unknown;
  match: string;
  notes: string;
}

interface Draft {
  status: string;
  view: string;
  notes: string;
  boxes: Box[];
}

function normTrim(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function normLower(value: unknown): string {
  return normTrim(value).toLowerCase();
}

function normNumber(value: number): number | string {
  if (!Number.isFinite(value)) return String(value);
  const rounded = Number(value.toFixed(6));
  return rounded === 0 ? 0 : rounded;
}

function normXy(xy: number[]): Array<number | string> {
  if (!Array.isArray(xy)) return [];
  return xy.map((n) => (typeof n === "number" ? normNumber(n) : String(n)));
}

function normTriState(value: unknown): string {
  if (typeof value === "boolean") return value ? "true" : "false";
  return normLower(value);
}

function normUnknown(value: unknown): unknown {
  if (value === null || value === undefined) return "";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") return String(normNumber(value));
  if (typeof value === "string") return value.trim().toLowerCase();
  if (Array.isArray(value)) return value.map(normUnknown);
  if (typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      out[key] = normUnknown((value as Record<string, unknown>)[key]);
    }
    return out;
  }
  return String(value);
}

function isRejected(decision: string): boolean {
  const key = normLower(decision);
  return (
    key === "reject" ||
    key === "rejected" ||
    key === "delete" ||
    key === "deleted"
  );
}

function baseBoxSignature(box: Box): string {
  return JSON.stringify([
    normLower(box.side),
    normTrim(box.cls),
    normXy(box.xy),
    isRejected(box.decision),
    normTriState(box.new),
    normUnknown(box.occ),
    normUnknown(box.valid),
    normTrim(box.notes),
  ]);
}

function draftBoxSignatures(boxes: Box[]): string[] {
  const baseSigs = boxes.map(baseBoxSignature);
  const byId = new Map<string, number[]>();

  for (let i = 0; i < boxes.length; i += 1) {
    const id = normTrim(boxes[i].id);
    if (!id) continue;
    const list = byId.get(id);
    if (list) list.push(i);
    else byId.set(id, [i]);
  }

  const incoming: string[][] = boxes.map(() => []);
  const outgoing: unknown[] = boxes.map((box, i) => {
    const matchId = normTrim(box.match);
    if (!matchId) return null;

    const targetIndices = byId.get(matchId);
    if (!targetIndices || targetIndices.length === 0) {
      return ["unresolved", matchId];
    }
    if (targetIndices.length === 1) {
      const targetIdx = targetIndices[0];
      if (targetIdx === i) return ["self"];
      incoming[targetIdx].push(baseSigs[i]);
      return ["box", baseSigs[targetIdx]];
    }
    const targetSigs: string[] = [];
    for (const targetIdx of targetIndices) {
      if (targetIdx !== i) incoming[targetIdx].push(baseSigs[i]);
      targetSigs.push(targetIdx === i ? "__self__" : baseSigs[targetIdx]);
    }
    targetSigs.sort();
    return ["boxes", targetSigs];
  });

  return boxes
    .map((_, i) =>
      JSON.stringify([baseSigs[i], outgoing[i], incoming[i].sort()]),
    )
    .sort();
}

export function hasMeaningfulDifference(item: {
  left: Draft;
  right: Draft;
}): boolean {
  if (normTrim(item.left.status) !== normTrim(item.right.status)) return true;
  if (normTrim(item.left.view) !== normTrim(item.right.view)) return true;
  if (normTrim(item.left.notes) !== normTrim(item.right.notes)) return true;

  const leftBoxes = item.left.boxes;
  const rightBoxes = item.right.boxes;
  if (leftBoxes.length !== rightBoxes.length) return true;

  const leftSigs = draftBoxSignatures(leftBoxes);
  const rightSigs = draftBoxSignatures(rightBoxes);
  for (let i = 0; i < leftSigs.length; i += 1) {
    if (leftSigs[i] !== rightSigs[i]) return true;
  }
  return false;
}

export function newLabel(value: string): string {
  const key = normLower(value);
  if (key === "true") return "Mới";
  if (key === "false") return "Có từ trước";
  if (key === "ambiguous") return "Mơ hồ";
  if (key === "") return "Chưa gán";
  return normTrim(value);
}
