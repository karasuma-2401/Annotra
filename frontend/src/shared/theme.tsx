import React, { createContext, useContext, useState, useEffect } from "react";

import { Theme } from "@radix-ui/themes";

import { Sun, Moon } from "lucide-react";

import { useLocale } from "./i18n";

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
  const { lang } = useLocale();
  const lightLabel = lang === "en" ? "Light theme" : "Giao diện sáng";
  const darkLabel = lang === "en" ? "Dark theme" : "Giao diện tối";
  return (
    <div
      className="theme-toggle"
      role="group"
      aria-label={lang === "en" ? "Theme" : "Chọn giao diện"}
    >
      <button
        type="button"
        className={"theme-toggle-btn" + (theme === "light" ? " active" : "")}
        aria-pressed={theme === "light"}
        aria-label={lightLabel}
        title={lightLabel}
        onClick={() => setTheme("light")}
      >
        <Sun aria-hidden="true" />
        <span>{lang === "en" ? "Light" : "Sáng"}</span>
      </button>
      <button
        type="button"
        className={"theme-toggle-btn" + (theme === "dark" ? " active" : "")}
        aria-pressed={theme === "dark"}
        aria-label={darkLabel}
        title={darkLabel}
        onClick={() => setTheme("dark")}
      >
        <Moon aria-hidden="true" />
        <span>{lang === "en" ? "Dark" : "Tối"}</span>
      </button>
    </div>
  );
}
