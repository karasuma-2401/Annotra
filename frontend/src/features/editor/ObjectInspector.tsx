import React from "react";
import { Button } from "@radix-ui/themes";
import { Copy, Trash2, Eye, EyeOff, ChevronRight, Check } from "lucide-react";
import { Tool } from "../../shared/Tool";
import { useLocale } from "../../shared/i18n";
import { type Box, colors } from "./Viewer";
import { type Draft, type Task } from "./types";

type ObjectInspectorProps = {
  task: Task;
  draft: Draft;
  selectedId: string;
  hoveredId: string;
  activeClass: string;
  hiddenClasses: Set<string>;
  frozen: boolean;
  onSelect: (id: string, side: string) => void;
  onHover: (id: string) => void;
  onPickClass: (cls: string) => void;
  onToggleClassVisibility: (cls: string) => void;
  onAcceptProposal: () => void;
  onDuplicate: () => void;
  onRemove: () => void;
  onPatch: (values: Partial<Box>) => void;
};

export function ObjectInspector({
  task,
  draft,
  selectedId,
  hoveredId,
  activeClass,
  hiddenClasses,
  frozen,
  onSelect,
  onHover,
  onPickClass,
  onToggleClassVisibility,
  onAcceptProposal,
  onDuplicate,
  onRemove,
  onPatch,
}: ObjectInspectorProps) {
  const { t } = useLocale();
  const o = draft.boxes.find((b) => b.id === selectedId);

  const classCounts = new Map<string, number>();
  for (const b of draft.boxes) {
    if (b.decision !== "rejected") {
      classCounts.set(b.cls, (classCounts.get(b.cls) ?? 0) + 1);
    }
  }

  const field = (
    title: string,
    value: string,
    opts: string[],
    on: (v: string) => void,
    names = opts,
  ) => (
    <label className="field">
      <span>{title}</span>
      <select value={value} onChange={(e) => on(e.target.value)}>
        <option value="">{t("selectPlaceholder")}</option>
        {opts.map((v, i) => (
          <option value={v} key={v}>
            {names[i]}
          </option>
        ))}
      </select>
    </label>
  );

  const decisionText = (decision: string) =>
    ({
      accepted: t("decAccepted"),
      manual: t("decManual"),
      modified: t("decModified"),
      pending: t("decPending"),
      rejected: t("decRejected"),
    })[decision] || decision;

  return (
    <div className="insp-tab-pane">
      <div className="insp-class-strip" aria-label={t("classesAria")}>
        {task.classes.map((c, i) => {
          const count = classCounts.get(c) ?? 0;
          const hidden = hiddenClasses.has(c);
          const color = colors[i] || "#eceff4";
          return (
            <div
              key={c}
              className={
                "insp-class-chip" +
                (activeClass === c ? " is-active" : "") +
                (hidden ? " is-hidden" : "")
              }
              style={{ "--cls-color": color } as React.CSSProperties}
            >
              <button
                type="button"
                className="insp-class-pick"
                onClick={() => onPickClass(c)}
                title={`${i + 1} · ${c}`}
              >
                <span className="insp-class-dot" aria-hidden="true" />
                <span className="insp-class-key">{i + 1}</span>
                <span className="insp-class-name">{c}</span>
                {count > 0 && <span className="insp-class-count">{count}</span>}
              </button>
              <button
                type="button"
                className="insp-class-eye"
                aria-label={hidden ? t("showClass") : t("hideClass")}
                title={hidden ? t("showClass") : t("hideClass")}
                aria-pressed={hidden}
                onClick={() => onToggleClassVisibility(c)}
              >
                {hidden ? <EyeOff size={12} /> : <Eye size={12} />}
              </button>
            </div>
          );
        })}
      </div>

      <div className="objects">
        {draft.boxes.map((b, i) => {
          const sidePrefix =
            b.side === "before" ? "B" : b.side === "real" ? "R" : "A";
          const sideIndex =
            draft.boxes
              .slice(0, i)
              .filter((a) => a.side === b.side && a.decision !== "rejected")
              .length + 1;
          const missingAttrs =
            b.decision !== "rejected" &&
            (!b.valid ||
              !b.occ ||
              (b.side === "after" && b.valid !== "false" && !b.new));
          return (
            <button
              type="button"
              key={b.id}
              className={
                "object-row" +
                (selectedId === b.id ? " active" : "") +
                (hoveredId === b.id ? " is-hovered" : "") +
                (b.decision === "rejected" ? " is-rejected" : "")
              }
              onMouseEnter={() => onHover(b.id)}
              onMouseLeave={() => onHover("")}
              onClick={() => onSelect(b.id, b.side)}
            >
              <strong
                className="object-tag"
                style={{
                  backgroundColor:
                    b.valid === "ambiguous"
                      ? "#cfd5df"
                      : colors[task.classes.indexOf(b.cls)] || "#cfd5df",
                }}
              >
                {sidePrefix}
                {sideIndex}
              </strong>
              <span className="object-cls">{b.cls}</span>
              {missingAttrs && (
                <span className="object-incomplete-dot" aria-hidden="true" />
              )}
              <small className={"object-decision " + b.decision}>
                {decisionText(b.decision)}
              </small>
            </button>
          );
        })}
        {!draft.boxes.length && (
          <small className="objects-empty">{t("emptyObjects")}</small>
        )}
      </div>

      <div className="inspector-body">
        <fieldset disabled={frozen}>
          {o ? (
            <div className="inspector-section is-selected-box">
              <div className="object-actions">
                {o.source !== null && (
                  <Button variant="soft" size="1" onClick={onAcceptProposal}>
                    <Check size={12} aria-hidden="true" />
                    {o.decision === "modified"
                      ? t("quickRestore")
                      : t("quickAccept")}
                  </Button>
                )}
                <Tool
                  icon={<Copy />}
                  label={t("quickCopy")}
                  click={onDuplicate}
                />
                <button
                  type="button"
                  className="danger-btn push"
                  onClick={onRemove}
                >
                  <Trash2 />
                  <span>
                    {o.source === null ? t("quickDelete") : t("quickReject")}
                  </span>
                </button>
              </div>

              {o.decision !== "rejected" ? (
                <>
                  {field(
                    t("classField"),
                    o.cls,
                    task.classes,
                    (v) => v && onPatch({ cls: v }),
                  )}

                  {field(
                    t("validField"),
                    o.valid,
                    ["true", "false", "ambiguous"],
                    (valid) => onPatch({ valid }),
                    [t("validTrue"), t("validFalse"), t("validAmbiguous")],
                  )}

                  {o.side === "after" &&
                    field(
                      t("originField"),
                      o.new,
                      ["true", "false", "ambiguous"],
                      (v) => onPatch({ new: v }),
                      [
                        t("originNew"),
                        t("originExisting"),
                        t("originAmbiguous"),
                      ],
                    )}

                  {o.side === "after" &&
                    o.new === "false" &&
                    field(
                      t("matchBeforeField"),
                      o.match,
                      draft.boxes
                        .filter(
                          (b) =>
                            b.side === "before" &&
                            b.valid === "true" &&
                            b.cls === o.cls &&
                            b.decision !== "rejected",
                        )
                        .map((b) => b.id),
                      (match) => onPatch({ match }),
                      draft.boxes
                        .filter(
                          (b) =>
                            b.side === "before" && b.decision !== "rejected",
                        )
                        .map((b, i) => ({ b, i }))
                        .filter(
                          ({ b }) => b.valid === "true" && b.cls === o.cls,
                        )
                        .map(({ i }) => "B" + (i + 1)),
                    )}

                  {field(
                    t("occlusionField"),
                    o.occ,
                    ["none", "partial", "heavy"],
                    (occ) => onPatch({ occ }),
                    [t("occNone"), t("occPartial"), t("occHeavy")],
                  )}

                  <input
                    placeholder={t("objectNotesPlaceholder")}
                    value={o.notes}
                    onChange={(e) => onPatch({ notes: e.target.value })}
                  />

                  {draft.boxes.some(
                    (b) =>
                      b !== o &&
                      b.side === o.side &&
                      b.decision !== "rejected" &&
                      String(b.xy) === String(o.xy),
                  ) && (
                    <small className="inline-warn">
                      ⚠ {t("duplicateWarn")}
                    </small>
                  )}

                  <details className="coords-disclosure">
                    <summary>
                      <ChevronRight
                        size={13}
                        className="chevron"
                        aria-hidden="true"
                      />
                      <span>{t("advancedCoords")}</span>
                      <span className="coords-summary-val">
                        {Math.round(o.xy[2] - o.xy[0])}×
                        {Math.round(o.xy[3] - o.xy[1])}
                      </span>
                    </summary>
                    <div className="coords" key={o.id + o.xy.join()}>
                      {o.xy.map((v, i) => (
                        <label className="field" key={i}>
                          <span>{["X₁", "Y₁", "X₂", "Y₂"][i]}</span>
                          <input
                            type="number"
                            defaultValue={v}
                            onBlur={(e) => {
                              const q = [...o.xy];
                              q[i] = Number(e.target.value);
                              const [w, h] = task.sizes[o.side];
                              if (
                                q[0] >= 0 &&
                                q[1] >= 0 &&
                                q[2] <= w &&
                                q[3] <= h &&
                                q[2] > q[0] &&
                                q[3] > q[1]
                              ) {
                                if (q[i] !== v) onPatch({ xy: q });
                              } else {
                                e.target.value = String(v);
                              }
                            }}
                          />
                        </label>
                      ))}
                    </div>
                  </details>
                </>
              ) : (
                <p className="inline-note">{t("rejectedHint")}</p>
              )}
            </div>
          ) : (
            draft.boxes.length > 0 && (
              <div className="inspector-section">
                <p className="inline-note">{t("selectObjectHint")}</p>
              </div>
            )
          )}
        </fieldset>
      </div>
    </div>
  );
}
