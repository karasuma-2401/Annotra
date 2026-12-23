import {
  triggerJsonBlobDownload,
  makeTimestampSlug,
} from "../../shared/download";
import { type LockedDownloadMeta } from "./types";
import { useState, useCallback } from "react";
import { extractErrorMessage, countRecordsInLocked } from "./pilotData";

export function useLocked(scheduleReset: (fn: () => void, ms: number) => void) {
  const [lockedLoading, setLockedLoading] = useState(false);
  const [lockedError, setLockedError] = useState<string | null>(null);
  const [lockedMeta, setLockedMeta] = useState<LockedDownloadMeta | null>(null);
  const [showLockedPreview, setShowLockedPreview] = useState(false);
  const [copiedLockedJson, setCopiedLockedJson] = useState(false);
  const handleDownloadLocked = useCallback(async () => {
    setLockedLoading(true);
    setLockedError(null);
    try {
      const res = await fetch("/api/locked", {
        method: "GET",
        headers: {
          "X-Studio": "1",
        },
        cache: "no-store",
      });
      const rawText = await res.text();
      let parsed: unknown = null;
      if (rawText.trim()) {
        try {
          parsed = JSON.parse(rawText);
        } catch {
          if (!res.ok) {
            throw new Error(extractErrorMessage(null, res.status, rawText));
          }
          throw new Error(
            "Phản hồi từ máy chủ không phải định dạng JSON hợp lệ.",
          );
        }
      }
      if (!res.ok) {
        throw new Error(extractErrorMessage(parsed, res.status, rawText));
      }
      const now = new Date();
      const filename = `annotra-locked-sandbox-${makeTimestampSlug(now)}.json`;
      const bytes = triggerJsonBlobDownload(rawText, filename);
      setLockedMeta({
        filename,
        bytes,
        at: now,
        recordCount: countRecordsInLocked(parsed),
        jsonText: rawText,
      });
    } catch (err) {
      setLockedError(
        err instanceof Error && err.message
          ? err.message
          : "Chưa thể tải dữ liệu khóa. Hãy đảm bảo mọi mẫu đã hoàn tất và chốt quyết định.",
      );
    } finally {
      setLockedLoading(false);
    }
  }, []);
  const handleCopyLockedJson = useCallback(async () => {
    if (!lockedMeta || !navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(lockedMeta.jsonText);
      setCopiedLockedJson(true);
      scheduleReset(() => setCopiedLockedJson(false), 1800);
    } catch {
      // Ignore clipboard permission errors
    }
  }, [lockedMeta, scheduleReset]);
  return {
    lockedLoading,
    lockedError,
    lockedMeta,
    showLockedPreview,
    setShowLockedPreview,
    copiedLockedJson,
    handleDownloadLocked,
    handleCopyLockedJson,
  };
}
