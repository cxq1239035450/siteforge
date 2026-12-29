import type { CompiledTenantSite, EnterpriseDossier } from "@siteforge/contracts";
import {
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

/** 构建双态裁剪（Next.js 16 generateStaticParams + standalone / static export）独立站的全部工程文件清单。 */
export function buildStandaloneSiteFiles(params: {
  site: CompiledTenantSite;
  dossier: EnterpriseDossier;
  robotsTxt: string;
  sitemapXml: string;
  llmsTxt?: string;
  specsCatalogJson?: string;
  rssXml?: string;
}): GeneratedSiteFile[] {
  const { site, dossier, robotsTxt, sitemapXml } = params;
  const llmsTxt = params.llmsTxt ?? generateLlmsTxt(site, dossier);
  const specsCatalogJson =
    params.specsCatalogJson ?? generateSpecsCatalogJson(site, dossier);
  const rssXml = params.rssXml ?? generateRssFeedXml(site, dossier);
  const editorial = site.designTokens.storefrontLayout === "editorial";
  const useCatalog = editorial || site.designTokens.catalogFinder === true;
  const usesMotion = siteUsesMotionRuntime(site);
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

  const sharedCss = readSharedStorefrontFile("storefront.css");
  const sharedStudioTarget = readSharedStorefrontFile("studio-target.ts");
  const sharedRfqClient = readSharedStorefrontFile("RfqFormClient.tsx").replaceAll(
    'from "./theme"',
    'from "../lib/storefront-theme"'
  );
  const sharedBlockRenderer = readSharedStorefrontFile("BlockRenderer.tsx").replaceAll(
    'from "./theme"',
    'from "../lib/storefront-theme"'
  );
  const sharedThemeTs = readSharedStorefrontFile("theme.ts");
  const sharedStorefrontShell = readSharedStorefrontFile("StorefrontShell.tsx").replaceAll(
    'from "./theme"',
    'from "../lib/storefront-theme"'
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
        "",
        "export const dynamicParams = false;",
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
        "  return {",
        "    title: page.title,",
        "    description: page.description,",
        '    robots: "index, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1",',
        "    alternates: {",
        "      canonical: page.canonicalUrl,",
        "      languages: page.alternates,",
        "    },",
        "    icons: { icon },",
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
        "  const shellSite = siteData as unknown as ShellSiteData;",
        "  const brandMap = siteData.brandName as Record<string, string>;",
        "  const brand = brandMap[locale] ?? brandMap.en ?? siteData.tenantId;",
        '  const model = page.pageType === "product-detail" ? slug?.[1] : undefined;',
        '  const choices = page.pageType === "contact" ? extractProductChoices(shellSite, locale) : undefined;',
        '  const source = model ? shellSite.pages.find((entry) => entry.route === "/" + locale + "/products/" + model) : undefined;',
        "  const product = resolvePageProductContext(source);",
        '  const query = product && model ? "?product=" + model : "";',
        '  const blocks = page.blocks.map((b) => (product || choices) && b.blockType === "RfqInquiryFormBlock"',
        "    ? { ...b, props: { ...b.props, ...(product ? { product } : {}), ...(choices ? { choices } : {}) } } : b);",
        "",
        "  const theme = resolveStorefrontTheme(",
        "    siteData.designTokens as unknown as Record<string, unknown>, blocks",
        "  );",
        "",
        "  return (",
        "    <StorefrontShell",
        "      site={shellSite}",
        '      page={page as unknown as ShellSiteData["pages"][number]}',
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
        'import { appendFileSync, mkdirSync } from "node:fs";',
        'import { join, resolve } from "node:path";',
        'import siteData from "../../../data/site.json";',
        'import { resolvePageProductContext, type ShellPageData } from "../../../components/StorefrontShell";',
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
        "/** 独立站自带防垃圾蜜罐询盘接收接口，支持单款/多型号 BOM 持久化与可选总控台 Webhook 回流。 */",
        "export async function POST(req: NextRequest) {",
        "  const input: unknown = await req.json().catch(() => null);",
        '  const invalid = () => NextResponse.json({ ok: false, error: "Invalid inquiry fields." }, { status: 400 });',
        '  if (!input || typeof input !== "object" || Array.isArray(input)) return invalid();',
        "  const rawEntries = Object.entries(input as Record<string, unknown>);",
        '  if (rawEntries.some(([k, v]) => k !== "lineItems" && typeof v !== "string")) return invalid();',
        "  const body: Record<string, string> = {};",
        '  for (const [k, v] of rawEntries) { if (typeof v === "string") body[k] = v; }',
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
        "  const lineItems = parseLineItems((input as Record<string, unknown>).lineItems, locale);",
        "  if (lineItems === null) return invalid();",
        '  const outDir = resolve(process.cwd(), "data", "inquiries");',
        "  mkdirSync(outDir, { recursive: true });",
        "  const record = {",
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
      content: JSON.stringify(site, null, 2),
    },
  ];
}
