import { type PilotProps, type PlanPayload } from "./types";
import { useState, useCallback, useMemo } from "react";
import { apiFetch, normalizePlanPayload } from "./pilotData";

export function usePlan(onReload: PilotProps["onReload"]) {
  const [plan, setPlan] = useState<PlanPayload | null>(null);
  const [planLoading, setPlanLoading] = useState(false);
  const [planApplying, setPlanApplying] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);
  const [planNotice, setPlanNotice] = useState<string | null>(null);
  const loadPlan = useCallback(async () => {
    setPlanLoading(true);
    setPlanError(null);
    try {
      const raw = await apiFetch<unknown>("/api/plan", { method: "GET" });
      setPlan(normalizePlanPayload(raw));
    } catch (err) {
      setPlanError(
        err instanceof Error && err.message
          ? err.message
          : "Không thể tải phương án phân công tự động.",
      );
    } finally {
      setPlanLoading(false);
    }
  }, []);
  const applyPlan = useCallback(async () => {
    if (!plan || plan.rows.length === 0 || planApplying) return;
    setPlanApplying(true);
    setPlanError(null);
    setPlanNotice(null);
    const appliedCount = plan.rows.length;
    try {
      await apiFetch<unknown>("/api/plan", {
        method: "POST",
        body: { rows: plan.rows },
      });
      setPlanNotice(`Đã áp dụng phân công tự động cho ${appliedCount} mẫu.`);
      if (onReload) {
        await Promise.resolve(onReload());
      }
      await loadPlan();
    } catch (err) {
      setPlanError(
        err instanceof Error && err.message
          ? err.message
          : "Không thể áp dụng phương án phân công.",
      );
    } finally {
      setPlanApplying(false);
    }
  }, [plan, planApplying, onReload, loadPlan]);
  const planSummary = useMemo(() => {
    const rows = plan?.rows ?? [];
    let independent = 0;
    let twoStep = 0;
    const perMember = new Map<string, number>();
    for (const r of rows) {
      if (r.mode === "independent") independent += 1;
      else twoStep += 1;
      if (r.a) perMember.set(r.a, (perMember.get(r.a) ?? 0) + 1);
      if (r.b) perMember.set(r.b, (perMember.get(r.b) ?? 0) + 1);
    }
    const members = Array.from(perMember.entries()).sort(
      (x, y) => y[1] - x[1] || x[0].localeCompare(y[0], "vi"),
    );
    return { independent, twoStep, members };
  }, [plan]);
  return {
    plan,
    planLoading,
    planApplying,
    planError,
    planNotice,
    setPlanNotice,
    loadPlan,
    applyPlan,
    planSummary,
  };
}
