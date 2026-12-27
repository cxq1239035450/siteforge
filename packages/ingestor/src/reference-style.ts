/**
 * @file 参考站视觉与结构分析
 * @description 从参考页 HTML 与 CSS 中只提取颜色、字体、版式变体与区块类别。网页文字视为不可信输入，任何第三方文案都不会进入设计参数。
 */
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
