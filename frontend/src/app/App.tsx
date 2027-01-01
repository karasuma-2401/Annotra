import {
  identity,
  request,
  logout,
  getActiveProject,
  setActiveProject,
} from "../shared/session";

import { useState, useRef, useEffect } from "react";

import { type Job } from "../features/editor/types";

import { clearImageCache } from "../features/editor/imageCache";

import { ProjectSwitcher } from "../features/projects/ProjectHub";

import { type ProjectSummary } from "../features/projects/types";

import { readPanelPrefs, writePanelPrefs } from "../features/workspace/panels";

import { api } from "../features/editor/api";

import { Brand } from "../shared/Brand";

import { PersonalDashboard } from "../features/workspace/PersonalDashboard";

import { Progress } from "@radix-ui/themes";

import { NotificationCenter } from "../features/workspace/NotificationCenter";

import { ThemeToggle } from "../shared/theme";

import { LocaleToggle, useLocale } from "../shared/i18n";

import { Tool } from "../shared/Tool";

import {
  Download,
  LogOut,
  AlertCircle,
  Search,
  Loader2,
  X,
} from "lucide-react";

import { download } from "../shared/download";

import { AccountTools } from "../features/account/AccountTools";

import { Editor } from "../features/editor/Editor";
import { ResizeHandle, useLayoutSizes } from "../shared/ResizeHandle";
import { CustomSelect } from "../shared/CustomSelect";

export function App() {
  const { t, lang } = useLocale();
  const {
    sizes: layoutSizes,
    setPanel: setLayoutPanel,
    resetPanel: resetLayoutPanel,
  } = useLayoutSizes();
  const actor = identity.name;
  const [tasks, list] = useState<Job[]>([]);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [current, open] = useState("");
  const [project, change] = useState("");
  const [error, fail] = useState("");
  const [loading, setLoading] = useState(true);
  const [panels, setPanels] = useState(() => {
    const saved = readPanelPrefs(actor);
    if (typeof window !== "undefined" && window.innerWidth <= 900) {
      return { left: false, right: false };
    }
    return saved;
  });
  const { left, right } = panels;

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(max-width: 900px)");
    const syncNarrow = (narrow: boolean) => {
      if (narrow) {
        setPanels({ left: false, right: false });
      } else {
        setPanels(readPanelPrefs(actor));
      }
    };
    const onChange = (e: MediaQueryListEvent) => syncNarrow(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [actor]);
  const [dashOpen, setDashOpen] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [query, search] = useState("");
  const [filter, F] = useState("all");
  const [nativeFullscreen, setNativeFullscreen] = useState(
    () => typeof document !== "undefined" && !!document.fullscreenElement,
  );
  const [fallbackFullscreen, setFallbackFullscreen] = useState(false);
  const isFullscreen = nativeFullscreen || fallbackFullscreen;
  const flush = useRef<() => Promise<boolean>>(async () => true);

  const completed = tasks.filter((t) => t.state === "done").length;
  const returnedActive = tasks.filter(
    (t) => t.returned && t.state !== "done",
  ).length;
  const draftClean = tasks.filter(
    (t) => t.state === "draft" && !t.returned,
  ).length;
  const completedPct = tasks.length
    ? Math.round((completed / tasks.length) * 100)
    : 0;

  useEffect(() => {
    const onFullscreenChange = () => {
      const active = !!document.fullscreenElement;
      setNativeFullscreen(active);
      if (!active) setFallbackFullscreen(false);
    };
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () =>
      document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, []);

  async function toggleFullscreen() {
    if (document.fullscreenElement) {
      try {
        await document.exitFullscreen();
      } catch {
        setNativeFullscreen(false);
      }
      setFallbackFullscreen(false);
      return;
    }
    if (fallbackFullscreen) {
      setFallbackFullscreen(false);
      return;
    }
    const rootEl = document.documentElement;
    if (document.fullscreenEnabled && rootEl.requestFullscreen) {
      try {
        await rootEl.requestFullscreen();
        return;
      } catch {
        // Fall back to workspace fullscreen if Fullscreen API is unavailable
      }
    }
    setFallbackFullscreen(true);
  }

  async function refresh() {
    const r = await api("");
    list(r.tasks);
    change(r.project);
    fail("");
    return r.tasks as Job[];
  }

  async function loadProjects() {
    try {
      const listRes: ProjectSummary[] = await request("projects", undefined, {
        project: "",
      });
      setProjects(listRes);
      const saved = getActiveProject();
      if (saved && !listRes.some((p) => p.id === saved)) {
        setActiveProject("");
      }
    } catch {
      // Fall back to default project if unavailable
    }
  }

  async function switchProject(nextId: string) {
    if (nextId === project) return;
    if (!(await flush.current())) return;
    setActiveProject(nextId);
    clearImageCache();
    open("");
    setLoading(true);
    try {
      const t = await refresh();
      open(t.find((j) => j.state !== "done")?.id || t[0]?.id || "");
    } catch (e) {
      fail((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadProjects();
    refresh()
      .then((t) =>
        open(t.find((j) => j.state !== "done")?.id || t[0]?.id || ""),
      )
      .catch((e) => fail((e as Error).message))
      .finally(() => setLoading(false));
  }, []);

  function togglePanel(side: "left" | "right") {
    setPanels((prev) => {
      const next = { ...prev, [side]: !prev[side] };
      writePanelPrefs(actor, next);
      return next;
    });
  }

  async function go(id: string): Promise<boolean> {
    if (!id) return false;
    if (id === current) return true;
    if (!(await flush.current())) return false;
    open(id);
    return true;
  }

  async function openFromInbox(key: string): Promise<string | void> {
    if (!key) return;
    const prevTask = tasks.find((t) => t.id === current);
    let latestTasks: Job[];
    try {
      latestTasks = await refresh();
    } catch (e) {
      return (e as Error).message || "Không thể làm mới danh sách phân công.";
    }
    const target = latestTasks.find((t) => t.id === key);
    if (!target) {
      return `Mẫu ${key} không còn trong danh sách phân công hiện tại.`;
    }
    if (key === current) {
      const reopened =
        (prevTask?.state === "done" && target.state !== "done") ||
        (!!target.returned && !prevTask?.returned);
      if (reopened && (await flush.current())) {
        setReloadNonce((n) => n + 1);
      }
      return;
    }
    const ok = await go(key);
    if (!ok) {
      return "Chưa thể chuyển mẫu do mẫu hiện tại đang bận, có thay đổi chưa lưu hoặc xung đột phiên bản.";
    }
  }

  const idx = tasks.findIndex((t) => t.id === current);
  const filteredTasks = tasks.filter(
    (t) =>
      t.id.toLowerCase().includes(query.toLowerCase()) &&
      (filter === "all" || t.state === filter),
  );

  return (
    <div
      className={"app" + (isFullscreen ? " is-fullscreen" : "")}
      data-fullscreen={isFullscreen ? "true" : undefined}
    >
      <header className="app-header">
        <Brand />
        <span className="rp-divider" aria-hidden="true" />
        {projects.length > 1 && (
          <ProjectSwitcher
            projects={projects}
            activeId={project}
            onChange={(id) => void switchProject(id)}
            compact
          />
        )}
        <PersonalDashboard
          tasks={tasks}
          current={current}
          project={project}
          actor={actor}
          onRefresh={refresh}
          onSelectTask={(id) => go(id)}
          onOpenChange={setDashOpen}
        />

        <div
          className="push header-progress"
          title={`${completed}/${tasks.length} (${completedPct}%)${
            returnedActive ? ` · ${returnedActive} ${t("returnedPill")}` : ""
          }${draftClean ? ` · ${draftClean} ${t("filterDraft")}` : ""}`}
        >
          <div className="progress-track">
            <Progress
              value={tasks.length ? (completed / tasks.length) * 100 : 0}
            />
          </div>
          <span className="progress-count">
            {completed}/{tasks.length}
          </span>
        </div>

        <span className="rp-divider" aria-hidden="true" />

        <NotificationCenter
          request={request}
          account={actor}
          projectHint={project}
          variant="editor"
          onSelectTask={openFromInbox}
        />

        <LocaleToggle />
        <ThemeToggle />

        <Tool
          label={t("exportSubmitted")}
          icon={<Download />}
          click={() => {
            api("/export")
              .then((r) => download(r, "annotra-" + actor + "-" + Date.now()))
              .catch((e) => fail((e as Error).message));
          }}
        />
        <AccountTools
          request={request}
          task={current}
          flush={async () => await flush.current()}
        />
        <strong className="header-actor" title={actor}>
          {actor}
        </strong>
        <button
          type="button"
          className="ghost-btn header-logout"
          aria-label={t("logout")}
          title={t("logout")}
          onClick={async () => {
            if (await flush.current()) await logout();
          }}
        >
          <LogOut />
          <span>{t("logout")}</span>
        </button>
      </header>

      {error && (
        <div className="app-banner" role="alert">
          <AlertCircle />
          <span>{error}</span>
        </div>
      )}

      <main className="app-main">
        {left && (
          <>
            <aside
              className="queue"
              style={
                {
                  "--queue-w": `${layoutSizes.queue}px`,
                } as React.CSSProperties
              }
            >
              <div className="panel-head">
                <h3>{t("queue")}</h3>
                <span className="panel-count push">{tasks.length}</span>
              </div>
              {tasks.length > 0 && (
                <div className="queue-progress" aria-hidden="true">
                  {completed > 0 && (
                    <span
                      className="queue-progress-seg is-done"
                      style={{ width: `${(completed / tasks.length) * 100}%` }}
                    />
                  )}
                  {returnedActive > 0 && (
                    <span
                      className="queue-progress-seg is-returned"
                      style={{
                        width: `${(returnedActive / tasks.length) * 100}%`,
                      }}
                    />
                  )}
                  {draftClean > 0 && (
                    <span
                      className="queue-progress-seg is-draft"
                      style={{ width: `${(draftClean / tasks.length) * 100}%` }}
                    />
                  )}
                </div>
              )}
              <div className="queue-controls">
                <div className="search-box">
                  <Search aria-hidden="true" />
                  <input
                    placeholder={t("searchPlaceholder")}
                    aria-label={t("searchAria")}
                    value={query}
                    onChange={(e) => search(e.target.value)}
                  />
                  {query && (
                    <button
                      type="button"
                      className="search-clear"
                      aria-label={t("clearSearch")}
                      onClick={() => search("")}
                    >
                      <X aria-hidden="true" />
                    </button>
                  )}
                </div>
                <CustomSelect
                  ariaLabel={t("filterAria")}
                  value={filter}
                  onChange={(v) => F(v)}
                  options={[
                    { value: "all", label: t("filterAll") },
                    { value: "todo", label: t("filterTodo") },
                    { value: "draft", label: t("filterDraft") },
                    { value: "done", label: t("filterDone") },
                  ]}
                />
              </div>
              <div className="queue-list">
                {filteredTasks.map((job) => (
                  <button
                    type="button"
                    key={job.id}
                    onClick={() => void go(job.id)}
                    aria-current={current === job.id ? "true" : undefined}
                    className={
                      "queue-item" +
                      (current === job.id ? " active" : "") +
                      (job.returned && job.state !== "done"
                        ? " is-returned"
                        : "")
                    }
                  >
                    <span
                      className={"state-dot " + job.state}
                      aria-hidden="true"
                    />
                    <span className="queue-id" title={job.id}>
                      {job.id}
                    </span>
                    {job.returned && (
                      <span
                        className="ws-returned-pill"
                        title={t("returnedTitle")}
                      >
                        {t("returnedPill")}
                      </span>
                    )}
                    <small className="queue-mode">
                      {job.review
                        ? t("modeStep2")
                        : job.mode === "independent"
                          ? t("modeIndependent")
                          : job.mode === "assisted"
                            ? t("modeAssisted")
                            : t("modeBlank")}
                    </small>
                  </button>
                ))}
                {!filteredTasks.length && (
                  <div className="queue-empty">{t("noMatchingSamples")}</div>
                )}
              </div>
              <small className="queue-foot">
                {identity.name} · {t("personalSession")}
              </small>
            </aside>
            <ResizeHandle
              ariaLabel={
                lang === "en"
                  ? "Resize sample queue"
                  : "Thay đổi độ rộng danh sách mẫu"
              }
              value={layoutSizes.queue}
              min={176}
              max={420}
              onChange={(v) => setLayoutPanel("queue", v)}
              onReset={() => resetLayoutPanel("queue")}
            />
          </>
        )}

        {current ? (
          <Editor
            key={current + ":" + reloadNonce}
            {...{ current, project, right, flush, idx, left }}
            sides={tasks[idx]?.sides}
            prefetch={[tasks[idx + 1], tasks[idx + 2]]
              .filter((item): item is Job => !!item)
              .map((item) => ({ id: item.id, sides: item.sides }))}
            modalOpen={dashOpen}
            fullscreen={isFullscreen}
            toggleFullscreen={() => void toggleFullscreen()}
            total={tasks.length}
            toggle={() => togglePanel("left")}
            inspector={() => togglePanel("right")}
            prev={() => void go(tasks[idx - 1]?.id || "")}
            next={() => void go(tasks[idx + 1]?.id || "")}
            filmstrip={tasks.map((item) => ({
              id: item.id,
              state: item.state,
            }))}
            onJump={(id) => void go(id)}
            onDraftSaved={() => {
              list((prev) =>
                prev.map((item) =>
                  item.id === current && item.state === "todo"
                    ? { ...item, state: "draft" }
                    : item,
                ),
              );
            }}
            done={async () => {
              const t = await refresh();
              open(
                [...t.slice(idx + 1), ...t.slice(0, idx)].find(
                  (j) => j.state !== "done",
                )?.id || current,
              );
            }}
            onWorkflowDone={async () => {
              const updated = await refresh();
              if (!updated.some((j) => j.id === current)) {
                open(
                  updated.find((j) => j.state !== "done")?.id ||
                    updated[0]?.id ||
                    "",
                );
                return false;
              }
              return true;
            }}
          />
        ) : loading ? (
          <div className="center-state" role="status">
            <Loader2 size={18} className="rp-spin" />
            <p>Đang tải danh sách mẫu…</p>
          </div>
        ) : !error ? (
          <div className="center-state">
            <p>Chưa có mẫu sẵn sàng.</p>
            <button
              type="button"
              className="nav-btn"
              onClick={() => location.reload()}
            >
              Làm mới
            </button>
          </div>
        ) : (
          <div className="center-state is-error">
            <AlertCircle size={20} />
            <p>{error}</p>
            <button
              type="button"
              className="nav-btn"
              onClick={() => location.reload()}
            >
              Thử lại
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
