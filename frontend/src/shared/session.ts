export const identity = { name: "", role: "" };

const PROJECT_STORAGE_KEY = "annotra:project:v1";
let currentProjectId = "";

export function getActiveProject(): string {
  if (currentProjectId) return currentProjectId;
  if (typeof window !== "undefined") {
    try {
      currentProjectId = window.localStorage.getItem(PROJECT_STORAGE_KEY) || "";
    } catch {
      currentProjectId = "";
    }
  }
  return currentProjectId;
}

export function setActiveProject(projectId: string) {
  currentProjectId = projectId.trim();
  if (typeof window !== "undefined") {
    try {
      if (currentProjectId) {
        window.localStorage.setItem(PROJECT_STORAGE_KEY, currentProjectId);
      } else {
        window.localStorage.removeItem(PROJECT_STORAGE_KEY);
      }
    } catch {
      // Ignore storage access errors
    }
  }
}

const cleanups = new Set<() => void>();

export function registerLogoutCleanup(fn: () => void) {
  cleanups.add(fn);
}

export async function request(
  path: string,
  data?: unknown,
  options?: { method?: string; project?: string },
) {
  const proj =
    options?.project !== undefined ? options.project : getActiveProject();
  const method = options?.method || (data !== undefined ? "POST" : "GET");
  const res = await fetch("/api/" + path, {
    method,
    headers: {
      "X-Studio": "1",
      "Content-Type": "application/json",
      ...(identity.name ? { "X-Member": identity.name } : {}),
      ...(proj ? { "X-Project": proj } : {}),
    },
    body: data !== undefined ? JSON.stringify(data) : undefined,
    cache: "no-store",
  });
  if (!res.ok) {
    const result = await res.json().catch(() => null);
    throw Error(result?.detail || "Thao tác chưa thành công");
  }
  if (path === "release") return res.text();
  return res.json();
}

export async function uploadProjectFiles(projectId: string, files: File[]) {
  const form = new FormData();
  for (const file of files) {
    form.append("files", file, file.name);
  }
  const res = await fetch(
    "/api/projects/" + encodeURIComponent(projectId) + "/upload",
    {
      method: "POST",
      headers: {
        "X-Studio": "1",
        ...(identity.name ? { "X-Member": identity.name } : {}),
      },
      body: form,
      cache: "no-store",
    },
  );
  if (!res.ok) {
    const result = await res.json().catch(() => null);
    throw Error(result?.detail || "Tải lên dữ liệu chưa thành công");
  }
  return res.json();
}

export async function logout() {
  for (const fn of cleanups) {
    try {
      fn();
    } catch {
      // Ignore cleanup errors during logout
    }
  }
  setActiveProject("");
  await request("logout", {});
  new BroadcastChannel("rp-team").postMessage("logout");
  location.reload();
}
