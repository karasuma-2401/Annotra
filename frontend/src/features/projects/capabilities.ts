import { type TaskType } from "./types";

export type ModalityCapabilities = {
  task_type: TaskType;
  label_vi: string;
  label_en: string;
  default_shape: "bbox" | "polygon" | "obb" | "keypoint" | null;
  allowed_shapes: ("bbox" | "polygon" | "obb" | "keypoint")[];
  supports_crosshair: boolean;
  supports_sam: boolean;
  supports_obb_snap: boolean;
  supports_pair_compare: boolean;
  supports_copy_paste: boolean;
  export_formats: string[];
  import_formats: string[];
  health_metrics: string[];
};

export const CAPABILITY_MATRIX: Record<TaskType, ModalityCapabilities> = {
  detection: {
    task_type: "detection",
    label_vi: "Phát hiện đối tượng (BBox)",
    label_en: "Object Detection (BBox)",
    default_shape: "bbox",
    allowed_shapes: ["bbox", "polygon", "obb", "keypoint"],
    supports_crosshair: true,
    supports_sam: true,
    supports_obb_snap: false,
    supports_pair_compare: false,
    supports_copy_paste: true,
    export_formats: ["yolo", "coco", "voc", "csv"],
    import_formats: ["yolo", "coco", "ai_json"],
    health_metrics: [
      "class_balance",
      "null_ratio",
      "coco_box_size",
      "quality_flags",
    ],
  },
  segmentation: {
    task_type: "segmentation",
    label_vi: "Phân đoạn đa giác (Polygon)",
    label_en: "Instance Segmentation (Polygon)",
    default_shape: "polygon",
    allowed_shapes: ["polygon", "bbox", "obb", "keypoint"],
    supports_crosshair: true,
    supports_sam: true,
    supports_obb_snap: false,
    supports_pair_compare: false,
    supports_copy_paste: true,
    export_formats: ["yolo", "coco", "csv"],
    import_formats: ["yolo", "coco", "ai_json"],
    health_metrics: [
      "class_balance",
      "null_ratio",
      "coco_box_size",
      "polygon_vertices",
      "quality_flags",
    ],
  },
  obb: {
    task_type: "obb",
    label_vi: "Hộp xoay (OBB)",
    label_en: "Oriented Detection (OBB)",
    default_shape: "obb",
    allowed_shapes: ["obb", "bbox", "polygon"],
    supports_crosshair: true,
    supports_sam: false,
    supports_obb_snap: true,
    supports_pair_compare: false,
    supports_copy_paste: true,
    export_formats: ["yolo", "coco", "csv"],
    import_formats: ["yolo", "coco", "ai_json"],
    health_metrics: [
      "class_balance",
      "null_ratio",
      "obb_angles",
      "quality_flags",
    ],
  },
  keypoint: {
    task_type: "keypoint",
    label_vi: "Điểm mốc (Keypoint)",
    label_en: "Keypoint Detection",
    default_shape: "keypoint",
    allowed_shapes: ["keypoint", "bbox"],
    supports_crosshair: true,
    supports_sam: false,
    supports_obb_snap: false,
    supports_pair_compare: false,
    supports_copy_paste: true,
    export_formats: ["coco", "csv"],
    import_formats: ["coco", "ai_json"],
    health_metrics: [
      "class_balance",
      "null_ratio",
      "keypoint_visibility",
      "quality_flags",
    ],
  },
  classification: {
    task_type: "classification",
    label_vi: "Phân loại ảnh",
    label_en: "Image Classification",
    default_shape: null,
    allowed_shapes: [],
    supports_crosshair: false,
    supports_sam: false,
    supports_obb_snap: false,
    supports_pair_compare: false,
    supports_copy_paste: true,
    export_formats: ["csv", "coco"],
    import_formats: ["csv"],
    health_metrics: [
      "class_balance",
      "null_ratio",
      "multilabel_density",
      "quality_flags",
    ],
  },
  pair_detection: {
    task_type: "pair_detection",
    label_vi: "Cặp ảnh Trước / Sau",
    label_en: "Before / After Pair",
    default_shape: "bbox",
    allowed_shapes: ["bbox", "polygon", "obb", "keypoint"],
    supports_crosshair: true,
    supports_sam: true,
    supports_obb_snap: false,
    supports_pair_compare: true,
    supports_copy_paste: true,
    export_formats: ["coco", "yolo", "voc", "csv"],
    import_formats: ["ai_json"],
    health_metrics: ["class_balance", "pair_change_ratio", "quality_flags"],
  },
};

export function getCapabilities(taskType?: TaskType): ModalityCapabilities {
  return (
    CAPABILITY_MATRIX[taskType || "detection"] || CAPABILITY_MATRIX.detection
  );
}
