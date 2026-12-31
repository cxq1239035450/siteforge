/**
 * @file 参考站视觉与结构分析
 * @description 从参考页 HTML 与 CSS 中只提取颜色、字体、版式变体与区块类别。网页文字视为不可信输入，任何第三方文案都不会进入设计参数。
 */
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse, HTMLElement } from "node-html-parser";
import type { CoreBlockType } from "@siteforge/blocks";
import type { DesignTokens, NavKind, ReferenceInsights, SectionPattern } from "@siteforge/contracts";
import { borderVisible, StyleCascade } from "./style-cascade";

type Rgb = { r: number; g: number; b: number; a: number };
type Hsl = { h: number; s: number; l: number };
type ColorKind = "bg" | "text" | "border" | "fill";

interface Declaration {
  selector: string;
  prop: string;
  value: string;
  /** 来自 style 属性时附带元素标签与类名，用于判断按钮、页眉等上下文。 */
  inline: boolean;
}

interface ColorStat {
  hex: string;
  rgb: Rgb;
  brand: number;
  lightBg: number;
  darkText: number;
  chromatic: boolean;
  lightSurface: boolean;
  darkNeutral: boolean;
}

interface SelectorInfo {
  weight: number;
  heading: boolean;
  body: boolean;
  header: boolean;
  hero: boolean;
  card: boolean;
  radiusTarget: boolean;
}

export interface ReferenceSectionInsight {
  pattern: SectionPattern;
  blockType: CoreBlockType | null;
  /** 仅供后台锻造清单展示，不能写入蓝图。 */
  heading: string;
  suggestedBlockName: string;
}

export interface ReferencePageAnalysis {
  designTokens: DesignTokens;
  tokenSources: Record<string, string>;
  colorEvidence: ReferenceInsights["colorEvidence"];
  fonts: string[];
  navKinds: NavKind[];
  sections: ReferenceSectionInsight[];
  stylesheets: { inline: number; external: number };
}

export const DEFAULT_REFERENCE_TOKENS: DesignTokens = {
  primaryColor: "#0F172A",
  accentColor: "#4F46E5",
  surfaceColor: "#F8FAFC",
  neutralPalette: "slate",
  headingFont: "Geist",
  bodyFont: "Inter",
  textColor: "#0F172A",
  radius: "soft",
  headerStyle: "light",
  heroVariant: "split",
  cardStyle: "bordered",
};

/** 区块类别关键词，按优先级排列；英文使用词边界，中文直接匹配。 */
export const SECTION_KEYWORD_MAP: Array<{ section: SectionPattern; pattern: RegExp; blockType: CoreBlockType | null }> = [
  { section: "hero", pattern: /\b(?:hero|banner|jumbotron|masthead|slider|carousel|swiper|kv)\b|首屏|横幅|轮播/i, blockType: "HeroMetricsBlock" },
  { section: "faq", pattern: /\b(?:faqs?|frequently asked|questions?|q\s?&\s?a)\b|常见问题|问答|疑问/i, blockType: "BuyerFaqAccordionBlock" },
  { section: "contact", pattern: /\b(?:contact|inquiry|enquiry|rfq|quote|get in touch|request|form)\b|联系|询盘|询价|报价|留言/i, blockType: "RfqInquiryFormBlock" },
  { section: "comparison", pattern: /\b(?:compar\w*|vs|versus|model selection|selector)\b|对比|比较|选型/i, blockType: "ComparisonMatrixBlock" },
  { section: "specs", pattern: /\b(?:specs?|specifications?|parameters?|datasheet|technical data|tolerances?)\b|参数|规格|技术指标/i, blockType: "ProductSpecTableBlock" },
  { section: "testimonials", pattern: /\b(?:testimonials?|reviews?|what (?:our )?(?:clients|customers) say|feedback)\b|客户评价|客户心声|口碑|评价/i, blockType: "TestimonialsBlock" },
  { section: "process", pattern: /\b(?:process|steps?|workflow|how it works|procedure)\b|流程|步骤|工艺/i, blockType: "ProcessTimelineBlock" },
  { section: "certifications", pattern: /\b(?:certificates?|certifications?|certified|iso\s?\d+|honou?rs?|patents?)\b|认证|证书|资质|荣誉|专利/i, blockType: "FactoryProofGalleryBlock" },
  { section: "stats", pattern: /\b(?:stats|statistics|numbers|counters?|achievements|metrics|kpis?)\b|数据|数字/i, blockType: "HeroMetricsBlock" },
  { section: "features", pattern: /\b(?:features?|advantages?|why (?:choose|us)|benefits?|services?|strengths?|highlights?|technolog(?:y|ies)|innovations?)\b|优势|特点|特色|为什么选择|服务|技术|创新/i, blockType: "FeatureHighlightsBlock" },
  { section: "cases", pattern: /\b(?:cases?|case studies|projects?|portfolio|applications?|success stor(?:y|ies)|customer stor(?:y|ies)|references)\b|案例|项目|应用/i, blockType: "CaseStudiesBlock" },
  { section: "products", pattern: /\b(?:products?|categor\w*|catalog\w*|series|lineup|collections?|solutions?|machines?|systems|equipment|portfolio)\b|产品|系列|分类|设备|系统/i, blockType: "CategoryMatrixBlock" },
  { section: "about", pattern: /\b(?:about|who we are|company|factory|our story|profile|workshop|at a glance|worldwide|locations?|global presence|sustainability|careers?|history|mission)\b|关于|简介|工厂|实力|全球|可持续|招聘/i, blockType: "FactoryProofGalleryBlock" },
  { section: "logos", pattern: /\b(?:partners?|clients?|logos?|brands?|trusted by)\b|合作伙伴|客户|品牌/i, blockType: "BrandLogoWallBlock" },
  { section: "news", pattern: /\b(?:news|newsroom|blog|articles?|insights|press|events?|exhibitions?|trade fairs?|publications?|reports|stories|topics|media)\b|新闻|资讯|动态|博客|展会|媒体/i, blockType: null },
  { section: "video", pattern: /\b(?:video|watch)\b|视频/i, blockType: "MediaStoryBlock" },
];

/** 区块类别与核心区块、锻造建议名的对应关系。 */
export const SECTION_PATTERN_BLOCKS: Record<SectionPattern, { blockType: CoreBlockType | null; suggestedBlockName: string }> = {
  hero: { blockType: "HeroMetricsBlock", suggestedBlockName: "HeroMetricsBlock" },
  stats: { blockType: "HeroMetricsBlock", suggestedBlockName: "HeroMetricsBlock" },
  features: { blockType: "FeatureHighlightsBlock", suggestedBlockName: "FeatureHighlightsBlock" },
  products: { blockType: "CategoryMatrixBlock", suggestedBlockName: "CategoryMatrixBlock" },
  specs: { blockType: "ProductSpecTableBlock", suggestedBlockName: "ProductSpecTableBlock" },
  comparison: { blockType: "ComparisonMatrixBlock", suggestedBlockName: "ComparisonMatrixBlock" },
  about: { blockType: "FactoryProofGalleryBlock", suggestedBlockName: "FactoryProofGalleryBlock" },
  certifications: { blockType: "FactoryProofGalleryBlock", suggestedBlockName: "FactoryProofGalleryBlock" },
  faq: { blockType: "BuyerFaqAccordionBlock", suggestedBlockName: "BuyerFaqAccordionBlock" },
  contact: { blockType: "RfqInquiryFormBlock", suggestedBlockName: "RfqInquiryFormBlock" },
  process: { blockType: "ProcessTimelineBlock", suggestedBlockName: "ProcessTimelineBlock" },
  cases: { blockType: "CaseStudiesBlock", suggestedBlockName: "CaseStudiesBlock" },
  testimonials: { blockType: "TestimonialsBlock", suggestedBlockName: "TestimonialsBlock" },
  logos: { blockType: "BrandLogoWallBlock", suggestedBlockName: "BrandLogoWallBlock" },
  news: { blockType: null, suggestedBlockName: "NewsListBlock" },
  video: { blockType: "MediaStoryBlock", suggestedBlockName: "MediaStoryBlock" },
  other: { blockType: null, suggestedBlockName: "CustomSectionBlock" },
};

const NAV_KEYWORDS: Array<{ kind: NavKind; pattern: RegExp }> = [
  { kind: "faq", pattern: /\bfaqs?\b|questions|常见问题|问答/i },
  { kind: "contact", pattern: /\b(?:contact|inquiry|enquiry|quote|rfq|where to buy|dealers?|distributors?)\b|联系|询盘|询价|购买渠道|经销商/i },
  { kind: "download", pattern: /\b(?:downloads?|resources|catalogue|brochures?)\b|下载/i },
  { kind: "products", pattern: /\b(?:products?|catalog|shop|store|series|machines?|equipment)\b|产品|设备/i },
  { kind: "solutions", pattern: /\b(?:solutions?|applications?|industries|technolog(?:y|ies)|innovations?)\b|解决方案|应用|技术|创新/i },
  { kind: "services", pattern: /\b(?:services?|support|training)\b|服务|支持|培训/i },
  { kind: "cases", pattern: /\b(?:cases?|projects?|portfolio|case studies|references|success stories)\b|案例|工程/i },
  { kind: "about", pattern: /\b(?:about|company|factory|who we are|profile|investors?|sustainability|esg|careers?|jobs|ethics|history)\b|关于|公司|简介|工厂|投资者|可持续|招聘|加入我们/i },
  { kind: "news", pattern: /\b(?:news|newsroom|blog|articles?|media|press|events?|insights|magazine|trade fairs)\b|新闻|资讯|动态|媒体/i },
];

const MAX_CSS_SOURCE = 2 * 1024 * 1024;
const MAX_CSS_TOTAL = 3 * 1024 * 1024;
const MAX_DECLARATIONS = 60_000;
const MAX_MARKUP = 512 * 1024;
/** 截断前最多收集的标记量，用于先压缩超大页眉再截断。 */
const MAX_MARKUP_COLLECT = 4 * MAX_MARKUP;
/** 超大页眉/导航（巨型下拉菜单）保留的最大长度。 */
const MAX_CHROME_MARKUP = 64 * 1024;
const WHITE: Rgb = { r: 255, g: 255, b: 255, a: 1 };

const TW_HUES: Record<string, [number, number]> = {
  slate: [215, 0.2], gray: [220, 0.09], zinc: [240, 0.05], neutral: [0, 0], stone: [25, 0.06],
  red: [0, 0.84], orange: [25, 0.95], amber: [38, 0.92], yellow: [48, 0.96], lime: [84, 0.81],
  green: [142, 0.71], emerald: [160, 0.84], teal: [173, 0.8], cyan: [189, 0.94], sky: [199, 0.89],
  blue: [217, 0.91], indigo: [239, 0.84], violet: [258, 0.9], purple: [271, 0.91], fuchsia: [292, 0.84],
  pink: [330, 0.81], rose: [350, 0.89],
};
const TW_LIGHTNESS: Record<string, number> = {
  "50": 0.97, "100": 0.94, "200": 0.88, "300": 0.8, "400": 0.68, "500": 0.56,
  "600": 0.47, "700": 0.39, "800": 0.31, "900": 0.24, "950": 0.15,
};
const TW_COLOR_RE = new RegExp(
  `^(bg|text|border|from|via|to|fill|stroke|ring)-(${Object.keys(TW_HUES).join("|")})-(50|[1-9]00|950)(?:\\/\\d{1,3})?$`
);
const TW_ARBITRARY_RE = /^(bg|text|border|from|via|to|fill)-\[(#[0-9a-fA-F]{3,8}|(?:rgba?|hsla?)\([^\]]{1,60}\))\]$/;
const TW_RADIUS: Record<string, number> = { none: 0, sm: 2, "": 4, md: 6, lg: 8, xl: 12, "2xl": 16, "3xl": 24, full: 9999 };
const TW_RADIUS_RE = /^rounded(?:-(?:t|b|l|r|s|e|tl|tr|bl|br|ss|se|es|ee))?(?:-(none|sm|md|lg|xl|2xl|3xl|full))?$/;

const TW_PREFIX_RE = /(?:^|:)(?:bg|text|border|from|via|to|fill|stroke|ring|rounded|shadow|p[xy]?)(?:-|$)/;
const COLOR_TOKEN_RE = /#[0-9a-fA-F]{3,8}\b|(?:rgba?|hsla?)\([^()]{1,80}\)/g;
const HEX_RE = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const EXPLICIT_VAR_RE = /^--(?:[a-z0-9]+-+)*?(primary|brand|main|theme|accent|secondary)(?:-+(?:color|colour|clr|base|default|500|600))?$/;
const GENERIC_FONTS = new Set([
  "serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui", "ui-sans-serif", "ui-serif",
  "ui-monospace", "ui-rounded", "emoji", "math", "fangsong", "inherit", "initial", "unset", "revert",
  "-apple-system", "blinkmacsystemfont", "segoe ui", "segoe ui emoji", "segoe ui symbol", "arial",
  "helvetica", "helvetica neue", "tahoma", "verdana", "times", "times new roman", "georgia", "courier",
  "courier new", "apple color emoji", "noto color emoji", "microsoft yahei", "pingfang sc", "hiragino sans gb",
  "simsun", "simhei", "heiti sc", "stheiti", "sf pro display", "sf pro text", "sfmono-regular", "menlo",
  "monaco", "consolas", "oxygen", "ubuntu", "cantarell", "droid sans", "liberation sans", "lucida grande",
  "arial black", "trebuchet ms", "impact",
]);
const SYSTEM_STACK_START = new Set(["-apple-system", "blinkmacsystemfont", "system-ui", "segoe ui", "ui-sans-serif"]);
const ICON_FONT_RE = /awesome|^fa(?:[\s-]|$)|icomoon|material[\s-]?(?:icons|symbols)|dashicons|swiper-icons|slick|iconfont|eicons|glyphicons|ionicons|feather|bootstrap-icons|themify|elementor|linearicons|simple-line-icons|flaticon|icofont|remixicon|boxicons|genericons|revicons|^star$|^lg$|vjs|woocommerce|icon/i;

/** 将 0-255 通道限制在合法范围。 */
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** 把 HSL 转为 RGB，供 Tailwind 色板和加深算法共用。 */
function hslToRgb({ h, s, l }: Hsl, a = 1): Rgb {
  const k = (n: number) => (n + h / 30) % 12;
  const f = (n: number) => l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return { r: Math.round(f(0) * 255), g: Math.round(f(8) * 255), b: Math.round(f(4) * 255), a };
}

/** 计算颜色的色相、饱和度与亮度。 */
function rgbToHsl({ r, g, b }: Rgb): Hsl {
  const rn = r / 255, gn = g / 255, bn = b / 255;
  const max = Math.max(rn, gn, bn), min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === rn ? (gn - bn) / d + (gn < bn ? 6 : 0) : max === gn ? (bn - rn) / d + 2 : (rn - gn) / d + 4;
  return { h: h * 60, s, l };
}

/** 解析十六进制、rgb() 与 hsl() 颜色值。 */
function parseColor(token: string): Rgb | null {
  const t = token.trim().toLowerCase();
  if (t.startsWith("#")) {
    if (!HEX_RE.test(t)) return null;
    let h = t.slice(1);
    if (h.length <= 4) h = Array.from(h, (c) => c + c).join("");
    const n = (i: number) => parseInt(h.slice(i, i + 2), 16);
    return { r: n(0), g: n(2), b: n(4), a: h.length === 8 ? n(6) / 255 : 1 };
  }
  const m = /^(rgba?|hsla?)\((.*)\)$/.exec(t);
  if (!m) return null;
  const parts = m[2].replace(/\//g, " ").split(/[\s,]+/).filter(Boolean);
  if (parts.length < 3) return null;
  const num = (v: string, scale: number) => (v.endsWith("%") ? (parseFloat(v) / 100) * scale : parseFloat(v));
  const a = parts[3] === undefined ? 1 : num(parts[3], 1);
  if (m[1].startsWith("rgb")) {
    const [r, g, b] = parts.slice(0, 3).map((v) => num(v, 255));
    if (![r, g, b, a].every(Number.isFinite)) return null;
    return { r: clamp(Math.round(r), 0, 255), g: clamp(Math.round(g), 0, 255), b: clamp(Math.round(b), 0, 255), a: clamp(a, 0, 1) };
  }
  let h = parseFloat(parts[0]);
  if (parts[0].endsWith("turn")) h *= 360;
  else if (parts[0].endsWith("rad")) h = (h * 180) / Math.PI;
  const s = parseFloat(parts[1]) / 100;
  const l = parseFloat(parts[2]) / 100;
  if (![h, s, l, a].every(Number.isFinite)) return null;
  return hslToRgb({ h: ((h % 360) + 360) % 360, s: clamp(s, 0, 1), l: clamp(l, 0, 1) }, clamp(a, 0, 1));
}

/** 输出统一的 #rrggbb 小写格式。 */
function toHex({ r, g, b }: Rgb): string {
  return "#" + [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("");
}

/** WCAG 相对亮度。 */
function luminance({ r, g, b }: Rgb): number {
  const ch = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
}

/** WCAG 对比度。 */
function contrast(a: Rgb, b: Rgb): number {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}

/** 判断是否为可作品牌色的彩色，排除接近白、黑和灰的颜色。 */
function isChromatic(rgb: Rgb): boolean {
  const { s, l } = rgbToHsl(rgb);
  const chroma = (Math.max(rgb.r, rgb.g, rgb.b) - Math.min(rgb.r, rgb.g, rgb.b)) / 255;
  return s >= 0.25 && chroma >= 0.15 && l >= 0.12 && l <= 0.88;
}

/** 色相环上的最小夹角。 */
function hueDistance(a: Rgb, b: Rgb): number {
  const d = Math.abs(rgbToHsl(a).h - rgbToHsl(b).h) % 360;
  return d > 180 ? 360 - d : d;
}

/** 逐步降低亮度直到与白底的对比度达到要求。 */
function darkenToContrast(rgb: Rgb, target: number): Rgb {
  if (contrast(rgb, WHITE) >= target) return rgb;
  const hsl = rgbToHsl(rgb);
  let next = rgb;
  for (let l = hsl.l; l > 0.02; l -= 0.01) {
    next = hslToRgb({ ...hsl, l });
    if (contrast(next, WHITE) >= target) return next;
  }
  return next;
}

/** 去除 CSS 注释，使用线性扫描避免未闭合注释导致回溯。 */
function stripCssComments(css: string): string {
  let out = "";
  let pos = 0;
  for (;;) {
    const start = css.indexOf("/*", pos);
    if (start < 0) return out + css.slice(pos);
    out += css.slice(pos, start);
    const end = css.indexOf("*/", start + 2);
    if (end < 0) return out;
    pos = end + 2;
  }
}

/** 线性扫描 CSS 文本，把规则拆为选择器与声明，跳过 @font-face 与 @keyframes。 */
function parseCss(source: string, out: Declaration[]): void {
  const css = stripCssComments(source);
  const preludes: string[] = [];
  const skipped: boolean[] = [];
  let segment = 0;
  const flush = (end: number) => {
    if (!preludes.length || skipped[skipped.length - 1] || out.length >= MAX_DECLARATIONS) return;
    const selector = preludes[preludes.length - 1];
    if (selector.startsWith("@")) return;
    const text = css.slice(segment, end);
    const colon = text.indexOf(":");
    if (colon <= 0) return;
    const prop = text.slice(0, colon).trim().toLowerCase();
    if (!relevantProp(prop)) return;
    let value = text.slice(colon + 1);
    if (value.includes("!")) value = value.replace(/!important/i, "");
    value = value.trim();
    if (value) out.push({ selector, prop, value, inline: false });
  };
  for (let i = 0; i < css.length; i++) {
    const c = css[i];
    if (c === '"' || c === "'") {
      const j = css.indexOf(c, i + 1);
      i = j < 0 ? css.length : j;
    } else if (c === "(") {
      const j = css.indexOf(")", i + 1);
      i = j < 0 ? css.length : j;
    } else if (c === "{") {
      const prelude = css.slice(segment, i).trim().toLowerCase();
      preludes.push(prelude);
      skipped.push((skipped[skipped.length - 1] ?? false) || (prelude.startsWith("@") && /^@(?:-[a-z]+-)?(?:keyframes|font-face|page)\b/.test(prelude)));
      segment = i + 1;
    } else if (c === ";") {
      flush(i);
      segment = i + 1;
    } else if (c === "}") {
      flush(i);
      preludes.pop();
      skipped.pop();
      segment = i + 1;
    }
  }
}

const RELEVANT_PROPS = new Set([
  "background", "background-color", "background-image", "background-size", "color", "fill", "stroke",
  "outline-color", "font", "font-family", "box-shadow", "text-align", "padding",
]);

/** 只保留与配色、字体、圆角、阴影和对齐相关的声明，减少大样式表的内存占用。 */
function relevantProp(prop: string): boolean {
  return prop.startsWith("--") ? /^--[\w-]+$/.test(prop) : prop.startsWith("border") || RELEVANT_PROPS.has(prop);
}

/** 解析 style 属性中的声明。 */
function parseInlineStyle(style: string, context: string, out: Declaration[]): void {
  for (const part of style.split(";")) {
    const colon = part.indexOf(":");
    if (colon <= 0 || out.length >= MAX_DECLARATIONS) continue;
    const prop = part.slice(0, colon).trim().toLowerCase();
    if (!relevantProp(prop)) continue;
    const value = part.slice(colon + 1).replace(/!important/i, "").trim();
    if (value) out.push({ selector: context, prop, value, inline: true });
  }
}

/** 取复合选择器最后一段，用于判断规则真正作用的元素。 */
function lastCompound(part: string): string {
  const pieces = part.trim().split(/\s*[\s>+~]\s*/);
  return pieces[pieces.length - 1] ?? "";
}

/** 把复合选择器拆成标签、类和 id 简单选择器。 */
function simpleSelectors(compound: string): string[] {
  return compound.split(/(?=[.#:[])/).map((s) => s.trim()).filter(Boolean);
}

/** 统计 Google Fonts 地址中的字体族。 */
function googleFontFamilies(url: string): string[] {
  const query = url.split("?")[1] ?? "";
  const families: string[] = [];
  for (const pair of query.split("&")) {
    const [key, raw = ""] = pair.split("=");
    if (key !== "family") continue;
    let decoded = raw;
    try {
      decoded = decodeURIComponent(raw.replace(/\+/g, " "));
    } catch {
      decoded = raw.replace(/\+/g, " ");
    }
    for (const fam of decoded.split("|")) {
      const name = cleanFontName(fam.split(":")[0] ?? "");
      if (name) families.push(name);
    }
  }
  return families;
}

const FONT_SHORTHAND_TOKEN_RE =
  /^(?:normal|italic|oblique|bold(?:er)?|lighter|small-caps|condensed|expanded|\d{3}|\d*\.?\d+(?:px|em|rem|%|pt|vw|vh|ch|ex)?(?:\/\S+)?)$/i;
const FONT_WEIGHT_SUFFIX_RE =
  /(?:[-_ ]|(?<=[a-z]))(?:Thin|Hairline|ExtraLight|UltraLight|Light|Regular|Book|Normal|Medium|SemiBold|DemiBold|Bold|ExtraBold|UltraBold|Black|Heavy|Italic|Oblique)$/;

/** 清理字体名：剥离 font 简写残留的字号/字重关键字与粘连的字重后缀，排除通用族、系统字体、图标字体与非法字符。 */
function cleanFontName(raw: string, allowSystem = false): string | null {
  let name = raw.trim().replace(/^['"]|['"]$/g, "").trim().replace(/\s+/g, " ");
  const words = name.split(" ");
  while (words.length && FONT_SHORTHAND_TOKEN_RE.test(words[0] ?? "")) words.shift();
  name = words.join(" ");
  for (let i = 0; i < 3; i += 1) {
    const stripped = name.replace(/[-_ ](?:\d{3}|Italic)$/i, "");
    const next = /[-_]/.test(stripped) || /[a-z][A-Z]/.test(stripped) ? stripped.replace(FONT_WEIGHT_SUFFIX_RE, "") : stripped;
    if (next === name) break;
    name = next.trim();
  }
  if (!name || name.length > 48 || !/^[A-Za-z0-9 _.-]+$/.test(name) || !/[A-Za-z]{2}/.test(name)) return null;
  if (FONT_SHORTHAND_TOKEN_RE.test(name)) return null;
  const lower = name.toLowerCase();
  if ((!allowSystem && GENERIC_FONTS.has(lower)) || ICON_FONT_RE.test(lower)) return null;
  return name;
}
/** 从 font-family 值中取第一个可用的品牌字体；系统字体栈整体忽略。 */
function primaryFamily(value: string): string | null {
  if (/var\(/i.test(value)) return null;
  const list = value.split(",").map((f) => f.trim().replace(/^['"]|['"]$/g, "").trim());
  if (!list.length || SYSTEM_STACK_START.has((list[0] ?? "").toLowerCase())) return null;
  for (const family of list) {
    const name = cleanFontName(family);
    if (name) return name;
  }
  return null;
}

/** 在加权计数表中累加。 */
function bump(map: Map<string, number>, key: string, weight: number): void {
  map.set(key, (map.get(key) ?? 0) + weight);
}

/** 取得计数表中分数最高的键，同分保持先出现者。 */
function topKey(map: Map<string, number>): string | null {
  let best: string | null = null;
  let score = 0;
  for (const [key, value] of map) {
    if (value > score) {
      best = key;
      score = value;
    }
  }
  return best;
}

/** 把元素属性压缩成关键词信号，连字符与下划线视为词分隔。 */
function attrSignal(el: HTMLElement): string {
  return `${el.id} ${el.classNames}`.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").toLowerCase();
}

/** 读取元素小写标签名。 */
function tagOf(el: HTMLElement): string {
  return (el.rawTagName ?? "").toLowerCase();
}

interface DomIndex {
  header: HTMLElement | null;
  nav: HTMLElement | null;
  main: HTMLElement | null;
  body: HTMLElement | null;
  /** 不在页眉、页脚、导航内且未嵌套在其他 section 中的 section。 */
  sections: HTMLElement[];
}

/**
 * 预处理参考页标记：线性扫描提取 <style> 内容，移除脚本、SVG、注释等与版式无关的大块内容，
 * 再截断到固定长度，保证超大页面也能同步快速解析。
 */
function prepareMarkup(html: string): { markup: string; styles: string[] } {
  const parts: string[] = [];
  const styles: string[] = [];
  const open = /<!--|<(script|style|svg|noscript|template|iframe|textarea)\b[^>]{0,4000}>/gi;
  let pos = 0;
  let size = 0;
  let match: RegExpExecArray | null;
  while ((match = open.exec(html)) !== null) {
    if (size < MAX_MARKUP_COLLECT) {
      parts.push(html.slice(pos, match.index));
      size += match.index - pos;
    }
    const after = open.lastIndex;
    if (match[0] === "<!--") {
      const end = html.indexOf("-->", after);
      pos = end < 0 ? html.length : end + 3;
    } else if (match[0].endsWith("/>")) {
      pos = after;
    } else {
      const tag = (match[1] ?? "").toLowerCase();
      const close = new RegExp(`</${tag}\\s*>`, "gi");
      close.lastIndex = after;
      const found = close.exec(html);
      const contentEnd = found ? found.index : html.length;
      if (tag === "style") styles.push(html.slice(after, contentEnd));
      // 保留空的 iframe/textarea 标签，供视频区块与表单区块识别。
      else if (tag === "iframe" || tag === "textarea") parts.push(match[0] + `</${tag}>`);
      pos = found ? found.index + found[0].length : html.length;
    }
    open.lastIndex = pos;
  }
  if (size < MAX_MARKUP_COLLECT) parts.push(html.slice(pos));
  let markup = parts.join("");
  if (markup.length > MAX_MARKUP) markup = compactChrome(markup);
  return { markup: markup.length > MAX_MARKUP ? markup.slice(0, MAX_MARKUP) : markup, styles };
}

const VOID_TAGS = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);

/** 为被截断的标记片段补齐未闭合标签，避免解析器把后续正文嵌套进片段内部。 */
function closeOpenTags(fragment: string): string {
  const stack: string[] = [];
  const tagRe = /<(\/?)([a-zA-Z][\w-]*)\b[^>]*?(\/?)>/g;
  let m: RegExpExecArray | null;
  while ((m = tagRe.exec(fragment)) !== null) {
    const name = m[2].toLowerCase();
    if (VOID_TAGS.has(name) || m[3]) continue;
    if (!m[1]) stack.push(name);
    else {
      const at = stack.lastIndexOf(name);
      if (at >= 0) stack.length = at;
    }
  }
  return stack.reverse().map((name) => `</${name}>`).join("");
}

/**
 * 压缩超长的 header/nav：巨型下拉菜单可达数百 KB，直接截断会让正文完全丢失。
 * 只保留其开头部分并补上闭合标签，正文区块得以进入解析预算。
 */
function compactChrome(markup: string): string {
  const out: string[] = [];
  const open = /<(header|nav)\b[^>]*>/gi;
  let pos = 0;
  let match: RegExpExecArray | null;
  while ((match = open.exec(markup)) !== null) {
    const tag = match[1].toLowerCase();
    const scan = new RegExp(`<(/?)${tag}\\b[^>]*>`, "gi");
    scan.lastIndex = open.lastIndex;
    let depth = 1;
    let end = -1;
    let step: RegExpExecArray | null;
    while ((step = scan.exec(markup)) !== null) {
      depth += step[1] ? -1 : 1;
      if (depth === 0) {
        end = step.index;
        break;
      }
    }
    if (end < 0) break;
    if (end - open.lastIndex > MAX_CHROME_MARKUP) {
      const cut = Math.max(markup.lastIndexOf("<", open.lastIndex + MAX_CHROME_MARKUP), open.lastIndex);
      const kept = markup.slice(open.lastIndex, cut);
      out.push(markup.slice(pos, cut), closeOpenTags(kept));
      pos = end;
    }
    open.lastIndex = end;
  }
  out.push(markup.slice(pos));
  return out.join("");
}

/** 单次遍历 DOM，记录页眉、导航、main、body 与顶层 section。 */
function indexDom(root: HTMLElement): DomIndex {
  let headerTag: HTMLElement | null = null;
  let headerAttr: HTMLElement | null = null;
  let nav: HTMLElement | null = null;
  let main: HTMLElement | null = null;
  let body: HTMLElement | null = null;
  const sections: HTMLElement[] = [];
  let seen = 0;
  const stack: Array<{ el: HTMLElement; chrome: boolean; inSection: boolean }> = [{ el: root, chrome: false, inSection: false }];
  while (stack.length) {
    const { el, chrome, inSection } = stack.pop()!;
    const tag = tagOf(el);
    seen++;
    if (tag === "header") headerTag ??= el;
    else if (!headerAttr && !chrome && seen < 3000 && (el.classNames || el.id) &&
      /\b(?:header|navbar|topbar|masthead)\b/.test(attrSignal(el))) headerAttr = el;
    if (tag === "nav") nav ??= el;
    if (tag === "main") main ??= el;
    if (tag === "body") body ??= el;
    if (tag === "section" && !chrome && !inSection && sections.length < 60) sections.push(el);
    const nextChrome = chrome || tag === "header" || tag === "footer" || tag === "nav";
    const nextSection = inSection || tag === "section";
    const kids = el.childNodes;
    for (let i = kids.length - 1; i >= 0; i--) {
      const child = kids[i];
      if (child instanceof HTMLElement) stack.push({ el: child, chrome: nextChrome, inSection: nextSection });
    }
  }
  return { header: headerTag ?? headerAttr, nav, main, body, sections };
}

const DIALOG_RE = /\b(?:drawer|dialog|modal|popup|popover|overlay|offcanvas|cookie|cookies|gdpr|consent|login|toast|loader|spinner|lightbox|skip)\b/;
const CHROME_ATTR_RE = /\b(?:header|footer|navbar|topbar|masthead|navheader|copyright|breadcrumbs?)\b/;
const HEADER_ATTR_RE = /\b(?:header|navheader|navbar|topbar|masthead|top nav|main nav|site nav|global nav|global navigation)\b/;

/** 元素自身或祖先是否属于弹窗、抽屉、Cookie 提示等浮层。 */
function insideOverlay(el: HTMLElement): boolean {
  for (let node: HTMLElement | null = el; node; node = node.parentNode as HTMLElement | null) {
    const tag = tagOf(node);
    if (tag === "body" || tag === "html" || !tag) return false;
    if (tag === "dialog" || node.getAttribute("role") === "dialog" || node.getAttribute("aria-modal") === "true") return true;
    // 形如 row-offcanvas 的整页包裹层含页脚或 main，不是浮层。
    if ((node.classNames || node.id) && DIALOG_RE.test(attrSignal(node)) && !node.querySelector("main, footer")) return true;
  }
  return false;
}

/** 选出真正的站点页眉：优先语义 header 标签，其次类名或自定义标签名像页眉的容器；排除抽屉与弹窗内的 header。 */
function pickHeader(root: HTMLElement, dom: DomIndex): HTMLElement | null {
  const semantic: HTMLElement[] = [];
  const named: HTMLElement[] = [];
  const stack: HTMLElement[] = [dom.body ?? root];
  for (let seen = 0; stack.length && seen < 4000; seen++) {
    const el = stack.pop()!;
    const tag = tagOf(el);
    if (tag === "header" || el.getAttribute("role") === "banner") semantic.push(el);
    else if (!["html", "body", "main", "a", "span", "i", "button", "img", "li", "ul", "p", "h1", "h2", "h3", "h4"].includes(tag) &&
      ((el.classNames || el.id) && HEADER_ATTR_RE.test(attrSignal(el)) || (tag.includes("-") && /header|navbar/.test(tag)))) named.push(el);
    const kids = el.children;
    for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i]);
  }
  const inContent = (el: HTMLElement) => el.closest("main, article") !== null;
  const usable = (el: HTMLElement) => !insideOverlay(el) && !inContent(el) && el.querySelectorAll("a, button").length >= 3;
  const fallback = dom.header && !inContent(dom.header) ? dom.header : null;
  return semantic.find(usable) ?? named.find(usable) ?? fallback ?? dom.nav;
}

const MEDIA_TAGS = new Set(["img", "picture", "video", "iframe"]);
const BARE_MEDIA = new Set(["img", "picture", "source", "br", "hr"]);
const SR_ONLY_RE = /\b(?:sr only|visually ?hidden|screen reader text|visuallyhidden)\b/;
const CAROUSEL_RE = /\b(?:swiper|slick|carousel|slider|owl|splide|glide|flickity|slideshow)\b/;

/** 子元素是否为列表条目（li）：列表整体属于一个区块，不应拆成多个区块。 */
function repeatedItems(kids: HTMLElement[]): boolean {
  return kids.length >= 3 && kids.filter((el) => tagOf(el) === "li").length >= kids.length * 0.75;
}

/**
 * 按内容量定位正文区块：逐层进入占据绝大部分内容的子元素，直到子元素平分内容，
 * 这些子元素即顶层区块。页眉、页脚、导航、浮层与隐藏元素不计入内容量。
 */
function pickContentSections(root: HTMLElement, dom: DomIndex, cascade: StyleCascade | null): HTMLElement[] {
  const body = dom.body ?? root;
  const weights = new Map<HTMLElement, number>();
  const withMedia = new Set<HTMLElement>();
  const order: HTMLElement[] = [];
  const stack: HTMLElement[] = [body];
  while (stack.length) {
    const el = stack.pop()!;
    order.push(el);
    for (const child of el.children) stack.push(child);
  }
  // 含 main 或页脚的整页包裹层（如 row-offcanvas）即便类名像浮层，也不当作页面外框。
  const chrome = (el: HTMLElement) => {
    if (el === body) return false;
    const tag = tagOf(el);
    if (tag === "header" || tag === "footer" || tag === "nav" || el === dom.header) return true;
    return (el.classNames || el.id) !== "" && tag !== "main" &&
      (CHROME_ATTR_RE.test(attrSignal(el)) || DIALOG_RE.test(attrSignal(el))) && !el.querySelector("main, footer");
  };
  for (let i = order.length - 1; i >= 0; i--) {
    const el = order[i];
    if (chrome(el)) {
      weights.set(el, 0);
      continue;
    }
    let text = 0;
    for (const node of el.childNodes) if (node.nodeType === 3) text += node.rawText.replace(/\s+/g, " ").trim().length;
    let media = MEDIA_TAGS.has(tagOf(el));
    for (const child of el.children) {
      text += weights.get(child) ?? 0;
      if (withMedia.has(child)) media = true;
    }
    weights.set(el, text);
    if (media) withMedia.add(el);
  }
  // 下钻只看文字量：大图首屏不应把正文区块"吸"进去；图片只用于判定区块是否成立。
  const weight = (el: HTMLElement) => weights.get(el) ?? 0;
  const live = (el: HTMLElement) => (weight(el) > 0 || withMedia.has(el)) && !(cascade?.style(el).hidden ?? false) &&
    !((el.classNames || el.id) && SR_ONLY_RE.test(attrSignal(el)));
  const qualifies = (el: HTMLElement) => !BARE_MEDIA.has(tagOf(el)) &&
    (weight(el) >= 30 || withMedia.has(el) || el.querySelector("h1, h2, h3, h4, form") !== null);
  let container = dom.main && weight(dom.main) >= weight(body) * 0.5 ? dom.main : body;
  let kids: HTMLElement[] = [];
  // 下钻路径上与主容器并列的区块（如包裹层外的首屏、欢迎区）按文档顺序保留在前后。
  const before: HTMLElement[] = [];
  const after: HTMLElement[][] = [];
  for (let depth = 0; depth < 16; depth++) {
    kids = container.children.filter(live);
    if (!kids.length) break;
    const total = kids.reduce((sum, el) => sum + weight(el), 0);
    const top = kids.reduce((best, el) => (weight(el) > weight(best) ? el : best));
    if (total === 0 || weight(top) < total * 0.7 || top.children.filter(live).length < 1) break;
    // 轮播与同构条目列表整体是一个区块，不再进入其内部。
    if ((top.classNames || top.id) && CAROUSEL_RE.test(attrSignal(top))) break;
    if (repeatedItems(top.children.filter(live))) break;
    const at = kids.indexOf(top);
    before.push(...kids.slice(0, at));
    after.unshift(kids.slice(at + 1));
    container = top;
  }
  const picked = [...before, ...kids, ...after.flat()].filter(qualifies).slice(0, 30);
  if (picked.length >= 2) return picked;
  const legacy = dom.sections.filter((el) => !insideOverlay(el));
  return (legacy.length > picked.length ? legacy : picked).slice(0, 30);
}
/** 依据类名、标题与内容特征判断区块类别。 */
function classifySection(el: HTMLElement, index: number): { pattern: SectionPattern; heading: string } {
  const headingEl = el.querySelector("h1, h2, h3") ?? el.querySelector("h4, h5, strong");
  const heading = (headingEl?.text ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
  const byKeyword = (signal: string) => SECTION_KEYWORD_MAP.find((entry) => entry.pattern.test(signal))?.section;
  const fromAttr = byKeyword(attrSignal(el));
  if (fromAttr) return { pattern: fromAttr, heading };
  if (index <= 1 && el.querySelector("h1")) return { pattern: "hero", heading };
  const fromHeading = heading ? byKeyword(heading) : undefined;
  if (fromHeading) return { pattern: fromHeading, heading };
  if (el.querySelector("form, textarea")) return { pattern: "contact", heading };
  if (el.querySelector("details, [class*=accordion]")) return { pattern: "faq", heading };
  if (el.querySelector("table")) return { pattern: "specs", heading };
  const body = el.text.slice(0, 3000);
  const numbers = body.match(/(?:^|[^\d])\d{1,3}(?:[,.]\d{3})*(?:\.\d+)?\s*(?:\+|%|k\b|万|千|亿|年|years?|㎡|m²|countries|clients|customers|projects|employees)/gi);
  if (numbers && numbers.length >= 3 && body.length < 1500) return { pattern: "stats", heading };
  if (el.querySelector("video, iframe[src*=youtube], iframe[src*=vimeo]")) return { pattern: "video", heading };
  return { pattern: "other", heading };
}

const UTILITY_LABEL_RE = /^(?:[a-z]{2}(?:[-_/][a-z]{2})?|中|中文|english|简体中文|繁體中文|deutsch|español|français|日本語|한국어|global(?:\s+[a-z]{2})?|menu|close|search|搜索|登录|注册|.*\b(?:log ?in|sign ?in|sign ?up|register|my ?account|account|cart|basket|wishlist|language|languages|countr(?:y|ies)|regions?|locations? selector|choose your|select your)\b.*|my\s?\S+|to my\s?\S+)$/i;

/** 读取页眉中可见的导航链接并归类为页面类别；语言、登录、搜索等工具入口不计入。 */
function extractNavKinds(index: DomIndex, cascade: StyleCascade | null): NavKind[] {
  const { header, nav } = index;
  const containers = header ? [header] : nav ? [nav] : [];
  const all = containers.flatMap((c) => c.querySelectorAll("a, button, [role=menuitem]")).slice(0, 300);
  const extra = nav && nav !== header ? nav.querySelectorAll("a, button").slice(0, 300) : [];
  if (cascade) {
    const visible = (el: HTMLElement) => !cascade.style(el).hidden;
    let links = all.filter(visible);
    if (links.length < 3) links = [...links, ...extra.filter(visible)];
    const kinds = navKindsOf(links);
    if (kinds.length >= 3) return kinds;
  }
  // 可见链接不足时（常见于脚本控制显隐的菜单或未抓到的样式表），退回到主菜单列表的结构推断。
  let links = all;
  if (links.length > 30) {
    const lists = containers.flatMap((c) => c.querySelectorAll("ul, ol"));
    // 主菜单通常是未嵌套在其他菜单项里的 3–15 项列表；国家、语言等长列表只作兜底。
    const topLevel = lists.filter((list) => list.children.length >= 3 && list.children.length <= 15 && !list.closest("li"));
    const pool = topLevel.length ? topLevel : lists;
    const primary = pool.reduce<HTMLElement | null>((best, list) =>
      list.children.length > (best?.children.length ?? 2) ? list : best, null);
    if (primary) links = primary.children.map((li) => li.querySelector("a, button, span") ?? li).slice(0, 20);
  }
  if (links.length < 3) links = [...links, ...extra];
  return navKindsOf(links);
}

/** 把导航链接的文字与路径映射为去重后的页面类别。 */
function navKindsOf(links: HTMLElement[]): NavKind[] {
  const kinds: NavKind[] = [];
  for (const link of links) {
    const label = link.text.replace(/\s+/g, " ").trim().slice(0, 60);
    if (label.length > 40) continue;
    const href = (link.getAttribute("href") ?? "").trim();
    let path = "";
    if (href && !href.startsWith("#") && !/^(?:javascript|mailto|tel):/i.test(href)) {
      try {
        path = new URL(href, "https://reference.invalid/").pathname.toLowerCase();
      } catch {
        path = "";
      }
    }
    if (!label && !path) continue;
    if (label && UTILITY_LABEL_RE.test(label)) continue;
    let kind: NavKind | undefined;
    if (/^(?:home|homepage|首页|主页|网站首页)$/i.test(label) ||
      (/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/?)?(?:index\.\w+)?$/.test(path) && !/\S/.test(label.replace(/^(?:home)$/i, "")))) {
      kind = "home";
    } else {
      const signal = `${label} ${path.replace(/[/_.-]+/g, " ")}`;
      kind = NAV_KEYWORDS.find((entry) => entry.pattern.test(signal))?.kind ?? (label ? "other" : undefined);
    }
    if (kind && !kinds.includes(kind)) kinds.push(kind);
  }
  return kinds;
}
/** 根据背景色给页眉归类。 */
function headerStyleOf(rgb: Rgb): DesignTokens["headerStyle"] {
  const lum = luminance(rgb);
  if (lum < 0.05) return "dark";
  if (isChromatic(rgb) && lum < 0.6) return "brand";
  if (lum < 0.2) return "dark";
  return "light";
}

/** 解析圆角长度为像素，百分比或极大值视为胶囊形。 */
function radiusPx(value: string): number | null {
  const first = value.trim().split(/\s+/)[0] ?? "";
  if (/^\d*\.?\d+%$/.test(first)) return parseFloat(first) >= 25 ? 9999 : parseFloat(first) * 2;
  const m = /^(\d*\.?\d+)(px|rem|em)?$/.exec(first);
  if (!m) return null;
  return parseFloat(m[1]) * (m[2] === "rem" || m[2] === "em" ? 16 : 1);
}

/**
 * 分析参考页的视觉 Token、字体、版式变体、导航类别与区块类别。
 * 网页文字只用于分类判断，返回的设计参数中不包含任何第三方文案。
 */
export function analyzeReferencePage(html: string, cssTexts: string[] = []): ReferencePageAnalysis {
  const tokenSources: Record<string, string> = {
    primaryColor: "default", accentColor: "default", surfaceColor: "default", textColor: "default",
    headingFont: "default", bodyFont: "default", radius: "default", headerStyle: "default",
    heroVariant: "default", cardStyle: "default",
  };
  const tokens: DesignTokens = { ...DEFAULT_REFERENCE_TOKENS };
  const externalCss = cssTexts.filter((t) => typeof t === "string" && t.length > 0);
  if (!html.trim() && !externalCss.length) {
    return {
      designTokens: tokens, tokenSources, colorEvidence: [], fonts: [], navKinds: [], sections: [],
      stylesheets: { inline: 0, external: 0 },
    };
  }

  const { markup, styles } = prepareMarkup(html);
  // 真实页面常有未闭合标签（截断后也必然存在），不开启该选项时解析器会丢弃 body 等外层容器。
  const root = parse(markup, { comment: false, blockTextElements: {}, parseNoneClosedTags: true });
  const dom = indexDom(root);
  // 静态层叠：外链样式在前、页内 <style> 在后，与常见页面的加载顺序一致。
  const cascadeAll = html.trim() ? new StyleCascade([...externalCss, ...styles].map((css) => css.slice(0, MAX_CSS_SOURCE))) : null;
  const cascade = cascadeAll && cascadeAll.ruleCount >= 30 ? cascadeAll : null;
  dom.header = html.trim() ? pickHeader(root, dom) : null;
  const header = dom.header;
  const sectionEls = html.trim() ? pickContentSections(root, dom, cascade) : [];
  const sections: ReferenceSectionInsight[] = sectionEls.map((el, index) => {
    const { pattern, heading } = classifySection(el, index);
    const mapping = SECTION_PATTERN_BLOCKS[pattern];
    return { pattern, heading, blockType: mapping.blockType, suggestedBlockName: mapping.suggestedBlockName };
  });
  const heroIndex = sections.findIndex((s) => s.pattern === "hero");
  const heroEl = heroIndex >= 0 ? sectionEls[heroIndex] : null;
  const navKinds = html.trim() ? extractNavKinds(dom, cascade) : [];

  const headerTokens = new Set<string>();
  const heroTokens = new Set<string>();
  for (const [el, set] of [[header, headerTokens], [heroEl, heroTokens]] as const) {
    if (!el) continue;
    const id = el.getAttribute("id");
    if (id) set.add("#" + id.toLowerCase());
    for (const cls of (el.getAttribute("class") ?? "").split(/\s+/)) if (cls) set.add("." + cls.toLowerCase());
  }

  // 遍历 DOM：收集 style 属性、meta、Google Fonts 链接与工具类；<style> 内容已在预处理阶段取出。
  const decls: Declaration[] = [];
  let cssBudget = MAX_CSS_TOTAL;
  const inlineSheets = styles.length;
  let themeColor: string | null = null;
  const googleFonts: string[] = [];
  const twColors: Array<{ kind: ColorKind; rgb: Rgb; weight: number }> = [];
  const radii: number[] = [];
  let elevated = 0;
  let bordered = 0;
  let cardRules = 0;
  const headerBg = new Map<string, number>();
  const stack: Array<{ el: HTMLElement; inHeader: boolean }> = [{ el: root, inHeader: false }];
  while (stack.length) {
    const { el, inHeader } = stack.pop()!;
    const tag = tagOf(el);
    const isHeaderEl = el === header || (header !== null && el.parentNode === header);
    const nowInHeader = inHeader || el === header;
    if (tag === "meta" && !themeColor && (el.getAttribute("name") ?? "").toLowerCase() === "theme-color") {
      themeColor = (el.getAttribute("content") ?? "").trim() || null;
    }
    if (tag === "link") {
      const href = el.getAttribute("href") ?? "";
      if (/fonts\.googleapis\.com\/css2?\?/i.test(href)) googleFonts.push(...googleFontFamilies(href));
    }
    const classAttr = el.classNames;
    const classLower = classAttr.toLowerCase();
    const strong = tag === "button" || (classLower !== "" && /(?:^|[\s_-])(?:btn|button|cta)(?:$|[\s_-])/.test(classLower));
    const style = el.rawAttrs.includes("style") ? el.getAttribute("style") : undefined;
    if (style && decls.length < MAX_DECLARATIONS) {
      const before = decls.length;
      const context = `${tag}${el.id ? "#" + el.id.toLowerCase() : ""}${classLower ? "." + classLower.trim().split(/\s+/).join(".") : ""}${nowInHeader ? " header" : ""}`;
      parseInlineStyle(style, context, decls);
      if (isHeaderEl) {
        for (let i = before; i < decls.length; i++) {
          if (!decls[i].prop.startsWith("background")) continue;
          const m = decls[i].value.match(COLOR_TOKEN_RE);
          const rgb = m ? parseColor(m[0]) : null;
          if (rgb && rgb.a >= 0.5) bump(headerBg, toHex(rgb), 10);
        }
      }
    }
    if (classAttr) {
      const classes = classAttr.split(/\s+/).filter(Boolean);
      let hasShadow = false;
      let hasBorder = false;
      let hasRounded: number | null = null;
      let padded = false;
      for (const raw of classes.slice(0, 80)) {
        if (!TW_PREFIX_RE.test(raw)) continue;
        const variants = raw.split(":");
        const util = variants.pop() ?? "";
        if (variants.includes("dark")) continue;
        const variantFactor = variants.length ? 0.5 : 1;
        if (/^shadow(?:-(?:sm|md|lg|xl|2xl))?$/.test(util)) hasShadow = true;
        if (/^border(?:-[248])?$/.test(util)) hasBorder = true;
        if (/^p[xy]?-\d/.test(util)) padded = true;
        const rounded = TW_RADIUS_RE.exec(util);
        if (rounded) hasRounded = TW_RADIUS[rounded[1] ?? ""] ?? 4;
        const arbRadius = /^rounded-\[(\d+(?:\.\d+)?(?:px|rem))\]$/.exec(util);
        if (arbRadius) hasRounded = radiusPx(arbRadius[1]);
        let kind: string | null = null;
        let rgb: Rgb | null = null;
        const named = TW_COLOR_RE.exec(util);
        if (named) {
          const [hue, sat] = TW_HUES[named[2]];
          kind = named[1];
          rgb = hslToRgb({ h: hue, s: sat, l: TW_LIGHTNESS[named[3]] });
        } else {
          const arb = TW_ARBITRARY_RE.exec(util);
          if (arb) {
            kind = arb[1];
            rgb = parseColor(arb[2].replace(/_/g, " "));
          } else if (/^bg-(?:white|black)$/.test(util)) {
            kind = "bg";
            rgb = util === "bg-white" ? WHITE : { r: 0, g: 0, b: 0, a: 1 };
          }
        }
        if (!kind || !rgb) continue;
        const colorKind: ColorKind = ["bg", "from", "via", "to"].includes(kind) ? "bg" : kind === "text" ? "text" : ["fill", "stroke"].includes(kind) ? "fill" : "border";
        const weight = (strong ? 4 : tag === "a" || nowInHeader ? 2 : 1) * variantFactor;
        twColors.push({ kind: colorKind, rgb, weight });
        if (isHeaderEl && colorKind === "bg" && !variants.length) bump(headerBg, toHex(rgb), 10);
      }
      if (hasShadow) elevated += 1;
      else if (hasBorder && hasRounded !== null) bordered += 1;
      if (hasRounded !== null && (strong || (tag === "a" && padded) || hasShadow || hasBorder)) radii.push(hasRounded);
    }
    const kids = el.childNodes;
    for (let i = kids.length - 1; i >= 0; i--) {
      const child = kids[i];
      if (child instanceof HTMLElement) stack.push({ el: child, inHeader: nowInHeader });
    }
  }
  for (const css of [...styles, ...externalCss]) {
    if (cssBudget <= 0) break;
    const slice = css.slice(0, Math.min(MAX_CSS_SOURCE, cssBudget));
    cssBudget -= slice.length;
    parseCss(slice, decls);
    for (const m of slice.matchAll(/fonts\.googleapis\.com\/css2?\?[^"')\s]{1,500}/g)) googleFonts.push(...googleFontFamilies(m[0]));
  }

  // CSS 变量定义：用于解析 var() 引用并识别显式品牌色。
  const vars = new Map<string, string>();
  let explicitPrimary: { raw: string; rgb: Rgb; source: string } | null = null;
  let explicitAccent: { raw: string; rgb: Rgb } | null = null;
  if (themeColor) {
    const rgb = parseColor(themeColor);
    if (rgb && rgb.a >= 0.5) explicitPrimary = { raw: themeColor, rgb, source: "theme-color" };
  }
  for (const d of decls) {
    if (!d.prop.startsWith("--")) continue;
    if (!vars.has(d.prop)) vars.set(d.prop, d.value);
    const named = EXPLICIT_VAR_RE.exec(d.prop);
    if (!named) continue;
    const rgb = parseColor(d.value);
    if (!rgb || rgb.a < 0.5) continue;
    if (["accent", "secondary"].includes(named[1])) {
      if (!explicitAccent) explicitAccent = { raw: d.value, rgb };
    } else if (!explicitPrimary) {
      explicitPrimary = { raw: d.value, rgb, source: "css-variable" };
    }
  }
  /** 展开 var() 引用，最多三层，未定义时保留回退值。 */
  const resolveVars = (value: string): string => {
    let out = value;
    for (let depth = 0; depth < 3 && out.includes("var("); depth++) {
      out = out.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*))?\)/g, (_m, name: string, fallback?: string) => vars.get(name) ?? fallback ?? "");
    }
    return out;
  };

  const selectorCache = new Map<string, SelectorInfo>();
  /** 计算选择器上下文：按钮、链接、页眉、首屏、卡片等。 */
  const selectorInfo = (selector: string): SelectorInfo => {
    const cached = selectorCache.get(selector);
    if (cached) return cached;
    const info: SelectorInfo = { weight: 1, heading: false, body: false, header: false, hero: false, card: false, radiusTarget: false };
    for (const part of selector.split(",").slice(0, 20)) {
      const p = part.trim();
      if (!p) continue;
      const last = lastCompound(p);
      const simples = simpleSelectors(last);
      const classes = simples.filter((s) => s.startsWith(".")).map((s) => s.slice(1));
      const tag = simples[0] && /^[a-z][\w-]*$/.test(simples[0]) ? simples[0] : "";
      if (tag === "button" || classes.some((c) => /btn|button|cta|primary|brand|accent/.test(c)) || /\[type=["']?submit/.test(last)) {
        info.weight = Math.max(info.weight, 4);
      } else if (tag === "a" || /link|nav|menu|header|hero|banner|badge|tag|icon|highlight|active|hover/.test(p)) {
        info.weight = Math.max(info.weight, 2);
      }
      if (/^h[1-3]$/.test(tag) || classes.some((c) => /title|heading|headline|display/.test(c))) info.heading = true;
      if (/^(?:html|body|:root|p|main)$/.test(p)) info.body = true;
      if (/^(?:[\w.#-]+\s+)?(?:header|nav|[.#][\w-]*(?:header|navbar|topbar|masthead)[\w-]*)$/.test(p) ||
        simples.some((s) => headerTokens.has(s))) info.header = true;
      if (simples.some((s) => heroTokens.has(s))) info.hero = true;
      if (classes.some((c) => /^(?:[\w-]*-)?(?:card|tile|panel|box)(?:-(?:item|wrap|inner|box))?$/.test(c))) info.card = true;
      if (info.card || tag === "button" || classes.some((c) => /btn|button|cta/.test(c))) info.radiusTarget = true;
    }
    selectorCache.set(selector, info);
    return info;
  };

  const colors = new Map<string, ColorStat>();
  const tokenStats = new Map<string, ColorStat | null>();
  /** 取得颜色统计项，颜色派生属性只在首次出现时计算。 */
  const statFor = (rgb: Rgb): ColorStat => {
    const hex = toHex(rgb);
    let stat = colors.get(hex);
    if (!stat) {
      const { s, l } = rgbToHsl(rgb);
      const spread = Math.max(rgb.r, rgb.g, rgb.b) - Math.min(rgb.r, rgb.g, rgb.b);
      stat = {
        hex, rgb, brand: 0, lightBg: 0, darkText: 0,
        chromatic: isChromatic(rgb),
        lightSurface: l > 0.93 && Math.min(rgb.r, rgb.g, rgb.b) < 253,
        darkNeutral: (s < 0.35 || spread < 30) && contrast(rgb, WHITE) >= 7,
      };
      colors.set(hex, stat);
    }
    return stat;
  };
  /** 记录一次颜色出现及其品牌、浅色背景、深色正文权重。 */
  const recordStat = (stat: ColorStat, kind: ColorKind, weight: number, bodyText: boolean) => {
    if (stat.chromatic) stat.brand += weight * (kind === "bg" ? 1 : kind === "text" ? 0.8 : kind === "fill" ? 0.6 : 0.5);
    if (kind === "bg" && stat.lightSurface) stat.lightBg += 1;
    if (kind === "text" && stat.darkNeutral) stat.darkText += bodyText ? 3 : 1;
  };
  /** 解析 CSS 中的颜色字面量并缓存，透明度过低的颜色不计入。 */
  const statForToken = (token: string): ColorStat | null => {
    let stat = tokenStats.get(token);
    if (stat === undefined) {
      const rgb = parseColor(token);
      stat = rgb && rgb.a >= 0.4 ? statFor(rgb) : null;
      tokenStats.set(token, stat);
    }
    return stat;
  };

  const headingFonts = new Map<string, number>();
  const bodyFonts = new Map<string, number>();
  const generalFonts = new Map<string, number>();
  const cssRadii: number[] = [];
  let heroBanner = 0;
  let heroCentered = 0;
  for (const d of decls) {
    const info = d.inline ? selectorInfoInline(d.selector) : selectorInfo(d.selector);
    const { prop } = d;
    if (prop.startsWith("--")) {
      if (/font/.test(prop) && !/size|weight|line|height|spacing|style/.test(prop)) {
        const name = primaryFamily(d.value);
        if (name) bump(/head|display|title/.test(prop) ? headingFonts : /body|base|text|sans/.test(prop) ? bodyFonts : generalFonts, name, 2);
      }
      continue;
    }
    const kind: ColorKind | null =
      prop === "background" || prop === "background-color" || prop === "background-image" ? "bg" :
      prop === "color" ? "text" :
      prop === "fill" || prop === "stroke" ? "fill" :
      /^border(?:-(?:top|right|bottom|left))?(?:-color)?$/.test(prop) || prop === "outline-color" ? "border" : null;
    if (kind) {
      const value = d.value.includes("var(") ? resolveVars(d.value) : d.value;
      const found = /[#(]/.test(value) ? value.match(COLOR_TOKEN_RE) : null;
      if (found) {
        for (const token of found.slice(0, 4)) {
          const stat = statForToken(token);
          if (!stat) continue;
          recordStat(stat, kind, info.weight, info.body);
          if (kind === "bg" && info.header) bump(headerBg, stat.hex, d.inline ? 10 : 3);
        }
      } else if (kind === "bg" && info.header && /\b(?:white)\b/.test(value)) {
        bump(headerBg, "#ffffff", 3);
      }
      if (kind === "bg" && info.hero && /url\(|gradient\(/.test(d.value)) heroBanner += 2;
      if (kind === "border" && info.card && !/^(?:none|0|0px)\b/.test(d.value)) bordered += 2;
    }
    if (prop === "font-family" || (prop === "font" && /,|['"]/.test(d.value))) {
      const value = prop === "font" ? d.value.replace(/^.*?\d(?:px|em|rem|%|pt)(?:\/\S+)?\s+/, "") : d.value;
      const name = primaryFamily(value);
      if (name) bump(info.heading ? headingFonts : info.body ? bodyFonts : generalFonts, name, info.heading || info.body ? 3 : 1);
    }
    if ((prop === "border-radius" || /^border-(?:top|bottom)-(?:left|right)-radius$/.test(prop)) && info.radiusTarget) {
      const px = radiusPx(d.value);
      if (px !== null) cssRadii.push(px);
    }
    if (prop === "box-shadow" && info.card) {
      cardRules++;
      if (!/^none\b/.test(d.value)) elevated += 2;
    }
    if (info.card && (prop === "background" || prop === "background-color" || prop === "padding")) cardRules++;
    if (info.hero && prop === "text-align" && d.value.startsWith("center")) heroCentered += 2;
    if (info.hero && prop === "background-size" && /cover/.test(d.value)) heroBanner += 1;
  }
  for (const c of twColors) if (c.rgb.a >= 0.4) recordStat(statFor(c.rgb), c.kind, c.weight, false);

  // 色彩聚类：相近色相与亮度的颜色合并评分，代表色取单项分最高者。
  const brandStats = [...colors.values()].filter((c) => c.brand > 0).sort((a, b) => b.brand - a.brand);
  const clusters: Array<{ rep: ColorStat; score: number }> = [];
  for (const stat of brandStats) {
    const hsl = rgbToHsl(stat.rgb);
    const home = clusters.find((cl) => {
      const rh = rgbToHsl(cl.rep.rgb);
      return hueDistance(cl.rep.rgb, stat.rgb) < 12 && Math.abs(rh.l - hsl.l) < 0.2 && Math.abs(rh.s - hsl.s) < 0.35;
    });
    if (home) home.score += stat.brand;
    else clusters.push({ rep: stat, score: stat.brand });
  }
  clusters.sort((a, b) => b.score - a.score);

  const rendered = cascade ? renderedEvidence(root, dom, cascade, heroEl ?? sectionEls[0] ?? null) : null;

  /** 显式颜色可直接通过对比度检查时原样返回，否则规范化为 #rrggbb。 */
  const passThrough = (raw: string, rgb: Rgb) => (/^#[0-9a-fA-F]{6}$/.test(raw.trim()) ? raw.trim() : toHex(rgb));
  const evidence: ReferenceInsights["colorEvidence"] = [];
  let brand: Rgb | null = null;
  // 渲染后的按钮、链接与页眉底色比变量名更可靠，优先采用。
  if (rendered?.brand) {
    brand = rendered.brand;
    tokens.primaryColor = toHex(darkenToContrast(brand, 4.5));
    tokenSources.primaryColor = "cascade";
  }
  if (explicitPrimary && !brand) {
    if (contrast(explicitPrimary.rgb, WHITE) >= 4.5) {
      tokens.primaryColor = passThrough(explicitPrimary.raw, explicitPrimary.rgb);
      brand = explicitPrimary.rgb;
      tokenSources.primaryColor = explicitPrimary.source;
    } else if (isChromatic(explicitPrimary.rgb)) {
      tokens.primaryColor = toHex(darkenToContrast(explicitPrimary.rgb, 4.5));
      brand = explicitPrimary.rgb;
      tokenSources.primaryColor = explicitPrimary.source;
    }
  }
  if (!brand && clusters.length) {
    brand = clusters[0].rep.rgb;
    tokens.primaryColor = toHex(darkenToContrast(brand, 4.5));
    tokenSources.primaryColor = "css-frequency";
  }
  if (brand) evidence.push({ color: toHex(brand), role: "primary", score: round(clusters.find((c) => toHex(c.rep.rgb) === toHex(brand!))?.score ?? 100) });

  const brandChromatic = brand !== null && isChromatic(brand);
  let accent: Rgb | null = null;
  if (explicitAccent && (contrast(explicitAccent.rgb, WHITE) >= 3 || isChromatic(explicitAccent.rgb))) {
    accent = explicitAccent.rgb;
    tokens.accentColor = contrast(accent, WHITE) >= 3 ? passThrough(explicitAccent.raw, accent) : toHex(darkenToContrast(accent, 3));
    tokenSources.accentColor = "css-variable";
  } else {
    const top = clusters[0]?.score ?? 0;
    const second = clusters.find((cl) =>
      cl.score >= top * 0.08 && (brandChromatic ? hueDistance(cl.rep.rgb, brand!) >= 25 : toHex(cl.rep.rgb) !== toHex(brand ?? WHITE)));
    if (second) {
      accent = second.rep.rgb;
      tokens.accentColor = toHex(darkenToContrast(accent, 3));
      tokenSources.accentColor = "css-frequency";
    } else if (brandChromatic) {
      accent = brand;
      tokens.accentColor = toHex(darkenToContrast(brand!, 3));
      tokenSources.accentColor = "brand";
    }
  }
  if (accent) evidence.push({ color: toHex(accent), role: "accent", score: round(clusters.find((c) => toHex(c.rep.rgb) === toHex(accent!))?.score ?? 0) });

  const surface = [...colors.values()].filter((c) => c.lightBg > 0).sort((a, b) => b.lightBg - a.lightBg)[0];
  if (surface) {
    tokens.surfaceColor = surface.hex;
    tokenSources.surfaceColor = "css-frequency";
    evidence.push({ color: surface.hex, role: "surface", score: surface.lightBg });
  } else if (brandChromatic) {
    const hsl = rgbToHsl(brand!);
    tokens.surfaceColor = toHex(hslToRgb({ h: hsl.h, s: Math.min(hsl.s, 0.6), l: 0.97 }));
    tokenSources.surfaceColor = "brand-tint";
  }
  const text = [...colors.values()].filter((c) => c.darkText > 0).sort((a, b) => b.darkText - a.darkText)[0];
  if (rendered?.textColor) {
    tokens.textColor = toHex(rendered.textColor);
    tokenSources.textColor = "cascade";
    evidence.push({ color: tokens.textColor, role: "text", score: 100 });
  } else if (text) {
    tokens.textColor = text.hex;
    tokenSources.textColor = "css-frequency";
    evidence.push({ color: text.hex, role: "text", score: text.darkText });
  }
  for (const cl of clusters) {
    if (evidence.length >= 12) break;
    const hex = toHex(cl.rep.rgb);
    if (!evidence.some((e) => e.color === hex)) evidence.push({ color: hex, role: "other", score: round(cl.score) });
  }

  // 字体：标题、正文选择器优先，其次全局声明与 Google Fonts 链接顺序。
  const google = [...new Map(googleFonts.map((f) => [f.toLowerCase(), f])).values()];
  const bodyPick = topKey(bodyFonts) ?? topKey(generalFonts);
  const headingPick = topKey(headingFonts) ?? bodyPick;
  if (headingPick) {
    tokens.headingFont = headingPick;
    tokenSources.headingFont = "css";
  } else if (google.length) {
    tokens.headingFont = google[0];
    tokenSources.headingFont = "google-fonts";
  }
  if (bodyPick) {
    tokens.bodyFont = bodyPick;
    tokenSources.bodyFont = "css";
  } else if (google.length) {
    tokens.bodyFont = google[1] ?? google[0];
    tokenSources.bodyFont = "google-fonts";
  } else if (headingPick) {
    tokens.bodyFont = headingPick;
    tokenSources.bodyFont = "css";
  }
  if (rendered?.headingFont) {
    tokens.headingFont = rendered.headingFont;
    tokenSources.headingFont = "cascade";
  }
  if (rendered?.bodyFont) {
    tokens.bodyFont = rendered.bodyFont;
    tokenSources.bodyFont = "cascade";
  }
  const fontScores = new Map<string, number>();
  for (const f of [rendered?.headingFont, rendered?.bodyFont]) if (f && f !== "system-ui") bump(fontScores, f, 1000);
  for (const map of [headingFonts, bodyFonts, generalFonts]) for (const [k, v] of map) bump(fontScores, k, v);
  for (const f of google) bump(fontScores, f, 1);
  const fonts = [...fontScores.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k)
    .filter((f, i, all) => all.findIndex((x) => x.toLowerCase() === f.toLowerCase()) === i).slice(0, 6);

  // 圆角：取按钮与卡片圆角中位数。
  const allRadii = [...cssRadii, ...radii].sort((a, b) => a - b);
  if (allRadii.length) {
    const median = allRadii[Math.floor(allRadii.length / 2)];
    tokens.radius = median < 3 ? "sharp" : median <= 10 ? "soft" : "round";
    tokenSources.radius = "css";
  }
  if (rendered?.radius != null) {
    tokens.radius = rendered.radius < 3 ? "sharp" : rendered.radius < 12 ? "soft" : "round";
    tokenSources.radius = "cascade";
  }

  const headerPick = topKey(headerBg);
  if (headerPick) {
    tokens.headerStyle = headerStyleOf(parseColor(headerPick) ?? WHITE);
    tokenSources.headerStyle = "css";
  }
  if (rendered?.headerStyle) {
    tokens.headerStyle = rendered.headerStyle;
    tokenSources.headerStyle = "cascade";
  }

  if (heroEl) {
    const heroStyle = (heroEl.getAttribute("style") ?? "").toLowerCase();
    const heroClass = attrSignal(heroEl);
    if (/background[^;]*url\(/.test(heroStyle) || /\bbg (?:cover|\[url)/.test(heroClass) || /\b(?:slider|carousel|swiper)\b/.test(heroClass)) heroBanner += 3;
    if (heroEl.querySelector("video, [class*=overlay], [class*=bg-cover], [class*=swiper], [class*=carousel]")) heroBanner += 2;
    if (/\bbanner\b/.test(heroClass) && heroEl.querySelector("img") && !heroEl.querySelector("h1 ~ img, p ~ img")) heroBanner += 2;
    const img = heroEl.querySelector("img");
    if (img && /\b(?:absolute|object-cover)\b/.test(img.getAttribute("class") ?? "") && /\binset-0\b/.test(img.getAttribute("class") ?? "")) heroBanner += 2;
    if (/text-align:\s*center/.test(heroStyle) || /\btext center\b/.test(heroClass)) heroCentered += 3;
    for (const child of heroEl.children.slice(0, 4)) {
      if (/\btext-center\b/.test(child.getAttribute("class") ?? "") || /text-align:\s*center/i.test(child.getAttribute("style") ?? "")) heroCentered += 2;
      for (const grand of child.children.slice(0, 4)) if (/\btext-center\b/.test(grand.getAttribute("class") ?? "")) heroCentered += 1;
    }
    tokens.heroVariant = heroBanner >= 2 ? "banner" : heroCentered >= 2 ? "centered" : "split";
    tokenSources.heroVariant = heroBanner >= 2 || heroCentered >= 2 ? "css" : "markup";
  }

  if (elevated > 0 || bordered > 0) {
    tokens.cardStyle = elevated > bordered ? "elevated" : "bordered";
    tokenSources.cardStyle = "css";
  } else if (cardRules > 0) {
    tokens.cardStyle = "flat";
    tokenSources.cardStyle = "css";
  }
  if (rendered?.cardStyle) {
    tokens.cardStyle = rendered.cardStyle;
    tokenSources.cardStyle = "cascade";
  }
  if (rendered?.heroVariant) {
    tokens.heroVariant = rendered.heroVariant;
    tokenSources.heroVariant = "cascade";
  }

  // 根据参考站提取出的字体、圆角与背景明暗，推断多维视觉表现令牌。
  if (/serif|playfair|merriweather|lora|georgia|times|宋|明/i.test(tokens.headingFont) && !/sans/i.test(tokens.headingFont)) {
    tokens.typographyMood = "editorial-serif";
    tokenSources.typographyMood = "inferred-font";
  } else if (/mono|jetbrains|ibm plex|space grotesk/i.test(tokens.headingFont)) {
    tokens.typographyMood = "technical-mono";
    tokenSources.typographyMood = "inferred-font";
  }
  if (tokens.radius === "round") {
    tokens.buttonStyle = "pill";
    tokenSources.buttonStyle = "inferred-radius";
  } else if (tokens.radius === "sharp") {
    tokens.buttonStyle = "outline-mono";
    tokenSources.buttonStyle = "inferred-radius";
  }
  const surfaceRgb = parseColor(tokens.surfaceColor);
  if (surfaceRgb) {
    const surfaceHsl = rgbToHsl(surfaceRgb);
    if (surfaceHsl.l < 0.22) {
      tokens.surfaceMood = "dark-tech";
      tokenSources.surfaceMood = "inferred-surface";
    } else if (surfaceHsl.h >= 20 && surfaceHsl.h <= 55 && surfaceHsl.s >= 0.12 && surfaceHsl.l >= 0.88) {
      tokens.surfaceMood = "warm-editorial";
      tokenSources.surfaceMood = "inferred-surface";
    }
  }

  // 根据参考站页眉与页脚结构特征推导多骨架壳体布局（仅在识别出明确信号时设置）。
  const headerNode = root.querySelector("header, [role=banner], .header, #header");
  if (headerNode) {
    const hHtml = headerNode.innerHTML.toLowerCase();
    const hasTopUtility =
      Boolean(headerNode.querySelector("[class*=top-bar], [class*=topbar], [class*=utility]")) ||
      (/(?:mailto:|tel:|whatsapp)/i.test(hHtml) && headerNode.querySelectorAll("nav").length >= 1);
    const hasCenteredBrand =
      /\b(?:justify-center|text-center|logo-center|centered)\b/i.test(attrSignal(headerNode));
    if (hasTopUtility) {
      tokens.headerLayout = "utility-industrial";
      tokenSources.headerLayout = "markup";
    } else if (hasCenteredBrand || tokens.typographyMood === "editorial-serif") {
      tokens.headerLayout = "centered-editorial";
      tokenSources.headerLayout = "markup";
    } else if (tokens.surfaceMood === "dark-tech") {
      tokens.headerLayout = "split-enterprise";
      tokenSources.headerLayout = "inferred-surface";
    } else if (tokens.headerStyle === "light" && tokens.radius === "round") {
      tokens.headerLayout = "clean-floating";
      tokenSources.headerLayout = "inferred-radius";
    }
  }
  const footerNode = root.querySelector("footer, [role=contentinfo], .footer, #footer");
  if (footerNode) {
    const footerCols = footerNode.querySelectorAll("ul, [class*=col]").length;
    const hasFooterCta = Boolean(footerNode.querySelector("a[class*=btn], button, [class*=cta]"));
    if (hasFooterCta) {
      tokens.footerLayout = "cta-banded";
      tokenSources.footerLayout = "markup";
    } else if (footerCols >= 4) {
      tokens.footerLayout = "enterprise-4col";
      tokenSources.footerLayout = "markup";
    } else if (tokens.typographyMood === "editorial-serif" || footerCols <= 1) {
      tokens.footerLayout = "minimal-editorial";
      tokenSources.footerLayout = "markup";
    }
  }

  return {
    designTokens: tokens,
    tokenSources,
    colorEvidence: evidence.slice(0, 12),
    fonts,
    navKinds,
    sections,
    stylesheets: { inline: inlineSheets, external: externalCss.length },
  };
}

interface RenderedEvidence {
  bodyFont: string | null;
  headingFont: string | null;
  textColor: Rgb | null;
  radius: number | null;
  brand: Rgb | null;
  headerStyle: DesignTokens["headerStyle"] | null;
  cardStyle: DesignTokens["cardStyle"] | null;
  heroVariant: DesignTokens["heroVariant"] | null;
}

const NAMED_COLORS: Record<string, Rgb> = { white: WHITE, black: { r: 0, g: 0, b: 0, a: 1 }, transparent: { r: 0, g: 0, b: 0, a: 0 } };

/** 从计算后的背景或颜色值中取第一个颜色。 */
function colorOf(value: string | undefined): Rgb | null {
  if (!value) return null;
  const token = value.match(COLOR_TOKEN_RE)?.[0];
  if (token) return parseColor(token);
  const named = /\b(white|black|transparent)\b/i.exec(value)?.[1]?.toLowerCase();
  return named ? NAMED_COLORS[named] : null;
}

/** 从计算后的 font-family 取实际生效的首个字体；系统字体栈记为 system-ui。 */
function renderedFamily(value: string | undefined): string | null {
  if (!value) return null;
  for (const raw of value.split(",")) {
    const family = raw.trim().replace(/^['"]|['"]$/g, "").trim();
    const lower = family.toLowerCase();
    if (!family || ICON_FONT_RE.test(lower)) continue;
    if (SYSTEM_STACK_START.has(lower)) return "system-ui";
    if (/^(?:serif|sans-serif|monospace|cursive|fantasy|emoji|math|inherit|initial|unset)$/.test(lower)) return null;
    const name = cleanFontName(family, true);
    if (name) return name;
  }
  return null;
}

/** 出现次数最多的值。 */
function modeOf<T>(values: T[], key: (v: T) => string = String): T | null {
  const counts = new Map<string, { value: T; n: number }>();
  for (const v of values) {
    const k = key(v);
    const entry = counts.get(k);
    if (entry) entry.n++;
    else counts.set(k, { value: v, n: 1 });
  }
  let best: { value: T; n: number } | null = null;
  for (const entry of counts.values()) if (!best || entry.n > best.n) best = entry;
  return best?.value ?? null;
}

/** 元素是否位于页眉、导航或页脚内。 */
function inChrome(el: HTMLElement): boolean {
  for (let node: HTMLElement | null = el; node; node = node.parentNode as HTMLElement | null) {
    const tag = tagOf(node);
    if (tag === "header" || tag === "nav" || tag === "footer") return true;
    if (tag === "body" || tag === "html") return false;
  }
  return false;
}

/** 按静态层叠结果读取关键元素的计算样式，作为设计 Token 的首选证据。 */
function renderedEvidence(root: HTMLElement, dom: DomIndex, cascade: StyleCascade, heroEl: HTMLElement | null): RenderedEvidence {
  const visible = (el: HTMLElement) => !cascade.style(el).hidden;
  const pick = (selector: string, limit: number, filter: (el: HTMLElement) => boolean) => {
    const out: HTMLElement[] = [];
    for (const el of root.querySelectorAll(selector)) {
      if (out.length >= limit) break;
      if (filter(el) && visible(el)) out.push(el);
    }
    return out;
  };
  const textLength = (el: HTMLElement) => el.text.replace(/\s+/g, " ").trim().length;

  const headings = pick("h1, h2, h3", 16, (el) => !inChrome(el));
  const paras = pick("p, li", 40, (el) => !inChrome(el) && textLength(el) > 20);
  const headingFont = modeOf(headings.map((el) => renderedFamily(cascade.style(el).values.font)).filter((f): f is string => !!f));
  const bodyFont = modeOf(paras.map((el) => renderedFamily(cascade.style(el).values.font)).filter((f): f is string => !!f)) ??
    renderedFamily(dom.body ? cascade.style(dom.body).values.font : undefined);
  const textColors = paras.map((el) => colorOf(cascade.style(el).values.color)).filter((c): c is Rgb => !!c && c.a >= 0.5 && contrast(c, WHITE) >= 3);
  const bodyColor = dom.body ? colorOf(cascade.style(dom.body).values.color) : null;
  const textColor = modeOf(textColors, toHex) ?? (bodyColor && contrast(bodyColor, WHITE) >= 3 ? bodyColor : null);

  const buttons = pick("button, input[type=submit], a[class*=btn], [class*=btn], [class*=button]", 200, () => true);
  const radii = buttons.map((el) => {
    const value = cascade.style(el).values.radius;
    return value === undefined ? 0 : radiusPx(value);
  }).filter((v): v is number => v !== null).sort((a, b) => a - b);
  const radius = radii.length >= 2 ? radii[Math.floor(radii.length / 2)] : null;

  const brandVotes: Array<{ rgb: Rgb; weight: number }> = [];
  for (const el of buttons) {
    const bg = colorOf(cascade.style(el).values.bg);
    if (bg && bg.a >= 0.5 && isChromatic(bg)) brandVotes.push({ rgb: bg, weight: /primary|cta|main/.test(attrSignal(el)) ? 5 : 3 });
  }
  for (const el of pick("a", 300, (a) => !inChrome(a))) {
    const own = cascade.style(el).values.color;
    const parent = el.parentNode as HTMLElement | null;
    if (!own || (parent && cascade.style(parent).values.color === own)) continue;
    const c = colorOf(own);
    if (c && c.a >= 0.5 && isChromatic(c)) brandVotes.push({ rgb: c, weight: 1 });
  }

  let headerStyle: RenderedEvidence["headerStyle"] = null;
  if (dom.header && visible(dom.header)) {
    const solid = (el: HTMLElement) => {
      const c = colorOf(cascade.style(el).values.bg);
      return c && c.a >= 0.5 ? c : null;
    };
    let bg = solid(dom.header);
    for (const child of bg ? [] : dom.header.children.slice(0, 3)) {
      bg = solid(child) ?? child.children.slice(0, 2).map(solid).find((c): c is Rgb => !!c) ?? null;
      if (bg) break;
    }
    const position = cascade.style(dom.header).values.position ?? "";
    if (!bg && /absolute|fixed/.test(position)) {
      const link = dom.header.querySelector("a");
      const c = colorOf((link ? cascade.style(link) : cascade.style(dom.header)).values.color);
      headerStyle = c && rgbToHsl(c).l > 0.7 ? "dark" : "light";
    } else {
      for (let node = dom.header.parentNode as HTMLElement | null; !bg && node && tagOf(node) !== "html"; node = node.parentNode as HTMLElement | null) bg = solid(node);
      headerStyle = headerStyleOf(bg ?? WHITE);
    }
    if (headerStyle === "brand") brandVotes.push({ rgb: bg!, weight: 4 });
  }

  const brandClusters: Array<{ rgb: Rgb; weight: number; n: number }> = [];
  for (const vote of brandVotes) {
    const l = rgbToHsl(vote.rgb).l;
    const home = brandClusters.find((c) => hueDistance(c.rgb, vote.rgb) < 14 && Math.abs(rgbToHsl(c.rgb).l - l) < 0.18);
    if (home) {
      home.weight += vote.weight;
      home.n++;
    } else brandClusters.push({ rgb: vote.rgb, weight: vote.weight, n: 1 });
  }
  brandClusters.sort((a, b) => b.weight - a.weight);
  const brand = brandClusters[0] && brandClusters[0].weight >= 6 && brandClusters[0].n >= 2 ? brandClusters[0].rgb : null;

  const cards = pick("[class*=card], [class*=tile], [class*=item]", 80,
    (el) => !inChrome(el) && !!el.querySelector("img, picture, h2, h3, h4") && textLength(el) < 800);
  let cardStyle: RenderedEvidence["cardStyle"] = null;
  if (cards.length >= 3) {
    const shadow = cards.filter((el) => /\S/.test(cascade.style(el).values.shadow ?? "") && !/^none\b/.test(cascade.style(el).values.shadow ?? "")).length;
    const border = cards.filter((el) => borderVisible(cascade.style(el).values.border)).length;
    cardStyle = shadow >= cards.length / 3 ? "elevated" : border >= cards.length / 3 ? "bordered" : "flat";
  }

  let heroVariant: RenderedEvidence["heroVariant"] = null;
  if (heroEl) {
    const subtree = heroEl.querySelectorAll("*").slice(0, 400);
    const carousel = [heroEl, ...subtree].some((el) => /\b(?:carousel|swiper|slider|slick|owl|banner|kv|slideshow)\b/.test(attrSignal(el)));
    const video = heroEl.querySelector("video") !== null;
    const bgImage = [heroEl, ...subtree.slice(0, 60)].some((el) => /url\(|gradient\(/i.test(cascade.style(el).values.bgimg ?? ""));
    const heading = heroEl.querySelector("h1, h2");
    const media = heroEl.querySelector("img, picture");
    const centered = heading ? cascade.style(heading).values["text-align"] === "center" : false;
    heroVariant = carousel || video || bgImage || (media && !heading) ? "banner" : centered ? "centered" : media ? "split" : "centered";
  }

  return { bodyFont, headingFont, textColor, radius, brand, headerStyle, cardStyle, heroVariant };
}
/** style 属性的上下文串是「标签#id.类名 header」形式，直接按元素语义计算权重。 */
function selectorInfoInline(context: string): SelectorInfo {
  const strong = /^button\b/.test(context) || /\.(?:[\w-]*[-_])?(?:btn|button|cta)\b/.test(context);
  return {
    weight: strong ? 4 : /^a\b/.test(context) || context.endsWith(" header") ? 2 : 1,
    heading: /^h[1-3]\b/.test(context),
    body: /^(?:body|html|p)\b/.test(context),
    header: false,
    hero: false,
    card: /\.(?:[\w-]*-)?(?:card|tile|panel|box)\b/.test(context),
    radiusTarget: strong || /\.(?:[\w-]*-)?(?:card|tile|panel|box)\b/.test(context),
  };
}

/** 证据分数保留两位小数。 */
function round(value: number): number {
  return Math.round(value * 100) / 100;
}

// ============================================================================
// EXEC-05：6 大 B2B 垂直行业离线预设、WCAG AA 自动校准与 Playwright 渲染态 Design DNA 提取器
// ============================================================================

/** SiteForge 离线固化的 6 大 B2B 垂直行业枚举。 */
export const B2B_INDUSTRY_VERTICALS = [
  "industrial-sensors",
  "valves-fluid-heavy",
  "optics-semiconductor",
  "medical-cleanroom",
  "apparel-odm",
  "new-energy-power",
] as const;

export type B2bIndustryVertical = (typeof B2B_INDUSTRY_VERTICALS)[number];

/** W3C DTCG 颜色 Token 节点结构（含 OKLCH 与 WCAG AA 核验扩展元数据）。 */
export interface DtcgColorToken {
  $type: "color";
  $value: string;
  $description: string;
  $extensions: {
    siteforge: {
      hex: string;
      contrastOnWhite: number;
      contrastOnSurface: number;
      contrastOnCanvas?: number;
    };
  };
}

/** W3C DTCG 字体与维度 Token 节点结构。 */
export interface DtcgPrimitiveToken<TType extends string, TValue> {
  $type: TType;
  $value: TValue;
  $description: string;
}

/** 渲染态提取或离线预设产出的 W3C DTCG 语义令牌集合。 */
export interface DesignDnaDtcgTokens {
  color: {
    primary: DtcgColorToken;
    accent: DtcgColorToken;
    support: DtcgColorToken;
    surface: DtcgColorToken;
    canvas: DtcgColorToken;
    ink: DtcgColorToken;
    mutedInk: DtcgColorToken;
    border: DtcgColorToken;
  };
  typography: {
    headingFamily: DtcgPrimitiveToken<"fontFamily", string[]>;
    bodyFamily: DtcgPrimitiveToken<"fontFamily", string[]>;
    monoFamily: DtcgPrimitiveToken<"fontFamily", string[]>;
    h1Size: DtcgPrimitiveToken<"dimension", string>;
    h2Size: DtcgPrimitiveToken<"dimension", string>;
    bodySize: DtcgPrimitiveToken<"dimension", string>;
    h1LineHeight: DtcgPrimitiveToken<"number", number>;
    bodyLineHeight: DtcgPrimitiveToken<"number", number>;
  };
  dimension: {
    radiusCard: DtcgPrimitiveToken<"dimension", string>;
    radiusButton: DtcgPrimitiveToken<"dimension", string>;
    heroSplitLeftPercent: DtcgPrimitiveToken<"number", number>;
    heroSplitRightPercent: DtcgPrimitiveToken<"number", number>;
  };
}

/** 单级排版计算指标（字族、计算字号、行高、字重与字距）。 */
export interface TypographyMetric {
  fontFamily: string;
  fontSizePx: number;
  lineHeightPx: number;
  lineHeightRatio: number;
  fontWeight: string;
  letterSpacingPx: number;
}

/** 首屏几何分栏指标（仅含比例与像素盒尺寸，不含任何文案）。 */
export interface HeroGeometryMetric {
  layout: "split" | "banner" | "centered";
  splitRatio: string;
  leftPercent: number;
  rightPercent: number;
  heroHeightPx: number;
  viewportCoverage: number;
}

/** 按钮与卡片圆角计算指标。 */
export interface RadiusMetrics {
  buttonRadiusPx: number;
  cardRadiusPx: number;
  token: DesignTokens["radius"];
}

/** WCAG 2.1 AA 对比度自动校准结果报告。 */
export interface WcagCalibrationReport {
  aaCompliant: boolean;
  inkOnSurfaceRatio: number;
  primaryOnWhiteRatio: number;
  accentOnWhiteRatio: number;
  primaryOnSurfaceRatio: number;
  accentOnSurfaceRatio: number;
  adjustments: string[];
}

/** 触发离线行业先验回退的标准原因码。 */
export type DesignDnaFallbackReason =
  | "http-403"
  | "bot-challenge"
  | "captcha"
  | "timeout"
  | "browser-unavailable"
  | "invalid-url"
  | "navigation-error";

/** 结构化 design.json 输出契约（零参考站第三方文案）。 */
export interface DesignDnaJson {
  schemaVersion: 1;
  sourceMode: "playwright-computed" | "static-html-css" | "offline-preset";
  fallbackTriggered: boolean;
  fallbackReason?: DesignDnaFallbackReason;
  industryVertical: B2bIndustryVertical;
  designTokens: DesignTokens;
  dtcgTokens: DesignDnaDtcgTokens;
  typographyMetrics: {
    h1: TypographyMetric;
    h2: TypographyMetric;
    body: TypographyMetric;
  };
  radiusMetrics: RadiusMetrics;
  heroGeometry: HeroGeometryMetric;
  wcagReport: WcagCalibrationReport;
  extractedAt: string;
}

/** 参考站 Design DNA 提取完整返回值（同时产出结构化 design.json 与精简 DESIGN.md）。 */
export interface ReferenceDesignDnaResult {
  designJson: DesignDnaJson;
  designMarkdown: string;
  sourceMode: DesignDnaJson["sourceMode"];
  fallbackTriggered: boolean;
  fallbackReason?: DesignDnaFallbackReason;
  industryVertical: B2bIndustryVertical;
  elapsedMs: number;
}

/** 离线行业视觉先验数据结构。 */
export interface OfflineIndustryDesignPreset {
  vertical: B2bIndustryVertical;
  label: string;
  presetFileName: string;
  designTokens: DesignTokens;
  supportHex: string;
  canvasHex: string;
  mutedInkHex: string;
  borderHex: string;
  monoFont: string;
  typographyMetrics: DesignDnaJson["typographyMetrics"];
  radiusMetrics: RadiusMetrics;
  heroGeometry: HeroGeometryMetric;
  antiSlopRules: readonly string[];
}

/** 反爬网关/人机校验探测结果。 */
export interface BotGateDetectionResult {
  blocked: boolean;
  reason?: "http-403" | "bot-challenge" | "captcha";
  detail?: string;
}

/** 从浏览器 getComputedStyle 采回的纯数值/色值快照（严禁回传任何页面正文或标题文案）。 */
export interface PlaywrightComputedSnapshot {
  backgroundHex: string | null;
  canvasHex: string | null;
  inkHex: string | null;
  primaryHex: string | null;
  accentHex: string | null;
  headerBgHex: string | null;
  h1: TypographyMetric | null;
  h2: TypographyMetric | null;
  body: TypographyMetric | null;
  buttonRadiusPx: number | null;
  cardRadiusPx: number | null;
  cardHasShadow: boolean;
  cardHasBorder: boolean;
  heroGeometry: HeroGeometryMetric | null;
  botGateBlocked: boolean;
  captchaDetected: boolean;
}

/** Playwright 最小结构化适配接口，避免引入 any。 */
interface PlaywrightPageResponseLike {
  status(): number;
  headers(): Record<string, string>;
}

interface PlaywrightPageLike {
  goto(
    url: string,
    options?: { waitUntil?: "load" | "domcontentloaded" | "networkidle" | "commit"; timeout?: number }
  ): Promise<PlaywrightPageResponseLike | null>;
  evaluate<T>(pageFunction: string): Promise<T>;
  close(): Promise<void>;
}

interface PlaywrightContextLike {
  addInitScript(script: string): Promise<void>;
  newPage(): Promise<PlaywrightPageLike>;
  close(): Promise<void>;
}

interface PlaywrightBrowserLike {
  newContext(options?: {
    viewport?: { width: number; height: number };
    serviceWorkers?: "allow" | "block";
    acceptDownloads?: boolean;
  }): Promise<PlaywrightContextLike>;
  close(): Promise<void>;
}

interface PlaywrightLaunchOptionsLike {
  headless?: boolean;
  executablePath?: string;
  channel?: string;
  timeout?: number;
  args?: string[];
}

interface PlaywrightChromiumLike {
  launch(options?: PlaywrightLaunchOptionsLike): Promise<PlaywrightBrowserLike>;
}

/** 自定义浏览器启动钩子（供单测注入或复用外部浏览器实例）。 */
export type ReferenceBrowserLauncher = (options: {
  executablePath?: string;
  timeoutMs: number;
}) => Promise<PlaywrightBrowserLike>;

/** 参考站 Design DNA 提取器入参配置。 */
export interface ExtractReferenceDesignDnaOptions {
  /** 目标行业提示或子行业名称；遇到 403/反爬/超时时据此精准回退对应行业离线先验。 */
  industry?: string;
  subVertical?: string;
  keywords?: readonly string[];
  /** 导航与提取总超时上限（默认 5000ms）。 */
  timeoutMs?: number;
  /** 显式指定本机 Edge/Chrome 可执行文件路径。 */
  executablePath?: string;
  /** 显式指定离线 `.design.md` 预设目录。 */
  presetsDir?: string;
  /** 强制禁用浏览器，直接走静态 HTML/CSS 降级或离线预设。 */
  disableBrowser?: boolean;
  /** 浏览器不可用时的静态 HTML/CSS 降级输入。 */
  staticFallbackHtml?: string;
  staticFallbackCss?: string[];
  /** 可选自定义浏览器启动器（默认使用 playwright-core + 本机 Edge/Chrome 自动发现）。 */
  browserLauncher?: ReferenceBrowserLauncher;
}

const DEFAULT_EXTRACTION_TIMEOUT_MS = 5_000;

const VERTICAL_PATTERNS: ReadonlyArray<{ vertical: B2bIndustryVertical; pattern: RegExp }> = [
  {
    vertical: "valves-fluid-heavy",
    pattern: /\b(?:valves?|ball[\s-]valves?|butterfly[\s-]valves?|gate[\s-]valves?|check[\s-]valves?|pumps?|flanges?|actuators?|hydraulics?|fluid[\s-]control|pipelines?|forged[\s-]steel|heavy[\s-]machinery|api[\s-]*6d|asme|petrochemical)\b|阀门|球阀|蝶阀|闸阀|调节阀|高压泵|流体|管件|法兰|液压|重工/i,
  },
  {
    vertical: "medical-cleanroom",
    pattern: /\b(?:medical|cleanroom|clean[\s-]room|surgical|clinical|sterile|hepa|ulpa|ivd|diagnostic|hospital|pharma(?:ceutical)?|gmp|biosafety|laminar[\s-]flow|iso[\s-]*13485|mdr|fda)\b|医疗|医用|洁净室|净化|无菌|手术|临床|体外诊断|制药|生物安全|医疗器械/i,
  },
  {
    vertical: "new-energy-power",
    pattern: /\b(?:new[\s-]energy|green[\s-]energy|energy[\s-]storage|bess|solar|photovoltaic|\bpv\b|inverter|battery[\s-]pack|lithium|ev[\s-]charg|charging[\s-]station|microgrid|switchgear|hydrogen|electrolyzer|power[\s-]grid|renewable|wind[\s-]turbine)\b|新能源|储能|光伏|逆变器|电池|锂电|充电桩|电力|微电网|氢能|风电|电气/i,
  },
  {
    vertical: "optics-semiconductor",
    pattern: /\b(?:optics?|optical|photonics?|lasers?|semiconductors?|wafers?|spectrometers?|interferomet|lenses?|lidar|fiber[\s-]optic|metrology|lithography|photodiodes?|wavelength|machine[\s-]vision)\b|光学|光电|激光|半导体|晶圆|镜头|透镜|光谱|光纤|视觉检测|计量仪器/i,
  },
  {
    vertical: "apparel-odm",
    pattern: /\b(?:apparel|garments?|textiles?|knitwear|activewear|sportswear|fashion|clothing|fabrics?|footwear|bags?|luggage|atelier|cut[\s-]and[\s-]sew|private[\s-]label|odm[\s-]apparel|oeko[\s-]tex)\b|服装|成衣|针织|面料|纺织|运动服|箱包|鞋服|服饰|制衣/i,
  },
  {
    vertical: "industrial-sensors",
    pattern: /\b(?:sensors?|photoelectric|inductive|capacitive|encoders?|plc\b|automation|io[\s-]link|transmitters?|proximity|load[\s-]cells?|flow[\s-]meters?|relays?|controllers?|industrial[\s-]iot|components?)\b|传感器|自动化|光电开关|编码器|变送器|工业控制|仪器仪表|元器件/i,
  },
];

/** 将任意行业名称、子行业或关键词确定性归类为 6 大 B2B 垂直行业之一。 */
export function resolveB2bIndustryVertical(
  input: string | { industry?: string; subVertical?: string; keywords?: readonly string[] } | undefined
): B2bIndustryVertical {
  if (!input) return "industrial-sensors";
  const subVertical = typeof input === "string" ? "" : (input.subVertical ?? "");
  const industry = typeof input === "string" ? input : (input.industry ?? "");
  const keywords = typeof input === "string" ? [] : (input.keywords ?? []);

  const exactCandidates = [subVertical, industry, ...keywords]
    .map((item) => item.trim().toLowerCase().replace(/[_\s]+/g, "-"))
    .filter(Boolean);
  for (const candidate of exactCandidates) {
    if ((B2B_INDUSTRY_VERTICALS as readonly string[]).includes(candidate)) {
      return candidate as B2bIndustryVertical;
    }
  }

  // 优先基于显式 subVertical 判定，避免单个产品标题的次要词（如 Laser Photoelectric Sensor）反客为主。
  if (subVertical.trim()) {
    for (const { vertical, pattern } of VERTICAL_PATTERNS) {
      if (pattern.test(subVertical)) return vertical;
    }
  }

  const combined = [industry, ...keywords].join(" ");
  let bestVertical: B2bIndustryVertical | null = null;
  let bestHits = 0;
  for (const { vertical, pattern } of VERTICAL_PATTERNS) {
    const globalPattern = new RegExp(pattern.source, pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`);
    const hits = combined.match(globalPattern)?.length ?? 0;
    if (hits > bestHits) {
      bestHits = hits;
      bestVertical = vertical;
    }
  }
  if (bestVertical) return bestVertical;

  const primary = industry.trim().toLowerCase();
  if (primary === "apparel") return "apparel-odm";
  if (primary === "components") return "industrial-sensors";
  if (primary === "industrial" || primary === "machinery") return "valves-fluid-heavy";
  return "industrial-sensors";
}

/** 将 #RRGGBB 转换为规范的 OKLCH 字符串（oklch(L C H)）。 */
export function hexToOklch(hex: string): string {
  const rgb = parseColor(hex) ?? WHITE;
  const linearize = (channel: number): number => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const lr = linearize(rgb.r);
  const lg = linearize(rgb.g);
  const lb = linearize(rgb.b);
  const lCbrt = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const mCbrt = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const sCbrt = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  const L = 0.2104542553 * lCbrt + 0.793617785 * mCbrt - 0.0040720468 * sCbrt;
  const a = 1.9779984951 * lCbrt - 2.428592205 * mCbrt + 0.4505937099 * sCbrt;
  const b = 0.0259040371 * lCbrt + 0.7827717662 * mCbrt - 0.808675766 * sCbrt;
  const C = Math.hypot(a, b);
  const H = C < 1e-4 ? 0 : (((Math.atan2(b, a) * 180) / Math.PI) + 360) % 360;
  return `oklch(${Math.max(0, L).toFixed(4)} ${Math.max(0, C).toFixed(4)} ${H.toFixed(1)})`;
}

/** 计算两个颜色字符串的 WCAG 2.1 对比度（保留两位小数）。 */
export function contrastRatioHex(colorA: string, colorB: string): number {
  const rgbA = parseColor(colorA) ?? WHITE;
  const rgbB = parseColor(colorB) ?? WHITE;
  return round(contrast(rgbA, rgbB));
}

/** 将颜色规范化为大写 #RRGGBB；无法解析时返回回退色。 */
function normalizeHexUpper(color: string | null | undefined, fallback: string): string {
  const rgb = color ? parseColor(color) : null;
  if (!rgb) return fallback.toUpperCase();
  return toHex(rgb).toUpperCase();
}

/** 保持色相不变，调整亮度直至满足与目标背景色的最小对比度。 */
function calibrateAgainstBg(rgb: Rgb, bg: Rgb, targetRatio: number, preferDarker: boolean): Rgb {
  if (contrast(rgb, bg) >= targetRatio) return rgb;
  const hsl = rgbToHsl(rgb);
  if (preferDarker) {
    let best = rgb;
    for (let l = hsl.l; l >= 0.02; l -= 0.01) {
      const candidate = hslToRgb({ ...hsl, l });
      best = candidate;
      if (contrast(candidate, bg) >= targetRatio) return candidate;
    }
    return contrast(best, bg) >= targetRatio ? best : { r: 15, g: 23, b: 42, a: 1 };
  }
  let best = rgb;
  for (let l = hsl.l; l <= 0.98; l += 0.01) {
    const candidate = hslToRgb({ ...hsl, l });
    best = candidate;
    if (contrast(candidate, bg) >= targetRatio) return candidate;
  }
  return contrast(best, bg) >= targetRatio ? best : { r: 248, g: 250, b: 252, a: 1 };
}

/**
 * 对设计令牌执行 WCAG 2.1 AA 自动对比度校准：
 * 保证主色/强调色在白底（以及浅色画布）下均 >= 4.5:1，正文墨色与表面对比度 >= 7.0:1（至少 >= 4.5:1）。
 */
export function calibrateDesignTokensWcagAA(tokens: DesignTokens): {
  tokens: DesignTokens;
  report: WcagCalibrationReport;
} {
  const adjustments: string[] = [];
  const surfaceHex = normalizeHexUpper(tokens.surfaceColor, "#FFFFFF");
  const surfaceRgb = parseColor(surfaceHex) ?? WHITE;
  const isDarkSurface = luminance(surfaceRgb) < 0.18;

  const rawPrimaryHex = normalizeHexUpper(tokens.primaryColor, "#0F172A");
  let primaryRgb = parseColor(rawPrimaryHex) ?? { r: 15, g: 23, b: 42, a: 1 };
  if (contrast(primaryRgb, WHITE) < 4.5) {
    primaryRgb = calibrateAgainstBg(primaryRgb, WHITE, 4.5, true);
  }
  if (!isDarkSurface && contrast(primaryRgb, surfaceRgb) < 4.5) {
    primaryRgb = calibrateAgainstBg(primaryRgb, surfaceRgb, 4.5, true);
  }
  const calibratedPrimaryHex = toHex(primaryRgb).toUpperCase();
  if (calibratedPrimaryHex !== rawPrimaryHex) {
    adjustments.push(`primaryColor ${rawPrimaryHex} -> ${calibratedPrimaryHex} (WCAG AA >= 4.5:1)`);
  }

  const rawAccentHex = normalizeHexUpper(tokens.accentColor, "#1D4ED8");
  let accentRgb = parseColor(rawAccentHex) ?? { r: 29, g: 78, b: 216, a: 1 };
  if (contrast(accentRgb, WHITE) < 4.5) {
    accentRgb = calibrateAgainstBg(accentRgb, WHITE, 4.5, true);
  }
  if (!isDarkSurface && contrast(accentRgb, surfaceRgb) < 4.5) {
    accentRgb = calibrateAgainstBg(accentRgb, surfaceRgb, 4.5, true);
  }
  const calibratedAccentHex = toHex(accentRgb).toUpperCase();
  if (calibratedAccentHex !== rawAccentHex) {
    adjustments.push(`accentColor ${rawAccentHex} -> ${calibratedAccentHex} (WCAG AA >= 4.5:1)`);
  }

  const rawInkHex = normalizeHexUpper(tokens.textColor, isDarkSurface ? "#F8FAFC" : "#0F172A");
  let inkRgb = parseColor(rawInkHex) ?? (isDarkSurface ? { r: 248, g: 250, b: 252, a: 1 } : { r: 15, g: 23, b: 42, a: 1 });
  if (contrast(inkRgb, surfaceRgb) < 7.0) {
    inkRgb = calibrateAgainstBg(inkRgb, surfaceRgb, 7.0, !isDarkSurface);
  }
  const calibratedInkHex = toHex(inkRgb).toUpperCase();
  if (calibratedInkHex !== rawInkHex) {
    adjustments.push(`textColor ${rawInkHex} -> ${calibratedInkHex} (WCAG AAA/AA on ${surfaceHex})`);
  }

  const nextTokens: DesignTokens = {
    ...tokens,
    primaryColor: calibratedPrimaryHex,
    accentColor: calibratedAccentHex,
    surfaceColor: surfaceHex,
    textColor: calibratedInkHex,
  };

  const inkOnSurfaceRatio = round(contrast(inkRgb, surfaceRgb));
  const primaryOnWhiteRatio = round(contrast(primaryRgb, WHITE));
  const accentOnWhiteRatio = round(contrast(accentRgb, WHITE));
  const primaryOnSurfaceRatio = round(contrast(primaryRgb, surfaceRgb));
  const accentOnSurfaceRatio = round(contrast(accentRgb, surfaceRgb));
  const aaCompliant =
    inkOnSurfaceRatio >= 4.5 &&
    primaryOnWhiteRatio >= 4.5 &&
    accentOnWhiteRatio >= 4.5 &&
    (isDarkSurface || (primaryOnSurfaceRatio >= 4.5 && accentOnSurfaceRatio >= 4.5));

  return {
    tokens: nextTokens,
    report: {
      aaCompliant,
      inkOnSurfaceRatio,
      primaryOnWhiteRatio,
      accentOnWhiteRatio,
      primaryOnSurfaceRatio,
      accentOnSurfaceRatio,
      adjustments,
    },
  };
}

/** 6 大 B2B 垂直行业离线视觉预设（与 apps/platform/data/design-presets/*.design.md 一一对应）。 */
export const OFFLINE_INDUSTRY_DESIGN_PRESETS: Readonly<Record<B2bIndustryVertical, OfflineIndustryDesignPreset>> = {
  "industrial-sensors": {
    vertical: "industrial-sensors",
    label: "Industrial Sensors & Automation",
    presetFileName: "industrial-sensors.design.md",
    designTokens: {
      primaryColor: "#111827",
      accentColor: "#B91C1C",
      surfaceColor: "#FFFFFF",
      neutralPalette: "slate",
      headingFont: "Space Grotesk",
      bodyFont: "Inter",
      monoFont: "JetBrains Mono",
      textColor: "#0F172A",
      radius: "sharp",
      headerStyle: "light",
      headerLayout: "utility-industrial",
      footerLayout: "enterprise-4col",
      heroVariant: "industrial-spec",
      cardStyle: "bordered",
      surfaceMood: "industrial-grid",
      density: "compact",
      sectionRhythm: "alternating-tint",
      buttonStyle: "solid",
      typographyMood: "technical-mono",
    },
    supportHex: "#0369A1",
    canvasHex: "#F4F6F8",
    mutedInkHex: "#475569",
    borderHex: "#CBD5E1",
    monoFont: "JetBrains Mono",
    typographyMetrics: {
      h1: { fontFamily: "Space Grotesk", fontSizePx: 48, lineHeightPx: 54, lineHeightRatio: 1.13, fontWeight: "700", letterSpacingPx: -1.4 },
      h2: { fontFamily: "Space Grotesk", fontSizePx: 32, lineHeightPx: 39, lineHeightRatio: 1.22, fontWeight: "600", letterSpacingPx: -0.6 },
      body: { fontFamily: "Inter", fontSizePx: 16, lineHeightPx: 25.6, lineHeightRatio: 1.6, fontWeight: "400", letterSpacingPx: 0 },
    },
    radiusMetrics: { buttonRadiusPx: 2, cardRadiusPx: 2, token: "sharp" },
    heroGeometry: { layout: "split", splitRatio: "52/48", leftPercent: 52, rightPercent: 48, heroHeightPx: 600, viewportCoverage: 0.67 },
    antiSlopRules: [
      "No purple/cyan SaaS gradients, floating glassmorphism pills, or 24px consumer rounded cards.",
      "Alternate tabular comparison matrices, numbered hairline process rails, and bordered hardware cards.",
      "Enforce tabular-nums monospace formatting for sensing range, repeatability, IP rating, and response time.",
    ],
  },
  "valves-fluid-heavy": {
    vertical: "valves-fluid-heavy",
    label: "Heavy Valves, Pumps & Fluid Control",
    presetFileName: "valves-fluid-heavy.design.md",
    designTokens: {
      primaryColor: "#102C3C",
      accentColor: "#C13922",
      surfaceColor: "#FFFFFF",
      neutralPalette: "slate",
      headingFont: "IBM Plex Sans",
      bodyFont: "Inter",
      monoFont: "JetBrains Mono",
      textColor: "#102C3C",
      radius: "sharp",
      headerStyle: "light",
      headerLayout: "utility-industrial",
      footerLayout: "cta-banded",
      heroVariant: "banner",
      cardStyle: "bordered",
      surfaceMood: "industrial-grid",
      density: "compact",
      sectionRhythm: "alternating-tint",
      buttonStyle: "solid",
      typographyMood: "modern-sans",
    },
    supportHex: "#17668B",
    canvasHex: "#F1F4F5",
    mutedInkHex: "#475569",
    borderHex: "#D1DBE0",
    monoFont: "JetBrains Mono",
    typographyMetrics: {
      h1: { fontFamily: "IBM Plex Sans", fontSizePx: 48, lineHeightPx: 53, lineHeightRatio: 1.1, fontWeight: "700", letterSpacingPx: -1.6 },
      h2: { fontFamily: "IBM Plex Sans", fontSizePx: 32, lineHeightPx: 38.4, lineHeightRatio: 1.2, fontWeight: "700", letterSpacingPx: -0.8 },
      body: { fontFamily: "Inter", fontSizePx: 16, lineHeightPx: 26, lineHeightRatio: 1.63, fontWeight: "400", letterSpacingPx: 0 },
    },
    radiusMetrics: { buttonRadiusPx: 2, cardRadiusPx: 0, token: "sharp" },
    heroGeometry: { layout: "banner", splitRatio: "42/58", leftPercent: 42, rightPercent: 58, heroHeightPx: 620, viewportCoverage: 0.69 },
    antiSlopRules: [
      "Avoid all-blue SaaS homogenization; lock a single warm forged-crimson CTA accent (#C13922).",
      "Keep factory KPI rails and manufacturing process steps unboxed with crisp hairline dividers.",
      "Never expose internal verifiedSource file paths inside buyer-facing pressure/metallurgy spec tables.",
    ],
  },
  "optics-semiconductor": {
    vertical: "optics-semiconductor",
    label: "Precision Optics & Semiconductor Metrology",
    presetFileName: "optics-semiconductor.design.md",
    designTokens: {
      primaryColor: "#0B1120",
      accentColor: "#1D4ED8",
      surfaceColor: "#FFFFFF",
      neutralPalette: "slate",
      headingFont: "Sora",
      bodyFont: "Inter",
      monoFont: "JetBrains Mono",
      textColor: "#0F172A",
      radius: "soft",
      headerStyle: "light",
      headerLayout: "split-enterprise",
      footerLayout: "enterprise-4col",
      heroVariant: "split",
      cardStyle: "bordered",
      surfaceMood: "dark-tech",
      density: "balanced",
      sectionRhythm: "high-contrast-bands",
      buttonStyle: "solid",
      typographyMood: "technical-mono",
    },
    supportHex: "#0E7490",
    canvasHex: "#F4F6FA",
    mutedInkHex: "#475569",
    borderHex: "#D5DCE6",
    monoFont: "JetBrains Mono",
    typographyMetrics: {
      h1: { fontFamily: "Sora", fontSizePx: 46, lineHeightPx: 52.5, lineHeightRatio: 1.14, fontWeight: "600", letterSpacingPx: -1.3 },
      h2: { fontFamily: "Sora", fontSizePx: 30, lineHeightPx: 36.6, lineHeightRatio: 1.22, fontWeight: "600", letterSpacingPx: -0.7 },
      body: { fontFamily: "Inter", fontSizePx: 16, lineHeightPx: 26, lineHeightRatio: 1.63, fontWeight: "400", letterSpacingPx: 0 },
    },
    radiusMetrics: { buttonRadiusPx: 6, cardRadiusPx: 6, token: "soft" },
    heroGeometry: { layout: "split", splitRatio: "50/50", leftPercent: 50, rightPercent: 50, heroHeightPx: 580, viewportCoverage: 0.64 },
    antiSlopRules: [
      "Forbid neon cyberpunk glow shadows and purple laser gradients; prioritize calibrated laboratory contrast.",
      "Maintain strict separation from heavy valve navy/crimson palettes.",
      "Present wavelength, aperture, and micron tolerances in tabular monospace grids grounded in dossier facts.",
    ],
  },
  "medical-cleanroom": {
    vertical: "medical-cleanroom",
    label: "Medical Devices & Cleanroom Systems",
    presetFileName: "medical-cleanroom.design.md",
    designTokens: {
      primaryColor: "#0C4A52",
      accentColor: "#0F766E",
      surfaceColor: "#FFFFFF",
      neutralPalette: "slate",
      headingFont: "Plus Jakarta Sans",
      bodyFont: "Source Sans 3",
      monoFont: "IBM Plex Mono",
      textColor: "#0F292E",
      radius: "soft",
      headerStyle: "light",
      headerLayout: "utility-industrial",
      footerLayout: "enterprise-4col",
      heroVariant: "split",
      cardStyle: "bordered",
      surfaceMood: "clean-white",
      density: "airy",
      sectionRhythm: "alternating-tint",
      buttonStyle: "solid",
      typographyMood: "modern-sans",
    },
    supportHex: "#0E7490",
    canvasHex: "#F4FAFB",
    mutedInkHex: "#415F65",
    borderHex: "#CFE4E7",
    monoFont: "IBM Plex Mono",
    typographyMetrics: {
      h1: { fontFamily: "Plus Jakarta Sans", fontSizePx: 46, lineHeightPx: 53, lineHeightRatio: 1.15, fontWeight: "600", letterSpacingPx: -1.1 },
      h2: { fontFamily: "Plus Jakarta Sans", fontSizePx: 30, lineHeightPx: 37.2, lineHeightRatio: 1.24, fontWeight: "600", letterSpacingPx: -0.6 },
      body: { fontFamily: "Source Sans 3", fontSizePx: 16, lineHeightPx: 27, lineHeightRatio: 1.69, fontWeight: "400", letterSpacingPx: 0 },
    },
    radiusMetrics: { buttonRadiusPx: 8, cardRadiusPx: 10, token: "soft" },
    heroGeometry: { layout: "split", splitRatio: "50/50", leftPercent: 50, rightPercent: 50, heroHeightPx: 560, viewportCoverage: 0.62 },
    antiSlopRules: [
      "Forbid alarmist warning-red CTAs and gloomy dark-mode themes that erode sterile clinical trust.",
      "Never fabricate FDA, CE MDR, or ISO 13485 regulatory claims outside verified tenant records.",
      "Preserve generous vertical spacing and calm ice-cyan surface contrast for compliance auditors.",
    ],
  },
  "apparel-odm": {
    vertical: "apparel-odm",
    label: "Apparel, Textile & Accessories OEM/ODM",
    presetFileName: "apparel-odm.design.md",
    designTokens: {
      primaryColor: "#1C1917",
      accentColor: "#9A3412",
      surfaceColor: "#FFFDF9",
      neutralPalette: "stone",
      headingFont: "Playfair Display",
      bodyFont: "Plus Jakarta Sans",
      monoFont: "IBM Plex Mono",
      textColor: "#1C1917",
      radius: "round",
      headerStyle: "light",
      headerLayout: "centered-editorial",
      footerLayout: "minimal-editorial",
      heroVariant: "editorial-fullbleed",
      cardStyle: "flat",
      surfaceMood: "warm-editorial",
      density: "airy",
      sectionRhythm: "alternating-tint",
      buttonStyle: "pill",
      typographyMood: "editorial-serif",
    },
    supportHex: "#57534E",
    canvasHex: "#FAF7F2",
    mutedInkHex: "#57534E",
    borderHex: "#E2D9CE",
    monoFont: "IBM Plex Mono",
    typographyMetrics: {
      h1: { fontFamily: "Playfair Display", fontSizePx: 50, lineHeightPx: 56, lineHeightRatio: 1.12, fontWeight: "600", letterSpacingPx: -1.0 },
      h2: { fontFamily: "Playfair Display", fontSizePx: 34, lineHeightPx: 41, lineHeightRatio: 1.21, fontWeight: "600", letterSpacingPx: -0.5 },
      body: { fontFamily: "Plus Jakarta Sans", fontSizePx: 16, lineHeightPx: 27.2, lineHeightRatio: 1.7, fontWeight: "400", letterSpacingPx: 0 },
    },
    radiusMetrics: { buttonRadiusPx: 999, cardRadiusPx: 12, token: "round" },
    heroGeometry: { layout: "split", splitRatio: "48/52", leftPercent: 48, rightPercent: 52, heroHeightPx: 640, viewportCoverage: 0.71 },
    antiSlopRules: [
      "Forbid cold heavy-industrial navy palettes, sharp 0px tables, and harsh neon buttons.",
      "Honor 4:5 portrait framing for garment silhouettes and lookbook imagery without heavy black overlays.",
      "Ground all GSM fabric weights, MOQ tiers, and OEKO-TEX/BSCI certificates strictly in dossier records.",
    ],
  },
  "new-energy-power": {
    vertical: "new-energy-power",
    label: "New Energy, BESS & Grid Power Systems",
    presetFileName: "new-energy-power.design.md",
    designTokens: {
      primaryColor: "#063729",
      accentColor: "#B45309",
      surfaceColor: "#FFFFFF",
      neutralPalette: "slate",
      headingFont: "Plus Jakarta Sans",
      bodyFont: "Inter",
      monoFont: "JetBrains Mono",
      textColor: "#0A241C",
      radius: "soft",
      headerStyle: "light",
      headerLayout: "split-enterprise",
      footerLayout: "cta-banded",
      heroVariant: "split",
      cardStyle: "bordered",
      surfaceMood: "clean-white",
      density: "balanced",
      sectionRhythm: "alternating-tint",
      buttonStyle: "solid",
      typographyMood: "modern-sans",
    },
    supportHex: "#0F766E",
    canvasHex: "#F2F8F5",
    mutedInkHex: "#3D5A50",
    borderHex: "#CCE0D6",
    monoFont: "JetBrains Mono",
    typographyMetrics: {
      h1: { fontFamily: "Plus Jakarta Sans", fontSizePx: 48, lineHeightPx: 54, lineHeightRatio: 1.13, fontWeight: "700", letterSpacingPx: -1.4 },
      h2: { fontFamily: "Plus Jakarta Sans", fontSizePx: 32, lineHeightPx: 39, lineHeightRatio: 1.22, fontWeight: "600", letterSpacingPx: -0.8 },
      body: { fontFamily: "Inter", fontSizePx: 16, lineHeightPx: 26.2, lineHeightRatio: 1.64, fontWeight: "400", letterSpacingPx: 0 },
    },
    radiusMetrics: { buttonRadiusPx: 8, cardRadiusPx: 8, token: "soft" },
    heroGeometry: { layout: "split", splitRatio: "45/55", leftPercent: 45, rightPercent: 55, heroHeightPx: 600, viewportCoverage: 0.67 },
    antiSlopRules: [
      "Differentiate cleanly from oil-and-gas navy themes and reject low-contrast neon green accents.",
      "Cite only verified MW/MWh capacity, cycle life, and UL 9540 / IEC 62619 certifications from the dossier.",
      "Alternate modular system cards with tabular electrical matrices and numbered commissioning rails.",
    ],
  },
};

/** 定位离线行业 DESIGN.md 预设目录（兼容工作区根目录与独立单测 cwd）。 */
export function resolveDesignPresetsDir(customDir?: string): string {
  if (customDir) return resolve(customDir);
  const fromCwd = join(process.cwd(), "apps", "platform", "data", "design-presets");
  if (existsSync(fromCwd)) return fromCwd;
  const moduleDir = fileURLToPath(new URL(".", import.meta.url));
  const fromRepo = resolve(moduleDir, "../../../apps/platform/data/design-presets");
  return fromRepo;
}

/** 构造标准 W3C DTCG 语义颜色 Token 节点。 */
function makeDtcgColorToken(hex: string, description: string, surfaceHex: string, canvasHex: string): DtcgColorToken {
  const upper = normalizeHexUpper(hex, "#FFFFFF");
  return {
    $type: "color",
    $value: hexToOklch(upper),
    $description: description,
    $extensions: {
      siteforge: {
        hex: upper,
        contrastOnWhite: contrastRatioHex(upper, "#FFFFFF"),
        contrastOnSurface: contrastRatioHex(upper, surfaceHex),
        contrastOnCanvas: contrastRatioHex(upper, canvasHex),
      },
    },
  };
}

/** 汇总构造 W3C DTCG 设计令牌集合。 */
function buildDesignDnaDtcgTokens(input: {
  tokens: DesignTokens;
  supportHex: string;
  canvasHex: string;
  mutedInkHex: string;
  borderHex: string;
  monoFont: string;
  typography: DesignDnaJson["typographyMetrics"];
  radius: RadiusMetrics;
  hero: HeroGeometryMetric;
}): DesignDnaDtcgTokens {
  const surfaceHex = normalizeHexUpper(input.tokens.surfaceColor, "#FFFFFF");
  const canvasHex = normalizeHexUpper(input.canvasHex, "#F8FAFC");
  return {
    color: {
      primary: makeDtcgColorToken(input.tokens.primaryColor, "Primary structural brand color (WCAG AA calibrated)", surfaceHex, canvasHex),
      accent: makeDtcgColorToken(input.tokens.accentColor, "Primary high-contrast CTA accent (WCAG AA calibrated)", surfaceHex, canvasHex),
      support: makeDtcgColorToken(input.supportHex, "Secondary telemetry and badge accent", surfaceHex, canvasHex),
      surface: makeDtcgColorToken(surfaceHex, "Primary card and content surface", surfaceHex, canvasHex),
      canvas: makeDtcgColorToken(canvasHex, "Alternating section canvas background", surfaceHex, canvasHex),
      ink: makeDtcgColorToken(input.tokens.textColor, "Primary headline and body ink (WCAG AA/AAA)", surfaceHex, canvasHex),
      mutedInk: makeDtcgColorToken(input.mutedInkHex, "Secondary caption and spec metadata ink", surfaceHex, canvasHex),
      border: makeDtcgColorToken(input.borderHex, "Hairline structural border", surfaceHex, canvasHex),
    },
    typography: {
      headingFamily: { $type: "fontFamily", $value: [input.tokens.headingFont, "sans-serif"], $description: "Heading font family" },
      bodyFamily: { $type: "fontFamily", $value: [input.tokens.bodyFont, "system-ui", "sans-serif"], $description: "Body font family" },
      monoFamily: { $type: "fontFamily", $value: [input.monoFont, "monospace"], $description: "Tabular numeric specification font family" },
      h1Size: { $type: "dimension", $value: `${round(input.typography.h1.fontSizePx)}px`, $description: "H1 computed font size" },
      h2Size: { $type: "dimension", $value: `${round(input.typography.h2.fontSizePx)}px`, $description: "H2 computed font size" },
      bodySize: { $type: "dimension", $value: `${round(input.typography.body.fontSizePx)}px`, $description: "Body computed font size" },
      h1LineHeight: { $type: "number", $value: round(input.typography.h1.lineHeightRatio), $description: "H1 line-height ratio" },
      bodyLineHeight: { $type: "number", $value: round(input.typography.body.lineHeightRatio), $description: "Body line-height ratio" },
    },
    dimension: {
      radiusCard: { $type: "dimension", $value: `${round(input.radius.cardRadiusPx)}px`, $description: "Card border radius" },
      radiusButton: { $type: "dimension", $value: `${round(input.radius.buttonRadiusPx)}px`, $description: "CTA button border radius" },
      heroSplitLeftPercent: { $type: "number", $value: Math.round(input.hero.leftPercent), $description: "Hero left column percentage" },
      heroSplitRightPercent: { $type: "number", $value: Math.round(input.hero.rightPercent), $description: "Hero right column percentage" },
    },
  };
}

/** 将结构化 DesignDnaJson 渲染为 200 行以内的精简 DESIGN.md（严禁包含任何参考站文案）。 */
export function buildDesignDnaMarkdown(dna: DesignDnaJson): string {
  const preset = OFFLINE_INDUSTRY_DESIGN_PRESETS[dna.industryVertical];
  const c = dna.dtcgTokens.color;
  const lines: string[] = [
    `# DESIGN.md — ${preset.label} (\`${dna.industryVertical}\`)`,
    "",
    `> Source Mode: \`${dna.sourceMode}\` · WCAG AA Compliant: \`${dna.wcagReport.aaCompliant ? "yes" : "no"}\` · Zero Reference Copy`,
    ...(dna.fallbackTriggered && dna.fallbackReason
      ? [`> Fallback Active: \`${dna.fallbackReason}\` -> offline industry preset applied cleanly without bypass.`]
      : []),
    "",
    "## 1. Semantic Palette (OKLCH + WCAG AA Calibrated)",
    "| Role | Hex | OKLCH | Contrast vs White | Contrast vs Surface |",
    "| --- | --- | --- | --- | --- |",
    `| Primary | \`${c.primary.$extensions.siteforge.hex}\` | \`${c.primary.$value}\` | ${c.primary.$extensions.siteforge.contrastOnWhite}:1 | ${c.primary.$extensions.siteforge.contrastOnSurface}:1 |`,
    `| Accent | \`${c.accent.$extensions.siteforge.hex}\` | \`${c.accent.$value}\` | ${c.accent.$extensions.siteforge.contrastOnWhite}:1 | ${c.accent.$extensions.siteforge.contrastOnSurface}:1 |`,
    `| Support | \`${c.support.$extensions.siteforge.hex}\` | \`${c.support.$value}\` | ${c.support.$extensions.siteforge.contrastOnWhite}:1 | ${c.support.$extensions.siteforge.contrastOnSurface}:1 |`,
    `| Surface | \`${c.surface.$extensions.siteforge.hex}\` | \`${c.surface.$value}\` | ${c.surface.$extensions.siteforge.contrastOnWhite}:1 | 1.00:1 |`,
    `| Canvas | \`${c.canvas.$extensions.siteforge.hex}\` | \`${c.canvas.$value}\` | ${c.canvas.$extensions.siteforge.contrastOnWhite}:1 | ${c.canvas.$extensions.siteforge.contrastOnSurface}:1 |`,
    `| Body Ink | \`${c.ink.$extensions.siteforge.hex}\` | \`${c.ink.$value}\` | ${c.ink.$extensions.siteforge.contrastOnWhite}:1 | ${c.ink.$extensions.siteforge.contrastOnSurface}:1 |`,
    `| Muted Ink | \`${c.mutedInk.$extensions.siteforge.hex}\` | \`${c.mutedInk.$value}\` | ${c.mutedInk.$extensions.siteforge.contrastOnWhite}:1 | ${c.mutedInk.$extensions.siteforge.contrastOnSurface}:1 |`,
    `| Border | \`${c.border.$extensions.siteforge.hex}\` | \`${c.border.$value}\` | ${c.border.$extensions.siteforge.contrastOnWhite}:1 | ${c.border.$extensions.siteforge.contrastOnSurface}:1 |`,
    "",
    "## 2. Typography Metrics",
    `- **Heading Font**: \`${dna.designTokens.headingFont}\``,
    `- **Body Font**: \`${dna.designTokens.bodyFont}\``,
    `- **Mono Spec Font**: \`${dna.designTokens.monoFont ?? preset.monoFont}\` (\`tabular-nums\` on quantitative specifications)`,
    `- **H1**: \`${round(dna.typographyMetrics.h1.fontSizePx)}px\` / line-height \`${round(dna.typographyMetrics.h1.lineHeightRatio)}\` (\`${round(dna.typographyMetrics.h1.lineHeightPx)}px\`), weight \`${dna.typographyMetrics.h1.fontWeight}\``,
    `- **H2**: \`${round(dna.typographyMetrics.h2.fontSizePx)}px\` / line-height \`${round(dna.typographyMetrics.h2.lineHeightRatio)}\` (\`${round(dna.typographyMetrics.h2.lineHeightPx)}px\`), weight \`${dna.typographyMetrics.h2.fontWeight}\``,
    `- **Body**: \`${round(dna.typographyMetrics.body.fontSizePx)}px\` / line-height \`${round(dna.typographyMetrics.body.lineHeightRatio)}\` (\`${round(dna.typographyMetrics.body.lineHeightPx)}px\`), weight \`${dna.typographyMetrics.body.fontWeight}\``,
    "",
    "## 3. Hero Geometry & Surface Mechanics",
    `- **Hero Layout**: \`${dna.heroGeometry.layout}\` (variant \`${dna.designTokens.heroVariant}\`, split ratio \`${dna.heroGeometry.splitRatio}\`, left \`${Math.round(dna.heroGeometry.leftPercent)}%\` / right \`${Math.round(dna.heroGeometry.rightPercent)}%\`)`,
    `- **Hero Fold Budget**: \`${Math.round(dna.heroGeometry.heroHeightPx)}px\` desktop height (\`${Math.round(dna.heroGeometry.viewportCoverage * 100)}%\` of 900px viewport)`,
    `- **Border Radius**: \`${dna.radiusMetrics.token}\` (button \`${round(dna.radiusMetrics.buttonRadiusPx)}px\`, card \`${round(dna.radiusMetrics.cardRadiusPx)}px\`)`,
    `- **Surface & Card Style**: \`${dna.designTokens.cardStyle}\` cards · \`${dna.designTokens.headerStyle}\` header · \`${dna.designTokens.surfaceMood ?? "clean-white"}\` mood`,
    "",
    "## 4. WCAG AA Calibration Audit",
    `- **Ink / Surface**: \`${dna.wcagReport.inkOnSurfaceRatio}:1\``,
    `- **Primary / White**: \`${dna.wcagReport.primaryOnWhiteRatio}:1\``,
    `- **Accent / White**: \`${dna.wcagReport.accentOnWhiteRatio}:1\``,
    ...(dna.wcagReport.adjustments.length
      ? dna.wcagReport.adjustments.map((adj) => `- Adjusted: ${adj}`)
      : ["- All extracted contrast pairs satisfied WCAG AA without darkening overrides."]),
    "",
    "## 5. B2B Anti-Slop & Fact Grounding Rules",
    ...preset.antiSlopRules.map((rule) => `- ${rule}`),
    "- Zero third-party copy: all headings, claims, and specifications must come strictly from verified tenant dossier facts.",
  ];
  return lines.join("\n") + "\n";
}

/** 读取离线行业 `.design.md` 预设文件；若目录不可达则从内置行业基线实时生成。 */
export function loadOfflineDesignPresetMarkdown(vertical: B2bIndustryVertical, presetsDir?: string): string {
  const preset = OFFLINE_INDUSTRY_DESIGN_PRESETS[vertical];
  const filePath = join(resolveDesignPresetsDir(presetsDir), preset.presetFileName);
  if (existsSync(filePath)) {
    return readFileSync(filePath, "utf8");
  }
  const fallback = buildOfflinePresetDesignDna(vertical, undefined, presetsDir);
  return fallback.designMarkdown;
}

/** 基于离线行业先验构造完整的 Design DNA 结果（用于 403/反爬/超时/无浏览器时的干净降级）。 */
export function buildOfflinePresetDesignDna(
  vertical: B2bIndustryVertical,
  fallbackReason?: DesignDnaFallbackReason,
  presetsDir?: string
): ReferenceDesignDnaResult {
  const preset = OFFLINE_INDUSTRY_DESIGN_PRESETS[vertical];
  const { tokens, report } = calibrateDesignTokensWcagAA({ ...preset.designTokens });
  const dtcgTokens = buildDesignDnaDtcgTokens({
    tokens,
    supportHex: preset.supportHex,
    canvasHex: preset.canvasHex,
    mutedInkHex: preset.mutedInkHex,
    borderHex: preset.borderHex,
    monoFont: preset.monoFont,
    typography: preset.typographyMetrics,
    radius: preset.radiusMetrics,
    hero: preset.heroGeometry,
  });
  const designJson: DesignDnaJson = {
    schemaVersion: 1,
    sourceMode: "offline-preset",
    fallbackTriggered: Boolean(fallbackReason),
    ...(fallbackReason ? { fallbackReason } : {}),
    industryVertical: vertical,
    designTokens: tokens,
    dtcgTokens,
    typographyMetrics: structuredClone(preset.typographyMetrics),
    radiusMetrics: { ...preset.radiusMetrics },
    heroGeometry: { ...preset.heroGeometry },
    wcagReport: report,
    extractedAt: new Date().toISOString(),
  };
  const filePath = join(resolveDesignPresetsDir(presetsDir), preset.presetFileName);
  const designMarkdown = existsSync(filePath)
    ? readFileSync(filePath, "utf8")
    : buildDesignDnaMarkdown(designJson);
  return {
    designJson,
    designMarkdown,
    sourceMode: "offline-preset",
    fallbackTriggered: Boolean(fallbackReason),
    ...(fallbackReason ? { fallbackReason } : {}),
    industryVertical: vertical,
    elapsedMs: 0,
  };
}

const CAPTCHA_MARKER_RE =
  /challenges\.cloudflare\.com|cf-turnstile|turnstile|g-recaptcha|recaptcha\/api|hcaptcha\.com|h-captcha|px-captcha|arkoselabs|geetest|altcha|verify you are human|are you a robot|human verification|complete the captcha/i;
const BOT_CHALLENGE_MARKER_RE =
  /just a moment|attention required|checking your browser|enable javascript and cookies to continue|access denied|you have been blocked|sorry, you have been blocked|akamai|reference #[0-9a-f.]+|perimeterx|datadome|incapsula|ddos-guard|bot protection|cf-browser-verification|__cf_chl_/i;

/**
 * 严格合规的反爬/人机校验探测：命中 403、Cloudflare Turnstile、Akamai 拦截或 CAPTCHA 时立即返回阻断信号，
 * 调用方须立即中止并回退至对应行业离线预设，绝不尝试绕过或等待验证。
 */
export function detectBotChallengeSignal(input: {
  status?: number | null;
  headers?: Record<string, string | undefined>;
  title?: string;
  bodySample?: string;
  hasTurnstileIframe?: boolean;
  hasCaptchaWidget?: boolean;
}): BotGateDetectionResult {
  const status = input.status ?? null;
  const normalizedHeaders: Record<string, string> = {};
  for (const [k, v] of Object.entries(input.headers ?? {})) {
    if (typeof v === "string") normalizedHeaders[k.toLowerCase()] = v.toLowerCase();
  }

  if (input.hasTurnstileIframe || input.hasCaptchaWidget) {
    return { blocked: true, reason: "captcha", detail: "Detected Turnstile or CAPTCHA challenge widget" };
  }
  if (normalizedHeaders["cf-mitigated"]?.includes("challenge")) {
    return { blocked: true, reason: "bot-challenge", detail: "Cloudflare cf-mitigated challenge header" };
  }
  if (status === 403) {
    return { blocked: true, reason: "http-403", detail: "HTTP 403 Forbidden" };
  }
  if (status === 429 || status === 451) {
    return { blocked: true, reason: "bot-challenge", detail: `HTTP ${status} access restriction` };
  }
  const server = normalizedHeaders.server ?? "";
  if (status !== null && status >= 500 && /cloudflare|akamai|ddos-guard|datadome|imperva|incapsula/i.test(server)) {
    return { blocked: true, reason: "bot-challenge", detail: `HTTP ${status} from anti-bot gateway` };
  }
  if (normalizedHeaders["x-datadome"] || normalizedHeaders["x-px"] || normalizedHeaders["x-iinfo"]) {
    if (status !== null && status >= 400) {
      return { blocked: true, reason: "bot-challenge", detail: "Anti-bot middleware challenge response" };
    }
  }
  const textSample = `${input.title ?? ""}\n${input.bodySample ?? ""}`;
  if (textSample.trim()) {
    if (CAPTCHA_MARKER_RE.test(textSample)) {
      return { blocked: true, reason: "captcha", detail: "Detected CAPTCHA/Turnstile challenge page" };
    }
    if (BOT_CHALLENGE_MARKER_RE.test(textSample)) {
      return { blocked: true, reason: "bot-challenge", detail: "Detected anti-bot interstitial challenge" };
    }
  }
  return { blocked: false };
}

/** 自动发现本机可用的 Edge / Chrome 系统浏览器路径（跨 Windows / Linux / macOS）。 */
export function discoverSystemBrowserExecutable(explicitPath?: string): string | null {
  const localAppData = process.env.LOCALAPPDATA ?? "";
  const candidates = [
    explicitPath,
    process.env.SITEFORGE_BROWSER_PATH,
    process.env.BENCH_BROWSER,
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
    ...(localAppData
      ? [
          join(localAppData, "Google", "Chrome", "Application", "chrome.exe"),
          join(localAppData, "Microsoft", "Edge", "Application", "msedge.exe"),
        ]
      : []),
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/microsoft-edge",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  ].filter((candidate): candidate is string => typeof candidate === "string" && candidate.trim().length > 0);

  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

/** 启动 playwright-core 无头浏览器，优先使用本机已发现的 Edge/Chrome，缺失时再尝试系统通道。 */
async function launchSystemPlaywrightBrowser(options: {
  executablePath?: string;
  timeoutMs: number;
}): Promise<PlaywrightBrowserLike> {
  const pwModule = (await import("playwright-core")) as unknown as {
    chromium?: PlaywrightChromiumLike;
  };
  const chromium = pwModule.chromium;
  if (!chromium) {
    throw new Error("playwright-core chromium launcher unavailable");
  }
  const executablePath = discoverSystemBrowserExecutable(options.executablePath);
  const launchArgs = [
    "--disable-gpu",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-extensions",
    "--mute-audio",
  ];
  if (executablePath) {
    return chromium.launch({
      headless: true,
      executablePath,
      timeout: Math.max(1500, options.timeoutMs),
      args: launchArgs,
    });
  }
  const channelOrder = process.env.BROWSER_CHANNEL
    ? [process.env.BROWSER_CHANNEL]
    : ["msedge", "chrome"];
  let lastError: unknown = null;
  for (const channel of channelOrder) {
    try {
      return await chromium.launch({
        headless: true,
        channel,
        timeout: Math.max(1500, options.timeoutMs),
        args: launchArgs,
      });
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("No local Edge/Chrome browser executable found");
}

/** 在浏览器上下文内运行的纯计算样式探测脚本：只回传色值、字号、圆角、首屏几何占比与反爬布尔位，绝不回传页面文案。 */
const COMPUTED_DESIGN_DNA_PROBE_SCRIPT = `(() => {
  const toHex = (value) => {
    if (!value || value === "transparent") return null;
    const m = /^rgba?\\(\\s*(\\d+(?:\\.\\d+)?)[,\\s]+(\\d+(?:\\.\\d+)?)[,\\s]+(\\d+(?:\\.\\d+)?)(?:[,\\s/]+(\\d*(?:\\.\\d+)?))?\\s*\\)$/i.exec(value.trim());
    if (!m) return null;
    const a = m[4] === undefined ? 1 : parseFloat(m[4]);
    if (!Number.isFinite(a) || a < 0.35) return null;
    const ch = (raw) => Math.max(0, Math.min(255, Math.round(parseFloat(raw)))).toString(16).padStart(2, "0");
    return ("#" + ch(m[1]) + ch(m[2]) + ch(m[3])).toUpperCase();
  };
  const parsePx = (value, fallback) => {
    const n = parseFloat(value || "");
    return Number.isFinite(n) && n >= 0 ? n : fallback;
  };
  const visible = (el) => {
    if (!el) return false;
    const cs = getComputedStyle(el);
    if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity || "1") <= 0.05) return false;
    const r = el.getBoundingClientRect();
    return r.width > 4 && r.height > 4;
  };
  const typoOf = (el, fallbackSize) => {
    if (!el) return null;
    const cs = getComputedStyle(el);
    const size = parsePx(cs.fontSize, fallbackSize);
    const lhRaw = cs.lineHeight === "normal" ? size * 1.4 : parsePx(cs.lineHeight, size * 1.4);
    const lsRaw = cs.letterSpacing === "normal" ? 0 : parseFloat(cs.letterSpacing || "0");
    return {
      fontFamily: String(cs.fontFamily || ""),
      fontSizePx: Math.round(size * 100) / 100,
      lineHeightPx: Math.round(lhRaw * 100) / 100,
      lineHeightRatio: Math.round((lhRaw / Math.max(1, size)) * 100) / 100,
      fontWeight: String(cs.fontWeight || "400"),
      letterSpacingPx: Number.isFinite(lsRaw) ? Math.round(lsRaw * 100) / 100 : 0,
    };
  };
  const isChromatic = (hex) => {
    if (!hex || hex.length !== 7) return false;
    const r = parseInt(hex.slice(1, 3), 16) / 255;
    const g = parseInt(hex.slice(3, 5), 16) / 255;
    const b = parseInt(hex.slice(5, 7), 16) / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    const l = (max + min) / 2;
    const d = max - min;
    const s = d === 0 ? 0 : l > 0.5 ? d / (2 - max - min) : d / (max + min);
    return s >= 0.22 && d >= 0.14 && l >= 0.1 && l <= 0.88;
  };
  const isDarkTone = (hex) => {
    if (!hex || hex.length !== 7) return false;
    const r = parseInt(hex.slice(1, 3), 16) / 255;
    const g = parseInt(hex.slice(3, 5), 16) / 255;
    const b = parseInt(hex.slice(5, 7), 16) / 255;
    return (Math.max(r, g, b) + Math.min(r, g, b)) / 2 < 0.42;
  };

  const titleAndBody = ((document.title || "") + "\\n" + (document.body ? document.body.innerText.slice(0, 1800) : "")).toLowerCase();
  const hasTurnstileIframe = Boolean(document.querySelector('iframe[src*="challenges.cloudflare.com"], iframe[src*="hcaptcha.com"], iframe[src*="recaptcha"], .cf-turnstile, .g-recaptcha, .h-captcha, #px-captcha'));
  const captchaDetected = hasTurnstileIframe || /cf-turnstile|challenges\\.cloudflare\\.com|verify you are human|are you a robot|complete the captcha|hcaptcha|g-recaptcha/.test(titleAndBody);
  const botGateBlocked = captchaDetected || /just a moment|attention required|checking your browser|access denied|you have been blocked|perimeterx|datadome|incapsula|ddos-guard|akamai/.test(titleAndBody);

  const bodyEl = document.body;
  const htmlEl = document.documentElement;
  const bgHex = toHex(bodyEl ? getComputedStyle(bodyEl).backgroundColor : "") || toHex(htmlEl ? getComputedStyle(htmlEl).backgroundColor : "") || "#FFFFFF";
  const inkHex = toHex(bodyEl ? getComputedStyle(bodyEl).color : "") || "#0F172A";

  const sections = Array.from(document.querySelectorAll("main section, section, [class*=section]")).filter(visible).slice(0, 20);
  let canvasHex = null;
  for (const sec of sections) {
    const sbg = toHex(getComputedStyle(sec).backgroundColor);
    if (sbg && sbg !== bgHex) {
      canvasHex = sbg;
      break;
    }
  }

  const headerEl = document.querySelector("header, [role=banner], .header, #header");
  const headerBgHex = headerEl && visible(headerEl) ? toHex(getComputedStyle(headerEl).backgroundColor) : null;

  const ctaEls = Array.from(document.querySelectorAll("button, a[class*=btn], a[class*=cta], [role=button], input[type=submit]")).filter(visible).slice(0, 60);
  const ctaColors = [];
  const btnRadii = [];
  for (const btn of ctaEls) {
    const cs = getComputedStyle(btn);
    const bHex = toHex(cs.backgroundColor);
    if (bHex && bHex !== "#FFFFFF" && bHex !== "#000000") ctaColors.push(bHex);
    const rad = parsePx(cs.borderTopLeftRadius, -1);
    if (rad >= 0) btnRadii.push(rad);
  }
  const chromaticCtas = ctaColors.filter(isChromatic);
  const darkCtas = ctaColors.filter((hex) => isDarkTone(hex) && !isChromatic(hex));
  const accentHex = chromaticCtas[0] || ctaColors[0] || null;
  const headerBrandHex = headerBgHex && (isChromatic(headerBgHex) || isDarkTone(headerBgHex)) ? headerBgHex : null;
  const primaryHex = headerBrandHex || darkCtas[0] || chromaticCtas[1] || chromaticCtas[0] || ctaColors[0] || null;

  const cardEls = Array.from(document.querySelectorAll("[class*=card], article, [class*=product], [class*=tile]")).filter(visible).slice(0, 40);
  const cardRadii = [];
  let shadowHits = 0;
  let borderHits = 0;
  for (const card of cardEls) {
    const cs = getComputedStyle(card);
    const rad = parsePx(cs.borderTopLeftRadius, -1);
    if (rad >= 0) cardRadii.push(rad);
    if (cs.boxShadow && cs.boxShadow !== "none") shadowHits++;
    if (parsePx(cs.borderTopWidth, 0) > 0 && cs.borderTopStyle !== "none") borderHits++;
  }
  const median = (arr) => {
    if (!arr.length) return null;
    const sorted = arr.slice().sort((a, b) => a - b);
    return Math.round(sorted[Math.floor(sorted.length / 2)] * 100) / 100;
  };

  const h1El = Array.from(document.querySelectorAll("h1")).find(visible) || null;
  const h2El = Array.from(document.querySelectorAll("h2")).find(visible) || null;
  const pEl = Array.from(document.querySelectorAll("main p, section p, p")).find((el) => visible(el) && (el.textContent || "").trim().length >= 24) || bodyEl;

  let heroGeometry = null;
  let heroRoot = h1El ? h1El.closest("section") : null;
  if (!heroRoot && h1El) {
    let cur = h1El.parentElement;
    const mainEl = document.querySelector("main");
    while (cur && cur !== document.body && cur !== document.documentElement) {
      const cls = typeof cur.className === "string" ? cur.className.toLowerCase() : "";
      const cr = cur.getBoundingClientRect();
      if (cr.height > 180 && cr.height <= window.innerHeight * 1.8 && cr.width >= window.innerWidth * 0.6) {
        if (/hero|banner|masthead|jumbotron/.test(cls) || cur.parentElement === mainEl || cur.parentElement === document.body) {
          heroRoot = cur;
        }
      }
      cur = cur.parentElement;
    }
  }
  if (!heroRoot) heroRoot = sections[0] || (h1El ? h1El.parentElement : null);
  if (heroRoot && visible(heroRoot)) {
    const hr = heroRoot.getBoundingClientRect();
    const heroHeightPx = Math.round(hr.height);
    const viewportCoverage = Math.round((heroHeightPx / Math.max(1, window.innerHeight)) * 100) / 100;
    const mediaEl = Array.from(heroRoot.querySelectorAll("img, picture, video, svg")).find(visible) || null;
    let layout = "centered";
    let leftPercent = 100;
    let rightPercent = 0;
    if (h1El && mediaEl) {
      const h1r = h1El.getBoundingClientRect();
      const mr = mediaEl.getBoundingClientRect();
      const sideBySide = Math.abs(h1r.left - mr.left) > hr.width * 0.2 && mr.width < hr.width * 0.85 && h1r.width < hr.width * 0.85;
      const fullBgMedia = mr.width >= hr.width * 0.85 && mr.height >= hr.height * 0.7;
      if (sideBySide) {
        layout = "split";
        const copyWidth = Math.max(h1r.width, h1El.parentElement ? Math.min(hr.width * 0.75, h1El.parentElement.getBoundingClientRect().width) : h1r.width);
        const total = Math.max(1, copyWidth + mr.width);
        leftPercent = Math.max(30, Math.min(70, Math.round((copyWidth / total) * 100)));
        rightPercent = 100 - leftPercent;
      } else if (fullBgMedia) {
        layout = "banner";
        leftPercent = 45;
        rightPercent = 55;
      }
    } else if (heroRoot && /url\\(|gradient\\(/i.test(getComputedStyle(heroRoot).backgroundImage || "")) {
      layout = "banner";
      leftPercent = 45;
      rightPercent = 55;
    }
    const splitRatio = layout === "centered" ? "100/0" : leftPercent + "/" + rightPercent;
    heroGeometry = { layout, splitRatio, leftPercent, rightPercent, heroHeightPx, viewportCoverage };
  }

  return {
    backgroundHex: bgHex,
    canvasHex,
    inkHex,
    primaryHex,
    accentHex,
    headerBgHex,
    h1: typoOf(h1El, 44),
    h2: typoOf(h2El, 30),
    body: typoOf(pEl, 16),
    buttonRadiusPx: median(btnRadii),
    cardRadiusPx: median(cardRadii),
    cardHasShadow: cardEls.length > 0 && shadowHits >= Math.ceil(cardEls.length / 3),
    cardHasBorder: cardEls.length > 0 && borderHits >= Math.ceil(cardEls.length / 3),
    heroGeometry,
    botGateBlocked,
    captchaDetected,
  };
})()`;

/** 将圆角像素映射为设计令牌枚举。 */
function radiusTokenFromPx(px: number): DesignTokens["radius"] {
  if (px < 3) return "sharp";
  if (px <= 10) return "soft";
  return "round";
}

/** 清理浏览器计算字族串中的首个可用品牌字体，过滤图标与非法字体名。 */
function sanitizeComputedFont(rawFamily: string | undefined, fallback: string): string {
  if (!rawFamily) return fallback;
  const cleaned = renderedFamily(rawFamily);
  if (!cleaned || cleaned === "system-ui") return fallback;
  return cleaned;
}

/** 将静态 HTML/CSS 分析结果转换为带 WCAG AA 校准与 DESIGN.md 的完整 Design DNA。 */
export function buildStaticDesignDna(
  html: string,
  cssTexts: string[],
  vertical: B2bIndustryVertical
): ReferenceDesignDnaResult {
  const started = Date.now();
  const preset = OFFLINE_INDUSTRY_DESIGN_PRESETS[vertical];
  const staticAnalysis = analyzeReferencePage(html, cssTexts);
  const mergedTokens: DesignTokens = {
    ...preset.designTokens,
    ...staticAnalysis.designTokens,
    headingFont:
      staticAnalysis.tokenSources.headingFont !== "default"
        ? staticAnalysis.designTokens.headingFont
        : preset.designTokens.headingFont,
    bodyFont:
      staticAnalysis.tokenSources.bodyFont !== "default"
        ? staticAnalysis.designTokens.bodyFont
        : preset.designTokens.bodyFont,
    primaryColor:
      staticAnalysis.tokenSources.primaryColor !== "default"
        ? staticAnalysis.designTokens.primaryColor
        : preset.designTokens.primaryColor,
    accentColor:
      staticAnalysis.tokenSources.accentColor !== "default"
        ? staticAnalysis.designTokens.accentColor
        : preset.designTokens.accentColor,
    surfaceColor:
      staticAnalysis.tokenSources.surfaceColor !== "default"
        ? staticAnalysis.designTokens.surfaceColor
        : preset.designTokens.surfaceColor,
    textColor:
      staticAnalysis.tokenSources.textColor !== "default"
        ? staticAnalysis.designTokens.textColor
        : preset.designTokens.textColor,
  };
  const { tokens, report } = calibrateDesignTokensWcagAA(mergedTokens);
  const radiusPxMap: Record<DesignTokens["radius"], number> = { sharp: 2, soft: 6, round: 14 };
  const radiusMetrics: RadiusMetrics = {
    buttonRadiusPx: radiusPxMap[tokens.radius],
    cardRadiusPx: radiusPxMap[tokens.radius],
    token: tokens.radius,
  };
  const heroLayout: HeroGeometryMetric["layout"] =
    tokens.heroVariant === "banner" ? "banner" : tokens.heroVariant === "centered" ? "centered" : "split";
  const heroGeometry: HeroGeometryMetric =
    heroLayout === "centered"
      ? { layout: "centered", splitRatio: "100/0", leftPercent: 100, rightPercent: 0, heroHeightPx: 580, viewportCoverage: 0.64 }
      : { ...preset.heroGeometry, layout: heroLayout };

  const typographyMetrics: DesignDnaJson["typographyMetrics"] = {
    h1: { ...preset.typographyMetrics.h1, fontFamily: tokens.headingFont },
    h2: { ...preset.typographyMetrics.h2, fontFamily: tokens.headingFont },
    body: { ...preset.typographyMetrics.body, fontFamily: tokens.bodyFont },
  };
  const dtcgTokens = buildDesignDnaDtcgTokens({
    tokens,
    supportHex: preset.supportHex,
    canvasHex: preset.canvasHex,
    mutedInkHex: preset.mutedInkHex,
    borderHex: preset.borderHex,
    monoFont: tokens.monoFont ?? preset.monoFont,
    typography: typographyMetrics,
    radius: radiusMetrics,
    hero: heroGeometry,
  });
  const designJson: DesignDnaJson = {
    schemaVersion: 1,
    sourceMode: "static-html-css",
    fallbackTriggered: false,
    industryVertical: vertical,
    designTokens: tokens,
    dtcgTokens,
    typographyMetrics,
    radiusMetrics,
    heroGeometry,
    wcagReport: report,
    extractedAt: new Date().toISOString(),
  };
  return {
    designJson,
    designMarkdown: buildDesignDnaMarkdown(designJson),
    sourceMode: "static-html-css",
    fallbackTriggered: false,
    industryVertical: vertical,
    elapsedMs: Date.now() - started,
  };
}

/** 将 Playwright 计算样式快照映射为 WCAG AA 校准后的 DesignDnaJson 与精简 DESIGN.md。 */
function synthesizePlaywrightDesignDna(
  snapshot: PlaywrightComputedSnapshot,
  vertical: B2bIndustryVertical,
  elapsedMs: number
): ReferenceDesignDnaResult {
  const preset = OFFLINE_INDUSTRY_DESIGN_PRESETS[vertical];
  const headingFont = sanitizeComputedFont(snapshot.h1?.fontFamily ?? snapshot.h2?.fontFamily, preset.designTokens.headingFont);
  const bodyFont = sanitizeComputedFont(snapshot.body?.fontFamily, preset.designTokens.bodyFont);
  const buttonRadiusPx = snapshot.buttonRadiusPx ?? preset.radiusMetrics.buttonRadiusPx;
  const cardRadiusPx = snapshot.cardRadiusPx ?? snapshot.buttonRadiusPx ?? preset.radiusMetrics.cardRadiusPx;
  const radiusToken = radiusTokenFromPx((buttonRadiusPx + cardRadiusPx) / 2);
  const heroGeometry = snapshot.heroGeometry ?? { ...preset.heroGeometry };
  const heroVariant: DesignTokens["heroVariant"] =
    heroGeometry.layout === "banner" ? "banner" : heroGeometry.layout === "centered" ? "centered" : "split";
  const headerBgRgb = snapshot.headerBgHex ? parseColor(snapshot.headerBgHex) : null;
  const headerStyle: DesignTokens["headerStyle"] = headerBgRgb ? headerStyleOf(headerBgRgb) : preset.designTokens.headerStyle;
  const cardStyle: DesignTokens["cardStyle"] = snapshot.cardHasShadow
    ? "elevated"
    : snapshot.cardHasBorder
      ? "bordered"
      : preset.designTokens.cardStyle;

  const surfaceColor = normalizeHexUpper(snapshot.backgroundHex, preset.designTokens.surfaceColor);
  const primaryColor = normalizeHexUpper(snapshot.primaryHex, preset.designTokens.primaryColor);
  const accentColor = normalizeHexUpper(snapshot.accentHex ?? snapshot.primaryHex, preset.designTokens.accentColor);
  const textColor = normalizeHexUpper(snapshot.inkHex, preset.designTokens.textColor);
  const canvasHex = normalizeHexUpper(snapshot.canvasHex, preset.canvasHex);

  const rawTokens: DesignTokens = {
    ...preset.designTokens,
    primaryColor,
    accentColor,
    surfaceColor,
    textColor,
    headingFont,
    bodyFont,
    radius: radiusToken,
    headerStyle,
    heroVariant,
    cardStyle,
  };
  const { tokens, report } = calibrateDesignTokensWcagAA(rawTokens);

  const typographyMetrics: DesignDnaJson["typographyMetrics"] = {
    h1: snapshot.h1
      ? { ...snapshot.h1, fontFamily: headingFont }
      : { ...preset.typographyMetrics.h1, fontFamily: headingFont },
    h2: snapshot.h2
      ? { ...snapshot.h2, fontFamily: headingFont }
      : { ...preset.typographyMetrics.h2, fontFamily: headingFont },
    body: snapshot.body
      ? { ...snapshot.body, fontFamily: bodyFont }
      : { ...preset.typographyMetrics.body, fontFamily: bodyFont },
  };
  const radiusMetrics: RadiusMetrics = {
    buttonRadiusPx: round(buttonRadiusPx),
    cardRadiusPx: round(cardRadiusPx),
    token: radiusToken,
  };
  const dtcgTokens = buildDesignDnaDtcgTokens({
    tokens,
    supportHex: preset.supportHex,
    canvasHex,
    mutedInkHex: preset.mutedInkHex,
    borderHex: preset.borderHex,
    monoFont: tokens.monoFont ?? preset.monoFont,
    typography: typographyMetrics,
    radius: radiusMetrics,
    hero: heroGeometry,
  });

  const designJson: DesignDnaJson = {
    schemaVersion: 1,
    sourceMode: "playwright-computed",
    fallbackTriggered: false,
    industryVertical: vertical,
    designTokens: tokens,
    dtcgTokens,
    typographyMetrics,
    radiusMetrics,
    heroGeometry,
    wcagReport: report,
    extractedAt: new Date().toISOString(),
  };

  return {
    designJson,
    designMarkdown: buildDesignDnaMarkdown(designJson),
    sourceMode: "playwright-computed",
    fallbackTriggered: false,
    industryVertical: vertical,
    elapsedMs,
  };
}

/** 校验参考站地址仅允许公网/本地 HTTP(S) 协议。 */
function isSupportedHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

/** 给异步浏览器操作施加严格总时长熔断，超时立即拒绝以便干净降级。 */
function withHardTimeout<T>(task: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error("REFERENCE_DNA_TIMEOUT")), timeoutMs);
  });
  return Promise.race([task, timeoutPromise]).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
}

/**
 * Playwright 渲染态 Design DNA 提取器（合规优先、零参考文案留存）：
 * 1. 使用 playwright-core 启动本机 Edge/Chrome，在严格 5s 超时预算内采集真实 getComputedStyle 色彩、H1/H2/正文排版、圆角与首屏分栏几何；
 * 2. 遇到 HTTP 403、Cloudflare Turnstile、Akamai 反爬、CAPTCHA 或超时立即停止并干净回退至对应行业离线 DESIGN.md，绝不绕过验证；
 * 3. 浏览器不可用时保留静态 HTML/CSS 降级路径；输出 WCAG AA 自动校准后的 design.json 与精简 DESIGN.md。
 */
export async function extractReferenceDesignDna(
  url: string,
  options: ExtractReferenceDesignDnaOptions = {}
): Promise<ReferenceDesignDnaResult> {
  const started = Date.now();
  const vertical = resolveB2bIndustryVertical({
    industry: options.industry,
    subVertical: options.subVertical,
    keywords: options.keywords,
  });
  const timeoutMs = Math.max(250, Math.min(options.timeoutMs ?? DEFAULT_EXTRACTION_TIMEOUT_MS, 15_000));

  const fallbackOffline = (reason: DesignDnaFallbackReason): ReferenceDesignDnaResult => {
    const result = buildOfflinePresetDesignDna(vertical, reason, options.presetsDir);
    return { ...result, elapsedMs: Date.now() - started };
  };

  if (!isSupportedHttpUrl(url)) {
    if (options.staticFallbackHtml?.trim()) {
      return buildStaticDesignDna(options.staticFallbackHtml, options.staticFallbackCss ?? [], vertical);
    }
    return fallbackOffline("invalid-url");
  }

  if (options.disableBrowser) {
    if (options.staticFallbackHtml?.trim()) {
      return buildStaticDesignDna(options.staticFallbackHtml, options.staticFallbackCss ?? [], vertical);
    }
    return fallbackOffline("browser-unavailable");
  }

  const launcher = options.browserLauncher ?? launchSystemPlaywrightBrowser;
  let browser: PlaywrightBrowserLike | null = null;
  try {
    browser = await withHardTimeout(
      launcher({ executablePath: options.executablePath, timeoutMs }),
      timeoutMs
    );
  } catch (error) {
    const isTimeout = error instanceof Error && error.message === "REFERENCE_DNA_TIMEOUT";
    if (!isTimeout && options.staticFallbackHtml?.trim()) {
      return buildStaticDesignDna(options.staticFallbackHtml, options.staticFallbackCss ?? [], vertical);
    }
    return fallbackOffline(isTimeout ? "timeout" : "browser-unavailable");
  }

  let context: PlaywrightContextLike | null = null;
  let page: PlaywrightPageLike | null = null;
  try {
    const remaining = () => Math.max(200, timeoutMs - (Date.now() - started));
    context = await withHardTimeout(
      browser.newContext({
        viewport: { width: 1440, height: 900 },
        serviceWorkers: "block",
        acceptDownloads: false,
      }),
      remaining()
    );
    await context.addInitScript("globalThis.__name = globalThis.__name || function(fn) { return fn; };");
    page = await withHardTimeout(context.newPage(), remaining());

    const response = await withHardTimeout(
      page.goto(url, { waitUntil: "domcontentloaded", timeout: remaining() }),
      remaining()
    );
    const httpGate = detectBotChallengeSignal({
      status: response?.status() ?? null,
      headers: response?.headers() ?? {},
    });
    if (httpGate.blocked) {
      return fallbackOffline(httpGate.reason ?? "bot-challenge");
    }

    const snapshot = await withHardTimeout(
      page.evaluate<PlaywrightComputedSnapshot>(COMPUTED_DESIGN_DNA_PROBE_SCRIPT),
      remaining()
    );

    if (snapshot.captchaDetected) {
      return fallbackOffline("captcha");
    }
    if (snapshot.botGateBlocked) {
      return fallbackOffline("bot-challenge");
    }

    return synthesizePlaywrightDesignDna(snapshot, vertical, Date.now() - started);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message === "REFERENCE_DNA_TIMEOUT" || /timeout/i.test(message)) {
      return fallbackOffline("timeout");
    }
    if (options.staticFallbackHtml?.trim()) {
      return buildStaticDesignDna(options.staticFallbackHtml, options.staticFallbackCss ?? [], vertical);
    }
    return fallbackOffline("navigation-error");
  } finally {
    const closeQuietly = (fn?: () => Promise<void>) =>
      fn ? Promise.race([fn().catch(() => undefined), new Promise<void>((r) => setTimeout(r, 1200))]) : Promise.resolve();
    await closeQuietly(page ? () => page!.close() : undefined);
    await closeQuietly(context ? () => context!.close() : undefined);
    await closeQuietly(browser ? () => browser!.close() : undefined);
  }
}
