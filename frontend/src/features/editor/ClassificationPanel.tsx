import React from "react";
import { Check } from "lucide-react";
import { useLocale } from "../../shared/i18n";
import { colors } from "./Viewer";
import { type Draft, type Task } from "./types";

export function ClassificationPanel({
  task,
  draft,
  frozen,
  onToggleLabel,
}: {
  task: Task;
  draft: Draft;
  frozen: boolean;
  onToggleLabel: (label: string) => void;
}) {
  const { lang } = useLocale();
  const selected = new Set(draft.labels ?? []);
  const multi = !!task.schema?.multi_label;
  const classDefs = task.schema?.classes;

  return (
    <div className="clf-panel">
      <div className="clf-hint">
        {multi
          ? lang === "en"
            ? "Select one or more labels (keys 1–9)."
            : "Chọn một hoặc nhiều nhãn cho ảnh này (phím 1–9)."
          : lang === "en"
            ? "Select one label for this image (keys 1–9)."
            : "Chọn một nhãn phân loại cho ảnh này (phím 1–9)."}
      </div>
      <div className="clf-options">
        {task.classes.map((clsName, idx) => {
          const active = selected.has(clsName);
          const color =
            classDefs?.[idx]?.color || colors[idx % colors.length] || "#f0b429";
          return (
            <button
              key={clsName}
              type="button"
              disabled={frozen}
              aria-pressed={active}
              className={"clf-btn" + (active ? " is-selected" : "")}
              style={{ "--cls-color": color } as React.CSSProperties}
              onClick={() => onToggleLabel(clsName)}
            >
              <span className="clf-swatch" aria-hidden="true" />
              <span className="clf-key">{idx + 1}</span>
              <span>{clsName}</span>
              {active && <Check size={15} className="clf-check" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}
