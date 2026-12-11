const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

const CUSTOM_BG_VARS = [
  "--mimir-bg",
  "--mimir-surface",
  "--mimir-surface-2",
  "--mimir-well",
  "--mimir-border",
  "--mimir-border-subtle",
  "--mimir-text",
  "--mimir-muted",
  "--mimir-dock-bg",
];

const CUSTOM_ACCENT_VARS = [
  "--mimir-accent",
  "--mimir-accent-hover",
  "--mimir-accent-ink",
  "--mimir-accent-soft",
  "--mimir-scroll-thumb",
];

export function isValidHex(hex: string | null | undefined): hex is string {
  return typeof hex === "string" && HEX_COLOR_RE.test(hex.trim());
}

export function relativeLuminance(hex: string): number {
  const clean = hex.trim().slice(1);
  const r8 = parseInt(clean.slice(0, 2), 16) / 255;
  const g8 = parseInt(clean.slice(2, 4), 16) / 255;
  const b8 = parseInt(clean.slice(4, 6), 16) / 255;

  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  return 0.2126 * lin(r8) + 0.7152 * lin(g8) + 0.0722 * lin(b8);
}

export function pickContrastInk(hex: string): string {
  // WCAG threshold ~0.179 yields >= 4.5:1 contrast with black or white
  return relativeLuminance(hex) > 0.179 ? "#09090b" : "#ffffff";
}

export function applyCustomColorsToRoot(
  root: HTMLElement,
  customBg: string | null,
  customAccent: string | null
): void {
  if (isValidHex(customBg)) {
    const bg = customBg.trim().toLowerCase();
    const isLight = relativeLuminance(bg) > 0.22;

    if (isLight) {
      root.style.setProperty("--mimir-bg", bg);
      root.style.setProperty("--mimir-surface", `color-mix(in oklab, ${bg} 35%, #ffffff)`);
      root.style.setProperty("--mimir-surface-2", `color-mix(in oklab, ${bg} 86%, #000000)`);
      root.style.setProperty("--mimir-well", `color-mix(in oklab, ${bg} 90%, #000000)`);
      root.style.setProperty("--mimir-border", `color-mix(in oklab, ${bg} 78%, #000000)`);
      root.style.setProperty("--mimir-border-subtle", `color-mix(in oklab, ${bg} 88%, #000000)`);
      root.style.setProperty("--mimir-text", "#111111");
      root.style.setProperty("--mimir-muted", "#52525b");
      root.style.setProperty("--mimir-dock-bg", `color-mix(in oklab, ${bg} 78%, transparent)`);
    } else {
      root.style.setProperty("--mimir-bg", bg);
      root.style.setProperty("--mimir-surface", `color-mix(in oklab, ${bg} 92%, #ffffff)`);
      root.style.setProperty("--mimir-surface-2", `color-mix(in oklab, ${bg} 85%, #ffffff)`);
      root.style.setProperty("--mimir-well", `color-mix(in oklab, ${bg} 94%, #000000)`);
      root.style.setProperty("--mimir-border", `color-mix(in oklab, ${bg} 76%, #ffffff)`);
      root.style.setProperty("--mimir-border-subtle", `color-mix(in oklab, ${bg} 84%, #ffffff)`);
      root.style.setProperty("--mimir-text", "#f5f5f5");
      root.style.setProperty("--mimir-muted", "#a1a1aa");
      root.style.setProperty("--mimir-dock-bg", `color-mix(in oklab, ${bg} 86%, transparent)`);
    }
  } else {
    for (const v of CUSTOM_BG_VARS) {
      root.style.removeProperty(v);
    }
  }

  if (isValidHex(customAccent)) {
    const accent = customAccent.trim().toLowerCase();
    const isLightAccent = relativeLuminance(accent) > 0.25;
    root.style.setProperty("--mimir-accent", accent);
    root.style.setProperty(
      "--mimir-accent-hover",
      isLightAccent
        ? `color-mix(in oklab, ${accent} 85%, #ffffff)`
        : `color-mix(in oklab, ${accent} 85%, #000000)`
    );
    root.style.setProperty("--mimir-accent-ink", pickContrastInk(accent));
    root.style.setProperty("--mimir-accent-soft", `color-mix(in oklab, ${accent} 14%, transparent)`);
    root.style.setProperty("--mimir-scroll-thumb", `color-mix(in oklab, ${accent} 32%, transparent)`);
  } else {
    for (const v of CUSTOM_ACCENT_VARS) {
      root.style.removeProperty(v);
    }
  }
}
