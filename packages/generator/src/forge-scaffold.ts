/**
 * @file 路线 B 不可变底座脚手架、SHA-256 锁定校验与安全/反幻觉静态门禁
 * @description 预置企业事实源 dossier.json、强类型数据加载器、双态构建脚本、防垃圾询盘 API 与媒体资源，
 * 并用 SHA-256 锁定禁止 Coding Agent 篡改；构建完成后自动执行防篡改、安全代码与反幻觉扫描。
 */
import { createHash } from "node:crypto";
import {
  copyFileSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, extname, join, relative, resolve, sep } from "node:path";
import {
  isVerifiedRealPhoto,
  type EnterpriseDossier,
  type MediaAsset,
} from "@siteforge/contracts";

export const FORGE_LOCKS_FILE = "forge-locks.json";
export const FORGE_POSTCSS_CONFIG_FILE = "postcss.config.mjs";
export const FORGE_BASE_DEPS_CACHE_REL = ".cache/forge-base-deps";

/** 传统零 Tailwind 模式的最小底座依赖集。 */
export const FORGE_MINIMAL_BASE_DEPS = {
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
} as const;

/** 共享锁定基础依赖池（含 Tailwind v4 + PostCSS 插件 + lucide-react）。 */
export const FORGE_PINNED_BASE_DEPS = {
  dependencies: {
    next: "16.3.0",
    react: "19.2.6",
    "react-dom": "19.2.6",
    tailwindcss: "^4",
    "@tailwindcss/postcss": "^4",
    "lucide-react": "^1.96.0",
  },
  devDependencies: {
    "@types/node": "22.19.9",
    "@types/react": "19.2.14",
    "@types/react-dom": "19.2.3",
    typescript: "5.7.3",
  },
} as const;

/** Tailwind v4 `@theme` 语义视觉令牌契约（全部保持零外网 CDN 字体依赖）。 */
export interface ForgeTailwindThemeTokens {
  primaryHex: string;
  topBarHex: string;
  footerHex: string;
  accentHex: string;
  supportHex: string;
  surfaceHex: string;
  canvasHex: string;
  altCanvasHex: string;
  mediaStageHex: string;
  borderHex: string;
  inkHex: string;
  mutedInkHex: string;
  cardRadius: string;
  resourceRadius: string;
  buttonRadius: string;
  headingFontStack: string;
  bodyFontStack: string;
  monoFontStack: string;
}

/** 共享依赖池目录准备状态。 */
export interface ForgeBaseDepsPoolStatus {
  poolDir: string;
  nodeModulesDir: string;
  fingerprint: string;
  ready: boolean;
  hasTailwindV4: boolean;
}

/** 将共享依赖池挂载到独立站 `node_modules` 的执行回执。 */
export interface MountForgeDepsResult {
  mounted: boolean;
  method: "already-present" | "junction" | "symlink" | "fallback-unwarmed";
  poolDir: string;
  poolNodeModules: string;
  targetNodeModules: string;
  reason?: string;
}

export interface ForgeApprovedGeneratedMediaEntry {
  provenance: "generated" | "composite";
  usage: "illustration" | "decoration";
  sha256: string;
}

export interface ForgeLocksManifest {
  schemaVersion: 1;
  tenantId: string;
  lockedFiles: Record<string, string>;
  verifiedMediaWhitelist?: string[];
  approvedGeneratedMedia?: Record<string, ForgeApprovedGeneratedMediaEntry>;
}

export interface ForgeScaffoldResult {
  siteDir: string;
  lockedFiles: string[];
  mediaFilesCount: number;
  tailwindV4Enabled?: boolean;
  dependencyPoolMount?: MountForgeDepsResult;
}

export interface ForgeLockCheckResult {
  ok: boolean;
  tampered: string[];
  missing: string[];
}

export interface ForgeSecurityGateResult {
  ok: boolean;
  blockers: string[];
  warnings: string[];
  stats: {
    htmlPages: number;
    pagesWithH1: number;
    pagesWithJsonLd: number;
    sourceFilesChecked: number;
  };
}

/** 规范化换行符后计算 SHA-256 摘要。 */
export function sha256Normalized(content: string): string {
  return createHash("sha256").update(content.replace(/\r\n/g, "\n"), "utf8").digest("hex");
}

function writeUtf8(file: string, content: string) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content, "utf8");
}

/** 生成锁定底座中的强类型企业事实读取库，避免 Agent 硬编码产品数组或手工拼错 Hreflang/JSON-LD。 */
function buildDossierHelperTs(): string {
  return `import rawDossier from "../data/dossier.json";

export interface LocalizedMap {
  [locale: string]: string;
}

export type MediaProvenance =
  | "original"
  | "derived-faithful"
  | "generated"
  | "composite"
  | "legacy-verified"
  | "unknown";

export type MediaUsage =
  | "product-evidence"
  | "company-evidence"
  | "case-evidence"
  | "illustration"
  | "decoration";

export type MediaRole = "cutout" | "scene" | "diagram" | "hero";

export type MediaDisplayFit = "contain" | "cover";

export type MediaRenderSlot = "hero" | "factory" | "product" | "case" | "story";

export interface DossierMedia {
  id?: string;
  path: string;
  alt: LocalizedMap;
  width: number;
  height: number;
  isHero?: boolean;
  mediaRole?: MediaRole;
  focalPoint?: string;
  displayFit?: MediaDisplayFit;
  derivedWebpPath?: string;
  derivedAvifPath?: string;
  verifiedSource?: string;
  provenance?: MediaProvenance;
  usage?: MediaUsage;
}

export interface MediaRenderProps {
  src: string;
  webpSrc?: string;
  avifSrc?: string;
  objectFit: MediaDisplayFit;
  objectPosition: string;
  width: number;
  height: number;
  alt: string;
}

export interface DossierValueProposition {
  headline: LocalizedMap;
  subheadline: LocalizedMap;
}

export interface DossierSectionCopyEntry {
  eyebrow?: LocalizedMap;
  heading?: LocalizedMap;
  subtitle?: LocalizedMap;
}

export type DossierSectionCopyMap = Record<string, DossierSectionCopyEntry>;

export interface DossierRfqCopy {
  heading?: LocalizedMap;
  subtitle?: LocalizedMap;
  submitLabel?: LocalizedMap;
}

const MEDIA_SVG_PATH_RE = /\\.svg(?:[?#]|$)/i;
const MEDIA_VALID_PATH_RE = /^(?:\\/|https?:\\/\\/)/i;

/** 按来源迁移规则解析媒体 provenance，与核心素材来源契约保持完全一致。 */
export function resolveMediaProvenance(
  asset: Pick<DossierMedia, "path" | "verifiedSource" | "provenance">
): MediaProvenance {
  if (asset.provenance) return asset.provenance;
  if (MEDIA_SVG_PATH_RE.test(asset.path)) return "generated";
  if (asset.verifiedSource?.trim()) return "legacy-verified";
  return "unknown";
}

/** 判定素材是否为已核验实拍图：仅 original / derived-faithful / legacy-verified 非 SVG 位图返回 true。 */
export function isVerifiedRealPhoto(
  asset?: Pick<DossierMedia, "path" | "verifiedSource" | "provenance"> | null
): boolean {
  if (!asset || !MEDIA_VALID_PATH_RE.test(asset.path) || MEDIA_SVG_PATH_RE.test(asset.path)) {
    return false;
  }
  const provenance = resolveMediaProvenance(asset);
  return (
    provenance === "original" ||
    provenance === "derived-faithful" ||
    provenance === "legacy-verified"
  );
}

export interface DossierSpec {
  key: string;
  label: LocalizedMap;
  value: string;
  unit?: string;
  verifiedSource: string;
}

export interface DossierAttribute {
  key: string;
  label: LocalizedMap;
  value: LocalizedMap;
  verifiedSource: string;
}

export interface DossierFaq {
  question: LocalizedMap;
  answer: LocalizedMap;
  verifiedSource: string;
}

export interface DossierProduct {
  slug: string;
  categorySlug: string;
  sku: string;
  names: LocalizedMap;
  summaries: LocalizedMap;
  applications: string[];
  mediaAssets: DossierMedia[];
  specs: DossierSpec[];
  attributes?: DossierAttribute[];
  faqs: DossierFaq[];
  verifiedSource?: string;
}

export interface DossierCategory {
  slug: string;
  names: LocalizedMap;
  descriptions?: LocalizedMap;
}

export interface DossierHighlight {
  title: LocalizedMap;
  description: LocalizedMap;
  verifiedSource?: string;
}

export interface DossierProcessStep {
  title: LocalizedMap;
  description: LocalizedMap;
  verifiedSource?: string;
}

export interface DossierResource {
  id: string;
  title: LocalizedMap;
  category: "catalog" | "datasheet" | "cad" | "certificate" | "manual";
  format: string;
  sizeLabel?: string;
  href: string;
  description?: LocalizedMap;
  verifiedSource: string;
}

export interface DossierCaseStudy {
  id: string;
  title: LocalizedMap;
  industry: LocalizedMap;
  summary: LocalizedMap;
  outcome: LocalizedMap;
  metrics?: Array<{ label: LocalizedMap; value: string }>;
  image?: DossierMedia;
  relatedProductSlug?: string;
  verifiedSource: string;
}

export interface DossierTestimonial {
  id: string;
  quote: LocalizedMap;
  author: string;
  role: LocalizedMap;
  company: string;
  region?: string;
  verifiedSource: string;
}

export interface DossierStory {
  id: string;
  eyebrow?: LocalizedMap;
  title: LocalizedMap;
  body: LocalizedMap;
  highlights?: LocalizedMap[];
  image?: DossierMedia;
  ctaLabel?: LocalizedMap;
  ctaHref?: string;
  verifiedSource: string;
}

export interface EnterpriseDossierData {
  tenantId: string;
  industry?: string;
  subVertical?: string;
  brandName: LocalizedMap;
  legalName: string;
  foundedYear?: number;
  domain: string;
  locales: string[];
  defaultLocale: string;
  heroMedia?: DossierMedia;
  factoryMedia?: DossierMedia[];
  valueProposition?: DossierValueProposition;
  sectionCopy?: DossierSectionCopyMap;
  rfqCopy?: DossierRfqCopy;
  companyProfile?: { summary?: LocalizedMap };
  contact: {
    email: string;
    phone: string;
    whatsapp?: string;
    addresses: Array<{ label: string; countryCode: string; fullAddress: LocalizedMap }>;
  };
  trustSignals: {
    certifications: string[];
    clientRegions: string[];
    manufacturingMethodology?: LocalizedMap;
    factoryMetrics: DossierSpec[];
  };
  partnerBrands?: Array<{ name: string; logoUrl?: string; verifiedSource?: string }>;
  highlights?: DossierHighlight[];
  processSteps?: DossierProcessStep[];
  resources?: DossierResource[];
  caseStudies?: DossierCaseStudy[];
  testimonials?: DossierTestimonial[];
  stories?: DossierStory[];
  categories: DossierCategory[];
  products: DossierProduct[];
}

export const dossier = rawDossier as unknown as EnterpriseDossierData;

/** 安全选取对应语种文本，缺失时依次回退英文与任意非空语种。 */
export function t(map: LocalizedMap | undefined, locale: string, fallback = ""): string {
  if (!map) return fallback;
  return map[locale]?.trim() || map.en?.trim() || Object.values(map).find((v) => v?.trim())?.trim() || fallback;
}

export function getLocales(): string[] {
  return dossier.locales;
}

export function getDefaultLocale(): string {
  return dossier.defaultLocale;
}

export function getBrand(locale: string): string {
  return t(dossier.brandName, locale, dossier.legalName);
}

/** 根据素材持久化装帧元数据与派生 WebP/AVIF 路径生成 <picture> 与 <img> 渲染参数。 */
export function getMediaRenderProps(
  asset?: DossierMedia | null,
  fallbackSlot: MediaRenderSlot = "product",
  locale?: string
): MediaRenderProps {
  const effectiveLocale = locale || dossier.defaultLocale;
  const width = asset?.width && asset.width > 0 ? asset.width : 1200;
  const height = asset?.height && asset.height > 0 ? asset.height : 800;
  const fallbackFit: MediaDisplayFit =
    fallbackSlot === "hero" || fallbackSlot === "factory"
      ? "cover"
      : fallbackSlot === "product" ||
          asset?.mediaRole === "cutout" ||
          asset?.mediaRole === "diagram"
        ? "contain"
        : "cover";
  const objectFit: MediaDisplayFit = asset?.displayFit ?? fallbackFit;
  const defaultFocal = fallbackSlot === "hero" ? "50% 45%" : "50% 50%";
  const objectPosition = asset?.focalPoint?.trim() || defaultFocal;
  const src = asset?.path?.trim() || "";
  const webpSrc = asset?.derivedWebpPath?.trim() || undefined;
  const avifSrc = asset?.derivedAvifPath?.trim() || undefined;
  const alt = t(asset?.alt, effectiveLocale, getBrand(effectiveLocale));
  return {
    src,
    ...(webpSrc ? { webpSrc } : {}),
    ...(avifSrc ? { avifSrc } : {}),
    objectFit,
    objectPosition,
    width,
    height,
    alt,
  };
}

/** 读取指定语种的品牌核心价值主张（AGT-02 文案精修结果）。 */
export function getValueProposition(locale: string): { headline: string; subheadline: string } {
  return {
    headline: t(dossier.valueProposition?.headline, locale, ""),
    subheadline: t(dossier.valueProposition?.subheadline, locale, ""),
  };
}

/** 读取指定区块键在对应语种下的定制眉标、标题与副标题覆写。 */
export function getSectionCopy(
  blockKey: string,
  locale: string
): { eyebrow: string; heading: string; subtitle: string } {
  const entry = dossier.sectionCopy?.[blockKey];
  return {
    eyebrow: t(entry?.eyebrow, locale, ""),
    heading: t(entry?.heading, locale, ""),
    subtitle: t(entry?.subtitle, locale, ""),
  };
}

/** 读取指定语种的询盘表单主副标题与提交按钮定制文案。 */
export function getRfqCopy(
  locale: string
): { heading: string; subtitle: string; submitLabel: string } {
  return {
    heading: t(dossier.rfqCopy?.heading, locale, ""),
    subtitle: t(dossier.rfqCopy?.subtitle, locale, ""),
    submitLabel: t(dossier.rfqCopy?.submitLabel, locale, ""),
  };
}

export function getCategories(locale: string) {
  return dossier.categories.map((cat) => {
    const items = dossier.products.filter((p) => p.categorySlug === cat.slug);
    const cover = items.flatMap((p) => p.mediaAssets).find((m) => m.path.startsWith("/media/"));
    return {
      slug: cat.slug,
      name: t(cat.names, locale, cat.slug),
      description: t(cat.descriptions, locale, ""),
      count: items.length,
      cover,
      href: \`/\${locale}/categories/\${cat.slug}\`,
    };
  });
}

export function getProducts(locale: string) {
  const catMap = new Map(dossier.categories.map((c) => [c.slug, t(c.names, locale, c.slug)]));
  return dossier.products.map((p) => {
    const verifiedPhoto =
      p.mediaAssets.find((m) => m.isHero && isVerifiedRealPhoto(m)) ??
      p.mediaAssets.find((m) => isVerifiedRealPhoto(m));
    const primaryImage =
      verifiedPhoto ??
      p.mediaAssets.find((m) => m.isHero && m.path.startsWith("/media/")) ??
      p.mediaAssets.find((m) => m.path.startsWith("/media/"));
    return {
      ...p,
      name: t(p.names, locale, p.sku || p.slug),
      summary: t(p.summaries, locale, ""),
      categoryName: catMap.get(p.categorySlug) ?? p.categorySlug,
      primaryImage,
      verifiedPhoto,
      href: \`/\${locale}/products/\${p.slug}\`,
    };
  });
}

export function getProductBySlug(slug: string, locale: string) {
  return getProducts(locale).find((p) => p.slug === slug) ?? null;
}

export function getProductsByCategory(categorySlug: string, locale: string) {
  return getProducts(locale).filter((p) => p.categorySlug === categorySlug);
}

export function getAllFaqs(locale: string, limit = 16) {
  const seen = new Set<string>();
  const list: Array<{ id: string; question: string; answer: string; source: string }> = [];
  for (const p of dossier.products) {
    for (let i = 0; i < p.faqs.length; i++) {
      const f = p.faqs[i];
      const q = t(f.question, locale);
      const a = t(f.answer, locale);
      const key = q.toLowerCase().replace(/\\s+/g, "");
      if (!q || !a || seen.has(key)) continue;
      seen.add(key);
      list.push({ id: \`\${p.slug}-faq-\${i + 1}\`, question: q, answer: a, source: f.verifiedSource });
      if (list.length >= limit) return list;
    }
  }
  return list;
}

export function buildCanonical(route: string): string {
  const base = dossier.domain.replace(/\\/$/, "");
  return \`\${base}\${route.startsWith("/") ? route : "/" + route}\`;
}

export function buildAlternates(suffix = ""): Record<string, string> {
  const base = dossier.domain.replace(/\\/$/, "");
  const clean = suffix && !suffix.startsWith("/") ? "/" + suffix : suffix;
  const alts: Record<string, string> = {};
  for (const loc of dossier.locales) alts[loc] = \`\${base}/\${loc}\${clean}\`;
  alts["x-default"] = \`\${base}/\${dossier.defaultLocale}\${clean}\`;
  return alts;
}

export function buildOrganizationJsonLd(locale: string): Record<string, unknown> {
  const base = dossier.domain.replace(/\\/$/, "");
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: getBrand(locale),
    ...(dossier.legalName ? { legalName: dossier.legalName } : {}),
    url: \`\${base}/\${locale}\`,
    ...(dossier.contact.email ? { email: dossier.contact.email } : {}),
    ...(dossier.contact.phone ? { telephone: dossier.contact.phone } : {}),
    ...(dossier.foundedYear ? { foundingDate: String(dossier.foundedYear) } : {}),
  };
}

/** 仅从通过 isVerifiedRealPhoto 的真实素材中解析页面 og:image 绝对 URL，严禁输出生成图或合成图。 */
export function resolveVerifiedOgImage(
  candidates?: ReadonlyArray<DossierMedia | undefined | null>
): string | undefined {
  const list = candidates?.length
    ? candidates
    : [
        dossier.heroMedia,
        ...dossier.products.flatMap((p) => p.mediaAssets),
        ...(dossier.factoryMedia ?? []),
      ];
  const verified = list.find((asset) => isVerifiedRealPhoto(asset));
  if (!verified) return undefined;
  return verified.path.startsWith("http") ? verified.path : buildCanonical(verified.path);
}

/** 构造严格防编造的 Product JSON-LD：强制带 sku，仅输出已核验实拍图，绝不输出无依据 Offer 或 AggregateRating。 */
export function buildProductJsonLd(product: ReturnType<typeof getProducts>[number], locale: string): Record<string, unknown> {
  const verifiedPhoto =
    (product.verifiedPhoto && isVerifiedRealPhoto(product.verifiedPhoto)
      ? product.verifiedPhoto
      : undefined) ??
    product.mediaAssets.find((m) => m.isHero && isVerifiedRealPhoto(m)) ??
    product.mediaAssets.find((m) => isVerifiedRealPhoto(m)) ??
    (isVerifiedRealPhoto(product.primaryImage) ? product.primaryImage : undefined);
  const imageUrl = verifiedPhoto
    ? verifiedPhoto.path.startsWith("http")
      ? verifiedPhoto.path
      : buildCanonical(verifiedPhoto.path)
    : undefined;
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    sku: product.sku?.trim() || product.slug,
    description: product.summary || product.name,
    brand: { "@type": "Brand", name: getBrand(locale) },
    ...(imageUrl ? { image: imageUrl } : {}),
    ...(product.specs.length > 0
      ? {
          additionalProperty: product.specs.map((s) => ({
            "@type": "PropertyValue",
            name: t(s.label, locale, s.key),
            value: \`\${s.value}\${s.unit ? " " + s.unit : ""}\`,
          })),
        }
      : {}),
  };
}
`;
}

/** 生成锁定底座的双态构建脚本（支持 standalone 与 static export）。 */
function buildForgeBuildTargetMjs(): string {
  return `#!/usr/bin/env node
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

restoreApiDir();
process.on("SIGINT", () => { restoreApiDir(); process.exit(130); });
process.on("SIGTERM", () => { restoreApiDir(); process.exit(143); });

try {
  if (mode === "static" && existsSync(apiDir)) {
    mkdirSync(dirname(stashDir), { recursive: true });
    renameSync(apiDir, stashDir);
    stashed = true;
  }
  const nextBin = resolve(root, "node_modules", "next", "dist", "bin", "next");
  const res = spawnSync(process.execPath, [nextBin, "build", "--webpack"], {
    cwd: root,
    stdio: "inherit",
    windowsHide: true,
    env: { ...process.env, BUILD_TARGET: mode },
  });
  if (res.status !== 0) {
    process.exitCode = res.status ?? 1;
  } else if (mode === "standalone") {
    const standaloneRoot = resolve(root, ".next", "standalone");
    const staticSrc = resolve(root, ".next", "static");
    const publicSrc = resolve(root, "public");
    if (existsSync(standaloneRoot)) {
      if (existsSync(staticSrc)) cpSync(staticSrc, resolve(standaloneRoot, ".next", "static"), { recursive: true });
      if (existsSync(publicSrc)) cpSync(publicSrc, resolve(standaloneRoot, "public"), { recursive: true });
    }
  }
} finally {
  if (stashed || existsSync(stashDir)) restoreApiDir();
}
`;
}

/** 生成锁定底座的防垃圾蜜罐与多图纸附件安全询盘接口（同时兼容 application/json 与 multipart/form-data）。 */
function buildForgeInquiriesRouteTs(): string {
  return `import { createHash, randomUUID } from "node:crypto";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { NextResponse, type NextRequest } from "next/server";
import dossier from "../../../data/dossier.json";

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const MAX_TOTAL_BYTES = 25 * 1024 * 1024;
const MAX_FILES = 5;

const ALLOWED_MIME_BY_EXT: Readonly<Record<string, string>> = {
  ".pdf": "application/pdf",
  ".step": "model/step",
  ".stp": "model/step",
  ".igs": "model/iges",
  ".dxf": "image/vnd.dxf",
  ".dwg": "image/vnd.dwg",
  ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ".csv": "text/csv",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".zip": "application/zip",
};

const ALLOWED_FILE_FIELDS = new Set([
  "attachment",
  "attachments",
  "file",
  "files",
  "drawing",
  "drawings",
]);

const FORBIDDEN_MIMES = new Set([
  "text/html",
  "application/xhtml+xml",
  "image/svg+xml",
  "application/javascript",
  "text/javascript",
  "application/ecmascript",
  "application/x-msdownload",
  "application/x-dosexec",
  "application/x-executable",
  "application/x-sh",
  "application/x-httpd-php",
  "text/xml",
  "application/xml",
]);

const DANGEROUS_MARKUP_RE =
  /(?:<!doctype\\s+html|<html\\b|<head\\b|<body\\b|<svg\\b|<script\\b|<iframe\\b|<object\\b|<embed\\b|javascript:|vbscript:|on(?:error|load|click|mouseover)\\s*=)/i;

interface ValidatedAttachment {
  safeName: string;
  extension: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  bytes: Buffer;
}

interface SavedAttachmentMeta {
  id: string;
  file_name: string;
  extension: string;
  mime_type: string;
  size_bytes: number;
  sha256: string;
  uploaded_at: string;
}

function isUploadedFile(value: FormDataEntryValue): value is File {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as File).arrayBuffer === "function" &&
    typeof (value as File).name === "string"
  );
}

function sanitizeFileName(rawName: string): { safeName: string; extension: string; mimeType: string } | null {
  if (!rawName || rawName.includes("\\0")) return null;
  const baseName = rawName.split(/[\\\\/]/).pop()?.trim() ?? "";
  const dotIdx = baseName.lastIndexOf(".");
  if (!baseName || dotIdx <= 0) return null;
  const extension = baseName.slice(dotIdx).toLowerCase();
  if (!Object.hasOwn(ALLOWED_MIME_BY_EXT, extension)) return null;
  const stem = baseName
    .slice(0, dotIdx)
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .replace(/\\.{2,}/g, "_")
    .replace(/^[_.-]+|[_.-]+$/g, "")
    .slice(0, 80) || "drawing";
  return { safeName: \`\${stem}\${extension}\`, extension, mimeType: ALLOWED_MIME_BY_EXT[extension] };
}

function hasExecutableMagic(bytes: Buffer): boolean {
  if (bytes.length >= 2 && bytes[0] === 0x4d && bytes[1] === 0x5a) return true;
  if (bytes.length >= 2 && bytes[0] === 0x23 && bytes[1] === 0x21) return true;
  if (bytes.length >= 4 && bytes[0] === 0x7f && bytes[1] === 0x45 && bytes[2] === 0x4c && bytes[3] === 0x46) return true;
  if (bytes.length >= 4) {
    const b0 = bytes[0];
    const b1 = bytes[1];
    const b2 = bytes[2];
    const b3 = bytes[3];
    if (
      (b0 === 0xfe && b1 === 0xed && b2 === 0xfa && (b3 === 0xce || b3 === 0xcf)) ||
      ((b0 === 0xce || b0 === 0xcf) && b1 === 0xfa && b2 === 0xed && b3 === 0xfe) ||
      (b0 === 0xca && b1 === 0xfe && b2 === 0xba && b3 === 0xbe)
    ) {
      return true;
    }
  }
  return false;
}

function isSafeAscii(bytes: Buffer): boolean {
  const start = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
  for (let i = start; i < bytes.length; i += 1) {
    const b = bytes[i];
    if (!(b === 0x09 || b === 0x0a || b === 0x0d || (b >= 0x20 && b <= 0x7e))) return false;
  }
  return true;
}

function validateAttachment(name: string, declaredMime: string, bytes: Buffer): { ok: true; item: ValidatedAttachment } | { ok: false; error: string } {
  const clean = sanitizeFileName(name);
  if (!clean) return { ok: false, error: "Unsupported attachment file type." };
  const mime = declaredMime.split(";")[0].trim().toLowerCase();
  if (mime && FORBIDDEN_MIMES.has(mime)) return { ok: false, error: "Forbidden attachment MIME type." };
  if (bytes.length === 0) return { ok: false, error: "Attachment file is empty." };
  if (bytes.length > MAX_FILE_BYTES) return { ok: false, error: "Attachment exceeds the 10 MB per-file limit." };
  if (hasExecutableMagic(bytes)) return { ok: false, error: "Executable payloads are not allowed." };

  const fullText = bytes.toString("utf8").replace(/^\\uFEFF/, "");
  switch (clean.extension) {
    case ".pdf":
      if (!(bytes.length >= 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d)) {
        return { ok: false, error: "Invalid PDF magic header." };
      }
      break;
    case ".png": {
      const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
      if (bytes.length < sig.length || !sig.every((v, idx) => bytes[idx] === v)) {
        return { ok: false, error: "Invalid PNG magic header." };
      }
      break;
    }
    case ".jpg":
    case ".jpeg":
      if (!(bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)) {
        return { ok: false, error: "Invalid JPEG magic header." };
      }
      break;
    case ".webp":
      if (!(bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50)) {
        return { ok: false, error: "Invalid WebP magic header." };
      }
      break;
    case ".zip":
      if (!(bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && ((bytes[2] === 0x03 && bytes[3] === 0x04) || (bytes[2] === 0x05 && bytes[3] === 0x06) || (bytes[2] === 0x07 && bytes[3] === 0x08)))) {
        return { ok: false, error: "Invalid ZIP magic header." };
      }
      break;
    case ".xlsx": {
      const hasZip = bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
      const isOffice = bytes.includes(Buffer.from("[Content_Types].xml", "ascii")) || bytes.includes(Buffer.from("xl/", "ascii"));
      if (!hasZip || !isOffice) {
        return { ok: false, error: "Invalid XLSX workbook signature." };
      }
      break;
    }
    case ".csv":
      if (bytes.includes(0x00) || DANGEROUS_MARKUP_RE.test(fullText) || /^\\s*<\\?xml\\b/i.test(fullText)) {
        return { ok: false, error: "Invalid CSV file content." };
      }
      break;
    case ".dwg":
      if (!(bytes.length >= 6 && bytes[0] === 0x41 && bytes[1] === 0x43 && bytes[2] === 0x31 && (bytes[3] === 0x30 || bytes[3] === 0x2e))) {
        return { ok: false, error: "Invalid DWG magic header." };
      }
      break;
    case ".step":
    case ".stp":
      if (!isSafeAscii(bytes) || DANGEROUS_MARKUP_RE.test(fullText) || /^\\s*</.test(fullText) || !/^\\s*ISO-10303-21;/i.test(fullText)) {
        return { ok: false, error: "Invalid STEP file content." };
      }
      break;
    case ".igs":
      if (!isSafeAscii(bytes) || DANGEROUS_MARKUP_RE.test(fullText) || /^\\s*</.test(fullText) || !(/^.{72}[SGDPT]/m.test(fullText) || /\\bS\\s*1\\s*$/m.test(fullText) || /1H[,;]/.test(fullText))) {
        return { ok: false, error: "Invalid IGES file content." };
      }
      break;
    case ".dxf": {
      const isBin = bytes.subarray(0, 22).equals(Buffer.from("AutoCAD Binary DXF\\r\\n\\x1a\\x00", "ascii"));
      if (!isBin && (!isSafeAscii(bytes) || DANGEROUS_MARKUP_RE.test(fullText) || /^\\s*</.test(fullText) || !/^\\s*(?:0|999)\\r?\\n/.test(fullText))) {
        return { ok: false, error: "Invalid DXF file content." };
      }
      break;
    }
    default:
      return { ok: false, error: "Unsupported attachment file type." };
  }

  return {
    ok: true,
    item: {
      safeName: clean.safeName,
      extension: clean.extension,
      mimeType: clean.mimeType,
      sizeBytes: bytes.length,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      bytes,
    },
  };
}

export async function POST(req: NextRequest) {
  const invalid = (error = "Invalid inquiry fields.") =>
    NextResponse.json({ ok: false, error }, { status: 400 });

  const contentType = (req.headers.get("content-type") ?? "").toLowerCase();
  const body: Record<string, string> = {};
  const rawFiles: File[] = [];

  if (contentType.includes("multipart/form-data")) {
    const formData = await req.formData().catch(() => null);
    if (!formData) return invalid("Invalid multipart inquiry payload.");
    for (const [key, value] of formData.entries()) {
      if (ALLOWED_FILE_FIELDS.has(key)) {
        if (typeof value === "string") {
          if (value.trim().length > 0) return invalid("Invalid attachment field.");
          continue;
        }
        if (!isUploadedFile(value)) return invalid("Invalid attachment field.");
        if (value.size === 0 && !value.name.trim()) continue;
        rawFiles.push(value);
        continue;
      }
      if (typeof value !== "string") return invalid("Unexpected file field.");
      body[key] = value;
    }
  } else {
    const input: unknown = await req.json().catch(() => null);
    if (
      !input ||
      typeof input !== "object" ||
      Array.isArray(input) ||
      Object.values(input).some((v) => typeof v !== "string")
    ) {
      return invalid();
    }
    for (const [key, value] of Object.entries(input as Record<string, string>)) {
      body[key] = value;
    }
  }

  if (body.company_website_fax?.trim()) return NextResponse.json({ ok: true, filtered: true });
  const fullName = body.fullName?.trim();
  const email = body.email?.trim();
  const requirements = body.requirements?.trim();
  const locale = body.locale || dossier.defaultLocale;
  if (
    !fullName ||
    fullName.length > 120 ||
    !email ||
    email.length > 254 ||
    !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email) ||
    !requirements ||
    requirements.length < 10 ||
    requirements.length > 2000 ||
    !dossier.locales.includes(locale)
  ) {
    return invalid();
  }

  if (rawFiles.length > MAX_FILES) {
    return invalid(\`At most \${MAX_FILES} attachments are allowed per inquiry.\`);
  }
  const validatedAttachments: ValidatedAttachment[] = [];
  let totalBytes = 0;
  for (const file of rawFiles) {
    if (file.size > MAX_FILE_BYTES) return invalid("Attachment exceeds the 10 MB per-file limit.");
    const bytes = Buffer.from(await file.arrayBuffer());
    totalBytes += bytes.length;
    if (totalBytes > MAX_TOTAL_BYTES) return invalid("Total attachment size exceeds the 25 MB limit.");
    const checked = validateAttachment(file.name, file.type || "", bytes);
    if (!checked.ok) return invalid(checked.error);
    validatedAttachments.push(checked.item);
  }

  const inquiryId = randomUUID();
  const savedAttachments: SavedAttachmentMeta[] = [];
  if (validatedAttachments.length > 0) {
    const tenantsRoot = resolve(process.cwd(), "tenants");
    const attachmentsDir = resolve(tenantsRoot, dossier.tenantId, "inquiry-attachments");
    if (!attachmentsDir.startsWith(tenantsRoot + sep)) return invalid("Invalid attachment directory.");
    mkdirSync(attachmentsDir, { recursive: true });
    const uploadedAt = new Date().toISOString();
    for (const item of validatedAttachments) {
      const attachmentId = randomUUID();
      const targetPath = resolve(attachmentsDir, \`\${attachmentId}\${item.extension}\`);
      const sidecarPath = resolve(attachmentsDir, \`\${attachmentId}.meta.json\`);
      if (!targetPath.startsWith(attachmentsDir + sep) || !sidecarPath.startsWith(attachmentsDir + sep)) {
        return invalid("Invalid attachment target path.");
      }
      const meta: SavedAttachmentMeta = {
        id: attachmentId,
        file_name: item.safeName,
        extension: item.extension,
        mime_type: item.mimeType,
        size_bytes: item.sizeBytes,
        sha256: item.sha256,
        uploaded_at: uploadedAt,
      };
      writeFileSync(targetPath, item.bytes);
      writeFileSync(
        sidecarPath,
        JSON.stringify({ ...meta, tenant_id: dossier.tenantId, inquiry_id: inquiryId }, null, 2) + "\\n",
        "utf8"
      );
      savedAttachments.push(meta);
    }
  }

  const outDir = resolve(process.cwd(), "data", "inquiries");
  mkdirSync(outDir, { recursive: true });
  const record = {
    id: inquiryId,
    receivedAt: new Date().toISOString(),
    tenantId: dossier.tenantId,
    locale,
    fullName,
    email,
    company: body.company || "",
    phone: body.phone || "",
    requestType: body.requestType || "",
    productName: body.productName || "",
    sku: body.sku || "",
    sourcePage: body.sourcePage || "",
    requirements,
    ...(savedAttachments.length > 0 ? { attachments: savedAttachments } : {}),
  };
  appendFileSync(join(outDir, \`\${dossier.tenantId}.jsonl\`), JSON.stringify(record) + "\\n", "utf8");

  const webhook = process.env.SITEFORGE_WEBHOOK_URL?.trim();
  if (webhook) {
    const forwardFields: Record<string, string> = {
      tenantId: dossier.tenantId,
      locale,
      fullName,
      email,
      requirements,
      ...(body.company?.trim() ? { company: body.company.trim() } : {}),
      ...(body.phone?.trim() ? { phone: body.phone.trim() } : {}),
      ...(body.requestType?.trim() ? { requestType: body.requestType.trim() } : {}),
      ...(body.productName?.trim() ? { productName: body.productName.trim() } : {}),
      ...(body.sku?.trim() ? { sku: body.sku.trim() } : {}),
      ...(body.sourcePage?.trim() ? { sourcePage: body.sourcePage.trim() } : {}),
    };
    if (validatedAttachments.length > 0) {
      const forwardForm = new FormData();
      for (const [k, v] of Object.entries(forwardFields)) forwardForm.append(k, v);
      for (const item of validatedAttachments) {
        forwardForm.append(
          "attachments",
          new File([new Uint8Array(item.bytes)], item.safeName, { type: item.mimeType })
        );
      }
      void fetch(webhook, { method: "POST", body: forwardForm }).catch(() => undefined);
    } else {
      void fetch(webhook, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(forwardFields),
      }).catch(() => undefined);
    }
  }
  return NextResponse.json({
    ok: true,
    id: inquiryId,
    ...(savedAttachments.length > 0 ? { attachments: savedAttachments } : {}),
  });
}
`;
}

/** 生成预览态专用的零依赖 Webpack Loader：仅在 SITEFORGE_FORGE_PREVIEW=1 时注入源码定位属性，生产构建不注册。 */
export function buildForgeSourceLoaderCjs(): string {
  return `const { basename, relative } = require("node:path");

const TAGGABLE_HTML_TAGS = new Set([
  "header",
  "footer",
  "main",
  "nav",
  "section",
  "article",
  "aside",
  "div",
  "figure",
  "figcaption",
  "form",
  "fieldset",
  "ul",
  "ol",
  "li",
  "dl",
  "dt",
  "dd",
  "table",
  "thead",
  "tbody",
  "tr",
  "th",
  "td",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "p",
  "blockquote",
  "a",
  "button",
  "img",
  "picture",
  "span",
  "label",
  "details",
  "summary",
]);

function escapeAttr(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function toFallbackComponentName(relPath) {
  const base = basename(relPath).replace(/\\.[^.]+$/, "");
  const parts = base.split(/[^A-Za-z0-9]+/).filter(Boolean);
  if (parts.length === 0) return "Component";
  return parts.map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join("");
}

function findEnclosingComponentName(ts, node, fallback) {
  let cur = node.parent;
  while (cur) {
    if (ts.isFunctionDeclaration(cur) && cur.name && /^[A-Z]/.test(cur.name.text)) {
      return cur.name.text;
    }
    if (
      ts.isVariableDeclaration(cur) &&
      ts.isIdentifier(cur.name) &&
      /^[A-Z]/.test(cur.name.text)
    ) {
      return cur.name.text;
    }
    if (ts.isClassDeclaration(cur) && cur.name && /^[A-Z]/.test(cur.name.text)) {
      return cur.name.text;
    }
    cur = cur.parent;
  }
  return fallback;
}

module.exports = function forgeSourceLoader(source) {
  if (typeof source !== "string" || !source) return source;
  const resourcePath = this.resourcePath || "";
  if (!resourcePath || resourcePath.includes("node_modules")) return source;

  const options = typeof this.getOptions === "function" ? this.getOptions() : {};
  const rootDir = (options && options.rootDir) || process.cwd();
  const relPath = relative(rootDir, resourcePath).replace(/\\\\/g, "/");
  if (!relPath.startsWith("src/") || relPath.startsWith("src/app/api/")) {
    return source;
  }

  let ts;
  try {
    ts = require("typescript");
  } catch {
    try {
      ts = require(require.resolve("typescript", { paths: [rootDir, process.cwd()] }));
    } catch {
      return source;
    }
  }

  const scriptKind = resourcePath.endsWith(".jsx") ? ts.ScriptKind.JSX : ts.ScriptKind.TSX;
  const sourceFile = ts.createSourceFile(resourcePath, source, ts.ScriptTarget.Latest, true, scriptKind);
  const fallbackComponent = toFallbackComponentName(relPath);
  const insertions = [];

  function visit(node) {
    if (
      (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
      ts.isIdentifier(node.tagName) &&
      TAGGABLE_HTML_TAGS.has(node.tagName.text)
    ) {
      const props = node.attributes && Array.isArray(node.attributes.properties)
        ? node.attributes.properties
        : [];
      let hasSource = false;
      let hasComponent = false;
      for (const prop of props) {
        if (ts.isJsxAttribute(prop) && ts.isIdentifier(prop.name)) {
          if (prop.name.text === "data-sf-source") hasSource = true;
          if (prop.name.text === "data-sf-component") hasComponent = true;
        }
      }
      if (!hasSource) {
        const pos = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
        const loc = relPath + ":" + (pos.line + 1) + ":" + (pos.character + 1);
        const componentName = findEnclosingComponentName(ts, node, fallbackComponent);
        let snippet = ' data-sf-source="' + escapeAttr(loc) + '"';
        if (!hasComponent && componentName) {
          snippet += ' data-sf-component="' + escapeAttr(componentName) + '"';
        }
        insertions.push({ offset: node.tagName.getEnd(), text: snippet });
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  if (insertions.length === 0) return source;

  insertions.sort((a, b) => b.offset - a.offset);
  let output = source;
  for (const ins of insertions) {
    output = output.slice(0, ins.offset) + ins.text + output.slice(ins.offset);
  }
  return output;
};
`;
}

/** 构造锁定底座的 next.config.ts：支持预览路径前缀与预览态按需源码打标，生产静态导出零污染。 */
export function buildForgeNextConfigTs(): string {
  return [
    'import { resolve } from "node:path";',
    'import type { NextConfig } from "next";',
    "",
    'const isStaticExport = process.env.BUILD_TARGET === "static";',
    'const isForgePreview = process.env.SITEFORGE_FORGE_PREVIEW === "1";',
    'const rawBasePath = (process.env.SITEFORGE_PREVIEW_BASE_PATH ?? "").trim().replace(/\\/+$/, "");',
    'const previewBasePath = rawBasePath.startsWith("/") && rawBasePath.length > 1 ? rawBasePath : "";',
    "",
    "const nextConfig: NextConfig = {",
    "  outputFileTracingRoot: process.cwd(),",
    "  devIndicators: false,",
    '  output: isStaticExport ? "export" : "standalone",',
    "  trailingSlash: isStaticExport,",
    "  images: { unoptimized: true },",
    "  ...(previewBasePath ? { basePath: previewBasePath, assetPrefix: previewBasePath } : {}),",
    "  ...(isForgePreview",
    "    ? {",
    "        webpack(config) {",
    "          const rules = config.module?.rules;",
    "          if (Array.isArray(rules)) {",
    "            rules.push({",
    "              test: /\\.(?:tsx|jsx)$/,",
    '              include: [resolve(process.cwd(), "src")],',
    '              enforce: "pre",',
    "              use: [",
    "                {",
    '                  loader: resolve(process.cwd(), "scripts", "forge-source-loader.cjs"),',
    "                  options: { rootDir: process.cwd() },",
    "                },",
    "              ],",
    "            });",
    "          }",
    "          return config;",
    "        },",
    "      }",
    "    : {}),",
    "};",
    "",
    "export default nextConfig;",
    "",
  ].join("\n");
}

/** 构造站点级基础 robots.txt 与 sitemap.xml（含多语种产品与分类路径）。 */
export function buildForgeSeoFiles(dossier: EnterpriseDossier, extraSlugs: string[] = []): {
  robotsTxt: string;
  sitemapXml: string;
} {
  const base = dossier.domain.replace(/\/$/, "");
  const robotsTxt = [
    "User-agent: *",
    "Allow: /",
    "",
    `Sitemap: ${base}/sitemap.xml`,
    "",
  ].join("\n");

  const suffixes = [
    "",
    "/about",
    "/contact",
    ...extraSlugs.map((s) => (s.startsWith("/") ? s : `/${s}`)),
    ...dossier.categories.map((c) => `/categories/${c.slug}`),
    ...dossier.products.map((p) => `/products/${p.slug}`),
  ];

  const urls: string[] = [];
  for (const suffix of suffixes) {
    for (const loc of dossier.locales) {
      const href = `${base}/${loc}${suffix}`;
      const alts = dossier.locales
        .map((l) => `    <xhtml:link rel="alternate" hreflang="${l}" href="${base}/${l}${suffix}" />`)
        .join("\n");
      urls.push(
        `  <url>\n    <loc>${href}</loc>\n${alts}\n    <xhtml:link rel="alternate" hreflang="x-default" href="${base}/${dossier.defaultLocale}${suffix}" />\n  </url>`
      );
    }
  }
  const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls.join("\n")}\n</urlset>\n`;
  return { robotsTxt, sitemapXml };
}

/** 判断当前路线 B 脚手架或提示词是否启用 Tailwind v4 模式。 */
export function isForgeTailwindV4Enabled(explicit?: boolean, siteDir?: string): boolean {
  if (typeof explicit === "boolean") return explicit;
  if (process.env.SITEFORGE_FORGE_TAILWIND_V4?.trim() === "1") return true;
  if (siteDir && existsSync(join(siteDir, FORGE_POSTCSS_CONFIG_FILE))) return true;
  return false;
}

/** 定位平台共享基础依赖池根目录（`<workspaceRoot>/.cache/forge-base-deps`）。 */
export function resolveForgeBaseDepsPoolDir(workspaceRoot: string): string {
  return resolve(workspaceRoot, ".cache", "forge-base-deps");
}

/** 生成共享基础依赖池的锁定 `package.json`（固定 next / react / tailwindcss@4 / @tailwindcss/postcss@4 / lucide-react）。 */
export function buildForgeBaseDepsPackageJson(): string {
  return (
    JSON.stringify(
      {
        name: "siteforge-forge-base-deps-pool",
        version: "1.0.0",
        private: true,
        type: "module",
        description: "Shared locked base dependency pool for SiteForge Route B workspaces",
        dependencies: FORGE_PINNED_BASE_DEPS.dependencies,
        devDependencies: FORGE_PINNED_BASE_DEPS.devDependencies,
      },
      null,
      2
    ) + "\n"
  );
}

/** 计算共享基础依赖池清单的稳定 SHA-256 指纹，用于识别版本漂移。 */
export function computeForgeBaseDepsFingerprint(): string {
  return sha256Normalized(buildForgeBaseDepsPackageJson());
}

/** 检查依赖池目录是否已预热指定核心包。 */
function inspectDepsPoolReadiness(nodeModulesDir: string): {
  ready: boolean;
  hasTailwindV4: boolean;
} {
  const ready =
    existsSync(join(nodeModulesDir, "next")) &&
    existsSync(join(nodeModulesDir, "react")) &&
    existsSync(join(nodeModulesDir, "react-dom"));
  const hasTailwindV4 =
    ready &&
    existsSync(join(nodeModulesDir, "tailwindcss")) &&
    existsSync(join(nodeModulesDir, "@tailwindcss", "postcss")) &&
    existsSync(join(nodeModulesDir, "lucide-react"));
  return { ready, hasTailwindV4 };
}

/** 初始化或刷新 `.cache/forge-base-deps/` 清单文件，并报告池内依赖是否已完成预热。 */
export function prepareForgeBaseDepsPool(workspaceRoot: string): ForgeBaseDepsPoolStatus {
  const poolDir = resolveForgeBaseDepsPoolDir(workspaceRoot);
  const nodeModulesDir = join(poolDir, "node_modules");
  mkdirSync(poolDir, { recursive: true });

  const pkgContent = buildForgeBaseDepsPackageJson();
  const fingerprint = sha256Normalized(pkgContent);
  const pkgPath = join(poolDir, "package.json");
  if (!existsSync(pkgPath) || sha256Normalized(readFileSync(pkgPath, "utf8")) !== fingerprint) {
    writeUtf8(pkgPath, pkgContent);
  }
  const npmrcPath = join(poolDir, ".npmrc");
  if (!existsSync(npmrcPath)) {
    writeUtf8(npmrcPath, "node-linker=hoisted\nignore-scripts=true\n");
  }
  const fpPath = join(poolDir, ".pool-fingerprint");
  if (!existsSync(fpPath) || readFileSync(fpPath, "utf8").trim() !== fingerprint) {
    writeUtf8(fpPath, `${fingerprint}\n`);
  }

  const status = inspectDepsPoolReadiness(nodeModulesDir);
  return {
    poolDir,
    nodeModulesDir,
    fingerprint,
    ready: status.ready,
    hasTailwindV4: status.hasTailwindV4,
  };
}

/**
 * 将 `.cache/forge-base-deps/node_modules` 零复制挂载到路线 B 独立站工作区：
 * Windows 使用目录 Junction（无需管理员权限），Linux/macOS 使用目录软链接；
 * 若共享池尚未预热则优雅降级，交由上层按需执行 `--ignore-scripts` 本地安装。
 */
export function mountForgeSharedNodeModules(params: {
  workspaceRoot: string;
  siteDir: string;
  requireTailwindV4?: boolean;
  platform?: NodeJS.Platform;
}): MountForgeDepsResult {
  const { workspaceRoot, siteDir, requireTailwindV4 = false, platform = process.platform } = params;
  const pool = prepareForgeBaseDepsPool(workspaceRoot);
  const targetNodeModules = join(resolve(siteDir), "node_modules");

  const targetStatus = inspectDepsPoolReadiness(targetNodeModules);
  if (targetStatus.ready && (!requireTailwindV4 || targetStatus.hasTailwindV4)) {
    return {
      mounted: true,
      method: "already-present",
      poolDir: pool.poolDir,
      poolNodeModules: pool.nodeModulesDir,
      targetNodeModules,
    };
  }

  const poolEligible = requireTailwindV4 ? pool.hasTailwindV4 : pool.ready;
  if (!poolEligible) {
    return {
      mounted: false,
      method: "fallback-unwarmed",
      poolDir: pool.poolDir,
      poolNodeModules: pool.nodeModulesDir,
      targetNodeModules,
      reason: requireTailwindV4
        ? "共享依赖池尚未预热 Tailwind v4 与 lucide-react，已降级为站点本地安装"
        : "共享依赖池尚未预热基础依赖，已降级为站点本地安装",
    };
  }

  mkdirSync(dirname(targetNodeModules), { recursive: true });
  try {
    const existingStat = lstatSync(targetNodeModules);
    if (existingStat.isSymbolicLink()) {
      rmSync(targetNodeModules, { force: true });
    } else if (existingStat.isDirectory()) {
      return {
        mounted: false,
        method: "fallback-unwarmed",
        poolDir: pool.poolDir,
        poolNodeModules: pool.nodeModulesDir,
        targetNodeModules,
        reason: "工作区已存在非链接 node_modules 目录，保留原目录并交由本地安装补齐",
      };
    }
  } catch {
    // 目标 node_modules 尚不存在，继续挂载。
  }

  try {
    const linkType = platform === "win32" ? "junction" : "dir";
    symlinkSync(pool.nodeModulesDir, targetNodeModules, linkType);
    return {
      mounted: true,
      method: platform === "win32" ? "junction" : "symlink",
      poolDir: pool.poolDir,
      poolNodeModules: pool.nodeModulesDir,
      targetNodeModules,
    };
  } catch (error) {
    return {
      mounted: false,
      method: "fallback-unwarmed",
      poolDir: pool.poolDir,
      poolNodeModules: pool.nodeModulesDir,
      targetNodeModules,
      reason: `共享依赖池链接挂载失败，已优雅降级：${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

/** 构造 Tailwind v4 专用的锁定 PostCSS 配置文件。 */
export function buildForgePostcssConfigMjs(): string {
  return [
    "const config = {",
    "  plugins: {",
    '    "@tailwindcss/postcss": {},',
    "  },",
    "};",
    "",
    "export default config;",
    "",
  ].join("\n");
}

const DEFAULT_TAILWIND_THEME_TOKENS: ForgeTailwindThemeTokens = {
  primaryHex: "#1E293B",
  topBarHex: "#151E2C",
  footerHex: "#111827",
  accentHex: "#C2410C",
  supportHex: "#334155",
  surfaceHex: "#FFFFFF",
  canvasHex: "#F4F5F7",
  altCanvasHex: "#ECEFF3",
  mediaStageHex: "#F8F9FA",
  borderHex: "#D6DCE3",
  inkHex: "#111827",
  mutedInkHex: "#4B5563",
  cardRadius: "4px",
  resourceRadius: "8px",
  buttonRadius: "4px",
  headingFontStack: 'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  bodyFontStack: 'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  monoFontStack: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace',
};

/** 清洗 CSS 令牌值，防止注入分号或换行破坏 `@theme` 语法。 */
function safeCssTokenValue(value: string | undefined, fallback: string): string {
  const trimmed = (value ?? "").trim();
  if (!trimmed || /[;{}\r\n<>]/.test(trimmed)) return fallback;
  return trimmed;
}

/** 生成 Tailwind v4 `@import "tailwindcss";` + `@theme { ... }` 语义化样式起点（零外部字体 CDN）。 */
export function buildForgeTailwindGlobalsCss(
  tokens?: Partial<ForgeTailwindThemeTokens>
): string {
  const merged: ForgeTailwindThemeTokens = {
    primaryHex: safeCssTokenValue(tokens?.primaryHex, DEFAULT_TAILWIND_THEME_TOKENS.primaryHex),
    topBarHex: safeCssTokenValue(tokens?.topBarHex, DEFAULT_TAILWIND_THEME_TOKENS.topBarHex),
    footerHex: safeCssTokenValue(tokens?.footerHex, DEFAULT_TAILWIND_THEME_TOKENS.footerHex),
    accentHex: safeCssTokenValue(tokens?.accentHex, DEFAULT_TAILWIND_THEME_TOKENS.accentHex),
    supportHex: safeCssTokenValue(tokens?.supportHex, DEFAULT_TAILWIND_THEME_TOKENS.supportHex),
    surfaceHex: safeCssTokenValue(tokens?.surfaceHex, DEFAULT_TAILWIND_THEME_TOKENS.surfaceHex),
    canvasHex: safeCssTokenValue(tokens?.canvasHex, DEFAULT_TAILWIND_THEME_TOKENS.canvasHex),
    altCanvasHex: safeCssTokenValue(tokens?.altCanvasHex, DEFAULT_TAILWIND_THEME_TOKENS.altCanvasHex),
    mediaStageHex: safeCssTokenValue(tokens?.mediaStageHex, DEFAULT_TAILWIND_THEME_TOKENS.mediaStageHex),
    borderHex: safeCssTokenValue(tokens?.borderHex, DEFAULT_TAILWIND_THEME_TOKENS.borderHex),
    inkHex: safeCssTokenValue(tokens?.inkHex, DEFAULT_TAILWIND_THEME_TOKENS.inkHex),
    mutedInkHex: safeCssTokenValue(tokens?.mutedInkHex, DEFAULT_TAILWIND_THEME_TOKENS.mutedInkHex),
    cardRadius: safeCssTokenValue(tokens?.cardRadius, DEFAULT_TAILWIND_THEME_TOKENS.cardRadius),
    resourceRadius: safeCssTokenValue(tokens?.resourceRadius, DEFAULT_TAILWIND_THEME_TOKENS.resourceRadius),
    buttonRadius: safeCssTokenValue(tokens?.buttonRadius, DEFAULT_TAILWIND_THEME_TOKENS.buttonRadius),
    headingFontStack: safeCssTokenValue(tokens?.headingFontStack, DEFAULT_TAILWIND_THEME_TOKENS.headingFontStack),
    bodyFontStack: safeCssTokenValue(tokens?.bodyFontStack, DEFAULT_TAILWIND_THEME_TOKENS.bodyFontStack),
    monoFontStack: safeCssTokenValue(tokens?.monoFontStack, DEFAULT_TAILWIND_THEME_TOKENS.monoFontStack),
  };

  return [
    '@import "tailwindcss";',
    "",
    "@theme {",
    `  --color-brand-primary: ${merged.primaryHex};`,
    `  --color-brand-topbar: ${merged.topBarHex};`,
    `  --color-brand-footer: ${merged.footerHex};`,
    `  --color-brand-accent: ${merged.accentHex};`,
    `  --color-brand-support: ${merged.supportHex};`,
    `  --color-brand-surface: ${merged.surfaceHex};`,
    `  --color-brand-canvas: ${merged.canvasHex};`,
    `  --color-brand-alt-canvas: ${merged.altCanvasHex};`,
    `  --color-brand-media-stage: ${merged.mediaStageHex};`,
    `  --color-brand-border: ${merged.borderHex};`,
    `  --color-brand-ink: ${merged.inkHex};`,
    `  --color-brand-muted: ${merged.mutedInkHex};`,
    `  --radius-card: ${merged.cardRadius};`,
    `  --radius-resource: ${merged.resourceRadius};`,
    `  --radius-button: ${merged.buttonRadius};`,
    `  --font-heading: ${merged.headingFontStack};`,
    `  --font-body: ${merged.bodyFontStack};`,
    `  --font-mono: ${merged.monoFontStack};`,
    "}",
    "",
    "@layer base {",
    "  html {",
    "    scroll-behavior: smooth;",
    "    background-color: var(--color-brand-canvas);",
    "    color: var(--color-brand-ink);",
    "    font-family: var(--font-body);",
    "  }",
    "",
    "  h1, h2, h3, h4 {",
    "    font-family: var(--font-heading);",
    "  }",
    "",
    "  @media (prefers-reduced-motion: reduce) {",
    "    html {",
    "      scroll-behavior: auto;",
    "    }",
    "  }",
    "}",
    "",
  ].join("\n");
}

const ALLOWED_DOWNLOAD_RESOURCE_EXTS = new Set([
  ".pdf",
  ".dwg",
  ".step",
  ".stp",
  ".dxf",
  ".xlsx",
  ".zip",
]);
const DERIVED_MEDIA_FILE_EXTS = new Set([".webp", ".avif", ".jpg", ".jpeg", ".png"]);

/** 从站内资源下载链接中提取安全文件名（拦截目录穿越、隐藏文件与非法扩展名）。 */
function extractSafeLocalResourceFileName(href: string): string | null {
  const cleanHref = href.trim().split(/[?#]/)[0] ?? "";
  if (!cleanHref.startsWith("/media/")) return null;
  let decoded: string;
  try {
    decoded = decodeURIComponent(cleanHref.slice("/media/".length));
  } catch {
    return null;
  }
  if (
    !decoded ||
    decoded.startsWith(".") ||
    decoded.includes("..") ||
    /[/\\:\0]/.test(decoded) ||
    basename(decoded) !== decoded
  ) {
    return null;
  }
  if (!ALLOWED_DOWNLOAD_RESOURCE_EXTS.has(extname(decoded).toLowerCase())) {
    return null;
  }
  return decoded;
}

/** 将 `dossier.resources` 引用的本地 `/media/*` 技术资料从媒体目录或同级 `raw/materials` 同步至 `public/media/`。 */
function syncDossierResourcesToPublicMedia(params: {
  dossier: EnterpriseDossier;
  siteDir: string;
  rawMediaDir?: string;
  publicMediaDir: string;
}): void {
  const { dossier, siteDir, rawMediaDir, publicMediaDir } = params;
  if (!dossier.resources?.length) return;

  const absPublicMedia = resolve(publicMediaDir);
  const absSiteDir = resolve(siteDir);
  const candidateSourceDirs = Array.from(
    new Set(
      [
        rawMediaDir ? resolve(rawMediaDir) : null,
        rawMediaDir ? resolve(dirname(resolve(rawMediaDir)), "materials") : null,
        resolve(dirname(absSiteDir), "dossier", "raw", "materials"),
        resolve(dirname(absSiteDir), "raw", "materials"),
      ].filter((dir): dir is string => Boolean(dir && existsSync(dir)))
    )
  );
  if (candidateSourceDirs.length === 0) return;

  for (const resource of dossier.resources) {
    const fileName = extractSafeLocalResourceFileName(resource.href);
    if (!fileName) continue;
    const dest = resolve(absPublicMedia, fileName);
    if (!dest.startsWith(absPublicMedia + sep) || existsSync(dest)) continue;

    for (const srcDir of candidateSourceDirs) {
      const candidateSrc = resolve(srcDir, fileName);
      if (!candidateSrc.startsWith(srcDir + sep) || !existsSync(candidateSrc)) continue;
      try {
        if (!lstatSync(candidateSrc).isFile()) continue;
        copyFileSync(candidateSrc, dest);
        break;
      } catch {
        // 读取或复制失败时尝试下一个候选源目录
      }
    }
  }
}

/** 初始化路线 B 独立站不可变底座，返回锁定文件清单并写出 forge-locks.json。 */
export function materializeForgeScaffold(params: {
  siteDir: string;
  dossier: EnterpriseDossier;
  rawMediaDir?: string;
  localFontsDir?: string;
  extraPageSlugs?: string[];
  tailwindV4?: boolean;
  themeTokens?: Partial<ForgeTailwindThemeTokens>;
  workspaceRoot?: string;
  sharedDepsRoot?: string;
}): ForgeScaffoldResult {
  const {
    siteDir,
    dossier,
    rawMediaDir,
    localFontsDir,
    extraPageSlugs = [],
    tailwindV4,
    themeTokens,
    workspaceRoot,
    sharedDepsRoot,
  } = params;
  mkdirSync(siteDir, { recursive: true });

  const useTailwindV4 = isForgeTailwindV4Enabled(tailwindV4);
  const depSpec = useTailwindV4 ? FORGE_PINNED_BASE_DEPS : FORGE_MINIMAL_BASE_DEPS;
  const { robotsTxt, sitemapXml } = buildForgeSeoFiles(dossier, extraPageSlugs);

  const lockedEntries: Array<[string, string]> = [
    [
      "package.json",
      JSON.stringify(
        {
          name: `${dossier.tenantId}-forge-site`,
          version: "1.0.0",
          private: true,
          type: "module",
          description: `${dossier.legalName} — AI-Forged Standalone Enterprise Website`,
          scripts: {
            dev: "next dev --webpack -p 3020",
            build: "node scripts/build-target.mjs standalone",
            "build:standalone": "node scripts/build-target.mjs standalone",
            "build:static": "node scripts/build-target.mjs static",
            start: "node .next/standalone/server.js",
            typecheck: "tsc --noEmit",
          },
          dependencies: depSpec.dependencies,
          devDependencies: depSpec.devDependencies,
        },
        null,
        2
      ) + "\n",
    ],
    [
      "tsconfig.json",
      JSON.stringify(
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
          include: ["next-env.d.ts", "src/**/*.ts", "src/**/*.tsx", ".next/types/**/*.ts", ".next/dev/types/**/*.ts"],
          exclude: ["node_modules", ".build-stash", "out"],
        },
        null,
        2
      ) + "\n",
    ],
    ["next.config.ts", buildForgeNextConfigTs()],
    ...(useTailwindV4
      ? ([[FORGE_POSTCSS_CONFIG_FILE, buildForgePostcssConfigMjs()]] as Array<[string, string]>)
      : []),
    ["scripts/build-target.mjs", buildForgeBuildTargetMjs()],
    ["scripts/forge-source-loader.cjs", buildForgeSourceLoaderCjs()],
    [".npmrc", "node-linker=hoisted\n"],
    [
      "src/app/api/healthz/route.ts",
      [
        'import { NextResponse } from "next/server";',
        'import dossier from "../../../data/dossier.json";',
        "",
        "export async function GET() {",
        '  return NextResponse.json({ status: "ok", tenantId: dossier.tenantId, timestamp: new Date().toISOString() });',
        "}",
        "",
      ].join("\n"),
    ],
    ["src/app/api/inquiries/route.ts", buildForgeInquiriesRouteTs()],
    ["src/data/dossier.json", JSON.stringify(dossier, null, 2) + "\n"],
    ["src/lib/dossier.ts", buildDossierHelperTs()],
    ["public/robots.txt", robotsTxt],
    ["public/sitemap.xml", sitemapXml],
  ];

  const lockedHashes: Record<string, string> = {};
  for (const [rel, content] of lockedEntries) {
    writeUtf8(join(siteDir, rel), content);
    lockedHashes[rel] = sha256Normalized(content);
  }

  // Tailwind v4 启用时，若尚未编写 globals.css，预置 @import "tailwindcss" + @theme 语义令牌起点（可编辑，不锁定）
  if (useTailwindV4) {
    const globalsCssPath = join(siteDir, "src/app/globals.css");
    if (!existsSync(globalsCssPath)) {
      writeUtf8(globalsCssPath, buildForgeTailwindGlobalsCss(themeTokens));
    }
  }

  // 初始可编辑入口文件（根路径自动跳转默认语种）
  const rootPage = join(siteDir, "src/app/page.tsx");
  if (!existsSync(rootPage)) {
    writeUtf8(
      rootPage,
      [
        'import React from "react";',
        'import { dossier, getBrand, getDefaultLocale, getLocales } from "../lib/dossier";',
        "",
        "export default function RootEntryPage() {",
        "  const def = getDefaultLocale();",
        '  const base = process.env.SITEFORGE_PREVIEW_BASE_PATH || "";',
        "  const brand = getBrand(def);",
        "  return (",
        '    <main style={{ maxWidth: 960, margin: "0 auto", padding: "4rem 1.5rem", fontFamily: "system-ui, sans-serif" }}>',
        '      <meta httpEquiv="refresh" content={`0; url=${base}/${def}/`} />',
        "      <h1>{brand}</h1>",
        '      <nav aria-label="Languages" style={{ display: "flex", gap: "0.75rem", marginTop: "1rem" }}>',
        "        {getLocales().map((loc) => (",
        '          <a key={loc} href={`${base}/${loc}/`} hrefLang={loc}>{loc.toUpperCase()}</a>',
        "        ))}",
        "      </nav>",
        "      <p style={{ marginTop: \"1rem\", color: \"#64748b\" }}>{dossier.legalName}</p>",
        "    </main>",
        "  );",
        "}",
        "",
      ].join("\n")
    );
  }

  let mediaFilesCount = 0;
  const publicMediaDir = join(siteDir, "public", "media");
  mkdirSync(publicMediaDir, { recursive: true });
  if (rawMediaDir && existsSync(rawMediaDir)) {
    cpSync(rawMediaDir, publicMediaDir, { recursive: true, force: true });
  }
  syncDossierResourcesToPublicMedia({
    dossier,
    siteDir,
    rawMediaDir,
    publicMediaDir,
  });
  mediaFilesCount = readdirSync(publicMediaDir).length;

  // 若配置了本地离线字体目录，同步拷贝至 public/fonts/ 供零外网请求自托管加载
  if (localFontsDir && existsSync(localFontsDir)) {
    const publicFontsDir = join(siteDir, "public", "fonts");
    mkdirSync(publicFontsDir, { recursive: true });
    cpSync(localFontsDir, publicFontsDir, { recursive: true, force: true });
  }

  const verifiedMediaSet = new Set<string>();
  const excludedDerivedSet = new Set<string>();
  const registerVerified = (asset?: MediaAsset) => {
    if (!asset) return;
    if (isVerifiedRealPhoto(asset) && asset.path.startsWith("/media/")) {
      verifiedMediaSet.add(asset.path);
      if (asset.derivedWebpPath?.startsWith("/media/derived/")) {
        const diskPath = join(publicMediaDir, asset.derivedWebpPath.slice("/media/".length));
        if (existsSync(diskPath)) verifiedMediaSet.add(asset.derivedWebpPath);
      }
      if (asset.derivedAvifPath?.startsWith("/media/derived/")) {
        const diskPath = join(publicMediaDir, asset.derivedAvifPath.slice("/media/".length));
        if (existsSync(diskPath)) verifiedMediaSet.add(asset.derivedAvifPath);
      }
    } else {
      if (asset.derivedWebpPath?.startsWith("/media/derived/")) {
        excludedDerivedSet.add(asset.derivedWebpPath);
      }
      if (asset.derivedAvifPath?.startsWith("/media/derived/")) {
        excludedDerivedSet.add(asset.derivedAvifPath);
      }
    }
  };
  registerVerified(dossier.heroMedia);
  for (const m of dossier.factoryMedia ?? []) registerVerified(m);
  for (const p of dossier.products) {
    for (const m of p.mediaAssets) registerVerified(m);
  }
  for (const cs of dossier.caseStudies ?? []) registerVerified(cs.image);
  for (const st of dossier.stories ?? []) registerVerified(st.image);

  // 将已落盘的 /media/derived/* 现代格式派生图加入已核验白名单，供安全门禁放行 <picture><source srcSet="/media/derived/...">
  const derivedDiskDir = join(publicMediaDir, "derived");
  if (existsSync(derivedDiskDir)) {
    for (const entry of readdirSync(derivedDiskDir, { withFileTypes: true })) {
      if (!entry.isFile() || entry.name.startsWith(".")) continue;
      if (!DERIVED_MEDIA_FILE_EXTS.has(extname(entry.name).toLowerCase())) continue;
      const derivedWebPath = `/media/derived/${entry.name}`;
      if (!excludedDerivedSet.has(derivedWebPath)) {
        verifiedMediaSet.add(derivedWebPath);
      }
    }
  }

  const manifest: ForgeLocksManifest = {
    schemaVersion: 1,
    tenantId: dossier.tenantId,
    lockedFiles: lockedHashes,
    verifiedMediaWhitelist: [...verifiedMediaSet].sort(),
  };
  writeUtf8(join(siteDir, FORGE_LOCKS_FILE), JSON.stringify(manifest, null, 2) + "\n");

  const depsPoolRoot = sharedDepsRoot?.trim() || workspaceRoot;
  const dependencyPoolMount = depsPoolRoot
    ? mountForgeSharedNodeModules({
        workspaceRoot: depsPoolRoot,
        siteDir,
        requireTailwindV4: useTailwindV4,
      })
    : undefined;

  return {
    siteDir,
    lockedFiles: Object.keys(lockedHashes),
    mediaFilesCount,
    tailwindV4Enabled: useTailwindV4,
    ...(dependencyPoolMount ? { dependencyPoolMount } : {}),
  };
}

const CORE_REQUIRED_LOCK_FILES = [
  "package.json",
  "src/data/dossier.json",
  "src/lib/dossier.ts",
  "src/app/api/inquiries/route.ts",
] as const;

/** 校验生成的代码变更或 diff 是否企图篡改 `forge-locks.json` 或不可变底座文件。 */
export function validateForgeDiffAgainstLocks(
  changedRelPaths: readonly string[],
  diffText?: string
): { ok: boolean; blockers: string[] } {
  const blockers: string[] = [];
  for (const rawPath of changedRelPaths) {
    const normalized = rawPath.trim().replace(/\\/g, "/").replace(/^\.\//, "");
    if (normalized === FORGE_LOCKS_FILE || normalized.endsWith(`/${FORGE_LOCKS_FILE}`)) {
      blockers.push(`禁止生成代码修改锁定清单 ${FORGE_LOCKS_FILE}`);
    } else if (
      normalized === "package.json" ||
      normalized === "tsconfig.json" ||
      normalized === "next.config.ts" ||
      normalized === FORGE_POSTCSS_CONFIG_FILE ||
      normalized === "src/data/dossier.json" ||
      normalized === "src/lib/dossier.ts" ||
      normalized.startsWith("src/app/api/") ||
      normalized.startsWith("scripts/")
    ) {
      blockers.push(`禁止生成代码修改不可变底座文件：${normalized}`);
    }
  }
  if (diffText) {
    if (
      /(?:^|\n)(?:diff --git[^\n]*forge-locks\.json|\+\+\+\s+(?:b\/)?forge-locks\.json|---\s+(?:a\/)?forge-locks\.json)/i.test(
        diffText
      )
    ) {
      blockers.push(`代码 diff 企图篡改 ${FORGE_LOCKS_FILE}，已拒绝`);
    }
  }
  return {
    ok: blockers.length === 0,
    blockers: [...new Set(blockers)],
  };
}

/** 校验底座锁定文件是否被 Coding Agent 擅自篡改或删除（含 `forge-locks.json` 结构与必选底座完整性校验）。 */
export function verifyForgeLocks(siteDir: string): ForgeLockCheckResult {
  const lockPath = join(siteDir, FORGE_LOCKS_FILE);
  if (!existsSync(lockPath)) {
    return { ok: false, tampered: [], missing: [FORGE_LOCKS_FILE] };
  }
  let manifest: Partial<ForgeLocksManifest>;
  try {
    manifest = JSON.parse(readFileSync(lockPath, "utf8")) as Partial<ForgeLocksManifest>;
  } catch {
    return { ok: false, tampered: [FORGE_LOCKS_FILE], missing: [] };
  }
  if (
    manifest.schemaVersion !== 1 ||
    !manifest.lockedFiles ||
    typeof manifest.lockedFiles !== "object" ||
    Array.isArray(manifest.lockedFiles)
  ) {
    return { ok: false, tampered: [FORGE_LOCKS_FILE], missing: [] };
  }
  const tampered: string[] = [];
  const missing: string[] = [];
  for (const requiredFile of CORE_REQUIRED_LOCK_FILES) {
    if (typeof manifest.lockedFiles[requiredFile] !== "string" || !manifest.lockedFiles[requiredFile]) {
      tampered.push(FORGE_LOCKS_FILE);
      break;
    }
  }
  for (const [rel, expectedHash] of Object.entries(manifest.lockedFiles)) {
    const abs = join(siteDir, rel);
    if (!existsSync(abs)) {
      missing.push(rel);
      continue;
    }
    const actual = sha256Normalized(readFileSync(abs, "utf8"));
    if (actual !== expectedHash) {
      tampered.push(rel);
    }
  }
  return { ok: tampered.length === 0 && missing.length === 0, tampered, missing };
}

function collectFiles(dir: string, extRe: RegExp): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".next") continue;
    const abs = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectFiles(abs, extRe));
    else if (extRe.test(entry.name)) out.push(abs);
  }
  return out;
}

/** 从源码或 HTML 文本中提取所有引用的外部 `http(s)://` 图片 URL（涵盖 img src、source srcset、CSS url 与显式图片扩展名外链）。 */
function extractExternalImageUrls(content: string): string[] {
  const urls = new Set<string>();
  const patterns = [
    /<img\b[^>]*\bsrc\s*=\s*["'](https?:\/\/[^"'\s>]+)["']/gi,
    /<source\b[^>]*\bsrcSet\s*=\s*["']([^"']+)["']/gi,
    /url\(\s*["']?(https?:\/\/[^"'\s)]+)["']?\s*\)/gi,
    /["'`](https?:\/\/[^\s"'`<>]+\.(?:png|jpe?g|webp|gif|avif|svg|bmp)(?:\?[^\s"'`<>]*)?)["'`]/gi,
  ];
  for (let i = 0; i < patterns.length; i += 1) {
    const re = patterns[i];
    for (const match of content.matchAll(re)) {
      const raw = (match[1] ?? "").trim();
      if (!raw) continue;
      if (i === 1) {
        for (const candidate of raw.split(",")) {
          const part = candidate.trim().split(/\s+/)[0] ?? "";
          if (/^https?:\/\//i.test(part)) urls.add(part);
        }
      } else {
        urls.add(raw);
      }
    }
  }
  return [...urls];
}

/** 读取锁定清单中显式批准的生成/合成装饰图声明表（必须含 provenance 与 sha256 锁定）。 */
function readApprovedGeneratedMedia(
  siteDir: string
): Record<string, ForgeApprovedGeneratedMediaEntry> {
  const lockPath = join(siteDir, FORGE_LOCKS_FILE);
  if (!existsSync(lockPath)) return {};
  try {
    const parsed = JSON.parse(readFileSync(lockPath, "utf8")) as Partial<ForgeLocksManifest>;
    return parsed.approvedGeneratedMedia && typeof parsed.approvedGeneratedMedia === "object"
      ? parsed.approvedGeneratedMedia
      : {};
  } catch {
    return {};
  }
}

/** 读取锁定清单中的已核验媒体白名单路径列表。 */
function readVerifiedMediaWhitelist(siteDir: string): string[] {
  const lockPath = join(siteDir, FORGE_LOCKS_FILE);
  if (!existsSync(lockPath)) return [];
  try {
    const parsed = JSON.parse(readFileSync(lockPath, "utf8")) as Partial<ForgeLocksManifest>;
    return Array.isArray(parsed.verifiedMediaWhitelist)
      ? parsed.verifiedMediaWhitelist.filter((item): item is string => typeof item === "string")
      : [];
  } catch {
    return [];
  }
}

/** 执行源码安全扫描与静态导出 HTML 的反幻觉/SEO/实拍白名单基础门禁。 */
export function scanForgeSecurityAndFacts(
  siteDir: string,
  outDir: string,
  dossier: EnterpriseDossier
): ForgeSecurityGateResult {
  const blockers: string[] = [];
  const warnings: string[] = [];

  const locks = verifyForgeLocks(siteDir);
  if (!locks.ok) {
    if (locks.tampered.length) blockers.push(`底座锁定文件被篡改：${locks.tampered.join(", ")}`);
    if (locks.missing.length) blockers.push(`底座锁定文件缺失：${locks.missing.join(", ")}`);
  }

  const baseDomain = dossier.domain.replace(/\/$/, "");
  const verifiedExternalImageUrls = new Set<string>();
  const mediaIndex = new Map<string, MediaAsset>();
  const registerAsset = (asset?: MediaAsset) => {
    if (!asset?.path) return;
    mediaIndex.set(asset.path, asset);
    if (asset.path.startsWith("/")) {
      mediaIndex.set(`${baseDomain}${asset.path}`, asset);
      if (isVerifiedRealPhoto(asset)) {
        verifiedExternalImageUrls.add(`${baseDomain}${asset.path}`);
      }
    } else if (/^https?:\/\//i.test(asset.path) && isVerifiedRealPhoto(asset)) {
      verifiedExternalImageUrls.add(asset.path);
    }
    for (const derivedPath of [asset.derivedWebpPath, asset.derivedAvifPath]) {
      if (!derivedPath?.startsWith("/media/derived/")) continue;
      mediaIndex.set(derivedPath, asset);
      mediaIndex.set(`${baseDomain}${derivedPath}`, asset);
      if (isVerifiedRealPhoto(asset)) {
        verifiedExternalImageUrls.add(`${baseDomain}${derivedPath}`);
      }
    }
  };
  registerAsset(dossier.heroMedia);
  for (const m of dossier.factoryMedia ?? []) registerAsset(m);
  for (const p of dossier.products) {
    for (const m of p.mediaAssets) registerAsset(m);
  }
  for (const cs of dossier.caseStudies ?? []) registerAsset(cs.image);
  for (const st of dossier.stories ?? []) registerAsset(st.image);

  for (const whitelistedPath of readVerifiedMediaWhitelist(siteDir)) {
    if (whitelistedPath.startsWith("/media/")) {
      verifiedExternalImageUrls.add(`${baseDomain}${whitelistedPath}`);
    }
  }

  const isAllowedExternalImageUrl = (rawUrl: string): boolean => {
    const trimmed = rawUrl.trim();
    if (verifiedExternalImageUrls.has(trimmed)) return true;
    if (trimmed.startsWith(`${baseDomain}/media/`)) {
      const relPath = trimmed.slice(baseDomain.length);
      const asset = mediaIndex.get(relPath);
      return !asset || isVerifiedRealPhoto(asset);
    }
    return false;
  };

  const approvedGenerated = readApprovedGeneratedMedia(siteDir);
  const srcFiles = collectFiles(join(siteDir, "src"), /\.(?:ts|tsx|css)$/);
  const FORBIDDEN_PATTERNS: Array<{ re: RegExp; label: string }> = [
    { re: /\beval\s*\(/, label: "禁止调用 eval()" },
    { re: /\bnew\s+Function\s*\(/, label: "禁止调用 new Function()" },
    { re: /@siteforge\//, label: "独立站源码禁止依赖母仓 @siteforge/ 包" },
    { re: /https?:\/\/(?:images\.unsplash\.com|picsum\.photos|via\.placeholder\.com|placehold\.co)/i, label: "禁止引用外部占位图床" },
    { re: /\blorem\s+ipsum\b/i, label: "禁止输出 Lorem ipsum 占位文案" },
    { re: /forge-locks\.json/i, label: `生成源码禁止读取或改写 ${FORGE_LOCKS_FILE}` },
  ];

  const isGeneratedOrCompositeUnapproved = (rawUrl: string): boolean => {
    const trimmed = rawUrl.trim();
    const asset = mediaIndex.get(trimmed);
    if (!asset) return false;
    if (asset.provenance !== "generated" && asset.provenance !== "composite") return false;
    const entry = approvedGenerated[asset.path] ?? approvedGenerated[trimmed];
    if (!entry) return true;
    return entry.provenance !== asset.provenance;
  };

  for (const abs of srcFiles) {
    const rel = relative(siteDir, abs).replace(/\\/g, "/");
    if (rel === "src/data/dossier.json" || rel === "src/lib/dossier.ts") continue;
    const content = readFileSync(abs, "utf8");
    for (const rule of FORBIDDEN_PATTERNS) {
      if (rule.re.test(content)) {
        blockers.push(`${rel}: ${rule.label}`);
      }
    }
    for (const extUrl of extractExternalImageUrls(content)) {
      if (!isAllowedExternalImageUrl(extUrl)) {
        blockers.push(`${rel}: 禁止引用未经核验的外部图片 URL (${extUrl})`);
      }
    }
    // 拦截未经锁定与 provenance 声明即引入生成图/合成图至组件代码
    for (const mediaMatch of content.matchAll(/["'`](\/media\/[^"'`\s)]+)["'`]/g)) {
      const mediaPath = mediaMatch[1];
      if (mediaPath && isGeneratedOrCompositeUnapproved(mediaPath)) {
        blockers.push(
          `${rel}: 禁止未经 ${FORGE_LOCKS_FILE} 锁定与来源声明引入生成图/合成图 (${mediaPath})`
        );
      }
    }
  }

  const htmlFiles = collectFiles(outDir, /\.html$/i);
  let pagesWithH1 = 0;
  let pagesWithJsonLd = 0;

  if (htmlFiles.length === 0) {
    blockers.push("静态导出目录 out/ 未生成任何 HTML 页面");
  }

  const isForbiddenEvidenceImageUrl = (rawUrl: string): boolean => {
    const trimmed = rawUrl.trim();
    if (!trimmed) return false;
    if (/\.svg(?:[?#]|$)/i.test(trimmed)) return true;
    if (/^https?:\/\//i.test(trimmed) && !isAllowedExternalImageUrl(trimmed)) return true;
    const asset = mediaIndex.get(trimmed);
    return Boolean(asset && !isVerifiedRealPhoto(asset));
  };

  for (const abs of htmlFiles) {
    const rel = relative(outDir, abs).replace(/\\/g, "/");
    if (rel === "404.html" || rel === "index.html" || rel === "_not-found.html") continue;
    const html = readFileSync(abs, "utf8");
    if (/<h1[\s>]/i.test(html)) pagesWithH1++;
    else warnings.push(`${rel}: 缺少 <h1> 主标题`);
    if (/application\/ld\+json/i.test(html)) pagesWithJsonLd++;
    if (/\blorem\s+ipsum\b/i.test(html)) {
      blockers.push(`${rel}: 渲染页面包含 Lorem ipsum 占位文字`);
    }

    // 拦截渲染 HTML 中任何未经核验的外部图片 URL
    for (const extUrl of extractExternalImageUrls(html)) {
      if (!isAllowedExternalImageUrl(extUrl)) {
        blockers.push(`${rel}: 渲染页面禁止引用外部图片 URL (${extUrl})`);
      }
    }

    // 校验渲染页面 <img> 中是否把未锁定/未声明来源的生成图或合成图放入证据槽位
    const isEvidenceRoute = /(?:^|\/)(?:products|about|categories|cases)(?:\/|$)/i.test(rel);
    for (const imgTag of html.matchAll(/<img\b([^>]+)>/gi)) {
      const attrs = imgTag[1] ?? "";
      const srcMatch = attrs.match(/\bsrc\s*=\s*["']([^"']+)["']/i);
      const imgSrc = srcMatch?.[1]?.trim();
      if (!imgSrc) continue;
      const asset = mediaIndex.get(imgSrc);
      if (asset && (asset.provenance === "generated" || asset.provenance === "composite")) {
        const hasDeclaredLock = Boolean(approvedGenerated[asset.path] ?? approvedGenerated[imgSrc]);
        const hasProvenanceAttr =
          /\bdata-sf-provenance\s*=\s*["'](?:generated|composite)["']/i.test(attrs) ||
          /\balt\s*=\s*["'][^"']*(?:示意图|illustration)[^"']*["']/i.test(attrs);
        const isEvidenceUsage =
          asset.usage === "product-evidence" ||
          asset.usage === "company-evidence" ||
          asset.usage === "case-evidence";
        if (isEvidenceUsage || isEvidenceRoute || !hasDeclaredLock || !hasProvenanceAttr) {
          blockers.push(
            `${rel}: 证据槽位禁止未经锁定与来源声明使用生成图/合成图 (${imgSrc})`
          );
        }
      }
    }

    // 校验静态 HTML 中的 og:image 与 Product JSON-LD 不得包含生成图、合成图或未核验素材
    for (const ogMatch of html.matchAll(
      /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']|<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/gi
    )) {
      const ogUrl = (ogMatch[1] ?? ogMatch[2] ?? "").trim();
      if (ogUrl && isForbiddenEvidenceImageUrl(ogUrl)) {
        blockers.push(`${rel}: og:image 不得使用生成图、合成图或未核验素材 (${ogUrl})`);
      }
    }
    for (const ldMatch of html.matchAll(
      /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi
    )) {
      try {
        const parsed = JSON.parse(ldMatch[1]) as Record<string, unknown>;
        const entities = Array.isArray(parsed["@graph"])
          ? (parsed["@graph"] as Array<Record<string, unknown>>)
          : [parsed];
        for (const entity of entities) {
          if (entity["@type"] !== "Product") continue;
          if (entity.offers) {
            blockers.push(`${rel}: Product JSON-LD 不得输出无价格依据的 Offer`);
          }
          if (entity.aggregateRating) {
            blockers.push(`${rel}: Product JSON-LD 不得输出无真实评价依据的 AggregateRating`);
          }
          const imgs = Array.isArray(entity.image)
            ? entity.image
            : entity.image !== undefined
              ? [entity.image]
              : [];
          for (const img of imgs) {
            if (typeof img === "string" && isForbiddenEvidenceImageUrl(img)) {
              blockers.push(`${rel}: Product JSON-LD image 不得使用生成图、合成图或未核验素材 (${img})`);
            }
          }
        }
      } catch {
        // 非法 JSON-LD 由其他门禁处理，此处不中断扫描
      }
    }
  }

  const expectedMinPages = dossier.locales.length * (2 + dossier.categories.length);
  if (htmlFiles.length < expectedMinPages) {
    warnings.push(`导出页面数 (${htmlFiles.length}) 低于预期基础覆盖数 (${expectedMinPages})`);
  }

  return {
    ok: blockers.length === 0,
    blockers,
    warnings,
    stats: {
      htmlPages: htmlFiles.length,
      pagesWithH1,
      pagesWithJsonLd,
      sourceFilesChecked: srcFiles.length,
    },
  };
}
