export type RadiusVariant = "sharp" | "soft" | "round";
export type HeaderVariant = "light" | "dark" | "brand";
export type HeroVariant =
  | "split"
  | "centered"
  | "banner"
  | "editorial-fullbleed"
  | "bento-showcase"
  | "industrial-spec";
export type CardVariant = "bordered" | "elevated" | "flat";
export type SkeletonVariant =
  | "editorial"
  | "industrial-precision"
  | "brand-catalogue"
  | "conversion-landing";
export type SurfaceMoodVariant =
  | "clean-white"
  | "warm-editorial"
  | "industrial-grid"
  | "dark-tech";
export type DensityVariant = "airy" | "balanced" | "compact";
export type SectionRhythmVariant =
  | "uniform"
  | "alternating-tint"
  | "high-contrast-bands";
export type ButtonStyleVariant =
  | "solid"
  | "pill"
  | "outline-mono"
  | "underline-editorial";
export type MediaFrameVariant =
  | "edge-to-edge"
  | "framed-border"
  | "studio-cutout";
export type TypographyMoodVariant =
  | "modern-sans"
  | "editorial-serif"
  | "technical-mono"
  | "geometric-bold";

const HERO_VARIANTS: readonly HeroVariant[] = [
  "split",
  "centered",
  "banner",
  "editorial-fullbleed",
  "bento-showcase",
  "industrial-spec",
];
const SKELETON_VARIANTS: readonly SkeletonVariant[] = [
  "editorial",
  "industrial-precision",
  "brand-catalogue",
  "conversion-landing",
];
const SURFACE_MOOD_VARIANTS: readonly SurfaceMoodVariant[] = [
  "clean-white",
  "warm-editorial",
  "industrial-grid",
  "dark-tech",
];
const DENSITY_VARIANTS: readonly DensityVariant[] = [
  "airy",
  "balanced",
  "compact",
];
const SECTION_RHYTHM_VARIANTS: readonly SectionRhythmVariant[] = [
  "uniform",
  "alternating-tint",
  "high-contrast-bands",
];
const BUTTON_STYLE_VARIANTS: readonly ButtonStyleVariant[] = [
  "solid",
  "pill",
  "outline-mono",
  "underline-editorial",
];
const MEDIA_FRAME_VARIANTS: readonly MediaFrameVariant[] = [
  "edge-to-edge",
  "framed-border",
  "studio-cutout",
];
const TYPOGRAPHY_MOOD_VARIANTS: readonly TypographyMoodVariant[] = [
  "modern-sans",
  "editorial-serif",
  "technical-mono",
  "geometric-bold",
];

export interface StorefrontTheme {
  style: Record<string, string>;
  dataAttributes: {
    "data-radius": RadiusVariant;
    "data-header": HeaderVariant;
    "data-hero": HeroVariant;
    "data-cards": CardVariant;
    "data-skeleton"?: SkeletonVariant;
    "data-mood"?: SurfaceMoodVariant;
    "data-density"?: DensityVariant;
    "data-rhythm"?: SectionRhythmVariant;
    "data-button"?: ButtonStyleVariant;
    "data-media-frame"?: MediaFrameVariant;
    "data-typography"?: TypographyMoodVariant;
  };
}

const SANS_FONT_STACK =
  '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
const GEOMETRIC_SANS_STACK =
  '"Avenir Next", "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
const SERIF_FONT_STACK =
  'Georgia, "Times New Roman", "Noto Serif SC", "Source Han Serif SC", "Songti SC", SimSun, serif';
const MONO_FONT_STACK =
  'ui-monospace, SFMono-Regular, "SF Mono", "JetBrains Mono", Menlo, Consolas, monospace';
const SERIF_FONT_PATTERN =
  /serif|playfair|merriweather|lora|georgia|times|noto serif|source serif|宋|明/i;
const MONO_FONT_PATTERN = /mono|jetbrains|fira code|consolas|menlo|ibm plex mono/i;

/** 清洗参考站字体名：仅保留字母、数字、空格与连字符并限长 40，防止 CSS 注入。 */
export function sanitizeFontName(name: unknown): string {
  if (typeof name !== "string") return "";
  return name
    .replace(/[^\p{L}\p{N} -]/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 40)
    .trim();
}

/** 由参考站字体名与排版气质生成带同类本地回退的字体栈，避免远程字体阻塞渲染。 */
export function buildFontStack(
  name: unknown,
  mood?: TypographyMoodVariant
): string {
  const safe = sanitizeFontName(name);
  const isMono = mood === "technical-mono" || (Boolean(safe) && MONO_FONT_PATTERN.test(safe));
  const isSerif =
    mood === "editorial-serif" ||
    (Boolean(safe) && !/sans/i.test(safe) && SERIF_FONT_PATTERN.test(safe));
  const fallback = isMono
    ? MONO_FONT_STACK
    : isSerif
      ? SERIF_FONT_STACK
      : mood === "geometric-bold"
        ? GEOMETRIC_SANS_STACK
        : SANS_FONT_STACK;
  if (!safe) {
    if (isSerif) return SERIF_FONT_STACK;
    if (isMono) return MONO_FONT_STACK;
    return `Inter, ${fallback}`;
  }
  return `"${safe}", ${fallback}`;
}

function parseHexColor(color: unknown): [number, number, number] | null {
  if (typeof color !== "string") return null;
  const match = color.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i);
  if (!match) return null;
  const hex =
    match[1].length === 3
      ? match[1]
          .split("")
          .map((c) => c + c)
          .join("")
      : match[1].slice(0, 6);
  return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [
    number,
    number,
    number,
  ];
}

function toHexColor(rgb: [number, number, number]): string {
  return (
    "#" +
    rgb
      .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase()
  );
}

function relativeLuminance(rgb: [number, number, number]): number {
  const channel = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return (
    0.2126 * channel(rgb[0]) +
    0.7152 * channel(rgb[1]) +
    0.0722 * channel(rgb[2])
  );
}

function contrastRatio(a: [number, number, number], b: [number, number, number]): number {
  const l1 = relativeLuminance(a);
  const l2 = relativeLuminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

/** 仅接受十六进制主题色，并逐步压暗到与白色对比度不低于 4.5:1（WCAG AA）。 */
export function ensureContrastOnWhite(color: unknown, fallback: string): string {
  let rgb = parseHexColor(color);
  if (!rgb) return fallback;
  const white: [number, number, number] = [255, 255, 255];
  for (let i = 0; i < 32 && contrastRatio(rgb, white) < 4.5; i++) {
    rgb = rgb.map((v) => v * 0.92) as [number, number, number];
  }
  return toHexColor(rgb);
}

/** 生成适配深色画布的高对比强调色（与 #0B1120 对比度不低于 4.5:1）。 */
export function ensureContrastOnDark(color: unknown, fallback: string): string {
  let rgb = parseHexColor(color);
  if (!rgb) return fallback;
  const darkBg: [number, number, number] = [11, 17, 32];
  for (let i = 0; i < 28 && contrastRatio(rgb, darkBg) < 5.0; i++) {
    rgb = rgb.map((v) => v + (255 - v) * 0.14) as [number, number, number];
  }
  return toHexColor(rgb);
}

/** 校验十六进制颜色，非法值回退默认色，避免任意字符串进入内联样式。 */
export function safeHexColor(color: unknown, fallback: string): string {
  const rgb = parseHexColor(color);
  return rgb ? toHexColor(rgb) : fallback;
}

function pickVariant<T extends string>(
  value: unknown,
  allowed: readonly T[],
  fallback: T
): T {
  return (allowed as readonly unknown[]).includes(value) ? (value as T) : fallback;
}

function pickOptionalVariant<T extends string>(
  value: unknown,
  allowed: readonly T[]
): T | undefined {
  return (allowed as readonly unknown[]).includes(value) ? (value as T) : undefined;
}

function clampNumber(value: unknown, min: number, max: number): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.max(min, Math.min(max, value));
}

/** 将经过白名单校验的租户 CSS 覆写对象安全映射为内联 CSS Custom Properties。 */
function resolveThemeOverrideVars(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const obj = raw as Record<string, unknown>;
  const vars: Record<string, string> = {};
  const containerMax = clampNumber(obj.containerMaxPx, 960, 1440);
  if (containerMax !== null) vars["--sf-container-max"] = `${Math.round(containerMax)}px`;
  const sectionPy = clampNumber(obj.sectionPyPx, 32, 120);
  if (sectionPy !== null) vars["--sf-section-py"] = `${Math.round(sectionPy)}px`;
  const cardRadius = clampNumber(obj.cardRadiusPx, 0, 32);
  if (cardRadius !== null) vars["--sf-card-radius-override"] = `${Math.round(cardRadius)}px`;
  const headingScale = clampNumber(obj.headingScale, 0.85, 1.3);
  if (headingScale !== null) vars["--sf-heading-scale"] = String(Math.round(headingScale * 100) / 100);
  const tracking = clampNumber(obj.headingLetterSpacingEm, -0.06, 0.12);
  if (tracking !== null) vars["--sf-heading-tracking"] = `${Math.round(tracking * 1000) / 1000}em`;
  const borderWidth = clampNumber(obj.borderWidthPx, 0, 3);
  if (borderWidth !== null) vars["--sf-border-width-override"] = `${Math.round(borderWidth)}px`;
  return vars;
}

/** 将设计令牌转换为前台根节点的 CSS 变量与多维变体数据属性，兼容缺少新字段的旧 site.json。 */
export function resolveStorefrontTheme(
  tokens: Record<string, unknown> | undefined,
  blocks?: readonly { blockType: string; presentation?: { variant?: string } }[],
): StorefrontTheme {
  const t = tokens ?? {};
  const typographyMood = pickOptionalVariant(t.typographyMood, TYPOGRAPHY_MOOD_VARIANTS);
  const surfaceMood = pickOptionalVariant(t.surfaceMood, SURFACE_MOOD_VARIANTS);
  const density = pickOptionalVariant(t.density, DENSITY_VARIANTS);
  const sectionRhythm = pickOptionalVariant(t.sectionRhythm, SECTION_RHYTHM_VARIANTS);
  const buttonStyle = pickOptionalVariant(t.buttonStyle, BUTTON_STYLE_VARIANTS);
  const mediaFrame = pickOptionalVariant(t.mediaFrame, MEDIA_FRAME_VARIANTS);
  const skeleton = pickOptionalVariant(t.storefrontSkeleton, SKELETON_VARIANTS);
  const accent = ensureContrastOnWhite(t.accentColor, "#4F46E5");
  const overrideVars = resolveThemeOverrideVars(t.themeOverrides);

  const dataAttributes: StorefrontTheme["dataAttributes"] = {
    "data-radius": pickVariant(t.radius, ["sharp", "soft", "round"], "soft"),
    "data-header": pickVariant(t.headerStyle, ["light", "dark", "brand"], "light"),
    "data-hero": pickVariant(
      blocks?.find(block => block.blockType === "HeroMetricsBlock")?.presentation?.variant ?? t.heroVariant,
      HERO_VARIANTS, "split"
    ),
    "data-cards": pickVariant(t.cardStyle, ["bordered", "elevated", "flat"], "bordered"),
    ...(skeleton ? { "data-skeleton": skeleton } : {}),
    ...(surfaceMood ? { "data-mood": surfaceMood } : {}),
    ...(density ? { "data-density": density } : {}),
    ...(sectionRhythm ? { "data-rhythm": sectionRhythm } : {}),
    ...(buttonStyle ? { "data-button": buttonStyle } : {}),
    ...(mediaFrame ? { "data-media-frame": mediaFrame } : {}),
    ...(typographyMood ? { "data-typography": typographyMood } : {}),
  };

  return {
    style: {
      "--sf-primary": ensureContrastOnWhite(t.primaryColor, "#0F172A"),
      "--sf-accent": accent,
      "--sf-accent-light": ensureContrastOnDark(t.accentColor, "#93C5FD"),
      "--sf-surface": safeHexColor(t.surfaceColor, "#F8FAFC"),
      "--sf-text": ensureContrastOnWhite(t.textColor, "#0F172A"),
      "--sf-font-heading": buildFontStack(
        t.headingFont,
        typographyMood === "technical-mono" ? "geometric-bold" : typographyMood
      ),
      "--sf-font-body": buildFontStack(t.bodyFont),
      ...overrideVars,
    },
    dataAttributes,
  };
}
