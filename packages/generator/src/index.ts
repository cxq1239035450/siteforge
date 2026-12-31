export * from "./structure-rules";
export * from "./readiness";
export {
  resolveB2bDesignSkillRecipe,
  type B2bConversionTone,
  type B2bDesignSkillRecipe,
  type B2bExportArchetype,
  type B2bSkillExcerpt,
} from "./design-skill-recipe";
export {
  PAGE_MANIFEST,
  evaluatePageManifest,
  extractSitemapLocs,
  manifestChecksToFindings,
  type PageManifestSpec,
} from "./compile/page-manifest";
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
import { createHash, randomBytes } from "node:crypto";
import {
  closeSync,
  cpSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import {
  CompiledTenantSiteSchema,
  SiteArticleSchema,
  type CompiledTenantSite,
  type BotCrawlPolicy,
  type EnterpriseDossier,
  type SiteArticle,
  type TemplateBlueprint,
} from "@siteforge/contracts";
import { validateBlockInstance } from "@siteforge/blocks";
import {
  generateCompliantRobotsTxt,
  generateLlmsTxt,
  generateRssFeedXml,
  generateSpecsCatalogJson,
} from "./machine-endpoints";
export {
  generateCompliantRobotsTxt,
  generateLlmsTxt,
  generateRssFeedXml,
  generateSpecsCatalogJson,
} from "./machine-endpoints";
import { verifiedBlockData } from "./forged-data";
export { verifiedBlockData } from "./forged-data";
export { inspectForgeExport, judgeForgeImages, exportRoutes as forgeExportRoutes } from "./forge-critic";
export { unverifiedResponseTime } from "./forge-response-time";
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
  SUPPORTED_GOOGLE_FONTS,
  TYPOGRAPHY_PRESETS,
  buildFontStack,
  buildGoogleFontsHref,
  buildStandaloneSiteFiles,
  ensureContrastOnDark,
  ensureContrastOnWhite,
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
} from "./standalone-templates";

export {
  findSiteForgeRoot,
  listWorkspaceTenantIds,
  resolveTenantWorkspacePaths,
  type TenantWorkspacePaths,
};


export {
  normalizeFaq,
  detectDossierIndustry,
  detectDossierSubVertical,
  normalizeSubVertical,
  resolveDossierUi,
  buildComparisonBlock,
  applyMediaBindingsToCompiledSite,
  type IndustrySubVertical,
} from "./compile/shared";
export {
  DEFAULT_MEDIA_PROCESSOR_VERSION,
  computeSubjectSafeCrop,
  resolveTargetDimensions,
  processImageLocally,
  materializeMediaBindings,
  type MediaTargetSize,
  type SubjectSafeCropRegion,
  type SubjectSafeCropPlan,
  type ProcessImageLocallyOptions,
  type ProcessedVariantArtifact,
  type ProcessImageLocallyResult,
  type ExternalMediaSlotContext,
  type ExternalMediaSlotHandler,
  type MaterializeMediaBindingsOptions,
} from "./media-processor";
export { PAGE_COMPILERS, type PageCompiler } from "./compile/registry";
export {
  compileArticleDetailPages,
  compileArticlesListPages,
} from "./compile/pages/article";
export type { PageCompileContext, SiteCompileContext } from "./compile/context";
export {
  applyPageBlockOverrides,
  resolveBlockOverride,
  resolveChromeOverrides,
} from "./compile/overrides";
export { resolveDefaultBlockPresentation } from "./compile/presentation";
export {
  ForgeSitePlanSchema,
  PLAN_JSON_SCHEMA,
  buildPlanPrompt,
  buildRound1Prompt,
  buildRound2Prompt,
  summarizeDossierForPrompt,
  forgeCustomSite,
  captureForgeSource,
  type ForgeAgentTelemetryEvent,
  type ForgeSitePlan,
  type ForgeSourceCheckpoint,
  resolveForgeAllowedFiles,
  snapshotForgeSource,
  verifyAndEnforceForgeScope,
  type ForgeRunReport,
  type ForgeScopeVerifyResult,
  type ForgeSiteOptions,
} from "./code-forge";
export * from "./forge-b2b-pattern-library";
export * from "./forge-media-art-director";
export * from "./forge-site-governance";
import { createLocaleContext, createSiteContext } from "./compile/context";
import { buildNavigation } from "./compile/navigation";
import {
  applyPageBlockPresentations,
  orderAndFilterPageBlocks,
} from "./compile/layout";
import {
  applyPageBlockOverrides,
  buildDossierMediaLookup,
  resolveChromeOverrides,
} from "./compile/overrides";
import { applyLocaleBlockVariantOverrides } from "./compile/presentation";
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

/** 读取指定工作区 dossier/articles/articles.json 中的全部有效文章，缺失或损坏时安全返回空数组。 */
export function readWorkspaceArticles(root: string, slug: string): SiteArticle[] {
  if (!root || !slug) return [];
  const paths = resolveTenantWorkspacePaths(root, slug);
  const articlesFile = join(paths.dossierDir, "articles", "articles.json");
  if (!existsSync(articlesFile)) return [];
  try {
    const raw = JSON.parse(readFileSync(articlesFile, "utf-8")) as unknown;
    const list = Array.isArray(raw)
      ? raw
      : raw &&
          typeof raw === "object" &&
          Array.isArray((raw as { articles?: unknown }).articles)
        ? (raw as { articles: unknown[] }).articles
        : [];
    const valid: SiteArticle[] = [];
    for (const item of list) {
      const parsed = SiteArticleSchema.safeParse(item);
      if (parsed.success) {
        valid.push(parsed.data);
      }
    }
    return valid;
  } catch {
    return [];
  }
}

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

const SLEEP_BUFFER = new Int32Array(new SharedArrayBuffer(4));

function sleepSyncMs(ms: number): void {
  if (ms <= 0) return;
  Atomics.wait(SLEEP_BUFFER, 0, 0, ms);
}

/**
 * 跨进程原子文件锁：基于 `openSync(lockPath, "wx")` 串行化集群注册表写入，
 * 内置过期锁自愈、有界重试与 finally 强制清理，防止并发批量建站写坏 registry.json。
 */
export function withFleetRegistryLock<T>(
  platformDataRoot: string,
  fn: () => T,
  options?: { staleLockMs?: number; timeoutMs?: number; retryDelayMs?: number }
): T {
  mkdirSync(platformDataRoot, { recursive: true });
  const lockPath = join(platformDataRoot, ".registry.lock");
  const staleLockMs = options?.staleLockMs ?? 15_000;
  const timeoutMs = options?.timeoutMs ?? 10_000;
  const retryDelayMs = options?.retryDelayMs ?? 20;
  const deadline = Date.now() + timeoutMs;

  let acquired = false;
  while (!acquired) {
    try {
      const fd = openSync(lockPath, "wx");
      try {
        writeSync(
          fd,
          JSON.stringify({ pid: process.pid, acquiredAt: new Date().toISOString() }) + "\n"
        );
      } finally {
        closeSync(fd);
      }
      acquired = true;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException | undefined)?.code;
      // Windows 正在释放同名文件时，排他创建可能短暂返回 EPERM。只等待，不删除其他进程的锁。
      if (process.platform === "win32" && (code === "EPERM" || code === "EBUSY" || code === "EACCES")) {
        if (Date.now() >= deadline) throw error;
        sleepSyncMs(retryDelayMs + Math.floor(Math.random() * 10));
        continue;
      }
      if (code !== "EEXIST") throw error;
      if (Date.now() >= deadline) {
        throw new Error(`获取集群注册表并发文件锁超时（${timeoutMs}ms）：${lockPath}`);
      }
      try {
        const stat = statSync(lockPath);
        if (Date.now() - stat.mtimeMs > staleLockMs) {
          try {
            unlinkSync(lockPath);
          } catch {
            // 已被其他竞争进程释放
          }
          continue;
        }
      } catch {
        // 锁文件已释放，立即重试
        continue;
      }

      sleepSyncMs(retryDelayMs + Math.floor(Math.random() * 10));
    }
  }

  try {
    return fn();
  } finally {
    try {
      unlinkSync(lockPath);
    } catch {
      // 忽略清理竞争
    }
  }
}

/** 兼容 Windows 文件重命名瞬态占用的原子替换写入辅助函数。 */
function atomicWriteJsonFile(targetPath: string, payload: unknown): void {
  const uniqueSuffix = `${process.pid}.${Date.now()}.${randomBytes(4).toString("hex")}`;
  const pendingPath = `${targetPath}.${uniqueSuffix}.tmp`;
  writeFileSync(pendingPath, JSON.stringify(payload, null, 2), "utf-8");
  try {
    for (let attempt = 0; attempt < 6; attempt += 1) {
      try {
        renameSync(pendingPath, targetPath);
        return;
      } catch (error) {
        const code = (error as NodeJS.ErrnoException | undefined)?.code;
        if ((code === "EPERM" || code === "EACCES" || code === "EBUSY") && attempt < 5) {
          sleepSyncMs(15 * (attempt + 1));
          continue;
        }
        throw error;
      }
    }
  } catch (error) {
    try {
      if (existsSync(pendingPath)) unlinkSync(pendingPath);
    } catch {
      // 忽略临时文件清理失败
    }
    throw error;
  }
}

export class SiteGeneratorEngine {
  /** 将 EnterpriseDossier + TemplateBlueprint (+ 可选已发布文章) 编译为强校验的多语言整站 JSON 清单。 */
  compileSiteManifest(
    dossier: EnterpriseDossier,
    blueprint: TemplateBlueprint,
    articles: SiteArticle[] = []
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

    const site = createSiteContext(dossier, blueprint, articles);
    const { industry } = site;
    const navigation = buildNavigation(site);
    const pages = dossier.locales.flatMap((locale) => {
      const ctx = createLocaleContext(site, locale);
      const localePages = PAGE_COMPILERS.flatMap((compiler) => compiler.compile(ctx));
      orderAndFilterPageBlocks(localePages, blueprint, industry);
      for (const placement of blueprint.forgedSections ?? []) {
        const data = verifiedBlockData(dossier, placement.layout.binding, locale);
        if (!data) continue;
        for (const page of localePages) {
          if (page.pageType === placement.page) (page.forgedSections ??= []).push({ ...placement, data });
        }
      }
      if (blueprint.customBlocks?.length) {
        for (const page of localePages) {
          ctx.materializeCustomBlocks(page, blueprint.customBlocks);
        }
      }
      applyPageBlockPresentations(localePages, blueprint, industry, ctx.ui.eyebrows);
      if (blueprint.blockVariants && Object.keys(blueprint.blockVariants).length > 0) {
        for (const page of localePages) {
          applyLocaleBlockVariantOverrides(page.blocks, locale, blueprint.blockVariants);
        }
      }
      if (blueprint.blockOverrides && Object.keys(blueprint.blockOverrides).length > 0) {
        const mediaByPath = buildDossierMediaLookup(dossier, locale, ctx.brand);
        for (const page of localePages) {
          page.blocks = applyPageBlockOverrides(
            page.blocks,
            locale,
            blueprint.blockOverrides,
            { mediaByPath }
          );
        }
      }
      return localePages;
    });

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

    const chromeOverrides = resolveChromeOverrides(blueprint.chromeOverrides);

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
        ...(blueprint.designTokens.monoFont
          ? {
              monoFont:
                sanitizeFontName(blueprint.designTokens.monoFont) || "JetBrains Mono",
            }
          : {}),
      },
      ...(chromeOverrides ? { chromeOverrides } : {}),
      navigation,
      pages,
    });
  }

  /** 生成遵循 RULE-2026-001 与 RULE-2026-007 爬虫分流隔离规范的 robots.txt。 */
  generateRobotsTxt(
    site: CompiledTenantSite,
    policy?: Partial<BotCrawlPolicy>
  ): string {
    return generateCompliantRobotsTxt(site.domain, policy);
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
    derivedMediaDir?: string;
    compiledSite?: CompiledTenantSite;
    force?: boolean;
  }): MaterializeSiteResult {
    const {
      dossier,
      blueprint,
      siteDir,
      rawMediaDir,
      derivedMediaDir,
      force = false,
    } = params;
    if (existsSync(join(siteDir, "forge-locks.json"))) throw new Error("不能将标准母版写入源码定制工程");
    const site =
      params.compiledSite ?? this.compileSiteManifest(dossier, blueprint);
    const robotsTxt = this.generateRobotsTxt(site);
    const sitemapXml = this.generateSitemapXml(site);
    const llmsTxt = generateLlmsTxt(site, dossier);
    const specsCatalogJson = generateSpecsCatalogJson(site, dossier);
    const rssXml = generateRssFeedXml(site, dossier);

    const targetPublicMediaDir = join(siteDir, "public", "media");
    const targetDerivedDir = join(targetPublicMediaDir, "derived");
    mkdirSync(targetPublicMediaDir, { recursive: true });
    if (rawMediaDir && existsSync(rawMediaDir)) {
      if (resolve(rawMediaDir) !== resolve(targetPublicMediaDir)) {
        cpSync(rawMediaDir, targetPublicMediaDir, {
          recursive: true,
        });
      }
      const siblingDerivedDir = join(dirname(rawMediaDir), "derived");
      if (
        existsSync(siblingDerivedDir) &&
        resolve(siblingDerivedDir) !== resolve(targetDerivedDir)
      ) {
        mkdirSync(targetDerivedDir, { recursive: true });
        cpSync(siblingDerivedDir, targetDerivedDir, { recursive: true });
      }
    }
    // 预生成的多视口派生图同步至独立站 public/media/derived/，导出工程零 sharp 运行时依赖。
    if (
      derivedMediaDir &&
      existsSync(derivedMediaDir) &&
      resolve(derivedMediaDir) !== resolve(targetDerivedDir)
    ) {
      mkdirSync(targetDerivedDir, { recursive: true });
      cpSync(derivedMediaDir, targetDerivedDir, {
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
      llmsTxt,
      specsCatalogJson,
      rssXml,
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
    articles?: SiteArticle[];
  }): ProvisionWorkspaceResult {
    const {
      workspaceRoot,
      dossier,
      blueprint,
      forceTemplateSync = false,
    } = params;
    const paths = resolveTenantWorkspacePaths(workspaceRoot, dossier.tenantId);
    if (existsSync(join(paths.siteDir, "forge-locks.json")) || existsSync(join(paths.artifactsDir, "forge-candidate.json")))
      throw new Error("源码定制工程不得覆盖为标准站");
    const articles =
      params.articles ?? readWorkspaceArticles(workspaceRoot, dossier.tenantId);
    const site = this.compileSiteManifest(dossier, blueprint, articles);
    const platformDataRoot = join(workspaceRoot, "apps", "platform", "data");
    const registryPath = this.registerSiteInFleetRegistry(
      site,
      platformDataRoot
    );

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
    const articles = readWorkspaceArticles(workspaceRoot, dossier.tenantId);
    const site = this.compileSiteManifest(dossier, blueprint, articles);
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
    options: { force?: boolean; rawMediaDir?: string; derivedMediaDir?: string } = {}
  ): MaterializeSiteResult {
    const root = findSiteForgeRoot();
    const articles = readWorkspaceArticles(root, dossier.tenantId);
    const site = this.compileSiteManifest(dossier, blueprint, articles);
    const paths = resolveTenantWorkspacePaths(root, dossier.tenantId);
    const blockers = checkDelivery(dossier, site, paths);
    if (blockers.length) throw new Error("交付被阻止：" + blockers.join("；"));
    const workspaceDerivedDir = join(paths.sitePublicMediaDir, "derived");
    const derivedMediaDir =
      options.derivedMediaDir ??
      (existsSync(workspaceDerivedDir) ? workspaceDerivedDir : undefined);
    return this.materializeStandaloneSite({
      dossier,
      blueprint,
      siteDir: outputRepoDir,
      compiledSite: site,
      rawMediaDir: options.rawMediaDir ?? (existsSync(paths.rawMediaDir) ? paths.rawMediaDir : undefined),
      derivedMediaDir,
      force: options.force,
    });
  }

  /** 跨进程加锁原子更新集群域名注册表并拦截跨租户域名抢占。 */
  registerSiteInFleetRegistry(
    site: CompiledTenantSite,
    platformDataRoot: string
  ): string {
    return withFleetRegistryLock(platformDataRoot, () => {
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

      atomicWriteJsonFile(registryPath, registry);
      return registryPath;
    });
  }

  /** 跨进程加锁原子注销指定租户的集群域名注册记录。 */
  unregisterSiteFromFleetRegistry(
    tenantId: string,
    platformDataRoot: string
  ): string {
    return withFleetRegistryLock(platformDataRoot, () => {
      const registryPath = join(platformDataRoot, "registry.json");
      if (!existsSync(registryPath)) return registryPath;
      const registry = JSON.parse(readFileSync(registryPath, "utf-8")) as {
        updatedAt: string;
        tenants: Record<string, unknown>;
        hostnameMap: Record<string, string>;
      };
      delete registry.tenants[tenantId];
      for (const [hostname, owner] of Object.entries(registry.hostnameMap)) {
        if (owner === tenantId) delete registry.hostnameMap[hostname];
      }
      registry.updatedAt = new Date().toISOString();
      atomicWriteJsonFile(registryPath, registry);
      return registryPath;
    });
  }
}
