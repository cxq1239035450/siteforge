/**
 * @file 站点抓取与审计工具适配器
 * @description 从单页 HTML 提取视觉和结构信息，CLI 可显式读取本地 HTML 快照。
 */
import { existsSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fetchCrawlerPage, fetchPageStylesheets, type CrawlAttempt, type CrawlerPage } from "./crawler";
export { CrawlerBlockedError, detectChallengePage, getCrawlerStatus, publicLookup, publicPage as validateCrawlTarget } from "./crawler";
export type { CrawlAttempt, HubEngine } from "./crawler";
export { AgentError } from "./agent-error";
export {
  agentSupportsImages,
  getAgentCapabilityDiagnostics,
  getAgentStatus,
  probeAgentReadiness,
  isCodexCliProviderSelected,
  runAgentTask,
  type AgentCapabilityCheckItem,
  type AgentCapabilityDiagnostics,
  type AgentImageInput,
  type AgentReadinessProbeResult,
  type AgentResult,
  type AgentStatus,
} from "./agent";
export {
  AgyCliError,
  buildAgyArgs,
  buildAgyChildEnv,
  DEFAULT_AGY_MODEL,
  describeAgyFailure,
  formatAgyEngine,
  getAgyCliStatus,
  isAgyCliProviderSelected,
  parseAgyJsonOutput,
  probeAgyCli,
  resolveAgyBinary,
  runAgyCliTask,
  type AgyCliConfig,
  type AgyImageInput,
} from "./agy-cli";
export {
  buildAgyForgeArgs,
  runAgyWorkspaceForge,
  type AgyEffortLevel,
  type AgyForgeOptions,
  type AgyForgeResult,
} from "./agy-forge";
export {
  CodexCliError, buildCodexArgs, getCodexCliStatus, probeCodexCli, runCodexCliTask, type CodexImageInput,
} from "./codex-cli";
export {
  buildCodexForgeArgs, runCodexWorkspaceForge, type CodexForgeOptions, type CodexForgeResult,
} from "./codex-forge";
export {
  DEFAULT_IMAGE_MODEL_VERSION,
  DEFAULT_IMAGE_SERVICE_MAX_CALLS_PER_SITE,
  DEFAULT_IMAGE_SERVICE_MAX_COST_USD_PER_SITE,
  DEFAULT_IMAGE_SERVICE_TIMEOUT_MS,
  FALLBACK_CHAIN_ORDER,
  FORBIDDEN_REDRAW_TARGETS,
  ILLUSTRATION_LABELS,
  IMAGE_SERVICE_CACHE_FILENAME,
  ImageServiceAdapter,
  ImageServiceError,
  assertTenantAssetId,
  assertTenantAssetPath,
  buildReshootSpec,
  computeImageTaskKey,
  createDefaultImageServiceAdapter,
  isExternalImageCallPermitted,
  isStaleBuildResult,
  resolveMediaFallback,
  sanitizeExternalImagePayload,
  sha256Hex,
  validateCutoutQuality,
  type CutoutQualityMetrics,
  type CutoutValidationResult,
  type FallbackChainOptions,
  type FallbackDecision,
  type ForbiddenRedrawTarget,
  type ImageEditKind,
  type ImageEditRequest,
  type ImageEditResult,
  type ImageEvidenceKind,
  type ImageFallbackStrategy,
  type ImageGenerateRequest,
  type ImageGenerateResult,
  type ImagePrivacyMode,
  type ImageProviderTransport,
  type ImageServiceAdapterOptions,
  type ImageServiceBudgetConfig,
  type ImageServiceErrorCode,
  type ImageServicePrivacyConfig,
  type ImageSubjectKind,
  type ImageTaskKeyInput,
  type LocalCompositeInput,
  type LocalCompositeOutput,
  type LocalForegroundCompositor,
  type ProviderBackgroundResponse,
  type ProviderGenerateResponse,
  type ReshootSpec,
  type SanitizedExternalEditPayload,
  type SanitizedExternalGeneratePayload,
  type SiteBudgetStatus,
} from "./image-service";

export interface FirecrawlScrapeResult {
  url: string;
  mode: CrawlerPage["mode"] | "local-file";
  batchId?: string;
  /** Hub 模式下实际取得页面的引擎。 */
  engine?: CrawlerPage["engine"];
  /** Hub 模式下各引擎的尝试记录。 */
  attempts?: CrawlAttempt[];
  rawHtml: string;
  sitemapUrls: string[];
  detectedTokens: {
    primaryColor: string;
    accentColor: string;
    fonts: string[];
  };
  domSections: Array<{
    selectorHint: string;
    heading: string;
  }>;
  /** 外链样式表的 CSS 文本，仅网页抓取入口会下载。 */
  stylesheets?: string[];
  /** 页面引用的样式表地址（含只记录不下载的字体样式表）。 */
  stylesheetUrls?: string[];
}

/** 后台 API 使用此入口，不检查或读取本地路径。 */
export async function extractWebPage(url: string): Promise<FirecrawlScrapeResult> {
  return new FirecrawlAdapter().extractWebPage(url);
}

/** 复用同一解析逻辑处理网页及 CLI 的离线样本。 */
export class FirecrawlAdapter {
  constructor(private readonly endpoint?: string) {}

  /** 只对公开的 HTTP(S) 页面执行爬虫任务，随后附加下载外链样式表供配色分析。 */
  async extractWebPage(url: string): Promise<FirecrawlScrapeResult> {
    const page = await fetchCrawlerPage(url, this.endpoint);
    const parsed = this.parseRawHtml(page.url, page.rawHtml, page.mode);
    if (page.batchId) parsed.batchId = page.batchId;
    if (page.engine) parsed.engine = page.engine;
    if (page.attempts?.length) parsed.attempts = page.attempts;
    if (page.links.length) parsed.sitemapUrls = [...new Set(page.links)];
    const sheets = await fetchPageStylesheets(page.rawHtml, page.url);
    if (sheets.urls.length) {
      parsed.stylesheetUrls = sheets.urls;
      parsed.stylesheets = sheets.texts;
    }
    return parsed;
  }

  /** CLI 专用，保留本地 HTML 文件输入。 */
  async extractSiteStructure(urlOrFilePath: string): Promise<FirecrawlScrapeResult> {
    if (/^https?:\/\//i.test(urlOrFilePath.trim())) return this.extractWebPage(urlOrFilePath);
    if (!/\.(?:x?html?)$/i.test(urlOrFilePath) || !existsSync(urlOrFilePath)) {
      throw new Error("请提供完整网页网址或已有的本地 HTML 文件。");
    }
    return this.parseRawHtml(urlOrFilePath, readFileSync(urlOrFilePath, "utf8"), "local-file");
  }

  /** 保留单页分析结果供蓝图和审计使用。 */
  private parseRawHtml(
    source: string,
    rawHtml: string,
    mode: FirecrawlScrapeResult["mode"]
  ): FirecrawlScrapeResult {
    const primaryMatch =
      rawHtml.match(/<meta[^>]+name=["']theme-color["'][^>]+content=["'](#[0-9a-fA-F]{3,8})["']/i) ??
      rawHtml.match(/--primary(?:-color)?:\s*(#[0-9a-fA-F]{3,8})/i);
    const accentMatch = rawHtml.match(/--accent(?:-color)?:\s*(#[0-9a-fA-F]{3,8})/i);

    const fontMatches = Array.from(
      rawHtml.matchAll(/font-family:\s*['"]?([A-Za-z0-9\s-]+)['"]?/gi)
    )
      .map((m) => m[1].trim())
      .filter((f) => f.length > 1 && f.length < 32);

    const hrefMatches = Array.from(
      rawHtml.matchAll(/<a[^>]+href=["']([^"'#]+)["']/gi)
    ).map((m) => m[1]);

    const domSections: Array<{ selectorHint: string; heading: string }> = [];
    const secRegex =
      /<(section|main|article|footer)([^>]*)>([\s\S]*?)<\/\1>/gi;
    let m: RegExpExecArray | null;
    while ((m = secRegex.exec(rawHtml)) !== null) {
      const attrs = m[2] ?? "";
      const body = m[3] ?? "";
      const idOrClass =
        attrs.match(/(?:id|class)=["']([^"']+)["']/i)?.[1] ?? m[1];
      const h =
        body
          .match(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/i)?.[1]
          ?.replace(/<[^>]+>/g, "")
          .trim() ?? "";
      domSections.push({ selectorHint: idOrClass, heading: h });
    }

    return {
      url: source,
      mode,
      rawHtml,
      sitemapUrls: [...new Set(hrefMatches)].slice(0, 50),
      detectedTokens: {
        primaryColor: primaryMatch?.[1] ?? "#0F172A",
        accentColor: accentMatch?.[1] ?? "#2563EB",
        fonts: fontMatches.length > 0 ? [...new Set(fontMatches)].slice(0, 3) : ["Geist", "Inter"],
      },
      domSections,
    };
  }
}

export interface SiteOneCrawlSummary {
  targetUrl: string;
  engineUsed: "siteone-rust-cli" | "native-link-inspector";
  scannedPages: number;
  brokenLinks: Array<{ source: string; target: string; status: number }>;
  redirectChains: Array<{ chain: string[]; hops: number }>;
  missingCanonicals: string[];
  brokenHreflangPairs: string[];
}

export class SiteOneCrawlerAdapter {
  buildCliCommand(targetUrl: string, outputJsonPath: string): string {
    return `crawler --url=${targetUrl} --output=json --output-json-file=${outputJsonPath} --workers=8`;
  }

  hasBinaryInstalled(): boolean {
    const check = spawnSync(process.platform === "win32" ? "where" : "which", ["crawler"], {
      stdio: "ignore",
    });
    return check.status === 0;
  }

  /**
   * 对内存中已编译页面列表或线上页面 HTML 集合执行等价的链接、Canonical、双向 Hreflang 闭环巡检
   */
  inspectPagesOffline(
    domain: string,
    pages: Array<{
      route: string;
      canonicalUrl: string;
      alternates: Record<string, string>;
      internalHrefs: string[];
    }>
  ): SiteOneCrawlSummary {
    const base = domain.replace(/\/$/, "");
    const knownRoutes = new Set(pages.map((p) => p.route));
    const pageByFullUrl = new Map(
      pages.map((p) => [`${base}${p.route}`, p])
    );

    const brokenLinks: SiteOneCrawlSummary["brokenLinks"] = [];
    const missingCanonicals: string[] = [];
    const brokenHreflangPairs: string[] = [];

    for (const page of pages) {
      if (!page.canonicalUrl || !page.canonicalUrl.startsWith(base)) {
        missingCanonicals.push(page.route);
      }

      // 校验双向自引用 hreflang + x-default
      const altValues = Object.values(page.alternates);
      if (!altValues.includes(`${base}${page.route}`)) {
        brokenHreflangPairs.push(`${page.route} (missing self-referencing hreflang)`);
      }
      if (!page.alternates["x-default"]) {
        brokenHreflangPairs.push(`${page.route} (missing x-default alternate)`);
      }
      for (const [lang, targetUrl] of Object.entries(page.alternates)) {
        if (lang === "x-default") continue;
        const targetPage = pageByFullUrl.get(targetUrl);
        if (!targetPage) {
          brokenHreflangPairs.push(`${page.route} -> ${lang}:${targetUrl} (target 404)`);
        } else if (!Object.values(targetPage.alternates).includes(`${base}${page.route}`)) {
          brokenHreflangPairs.push(`${page.route} <-> ${targetPage.route} (missing return hreflang)`);
        }
      }

      // 校验站内死链
      for (const href of page.internalHrefs) {
        if (!href.startsWith("/")) continue;
        const cleanPath = href.split(/[?#]/)[0];
        if (cleanPath.startsWith("/api/")) continue;
        if (!knownRoutes.has(cleanPath)) {
          brokenLinks.push({ source: page.route, target: cleanPath, status: 404 });
        }
      }
    }

    return {
      targetUrl: domain,
      engineUsed: "native-link-inspector",
      scannedPages: pages.length,
      brokenLinks,
      redirectChains: [],
      missingCanonicals,
      brokenHreflangPairs,
    };
  }
}

export interface UnlighthouseSiteSummary {
  targetUrl: string;
  routesAudited: number;
  averages: {
    performance: number;
    seo: number;
    accessibility: number;
    bestPractices: number;
  };
  lcpViolations: Array<{ route: string; lcpMs: number }>;
}

export class UnlighthouseAdapter {
  buildCiCommand(targetUrl: string): string {
    return `npx unlighthouse-ci --site ${targetUrl} --reporter jsonExpanded --build-static`;
  }

  parseReportJson(reportJsonPath: string, targetUrl: string): UnlighthouseSiteSummary | null {
    if (!existsSync(reportJsonPath)) return null;
    const raw = JSON.parse(readFileSync(reportJsonPath, "utf-8")) as {
      routes?: Array<{
        path: string;
        score?: {
          performance?: number;
          seo?: number;
          accessibility?: number;
          "best-practices"?: number;
        };
        audits?: { "largest-contentful-paint"?: { numericValue?: number } };
      }>;
    };
    const routes = raw.routes ?? [];
    if (routes.length === 0) return null;

    let perf = 0;
    let seo = 0;
    let a11y = 0;
    let bp = 0;
    const lcpViolations: Array<{ route: string; lcpMs: number }> = [];

    for (const r of routes) {
      perf += (r.score?.performance ?? 0) * 100;
      seo += (r.score?.seo ?? 0) * 100;
      a11y += (r.score?.accessibility ?? 0) * 100;
      bp += (r.score?.["best-practices"] ?? 0) * 100;
      const lcp = r.audits?.["largest-contentful-paint"]?.numericValue ?? 0;
      if (lcp > 2500) {
        lcpViolations.push({ route: r.path, lcpMs: Math.round(lcp) });
      }
    }

    return {
      targetUrl,
      routesAudited: routes.length,
      averages: {
        performance: Math.round(perf / routes.length),
        seo: Math.round(seo / routes.length),
        accessibility: Math.round(a11y / routes.length),
        bestPractices: Math.round(bp / routes.length),
      },
      lcpViolations,
    };
  }
}
