import type { CompiledTenantSite, EnterpriseDossier } from "@siteforge/contracts";
import {
  buildFontStack,
  ensureContrastOnDark,
  ensureContrastOnWhite,
  resolveStorefrontTheme,
  safeHexColor,
  sanitizeFontName,
  type ButtonStyleVariant,
  type CardVariant,
  type DensityVariant,
  type HeaderVariant,
  type HeroVariant,
  type MediaFrameVariant,
  type RadiusVariant,
  type SectionRhythmVariant,
  type SkeletonVariant,
  type StorefrontTheme,
  type SurfaceMoodVariant,
  type TypographyMoodVariant,
} from "@siteforge/storefront-ui";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { findSiteForgeRoot } from "./workspace-layout";

export {
  buildFontStack,
  ensureContrastOnDark,
  ensureContrastOnWhite,
  resolveStorefrontTheme,
  safeHexColor,
  sanitizeFontName,
  type ButtonStyleVariant,
  type CardVariant,
  type DensityVariant,
  type HeaderVariant,
  type HeroVariant,
  type MediaFrameVariant,
  type RadiusVariant,
  type SectionRhythmVariant,
  type SkeletonVariant,
  type StorefrontTheme,
  type SurfaceMoodVariant,
  type TypographyMoodVariant,
};

export type ManagedFilePolicy = "template" | "data-always";

export interface GeneratedSiteFile {
  relativePath: string;
  content: string;
  policy: ManagedFilePolicy;
}

/** 定位共享渲染包源码目录，使托管端与独立导出站共用同一份组件、主题与样式源码。 */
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
  const useCatalog = editorial || site.designTokens.catalogFinder === true;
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
  const sharedRfqClient = readSharedStorefrontFile("RfqFormClient.tsx");
  const sharedBlockRenderer = readSharedStorefrontFile("BlockRenderer.tsx");
  const sharedThemeTs = readSharedStorefrontFile("theme.ts");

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
      relativePath: "src/lib/storefront-theme.ts",
      policy: "template",
      content: sharedThemeTs,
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
        ...(site.designTokens.brandImage
          ? ['  icons: { icon: siteData.designTokens.brandImage },']
          : []),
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
      relativePath: "src/app/[locale]/[[...slug]]/page.tsx",
      policy: "template",
      content: [
        'import React from "react";',
        'import { notFound } from "next/navigation";',
        'import type { Metadata } from "next";',
        'import siteData from "../../../data/site.json";',
        'import { BlockRenderer, type StandaloneBlock } from "../../../components/BlockRenderer";',
        ...(useCatalog
          ? [
              'import { editorialSections } from "../../../components/editorial/Editorial";',
              'import "../../../components/editorial/editorial.css";',
            ]
          : []),
        'import { resolveStorefrontTheme } from "../../../lib/storefront-theme";',
        "",
        "export const dynamicParams = false;",
        "",
        "interface RouteParams {",
        "  locale: string;",
        "  slug?: string[];",
        "}",
        "",
        "const FOOTER_LABELS: Record<string, { nav: string; contact: string; address: string }> = {",
        '  en: { nav: "Navigation", contact: "Contact", address: "Address" },',
        '  zh: { nav: "站点导航", contact: "联系我们", address: "地址" },',
        '  vi: { nav: "Điều hướng", contact: "Liên hệ", address: "Địa chỉ" },',
        "};",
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
        '  const route = "/" + [locale, ...(slug ?? [])].join("/");',
        "  const brandMap = siteData.brandName as Record<string, string>;",
        "  const brand = brandMap[locale] ?? brandMap.en ?? siteData.tenantId;",
        '  const monogram = brand.replace(/[^a-zA-Z0-9\\u4e00-\\u9fa5]/g, "").slice(0, 2).toUpperCase() || "SF";',
        "  const navMap = siteData.navigation as Record<string, Array<{ label: string; href: string }>>;",
        "",
        '  const model = page.pageType === "product-detail" ? slug?.[1] : undefined;',
        '  const choices = page.pageType === "contact" ? Object.fromEntries(siteData.pages',
        '    .filter((p) => p.locale === locale && p.pageType === "product-detail")',
        '    .map((p) => [p.route.split("/").pop(), (p.blocks.find((b) => b.blockType === "RfqInquiryFormBlock")?.props as Record<string, unknown>)?.product])) : undefined;',
        '  const source = model && siteData.pages.find((entry) => entry.route === "/" + locale + "/products/" + model);',
        '  const product = source && (source.blocks.find((b) => b.blockType === "RfqInquiryFormBlock")?.props as Record<string, unknown> | undefined)?.product;',
        '  const query = product ? "?product=" + model : "";',
        "  const navItems = (navMap[locale] ?? []).map((item) =>",
        '    item.href === "/" + locale + "/contact" ? { ...item, href: item.href + query } : item',
        "  );",
        '  const blocks = page.blocks.map((b) => (product || choices) && b.blockType === "RfqInquiryFormBlock"',
        "    ? { ...b, props: { ...b.props, product, choices } } : b);",
        "",
        '  const suffixAfterLocale = slug && slug.length > 0 ? `/${slug.join("/")}` : "";',
        "  const fl = FOOTER_LABELS[locale] ?? FOOTER_LABELS.en;",
        "  const theme = resolveStorefrontTheme(",
        "    siteData.designTokens as unknown as Record<string, unknown>, blocks",
        "  );",
        "",
        "  return (",
        "    <div",
        "      lang={locale}",
        '      className="sf-storefront"',
        "      data-industry={siteData.industry}",
        "      data-page={page.pageType}",
        ...(editorial ? ['      data-layout="editorial"'] : []),
        "      {...theme.dataAttributes}",
        "      style={theme.style as React.CSSProperties}",
        "    >",
        "      <script",
        '        type="application/ld+json"',
        "        dangerouslySetInnerHTML={{",
        "          __html: JSON.stringify({",
        '            "@context": "https://schema.org",',
        '            "@graph": page.jsonLdGraph,',
        '          }).replace(/</g, "\\\\u003c"),',
        "        }}",
        "      />",
        "",
        '      <header className="sf-site-header">',
        '        <div className="sf-container sf-header-inner">',
        '          <a href={`/${locale}`} className="sf-brand-link">',
        ...(site.designTokens.brandImage
          ? [
              '            <img className="sf-wordmark" width={88} height={60} alt={brand} src={siteData.designTokens.brandImage} />',
            ]
          : [
              '            <span className="sf-brand-mark" aria-hidden="true">{monogram}</span>',
              "            <span>{brand}</span>",
            ]),
        "          </a>",
        "",
        '          <nav aria-label="Primary" className="sf-nav-links">',
        "            {navItems.map((item) => (",
        "              <a",
        "                key={item.href}",
        "                href={item.href}",
        '                className="sf-nav-link"',
        '                aria-current={item.href === route ? "page" : undefined}',
        "              >",
        "                {item.label}",
        "              </a>",
        "            ))}",
        "          </nav>",
        '          <details className="sf-mobile-nav">',
        '            <summary>{locale === "zh" ? "菜单" : "Menu"}</summary>',
        "            <nav>",
        "              {navItems.map((item) => (",
        "                <a key={item.href} href={item.href}>{item.label}</a>",
        "              ))}",
        "            </nav>",
        "          </details>",
        "",
        '          <nav aria-label="Language switcher" className="sf-lang-switch">',
        "            {siteData.locales.map((loc) => (",
        "              <a",
        "                key={loc}",
        '                href={`/${loc}${suffixAfterLocale}${page.pageType === "contact" ? query : ""}`}',
        "                hrefLang={loc}",
        '                className="sf-lang-pill"',
        '                aria-current={loc === locale ? "true" : undefined}',
        "              >",
        "                {loc}",
        "              </a>",
        "            ))}",
        "          </nav>",
        "        </div>",
        "      </header>",
        "",
        "      <main>",
        useCatalog
          ? `        <BlockRenderer blocks={blocks as unknown as StandaloneBlock[]} sections={editorialSections({ blocks, pages: siteData.pages, brand, locale, pageType: page.pageType, catalogOnly: ${!editorial} })} />`
          : "        <BlockRenderer blocks={blocks as unknown as StandaloneBlock[]} />",
        "      </main>",
        "",
        '      <footer className="sf-site-footer">',
        '        <div className="sf-container">',
        '          <div className="sf-footer-grid">',
        "            <div>",
        '              <p className="sf-footer-brand">{brand}</p>',
        '              <p className="sf-footer-addr">{siteData.pages.find((entry) => entry.route === "/" + locale)?.description}</p>',
        "            </div>",
        "            <div>",
        '              <p className="sf-footer-heading">{fl.nav}</p>',
        '              <ul className="sf-footer-links">',
        "                {navItems.map((item) => (",
        "                  <li key={item.href}>",
        "                    <a href={item.href}>{item.label}</a>",
        "                  </li>",
        "                ))}",
        "              </ul>",
        "            </div>",
        "            <div>",
        '              <p className="sf-footer-heading">{fl.contact}</p>',
        '              <p className="sf-footer-meta">',
        '                {siteData.contact.email && <a href={"mailto:" + siteData.contact.email}>{siteData.contact.email}</a>}',
        '                {siteData.contact.phone && <a href={"tel:" + siteData.contact.phone}>{siteData.contact.phone}</a>}',
        '                <a href={"/" + locale + "/contact" + query}>{locale === "zh" ? "在线询盘" : "Send an inquiry"}</a>',
        "              </p>",
        "              {(siteData.contact.addresses as Array<{label:string;fullAddress:Record<string,string>}>).map((a) => (",
        '                <p key={a.label} className="sf-footer-addr">',
        "                  {fl.address}: {(a.fullAddress as Record<string, string>)[locale] ?? a.fullAddress.en}",
        "                </p>",
        "              ))}",
        "            </div>",
        "          </div>",
        '          <div className="sf-footer-bottom">',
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
        '  const invalid = () => NextResponse.json({ ok: false, error: "Invalid inquiry fields." }, { status: 400 });',
        '  if (!input || typeof input !== "object" || Array.isArray(input) ||',
        '      Object.values(input).some((v) => typeof v !== "string")) return invalid();',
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
        '    const page = site.pages.find((p) => p.route === body.sourcePage && p.pageType === "product-detail" && p.route.startsWith("/" + locale + "/"));',
        '    const props = page?.blocks.find((b) => b.blockType === "RfqInquiryFormBlock")?.props as Record<string, unknown> | undefined;',
        "    const expected = props?.product as Record<string, string> | undefined;",
        '    if (!expected || ["productName", "sku", "specifications", "sourcePage"].some((key) => body[key] !== expected[key])) return invalid();',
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
