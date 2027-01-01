import { useState, useRef } from "react";
import { Film, Scissors, Check, Loader2, AlertCircle } from "lucide-react";
import { useLocale } from "../../shared/i18n";
import { CustomSelect } from "../../shared/CustomSelect";

function computeCanvasDhash(
  ctx: CanvasRenderingContext2D,
  srcCanvas: HTMLCanvasElement,
): bigint {
  ctx.drawImage(srcCanvas, 0, 0, 9, 8);
  const data = ctx.getImageData(0, 0, 9, 8).data;
  let hash = 0n;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      const i1 = (y * 9 + x) * 4;
      const i2 = (y * 9 + x + 1) * 4;
      const g1 = 0.299 * data[i1] + 0.587 * data[i1 + 1] + 0.114 * data[i1 + 2];
      const g2 = 0.299 * data[i2] + 0.587 * data[i2 + 1] + 0.114 * data[i2 + 2];
      hash = (hash << 1n) | (g1 > g2 ? 1n : 0n);
    }
  }
  return hash;
}

function hamming64(a: bigint, b: bigint): number {
  let x = a ^ b;
  let cnt = 0;
  while (x > 0n) {
    cnt += Number(x & 1n);
    x >>= 1n;
  }
  return cnt;
}

export function VideoExtractor({
  onFramesExtracted,
}: {
  onFramesExtracted: (files: File[]) => void;
}) {
  const { lang } = useLocale();
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [fps, setFps] = useState(1);
  const [maxFrames, setMaxFrames] = useState(40);
  const [dedupStatic, setDedupStatic] = useState(true);
  const [extracting, setExtracting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const cancelRef = useRef(false);

  async function extractFrames() {
    if (!videoFile || extracting) return;
    setExtracting(true);
    setError("");
    setProgress(0);
    setStatus("");
    cancelRef.current = false;

    const blobUrl = URL.createObjectURL(videoFile);
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";
    video.src = blobUrl;

    try {
      await new Promise<void>((resolve, reject) => {
        video.onloadedmetadata = () => resolve();
        video.onerror = () =>
          reject(
            new Error(
              lang === "en"
                ? "Could not decode this video in the browser."
                : "Trình duyệt không giải mã được định dạng video này (hãy dùng MP4 H.264 hoặc WebM).",
            ),
          );
      });

      const dur = Number.isFinite(video.duration) ? video.duration : 0;
      const vw = video.videoWidth || 640;
      const vh = video.videoHeight || 360;
      const step = 1 / Math.max(0.2, fps);
      const timestamps: number[] = [];
      for (
        let t = 0;
        t <= Math.max(0, dur - 0.05) && timestamps.length < maxFrames;
        t += step
      ) {
        timestamps.push(t);
      }
      if (!timestamps.length) timestamps.push(0);

      const frameCanvas = document.createElement("canvas");
      frameCanvas.width = vw;
      frameCanvas.height = vh;
      const frameCtx = frameCanvas.getContext("2d");
      const hashCanvas = document.createElement("canvas");
      hashCanvas.width = 9;
      hashCanvas.height = 8;
      const hashCtx = hashCanvas.getContext("2d", { willReadFrequently: true });
      if (!frameCtx || !hashCtx) throw new Error("Canvas 2D unavailable");

      const stem =
        videoFile.name
          .replace(/\.[^.]+$/, "")
          .replace(/[^a-zA-Z0-9_-]+/g, "_")
          .slice(0, 32) || "video";
      const outFiles: File[] = [];
      let prevHash: bigint | null = null;
      let skippedStatic = 0;

      for (let i = 0; i < timestamps.length; i++) {
        if (cancelRef.current) break;
        const ts = timestamps[i];
        await new Promise<void>((resolve) => {
          video.onseeked = () => resolve();
          video.currentTime = ts;
        });
        frameCtx.drawImage(video, 0, 0, vw, vh);
        if (dedupStatic) {
          const h = computeCanvasDhash(hashCtx, frameCanvas);
          if (prevHash !== null && hamming64(prevHash, h) <= 4) {
            skippedStatic += 1;
            setProgress(Math.round(((i + 1) / timestamps.length) * 100));
            continue;
          }
          prevHash = h;
        }
        const blob = await new Promise<Blob | null>((resolve) =>
          frameCanvas.toBlob(resolve, "image/jpeg", 0.92),
        );
        if (blob) {
          const idxStr = String(outFiles.length + 1).padStart(4, "0");
          outFiles.push(
            new File([blob], `${stem}_f${idxStr}.jpg`, { type: "image/jpeg" }),
          );
        }
        setProgress(Math.round(((i + 1) / timestamps.length) * 100));
      }

      if (!outFiles.length) {
        setError(
          lang === "en"
            ? "No frames extracted."
            : "Không trích xuất được khung hình nào.",
        );
      } else {
        setStatus(
          lang === "en"
            ? `Extracted ${outFiles.length} frame(s)${skippedStatic ? ` (skipped ${skippedStatic} static)` : ""}. Ready to upload!`
            : `Đã tách ${outFiles.length} khung hình${skippedStatic ? ` (lọc bỏ ${skippedStatic} khung tĩnh)` : ""}. Đã nạp sẵn vào hàng chờ tải lên!`,
        );
        onFramesExtracted(outFiles);
      }
    } catch (e) {
      setError((e as Error).message || "Lỗi tách khung hình video.");
    } finally {
      URL.revokeObjectURL(blobUrl);
      setExtracting(false);
    }
  }

  return (
    <div className="vid-box">
      <div className="vid-head">
        <Film size={15} aria-hidden="true" />
        <div>
          <strong>
            {lang === "en"
              ? "Browser Video-to-Frames Extractor"
              : "Tách khung hình từ Video (chạy ngay trên trình duyệt)"}
          </strong>
          <small>
            {lang === "en"
              ? "Drop .mp4/.webm/.mov — frames are sampled client-side with static-frame deduplication."
              : "Chọn file .mp4 / .webm / .mov — tự động trích xuất ảnh và lọc bỏ khung tĩnh giống nhau không tốn server."}
          </small>
        </div>
      </div>

      <label className="vid-file-row">
        <input
          type="file"
          accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
          aria-label="Chọn tệp video để tách khung hình"
          disabled={extracting}
          onChange={(e) => {
            setVideoFile(e.target.files?.[0] || null);
            setError("");
            setStatus("");
          }}
        />
      </label>

      <div className="vid-controls">
        <label>
          <span>FPS</span>
          <CustomSelect
            ariaLabel="Tốc độ trích xuất FPS"
            value={String(fps)}
            disabled={extracting}
            onChange={(v) => setFps(Number(v))}
            options={[
              { value: "0.5", label: "0.5 fps" },
              { value: "1", label: "1 fps" },
              { value: "2", label: "2 fps" },
              { value: "5", label: "5 fps" },
            ]}
          />
        </label>
        <label>
          <span>{lang === "en" ? "Max frames" : "Tối đa"}</span>
          <input
            type="number"
            aria-label="Số khung hình tối đa"
            min={5}
            max={200}
            value={maxFrames}
            disabled={extracting}
            onChange={(e) =>
              setMaxFrames(
                Math.max(5, Math.min(200, Number(e.target.value) || 40)),
              )
            }
          />
        </label>
        <label className="vid-check">
          <input
            type="checkbox"
            checked={dedupStatic}
            disabled={extracting}
            onChange={(e) => setDedupStatic(e.target.checked)}
          />
          <span>
            {lang === "en"
              ? "Skip static frames (dHash)"
              : "Lọc bỏ khung tĩnh (dHash)"}
          </span>
        </label>
      </div>

      <div className="vid-actions">
        <button
          type="button"
          className="proj-btn is-sm is-primary"
          disabled={!videoFile || extracting}
          onClick={() => void extractFrames()}
        >
          {extracting ? (
            <Loader2 size={13} className="rp-spin" />
          ) : (
            <Scissors size={13} />
          )}
          <span>
            {extracting
              ? `Đang tách… ${progress}%`
              : lang === "en"
                ? "Extract frames"
                : "Tách khung hình"}
          </span>
        </button>
      </div>

      {status && (
        <div className="proj-alert is-ok" role="status">
          <Check size={14} aria-hidden="true" />
          <span>{status}</span>
        </div>
      )}
      {error && (
        <div className="proj-alert is-error" role="alert">
          <AlertCircle size={14} aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
}
