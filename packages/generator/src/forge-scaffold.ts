/**
 * @file 路线 B 不可变底座脚手架、SHA-256 锁定校验与安全/反幻觉静态门禁
 * @description 预置企业事实源 dossier.json、强类型数据加载器、双态构建脚本、防垃圾询盘 API 与媒体资源，
 * 并用 SHA-256 锁定禁止 Coding Agent 篡改；构建完成后自动执行防篡改、安全代码与反幻觉扫描。
 */
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import {
  isVerifiedRealPhoto,
  type EnterpriseDossier,
  type MediaAsset,
} from "@siteforge/contracts";

export const FORGE_LOCKS_FILE = "forge-locks.json";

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

export interface DossierMedia {
  id?: string;
  path: string;
  alt: LocalizedMap;
  width: number;
  height: number;
  isHero?: boolean;
  verifiedSource?: string;
  provenance?: MediaProvenance;
  usage?: MediaUsage;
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

/** 生成锁定底座的防垃圾蜜罐询盘接口。 */
function buildForgeInquiriesRouteTs(): string {
  return `import { NextResponse, type NextRequest } from "next/server";
import { appendFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import dossier from "../../../data/dossier.json";

export async function POST(req: NextRequest) {
  const input: unknown = await req.json().catch(() => null);
  const invalid = () => NextResponse.json({ ok: false, error: "Invalid inquiry fields." }, { status: 400 });
  if (!input || typeof input !== "object" || Array.isArray(input) ||
      Object.values(input).some((v) => typeof v !== "string")) return invalid();
  const body = input as Record<string, string>;
  if (body.company_website_fax?.trim()) return NextResponse.json({ ok: true, filtered: true });
  const fullName = body.fullName?.trim();
  const email = body.email?.trim();
  const requirements = body.requirements?.trim();
  const locale = body.locale || dossier.defaultLocale;
  if (!fullName || fullName.length > 120 || !email || email.length > 254 ||
      !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email) || !requirements ||
      requirements.length < 10 || requirements.length > 2000 ||
      !dossier.locales.includes(locale)) return invalid();

  const outDir = resolve(process.cwd(), "data", "inquiries");
  mkdirSync(outDir, { recursive: true });
  const record = {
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
  };
  appendFileSync(join(outDir, \`\${dossier.tenantId}.jsonl\`), JSON.stringify(record) + "\\n", "utf8");

  const webhook = process.env.SITEFORGE_WEBHOOK_URL?.trim();
  if (webhook) {
    void fetch(webhook, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(record),
    }).catch(() => undefined);
  }
  return NextResponse.json({ ok: true });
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

/** 初始化路线 B 独立站不可变底座，返回锁定文件清单并写出 forge-locks.json。 */
export function materializeForgeScaffold(params: {
  siteDir: string;
  dossier: EnterpriseDossier;
  rawMediaDir?: string;
  localFontsDir?: string;
  extraPageSlugs?: string[];
}): ForgeScaffoldResult {
  const { siteDir, dossier, rawMediaDir, localFontsDir, extraPageSlugs = [] } = params;
  mkdirSync(siteDir, { recursive: true });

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
    mediaFilesCount = readdirSync(publicMediaDir).length;
  }

  // 若配置了本地离线字体目录，同步拷贝至 public/fonts/ 供零外网请求自托管加载
  if (localFontsDir && existsSync(localFontsDir)) {
    const publicFontsDir = join(siteDir, "public", "fonts");
    mkdirSync(publicFontsDir, { recursive: true });
    cpSync(localFontsDir, publicFontsDir, { recursive: true, force: true });
  }

  const verifiedMediaSet = new Set<string>();
  const registerVerified = (asset?: MediaAsset) => {
    if (asset && isVerifiedRealPhoto(asset) && asset.path.startsWith("/media/")) {
      verifiedMediaSet.add(asset.path);
    }
  };
  registerVerified(dossier.heroMedia);
  for (const m of dossier.factoryMedia ?? []) registerVerified(m);
  for (const p of dossier.products) {
    for (const m of p.mediaAssets) registerVerified(m);
  }
  for (const cs of dossier.caseStudies ?? []) registerVerified(cs.image);
  for (const st of dossier.stories ?? []) registerVerified(st.image);

  const manifest: ForgeLocksManifest = {
    schemaVersion: 1,
    tenantId: dossier.tenantId,
    lockedFiles: lockedHashes,
    verifiedMediaWhitelist: [...verifiedMediaSet].sort(),
  };
  writeUtf8(join(siteDir, FORGE_LOCKS_FILE), JSON.stringify(manifest, null, 2) + "\n");

  return {
    siteDir,
    lockedFiles: Object.keys(lockedHashes),
    mediaFilesCount,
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
  };
  registerAsset(dossier.heroMedia);
  for (const m of dossier.factoryMedia ?? []) registerAsset(m);
  for (const p of dossier.products) {
    for (const m of p.mediaAssets) registerAsset(m);
  }
  for (const cs of dossier.caseStudies ?? []) registerAsset(cs.image);
  for (const st of dossier.stories ?? []) registerAsset(st.image);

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
