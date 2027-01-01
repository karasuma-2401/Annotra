import { useThemeMode, ThemeToggle } from "../../shared/theme";

import React, { useState, useRef, useId, useEffect } from "react";

import {
  request,
  identity,
  logout,
  getActiveProject,
  setActiveProject,
} from "../../shared/session";

import { LocaleToggle, useLocale } from "../../shared/i18n";

import {
  ProjectSwitcher,
  CreateProjectModal,
  UploadDatasetModal,
  ProjectSettingsModal,
} from "../projects/ProjectHub";

import { ExportImportModal } from "../projects/ExportImportModal";

import { ProjectCardsView, TrashView } from "../projects/ProjectCardsView";

import { DatasetGallery } from "../projects/DatasetGallery";

import { GuidelinesDrawer } from "../projects/GuidelinesDrawer";

import { QaReviewView } from "./QaReviewView";

import { DataEngineView } from "./DataEngineView";

import {
  type GalleryCard,
  type ProjectSummary,
  type QaQueueResponse,
  type TrashedSample,
} from "../projects/types";

import { CommandPalette, type CommandItem, useProUi } from "../../shared/ProUi";

import { ResizeHandle, useLayoutSizes } from "../../shared/ResizeHandle";

import { Editor } from "../editor/Editor";

import { Brand } from "../../shared/Brand";

import {
  Bell,
  RefreshCw,
  LogOut,
  AlertCircle,
  Users,
  UserPlus,
  FolderPlus,
  FolderKanban,
  LayoutGrid,
  Table2,
  Eye,
  Pencil,
  ArrowLeft,
  Settings,
  Upload,
  Download,
  Trash2,
  UserMinus,
  ShieldCheck,
  BookOpen,
  Activity,
  ChevronRight,
  ChevronDown,
  Check,
  Copy,
  Link2,
  MessageSquare,
  Search,
  History,
  ArrowLeftRight,
  Loader2,
  Send,
  Lock,
  X,
  Info,
} from "lucide-react";

import {
  buildInviteLink,
  buildInviteMessage,
  parseInviteNames,
  type InvitePayload,
} from "../../shared/inviteLink";

import { NotificationCenter } from "../workspace/NotificationCenter";

import { AccountTools } from "../account/AccountTools";

import Insights from "../insights/Insights";

import Pilot from "../pilot/Pilot";

import { Button } from "@radix-ui/themes";

import { Recovery } from "../account/Recovery";

import { createPortal } from "react-dom";

import { WorkflowDialog } from "../workflow/WorkflowDialog";

type Member = { name: string; role: string; active: boolean; joined: boolean };

type Row = {
  id: string;
  mode: string;
  a: string;
  b: string;
  started: boolean;
  version: number;
  finished: string[];
  requested?: boolean;
};

type TransferSlot = {
  name: string;
  slot: 1 | 2;
  requiredRole: "annotator" | "reviewer";
};

function unfinishedParticipants(row: Row): TransferSlot[] {
  const list: TransferSlot[] = [];
  if (row.a && !row.finished.includes(row.a)) {
    list.push({ name: row.a, slot: 1, requiredRole: "annotator" });
  }
  if (row.b && !row.finished.includes(row.b)) {
    list.push({
      name: row.b,
      slot: 2,
      requiredRole: row.mode === "independent" ? "annotator" : "reviewer",
    });
  }
  return list;
}

const roles: Record<string, string> = {
  both: "Gán và duyệt",
  annotator: "Gán nhãn",
  reviewer: "Duyệt",
};

export function Dashboard() {
  const { theme } = useThemeMode();
  const { lang } = useLocale();
  const { toast, confirm: confirmDialog } = useProUi();
  const {
    sizes: layoutSizes,
    setPanel: setLayoutPanel,
    resetPanel: resetLayoutPanel,
    resetAll: resetAllLayout,
  } = useLayoutSizes();
  const [navSection, setNavSection] = useState<
    "workspace" | "projects" | "qa" | "data" | "trash"
  >("workspace");
  const [qaQueue, setQaQueue] = useState<QaQueueResponse | null>(null);
  const [qaLoading, setQaLoading] = useState(false);
  const [guidelinesOpen, setGuidelinesOpen] = useState(false);
  const [datasetView, setDatasetView] = useState<"table" | "gallery">("table");
  const [galleryCards, setGalleryCards] = useState<GalleryCard[]>([]);
  const [galleryLoading, setGalleryLoading] = useState(false);
  const [galleryClassFilter, setGalleryClassFilter] = useState("");
  const [trashedSamples, setTrashedSamples] = useState<TrashedSample[]>([]);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const userMenuRef = useRef<HTMLDivElement | null>(null);
  const [adminEditorKey, setAdminEditorKey] = useState("");
  const [adminEditMode, setAdminEditMode] = useState(false);
  const [adminInspector, setAdminInspector] = useState(true);
  const adminFlush = useRef<() => Promise<boolean>>(async () => true);

  const [allProjects, setAllProjects] = useState<ProjectSummary[]>([]);
  const projects = allProjects.filter((p) => !p.deleted_at);
  const trashedProjects = allProjects.filter((p) => !!p.deleted_at);
  const [activeProjectId, setActiveProjectId] = useState(() =>
    getActiveProject(),
  );
  const [workflow, setWorkflow] = useState<string>("two_step");
  const [createProjOpen, setCreateProjOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [rows, R] = useState<Row[]>([]);
  const [members, U] = useState<Member[]>([]);
  const [selected, S] = useState<Record<string, number>>({});
  const [a, A] = useState("");
  const [b, B] = useState("");
  const [invites, setInvites] = useState<InvitePayload[]>([]);
  const [copiedKey, setCopiedKey] = useState("");
  const [error, E] = useState("");
  const [busy, W] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [filter, F] = useState("all");
  const [query, Q] = useState("");
  const [transferRow, setTransferRow] = useState<Row | null>(null);
  const [transferFrom, setTransferFrom] = useState("");
  const [transferTo, setTransferTo] = useState("");
  const [transferReason, setTransferReason] = useState("");
  const [transferError, setTransferError] = useState("");
  const [workflowRow, setWorkflowRow] = useState<Row | null>(null);

  const inviteBoxRef = useRef<HTMLDetailsElement | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const transferDialogRef = useRef<HTMLDialogElement | null>(null);
  const transferTriggerRef = useRef<HTMLButtonElement | null>(null);
  const workflowTriggerRef = useRef<HTMLButtonElement | null>(null);
  const rowIdPrefix = useId();
  const transferTitleId = useId();
  const transferDescId = useId();
  const transferFromId = useId();
  const transferToId = useId();
  const transferReasonId = useId();

  const refresh = async (overrideProjectId?: string) => {
    const pid =
      overrideProjectId !== undefined ? overrideProjectId : getActiveProject();
    const [teamRes, projList] = await Promise.all([
      request("team", undefined, { project: pid }),
      request("projects?include_deleted=true", undefined, {
        project: "",
      }).catch(() => null),
    ]);
    R(teamRes.rows);
    U(teamRes.members);
    setWorkflow(teamRes.workflow || "two_step");
    const resolvedPid = teamRes.project || "";
    setActiveProjectId(resolvedPid);
    if (resolvedPid && resolvedPid !== pid) {
      setActiveProject(resolvedPid);
    }
    if (Array.isArray(projList)) {
      setAllProjects(projList);
    }
    if (resolvedPid) {
      if (datasetView === "gallery") {
        setGalleryLoading(true);
        void request(
          `projects/${encodeURIComponent(resolvedPid)}/gallery`,
          undefined,
          {
            project: "",
          },
        )
          .then((res: { cards?: GalleryCard[] }) => {
            if (Array.isArray(res?.cards)) setGalleryCards(res.cards);
          })
          .catch(() => {})
          .finally(() => setGalleryLoading(false));
      }
      if (navSection === "trash") {
        void request(
          `projects/${encodeURIComponent(resolvedPid)}/trash/samples`,
          undefined,
          { project: "" },
        )
          .then((list: TrashedSample[]) => {
            if (Array.isArray(list)) setTrashedSamples(list);
          })
          .catch(() => setTrashedSamples([]));
      }
    }
  };

  function notify(message: string) {
    toast(message, "ok");
  }

  useEffect(() => {
    if (datasetView !== "gallery" || !activeProjectId) return;
    let live = true;
    setGalleryLoading(true);
    void request(
      `projects/${encodeURIComponent(activeProjectId)}/gallery`,
      undefined,
      { project: "" },
    )
      .then((res: { cards?: GalleryCard[] }) => {
        if (live && Array.isArray(res?.cards)) setGalleryCards(res.cards);
      })
      .catch(() => {})
      .finally(() => {
        if (live) setGalleryLoading(false);
      });
    return () => {
      live = false;
    };
  }, [datasetView, activeProjectId, rows.length]);

  useEffect(() => {
    if (navSection !== "qa" || !activeProjectId) return;
    let live = true;
    setQaLoading(true);
    void request(
      `projects/${encodeURIComponent(activeProjectId)}/qa-queue`,
      undefined,
      { project: "" },
    )
      .then((res: QaQueueResponse) => {
        if (live) setQaQueue(res);
      })
      .catch(() => {})
      .finally(() => {
        if (live) setQaLoading(false);
      });
    return () => {
      live = false;
    };
  }, [navSection, activeProjectId]);

  const reloadQaQueue = () => {
    if (!activeProjectId) return;
    setQaLoading(true);
    void request(
      `projects/${encodeURIComponent(activeProjectId)}/qa-queue`,
      undefined,
      { project: "" },
    )
      .then((res: QaQueueResponse) => setQaQueue(res))
      .catch(() => {})
      .finally(() => setQaLoading(false));
  };

  useEffect(() => {
    if (navSection !== "trash" || !activeProjectId) return;
    let live = true;
    void request(
      `projects/${encodeURIComponent(activeProjectId)}/trash/samples`,
      undefined,
      { project: "" },
    )
      .then((list: TrashedSample[]) => {
        if (live && Array.isArray(list)) setTrashedSamples(list);
      })
      .catch(() => {
        if (live) setTrashedSamples([]);
      });
    return () => {
      live = false;
    };
  }, [navSection, activeProjectId]);

  useEffect(() => {
    if (!userMenuOpen) return;
    function onDocClick(e: MouseEvent) {
      if (
        userMenuRef.current &&
        !userMenuRef.current.contains(e.target as Node)
      ) {
        setUserMenuOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setUserMenuOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      window.removeEventListener("keydown", onKey);
    };
  }, [userMenuOpen]);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((v) => !v);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function handleSwitchProject(nextId: string) {
    setActiveProject(nextId);
    setActiveProjectId(nextId);
    S({});
    A("");
    B("");
    void run(async () => {});
  }

  async function run(action: () => Promise<void>) {
    W(true);
    E("");
    try {
      await action();
      await refresh();
    } catch (e) {
      E((e as Error).message);
    } finally {
      W(false);
      setLoaded(true);
    }
  }

  useEffect(() => {
    void run(async () => {});
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  function copyInviteText(key: string, text: string) {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopiedKey(key);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedKey("");
        copyTimerRef.current = null;
      }, 1800);
    });
  }

  async function issueInvites(
    rawNames: string,
    role: string,
    form?: HTMLFormElement,
  ) {
    const { names, invalid } = parseInviteNames(rawNames);
    if (!names.length) {
      E("Tên tài khoản cần dài 2–32 ký tự (chữ, số, ., _, -).");
      return;
    }
    if (invalid.length) {
      E(`Tên tài khoản không hợp lệ: ${invalid.join(", ")}.`);
      return;
    }
    await run(async () => {
      const issued: InvitePayload[] = [];
      const failed: string[] = [];
      for (const name of names) {
        try {
          const r = await request("members", { name, role });
          issued.push({ name: r.name, code: r.code });
        } catch (err) {
          failed.push(`${name} (${(err as Error).message})`);
        }
      }
      if (issued.length) {
        setInvites(issued);
        setCopiedKey("");
        if (inviteBoxRef.current) {
          inviteBoxRef.current.open = true;
        }
        form?.reset();
        notify(
          issued.length === 1
            ? `Đã tạo link mời cho ${issued[0].name}.`
            : `Đã tạo ${issued.length} link mời.`,
        );
      }
      if (failed.length) {
        throw new Error(`Không tạo được cho: ${failed.join("; ")}`);
      }
    });
  }

  const visible = rows.filter(
    (r) =>
      r.id.toLowerCase().includes(query.toLowerCase()) &&
      (filter === "all" ||
        (filter === "free"
          ? !r.a
          : filter === "requested"
            ? !!r.requested
            : filter === "independent"
              ? r.mode === filter
              : r.mode !== "independent")),
  );

  const chosen = rows.filter((r) => r.id in selected);
  const available = visible.filter((r) => !r.started);
  const requestedCount = rows.filter((r) => r.requested).length;
  const eligible = (m: Member, role: string) =>
    m.active && m.joined && (m.role === "both" || m.role === role);
  const isSingleWorkflow = workflow === "single";
  const activeProjectObj =
    projects.find((p) => p.id === activeProjectId) || projects[0] || null;
  const trashBadgeCount = trashedProjects.length + trashedSamples.length;
  const commandItems: CommandItem[] = [
    {
      id: "nav-workspace",
      group: lang === "en" ? "Navigate" : "Điều hướng",
      label: lang === "en" ? "Active workspace" : "Không gian dự án hiện tại",
      icon: <Table2 size={14} />,
      run: () => {
        setAdminEditorKey("");
        setNavSection("workspace");
      },
    },
    {
      id: "nav-projects",
      group: lang === "en" ? "Navigate" : "Điều hướng",
      label: lang === "en" ? "All projects (Cards)" : "Tất cả dự án (Thẻ)",
      icon: <FolderKanban size={14} />,
      run: () => {
        setAdminEditorKey("");
        setNavSection("projects");
      },
    },
    {
      id: "nav-qa",
      group: lang === "en" ? "Navigate" : "Điều hướng",
      label: lang === "en" ? "QA Review Queue" : "Hàng đợi duyệt QA",
      icon: <ShieldCheck size={14} />,
      run: () => {
        setAdminEditorKey("");
        setNavSection("qa");
      },
    },
    {
      id: "nav-data",
      group: lang === "en" ? "Navigate" : "Điều hướng",
      label: lang === "en" ? "Data Engine & ML Pro" : "Dữ liệu và ML Pro",
      icon: <Activity size={14} />,
      run: () => {
        setAdminEditorKey("");
        setNavSection("data");
      },
    },
    {
      id: "nav-trash",
      group: lang === "en" ? "Navigate" : "Điều hướng",
      label:
        lang === "en"
          ? `Trash & Recovery (${trashBadgeCount})`
          : `Thùng rác và Khôi phục (${trashBadgeCount})`,
      icon: <Trash2 size={14} />,
      run: () => {
        setAdminEditorKey("");
        setNavSection("trash");
      },
    },
    {
      id: "act-reset-layout",
      group: lang === "en" ? "View" : "Hiển thị",
      label:
        lang === "en"
          ? "Reset custom panel layout"
          : "Đặt lại kích thước bố cục mặc định",
      icon: <RefreshCw size={14} />,
      run: () => {
        resetAllLayout();
        toast(
          lang === "en"
            ? "Reset panel layout to defaults."
            : "Đã đặt lại kích thước các vùng về mặc định.",
          "info",
        );
      },
    },
    {
      id: "act-new-project",
      group: lang === "en" ? "Actions" : "Thao tác",
      label: lang === "en" ? "Create new project" : "Tạo dự án mới",
      icon: <FolderPlus size={14} />,
      run: () => setCreateProjOpen(true),
    },
    ...(activeProjectObj
      ? [
          {
            id: "act-settings",
            group: lang === "en" ? "Actions" : "Thao tác",
            label:
              lang === "en" ? "Project settings" : "Cài đặt dự án hiện tại",
            icon: <Settings size={14} />,
            run: () => setSettingsOpen(true),
          },
          {
            id: "act-export",
            group: lang === "en" ? "Actions" : "Thao tác",
            label:
              lang === "en"
                ? "Export YOLO / COCO / VOC / CSV & AI"
                : "Xuất chuẩn CV và Gợi ý AI",
            icon: <Download size={14} />,
            run: () => setExportOpen(true),
          },
          {
            id: "act-toggle-gallery",
            group: lang === "en" ? "View" : "Hiển thị",
            label:
              datasetView === "table"
                ? lang === "en"
                  ? "Switch to Thumbnail Gallery"
                  : "Chuyển sang Lưới ảnh Thumbnail"
                : lang === "en"
                  ? "Switch to Table View"
                  : "Chuyển sang Bảng phân công",
            icon: <LayoutGrid size={14} />,
            run: () => {
              setNavSection("workspace");
              setDatasetView((v) => (v === "table" ? "gallery" : "table"));
            },
          },
        ]
      : []),
    ...projects.map((p) => ({
      id: "proj-" + p.id,
      group: lang === "en" ? "Projects" : "Dự án",
      label: p.name,
      hint: `${p.completed_count}/${p.sample_count}`,
      icon: <FolderKanban size={14} />,
      run: () => {
        setAdminEditorKey("");
        handleSwitchProject(p.id);
        setNavSection("workspace");
      },
    })),
    ...rows.slice(0, 60).map((r) => ({
      id: "sample-" + r.id,
      group: lang === "en" ? "Samples" : "Mẫu ảnh",
      label: r.id,
      hint: r.a ? `${r.a}${r.b ? " · " + r.b : ""}` : "Chưa giao",
      icon: <Eye size={14} />,
      run: () => {
        setAdminEditMode(false);
        setAdminEditorKey(r.id);
      },
    })),
  ];
  const second = members.filter(
    (m) =>
      m.name !== a &&
      chosen.every((r) =>
        eligible(m, r.mode === "independent" ? "annotator" : "reviewer"),
      ) &&
      m.active &&
      m.joined,
  );
  const valid =
    members.some((m) => m.name === a && eligible(m, "annotator")) &&
    (isSingleWorkflow || second.some((m) => m.name === b));
  const requiredFinishes = isSingleWorkflow ? 1 : 2;
  const finished = rows.filter(
    (r) => r.finished.length >= requiredFinishes,
  ).length;
  const inProgressCount = rows.filter(
    (r) => r.started && r.finished.length < requiredFinishes,
  ).length;
  const assignedCount = rows.filter((r) => !r.started && !!r.a).length;
  const unassignedCount = rows.filter((r) => !r.a).length;
  const activeMembers = members.filter((m) => m.active && m.joined).length;
  const memberLoads = members.map((m) => {
    const load = rows.filter((r) => [r.a, r.b].includes(m.name));
    const done = load.filter((r) => r.finished.includes(m.name)).length;
    return {
      member: m,
      total: load.length,
      done,
      remaining: load.length - done,
    };
  });
  const maxMemberLoad = Math.max(1, ...memberLoads.map((entry) => entry.total));

  function toggle(row: Row) {
    if (row.started || busy) return;
    const copy = { ...selected };
    if (row.id in copy) delete copy[row.id];
    else copy[row.id] = row.version;
    S(copy);
  }

  function openTransfer(row: Row, trigger: HTMLButtonElement | null) {
    if (busy) return;
    const participants = unfinishedParticipants(row);
    if (!participants.length) return;
    transferTriggerRef.current = trigger;
    setTransferRow(row);
    setTransferFrom(participants[0].name);
    setTransferTo("");
    setTransferReason("");
    setTransferError("");
  }

  function closeTransfer() {
    setTransferRow(null);
    setTransferFrom("");
    setTransferTo("");
    setTransferReason("");
    setTransferError("");
    const trigger = transferTriggerRef.current;
    transferTriggerRef.current = null;
    if (trigger && trigger.isConnected) {
      window.requestAnimationFrame(() => trigger.focus());
    }
  }

  function openWorkflow(row: Row, trigger: HTMLButtonElement | null) {
    if (busy || !row.started) return;
    workflowTriggerRef.current = trigger;
    setWorkflowRow(row);
  }

  function closeWorkflow() {
    setWorkflowRow(null);
    const trigger = workflowTriggerRef.current;
    workflowTriggerRef.current = null;
    if (trigger && trigger.isConnected) {
      window.requestAnimationFrame(() => trigger.focus());
    }
  }

  useEffect(() => {
    const dialog = transferDialogRef.current;
    if (!dialog) return;
    if (transferRow) {
      if (!dialog.open) {
        if (typeof dialog.showModal === "function") {
          dialog.showModal();
        } else {
          dialog.setAttribute("open", "");
        }
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [transferRow]);

  const transferParticipants = transferRow
    ? unfinishedParticipants(transferRow)
    : [];
  const activeParticipant =
    transferParticipants.find((p) => p.name === transferFrom) ??
    transferParticipants[0] ??
    null;
  const transferCandidates =
    transferRow && activeParticipant
      ? members.filter(
          (m) =>
            m.name !== transferRow.a &&
            m.name !== transferRow.b &&
            eligible(m, activeParticipant.requiredRole),
        )
      : [];
  const canSubmitTransfer =
    !busy &&
    !!transferRow &&
    !!activeParticipant &&
    transferCandidates.some((m) => m.name === transferTo) &&
    transferReason.trim().length > 0;

  async function submitTransfer(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!transferRow || busy) return;
    const current = activeParticipant?.name || "";
    const replacement = transferTo;
    const reason = transferReason.trim();
    if (!current) {
      setTransferError("Vui lòng chọn thành viên chưa hoàn thành.");
      return;
    }
    if (!transferCandidates.some((m) => m.name === replacement)) {
      setTransferError("Vui lòng chọn thành viên thay thế hợp lệ.");
      return;
    }
    if (!reason) {
      setTransferError("Vui lòng nhập lý do chuyển giao.");
      return;
    }

    const targetRow = transferRow;
    setTransferError("");
    let failed = false;
    await run(async () => {
      try {
        await request("transfer/" + encodeURIComponent(targetRow.id), {
          version: targetRow.version,
          from: current,
          to: replacement,
          reason,
        });
      } catch (err) {
        failed = true;
        setTransferError(
          err instanceof Error && err.message
            ? err.message
            : "Chuyển giao chưa thành công.",
        );
        throw err;
      }
      notify(
        `Đã chuyển giao mẫu ${targetRow.id} từ ${current} sang ${replacement}.`,
      );
      S({});
    });
    if (!failed) {
      closeTransfer();
    }
  }

  return (
    <div className="admin-shell">
      <div className="desk admin-top">
        <header className="desk-header">
          <div className="desk-header-left">
            <Brand />
            <span className="rp-divider" aria-hidden="true" />
            <ProjectSwitcher
              projects={projects}
              activeId={activeProjectId}
              onChange={handleSwitchProject}
            />
            <button
              type="button"
              className="desk-btn desk-new-proj-btn is-accent-cta"
              title={lang === "en" ? "Create new project" : "Tạo dự án mới"}
              onClick={() => setCreateProjOpen(true)}
            >
              <FolderPlus size={14} aria-hidden="true" />
              <span>{lang === "en" ? "New project" : "Dự án mới"}</span>
            </button>
          </div>

          <button
            type="button"
            className="desk-search-trigger"
            title={
              lang === "en"
                ? "Quick search & commands (Ctrl+K)"
                : "Tìm nhanh và lệnh (Ctrl+K)"
            }
            onClick={() => setCmdOpen(true)}
          >
            <Search size={13} aria-hidden="true" />
            <span>
              {lang === "en"
                ? "Search projects, samples, actions…"
                : "Tìm nhanh dự án, mã ảnh, lệnh…"}
            </span>
            <kbd>Ctrl+K</kbd>
          </button>

          <div className="desk-header-actions">
            {requestedCount > 0 && (
              <button
                type="button"
                className={
                  "desk-summary-alert" +
                  (filter === "requested" ? " is-active" : "")
                }
                title="Lọc các mẫu có yêu cầu mở khóa"
                onClick={() => {
                  setNavSection("workspace");
                  F(filter === "requested" ? "all" : "requested");
                  S({});
                }}
              >
                <Bell size={12} aria-hidden="true" />
                <span>Yêu cầu mở khóa</span>
                <strong>{requestedCount}</strong>
              </button>
            )}
            <NotificationCenter
              request={request}
              account={identity.name}
              variant="admin"
              onSelectTask={(key) => {
                setNavSection("workspace");
                Q(key);
                F("all");
                S({});
                void refresh().catch(() => {});
              }}
            />
            <button
              type="button"
              className="desk-btn icon-only"
              aria-label="Làm mới"
              title="Làm mới"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  S({});
                })
              }
            >
              <RefreshCw className={busy ? "rp-spin" : undefined} />
            </button>

            <div className="admin-user-wrap" ref={userMenuRef}>
              <button
                type="button"
                className={
                  "desk-btn admin-user-btn" + (userMenuOpen ? " is-open" : "")
                }
                aria-haspopup="menu"
                aria-expanded={userMenuOpen}
                onClick={() => setUserMenuOpen((v) => !v)}
              >
                <span className="admin-avatar" aria-hidden="true">
                  {(identity.name || "A").slice(0, 1).toUpperCase()}
                </span>
                <span className="admin-user-name">{identity.name}</span>
                <ChevronDown size={13} aria-hidden="true" />
              </button>

              {userMenuOpen && (
                <div
                  className="admin-user-menu"
                  role="menu"
                  aria-label="Tài khoản và cài đặt hiển thị"
                >
                  <div className="admin-user-menu-head">
                    <strong>{identity.name}</strong>
                    <small>
                      {lang === "en" ? "Administrator" : "Quản trị viên"}
                    </small>
                  </div>
                  <div className="admin-user-menu-row">
                    <span>{lang === "en" ? "Language" : "Ngôn ngữ"}</span>
                    <LocaleToggle />
                  </div>
                  <div className="admin-user-menu-row">
                    <span>{lang === "en" ? "Appearance" : "Giao diện"}</span>
                    <ThemeToggle />
                  </div>
                  <div className="admin-user-menu-sep" />
                  <div className="admin-user-menu-actions">
                    <AccountTools request={request} />
                    <button
                      type="button"
                      className="admin-user-logout"
                      onClick={() => {
                        setUserMenuOpen(false);
                        void logout();
                      }}
                    >
                      <LogOut size={14} aria-hidden="true" />
                      <span>{lang === "en" ? "Sign out" : "Đăng xuất"}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {error && (
          <div className="desk-banner is-error" role="alert">
            <AlertCircle />
            <span>{error}</span>
          </div>
        )}
      </div>

      {adminEditorKey && activeProjectObj ? (
        <div className="admin-direct-editor">
          <div className="admin-direct-bar">
            <button
              type="button"
              className="desk-tool-pill"
              onClick={async () => {
                if (adminEditMode) {
                  await adminFlush.current().catch(() => {});
                }
                setAdminEditorKey("");
                void refresh().catch(() => {});
              }}
            >
              <ArrowLeft size={13} aria-hidden="true" />
              <span>
                {lang === "en" ? "Back to workspace" : "Quay lại quản trị"}
              </span>
            </button>
            <span className="admin-direct-title">
              <strong>{activeProjectObj.name}</strong> ·{" "}
              <code>{adminEditorKey}</code>
            </span>
            <div
              className="admin-direct-mode"
              role="group"
              aria-label="Chế độ mở mẫu"
            >
              <button
                type="button"
                className={
                  "pair-view-btn" + (!adminEditMode ? " is-active" : "")
                }
                onClick={() => setAdminEditMode(false)}
              >
                <Eye size={13} aria-hidden="true" />
                <span>{lang === "en" ? "Preview" : "Xem trước"}</span>
              </button>
              <button
                type="button"
                className={
                  "pair-view-btn" + (adminEditMode ? " is-active" : "")
                }
                onClick={() => setAdminEditMode(true)}
              >
                <Pencil size={13} aria-hidden="true" />
                <span>
                  {lang === "en" ? "Direct Edit" : "Gán / Sửa trực tiếp"}
                </span>
              </button>
            </div>
          </div>
          <div className="admin-direct-stage">
            <Editor
              key={activeProjectObj.id + ":" + adminEditorKey}
              current={adminEditorKey}
              project={activeProjectObj.id}
              right={adminInspector}
              left={false}
              modalOpen={cmdOpen}
              fullscreen={false}
              toggleFullscreen={() => {}}
              idx={Math.max(
                0,
                rows.findIndex((r) => r.id === adminEditorKey),
              )}
              total={rows.length}
              flush={adminFlush}
              toggle={() => {}}
              inspector={() => setAdminInspector((v) => !v)}
              prev={() => {
                const i = rows.findIndex((r) => r.id === adminEditorKey);
                if (i > 0) setAdminEditorKey(rows[i - 1].id);
              }}
              next={() => {
                const i = rows.findIndex((r) => r.id === adminEditorKey);
                if (i >= 0 && i < rows.length - 1)
                  setAdminEditorKey(rows[i + 1].id);
              }}
              filmstrip={rows.map((r) => ({
                id: r.id,
                state:
                  r.finished.length >= requiredFinishes
                    ? "done"
                    : r.started
                      ? "draft"
                      : "todo",
              }))}
              onJump={(id) => setAdminEditorKey(id)}
              done={async () => {
                notify(`Đã nộp mẫu ${adminEditorKey}.`);
                const i = rows.findIndex((r) => r.id === adminEditorKey);
                if (i >= 0 && i < rows.length - 1) {
                  setAdminEditorKey(rows[i + 1].id);
                } else {
                  setAdminEditorKey("");
                  await refresh();
                }
              }}
              onWorkflowDone={async () => {
                await refresh();
                return true;
              }}
              readOnlyPreview={!adminEditMode}
            />
          </div>
        </div>
      ) : (
        <div className="admin-body-shell">
          <nav
            className={"admin-rail" + (theme === "dark" ? " dark" : "")}
            aria-label="Điều hướng chính"
            style={
              {
                "--rail-w": `${layoutSizes.rail}px`,
              } as React.CSSProperties
            }
          >
            <span className="admin-rail-section">
              {lang === "en" ? "Workspace" : "Không gian chung"}
            </span>
            <button
              type="button"
              className={
                "admin-rail-btn" +
                (navSection === "workspace" ? " is-active" : "")
              }
              onClick={() => setNavSection("workspace")}
            >
              <Table2 size={15} aria-hidden="true" />
              <span>{lang === "en" ? "Workspace" : "Không gian"}</span>
            </button>
            <button
              type="button"
              className={
                "admin-rail-btn" +
                (navSection === "projects" ? " is-active" : "")
              }
              onClick={() => setNavSection("projects")}
            >
              <FolderKanban size={15} aria-hidden="true" />
              <span>{lang === "en" ? "Projects" : "Dự án"}</span>
              <span className="admin-rail-badge">{projects.length}</span>
            </button>
            <button
              type="button"
              className={
                "admin-rail-btn" + (navSection === "qa" ? " is-active" : "")
              }
              onClick={() => setNavSection("qa")}
            >
              <ShieldCheck size={15} aria-hidden="true" />
              <span>{lang === "en" ? "QA Queue" : "Duyệt QA"}</span>
              {qaQueue &&
                qaQueue.counts.needs_rework + qaQueue.counts.open_comments >
                  0 && (
                  <span className="admin-rail-badge is-warn">
                    {qaQueue.counts.needs_rework + qaQueue.counts.open_comments}
                  </span>
                )}
            </button>
            <button
              type="button"
              className={
                "admin-rail-btn" + (navSection === "data" ? " is-active" : "")
              }
              onClick={() => setNavSection("data")}
            >
              <Activity size={15} aria-hidden="true" />
              <span>{lang === "en" ? "Data & ML" : "Dữ liệu và ML"}</span>
            </button>
            <button
              type="button"
              className={
                "admin-rail-btn" + (navSection === "trash" ? " is-active" : "")
              }
              onClick={() => setNavSection("trash")}
            >
              <Trash2 size={15} aria-hidden="true" />
              <span>{lang === "en" ? "Trash" : "Thùng rác"}</span>
              {trashBadgeCount > 0 && (
                <span className="admin-rail-badge is-warn">
                  {trashBadgeCount}
                </span>
              )}
            </button>

            <span className="admin-rail-sep" aria-hidden="true" />
            <span className="admin-rail-section">
              {lang === "en" ? "Current project" : "Dự án hiện tại"}
            </span>
            {activeProjectObj && (
              <button
                type="button"
                className="admin-rail-proj-card"
                title={
                  lang === "en"
                    ? "View all projects"
                    : "Bấm để xem tất cả dự án"
                }
                onClick={() => setNavSection("projects")}
              >
                <strong title={activeProjectObj.name}>
                  {activeProjectObj.name}
                </strong>
                <div className="admin-rail-proj-meta">
                  <span>
                    {activeProjectObj.completed_count}/
                    {activeProjectObj.sample_count}
                  </span>
                  <span>
                    {activeProjectObj.workflow === "single"
                      ? "1 bước"
                      : activeProjectObj.workflow === "consensus"
                        ? "IAA"
                        : "2 bước"}
                  </span>
                </div>
                <div className="admin-rail-proj-bar" aria-hidden="true">
                  <div
                    style={{
                      width: `${activeProjectObj.sample_count ? Math.round((100 * activeProjectObj.completed_count) / activeProjectObj.sample_count) : 0}%`,
                    }}
                  />
                </div>
              </button>
            )}

            <div className="admin-rail-tool-slot">
              <Insights request={request} />
            </div>
            <div className="admin-rail-tool-slot">
              <Pilot
                onReload={() =>
                  run(async () => {
                    S({});
                  })
                }
              />
            </div>

            {activeProjectObj && (
              <>
                {!activeProjectObj.is_legacy && (
                  <button
                    type="button"
                    className="admin-rail-btn is-accent"
                    title={
                      lang === "en"
                        ? "Upload images, ZIP, or extract video frames"
                        : "Tải ảnh, file ZIP hoặc tách khung hình từ video"
                    }
                    onClick={() => setUploadOpen(true)}
                  >
                    <Upload size={15} aria-hidden="true" />
                    <span>
                      {lang === "en" ? "Upload dataset" : "Tải dữ liệu"}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  className="admin-rail-btn"
                  title={
                    lang === "en"
                      ? "Export YOLO/COCO/VOC/CSV or import AI predictions"
                      : "Xuất YOLO/COCO/VOC/CSV hoặc nạp gợi ý AI"
                  }
                  onClick={() => setExportOpen(true)}
                >
                  <Download size={15} aria-hidden="true" />
                  <span>{lang === "en" ? "Export & AI" : "Xuất và AI"}</span>
                </button>
                <button
                  type="button"
                  className="admin-rail-btn"
                  title={
                    lang === "en"
                      ? "View or edit Markdown annotation guidelines"
                      : "Xem hoặc soạn hướng dẫn gán nhãn (Markdown)"
                  }
                  onClick={() => setGuidelinesOpen(true)}
                >
                  <BookOpen size={15} aria-hidden="true" />
                  <span>{lang === "en" ? "Guidelines" : "Hướng dẫn"}</span>
                </button>
                <button
                  type="button"
                  className="admin-rail-btn"
                  title={
                    lang === "en"
                      ? "Edit project settings, classes, workflow or delete project"
                      : "Sửa tên, lớp nhãn, quy trình hoặc xóa dự án"
                  }
                  onClick={() => setSettingsOpen(true)}
                >
                  <Settings size={15} aria-hidden="true" />
                  <span>
                    {lang === "en" ? "Project settings" : "Cài đặt dự án"}
                  </span>
                </button>
              </>
            )}
          </nav>
          <ResizeHandle
            ariaLabel={
              lang === "en"
                ? "Resize navigation sidebar"
                : "Thay đổi độ rộng thanh điều hướng trái"
            }
            value={layoutSizes.rail}
            min={128}
            max={250}
            onChange={(v) => setLayoutPanel("rail", v)}
            onReset={() => resetLayoutPanel("rail")}
          />

          <div className="desk admin-main">
            {navSection === "projects" ? (
              <ProjectCardsView
                projects={projects}
                activeId={activeProjectId}
                onSelect={(pid) => {
                  handleSwitchProject(pid);
                  setNavSection("workspace");
                }}
                onCreate={() => setCreateProjOpen(true)}
                onOpenSettings={(pid) => {
                  handleSwitchProject(pid);
                  setSettingsOpen(true);
                }}
                onOpenExport={(pid) => {
                  handleSwitchProject(pid);
                  setExportOpen(true);
                }}
                onTrash={async (proj) => {
                  const ok = await confirmDialog({
                    title:
                      lang === "en"
                        ? `Move "${proj.name}" to Trash?`
                        : `Đưa "${proj.name}" vào Thùng rác?`,
                    message:
                      lang === "en"
                        ? "You can restore this project anytime from the Trash tab."
                        : "Dự án sẽ được xóa mềm vào Thùng rác và có thể khôi phục lại bất cứ lúc nào.",
                    confirmLabel:
                      lang === "en" ? "Move to Trash" : "Đưa vào thùng rác",
                    danger: true,
                  });
                  if (!ok) return;
                  void run(async () => {
                    await request(
                      `projects/${encodeURIComponent(proj.id)}`,
                      undefined,
                      { method: "DELETE" },
                    );
                    if (proj.id === activeProjectId) {
                      const nextProj = projects.find((x) => x.id !== proj.id);
                      setActiveProject(nextProj ? nextProj.id : "");
                      setActiveProjectId(nextProj ? nextProj.id : "");
                    }
                    notify(`Đã chuyển "${proj.name}" vào Thùng rác.`);
                  });
                }}
              />
            ) : navSection === "qa" ? (
              <QaReviewView
                queue={qaQueue}
                loading={qaLoading}
                busy={busy}
                onReload={reloadQaQueue}
                onOpenSample={(sampleId) => {
                  setAdminEditMode(false);
                  setAdminEditorKey(sampleId);
                }}
                onApprove={(item) => {
                  if (!activeProjectObj) return;
                  void run(async () => {
                    await request(
                      `projects/${encodeURIComponent(activeProjectObj.id)}/qa-action/${encodeURIComponent(item.id)}`,
                      { action: "approve", side: item.thumb_side },
                    );
                    notify(`Đã duyệt QA mẫu ${item.id}.`);
                    reloadQaQueue();
                  });
                }}
                onReturn={(item, reason) => {
                  if (!activeProjectObj) return;
                  void run(async () => {
                    await request(
                      `projects/${encodeURIComponent(activeProjectObj.id)}/qa-action/${encodeURIComponent(item.id)}`,
                      { action: "return", reason, side: item.thumb_side },
                    );
                    notify(`Đã trả lại mẫu ${item.id} (${reason}).`);
                    reloadQaQueue();
                  });
                }}
              />
            ) : navSection === "data" ? (
              <DataEngineView
                project={activeProjectObj}
                onOpenSample={(sampleId) => {
                  setAdminEditMode(false);
                  setAdminEditorKey(sampleId);
                }}
                onProjectDataChanged={() => {
                  void refresh().catch(() => {});
                }}
              />
            ) : navSection === "trash" ? (
              <TrashView
                trashedProjects={trashedProjects}
                activeProject={activeProjectObj}
                trashedSamples={trashedSamples}
                busy={busy}
                onRestoreProject={(proj) => {
                  void run(async () => {
                    await request(
                      `projects/${encodeURIComponent(proj.id)}/restore`,
                      {},
                    );
                    notify(`Đã khôi phục dự án "${proj.name}".`);
                  });
                }}
                onPurgeProject={async (proj) => {
                  const ok = await confirmDialog({
                    title:
                      lang === "en"
                        ? `Permanently delete "${proj.name}"?`
                        : `Xóa vĩnh viễn "${proj.name}"?`,
                    message:
                      lang === "en"
                        ? "This permanently deletes all database records and unreferenced image files."
                        : "Thao tác này xóa cứng toàn bộ dữ liệu trong DB và dọn các tệp ảnh không còn dự án nào dùng.",
                    confirmLabel:
                      lang === "en" ? "Delete forever" : "Xóa vĩnh viễn",
                    danger: true,
                    requireText: proj.name,
                  });
                  if (!ok) return;
                  void run(async () => {
                    await request(
                      `projects/${encodeURIComponent(proj.id)}?permanent=true`,
                      undefined,
                      { method: "DELETE" },
                    );
                    notify(`Đã xóa vĩnh viễn dự án "${proj.name}".`);
                  });
                }}
                onRestoreSample={(sampleId) => {
                  if (!activeProjectObj) return;
                  void run(async () => {
                    await request(
                      `projects/${encodeURIComponent(activeProjectObj.id)}/samples/restore`,
                      { keys: [sampleId] },
                    );
                    notify(`Đã khôi phục mẫu ${sampleId}.`);
                  });
                }}
                onPurgeSample={async (sampleId) => {
                  if (!activeProjectObj) return;
                  const ok = await confirmDialog({
                    title:
                      lang === "en"
                        ? `Permanently delete sample "${sampleId}"?`
                        : `Xóa vĩnh viễn mẫu "${sampleId}"?`,
                    message:
                      lang === "en"
                        ? "This permanently removes the sample, assignments, and unreferenced image file."
                        : "Xóa cứng mẫu ảnh, lịch sử gán nhãn và dọn file ảnh không còn dùng.",
                    confirmLabel:
                      lang === "en" ? "Delete forever" : "Xóa vĩnh viễn",
                    danger: true,
                  });
                  if (!ok) return;
                  void run(async () => {
                    await request(
                      `projects/${encodeURIComponent(activeProjectObj.id)}/samples/${encodeURIComponent(sampleId)}?permanent=true`,
                      undefined,
                      { method: "DELETE" },
                    );
                    notify(`Đã xóa vĩnh viễn mẫu ${sampleId}.`);
                  });
                }}
              />
            ) : (
              <div
                className="split"
                style={
                  {
                    "--people-w": `${layoutSizes.people}px`,
                  } as React.CSSProperties
                }
              >
                <section className="people">
                  <div className="people-head">
                    <h3>
                      <Users size={15} /> Thành viên · {members.length}
                    </h3>
                    <span className="people-meta">
                      {activeMembers} sẵn sàng
                    </span>
                  </div>

                  <details className="invite-box" ref={inviteBoxRef}>
                    <summary>
                      <UserPlus size={14} />
                      <span>Mời thành viên</span>
                      <ChevronRight size={14} className="chevron" />
                    </summary>
                    <div className="invite-body">
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const form = e.currentTarget;
                          const values = Object.fromEntries(
                            new FormData(form),
                          ) as Record<string, string>;
                          void issueInvites(
                            values.name ?? "",
                            values.role ?? "both",
                            form,
                          );
                        }}
                      >
                        <input
                          name="name"
                          aria-label="Tên tài khoản mời"
                          placeholder="Tên tài khoản (nhiều người cách bằng dấu phẩy)"
                          required
                          minLength={2}
                          maxLength={512}
                        />
                        <select aria-label="Vai trò" name="role">
                          {Object.entries(roles).map(([k, v]) => (
                            <option key={k} value={k}>
                              {v}
                            </option>
                          ))}
                        </select>
                        <Button
                          disabled={busy}
                          variant="soft"
                          size="2"
                          type="submit"
                        >
                          <Link2 size={14} />
                          Tạo link mời
                        </Button>
                      </form>

                      {invites.length > 0 && (
                        <div className="ticket">
                          <div className="ticket-head">
                            <span>
                              Link mời dùng 1 lần · 24 giờ
                              {invites.length > 1
                                ? ` (${invites.length} người)`
                                : ""}
                            </span>
                            <button
                              type="button"
                              className="ticket-btn"
                              onClick={() => setInvites([])}
                            >
                              Ẩn mã
                            </button>
                          </div>
                          <div className="ticket-list">
                            {invites.map((item) => {
                              const link = buildInviteLink(
                                item.name,
                                item.code,
                              );
                              const message = buildInviteMessage(
                                item.name,
                                item.code,
                              );
                              const linkKey = "link:" + item.name;
                              const msgKey = "msg:" + item.name;
                              return (
                                <div key={item.name} className="ticket-item">
                                  <div className="ticket-item-head">
                                    <strong className="ticket-name">
                                      {item.name}
                                    </strong>
                                    <span
                                      className="ticket-link-preview"
                                      title={link}
                                    >
                                      {link}
                                    </span>
                                  </div>
                                  <div className="ticket-actions">
                                    <button
                                      type="button"
                                      className="ticket-btn ticket-btn-primary"
                                      onClick={() =>
                                        copyInviteText(linkKey, link)
                                      }
                                    >
                                      {copiedKey === linkKey ? (
                                        <Check size={12} />
                                      ) : (
                                        <Link2 size={12} />
                                      )}
                                      <span>
                                        {copiedKey === linkKey
                                          ? "Đã chép link"
                                          : "Chép link mời"}
                                      </span>
                                    </button>
                                    <button
                                      type="button"
                                      className="ticket-btn"
                                      onClick={() =>
                                        copyInviteText(msgKey, message)
                                      }
                                      title="Sao chép tin nhắn kèm hướng dẫn gửi qua Zalo/Messenger"
                                    >
                                      {copiedKey === msgKey ? (
                                        <Check size={12} />
                                      ) : (
                                        <MessageSquare size={12} />
                                      )}
                                      <span>
                                        {copiedKey === msgKey
                                          ? "Đã chép"
                                          : "Chép tin nhắn"}
                                      </span>
                                    </button>
                                  </div>
                                  <code title="Mã dự phòng khi nhập thủ công">
                                    {item.name} / {item.code}
                                  </code>
                                </div>
                              );
                            })}
                          </div>
                          {invites.length > 1 && (
                            <div className="ticket-actions">
                              <button
                                type="button"
                                className="ticket-btn"
                                onClick={() =>
                                  copyInviteText(
                                    "all",
                                    invites
                                      .map((item) =>
                                        buildInviteMessage(
                                          item.name,
                                          item.code,
                                        ),
                                      )
                                      .join("\n\n"),
                                  )
                                }
                              >
                                {copiedKey === "all" ? (
                                  <Check size={12} />
                                ) : (
                                  <Copy size={12} />
                                )}
                                <span>
                                  {copiedKey === "all"
                                    ? "Đã chép tất cả"
                                    : "Chép tất cả tin nhắn"}
                                </span>
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </details>

                  <div className="people-list">
                    {!loaded && !members.length ? (
                      <div className="people-empty">
                        Đang tải danh sách thành viên…
                      </div>
                    ) : !members.length ? (
                      <div className="people-empty">
                        Chưa có thành viên. Mở mục Mời thành viên để cấp mã kích
                        hoạt.
                      </div>
                    ) : (
                      memberLoads.map(
                        ({ member: m, total, done, remaining }) => {
                          const statusClass = !m.active
                            ? "is-locked"
                            : !m.joined
                              ? "is-pending"
                              : "";
                          const pct = total
                            ? Math.round((100 * done) / total)
                            : 0;
                          const shareWidth = total
                            ? (total / maxMemberLoad) * 100
                            : 0;
                          return (
                            <div
                              key={m.name}
                              className={
                                "person" + (!m.active ? " is-locked" : "")
                              }
                            >
                              <div className="person-top">
                                <span
                                  className={"person-dot " + statusClass}
                                  aria-hidden="true"
                                />
                                <span className="person-name">{m.name}</span>
                                {remaining > 0 ? (
                                  <span
                                    className="person-rem"
                                    title={`${remaining} mẫu chưa hoàn tất`}
                                  >
                                    còn {remaining}
                                  </span>
                                ) : m.active && m.joined && total === 0 ? (
                                  <span className="person-idle">Trống</span>
                                ) : null}
                                <span className="person-load">
                                  {done}/{total}
                                </span>
                              </div>
                              <div
                                className="person-load-bar"
                                role="progressbar"
                                aria-valuenow={pct}
                                aria-valuemin={0}
                                aria-valuemax={100}
                                aria-label={`Tiến độ của ${m.name}: ${done}/${total} mẫu`}
                                title={`Đã xong ${done}/${total} mẫu${
                                  remaining > 0 ? ` · Còn ${remaining}` : ""
                                }`}
                              >
                                {total > 0 && (
                                  <div
                                    className="person-load-assigned"
                                    style={{ width: `${shareWidth}%` }}
                                  >
                                    <div
                                      className="person-load-done"
                                      style={{ width: `${pct}%` }}
                                    />
                                  </div>
                                )}
                              </div>
                              <div className="person-sub">
                                {!m.joined ? (
                                  <span
                                    className={"person-role " + statusClass}
                                  >
                                    Chờ kích hoạt
                                  </span>
                                ) : (
                                  <select
                                    className="person-role-select"
                                    aria-label={`Vai trò của ${m.name}`}
                                    disabled={busy}
                                    value={m.role}
                                    onChange={(e) => {
                                      const nextRole = e.target.value;
                                      void run(async () => {
                                        await request(
                                          "members/" +
                                            encodeURIComponent(m.name),
                                          { role: nextRole },
                                          { method: "PATCH" },
                                        );
                                        notify(
                                          `Đã đổi vai trò của ${m.name} thành ${roles[nextRole]}.`,
                                        );
                                      });
                                    }}
                                  >
                                    {Object.entries(roles).map(([k, v]) => (
                                      <option key={k} value={k}>
                                        {v}
                                      </option>
                                    ))}
                                  </select>
                                )}
                                {!m.active && (
                                  <span className="person-locked-tag">
                                    Đã khóa
                                  </span>
                                )}
                                <button
                                  type="button"
                                  className="person-toggle"
                                  disabled={busy}
                                  onClick={async () => {
                                    const ok = await confirmDialog({
                                      title:
                                        (m.active
                                          ? "Khóa tài khoản "
                                          : "Mở khóa ") +
                                        m.name +
                                        "?",
                                      message: m.active
                                        ? "Thành viên sẽ bị đăng xuất ngay và không thể đăng nhập cho tới khi được mở khóa."
                                        : "Cho phép thành viên đăng nhập lại vào hệ thống.",
                                      confirmLabel: m.active
                                        ? "Khóa"
                                        : "Mở khóa",
                                      danger: m.active,
                                    });
                                    if (ok) {
                                      void run(async () => {
                                        await request(
                                          "members/" + m.name + "/toggle",
                                          {},
                                        );
                                        notify(
                                          m.active
                                            ? `Đã khóa tài khoản ${m.name}.`
                                            : `Đã mở khóa ${m.name}.`,
                                        );
                                      });
                                    }
                                  }}
                                >
                                  {m.active ? "Khóa" : "Mở khóa"}
                                </button>
                                {m.active && !m.joined && (
                                  <button
                                    type="button"
                                    className="person-toggle person-resend"
                                    disabled={busy}
                                    title={`Tạo lại link mời mới (24 giờ) cho ${m.name}`}
                                    onClick={() => {
                                      void issueInvites(m.name, m.role);
                                    }}
                                  >
                                    <Link2 size={11} aria-hidden="true" />
                                    <span>Gửi lại link</span>
                                  </button>
                                )}
                                {m.active && m.joined && (
                                  <Recovery name={m.name} request={request} />
                                )}
                                <button
                                  type="button"
                                  className="person-toggle person-delete"
                                  disabled={busy}
                                  aria-label={`Xóa thành viên ${m.name}`}
                                  title={`Xóa thành viên ${m.name}`}
                                  onClick={async () => {
                                    const ok = await confirmDialog({
                                      title: `Xóa thành viên "${m.name}"?`,
                                      message:
                                        "Chỉ xóa được nếu thành viên chưa có phân công hoặc lịch sử bài làm.",
                                      confirmLabel: "Xóa thành viên",
                                      danger: true,
                                    });
                                    if (ok) {
                                      void run(async () => {
                                        await request(
                                          "members/" +
                                            encodeURIComponent(m.name),
                                          undefined,
                                          { method: "DELETE" },
                                        );
                                        notify(`Đã xóa thành viên ${m.name}.`);
                                      });
                                    }
                                  }}
                                >
                                  <Trash2 size={11} aria-hidden="true" />
                                </button>
                              </div>
                            </div>
                          );
                        },
                      )
                    )}
                  </div>
                </section>

                <ResizeHandle
                  className="is-grid"
                  ariaLabel={
                    lang === "en"
                      ? "Resize members sidebar"
                      : "Thay đổi độ rộng cột thành viên"
                  }
                  value={layoutSizes.people}
                  min={220}
                  max={480}
                  onChange={(v) => setLayoutPanel("people", v)}
                  onReset={() => resetLayoutPanel("people")}
                />

                <section className="work">
                  <div className="work-toolbar">
                    <div className="work-title">
                      <h1>Phân công</h1>
                      <small>
                        {finished}/{rows.length} đủ hai lượt
                        {requestedCount > 0 ? (
                          <span className="work-req-count">
                            {" "}
                            · {requestedCount} yêu cầu mở khóa
                          </span>
                        ) : null}
                        {visible.length !== rows.length
                          ? ` · Hiển thị ${visible.length}`
                          : ""}
                      </small>
                    </div>
                    <div className="work-controls">
                      <div className="work-search">
                        <Search aria-hidden="true" />
                        <input
                          placeholder="Tìm mã ảnh…"
                          aria-label="Tìm mã ảnh"
                          value={query}
                          onChange={(e) => {
                            Q(e.target.value);
                            S({});
                          }}
                        />
                        {query && (
                          <button
                            type="button"
                            className="work-search-clear"
                            aria-label="Xóa từ khóa tìm kiếm"
                            onClick={() => {
                              Q("");
                              S({});
                            }}
                          >
                            <X size={12} aria-hidden="true" />
                          </button>
                        )}
                      </div>
                      <select
                        aria-label="Lọc trạng thái phân công"
                        value={filter}
                        onChange={(e) => {
                          F(e.target.value);
                          S({});
                        }}
                      >
                        <option value="all">Tất cả</option>
                        <option value="free">Chưa giao</option>
                        <option value="independent">Độc lập</option>
                        <option value="two">Hai bước</option>
                        <option value="requested">Yêu cầu mở khóa</option>
                      </select>
                      <div
                        className="work-view-switch"
                        role="group"
                        aria-label="Chế độ xem dữ liệu"
                      >
                        <button
                          type="button"
                          className={
                            "work-view-btn" +
                            (datasetView === "table" ? " is-active" : "")
                          }
                          aria-pressed={datasetView === "table"}
                          onClick={() => setDatasetView("table")}
                        >
                          <Table2 size={13} aria-hidden="true" />
                          <span>{lang === "en" ? "Table" : "Bảng"}</span>
                        </button>
                        <button
                          type="button"
                          className={
                            "work-view-btn" +
                            (datasetView === "gallery" ? " is-active" : "")
                          }
                          aria-pressed={datasetView === "gallery"}
                          onClick={() => setDatasetView("gallery")}
                        >
                          <LayoutGrid size={13} aria-hidden="true" />
                          <span>{lang === "en" ? "Gallery" : "Lưới ảnh"}</span>
                        </button>
                      </div>
                    </div>
                  </div>

                  {rows.length > 0 && (
                    <div className="work-status-strip">
                      <div
                        className="work-dist-bar"
                        role="progressbar"
                        aria-valuenow={Math.round(
                          (finished / rows.length) * 100,
                        )}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-label={`Phân bố trạng thái phân công: ${finished}/${rows.length} đủ hai lượt`}
                      >
                        {finished > 0 && (
                          <span
                            className="work-dist-seg is-done"
                            style={{
                              width: `${(finished / rows.length) * 100}%`,
                            }}
                          />
                        )}
                        {inProgressCount > 0 && (
                          <span
                            className="work-dist-seg is-active"
                            style={{
                              width: `${(inProgressCount / rows.length) * 100}%`,
                            }}
                          />
                        )}
                        {assignedCount > 0 && (
                          <span
                            className="work-dist-seg is-assigned"
                            style={{
                              width: `${(assignedCount / rows.length) * 100}%`,
                            }}
                          />
                        )}
                      </div>
                      <div className="work-dist-legend">
                        <span className="work-dist-item">
                          <span
                            className="work-dist-dot is-done"
                            aria-hidden="true"
                          />
                          <span>Đủ hai lượt</span>
                          <strong>{finished}</strong>
                        </span>
                        <span className="work-dist-item">
                          <span
                            className="work-dist-dot is-active"
                            aria-hidden="true"
                          />
                          <span>Đang làm</span>
                          <strong>{inProgressCount}</strong>
                        </span>
                        <span className="work-dist-item">
                          <span
                            className="work-dist-dot is-assigned"
                            aria-hidden="true"
                          />
                          <span>Đã giao</span>
                          <strong>{assignedCount}</strong>
                        </span>
                        <span className="work-dist-item">
                          <span className="work-dist-dot" aria-hidden="true" />
                          <span>Chưa giao</span>
                          <strong>{unassignedCount}</strong>
                        </span>
                      </div>
                    </div>
                  )}

                  {datasetView === "gallery" && activeProjectObj ? (
                    <DatasetGallery
                      project={activeProjectObj}
                      cards={galleryCards.filter(
                        (c) =>
                          c.id.toLowerCase().includes(query.toLowerCase()) &&
                          (filter === "all" ||
                            (filter === "free"
                              ? !c.a
                              : filter === "independent"
                                ? c.mode === "independent"
                                : c.mode !== "independent")),
                      )}
                      loading={galleryLoading}
                      selected={selected}
                      classFilter={galleryClassFilter}
                      onClassFilterChange={setGalleryClassFilter}
                      onToggleSelect={(card) => {
                        const row = rows.find((r) => r.id === card.id);
                        if (row) toggle(row);
                      }}
                      onOpenSample={(card) => {
                        setAdminEditMode(false);
                        setAdminEditorKey(card.id);
                      }}
                      onDeleteSample={
                        activeProjectObj.is_legacy
                          ? undefined
                          : async (card) => {
                              const ok = await confirmDialog({
                                title: `Đưa mẫu "${card.id}" vào Thùng rác?`,
                                message:
                                  "Mẫu ảnh sẽ được ẩn khỏi dự án và có thể khôi phục trong mục Thùng rác.",
                                confirmLabel: "Đưa vào thùng rác",
                                danger: true,
                              });
                              if (!ok) return;
                              void run(async () => {
                                await request(
                                  `projects/${encodeURIComponent(activeProjectObj.id)}/samples/${encodeURIComponent(card.id)}`,
                                  undefined,
                                  { method: "DELETE" },
                                );
                                S({});
                                notify(
                                  `Đã chuyển mẫu ${card.id} vào Thùng rác.`,
                                );
                              });
                            }
                      }
                    />
                  ) : (
                    <div className="table-wrap">
                      <table>
                        <thead>
                          <tr>
                            <th>
                              <input
                                aria-label="Chọn tất cả"
                                type="checkbox"
                                checked={
                                  !!available.length &&
                                  available.every((r) => r.id in selected)
                                }
                                onChange={(e) =>
                                  S(
                                    e.target.checked
                                      ? Object.fromEntries(
                                          available.map((r) => [
                                            r.id,
                                            r.version,
                                          ]),
                                        )
                                      : {},
                                  )
                                }
                              />
                            </th>
                            <th>Mã ảnh</th>
                            <th>Quy trình</th>
                            <th>Người 1</th>
                            <th>Người 2</th>
                            <th>Trạng thái</th>
                            <th>Thao tác</th>
                          </tr>
                        </thead>
                        <tbody>
                          {visible.map((r, rowIndex) => {
                            const isMarked = r.id in selected;
                            const canTransfer =
                              r.started &&
                              r.finished.length < requiredFinishes &&
                              unfinishedParticipants(r).length > 0;
                            const rowIdCellId = `${rowIdPrefix}-${rowIndex}`;
                            const isRowDone =
                              r.finished.length >= requiredFinishes;
                            const statusClass = isRowDone
                              ? "is-done"
                              : r.started
                                ? "is-active"
                                : r.a
                                  ? "is-assigned"
                                  : "";
                            const statusText = isRowDone
                              ? isSingleWorkflow
                                ? "Hoàn tất"
                                : "Đủ hai lượt"
                              : r.started
                                ? "Đang làm"
                                : r.a
                                  ? "Đã giao"
                                  : "Chưa giao";
                            return (
                              <tr
                                key={r.id}
                                className={
                                  (isMarked ? "marked " : "") +
                                  (r.requested ? "is-requested " : "") +
                                  (!r.started && !busy ? "is-selectable" : "")
                                }
                                onClick={(e) => {
                                  if (
                                    (e.target as HTMLElement).closest(
                                      "input, button",
                                    )
                                  ) {
                                    return;
                                  }
                                  toggle(r);
                                }}
                              >
                                <td>
                                  <input
                                    type="checkbox"
                                    aria-label={r.id}
                                    checked={isMarked}
                                    disabled={r.started || busy}
                                    onChange={() => toggle(r)}
                                  />
                                </td>
                                <td
                                  id={rowIdCellId}
                                  className="cell-id"
                                  title={r.id}
                                >
                                  {r.id}
                                </td>
                                <td className="cell-mode">
                                  <span
                                    className={
                                      "mode-pill" +
                                      (r.mode === "independent"
                                        ? " is-independent"
                                        : " is-two")
                                    }
                                  >
                                    {isSingleWorkflow
                                      ? "Một bước"
                                      : r.mode === "independent"
                                        ? "Độc lập"
                                        : "Hai bước"}
                                  </span>
                                </td>
                                {[r.a, r.b].map((m, i) => {
                                  const isDoneAssignee =
                                    !!m && r.finished.includes(m);
                                  return (
                                    <td
                                      key={i}
                                      className={
                                        "cell-assignee" +
                                        (!m
                                          ? " is-empty"
                                          : isDoneAssignee
                                            ? " is-done"
                                            : "")
                                      }
                                    >
                                      {m || "—"}
                                      {isDoneAssignee && (
                                        <span
                                          className="cell-check"
                                          title="Đã nộp"
                                          aria-label="Đã nộp"
                                        >
                                          ✓
                                        </span>
                                      )}
                                    </td>
                                  );
                                })}
                                <td>
                                  <div className="row-status-stack">
                                    <span
                                      className={"row-status " + statusClass}
                                    >
                                      <span
                                        className="row-status-dot"
                                        aria-hidden="true"
                                      />
                                      {statusText}
                                    </span>
                                    {r.requested && (
                                      <span
                                        className="row-request-badge"
                                        title="Có yêu cầu mở khóa chờ xử lý"
                                      >
                                        <Bell size={11} aria-hidden="true" />
                                        <span>Yêu cầu mở khóa</span>
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="cell-action">
                                  <div className="cell-actions">
                                    <button
                                      type="button"
                                      className="row-open-btn"
                                      disabled={busy}
                                      aria-label={`Mở mẫu ${r.id}`}
                                      title={`Mở xem / gán nhãn mẫu ${r.id}`}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setAdminEditMode(false);
                                        setAdminEditorKey(r.id);
                                      }}
                                    >
                                      <Eye size={13} aria-hidden="true" />
                                    </button>
                                    {r.started ? (
                                      <>
                                        <button
                                          type="button"
                                          className={
                                            "row-workflow-btn" +
                                            (r.requested ? " is-requested" : "")
                                          }
                                          disabled={busy}
                                          aria-haspopup="dialog"
                                          aria-describedby={rowIdCellId}
                                          title={`Quản lý phiên bản mẫu ${r.id}`}
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            openWorkflow(r, e.currentTarget);
                                          }}
                                        >
                                          <History
                                            size={13}
                                            aria-hidden="true"
                                          />
                                          <span>Phiên bản</span>
                                        </button>
                                        {canTransfer ? (
                                          <button
                                            type="button"
                                            className="row-transfer-btn"
                                            disabled={busy}
                                            aria-haspopup="dialog"
                                            aria-describedby={rowIdCellId}
                                            title={`Chuyển giao mẫu ${r.id}`}
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              openTransfer(r, e.currentTarget);
                                            }}
                                          >
                                            <ArrowLeftRight
                                              size={13}
                                              aria-hidden="true"
                                            />
                                            <span>Chuyển giao</span>
                                          </button>
                                        ) : null}
                                      </>
                                    ) : null}
                                    {activeProjectObj &&
                                      !activeProjectObj.is_legacy && (
                                        <button
                                          type="button"
                                          className="row-delete-btn"
                                          disabled={busy}
                                          aria-label={`Xóa mẫu ${r.id}`}
                                          title={`Đưa mẫu ${r.id} vào Thùng rác`}
                                          onClick={async (e) => {
                                            e.stopPropagation();
                                            const ok = await confirmDialog({
                                              title: `Đưa mẫu "${r.id}" vào Thùng rác?`,
                                              message:
                                                "Mẫu ảnh sẽ được xóa mềm và có thể khôi phục bất cứ lúc nào trong Thùng rác.",
                                              confirmLabel: "Xóa mẫu",
                                              danger: true,
                                            });
                                            if (ok) {
                                              void run(async () => {
                                                await request(
                                                  `projects/${encodeURIComponent(activeProjectObj.id)}/samples/${encodeURIComponent(r.id)}`,
                                                  undefined,
                                                  { method: "DELETE" },
                                                );
                                                S({});
                                                notify(`Đã xóa mẫu ${r.id}.`);
                                              });
                                            }
                                          }}
                                        >
                                          <Trash2
                                            size={13}
                                            aria-hidden="true"
                                          />
                                        </button>
                                      )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>

                      {!loaded && !rows.length ? (
                        <div className="table-empty">
                          <Loader2 size={16} className="rp-spin" />
                          <p>Đang tải danh sách phân công…</p>
                        </div>
                      ) : !visible.length ? (
                        <div className="table-empty">
                          <p>Không có mẫu phù hợp.</p>
                          {(query || filter !== "all") && (
                            <button
                              type="button"
                              className="desk-btn"
                              onClick={() => {
                                Q("");
                                F("all");
                              }}
                            >
                              Xóa bộ lọc
                            </button>
                          )}
                        </div>
                      ) : null}
                    </div>
                  )}

                  <div className="work-footer">
                    {chosen.length > 0 ? (
                      <div className="assign">
                        <b className="assign-count">{chosen.length} mẫu</b>
                        <button
                          type="button"
                          className="assign-clear"
                          onClick={() => S({})}
                        >
                          Bỏ chọn
                        </button>
                        <select
                          aria-label="Người 1"
                          value={a}
                          onChange={(e) => {
                            A(e.target.value);
                            B("");
                          }}
                        >
                          <option value="">Người gán</option>
                          {members
                            .filter((m) => eligible(m, "annotator"))
                            .map((m) => (
                              <option key={m.name}>{m.name}</option>
                            ))}
                        </select>
                        {!isSingleWorkflow && (
                          <select
                            aria-label="Người 2"
                            value={b}
                            onChange={(e) => B(e.target.value)}
                          >
                            <option value="">Người thứ hai</option>
                            {second.map((m) => (
                              <option key={m.name}>{m.name}</option>
                            ))}
                          </select>
                        )}
                        <Button
                          size="2"
                          disabled={busy || !chosen.length || !valid}
                          onClick={async () => {
                            if (chosen.some((r) => r.a)) {
                              const ok = await confirmDialog({
                                title: "Điều chuyển phân công?",
                                message:
                                  "Một số mẫu đã được giao nhưng chưa bắt đầu làm. Bạn muốn giao lại cho người mới?",
                                confirmLabel: "Điều chuyển",
                              });
                              if (!ok) return;
                            }
                            void run(async () => {
                              await request("assign", {
                                keys: selected,
                                a,
                                b: isSingleWorkflow ? "" : b,
                              });
                              notify(
                                isSingleWorkflow
                                  ? "Đã giao " + chosen.length + " mẫu cho " + a
                                  : "Đã giao " +
                                      chosen.length +
                                      " mẫu cho " +
                                      a +
                                      " và " +
                                      b,
                              );
                              S({});
                            });
                          }}
                        >
                          <Send size={14} />
                          Giao việc
                        </Button>
                        {chosen.some((r) => r.a && !r.started) && (
                          <button
                            type="button"
                            className="assign-action-btn"
                            disabled={busy}
                            title="Gỡ phân công của các mẫu đã chọn (chưa bắt đầu)"
                            onClick={async () => {
                              const assignedKeys = Object.fromEntries(
                                chosen
                                  .filter((r) => r.a && !r.started)
                                  .map((r) => [r.id, r.version]),
                              );
                              const count = Object.keys(assignedKeys).length;
                              if (!count) return;
                              const ok = await confirmDialog({
                                title: `Hủy phân công ${count} mẫu?`,
                                message:
                                  "Các mẫu sẽ quay về trạng thái Chưa giao để phân công lại.",
                                confirmLabel: "Hủy giao",
                              });
                              if (!ok) return;
                              void run(async () => {
                                await request("unassign", {
                                  keys: assignedKeys,
                                });
                                notify(`Đã hủy phân công ${count} mẫu.`);
                                S({});
                              });
                            }}
                          >
                            <UserMinus size={13} aria-hidden="true" />
                            <span>Hủy giao</span>
                          </button>
                        )}
                        {activeProjectObj && !activeProjectObj.is_legacy && (
                          <button
                            type="button"
                            className="assign-action-btn is-danger"
                            disabled={busy}
                            title="Đưa các mẫu ảnh đã chọn vào Thùng rác"
                            onClick={async () => {
                              const delKeys = chosen.map((r) => r.id);
                              const ok = await confirmDialog({
                                title: `Đưa ${delKeys.length} mẫu vào Thùng rác?`,
                                message: `Các mẫu đã chọn sẽ được xóa mềm khỏi dự án "${activeProjectObj.name}" và có thể khôi phục trong Thùng rác.`,
                                confirmLabel: "Xóa mẫu",
                                danger: true,
                              });
                              if (!ok) return;
                              void run(async () => {
                                await request(
                                  `projects/${encodeURIComponent(activeProjectObj.id)}/samples/delete`,
                                  { keys: delKeys },
                                );
                                notify(`Đã xóa ${delKeys.length} mẫu.`);
                                S({});
                              });
                            }}
                          >
                            <Trash2 size={13} aria-hidden="true" />
                            <span>Xóa mẫu</span>
                          </button>
                        )}
                      </div>
                    ) : (
                      <small className="work-hint">
                        <Lock aria-hidden="true" />
                        Chọn mẫu để giao hoặc điều chuyển. Các mẫu đã bắt đầu
                        được khóa.
                      </small>
                    )}
                  </div>
                </section>
              </div>
            )}
          </div>
        </div>
      )}
      <CommandPalette
        open={cmdOpen}
        onClose={() => setCmdOpen(false)}
        items={commandItems}
      />
      {activeProjectObj && (
        <GuidelinesDrawer
          open={guidelinesOpen}
          projectId={activeProjectObj.id}
          projectName={activeProjectObj.name}
          guidelines={activeProjectObj.schema?.guidelines || ""}
          canEdit={true}
          onClose={() => setGuidelinesOpen(false)}
          onSaved={() => {
            notify("Đã lưu hướng dẫn gán nhãn cho dự án.");
            void refresh().catch(() => {});
          }}
        />
      )}
      <CreateProjectModal
        open={createProjOpen}
        onClose={() => setCreateProjOpen(false)}
        onCreated={(created) => {
          setCreateProjOpen(false);
          handleSwitchProject(created.id);
          notify(`Đã tạo và chuyển sang dự án "${created.name}".`);
        }}
      />
      <ProjectSettingsModal
        project={activeProjectObj}
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onUpdated={(updated) => {
          setSettingsOpen(false);
          void run(async () => {
            notify(`Đã lưu cài đặt dự án "${updated.name}".`);
          });
        }}
        onDeleted={(deletedId) => {
          setSettingsOpen(false);
          const fallback = projects.find((p) => p.id !== deletedId);
          const nextId = fallback ? fallback.id : "";
          setActiveProject(nextId);
          setActiveProjectId(nextId);
          S({});
          void run(async () => {
            notify("Đã chuyển dự án vào Thùng rác.");
          });
        }}
      />
      <UploadDatasetModal
        project={activeProjectObj}
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        onUploaded={(res) => {
          void run(async () => {
            notify(`Đã tải lên ${res.added} mẫu mới vào dự án.`);
          });
        }}
      />
      <ExportImportModal
        project={activeProjectObj}
        sampleIds={rows.map((r) => r.id)}
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        onUpdated={() => {
          void refresh().catch(() => {});
        }}
      />
      {transferRow &&
        typeof document !== "undefined" &&
        createPortal(
          <dialog
            ref={transferDialogRef}
            className="transfer-dialog"
            aria-labelledby={transferTitleId}
            aria-describedby={transferDescId}
            onCancel={(e) => {
              e.preventDefault();
              if (!busy) closeTransfer();
            }}
            onClose={() => {
              if (!busy) closeTransfer();
            }}
            onClick={(e) => {
              if (e.target === e.currentTarget && !busy) {
                closeTransfer();
              }
            }}
          >
            <div className="transfer-surface">
              <div className="transfer-head">
                <div className="transfer-head-title">
                  <ArrowLeftRight size={15} aria-hidden="true" />
                  <h2 id={transferTitleId}>Chuyển giao phân công</h2>
                  <span className="transfer-id" title={transferRow.id}>
                    {transferRow.id}
                  </span>
                </div>
                <button
                  type="button"
                  className="transfer-close"
                  aria-label="Đóng hộp thoại chuyển giao"
                  title="Đóng (Esc)"
                  disabled={busy}
                  onClick={closeTransfer}
                >
                  <X size={15} aria-hidden="true" />
                </button>
              </div>

              <form
                className="transfer-form"
                onSubmit={(e) => void submitTransfer(e)}
                noValidate
              >
                <div className="transfer-body">
                  <div className="transfer-meta">
                    <span className="transfer-pill">
                      {transferRow.mode === "independent"
                        ? "Độc lập"
                        : "Hai bước"}
                    </span>
                    <span className="transfer-pair">
                      Người 1: <strong>{transferRow.a || "—"}</strong>
                      {transferRow.a &&
                        transferRow.finished.includes(transferRow.a) && (
                          <span className="transfer-done-tag">Đã nộp</span>
                        )}
                    </span>
                    <span className="transfer-pair">
                      Người 2: <strong>{transferRow.b || "—"}</strong>
                      {transferRow.b &&
                        transferRow.finished.includes(transferRow.b) && (
                          <span className="transfer-done-tag">Đã nộp</span>
                        )}
                    </span>
                  </div>

                  <div id={transferDescId} className="transfer-note">
                    <Info size={14} aria-hidden="true" />
                    <span>
                      {transferRow.mode === "independent"
                        ? "Quy trình độc lập (mù): người thay thế bắt đầu mới từ đầu để đảm bảo độc lập; lịch sử gốc vẫn được lưu giữ."
                        : "Quy trình hai bước: bản nháp hiện tại sẽ được sao chép sang người thay thế để tiếp tục; lịch sử gốc vẫn được lưu giữ."}
                    </span>
                  </div>

                  <div className="transfer-field">
                    <label htmlFor={transferFromId}>
                      Người chưa hoàn thành cần chuyển
                    </label>
                    <select
                      id={transferFromId}
                      value={activeParticipant?.name || ""}
                      disabled={busy || transferParticipants.length <= 1}
                      onChange={(e) => {
                        setTransferFrom(e.target.value);
                        setTransferTo("");
                        setTransferError("");
                      }}
                    >
                      {transferParticipants.map((p) => (
                        <option key={p.name} value={p.name}>
                          {p.name} (Người {p.slot} ·{" "}
                          {p.requiredRole === "reviewer" ? "Duyệt" : "Gán nhãn"}
                          )
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="transfer-field">
                    <div className="transfer-label-row">
                      <label htmlFor={transferToId}>Thành viên thay thế</label>
                      {activeParticipant && (
                        <small className="transfer-role-req">
                          Vai trò:{" "}
                          {activeParticipant.requiredRole === "reviewer"
                            ? "Duyệt / Gán và duyệt"
                            : "Gán nhãn / Gán và duyệt"}
                        </small>
                      )}
                    </div>
                    <select
                      id={transferToId}
                      value={transferTo}
                      disabled={busy || !transferCandidates.length}
                      required
                      onChange={(e) => {
                        setTransferTo(e.target.value);
                        setTransferError("");
                      }}
                    >
                      <option value="">
                        {transferCandidates.length
                          ? "Chọn thành viên thay thế…"
                          : "Không có thành viên phù hợp"}
                      </option>
                      {transferCandidates.map((m) => (
                        <option key={m.name} value={m.name}>
                          {m.name} ({roles[m.role] || m.role})
                        </option>
                      ))}
                    </select>
                    {!transferCandidates.length && (
                      <small className="transfer-hint">
                        Cần thành viên đang hoạt động, đã kích hoạt, đúng vai
                        trò và không thuộc cặp hiện tại.
                      </small>
                    )}
                  </div>

                  <div className="transfer-field">
                    <label htmlFor={transferReasonId}>Lý do chuyển giao</label>
                    <textarea
                      id={transferReasonId}
                      rows={3}
                      required
                      maxLength={500}
                      disabled={busy}
                      placeholder="Nhập lý do chuyển giao để lưu nhật ký kiểm toán…"
                      value={transferReason}
                      onChange={(e) => {
                        setTransferReason(e.target.value);
                        if (transferError) setTransferError("");
                      }}
                    />
                  </div>

                  {transferError && (
                    <div className="transfer-error" role="alert">
                      <AlertCircle size={14} aria-hidden="true" />
                      <span>{transferError}</span>
                    </div>
                  )}
                </div>

                <div className="transfer-footer">
                  <button
                    type="button"
                    className="transfer-cancel"
                    disabled={busy}
                    onClick={closeTransfer}
                  >
                    Hủy
                  </button>
                  <button
                    type="submit"
                    className="transfer-submit"
                    disabled={!canSubmitTransfer}
                  >
                    {busy ? (
                      <Loader2
                        size={14}
                        className="rp-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <ArrowLeftRight size={14} aria-hidden="true" />
                    )}
                    <span>
                      {busy ? "Đang chuyển giao…" : "Xác nhận chuyển giao"}
                    </span>
                  </button>
                </div>
              </form>
            </div>
          </dialog>,
          document.body,
        )}
      {workflowRow && (
        <WorkflowDialog
          taskKey={workflowRow.id}
          request={request}
          onClose={closeWorkflow}
          onSuccess={async (_action, label) => {
            const targetId = workflowRow.id;
            await run(async () => {
              notify(`Đã thực hiện "${label}" cho mẫu ${targetId}.`);
              S({});
            });
            closeWorkflow();
          }}
        />
      )}
    </div>
  );
}
