import { type Stage, STAGE_LABEL } from "./report";

export function StageBadge({ stage }: { stage: Stage }) {
  return (
    <span className={`insights-badge insights-stage-${stage}`}>
      <span className="insights-badge-dot" aria-hidden="true" />
      {STAGE_LABEL[stage]}
    </span>
  );
}
