import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { api } from "../lib/api";
import { setPreferredTimeFormat } from "../lib/format";
import type {
  AppearanceSettings,
  HideableTabId,
  NavTabId,
  StartTabId,
  TimeFormatMode,
} from "../types/api";
import { applyCustomColorsToRoot } from "./colorUtils";
import {
  DEFAULT_APPEARANCE,
  DEFAULT_DOCK_TABS,
  HIDEABLE_TAB_OPTIONS,
  START_TAB_OPTIONS,
} from "./types";

const APPEARANCE_STORAGE_KEY = "mimir_appearance";
const NAV_TAB_SET = new Set<NavTabId>([
  "home",
  "inbox",
  "agenda",
  "tasks",
  "ideas",
  "people",
  "diary",
  "settings",
  "personalize",
]);
const START_TAB_SET = new Set<StartTabId>(START_TAB_OPTIONS);
const HIDEABLE_TAB_SET = new Set<HideableTabId>(HIDEABLE_TAB_OPTIONS);

function sanitizeAppearance(raw: unknown): AppearanceSettings {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_APPEARANCE };
  const obj = raw as Record<string, unknown>;
  const mode =
    obj.mode === "dark" || obj.mode === "light" || obj.mode === "system"
      ? obj.mode
      : DEFAULT_APPEARANCE.mode;
  const palette =
    obj.palette === "obsidian" ||
    obj.palette === "nordic" ||
    obj.palette === "forest" ||
    obj.palette === "ember" ||
    obj.palette === "mono"
      ? obj.palette
      : DEFAULT_APPEARANCE.palette;
  const font_preset =
    obj.font_preset === "editorial" ||
    obj.font_preset === "modern" ||
    obj.font_preset === "geometric" ||
    obj.font_preset === "mono" ||
    obj.font_preset === "system"
      ? obj.font_preset
      : DEFAULT_APPEARANCE.font_preset;
  const font_size =
    obj.font_size === "sm" ||
    obj.font_size === "md" ||
    obj.font_size === "lg" ||
    obj.font_size === "xl"
      ? obj.font_size
      : DEFAULT_APPEARANCE.font_size;

  const legacyDock = obj.layout_preset === "dock";
  const desktop_topbar =
    typeof obj.desktop_topbar === "boolean" ? obj.desktop_topbar : legacyDock;
  const mobile_dock = typeof obj.mobile_dock === "boolean" ? obj.mobile_dock : legacyDock;

  const rawDockTabs = Array.isArray(obj.dock_tabs)
    ? Array.from(
        new Set(
          obj.dock_tabs.filter(
            (x): x is NavTabId => typeof x === "string" && NAV_TAB_SET.has(x as NavTabId)
          )
        )
      )
    : [];
  const dock_tabs =
    rawDockTabs.length >= 2 ? rawDockTabs.slice(0, 5) : [...DEFAULT_DOCK_TABS];

  const hidden_tabs = Array.isArray(obj.hidden_tabs)
    ? Array.from(
        new Set(
          obj.hidden_tabs.filter(
            (x): x is HideableTabId =>
              typeof x === "string" && HIDEABLE_TAB_SET.has(x as HideableTabId)
          )
        )
      )
    : [];

  const hiddenSet = new Set<string>(hidden_tabs);
  const start_tab =
    typeof obj.start_tab === "string" &&
    START_TAB_SET.has(obj.start_tab as StartTabId) &&
    !hiddenSet.has(obj.start_tab)
      ? (obj.start_tab as StartTabId)
      : DEFAULT_APPEARANCE.start_tab;

  const quick_rec =
    typeof obj.quick_rec === "boolean" ? obj.quick_rec : DEFAULT_APPEARANCE.quick_rec;
  const time_format: TimeFormatMode =
    obj.time_format === "auto" || obj.time_format === "24h" || obj.time_format === "12h"
      ? obj.time_format
      : DEFAULT_APPEARANCE.time_format;

  const hexRe = /^#[0-9a-fA-F]{6}$/;
  const custom_bg =
    typeof obj.custom_bg === "string" && hexRe.test(obj.custom_bg.trim())
      ? obj.custom_bg.trim().toLowerCase()
      : null;
  const custom_accent =
    typeof obj.custom_accent === "string" && hexRe.test(obj.custom_accent.trim())
      ? obj.custom_accent.trim().toLowerCase()
      : null;

  return {
    mode,
    palette,
    custom_bg,
    custom_accent,
    font_preset,
    font_size,
    desktop_topbar,
    mobile_dock,
    dock_tabs,
    start_tab,
    quick_rec,
    time_format,
    hidden_tabs,
  };
}

function readStoredAppearance(): AppearanceSettings {
  try {
    const raw = window.localStorage.getItem(APPEARANCE_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_APPEARANCE };
    return sanitizeAppearance(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_APPEARANCE };
  }
}

function writeStoredAppearance(next: AppearanceSettings): void {
  try {
    window.localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage restrictions
  }
}

function applyAppearanceToDom(app: AppearanceSettings): void {
  const root = document.documentElement;
  root.dataset.mode = app.mode;
  root.dataset.palette = app.palette;
  root.dataset.font = app.font_preset;
  root.dataset.fontSize = app.font_size;
  root.dataset.mobileDock = app.mobile_dock ? "true" : "false";
  delete root.dataset.layout;
  setPreferredTimeFormat(app.time_format);

  const metaScheme = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (metaScheme) {
    metaScheme.content = app.mode === "system" ? "light dark" : app.mode;
  }

  applyCustomColorsToRoot(root, app.custom_bg, app.custom_accent);

  const metaThemeColor = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (metaThemeColor) {
    const computedBg = getComputedStyle(root).getPropertyValue("--mimir-bg").trim();
    if (computedBg) {
      metaThemeColor.content = computedBg;
    }
  }
}

interface ThemeContextValue {
  appearance: AppearanceSettings;
  systemScheme: "dark" | "light";
  effectiveScheme: "dark" | "light";
  isSavingAppearance: boolean;
  updateAppearance: (patch: Partial<AppearanceSettings>) => void;
  hydrateAppearance: (remote: AppearanceSettings) => void;
  resetAppearance: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({
  isAuthenticated,
  children,
}: {
  isAuthenticated: boolean;
  children: ReactNode;
}) {
  const [appearance, setAppearance] = useState<AppearanceSettings>(() => readStoredAppearance());
  const [systemScheme, setSystemScheme] = useState<"dark" | "light">(() =>
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-color-scheme: dark)").matches
      ? "dark"
      : "light"
  );
  const [isSavingAppearance, setIsSavingAppearance] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => setSystemScheme(mq.matches ? "dark" : "light");
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    applyAppearanceToDom(appearance);
  }, [appearance, systemScheme]);

  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === APPEARANCE_STORAGE_KEY && e.newValue) {
        const parsed = sanitizeAppearance(JSON.parse(e.newValue));
        setAppearance(parsed);
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const persistToBackend = useCallback(
    (next: AppearanceSettings) => {
      if (!isAuthenticated) return;
      setIsSavingAppearance(true);
      void api
        .updateSettings({ appearance: next })
        .catch(() => undefined)
        .finally(() => setIsSavingAppearance(false));
    },
    [isAuthenticated]
  );

  const updateAppearance = useCallback(
    (patch: Partial<AppearanceSettings>) => {
      setAppearance((prev) => {
        const next = sanitizeAppearance({ ...prev, ...patch });
        writeStoredAppearance(next);
        persistToBackend(next);
        return next;
      });
    },
    [persistToBackend]
  );

  const hydrateAppearance = useCallback((remote: AppearanceSettings) => {
    const sanitized = sanitizeAppearance(remote);
    setAppearance((prev) => {
      if (JSON.stringify(prev) === JSON.stringify(sanitized)) return prev;
      writeStoredAppearance(sanitized);
      return sanitized;
    });
  }, []);

  const resetAppearance = useCallback(() => {
    const next = { ...DEFAULT_APPEARANCE };
    setAppearance(next);
    writeStoredAppearance(next);
    persistToBackend(next);
  }, [persistToBackend]);

  const effectiveScheme = appearance.mode === "system" ? systemScheme : appearance.mode;

  const value = useMemo<ThemeContextValue>(
    () => ({
      appearance,
      systemScheme,
      effectiveScheme,
      isSavingAppearance,
      updateAppearance,
      hydrateAppearance,
      resetAppearance,
    }),
    [
      appearance,
      systemScheme,
      effectiveScheme,
      isSavingAppearance,
      updateAppearance,
      hydrateAppearance,
      resetAppearance,
    ]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used within ThemeProvider");
  return ctx;
}
