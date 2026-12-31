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
  created_at: number;
  is_legacy: boolean;
  is_default: boolean;
  sample_count: number;
  assigned_count: number;
  completed_count: number;
};

export type UploadResult = {
  project: string;
  added: number;
  keys: string[];
  skipped: string[];
  unpaired: string[];
  total: number;
};
