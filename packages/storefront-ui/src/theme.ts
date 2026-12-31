export type RadiusVariant = "sharp" | "soft" | "round";
export type HeaderVariant = "light" | "dark" | "brand";
export type HeaderLayoutVariant =
  | "utility-industrial"
  | "clean-floating"
  | "centered-editorial"
  | "split-enterprise";
export type FooterLayoutVariant =
  | "enterprise-4col"
  | "cta-banded"
  | "minimal-editorial"
  | "compact-3col";
export type HeroVariant =
  | "split"
  | "centered"
  | "banner"
  | "editorial-fullbleed"
  | "bento-showcase"
  | "industrial-spec"
  | "catalog-search"
  | "inline-rfq"
  | "tabbed-category"
  | "carousel-fullbleed"
  | "carousel-thumbs"
  | "oem-dual-track";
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

const HEADER_LAYOUT_VARIANTS: readonly HeaderLayoutVariant[] = [
  "utility-industrial",
  "clean-floating",
  "centered-editorial",
  "split-enterprise",
];
const FOOTER_LAYOUT_VARIANTS: readonly FooterLayoutVariant[] = [
  "enterprise-4col",
  "cta-banded",
  "minimal-editorial",
  "compact-3col",
];
/** 前台已真实落地的 12 种 Hero 首屏变体白名单，与 BLOCK_VARIANT_CATALOG.HeroMetricsBlock 严格一致。 */
export const HERO_VARIANTS: readonly HeroVariant[] = [
  "split",
  "centered",
  "banner",
  "editorial-fullbleed",
  "bento-showcase",
  "industrial-spec",
  "catalog-search",
  "inline-rfq",
  "tabbed-category",
  "carousel-fullbleed",
  "carousel-thumbs",
  "oem-dual-track",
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
    "data-header-layout"?: HeaderLayoutVariant;
    "data-footer-layout"?: FooterLayoutVariant;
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

type RgbTuple = [number, number, number];
type OklabTuple = [number, number, number];

const SANS_FONT_STACK =
  '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
const GEOMETRIC_SANS_STACK =
  '"Avenir Next", "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
const SERIF_FONT_STACK =
  'Georgia, "Times New Roman", "Noto Serif SC", "Source Han Serif SC", "Songti SC", SimSun, serif';
const MONO_FONT_STACK =
  'ui-monospace, SFMono-Regular, "SF Mono", "JetBrains Mono", Menlo, Consolas, monospace';
const SERIF_FONT_PATTERN =
  /serif|playfair|cormorant|merriweather|lora|georgia|times|fraunces|newsreader|noto serif|source serif|宋|明/i;
const MONO_FONT_PATTERN = /mono|jetbrains|fira code|consolas|menlo|ibm plex mono/i;

export interface TypographyPreset {
  id: string;
  headingFont: string;
  bodyFont: string;
  monoFont: "IBM Plex Mono" | "JetBrains Mono";
  typographyMood: TypographyMoodVariant;
}

const GOOGLE_FONT_SPECS: Record<string, string> = {
  "space grotesk": "Space+Grotesk:wght@500;600;700",
  sora: "Sora:wght@500;600;700;800",
  "cormorant garamond": "Cormorant+Garamond:ital,wght@0,500;0,600;0,700;1,500",
  "playfair display": "Playfair+Display:ital,wght@0,500;0,600;0,700;1,500",
  "plus jakarta sans": "Plus+Jakarta+Sans:wght@500;600;700;800",
  "dm sans": "DM+Sans:wght@400;500;600;700",
  "ibm plex sans": "IBM+Plex+Sans:wght@400;500;600;700",
  "ibm plex mono": "IBM+Plex+Mono:wght@400;500;600",
  "jetbrains mono": "JetBrains+Mono:wght@400;500;600",
  "source sans 3": "Source+Sans+3:wght@400;500;600;700",
  inter: "Inter:wght@400;500;600;700",
  merriweather: "Merriweather:wght@400;700",
  "instrument serif": "Instrument+Serif:ital@0;1",
  fraunces: "Fraunces:ital,wght@0,500;0,600;0,700;1,500",
  manrope: "Manrope:wght@400;500;600;700;800",
  outfit: "Outfit:wght@400;500;600;700",
  newsreader: "Newsreader:ital,wght@0,400;0,500;0,600;0,700;1,400;1,500",
  "noto serif sc": "Noto+Serif+SC:wght@500;600;700",
  "noto sans sc": "Noto+Sans+SC:wght@400;500;600;700",
};

/** 平台内置支持并通过 Google Fonts CSS2 加载的标准字体名清单，供设计语法编排器直接选用。 */
export const SUPPORTED_GOOGLE_FONTS: readonly string[] = [
  "Space Grotesk",
  "Sora",
  "Cormorant Garamond",
  "Playfair Display",
  "Plus Jakarta Sans",
  "DM Sans",
  "IBM Plex Sans",
  "IBM Plex Mono",
  "JetBrains Mono",
  "Source Sans 3",
  "Inter",
  "Merriweather",
  "Instrument Serif",
  "Fraunces",
  "Manrope",
  "Outfit",
  "Newsreader",
  "Noto Serif SC",
  "Noto Sans SC",
];

/** 12 组面向多行业独立站的可组合排版配对预设，覆盖工业精密、暗黑硬件、医疗洁净、轻奢社论与建筑材质。 */
export const TYPOGRAPHY_PRESETS: readonly TypographyPreset[] = [
  { id: "swiss-industrial", headingFont: "Space Grotesk", bodyFont: "Inter", monoFont: "IBM Plex Mono", typographyMood: "geometric-bold" },
  { id: "obsidian-precision", headingFont: "Sora", bodyFont: "Inter", monoFont: "JetBrains Mono", typographyMood: "geometric-bold" },
  { id: "kinfolk-editorial", headingFont: "Cormorant Garamond", bodyFont: "Source Sans 3", monoFont: "IBM Plex Mono", typographyMood: "editorial-serif" },
  { id: "clinical-clarity", headingFont: "Plus Jakarta Sans", bodyFont: "Inter", monoFont: "IBM Plex Mono", typographyMood: "modern-sans" },
  { id: "datasheet-mono", headingFont: "DM Sans", bodyFont: "IBM Plex Sans", monoFont: "IBM Plex Mono", typographyMood: "technical-mono" },
  { id: "heritage-serif", headingFont: "Playfair Display", bodyFont: "Inter", monoFont: "IBM Plex Mono", typographyMood: "editorial-serif" },
  { id: "atelier-instrument", headingFont: "Instrument Serif", bodyFont: "DM Sans", monoFont: "IBM Plex Mono", typographyMood: "editorial-serif" },
  { id: "craft-fraunces", headingFont: "Fraunces", bodyFont: "Source Sans 3", monoFont: "IBM Plex Mono", typographyMood: "editorial-serif" },
  { id: "architectural-manrope", headingFont: "Manrope", bodyFont: "IBM Plex Sans", monoFont: "IBM Plex Mono", typographyMood: "modern-sans" },
  { id: "engineered-outfit", headingFont: "Outfit", bodyFont: "Source Sans 3", monoFont: "JetBrains Mono", typographyMood: "geometric-bold" },
  { id: "journal-newsreader", headingFont: "Newsreader", bodyFont: "Plus Jakarta Sans", monoFont: "IBM Plex Mono", typographyMood: "editorial-serif" },
  { id: "monograph-merriweather", headingFont: "Merriweather", bodyFont: "IBM Plex Sans", monoFont: "IBM Plex Mono", typographyMood: "editorial-serif" },
];

/** 根据站点设计令牌与当前语种拼装 Google Fonts CSS2 样式表地址；当 offlineSafe 为 true 时返回 null 以避免独立站强制外链请求。 */
export function buildGoogleFontsHref(
  tokens: Record<string, unknown> | undefined,
  locale?: string,
  options?: { offlineSafe?: boolean }
): string | null {
  if (options?.offlineSafe) return null;
  const t = tokens ?? {};
  const families = new Set<string>();
  const addByName = (raw: unknown) => {
    const clean = sanitizeFontName(raw).toLowerCase();
    const spec = GOOGLE_FONT_SPECS[clean];
    if (spec) families.add(spec);
  };

  addByName(t.headingFont);
  addByName(t.bodyFont);
  addByName(t.monoFont);

  const mood = typeof t.surfaceMood === "string" ? t.surfaceMood : "";
  const typo = typeof t.typographyMood === "string" ? t.typographyMood : "";
  const headingClean = sanitizeFontName(t.headingFont);
  const isEditorialSerif =
    typo === "editorial-serif" ||
    (Boolean(headingClean) && !/sans/i.test(headingClean) && SERIF_FONT_PATTERN.test(headingClean));

  if (mood === "dark-tech") {
    families.add(GOOGLE_FONT_SPECS["jetbrains mono"]);
  } else if (mood === "industrial-grid" || typo === "technical-mono") {
    families.add(GOOGLE_FONT_SPECS["ibm plex mono"]);
  }

  if (locale === "zh") {
    families.add(
      isEditorialSerif
        ? GOOGLE_FONT_SPECS["noto serif sc"]
        : GOOGLE_FONT_SPECS["noto sans sc"]
    );
  } else if (isEditorialSerif) {
    families.add(GOOGLE_FONT_SPECS["noto serif sc"]);
  }

  if (families.size === 0) return null;
  const query = [...families].map((f) => `family=${f}`).join("&");
  return `https://fonts.googleapis.com/css2?${query}&display=swap`;
}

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

/** 提取品牌名中的前两个有效字母或汉字作为徽标缩写。 */
export function brandMonogram(brand: string): string {
  return (
    brand
      .replace(/[^a-zA-Z0-9\u4e00-\u9fa5]/g, "")
      .slice(0, 2)
      .toUpperCase() || "SF"
  );
}

/** 生成品牌主色底 + 品牌缩写的内联 SVG 站点图标，保证托管与独立站零 404 Favicon。 */
export function buildMonogramFavicon(brand: string, primaryColor: string): string {
  const letters = brandMonogram(brand).replace(/[<>&"']/g, "");
  const color = safeHexColor(primaryColor, "#0F172A");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="${color}"/><text x="32" y="42" font-family="Arial,sans-serif" font-size="28" font-weight="700" fill="#fff" text-anchor="middle">${letters}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function parseHexColor(color: unknown): RgbTuple | null {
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
  return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RgbTuple;
}

function toHexColor(rgb: RgbTuple): string {
  return (
    "#" +
    rgb
      .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase()
  );
}

function srgbToLinear(channel: number): number {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function linearToSrgb(linear: number): number {
  const clamped = Math.max(0, Math.min(1, linear));
  const c =
    clamped <= 0.0031308
      ? 12.92 * clamped
      : 1.055 * clamped ** (1 / 2.4) - 0.055;
  return Math.round(c * 255);
}

function rgbToOklab(rgb: RgbTuple): OklabTuple {
  const r = srgbToLinear(rgb[0]);
  const g = srgbToLinear(rgb[1]);
  const b = srgbToLinear(rgb[2]);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function oklabToRgb(lab: OklabTuple): RgbTuple {
  const [L, a, b] = lab;
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    linearToSrgb(+4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    linearToSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    linearToSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

/** 在 OKLab 感知均匀空间中安全混色并落回 sRGB 色域，避免中性色偏粉或暖色发灰。 */
export function mixOklabHex(hexA: string, hexB: string, weightB: number): string {
  const rgbA = parseHexColor(hexA);
  const rgbB = parseHexColor(hexB);
  if (!rgbA || !rgbB) return safeHexColor(hexA, "#0F172A");
  const w = Math.max(0, Math.min(1, weightB));
  const labA = rgbToOklab(rgbA);
  const labB = rgbToOklab(rgbB);
  return toHexColor(
    oklabToRgb([
      labA[0] * (1 - w) + labB[0] * w,
      labA[1] * (1 - w) + labB[1] * w,
      labA[2] * (1 - w) + labB[2] * w,
    ])
  );
}

function relativeLuminance(rgb: RgbTuple): number {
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

function contrastRatio(a: RgbTuple, b: RgbTuple): number {
  const l1 = relativeLuminance(a);
  const l2 = relativeLuminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

/** 仅接受十六进制主题色，并在 OKLab 空间逐步压暗到与指定浅底对比度不低于目标阈值（默认 4.5:1 WCAG AA）。 */
export function ensureContrastOnWhite(
  color: unknown,
  fallback: string,
  minRatio = 4.5
): string {
  const initial = parseHexColor(color);
  if (!initial) return fallback;
  const white: RgbTuple = [255, 255, 255];
  if (contrastRatio(initial, white) >= minRatio) return toHexColor(initial);
  const lab = rgbToOklab(initial);
  let best = initial;
  for (let i = 1; i <= 40; i++) {
    const nextL = Math.max(0.08, lab[0] * (1 - i * 0.024));
    const candidate = oklabToRgb([nextL, lab[1] * (1 - i * 0.008), lab[2] * (1 - i * 0.008)]);
    best = candidate;
    if (contrastRatio(candidate, white) >= minRatio) break;
  }
  return toHexColor(best);
}

/** 生成适配深色画布的高对比强调色，默认针对 #111827 卡片/表格底色达到 >= 7.2:1，保障链接与标签清晰可读。 */
export function ensureContrastOnDark(
  color: unknown,
  fallback: string,
  darkBg: RgbTuple = [17, 24, 39],
  minRatio = 7.2
): string {
  const initial = parseHexColor(color);
  if (!initial) return fallback;
  if (contrastRatio(initial, darkBg) >= minRatio) return toHexColor(initial);
  const lab = rgbToOklab(initial);
  let best = initial;
  for (let i = 1; i <= 40; i++) {
    const t = i / 40;
    const nextL = Math.min(0.95, lab[0] + (0.96 - lab[0]) * t);
    const nextA = lab[1] * (1 - t * 0.45);
    const nextB = lab[2] * (1 - t * 0.45);
    const candidate = oklabToRgb([nextL, nextA, nextB]);
    best = candidate;
    if (contrastRatio(candidate, darkBg) >= minRatio) break;
  }
  return toHexColor(best);
}

/** 校验十六进制颜色，非法值回退默认色，避免任意字符串进入内联样式。 */
export function safeHexColor(color: unknown, fallback: string): string {
  const rgb = parseHexColor(color);
  return rgb ? toHexColor(rgb) : fallback;
}

function rgbCssChannel(hex: string, fallback: string): string {
  const rgb = parseHexColor(hex) ?? parseHexColor(fallback) ?? [15, 23, 42];
  return `${rgb[0]}, ${rgb[1]}, ${rgb[2]}`;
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

/** 按表面气质推导语义化画布、卡片、表单控件与吸顶表头令牌，避免跨主题色板覆盖冲突。 */
function buildSemanticSurfaceVars(
  mood: SurfaceMoodVariant | undefined,
  rawSurface: unknown,
  rawText: unknown,
  primary: string,
  accent: string,
  accentLight: string
): Record<string, string> {
  const accentLightRgb = rgbCssChannel(accentLight, "#93C5FD");
  if (mood === "dark-tech") {
    return {
      "--sf-canvas": "#090E1A",
      "--sf-surface": "#111827",
      "--sf-card-bg": "#111827",
      "--sf-control-bg": "#0F172A",
      "--sf-table-sticky-bg": "#111827",
      "--sf-table-zebra-bg": "#141D2F",
      "--sf-border": "#1E293B",
      "--sf-border-strong": "#334155",
      "--sf-input-border": "#475569",
      "--sf-text": "#F1F5F9",
      "--sf-text-secondary": "#CBD5E1",
      "--sf-muted": "#94A3B8",
      "--sf-hover": "#1E293B",
      "--sf-primary-soft": "#1E293B",
      "--sf-accent-soft": `rgba(${accentLightRgb}, 0.14)`,
      "--sf-accent-border": `rgba(${accentLightRgb}, 0.34)`,
    };
  }
  if (mood === "warm-editorial") {
    return {
      "--sf-canvas": "#FBF9F5",
      "--sf-surface": "#F3EFE7",
      "--sf-card-bg": "#FFFDF9",
      "--sf-control-bg": "#FFFDF9",
      "--sf-table-sticky-bg": "#FFFDF9",
      "--sf-table-zebra-bg": "#F7F4EC",
      "--sf-border": "#E5DFD5",
      "--sf-border-strong": "#D4CAB9",
      "--sf-input-border": "#78716C",
      "--sf-text": ensureContrastOnWhite(rawText, "#1C1917"),
      "--sf-text-secondary": "#44403C",
      "--sf-muted": "#57534E",
      "--sf-hover": "#ECE6DA",
      "--sf-primary-soft": mixOklabHex(primary, "#FBF9F5", 0.92),
      "--sf-accent-soft": mixOklabHex(accent, "#FBF9F5", 0.91),
      "--sf-accent-border": mixOklabHex(accent, "#FBF9F5", 0.72),
    };
  }
  if (mood === "industrial-grid") {
    const surface = safeHexColor(rawSurface, "#EEF2F6");
    return {
      "--sf-canvas": "#F8FAFC",
      "--sf-surface": surface,
      "--sf-card-bg": "#FFFFFF",
      "--sf-control-bg": "#FFFFFF",
      "--sf-table-sticky-bg": "#FFFFFF",
      "--sf-table-zebra-bg": mixOklabHex(surface, "#FFFFFF", 0.45),
      "--sf-border": "#CBD5E1",
      "--sf-border-strong": "#94A3B8",
      "--sf-input-border": "#64748B",
      "--sf-text": ensureContrastOnWhite(rawText, "#0F172A"),
      "--sf-text-secondary": "#334155",
      "--sf-muted": "#475569",
      "--sf-hover": "#E2E8F0",
      "--sf-primary-soft": mixOklabHex(primary, "#FFFFFF", 0.93),
      "--sf-accent-soft": mixOklabHex(accent, "#FFFFFF", 0.92),
      "--sf-accent-border": mixOklabHex(accent, "#FFFFFF", 0.74),
    };
  }
  const surface = safeHexColor(rawSurface, "#F8FAFC");
  return {
    "--sf-canvas": "#FFFFFF",
    "--sf-surface": surface,
    "--sf-card-bg": "#FFFFFF",
    "--sf-control-bg": "#FFFFFF",
    "--sf-table-sticky-bg": "#FFFFFF",
    "--sf-table-zebra-bg": mixOklabHex(surface, "#FFFFFF", 0.35),
    "--sf-border": "#E2E8F0",
    "--sf-border-strong": "#CBD5E1",
    "--sf-input-border": "#64748B",
    "--sf-text": ensureContrastOnWhite(rawText, "#0F172A"),
    "--sf-text-secondary": "#334155",
    "--sf-muted": "#475569",
    "--sf-hover": "#F1F5F9",
    "--sf-primary-soft": mixOklabHex(primary, "#FFFFFF", 0.93),
    "--sf-accent-soft": mixOklabHex(accent, "#FFFFFF", 0.92),
    "--sf-accent-border": mixOklabHex(accent, "#FFFFFF", 0.74),
  };
}

/** 推导站点页头结构、页脚结构与首屏轮播开关，未显式配置时按主题气质自动匹配最优骨架。 */
export function resolveShellLayouts(tokens: Record<string, unknown> | undefined): {
  headerLayout: HeaderLayoutVariant;
  footerLayout: FooterLayoutVariant;
  heroCarousel?: boolean;
} {
  const t = tokens ?? {};
  const explicitHeader = pickOptionalVariant(t.headerLayout, HEADER_LAYOUT_VARIANTS);
  const explicitFooter = pickOptionalVariant(t.footerLayout, FOOTER_LAYOUT_VARIANTS);
  const surfaceMood = pickOptionalVariant(t.surfaceMood, SURFACE_MOOD_VARIANTS);
  const layoutMode = typeof t.storefrontLayout === "string" ? t.storefrontLayout : undefined;

  let headerLayout: HeaderLayoutVariant;
  if (explicitHeader) {
    headerLayout = explicitHeader;
  } else if (layoutMode === "editorial" || surfaceMood === "warm-editorial") {
    headerLayout = "centered-editorial";
  } else if (surfaceMood === "dark-tech") {
    headerLayout = "split-enterprise";
  } else if (surfaceMood === "industrial-grid") {
    headerLayout = "utility-industrial";
  } else if (t.headerUtilityBar === false) {
    headerLayout = "clean-floating";
  } else {
    headerLayout = "utility-industrial";
  }

  let footerLayout: FooterLayoutVariant;
  if (explicitFooter) {
    footerLayout = explicitFooter;
  } else if (layoutMode === "editorial" || surfaceMood === "warm-editorial") {
    footerLayout = "minimal-editorial";
  } else if (surfaceMood === "dark-tech") {
    footerLayout = "cta-banded";
  } else if (surfaceMood === "industrial-grid") {
    footerLayout = "enterprise-4col";
  } else {
    footerLayout = "compact-3col";
  }

  return {
    headerLayout,
    footerLayout,
    ...(typeof t.heroCarousel === "boolean" ? { heroCarousel: t.heroCarousel } : {}),
  };
}

/** 将设计令牌转换为前台根节点的语义 CSS 变量与多维变体数据属性，兼容缺少新字段的旧 site.json。 */
export function resolveStorefrontTheme(
  tokens: Record<string, unknown> | undefined,
  // 独立工程直接导入 JSON，部分区块只有色调、列数或媒体比例。
  blocks?: readonly { blockType: string; presentation?: { variant?: string; tone?: string; columns?: string; mediaRatio?: string } }[],
): StorefrontTheme {
  const t = tokens ?? {};
  const headerLayout = pickOptionalVariant(t.headerLayout, HEADER_LAYOUT_VARIANTS);
  const footerLayout = pickOptionalVariant(t.footerLayout, FOOTER_LAYOUT_VARIANTS);
  const typographyMood = pickOptionalVariant(t.typographyMood, TYPOGRAPHY_MOOD_VARIANTS);
  const surfaceMood = pickOptionalVariant(t.surfaceMood, SURFACE_MOOD_VARIANTS);
  const density = pickOptionalVariant(t.density, DENSITY_VARIANTS);
  const sectionRhythm = pickOptionalVariant(t.sectionRhythm, SECTION_RHYTHM_VARIANTS);
  const buttonStyle = pickOptionalVariant(t.buttonStyle, BUTTON_STYLE_VARIANTS);
  const mediaFrame = pickOptionalVariant(t.mediaFrame, MEDIA_FRAME_VARIANTS);
  const skeleton = pickOptionalVariant(t.storefrontSkeleton, SKELETON_VARIANTS);
  const primary = ensureContrastOnWhite(t.primaryColor, "#0F172A");
  const primaryRgbTuple = parseHexColor(primary) ?? [15, 23, 42];
  const primaryDeep = mixOklabHex(primary, "#020617", 0.34);
  const primaryMid = mixOklabHex(primary, "#FFFFFF", 0.14);
  const primaryBorder = mixOklabHex(primary, "#FFFFFF", 0.22);
  // 保障页脚与高对比深色区块底色在任意品牌主色下均满足次级文字 >= 5.2:1、Bento 卡片标题 >= 7.0:1 对比度
  const footerBg = ensureContrastOnWhite(primary, primaryDeep, 8.2);
  const footerBgRgb = parseHexColor(footerBg) ?? primaryRgbTuple;
  const footerLink = ensureContrastOnDark("#E2E8F0", "#F8FAFC", footerBgRgb, 6.2);
  const footerMuted = ensureContrastOnDark("#CBD5E1", "#F1F5F9", footerBgRgb, 5.2);
  const darkBandCardBgRgb: RgbTuple = [
    Math.round(footerBgRgb[0] * 0.92 + 255 * 0.08),
    Math.round(footerBgRgb[1] * 0.92 + 255 * 0.08),
    Math.round(footerBgRgb[2] * 0.92 + 255 * 0.08),
  ];
  const darkBandMuted = ensureContrastOnDark("#F1F5F9", "#FFFFFF", darkBandCardBgRgb, 7.0);
  const darkBandAccent = ensureContrastOnDark(t.accentColor, "#E0F2FE", darkBandCardBgRgb, 7.0);
  // 强调色对齐 WCAG AA 4.5:1 口径，避免已过审的品牌强调色（如 #C13922，5.4:1）被渲染层静默压暗
  const accent = ensureContrastOnWhite(t.accentColor, "#4F46E5", 4.5);
  const accentLight = ensureContrastOnDark(t.accentColor, "#93C5FD", [17, 24, 39], 7.4);
  const accentOnPrimary = ensureContrastOnDark(t.accentColor, "#F8FAFC", primaryRgbTuple, 5.5);
  const accentHover = ensureContrastOnWhite(mixOklabHex(accent, "#020617", 0.16), accent, 4.5);
  const accentStrong = ensureContrastOnWhite(mixOklabHex(accent, "#020617", 0.2), accent, 4.5);
  const skuBg = ensureContrastOnWhite(mixOklabHex(primary, accent, 0.28), primary);
  const primaryRgb = rgbCssChannel(primary, "#0F172A");
  const primaryDeepRgb = rgbCssChannel(primaryDeep, "#020617");
  const accentRgb = rgbCssChannel(accent, "#4F46E5");
  const monoFontClean = sanitizeFontName(t.monoFont);
  const semanticVars = buildSemanticSurfaceVars(
    surfaceMood,
    t.surfaceColor,
    t.textColor,
    primary,
    accent,
    accentLight
  );
  const overrideVars = resolveThemeOverrideVars(t.themeOverrides);

  const dataAttributes: StorefrontTheme["dataAttributes"] = {
    "data-radius": pickVariant(t.radius, ["sharp", "soft", "round"], "soft"),
    "data-header": pickVariant(t.headerStyle, ["light", "dark", "brand"], "light"),
    ...(headerLayout ? { "data-header-layout": headerLayout } : {}),
    ...(footerLayout ? { "data-footer-layout": footerLayout } : {}),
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
      "--sf-primary": primary,
      "--sf-primary-deep": primaryDeep,
      "--sf-primary-mid": primaryMid,
      "--sf-primary-border": primaryBorder,
      "--sf-primary-rgb": primaryRgb,
      "--sf-primary-deep-rgb": primaryDeepRgb,
      "--sf-footer-bg": footerBg,
      "--sf-footer-text": "#F8FAFC",
      "--sf-footer-link": footerLink,
      "--sf-footer-muted": footerMuted,
      "--sf-dark-band-bg": footerBg,
      "--sf-dark-band-muted": darkBandMuted,
      "--sf-dark-band-accent": darkBandAccent,
      "--sf-accent": accent,
      "--sf-accent-light": accentLight,
      "--sf-accent-on-primary": accentOnPrimary,
      "--sf-accent-hover": accentHover,
      "--sf-accent-strong": accentStrong,
      "--sf-accent-rgb": accentRgb,
      "--sf-accent-glow": `rgba(${accentRgb}, 0.22)`,
      "--sf-sku-bg": skuBg,
      ...semanticVars,
      "--sf-font-heading": buildFontStack(
        t.headingFont,
        typographyMood === "technical-mono" ? "geometric-bold" : typographyMood
      ),
      "--sf-font-body": buildFontStack(t.bodyFont),
      "--sf-font-mono": monoFontClean
        ? `"${monoFontClean}", ${MONO_FONT_STACK}`
        : surfaceMood === "dark-tech"
          ? '"JetBrains Mono", ' + MONO_FONT_STACK
          : '"IBM Plex Mono", ' + MONO_FONT_STACK,
      ...overrideVars,
    },
    dataAttributes,
  };
}

const SAFE_FOCAL_POINT_RE =
  /^(?:left|right|top|bottom|center|\d{1,3}(?:\.\d+)?%)(?:\s+(?:left|right|top|bottom|center|\d{1,3}(?:\.\d+)?%))?$/i;

/** 将可选的媒体角色与焦点坐标安全转换为 img 属性，避免非法 CSS 注入且同时兼容服务端组件与客户端组件。 */
export function imageMediaAttrs(img?: {
  mediaRole?: "cutout" | "scene" | "diagram" | "hero";
  focalPoint?: string;
}): {
  "data-media-role"?: "cutout" | "scene" | "diagram" | "hero";
  style?: { objectPosition: string };
} {
  if (!img) return {};
  const role = img.mediaRole;
  const focal =
    typeof img.focalPoint === "string" && SAFE_FOCAL_POINT_RE.test(img.focalPoint.trim())
      ? img.focalPoint.trim()
      : undefined;
  return {
    ...(role ? { "data-media-role": role } : {}),
    ...(focal ? { style: { objectPosition: focal } } : {}),
  };
}
