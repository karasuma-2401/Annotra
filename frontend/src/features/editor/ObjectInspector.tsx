import React from "react";
import { Button } from "@radix-ui/themes";
import {
  Copy,
  Trash2,
  Eye,
  EyeOff,
  ChevronRight,
  Check,
  Lock,
  Unlock,
} from "lucide-react";
import { Tool } from "../../shared/Tool";
import { useLocale } from "../../shared/i18n";
import { CustomSelect } from "../../shared/CustomSelect";
import { type Box, colors } from "./Viewer";
import { type Draft, type Task } from "./types";

type ObjectInspectorProps = {
  task: Task;
  draft: Draft;
  selectedId: string;
  hoveredId: string;
  activeClass: string;
  hiddenClasses: Set<string>;
  lockedIds?: Set<string>;
  onToggleLock?: (box: Box) => void;
  minConfidence?: number;
  onMinConfidenceChange?: (v: number) => void;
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
  lockedIds,
  onToggleLock,
  minConfidence = 0,
  onMinConfidenceChange,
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
  const { t, lang } = useLocale();
  const o = draft.boxes.find((b) => b.id === selectedId);
  const hasConfidence = draft.boxes.some((b) => b.confidence != null);
  const isRescuePair =
    task.is_rescuepair ??
    (task.is_legacy !== false || task.schema?.template === "rescuepair_audit");
  const classColorMap = new Map<string, string>(
    (task.schema?.classes ?? []).map((c) => [c.name, c.color]),
  );
  const colorFor = (name: string, idx?: number) =>
    classColorMap.get(name) ||
    colors[(idx ?? Math.max(0, task.classes.indexOf(name))) % colors.length] ||
    "#eceff4";
  const objAttrs = task.schema?.object_attributes ?? [];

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
      <CustomSelect
        ariaLabel={title}
        value={value}
        onChange={on}
        placeholder={t("selectPlaceholder")}
        options={[
          { value: "", label: t("selectPlaceholder") },
          ...opts.map((v, i) => ({ value: v, label: names[i] })),
        ]}
      />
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
          const color = colorFor(c, i);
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

      {hasConfidence && onMinConfidenceChange && (
        <div className="insp-conf-filter">
          <label>
            <span>
              {lang === "en" ? "AI Confidence" : "Ngưỡng tin cậy AI"} ≥{" "}
              <strong>{Math.round(minConfidence * 100)}%</strong>
            </span>
            <input
              type="range"
              min={0}
              max={95}
              step={5}
              value={Math.round(minConfidence * 100)}
              onChange={(e) =>
                onMinConfidenceChange(Number(e.target.value) / 100)
              }
            />
          </label>
        </div>
      )}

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
            (isRescuePair
              ? !b.valid ||
                !b.occ ||
                (b.side === "after" && b.valid !== "false" && !b.new)
              : objAttrs.some((attr) => {
                  if (!attr.required) return false;
                  if (
                    attr.applies_to_side !== "all" &&
                    b.side !== attr.applies_to_side
                  )
                    return false;
                  const val = b.attrs?.[attr.key];
                  return attr.type === "boolean"
                    ? typeof val !== "boolean"
                    : !String(val ?? "").trim();
                }));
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
                    b.valid === "ambiguous" ? "#cfd5df" : colorFor(b.cls),
                }}
              >
                {sidePrefix}
                {sideIndex}
              </strong>
              <span className="object-cls">{b.cls}</span>
              {b.shape && b.shape !== "bbox" && (
                <span className="object-shape-tag">
                  {b.shape === "polygon"
                    ? "POLY"
                    : b.shape === "obb"
                      ? "OBB"
                      : "KP"}
                </span>
              )}
              {b.confidence != null && (
                <span className="object-conf-tag">
                  {Math.round(b.confidence * 100)}%
                </span>
              )}
              {lockedIds?.has(b.id) && (
                <Lock
                  size={11}
                  className="object-lock-icon"
                  aria-label="Đã khóa"
                />
              )}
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
                {onToggleLock && (
                  <Tool
                    icon={lockedIds?.has(o.id) ? <Lock /> : <Unlock />}
                    label={
                      lockedIds?.has(o.id)
                        ? lang === "en"
                          ? "Unlock"
                          : "Mở khóa đối tượng"
                        : lang === "en"
                          ? "Lock"
                          : "Khóa đối tượng"
                    }
                    active={lockedIds?.has(o.id)}
                    click={() => onToggleLock(o)}
                  />
                )}
                <button
                  type="button"
                  className="danger-btn push"
                  disabled={lockedIds?.has(o.id)}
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

                  {o.shape === "obb" && (
                    <label className="field">
                      <span>
                        {lang === "en" ? "Rotation (°)" : "Góc xoay (°)"}
                      </span>
                      <input
                        type="number"
                        min={-180}
                        max={180}
                        step={1}
                        value={Math.round(o.angle ?? 0)}
                        onChange={(e) => {
                          const deg = Number(e.target.value);
                          if (!Number.isNaN(deg)) {
                            onPatch({
                              angle: Math.max(-180, Math.min(180, deg)),
                            });
                          }
                        }}
                      />
                    </label>
                  )}

                  {isRescuePair ? (
                    <>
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
                                b.side === "before" &&
                                b.decision !== "rejected",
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
                    </>
                  ) : (
                    objAttrs
                      .filter(
                        (attr) =>
                          attr.applies_to_side === "all" ||
                          attr.applies_to_side === o.side,
                      )
                      .map((attr) => {
                        const val = o.attrs?.[attr.key];
                        const setAttr = (nextVal: string | boolean) =>
                          onPatch({
                            attrs: { ...(o.attrs ?? {}), [attr.key]: nextVal },
                          });
                        if (attr.type === "boolean") {
                          return (
                            <label className="check-row" key={attr.key}>
                              <input
                                type="checkbox"
                                checked={!!val}
                                onChange={(e) => setAttr(e.target.checked)}
                              />
                              <span>
                                {attr.label}
                                {attr.required ? " *" : ""}
                              </span>
                            </label>
                          );
                        }
                        if (attr.type === "text") {
                          return (
                            <label className="field" key={attr.key}>
                              <span>
                                {attr.label}
                                {attr.required ? " *" : ""}
                              </span>
                              <input
                                value={typeof val === "string" ? val : ""}
                                onChange={(e) => setAttr(e.target.value)}
                              />
                            </label>
                          );
                        }
                        return (
                          <React.Fragment key={attr.key}>
                            {field(
                              attr.label + (attr.required ? " *" : ""),
                              typeof val === "string" ? val : "",
                              attr.options,
                              (v) => setAttr(v),
                            )}
                          </React.Fragment>
                        );
                      })
                  )}

                  <input
                    aria-label={t("objectNotesPlaceholder")}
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
                        {o.shape === "polygon" && o.points
                          ? `${o.points.length} pts`
                          : o.shape === "obb"
                            ? `${Math.round(o.xy[2] - o.xy[0])}×${Math.round(o.xy[3] - o.xy[1])} · ${Math.round(o.angle ?? 0)}°`
                            : `${Math.round(o.xy[2] - o.xy[0])}×${Math.round(o.xy[3] - o.xy[1])}`}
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
