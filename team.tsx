import React, { useState, useEffect, createContext, useContext } from "react";
import { Theme, Button, Progress } from "@radix-ui/themes";
import {
  LogOut,
  Users,
  RefreshCw,
  ArrowRight,
  Send,
  UserPlus,
  Search,
  ChevronRight,
  AlertCircle,
  CheckCircle2,
  Loader2,
  Copy,
  Check,
  Lock,
  Sun,
  Moon,
} from "lucide-react";
import "./team.css";
import Insights from "./Insights";
import Pilot from "./Pilot";
import { AccountTools, Recovery } from "./AccountTools";

export type ThemeMode = "light" | "dark";

const THEME_STORAGE_KEY = "rp-theme";

function readStoredTheme(): ThemeMode {
  try {
    return window.localStorage.getItem(THEME_STORAGE_KEY) === "dark"
      ? "dark"
      : "light";
  } catch {
    return "light";
  }
}

function applyDocumentTheme(mode: ThemeMode) {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.theme = mode;
  document.documentElement.style.colorScheme = mode;
}

const ThemeContext = createContext<{
  theme: ThemeMode;
  setTheme: (mode: ThemeMode) => void;
}>({
  theme: "light",
  setTheme: () => {},
});

export function useThemeMode() {
  return useContext(ThemeContext);
}

export function StudioTheme({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>(() => {
    const initial = readStoredTheme();
    applyDocumentTheme(initial);
    return initial;
  });

  function setTheme(next: ThemeMode) {
    setThemeState(next);
    applyDocumentTheme(next);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Ignore storage access errors
    }
  }

  useEffect(() => {
    applyDocumentTheme(theme);
  }, [theme]);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === THEME_STORAGE_KEY) {
        const next: ThemeMode = e.newValue === "dark" ? "dark" : "light";
        setThemeState(next);
        applyDocumentTheme(next);
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  return (
    <ThemeContext.Provider value={{ theme, setTheme }}>
      <Theme
        appearance={theme}
        accentColor="orange"
        grayColor="gray"
        radius="small"
      >
        {children}
      </Theme>
    </ThemeContext.Provider>
  );
}

export function ThemeToggle() {
  const { theme, setTheme } = useThemeMode();
  return (
    <div className="theme-toggle" role="group" aria-label="Chọn giao diện">
      <button
        type="button"
        className={"theme-toggle-btn" + (theme === "light" ? " active" : "")}
        aria-pressed={theme === "light"}
        aria-label="Giao diện sáng"
        title="Giao diện sáng"
        onClick={() => setTheme("light")}
      >
        <Sun aria-hidden="true" />
        <span>Sáng</span>
      </button>
      <button
        type="button"
        className={"theme-toggle-btn" + (theme === "dark" ? " active" : "")}
        aria-pressed={theme === "dark"}
        aria-label="Giao diện tối"
        title="Giao diện tối"
        onClick={() => setTheme("dark")}
      >
        <Moon aria-hidden="true" />
        <span>Tối</span>
      </button>
    </div>
  );
}

export const identity = { name: "", role: "" };

type Member = { name: string; role: string; active: boolean; joined: boolean };
type Row = {
  id: string;
  mode: string;
  a: string;
  b: string;
  started: boolean;
  version: number;
  finished: string[];
};

const roles: Record<string, string> = {
  both: "Gán và duyệt",
  annotator: "Gán nhãn",
  reviewer: "Duyệt",
};

export async function request(path: string, data?: unknown) {
  const res = await fetch("/api/" + path, {
    method: data ? "POST" : "GET",
    headers: {
      "X-Studio": "1",
      "Content-Type": "application/json",
      ...(identity.name ? { "X-Member": identity.name } : {}),
    },
    body: data ? JSON.stringify(data) : undefined,
    cache: "no-store",
  });
  const result = await res.json();
  if (!res.ok) throw Error(result.detail || "Thao tác chưa thành công");
  return result;
}

export async function logout() {
  await request("logout", {});
  new BroadcastChannel("rp-team").postMessage("logout");
  location.reload();
}

export function Brand() {
  return (
    <div className="brand">
      <svg
        viewBox="0 0 32 28"
        width="26"
        height="23"
        fill="none"
        strokeWidth="2.4"
        aria-hidden="true"
      >
        <rect x="2" y="2" width="18" height="18" rx="1" stroke="currentColor" />
        <rect x="12" y="8" width="18" height="18" rx="1" stroke="#e46636" />
      </svg>
      <span>
        RescuePair <em>Studio</em>
      </span>
    </div>
  );
}

export function Gate({ children }: { children: React.ReactNode }) {
  const [stage, set] = useState("loading");
  const [err, E] = useState("");
  const [busy, B] = useState(false);

  useEffect(() => {
    const channel = new BroadcastChannel("rp-team");
    channel.onmessage = () => location.reload();
    request("session")
      .then((r) => {
        if (r.user) {
          Object.assign(identity, r.user);
          set(r.user.role === "admin" ? "admin" : "editor");
        } else {
          set(r.setup ? "setup" : "login");
        }
      })
      .catch((e) => E((e as Error).message));
    return () => channel.close();
  }, []);

  if (stage === "editor") return <>{children}</>;
  if (stage === "admin") return <Dashboard />;

  const setup = stage === "setup";
  const join = stage === "join";
  const loading = stage === "loading";

  return (
    <div className="entry">
      <div className="gateway">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            B(true);
            E("");
            const values = Object.fromEntries(new FormData(e.currentTarget));
            try {
              await request("login", values);
              new BroadcastChannel("rp-team").postMessage("change");
              location.reload();
            } catch (error) {
              E((error as Error).message);
              B(false);
            }
          }}
        >
          <div className="gateway-head">
            <div className="gateway-top">
              <Brand />
              <ThemeToggle />
            </div>
            <h2>
              {setup
                ? "Tạo quản trị viên"
                : join
                  ? "Kích hoạt tài khoản"
                  : "Đăng nhập"}
            </h2>
            <small>
              {setup
                ? "Đặt mật khẩu cho tài khoản quản trị trên máy này."
                : join
                  ? "Dùng mã mời do quản trị viên cung cấp."
                  : "Dùng tài khoản được cấp cho dự án."}
            </small>
          </div>

          {loading ? (
            !err && (
              <div className="entry-loading" role="status">
                <Loader2 size={16} className="rp-spin" />
                <span>Đang kiểm tra phiên đăng nhập…</span>
              </div>
            )
          ) : (
            <>
              <div className="entry-fields">
                <div className="entry-field">
                  <label htmlFor="rp-username">Tên tài khoản</label>
                  <input
                    id="rp-username"
                    name="name"
                    autoComplete="username"
                    readOnly={setup}
                    defaultValue={setup ? "admin" : ""}
                    pattern={"[A-Za-z0-9_.\\-]{2,32}"}
                    required
                  />
                </div>

                {join && (
                  <div className="entry-field">
                    <label htmlFor="rp-invite">Mã mời</label>
                    <input
                      id="rp-invite"
                      name="invite"
                      required
                      type="password"
                      autoComplete="off"
                    />
                  </div>
                )}

                <div className="entry-field">
                  <label htmlFor="rp-password">
                    {join || setup ? "Đặt mật khẩu" : "Mật khẩu"}
                  </label>
                  <input
                    id="rp-password"
                    type="password"
                    name="password"
                    autoComplete={
                      join || setup ? "new-password" : "current-password"
                    }
                    placeholder="Tối thiểu 12 ký tự"
                    minLength={12}
                    maxLength={128}
                    required
                  />
                </div>
              </div>

              <Button
                className="entry-submit"
                size="3"
                type="submit"
                disabled={busy}
              >
                {busy && <Loader2 size={15} className="rp-spin" />}
                {setup ? "Tạo tài khoản" : join ? "Kích hoạt" : "Đăng nhập"}
                {!busy && <ArrowRight size={15} />}
              </Button>

              {!setup && (
                <button
                  type="button"
                  className="entry-switch"
                  onClick={() => {
                    set(join ? "login" : "join");
                    E("");
                  }}
                >
                  {join ? "Quay lại đăng nhập" : "Tôi có mã mời"}
                </button>
              )}
            </>
          )}

          {err && (
            <div className="entry-alert" role="alert">
              <AlertCircle />
              <span>{err}</span>
            </div>
          )}

          {loading && err && (
            <button
              type="button"
              className="entry-switch"
              onClick={() => location.reload()}
            >
              Thử lại
            </button>
          )}
        </form>
      </div>
    </div>
  );
}

function Dashboard() {
  const { theme } = useThemeMode();
  const [rows, R] = useState<Row[]>([]);
  const [members, U] = useState<Member[]>([]);
  const [selected, S] = useState<Record<string, number>>({});
  const [a, A] = useState("");
  const [b, B] = useState("");
  const [invite, I] = useState("");
  const [copied, setCopied] = useState(false);
  const [error, E] = useState("");
  const [notice, N] = useState("");
  const [busy, W] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [filter, F] = useState("all");
  const [query, Q] = useState("");

  const refresh = async () => {
    const res = await request("team");
    R(res.rows);
    U(res.members);
  };

  async function run(action: () => Promise<void>) {
    W(true);
    E("");
    N("");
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
  }, []);

  const visible = rows.filter(
    (r) =>
      r.id.toLowerCase().includes(query.toLowerCase()) &&
      (filter === "all" ||
        (filter === "free"
          ? !r.a
          : filter === "independent"
            ? r.mode === filter
            : r.mode !== "independent")),
  );

  const chosen = rows.filter((r) => r.id in selected);
  const available = visible.filter((r) => !r.started);
  const eligible = (m: Member, role: string) =>
    m.active && m.joined && (m.role === "both" || m.role === role);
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
    second.some((m) => m.name === b);
  const finished = rows.filter((r) => r.finished.length === 2).length;
  const activeMembers = members.filter((m) => m.active && m.joined).length;

  function toggle(row: Row) {
    if (row.started || busy) return;
    const copy = { ...selected };
    if (row.id in copy) delete copy[row.id];
    else copy[row.id] = row.version;
    S(copy);
  }

  return (
    <div
      style={{
        height: "100dvh",
        overflow: "hidden",
        display: "flex",
        flexDirection: "column",
        background: "var(--bg-base, #f3f5f8)",
      }}
    >
      <div
        className="desk"
        style={{
          height: "auto",
          flexShrink: 0,
          overflow: "visible",
          position: "relative",
          zIndex: 20,
        }}
      >
        <header className="desk-header">
          <Brand />
          <span className="rp-divider" aria-hidden="true" />
          <small className="desk-context">Quản trị</small>

          <div className="desk-summary">
            <span>
              Hoạt động <strong>{activeMembers}/{members.length}</strong>
            </span>
            <span>
              Hoàn tất <strong>{finished}/{rows.length}</strong>
            </span>
          </div>

          <div className="desk-header-actions">
            <ThemeToggle />
            <AccountTools request={request} />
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
            <button type="button" className="desk-btn" onClick={() => void logout()}>
              <LogOut />
              <span>Đăng xuất</span>
            </button>
          </div>
        </header>

        {error && (
          <div className="desk-banner is-error" role="alert">
            <AlertCircle />
            <span>{error}</span>
          </div>
        )}
        {notice && (
          <div className="desk-banner is-notice" role="status">
            <CheckCircle2 />
            <span>{notice}</span>
          </div>
        )}
      </div>

      <div
        className={theme === "dark" ? "dark" : undefined}
        style={{
          flexShrink: 0,
          padding: "10px 20px 2px",
          maxHeight: "58vh",
          overflowY: "auto",
          display: "flex",
          alignItems: "center",
          gap: "8px",
          flexWrap: "wrap",
        }}
      >
        <Insights request={request} />
        <Pilot onReload={() => run(async () => { S({}); })} />
      </div>

      <div className="desk" style={{ flex: 1, minHeight: 0, height: "auto" }}>
        <div className="split">
        <section className="people">
          <div className="people-head">
            <h3>
              <Users size={15} /> Thành viên · {members.length}
            </h3>
            <span className="people-meta">{activeMembers} sẵn sàng</span>
          </div>

          <details className="invite-box">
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
                  const values = Object.fromEntries(new FormData(form));
                  void run(async () => {
                    const r = await request("members", values);
                    I(r.name + " / " + r.code);
                    setCopied(false);
                    form.reset();
                  });
                }}
              >
                <input
                  name="name"
                  placeholder="Tên tài khoản"
                  required
                  minLength={2}
                  maxLength={32}
                />
                <select aria-label="Vai trò" name="role">
                  {Object.entries(roles).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
                <Button disabled={busy} variant="soft" size="2" type="submit">
                  <UserPlus size={14} />
                  Tạo mã mời
                </Button>
              </form>

              {invite && (
                <div className="ticket">
                  <span>Mã dùng một lần · 24 giờ</span>
                  <code>{invite}</code>
                  <div className="ticket-actions">
                    <button
                      type="button"
                      className="ticket-btn"
                      onClick={() => {
                        void navigator.clipboard?.writeText(invite).then(() => {
                          setCopied(true);
                          setTimeout(() => setCopied(false), 1800);
                        });
                      }}
                    >
                      {copied ? <Check size={12} /> : <Copy size={12} />}
                      <span>{copied ? "Đã chép" : "Sao chép"}</span>
                    </button>
                    <button
                      type="button"
                      className="ticket-btn"
                      onClick={() => I("")}
                    >
                      Ẩn mã
                    </button>
                  </div>
                </div>
              )}
            </div>
          </details>

          <div className="people-list">
            {!loaded && !members.length ? (
              <div className="people-empty">Đang tải danh sách thành viên…</div>
            ) : !members.length ? (
              <div className="people-empty">
                Chưa có thành viên. Mở mục Mời thành viên để cấp mã kích hoạt.
              </div>
            ) : (
              members.map((m) => {
                const load = rows.filter((r) => [r.a, r.b].includes(m.name));
                const done = load.filter((r) =>
                  r.finished.includes(m.name),
                ).length;
                const statusClass = !m.active
                  ? "is-locked"
                  : !m.joined
                    ? "is-pending"
                    : "";
                return (
                  <div
                    key={m.name}
                    className={"person" + (!m.active ? " is-locked" : "")}
                  >
                    <div className="person-top">
                      <span
                        className={"person-dot " + statusClass}
                        aria-hidden="true"
                      />
                      <span className="person-name">{m.name}</span>
                      <span className="person-load">
                        {done}/{load.length}
                      </span>
                    </div>
                    <Progress
                      value={load.length ? (100 * done) / load.length : 0}
                    />
                    <div className="person-sub" style={{ flexWrap: "wrap" }}>
                      <span className={"person-role " + statusClass}>
                        {!m.joined ? "Chờ kích hoạt" : roles[m.role]}
                      </span>
                      {!m.active && (
                        <span className="person-locked-tag">Đã khóa</span>
                      )}
                      <button
                        type="button"
                        className="person-toggle"
                        disabled={busy}
                        onClick={() => {
                          if (
                            confirm(
                              (m.active ? "Khóa " : "Mở khóa ") + m.name + "?",
                            )
                          ) {
                            void run(async () => {
                              await request("members/" + m.name + "/toggle", {});
                            });
                          }
                        }}
                      >
                        {m.active ? "Khóa" : "Mở khóa"}
                      </button>
                      {m.active && m.joined && (
                        <Recovery name={m.name} request={request} />
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>

        <section className="work">
          <div className="work-toolbar">
            <div className="work-title">
              <h1>Phân công</h1>
              <small>
                {finished}/{rows.length} đủ hai lượt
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
                  value={query}
                  onChange={(e) => {
                    Q(e.target.value);
                    S({});
                  }}
                />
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
              </select>
            </div>
          </div>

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
                                available.map((r) => [r.id, r.version]),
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
                </tr>
              </thead>
              <tbody>
                {visible.map((r) => {
                  const isMarked = r.id in selected;
                  const statusClass =
                    r.finished.length === 2
                      ? "is-done"
                      : r.started
                        ? "is-active"
                        : r.a
                          ? "is-assigned"
                          : "";
                  const statusText =
                    r.finished.length === 2
                      ? "Đủ hai lượt"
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
                        (!r.started && !busy ? "is-selectable" : "")
                      }
                      onClick={(e) => {
                        if ((e.target as HTMLElement).tagName === "INPUT") return;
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
                      <td className="cell-id">{r.id}</td>
                      <td className="cell-mode">
                        {r.mode === "independent" ? "Độc lập" : "Hai bước"}
                      </td>
                      {[r.a, r.b].map((m, i) => (
                        <td
                          key={i}
                          className={"cell-assignee" + (!m ? " is-empty" : "")}
                        >
                          {m || "—"}
                          {m && r.finished.includes(m) && (
                            <span className="cell-check">✓</span>
                          )}
                        </td>
                      ))}
                      <td>
                        <span className={"row-status " + statusClass}>
                          <span
                            className="row-status-dot"
                            aria-hidden="true"
                          />
                          {statusText}
                        </span>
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
                <Button
                  size="2"
                  disabled={busy || !chosen.length || !valid}
                  onClick={() => {
                    if (
                      chosen.some((r) => r.a) &&
                      !confirm("Điều chuyển các mẫu đã giao nhưng chưa bắt đầu?")
                    ) {
                      return;
                    }
                    void run(async () => {
                      await request("assign", { keys: selected, a, b });
                      N(
                        "Đã giao " +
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
              </div>
            ) : (
              <small className="work-hint">
                <Lock aria-hidden="true" />
                Chọn mẫu để giao hoặc điều chuyển. Các mẫu đã bắt đầu được khóa.
              </small>
            )}
          </div>
        </section>
      </div>
      </div>
    </div>
  );
}
