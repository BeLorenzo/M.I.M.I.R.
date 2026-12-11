import type {
  AppearanceSettings,
  FontPresetId,
  FontSizeId,
  HideableTabId,
  NavTabId,
  PaletteId,
  StartTabId,
  TimeFormatMode,
} from "../types/api";

export const DEFAULT_DOCK_TABS: NavTabId[] = ["home", "inbox", "agenda", "tasks", "personalize"];

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  mode: "system",
  palette: "obsidian",
  custom_bg: null,
  custom_accent: null,
  font_preset: "editorial",
  font_size: "md",
  desktop_topbar: false,
  mobile_dock: false,
  dock_tabs: [...DEFAULT_DOCK_TABS],
  start_tab: "home",
  quick_rec: false,
  time_format: "auto",
  hidden_tabs: [],
};

export interface PalettePresetMeta {
  id: PaletteId;
  darkSwatches: [string, string, string];
  lightSwatches: [string, string, string];
}

export const PALETTE_PRESETS: PalettePresetMeta[] = [
  {
    id: "obsidian",
    darkSwatches: ["#09090b", "#111114", "#d4b483"],
    lightSwatches: ["#f7f5f0", "#ffffff", "#7a5b2b"],
  },
  {
    id: "nordic",
    darkSwatches: ["#0b1017", "#121923", "#7dd3fc"],
    lightSwatches: ["#f1f5f9", "#ffffff", "#0369a1"],
  },
  {
    id: "forest",
    darkSwatches: ["#080d0b", "#0f1714", "#6ee7b7"],
    lightSwatches: ["#f2f6f3", "#ffffff", "#047857"],
  },
  {
    id: "ember",
    darkSwatches: ["#0e0a0a", "#171111", "#f0806e"],
    lightSwatches: ["#faf5f4", "#ffffff", "#b91c1c"],
  },
  {
    id: "mono",
    darkSwatches: ["#090909", "#121212", "#f4f4f5"],
    lightSwatches: ["#f5f5f5", "#ffffff", "#18181b"],
  },
];

export const FONT_PRESETS: Array<{
  id: FontPresetId;
  previewDisplayFont: string;
  previewBodyFont: string;
}> = [
  {
    id: "editorial",
    previewDisplayFont: '"Instrument Serif", Georgia, serif',
    previewBodyFont: '"Plus Jakarta Sans", system-ui, sans-serif',
  },
  {
    id: "modern",
    previewDisplayFont: '"Inter", system-ui, sans-serif',
    previewBodyFont: '"Inter", system-ui, sans-serif',
  },
  {
    id: "geometric",
    previewDisplayFont: '"Space Grotesk", system-ui, sans-serif',
    previewBodyFont: '"Plus Jakarta Sans", system-ui, sans-serif',
  },
  {
    id: "mono",
    previewDisplayFont: '"JetBrains Mono", monospace',
    previewBodyFont: '"JetBrains Mono", monospace',
  },
  {
    id: "system",
    previewDisplayFont: 'system-ui, -apple-system, "Segoe UI", sans-serif',
    previewBodyFont: 'system-ui, -apple-system, "Segoe UI", sans-serif',
  },
];

export const FONT_SIZES: FontSizeId[] = ["sm", "md", "lg", "xl"];

export const START_TAB_OPTIONS: StartTabId[] = [
  "home",
  "inbox",
  "agenda",
  "tasks",
  "ideas",
  "people",
  "diary",
  "settings",
];

export const HIDEABLE_TAB_OPTIONS: HideableTabId[] = [
  "inbox",
  "agenda",
  "tasks",
  "ideas",
  "people",
  "diary",
  "settings",
];

export const DOCK_TAB_OPTIONS: NavTabId[] = [
  "home",
  "inbox",
  "agenda",
  "tasks",
  "ideas",
  "people",
  "diary",
  "settings",
  "personalize",
];

export const TIME_FORMAT_OPTIONS: TimeFormatMode[] = ["auto", "24h", "12h"];
