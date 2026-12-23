export type PanelPrefs = {
  left: boolean;
  right: boolean;
};

/* =========================================================
   1. Guarded Per-Account Panel Visibility Persistence
   ========================================================= */
function defaultPanelPrefs(): PanelPrefs {
  return {
    left: typeof window !== "undefined" ? window.innerWidth >= 1480 : true,
    right: true,
  };
}

function panelStorageKey(account: string): string {
  return "annotra:panels:v1:" + encodeURIComponent(account || "default");
}

export function readPanelPrefs(account: string): PanelPrefs {
  const defaults = defaultPanelPrefs();
  if (typeof window === "undefined") return defaults;
  try {
    const raw = window.localStorage.getItem(panelStorageKey(account));
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return defaults;
    return {
      left: typeof parsed.left === "boolean" ? parsed.left : defaults.left,
      right: typeof parsed.right === "boolean" ? parsed.right : defaults.right,
    };
  } catch {
    return defaults;
  }
}

export function writePanelPrefs(account: string, prefs: PanelPrefs): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      panelStorageKey(account),
      JSON.stringify({ left: !!prefs.left, right: !!prefs.right }),
    );
  } catch {
    // Ignore storage quota or privacy-mode errors
  }
}
