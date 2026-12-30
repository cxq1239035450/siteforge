import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  EnterpriseDossierSchema,
  type CompiledPage,
  type CompiledTenantSite,
  type EnterpriseDossier,
} from "@siteforge/contracts";
import {
  SiteGeneratorEngine,
  generateCompliantRobotsTxt,
  generateLlmsTxt,
  generateRssFeedXml,
  generateSpecsCatalogJson,
  resolveTenantWorkspacePaths,
} from "@siteforge/generator";
import { IngestorEngine } from "@siteforge/ingestor";
import {
  SEO_EIGHT_LAYER_SPECS,
  analyzeSiteStructure,
  evaluateEightLayerSeoGeo,
  evaluateRobotsComplianceRules,
  resolveSiteLifecycleState,
} from "@siteforge/seo-geo";
import {
  authenticateAccount,
  createTenantSubAccount,
  deleteTenantSubAccount,
} from "../apps/platform/src/lib/admin-auth";
import {
  classifyUserAgent,
  getSiteAnalyticsDashboard,
  readSiteSeoPolicy,
  recordSiteCrawlerHit,
  rollbackSiteRobotsPolicy,
  updateSiteSeoPolicy,
} from "../apps/platform/src/lib/site-analytics";
import {
  handleInquiry,
  resolveInquiryAttribution,
} from "../apps/platform/src/lib/handle-inquiry";
import {
  GET as getAnalyticsRoute,
  PATCH as patchAnalyticsRoute,
  POST as postAnalyticsRoute,
} from "../apps/platform/src/app/api/admin/sites/[slug]/analytics/route";
import { normalizeAdminRoute } from "../apps/platform/src/admin/SiteForgeAdminApp";

/** 加载内置测试租户档案并编译为完整站点清单，供八层评测与拓扑用例复用。 */
async function buildCompiledFixture(): Promise<{
  dossier: EnterpriseDossier;
  site: CompiledTenantSite;
}> {
  const dossier = EnterpriseDossierSchema.parse(
    JSON.parse(
      readFileSync(
        resolve("tests/fixtures/workspaces/demo-industrial/dossier/dossier.json"),
        "utf-8"
      )
    )
  );
  const blueprint = await new IngestorEngine().buildTemplateBlueprint({});
  const site = new SiteGeneratorEngine().compileSiteManifest(dossier, blueprint);
  return { dossier, site };
}

/** 构造携带可选鉴权令牌的 NextRequest 模拟对象。 */
function makeRouteRequest(
  url: string,
  options: { method?: string; token?: string; body?: unknown; headers?: Record<string, string> } = {}
): NextRequest {
  const headers: Record<string, string> = { ...(options.headers ?? {}) };
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  if (options.body !== undefined && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }
  return new Request(url, {
    method: options.method ?? "GET",
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  }) as unknown as NextRequest;
}

describe("1. L1–L8 8-Layer GEO & SEO Evaluator + RULE-2026-001/007", () => {
  it("enforces exact 8-layer weights summing to 100% and accurate weighted score math", async () => {
    const weights = SEO_EIGHT_LAYER_SPECS.map((spec) => [spec.id, spec.weight]);
    expect(weights).toEqual([
      ["L1", 12],
      ["L2", 12],
      ["L3", 10],
      ["L4", 20],
      ["L5", 12],
      ["L6", 10],
      ["L7", 12],
      ["L8", 12],
    ]);
    const weightSum = SEO_EIGHT_LAYER_SPECS.reduce((acc, s) => acc + s.weight, 0);
    expect(weightSum).toBe(100);

    const { dossier, site } = await buildCompiledFixture();
    const generator = new SiteGeneratorEngine();
    const robotsTxt = generateCompliantRobotsTxt(site.domain);
    const llmsTxt = generateLlmsTxt(site, dossier);
    const specsCatalogJson = generateSpecsCatalogJson(site, dossier);
    const sitemapXml = generator.generateSitemapXml(site);
    const rssXml = generateRssFeedXml(site, dossier);

    const report = evaluateEightLayerSeoGeo({
      site,
      dossier,
      robotsTxt,
      llmsTxt,
      specsCatalogJson,
      sitemapXml,
      rssXml,
      domainCreatedAt: new Date(Date.now() - 20 * 86_400_000).toISOString(),
    });

    expect(report.layers).toHaveLength(8);
    expect(report.layers.reduce((sum, l) => sum + l.weight, 0)).toBe(100);

    const expectedWeighted = Math.round(
      report.layers.reduce((sum, l) => sum + (l.score * l.weight) / 100, 0)
    );
    expect(report.weightedScore).toBe(expectedWeighted);
    expect(report.probes.length).toBeGreaterThanOrEqual(45);
    expect(report.probes.find(probe => probe.id === "L1_title")?.coverage).toMatchObject({ checked: site.pages.length, unit: "page" });
    expect(report.probes.find(probe => probe.id === "L8_form_exists")?.coverage?.unit).toBe("form");
    for (const probe of report.probes) {
      if (probe.coverage) expect(probe.coverage.passed).toBeLessThanOrEqual(probe.coverage.checked);
    }

    const rule001 = report.activeRules.find((r) => r.id === "RULE-2026-001");
    const rule007 = report.activeRules.find((r) => r.id === "RULE-2026-007");
    expect(rule001?.status).toBe("compliant");
    expect(rule007?.status).toBe("compliant");
  });

  it("validates RULE-2026-001 (Googlebot vs Google-Extended separation) and catches violations", () => {
    const compliant = generateCompliantRobotsTxt("https://example.com");
    const okResult = evaluateRobotsComplianceRules(compliant);
    expect(okResult.rule001Ok).toBe(true);
    expect(okResult.activeRules.find((r) => r.id === "RULE-2026-001")?.status).toBe("compliant");

    const conflatedGooglebotBlocked = [
      "User-agent: Googlebot",
      "Disallow: /",
      "User-agent: Google-Extended",
      "Disallow: /",
      "Sitemap: https://example.com/sitemap.xml",
    ].join("\n");
    const blockedRes = evaluateRobotsComplianceRules(conflatedGooglebotBlocked);
    expect(blockedRes.rule001Ok).toBe(false);
    expect(blockedRes.activeRules.find((r) => r.id === "RULE-2026-001")?.status).toBe("violation");
  });

  it("validates RULE-2026-007 (OpenAI 4-way split) and catches wildcard Disallow blocking OAI-AdsBot or OAI-SearchBot", () => {
    const wildcardTrap = [
      "User-agent: *",
      "Disallow: /",
      "User-agent: Googlebot",
      "Allow: /",
      "User-agent: Google-Extended",
      "Disallow: /",
      "User-agent: OAI-SearchBot",
      "Allow: /",
      "User-agent: GPTBot",
      "Disallow: /",
      "Sitemap: https://example.com/sitemap.xml",
    ].join("\n");
    const trapRes = evaluateRobotsComplianceRules(wildcardTrap);
    expect(trapRes.hasWildcardRootDisallow).toBe(true);
    expect(trapRes.rule007Ok).toBe(false);
    expect(trapRes.activeRules.find((r) => r.id === "RULE-2026-007")?.status).toBe("violation");

    const searchBlocked = [
      "User-agent: *",
      "Allow: /",
      "User-agent: OAI-SearchBot",
      "Disallow: /",
      "User-agent: ChatGPT-User",
      "Allow: /",
      "User-agent: OAI-AdsBot",
      "Allow: /",
      "User-agent: GPTBot",
      "Disallow: /",
      "Sitemap: https://example.com/sitemap.xml",
    ].join("\n");
    const searchBlockedRes = evaluateRobotsComplianceRules(searchBlocked);
    expect(searchBlockedRes.rule007Ok).toBe(false);
    expect(searchBlockedRes.activeRules.find((r) => r.id === "RULE-2026-007")?.status).toBe(
      "violation"
    );
  });
});

describe("2. Site Structure Topology Analyzer (BFS, Orphans, Hreflang, Canonical, Weak Anchors)", () => {
  it("computes BFS depth, detects orphan/deep pages, hreflang reciprocity, canonical self-ref, and weak anchors", async () => {
    const { dossier, site } = await buildCompiledFixture();
    const healthyRobots = generateCompliantRobotsTxt(site.domain);
    const baseline = analyzeSiteStructure(site, dossier, healthyRobots);

    expect(baseline.totalPages).toBe(site.pages.length);
    expect(baseline.maxDepth).toBeLessThanOrEqual(3);
    expect(baseline.orphanPages).toEqual([]);
    expect(baseline.canonicalSelfRefRate).toBe(1);
    expect(baseline.hreflangReciprocalRate).toBeGreaterThanOrEqual(0.9);
    expect(baseline.facetedGuardActive).toBe(true);

    // 注入孤岛页、深度 > 3 的链路、错误 canonical、单向 hreflang 以及水词锚文本
    const mutated = structuredClone(site);
    const locale = mutated.defaultLocale;
    const baseDomain = mutated.domain.replace(/\/$/, "");
    const makeSyntheticPage = (
      route: string,
      opts: {
        canonical?: string;
        alternates?: Record<string, string>;
        linkHref?: string;
        linkLabel?: string;
      } = {}
    ): CompiledPage => ({
      route,
      locale,
      pageType: "solution",
      title: `Page ${route}`,
      description: `Technical page for ${route}`,
      canonical: opts.canonical ?? `${baseDomain}${route}`,
      alternates: opts.alternates ?? { [locale]: `${baseDomain}${route}` },
      jsonLd: [],
      blocks: [
        {
          id: `hero-${route}`,
          blockType: "EnterpriseHeroBlock",
          props: {
            headline: `Heading ${route}`,
            subheadline: "Detailed industrial specification content with quantitative verification.",
            primaryCtaHref: opts.linkHref ?? `/${locale}`,
            primaryCtaLabel: opts.linkLabel ?? "View Details",
          },
        },
      ],
    });

    const homePage = mutated.pages.find((p) => p.route === `/${locale}`);
    expect(homePage).toBeDefined();
    homePage!.blocks.push({
      id: "chain-entry",
      blockType: "RichTextBlock",
      props: {
        heading: "Technical Chain",
        body: "See technical chain.",
        ctaHref: `/${locale}/chain-1`,
        ctaLabel: "Read More",
      },
    });

    mutated.pages.push(
      makeSyntheticPage(`/${locale}/chain-1`, { linkHref: `/${locale}/chain-2`, linkLabel: "Read More" }),
      makeSyntheticPage(`/${locale}/chain-2`, { linkHref: `/${locale}/chain-3`, linkLabel: "View More" }),
      makeSyntheticPage(`/${locale}/chain-3`, { linkHref: `/${locale}/chain-4`, linkLabel: "Click Here" }),
      makeSyntheticPage(`/${locale}/chain-4`, {
        canonical: `${baseDomain}/${locale}/wrong-canonical`,
        alternates: { [locale]: `${baseDomain}/${locale}/chain-4`, de: `${baseDomain}/de/nonexistent` },
      }),
      makeSyntheticPage(`/${locale}/hidden-orphan`)
    );

    const report = analyzeSiteStructure(mutated, dossier, healthyRobots);
    expect(report.orphanPages).toContain(`/${locale}/hidden-orphan`);
    expect(report.nodes.find((n) => n.path === `/${locale}/hidden-orphan`)?.isOrphan).toBe(true);
    expect(report.deepPages).toContain(`/${locale}/chain-4`);
    expect(report.maxDepth).toBeGreaterThanOrEqual(4);
    expect(report.canonicalSelfRefRate).toBeLessThan(1);
    expect(report.hreflangReciprocalRate).toBeLessThan(1);
    expect(report.weakAnchorRatio).toBeGreaterThan(0);
  });
});

describe("3. 5-Stage Lifecycle State Machine (L1_COLD_START -> L5_RECOVERY)", () => {
  it("resolves all 5 stages with monotonic IndexNow quotas and stage redlines", () => {
    const daysAgo = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();

    const l1 = resolveSiteLifecycleState({ totalPages: 24, domainCreatedAt: daysAgo(12), weightedScore: 80 });
    const l2 = resolveSiteLifecycleState({ totalPages: 40, domainCreatedAt: daysAgo(90), weightedScore: 82 });
    const l3 = resolveSiteLifecycleState({ totalPages: 60, domainCreatedAt: daysAgo(240), weightedScore: 86 });
    const l4 = resolveSiteLifecycleState({ totalPages: 80, domainCreatedAt: daysAgo(450), weightedScore: 92 });
    const l5Auto = resolveSiteLifecycleState({ totalPages: 50, domainCreatedAt: daysAgo(120), weightedScore: 48 });
    const l5Override = resolveSiteLifecycleState({
      totalPages: 50,
      domainCreatedAt: daysAgo(10),
      weightedScore: 90,
      lifecycleOverride: "L5_RECOVERY",
      pushedToday: 2,
    });

    expect(l1.stage).toBe("L1_COLD_START");
    expect(l2.stage).toBe("L2_CLIMB");
    expect(l3.stage).toBe("L3_AUTHORITY");
    expect(l4.stage).toBe("L4_MATURE");
    expect(l5Auto.stage).toBe("L5_RECOVERY");
    expect(l5Override.stage).toBe("L5_RECOVERY");
    expect(l5Override.indexNowQuota.pushedToday).toBe(2);

    // 配额随成长阶段递进，急救期严格限流
    expect(l1.indexNowQuota.dailyMax).toBeLessThan(l2.indexNowQuota.dailyMax);
    expect(l2.indexNowQuota.dailyMax).toBeLessThan(l3.indexNowQuota.dailyMax);
    expect(l3.indexNowQuota.dailyMax).toBeLessThan(l4.indexNowQuota.dailyMax);
    expect(l5Auto.indexNowQuota.dailyMax).toBeLessThan(l1.indexNowQuota.dailyMax);

    for (const st of [l1, l2, l3, l4, l5Auto]) {
      expect(st.forbiddenRedlines.length).toBeGreaterThanOrEqual(3);
      expect(st.graduationCriteria.length).toBeGreaterThanOrEqual(3);
    }
  });
});

describe("4. Compliant Machine Endpoints Generators", () => {
  it("generates RULE-2026-001/007 robots.txt, llms.txt with exclusions, specs-catalog.json, and RSS 2.0 XML", async () => {
    const { dossier, site } = await buildCompiledFixture();
    const enrichedDossier: EnterpriseDossier = {
      ...dossier,
      negativeScopeExclusions: [
        "We do not supply consumer household appliances or retail single-piece dropshipping.",
      ],
    };

    const robotsDefault = generateCompliantRobotsTxt(site.domain);
    expect(robotsDefault).toContain("User-agent: Googlebot\nAllow: /");
    expect(robotsDefault).toContain("User-agent: Google-Extended\nDisallow: /");
    expect(robotsDefault).toContain("User-agent: OAI-SearchBot\nAllow: /");
    expect(robotsDefault).toContain("User-agent: ChatGPT-User\nAllow: /");
    expect(robotsDefault).toContain("User-agent: OAI-AdsBot\nAllow: /");
    expect(robotsDefault).toContain("User-agent: GPTBot\nDisallow: /");
    expect(robotsDefault).toContain("User-agent: PerplexityBot\nAllow: /");
    expect(robotsDefault).toContain("User-agent: Claude-SearchBot\nAllow: /");
    expect(robotsDefault).toContain("Disallow: /*sort_by*");
    expect(robotsDefault).toContain("Disallow: /*filter*&*filter*");
    expect(robotsDefault).toContain(`Sitemap: ${site.domain.replace(/\/$/, "")}/sitemap.xml`);
    expect(robotsDefault).not.toMatch(/Sitemap:.*rss\.xml/i);

    const robotsAllowTraining = generateCompliantRobotsTxt(site.domain, {
      allowGoogleExtended: true,
      allowGptBot: true,
    });
    expect(robotsAllowTraining).toContain("User-agent: Google-Extended\nAllow: /");
    expect(robotsAllowTraining).toContain("User-agent: GPTBot\nAllow: /");
    expect(robotsAllowTraining).toContain("User-agent: OAI-SearchBot\nAllow: /");
    expect(robotsAllowTraining).toContain("User-agent: OAI-AdsBot\nAllow: /");

    const llms = generateLlmsTxt(site, enrichedDossier);
    expect(llms).toContain("## Core Verified Facts");
    expect(llms).toContain("## Verified Product Catalog");
    expect(llms).toContain("## Explicit Exclusions (What We Do NOT Do)");
    expect(llms).toContain("We do not supply consumer household appliances");

    const catalogRaw = generateSpecsCatalogJson(site, enrichedDossier);
    const catalog = JSON.parse(catalogRaw) as {
      schemaVersion: string;
      tenantId: string;
      products: Array<{ slug: string; specs: unknown[] }>;
    };
    expect(catalog.schemaVersion).toBeTruthy();
    expect(catalog.tenantId).toBe(site.tenantId);
    expect(catalog.products.length).toBe(enrichedDossier.products.length);

    const rss = generateRssFeedXml(site, enrichedDossier);
    expect(rss).toContain("<rss version=\"2.0\"");
    expect(rss).toContain("<channel>");
    expect(rss).toContain("<item>");
  });
});

describe("5. Real Bot Telemetry, Policy Store, Inquiry AI Attribution & Auth Boundary", () => {
  let root: string;
  let adminToken: string;
  let tenantToken: string;
  let tenantAccountId: string;
  const assignedSlug = "demo-industrial";
  const unassignedSlug = "other-restricted-site";

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "sf-l8-telemetry-"));
    vi.stubEnv("SITEFORGE_ROOT", root);
    vi.stubEnv("SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD", "qa-admin-pass-2026");

    const assignedPaths = resolveTenantWorkspacePaths(root, assignedSlug);
    cpSync(
      resolve("tests/fixtures/workspaces", assignedSlug),
      assignedPaths.workspaceDir,
      { recursive: true }
    );
    const otherPaths = resolveTenantWorkspacePaths(root, unassignedSlug);
    cpSync(
      resolve("tests/fixtures/workspaces", assignedSlug),
      otherPaths.workspaceDir,
      { recursive: true }
    );

    const adminLogin = authenticateAccount("admin", "qa-admin-pass-2026");
    adminToken = adminLogin.access_token;

    const createdTenant = createTenantSubAccount({
      username: "qa_l8_tenant",
      display_name: "QA L8 Tenant",
      password: "TenantPassword#2026",
      assigned_sites: [assignedSlug],
    });
    tenantAccountId = createdTenant.id;
    tenantToken = authenticateAccount("qa_l8_tenant", "TenantPassword#2026").access_token;
  });

  afterAll(() => {
    if (tenantAccountId) {
      try {
        deleteTenantSubAccount(tenantAccountId);
      } catch {
        // 清理临时目录前忽略账号删除异常
      }
    }
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  });

  it("classifies all 3 bot tiers + OpenAI 4-way bots + human traffic accurately", () => {
    expect(classifyUserAgent("Mozilla/5.0 (compatible; Googlebot/2.1)")).toEqual({
      bot: "Googlebot",
      tier: "search_citation",
    });
    expect(classifyUserAgent("Mozilla/5.0 (compatible; Bingbot/2.0)")).toEqual({
      bot: "Bingbot",
      tier: "search_citation",
    });
    expect(classifyUserAgent("OAI-SearchBot/1.4 (+https://openai.com/searchbot)")).toEqual({
      bot: "OAI-SearchBot",
      tier: "search_citation",
    });
    expect(classifyUserAgent("PerplexityBot/1.0")).toEqual({
      bot: "PerplexityBot",
      tier: "search_citation",
    });
    expect(classifyUserAgent("Claude-SearchBot/1.0")).toEqual({
      bot: "Claude-SearchBot",
      tier: "search_citation",
    });
    expect(classifyUserAgent("ChatGPT-User/1.0")).toEqual({
      bot: "ChatGPT-User",
      tier: "openai_live_ads",
    });
    expect(classifyUserAgent("OAI-AdsBot/1.0")).toEqual({
      bot: "OAI-AdsBot",
      tier: "openai_live_ads",
    });
    expect(classifyUserAgent("GPTBot/1.2")).toEqual({
      bot: "GPTBot",
      tier: "ai_training",
    });
    expect(classifyUserAgent("Google-Extended/1.0")).toEqual({
      bot: "Google-Extended",
      tier: "ai_training",
    });
    expect(classifyUserAgent("ClaudeBot/1.0")).toEqual({
      bot: "ClaudeBot",
      tier: "ai_training",
    });
    expect(classifyUserAgent("Applebot-Extended/1.0")).toEqual({
      bot: "Applebot-Extended",
      tier: "ai_training",
    });
    expect(classifyUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0")).toEqual({
      bot: "Browser / Direct",
      tier: "human",
    });
  });

  it("records daily crawler hits, 48h event log, PATCH bot policy with lastRobotsSnapshot & rollback, and inquiry ai_source", async () => {
    recordSiteCrawlerHit(assignedSlug, {
      userAgent: "OAI-SearchBot/1.4",
      path: `/sites/${assignedSlug}/en`,
      status: 200,
      ttfbMs: 42,
      source: "live_traffic",
    });
    recordSiteCrawlerHit(assignedSlug, {
      userAgent: "OAI-AdsBot/1.0",
      path: `/sites/${assignedSlug}/robots.txt`,
      status: 200,
      ttfbMs: 18,
      source: "live_traffic",
    });
    recordSiteCrawlerHit(assignedSlug, {
      userAgent: "GPTBot/1.2",
      path: `/sites/${assignedSlug}/en`,
      status: 200,
      ttfbMs: 30,
      source: "live_traffic",
    });
    recordSiteCrawlerHit(assignedSlug, {
      userAgent: "Mozilla/5.0 Chrome/131.0",
      path: `/sites/${assignedSlug}/en`,
      status: 200,
      ttfbMs: 50,
      source: "live_traffic",
    });

    const analyticsFile = join(
      resolveTenantWorkspacePaths(root, assignedSlug).dossierDir,
      "analytics",
      "daily-crawler.json"
    );
    expect(existsSync(analyticsFile)).toBe(true);

    const dashboardBefore = await getSiteAnalyticsDashboard(assignedSlug, 7);
    const todayBucket = dashboardBefore.dailyCrawlers[dashboardBefore.dailyCrawlers.length - 1];
    expect(todayBucket.totalHits).toBeGreaterThanOrEqual(4);
    expect(todayBucket.searchCitationHits).toBeGreaterThanOrEqual(1);
    expect(todayBucket.openaiLiveAdsHits).toBeGreaterThanOrEqual(1);
    expect(todayBucket.aiTrainingHits).toBeGreaterThanOrEqual(1);
    expect(todayBucket.humanHits).toBeGreaterThanOrEqual(1);
    expect(todayBucket.byBot["OAI-SearchBot"]).toBeGreaterThanOrEqual(1);
    expect(dashboardBefore.recentBotEvents.length).toBeGreaterThanOrEqual(4);

    // PATCH 策略并验证保留 lastRobotsSnapshot + 一键回滚
    expect(readSiteSeoPolicy(assignedSlug).botPolicy.allowGptBot).toBe(false);
    const updated = await updateSiteSeoPolicy(
      assignedSlug,
      "admin",
      {
        allow_gpt_bot: true,
        allow_google_extended: true,
        negative_scope_exclusions: ["No consumer retail fulfillment."],
      },
      7
    );
    expect(updated.botPolicy.allowGptBot).toBe(true);
    expect(updated.botPolicy.allowGoogleExtended).toBe(true);
    expect(updated.botPolicy.oaiSearchBotAllowed).toBe(true);
    expect(updated.botPolicy.oaiAdsBotAllowed).toBe(true);
    expect(updated.botPolicy.lastRobotsSnapshot).toContain("User-agent: GPTBot\nDisallow: /");

    const rolledBack = await rollbackSiteRobotsPolicy(assignedSlug, "admin", 7);
    expect(rolledBack.botPolicy.allowGptBot).toBe(false);
    expect(rolledBack.botPolicy.allowGoogleExtended).toBe(false);

    // 验证询盘 ai_source 归因解析与持久化汇总
    expect(resolveInquiryAttribution({ referrer: "https://chatgpt.com/c/123" }).aiSource).toBe("chatgpt");
    expect(resolveInquiryAttribution({ referrer: "https://www.perplexity.ai/search/x" }).aiSource).toBe("perplexity");
    expect(resolveInquiryAttribution({ utmSource: "claude" }).aiSource).toBe("claude");
    expect(resolveInquiryAttribution({ referrer: "https://www.google.com/" }).aiSource).toBe("google");
    expect(
      resolveInquiryAttribution({
        referrer: "https://example-automation.com/en/products",
        siteDomain: "https://example-automation.com",
      }).aiSource
    ).toBe("direct");

    const inquiryRes = await handleInquiry(
      makeRouteRequest("http://localhost:3129/api/inquiries", {
        method: "POST",
        body: {
          tenantId: assignedSlug,
          locale: "en",
          fullName: "Alice Buyer",
          email: "alice@buyer-corp.example",
          requirements: "Need quotation for 20 industrial automation units with CE certs.",
          aiSource: "perplexity",
          referrer: "https://www.perplexity.ai/search/industrial",
        },
      })
    );
    expect(inquiryRes.status).toBe(200);

    const dashboardAfterInquiry = await getSiteAnalyticsDashboard(assignedSlug, 7, {
      forceRefreshSnapshot: true,
    });
    expect(dashboardAfterInquiry.inquiryAttribution.total).toBeGreaterThanOrEqual(1);
    expect(
      dashboardAfterInquiry.inquiryAttribution.bySource.some(
        (item) => item.source === "perplexity" && item.count >= 1 && (item.count30d ?? 0) >= 1
      )
    ).toBe(true);
  });

  it("enforces strict admin vs tenant authorization boundary on /api/admin/sites/[slug]/analytics", async () => {
    const assignedCtx = { params: Promise.resolve({ slug: assignedSlug }) };
    const unassignedCtx = { params: Promise.resolve({ slug: unassignedSlug }) };

    // 1. 未登录返回 401
    const unauthRes = await getAnalyticsRoute(
      makeRouteRequest(`http://localhost:3129/api/admin/sites/${assignedSlug}/analytics`),
      assignedCtx
    );
    expect(unauthRes.status).toBe(401);

    // 2. 租户访问已授权站点 -> 200
    const tenantAllowedRes = await getAnalyticsRoute(
      makeRouteRequest(`http://localhost:3129/api/admin/sites/${assignedSlug}/analytics?days=7`, {
        token: tenantToken,
      }),
      assignedCtx
    );
    expect(tenantAllowedRes.status).toBe(200);
    const tenantAllowedBody = (await tenantAllowedRes.json()) as {
      code: number;
      message: string;
      data: { slug: string; eightLayer: { layers: unknown[] } };
    };
    expect(tenantAllowedBody.code).toBe(0);
    expect(tenantAllowedBody.data.slug).toBe(assignedSlug);
    expect(tenantAllowedBody.data.eightLayer.layers).toHaveLength(8);

    // 3. 租户访问未授权站点 GET / POST / PATCH 均被严格拒绝 403
    const tenantBlockedGet = await getAnalyticsRoute(
      makeRouteRequest(`http://localhost:3129/api/admin/sites/${unassignedSlug}/analytics`, {
        token: tenantToken,
      }),
      unassignedCtx
    );
    expect(tenantBlockedGet.status).toBe(403);

    const tenantBlockedPost = await postAnalyticsRoute(
      makeRouteRequest(`http://localhost:3129/api/admin/sites/${unassignedSlug}/analytics`, {
        method: "POST",
        token: tenantToken,
        body: { action: "refresh_l8" },
      }),
      unassignedCtx
    );
    expect(tenantBlockedPost.status).toBe(403);

    const tenantBlockedPatch = await patchAnalyticsRoute(
      makeRouteRequest(`http://localhost:3129/api/admin/sites/${unassignedSlug}/analytics`, {
        method: "PATCH",
        token: tenantToken,
        body: { allow_gpt_bot: true },
      }),
      unassignedCtx
    );
    expect(tenantBlockedPatch.status).toBe(403);

    // 4. 管理员可正常访问所有站点并执行 PATCH
    const adminPatchRes = await patchAnalyticsRoute(
      makeRouteRequest(`http://localhost:3129/api/admin/sites/${assignedSlug}/analytics?days=7`, {
        method: "PATCH",
        token: adminToken,
        body: { allow_claude_bot: true },
      }),
      assignedCtx
    );
    expect(adminPatchRes.status).toBe(200);
    const adminPatchBody = (await adminPatchRes.json()) as {
      code: number;
      message: string;
      data: { botPolicy: { allowClaudeBot: boolean; lastRobotsSnapshot?: string } };
    };
    expect(adminPatchBody.code).toBe(0);
    expect(adminPatchBody.data.botPolicy.allowClaudeBot).toBe(true);
    expect(adminPatchBody.data.botPolicy.lastRobotsSnapshot).toContain("User-agent: ClaudeBot");
  });
});

describe("6. Admin Route Backwards Compatibility (normalizeAdminRoute -> maintenance pillar)", () => {
  it("maps all legacy tabs cleanly into maintenance pillar with expected subTab and enforces system admin boundary", () => {
    expect(normalizeAdminRoute("seo-loop", undefined, true)).toEqual({
      tab: "maintenance",
      subTab: "seo-geo",
    });
    expect(normalizeAdminRoute("seo-loop", "fix", true)).toEqual({
      tab: "maintenance",
      subTab: "seo-geo",
    });
    expect(normalizeAdminRoute("seo-loop", "audit", true)).toEqual({
      tab: "maintenance",
      subTab: "seo-geo",
    });
    expect(normalizeAdminRoute("seo-loop", "review", true)).toEqual({
      tab: "maintenance",
      subTab: "seo-geo",
    });
    expect(normalizeAdminRoute("seo-loop", "maintain", true)).toEqual({
      tab: "maintenance",
      subTab: "flywheel",
    });
    expect(normalizeAdminRoute("articles", undefined, false)).toEqual({
      tab: "maintenance",
      subTab: "articles",
    });
    expect(normalizeAdminRoute("seo-geo", undefined, false)).toEqual({
      tab: "maintenance",
      subTab: "seo-geo",
    });
    expect(normalizeAdminRoute("maintain", undefined, false)).toEqual({
      tab: "maintenance",
      subTab: "flywheel",
    });
    expect(normalizeAdminRoute("review", undefined, false)).toEqual({
      tab: "maintenance",
      subTab: "seo-geo",
    });
    expect(normalizeAdminRoute("analytics", undefined, false)).toEqual({
      tab: "maintenance",
      subTab: "analytics",
    });
    expect(normalizeAdminRoute("structure", undefined, false)).toEqual({
      tab: "maintenance",
      subTab: "structure",
    });
    expect(normalizeAdminRoute("maintenance", undefined, false)).toEqual({
      tab: "maintenance",
      subTab: "mission-control",
    });
    // 侧边栏多级菜单键（maintenance/<subMenu>）直接路由解析
    expect(
      normalizeAdminRoute("maintenance/mission-control", undefined, false)
    ).toEqual({
      tab: "maintenance",
      subTab: "mission-control",
    });
    expect(normalizeAdminRoute("mission-control", undefined, false)).toEqual({
      tab: "maintenance",
      subTab: "mission-control",
    });
    expect(normalizeAdminRoute("maintenance/analytics", undefined, false)).toEqual({
      tab: "maintenance",
      subTab: "analytics",
    });
    expect(normalizeAdminRoute("maintenance/studio", undefined, false)).toEqual({
      tab: "maintenance",
      subTab: "studio",
    });
    expect(normalizeAdminRoute("studio", undefined, false)).toEqual({
      tab: "maintenance",
      subTab: "studio",
    });
    expect(normalizeAdminRoute("builder", "studio", false)).toEqual({
      tab: "maintenance",
      subTab: "studio",
    });
    expect(normalizeAdminRoute("maintenance/seo-geo", undefined, false)).toEqual({
      tab: "maintenance",
      subTab: "seo-geo",
    });
    expect(normalizeAdminRoute("maintenance/structure", undefined, false)).toEqual({
      tab: "maintenance",
      subTab: "structure",
    });
    expect(normalizeAdminRoute("maintenance/articles", undefined, false)).toEqual({
      tab: "maintenance",
      subTab: "articles",
    });
    expect(normalizeAdminRoute("maintenance/flywheel", undefined, false)).toEqual({
      tab: "maintenance",
      subTab: "flywheel",
    });
    // 管理员权限隔离：普通租户不能进入 system 与 self-operate 运营提案队列
    expect(normalizeAdminRoute("maintenance", "self-operate", false)).toEqual({
      tab: "maintenance",
      subTab: "mission-control",
    });
    expect(normalizeAdminRoute("maintenance", "self-operate", true)).toEqual({
      tab: "maintenance",
      subTab: "self-operate",
    });
    expect(normalizeAdminRoute("system", "accounts", false)).toEqual({
      tab: "dashboard",
    });
    expect(normalizeAdminRoute("system", "accounts", true)).toEqual({
      tab: "system",
      subTab: "accounts",
    });
  });
});
