import {
  isVerifiedRealPhoto,
  type CompiledPage,
  type CompiledTenantSite,
  type EnterpriseDossier,
  type MediaAsset,
} from "@siteforge/contracts";
import {
  HERO_VARIANTS,
  SUPPORTED_GOOGLE_FONTS,
  TYPOGRAPHY_PRESETS,
  brandMonogram,
  buildFontStack,
  buildGoogleFontsHref,
  buildMonogramFavicon,
  ensureContrastOnDark,
  ensureContrastOnWhite,
  mixOklabHex,
  resolveStorefrontTheme,
  safeHexColor,
  sanitizeFontName,
  type ButtonStyleVariant,
  type CardVariant,
  type DensityVariant,
  type FooterLayoutVariant,
  type HeaderLayoutVariant,
  type HeaderVariant,
  type HeroVariant,
  type MediaFrameVariant,
  type RadiusVariant,
  type SectionRhythmVariant,
  type SkeletonVariant,
  type StorefrontTheme,
  type SurfaceMoodVariant,
  type TypographyMoodVariant,
  type TypographyPreset,
} from "@siteforge/storefront-ui";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { findSiteForgeRoot } from "./workspace-layout";
import {
  generateLlmsTxt,
  generateRssFeedXml,
  generateSpecsCatalogJson,
} from "./machine-endpoints";

export {
  HERO_VARIANTS,
  SUPPORTED_GOOGLE_FONTS,
  TYPOGRAPHY_PRESETS,
  brandMonogram,
  buildFontStack,
  buildGoogleFontsHref,
  buildMonogramFavicon,
  ensureContrastOnDark,
  ensureContrastOnWhite,
  mixOklabHex,
  resolveStorefrontTheme,
  safeHexColor,
  sanitizeFontName,
  type ButtonStyleVariant,
  type CardVariant,
  type DensityVariant,
  type FooterLayoutVariant,
  type HeaderLayoutVariant,
  type HeaderVariant,
  type HeroVariant,
  type MediaFrameVariant,
  type RadiusVariant,
  type SectionRhythmVariant,
  type SkeletonVariant,
  type StorefrontTheme,
  type SurfaceMoodVariant,
  type TypographyMoodVariant,
  type TypographyPreset,
};

export type ManagedFilePolicy = "template" | "data-always";

export interface GeneratedSiteFile {
  relativePath: string;
  content: string;
  policy: ManagedFilePolicy;
}

/** 定位共享渲染包源码目录，使托管端与独立导出站共用同一份组件、外壳、主题与样式源码。 */
function resolveStorefrontUiSourceDir(): string {
  const relative = "packages/storefront-ui/src";
  const fromModule = join(dirname(fileURLToPath(import.meta.url)), "../../..", relative);
  if (existsSync(join(fromModule, "BlockRenderer.tsx"))) return fromModule;
  return join(findSiteForgeRoot(process.cwd()), relative);
}

/** 读取共享渲染包中的单个源码文件。 */
function readSharedStorefrontFile(name: string): string {
  return readFileSync(join(resolveStorefrontUiSourceDir(), name), "utf8");
}

/** 向后兼容的样式常量导出，内容直接来源于 packages/storefront-ui/src/storefront.css。 */
export const STOREFRONT_VARIANT_CSS = readSharedStorefrontFile("storefront.css").replace(/\r\n/g, "\n");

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
  if (mode === "static") {
    if (!process.env.NEXT_PUBLIC_INQUIRY_ENDPOINT?.trim()) {
      console.warn(
        "[SiteForge] Static export build without NEXT_PUBLIC_INQUIRY_ENDPOINT: online /api/inquiries will be unavailable; forms will offer mailto fallback."
      );
    }
    if (existsSync(apiDir)) {
      mkdirSync(dirname(stashDir), { recursive: true });
      renameSync(apiDir, stashDir);
      stashed = true;
    }
  }

  const nextBin = resolve(root, "node_modules", "next", "dist", "bin", "next");
  if (!existsSync(nextBin)) throw new Error("请先安装独立工程的依赖");
  const res = spawnSync(process.execPath, [nextBin, "build", "--webpack"], {
    cwd: root,
    stdio: "inherit",
    windowsHide: true,
    env: {
      ...process.env,
      BUILD_TARGET: mode,
      NEXT_PUBLIC_STATIC_EXPORT: mode === "static" ? "true" : "",
    },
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

/**
 * 判断站点是否实际启用了 JS 滚入动效运行时：
 * 仅当站级 motionProfile 为 editorial/expressive，或任意非首屏 Hero 区块显式声明了 motion.enter (!== "none") 时返回 true。
 * 未启用时导出工程零 motion 依赖、零动效 JS 分包。
 */
export function siteUsesMotionRuntime(site: CompiledTenantSite): boolean {
  const profile = site.designTokens.motionProfile;
  if (profile === "editorial" || profile === "expressive") {
    return true;
  }
  for (const page of site.pages) {
    for (const block of page.blocks) {
      if (block.blockType === "HeroMetricsBlock") continue;
      const enter = block.presentation?.motion?.enter;
      if (enter && enter !== "none") {
        return true;
      }
    }
  }
  return false;
}

const ZERO_DEP_MOTION_STUB_TSX = `import React from "react";

export type StorefrontMotionEnter =
  | "none"
  | "fade-up"
  | "fade-in"
  | "stagger-grid"
  | "clip-reveal"
  | "scale-in"
  | "slide-left"
  | "slide-right";

export type StorefrontMotionDuration = "fast" | "base" | "slow";

export interface MotionRevealClientProps {
  enter: StorefrontMotionEnter;
  duration?: StorefrontMotionDuration;
  delayMs?: number;
  children: React.ReactNode;
}

/** 未启用 JS 动效站点专用的零依赖直通桩组件，确保打包产物零 motion 体积开销。 */
export function MotionRevealClient({ children }: MotionRevealClientProps) {
  return <>{children}</>;
}
`;

const SVG_PATH_RE = /\.svg(?:[?#]|$)/i;
const GENERATED_HINT_RE = /(?:^|\/)(?:skill-hero|skill-factory|generated[-_]|composite[-_])/i;

export interface StandaloneVerifiedMediaEntry {
  path: string;
  verified: boolean;
  isHero?: boolean;
  productSlug?: string;
}

export interface StandaloneVerifiedMediaManifest {
  assets: StandaloneVerifiedMediaEntry[];
  productMeta: Record<string, { sku?: string; verifiedHeroPhoto?: string }>;
}

/** 从企业档案构建轻量、无敏感内情的公开实拍媒体核验清单，供独立站 OG 与 JSON-LD 净化与托管端 100% 平权。 */
export function buildVerifiedMediaManifest(
  dossier: EnterpriseDossier | null
): StandaloneVerifiedMediaManifest {
  if (!dossier) return { assets: [], productMeta: {} };
  const assets: StandaloneVerifiedMediaEntry[] = [];
  const seen = new Set<string>();
  const register = (asset?: MediaAsset, productSlug?: string) => {
    if (!asset?.path) return;
    const path = asset.path.trim();
    if (!path) return;
    const dedup = `${path}::${productSlug ?? ""}`;
    if (seen.has(dedup)) return;
    seen.add(dedup);
    assets.push({
      path,
      verified: isVerifiedRealPhoto(asset),
      ...(asset.isHero ? { isHero: true } : {}),
      ...(productSlug ? { productSlug } : {}),
    });
  };
  register(dossier.heroMedia);
  for (const m of dossier.factoryMedia ?? []) register(m);
  const productMeta: Record<string, { sku?: string; verifiedHeroPhoto?: string }> = {};
  for (const p of dossier.products ?? []) {
    for (const m of p.mediaAssets ?? []) register(m, p.slug);
    const verifiedPhoto =
      (p.mediaAssets ?? []).find((m) => m.isHero && isVerifiedRealPhoto(m)) ??
      (p.mediaAssets ?? []).find((m) => isVerifiedRealPhoto(m));
    productMeta[p.slug] = {
      ...(p.sku?.trim() ? { sku: p.sku.trim() } : {}),
      ...(verifiedPhoto?.path ? { verifiedHeroPhoto: verifiedPhoto.path.trim() } : {}),
    };
  }
  for (const cs of dossier.caseStudies ?? []) register(cs.image);
  for (const st of dossier.stories ?? []) register(st.image);
  return { assets, productMeta };
}

function buildDossierAssetLookup(
  dossier: EnterpriseDossier | null,
  baseDomain: string
): Map<string, MediaAsset> {
  const map = new Map<string, MediaAsset>();
  if (!dossier) return map;
  const register = (asset?: MediaAsset) => {
    if (!asset?.path) return;
    const trimmed = asset.path.trim();
    if (!trimmed) return;
    map.set(trimmed, asset);
    if (trimmed.startsWith("/")) {
      map.set(`${baseDomain}${trimmed}`, asset);
    }
  };
  register(dossier.heroMedia);
  for (const m of dossier.factoryMedia ?? []) register(m);
  for (const p of dossier.products ?? []) {
    for (const m of p.mediaAssets ?? []) register(m);
  }
  for (const cs of dossier.caseStudies ?? []) register(cs.image);
  for (const st of dossier.stories ?? []) register(st.image);
  return map;
}

function isVerifiedEvidenceImageUrl(
  rawUrl: string | undefined,
  baseDomain: string,
  assetLookup: ReadonlyMap<string, MediaAsset>,
  hasDossier: boolean
): boolean {
  const trimmed = rawUrl?.trim();
  if (!trimmed) return false;
  if (SVG_PATH_RE.test(trimmed)) return false;
  if (!trimmed.startsWith("/") && !/^https?:\/\//i.test(trimmed)) return false;

  const relativePath = trimmed.startsWith(baseDomain)
    ? trimmed.slice(baseDomain.length)
    : trimmed;
  const asset = assetLookup.get(trimmed) ?? assetLookup.get(relativePath);
  if (asset) {
    return isVerifiedRealPhoto(asset);
  }
  if (GENERATED_HINT_RE.test(relativePath)) return false;
  return !hasDossier;
}

function toAbsoluteImageUrl(rawPath: string, baseDomain: string): string {
  return /^https?:\/\//i.test(rawPath) ? rawPath : `${baseDomain}${rawPath}`;
}

/** 解析独立站页面安全的 og:image 绝对地址（与托管端 resolveVerifiedPageOgImage 完全同源）：仅放行实拍图。 */
export function resolveVerifiedPageOgImage(
  site: Pick<CompiledTenantSite, "domain">,
  page: Pick<CompiledPage, "pageType" | "route" | "blocks">,
  dossier: EnterpriseDossier | null
): string | undefined {
  const baseDomain = site.domain.replace(/\/$/, "");
  const assetLookup = buildDossierAssetLookup(dossier, baseDomain);
  const hasDossier = Boolean(dossier);

  if (page.pageType === "product-detail" && dossier) {
    const productSlug = page.route.split("/").pop();
    const matched = (dossier.products ?? []).find((p) => p.slug === productSlug);
    const verifiedProdPhoto =
      matched?.mediaAssets.find((m) => m.isHero && isVerifiedRealPhoto(m)) ??
      matched?.mediaAssets.find((m) => isVerifiedRealPhoto(m));
    if (verifiedProdPhoto) {
      return toAbsoluteImageUrl(verifiedProdPhoto.path, baseDomain);
    }
    return undefined;
  }

  const candidateSrcs: string[] = [];
  for (const block of page.blocks) {
    const props = block.props as Record<string, unknown>;
    if (block.blockType === "HeroMetricsBlock") {
      const heroImg = props.heroImage as { src?: unknown } | undefined;
      if (typeof heroImg?.src === "string") candidateSrcs.push(heroImg.src);
    } else if (block.blockType === "ProductShowcaseGridBlock" && Array.isArray(props.products)) {
      for (const item of props.products as Array<{ image?: { src?: unknown } }>) {
        if (typeof item?.image?.src === "string") candidateSrcs.push(item.image.src);
      }
    } else if (block.blockType === "FactoryProofGalleryBlock" && Array.isArray(props.gallery)) {
      for (const img of props.gallery as Array<{ src?: unknown }>) {
        if (typeof img?.src === "string") candidateSrcs.push(img.src);
      }
    }
  }
  if (dossier) {
    if (dossier.heroMedia?.path) candidateSrcs.push(dossier.heroMedia.path);
    for (const p of dossier.products ?? []) {
      for (const m of p.mediaAssets ?? []) candidateSrcs.push(m.path);
    }
    for (const m of dossier.factoryMedia ?? []) candidateSrcs.push(m.path);
  }

  for (const src of candidateSrcs) {
    if (isVerifiedEvidenceImageUrl(src, baseDomain, assetLookup, hasDossier)) {
      return toAbsoluteImageUrl(src, baseDomain);
    }
  }
  return undefined;
}

/** 净化独立站输出的 JSON-LD 图谱（与托管端 sanitizeStorefrontJsonLdGraph 完全同源）：过滤未核验图片并清除无依据 Offer / AggregateRating。 */
export function sanitizeStorefrontJsonLdGraph(
  page: Pick<CompiledPage, "pageType" | "route" | "jsonLdGraph">,
  baseDomain: string,
  dossier: EnterpriseDossier | null
): Array<Record<string, unknown>> {
  const cleanBase = baseDomain.replace(/\/$/, "");
  const assetLookup = buildDossierAssetLookup(dossier, cleanBase);
  const hasDossier = Boolean(dossier);
  const productSlug =
    page.pageType === "product-detail" ? page.route.split("/").pop() : undefined;
  const matchedProduct = productSlug
    ? (dossier?.products ?? []).find((p) => p.slug === productSlug)
    : undefined;

  return (page.jsonLdGraph ?? []).map((entity) => {
    if (entity["@type"] !== "Product") return entity;
    const { offers: _offers, aggregateRating: _rating, image, sku, ...rest } = entity;
    const resolvedSku =
      (typeof sku === "string" && sku.trim()) ||
      matchedProduct?.sku?.trim() ||
      matchedProduct?.slug ||
      undefined;

    const rawImages = Array.isArray(image) ? image : image !== undefined ? [image] : [];
    const verifiedImages = rawImages
      .filter((item): item is string => typeof item === "string")
      .filter((url) => isVerifiedEvidenceImageUrl(url, cleanBase, assetLookup, hasDossier));

    let nextImage: string | string[] | undefined =
      verifiedImages.length === 1
        ? verifiedImages[0]
        : verifiedImages.length > 1
          ? verifiedImages
          : undefined;

    if (!nextImage && matchedProduct) {
      const fallbackPhoto =
        matchedProduct.mediaAssets.find((m) => m.isHero && isVerifiedRealPhoto(m)) ??
        matchedProduct.mediaAssets.find((m) => isVerifiedRealPhoto(m));
      if (fallbackPhoto) {
        nextImage = toAbsoluteImageUrl(fallbackPhoto.path, cleanBase);
      }
    }

    return {
      ...rest,
      ...(resolvedSku ? { sku: resolvedSku } : {}),
      ...(nextImage ? { image: nextImage } : {}),
    };
  });
}

/** 按站点已用区块类型可选裁剪未引用的大段文章 CSS 模块，避免破坏核心样式且可供静态瘦身按需调用。 */
export function pruneStandaloneCssForSite(css: string, site: CompiledTenantSite): string {
  const usedBlockTypes = new Set<string>();
  for (const page of site.pages) {
    for (const block of page.blocks) {
      usedBlockTypes.add(block.blockType);
    }
  }
  let output = css;
  if (!usedBlockTypes.has("ArticleListBlock") && !usedBlockTypes.has("ArticleDetailBlock")) {
    output = output.replace(
      /\/\* =+ Autonomous Articles[\s\S]*?(?=\/\* =+|$)/g,
      ""
    );
  }
  return output;
}

/** 将 StorefrontShell 转为离线安全字体模式，彻底消除独立站对 fonts.googleapis.com / fonts.gstatic.com 的强制外链依赖。 */
function makeOfflineSafeStorefrontShell(source: string): string {
  return source
    .replaceAll('from "./theme"', 'from "../lib/storefront-theme"')
    .replace(/\s*buildGoogleFontsHref,\r?\n/g, "\n")
    .replace(
      /const fontsHref = buildGoogleFontsHref\(site\.designTokens, locale\);/,
      'const customFontStylesheet = typeof process !== "undefined" ? process.env?.NEXT_PUBLIC_FONT_STYLESHEET_URL?.trim() || null : null;'
    )
    .replace(
      /\{fontsHref \? \(\s*<>\s*<link rel="preconnect" href="https:\/\/fonts\.googleapis\.com" \/>\s*<link rel="preconnect" href="https:\/\/fonts\.gstatic\.com" crossOrigin="anonymous" \/>\s*<link rel="stylesheet" href=\{fontsHref\} \/>\s*<\/>\s*\) : null\}/,
      '{customFontStylesheet ? <link rel="stylesheet" href={customFontStylesheet} /> : null}'
    );
}

const STANDALONE_SEO_HELPER_TS = `/**
 * 独立站自包含 SEO / OpenGraph / JSON-LD 净化工具（零母仓私有包依赖，与托管端 StorefrontPage 100% 平权）。
 */

export interface VerifiedMediaEntry {
  path: string;
  verified: boolean;
  isHero?: boolean;
  productSlug?: string;
}

export interface VerifiedMediaManifest {
  assets: VerifiedMediaEntry[];
  productMeta: Record<string, { sku?: string; verifiedHeroPhoto?: string }>;
}

interface MinimalPageForSeo {
  pageType: string;
  route: string;
  blocks: Array<{ blockType: string; props: Record<string, unknown> }>;
  jsonLdGraph?: Array<Record<string, unknown>>;
}

const SVG_PATH_RE = /\\.svg(?:[?#]|$)/i;
const GENERATED_HINT_RE = /(?:^|\\/)(?:skill-hero|skill-factory|generated[-_]|composite[-_])/i;

function toAbsoluteImageUrl(rawPath: string, baseDomain: string): string {
  return /^https?:\\/\\//i.test(rawPath) ? rawPath : \`\${baseDomain}\${rawPath}\`;
}

function buildVerifiedLookup(
  manifest: VerifiedMediaManifest | null,
  baseDomain: string
): Map<string, boolean> {
  const map = new Map<string, boolean>();
  if (!manifest) return map;
  for (const entry of manifest.assets) {
    const clean = entry.path.trim();
    if (!clean) continue;
    map.set(clean, entry.verified);
    if (clean.startsWith("/")) {
      map.set(\`\${baseDomain}\${clean}\`, entry.verified);
    }
  }
  return map;
}

function isVerifiedEvidenceImageUrl(
  rawUrl: string | undefined,
  baseDomain: string,
  lookup: ReadonlyMap<string, boolean>,
  hasManifest: boolean
): boolean {
  const trimmed = rawUrl?.trim();
  if (!trimmed) return false;
  if (SVG_PATH_RE.test(trimmed)) return false;
  if (!trimmed.startsWith("/") && !/^https?:\\/\\//i.test(trimmed)) return false;

  const relativePath = trimmed.startsWith(baseDomain)
    ? trimmed.slice(baseDomain.length)
    : trimmed;
  if (lookup.has(trimmed)) return Boolean(lookup.get(trimmed));
  if (lookup.has(relativePath)) return Boolean(lookup.get(relativePath));
  if (GENERATED_HINT_RE.test(relativePath)) return false;
  return !hasManifest;
}

/** 解析页面经核验的 og:image 绝对地址：严禁 SVG、生成图与合成图进入 OpenGraph。 */
export function resolveVerifiedPageOgImage(
  site: { domain: string },
  page: Pick<MinimalPageForSeo, "pageType" | "route" | "blocks">,
  manifest: VerifiedMediaManifest | null
): string | undefined {
  const baseDomain = site.domain.replace(/\\/$/, "");
  const lookup = buildVerifiedLookup(manifest, baseDomain);
  const hasManifest = Boolean(manifest && (manifest.assets.length > 0 || Object.keys(manifest.productMeta).length > 0));

  if (page.pageType === "product-detail" && manifest) {
    const productSlug = page.route.split("/").pop() ?? "";
    const meta = manifest.productMeta[productSlug];
    if (meta?.verifiedHeroPhoto) {
      return toAbsoluteImageUrl(meta.verifiedHeroPhoto, baseDomain);
    }
    return undefined;
  }

  const candidateSrcs: string[] = [];
  for (const block of page.blocks) {
    const props = block.props;
    if (block.blockType === "HeroMetricsBlock") {
      const heroImg = props.heroImage as { src?: unknown } | undefined;
      if (typeof heroImg?.src === "string") candidateSrcs.push(heroImg.src);
    } else if (block.blockType === "ProductShowcaseGridBlock" && Array.isArray(props.products)) {
      for (const item of props.products as Array<{ image?: { src?: unknown } }>) {
        if (typeof item?.image?.src === "string") candidateSrcs.push(item.image.src);
      }
    } else if (block.blockType === "FactoryProofGalleryBlock" && Array.isArray(props.gallery)) {
      for (const img of props.gallery as Array<{ src?: unknown }>) {
        if (typeof img?.src === "string") candidateSrcs.push(img.src);
      }
    }
  }
  if (manifest) {
    for (const entry of manifest.assets) {
      if (entry.verified) candidateSrcs.push(entry.path);
    }
  }

  for (const src of candidateSrcs) {
    if (isVerifiedEvidenceImageUrl(src, baseDomain, lookup, hasManifest)) {
      return toAbsoluteImageUrl(src, baseDomain);
    }
  }
  return undefined;
}

/** 净化页面 JSON-LD 图谱：过滤未通过实拍核验的 Product.image，并剔除无核验依据的 Offer 与 AggregateRating。 */
export function sanitizeStorefrontJsonLdGraph(
  page: Pick<MinimalPageForSeo, "pageType" | "route" | "jsonLdGraph">,
  baseDomain: string,
  manifest: VerifiedMediaManifest | null
): Array<Record<string, unknown>> {
  const cleanBase = baseDomain.replace(/\\/$/, "");
  const lookup = buildVerifiedLookup(manifest, cleanBase);
  const hasManifest = Boolean(manifest && (manifest.assets.length > 0 || Object.keys(manifest.productMeta).length > 0));
  const productSlug =
    page.pageType === "product-detail" ? page.route.split("/").pop() : undefined;
  const prodMeta = productSlug && manifest ? manifest.productMeta[productSlug] : undefined;

  return (page.jsonLdGraph ?? []).map((entity) => {
    if (entity["@type"] !== "Product") return entity;
    const { offers: _offers, aggregateRating: _rating, image, sku, ...rest } = entity;
    const resolvedSku =
      (typeof sku === "string" && sku.trim()) ||
      prodMeta?.sku ||
      productSlug ||
      undefined;

    const rawImages = Array.isArray(image) ? image : image !== undefined ? [image] : [];
    const verifiedImages = rawImages
      .filter((item): item is string => typeof item === "string")
      .filter((url) => isVerifiedEvidenceImageUrl(url, cleanBase, lookup, hasManifest));

    let nextImage: string | string[] | undefined =
      verifiedImages.length === 1
        ? verifiedImages[0]
        : verifiedImages.length > 1
          ? verifiedImages
          : undefined;

    if (!nextImage && prodMeta?.verifiedHeroPhoto) {
      nextImage = toAbsoluteImageUrl(prodMeta.verifiedHeroPhoto, cleanBase);
    }

    return {
      ...rest,
      ...(resolvedSku ? { sku: resolvedSku } : {}),
      ...(nextImage ? { image: nextImage } : {}),
    };
  });
}
`;

/** 构建双态裁剪（Next.js 16 generateStaticParams + standalone / static export）独立站的全部工程文件清单。 */
export function buildStandaloneSiteFiles(params: {
  site: CompiledTenantSite;
  dossier: EnterpriseDossier;
  robotsTxt: string;
  sitemapXml: string;
  llmsTxt?: string;
  specsCatalogJson?: string;
  rssXml?: string;
  pruneCss?: boolean;
}): GeneratedSiteFile[] {
  const { site, dossier, robotsTxt, sitemapXml } = params;
  const llmsTxt = params.llmsTxt ?? generateLlmsTxt(site, dossier);
  const specsCatalogJson =
    params.specsCatalogJson ?? generateSpecsCatalogJson(site, dossier);
  const rssXml = params.rssXml ?? generateRssFeedXml(site, dossier);
  const editorial = site.designTokens.storefrontLayout === "editorial";
  const useCatalog = editorial || site.designTokens.catalogFinder === true;
  const usesMotion = siteUsesMotionRuntime(site);
  const verifiedMediaManifest = buildVerifiedMediaManifest(dossier);
  const sanitizedSite: CompiledTenantSite = {
    ...site,
    pages: site.pages.map((page) => ({
      ...page,
      jsonLdGraph: sanitizeStorefrontJsonLdGraph(page, site.domain, dossier),
    })),
  };
  // 两种部署共享同一份 SSR 和交互源码，导出的工程不再依赖母仓。
  // 隔离建站的 cwd 可能仅含企业资料，模板仍须从代码目录解析。打包后的 Next 服务沿用应用目录。
  const relative = "apps/platform/src/components/editorial";
  const moduleTemplates = join(dirname(fileURLToPath(import.meta.url)), "../../..", relative);
  const sourceDir = existsSync(join(moduleTemplates, "Editorial.tsx"))
    ? moduleTemplates
    : join(findSiteForgeRoot(process.cwd()), relative);
  const editorialFiles: GeneratedSiteFile[] = useCatalog
    ? ["Editorial.tsx", "Finder.tsx", "editorial.css"].map((name) => ({
        relativePath: "src/components/editorial/" + name,
        policy: "template",
        content: readFileSync(join(sourceDir, name), "utf8"),
      }))
    : [];
  const defaultBrand =
    site.brandName[site.defaultLocale] ??
    site.brandName.en ??
    dossier.legalName;

  const rawSharedCss = readSharedStorefrontFile("storefront.css");
  const sharedCss = params.pruneCss
    ? pruneStandaloneCssForSite(rawSharedCss, sanitizedSite)
    : rawSharedCss;
  const sharedStudioTarget = readSharedStorefrontFile("studio-target.ts");
  const sharedParametricFilter = readSharedStorefrontFile("ParametricFilterClient.tsx");
  const sharedRfqClient = readSharedStorefrontFile("RfqFormClient.tsx").replaceAll(
    'from "./theme"',
    'from "../lib/storefront-theme"'
  );
  const sharedBlockRenderer = readSharedStorefrontFile("BlockRenderer.tsx").replaceAll(
    'from "./theme"',
    'from "../lib/storefront-theme"'
  );
  const sharedThemeTs = readSharedStorefrontFile("theme.ts");
  const sharedStorefrontShell = makeOfflineSafeStorefrontShell(
    readSharedStorefrontFile("StorefrontShell.tsx")
  );
  const motionTemplateFiles: GeneratedSiteFile[] = usesMotion
    ? [
        {
          relativePath: "src/components/motion-features.ts",
          policy: "template",
          content: readSharedStorefrontFile("motion-features.ts"),
        },
        {
          relativePath: "src/components/MotionRevealClient.tsx",
          policy: "template",
          content: readSharedStorefrontFile("MotionRevealClient.tsx"),
        },
      ]
    : [
        {
          relativePath: "src/components/MotionRevealClient.tsx",
          policy: "template",
          content: ZERO_DEP_MOTION_STUB_TSX,
        },
      ];

  return [
    ...editorialFiles,
    ...motionTemplateFiles,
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
            ...(usesMotion ? { motion: "^15.0.3" } : {}),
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
      content: ["node-linker=hoisted", ""].join("\n"),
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
      content: sharedCss,
    },
    {
      relativePath: "src/components/studio-target.ts",
      policy: "template",
      content: sharedStudioTarget,
    },
    {
      relativePath: "src/components/ParametricFilterClient.tsx",
      policy: "template",
      content: sharedParametricFilter,
    },
    {
      relativePath: "src/components/RfqFormClient.tsx",
      policy: "template",
      content: sharedRfqClient,
    },
    {
      relativePath: "src/components/BlockRenderer.tsx",
      policy: "template",
      content: sharedBlockRenderer,
    },
    {
      relativePath: "src/components/ForgedSection.tsx",
      content: readSharedStorefrontFile("ForgedSection.tsx"),
      policy: "template",
    },
    {
      relativePath: "src/components/StorefrontShell.tsx",
      policy: "template",
      content: sharedStorefrontShell,
    },
    {
      relativePath: "src/lib/storefront-theme.ts",
      policy: "template",
      content: sharedThemeTs,
    },
    {
      relativePath: "src/lib/storefront-seo.ts",
      policy: "template",
      content: STANDALONE_SEO_HELPER_TS,
    },
    {
      relativePath: "src/app/(root)/layout.tsx",
      policy: "template",
      content: [
        'import React from "react";',
        'import type { Metadata } from "next";',
        'import siteData from "../../data/site.json";',
        'import { buildMonogramFavicon, resolveStorefrontTheme } from "../../lib/storefront-theme";',
        'import "../globals.css";',
        "",
        "const primaryColor =",
        '  resolveStorefrontTheme(siteData.designTokens as unknown as Record<string, unknown>).style["--sf-primary"] ?? "#0F172A";',
        "const defaultBrand =",
        "  (siteData.brandName as Record<string, string>)[siteData.defaultLocale] ?? siteData.tenantId;",
        "const defaultIcon =",
        "  (siteData.designTokens as { brandImage?: string }).brandImage ??",
        "  buildMonogramFavicon(defaultBrand, primaryColor);",
        "",
        "export const metadata: Metadata = {",
        `  title: ${JSON.stringify(`${defaultBrand} | ${dossier.legalName}`)},`,
        "  description: siteData.pages[0]?.description,",
        '  robots: "index, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1",',
        "  icons: { icon: defaultIcon },",
        "};",
        "",
        "/** 根路径入口布局，使用站点默认语种声明文档语言。 */",
        "export default function RootEntryLayout({",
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
      relativePath: "src/app/(root)/page.tsx",
      policy: "template",
      content: [
        'import React from "react";',
        'import siteData from "../../data/site.json";',
        "",
        "/** 渲染兼容静态导出与全栈容器的根路径多语种可抓取入口并自动引导默认语种。 */",
        "export default function RootLocaleEntryPage() {",
        "  const target = `/${siteData.defaultLocale}`;",
        "  const brand =",
        "    (siteData.brandName as Record<string, string>)[siteData.defaultLocale] ??",
        "    siteData.tenantId;",
        "  return (",
        '    <main className="sf-container" style={{ paddingBlock: "4rem" }}>',
        '      <meta httpEquiv="refresh" content={`0; url=${target}`} />',
        '      <h1 className="sf-section-title">{brand}</h1>',
        '      <p className="sf-section-subtitle">',
        "        Select your preferred language edition:",
        "      </p>",
        '      <nav aria-label="Language editions" style={{ display: "flex", gap: "0.75rem", marginTop: "1.5rem" }}>',
        "        {siteData.locales.map((loc) => (",
        '          <a key={loc} className="sf-btn sf-btn-secondary" href={`/${loc}`} hrefLang={loc}>',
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
      relativePath: "src/app/[locale]/layout.tsx",
      policy: "template",
      content: [
        'import React from "react";',
        'import type { Metadata } from "next";',
        'import siteData from "../../data/site.json";',
        'import "../globals.css";',
        "",
        "export const dynamicParams = false;",
        "",
        "export const metadata: Metadata = {",
        '  robots: "index, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1",',
        "};",
        "",
        "/** 为每个开通语种静态预生成独立的 <html lang={locale}> 文档根布局。 */",
        "export function generateStaticParams() {",
        "  return siteData.locales.map((locale) => ({ locale }));",
        "}",
        "",
        "export default async function LocaleRootLayout({",
        "  children,",
        "  params,",
        "}: {",
        "  children: React.ReactNode;",
        "  params: Promise<{ locale: string }>;",
        "}) {",
        "  const { locale } = await params;",
        "  const safeLocale = siteData.locales.includes(locale) ? locale : siteData.defaultLocale;",
        "  return (",
        "    <html lang={safeLocale}>",
        "      <body>{children}</body>",
        "    </html>",
        "  );",
        "}",
        "",
      ].join("\n"),
    },
    {
      relativePath: "src/app/[locale]/[[...slug]]/page.tsx",
      policy: "template",
      content: [
        'import React from "react";',
        'import { notFound } from "next/navigation";',
        'import type { Metadata } from "next";',
        'import siteData from "../../../data/site.json";',
        'import verifiedMedia from "../../../data/verified-media.json";',
        'import { BlockRenderer, type StandaloneBlock } from "../../../components/BlockRenderer";',
        'import {',
        "  StorefrontShell,",
        "  extractProductChoices,",
        "  resolvePageProductContext,",
        "  type ShellSiteData,",
        '} from "../../../components/StorefrontShell";',
        ...(useCatalog
          ? [
              'import { editorialSections } from "../../../components/editorial/Editorial";',
              'import "../../../components/editorial/editorial.css";',
            ]
          : []),
        'import { buildMonogramFavicon, resolveStorefrontTheme } from "../../../lib/storefront-theme";',
        'import {',
        "  resolveVerifiedPageOgImage,",
        "  sanitizeStorefrontJsonLdGraph,",
        "  type VerifiedMediaManifest,",
        '} from "../../../lib/storefront-seo";',
        "",
        "export const dynamicParams = false;",
        'const IS_STATIC_EXPORT = process.env.NEXT_PUBLIC_STATIC_EXPORT === "true";',
        "",
        "interface RouteParams {",
        "  locale: string;",
        "  slug?: string[];",
        "}",
        "",
        "/** 在编译期枚举整站全部语种与业务路由，实现 100% 静态预编译与编译期错误阻断。 */",
        "export function generateStaticParams(): RouteParams[] {",
        "  return siteData.pages.map((p) => {",
        '    const segments = p.route.split("/").filter(Boolean);',
        "    const [locale, ...rest] = segments;",
        "    return rest.length > 0 ? { locale, slug: rest } : { locale, slug: [] };",
        "  });",
        "}",
        "",
        "function findCompiledPage(locale: string, slug?: string[]) {",
        '  const route = "/" + [locale, ...(slug ?? [])].join("/");',
        "  return siteData.pages.find((p) => p.route === route);",
        "}",
        "",
        "/** 生成包含 Canonical、双向 Hreflang、受实拍守卫保护的 OpenGraph 与品牌内联 Favicon 的完整元数据（与托管端 100% 平权）。 */",
        "export async function generateMetadata({",
        "  params,",
        "}: {",
        "  params: Promise<RouteParams>;",
        "}): Promise<Metadata> {",
        "  const { locale, slug } = await params;",
        "  const page = findCompiledPage(locale, slug);",
        "  if (!page) return {};",
        "  const brandMap = siteData.brandName as Record<string, string>;",
        "  const brand = brandMap[locale] ?? brandMap.en ?? siteData.tenantId;",
        "  const primaryColor =",
        '    resolveStorefrontTheme(siteData.designTokens as unknown as Record<string, unknown>).style["--sf-primary"] ?? "#0F172A";',
        "  const icon =",
        "    (siteData.designTokens as { brandImage?: string }).brandImage ??",
        "    buildMonogramFavicon(brand, primaryColor);",
        "  const ogImage = resolveVerifiedPageOgImage(",
        "    siteData,",
        "    page as unknown as { pageType: string; route: string; blocks: Array<{ blockType: string; props: Record<string, unknown> }> },",
        "    verifiedMedia as unknown as VerifiedMediaManifest",
        "  );",
        "  return {",
        "    title: page.title,",
        "    description: page.description,",
        "    robots: {",
        "      index: true,",
        "      follow: true,",
        '      "max-snippet": -1,',
        '      "max-image-preview": "large",',
        '      "max-video-preview": -1,',
        "      googleBot: {",
        "        index: true,",
        "        follow: true,",
        '        "max-snippet": -1,',
        '        "max-image-preview": "large",',
        '        "max-video-preview": -1,',
        "      },",
        "    },",
        "    alternates: {",
        "      canonical: page.canonicalUrl,",
        "      languages: page.alternates,",
        "    },",
        "    openGraph: {",
        "      title: page.title,",
        "      description: page.description,",
        "      url: page.canonicalUrl,",
        "      siteName: brand,",
        '      type: "website",',
        "      ...(ogImage ? { images: [{ url: ogImage }] } : {}),",
        "    },",
        "    twitter: {",
        '      card: ogImage ? "summary_large_image" : "summary",',
        "      title: page.title,",
        "      description: page.description,",
        "      ...(ogImage ? { images: [ogImage] } : {}),",
        "    },",
        "    icons: { icon },",
        "  };",
        "}",
        "",
        "/** 渲染独立站页面，支持 JSON-LD 净化与联系页 ?product=<slug> SSR 预填（静态导出模式自动安全降级至前端参数预填）。 */",
        "export default async function StandaloneStorefrontPage({",
        "  params,",
        "  searchParams,",
        "}: {",
        "  params: Promise<RouteParams>;",
        "  searchParams?: Promise<{ product?: string | string[] }>;",
        "}) {",
        "  const { locale, slug } = await params;",
        "  const page = findCompiledPage(locale, slug);",
        "  if (!page) notFound();",
        "",
        "  const shellSite = siteData as unknown as ShellSiteData;",
        "  const brandMap = siteData.brandName as Record<string, string>;",
        "  const brand = brandMap[locale] ?? brandMap.en ?? siteData.tenantId;",
        "  const resolvedSearch = !IS_STATIC_EXPORT && searchParams ? await searchParams : undefined;",
        '  const requested = page.pageType === "contact" ? resolvedSearch?.product : undefined;',
        '  const model = page.pageType === "product-detail"',
        "    ? slug?.[1]",
        '    : typeof requested === "string" && /^[a-z0-9-]+$/.test(requested)',
        "      ? requested",
        "      : undefined;",
        '  const choices = page.pageType === "contact" ? extractProductChoices(shellSite, locale) : undefined;',
        '  const source = model ? shellSite.pages.find((entry) => entry.route === "/" + locale + "/products/" + model) : undefined;',
        "  const product = resolvePageProductContext(source);",
        '  const query = product && model ? "?product=" + model : "";',
        '  const blocks = page.blocks.map((b) => (product || choices) && b.blockType === "RfqInquiryFormBlock"',
        "    ? { ...b, props: { ...b.props, ...(product ? { product } : {}), ...(choices ? { choices } : {}) } } : b);",
        "",
        "  const sanitizedPage = {",
        "    ...page,",
        "    jsonLdGraph: sanitizeStorefrontJsonLdGraph(",
        "      page as unknown as { pageType: string; route: string; jsonLdGraph?: Array<Record<string, unknown>> },",
        "      siteData.domain,",
        "      verifiedMedia as unknown as VerifiedMediaManifest",
        "    ),",
        "  };",
        "",
        "  const theme = resolveStorefrontTheme(",
        "    siteData.designTokens as unknown as Record<string, unknown>, blocks",
        "  );",
        "",
        "  return (",
        "    <StorefrontShell",
        "      site={shellSite}",
        '      page={sanitizedPage as unknown as ShellSiteData["pages"][number]}',
        "      locale={locale}",
        "      slug={slug}",
        "      theme={theme}",
        "      productQuery={query}",
        "    >",
        useCatalog
          ? [
              "      <BlockRenderer",
              "        blocks={blocks as unknown as StandaloneBlock[]}",
              `        sections={editorialSections({ blocks, pages: siteData.pages, brand, locale, pageType: page.pageType, catalogOnly: ${!editorial} })}`,
              "        locale={locale}",
              "        tenantId={siteData.tenantId}",
              '        heroVariant={theme.dataAttributes["data-hero"]}',
              '        heroCarousel={typeof (siteData.designTokens as { heroCarousel?: unknown }).heroCarousel === "boolean" ? (siteData.designTokens as { heroCarousel?: boolean }).heroCarousel : undefined}',
              "        pageType={page.pageType}",
              '        mediaFrame={theme.dataAttributes["data-media-frame"]}',
              '        motionProfile={(siteData.designTokens as { motionProfile?: "none" | "subtle" | "editorial" | "expressive" }).motionProfile}',
              "      />",
            ].join("\n")
          : [
              "      <BlockRenderer",
              "        blocks={blocks as unknown as StandaloneBlock[]}",
              "        locale={locale}",
              "        tenantId={siteData.tenantId}",
              '        heroVariant={theme.dataAttributes["data-hero"]}',
              '        heroCarousel={typeof (siteData.designTokens as { heroCarousel?: unknown }).heroCarousel === "boolean" ? (siteData.designTokens as { heroCarousel?: boolean }).heroCarousel : undefined}',
              "        pageType={page.pageType}",
              '        mediaFrame={theme.dataAttributes["data-media-frame"]}',
              '        motionProfile={(siteData.designTokens as { motionProfile?: "none" | "subtle" | "editorial" | "expressive" }).motionProfile}',
              "      />",
            ].join("\n"),
        "    </StorefrontShell>",
        "  );",
        "}",
        "",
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
        'import { createHash, randomUUID } from "node:crypto";',
        'import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";',
        'import { join, resolve, sep } from "node:path";',
        'import siteData from "../../../data/site.json";',
        'import { resolvePageProductContext, type ShellPageData } from "../../../components/StorefrontShell";',
        "",
        "const MAX_FILE_BYTES = 10 * 1024 * 1024;",
        "const MAX_TOTAL_BYTES = 25 * 1024 * 1024;",
        "const MAX_FILES = 5;",
        'const ALLOWED_FILE_FIELDS = new Set(["attachment", "attachments", "file", "files", "drawing", "drawings"]);',
        "const ALLOWED_MIME_BY_EXT: Record<string, string> = {",
        '  ".pdf": "application/pdf",',
        '  ".step": "model/step",',
        '  ".stp": "model/step",',
        '  ".igs": "model/iges",',
        '  ".dxf": "image/vnd.dxf",',
        '  ".dwg": "image/vnd.dwg",',
        '  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",',
        '  ".csv": "text/csv",',
        '  ".png": "image/png",',
        '  ".jpg": "image/jpeg",',
        '  ".jpeg": "image/jpeg",',
        '  ".webp": "image/webp",',
        '  ".zip": "application/zip",',
        "};",
        "const FORBIDDEN_MIMES = new Set([",
        '  "text/html",',
        '  "application/xhtml+xml",',
        '  "image/svg+xml",',
        '  "application/javascript",',
        '  "text/javascript",',
        '  "application/ecmascript",',
        '  "application/x-msdownload",',
        '  "application/x-dosexec",',
        '  "application/x-executable",',
        '  "application/x-sh",',
        '  "application/x-httpd-php",',
        '  "text/xml",',
        '  "application/xml",',
        "]);",
        "const DANGEROUS_MARKUP_RE =",
        "  /(?:<!doctype\\s+html|<html\\b|<head\\b|<body\\b|<svg\\b|<script\\b|<iframe\\b|<object\\b|<embed\\b|javascript:|vbscript:|on(?:error|load|click|mouseover)\\s*=)/i;",
        "",
        "interface ValidatedLineItem {",
        "  slug?: string;",
        "  productName: string;",
        "  sku?: string;",
        "  quantity: string;",
        "  specifications?: string;",
        "  sourcePage?: string;",
        "}",
        "",
        "interface ValidatedAttachment {",
        "  safeName: string;",
        "  extension: string;",
        "  mimeType: string;",
        "  sizeBytes: number;",
        "  sha256: string;",
        "  bytes: Buffer;",
        "}",
        "",
        "interface SavedAttachmentMeta {",
        "  id: string;",
        "  file_name: string;",
        "  extension: string;",
        "  mime_type: string;",
        "  size_bytes: number;",
        "  sha256: string;",
        "  uploaded_at: string;",
        "}",
        "",
        "function isUploadedFile(value: FormDataEntryValue): value is File {",
        "  return (",
        '    typeof value === "object" &&',
        "    value !== null &&",
        '    typeof (value as File).arrayBuffer === "function" &&',
        '    typeof (value as File).name === "string"',
        "  );",
        "}",
        "",
        "function sanitizeFileName(rawName: string): { safeName: string; extension: string; mimeType: string } | null {",
        '  if (!rawName || rawName.includes("\\0")) return null;',
        '  const baseName = rawName.split(/[\\\\/]/).pop()?.trim() ?? "";',
        '  const dotIdx = baseName.lastIndexOf(".");',
        "  if (!baseName || dotIdx <= 0) return null;",
        "  const extension = baseName.slice(dotIdx).toLowerCase();",
        "  if (!Object.hasOwn(ALLOWED_MIME_BY_EXT, extension)) return null;",
        "  const stem =",
        "    baseName",
        "      .slice(0, dotIdx)",
        '      .replace(/[^a-zA-Z0-9._-]+/g, "_")',
        '      .replace(/\\.{2,}/g, "_")',
        '      .replace(/^[_.-]+|[_.-]+$/g, "")',
        '      .slice(0, 80) || "drawing";',
        "  return { safeName: `${stem}${extension}`, extension, mimeType: ALLOWED_MIME_BY_EXT[extension] };",
        "}",
        "",
        "function hasExecutableMagic(bytes: Buffer): boolean {",
        "  if (bytes.length >= 2 && bytes[0] === 0x4d && bytes[1] === 0x5a) return true;",
        "  if (bytes.length >= 2 && bytes[0] === 0x23 && bytes[1] === 0x21) return true;",
        "  if (bytes.length >= 4 && bytes[0] === 0x7f && bytes[1] === 0x45 && bytes[2] === 0x4c && bytes[3] === 0x46) return true;",
        "  if (bytes.length >= 4) {",
        "    const [b0, b1, b2, b3] = [bytes[0], bytes[1], bytes[2], bytes[3]];",
        "    if (",
        "      (b0 === 0xfe && b1 === 0xed && b2 === 0xfa && (b3 === 0xce || b3 === 0xcf)) ||",
        "      ((b0 === 0xce || b0 === 0xcf) && b1 === 0xfa && b2 === 0xed && b3 === 0xfe) ||",
        "      (b0 === 0xca && b1 === 0xfe && b2 === 0xba && b3 === 0xbe)",
        "    ) {",
        "      return true;",
        "    }",
        "  }",
        "  return false;",
        "}",
        "",
        "function isSafeAscii(bytes: Buffer): boolean {",
        "  const start = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;",
        "  for (let i = start; i < bytes.length; i += 1) {",
        "    const b = bytes[i];",
        "    if (!(b === 0x09 || b === 0x0a || b === 0x0d || (b >= 0x20 && b <= 0x7e))) return false;",
        "  }",
        "  return true;",
        "}",
        "",
        "/** 校验单个图纸/BOM 附件扩展名白名单、魔数文件头、体积与全量危险标记扫描（与 EXEC-02 规则完全对齐）。 */",
        "function validateAttachment(",
        "  name: string,",
        "  declaredMime: string,",
        "  bytes: Buffer",
        "): { ok: true; item: ValidatedAttachment } | { ok: false; error: string } {",
        "  const clean = sanitizeFileName(name);",
        '  if (!clean) return { ok: false, error: "Unsupported attachment file type." };',
        '  const mime = declaredMime.split(";")[0].trim().toLowerCase();',
        '  if (mime && FORBIDDEN_MIMES.has(mime)) return { ok: false, error: "Forbidden attachment MIME type." };',
        '  if (bytes.length === 0) return { ok: false, error: "Attachment file is empty." };',
        '  if (bytes.length > MAX_FILE_BYTES) return { ok: false, error: "Attachment exceeds the 10 MB per-file limit." };',
        '  if (hasExecutableMagic(bytes)) return { ok: false, error: "Executable payloads are not allowed." };',
        "",
        '  const fullText = bytes.toString("utf8").replace(/^\\uFEFF/, "");',
        "  switch (clean.extension) {",
        '    case ".pdf":',
        "      if (!(bytes.length >= 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d)) {",
        '        return { ok: false, error: "Invalid PDF magic header." };',
        "      }",
        "      break;",
        '    case ".png": {',
        "      const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];",
        "      if (bytes.length < sig.length || !sig.every((v, idx) => bytes[idx] === v)) {",
        '        return { ok: false, error: "Invalid PNG magic header." };',
        "      }",
        "      break;",
        "    }",
        '    case ".jpg":',
        '    case ".jpeg":',
        "      if (!(bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)) {",
        '        return { ok: false, error: "Invalid JPEG magic header." };',
        "      }",
        "      break;",
        '    case ".webp":',
        "      if (!(bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50)) {",
        '        return { ok: false, error: "Invalid WebP magic header." };',
        "      }",
        "      break;",
        '    case ".zip":',
        "      if (!(bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && ((bytes[2] === 0x03 && bytes[3] === 0x04) || (bytes[2] === 0x05 && bytes[3] === 0x06) || (bytes[2] === 0x07 && bytes[3] === 0x08)))) {",
        '        return { ok: false, error: "Invalid ZIP magic header." };',
        "      }",
        "      break;",
        '    case ".xlsx": {',
        "      const hasZip = bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;",
        '      const isOffice = bytes.includes(Buffer.from("[Content_Types].xml", "ascii")) || bytes.includes(Buffer.from("xl/", "ascii"));',
        "      if (!hasZip || !isOffice) {",
        '        return { ok: false, error: "Invalid XLSX workbook signature." };',
        "      }",
        "      break;",
        "    }",
        '    case ".csv":',
        "      if (bytes.includes(0x00) || DANGEROUS_MARKUP_RE.test(fullText) || /^\\s*<\\?xml\\b/i.test(fullText)) {",
        '        return { ok: false, error: "Invalid CSV file content." };',
        "      }",
        "      break;",
        '    case ".dwg":',
        "      if (!(bytes.length >= 6 && bytes[0] === 0x41 && bytes[1] === 0x43 && bytes[2] === 0x31 && (bytes[3] === 0x30 || bytes[3] === 0x2e))) {",
        '        return { ok: false, error: "Invalid DWG magic header." };',
        "      }",
        "      break;",
        '    case ".step":',
        '    case ".stp":',
        "      if (!isSafeAscii(bytes) || DANGEROUS_MARKUP_RE.test(fullText) || /^\\s*</.test(fullText) || !/^\\s*ISO-10303-21;/i.test(fullText)) {",
        '        return { ok: false, error: "Invalid STEP file content." };',
        "      }",
        "      break;",
        '    case ".igs":',
        "      if (!isSafeAscii(bytes) || DANGEROUS_MARKUP_RE.test(fullText) || /^\\s*</.test(fullText) || !(/^.{72}[SGDPT]/m.test(fullText) || /\\bS\\s*1\\s*$/m.test(fullText) || /1H[,;]/.test(fullText))) {",
        '        return { ok: false, error: "Invalid IGES file content." };',
        "      }",
        "      break;",
        '    case ".dxf": {',
        '      const isBin = bytes.subarray(0, 22).equals(Buffer.from("AutoCAD Binary DXF\\r\\n\\x1a\\x00", "ascii"));',
        "      if (!isBin && (!isSafeAscii(bytes) || DANGEROUS_MARKUP_RE.test(fullText) || /^\\s*</.test(fullText) || !/^\\s*(?:0|999)\\r?\\n/.test(fullText))) {",
        '        return { ok: false, error: "Invalid DXF file content." };',
        "      }",
        "      break;",
        "    }",
        "    default:",
        '      return { ok: false, error: "Unsupported attachment file type." };',
        "  }",
        "",
        "  return {",
        "    ok: true,",
        "    item: {",
        "      safeName: clean.safeName,",
        "      extension: clean.extension,",
        "      mimeType: clean.mimeType,",
        "      sizeBytes: bytes.length,",
        '      sha256: createHash("sha256").update(bytes).digest("hex"),',
        "      bytes,",
        "    },",
        "  };",
        "}",
        "",
        "/** 校验多型号 BOM 询价清单，支持 FormData JSON 字符串或原生数组格式。 */",
        "function parseLineItems(raw: unknown, locale: string): ValidatedLineItem[] | null {",
        '  if (raw === undefined || raw === "") return [];',
        "  let list: unknown = raw;",
        '  if (typeof raw === "string") {',
        "    try { list = JSON.parse(raw); } catch { return null; }",
        "  }",
        "  if (!Array.isArray(list) || list.length > 25) return null;",
        "  const validated: ValidatedLineItem[] = [];",
        "  for (const entry of list) {",
        '    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return null;',
        "    const obj = entry as Record<string, unknown>;",
        '    const productName = typeof obj.productName === "string" ? obj.productName.trim() : "";',
        "    if (!productName || productName.length > 160) return null;",
        '    const sku = typeof obj.sku === "string" ? obj.sku.trim().slice(0, 80) : "";',
        '    const slug = typeof obj.slug === "string" ? obj.slug.trim().slice(0, 120) : "";',
        '    const quantity = typeof obj.quantity === "string" && obj.quantity.trim() ? obj.quantity.trim().slice(0, 40) : "1";',
        '    const specifications = typeof obj.specifications === "string" ? obj.specifications.trim().slice(0, 400) : "";',
        '    const sourcePage = typeof obj.sourcePage === "string" ? obj.sourcePage.trim() : "";',
        "    if (sourcePage) {",
        '      if (sourcePage.length > 240 || !sourcePage.startsWith(`/${locale}/products/`) ||',
        '          !siteData.pages.some((p) => p.route === sourcePage && p.pageType === "product-detail")) return null;',
        "    }",
        "    validated.push({",
        "      ...(slug ? { slug } : {}),",
        "      productName,",
        "      ...(sku ? { sku } : {}),",
        "      quantity,",
        "      ...(specifications ? { specifications } : {}),",
        "      ...(sourcePage ? { sourcePage } : {}),",
        "    });",
        "  }",
        "  return validated;",
        "}",
        "",
        "/** 独立站自带防垃圾蜜罐询盘接收接口：双兼容 application/json 与多图纸 multipart/form-data，非公开 UUID 落盘并支持总控台 Webhook 回流。 */",
        "export async function POST(req: NextRequest) {",
        '  const invalid = (error = "Invalid inquiry fields.") => NextResponse.json({ ok: false, error }, { status: 400 });',
        '  const contentType = (req.headers.get("content-type") ?? "").toLowerCase();',
        "  const body: Record<string, string> = {};",
        "  let rawLineItems: unknown = undefined;",
        "  const rawFiles: File[] = [];",
        "",
        '  if (contentType.includes("multipart/form-data")) {',
        "    const formData = await req.formData().catch(() => null);",
        '    if (!formData) return invalid("Invalid multipart inquiry payload.");',
        "    for (const [key, value] of formData.entries()) {",
        "      if (ALLOWED_FILE_FIELDS.has(key)) {",
        '        if (typeof value === "string") {',
        '          if (value.trim().length > 0) return invalid("Invalid attachment field.");',
        "          continue;",
        "        }",
        '        if (!isUploadedFile(value)) return invalid("Invalid attachment field.");',
        "        if (value.size === 0 && !value.name.trim()) continue;",
        "        rawFiles.push(value);",
        "        continue;",
        "      }",
        '      if (typeof value !== "string") return invalid("Unexpected file field.");',
        '      if (key === "lineItems") rawLineItems = value;',
        "      else body[key] = value;",
        "    }",
        "  } else {",
        "    const input: unknown = await req.json().catch(() => null);",
        '    if (!input || typeof input !== "object" || Array.isArray(input)) return invalid();',
        "    const rawEntries = Object.entries(input as Record<string, unknown>);",
        '    if (rawEntries.some(([k, v]) => k !== "lineItems" && typeof v !== "string")) return invalid();',
        "    for (const [k, v] of rawEntries) {",
        '      if (k === "lineItems") rawLineItems = v;',
        '      else if (typeof v === "string") body[k] = v;',
        "    }",
        "  }",
        "",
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
        '    const page = site.pages.find((p) => p.route === body.sourcePage && p.pageType === "product-detail" && p.route.startsWith("/" + locale + "/"));',
        '    const props = page?.blocks.find((b) => b.blockType === "RfqInquiryFormBlock")?.props as Record<string, unknown> | undefined;',
        "    const explicitExpected = props?.product as Record<string, string> | undefined;",
        "    const expected = explicitExpected ?? (resolvePageProductContext(page as unknown as ShellPageData) as unknown as Record<string, string> | undefined);",
        '    if (!expected || ["productName", "sku", "specifications", "sourcePage"].some((key) => body[key] !== expected[key])) return invalid();',
        "    context = expected;",
        "  }",
        "  const lineItems = parseLineItems(rawLineItems, locale);",
        "  if (lineItems === null) return invalid();",
        "",
        "  if (rawFiles.length > MAX_FILES) {",
        "    return invalid(`At most ${MAX_FILES} attachments are allowed per inquiry.`);",
        "  }",
        "  const validatedAttachments: ValidatedAttachment[] = [];",
        "  let totalBytes = 0;",
        "  for (const file of rawFiles) {",
        '    if (file.size > MAX_FILE_BYTES) return invalid("Attachment exceeds the 10 MB per-file limit.");',
        "    const bytes = Buffer.from(await file.arrayBuffer());",
        "    totalBytes += bytes.length;",
        '    if (totalBytes > MAX_TOTAL_BYTES) return invalid("Total attachment size exceeds the 25 MB limit.");',
        '    const checked = validateAttachment(file.name, file.type || "", bytes);',
        "    if (!checked.ok) return invalid(checked.error);",
        "    validatedAttachments.push(checked.item);",
        "  }",
        "",
        "  const inquiryId = randomUUID();",
        "  const savedAttachments: SavedAttachmentMeta[] = [];",
        '  const outDir = resolve(process.cwd(), "data", "inquiries");',
        "  mkdirSync(outDir, { recursive: true });",
        "  if (validatedAttachments.length > 0) {",
        '    const attachmentsDir = resolve(outDir, "attachments", siteData.tenantId);',
        '    if (!attachmentsDir.startsWith(outDir + sep)) return invalid("Invalid attachment directory.");',
        "    mkdirSync(attachmentsDir, { recursive: true });",
        "    const uploadedAt = new Date().toISOString();",
        "    for (const item of validatedAttachments) {",
        "      const attachmentId = randomUUID();",
        "      const targetPath = resolve(attachmentsDir, `${attachmentId}${item.extension}`);",
        "      const sidecarPath = resolve(attachmentsDir, `${attachmentId}.meta.json`);",
        "      if (!targetPath.startsWith(attachmentsDir + sep) || !sidecarPath.startsWith(attachmentsDir + sep)) {",
        '        return invalid("Invalid attachment target path.");',
        "      }",
        "      const meta: SavedAttachmentMeta = {",
        "        id: attachmentId,",
        "        file_name: item.safeName,",
        "        extension: item.extension,",
        "        mime_type: item.mimeType,",
        "        size_bytes: item.sizeBytes,",
        "        sha256: item.sha256,",
        "        uploaded_at: uploadedAt,",
        "      };",
        "      writeFileSync(targetPath, item.bytes);",
        "      writeFileSync(",
        "        sidecarPath,",
        '        JSON.stringify({ ...meta, tenant_id: siteData.tenantId, inquiry_id: inquiryId }, null, 2) + "\\n",',
        '        "utf8"',
        "      );",
        "      savedAttachments.push(meta);",
        "    }",
        "  }",
        "",
        "  const record = {",
        "    id: inquiryId,",
        "    receivedAt: new Date().toISOString(),",
        "    tenantId: siteData.tenantId,",
        "    locale, ...context,",
        "    ...(lineItems.length > 0 ? { lineItems } : {}),",
        '    ...(body.requestType?.trim() ? { requestType: body.requestType.trim().slice(0, 60) } : {}),',
        '    ...(body.quantity?.trim() ? { quantity: body.quantity.trim().slice(0, 60) } : {}),',
        '    ...(body.aiSource?.trim() ? { aiSource: body.aiSource.trim().slice(0, 80) } : {}),',
        "    fullName,",
        "    email,",
        '    phone: body.phone || "",',
        "    requirements,",
        "    ...(savedAttachments.length > 0 ? { attachments: savedAttachments } : {}),",
        "  };",
        "  appendFileSync(",
        "    join(outDir, `${siteData.tenantId}.jsonl`),",
        '    JSON.stringify(record) + "\\n",',
        '    "utf-8"',
        "  );",
        "",
        "  const webhook = process.env.SITEFORGE_WEBHOOK_URL?.trim();",
        "  if (webhook) {",
        "    const forwardFields: Record<string, string> = {",
        "      tenantId: siteData.tenantId,",
        "      locale,",
        "      fullName,",
        "      email,",
        "      requirements,",
        '      ...(body.phone?.trim() ? { phone: body.phone.trim() } : {}),',
        '      ...(body.requestType?.trim() ? { requestType: body.requestType.trim().slice(0, 60) } : {}),',
        '      ...(body.quantity?.trim() ? { quantity: body.quantity.trim().slice(0, 60) } : {}),',
        '      ...(body.aiSource?.trim() ? { aiSource: body.aiSource.trim().slice(0, 80) } : {}),',
        "      ...context,",
        "      ...(lineItems.length > 0 ? { lineItems: JSON.stringify(lineItems) } : {}),",
        "    };",
        "    if (validatedAttachments.length > 0) {",
        "      const forwardForm = new FormData();",
        "      for (const [k, v] of Object.entries(forwardFields)) forwardForm.append(k, v);",
        "      for (const item of validatedAttachments) {",
        '        forwardForm.append("attachments", new File([new Uint8Array(item.bytes)], item.safeName, { type: item.mimeType }));',
        "      }",
        '      void fetch(webhook, { method: "POST", body: forwardForm }).catch(() => undefined);',
        "    } else {",
        "      void fetch(webhook, {",
        '        method: "POST",',
        '        headers: { "Content-Type": "application/json" },',
        "        body: JSON.stringify(forwardFields),",
        "      }).catch(() => undefined);",
        "    }",
        "  }",
        "",
        "  return NextResponse.json({",
        "    ok: true,",
        "    id: inquiryId,",
        "    ...(savedAttachments.length > 0 ? { attachments: savedAttachments } : {}),",
        "  });",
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
      relativePath: "public/llms.txt",
      policy: "data-always",
      content: llmsTxt,
    },
    {
      relativePath: "public/specs-catalog.json",
      policy: "data-always",
      content: specsCatalogJson,
    },
    {
      relativePath: "public/rss.xml",
      policy: "data-always",
      content: rssXml,
    },
    {
      relativePath: "src/data/site.json",
      policy: "data-always",
      content: JSON.stringify(sanitizedSite, null, 2),
    },
    {
      relativePath: "src/data/verified-media.json",
      policy: "data-always",
      content: JSON.stringify(verifiedMediaManifest, null, 2),
    },
  ];
}
