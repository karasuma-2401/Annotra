import React from "react";

import { Tooltip } from "@radix-ui/themes";

export function Tool({
  icon,
  label,
  shortcut,
  active,
  click,
  disabled = false,
}: {
  icon: React.ReactNode;
  label: string;
  shortcut?: string;
  active?: boolean;
  click: () => void;
  disabled?: boolean;
}) {
  const ariaLabel = shortcut ? `${label} (${shortcut})` : label;
  return (
    <Tooltip
      content={
        shortcut ? (
          <span className="ws-tip">
            <span>{label}</span>
            <kbd className="ws-tip-kbd">{shortcut}</kbd>
          </span>
        ) : (
          label
        )
      }
    >
      <button
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-pressed={active}
        className={"icon-btn" + (active ? " active" : "")}
        onClick={click}
      >
        {icon}
      </button>
    </Tooltip>
  );
}
