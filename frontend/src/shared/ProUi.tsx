import React, {
  createContext,
  useContext,
  useState,
  useCallback,
  useEffect,
  useRef,
} from "react";
import {
  CheckCircle2,
  AlertCircle,
  Info,
  AlertTriangle,
  X,
  Search,
  CornerDownLeft,
} from "lucide-react";
import { useLocale } from "./i18n";

export type ToastTone = "ok" | "error" | "info" | "warn";

type ToastItem = {
  id: number;
  tone: ToastTone;
  message: string;
};

export type ConfirmOptions = {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  requireText?: string;
};

export type CommandItem = {
  id: string;
  group: string;
  label: string;
  hint?: string;
  icon?: React.ReactNode;
  run: () => void;
};

type ProUiContextValue = {
  toast: (message: string, tone?: ToastTone) => void;
  confirm: (opts: ConfirmOptions) => Promise<boolean>;
};

const ProUiContext = createContext<ProUiContextValue>({
  toast: () => {},
  confirm: async () => true,
});

export function useProUi() {
  return useContext(ProUiContext);
}

export function ProUiProvider({ children }: { children: React.ReactNode }) {
  const { lang } = useLocale();
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const [pendingConfirm, setPendingConfirm] = useState<{
    opts: ConfirmOptions;
    resolve: (ok: boolean) => void;
  } | null>(null);
  const [typedText, setTypedText] = useState("");

  const toast = useCallback((message: string, tone: ToastTone = "ok") => {
    const id = nextId.current++;
    setToasts((prev) => [{ id, tone, message }, ...prev.slice(0, 2)]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 3600);
  }, []);

  const confirm = useCallback((opts: ConfirmOptions) => {
    setTypedText("");
    return new Promise<boolean>((resolve) => {
      setPendingConfirm({ opts, resolve });
    });
  }, []);

  function settleConfirm(ok: boolean) {
    if (!pendingConfirm) return;
    const { resolve } = pendingConfirm;
    setPendingConfirm(null);
    setTypedText("");
    resolve(ok);
  }

  useEffect(() => {
    if (!pendingConfirm) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        settleConfirm(false);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pendingConfirm]);

  const confirmDisabled =
    !!pendingConfirm?.opts.requireText &&
    typedText.trim() !== pendingConfirm.opts.requireText;

  return (
    <ProUiContext.Provider value={{ toast, confirm }}>
      {children}

      {/* Floating Toast Stack */}
      {toasts.length > 0 && (
        <div className="pro-toast-stack" aria-live="polite" aria-atomic="false">
          {toasts.map((item) => (
            <div
              key={item.id}
              className={`pro-toast is-${item.tone}`}
              role="status"
            >
              {item.tone === "ok" && (
                <CheckCircle2 size={15} aria-hidden="true" />
              )}
              {item.tone === "error" && (
                <AlertCircle size={15} aria-hidden="true" />
              )}
              {item.tone === "warn" && (
                <AlertTriangle size={15} aria-hidden="true" />
              )}
              {item.tone === "info" && <Info size={15} aria-hidden="true" />}
              <span>{item.message}</span>
              <button
                type="button"
                className="pro-toast-close"
                aria-label={lang === "en" ? "Dismiss" : "Đóng thông báo"}
                onClick={() =>
                  setToasts((prev) => prev.filter((t) => t.id !== item.id))
                }
              >
                <X size={13} />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Custom Accessible Confirm Dialog */}
      {pendingConfirm && (
        <div
          className="pro-confirm-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) settleConfirm(false);
          }}
        >
          <div
            className={
              "pro-confirm-dialog" +
              (pendingConfirm.opts.danger ? " is-danger" : "")
            }
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="pro-confirm-title"
          >
            <h3 id="pro-confirm-title">{pendingConfirm.opts.title}</h3>
            <p>{pendingConfirm.opts.message}</p>

            {pendingConfirm.opts.requireText && (
              <label className="pro-confirm-type">
                <span>
                  {lang === "en" ? "Type " : "Nhập chính xác "}
                  <code>{pendingConfirm.opts.requireText}</code>
                  {lang === "en" ? " to confirm:" : " để xác nhận:"}
                </span>
                <input
                  type="text"
                  autoFocus
                  value={typedText}
                  placeholder={pendingConfirm.opts.requireText}
                  onChange={(e) => setTypedText(e.target.value)}
                />
              </label>
            )}

            <div className="pro-confirm-actions">
              <button
                type="button"
                className="pro-btn"
                onClick={() => settleConfirm(false)}
              >
                {pendingConfirm.opts.cancelLabel ||
                  (lang === "en" ? "Cancel" : "Hủy")}
              </button>
              <button
                type="button"
                autoFocus={!pendingConfirm.opts.requireText}
                className={
                  "pro-btn " +
                  (pendingConfirm.opts.danger ? "is-danger" : "is-primary")
                }
                disabled={confirmDisabled}
                onClick={() => settleConfirm(true)}
              >
                {pendingConfirm.opts.confirmLabel ||
                  (lang === "en" ? "Confirm" : "Xác nhận")}
              </button>
            </div>
          </div>
        </div>
      )}
    </ProUiContext.Provider>
  );
}

export function CommandPalette({
  open,
  onClose,
  items,
}: {
  open: boolean;
  onClose: () => void;
  items: CommandItem[];
}) {
  const { lang } = useLocale();
  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActiveIdx(0);
    }
  }, [open]);

  const filtered = items
    .filter((item) => {
      const q = query.trim().toLowerCase();
      if (!q) return true;
      return (
        item.label.toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q) ||
        (item.hint || "").toLowerCase().includes(q)
      );
    })
    .slice(0, 14);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIdx((i) => (filtered.length ? (i + 1) % filtered.length : 0));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIdx((i) =>
          filtered.length ? (i - 1 + filtered.length) % filtered.length : 0,
        );
      } else if (e.key === "Enter" && filtered[activeIdx]) {
        e.preventDefault();
        const target = filtered[activeIdx];
        onClose();
        target.run();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, filtered, activeIdx, onClose]);

  if (!open) return null;

  return (
    <div
      className="pro-cmd-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="pro-cmd-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={
          lang === "en" ? "Command palette" : "Tìm kiếm và Lệnh nhanh"
        }
      >
        <div className="pro-cmd-input-row">
          <Search size={15} aria-hidden="true" />
          <input
            type="text"
            autoFocus
            aria-label={
              lang === "en"
                ? "Search projects, samples, or actions"
                : "Tìm dự án, mẫu ảnh hoặc hành động"
            }
            placeholder={
              lang === "en"
                ? "Jump to project, sample, or action… (Esc to close)"
                : "Tìm nhanh dự án, mã ảnh hoặc thao tác… (Esc để đóng)"
            }
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <kbd className="pro-cmd-kbd">Esc</kbd>
        </div>

        <div className="pro-cmd-list" role="listbox">
          {filtered.length === 0 ? (
            <div className="pro-cmd-empty">
              {lang === "en"
                ? "No matching commands or items."
                : "Không tìm thấy kết quả phù hợp."}
            </div>
          ) : (
            filtered.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                role="option"
                aria-selected={idx === activeIdx}
                className={
                  "pro-cmd-item" + (idx === activeIdx ? " is-active" : "")
                }
                onMouseEnter={() => setActiveIdx(idx)}
                onClick={() => {
                  onClose();
                  item.run();
                }}
              >
                <span className="pro-cmd-icon">{item.icon}</span>
                <span className="pro-cmd-copy">
                  <strong>{item.label}</strong>
                  {item.hint && <small>{item.hint}</small>}
                </span>
                <span className="pro-cmd-group">{item.group}</span>
                {idx === activeIdx && (
                  <CornerDownLeft size={12} className="pro-cmd-enter" />
                )}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
