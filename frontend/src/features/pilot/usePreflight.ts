import { type PreflightResult } from "./types";
import {
  useState,
  useRef,
  useCallback,
  type ChangeEvent,
  type DragEvent,
} from "react";
import {
  apiFetch,
  normalizePreflightResult,
  readFileText,
  validatePreflightItems,
  cliCommand,
} from "./pilotData";

export function usePreflight(
  scheduleReset: (fn: () => void, ms: number) => void,
) {
  const [preflightFileName, setPreflightFileName] = useState("");
  const [preflightFileSize, setPreflightFileSize] = useState(0);
  const [preflightPayload, setPreflightPayload] = useState<unknown[] | null>(
    null,
  );
  const [preflightResult, setPreflightResult] =
    useState<PreflightResult | null>(null);
  const [preflightLoading, setPreflightLoading] = useState(false);
  const [preflightError, setPreflightError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [copiedCli, setCopiedCli] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const runPreflight = useCallback(async (items: unknown[]) => {
    setPreflightLoading(true);
    setPreflightError(null);
    setPreflightResult(null);
    try {
      const raw = await apiFetch<unknown>("/api/preflight", {
        method: "POST",
        body: items,
      });
      setPreflightResult(normalizePreflightResult(raw));
    } catch (err) {
      setPreflightError(
        err instanceof Error && err.message
          ? err.message
          : "Không thể kiểm tra bộ dữ liệu. Vui lòng thử lại.",
      );
    } finally {
      setPreflightLoading(false);
    }
  }, []);
  const handleSelectedFile = useCallback(
    async (file: File | null) => {
      if (!file) return;
      setPreflightFileName(file.name);
      setPreflightFileSize(file.size);
      setPreflightError(null);
      setPreflightResult(null);
      setPreflightPayload(null);

      try {
        const text = await readFileText(file);
        let parsed: unknown;
        try {
          parsed = JSON.parse(text);
        } catch {
          setPreflightError(
            "Tệp không phải JSON hợp lệ. Vui lòng kiểm tra lại cú pháp tệp bộ dữ liệu.",
          );
          return;
        }
        if (!Array.isArray(parsed)) {
          setPreflightError(
            "Nội dung tệp phải là một mảng JSON ([...]) chứa các mẫu dữ liệu.",
          );
          return;
        }
        const validationError = validatePreflightItems(parsed);
        if (validationError) {
          setPreflightError(validationError);
          return;
        }
        setPreflightPayload(parsed);
        await runPreflight(parsed);
      } catch (err) {
        setPreflightError(
          err instanceof Error && err.message
            ? err.message
            : "Không thể đọc tệp đã chọn.",
        );
      }
    },
    [runPreflight],
  );
  const handleFileChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0] ?? null;
      event.target.value = "";
      void handleSelectedFile(file);
    },
    [handleSelectedFile],
  );
  const handleDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      setIsDragging(false);
      const file = event.dataTransfer.files?.[0] ?? null;
      void handleSelectedFile(file);
    },
    [handleSelectedFile],
  );
  const handleCopyCli = useCallback(async () => {
    if (!navigator.clipboard) return;
    try {
      await navigator.clipboard.writeText(cliCommand);
      setCopiedCli(true);
      scheduleReset(() => setCopiedCli(false), 1800);
    } catch {
      // Ignore clipboard permission errors
    }
  }, [scheduleReset]);
  return {
    preflightFileName,
    preflightFileSize,
    preflightPayload,
    preflightResult,
    preflightLoading,
    preflightError,
    isDragging,
    setIsDragging,
    copiedCli,
    fileInputRef,
    runPreflight,
    handleFileChange,
    handleDrop,
    handleCopyCli,
  };
}
