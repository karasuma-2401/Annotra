import React, { useState, useEffect } from "react";

import { request, identity } from "../shared/session";

import { Dashboard } from "../features/admin/Dashboard";

import { Brand } from "../shared/Brand";

import { ThemeToggle } from "../shared/theme";

import { Loader2, ArrowRight, AlertCircle } from "lucide-react";

import { Button } from "@radix-ui/themes";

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
