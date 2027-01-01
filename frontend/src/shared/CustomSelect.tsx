import React, {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, Search } from "lucide-react";

export type SelectOption = {
  value: string;
  label: string;
  disabled?: boolean;
  hint?: string;
};

export type CustomSelectProps = {
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  name?: string;
  id?: string;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  ariaDescribedBy?: string;
  disabled?: boolean;
  className?: string;
  title?: string;
  searchable?: boolean;
};

export function CustomSelect({
  value,
  defaultValue,
  onChange,
  options,
  placeholder = "",
  name,
  id,
  ariaLabel,
  ariaLabelledBy,
  ariaDescribedBy,
  disabled = false,
  className = "",
  title,
  searchable,
}: CustomSelectProps) {
  const isControlled = value !== undefined;
  const [innerValue, setInnerValue] = useState<string>(
    defaultValue ?? options[0]?.value ?? "",
  );
  const currentValue = isControlled ? value : innerValue;

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(-1);
  const [pos, setPos] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
    placement: "bottom" | "top";
  } | null>(null);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const listId = useId();

  const showSearch = searchable ?? options.length >= 10;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (o) =>
        o.label.toLowerCase().includes(q) ||
        o.value.toLowerCase().includes(q) ||
        (o.hint && o.hint.toLowerCase().includes(q)),
    );
  }, [options, query]);

  const selectedOption = useMemo(
    () => options.find((o) => o.value === currentValue),
    [options, currentValue],
  );

  const commit = useCallback(
    (nextVal: string) => {
      if (!isControlled) setInnerValue(nextVal);
      onChange?.(nextVal);
      setOpen(false);
      setQuery("");
      requestAnimationFrame(() => triggerRef.current?.focus());
    },
    [isControlled, onChange],
  );

  const updatePosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const gap = 4;
    const spaceBelow = vh - rect.bottom - gap - 8;
    const spaceAbove = rect.top - gap - 8;
    const preferredMax = 260;
    const openUp = spaceBelow < 160 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(
      110,
      Math.min(preferredMax, openUp ? spaceAbove : spaceBelow),
    );
    const width = Math.max(rect.width, 130);
    const left = Math.max(8, Math.min(rect.left, vw - width - 8));
    const top = openUp
      ? Math.max(8, rect.top - gap)
      : Math.min(vh - 8, rect.bottom + gap);
    setPos({
      top,
      left,
      width,
      maxHeight,
      placement: openUp ? "top" : "bottom",
    });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, updatePosition, filtered.length]);

  useEffect(() => {
    if (!open) return;
    const idx = filtered.findIndex(
      (o) => o.value === currentValue && !o.disabled,
    );
    setActiveIdx(idx >= 0 ? idx : filtered.findIndex((o) => !o.disabled));
  }, [open, filtered, currentValue]);

  useEffect(() => {
    if (!open) return;
    if (showSearch) {
      requestAnimationFrame(() => searchRef.current?.focus());
    }
    const onPointerDown = (e: MouseEvent) => {
      const t = e.target as Node | null;
      if (
        (triggerRef.current && triggerRef.current.contains(t)) ||
        (menuRef.current && menuRef.current.contains(t))
      ) {
        return;
      }
      setOpen(false);
      setQuery("");
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        setQuery("");
        triggerRef.current?.focus();
      }
    };
    const onScrollOrResize = (e: Event) => {
      if (
        e.type === "scroll" &&
        menuRef.current &&
        e.target instanceof Node &&
        menuRef.current.contains(e.target)
      ) {
        return;
      }
      updatePosition();
    };
    document.addEventListener("mousedown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("resize", onScrollOrResize);
    window.addEventListener("scroll", onScrollOrResize, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("resize", onScrollOrResize);
      window.removeEventListener("scroll", onScrollOrResize, true);
    };
  }, [open, showSearch, updatePosition]);

  const moveActive = (dir: 1 | -1) => {
    if (!filtered.length) return;
    let next = activeIdx;
    for (let i = 0; i < filtered.length; i++) {
      next = (next + dir + filtered.length) % filtered.length;
      if (!filtered[next].disabled) {
        setActiveIdx(next);
        return;
      }
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (!open) {
      if (
        e.key === "ArrowDown" ||
        e.key === "ArrowUp" ||
        e.key === "Enter" ||
        e.key === " "
      ) {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      moveActive(1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      moveActive(-1);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const target = filtered[activeIdx];
      if (target && !target.disabled) commit(target.value);
    } else if (e.key === "Tab") {
      setOpen(false);
      setQuery("");
    }
  };

  return (
    <>
      {name ? <input type="hidden" name={name} value={currentValue} /> : null}
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-describedby={ariaDescribedBy}
        data-value={currentValue}
        disabled={disabled}
        title={title ?? selectedOption?.label ?? placeholder}
        className={
          "cselect-trigger" +
          (open ? " is-open" : "") +
          (!selectedOption ? " is-placeholder" : "") +
          (className ? " " + className : "")
        }
        onClick={(e) => {
          e.stopPropagation();
          if (disabled) return;
          setOpen((v) => !v);
          if (open) setQuery("");
        }}
        onKeyDown={handleKeyDown}
      >
        <span className="cselect-label">
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <ChevronDown
          size={13}
          aria-hidden="true"
          className={"cselect-chevron" + (open ? " is-open" : "")}
        />
      </button>

      {open &&
        pos &&
        createPortal(
          <div
            ref={menuRef}
            className={
              "cselect-popover" +
              (pos.placement === "top" ? " is-top" : " is-bottom")
            }
            style={{
              position: "fixed",
              left: pos.left,
              top: pos.top,
              minWidth: pos.width,
              maxWidth: Math.min(360, window.innerWidth - 16),
              transform:
                pos.placement === "top" ? "translateY(-100%)" : undefined,
            }}
            onMouseDown={(e) => e.stopPropagation()}
          >
            {showSearch && (
              <div className="cselect-search">
                <Search size={12} aria-hidden="true" />
                <input
                  ref={searchRef}
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder="Tìm…"
                  aria-label="Lọc tùy chọn"
                />
              </div>
            )}
            <div
              id={listId}
              role="listbox"
              aria-label={ariaLabel}
              className="cselect-list"
              style={{ maxHeight: pos.maxHeight }}
            >
              {filtered.length === 0 ? (
                <div className="cselect-empty">Không có mục phù hợp</div>
              ) : (
                filtered.map((opt, idx) => {
                  const isSel = opt.value === currentValue;
                  const isAct = idx === activeIdx;
                  return (
                    <button
                      key={opt.value + "::" + idx}
                      type="button"
                      role="option"
                      aria-selected={isSel}
                      data-value={opt.value}
                      disabled={opt.disabled}
                      className={
                        "cselect-option" +
                        (isSel ? " is-selected" : "") +
                        (isAct ? " is-active" : "") +
                        (opt.disabled ? " is-disabled" : "")
                      }
                      onMouseEnter={() => !opt.disabled && setActiveIdx(idx)}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (!opt.disabled) commit(opt.value);
                      }}
                    >
                      <span className="cselect-option-text">
                        <span>{opt.label}</span>
                        {opt.hint ? (
                          <span className="cselect-option-hint">
                            {opt.hint}
                          </span>
                        ) : null}
                      </span>
                      {isSel ? (
                        <Check
                          size={13}
                          aria-hidden="true"
                          className="cselect-check"
                        />
                      ) : null}
                    </button>
                  );
                })
              )}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
