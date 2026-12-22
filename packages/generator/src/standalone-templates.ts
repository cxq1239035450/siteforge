import type { CompiledTenantSite, EnterpriseDossier } from "@siteforge/contracts";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { findSiteForgeRoot } from "./workspace-layout";

export type ManagedFilePolicy = "template" | "data-always";

export interface GeneratedSiteFile {
  relativePath: string;
  content: string;
  policy: ManagedFilePolicy;
}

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
  if (!safe) return `Inter, ${SANS_FONT_STACK}`;
  const isSerif = !/sans/i.test(safe) && SERIF_FONT_PATTERN.test(safe);
  return `"${safe}", ${isSerif ? SERIF_FONT_STACK : SANS_FONT_STACK}`;
}

function parseHexColor(color: unknown): [number, number, number] | null {
  if (typeof color !== "string") return null;
  const match = color.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i);
  if (!match) return null;
  const hex =
    match[1].length === 3
      ? match[1].split("").map((c) => c + c).join("")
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
      .map((v) => Math.round(v).toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase()
  );
}

function contrastWithWhite(rgb: [number, number, number]): number {
  const channel = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const luminance =
    0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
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

function pickVariant<T extends string>(
  value: unknown,
  allowed: readonly T[],
  fallback: T
): T {
  return (allowed as readonly unknown[]).includes(value) ? (value as T) : fallback;
}

/** 将参考站设计令牌转换为前台根节点的 CSS 变量与变体数据属性，兼容缺少新字段的旧 site.json。 */
export function resolveStorefrontTheme(
  tokens: Record<string, unknown> | undefined
): StorefrontTheme {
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
      "data-cards": pickVariant(
        t.cardStyle,
        ["bordered", "elevated", "flat"],
        "bordered"
      ),
    },
  };
}

/** 独立站导出副本：与 resolveStorefrontTheme 逻辑保持一致，零母仓依赖。 */
const STANDALONE_THEME_TS = String.raw`export type RadiusVariant = "sharp" | "soft" | "round";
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
`;

/** 参考站风格变体与核心优势/产品画廊/品牌墙/工艺流程区块样式，平台前台与独立站导出共用同一份。 */
export const STOREFRONT_VARIANT_CSS = `/* ==================== Core Highlights & Visual Showcase Blocks ==================== */
.sf-hero-split:has(.sf-hero-media, .sf-hero-spotlight) {
  grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr);
}

@supports not selector(:has(*)) {
  .sf-hero-split.has-visual {
    grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr);
  }
}

.sf-hero-spotlight {
  position: relative;
  padding: 1.75rem;
  border-radius: 1.1rem;
  background: linear-gradient(155deg var(--in-oklab), #ffffff 0%, var(--sf-surface) 100%);
  border: 1px solid var(--sf-accent-border);
  box-shadow: var(--sf-shadow-elevated);
  overflow: clip;
}

.sf-hero-spotlight::after {
  content: "";
  position: absolute;
  inset-block-start: -3.5rem;
  inset-inline-end: -3.5rem;
  inline-size: 9.5rem;
  block-size: 9.5rem;
  border-radius: 50%;
  background: radial-gradient(circle, var(--sf-accent-soft) 0%, transparent 72%);
  pointer-events: none;
}

.sf-spotlight-head {
  display: flex;
  align-items: center;
  gap: 0.7rem;
  margin-block-end: 1.1rem;
  font-size: 0.85rem;
  font-weight: 800;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--sf-primary);
}

.sf-spotlight-icon {
  display: inline-grid;
  place-items: center;
  inline-size: 2.25rem;
  block-size: 2.25rem;
  border-radius: 0.65rem;
  background: var(--sf-accent-soft);
  color: var(--sf-accent);
}

.sf-spotlight-icon svg {
  inline-size: 1.2rem;
  block-size: 1.2rem;
}

.sf-spotlight-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 0.7rem;
}

.sf-spotlight-list li {
  display: flex;
  align-items: center;
  gap: 0.65rem;
  padding: 0.7rem 0.9rem;
  border-radius: 0.7rem;
  background: #ffffff;
  border: 1px solid var(--sf-border);
  font-size: 0.94rem;
  font-weight: 600;
  color: var(--sf-primary);
}

.sf-spotlight-dot {
  inline-size: 0.5rem;
  block-size: 0.5rem;
  flex-shrink: 0;
  border-radius: 50%;
  background: var(--sf-accent);
}

/* Partner Brand & Trust Wall */
.sf-brand-wall-section {
  padding-block: clamp(2rem, 4vw, 2.85rem);
  background: var(--sf-surface);
}

.sf-brand-wall-head {
  display: flex;
  flex-wrap: wrap;
  align-items: safe center;
  justify-content: space-between;
  gap: 0.85rem 1.5rem;
  margin-block-end: 1.25rem;
}

.sf-brand-wall-title {
  margin: 0;
  font-size: clamp(1.15rem, 1rem + 0.7vw, 1.45rem);
  font-weight: 800;
  color: var(--sf-primary);
}

.sf-brand-regions {
  display: flex;
  flex-wrap: wrap;
  flex-wrap: balance;
  gap: 0.45rem;
}

.sf-brand-wall-grid {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(155px, 1fr));
  gap: 0.85rem;
}

.sf-brand-tile {
  display: flex;
  align-items: center;
  gap: 0.65rem;
  padding: 0.78rem 1rem;
  border-radius: 0.8rem;
  background: #ffffff;
  border: 1px solid var(--sf-border);
  box-shadow: var(--sf-shadow-xs);
}

.sf-brand-tile-mark {
  display: inline-grid;
  place-items: center;
  inline-size: 1.9rem;
  block-size: 1.9rem;
  flex: 0 0 1.9rem;
  border-radius: 0.5rem;
  background: var(--sf-accent-soft);
  color: var(--sf-accent);
  font-size: 0.72rem;
  font-weight: 800;
  letter-spacing: 0.03em;
}

.sf-brand-tile-name {
  font-weight: 700;
  font-size: 0.92rem;
  letter-spacing: 0.01em;
  color: var(--sf-primary);
}

/* Feature Highlights Cards with Semantic SVG Icons */
.sf-feature-intro {
  margin: 0.65rem 0 0;
  max-inline-size: 72ch;
  color: var(--sf-muted);
  font-size: 1rem;
  line-height: 1.7;
}

.sf-feature-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(250px, 1fr));
  gap: 1.25rem;
}

.sf-feature-card {
  position: relative;
  display: flex;
  flex-direction: column;
  padding: 1.5rem 1.4rem 1.4rem;
  border-radius: 0.95rem;
  background: #ffffff;
  border: 1px solid var(--sf-border);
  box-shadow: var(--sf-shadow-card);
  transition: border-color 0.18s ease, box-shadow 0.18s ease, translate 0.18s ease;
}

@media (prefers-reduced-motion: no-preference) {
  .sf-feature-card:hover {
    border-color: var(--sf-accent-border);
    box-shadow: var(--sf-shadow-elevated);
    translate: 0 -2px;
  }
}

.sf-feature-card::before {
  content: "";
  position: absolute;
  inset-block-start: 0;
  inset-inline: 1.4rem;
  block-size: 3px;
  border-radius: 0 0 3px 3px;
  background: var(--sf-accent);
}

.sf-feature-card-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-block-end: 0.95rem;
}

.sf-feature-icon {
  display: inline-grid;
  place-items: center;
  inline-size: 2.5rem;
  block-size: 2.5rem;
  border-radius: 0.7rem;
  background: var(--sf-accent-soft);
  border: 1px solid var(--sf-accent-border);
  color: var(--sf-accent);
}

.sf-feature-icon svg {
  inline-size: 1.3rem;
  block-size: 1.3rem;
}

.sf-feature-index {
  font-family: var(--sf-mono);
  font-size: 0.76rem;
  font-weight: 700;
  color: var(--sf-muted);
  opacity: 0.75;
}

.sf-feature-card h3 {
  margin: 0 0 0.5rem;
  font-size: 1.1rem;
  font-weight: 700;
  line-height: 1.35;
  color: var(--sf-primary);
}

.sf-feature-card p {
  margin: 0;
  color: var(--sf-muted);
  font-size: 0.95rem;
  line-height: 1.65;
}

/* Category Cover & Tag Enhancements */
.sf-card:has(> .sf-card-cover) {
  grid-row: span 4;
}

@supports not selector(:has(*)) {
  .sf-card.has-cover {
    grid-row: span 4;
  }
}

.sf-card-cover {
  display: block;
  inline-size: 100%;
  block-size: auto;
  aspect-ratio: 16 / 9;
  object-fit: cover;
  border-radius: 0.65rem;
  border: 1px solid var(--sf-border);
}

.sf-card-content {
  display: flex;
  flex-direction: column;
  gap: 0.65rem;
}

.sf-tag-row {
  display: flex;
  flex-wrap: wrap;
  flex-wrap: balance;
  gap: 0.4rem;
}

.sf-tag-chip {
  display: inline-flex;
  align-items: center;
  padding: 0.16rem 0.55rem;
  border-radius: 0.4rem;
  background: var(--sf-surface);
  border: 1px solid var(--sf-border);
  font-size: 0.76rem;
  font-weight: 600;
  color: var(--sf-text-secondary);
}

/* Subgrid Product Showcase Catalog Cards */
.sf-product-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(265px, 1fr));
  grid-auto-rows: auto;
  gap: 1.35rem;
}

.sf-product-card {
  position: relative;
  grid-row: span 4;
  display: grid;
  grid-template-rows: auto auto 1fr auto;
  grid-template-rows: subgrid;
  gap: 0.85rem;
  padding: 1.1rem;
  border-radius: 1rem;
  background: #ffffff;
  border: 1px solid var(--sf-border);
  box-shadow: var(--sf-shadow-card);
  transition: border-color 0.18s ease, box-shadow 0.18s ease, translate 0.18s ease;
}

.sf-product-card a.sf-card-link {
  color: var(--sf-primary);
  text-decoration: none;
}

.sf-product-card a.sf-card-link::after {
  content: "";
  position: absolute;
  inset: 0;
}

.sf-product-card a.sf-card-link:focus-visible {
  outline: none;
}

.sf-product-card:has(a.sf-card-link:focus-visible) {
  outline: 3px solid var(--sf-accent);
  outline-offset: 2px;
}

.sf-product-card:has(a.sf-card-link:hover) {
  border-color: var(--sf-accent-border);
  box-shadow: var(--sf-shadow-elevated);
}

@media (prefers-reduced-motion: no-preference) {
  .sf-product-card:has(a.sf-card-link:hover) {
    translate: 0 -3px;
  }
}

.sf-product-img {
  display: block;
  inline-size: 100%;
  block-size: auto;
  aspect-ratio: 4 / 3;
  object-fit: cover;
  border-radius: 0.7rem;
  background: var(--sf-surface);
  border: 1px solid var(--sf-border);
}

.sf-product-visual-placeholder {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  aspect-ratio: 4 / 3;
  border-radius: 0.7rem;
  overflow: clip;
  background:
    radial-gradient(circle at 20% 20%, var(--sf-accent-soft), transparent 58%),
    linear-gradient(135deg var(--in-oklab), var(--sf-surface) 0%, var(--sf-primary-soft) 100%);
  border: 1px solid var(--sf-border);
}

.sf-product-visual-placeholder::before {
  content: "";
  position: absolute;
  inset: 0;
  background-image:
    linear-gradient(to right, rgba(148, 163, 184, 0.14) 1px, transparent 1px),
    linear-gradient(to bottom, rgba(148, 163, 184, 0.14) 1px, transparent 1px);
  background-size: 24px 24px;
  pointer-events: none;
}

.sf-placeholder-monogram {
  position: relative;
  display: grid;
  place-items: center;
  inline-size: 3.4rem;
  block-size: 3.4rem;
  border-radius: 0.9rem;
  background: #ffffff;
  border: 1px solid var(--sf-accent-border);
  box-shadow: var(--sf-shadow-xs);
  font-family: var(--sf-font-heading);
  font-size: 1.1rem;
  font-weight: 800;
  color: var(--sf-primary);
}

.sf-placeholder-cat {
  position: relative;
  padding: 0.18rem 0.65rem;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.88);
  border: 1px solid var(--sf-border);
  font-size: 0.74rem;
  font-weight: 600;
  color: var(--sf-muted);
}

.sf-product-head {
  display: flex;
  flex-direction: column;
  gap: 0.45rem;
}

.sf-product-badges {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem;
}

.sf-sku-chip {
  display: inline-flex;
  align-items: center;
  padding: 0.14rem 0.52rem;
  border-radius: 0.35rem;
  background: var(--sf-accent-soft);
  border: 1px solid var(--sf-accent-border);
  font-family: var(--sf-mono);
  font-size: 0.73rem;
  font-weight: 700;
  color: var(--sf-accent);
}

.sf-cat-chip {
  display: inline-flex;
  align-items: center;
  padding: 0.14rem 0.52rem;
  border-radius: 0.35rem;
  background: var(--sf-surface);
  border: 1px solid var(--sf-border);
  font-size: 0.73rem;
  font-weight: 600;
  color: var(--sf-muted);
}

.sf-product-head h3 {
  margin: 0;
  font-size: 1.08rem;
  font-weight: 700;
  line-height: 1.35;
  color: var(--sf-primary);
}

.sf-product-body {
  display: flex;
  flex-direction: column;
  gap: 0.7rem;
}

.sf-product-summary {
  margin: 0;
  font-size: 0.9rem;
  line-height: 1.6;
  color: var(--sf-muted);
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  line-clamp: 3;
  overflow: clip;
}

.sf-product-facts {
  margin: 0;
  display: grid;
  gap: 0.35rem;
  padding: 0.65rem 0.75rem;
  border-radius: 0.6rem;
  background: var(--sf-surface);
  border: 1px solid var(--sf-border);
}

.sf-product-facts > div {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 0.5rem;
  font-size: 0.79rem;
}

.sf-product-facts dt {
  color: var(--sf-muted);
  font-weight: 500;
}

.sf-product-facts dd {
  margin: 0;
  font-family: var(--sf-mono);
  font-weight: 700;
  color: var(--sf-primary);
  text-align: end;
}

.sf-product-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-block-start: 0.75rem;
  border-block-start: 1px solid var(--sf-border);
  font-size: 0.83rem;
  font-weight: 700;
  color: var(--sf-accent);
}

/* Factory Photo Mosaic, KPIs & Datasheet Gallery */
.sf-factory-gallery,
.sf-spec-gallery {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: 1rem;
  margin-block-end: 1.5rem;
}

.sf-factory-photo {
  margin: 0;
  border-radius: 0.95rem;
  overflow: clip;
  border: 1px solid var(--sf-border);
  background: var(--sf-surface);
  box-shadow: var(--sf-shadow-card);
}

.sf-factory-photo img,
.sf-spec-gallery img {
  display: block;
  inline-size: 100%;
  block-size: auto;
  aspect-ratio: 16 / 10;
  object-fit: cover;
}

.sf-spec-gallery img {
  border-radius: 0.85rem;
  border: 1px solid var(--sf-border);
}

.sf-factory-methodology {
  margin: 0;
  color: var(--sf-muted);
  line-height: 1.7;
}

.sf-factory-kpis {
  margin: 1.15rem 0 0;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(135px, 1fr));
  gap: 0.65rem;
}

.sf-factory-kpis > div {
  padding: 0.75rem 0.85rem;
  border-radius: 0.65rem;
  background: var(--sf-surface);
  border: 1px solid var(--sf-border);
}

.sf-factory-kpis dt {
  font-size: 0.75rem;
  font-weight: 600;
  color: var(--sf-muted);
}

.sf-factory-kpis dd {
  margin: 0.25rem 0 0;
  font-size: 1.12rem;
  font-weight: 800;
  color: var(--sf-primary);
  font-variant-numeric: tabular-nums;
}

/* Process Timeline Block */
.sf-process-grid {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
  gap: 1.25rem;
}

.sf-process-step {
  position: relative;
  padding: 1.5rem 1.35rem;
  border-radius: 0.95rem;
  background: #ffffff;
  border: 1px solid var(--sf-border);
  box-shadow: var(--sf-shadow-card);
}

.sf-process-num {
  display: inline-grid;
  place-items: center;
  inline-size: 2.2rem;
  block-size: 2.2rem;
  margin-block-end: 0.85rem;
  border-radius: 0.6rem;
  background: var(--sf-primary);
  color: #ffffff;
  font-family: var(--sf-mono);
  font-size: 0.82rem;
  font-weight: 800;
}

.sf-process-step h3 {
  margin: 0 0 0.45rem;
  font-size: 1.06rem;
  font-weight: 700;
  color: var(--sf-primary);
}

.sf-process-step p {
  margin: 0;
  font-size: 0.92rem;
  line-height: 1.65;
  color: var(--sf-muted);
}

/* ==================== Reference Design Variants: fonts / radius / header / hero / cards ==================== */
.sf-storefront {
  --sf-font-heading: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  --sf-font-body: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  --sf-accent-strong: var(--sf-accent);
  --sf-header-bg: rgba(255, 255, 255, 0.9);
  font-family: var(--sf-font-body);
}

@supports (color: color-mix(in oklab, #4f46e5 12%, white)) {
  .sf-storefront {
    --sf-accent-strong: color-mix(in oklab, var(--sf-accent) 85%, black);
  }
}

.sf-storefront :is(h1, h2, h3, h4, .sf-brand-link, .sf-footer-brand) {
  font-family: var(--sf-font-heading);
}

/* Radius: soft keeps the base radii above */
.sf-storefront[data-radius="sharp"] :is(.sf-btn, .sf-input, .sf-textarea, .sf-nav-link, .sf-lang-switch, .sf-lang-pill, .sf-brand-mark, .sf-badge, .sf-pill-neutral, .sf-cert-pill, .sf-td-source, .sf-card, .sf-product-card, .sf-product-img, .sf-product-visual-placeholder, .sf-brand-tile, .sf-process-step, .sf-hero-spotlight, .sf-factory-photo, .sf-metric-card, .sf-feature-card, .sf-factory-panel, .sf-address-card, .sf-rfq-contact-item, .sf-rfq-form-card, .sf-hero-media, .table-wrapper, .sf-data-table tr) {
  border-radius: 2px;
}

.sf-storefront[data-radius="sharp"] .sf-accordion :is(details, summary) {
  border-radius: 2px;
}

.sf-storefront[data-radius="round"] :is(.sf-btn, .sf-nav-link, .sf-lang-switch, .sf-lang-pill, .sf-badge, .sf-pill-neutral, .sf-cert-pill, .sf-td-source) {
  border-radius: 999px;
}

.sf-storefront[data-radius="round"] :is(.sf-input, .sf-textarea, .sf-brand-mark, .sf-data-table tr) {
  border-radius: 0.9rem;
}

.sf-storefront[data-radius="round"] :is(.sf-card, .sf-product-card, .sf-process-step, .sf-hero-spotlight, .sf-factory-photo, .sf-metric-card, .sf-feature-card, .sf-factory-panel, .sf-rfq-form-card, .sf-hero-media, .table-wrapper) {
  border-radius: 1.5rem;
}

.sf-storefront[data-radius="round"] :is(.sf-address-card, .sf-rfq-contact-item, .sf-brand-tile) {
  border-radius: 1.15rem;
}

.sf-storefront[data-radius="round"] .sf-accordion :is(details, summary) {
  border-radius: 1.25rem;
}

/* Header: dark uses primary, brand uses a darkened accent; both colors are clamped to >= 4.5:1 against white */
.sf-storefront[data-header="dark"] {
  --sf-header-bg: var(--sf-primary);
}

.sf-storefront[data-header="brand"] {
  --sf-header-bg: var(--sf-accent-strong);
}

.sf-storefront:is([data-header="dark"], [data-header="brand"]) .sf-site-header {
  background: var(--sf-header-bg);
  border-block-end-color: rgba(255, 255, 255, 0.14);
  backdrop-filter: none;
  color: #ffffff;
}

.sf-storefront:is([data-header="dark"], [data-header="brand"]) :is(.sf-brand-link, .sf-brand-link:hover) {
  color: #ffffff;
}

.sf-storefront:is([data-header="dark"], [data-header="brand"]) .sf-brand-mark {
  background: #ffffff;
  color: var(--sf-header-bg);
}

.sf-storefront:is([data-header="dark"], [data-header="brand"]) .sf-nav-link {
  color: #ffffff;
}

.sf-storefront:is([data-header="dark"], [data-header="brand"]) .sf-nav-link:hover {
  background: rgba(0, 0, 0, 0.22);
  color: #ffffff;
}

.sf-storefront:is([data-header="dark"], [data-header="brand"]) .sf-nav-link[aria-current="page"] {
  background: rgba(0, 0, 0, 0.28);
  color: #ffffff;
}

.sf-storefront:is([data-header="dark"], [data-header="brand"]) .sf-nav-link[aria-current="page"]::after {
  background: #ffffff;
}

.sf-storefront:is([data-header="dark"], [data-header="brand"]) .sf-lang-switch {
  background: rgba(0, 0, 0, 0.2);
  border-color: rgba(255, 255, 255, 0.28);
}

.sf-storefront:is([data-header="dark"], [data-header="brand"]) :is(.sf-lang-pill, .sf-lang-pill:hover) {
  color: #ffffff;
}

.sf-storefront:is([data-header="dark"], [data-header="brand"]) .sf-lang-pill[aria-current="true"] {
  background: #ffffff;
  border-color: #ffffff;
  color: var(--sf-header-bg);
}

.sf-storefront:is([data-header="dark"], [data-header="brand"]) :is(.sf-nav-link, .sf-lang-pill, .sf-brand-link):focus-visible {
  outline-color: #ffffff;
}

/* Hero: split is the base layout above */
.sf-storefront[data-hero="centered"] .sf-hero-split,
.sf-storefront[data-hero="centered"] .sf-hero-split:has(.sf-hero-media, .sf-hero-spotlight) {
  grid-template-columns: minmax(0, 1fr);
  justify-items: center;
  text-align: center;
}

.sf-storefront[data-hero="centered"] :is(.sf-hero-title, .sf-hero-lead) {
  margin-inline: auto;
}

.sf-storefront[data-hero="centered"] .sf-cta-row {
  justify-content: center;
}

.sf-storefront[data-hero="centered"] :is(.sf-hero-media, .sf-hero-spotlight) {
  inline-size: 100%;
  max-inline-size: 960px;
  text-align: start;
}

.sf-storefront[data-hero="centered"] .sf-hero::before {
  mask-image: radial-gradient(ellipse at 50% 20%, black 35%, transparent 80%);
}

.sf-storefront[data-hero="banner"] .sf-hero {
  border-block-end: 0;
  background: linear-gradient(135deg var(--in-oklab), var(--sf-primary) 0%, var(--sf-accent-strong) 100%);
  color: #ffffff;
}

.sf-storefront[data-hero="banner"] .sf-hero::before {
  background-image:
    linear-gradient(to right, rgba(255, 255, 255, 0.08) 1px, transparent 1px),
    linear-gradient(to bottom, rgba(255, 255, 255, 0.08) 1px, transparent 1px);
}

.sf-storefront[data-hero="banner"] .sf-hero :is(.sf-hero-title, .sf-hero-lead) {
  color: #ffffff;
}

.sf-storefront[data-hero="banner"] .sf-hero .sf-badge {
  background: rgba(0, 0, 0, 0.22);
  border-color: rgba(255, 255, 255, 0.4);
  color: #ffffff;
}

.sf-storefront[data-hero="banner"] .sf-hero .sf-badge::before {
  background: #ffffff;
}

.sf-storefront[data-hero="banner"] .sf-hero .sf-btn {
  background: #ffffff;
  color: var(--sf-primary);
}

.sf-storefront[data-hero="banner"] .sf-hero .sf-btn:hover {
  background: #ffffff;
  text-decoration: underline;
}

.sf-storefront[data-hero="banner"] .sf-hero .sf-btn.sf-btn-secondary {
  background: transparent;
  color: #ffffff;
  border-color: rgba(255, 255, 255, 0.75);
}

.sf-storefront[data-hero="banner"] .sf-hero .sf-btn.sf-btn-secondary:hover {
  background: rgba(0, 0, 0, 0.2);
}

.sf-storefront[data-hero="banner"] .sf-hero .sf-btn:focus-visible {
  outline-color: #ffffff;
}

.sf-storefront[data-hero="banner"] .sf-hero .sf-hero-media {
  border-color: rgba(255, 255, 255, 0.25);
}

.sf-storefront[data-hero="banner"] .sf-hero .sf-hero-spotlight {
  background: rgba(15, 23, 42, 0.28);
  border-color: rgba(255, 255, 255, 0.26);
}

.sf-storefront[data-hero="banner"] .sf-hero .sf-spotlight-head {
  color: #ffffff;
}

/* Cards: bordered is the base style above */
.sf-storefront[data-cards="elevated"] :is(.sf-card, .sf-product-card, .sf-brand-tile, .sf-process-step, .sf-metric-card, .sf-feature-card, .sf-factory-panel, .sf-address-card, .sf-rfq-contact-item, .sf-rfq-form-card, .table-wrapper) {
  border-color: transparent;
  box-shadow: var(--sf-shadow-elevated);
}

.sf-storefront[data-cards="elevated"] .sf-accordion details {
  border-color: transparent;
  box-shadow: var(--sf-shadow-card);
}

.sf-storefront[data-cards="flat"] :is(.sf-card, .sf-product-card, .sf-brand-tile, .sf-process-step, .sf-metric-card, .sf-feature-card, .sf-factory-panel, .sf-address-card, .sf-rfq-contact-item, .sf-rfq-form-card) {
  background: var(--sf-surface);
  border-color: transparent;
  box-shadow: none;
}

.sf-storefront[data-cards="flat"] .sf-section-alt :is(.sf-card, .sf-product-card, .sf-brand-tile, .sf-process-step, .sf-metric-card, .sf-feature-card, .sf-factory-panel, .sf-address-card, .sf-rfq-contact-item, .sf-rfq-form-card) {
  background: var(--sf-canvas);
}

.sf-storefront[data-cards="flat"] :is(.sf-card, .sf-product-card):has(a.sf-card-link:hover) {
  border-color: var(--sf-accent-border);
}

.sf-storefront[data-cards="flat"] .sf-accordion details {
  box-shadow: none;
}

@media (max-width: 920px) {
  .sf-hero-split:has(.sf-hero-media, .sf-hero-spotlight),
  .sf-hero-split.has-visual {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (forced-colors: active) {
  .sf-feature-card,
  .sf-product-card,
  .sf-brand-tile,
  .sf-process-step,
  .sf-address-card,
  .sf-rfq-contact-item {
    border: 1px solid CanvasText;
  }
}`;

const STANDALONE_GLOBALS_CSS = `:root {
  --in-oklab: ;
  --in-oklch: ;
  --sf-primary: #0f172a;
  --sf-accent: #4f46e5;
  --sf-surface: #f8fafc;
  --sf-canvas: #ffffff;
  --sf-border: #e2e8f0;
  --sf-border-strong: #cbd5e1;
  --sf-input-border: #64748b;
  --sf-text: #0f172a;
  --sf-text-secondary: #334155;
  --sf-muted: #475569;
  --sf-error: #dc2626;
  --sf-error-bg: #fef2f2;
  --sf-success: #059669;
  --sf-hover: #f1f5f9;
  --sf-mono: ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace;
  --sf-shadow-xs: 0 1px 2px rgba(15, 23, 42, 0.04);
  --sf-shadow-card: 0 1px 2px rgba(15, 23, 42, 0.04), 0 6px 16px -4px rgba(15, 23, 42, 0.05);
  --sf-shadow-elevated: 0 4px 12px -2px rgba(15, 23, 42, 0.06), 0 20px 36px -8px rgba(15, 23, 42, 0.09);
}

@supports (background: linear-gradient(in oklab, white, black)) {
  :root {
    --in-oklab: in oklab;
    --in-oklch: in oklch;
  }
}

*, *::before, *::after {
  box-sizing: border-box;
}

body {
  margin: 0;
  font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  color: var(--sf-text);
  background: var(--sf-canvas);
  line-height: 1.6;
  -webkit-font-smoothing: antialiased;
}

a {
  color: var(--sf-accent);
  text-decoration: none;
}

a:hover {
  text-decoration: underline;
}

.sf-storefront {
  --sf-accent-soft: #eef2ff;
  --sf-accent-border: #c7d2fe;
  --sf-accent-hover: #4338ca;
  --sf-primary-soft: #f1f5f9;
  min-block-size: 100dvh;
  display: flex;
  flex-direction: column;
  background: var(--sf-canvas);
  color: var(--sf-text);
}

@supports (color: color-mix(in oklab, #4f46e5 12%, white)) {
  .sf-storefront {
    --sf-accent-soft: color-mix(in oklab, var(--sf-accent) 10%, white);
    --sf-accent-border: color-mix(in oklab, var(--sf-accent) 26%, white);
    --sf-accent-hover: color-mix(in oklab, var(--sf-accent) 88%, black);
    --sf-primary-soft: color-mix(in oklab, var(--sf-primary) 7%, white);
  }
}

.sf-storefront > main { flex: 1; }

.sf-container {
  max-inline-size: 1200px;
  margin-inline: auto;
  padding-inline: clamp(1.25rem, 3vw, 2rem);
}

.sf-section {
  padding-block: clamp(3.25rem, 6vw, 4.75rem);
  border-block-end: 1px solid var(--sf-border);
}

.sf-section-alt { background: var(--sf-surface); }

.sf-section-header {
  max-inline-size: 68ch;
  margin-block-end: 2rem;
}

.sf-eyebrow {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  font-size: 0.78rem;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--sf-accent);
  margin-block-end: 0.6rem;
}

.sf-section-title {
  margin: 0;
  font-size: clamp(1.55rem, 2.5vw, 2.1rem);
  font-weight: 800;
  letter-spacing: -0.025em;
  line-height: 1.25;
  color: var(--sf-primary);
}

.sf-section-subtitle {
  margin: 0.65rem 0 0;
  color: var(--sf-muted);
  font-size: 1rem;
  line-height: 1.65;
}

.visually-hidden:where(:not(:focus-within, :active)) {
  position: absolute !important;
  clip-path: inset(50%) !important;
  overflow: hidden !important;
  width: 1px !important;
  height: 1px !important;
  margin: -1px !important;
  padding: 0 !important;
  border: 0 !important;
  white-space: nowrap !important;
}

.sf-site-header {
  position: sticky;
  inset-block-start: 0;
  z-index: 30;
  border-block-end: 1px solid var(--sf-border);
  background: rgba(255, 255, 255, 0.9);
  backdrop-filter: blur(14px);
}

.sf-header-inner {
  display: flex;
  flex-wrap: wrap;
  align-items: safe center;
  justify-content: space-between;
  gap: 0.875rem 1.5rem;
  min-block-size: 4.25rem;
  padding-block: 0.625rem;
}

.sf-brand-link {
  display: inline-flex;
  align-items: center;
  gap: 0.65rem;
  font-weight: 800;
  font-size: 1.08rem;
  letter-spacing: -0.02em;
  color: var(--sf-primary);
}

.sf-brand-link:hover {
  text-decoration: none;
  color: var(--sf-accent);
}

.sf-brand-mark {
  display: grid;
  inline-size: 2rem;
  block-size: 2rem;
  flex: 0 0 2rem;
  place-items: center;
  border-radius: 0.55rem;
  background: var(--sf-primary);
  color: #ffffff;
  font-size: 0.78rem;
  font-weight: 800;
  box-shadow: var(--sf-shadow-xs);
}

.sf-nav-links {
  display: flex;
  flex-wrap: wrap;
  flex-wrap: balance;
  align-items: center;
  gap: 0.35rem;
}

.sf-nav-link {
  position: relative;
  display: inline-flex;
  align-items: center;
  padding: 0.45rem 0.85rem;
  border-radius: 0.5rem;
  font-size: 0.925rem;
  font-weight: 500;
  color: var(--sf-text-secondary);
}

.sf-nav-link:hover {
  background: var(--sf-hover);
  color: var(--sf-primary);
  text-decoration: none;
}

.sf-nav-link:focus-visible,
.sf-lang-pill:focus-visible,
.sf-brand-link:focus-visible {
  outline: 3px solid var(--sf-accent);
  outline-offset: 2px;
}

.sf-nav-link[aria-current="page"] {
  font-weight: 700;
  color: var(--sf-accent);
  background: var(--sf-accent-soft);
}

.sf-nav-link[aria-current="page"]::after {
  content: "";
  position: absolute;
  inset-inline: 0.65rem;
  inset-block-end: 0.2rem;
  block-size: 2px;
  border-radius: 2px;
  background: var(--sf-accent);
}

.sf-lang-switch {
  display: inline-flex;
  align-items: center;
  padding: 0.2rem;
  border-radius: 0.55rem;
  background: var(--sf-surface);
  border: 1px solid var(--sf-border);
  gap: 0.2rem;
}

.sf-lang-pill {
  padding: 0.22rem 0.58rem;
  border-radius: 0.4rem;
  font-size: 0.76rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--sf-muted);
  border: 1px solid transparent;
}

.sf-lang-pill:hover {
  color: var(--sf-primary);
  text-decoration: none;
}

.sf-lang-pill[aria-current="true"] {
  background: #ffffff;
  color: var(--sf-primary);
  font-weight: 700;
  border-color: var(--sf-border-strong);
  box-shadow: var(--sf-shadow-xs);
}

.sf-hero {
  position: relative;
  overflow: clip;
  padding-block: clamp(3.5rem, 7vw, 5.5rem);
  border-block-end: 1px solid var(--sf-border);
  background:
    radial-gradient(circle at 10% 15%, var(--sf-accent-soft), transparent 42%),
    linear-gradient(180deg var(--in-oklab), #ffffff 0%, var(--sf-surface) 100%);
}

.sf-hero::before {
  content: "";
  position: absolute;
  inset: 0;
  background-image:
    linear-gradient(to right, rgba(148, 163, 184, 0.11) 1px, transparent 1px),
    linear-gradient(to bottom, rgba(148, 163, 184, 0.11) 1px, transparent 1px);
  background-size: 36px 36px;
  mask-image: radial-gradient(ellipse at 30% 25%, black 35%, transparent 82%);
  pointer-events: none;
}

.sf-hero-inner { position: relative; z-index: 1; }

.sf-hero-split {
  display: grid;
  gap: 2.5rem;
  align-items: center;
}

.sf-hero-split:has(.sf-hero-media) {
  grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr);
}

.sf-badge {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.32rem 0.85rem;
  border-radius: 999px;
  background: var(--sf-accent-soft);
  border: 1px solid var(--sf-accent-border);
  color: var(--sf-accent);
  font-size: 0.82rem;
  font-weight: 700;
  margin-block: 0 1.1rem;
}

.sf-badge::before {
  content: "";
  inline-size: 0.45rem;
  block-size: 0.45rem;
  border-radius: 50%;
  background: var(--sf-accent);
}

.sf-hero-title {
  margin-block: 0 1.1rem;
  font-size: clamp(2rem, 3.8vw, 3.1rem);
  font-weight: 800;
  line-height: 1.15;
  letter-spacing: -0.03em;
  color: var(--sf-primary);
  max-inline-size: 24ch;
}

.sf-hero-lead {
  margin-block: 0 1.85rem;
  font-size: clamp(1.02rem, 1.4vw, 1.18rem);
  line-height: 1.7;
  color: var(--sf-muted);
  max-inline-size: 64ch;
}

.sf-cta-row {
  display: flex;
  flex-wrap: wrap;
  gap: 0.875rem;
}

.sf-storefront #catalog { scroll-margin-block-start: 6.5rem; }
.sf-hero-product {
  display: flex;
  align-items: center;
  gap: 1rem;
  padding: .85rem 1.25rem;
  min-height: 3rem;
  font-size: .9rem;
  font-weight: 600;
  color: white;
  background: var(--sf-primary);
  overflow-wrap: anywhere;
}
.sf-hero-product span:first-child { letter-spacing: .08em; }
.sf-hero-product span:last-child { margin-inline-start: auto; }
.sf-hero-product:is(:hover, :focus-visible) { text-decoration: underline; text-underline-offset: .2em; }
.sf-hero-product:focus-visible { outline: 2px solid white; outline-offset: -4px; }
.sf-collection-links:has(> a:nth-child(3):last-child) { grid-template-columns: 1fr; }
.sf-collection-links {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  column-gap: 1.25rem;
  margin-block-start: 1.25rem;
  text-align: start;
}
.sf-collection-links a {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.45rem;
  min-block-size: 3rem;
  padding-block: 0.5rem;
  border-block-start: 1px solid var(--sf-border);
  color: inherit;
  font-size: 0.9rem;
  font-weight: 600;
  overflow-wrap: anywhere;
}
.sf-collection-links a:is(:hover, :focus-visible) { text-decoration: underline; text-underline-offset: 0.22em; }
.sf-collection-links small { white-space: nowrap; font-variant-numeric: tabular-nums; }
.sf-hero-media {
  border-radius: 1rem;
  overflow: clip;
  border: 1px solid var(--sf-border);
  background: #ffffff;
  box-shadow: var(--sf-shadow-elevated);
}

.sf-hero-media img {
  display: block;
  inline-size: 100%;
  block-size: auto;
  object-fit: cover;
}

.sf-metrics-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 1rem;
  margin: 2.5rem 0 0;
}

.sf-metric-card {
  position: relative;
  padding: 1.25rem 1.35rem;
  border-radius: 0.875rem;
  background: #ffffff;
  border: 1px solid var(--sf-border);
  box-shadow: var(--sf-shadow-card);
}

.sf-metric-card::before {
  content: "";
  position: absolute;
  inset-block-start: 0;
  inset-inline: 1.25rem;
  block-size: 2px;
  border-radius: 2px;
  background: var(--sf-accent);
  opacity: 0.7;
}

.sf-metric-card dt {
  font-size: 0.82rem;
  font-weight: 600;
  color: var(--sf-muted);
}

.sf-metric-card dd {
  margin: 0.45rem 0 0;
  font-size: 1.6rem;
  font-weight: 800;
  letter-spacing: -0.02em;
  line-height: 1.15;
  color: var(--sf-primary);
  font-variant-numeric: tabular-nums;
}

.sf-metric-unit {
  font-size: 0.95rem;
  font-weight: 600;
  color: var(--sf-muted);
}

.sf-card-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
  grid-auto-rows: auto;
  gap: 1.25rem;
}

.sf-card {
  grid-row: span 3;
  display: grid;
  grid-template-rows: auto 1fr auto;
  grid-template-rows: subgrid;
  gap: 0.75rem;
  padding: 1.5rem;
  border-radius: 0.95rem;
  background: #ffffff;
  border: 1px solid var(--sf-border);
  box-shadow: var(--sf-shadow-card);
  transition: border-color 0.18s ease, box-shadow 0.18s ease, translate 0.18s ease;
}

.sf-card:has(a.sf-card-link) { position: relative; }
.sf-card a.sf-card-link { color: var(--sf-primary); text-decoration: none; }
.sf-card a.sf-card-link::after { content: ""; position: absolute; inset: 0; }
.sf-card a.sf-card-link:focus-visible { outline: none; }
.sf-card:has(a.sf-card-link:focus-visible) { outline: 3px solid var(--sf-accent); outline-offset: 2px; }
.sf-card:has(a.sf-card-link:hover) { border-color: var(--sf-accent-border); box-shadow: var(--sf-shadow-elevated); }

.sf-card h3 { margin: 0; font-size: 1.18rem; font-weight: 700; color: var(--sf-primary); }
.sf-card p { margin: 0; color: var(--sf-muted); font-size: 0.95rem; line-height: 1.65; }
.sf-card footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-block-start: 0.875rem;
  border-block-start: 1px solid var(--sf-border);
  font-size: 0.82rem;
  font-weight: 600;
  color: var(--sf-accent);
}

.sf-pill-neutral {
  display: inline-flex;
  align-items: center;
  padding: 0.2rem 0.65rem;
  border-radius: 999px;
  background: var(--sf-surface);
  border: 1px solid var(--sf-border);
  color: var(--sf-text-secondary);
  font-size: 0.78rem;
  font-weight: 600;
}

.sf-spec-meta-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  margin-block-end: 1.25rem;
}

.table-wrapper {
  overflow: auto;
  max-inline-size: 100%;
  max-block-size: min(540px, 80dvh);
  container-type: inline-size;
  scrollbar-gutter: stable;
  overscroll-behavior: contain;
  border: 1px solid var(--sf-border);
  border-radius: 0.95rem;
  background: #ffffff;
  box-shadow: var(--sf-shadow-card);
}

.table-wrapper:focus-visible { outline: 3px solid var(--sf-accent); outline-offset: 2px; }

.sf-data-table {
  inline-size: 100%;
  border-collapse: separate;
  border-spacing: 0;
  text-align: start;
  font-size: 0.94rem;
}

.sf-data-table caption {
  padding: 0.95rem 1.25rem;
  font-weight: 700;
  font-size: 0.9rem;
  text-align: start;
  color: var(--sf-text-secondary);
  background: var(--sf-surface);
  border-block-end: 1px solid var(--sf-border);
}

.sf-data-table thead { position: sticky; inset-block-start: 0; z-index: 1; background: var(--sf-surface); }
.sf-data-table thead th {
  font-size: 0.78rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--sf-muted);
  background: var(--sf-surface);
}

.sf-data-table th, .sf-data-table td {
  padding: 0.9rem 1.25rem;
  border-block-end: 1px solid var(--sf-border);
  white-space: nowrap;
}

.sf-data-table tbody tr:last-child th, .sf-data-table tbody tr:last-child td { border-block-end: 0; }
.sf-data-table tbody tr:hover td, .sf-data-table tbody tr:hover th { background: #f8fafc; }
.sf-data-table tbody th { position: sticky; inset-inline-start: 0; background: #ffffff; font-weight: 600; color: var(--sf-primary); }

.sf-td-mono { font-family: var(--sf-mono); font-variant-numeric: tabular-nums; font-weight: 600; color: var(--sf-primary); }
.sf-td-source {
  display: inline-flex;
  align-items: center;
  padding: 0.18rem 0.55rem;
  border-radius: 0.375rem;
  background: var(--sf-surface);
  border: 1px solid var(--sf-border);
  color: var(--sf-muted);
  font-family: var(--sf-mono);
  font-size: 0.78rem;
}

.sf-pending {
  display: inline-flex;
  align-items: center;
  padding: 0.2rem 0.6rem;
  border: 1px dashed var(--sf-border);
  border-radius: 0.375rem;
  color: var(--sf-muted);
  font-weight: 500;
}

@container (width < 600px) {
  .sf-data-table, .sf-data-table thead, .sf-data-table tbody, .sf-data-table tr, .sf-data-table th, .sf-data-table td {
    display: block;
    white-space: normal;
  }
  .sf-data-table thead { display: none; }
  .sf-data-table tr { margin: 0.75rem; border: 1px solid var(--sf-border); border-radius: 0.65rem; overflow: clip; }
  .sf-data-table tbody th { position: sticky; inset-block-start: 0; z-index: 2; background: var(--sf-surface); }
  .sf-data-table td:nth-child(2)::before { content: var(--label-2, "Value") ": "; font-weight: 600; color: var(--sf-muted); }
  .sf-data-table td:nth-child(3)::before { content: var(--label-3, "Source") ": "; font-weight: 600; color: var(--sf-muted); }
  .sf-data-table td:nth-child(4)::before { content: var(--label-4, "Spec") ": "; font-weight: 600; color: var(--sf-muted); }
  .sf-data-table td:nth-child(5)::before { content: var(--label-5, "Spec") ": "; font-weight: 600; color: var(--sf-muted); }
  .sf-data-table td:nth-child(6)::before { content: var(--label-6, "Spec") ": "; font-weight: 600; color: var(--sf-muted); }
}

.sf-factory-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.1fr) minmax(0, 0.9fr);
  gap: 1.5rem;
  align-items: start;
}

.sf-factory-panel {
  padding: 1.75rem;
  border-radius: 1rem;
  background: #ffffff;
  border: 1px solid var(--sf-border);
  box-shadow: var(--sf-shadow-card);
}

.sf-factory-entity { display: flex; flex-wrap: wrap; align-items: center; gap: 0.65rem; margin-block-end: 0.85rem; }
.sf-factory-entity strong { font-size: 1.15rem; color: var(--sf-primary); }
.sf-cert-grid { display: flex; flex-wrap: wrap; gap: 0.65rem; margin-block: 1.15rem 0; }
.sf-cert-pill {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  padding: 0.45rem 0.9rem;
  border-radius: 0.6rem;
  background: var(--sf-accent-soft);
  border: 1px solid var(--sf-accent-border);
  color: var(--sf-primary);
  font-size: 0.88rem;
  font-weight: 600;
}
.sf-cert-check { color: var(--sf-accent); font-weight: 800; }
.sf-address-list { display: grid; gap: 0.75rem; }
.sf-address-card { padding: 1rem 1.15rem; border-radius: 0.75rem; background: var(--sf-surface); border: 1px solid var(--sf-border); }
.sf-address-head { display: flex; align-items: center; gap: 0.5rem; font-size: 0.85rem; font-weight: 700; color: var(--sf-primary); margin-block-end: 0.3rem; }
.sf-address-card p { margin: 0; font-size: 0.9rem; color: var(--sf-muted); }

.sf-accordion-list { max-inline-size: 860px; }
.sf-accordion details {
  border: 1px solid var(--sf-border);
  border-radius: 0.85rem;
  margin-block-end: 0.85rem;
  background: #ffffff;
  box-shadow: var(--sf-shadow-xs);
}
.sf-accordion details[open] { border-color: var(--sf-accent-border); box-shadow: var(--sf-shadow-card); }
.sf-accordion summary {
  list-style: none;
  display: flex;
  align-items: center;
  gap: 0.75ch;
  padding: 1.1rem 1.35rem;
  font-weight: 600;
  color: var(--sf-primary);
  cursor: pointer;
}
.sf-accordion summary::-webkit-details-marker { display: none; }
.sf-accordion summary:hover { background: var(--sf-hover); border-radius: 0.85rem; }
.sf-accordion summary:focus-visible { outline: 3px solid var(--sf-accent); outline-offset: 2px; border-radius: 0.75rem; }
.sf-accordion summary::before {
  content: "";
  inline-size: 1.1em;
  block-size: 1.1em;
  flex-shrink: 0;
  background-color: var(--sf-accent);
  mask: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20' fill='currentColor'%3E%3Cpath fill-rule='evenodd' d='M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z' clip-rule='evenodd'/%3E%3C/svg%3E") no-repeat center / contain;
  rotate: -90deg;
}
.sf-accordion details[open] > summary::before { rotate: 0deg; }
.sf-accordion-answer { padding: 0 1.35rem 1.25rem 2.75rem; color: var(--sf-muted); line-height: 1.7; }

.sf-rfq-layout {
  display: grid;
  grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.1fr);
  gap: 2.25rem;
  align-items: start;
}
.sf-rfq-contact-cards { display: grid; gap: 0.75rem; margin-block-start: 1.5rem; }
.sf-rfq-contact-item { padding: 1rem 1.15rem; border-radius: 0.8rem; background: #ffffff; border: 1px solid var(--sf-border); box-shadow: var(--sf-shadow-xs); }
.sf-rfq-contact-item span { display: block; font-size: 0.78rem; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; color: var(--sf-muted); }
.sf-rfq-contact-item a { display: inline-block; margin-block-start: 0.2rem; font-size: 0.98rem; font-weight: 700; color: var(--sf-primary); }
.sf-rfq-form-card { padding: clamp(1.5rem, 3vw, 2.25rem); border-radius: 1.1rem; background: #ffffff; border: 1px solid var(--sf-border); box-shadow: var(--sf-shadow-elevated); }

.sf-form-group { display: flex; flex-direction: column; align-items: flex-start; gap: 0.28rem; margin-block-end: 1.25rem; }
.sf-form-group label { font-weight: 600; font-size: 0.92rem; color: var(--sf-primary); }
.sf-required-star { color: var(--sf-error); }
.sf-hint { display: block; color: var(--sf-muted); font-size: 0.84rem; }
.sf-input, .sf-textarea {
  inline-size: 100%;
  font: inherit;
  font-size: max(1rem, 1em);
  padding: 0.72rem 0.9rem;
  min-block-size: 48px;
  border: 1.5px solid var(--sf-input-border);
  border-radius: 0.6rem;
  background: #ffffff;
  color: var(--sf-text);
}
.sf-input:focus-visible, .sf-textarea:focus-visible, .sf-btn:focus-visible { outline: 3px solid var(--sf-accent); outline-offset: 2px; }
.sf-error-msg { display: none; color: var(--sf-error); font-size: 0.86rem; margin-block-start: 0.25rem; font-weight: 500; }
:is(.sf-input, .sf-textarea):is(:user-invalid, .user-invalid-fallback) { border-color: var(--sf-error); background-color: var(--sf-error-bg); }
:is(.sf-input, .sf-textarea):is(:user-invalid, .user-invalid-fallback) + .sf-error-msg { display: block; }
:is(.sf-input, .sf-textarea):is(:user-valid, .user-valid-fallback) { border-color: var(--sf-success); }

.sf-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  min-block-size: 48px;
  padding: 0.75rem 1.5rem;
  font: inherit;
  font-size: 0.95rem;
  font-weight: 600;
  border-radius: 0.6rem;
  border: 1px solid transparent;
  cursor: pointer;
  background: var(--sf-accent);
  color: #ffffff;
}
.sf-btn:hover { background: var(--sf-accent-hover); text-decoration: none; }
.sf-btn:disabled { opacity: 0.68; cursor: not-allowed; }
.sf-btn-block { inline-size: 100%; }
.sf-btn-secondary { background: #ffffff; color: var(--sf-primary); border: 1.5px solid var(--sf-border-strong); }
.sf-btn-secondary:hover { background: var(--sf-hover); }

.sf-site-footer { padding-block: 3rem 2rem; background: var(--sf-primary); color: #f8fafc; }
.sf-footer-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.3fr) minmax(0, 0.8fr) minmax(0, 1.1fr);
  gap: 2rem;
  padding-block-end: 2rem;
  border-block-end: 1px solid rgba(255, 255, 255, 0.12);
}
.sf-footer-brand { font-size: 1.12rem; font-weight: 800; margin: 0 0 0.65rem; color: #ffffff; }
.sf-footer-heading { font-size: 0.78rem; font-weight: 700; letter-spacing: 0.06em; text-transform: uppercase; color: #94a3b8; margin: 0 0 0.85rem; }
.sf-footer-links { list-style: none; padding: 0; margin: 0; display: grid; gap: 0.5rem; }
.sf-footer-links a { color: #cbd5e1; font-size: 0.92rem; }
.sf-footer-links a:hover { color: #ffffff; }
.sf-footer-meta { margin: 0 0 0.5rem; color: #cbd5e1; font-size: 0.92rem; }
.sf-footer-addr { margin: 0.35rem 0 0; color: #94a3b8; font-size: 0.86rem; }
.sf-footer-bottom {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0.75rem;
  padding-block-start: 1.25rem;
  font-size: 0.82rem;
  color: #94a3b8;
}

@media (max-width: 920px) {
  .sf-hero-split:has(.sf-hero-media),
  .sf-factory-grid,
  .sf-rfq-layout,
  .sf-footer-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

${STOREFRONT_VARIANT_CSS}
/* 规格从标签下方起排，长尺寸可在乘号和斜线处分行。 */
.sf-product-grid, .sf-product-card, .sf-product-body, .sf-product-facts,
.sf-product-facts > div, .sf-hero-copy, .sf-rfq-layout > *, .sf-metric-card { min-inline-size: 0; }
.sf-product-facts { grid-template-columns: minmax(0, 1fr); }
.sf-product-facts > div { display: grid; gap: .15rem; grid-template-columns: minmax(0, 1fr); }
.sf-product-facts dd { text-align: start; font-size: .9rem; font-variant-numeric: tabular-nums; }
.sf-product-card, .sf-product-facts dd, .sf-metric-card dd, .sf-data-table :is(th,td),
.sf-inquiry-product, .sf-footer-meta, .sf-hero-title, .sf-td-source { overflow-wrap: anywhere; white-space: normal; }
.sf-inquiry-product { min-inline-size: 0; padding: 1rem; margin: 0 0 1.5rem; border: 1px solid var(--sf-border); background: var(--sf-surface); }
.sf-inquiry-product legend { font-weight: 700; }
.sf-footer-meta a { display: block; color: inherit; text-decoration: underline; padding-block: .4rem; }
.sf-rfq-contact-cards a { overflow-wrap: anywhere; }
.sf-mobile-nav, .sf-product-visual-placeholder { display: none; }
.sf-site-header { backdrop-filter: none; }
.sf-storefront[data-industry="apparel"] .sf-product-img,
.sf-storefront[data-industry="apparel"][data-page="product-detail"] .sf-hero-media img { object-fit: contain; background: white; }
.sf-storefront[data-industry="apparel"] .sf-product-img { aspect-ratio: 2 / 1; height: auto; }
.sf-storefront[data-industry="apparel"][data-page="home"] .sf-product-grid { grid-template-columns: repeat(auto-fit, minmax(min(100%, 26rem), 1fr)); }
.sf-storefront[data-industry="apparel"] .sf-product-card { border: 0; border-radius: 0; box-shadow: none; border-bottom: 1px solid var(--sf-border); }
.sf-storefront[data-industry="apparel"] .sf-hero-media { box-shadow: none; border-radius: 0; }
.sf-storefront[data-industry="components"] .sf-product-grid { grid-template-columns: repeat(auto-fit, minmax(min(100%, 19rem), 1fr)); gap: 1px; background: var(--sf-border); border: 1px solid var(--sf-border); }
.sf-storefront[data-industry="components"] .sf-product-card { border-radius: 0; border: 0; box-shadow: none; }
.sf-storefront[data-industry="components"] .sf-product-summary { display: block; overflow: visible; }
.sf-storefront[data-industry="components"][data-page="home"] .sf-hero { padding-block: 2.5rem; }
.sf-storefront[data-industry="components"][data-page="home"] .sf-hero-title { font-size: clamp(2rem, 4vw, 3.4rem); }
.sf-storefront[data-industry="components"][data-page="home"] .sf-hero-spotlight { display: none; }
.sf-storefront[data-industry="components"][data-page="home"] .sf-hero-split:not(:has(img)) { grid-template-columns: 1fr; }
.sf-filter { display: flex; flex-wrap: wrap; gap: .75rem; align-items: center; margin-block: 1.25rem; }
.sf-filter input { width: min(100%, 26rem); min-height: 48px; }
.sf-filter button { color: var(--sf-accent); background: none; border: 0; cursor: pointer; min-height: 48px; }
.sf-data-table tr[hidden] { display: none; }
@container (width < 600px) {
  .sf-data-table caption { display: block; inline-size: 100%; box-sizing: border-box; }
}
@media (max-width: 600px) {
  .sf-filter { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: .5rem; }
  .sf-filter :is(label, output) { grid-column: 1 / -1; }
  .sf-filter input { min-width: 0; }
  .sf-filter output:empty { display: none; }
  .sf-storefront[data-industry="components"] .sf-metric-card dd { font-size: 1.2rem; }
}
@media (max-width: 900px) {
  .sf-header-inner { flex-wrap: nowrap; min-height: 56px; min-block-size: 56px; gap: .25rem; padding-block: .25rem; }
  .sf-brand-link { min-width: 0; font-size: .92rem; margin-inline-end: auto; }
  .sf-brand-mark, .sf-header-inner > .sf-nav-links { display: none; }
  .sf-mobile-nav { display: block; position: relative; order: 3; color: var(--sf-primary); }
  .sf-storefront:is([data-header="dark"],[data-header="brand"]) .sf-mobile-nav summary { color: white; }
  .sf-mobile-nav summary, .sf-mobile-nav a, .sf-header-inner .sf-lang-pill { display: grid; place-items: center; cursor: pointer; min-height: 48px; min-width: 48px; }
  .sf-mobile-nav nav { position: absolute; right: 0; top: 100%; width: min(78vw, 19rem); background: white; border: 1px solid var(--sf-border); }
  .sf-mobile-nav a { color: var(--sf-primary); border-bottom: 1px solid var(--sf-border); }
  .sf-mobile-nav :focus-visible { outline: 3px solid currentColor; }
  .sf-hero-title { font-size: clamp(1.75rem, 8vw, 2.6rem); }
  .sf-data-table .sf-td-source { max-inline-size: 100%; }
}
.sf-storefront[data-industry="apparel"] .sf-hero { background: var(--sf-surface); padding-block: clamp(1.4rem, 4vw, 4rem); }
.sf-storefront[data-industry="apparel"] .sf-hero::before { display: none; }
.sf-storefront[data-industry="apparel"] .sf-hero-media { border: 0; }
.sf-storefront[data-industry="apparel"] .sf-hero .sf-btn { border-radius: 0; box-shadow: none; }
.sf-storefront[data-industry="apparel"] .sf-badge { padding: 0; border: 0; background: none; }
.sf-storefront[data-industry="apparel"] .sf-badge::before { display: none; }
.sf-storefront[data-industry="apparel"] .sf-hero-title { text-wrap: balance; }
.sf-storefront[data-industry="apparel"] .sf-metric-card { background: transparent; border: 0; border-radius: 0; box-shadow: none; padding-inline: 0; }
.sf-storefront[data-industry="apparel"] .sf-metric-card::before { display: none; }
.sf-storefront[data-industry="apparel"] .sf-metrics-grid { border-top: 1px solid var(--sf-border); }
.sf-storefront[data-industry="components"] .sf-hero { background: white; }
.sf-storefront[data-industry="components"] .sf-section { padding-block: 2.4rem; }
.sf-storefront[data-industry="components"] :is(.sf-btn, .sf-input, .table-wrapper) { border-radius: 2px; box-shadow: none; }
@media (min-width: 901px) {
  .sf-storefront[data-industry="apparel"] .sf-hero-split:has(.sf-hero-media) { grid-template-columns: minmax(0, 4fr) minmax(0, 6fr); }
}
@media (max-width: 900px) {
  .sf-storefront[data-industry="apparel"] .sf-hero-split:has(.sf-hero-media) { grid-template-columns: minmax(0, 1fr); gap: 1.25rem; }
  .sf-storefront[data-industry="apparel"] .sf-hero-media { grid-row: 1; }
  .sf-storefront[data-industry="apparel"] .sf-metrics-grid { grid-template-columns: 1fr 1fr; }
  .sf-storefront[data-industry="apparel"] .sf-metric-card dd { font-size: 1.15rem; }
}

`;

const STANDALONE_RFQ_CLIENT_TSX = `"use client";

import React, { useEffect, useId, useRef, useState } from "react";

export interface RfqFormClientProps {
  product?: { productName: string; sku: string; specifications: string; sourcePage: string };
  choices?: Record<string, { productName: string; sku: string; specifications: string; sourcePage: string }>;
  headingId: string;
  tenantId: string;
  locale: string;
  submitEndpoint: string;
  customLabels?: {
    requirementsLabel?: string;
    requirementsHint?: string;
    submitLabel?: string;
  };
}

const LABELS: Record<
  string,
  {
    fullName: string;
    email: string;
    emailHint: string;
    emailError: string;
    phone: string;
    requirements: string;
    requirementsHint: string;
    requirementsError: string;
    nameError: string;
    submit: string;
    submitting: string;
    success: string;
  }
> = {
  en: {
    fullName: "Full Name & Company",
    email: "Work Email Address",
    emailHint: "Format: engineer@company.com",
    emailError: "Enter a valid work email address in the format engineer@company.com.",
    phone: "Phone / WhatsApp (Optional)",
    requirements: "Workpiece Specs & Target Cycle Time",
    requirementsHint: "Include material, max dimensions (mm), and daily output target.",
    requirementsError: "Describe your request in at least 10 characters.",
    nameError: "Please enter your name or company name.",
    submit: "Send Engineering RFQ",
    submitting: "Submitting RFQ...",
    success: "Thank you. Your inquiry has been recorded.",
  },
  zh: {
    fullName: "您的姓名与企业名称",
    email: "企业联系邮箱",
    emailHint: "格式示例：engineer@company.com",
    emailError: "请输入格式正确的联系邮箱，例如 engineer@company.com。",
    phone: "联系电话 / 微信 / WhatsApp（选填）",
    requirements: "工件材质、尺寸与节拍技术要求",
    requirementsHint: "请简要说明工件尺寸(mm)、材质及期望产能节拍。",
    requirementsError: "请用至少 10 个字符说明采购需求。",
    nameError: "请填写您的姓名或公司名称。",
    submit: "提交工程技术询盘",
    submitting: "正在提交询盘...",
    success: "您的询盘已登记。",
  },
  vi: {
    fullName: "Họ tên & Tên công ty",
    email: "Email công việc",
    emailHint: "Định dạng: engineer@company.com",
    emailError: "Vui lòng nhập địa chỉ email hợp lệ theo định dạng engineer@company.com.",
    phone: "Số điện thoại / WhatsApp / Zalo (Tùy chọn)",
    requirements: "Kích thước phôi & Yêu cầu kỹ thuật",
    requirementsHint: "Ghi rõ vật liệu, kích thước tối đa (mm) và sản lượng mục tiêu.",
    requirementsError: "Vui lòng nhập ít nhất 10 ký tự mô tả yêu cầu gia công của bạn.",
    nameError: "Vui lòng nhập họ tên hoặc tên công ty.",
    submit: "Gửi yêu cầu báo giá kỹ thuật",
    submitting: "Đang gửi...",
    success: "Đã nhận yêu cầu! Đội ngũ kỹ sư sẽ phản hồi trong vòng 24 giờ làm việc.",
  },
};

/** 渲染支持本地容器接口与静态模式外部收件网关切换的无障碍工程询盘表单。 */
export function RfqFormClient({
  headingId,
  tenantId,
  locale,
  submitEndpoint,
  customLabels,
  product: directProduct,
  choices,
}: RfqFormClientProps) {
  const [selected, setSelected] = useState("");
  useEffect(() => {
    if (!choices) return;
    const slug = new URLSearchParams(window.location.search).get("product") ?? "";
    if (!slug || !Object.hasOwn(choices, slug)) return;
    setSelected(slug);
    // 静态页面从当前地址恢复已经过目录核验的选款上下文。
    for (const link of document.querySelectorAll<HTMLAnchorElement>(".sf-lang-switch a")) {
      const url = new URL(link.href);
      url.searchParams.set("product", slug);
      link.href = url.href;
    }
  }, [choices]);
  const product = directProduct ?? (choices && Object.hasOwn(choices, selected) ? choices[selected] : undefined);
  const uid = useId();
  const formRef = useRef<HTMLFormElement | null>(null);
  const announcerRef = useRef<HTMLDivElement | null>(null);
  // 服务端只接受 JSON，事件绑定前禁止浏览器以原生表单格式提前提交。
  const [ready, setReady] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submittedMsg, setSubmittedMsg] = useState<string | null>(null);

  const resolvedEndpoint =
    process.env.NEXT_PUBLIC_INQUIRY_ENDPOINT?.trim() || submitEndpoint;
  const baseLabels = LABELS[locale] ?? LABELS.en;
  const t = {
    ...baseLabels,
    ...(customLabels?.requirementsLabel ? { requirements: customLabels.requirementsLabel } : {}),
    ...(customLabels?.requirementsHint ? { requirementsHint: customLabels.requirementsHint } : {}),
    ...(customLabels?.submitLabel ? { submit: customLabels.submitLabel } : {}),
  };

  useEffect(() => {
    const form = formRef.current;
    if (!form) return;
    setReady(true);

    const supportsUserInvalid =
      typeof CSS !== "undefined" &&
      typeof CSS.supports === "function" &&
      CSS.supports("selector(:user-invalid)");

    const dirtyState = new WeakMap<
      Element,
      { hasInteracted: boolean; hasBlurred: boolean }
    >();
    const flagged = new WeakSet<Element>();
    const announced = new WeakSet<Element>();
    let announceTimer: ReturnType<typeof setTimeout> | undefined;
    let announcedField: Element | null = null;

    const linkError = (
      el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
      shown: boolean
    ) => {
      const errorId = el.dataset.error;
      if (!errorId) return;
      const ids = (el.getAttribute("aria-describedby") || "")
        .split(/\\s+/)
        .filter((id) => id && id !== errorId);
      if (shown) ids.push(errorId);
      if (ids.length) el.setAttribute("aria-describedby", ids.join(" "));
      else el.removeAttribute("aria-describedby");
    };

    const spokenText = (node: HTMLElement): string => {
      const copy = node.cloneNode(true) as HTMLElement;
      copy.querySelectorAll('[aria-hidden="true"]').forEach((n) => n.remove());
      copy.querySelectorAll('[role="img"][aria-label]').forEach((n) => {
        n.replaceWith(\`\${n.getAttribute("aria-label")}: \`);
      });
      return (copy.textContent || "").replace(/\\s+/g, " ").trim();
    };

    const announceError = (
      el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
    ) => {
      const errorId = el.dataset.error;
      const errorEl = errorId ? document.getElementById(errorId) : null;
      const announcer = announcerRef.current;
      if (!errorEl || !announcer) return;

      const label = el.labels?.[0] ? \`\${spokenText(el.labels[0])}: \` : "";
      clearTimeout(announceTimer);
      announcer.textContent = "";
      announcedField = el;
      announceTimer = setTimeout(() => {
        if (announcerRef.current) {
          announcerRef.current.textContent = label + spokenText(errorEl);
        }
      }, 500);
    };

    const syncField = (target: EventTarget | null, announce = false) => {
      if (
        !(
          target instanceof HTMLInputElement ||
          target instanceof HTMLTextAreaElement ||
          target instanceof HTMLSelectElement
        )
      ) {
        return;
      }

      let isInvalid = false;
      if (supportsUserInvalid) {
        isInvalid = target.matches(":user-invalid");
      } else {
        const st = dirtyState.get(target);
        if (st?.hasInteracted && st?.hasBlurred) {
          isInvalid = !target.validity.valid;
          target.classList.toggle("user-invalid-fallback", isInvalid);
          target.classList.toggle("user-valid-fallback", !isInvalid);
        }
      }

      if (isInvalid) {
        if (announce && !announced.has(target)) {
          announceError(target);
          announced.add(target);
        }
        target.setAttribute("aria-invalid", "true");
        linkError(target, true);
        flagged.add(target);
      } else if (
        flagged.has(target) ||
        target.getAttribute("aria-invalid") !== "true"
      ) {
        target.setAttribute("aria-invalid", "false");
        linkError(target, false);
        flagged.delete(target);
        announced.delete(target);
        if (announcedField === target && announcerRef.current) {
          clearTimeout(announceTimer);
          announcerRef.current.textContent = "";
        }
      }
    };

    form.querySelectorAll("input, select, textarea").forEach((el) => syncField(el, false));

    const onBlur = (e: Event) => {
      if (e.target instanceof Element) {
        const st = dirtyState.get(e.target) || { hasInteracted: false, hasBlurred: false };
        st.hasBlurred = true;
        dirtyState.set(e.target, st);
      }
      syncField(e.target, true);
    };

    const onInput = (e: Event) => {
      if (e.target instanceof Element) {
        const st = dirtyState.get(e.target) || { hasInteracted: false, hasBlurred: false };
        st.hasInteracted = true;
        dirtyState.set(e.target, st);
        if (e.target.hasAttribute("aria-invalid")) syncField(e.target, false);
      }
    };

    const onInvalid = (e: Event) => {
      if (e.target instanceof Element) {
        dirtyState.set(e.target, { hasInteracted: true, hasBlurred: true });
        announced.add(e.target);
        syncField(e.target, false);
      }
    };

    const onReset = () => {
      setTimeout(() => {
        form.querySelectorAll("input, select, textarea").forEach((el) => {
          dirtyState.delete(el);
          el.classList.remove("user-invalid-fallback", "user-valid-fallback");
          syncField(el, false);
        });
      });
    };

    form.addEventListener("blur", onBlur, true);
    form.addEventListener("input", onInput);
    form.addEventListener("invalid", onInvalid, true);
    form.addEventListener("reset", onReset, true);

    return () => {
      clearTimeout(announceTimer);
      form.removeEventListener("blur", onBlur, true);
      form.removeEventListener("input", onInput);
      form.removeEventListener("invalid", onInvalid, true);
      form.removeEventListener("reset", onReset, true);
    };
  }, []);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    if (!form.checkValidity()) {
      const firstInvalid = form.querySelector<HTMLElement>(":invalid");
      firstInvalid?.focus();
      return;
    }

    setSubmittedMsg(null);
    setSubmitting(true);
    try {
      const fd = new FormData(form);
      const res = await fetch(resolvedEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(Object.fromEntries(fd.entries())),
      });
      if (!res.ok || !(await res.json()).ok) throw new Error("Inquiry rejected");
      setSubmittedMsg(t.success);
      form.reset();
    } catch {
      setSubmittedMsg(locale === "zh" ? "未能登记询盘，请保留内容并重试。" : "Could not record your inquiry. Please retry.");
    } finally {
      setSubmitting(false);
    }
  }

  const nameId = \`\${uid}-name\`;
  const nameErrId = \`\${uid}-name-err\`;
  const emailId = \`\${uid}-email\`;
  const emailHintId = \`\${uid}-email-hint\`;
  const emailErrId = \`\${uid}-email-err\`;
  const phoneId = \`\${uid}-phone\`;
  const reqId = \`\${uid}-req\`;
  const reqHintId = \`\${uid}-req-hint\`;
  const reqErrId = \`\${uid}-req-err\`;

  return (
    <>
      <div ref={announcerRef} aria-live="polite" className="visually-hidden" />
      <form
        ref={formRef}
        method="POST"
        action={resolvedEndpoint}
        aria-labelledby={headingId}
        onSubmit={handleSubmit}
      >
        <input type="hidden" name="tenantId" value={tenantId} />
        <input type="hidden" name="locale" value={locale} />
        {product && (
          <fieldset className="sf-inquiry-product">
            <legend>{locale === "zh" ? "询价产品" : "Product inquiry"}</legend>
            <strong>{product.productName}</strong>
            {product.sku && <div>{locale === "zh" ? "型号" : "SKU"} · {product.sku}</div>}
            <p>{product.specifications}</p>
            <small>{locale === "zh" ? "来源" : "Source"} · {product.sourcePage}</small>
            {Object.entries(product).map(([key, value]) => (
              <input key={key} type="hidden" name={key} value={value} />
            ))}
          </fieldset>
        )}
        <div aria-hidden="true" style={{ position: "absolute", insetInlineStart: "-9999px" }}>
          <input type="text" name="company_website_fax" tabIndex={-1} autoComplete="off" />
        </div>

        <div className="sf-form-group">
          <label htmlFor={nameId}>
            {t.fullName} <span className="sf-required-star" aria-hidden="true">*</span>
          </label>
          <input
            id={nameId}
            name="fullName"
            type="text"
            className="sf-input"
            required
            maxLength={120}
            autoComplete="name"
            enterKeyHint="next"
            aria-invalid="false"
            data-error={nameErrId}
          />
          <div id={nameErrId} className="sf-error-msg">
            <span role="img" aria-label="Error">❌</span> {t.nameError}
          </div>
        </div>

        <div className="sf-form-group">
          <label htmlFor={emailId}>
            {t.email} <span className="sf-required-star" aria-hidden="true">*</span>
          </label>
          <span id={emailHintId} className="sf-hint">{t.emailHint}</span>
          <input
            id={emailId}
            name="email"
            type="email"
            className="sf-input"
            required
            autoComplete="email"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            enterKeyHint="next"
            aria-invalid="false"
            aria-describedby={emailHintId}
            data-error={emailErrId}
          />
          <div id={emailErrId} className="sf-error-msg">
            <span role="img" aria-label="Error">❌</span> {t.emailError}
          </div>
        </div>

        <div className="sf-form-group">
          <label htmlFor={phoneId}>{t.phone}</label>
          <input
            id={phoneId}
            name="phone"
            type="tel"
            className="sf-input"
            autoComplete="tel"
            enterKeyHint="next"
            aria-invalid="false"
          />
        </div>

        <div className="sf-form-group">
          <label htmlFor={reqId}>
            {t.requirements} <span className="sf-required-star" aria-hidden="true">*</span>
          </label>
          <span id={reqHintId} className="sf-hint">{t.requirementsHint}</span>
          <textarea
            id={reqId}
            name="requirements"
            rows={4}
            className="sf-textarea"
            required
            minLength={10}
            maxLength={2000}
            aria-invalid="false"
            aria-describedby={reqHintId}
            data-error={reqErrId}
          />
          <div id={reqErrId} className="sf-error-msg">
            <span role="img" aria-label="Error">❌</span> {t.requirementsError}
          </div>
        </div>

        <button type="submit" className="sf-btn sf-btn-block" disabled={!ready || submitting}>
          {submitting ? t.submitting : t.submit}
        </button>

        <noscript>{locale === "zh" ? "请启用 JavaScript 以提交询盘。" : "Enable JavaScript to send an inquiry."}</noscript>
        {submittedMsg ? (
          <p
            role="status"
            style={{
              marginBlock: "1rem 0",
              padding: "0.875rem 1rem",
              borderRadius: "0.6rem",
              background: "#ecfdf5",
              border: "1px solid #a7f3d0",
              color: "#065f46",
              fontWeight: 600,
              fontSize: "0.92rem",
            }}
          >
            {submittedMsg}
          </p>
        ) : null}
      </form>
    </>
  );
}

/** 在服务端渲染的对比表上按型号、材质和多项尺寸筛选。 */
export function ComparisonFilter({ captionId, zh }: { captionId: string; zh: boolean }) {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const [query, setQuery] = useState("");
  const [count, setCount] = useState<number>();
  /** 同时匹配所有输入项，保留表头及原有详情链接。 */
  function filterRows(value: string) {
    setQuery(value);
    const rows = document.getElementById(captionId)?.closest("table")?.querySelectorAll("tbody tr");
    const tokens = value.toLowerCase().trim().split(/\\s+/);
    let matches = 0;
    rows?.forEach((row) => {
      const text = (row.textContent ?? "").toLowerCase();
      const shown = tokens.every((token) => text.includes(token));
      row.toggleAttribute("hidden", !shown);
      if (shown) matches++;
    });
    setCount(matches);
  }
  return (
    <div className="sf-filter">
      <label htmlFor={captionId + "-query"}>{zh ? "筛选型号与参数" : "Filter models and specifications"}</label>
      <input type="search" disabled={!ready} id={captionId + "-query"} className="sf-input" value={query}
        onChange={(e) => filterRows(e.currentTarget.value)} />
      <button type="button" disabled={!ready} onClick={() => filterRows("")}>{zh ? "重置" : "Reset"}</button>
      <output aria-live="polite">{count === undefined ? "" : count === 0
        ? (zh ? "没有匹配型号，请调整条件" : "No matches. Try fewer filters.")
        : count + (zh ? " 个结果" : " results")}</output>
    </div>
  );
}
`;

const STANDALONE_BLOCK_RENDERER_TSX = `import React from "react";
import { RfqFormClient, ComparisonFilter } from "./RfqFormClient";

export interface StandaloneBlock {
  blockId: string;
  blockType: string;
  props: Record<string, unknown>;
}

interface MediaImg {
  src: string;
  alt: string;
  width: number;
  height: number;
}

/** 优先在尺寸分隔符处换行，保持单个数值完整。 */
function wrapMeasurement(value: string) {
  return value.split(/(?=×)|(?<=\\/)/).map((part, index) => (
    <React.Fragment key={index}>{index > 0 && <wbr />}{part}</React.Fragment>
  ));
}

interface HeroProps {
  badge?: string;
  headline: string;
  subheadline: string;
  primaryCtaLabel: string;
  primaryCtaHref: string;
  secondaryCtaLabel?: string;
  secondaryCtaHref?: string;
  featuredLink?: { label: string; href: string; sku?: string };
  collectionLinks?: Array<{ label: string; href: string; count: number }>;
  heroImage?: MediaImg;
  spotlightTitle?: string;
  highlights?: string[];
  metrics: Array<{ label: string; value: string; unit?: string; verifiedSource: string }>;
}

interface BrandWallProps {
  eyebrow?: string;
  heading: string;
  brands: Array<{ name: string; verifiedSource?: string }>;
  certifications?: string[];
  regions?: string[];
}

interface FeatureHighlightsProps {
  eyebrow?: string;
  heading: string;
  intro?: string;
  items: Array<{ title: string; description: string; verifiedSource: string; icon?: string; badge?: string }>;
}

interface CategoryProps {
  eyebrow?: string;
  heading: string;
  subheading?: string;
  unitLabel?: string;
  categories: Array<{
    slug: string;
    name: string;
    description: string;
    productCount: number;
    href: string;
    coverImage?: MediaImg;
    sampleTags?: string[];
  }>;
}

interface ShowcaseProps {
  eyebrow?: string;
  heading: string;
  subheading?: string;
  ctaLabel?: string;
  products: Array<{
    slug: string;
    sku?: string;
    categoryName?: string;
    name: string;
    summary: string;
    href: string;
    image?: MediaImg;
    tags: string[];
    keyFacts: Array<{ label: string; value: string }>;
  }>;
}

interface SpecTableProps {
  eyebrow?: string;
  heading: string;
  caption: string;
  productName: string;
  sku?: string;
  summary: string;
  applications: string[];
  gallery?: MediaImg[];
  specs: Array<{
    key: string;
    label: string;
    value: string;
    unit?: string;
    verifiedSource: string;
  }>;
  attributes?: Array<{
    key: string;
    label: string;
    value: string;
    verifiedSource: string;
  }>;
  columnLabels?: { parameter: string; value: string; source: string };
  pendingLabel?: string;
}

interface FactoryProps {
  eyebrow?: string;
  heading: string;
  legalName: string;
  foundedYear?: number;
  methodology?: string;
  certifications: string[];
  clientRegions: string[];
  regionHeading?: string;
  gallery?: MediaImg[];
  metrics?: Array<{ label: string; value: string; unit?: string; verifiedSource: string }>;
  addresses: Array<{ label: string; countryCode: string; fullAddress: string }>;
  pendingLabel?: string;
}

interface ProcessProps {
  eyebrow?: string;
  heading: string;
  subheading?: string;
  steps: Array<{ stepNumber: string; title: string; description: string; verifiedSource: string }>;
}

interface ComparisonProps {
  eyebrow?: string;
  heading: string;
  caption: string;
  specColumns: Array<{ key: string; label: string }>;
  rows: Array<{
    productName: string;
    sku: string;
    href: string;
    values: Record<string, string>;
  }>;
}

interface FaqProps {
  eyebrow?: string;
  heading: string;
  items: Array<{ id: string; question: string; answer: string }>;
}

interface RfqProps {
  product?: { productName: string; sku: string; specifications: string; sourcePage: string };
  choices?: Record<string, { productName: string; sku: string; specifications: string; sourcePage: string }>;
  eyebrow?: string;
  heading: string;
  subheading: string;
  tenantId: string;
  locale: string;
  contactEmail: string;
  contactPhone: string;
  emailLabel?: string;
  phoneLabel?: string;
  formLabels?: { requirementsLabel?: string; requirementsHint?: string; submitLabel?: string };
  submitEndpoint: string;
  pendingLabel?: string;
}

function FeatureIconSvg({ name }: { name?: string }) {
  switch (name) {
    case "sparkles":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09zM18.259 8.715L18 9.75l-.259-1.035a3.375 3.375 0 00-2.455-2.456L14.25 6l1.036-.259a3.375 3.375 0 002.455-2.456L18 2.25l.259 1.035a3.375 3.375 0 002.456 2.456L21.75 6l-1.035.259a3.375 3.375 0 00-2.456 2.456z" />
        </svg>
      );
    case "award":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <circle cx="12" cy="9" r="5.25" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M8.5 13.2L7 21l5-2.6L17 21l-1.5-7.8" />
        </svg>
      );
    case "globe":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <path strokeLinecap="round" d="M3.6 9h16.8M3.6 15h16.8M12 3c2.6 2.5 4 5.6 4 9s-1.4 6.5-4 9c-2.6-2.5-4-5.6-4-9s1.4-6.5 4-9z" />
        </svg>
      );
    case "shield":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 3l7.5 3v5.6c0 4.6-3.1 8.6-7.5 9.9-4.4-1.3-7.5-5.3-7.5-9.9V6L12 3z" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.2l2 2 4-4.2" />
        </svg>
      );
    case "layers":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 3.5L3.5 8 12 12.5 20.5 8 12 3.5zM3.5 12.5L12 17l8.5-4.5M3.5 16.5L12 21l8.5-4.5" />
        </svg>
      );
    case "bolt":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 2.5L5.5 13h6l-1 8.5L18.5 11h-6l1-8.5z" />
        </svg>
      );
    case "factory":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M3 20.5h18M4.5 20.5V9.5l5 3V9.5l5 3V6.5h5v14M8 16.5h1.5M13 16.5h1.5" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
          <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
          <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
          <rect x="13.5" y="13.5" width="7" height="7" rx="1.5" />
        </svg>
      );
  }
}

function shortMonogram(label: string): string {
  return label.replace(/[^a-zA-Z0-9\\u4e00-\\u9fa5]/g, "").slice(0, 2).toUpperCase() || "SF";
}

/** 渲染完全解耦母仓依赖的独立站语义化 SSR 区块。 */
export function BlockRenderer({ blocks, sections }: { blocks: StandaloneBlock[]; sections?: Record<string, React.ReactNode> }) {
  return (
    <>
      {blocks.map((block, index) => {
        if (sections && Object.hasOwn(sections, block.blockId)) {
          return <React.Fragment key={block.blockId}>{sections[block.blockId]}</React.Fragment>;
        }
        const HeadingTag = index === 0 ? "h1" : "h2";

        switch (block.blockType) {
          case "HeroMetricsBlock": {
            const p = block.props as unknown as HeroProps;
            const hasValidImage =
              p.heroImage &&
              (p.heroImage.src.startsWith("http") || p.heroImage.src.startsWith("/"));
            const hasSpotlight = !hasValidImage && Boolean(p.highlights && p.highlights.length > 0);
            const splitClass = hasValidImage || hasSpotlight ? "sf-hero-split has-visual" : "sf-hero-split";

            return (
              <section key={block.blockId} className="sf-hero">
                <div className="sf-container sf-hero-inner">
                  <div className={splitClass}>
                    <div className="sf-hero-copy">
                      {p.badge ? <p className="sf-badge">{p.badge}</p> : null}
                      <HeadingTag className="sf-hero-title">{p.headline}</HeadingTag>
                      {p.subheadline ? <p className="sf-hero-lead">{p.subheadline}</p> : null}
                      <div className="sf-cta-row">
                        <a className="sf-btn" href={p.primaryCtaHref}>
                          {p.primaryCtaLabel}
                        </a>
                        {p.secondaryCtaLabel && p.secondaryCtaHref ? (
                          <a className="sf-btn sf-btn-secondary" href={p.secondaryCtaHref}>
                            {p.secondaryCtaLabel}
                          </a>
                        ) : null}
                      </div>
                      {p.collectionLinks?.length ? (
                        <nav className="sf-collection-links" aria-label={p.secondaryCtaLabel}>
                          {p.collectionLinks.map(link => (
                            <a key={link.href} href={link.href}>
                              {link.label}
                              <small>({link.count}) <span aria-hidden="true">↗</span></small>
                            </a>
                          ))}
                        </nav>
                      ) : null}
                    </div>

                    {hasValidImage && p.heroImage ? (
                      <div className="sf-hero-media">
                        <img
                          src={p.heroImage.src}
                          alt={p.heroImage.alt}
                          width={p.heroImage.width}
                          height={p.heroImage.height}
                          fetchPriority={index === 0 ? "high" : undefined}
                          loading={index === 0 ? undefined : "lazy"}
                        />
                        {p.featuredLink ? (
                          <a className="sf-hero-product" href={p.featuredLink.href}>
                            {p.featuredLink.sku ? <span>{p.featuredLink.sku}</span> : null}
                            {p.featuredLink.label}
                            <span aria-hidden="true">→</span>
                          </a>
                        ) : null}
                      </div>
                    ) : hasSpotlight && p.highlights ? (
                      <aside className="sf-hero-spotlight" aria-label={p.spotlightTitle ?? "Core capabilities"}>
                        <div className="sf-spotlight-head">
                          <span className="sf-spotlight-icon"><FeatureIconSvg name="layers" /></span>
                          <span>{p.spotlightTitle ?? "Core Capabilities"}</span>
                        </div>
                        <ul className="sf-spotlight-list">
                          {p.highlights.map((item) => (
                            <li key={item}>
                              <span className="sf-spotlight-dot" aria-hidden="true" />
                              <span>{item}</span>
                            </li>
                          ))}
                        </ul>
                      </aside>
                    ) : null}
                  </div>

                  {p.metrics.length > 0 ? (
                    <dl className="sf-metrics-grid">
                      {p.metrics.map((m) => (
                        <div key={\`\${m.label}-\${m.value}\`} className="sf-metric-card">
                          <dt>{m.label}</dt>
                          <dd>
                            {wrapMeasurement(String(m.value))}
                            {m.unit ? <span className="sf-metric-unit"> {m.unit}</span> : null}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  ) : null}
                </div>
              </section>
            );
          }

          case "BrandLogoWallBlock": {
            const p = block.props as unknown as BrandWallProps;
            if (!p.brands?.length && !p.certifications?.length) return null;
            const headingId = \`\${block.blockId}-heading\`;
            return (
              <section key={block.blockId} className="sf-section sf-brand-wall-section" aria-labelledby={headingId}>
                <div className="sf-container">
                  <div className="sf-brand-wall-head">
                    <div>
                      <span className="sf-eyebrow">{p.eyebrow ?? "TRUSTED PARTNERSHIPS"}</span>
                      <HeadingTag id={headingId} className="sf-brand-wall-title">{p.heading}</HeadingTag>
                    </div>
                    {p.regions && p.regions.length > 0 ? (
                      <div className="sf-brand-regions">
                        {p.regions.slice(0, 6).map((reg) => (
                          <span key={reg} className="sf-pill-neutral">{reg}</span>
                        ))}
                      </div>
                    ) : null}
                  </div>
                  {p.brands.length > 0 ? (
                    <ul className="sf-brand-wall-grid">
                      {p.brands.map((brand) => (
                        <li key={brand.name} className="sf-brand-tile">
                          <span className="sf-brand-tile-mark" aria-hidden="true">{shortMonogram(brand.name)}</span>
                          <span className="sf-brand-tile-name">{brand.name}</span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              </section>
            );
          }

          case "FeatureHighlightsBlock": {
            const p = block.props as unknown as FeatureHighlightsProps;
            if (!p.items || p.items.length === 0) return null;
            const headingId = \`\${block.blockId}-heading\`;
            return (
              <section key={block.blockId} className="sf-section" aria-labelledby={headingId}>
                <div className="sf-container">
                  <div className="sf-section-header">
                    <span className="sf-eyebrow">{p.eyebrow ?? "CORE STRENGTHS"}</span>
                    <HeadingTag id={headingId} className="sf-section-title">
                      {p.heading}
                    </HeadingTag>
                    {p.intro ? <p className="sf-feature-intro">{p.intro}</p> : null}
                  </div>
                  <div className="sf-feature-grid">
                    {p.items.map((item, idx) => (
                      <article key={item.title} className="sf-feature-card">
                        <div className="sf-feature-card-top">
                          <span className="sf-feature-icon"><FeatureIconSvg name={item.icon} /></span>
                          <span className="sf-feature-index" aria-hidden="true">
                            {item.badge ?? String(idx + 1).padStart(2, "0")}
                          </span>
                        </div>
                        <h3>{item.title}</h3>
                        <p>{item.description}</p>
                      </article>
                    ))}
                  </div>
                </div>
              </section>
            );
          }

          case "CategoryMatrixBlock": {
            const p = block.props as unknown as CategoryProps;
            if (!p.categories || p.categories.length === 0) return null;
            return (
              <section id="catalog" key={block.blockId} className="sf-section sf-section-alt">
                <div className="sf-container">
                  <div className="sf-section-header">
                    <span className="sf-eyebrow">{p.eyebrow ?? "PRODUCT PORTFOLIO"}</span>
                    <HeadingTag className="sf-section-title">{p.heading}</HeadingTag>
                    {p.subheading ? <p className="sf-section-subtitle">{p.subheading}</p> : null}
                  </div>
                  <div className="sf-card-grid">
                    {p.categories.map((cat) => {
                      const hasCover = cat.coverImage && (cat.coverImage.src.startsWith("/") || cat.coverImage.src.startsWith("http"));
                      return (
                        <article key={cat.slug} className={hasCover ? "sf-card has-cover" : "sf-card"}>
                          {hasCover && cat.coverImage ? (
                            <img
                              className="sf-card-cover"
                              src={cat.coverImage.src}
                              alt={cat.coverImage.alt}
                              width={cat.coverImage.width}
                              height={cat.coverImage.height}
                              loading="lazy"
                            />
                          ) : null}
                          <h3>
                            <a className="sf-card-link" href={cat.href}>
                              {cat.name}
                            </a>
                          </h3>
                          <div className="sf-card-content">
                            <p>{cat.description}</p>
                            {cat.sampleTags && cat.sampleTags.length > 0 ? (
                              <div className="sf-tag-row">
                                {cat.sampleTags.map((tag) => (
                                  <span key={tag} className="sf-tag-chip">{tag}</span>
                                ))}
                              </div>
                            ) : null}
                          </div>
                          <footer>
                            <span className="sf-pill-neutral">
                              {cat.productCount} {p.unitLabel ?? "models verified"}
                            </span>
                            <span aria-hidden="true">→</span>
                          </footer>
                        </article>
                      );
                    })}
                  </div>
                </div>
              </section>
            );
          }

          case "ProductShowcaseGridBlock": {
            const p = block.props as unknown as ShowcaseProps;
            if (!p.products || p.products.length === 0) return null;
            const headingId = \`\${block.blockId}-heading\`;
            return (
              <section key={block.blockId} className="sf-section" aria-labelledby={headingId}>
                <div className="sf-container">
                  <div className="sf-section-header">
                    <span className="sf-eyebrow">{p.eyebrow ?? "FEATURED CATALOG"}</span>
                    <HeadingTag id={headingId} className="sf-section-title">{p.heading}</HeadingTag>
                    {p.subheading ? <p className="sf-section-subtitle">{p.subheading}</p> : null}
                  </div>
                  <div className="sf-product-grid">
                    {p.products.map((prod, position) => {
                      const firstCard = index === 0 && position === 0;
                      const hasImg = prod.image && (prod.image.src.startsWith("/") || prod.image.src.startsWith("http"));
                      return (
                        <article key={prod.slug} className={hasImg ? "sf-product-card has-image" : "sf-product-card"}>
                          {hasImg && prod.image ? (
                            <img
                              className="sf-product-img"
                              src={prod.image.src}
                              alt={prod.image.alt}
                              width={prod.image.width}
                              height={prod.image.height}
                              fetchPriority={firstCard ? "high" : undefined}
                              loading={firstCard ? "eager" : "lazy"}
                            />
                          ) : (
                            <div className="sf-product-visual-placeholder" aria-hidden="true">
                              <span className="sf-placeholder-monogram">{shortMonogram(prod.sku || prod.name)}</span>
                              {prod.categoryName ? <span className="sf-placeholder-cat">{prod.categoryName}</span> : null}
                            </div>
                          )}
                          <header className="sf-product-head">
                            <div className="sf-product-badges">
                              {prod.sku ? <span className="sf-sku-chip">{prod.sku}</span> : null}
                              {prod.categoryName ? <span className="sf-cat-chip">{prod.categoryName}</span> : null}
                            </div>
                            <h3>
                              <a className="sf-card-link" href={prod.href}>{prod.name}</a>
                            </h3>
                          </header>
                          <div className="sf-product-body">
                            <p className="sf-product-summary">{prod.summary}</p>
                            {prod.keyFacts.length > 0 ? (
                              <dl className="sf-product-facts">
                                {prod.keyFacts.map((fact) => (
                                  <div key={fact.label}>
                                    <dt>{fact.label}</dt>
                                    <dd>{wrapMeasurement(fact.value)}</dd>
                                  </div>
                                ))}
                              </dl>
                            ) : prod.tags.length > 0 ? (
                              <div className="sf-tag-row">
                                {prod.tags.map((tag) => (
                                  <span key={tag} className="sf-tag-chip">{tag}</span>
                                ))}
                              </div>
                            ) : null}
                          </div>
                          <footer className="sf-product-foot">
                            <span>{p.ctaLabel ?? "View Specifications"}</span>
                            <span aria-hidden="true">→</span>
                          </footer>
                        </article>
                      );
                    })}
                  </div>
                </div>
              </section>
            );
          }

          case "ProductSpecTableBlock": {
            const p = block.props as unknown as SpecTableProps;
            const captionId = \`\${block.blockId}-caption\`;
            const rows = [
              ...p.specs.map((spec) => ({
                key: \`spec-\${spec.key}\`,
                label: spec.label,
                value: \`\${spec.value}\${spec.unit ? \` \${spec.unit}\` : ""}\`,
                verifiedSource: spec.verifiedSource,
              })),
              ...(p.attributes ?? []).map((attr) => ({
                key: \`attr-\${attr.key}\`,
                label: attr.label,
                value: attr.value,
                verifiedSource: attr.verifiedSource,
              })),
            ];
            const cols = p.columnLabels ?? { parameter: "Parameter", value: "Value", source: "Source Anchor" };

            return (
              <section key={block.blockId} className="sf-section">
                <div className="sf-container">
                  <div className="sf-section-header">
                    <span className="sf-eyebrow">{p.eyebrow ?? "VERIFIED DATASHEET"}</span>
                    <HeadingTag className="sf-section-title">{p.heading}</HeadingTag>
                    {p.summary ? <p className="sf-section-subtitle">{p.summary}</p> : null}
                  </div>

                  {p.sku || p.applications.length > 0 ? (
                    <div className="sf-spec-meta-bar">
                      {p.sku ? <span className="sf-pill-neutral">SKU · {p.sku}</span> : null}
                      {p.applications.map((app) => (
                        <span key={app} className="sf-pill-neutral">{app}</span>
                      ))}
                    </div>
                  ) : null}

                  {p.gallery && p.gallery.length > 1 ? (
                    <div className="sf-spec-gallery">
                      {p.gallery.map((img) => (
                        <img key={img.src} src={img.src} alt={img.alt} width={img.width} height={img.height} loading="lazy" />
                      ))}
                    </div>
                  ) : null}

                  {rows.length === 0 ? (
                    p.pendingLabel ? <p className="sf-pending">{p.pendingLabel}</p> : null
                  ) : (
                  <div tabIndex={0} role="region" aria-labelledby={captionId} className="table-wrapper">
                    <table
                      className="sf-data-table"
                      style={
                        {
                          "--label-2": \`"\${cols.value.replace(/"/g, "")}"\`,
                          "--label-3": \`"\${cols.source.replace(/"/g, "")}"\`,
                        } as React.CSSProperties
                      }
                    >
                      <caption id={captionId}>{p.caption}</caption>
                      <thead>
                        <tr>
                          <th scope="col">{cols.parameter}</th>
                          <th scope="col">{cols.value}</th>
                          <th scope="col">{cols.source}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((row) => (
                          <tr key={row.key}>
                            <th scope="row">{row.label}</th>
                            <td className="sf-td-mono">{row.value}</td>
                            <td>
                              <span className="sf-td-source">{row.verifiedSource}</span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  )}
                </div>
              </section>
            );
          }

          case "ComparisonMatrixBlock": {
            const p = block.props as unknown as ComparisonProps;
            if (p.rows.length === 0) return null;
            const captionId = \`\${block.blockId}-caption\`;
            const cssVars: Record<string, string> = { "--label-2": '"SKU"' };
            p.specColumns.forEach((col, i) => {
              cssVars[\`--label-\${i + 3}\`] = \`"\${col.label.replace(/"/g, "")}"\`;
            });

            return (
              <section key={block.blockId} className="sf-section sf-section-alt">
                <div className="sf-container">
                  <div className="sf-section-header">
                    <span className="sf-eyebrow">{p.eyebrow ?? "PARAMETER MATRIX"}</span>
                    <HeadingTag className="sf-section-title">{p.heading}</HeadingTag>
                  </div>
                  <ComparisonFilter captionId={captionId} zh={/[一-龥]/.test(p.heading)} />
                  <div tabIndex={0} role="region" aria-labelledby={captionId} className="table-wrapper">
                    <table className="sf-data-table" style={cssVars as React.CSSProperties}>
                      <caption id={captionId}>{p.caption}</caption>
                      <thead>
                        <tr>
                          <th scope="col">{/[一-龥]/.test(p.heading) ? "型号" : "Model"}</th>
                          <th scope="col">SKU</th>
                          {p.specColumns.map((col) => (
                            <th key={col.key} scope="col">{col.label}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {p.rows.map((row) => (
                          <tr key={row.sku}>
                            <th scope="row">
                              <a href={row.href}>{row.productName}</a>
                            </th>
                            <td className="sf-td-mono">{row.sku}</td>
                            {p.specColumns.map((col) => (
                              <td key={col.key} className="sf-td-mono">
                                {row.values[col.key] ?? "—"}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </section>
            );
          }

          case "FactoryProofGalleryBlock": {
            const p = block.props as unknown as FactoryProps;
            const validGallery = (p.gallery ?? []).filter(
              (img) => img.src.startsWith("/") || img.src.startsWith("http")
            );
            return (
              <section key={block.blockId} className="sf-section">
                <div className="sf-container">
                  <div className="sf-section-header">
                    <span className="sf-eyebrow">{p.eyebrow ?? "MANUFACTURING & QUALITY"}</span>
                    <HeadingTag className="sf-section-title">{p.heading}</HeadingTag>
                  </div>

                  {validGallery.length > 0 ? (
                    <div className="sf-factory-gallery">
                      {validGallery.slice(0, 3).map((img) => (
                        <figure key={img.src} className="sf-factory-photo">
                          <img src={img.src} alt={img.alt} width={img.width} height={img.height} loading="lazy" />
                        </figure>
                      ))}
                    </div>
                  ) : null}

                  <div className="sf-factory-grid">
                    <div className="sf-factory-panel">
                      <div className="sf-factory-entity">
                        {p.legalName ? (
                          <strong>{p.legalName}</strong>
                        ) : p.pendingLabel ? (
                          <strong className="sf-pending">{p.pendingLabel}</strong>
                        ) : null}
                        {p.foundedYear ? (
                          <span className="sf-pill-neutral">Est. {p.foundedYear}</span>
                        ) : null}
                      </div>
                      {p.methodology ? (
                        <p className="sf-factory-methodology">{p.methodology}</p>
                      ) : null}
                      {p.metrics && p.metrics.length > 0 ? (
                        <dl className="sf-factory-kpis">
                          {p.metrics.slice(0, 6).map((m) => (
                            <div key={\`\${m.label}-\${m.value}\`}>
                              <dt>{m.label}</dt>
                              <dd>{m.value}{m.unit ? \` \${m.unit}\` : ""}</dd>
                            </div>
                          ))}
                        </dl>
                      ) : null}
                      {p.certifications.length > 0 ? (
                        <div className="sf-cert-grid">
                          {p.certifications.map((cert) => (
                            <span key={cert} className="sf-cert-pill">
                              <span className="sf-cert-check" aria-hidden="true">✓</span>
                              <span>{cert}</span>
                            </span>
                          ))}
                        </div>
                      ) : null}
                    </div>

                    <div className="sf-address-list">
                      {p.addresses.map((addr) => (
                        <div key={addr.label} className="sf-address-card">
                          <div className="sf-address-head">
                            <span>{addr.label}</span>
                            <span className="sf-pill-neutral">{addr.countryCode}</span>
                          </div>
                          <p>{addr.fullAddress}</p>
                        </div>
                      ))}
                      {p.addresses.length === 0 && p.pendingLabel ? (
                        <div className="sf-address-card">
                          <div className="sf-address-head">
                            <span>Address</span>
                          </div>
                          <p className="sf-pending">{p.pendingLabel}</p>
                        </div>
                      ) : null}
                      {p.clientRegions && p.clientRegions.length > 0 ? (
                        <div className="sf-address-card">
                          <div className="sf-address-head">
                            <span>{p.regionHeading ?? "Service & Delivery Regions"}</span>
                          </div>
                          <p>{p.clientRegions.join(" · ")}</p>
                        </div>
                      ) : null}
                    </div>
                  </div>
                </div>
              </section>
            );
          }

          case "ProcessTimelineBlock": {
            const p = block.props as unknown as ProcessProps;
            if (!p.steps || p.steps.length === 0) return null;
            const headingId = \`\${block.blockId}-heading\`;
            return (
              <section key={block.blockId} className="sf-section sf-section-alt" aria-labelledby={headingId}>
                <div className="sf-container">
                  <div className="sf-section-header">
                    <span className="sf-eyebrow">{p.eyebrow ?? "PRODUCTION WORKFLOW"}</span>
                    <HeadingTag id={headingId} className="sf-section-title">{p.heading}</HeadingTag>
                    {p.subheading ? <p className="sf-section-subtitle">{p.subheading}</p> : null}
                  </div>
                  <ol className="sf-process-grid">
                    {p.steps.map((step) => (
                      <li key={step.stepNumber} className="sf-process-step">
                        <span className="sf-process-num" aria-hidden="true">{step.stepNumber}</span>
                        <h3>{step.title}</h3>
                        <p>{step.description}</p>
                      </li>
                    ))}
                  </ol>
                </div>
              </section>
            );
          }

          case "BuyerFaqAccordionBlock": {
            const p = block.props as unknown as FaqProps;
            const headingId = \`\${block.blockId}-heading\`;
            return (
              <section
                key={block.blockId}
                className="sf-section sf-section-alt sf-accordion"
                aria-labelledby={headingId}
              >
                <div className="sf-container">
                  <div className="sf-section-header">
                    <span className="sf-eyebrow">{p.eyebrow ?? "TECHNICAL Q&A"}</span>
                    <HeadingTag id={headingId} className="sf-section-title">
                      {p.heading}
                    </HeadingTag>
                  </div>
                  <div className="sf-accordion-list">
                    {p.items.map((item) => (
                      <details key={item.id}>
                        <summary>{item.question}</summary>
                        <div className="sf-accordion-answer">
                          <p style={{ margin: 0 }}>{item.answer}</p>
                        </div>
                      </details>
                    ))}
                  </div>
                </div>
              </section>
            );
          }

          case "RfqInquiryFormBlock": {
            const p = block.props as unknown as RfqProps;
            const headingId = \`\${block.blockId}-rfq-heading\`;
            return (
              <section key={block.blockId} className="sf-section sf-section-alt">
                <div className="sf-container">
                  <div className="sf-rfq-layout">
                    <div>
                      <span className="sf-eyebrow">{p.eyebrow ?? "DIRECT FACTORY INQUIRY"}</span>
                      <HeadingTag id={headingId} className="sf-section-title">
                        {p.heading}
                      </HeadingTag>
                      <p className="sf-section-subtitle">{p.subheading}</p>

                      {(p.contactEmail || p.contactPhone) && (
                        <div className="sf-rfq-contact-cards">
                          {p.contactEmail && <a href={"mailto:" + p.contactEmail}>{p.contactEmail}</a>}
                          {p.contactPhone && <a href={"tel:" + p.contactPhone}>{p.contactPhone}</a>}
                        </div>
                      )}
                    </div>

                    <div className="sf-rfq-form-card">
                      <RfqFormClient
                        headingId={headingId}
                        tenantId={p.tenantId}
                        locale={p.locale}
                        submitEndpoint={p.submitEndpoint}
                        product={p.product}
                        choices={p.choices}
                        customLabels={p.formLabels}
                      />
                    </div>
                  </div>
                </div>
              </section>
            );
          }

          default:
            return null;
        }
      })}
    </>
  );
}
`;

const BUILD_TARGET_SCRIPT_MJS = `#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const mode = process.argv[2] === "static" ? "static" : "standalone";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const apiDir = resolve(root, "src", "app", "api");
const stashDir = resolve(root, ".build-stash", "api");
let stashed = false;

function restoreApiDir() {
  if (existsSync(stashDir) && !existsSync(apiDir)) {
    mkdirSync(dirname(apiDir), { recursive: true });
    renameSync(stashDir, apiDir);
    rmSync(resolve(root, ".build-stash"), { recursive: true, force: true });
  }
  stashed = false;
}

// 异常中断自愈：若上次进程被强杀遗留了暂存目录，启动时自动归位
restoreApiDir();

process.on("SIGINT", () => {
  restoreApiDir();
  process.exit(130);
});
process.on("SIGTERM", () => {
  restoreApiDir();
  process.exit(143);
});

try {
  if (mode === "static" && existsSync(apiDir)) {
    mkdirSync(dirname(stashDir), { recursive: true });
    renameSync(apiDir, stashDir);
    stashed = true;
  }

  const nextBin = resolve(
    root,
    "node_modules",
    ".bin",
    process.platform === "win32" ? "next.cmd" : "next"
  );
  const cmd = existsSync(nextBin) ? nextBin : "npx";
  const args = existsSync(nextBin)
    ? ["build", "--webpack"]
    : ["next", "build", "--webpack"];

  const res = spawnSync(cmd, args, {
    cwd: root,
    stdio: "inherit",
    shell: process.platform === "win32",
    env: { ...process.env, BUILD_TARGET: mode },
  });

  if (res.status !== 0) {
    process.exitCode = res.status ?? 1;
  } else if (mode === "standalone") {
    const standaloneRoot = resolve(root, ".next", "standalone");
    const staticSrc = resolve(root, ".next", "static");
    const publicSrc = resolve(root, "public");
    if (existsSync(standaloneRoot)) {
      if (existsSync(staticSrc)) {
        cpSync(staticSrc, resolve(standaloneRoot, ".next", "static"), { recursive: true });
      }
      if (existsSync(publicSrc)) {
        cpSync(publicSrc, resolve(standaloneRoot, "public"), { recursive: true });
      }
    }
  }
} finally {
  if (stashed || existsSync(stashDir)) {
    restoreApiDir();
  }
}
`;

/** 构建双态裁剪（Next.js 16 generateStaticParams + standalone / static export）独立站的全部工程文件清单。 */
export function buildStandaloneSiteFiles(params: {
  site: CompiledTenantSite;
  dossier: EnterpriseDossier;
  robotsTxt: string;
  sitemapXml: string;
}): GeneratedSiteFile[] {
  const { site, dossier, robotsTxt, sitemapXml } = params;
  const editorial = site.designTokens.storefrontLayout === "editorial";
  // 两种部署共享同一份 SSR 和交互源码，导出的工程不再依赖母仓。
  const sourceDir = join(findSiteForgeRoot(process.cwd()), "apps/platform/src/components/editorial");
  const editorialFiles: GeneratedSiteFile[] = editorial
    ? ["Editorial.tsx", "Finder.tsx", "editorial.css"].map(name => ({
        relativePath: "src/components/editorial/" + name, policy: "template",
        content: readFileSync(join(sourceDir, name), "utf8"),
      }))
    : [];
  const defaultBrand =
    site.brandName[site.defaultLocale] ??
    site.brandName.en ??
    dossier.legalName;

  return [
    ...editorialFiles,
    {
      relativePath: "package.json",
      policy: "template",
      content: JSON.stringify(
        {
          name: `${site.tenantId}-site`,
          version: "1.0.0",
          private: true,
          type: "module",
          description: `${dossier.legalName} — Dual-Mode Standalone Enterprise Website`,
          scripts: {
            dev: "next dev --webpack -p 3010",
            build: "node scripts/build-target.mjs standalone",
            "build:standalone": "node scripts/build-target.mjs standalone",
            "build:static": "node scripts/build-target.mjs static",
            start: "node .next/standalone/server.js",
            typecheck: "tsc --noEmit",
          },
          dependencies: {
            next: "16.3.0",
            react: "19.2.6",
            "react-dom": "19.2.6",
          },
          devDependencies: {
            "@types/node": "22.19.9",
            "@types/react": "19.2.14",
            "@types/react-dom": "19.2.3",
            typescript: "5.7.3",
          },
        },
        null,
        2
      ),
    },
    {
      relativePath: "tsconfig.json",
      policy: "template",
      content: JSON.stringify(
        {
          compilerOptions: {
            target: "ES2022",
            lib: ["dom", "dom.iterable", "esnext"],
            allowJs: false,
            skipLibCheck: true,
            strict: true,
            noEmit: true,
            incremental: true,
            esModuleInterop: true,
            module: "esnext",
            moduleResolution: "bundler",
            resolveJsonModule: true,
            isolatedModules: true,
            jsx: "react-jsx",
            plugins: [{ name: "next" }],
          },
          include: [
            "next-env.d.ts",
            "src/**/*.ts",
            "src/**/*.tsx",
            ".next/types/**/*.ts",
            ".next/dev/types/**/*.ts",
          ],
          exclude: ["node_modules", ".build-stash", "out"],
        },
        null,
        2
      ),
    },
    {
      relativePath: "next.config.ts",
      policy: "template",
      content: [
        'import type { NextConfig } from "next";',
        "",
        'const isStaticExport = process.env.BUILD_TARGET === "static";',
        "",
        "const nextConfig: NextConfig = {",
        "  outputFileTracingRoot: process.cwd(),",
        "  devIndicators: false,",
        '  output: isStaticExport ? "export" : "standalone",',
        "  trailingSlash: isStaticExport,",
        "  images: {",
        editorial ? "    unoptimized: isStaticExport," : "    unoptimized: true,",
        "  },",
        "};",
        "",
        "export default nextConfig;",
        "",
      ].join("\n"),
    },
    {
      relativePath: "scripts/build-target.mjs",
      policy: "template",
      content: BUILD_TARGET_SCRIPT_MJS,
    },
    {
      relativePath: ".npmrc",
      policy: "template",
      content: [
        "node-linker=hoisted",
        "",
      ].join("\n"),
    },
    {
      relativePath: ".gitignore",
      policy: "template",
      content: [
        "node_modules/",
        ".next/",
        "out/",
        ".build-stash/",
        "data/inquiries/",
        ".env",
        ".env.local",
        "*.log",
        "",
      ].join("\n"),
    },
    {
      relativePath: ".dockerignore",
      policy: "template",
      content: [
        "node_modules",
        ".next",
        "out",
        ".build-stash",
        ".git",
        "*.log",
        "",
      ].join("\n"),
    },
    {
      relativePath: ".env.example",
      policy: "template",
      content: [
        `NEXT_PUBLIC_SITE_URL=${site.domain}`,
        "# 静态直出模式 (pnpm build:static) 下可指向 SiteForge 总控或其他外部收件网关",
        "# NEXT_PUBLIC_INQUIRY_ENDPOINT=https://platform.example.com/api/inquiries",
        "# 容器全栈模式 (pnpm build) 下可选开启询盘实时回流总控台 Webhook",
        "# SITEFORGE_WEBHOOK_URL=https://platform.example.com/api/inquiries",
        "",
      ].join("\n"),
    },
    {
      relativePath: "Dockerfile",
      policy: "template",
      content: [
        "FROM node:22-alpine AS builder",
        "WORKDIR /app",
        "COPY package.json ./",
        "RUN corepack enable && pnpm install",
        "COPY . .",
        "RUN pnpm run build:standalone",
        "",
        "FROM node:22-alpine AS runner",
        "WORKDIR /app",
        "ENV NODE_ENV=production",
        "ENV PORT=3010",
        "ENV HOSTNAME=0.0.0.0",
        "COPY --from=builder /app/.next/standalone ./",
        "EXPOSE 3010",
        'CMD ["node", "server.js"]',
        "",
      ].join("\n"),
    },
    {
      relativePath: "docker-compose.yml",
      policy: "template",
      content: [
        "services:",
        `  ${site.tenantId}-web:`,
        "    build: .",
        "    restart: unless-stopped",
        "    ports:",
        '      - "3010:3010"',
        "    environment:",
        "      - NODE_ENV=production",
        "      - PORT=3010",
        `      - NEXT_PUBLIC_SITE_URL=${site.domain}`,
        "    volumes:",
        "      - ./data/inquiries:/app/data/inquiries",
        "",
      ].join("\n"),
    },
    {
      relativePath: "src/app/globals.css",
      policy: "template",
      content: STANDALONE_GLOBALS_CSS,
    },
    {
      relativePath: "src/components/RfqFormClient.tsx",
      policy: "template",
      content: STANDALONE_RFQ_CLIENT_TSX,
    },
    {
      relativePath: "src/components/BlockRenderer.tsx",
      policy: "template",
      content: STANDALONE_BLOCK_RENDERER_TSX,
    },
    {
      relativePath: "src/lib/storefront-theme.ts",
      policy: "template",
      content: STANDALONE_THEME_TS,
    },
    {
      relativePath: "src/app/layout.tsx",
      policy: "template",
      content: [
        'import React from "react";',
        'import type { Metadata } from "next";',
        'import siteData from "../data/site.json";',
        'import "./globals.css";',
        "",
        "export const metadata: Metadata = {",
        `  title: ${JSON.stringify(`${defaultBrand} | ${dossier.legalName}`)},`,
        "  description: siteData.pages[0]?.description,",
        ...(site.designTokens.brandImage ? ['  icons: { icon: siteData.designTokens.brandImage },'] : []),
        "};",
        "",
        "export default function RootLayout({",
        "  children,",
        "}: {",
        "  children: React.ReactNode;",
        "}) {",
        "  return (",
        "    <html lang={siteData.defaultLocale}>",
        "      <body>{children}</body>",
        "    </html>",
        "  );",
        "}",
        "",
      ].join("\n"),
    },
    {
      relativePath: "src/app/page.tsx",
      policy: "template",
      content: [
        'import React from "react";',
        'import siteData from "../data/site.json";',
        "",
        "/** 渲染兼容静态导出与全栈容器的根路径多语种可抓取入口并自动引导默认语种。 */",
        "export default function RootLocaleEntryPage() {",
        "  const target = `/${siteData.defaultLocale}`;",
        "  const brand =",
        "    (siteData.brandName as Record<string, string>)[siteData.defaultLocale] ??",
        "    siteData.tenantId;",
        "  return (",
        '    <main className="sf-container" style={{ paddingBlock: "4rem" }}>',
        "      <meta httpEquiv=\"refresh\" content={`0; url=${target}`} />",
        '      <h1 className="sf-section-title">{brand}</h1>',
        '      <p className="sf-section-subtitle">',
        "        Select your preferred language edition:",
        "      </p>",
        '      <nav aria-label="Language editions" style={{ display: "flex", gap: "0.75rem", marginTop: "1.5rem" }}>',
        "        {siteData.locales.map((loc) => (",
        "          <a key={loc} className=\"sf-btn sf-btn-secondary\" href={`/${loc}`} hrefLang={loc}>",
        "            {loc.toUpperCase()}",
        "          </a>",
        "        ))}",
        "      </nav>",
        "    </main>",
        "  );",
        "}",
        "",
      ].join("\n"),
    },
    {
      relativePath: "src/app/[locale]/[[...slug]]/page.tsx",
      policy: "template",
      content: [
        "import React from \"react\";",
        "import { notFound } from \"next/navigation\";",
        "import type { Metadata } from \"next\";",
        "import siteData from \"../../../data/site.json\";",
        "import { BlockRenderer, type StandaloneBlock } from \"../../../components/BlockRenderer\";",
        ...(editorial ? [
          'import { editorialSections } from "../../../components/editorial/Editorial";',
          'import "../../../components/editorial/editorial.css";',
        ] : []),
        "import { resolveStorefrontTheme } from \"../../../lib/storefront-theme\";",
        "",
        "export const dynamicParams = false;",
        "",
        "interface RouteParams {",
        "  locale: string;",
        "  slug?: string[];",
        "}",
        "",
        "const FOOTER_LABELS: Record<string, { nav: string; contact: string; address: string }> = {",
        "  en: { nav: \"Navigation\", contact: \"Contact\", address: \"Address\" },",
        "  zh: { nav: \"站点导航\", contact: \"联系我们\", address: \"地址\" },",
        "  vi: { nav: \"Điều hướng\", contact: \"Liên hệ\", address: \"Địa chỉ\" },",
        "};",
        "",
        "/** 在编译期枚举整站全部语种与业务路由，实现 100% 静态预编译与编译期错误阻断。 */",
        "export function generateStaticParams(): RouteParams[] {",
        "  return siteData.pages.map((p) => {",
        "    const segments = p.route.split(\"/\").filter(Boolean);",
        "    const [locale, ...rest] = segments;",
        "    return rest.length > 0 ? { locale, slug: rest } : { locale, slug: [] };",
        "  });",
        "}",
        "",
        "function findCompiledPage(locale: string, slug?: string[]) {",
        "  const route = \"/\" + [locale, ...(slug ?? [])].join(\"/\");",
        "  return siteData.pages.find((p) => p.route === route);",
        "}",
        "",
        "export async function generateMetadata({",
        "  params,",
        "}: {",
        "  params: Promise<RouteParams>;",
        "}): Promise<Metadata> {",
        "  const { locale, slug } = await params;",
        "  const page = findCompiledPage(locale, slug);",
        "  if (!page) return {};",
        "  return {",
        "    title: page.title,",
        "    description: page.description,",
        "    alternates: {",
        "      canonical: page.canonicalUrl,",
        "      languages: page.alternates,",
        "    },",
        "  };",
        "}",
        "",
        "export default async function StandaloneStorefrontPage({",
        "  params,",
        "}: {",
        "  params: Promise<RouteParams>;",
        "}) {",
        "  const { locale, slug } = await params;",
        "  const page = findCompiledPage(locale, slug);",
        "  if (!page) notFound();",
        "",
        "  const route = \"/\" + [locale, ...(slug ?? [])].join(\"/\");",
        "  const brandMap = siteData.brandName as Record<string, string>;",
        "  const brand = brandMap[locale] ?? brandMap.en ?? siteData.tenantId;",
        "  const monogram = brand.replace(/[^a-zA-Z0-9\\u4e00-\\u9fa5]/g, \"\").slice(0, 2).toUpperCase() || \"SF\";",
        "  const navMap = siteData.navigation as Record<string, Array<{ label: string; href: string }>>;",
        "",
        '  const model = page.pageType === "product-detail" ? slug?.[1] : undefined;',
        '  const choices = page.pageType === "contact" ? Object.fromEntries(siteData.pages',
        '    .filter((p) => p.locale === locale && p.pageType === "product-detail")',
        '    .map((p) => [p.route.split("/").pop(), (p.blocks.find((b) => b.blockType === "RfqInquiryFormBlock")?.props as Record<string, unknown>)?.product])) : undefined;',
        "  const source = model && siteData.pages.find((entry) => entry.route === \"/\" + locale + \"/products/\" + model);",
        "  const product = source && (source.blocks.find((b) => b.blockType === \"RfqInquiryFormBlock\")?.props as Record<string, unknown> | undefined)?.product;",
        "  const query = product ? \"?product=\" + model : \"\";",
        "  const navItems = (navMap[locale] ?? []).map((item) =>",
        "    item.href === \"/\" + locale + \"/contact\" ? { ...item, href: item.href + query } : item",
        "  );",
        "  const blocks = page.blocks.map((b) => (product || choices) && b.blockType === \"RfqInquiryFormBlock\"",
        "    ? { ...b, props: { ...b.props, product, choices } } : b);",
        "",
        "  const suffixAfterLocale = slug && slug.length > 0 ? `/${slug.join(\"/\")}` : \"\";",
        "  const fl = FOOTER_LABELS[locale] ?? FOOTER_LABELS.en;",
        "  const theme = resolveStorefrontTheme(",
        "    siteData.designTokens as unknown as Record<string, unknown>",
        "  );",
        "",
        "  return (",
        "    <div",
        "      lang={locale}",
        "      className=\"sf-storefront\"",
        "      data-industry={siteData.industry}",
        "      data-page={page.pageType}",
        ...(editorial ? ['      data-layout="editorial"'] : []),
        "      {...theme.dataAttributes}",
        "      style={theme.style as React.CSSProperties}",
        "    >",
        "      <script",
        "        type=\"application/ld+json\"",
        "        dangerouslySetInnerHTML={{",
        "          __html: JSON.stringify({",
        "            \"@context\": \"https://schema.org\",",
        "            \"@graph\": page.jsonLdGraph,",
        "          }).replace(/</g, \"\\\\u003c\"),",
        "        }}",
        "      />",
        "",
        "      <header className=\"sf-site-header\">",
        "        <div className=\"sf-container sf-header-inner\">",
        "          <a href={`/${locale}`} className=\"sf-brand-link\">",
        ...(site.designTokens.brandImage ? [
          '            <img className="sf-wordmark" width={88} height={60} alt={brand} src={siteData.designTokens.brandImage} />',
        ] : [
          "            <span className=\"sf-brand-mark\" aria-hidden=\"true\">{monogram}</span>",
          "            <span>{brand}</span>",
        ]),
        "          </a>",
        "",
        "          <nav aria-label=\"Primary\" className=\"sf-nav-links\">",
        "            {navItems.map((item) => (",
        "              <a",
        "                key={item.href}",
        "                href={item.href}",
        "                className=\"sf-nav-link\"",
        "                aria-current={item.href === route ? \"page\" : undefined}",
        "              >",
        "                {item.label}",
        "              </a>",
        "            ))}",
        "          </nav>",
        "          <details className=\"sf-mobile-nav\">",
        "            <summary>{locale === \"zh\" ? \"菜单\" : \"Menu\"}</summary>",
        "            <nav>",
        "              {navItems.map((item) => (",
        "                <a key={item.href} href={item.href}>{item.label}</a>",
        "              ))}",
        "            </nav>",
        "          </details>",
        "",
        "          <nav aria-label=\"Language switcher\" className=\"sf-lang-switch\">",
        "            {siteData.locales.map((loc) => (",
        "              <a",
        "                key={loc}",
        "                href={`/${loc}${suffixAfterLocale}${page.pageType === \"contact\" ? query : \"\"}`}",
        "                hrefLang={loc}",
        "                className=\"sf-lang-pill\"",
        "                aria-current={loc === locale ? \"true\" : undefined}",
        "              >",
        "                {loc}",
        "              </a>",
        "            ))}",
        "          </nav>",
        "        </div>",
        "      </header>",
        "",
        "      <main>",
        editorial
          ? "        <BlockRenderer blocks={blocks as unknown as StandaloneBlock[]} sections={editorialSections({ blocks, pages: siteData.pages, brand, locale, pageType: page.pageType })} />"
          : "        <BlockRenderer blocks={blocks as unknown as StandaloneBlock[]} />",
        "      </main>",
        "",
        "      <footer className=\"sf-site-footer\">",
        "        <div className=\"sf-container\">",
        "          <div className=\"sf-footer-grid\">",
        "            <div>",
        "              <p className=\"sf-footer-brand\">{brand}</p>",
        "              <p className=\"sf-footer-addr\">{siteData.pages.find((entry) => entry.route === \"/\" + locale)?.description}</p>",
        "            </div>",
        "            <div>",
        "              <p className=\"sf-footer-heading\">{fl.nav}</p>",
        "              <ul className=\"sf-footer-links\">",
        "                {navItems.map((item) => (",
        "                  <li key={item.href}>",
        "                    <a href={item.href}>{item.label}</a>",
        "                  </li>",
        "                ))}",
        "              </ul>",
        "            </div>",
        "            <div>",
        "              <p className=\"sf-footer-heading\">{fl.contact}</p>",
        "              <p className=\"sf-footer-meta\">",
        "                {siteData.contact.email && <a href={\"mailto:\" + siteData.contact.email}>{siteData.contact.email}</a>}",
        "                {siteData.contact.phone && <a href={\"tel:\" + siteData.contact.phone}>{siteData.contact.phone}</a>}",
        "                <a href={\"/\" + locale + \"/contact\" + query}>{locale === \"zh\" ? \"在线询盘\" : \"Send an inquiry\"}</a>",
        "              </p>",
        "              {(siteData.contact.addresses as Array<{label:string;fullAddress:Record<string,string>}>).map((a) => (",
        "                <p key={a.label} className=\"sf-footer-addr\">",
        "                  {fl.address}: {(a.fullAddress as Record<string, string>)[locale] ?? a.fullAddress.en}",
        "                </p>",
        "              ))}",
        "            </div>",
        "          </div>",
        "          <div className=\"sf-footer-bottom\">",
        "            <span>© {new Date().getFullYear()} {brand}</span>",
        "            <span>{siteData.domain}</span>",
        "          </div>",
        "        </div>",
        "      </footer>",
        "    </div>",
        "  );",
        "}",
      ].join("\n"),
    },
    {
      relativePath: "src/app/api/healthz/route.ts",
      policy: "template",
      content: [
        'import { NextResponse } from "next/server";',
        'import siteData from "../../../data/site.json";',
        "",
        "export async function GET() {",
        "  return NextResponse.json({",
        '    status: "ok",',
        "    tenantId: siteData.tenantId,",
        "    pagesCount: siteData.pages.length,",
        "    timestamp: new Date().toISOString(),",
        "  });",
        "}",
        "",
      ].join("\n"),
    },
    {
      relativePath: "src/app/api/inquiries/route.ts",
      policy: "template",
      content: [
        'import { NextResponse, type NextRequest } from "next/server";',
        'import { appendFileSync, mkdirSync } from "node:fs";',
        'import { join, resolve } from "node:path";',
        'import siteData from "../../../data/site.json";',
        "",
        "/** 独立站自带防垃圾蜜罐询盘接收接口，支持本地持久化与可选总控台 Webhook 回流。 */",
        "export async function POST(req: NextRequest) {",
        "  const input: unknown = await req.json().catch(() => null);",
        "  const invalid = () => NextResponse.json({ ok: false, error: \"Invalid inquiry fields.\" }, { status: 400 });",
        "  if (!input || typeof input !== \"object\" || Array.isArray(input) ||",
        "      Object.values(input).some((v) => typeof v !== \"string\")) return invalid();",
        "  const body = input as Record<string, string>;",
        "  if (body.company_website_fax?.trim()) return NextResponse.json({ ok: true, filtered: true });",
        "  const tenantId = body.tenantId;",
        "  const fullName = body.fullName?.trim();",
        "  const email = body.email?.trim();",
        "  const requirements = body.requirements?.trim();",
        "  if (!tenantId || !/^[a-z0-9-]{1,100}$/.test(tenantId) || !fullName || fullName.length > 120 ||",
        "      !email || email.length > 254 || !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email) ||",
        "      !requirements || requirements.length < 10 || requirements.length > 2000 ||",
        "      (body.phone?.length ?? 0) > 80) return invalid();",
        "  const site = siteData;",
        "  if (!site || site.tenantId !== tenantId) return invalid();",
        "  const locale = body.locale || site.defaultLocale;",
        "  if (!site.locales.includes(locale)) return invalid();",
        "  let context: Record<string, string> = {};",
        "  if (body.sourcePage || body.productName || body.sku || body.specifications) {",
        "    const page = site.pages.find((p) => p.route === body.sourcePage && p.pageType === \"product-detail\" && p.route.startsWith(\"/\" + locale + \"/\"));",
        "    const props = page?.blocks.find((b) => b.blockType === \"RfqInquiryFormBlock\")?.props as Record<string, unknown> | undefined;",
        "    const expected = props?.product as Record<string, string> | undefined;",
        "    if (!expected || [\"productName\", \"sku\", \"specifications\", \"sourcePage\"].some((key) => body[key] !== expected[key])) return invalid();",
        "    context = expected;",
        "  }",
        '  const outDir = resolve(process.cwd(), "data", "inquiries");',
        "  mkdirSync(outDir, { recursive: true });",
        "  const record = {",
        "    receivedAt: new Date().toISOString(),",
        "    tenantId: siteData.tenantId,",
        "    locale, ...context,",
        "    fullName,",
        "    email,",
        '    phone: body.phone || "",',
        "    requirements,",
        "  };",
        "  appendFileSync(",
        "    join(outDir, `${siteData.tenantId}.jsonl`),",
        '    JSON.stringify(record) + "\\n",',
        '    "utf-8"',
        "  );",
        "",
        "  const webhook = process.env.SITEFORGE_WEBHOOK_URL?.trim();",
        "  if (webhook) {",
        "    void fetch(webhook, {",
        '      method: "POST",',
        '      headers: { "Content-Type": "application/json" },',
        "      body: JSON.stringify(record),",
        "    }).catch(() => undefined);",
        "  }",
        "",
        "  return NextResponse.json({ ok: true });",
        "}",
        "",
      ].join("\n"),
    },
    {
      relativePath: "README.md",
      policy: "template",
      content: [
        `# ${dossier.legalName} — 企业独立站工程`,
        "",
        "本目录为**零母仓私有包依赖**的自包含 Next.js 16 双态裁剪企业独立站，可直接拷贝至任意服务器、容器平台或静态托管服务独立运行。",
        "",
        `- **站点标识**: \`${site.tenantId}\``,
        `- **绑定域名**: \`${site.domain}\``,
        `- **开通语种**: \`${site.locales.join(", ")}\`（默认 \`${site.defaultLocale}\`）`,
        `- **预编译路由数**: ${site.pages.length}`,
        "",
        "## 运行与部署方式（双态裁剪内核）",
        "",
        "### 模式 A：全栈独立服务 / Docker 容器（自带 `/api/inquiries` 询盘后端）",
        "```bash",
        "pnpm install",
        "pnpm build:standalone",
        "pnpm start",
        "# 或一键启动 Docker 容器：",
        "docker compose up -d --build",
        "```",
        "",
        "### 模式 B：纯静态预渲染 HTML 导出（可放入任意 Nginx / 宝塔 / OSS / CDN / Cloudflare Pages）",
        "```bash",
        "pnpm install",
        "pnpm build:static",
        "# 产出的 out/ 目录即为纯静态整站 HTML、CSS、robots.txt 与双向 Hreflang sitemap.xml",
        "```",
        "",
      ].join("\n"),
    },
    {
      relativePath: "public/robots.txt",
      policy: "data-always",
      content: robotsTxt,
    },
    {
      relativePath: "public/sitemap.xml",
      policy: "data-always",
      content: sitemapXml,
    },
    {
      relativePath: "src/data/site.json",
      policy: "data-always",
      content: JSON.stringify(site, null, 2),
    },
  ];
}
