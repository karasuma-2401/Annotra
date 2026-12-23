import {
  triggerJsonBlobDownload,
  formatBytes,
  makeTimestampSlug,
} from "../../shared/download";
import { isRecord } from "../../shared/values";
import {
  type InsightsPayload,
  type ReleaseDownloadState,
  slugifyFilePart,
  formatTimeShort,
} from "./report";
import { useState, useRef, useEffect, useCallback } from "react";

export function useExport(
  request: (path: string, data?: unknown) => Promise<unknown>,
  data: InsightsPayload | null,
) {
  const [releaseLoading, setReleaseLoading] = useState(false);
  const [releaseError, setReleaseError] = useState<string | null>(null);
  const [lastRelease, setLastRelease] = useState<ReleaseDownloadState | null>(
    null,
  );
  const [snapshotNotice, setSnapshotNotice] = useState<string | null>(null);
  const [showReleasePreview, setShowReleasePreview] = useState(false);
  const [copiedJson, setCopiedJson] = useState(false);
  const copyTimerRef = useRef<number | null>(null);
  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);
  const handleDownloadRelease = useCallback(async () => {
    setReleaseLoading(true);
    setReleaseError(null);
    try {
      const result: unknown = await request("release");
      const now = new Date();
      const versionTag = slugifyFilePart(
        (data?.project ?? "").trim().slice(0, 10),
      );
      let filename = `annotra-${versionTag}-pilot-${makeTimestampSlug(now)}.json`;
      let jsonText: string;

      if (result instanceof Blob) {
        jsonText = await result.text();
      } else if (typeof result === "string") {
        jsonText = result;
      } else {
        if (
          isRecord(result) &&
          typeof result.filename === "string" &&
          result.filename.trim() !== ""
        ) {
          filename = result.filename.trim().endsWith(".json")
            ? result.filename.trim()
            : `${result.filename.trim()}.json`;
        }
        jsonText = JSON.stringify(result ?? {}, null, 2);
      }

      const bytes = triggerJsonBlobDownload(jsonText, filename);
      setLastRelease({
        filename,
        bytes,
        at: now,
        jsonText,
      });
    } catch (err: unknown) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : "Không thể xuất tệp dữ liệu. Vui lòng thử lại.";
      setReleaseError(message);
    } finally {
      setReleaseLoading(false);
    }
  }, [request, data?.project]);
  const handleDownloadInsightsSnapshot = useCallback(() => {
    if (!data) return;
    const now = new Date();
    const versionTag = slugifyFilePart(data.project.trim().slice(0, 10));
    const filename = `annotra-${versionTag}-bao-cao-${makeTimestampSlug(now)}.json`;
    const jsonText = JSON.stringify(data, null, 2);
    const bytes = triggerJsonBlobDownload(jsonText, filename);
    setSnapshotNotice(
      `Đã tải tệp ${filename} (${formatBytes(bytes)}) lúc ${formatTimeShort(now)}.`,
    );
  }, [data]);
  const handleCopyReleaseJson = useCallback(async () => {
    if (!lastRelease || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(lastRelease.jsonText);
      setCopiedJson(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedJson(false);
      }, 2000);
    } catch {
      // Ignore clipboard permission failures gracefully.
    }
  }, [lastRelease]);
  return {
    releaseLoading,
    releaseError,
    lastRelease,
    snapshotNotice,
    showReleasePreview,
    setShowReleasePreview,
    copiedJson,
    handleDownloadRelease,
    handleDownloadInsightsSnapshot,
    handleCopyReleaseJson,
  };
}
