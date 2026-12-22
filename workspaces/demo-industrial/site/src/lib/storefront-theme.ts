export type RadiusVariant = "sharp" | "soft" | "round";
export type HeaderVariant = "light" | "dark" | "brand";
export type HeroVariant = "split" | "centered" | "banner";
export type CardVariant = "bordered" | "elevated" | "flat";

export interface StorefrontTheme {
  style: Record<string, string>;
  dataAttributes: {
    "data-radius": RadiusVariant;
    "data-header": HeaderVariant;
    "data-hero": HeroVariant;
    "data-cards": CardVariant;
  };
}

const SANS_FONT_STACK =
  '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif';
const SERIF_FONT_STACK =
  'Georgia, "Times New Roman", "Noto Serif SC", "Songti SC", SimSun, serif';
const SERIF_FONT_PATTERN =
  /serif|playfair|merriweather|lora|georgia|times|noto serif|source serif|宋|明/i;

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

/** 由参考站字体名生成带同类本地回退的字体栈，不加载任何远程字体。 */
export function buildFontStack(name: unknown): string {
  const safe = sanitizeFontName(name);
  if (!safe) return "Inter, " + SANS_FONT_STACK;
  const isSerif = !/sans/i.test(safe) && SERIF_FONT_PATTERN.test(safe);
  return '"' + safe + '", ' + (isSerif ? SERIF_FONT_STACK : SANS_FONT_STACK);
}

function parseHexColor(color: unknown): [number, number, number] | null {
  if (typeof color !== "string") return null;
  const match = color.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i);
  if (!match) return null;
  const hex =
    match[1].length === 3
      ? match[1].split("").map((c) => c + c).join("")
      : match[1].slice(0, 6);
  return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
}

function toHexColor(rgb: [number, number, number]): string {
  return "#" + rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("").toUpperCase();
}

function contrastWithWhite(rgb: [number, number, number]): number {
  const channel = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
  return 1.05 / (luminance + 0.05);
}

/** 仅接受十六进制主题色，并逐步压暗到与白色对比度不低于 4.5:1（WCAG AA）。 */
export function ensureContrastOnWhite(color: unknown, fallback: string): string {
  let rgb = parseHexColor(color);
  if (!rgb) return fallback;
  for (let i = 0; i < 32 && contrastWithWhite(rgb) < 4.5; i++) {
    rgb = rgb.map((v) => v * 0.92) as [number, number, number];
  }
  return toHexColor(rgb);
}

/** 校验十六进制颜色，非法值回退默认色，避免任意字符串进入内联样式。 */
export function safeHexColor(color: unknown, fallback: string): string {
  const rgb = parseHexColor(color);
  return rgb ? toHexColor(rgb) : fallback;
}

function pickVariant<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return (allowed as readonly unknown[]).includes(value) ? (value as T) : fallback;
}

/** 将参考站设计令牌转换为前台根节点的 CSS 变量与变体数据属性，兼容缺少新字段的旧 site.json。 */
export function resolveStorefrontTheme(tokens: Record<string, unknown> | undefined): StorefrontTheme {
  const t = tokens ?? {};
  return {
    style: {
      "--sf-primary": ensureContrastOnWhite(t.primaryColor, "#0F172A"),
      "--sf-accent": ensureContrastOnWhite(t.accentColor, "#4F46E5"),
      "--sf-surface": safeHexColor(t.surfaceColor, "#F8FAFC"),
      "--sf-text": ensureContrastOnWhite(t.textColor, "#0F172A"),
      "--sf-font-heading": buildFontStack(t.headingFont),
      "--sf-font-body": buildFontStack(t.bodyFont),
    },
    dataAttributes: {
      "data-radius": pickVariant(t.radius, ["sharp", "soft", "round"], "soft"),
      "data-header": pickVariant(t.headerStyle, ["light", "dark", "brand"], "light"),
      "data-hero": pickVariant(t.heroVariant, ["split", "centered", "banner"], "split"),
      "data-cards": pickVariant(t.cardStyle, ["bordered", "elevated", "flat"], "bordered"),
    },
  };
}
