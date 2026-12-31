import { Button } from "@radix-ui/themes";
import { useLocale } from "../../shared/i18n";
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

  return (
    <div className="inspector-body insp-summary-pane">
      <fieldset disabled={frozen}>
        <div className="inspector-section">
          <h3 className="section-title">{t("summaryHeading")}</h3>
          <label className="check-row">
            <input
              type="checkbox"
              checked={draft.scanned}
              onChange={() => onChange({ ...draft, scanned: !draft.scanned })}
            />
            <span>{real ? t("scannedSingle") : t("scannedPair")}</span>
          </label>

          {real ? (
            field(
              t("viewpointField"),
              draft.view,
              ["ground", "elevated", "aerial"],
              (view) => onChange({ ...draft, view }),
            )
          ) : !draft.revealed ? (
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
              <div className="prompt-callout">{prompt}</div>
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
          )}

          <input
            value={draft.notes}
            placeholder={t("sampleNotesPlaceholder")}
            onChange={(e) => onChange({ ...draft, notes: e.target.value })}
          />

          {task.step === "reviewed" && (
            <>
              <input
                value={draft.reason}
                placeholder={t("step2ReasonPlaceholder")}
                onChange={(e) => onChange({ ...draft, reason: e.target.value })}
              />
              {!draft.reason.trim() && (
                <small className="inline-note">{t("step2ReasonHint")}</small>
              )}
            </>
          )}
        </div>
      </fieldset>
    </div>
  );
}
