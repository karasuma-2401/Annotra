import { useDialogKeys } from "../../shared/useDialogKeys";
import { type PilotProps, type PilotTab } from "./types";
import { useState, useRef, useEffect, useCallback } from "react";
import {
  ClipboardCheck,
  X,
  FileJson,
  Users,
  GitCompare,
  Lock,
} from "lucide-react";
import { usePreflight } from "./usePreflight";
import { PreflightTab } from "./PreflightTab";
import { usePlan } from "./usePlan";
import { PlanTab } from "./PlanTab";
import { useDecisions } from "./useDecisions";
import { DecisionsTab } from "./DecisionsTab";
import { useLocked } from "./useLocked";
import { LockedTab } from "./LockedTab";

export function Pilot({ onReload }: PilotProps) {
  const [open, setOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<PilotTab>("preflight");
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const timersRef = useRef(new Set<number>());
  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const id of timers) {
        window.clearTimeout(id);
      }
    };
  }, []);
  const scheduleReset = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      timersRef.current.delete(id);
      fn();
    }, ms);
    timersRef.current.add(id);
  }, []);
  const preflightModel = usePreflight(scheduleReset);
  const { preflightResult } = preflightModel;
  const planModel = usePlan(onReload);
  const { plan, planLoading, planError, loadPlan } = planModel;
  const decisionsModel = useDecisions();
  const {
    decisions,
    decisionsLoading,
    decisionsError,
    confirmingDecisionId,
    setConfirmingDecisionId,
    loadDecisions,
    decisionStats,
  } = decisionsModel;
  const lockedModel = useLocked(scheduleReset);
  const closeDialog = useCallback(() => {
    setConfirmingDecisionId(null);
    setOpen(false);
    window.requestAnimationFrame(() => {
      triggerRef.current?.focus();
    });
  }, []);
  const dismiss = useCallback(() => {
    if (confirmingDecisionId !== null) setConfirmingDecisionId(null);
    else closeDialog();
  }, [confirmingDecisionId, setConfirmingDecisionId, closeDialog]);
  useDialogKeys(open, dialogRef, dismiss);
  useEffect(() => {
    if (!open) return;
    if (activeTab === "plan" && plan === null && !planLoading && !planError) {
      void loadPlan();
    }
    if (
      activeTab === "decisions" &&
      decisions === null &&
      !decisionsLoading &&
      !decisionsError
    ) {
      void loadDecisions();
    }
  }, [
    open,
    activeTab,
    plan,
    planLoading,
    planError,
    loadPlan,
    decisions,
    decisionsLoading,
    decisionsError,
    loadDecisions,
  ]);
  return (
    <div className="pilot-root">
      <button
        ref={triggerRef}
        type="button"
        className="pilot-trigger"
        aria-expanded={open}
        aria-controls="pilot-admin-dialog"
        onClick={() => (open ? closeDialog() : setOpen(true))}
      >
        <ClipboardCheck size={14} aria-hidden="true" />
        <span>Điều phối</span>
      </button>

      {open && (
        <>
          <div
            className="pilot-backdrop"
            aria-hidden="true"
            onClick={closeDialog}
          />
          <div
            id="pilot-admin-dialog"
            ref={dialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby="pilot-dialog-title"
            className="pilot-dialog"
          >
            <header className="pilot-header">
              <div className="pilot-header-left">
                <h2 id="pilot-dialog-title" className="pilot-title">
                  <ClipboardCheck size={16} aria-hidden="true" />
                  <span>Điều phối thử nghiệm</span>
                </h2>
                <span className="pilot-subtitle">
                  Kiểm tra dữ liệu, phân công tự động, hiệu chuẩn xung đột và
                  xuất gói khóa
                </span>
              </div>
              <div className="pilot-header-actions">
                <button
                  type="button"
                  className="pilot-btn pilot-btn-sm"
                  onClick={closeDialog}
                  aria-label="Đóng hộp thoại điều phối"
                  title="Đóng (Esc)"
                >
                  <X size={14} aria-hidden="true" />
                  <span>Đóng</span>
                </button>
              </div>
            </header>

            <nav
              className="pilot-tabs"
              role="tablist"
              aria-label="Các chức năng điều phối"
            >
              <button
                type="button"
                role="tab"
                id="pilot-tab-preflight"
                tabIndex={activeTab === "preflight" ? 0 : -1}
                aria-selected={activeTab === "preflight"}
                aria-controls="pilot-panel-preflight"
                className="pilot-tab"
                onClick={() => setActiveTab("preflight")}
              >
                <FileJson size={14} aria-hidden="true" />
                <span>Kiểm tra dữ liệu</span>
                {preflightResult && (
                  <span className="pilot-tab-badge pilot-mono">
                    {preflightResult.count}
                  </span>
                )}
              </button>

              <button
                type="button"
                role="tab"
                id="pilot-tab-plan"
                tabIndex={activeTab === "plan" ? 0 : -1}
                aria-selected={activeTab === "plan"}
                aria-controls="pilot-panel-plan"
                className="pilot-tab"
                onClick={() => setActiveTab("plan")}
              >
                <Users size={14} aria-hidden="true" />
                <span>Phân công tự động</span>
                {plan !== null && (
                  <span className="pilot-tab-badge pilot-mono">
                    {plan.rows.length}
                  </span>
                )}
              </button>

              <button
                type="button"
                role="tab"
                id="pilot-tab-decisions"
                tabIndex={activeTab === "decisions" ? 0 : -1}
                aria-selected={activeTab === "decisions"}
                aria-controls="pilot-panel-decisions"
                className="pilot-tab"
                onClick={() => setActiveTab("decisions")}
              >
                <GitCompare size={14} aria-hidden="true" />
                <span>Hiệu chuẩn &amp; Xung đột</span>
                {decisions !== null && (
                  <span className="pilot-tab-badge pilot-mono">
                    {decisionStats.pending > 0
                      ? decisionStats.pending
                      : decisionStats.total}
                  </span>
                )}
              </button>

              <button
                type="button"
                role="tab"
                id="pilot-tab-locked"
                tabIndex={activeTab === "locked" ? 0 : -1}
                aria-selected={activeTab === "locked"}
                aria-controls="pilot-panel-locked"
                className="pilot-tab"
                onClick={() => setActiveTab("locked")}
              >
                <Lock size={14} aria-hidden="true" />
                <span>Xuất dữ liệu khóa</span>
              </button>
            </nav>

            {/* ================= TAB 1: PREFLIGHT ================= */}
            {activeTab === "preflight" && (
              <PreflightTab model={preflightModel} />
            )}

            {/* ================= TAB 2: AUTO-ASSIGNMENT PLAN ================= */}
            {activeTab === "plan" && <PlanTab model={planModel} />}

            {/* ================= TAB 3: CALIBRATION & CONFLICT REVIEW ================= */}
            {activeTab === "decisions" && (
              <DecisionsTab model={decisionsModel} />
            )}

            {/* ================= TAB 4: LOCKED SANDBOX JSON EXPORT ================= */}
            {activeTab === "locked" && (
              <LockedTab
                model={lockedModel}
                decisions={decisions}
                decisionStats={decisionStats}
                setActiveTab={setActiveTab}
              />
            )}
          </div>
        </>
      )}
    </div>
  );
}
export default Pilot;
