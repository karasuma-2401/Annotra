export interface PilotProps {
  onReload?: () => Promise<void> | void;
}

export type PilotTab = "preflight" | "plan" | "decisions" | "locked";

export interface PreflightResult {
  count: number;
  boxes: number;
  independent: number;
}

export interface PlanRow {
  id: string;
  a: string;
  b: string;
  mode: string;
}

export interface PlanPayload {
  rows: PlanRow[];
  pending: number;
}

export type BoxAttrValue = boolean | number | string | null;

export interface DraftBox {
  originalIndex: number;
  id: string;
  source: number | null;
  cls: string;
  xy: number[];
  side: string;
  decision: string;
  new: string;
  occ: BoxAttrValue;
  valid: BoxAttrValue;
  match: string;
  notes: string;
}

export interface Draft {
  boxes: DraftBox[];
  view: string;
  reason: string;
  notes: string;
  status: string;
}

export type DecisionSide = "left" | "right";

export type DecisionChoice = DecisionSide | "merged";

export type MergePick = [DecisionSide, number];

export interface AdminDecision {
  choice: DecisionChoice;
  reason: string;
  base?: DecisionSide;
  picks?: MergePick[];
}

export interface DecisionItem {
  parents?: number[];
  id: string;
  mode: string;
  batch: string;
  a: string;
  b: string;
  left: Draft;
  right: Draft;
  decision: AdminDecision | null;
}

export interface DecisionFormDraft {
  choice: DecisionChoice | "";
  reason: string;
  base: DecisionSide;
  picks: MergePick[];
  picksInitialized: boolean;
  picksCustomized: boolean;
}

export interface LockedDownloadMeta {
  filename: string;
  bytes: number;
  at: Date;
  recordCount: number | null;
  jsonText: string;
}
