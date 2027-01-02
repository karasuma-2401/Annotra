import React from "react";
import { Button } from "@radix-ui/themes";
import { useLocale } from "../../shared/i18n";
import { CustomSelect } from "../../shared/CustomSelect";
import { type Draft, type Task } from "./types";

type SampleSummaryProps = {
  task: Task;
  draft: Draft;
  real: boolean;
  prompt: string;
  frozen: boolean;
  onChange: (next: Draft) => void;
  onRevealPrompt: () => Promise<void>;
};

export function SampleSummary({
  task,
  draft,
  real,
  prompt,
  frozen,
  onChange,
  onRevealPrompt,
}: SampleSummaryProps) {
  const { t } = useLocale();
  const isRescuePair =
    task.is_rescuepair ??
    (task.is_legacy !== false || task.schema?.template === "rescuepair_audit");
  const needsReveal = task.has_instruction ?? task.is_legacy !== false;
  const sampleAttrs = task.schema?.sample_attributes ?? [];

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

  return (
    <div className="inspector-body insp-summary-pane">
      <fieldset disabled={frozen}>
        <div className="inspector-section">
          <h3 className="section-title">{t("summaryHeading")}</h3>
          {(isRescuePair || task.schema?.require_scan) && (
            <label className="check-row">
              <input
                type="checkbox"
                checked={draft.scanned}
                onChange={() => onChange({ ...draft, scanned: !draft.scanned })}
              />
              <span>{real ? t("scannedSingle") : t("scannedPair")}</span>
            </label>
          )}

          {isRescuePair ? (
            real ? (
              field(
                t("viewpointField"),
                draft.view,
                ["ground", "elevated", "aerial"],
                (view) => onChange({ ...draft, view }),
              )
            ) : needsReveal && !draft.revealed ? (
              <Button
                variant="soft"
                size="2"
                disabled={!draft.scanned}
                onClick={() => void onRevealPrompt()}
              >
                {t("revealPromptBtn")}
              </Button>
            ) : (
              <>
                {needsReveal && prompt && (
                  <div className="prompt-callout">{prompt}</div>
                )}
                {field(
                  t("genStatusField"),
                  draft.status,
                  [
                    "valid",
                    "missing_requested_object",
                    "invalid_object",
                    "severe_scene_corruption",
                    "ambiguous",
                  ],
                  (status) => onChange({ ...draft, status }),
                )}
              </>
            )
          ) : (
            sampleAttrs.map((attr) => {
              const val = draft.attrs?.[attr.key];
              const setAttr = (nextVal: string | boolean) =>
                onChange({
                  ...draft,
                  attrs: { ...(draft.attrs ?? {}), [attr.key]: nextVal },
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
            aria-label={t("sampleNotesPlaceholder")}
            value={draft.notes}
            placeholder={t("sampleNotesPlaceholder")}
            onChange={(e) => onChange({ ...draft, notes: e.target.value })}
          />

          {task.step === "reviewed" && (
            <>
              <input
                aria-label={t("step2ReasonPlaceholder")}
                value={draft.reason}
                placeholder={t("step2ReasonPlaceholder")}
                onChange={(e) => onChange({ ...draft, reason: e.target.value })}
              />
              {(isRescuePair || task.schema?.require_step2_reason) &&
                !draft.reason.trim() && (
                  <small className="inline-note">{t("step2ReasonHint")}</small>
                )}
            </>
          )}
        </div>
      </fieldset>
    </div>
  );
}
