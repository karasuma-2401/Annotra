import { type ModalityCapabilities } from "./capabilities";

export type TaskType =
  | "detection"
  | "segmentation"
  | "obb"
  | "keypoint"
  | "classification"
  | "pair_detection";
export type ImageLayout = "single" | "pair";
export type WorkflowType = "single" | "two_step" | "consensus";
export type AttributeType = "select" | "boolean" | "text";

export type ClassDef = {
  name: string;
  color: string;
};

export type AttributeDef = {
  key: string;
  label: string;
  type: AttributeType;
  options: string[];
  required: boolean;
  applies_to_side: "all" | "before" | "after";
};

export type ProjectSchema = {
  template:
    | "object_detection"
    | "instance_segmentation"
    | "oriented_detection"
    | "keypoint_detection"
    | "image_classification"
    | "pair_change_detection"
    | "rescuepair_audit";
  task_type: TaskType;
  image_layout: ImageLayout;
  multi_label: boolean;
  classes: ClassDef[];
  object_attributes: AttributeDef[];
  sample_attributes: AttributeDef[];
  require_scan: boolean;
  require_step2_reason: boolean;
  ml_webhook_url?: string;
  guidelines?: string;
};

export type ProjectTemplate = {
  id: ProjectSchema["template"];
  name_vi: string;
  name_en: string;
  description_vi: string;
  description_en: string;
  default_workflow: WorkflowType;
  schema: ProjectSchema;
};

export type ProjectSummary = {
  id: string;
  name: string;
  description: string;
  template: ProjectSchema["template"];
  workflow: WorkflowType;
  schema: ProjectSchema;
  capabilities?: ModalityCapabilities;
  created_at: number;
  deleted_at?: number | null;
  is_legacy: boolean;
  is_rescuepair?: boolean;
  is_default: boolean;
  sample_count: number;
  assigned_count: number;
  completed_count: number;
  cover_key?: string;
  cover_side?: string;
};

export type GalleryOverlay = {
  cls: string;
  xy: number[];
  shape: "bbox" | "polygon" | "obb" | "keypoint";
  points?: [number, number][];
  angle?: number;
};

export type GalleryCard = {
  id: string;
  mode: string;
  sides: string[];
  thumb_side: string;
  size: number[];
  a: string;
  b: string;
  started: boolean;
  version: number;
  finished: string[];
  stage: "unassigned" | "todo" | "draft" | "review" | "done";
  box_count: number;
  labels: string[];
  classes: string[];
  overlays: GalleryOverlay[];
  tags?: string[];
  open_comments?: number;
};

export type SampleComment = {
  id: string;
  project: string;
  key: string;
  side: string;
  x: number | null;
  y: number | null;
  author: string;
  body: string;
  resolved: boolean;
  resolved_by: string;
  created_at: number;
  resolved_at: number | null;
};

export type QaQueueItem = {
  id: string;
  stage: "done" | "review" | "draft" | "todo" | "unassigned";
  qa_state:
    | "approved"
    | "needs_rework"
    | "pending_review"
    | "draft"
    | "todo"
    | "unassigned";
  a: string;
  b: string;
  finished: string[];
  box_count: number;
  open_comments: number;
  tags: string[];
  iaa_score: number | null;
  updated_at: number | null;
  thumb_side: string;
};

export type QaQueueResponse = {
  project: string;
  workflow: WorkflowType;
  supports_iaa: boolean;
  counts: {
    total: number;
    pending_review: number;
    open_comments: number;
    low_iaa: number;
    approved: number;
    needs_rework: number;
  };
  items: QaQueueItem[];
};

export type TrashedSample = {
  id: string;
  deleted_at: number;
  sides: string[];
};

export type UploadResult = {
  project: string;
  added: number;
  keys: string[];
  skipped: string[];
  unpaired: string[];
  total: number;
};
