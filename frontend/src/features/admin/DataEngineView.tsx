import React, { useEffect, useState } from "react";
import {
  Activity,
  Camera,
  Download,
  Upload,
  Sparkles,
  KeyRound,
  AlertTriangle,
  Copy,
  Check,
  Trash2,
  Eye,
  Loader2,
  RefreshCw,
  Target,
} from "lucide-react";
import { useLocale } from "../../shared/i18n";
import { request } from "../../shared/session";
import { useProUi } from "../../shared/ProUi";
import { type ProjectSummary } from "../projects/types";

type HealthData = {
  task_type: string;
  summary: {
    total_samples: number;
    labeled_samples: number;
    empty_samples_count: number;
    total_annotations: number;
    avg_annotations_per_sample: number;
    imbalance_ratio: number;
  };
  class_distribution: { cls: string; count: number }[];
  empty_samples: string[];
  quality: {
    blurry: string[];
    too_dark: string[];
    overexposed: string[];
    near_duplicates: {
      keys: string[];
      size: number;
      exact: boolean;
      max_hamming: number;
    }[];
  };
  modality_metrics: {
    size_buckets?: { small: number; medium: number; large: number };
    spatial_heatmap?: number[][];
    pair_changed?: number;
    pair_unchanged?: number;
    keypoint_total?: number;
    multi_label_samples?: number;
  };
};

type SnapshotItem = {
  id: string;
  name: string;
  notes: string;
  created_by: string;
  created_at: number;
  sample_count: number;
  box_count: number;
  split_config: {
    train_ratio: number;
    val_ratio: number;
    test_ratio: number;
    group_by: string;
    counts?: { train: number; val: number; test: number };
  };
};

type ApiTokenItem = {
  id: string;
  name: string;
  scope: "read_only" | "read_write";
  prefix: string;
  created_at: number;
  last_used_at: number | null;
};

type ErrorAnalysisData = {
  iou_thresh: number;
  conf_thresh: number;
  summary: {
    evaluated_samples: number;
    tp: number;
    fp: number;
    fn: number;
    precision: number;
    recall: number;
    f1: number;
  };
  per_class: {
    cls: string;
    tp: number;
    fp: number;
    fn: number;
    precision: number;
    recall: number;
    f1: number;
  }[];
  worst_samples: {
    id: string;
    gt_count: number;
    pred_count: number;
    tp: number;
    fp: number;
    fn: number;
    error_score: number;
  }[];
};

type SubTab = "health" | "snapshots" | "import_ai" | "errors" | "tokens";

export function DataEngineView({
  project,
  onOpenSample,
  onProjectDataChanged,
}: {
  project: ProjectSummary | null;
  onOpenSample: (sampleId: string) => void;
  onProjectDataChanged: () => void;
}) {
  const { lang } = useLocale();
  const { toast, confirm } = useProUi();
  const [tab, setTab] = useState<SubTab>("health");

  // Health state
  const [health, setHealth] = useState<HealthData | null>(null);
  const [healthLoading, setHealthLoading] = useState(false);

  // Snapshots & Split state
  const [snapshots, setSnapshots] = useState<SnapshotItem[]>([]);
  const [snapName, setSnapName] = useState("");
  const [snapNotes, setSnapNotes] = useState("");
  const [trainRatio, setTrainRatio] = useState(70);
  const [valRatio, setValRatio] = useState(20);
  const [groupBy, setGroupBy] = useState<"none" | "prefix" | "folder">(
    "prefix",
  );
  const [splitFmt, setSplitFmt] = useState<"yolo" | "coco">("yolo");
  const [snapBusy, setSnapBusy] = useState(false);

  // Import & Batch Pre-label state
  const [importBusy, setImportBusy] = useState(false);
  const [importRes, setImportRes] = useState<string>("");
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchRes, setBatchRes] = useState<string>("");

  // Error Analysis state
  const [errIou, setErrIou] = useState(50);
  const [errConf, setErrConf] = useState(25);
  const [errJsonText, setErrJsonText] = useState("");
  const [errData, setErrData] = useState<ErrorAnalysisData | null>(null);
  const [errBusy, setErrBusy] = useState(false);

  // API Tokens state
  const [tokens, setTokens] = useState<ApiTokenItem[]>([]);
  const [tokName, setTokName] = useState("");
  const [tokScope, setTokScope] = useState<"read_only" | "read_write">(
    "read_only",
  );
  const [newTokenRaw, setNewTokenRaw] = useState("");
  const [copiedToken, setCopiedToken] = useState(false);
  const [tokBusy, setTokBusy] = useState(false);

  const testRatio = Math.max(0, 100 - trainRatio - valRatio);

  async function loadHealth() {
    if (!project) return;
    setHealthLoading(true);
    try {
      const res: HealthData = await request(
        `projects/${encodeURIComponent(project.id)}/health`,
        undefined,
        { project: "" },
      );
      setHealth(res);
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setHealthLoading(false);
    }
  }

  async function loadSnapshots() {
    if (!project) return;
    try {
      const res: SnapshotItem[] = await request(
        `projects/${encodeURIComponent(project.id)}/snapshots`,
        undefined,
        { project: "" },
      );
      setSnapshots(res);
    } catch {
      // ignore
    }
  }

  async function loadTokens() {
    try {
      const res: ApiTokenItem[] = await request("tokens", undefined, {
        project: "",
      });
      setTokens(res);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    if (!project) return;
    if (tab === "health") void loadHealth();
    if (tab === "snapshots") void loadSnapshots();
    if (tab === "tokens") void loadTokens();
  }, [tab, project?.id]);

  async function handleCreateSnapshot(e: React.FormEvent) {
    e.preventDefault();
    if (!project || !snapName.trim() || snapBusy) return;
    setSnapBusy(true);
    try {
      await request(
        `projects/${encodeURIComponent(project.id)}/snapshots`,
        {
          name: snapName.trim(),
          notes: snapNotes.trim(),
          train_ratio: trainRatio / 100,
          val_ratio: valRatio / 100,
          test_ratio: testRatio / 100,
          group_by: groupBy,
        },
        { project: "" },
      );
      setSnapName("");
      setSnapNotes("");
      toast("Đã tạo Snapshot đóng băng manifest thành công.", "ok");
      await loadSnapshots();
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setSnapBusy(false);
    }
  }

  async function handleImportAnnotations(
    e: React.ChangeEvent<HTMLInputElement>,
  ) {
    const file = e.target.files?.[0];
    if (!file || !project || importBusy) return;
    setImportBusy(true);
    setImportRes("");
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch(
        `/api/projects/${encodeURIComponent(project.id)}/import-annotations`,
        {
          method: "POST",
          headers: { "X-Studio": "1" },
          body: fd,
        },
      );
      const body = await res.json();
      if (!res.ok) throw new Error(body.detail || "Lỗi nạp tệp nhãn");
      const msg = `Đã nhập ${body.imported_boxes} nhãn vào ${body.imported_samples} mẫu ảnh.`;
      setImportRes(msg);
      toast(msg, "ok");
      onProjectDataChanged();
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setImportBusy(false);
      e.target.value = "";
    }
  }

  async function handleBatchPrelabel() {
    if (!project || batchBusy) return;
    setBatchBusy(true);
    setBatchRes("");
    try {
      const res = await request(
        `projects/${encodeURIComponent(project.id)}/batch-prelabel`,
        { only_unlabeled: true },
        { project: "" },
      );
      const msg = `Đã xử lý ${res.processed} mẫu: ${res.succeeded.length} thành công, ${res.failed.length} lỗi.`;
      setBatchRes(msg);
      toast(msg, res.failed.length ? "warn" : "ok");
      onProjectDataChanged();
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setBatchBusy(false);
    }
  }

  async function handleRunErrorAnalysis() {
    if (!project || errBusy) return;
    setErrBusy(true);
    try {
      let predictions: unknown = null;
      if (errJsonText.trim()) {
        predictions = JSON.parse(errJsonText);
      }
      const res: ErrorAnalysisData = await request(
        `projects/${encodeURIComponent(project.id)}/error-analysis`,
        {
          predictions,
          iou_thresh: errIou / 100,
          conf_thresh: errConf / 100,
        },
        { project: "" },
      );
      setErrData(res);
      toast(
        `Phân tích xong ${res.summary.evaluated_samples} mẫu (F1 = ${Math.round(res.summary.f1 * 100)}%).`,
        "ok",
      );
    } catch (err) {
      toast((err as Error).message || "JSON dự đoán không hợp lệ", "error");
    } finally {
      setErrBusy(false);
    }
  }

  async function handleCreateToken(e: React.FormEvent) {
    e.preventDefault();
    if (!tokName.trim() || tokBusy) return;
    setTokBusy(true);
    try {
      const created = await request(
        "tokens",
        { name: tokName.trim(), scope: tokScope },
        { project: "" },
      );
      setNewTokenRaw(created.token);
      setTokName("");
      setCopiedToken(false);
      toast("Đã tạo API Token mới — hãy sao chép ngay!", "ok");
      await loadTokens();
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setTokBusy(false);
    }
  }

  if (!project) {
    return (
      <section className="pro-hub">
        <div className="trash-empty">
          Chọn hoặc tạo dự án để dùng Data Engine.
        </div>
      </section>
    );
  }

  const maxClassCount = Math.max(
    1,
    ...(health?.class_distribution.map((c) => c.count) || [1]),
  );

  return (
    <section className="pro-hub" aria-label="Dữ liệu và ML Pro">
      <div className="pro-hub-head">
        <div>
          <h1>
            <Activity size={18} aria-hidden="true" />{" "}
            {lang === "en" ? "Data Engine & ML Pro" : "Dữ liệu và ML Pro"}
          </h1>
          <small>
            {project.name} ·{" "}
            {lang === "en"
              ? "Dataset Health, anti-leakage Splits, manifest Snapshots, Annotation Import, Error Analysis & API Tokens"
              : "Sức khỏe dữ liệu, Chia tập chống rò rỉ, Snapshot bất biến, Nhập nhãn, Phân tích lỗi Model và API Tokens"}
          </small>
        </div>
      </div>

      <div
        className="qa-filter-pills"
        role="tablist"
        aria-label="Mục Data Engine"
      >
        {(
          [
            ["health", <Activity size={13} />, "Sức khỏe dữ liệu"],
            ["snapshots", <Camera size={13} />, "Snapshots và Chia tập"],
            ["import_ai", <Sparkles size={13} />, "Nhập nhãn và AI"],
            ["errors", <Target size={13} />, "Phân tích lỗi (FP/FN)"],
            ["tokens", <KeyRound size={13} />, "API Tokens"],
          ] as const
        ).map(([id, icon, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            className={"qa-pill" + (tab === id ? " is-active" : "")}
            onClick={() => setTab(id)}
          >
            {icon}
            <span>{label}</span>
          </button>
        ))}
      </div>

      {/* 1. DATASET HEALTH */}
      {tab === "health" && (
        <div className="de-panel">
          <div className="de-bar">
            <strong>Tổng quan chất lượng và cân bằng lớp</strong>
            <button
              type="button"
              className="proj-btn is-sm"
              disabled={healthLoading}
              onClick={() => void loadHealth()}
            >
              <RefreshCw
                size={13}
                className={healthLoading ? "rp-spin" : undefined}
              />
              <span>Quét lại</span>
            </button>
          </div>

          {healthLoading && !health ? (
            <div className="trash-empty">
              <Loader2 size={15} className="rp-spin" /> Đang phân tích dữ liệu…
            </div>
          ) : health ? (
            <>
              <div className="de-kpi-grid">
                <div className="de-kpi">
                  <span>Mẫu đã có nhãn</span>
                  <strong>
                    {health.summary.labeled_samples}/
                    {health.summary.total_samples}
                  </strong>
                  <small>{health.summary.empty_samples_count} mẫu trống</small>
                </div>
                <div className="de-kpi">
                  <span>Tổng số nhãn</span>
                  <strong>{health.summary.total_annotations}</strong>
                  <small>
                    TB {health.summary.avg_annotations_per_sample} nhãn/ảnh
                  </small>
                </div>
                <div className="de-kpi">
                  <span>Độ lệch lớp</span>
                  <strong>{health.summary.imbalance_ratio}×</strong>
                  <small>
                    {health.summary.imbalance_ratio > 5
                      ? "Cần cân bằng thêm lớp ít"
                      : "Phân bố tương đối ổn"}
                  </small>
                </div>
                <div className="de-kpi">
                  <span>Cảnh báo chất lượng</span>
                  <strong>
                    {health.quality.blurry.length +
                      health.quality.too_dark.length +
                      health.quality.overexposed.length}
                  </strong>
                  <small>
                    {health.quality.near_duplicates.length} cụm gần trùng
                    (dHash)
                  </small>
                </div>
              </div>

              <div className="de-grid-2">
                <div className="de-card">
                  <h3>Phân bố lớp nhãn</h3>
                  <div className="de-bars">
                    {health.class_distribution.map((c) => (
                      <div key={c.cls} className="de-bar-row">
                        <span className="de-bar-label">{c.cls}</span>
                        <div className="de-bar-track">
                          <div
                            style={{
                              width: `${Math.round((c.count / maxClassCount) * 100)}%`,
                            }}
                          />
                        </div>
                        <strong>{c.count}</strong>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="de-card">
                  <h3>Chỉ số theo loại bài toán ({health.task_type})</h3>
                  {health.modality_metrics.size_buckets ? (
                    <div className="de-size-grid">
                      <div>
                        <span>Nhỏ (&lt;32² px)</span>
                        <strong>
                          {health.modality_metrics.size_buckets.small}
                        </strong>
                      </div>
                      <div>
                        <span>Vừa (32²–96² px)</span>
                        <strong>
                          {health.modality_metrics.size_buckets.medium}
                        </strong>
                      </div>
                      <div>
                        <span>Lớn (&gt;96² px)</span>
                        <strong>
                          {health.modality_metrics.size_buckets.large}
                        </strong>
                      </div>
                    </div>
                  ) : health.task_type === "pair_detection" ? (
                    <div className="de-size-grid">
                      <div>
                        <span>Cặp có thay đổi</span>
                        <strong>
                          {health.modality_metrics.pair_changed ?? 0}
                        </strong>
                      </div>
                      <div>
                        <span>Cặp không đổi</span>
                        <strong>
                          {health.modality_metrics.pair_unchanged ?? 0}
                        </strong>
                      </div>
                    </div>
                  ) : health.task_type === "classification" ? (
                    <p className="de-note">
                      Số mẫu gắn đa nhãn:{" "}
                      <strong>
                        {health.modality_metrics.multi_label_samples ?? 0}
                      </strong>
                    </p>
                  ) : (
                    <p className="de-note">
                      Tổng điểm mốc (Keypoints):{" "}
                      <strong>
                        {health.modality_metrics.keypoint_total ?? 0}
                      </strong>
                    </p>
                  )}

                  <h4 style={{ marginTop: 12 }}>
                    Ảnh mờ / Lỗi sáng và Gần trùng (dHash)
                  </h4>
                  <div className="de-flags-list">
                    {health.quality.blurry.length > 0 && (
                      <div className="de-flag-row">
                        <AlertTriangle size={13} />
                        <span>
                          Ảnh mờ ({health.quality.blurry.length}):{" "}
                          {health.quality.blurry.slice(0, 6).map((k) => (
                            <button
                              key={k}
                              type="button"
                              className="de-link-chip"
                              onClick={() => onOpenSample(k)}
                            >
                              {k}
                            </button>
                          ))}
                        </span>
                      </div>
                    )}
                    {health.quality.too_dark.length > 0 && (
                      <div className="de-flag-row">
                        <AlertTriangle size={13} />
                        <span>
                          Ảnh quá tối ({health.quality.too_dark.length}):{" "}
                          {health.quality.too_dark.slice(0, 6).map((k) => (
                            <button
                              key={k}
                              type="button"
                              className="de-link-chip"
                              onClick={() => onOpenSample(k)}
                            >
                              {k}
                            </button>
                          ))}
                        </span>
                      </div>
                    )}
                    {health.quality.near_duplicates.map((cl, i) => (
                      <div key={i} className="de-flag-row">
                        <AlertTriangle size={13} />
                        <span>
                          Cụm {cl.exact ? "trùng khớp" : "gần trùng"} (d≤
                          {cl.max_hamming}):{" "}
                          {cl.keys.slice(0, 5).map((k) => (
                            <button
                              key={k}
                              type="button"
                              className="de-link-chip"
                              onClick={() => onOpenSample(k)}
                            >
                              {k}
                            </button>
                          ))}
                        </span>
                      </div>
                    ))}
                    {!health.quality.blurry.length &&
                      !health.quality.too_dark.length &&
                      !health.quality.overexposed.length &&
                      !health.quality.near_duplicates.length && (
                        <small className="de-note">
                          Không phát hiện ảnh mờ, lỗi phơi sáng hay ảnh trùng
                          lặp.
                        </small>
                      )}
                  </div>
                </div>
              </div>
            </>
          ) : null}
        </div>
      )}

      {/* 2. SNAPSHOTS & GROUP-AWARE SPLIT */}
      {tab === "snapshots" && (
        <div className="de-panel">
          <div className="de-grid-2">
            <form
              className="de-card"
              onSubmit={(e) => void handleCreateSnapshot(e)}
            >
              <h3>Tạo Snapshot bất biến (Manifest-only)</h3>
              <p className="de-note">
                Đóng băng danh sách mẫu, hash ảnh, tọa độ nhãn và cấu hình chia
                tập. Không nhân bản file ảnh nên không tốn ổ cứng.
              </p>
              <label className="de-field">
                <span>Tên phiên bản Snapshot *</span>
                <input
                  type="text"
                  required
                  placeholder="vd: v1.0-uav-baseline"
                  value={snapName}
                  onChange={(e) => setSnapName(e.target.value)}
                />
              </label>
              <label className="de-field">
                <span>Ghi chú phiên bản</span>
                <input
                  type="text"
                  placeholder="Mô tả thay đổi / thí nghiệm…"
                  value={snapNotes}
                  onChange={(e) => setSnapNotes(e.target.value)}
                />
              </label>

              <div className="de-split-row">
                <label className="de-field">
                  <span>Train ({trainRatio}%)</span>
                  <input
                    type="range"
                    min={10}
                    max={90}
                    step={5}
                    value={trainRatio}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setTrainRatio(v);
                      if (v + valRatio > 100) setValRatio(100 - v);
                    }}
                  />
                </label>
                <label className="de-field">
                  <span>
                    Val ({valRatio}%) · Test ({testRatio}%)
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={100 - trainRatio}
                    step={5}
                    value={valRatio}
                    onChange={(e) => setValRatio(Number(e.target.value))}
                  />
                </label>
              </div>

              <label className="de-field">
                <span>Chống rò rỉ dữ liệu (Group-aware Split)</span>
                <select
                  value={groupBy}
                  onChange={(e) =>
                    setGroupBy(e.target.value as "none" | "prefix" | "folder")
                  }
                >
                  <option value="prefix">
                    Gom nhóm theo tiền tố tên ảnh (vd: video1_001, video1_002)
                  </option>
                  <option value="folder">Gom nhóm theo thư mục</option>
                  <option value="none">Chia ngẫu nhiên độc lập</option>
                </select>
              </label>

              <div className="de-btn-row">
                <button
                  type="submit"
                  className="proj-btn is-sm is-primary"
                  disabled={snapBusy || !snapName.trim()}
                >
                  {snapBusy ? (
                    <Loader2 size={13} className="rp-spin" />
                  ) : (
                    <Camera size={13} />
                  )}
                  <span>Đóng băng Snapshot</span>
                </button>
                <select
                  aria-label="Định dạng tải trực tiếp Split"
                  value={splitFmt}
                  onChange={(e) =>
                    setSplitFmt(e.target.value as "yolo" | "coco")
                  }
                >
                  <option value="yolo">YOLO Split (.zip)</option>
                  <option value="coco">COCO Split (.zip)</option>
                </select>
                <a
                  className="proj-btn is-sm"
                  href={`/api/projects/${encodeURIComponent(project.id)}/export-split?format=${splitFmt}&train=${(trainRatio / 100).toFixed(2)}&val=${(valRatio / 100).toFixed(2)}&test=${(testRatio / 100).toFixed(2)}&group_by=${groupBy}`}
                  download
                >
                  <Download size={13} />
                  <span>Tải Split ngay</span>
                </a>
              </div>
            </form>

            <div className="de-card">
              <h3>Các bản Snapshot đã lưu ({snapshots.length})</h3>
              {snapshots.length === 0 ? (
                <p className="de-note">Chưa có bản Snapshot nào.</p>
              ) : (
                <div className="trash-list">
                  {snapshots.map((sn) => (
                    <div key={sn.id} className="trash-row">
                      <div className="trash-row-info">
                        <strong>{sn.name}</strong>
                        <small>
                          {sn.sample_count} mẫu · {sn.box_count} nhãn ·{" "}
                          {sn.split_config.counts
                            ? `T:${sn.split_config.counts.train} / V:${sn.split_config.counts.val} / Te:${sn.split_config.counts.test}`
                            : sn.split_config.group_by}
                        </small>
                      </div>
                      <div className="trash-row-actions">
                        <a
                          className="proj-btn is-sm"
                          href={`/api/projects/${encodeURIComponent(project.id)}/snapshots/${encodeURIComponent(sn.id)}/export?format=yolo`}
                          download
                        >
                          YOLO
                        </a>
                        <a
                          className="proj-btn is-sm"
                          href={`/api/projects/${encodeURIComponent(project.id)}/snapshots/${encodeURIComponent(sn.id)}/export?format=coco`}
                          download
                        >
                          COCO
                        </a>
                        <button
                          type="button"
                          className="proj-icon-btn is-danger-icon"
                          aria-label={`Xóa snapshot ${sn.name}`}
                          onClick={async () => {
                            const ok = await confirm({
                              title: `Xóa Snapshot "${sn.name}"?`,
                              message:
                                "Chỉ xóa manifest đóng băng; ảnh và nhãn hiện tại trong dự án không bị ảnh hưởng.",
                              danger: true,
                              confirmLabel: "Xóa Snapshot",
                            });
                            if (!ok) return;
                            await request(
                              `projects/${encodeURIComponent(project.id)}/snapshots/${encodeURIComponent(sn.id)}`,
                              undefined,
                              { method: "DELETE", project: "" },
                            );
                            await loadSnapshots();
                          }}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 3. IMPORT ANNOTATIONS & BATCH PRE-LABEL */}
      {tab === "import_ai" && (
        <div className="de-panel">
          <div className="de-grid-2">
            <div className="de-card">
              <h3>
                <Upload size={14} aria-hidden="true" /> Nhập nhãn có sẵn (COCO
                JSON / YOLO ZIP)
              </h3>
              <p className="de-note">
                Nạp nhãn từ Roboflow / CVAT / LabelImg khớp theo tên tệp ảnh.
                Nhãn sẽ được tạo thành bản nháp để duyệt hoặc sửa ngay trong
                Editor.
              </p>
              <label className="de-file-btn">
                <Upload size={14} />
                <span>
                  {importBusy
                    ? "Đang nạp nhãn…"
                    : "Chọn tệp .json (COCO) hoặc .zip (YOLO)"}
                </span>
                <input
                  type="file"
                  accept=".json,.zip"
                  aria-label="Chọn tệp nhãn COCO JSON hoặc YOLO ZIP"
                  disabled={importBusy}
                  onChange={(e) => void handleImportAnnotations(e)}
                />
              </label>
              {importRes && (
                <div className="proj-alert is-ok" role="status">
                  <Check size={14} />
                  <span>{importRes}</span>
                </div>
              )}
            </div>

            <div className="de-card">
              <h3>
                <Sparkles size={14} aria-hidden="true" /> Batch Pre-labeling (AI
                gán nhãn hàng loạt)
              </h3>
              <p className="de-note">
                Gửi tối đa 50 mẫu chưa gán nhãn tới ML Webhook URL của dự án
                (YOLO / RT-DETR) để tạo gợi ý kèm độ tin cậy Confidence.
              </p>
              <button
                type="button"
                className="proj-btn is-sm is-primary"
                disabled={batchBusy || project.is_legacy}
                onClick={() => void handleBatchPrelabel()}
              >
                {batchBusy ? (
                  <Loader2 size={13} className="rp-spin" />
                ) : (
                  <Sparkles size={13} />
                )}
                <span>Chạy AI gán nhãn mẫu trống</span>
              </button>
              {batchRes && (
                <div className="proj-alert is-ok" role="status">
                  <Check size={14} />
                  <span>{batchRes}</span>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 4. MODEL ERROR ANALYSIS (FP / FN) */}
      {tab === "errors" && (
        <div className="de-panel">
          <div className="de-card">
            <h3>Phân tích lỗi dự đoán Model (FiftyOne-style TP / FP / FN)</h3>
            <p className="de-note">
              Dán JSON dự đoán của model (hoặc để trống để so sánh trực tiếp với
              gợi ý AI đã nạp trên từng mẫu) nhằm tìm nhanh ảnh model sai nhiều
              nhất hoặc nhãn GT bị gán nhầm.
            </p>
            <div className="de-split-row">
              <label className="de-field">
                <span>Ngưỡng IoU ({errIou}%)</span>
                <input
                  type="range"
                  min={20}
                  max={90}
                  step={5}
                  value={errIou}
                  onChange={(e) => setErrIou(Number(e.target.value))}
                />
              </label>
              <label className="de-field">
                <span>Ngưỡng Confidence ({errConf}%)</span>
                <input
                  type="range"
                  min={0}
                  max={95}
                  step={5}
                  value={errConf}
                  onChange={(e) => setErrConf(Number(e.target.value))}
                />
              </label>
            </div>
            <label className="de-field">
              <span>Predictions JSON (tùy chọn)</span>
              <textarea
                rows={4}
                placeholder='[{"sample_id":"img_01","side":"real","cls":"person","xy":[10,20,100,120],"confidence":0.9}]'
                value={errJsonText}
                onChange={(e) => setErrJsonText(e.target.value)}
              />
            </label>
            <div className="de-btn-row">
              <button
                type="button"
                className="proj-btn is-sm is-primary"
                disabled={errBusy}
                onClick={() => void handleRunErrorAnalysis()}
              >
                {errBusy ? (
                  <Loader2 size={13} className="rp-spin" />
                ) : (
                  <Target size={13} />
                )}
                <span>Chạy phân tích lỗi</span>
              </button>
            </div>
          </div>

          {errData && (
            <>
              <div className="de-kpi-grid">
                <div className="de-kpi">
                  <span>Precision</span>
                  <strong>
                    {Math.round(errData.summary.precision * 100)}%
                  </strong>
                  <small>
                    TP {errData.summary.tp} · FP {errData.summary.fp}
                  </small>
                </div>
                <div className="de-kpi">
                  <span>Recall</span>
                  <strong>{Math.round(errData.summary.recall * 100)}%</strong>
                  <small>FN {errData.summary.fn} (bỏ sót)</small>
                </div>
                <div className="de-kpi">
                  <span>F1-Score</span>
                  <strong>{Math.round(errData.summary.f1 * 100)}%</strong>
                  <small>
                    {errData.summary.evaluated_samples} mẫu đánh giá
                  </small>
                </div>
              </div>

              {errData.worst_samples.length > 0 && (
                <div className="de-card">
                  <h3>Top mẫu có sai lệch cao nhất (FP + FN)</h3>
                  <div className="trash-list">
                    {errData.worst_samples.slice(0, 15).map((s) => (
                      <div key={s.id} className="trash-row">
                        <div className="trash-row-info">
                          <strong className="trash-mono">{s.id}</strong>
                          <small>
                            TP: {s.tp} · FP: {s.fp} · FN: {s.fn} (GT:{" "}
                            {s.gt_count} / Pred: {s.pred_count})
                          </small>
                        </div>
                        <button
                          type="button"
                          className="proj-btn is-sm"
                          onClick={() => onOpenSample(s.id)}
                        >
                          <Eye size={13} />
                          <span>Soi trong Editor</span>
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* 5. SCOPED PERSONAL API TOKENS */}
      {tab === "tokens" && (
        <div className="de-panel">
          <div className="de-grid-2">
            <form
              className="de-card"
              onSubmit={(e) => void handleCreateToken(e)}
            >
              <h3>Tạo Personal API Token (CI / Script Train)</h3>
              <p className="de-note">
                Token được băm SHA-256 trong DB và chỉ hiển thị nguyên bản đúng
                1 lần duy nhất lúc tạo (giống GitHub PAT).
              </p>
              <label className="de-field">
                <span>Tên token *</span>
                <input
                  type="text"
                  required
                  placeholder="vd: colab-yolo-train"
                  value={tokName}
                  onChange={(e) => setTokName(e.target.value)}
                />
              </label>
              <label className="de-field">
                <span>Phạm vi quyền (Scope)</span>
                <select
                  value={tokScope}
                  onChange={(e) =>
                    setTokScope(e.target.value as "read_only" | "read_write")
                  }
                >
                  <option value="read_only">
                    read_only — Chỉ đọc và tải dataset / snapshot (Khuyên dùng)
                  </option>
                  <option value="read_write">
                    read_write — Đọc và đẩy ảnh / gợi ý qua API
                  </option>
                </select>
              </label>
              <button
                type="submit"
                className="proj-btn is-sm is-primary"
                disabled={tokBusy || !tokName.trim()}
              >
                <KeyRound size={13} />
                <span>Tạo API Token</span>
              </button>

              {newTokenRaw && (
                <div className="de-token-reveal" role="status">
                  <strong>Sao chép ngay (sẽ không hiển thị lại):</strong>
                  <div className="de-token-code-row">
                    <code>{newTokenRaw}</code>
                    <button
                      type="button"
                      className="proj-btn is-sm"
                      onClick={() => {
                        void navigator.clipboard?.writeText(newTokenRaw);
                        setCopiedToken(true);
                      }}
                    >
                      {copiedToken ? <Check size={12} /> : <Copy size={12} />}
                      <span>{copiedToken ? "Đã chép" : "Chép"}</span>
                    </button>
                  </div>
                </div>
              )}
            </form>

            <div className="de-card">
              <h3>API Tokens đang hoạt động ({tokens.length})</h3>
              {tokens.length === 0 ? (
                <p className="de-note">Chưa có API token nào.</p>
              ) : (
                <div className="trash-list">
                  {tokens.map((tk) => (
                    <div key={tk.id} className="trash-row">
                      <div className="trash-row-info">
                        <strong>{tk.name}</strong>
                        <small>
                          <code>{tk.prefix}</code> ·{" "}
                          <span className="qa-tag">{tk.scope}</span>
                        </small>
                      </div>
                      <button
                        type="button"
                        className="proj-btn is-danger is-sm"
                        onClick={async () => {
                          await request(
                            `tokens/${encodeURIComponent(tk.id)}`,
                            undefined,
                            { method: "DELETE", project: "" },
                          );
                          toast(`Đã thu hồi token "${tk.name}".`, "ok");
                          await loadTokens();
                        }}
                      >
                        Thu hồi
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
