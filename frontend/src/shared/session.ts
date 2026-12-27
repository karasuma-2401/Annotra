export const identity = { name: "", role: "" };

const cleanups = new Set<() => void>();

export function registerLogoutCleanup(fn: () => void) {
  cleanups.add(fn);
}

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
  if (!res.ok) {
    const result = await res.json().catch(() => null);
    throw Error(result?.detail || "Thao tác chưa thành công");
  }
  if (path === "release") return res.text();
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
  await request("logout", {});
  new BroadcastChannel("rp-team").postMessage("logout");
  location.reload();
}
