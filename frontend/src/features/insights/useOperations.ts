import {
  type InsightsPayload,
  type SortDir,
  type MemberSortKey,
  formatDecisionLabel,
} from "./report";
import { useState, useCallback, useMemo } from "react";

export function useOperations(
  members: InsightsPayload["members"],
  decisions: InsightsPayload["decisions"],
) {
  const [memberSortKey, setMemberSortKey] = useState<MemberSortKey>("seconds");
  const [memberSortDir, setMemberSortDir] = useState<SortDir>("desc");
  const totalMemberSeconds = useMemo(
    () => members.reduce((acc, m) => acc + m.seconds, 0),
    [members],
  );
  const totalMemberSubmitted = useMemo(
    () => members.reduce((acc, m) => acc + m.submitted, 0),
    [members],
  );
  const maxMemberSeconds = useMemo(
    () => members.reduce((max, m) => (m.seconds > max ? m.seconds : max), 0),
    [members],
  );
  const sortedMembers = useMemo(() => {
    return [...members].sort((x, y) => {
      let cmp = 0;
      const xAvg = x.submitted > 0 ? x.seconds / x.submitted : 0;
      const yAvg = y.submitted > 0 ? y.seconds / y.submitted : 0;
      switch (memberSortKey) {
        case "name":
          cmp = x.name.localeCompare(y.name, "vi");
          break;
        case "submitted":
          cmp = x.submitted - y.submitted;
          break;
        case "seconds":
          cmp = x.seconds - y.seconds;
          break;
        case "avg":
          cmp = xAvg - yAvg;
          break;
      }
      return memberSortDir === "asc" ? cmp : -cmp;
    });
  }, [members, memberSortKey, memberSortDir]);
  const toggleMemberSort = useCallback(
    (key: MemberSortKey) => {
      if (memberSortKey === key) {
        setMemberSortDir((prevDir) => (prevDir === "asc" ? "desc" : "asc"));
      } else {
        setMemberSortKey(key);
        setMemberSortDir(key === "name" ? "asc" : "desc");
      }
    },
    [memberSortKey],
  );
  const decisionEntries = useMemo(() => {
    const entries = Object.entries(decisions).map(([key, count]) => ({
      key,
      count: Math.max(0, count),
      label: formatDecisionLabel(key),
    }));
    entries.sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
    return entries;
  }, [decisions]);
  const totalDecisions = useMemo(
    () => decisionEntries.reduce((acc, item) => acc + item.count, 0),
    [decisionEntries],
  );
  return {
    totalMemberSeconds,
    totalMemberSubmitted,
    maxMemberSeconds,
    sortedMembers,
    toggleMemberSort,
    decisionEntries,
    totalDecisions,
  };
}
