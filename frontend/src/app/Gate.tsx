import React, { useState, useEffect, useRef } from "react";

import { request, identity } from "../shared/session";

import {
  parseInviteHash,
  parseManualInvite,
  type InvitePayload,
} from "../shared/inviteLink";

import { Dashboard } from "../features/admin/Dashboard";

import { Brand } from "../shared/Brand";

import { ThemeToggle } from "../shared/theme";

import {
  Loader2,
  ArrowRight,
  AlertCircle,
  Eye,
  EyeOff,
  Link2,
} from "lucide-react";

import { Button } from "@radix-ui/themes";

export function Gate({ children }: { children: React.ReactNode }) {
  const [stage, set] = useState("loading");
  const [err, E] = useState("");
  const [busy, B] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const [showCode, setShowCode] = useState(false);
  const [pwLen, setPwLen] = useState(0);
  const [joinName, setJoinName] = useState("");
  const [joinCode, setJoinCode] = useState("");
  const [fromLink, setFromLink] = useState(false);
  const passwordInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const channel = new BroadcastChannel("rp-team");
    channel.onmessage = () => location.reload();

    function consumeHash(): InvitePayload | null {
      const parsed = parseInviteHash(window.location.hash);
      if (parsed) {
        window.history.replaceState(
          null,
          "",
          window.location.pathname + window.location.search,
        );
      }
      return parsed;
    }

    const linkInvite = consumeHash();
    const onHashChange = () => {
      const next = consumeHash();
      if (!next) return;
      setJoinName(next.name);
      setJoinCode(next.code);
      setFromLink(true);
      E("");
      set((prev) =>
        prev === "admin" || prev === "editor" || prev === "setup"
          ? prev
          : "join",
      );
    };
    window.addEventListener("hashchange", onHashChange);

    request("session")
      .then((r) => {
        if (r.user) {
          Object.assign(identity, r.user);
          set(r.user.role === "admin" ? "admin" : "editor");
        } else if (r.setup) {
          set("setup");
        } else if (linkInvite) {
          setJoinName(linkInvite.name);
          setJoinCode(linkInvite.code);
          setFromLink(true);
          set("join");
        } else {
          set("login");
        }
      })
      .catch((e) => E((e as Error).message));
    return () => {
      window.removeEventListener("hashchange", onHashChange);
      channel.close();
    };
  }, []);

  useEffect(() => {
    if (stage === "join" && fromLink) {
      passwordInputRef.current?.focus();
    }
  }, [stage, fromLink]);

  if (stage === "editor") return <>{children}</>;
  if (stage === "admin") return <Dashboard />;

  const setup = stage === "setup";
  const join = stage === "join";
  const loading = stage === "loading";
  const modeLabel = setup
    ? "Thiết lập ban đầu"
    : join
      ? fromLink
        ? "Kích hoạt qua link mời"
        : "Kích hoạt bằng mã mời"
      : "Phiên làm việc";

  return (
    <div className="entry">
      <div className="gateway">
        <form
          aria-busy={busy}
          onSubmit={async (e) => {
            e.preventDefault();
            B(true);
            E("");
            const rawValues = Object.fromEntries(
              new FormData(e.currentTarget),
            ) as Record<string, string>;
            const values: Record<string, string> = {
              ...rawValues,
              name: (rawValues.name ?? "").trim(),
            };
            if (join) {
              const parsed = parseManualInvite(rawValues.invite ?? joinCode);
              values.invite = parsed.code;
              if (!values.name && parsed.name) {
                values.name = parsed.name;
              }
            }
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
            {!loading && <span className="entry-mode-tag">{modeLabel}</span>}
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
                  ? fromLink
                    ? "Đã điền sẵn thông tin mời. Bạn chỉ cần đặt mật khẩu để bắt đầu."
                    : "Nhập mã mời hoặc dán trực tiếp link mời do quản trị viên gửi."
                  : "Dùng tài khoản được cấp cho dự án."}
            </small>
          </div>

          {loading ? (
            !err && (
              <div className="entry-loading" role="status" aria-live="polite">
                <Loader2 size={16} className="rp-spin" aria-hidden="true" />
                <span>Đang kiểm tra phiên đăng nhập…</span>
              </div>
            )
          ) : (
            <>
              <div className="entry-fields">
                {join && fromLink && (
                  <div className="entry-invite-pill" role="status">
                    <Link2 size={14} aria-hidden="true" />
                    <span>
                      Link mời hợp lệ cho{" "}
                      <strong className="entry-mono">{joinName}</strong>
                    </span>
                    <button
                      type="button"
                      className="entry-inline-btn"
                      onClick={() => setFromLink(false)}
                    >
                      Sửa mã
                    </button>
                  </div>
                )}

                <div className="entry-field">
                  <label htmlFor="rp-username">Tên tài khoản</label>
                  {join ? (
                    <input
                      id="rp-username"
                      name="name"
                      autoComplete="username"
                      readOnly={fromLink}
                      value={joinName}
                      onChange={(e) => setJoinName(e.target.value)}
                      pattern={"[A-Za-z0-9_.\\-]{2,32}"}
                      required
                    />
                  ) : (
                    <input
                      id="rp-username"
                      name="name"
                      autoComplete="username"
                      readOnly={setup}
                      defaultValue={setup ? "admin" : ""}
                      pattern={"[A-Za-z0-9_.\\-]{2,32}"}
                      required
                    />
                  )}
                </div>

                {join && fromLink && (
                  <input type="hidden" name="invite" value={joinCode} />
                )}

                {join && !fromLink && (
                  <div className="entry-field">
                    <label htmlFor="rp-invite">Mã mời hoặc link mời</label>
                    <div className="entry-input-wrap">
                      <input
                        id="rp-invite"
                        name="invite"
                        required
                        type={showCode ? "text" : "password"}
                        autoComplete="off"
                        placeholder="Dán mã mời hoặc link mời"
                        value={joinCode}
                        onChange={(e) => {
                          const parsed = parseManualInvite(e.target.value);
                          setJoinCode(parsed.code);
                          if (parsed.name && !joinName.trim()) {
                            setJoinName(parsed.name);
                          }
                        }}
                      />
                      <button
                        type="button"
                        className="entry-eye-btn"
                        aria-label={showCode ? "Ẩn mã mời" : "Hiện mã mời"}
                        aria-pressed={showCode}
                        onClick={() => setShowCode((v) => !v)}
                      >
                        {showCode ? (
                          <EyeOff size={15} aria-hidden="true" />
                        ) : (
                          <Eye size={15} aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  </div>
                )}

                <div className="entry-field">
                  <div className="entry-label-row">
                    <label htmlFor="rp-password">
                      {join || setup ? "Đặt mật khẩu" : "Mật khẩu"}
                    </label>
                    {(join || setup) && (
                      <span
                        className={
                          "entry-pw-count" + (pwLen >= 12 ? " is-ok" : "")
                        }
                        aria-live="polite"
                      >
                        {pwLen >= 12
                          ? "Đủ độ dài"
                          : "Còn thiếu " + (12 - pwLen) + " ký tự"}
                      </span>
                    )}
                  </div>
                  <div className="entry-input-wrap">
                    <input
                      ref={passwordInputRef}
                      id="rp-password"
                      type={showPw ? "text" : "password"}
                      name="password"
                      autoComplete={
                        join || setup ? "new-password" : "current-password"
                      }
                      placeholder="Tối thiểu 12 ký tự"
                      minLength={12}
                      maxLength={128}
                      required
                      onChange={(e) => setPwLen(e.currentTarget.value.length)}
                    />
                    <button
                      type="button"
                      className="entry-eye-btn"
                      aria-label={showPw ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                      aria-pressed={showPw}
                      onClick={() => setShowPw((v) => !v)}
                    >
                      {showPw ? (
                        <EyeOff size={15} aria-hidden="true" />
                      ) : (
                        <Eye size={15} aria-hidden="true" />
                      )}
                    </button>
                  </div>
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
                <div className="entry-nav">
                  <button
                    type="button"
                    className="entry-switch"
                    onClick={() => {
                      set(join ? "login" : "join");
                      E("");
                      setShowPw(false);
                      setShowCode(false);
                      setFromLink(false);
                      setJoinName("");
                      setJoinCode("");
                      setPwLen(0);
                    }}
                  >
                    {join ? "Quay lại đăng nhập" : "Tôi có mã mời"}
                  </button>
                </div>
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
