import { describe, expect, it } from "vitest";
import type {
  CopilotExceptionCard,
  SiteAnalyticsDashboardResponse,
  TenantSiteItem,
} from "@siteforge/contracts";
import {
  buildHealthTrendMeta,
  buildTodayPriorityIssues,
  groupIssuesIntoKanbanColumns,
} from "../apps/platform/src/admin/views/mission-control/MissionControlTypes";

function makeAnalyticsFixture(): SiteAnalyticsDashboardResponse {
  return {
    slug: "demo-optics",
    days: 14,
    generatedAt: "2026-12-29T10:00:00.000Z",
    lifecycle: {
      stage: "L1_COLD_START",
      label: "L1 冷启动",
      domainAgeDays: 12,
      indexedPagesEstimate: 18,
      totalPages: 24,
      seoFocus: "基础收录",
      geoFocus: "结构化规格",
      forbiddenRedlines: [],
      graduationCriteria: [],
      indexNowQuota: { initialMax: 20, dailyMax: 10, pushedToday: 2 },
    },
    botPolicy: {
      allowGoogleExtended: false,
      allowGptBot: false,
      allowClaudeBot: false,
      allowApplebotExtended: false,
      allowCcBot: false,
      allowBytespider: false,
      oaiSearchBotAllowed: true,
      oaiAdsBotAllowed: true,
      updatedAt: "2026-12-29T00:00:00.000Z",
    },
    eightLayer: {
      auditedAt: "2026-12-29T09:00:00.000Z",
      tenantId: "demo-optics",
      weightedScore: 86,
      grade: "A",
      layers: [
        {
          id: "L1",
          name: "可抓取性",
          weight: 15,
          score: 96,
          passedCount: 5,
          totalCount: 5,
          blockerCount: 0,
          warningCount: 0,
          gateSummary: "通过",
          gatePassed: true,
        },
        {
          id: "L6",
          name: "防幻觉",
          weight: 15,
          score: 62,
          passedCount: 2,
          totalCount: 4,
          blockerCount: 1,
          warningCount: 1,
          gateSummary: "存在阻断",
          gatePassed: false,
        },
      ],
      probes: [
        {
          id: "p-l6-fail",
          layer: "L6",
          impact: "high",
          weightPoints: 10,
          priority: "P0",
          owner: "seo",
          title: "缺少产品 specs-catalog.json 公差字段",
          status: "fail",
          evidence: "6 款型号未提供公差值",
          remediation: "从 dossier.json 自动同步产品公差字段",
          urlOrFile: "/specs-catalog.json",
        },
        {
          id: "p-l2-warn",
          layer: "L2",
          impact: "medium",
          weightPoints: 5,
          priority: "P1",
          owner: "seo",
          title: "德语产品页 Meta Description 偏短",
          status: "warning",
          evidence: "当前仅 62 字符",
          remediation: "补充 140 字符以内的德语工业摘要",
          urlOrFile: "/de/products/lens-a",
        },
      ],
      activeRules: [],
      lifecycle: {
        stage: "L1_COLD_START",
        label: "L1 冷启动",
        domainAgeDays: 12,
        indexedPagesEstimate: 18,
        totalPages: 24,
        seoFocus: "基础收录",
        geoFocus: "结构化规格",
        forbiddenRedlines: [],
        graduationCriteria: [],
        indexNowQuota: { initialMax: 20, dailyMax: 10, pushedToday: 2 },
      },
    },
    structure: {
      tenantId: "demo-optics",
      auditedAt: "2026-12-29T09:00:00.000Z",
      totalPages: 24,
      maxDepth: 4,
      orphanPages: ["/en/products/lens-z"],
      deepPages: ["/en/products/lens-z"],
      avgInboundLinks: 2.1,
      mainBodyLinkDensity: 0.4,
      weakAnchorRatio: 0.1,
      hreflangReciprocalRate: 1,
      canonicalSelfRefRate: 1,
      commercialPageTypes: [],
      facetedGuardActive: true,
      discontinuedRedirects: [],
      nodes: [],
      recommendations: [
        {
          id: "rec-1",
          severity: "warning",
          title: "补充分类页到深层产品页的锚文本内链",
          detail: "有 1 个产品页位于第 4 层",
        },
      ],
    },
    dailyCrawlers: [],
    monthlyCrawlers: [],
    dailySeo: [
      {
        date: "2026-12-25",
        overallScore: 78,
        layerScores: { L1: 92, L2: 80, L3: 84, L4: 75, L5: 74, L6: 58, L7: 80, L8: 79 },
        blockerCount: 2,
        warningCount: 3,
        pagesCount: 24,
        inquiriesCount: 1,
        aiAttributedInquiries: 0,
      },
      {
        date: "2026-12-29",
        overallScore: 86,
        layerScores: { L1: 96, L2: 85, L3: 88, L4: 82, L5: 80, L6: 62, L7: 86, L8: 85 },
        blockerCount: 1,
        warningCount: 1,
        pagesCount: 24,
        inquiriesCount: 2,
        aiAttributedInquiries: 1,
      },
    ],
    topCrawledPaths: [],
    zeroCrawlPages: ["/en/products/lens-a", "/en/products/lens-b", "/en/products/lens-c"],
    zeroCrawlPageTotal: 3,
    recentBotEvents: [],
    inquiryAttribution: { total: 2, last30d: 2, bySource: [] },
    history: {
      publishedAt: "2026-12-20T00:00:00.000Z",
      firstEventAt: "2026-12-20T00:00:00.000Z",
      runningDays: 9,
      releasesCount: 2,
      rollbacksCount: 0,
      scoreFrom: 72,
      scoreNow: 86,
      pagesNow: 24,
      totalEvents: 1,
      events: [
        {
          id: "ev-today-1",
          at: "2026-12-29T08:15:00.000Z",
          date: "2026-12-29",
          category: "seo",
          source: "seo",
          title: "已应用 L1 Robots 与 Sitemap 补丁",
          summary: "同步拦截 6 类训练爬虫并刷新 Sitemap",
          actor: "admin",
          diffs: [],
        },
      ],
    },
    dataSources: {
      timezone: "UTC",
      telemetry: { collected: true, probeEventsLast48h: 4 },
      searchConsole: { connected: false },
      inquiries: { storeExists: true },
      liveCheck: { configured: true, scheduled: true, windowTotal: 10, windowPassed: 10 },
      fieldVitals: { state: "not_configured", samples: 0, minimum: 25, overBudget: [] },
    },
  };
}

function makeSiteFixture(): TenantSiteItem {
  return {
    slug: "demo-optics",
    name: "演示光学",
    legal_name: "Demo Optics Co.",
    domain: "https://demo-optics.example.com",
    preview_url: "/sites/demo-optics/en",
    locales: ["en", "zh"],
    default_locale: "en",
    status: "online",
    delivery_mode: "fleet-hosted",
    pages_count: 24,
    products_count: 8,
    inquiries_count: 2,
    geo_score: 86,
    updated_at: "2026-12-29T09:00:00.000Z",
    candidate_id: "cand-v14",
    pending_faq_drafts_count: 2,
    pending_ops_proposals_count: 3,
    published_articles_count: 0,
  };
}

describe("MissionControlTypes board logic", () => {
  it("computes real health trend delta and layer pass summary", () => {
    const analytics = makeAnalyticsFixture();
    const meta = buildHealthTrendMeta(analytics, 86);
    expect(meta.points).toHaveLength(2);
    expect(meta.delta).toBe(8);
    expect(meta.blockerTotal).toBe(1);
    expect(meta.warningTotal).toBe(1);
    expect(meta.passedLayers).toBe(1);
  });

  it("buckets items across four Kanban lanes and respects localDoneIds and today history", () => {
    const analytics = makeAnalyticsFixture();
    const site = makeSiteFixture();
    const exceptions: CopilotExceptionCard[] = [
      {
        id: "ex-1",
        specialistId: "seo",
        severity: "critical",
        badge: "必改阻断",
        title: "修复产品页缺失 FAQPage Schema",
        evidenceSummary: "2 个产品页未包含问答结构化标记",
        proposedSummary: "注入核验 FAQ 问答并热发布",
        diffLines: [{ kind: "add", text: "+ FAQPage JSON-LD" }],
        riskTier: "L1",
        canUndo: true,
        actionKind: "apply_seo_fix",
        actionLabel: "批准执行",
        targetModule: "seo-geo",
      },
    ];

    const issues = buildTodayPriorityIssues({
      exceptions,
      analytics,
      site,
      isAdmin: true,
      pendingOpsCount: 3,
      localDoneIds: ["probe-p-l2-warn"],
      todayDateKey: "2026-12-29",
    });

    const buckets = groupIssuesIntoKanbanColumns(issues, "all");
    const byKey = new Map(buckets.map((b) => [b.meta.key, b.items]));

    expect(byKey.get("critical")?.some((i) => i.id === "exc-ex-1")).toBe(true);
    expect(byKey.get("critical")?.some((i) => i.id === "struct-zero-crawl")).toBe(true);
    expect(byKey.get("approval")?.some((i) => i.id === "todo-studio-draft")).toBe(true);
    expect(byKey.get("approval")?.some((i) => i.id === "todo-faq-drafts")).toBe(true);
    expect(byKey.get("approval")?.some((i) => i.id === "todo-ops-proposals")).toBe(true);

    const doneItems = byKey.get("done") ?? [];
    const localDone = doneItems.find((i) => i.id === "probe-p-l2-warn");
    expect(localDone?.isLocallyCompleted).toBe(true);
    expect(localDone?.baseColumn).toBe("warning");
    expect(doneItems.some((i) => i.id === "done-ev-ev-today-1" && i.isAutoCompleted)).toBe(true);
  });

  it("hides admin-only self-operate proposals for tenant role", () => {
    const analytics = makeAnalyticsFixture();
    const site = makeSiteFixture();
    const issues = buildTodayPriorityIssues({
      exceptions: [
        {
          id: "ops-only",
          specialistId: "seo",
          severity: "warning",
          badge: "自运营",
          title: "管理员专属运营提案",
          evidenceSummary: "仅管理员可见",
          proposedSummary: "进入提案队列审批",
          diffLines: [],
          riskTier: "L2",
          canUndo: false,
          actionKind: "open_module",
          actionLabel: "打开提案",
          targetModule: "self-operate",
        },
      ],
      analytics,
      site,
      isAdmin: false,
      pendingOpsCount: 3,
      todayDateKey: "2026-12-29",
    });

    expect(issues.some((i) => i.targetModule === "self-operate")).toBe(false);
  });
});
