export * from "./structure-rules";
import { writeWorkspaceBlueprint } from "./blueprint-files";
export * from "./blueprint-files";
export { metricIssue } from "./factory-metrics";
import { checkDelivery } from "./delivery";
export {
  INDUSTRY_FEATURE_LAYOUT,
  INDUSTRY_PAGE_CATALOG,
  INDUSTRY_PAGE_SLUGS,
  MAX_INDUSTRY_PAGES,
  applyIndustryPlan,
  availableIndustryPages,
  defaultIndustryPlan,
  industryPageCopy,
  industryPageEvidence,
} from "./industry-pages";
export { checkDelivery, browserVerified } from "./delivery";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import {
  CompiledTenantSiteSchema,
  type CompiledTenantSite,
  type EnterpriseDossier,
  type TemplateBlueprint,
} from "@siteforge/contracts";
import { validateBlockInstance } from "@siteforge/blocks";
import {
  buildStandaloneSiteFiles,
  sanitizeFontName,
  type ManagedFilePolicy,
} from "./standalone-templates";
import {
  findSiteForgeRoot,
  listWorkspaceTenantIds,
  resolveTenantWorkspacePaths,
  type TenantWorkspacePaths,
} from "./workspace-layout";

export {
  STOREFRONT_VARIANT_CSS,
  buildFontStack,
  buildStandaloneSiteFiles,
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
} from "./standalone-templates";

export {
  findSiteForgeRoot,
  listWorkspaceTenantIds,
  resolveTenantWorkspacePaths,
  type TenantWorkspacePaths,
};


export { normalizeFaq, detectDossierIndustry } from "./compile/shared";
export { PAGE_COMPILERS, type PageCompiler } from "./compile/registry";
export type { PageCompileContext, SiteCompileContext } from "./compile/context";
import { createLocaleContext, createSiteContext } from "./compile/context";
import { buildNavigation } from "./compile/navigation";
import { arrangePageBlocks } from "./compile/layout";
import { PAGE_COMPILERS } from "./compile/registry";

export type DeliveryMode = "fleet-hosted" | "standalone-eject" | "dual-ready";

export interface ManagedSiteManifest {
  schemaVersion: 1;
  tenantId: string;
  templateVersion: string;
  syncedAt: string;
  managedFiles: Record<
    string,
    {
      sha256: string;
      policy: ManagedFilePolicy;
    }
  >;
}

export interface MaterializeSiteResult {
  site: CompiledTenantSite;
  siteDir: string;
  exportedFiles: string[];
  updatedFiles: string[];
  skippedCustomizedFiles: string[];
}

export interface ProvisionWorkspaceResult extends MaterializeSiteResult {
  paths: TenantWorkspacePaths;
  registryPath: string;
}

export const TEMPLATE_VERSION = "nextjs16-dual-v2";

/** 统一换行符计算文本 SHA-256，防止 Windows CRLF 与 LF 差异误判文件已被人工修改。 */
export function computeNormalizedSha256(content: string): string {
  return createHash("sha256")
    .update(content.replace(/\r\n/g, "\n"), "utf-8")
    .digest("hex");
}

/** 检查独立站目录内当前有哪些受管模板文件已被人工定制修改。 */
export function inspectCustomizedSiteFiles(siteDir: string): string[] {
  const lockPath = join(siteDir, "siteforge.manifest.json");
  if (!existsSync(lockPath)) return [];
  try {
    const manifest = JSON.parse(
      readFileSync(lockPath, "utf-8")
    ) as ManagedSiteManifest;
    const customized: string[] = [];
    for (const [relPath, meta] of Object.entries(manifest.managedFiles ?? {})) {
      if (meta.policy !== "template") continue;
      const absPath = join(siteDir, relPath);
      if (!existsSync(absPath)) continue;
      const currentHash = computeNormalizedSha256(
        readFileSync(absPath, "utf-8")
      );
      if (currentHash !== meta.sha256) {
        customized.push(relPath);
      }
    }
    return customized;
  } catch {
    return [];
  }
}

export class SiteGeneratorEngine {
  /** 将 EnterpriseDossier + TemplateBlueprint 编译为强校验的多语言整站 JSON 清单。 */
  compileSiteManifest(
    dossier: EnterpriseDossier,
    blueprint: TemplateBlueprint
  ): CompiledTenantSite {
    const baseDomain = dossier.domain.replace(/\/$/, "");
    const domainHost = new URL(baseDomain).host;
    const hostnames = Array.from(
      new Set([
        domainHost,
        `${dossier.tenantId}.localhost:3111`,
        `${dossier.tenantId}.siteforge.local`,
        ...dossier.customHostnames,
      ])
    );

    const site = createSiteContext(dossier, blueprint);
    const { industry } = site;
    const navigation = buildNavigation(site);
    const pages = dossier.locales.flatMap((locale) => {
      const ctx = createLocaleContext(site, locale);
      return PAGE_COMPILERS.flatMap((compiler) => compiler.compile(ctx));
    });
    arrangePageBlocks(pages, blueprint, industry);

    const validationErrors: string[] = [];
    for (const p of pages) {
      for (const b of p.blocks) {
        const res = validateBlockInstance(b);
        if (!res.valid) {
          validationErrors.push(`${p.route} -> ${res.errors.join("; ")}`);
        }
      }
    }
    if (validationErrors.length > 0) {
      throw new Error(
        `Block validation failed:\n${validationErrors.join("\n")}`
      );
    }

    return CompiledTenantSiteSchema.parse({
      tenantId: dossier.tenantId,
      generatedAt: new Date().toISOString(),
      industry,
      domain: baseDomain,
      hostnames,
      locales: dossier.locales,
      defaultLocale: dossier.defaultLocale,
      brandName: dossier.brandName,
      contact: dossier.contact,
      designTokens: {
        ...blueprint.designTokens,
        // 功能开关写入编译版本，既有快照沿用旧展示，换版式时保留选款能力。
        ...(industry === "apparel" ? { catalogFinder: blueprint.designTokens.catalogFinder ?? true } : {}),
        headingFont:
          sanitizeFontName(blueprint.designTokens.headingFont) || "Geist",
        bodyFont: sanitizeFontName(blueprint.designTokens.bodyFont) || "Inter",
      },
      navigation,
      pages,
    });
  }

  /** 生成放行主流搜索与 AI 回答引擎的 robots.txt。 */
  generateRobotsTxt(site: CompiledTenantSite): string {
    return [
      "User-agent: *",
      "Allow: /",
      "Disallow: /api/",
      "Disallow: /admin/",
      "",
      "# Explicit Search & AI Answer Engine Grounding Access",
      "User-agent: Googlebot",
      "Allow: /",
      "",
      "User-agent: Bingbot",
      "Allow: /",
      "",
      "User-agent: GPTBot",
      "Allow: /",
      "",
      "User-agent: ClaudeBot",
      "Allow: /",
      "",
      "User-agent: PerplexityBot",
      "Allow: /",
      "",
      `Sitemap: ${site.domain}/sitemap.xml`,
      "",
    ].join("\n");
  }

  /** 生成带 xhtml:link 双向自引用 hreflang + x-default 的 XML Sitemap。 */
  generateSitemapXml(site: CompiledTenantSite): string {
    const entries = site.pages
      .map((page) => {
        const altTags = Object.entries(page.alternates)
          .map(
            ([lang, href]) =>
              `    <xhtml:link rel="alternate" hreflang="${lang}" href="${href}" />`
          )
          .join("\n");
        return [
          "  <url>",
          `    <loc>${page.canonicalUrl}</loc>`,
          `    <lastmod>${site.generatedAt}</lastmod>`,
          altTags,
          "  </url>",
        ].join("\n");
      })
      .join("\n");

    return [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
      entries,
      "</urlset>",
      "",
    ].join("\n");
  }

  /**
   * 方案三 + 方案四核心：物化并按 SHA-256 指纹增量同步双态独立站工程。
   * - `data-always` 数据文件（site.json / robots.txt / sitemap.xml）始终刷新；
   * - `template` 工程代码文件仅在未被人工定制修改或显式指定 `force: true` 时覆盖升级。
   */
  materializeStandaloneSite(params: {
    dossier: EnterpriseDossier;
    blueprint: TemplateBlueprint;
    siteDir: string;
    rawMediaDir?: string;
    compiledSite?: CompiledTenantSite;
    force?: boolean;
  }): MaterializeSiteResult {
    const { dossier, blueprint, siteDir, rawMediaDir, force = false } = params;
    const site =
      params.compiledSite ?? this.compileSiteManifest(dossier, blueprint);
    const robotsTxt = this.generateRobotsTxt(site);
    const sitemapXml = this.generateSitemapXml(site);

    mkdirSync(join(siteDir, "public", "media"), { recursive: true });
    if (rawMediaDir && existsSync(rawMediaDir)) {
      cpSync(rawMediaDir, join(siteDir, "public", "media"), {
        recursive: true,
      });
    }

    const lockPath = join(siteDir, "siteforge.manifest.json");
    let previousManifest: ManagedSiteManifest | null = null;
    if (existsSync(lockPath)) {
      try {
        previousManifest = JSON.parse(
          readFileSync(lockPath, "utf-8")
        ) as ManagedSiteManifest;
      } catch {
        previousManifest = null;
      }
    }

    const generatedFiles = buildStandaloneSiteFiles({
      site,
      dossier,
      robotsTxt,
      sitemapXml,
    });

    const nextManagedFiles: ManagedSiteManifest["managedFiles"] = {};
    const exportedFiles: string[] = [];
    const updatedFiles: string[] = [];
    const skippedCustomizedFiles: string[] = [];

    for (const item of generatedFiles) {
      const absPath = join(siteDir, item.relativePath);
      const targetHash = computeNormalizedSha256(item.content);
      const prevRecord = previousManifest?.managedFiles?.[item.relativePath];
      const fileExists = existsSync(absPath);

      if (!fileExists || item.policy === "data-always" || force) {
        mkdirSync(dirname(absPath), { recursive: true });
        const existingHash = fileExists
          ? computeNormalizedSha256(readFileSync(absPath, "utf-8"))
          : "";
        if (!fileExists || existingHash !== targetHash) {
          writeFileSync(absPath, item.content, "utf-8");
          updatedFiles.push(item.relativePath);
        }
        nextManagedFiles[item.relativePath] = {
          sha256: targetHash,
          policy: item.policy,
        };
        exportedFiles.push(absPath);
        continue;
      }

      const diskHash = computeNormalizedSha256(readFileSync(absPath, "utf-8"));
      const isUnmodifiedTemplate =
        (prevRecord && diskHash === prevRecord.sha256) ||
        diskHash === targetHash;

      if (isUnmodifiedTemplate) {
        if (diskHash !== targetHash) {
          writeFileSync(absPath, item.content, "utf-8");
          updatedFiles.push(item.relativePath);
        }
        nextManagedFiles[item.relativePath] = {
          sha256: targetHash,
          policy: item.policy,
        };
      } else {
        skippedCustomizedFiles.push(item.relativePath);
        nextManagedFiles[item.relativePath] = {
          sha256: prevRecord?.sha256 ?? targetHash,
          policy: item.policy,
        };
      }
      exportedFiles.push(absPath);
    }

    const manifestPayload: ManagedSiteManifest = {
      schemaVersion: 1,
      tenantId: site.tenantId,
      templateVersion: TEMPLATE_VERSION,
      syncedAt: new Date().toISOString(),
      managedFiles: nextManagedFiles,
    };
    writeFileSync(lockPath, JSON.stringify(manifestPayload, null, 2), "utf-8");
    exportedFiles.push(lockPath);

    return {
      site,
      siteDir,
      exportedFiles,
      updatedFiles,
      skippedCustomizedFiles,
    };
  }

  /**
   * 建站与重编统一入口：校验域名唯一性后，一次性写入单个企业工作区的 `dossier/`（企业资料）与 `site/`（双态企业独立站）。
   */
  provisionWorkspace(params: {
    workspaceRoot: string;
    dossier: EnterpriseDossier;
    blueprint: TemplateBlueprint;
    forceTemplateSync?: boolean;
  }): ProvisionWorkspaceResult {
    const {
      workspaceRoot,
      dossier,
      blueprint,
      forceTemplateSync = false,
    } = params;
    const site = this.compileSiteManifest(dossier, blueprint);
    const platformDataRoot = join(workspaceRoot, "apps", "platform", "data");
    const registryPath = this.registerSiteInFleetRegistry(
      site,
      platformDataRoot
    );

    const paths = resolveTenantWorkspacePaths(workspaceRoot, site.tenantId);
    mkdirSync(paths.rawMediaDir, { recursive: true });
    mkdirSync(paths.draftsDir, { recursive: true });
    mkdirSync(paths.inquiriesDir, { recursive: true });
    mkdirSync(paths.artifactsDir, { recursive: true });

    writeWorkspaceBlueprint(paths, blueprint);
    writeFileSync(paths.dossierFile, JSON.stringify(dossier, null, 2), "utf-8");

    const materialized = this.materializeStandaloneSite({
      dossier,
      blueprint,
      siteDir: paths.siteDir,
      rawMediaDir: paths.rawMediaDir,
      compiledSite: site,
      force: forceTemplateSync,
    });

    return {
      ...materialized,
      paths,
      registryPath,
    };
  }

  /** 兼容集群注册接口：校验并写入域名路由表及工作区独立站编译产物。 */
  provisionToFleet(
    dossier: EnterpriseDossier,
    blueprint: TemplateBlueprint,
    platformDataRoot: string
  ): {
    site: CompiledTenantSite;
    siteJsonPath: string;
    registryPath: string;
  } {
    const workspaceRoot = findSiteForgeRoot(
      join(platformDataRoot, "..", "..", "..")
    );
    const site = this.compileSiteManifest(dossier, blueprint);
    const registryPath = this.registerSiteInFleetRegistry(
      site,
      platformDataRoot
    );
    const paths = resolveTenantWorkspacePaths(workspaceRoot, site.tenantId);
    this.materializeStandaloneSite({
      dossier,
      blueprint,
      siteDir: paths.siteDir,
      rawMediaDir: paths.rawMediaDir,
      compiledSite: site,
    });
    return {
      site,
      siteJsonPath: paths.siteCompiledJsonFile,
      registryPath,
    };
  }

  /** 将双态独立站物化或同步到指定目标目录（默认对应 workspaces/<slug>/site）。 */
  ejectStandaloneRepo(
    dossier: EnterpriseDossier,
    blueprint: TemplateBlueprint,
    outputRepoDir: string,
    options: { force?: boolean; rawMediaDir?: string } = {}
  ): MaterializeSiteResult {
    const site = this.compileSiteManifest(dossier, blueprint);
    const paths = resolveTenantWorkspacePaths(findSiteForgeRoot(), dossier.tenantId);
    const blockers = checkDelivery(dossier, site, paths);
    if (blockers.length) throw new Error("交付被阻止：" + blockers.join("；"));
    return this.materializeStandaloneSite({
      dossier,
      blueprint,
      siteDir: outputRepoDir,
      compiledSite: site,
      rawMediaDir: options.rawMediaDir,
      force: options.force,
    });
  }

  /** 原子更新集群域名注册表并拦截跨租户域名抢占。 */
  private registerSiteInFleetRegistry(
    site: CompiledTenantSite,
    platformDataRoot: string
  ): string {
    mkdirSync(platformDataRoot, { recursive: true });
    const registryPath = join(platformDataRoot, "registry.json");
    let registry: {
      updatedAt: string;
      tenants: Record<
        string,
        {
          tenantId: string;
          domain: string;
          locales: string[];
          defaultLocale: string;
          hostnames: string[];
        }
      >;
      hostnameMap: Record<string, string>;
    } = {
      updatedAt: new Date().toISOString(),
      tenants: {},
      hostnameMap: {},
    };

    if (existsSync(registryPath)) {
      registry = JSON.parse(readFileSync(registryPath, "utf-8"));
    }

    for (const hostname of site.hostnames) {
      const owner = registry.hostnameMap[hostname.toLowerCase()];
      if (owner && owner !== site.tenantId) {
        throw new Error(`域名已分配给其他站点：${hostname}`);
      }
    }
    for (const [hostname, owner] of Object.entries(registry.hostnameMap)) {
      if (owner === site.tenantId) delete registry.hostnameMap[hostname];
    }

    registry.updatedAt = new Date().toISOString();
    registry.tenants[site.tenantId] = {
      tenantId: site.tenantId,
      domain: site.domain,
      locales: site.locales,
      defaultLocale: site.defaultLocale,
      hostnames: site.hostnames,
    };
    for (const h of site.hostnames) {
      registry.hostnameMap[h.toLowerCase()] = site.tenantId;
    }

    const pendingPath = `${registryPath}.${process.pid}.tmp`;
    writeFileSync(pendingPath, JSON.stringify(registry, null, 2), "utf-8");
    renameSync(pendingPath, registryPath);
    return registryPath;
  }
}
