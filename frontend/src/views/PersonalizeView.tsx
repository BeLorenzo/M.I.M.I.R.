import {
  Check,
  Clock,
  EyeOff,
  Globe,
  Mic,
  Monitor,
  Moon,
  Palette,
  RotateCcw,
  SlidersHorizontal,
  Sun,
  Type,
} from "lucide-react";
import { useI18n } from "../i18n/I18nContext";
import { LANGUAGE_OPTIONS } from "../i18n/types";
import { formatDateTime } from "../lib/format";
import { useTheme } from "../theme/ThemeContext";
import {
  DOCK_TAB_OPTIONS,
  FONT_PRESETS,
  FONT_SIZES,
  HIDEABLE_TAB_OPTIONS,
  PALETTE_PRESETS,
  START_TAB_OPTIONS,
  TIME_FORMAT_OPTIONS,
} from "../theme/types";
import type {
  ColorMode,
  FontPresetId,
  FontSizeId,
  HideableTabId,
  NavTabId,
  PaletteId,
  TimeFormatMode,
} from "../types/api";

export function PersonalizeView() {
  const { lang, locale, setLang, isSavingLanguage, t } = useI18n();
  const {
    appearance,
    systemScheme,
    effectiveScheme,
    isSavingAppearance,
    updateAppearance,
    resetAppearance,
  } = useTheme();

  const paletteMeta =
    PALETTE_PRESETS.find((p) => p.id === appearance.palette) ?? PALETTE_PRESETS[0];
  const activeSwatches =
    effectiveScheme === "dark" ? paletteMeta.darkSwatches : paletteMeta.lightSwatches;

  const paletteLabel = (id: PaletteId): string => {
    switch (id) {
      case "obsidian":
        return t("personalize_paletteObsidian");
      case "nordic":
        return t("personalize_paletteNordic");
      case "forest":
        return t("personalize_paletteForest");
      case "ember":
        return t("personalize_paletteEmber");
      case "mono":
        return t("personalize_paletteMono");
    }
  };

  const fontMeta = (id: FontPresetId): { title: string; desc: string } => {
    switch (id) {
      case "editorial":
        return { title: t("personalize_fontEditorial"), desc: t("personalize_fontEditorialDesc") };
      case "modern":
        return { title: t("personalize_fontModern"), desc: t("personalize_fontModernDesc") };
      case "geometric":
        return { title: t("personalize_fontGeometric"), desc: t("personalize_fontGeometricDesc") };
      case "mono":
        return { title: t("personalize_fontMono"), desc: t("personalize_fontMonoDesc") };
      case "system":
        return { title: t("personalize_fontSystem"), desc: t("personalize_fontSystemDesc") };
    }
  };

  const fontSizeLabel = (id: FontSizeId): string => {
    switch (id) {
      case "sm":
        return t("personalize_sizeSm");
      case "md":
        return t("personalize_sizeMd");
      case "lg":
        return t("personalize_sizeLg");
      case "xl":
        return t("personalize_sizeXl");
    }
  };

  const tabLabel = (id: NavTabId): string => {
    switch (id) {
      case "home":
        return t("nav_home");
      case "inbox":
        return t("nav_inbox");
      case "agenda":
        return t("nav_agenda");
      case "tasks":
        return t("nav_tasks");
      case "ideas":
        return t("nav_ideas");
      case "people":
        return t("nav_people");
      case "diary":
        return t("nav_diary");
      case "settings":
        return t("nav_settings");
      case "personalize":
        return t("nav_personalize");
    }
  };

  const timeFormatLabel = (tf: TimeFormatMode): string => {
    switch (tf) {
      case "auto":
        return t("personalize_timeFormatAuto");
      case "24h":
        return t("personalize_timeFormat24h");
      case "12h":
        return t("personalize_timeFormat12h");
    }
  };

  const hiddenSet = new Set<HideableTabId>(appearance.hidden_tabs);
  const availableStartTabs = START_TAB_OPTIONS.filter(
    (id) => id === "home" || !hiddenSet.has(id as HideableTabId)
  );
  const availableDockTabs = DOCK_TAB_OPTIONS.filter(
    (id) => id === "home" || id === "personalize" || !hiddenSet.has(id as HideableTabId)
  );

  const toggleDockTab = (id: NavTabId) => {
    const active = appearance.dock_tabs.includes(id);
    if (active) {
      if (appearance.dock_tabs.length <= 2) return;
      updateAppearance({
        dock_tabs: appearance.dock_tabs.filter((item) => item !== id),
      });
    } else {
      if (appearance.dock_tabs.length >= 5) return;
      updateAppearance({
        dock_tabs: [...appearance.dock_tabs, id],
      });
    }
  };

  const toggleHiddenTab = (id: HideableTabId) => {
    const currentlyHidden = hiddenSet.has(id);
    const nextHidden = currentlyHidden
      ? appearance.hidden_tabs.filter((item) => item !== id)
      : [...appearance.hidden_tabs, id];

    const patch: Partial<typeof appearance> = { hidden_tabs: nextHidden };
    if (!currentlyHidden) {
      if (appearance.start_tab === id) {
        patch.start_tab = "home";
      }
      if (appearance.dock_tabs.includes(id)) {
        const remaining = appearance.dock_tabs.filter((item) => item !== id);
        if (remaining.length >= 2) {
          patch.dock_tabs = remaining;
        }
      }
    }
    updateAppearance(patch);
  };

  const isSaving = isSavingLanguage || isSavingAppearance;
  const hasCustomColors = Boolean(appearance.custom_bg || appearance.custom_accent);

  return (
    <div className="space-y-6 pb-24 md:pb-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <Palette className="h-5 w-5 text-[var(--mimir-accent)]" />
            <h1 className="font-display text-2xl font-normal tracking-tight sm:text-3xl">
              {t("personalize_title")}
            </h1>
          </div>
          <p className="mt-1 text-sm text-[var(--mimir-muted)]">{t("personalize_subtitle")}</p>
        </div>

        <div className="flex items-center gap-2">
          <span className="font-tabular inline-flex min-h-9 items-center gap-1.5 rounded-full border border-[var(--mimir-border)] bg-[var(--mimir-surface)] px-3 text-xs text-[var(--mimir-muted)]">
            <span
              aria-hidden="true"
              className={`h-1.5 w-1.5 rounded-full ${
                isSaving ? "animate-pulse bg-[var(--mimir-warning)]" : "bg-[var(--mimir-success)]"
              }`}
            />
            <span>{isSaving ? t("personalize_saving") : t("personalize_saved")}</span>
          </span>

          <button
            type="button"
            onClick={() => {
              resetAppearance();
              setLang("en");
            }}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] px-3 text-xs font-semibold text-[var(--mimir-text)] transition hover:border-[var(--mimir-accent)]"
          >
            <RotateCcw className="h-3.5 w-3.5 text-[var(--mimir-muted)]" />
            <span>{t("personalize_resetAll")}</span>
          </button>
        </div>
      </div>

      {/* Live Preview Card */}
      <section className="rounded-2xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <img
              src="/icons/icon-v2.svg"
              alt=""
              className="h-11 w-11 shrink-0 rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-well)] p-1"
            />
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-tabular rounded-full bg-[var(--mimir-accent-soft)] px-2.5 py-0.5 text-xs font-semibold text-[var(--mimir-accent)]">
                  {t("personalize_previewBadge")}
                </span>
                <span className="font-tabular text-xs text-[var(--mimir-muted)]">
                  {formatDateTime(new Date().toISOString(), locale)}
                </span>
              </div>
              <h2 className="font-display text-xl leading-snug text-[var(--mimir-text)] sm:text-2xl">
                {t("personalize_previewHeading")}
              </h2>
              <p className="max-w-2xl text-sm leading-relaxed text-[var(--mimir-muted)]">
                {t("personalize_previewBody")}
              </p>
            </div>
          </div>

          <span className="inline-flex min-h-10 shrink-0 items-center rounded-xl bg-[var(--mimir-accent)] px-4 text-xs font-semibold text-[var(--mimir-accent-ink)]">
            {t("personalize_previewButton")}
          </span>
        </div>
      </section>

      {/* 1. Language */}
      <section className="rounded-2xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] p-5">
        <div className="mb-4 flex items-start gap-2.5">
          <Globe className="mt-0.5 h-5 w-5 shrink-0 text-[var(--mimir-accent)]" />
          <div>
            <h2 className="font-display text-xl font-normal sm:text-2xl">
              {t("personalize_langTitle")}
            </h2>
            <p className="mt-0.5 text-xs leading-relaxed text-[var(--mimir-muted)]">
              {t("personalize_langDesc")}
            </p>
          </div>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {LANGUAGE_OPTIONS.map((opt) => {
            const active = lang === opt.code;
            return (
              <button
                key={opt.code}
                type="button"
                onClick={() => setLang(opt.code)}
                aria-pressed={active}
                className={`flex min-h-14 items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition ${
                  active
                    ? "border-[var(--mimir-accent)] bg-[var(--mimir-accent-soft)]"
                    : "border-[var(--mimir-border)] bg-[var(--mimir-well)] hover:border-[var(--mimir-accent)]/50"
                }`}
              >
                <div>
                  <p className="text-sm font-semibold text-[var(--mimir-text)]">{opt.nativeName}</p>
                  <p className="text-xs text-[var(--mimir-muted)]">{opt.englishName}</p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-tabular rounded-md border border-[var(--mimir-border)] bg-[var(--mimir-surface)] px-2 py-0.5 text-[11px] font-semibold uppercase text-[var(--mimir-muted)]">
                    {opt.code}
                  </span>
                  {active ? <Check className="h-4 w-4 text-[var(--mimir-accent)]" /> : null}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* 2. Colors & Mode */}
      <section className="rounded-2xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] p-5">
        <div className="mb-4 flex items-start gap-2.5">
          <Palette className="mt-0.5 h-5 w-5 shrink-0 text-[var(--mimir-accent)]" />
          <div>
            <h2 className="font-display text-xl font-normal sm:text-2xl">
              {t("personalize_colorTitle")}
            </h2>
            <p className="mt-0.5 text-xs leading-relaxed text-[var(--mimir-muted)]">
              {t("personalize_colorDesc")}
            </p>
          </div>
        </div>

        <div className="space-y-5">
          {/* 3-State Mode Control */}
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-[var(--mimir-muted)]">
              {t("personalize_modeLabel")}
            </p>
            <div className="grid grid-cols-2 gap-2 sm:max-w-xl sm:grid-cols-3">
              {(
                [
                  {
                    id: "system",
                    label: t("personalize_modeSystem", {
                      scheme:
                        systemScheme === "dark"
                          ? t("personalize_modeDark")
                          : t("personalize_modeLight"),
                    }),
                    Icon: Monitor,
                  },
                  { id: "dark", label: t("personalize_modeDark"), Icon: Moon },
                  { id: "light", label: t("personalize_modeLight"), Icon: Sun },
                ] as Array<{ id: ColorMode; label: string; Icon: typeof Sun }>
              ).map(({ id, label, Icon }) => {
                const active = appearance.mode === id;
                return (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => updateAppearance({ mode: id })}
                    className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border px-3 text-xs font-semibold transition-colors ${
                      id === "system" ? "col-span-2 sm:col-span-1" : ""
                    } ${
                      active
                        ? "border-[var(--mimir-accent)] bg-[var(--mimir-accent)] text-[var(--mimir-accent-ink)]"
                        : "border-[var(--mimir-border)] bg-[var(--mimir-well)] text-[var(--mimir-text)] hover:border-[var(--mimir-accent)]/50"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 5 Curated Palettes */}
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-[var(--mimir-muted)]">
              {t("personalize_paletteLabel")}
            </p>
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
              {PALETTE_PRESETS.map((pal) => {
                const active = appearance.palette === pal.id && !appearance.custom_bg && !appearance.custom_accent;
                const swatches = effectiveScheme === "dark" ? pal.darkSwatches : pal.lightSwatches;
                return (
                  <button
                    key={pal.id}
                    type="button"
                    aria-pressed={appearance.palette === pal.id}
                    onClick={() =>
                      updateAppearance({
                        palette: pal.id,
                        custom_bg: null,
                        custom_accent: null,
                      })
                    }
                    className={`flex flex-col justify-between gap-2.5 rounded-xl border p-3 text-left transition ${
                      active
                        ? "border-[var(--mimir-accent)] bg-[var(--mimir-accent-soft)]"
                        : appearance.palette === pal.id
                          ? "border-[var(--mimir-accent)]/50 bg-[var(--mimir-well)]"
                          : "border-[var(--mimir-border)] bg-[var(--mimir-well)] hover:border-[var(--mimir-accent)]/50"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex -space-x-1.5">
                        {swatches.map((hex, i) => (
                          <span
                            key={i}
                            className="h-5 w-5 rounded-full border border-black/20"
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                      {appearance.palette === pal.id ? (
                        <Check className="h-4 w-4 text-[var(--mimir-accent)]" />
                      ) : null}
                    </div>
                    <span className="text-xs font-semibold text-[var(--mimir-text)]">
                      {paletteLabel(pal.id)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Custom Color Overrides */}
          <div className="rounded-xl border border-[var(--mimir-border-subtle)] bg-[var(--mimir-well)] p-3.5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-[var(--mimir-muted)]">
                {t("personalize_customColorsLabel")}
              </p>
              {hasCustomColors ? (
                <button
                  type="button"
                  onClick={() => updateAppearance({ custom_bg: null, custom_accent: null })}
                  className="text-xs font-semibold text-[var(--mimir-accent)] hover:underline"
                >
                  {t("personalize_resetCustomColors")}
                </button>
              ) : null}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] px-3.5 py-2">
                <div>
                  <span className="block text-xs font-semibold text-[var(--mimir-text)]">
                    {t("personalize_customBgLabel")}
                  </span>
                  <span className="font-tabular text-[11px] text-[var(--mimir-muted)]">
                    {appearance.custom_bg ?? activeSwatches[0]}
                  </span>
                </div>
                <input
                  type="color"
                  aria-label={t("personalize_customBgLabel")}
                  value={appearance.custom_bg ?? activeSwatches[0]}
                  onChange={(e) => updateAppearance({ custom_bg: e.target.value })}
                  className="h-8 w-11 cursor-pointer rounded border border-[var(--mimir-border)] bg-transparent p-0.5"
                />
              </label>

              <label className="flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] px-3.5 py-2">
                <div>
                  <span className="block text-xs font-semibold text-[var(--mimir-text)]">
                    {t("personalize_customAccentLabel")}
                  </span>
                  <span className="font-tabular text-[11px] text-[var(--mimir-muted)]">
                    {appearance.custom_accent ?? activeSwatches[2]}
                  </span>
                </div>
                <input
                  type="color"
                  aria-label={t("personalize_customAccentLabel")}
                  value={appearance.custom_accent ?? activeSwatches[2]}
                  onChange={(e) => updateAppearance({ custom_accent: e.target.value })}
                  className="h-8 w-11 cursor-pointer rounded border border-[var(--mimir-border)] bg-transparent p-0.5"
                />
              </label>
            </div>
          </div>
        </div>
      </section>

      {/* 3. Typography */}
      <section className="rounded-2xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] p-5">
        <div className="mb-4 flex items-start gap-2.5">
          <Type className="mt-0.5 h-5 w-5 shrink-0 text-[var(--mimir-accent)]" />
          <div>
            <h2 className="font-display text-xl font-normal sm:text-2xl">
              {t("personalize_typoTitle")}
            </h2>
            <p className="mt-0.5 text-xs leading-relaxed text-[var(--mimir-muted)]">
              {t("personalize_typoDesc")}
            </p>
          </div>
        </div>

        <div className="space-y-5">
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-[var(--mimir-muted)]">
              {t("personalize_fontFamilyLabel")}
            </p>
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
              {FONT_PRESETS.map((fp) => {
                const active = appearance.font_preset === fp.id;
                const info = fontMeta(fp.id);
                return (
                  <button
                    key={fp.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => updateAppearance({ font_preset: fp.id })}
                    className={`flex flex-col justify-between gap-2 rounded-xl border p-3.5 text-left transition ${
                      active
                        ? "border-[var(--mimir-accent)] bg-[var(--mimir-accent-soft)]"
                        : "border-[var(--mimir-border)] bg-[var(--mimir-well)] hover:border-[var(--mimir-accent)]/50"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="text-lg font-medium text-[var(--mimir-text)]"
                        style={{ fontFamily: fp.previewDisplayFont }}
                      >
                        Aa Bb
                      </span>
                      {active ? <Check className="h-4 w-4 text-[var(--mimir-accent)]" /> : null}
                    </div>
                    <div>
                      <p
                        className="text-xs font-semibold text-[var(--mimir-text)]"
                        style={{ fontFamily: fp.previewBodyFont }}
                      >
                        {info.title}
                      </p>
                      <p className="mt-0.5 text-[11px] leading-snug text-[var(--mimir-muted)]">
                        {info.desc}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-[var(--mimir-muted)]">
              {t("personalize_fontSizeLabel")}
            </p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:max-w-lg">
              {FONT_SIZES.map((sz) => {
                const active = appearance.font_size === sz;
                return (
                  <button
                    key={sz}
                    type="button"
                    aria-pressed={active}
                    onClick={() => updateAppearance({ font_size: sz })}
                    className={`min-h-11 rounded-xl border px-3 text-xs font-semibold transition ${
                      active
                        ? "border-[var(--mimir-accent)] bg-[var(--mimir-accent)] text-[var(--mimir-accent-ink)]"
                        : "border-[var(--mimir-border)] bg-[var(--mimir-well)] text-[var(--mimir-text)] hover:border-[var(--mimir-accent)]/50"
                    }`}
                  >
                    {fontSizeLabel(sz)}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* 4. Preferences & Navigation */}
      <section className="rounded-2xl border border-[var(--mimir-border)] bg-[var(--mimir-surface)] p-5">
        <div className="mb-4 flex items-start gap-2.5">
          <SlidersHorizontal className="mt-0.5 h-5 w-5 shrink-0 text-[var(--mimir-accent)]" />
          <div>
            <h2 className="font-display text-xl font-normal sm:text-2xl">
              {t("personalize_prefsTitle")}
            </h2>
            <p className="mt-0.5 text-xs leading-relaxed text-[var(--mimir-muted)]">
              {t("personalize_prefsDesc")}
            </p>
          </div>
        </div>

        <div className="space-y-5">
          {/* Toggle Switches: Desktop Topbar, Mobile Dock, Instant Header Mic */}
          <div className="grid gap-3 md:grid-cols-3">
            {[
              {
                key: "desktop_topbar" as const,
                checked: appearance.desktop_topbar,
                title: t("personalize_desktopTopbar"),
                desc: t("personalize_desktopTopbarDesc"),
                onToggle: () => updateAppearance({ desktop_topbar: !appearance.desktop_topbar }),
              },
              {
                key: "mobile_dock" as const,
                checked: appearance.mobile_dock,
                title: t("personalize_mobileDock"),
                desc: t("personalize_mobileDockDesc"),
                onToggle: () => updateAppearance({ mobile_dock: !appearance.mobile_dock }),
              },
              {
                key: "quick_rec" as const,
                checked: appearance.quick_rec,
                title: t("personalize_quickRec"),
                desc: t("personalize_quickRecDesc"),
                Icon: Mic,
                onToggle: () => updateAppearance({ quick_rec: !appearance.quick_rec }),
              },
            ].map(({ key, checked, title, desc, Icon, onToggle }) => (
              <button
                key={key}
                type="button"
                role="switch"
                aria-checked={checked}
                onClick={onToggle}
                className={`flex items-start justify-between gap-3 rounded-xl border p-3.5 text-left transition-colors ${
                  checked
                    ? "border-[var(--mimir-accent)] bg-[var(--mimir-accent-soft)]"
                    : "border-[var(--mimir-border)] bg-[var(--mimir-well)] hover:border-[var(--mimir-accent)]/50"
                }`}
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-1.5">
                    {Icon ? <Icon className="h-3.5 w-3.5 shrink-0 text-[var(--mimir-danger)]" /> : null}
                    <p className="text-xs font-semibold text-[var(--mimir-text)]">{title}</p>
                  </div>
                  <p className="text-[11px] leading-snug text-[var(--mimir-muted)]">{desc}</p>
                </div>
                <span
                  aria-hidden="true"
                  className={`mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors ${
                    checked ? "bg-[var(--mimir-accent)]" : "bg-[var(--mimir-border)]"
                  }`}
                >
                  <span
                    className={`h-4 w-4 rounded-full bg-[var(--mimir-bg)] shadow transition-transform ${
                      checked ? "translate-x-4" : "translate-x-0"
                    }`}
                  />
                </span>
              </button>
            ))}
          </div>

          {/* Customizable Mobile Dock Shortcuts (shown when mobile_dock is ON) */}
          {appearance.mobile_dock ? (
            <div className="rounded-xl border border-[var(--mimir-border)] bg-[var(--mimir-well)] p-3.5">
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-[var(--mimir-text)]">
                    {t("personalize_dockTabsLabel", { count: appearance.dock_tabs.length })}
                  </p>
                  <p className="mt-0.5 text-[11px] text-[var(--mimir-muted)]">
                    {t("personalize_dockTabsHint")}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {availableDockTabs.map((tabId) => {
                  const selected = appearance.dock_tabs.includes(tabId);
                  const disableAdd = !selected && appearance.dock_tabs.length >= 5;
                  const disableRemove = selected && appearance.dock_tabs.length <= 2;
                  return (
                    <button
                      key={tabId}
                      type="button"
                      aria-pressed={selected}
                      disabled={disableAdd || disableRemove}
                      onClick={() => toggleDockTab(tabId)}
                      className={`inline-flex min-h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors disabled:opacity-45 ${
                        selected
                          ? "border-[var(--mimir-accent)] bg-[var(--mimir-accent)] text-[var(--mimir-accent-ink)]"
                          : "border-[var(--mimir-border)] bg-[var(--mimir-surface)] text-[var(--mimir-text)] hover:border-[var(--mimir-accent)]/50"
                      }`}
                    >
                      {selected ? <Check className="h-3.5 w-3.5" /> : null}
                      <span>{tabLabel(tabId)}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {/* Default Start Screen & Time Format */}
          <div className="grid gap-4 lg:grid-cols-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-[var(--mimir-muted)]">
                {t("personalize_startTabLabel")}
              </p>
              <p className="mb-2.5 mt-0.5 text-[11px] text-[var(--mimir-muted)]">
                {t("personalize_startTabDesc")}
              </p>
              <div className="flex flex-wrap gap-2">
                {availableStartTabs.map((tabId) => {
                  const active = appearance.start_tab === tabId;
                  return (
                    <button
                      key={tabId}
                      type="button"
                      aria-pressed={active}
                      onClick={() => updateAppearance({ start_tab: tabId })}
                      className={`inline-flex min-h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors ${
                        active
                          ? "border-[var(--mimir-accent)] bg-[var(--mimir-accent)] text-[var(--mimir-accent-ink)]"
                          : "border-[var(--mimir-border)] bg-[var(--mimir-well)] text-[var(--mimir-text)] hover:border-[var(--mimir-accent)]/50"
                      }`}
                    >
                      <span>{tabLabel(tabId)}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 text-[var(--mimir-accent)]" />
                <p className="text-xs font-semibold uppercase tracking-wider text-[var(--mimir-muted)]">
                  {t("personalize_timeFormatLabel")}
                </p>
              </div>
              <p className="mb-2.5 mt-0.5 text-[11px] text-[var(--mimir-muted)]">
                {t("personalize_timeFormatDesc")}
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {TIME_FORMAT_OPTIONS.map((tf) => {
                  const active = appearance.time_format === tf;
                  return (
                    <button
                      key={tf}
                      type="button"
                      aria-pressed={active}
                      onClick={() => updateAppearance({ time_format: tf })}
                      className={`inline-flex min-h-10 items-center justify-center rounded-xl border px-3 text-xs font-semibold transition-colors ${
                        active
                          ? "border-[var(--mimir-accent)] bg-[var(--mimir-accent)] text-[var(--mimir-accent-ink)]"
                          : "border-[var(--mimir-border)] bg-[var(--mimir-well)] text-[var(--mimir-text)] hover:border-[var(--mimir-accent)]/50"
                      }`}
                    >
                      {timeFormatLabel(tf)}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Hide Unused Sections */}
          <div className="border-t border-[var(--mimir-border-subtle)] pt-4">
            <div className="flex items-center gap-1.5">
              <EyeOff className="h-3.5 w-3.5 text-[var(--mimir-muted)]" />
              <p className="text-xs font-semibold uppercase tracking-wider text-[var(--mimir-muted)]">
                {t("personalize_hiddenTabsLabel")}
              </p>
            </div>
            <p className="mb-2.5 mt-0.5 text-[11px] text-[var(--mimir-muted)]">
              {t("personalize_hiddenTabsDesc")}
            </p>
            <div className="flex flex-wrap gap-2">
              {HIDEABLE_TAB_OPTIONS.map((tabId) => {
                const isHidden = hiddenSet.has(tabId);
                return (
                  <button
                    key={tabId}
                    type="button"
                    aria-pressed={isHidden}
                    onClick={() => toggleHiddenTab(tabId)}
                    className={`inline-flex min-h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors ${
                      isHidden
                        ? "border-[var(--mimir-danger)] bg-[var(--mimir-danger-soft)] text-[var(--mimir-danger)] line-through"
                        : "border-[var(--mimir-border)] bg-[var(--mimir-well)] text-[var(--mimir-text)] hover:border-[var(--mimir-accent)]/50"
                    }`}
                  >
                    {isHidden ? <EyeOff className="h-3.5 w-3.5" /> : <Check className="h-3.5 w-3.5 text-[var(--mimir-accent)]" />}
                    <span>{tabLabel(tabId)}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
