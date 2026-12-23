import {
  type InsightsPayload,
  type SortDir,
  formatActionLabel,
} from "./report";
import { useState, useMemo } from "react";

export function useAudit(audit: InsightsPayload["audit"]) {
  const [auditSearch, setAuditSearch] = useState("");
  const [auditActorFilter, setAuditActorFilter] = useState("all");
  const [auditActionFilter, setAuditActionFilter] = useState("all");
  const [auditSortDir, setAuditSortDir] = useState<SortDir>("desc");
  const auditActors = useMemo(() => {
    const set = new Set<string>();
    for (const item of audit) {
      if (item.actor) set.add(item.actor);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "vi"));
  }, [audit]);
  const auditActions = useMemo(() => {
    const set = new Set<string>();
    for (const item of audit) {
      if (item.action) set.add(item.action);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "vi"));
  }, [audit]);
  const filteredAudit = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    const list = audit.filter((entry) => {
      if (auditActorFilter !== "all" && entry.actor !== auditActorFilter) {
        return false;
      }
      if (auditActionFilter !== "all" && entry.action !== auditActionFilter) {
        return false;
      }
      if (q) {
        const hay =
          `${entry.actor} ${entry.action} ${formatActionLabel(entry.action)} ${entry.target}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) =>
      auditSortDir === "desc" ? b.at - a.at : a.at - b.at,
    );
  }, [audit, auditActorFilter, auditActionFilter, auditSearch, auditSortDir]);
  return {
    auditSearch,
    setAuditSearch,
    auditActorFilter,
    setAuditActorFilter,
    auditActionFilter,
    setAuditActionFilter,
    auditSortDir,
    setAuditSortDir,
    auditActors,
    auditActions,
    filteredAudit,
  };
}
