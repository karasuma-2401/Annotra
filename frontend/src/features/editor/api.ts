import { getActiveProject, identity } from "../../shared/session";

export class ApiError extends Error {
  status: number;
  detail: string;
  constructor(status: number, message: string, detail = "") {
    super(message);
    this.status = status;
    this.detail = detail;
  }
}

export async function api(path: string, body?: unknown) {
  const proj = getActiveProject();
  const res = await fetch("/api" + path, {
    headers: {
      "X-Studio": "1",
      "X-Member": identity.name,
      "Content-Type": "application/json",
      ...(proj ? { "X-Project": proj } : {}),
    },
    cache: "no-store",
    method: body ? "PUT" : "GET",
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    if (res.status === 401)
      throw new ApiError(
        401,
        "Phiên hết hạn. Tải nháp trước khi đăng nhập lại.",
      );
    const payload = await res.json().catch(() => null);
    const detail =
      payload && typeof payload.detail === "string" ? payload.detail : "";
    throw new ApiError(
      res.status,
      res.status + " · " + (detail || "Kiểm tra dữ liệu"),
      detail,
    );
  }
  if (path.startsWith("/image/")) return URL.createObjectURL(await res.blob());
  if (path === "/export") return res.text();
  return res.json();
}
