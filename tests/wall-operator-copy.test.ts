import { describe, expect, it } from "vitest";
import type { SiteAnalyticsDashboardResponse, SiteLifecycleDayPoint, TenantSiteItem } from "@siteforge/contracts";
import { buildTodayPriorityIssues, type TodayIssueItem } from "../apps/platform/src/admin/views/mission-control/MissionControlTypes";
import { wallFacts } from "../apps/platform/src/admin/views/mission-control/wall-summary";
import {
  buildOperatorAssetStrip,
  buildOperatorCrawlSpotlight,
  buildOperatorDimensionBars,
  buildOperatorFeedItems,
  buildOperatorFunnel,
  buildOperatorModuleBanner,
  buildOperatorModuleBriefs,
  buildOperatorTrendSummary,
  buildOperatorVerdict,
  operatorHealthGrade,
  operatorTodoActionLabel,
  toOperatorIssueCopy,
} from "../apps/platform/src/admin/views/mission-control/wall-operator-copy";
import { buildSiteAnalyticsDemoData } from "../apps/platform/src/admin/views/site-analytics-demo";

const SIX_MODULES = [
  { key: "analytics", name: "站点数据看板", shortName: "数据看板" },
  { key: "studio", name: "长期对话与选区改版", shortName: "选区改版" },
  { key: "seo-geo", name: "SEO/GEO 优化", shortName: "SEO/GEO" },
  { key: "structure", name: "网站结构优化", shortName: "网站结构" },
  { key: "articles", name: "文章发布", shortName: "文章发布" },
  { key: "flywheel", name: "巡检与 FAQ 飞轮", shortName: "巡检与 FAQ" },
] as const;

function makeFixture(): { analytics: SiteAnalyticsDashboardResponse; site: TenantSiteItem } {
  const analytics: SiteAnalyticsDashboardResponse = {
    slug: "huanyu-sensing",
    days: 30,
    generatedAt: "2026-12-30T10:00:00.000Z",
    lifecycle: {
      stage: "L1_COLD_START",
      label: "L1 冷启动",
      domainAgeDays: 5,
      indexedPagesEstimate: 0,
      totalPages: 24,
      seoFocus: "基础收录",
      geoFocus: "结构化规格",
      forbiddenRedlines: [],
      graduationCriteria: [],
      indexNowQuota: { initialMax: 20, dailyMax: 10, pushedToday: 0 },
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
      updatedAt: "2026-12-30T00:00:00.000Z",
    },
    eightLayer: {
      auditedAt: "2026-12-30T09:00:00.000Z",
      tenantId: "huanyu-sensing",
      weightedScore: 84,
      grade: "B",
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
          score: 68,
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
          id: "L6_ssot_numeric_consistency",
          layer: "L6",
          impact: "high",
          weightPoints: 10,
          priority: "P0",
          owner: "seo",
          title: "参数与 SSOT 一致性检查",
          status: "fail",
          evidence: "SSOT 参数原件锚点覆盖率 72%",
          remediation: "对照企业档案修正不一致数值",
          urlOrFile: "/en/products/pt-601",
        },
        {
          id: "L8_form_exists",
          layer: "L8",
          impact: "high",
          weightPoints: 10,
          priority: "P0",
          owner: "seo",
          title: "询盘表单检查",
          status: "pass",
          evidence: "已检测到 3 处有效表单",
          remediation: "保持表单可用",
          coverage: { checked: 3, passed: 3, unit: "form" },
        },
      ],
      activeRules: [],
      lifecycle: {
        stage: "L1_COLD_START",
        label: "L1 冷启动",
        domainAgeDays: 5,
        indexedPagesEstimate: 0,
        totalPages: 24,
        seoFocus: "基础收录",
        geoFocus: "结构化规格",
        forbiddenRedlines: [],
        graduationCriteria: [],
        indexNowQuota: { initialMax: 20, dailyMax: 10, pushedToday: 0 },
      },
    },
    structure: {
      tenantId: "huanyu-sensing",
      auditedAt: "2026-12-30T09:00:00.000Z",
      totalPages: 24,
      maxDepth: 3,
      orphanPages: [],
      deepPages: [],
      avgInboundLinks: 3.2,
      mainBodyLinkDensity: 0.4,
      weakAnchorRatio: 0.05,
      hreflangReciprocalRate: 1,
      canonicalSelfRefRate: 1,
      commercialPageTypes: [],
      facetedGuardActive: true,
      discontinuedRedirects: [],
      nodes: [],
      recommendations: [],
    },
    dailyCrawlers: [],
    monthlyCrawlers: [],
    dailySeo: [],
    topCrawledPaths: [],
    zeroCrawlPages: [],
    zeroCrawlPageTotal: 0,
    recentBotEvents: [],
    inquiryAttribution: { total: 0, last30d: 0, bySource: [] },
    lifecycleTimeline: {
      originDate: "2026-12-20",
      endDate: "2026-12-30",
      totalDays: 10,
      defaultGranularity: "day",
      daily: [],
    },
    history: {
      publishedAt: null,
      firstEventAt: "2026-12-20T00:00:00.000Z",
      runningDays: 0,
      releasesCount: 0,
      rollbacksCount: 0,
      scoreFrom: 80,
      scoreNow: 84,
      pagesNow: 24,
      totalEvents: 0,
      events: [],
    },
    dataSources: {
      timezone: "UTC",
      telemetry: { collected: false, probeEventsLast48h: 0 },
      searchConsole: { connected: false },
      inquiries: { storeExists: false },
      liveCheck: { configured: false, scheduled: false, windowTotal: 0, windowPassed: 0 },
      fieldVitals: { state: "not_configured", samples: 0, minimum: 25, overBudget: [] },
    },
  };

  const site: TenantSiteItem = {
    slug: "huanyu-sensing",
    name: "环宇传感",
    legal_name: "Huanyu Sensing Co.",
    domain: "https://huanyu.example.com",
    preview_url: "/sites/huanyu-sensing/en",
    locales: ["en", "zh"],
    default_locale: "en",
    status: "draft",
    delivery_mode: "fleet-hosted",
    pages_count: 24,
    products_count: 6,
    inquiries_count: 0,
    geo_score: 84,
    updated_at: "2026-12-30T09:00:00.000Z",
    candidate_id: "cand-1",
    published_articles_count: 0,
    pending_faq_drafts_count: 2,
  };

  return { analytics, site };
}

describe("wall-operator-copy: 运营大白话总览与六模块状态", () => {
  it("将体检得分转换为通俗中文评级，不暴露晦涩工程分级", () => {
    expect(operatorHealthGrade(93).label).toBe("状态优秀");
    expect(operatorHealthGrade(84).label).toBe("状态良好");
    expect(operatorHealthGrade(65).label).toBe("需要优化");
    expect(operatorHealthGrade(48).label).toBe("急需整改");
  });

  it("将技术待办转译为运营可立即看懂的标题与业务影响", () => {
    const { analytics, site } = makeFixture();
    const facts = wallFacts({ analytics, totalPages: 24, overallScore: 84, activeAgentsCount: 5 }, site);
    const issues = buildTodayPriorityIssues({ analytics, site, isAdmin: true, pendingOpsCount: 0, exceptions: [] });

    const draftIssue = issues.find((item) => item.id === "todo-studio-draft");
    expect(draftIssue).toBeDefined();
    const draftCopy = toOperatorIssueCopy(draftIssue!, facts);
    expect(draftCopy.headline).toContain("还没正式上线");
    expect(draftCopy.badge).toBe("等你确认");
    expect(draftCopy.moduleLabel).toBe("选区改版");

    const faqIssue = issues.find((item) => item.id === "todo-faq-drafts");
    expect(faqIssue).toBeDefined();
    const faqCopy = toOperatorIssueCopy(faqIssue!, facts);
    expect(faqCopy.headline).toContain("2 条买家常见问题");
    expect(faqCopy.moduleLabel).toBe("巡检与 FAQ");
  });

  it("为顶部导航和近况列表生成六个模块的直白摘要与告警胶囊", () => {
    const { analytics, site } = makeFixture();
    const facts = wallFacts({ analytics, totalPages: 24, overallScore: 84, activeAgentsCount: 5 }, site);
    const briefs = buildOperatorModuleBriefs(SIX_MODULES, facts, analytics, [], []);
    expect(briefs).toHaveLength(6);

    const studio = briefs.find((b) => b.key === "studio")!;
    expect(studio.navBadge?.text).toBe("待上线");
    expect(studio.summary).toContain("预览确认");

    const seo = briefs.find((b) => b.key === "seo-geo")!;
    expect(seo.navBadge?.text).toBe("1 必改");
    expect(seo.navBadge?.tone).toBe("urgent");

    const flywheel = briefs.find((b) => b.key === "flywheel")!;
    expect(flywheel.navBadge?.text).toBe("2 FAQ");
  });

  it("冷启动未采集时不编造访客数字，有真实采集数据时输出准确一句话总结", () => {
    const { analytics, site } = makeFixture();
    const coldFacts = wallFacts({ analytics, totalPages: 24, overallScore: 84, activeAgentsCount: 5 }, site);
    const coldTrend = buildOperatorTrendSummary(analytics, coldFacts, 30);
    expect(coldTrend.collected).toBe(false);
    expect(coldTrend.hasTraffic).toBe(false);
    expect(coldTrend.visitsTotal).toBeNull();
    expect(coldTrend.takeaway).toContain("尚未正式上线");

    const richAnalytics = buildSiteAnalyticsDemoData({ ...analytics, slug: "bellmont-valves" });
    const richFacts = wallFacts(
      { analytics: richAnalytics, totalPages: 48, overallScore: 91, activeAgentsCount: 5 },
      { ...site, slug: "bellmont-valves", status: "online" },
    );
    const richTrend = buildOperatorTrendSummary(richAnalytics, richFacts, 30);
    expect(richTrend.collected).toBe(true);
    expect(richTrend.hasTraffic).toBe(true);
    expect(richTrend.hasInquiries).toBe(true);
    expect(richTrend.takeaway).toContain("真人访问");
    expect(richTrend.takeaway).toContain("询盘");

    const bars = buildOperatorDimensionBars(analytics);
    expect(bars).toHaveLength(4);
    expect(bars.map((b) => b.label)).toEqual(["搜索可见度", "内容专业度", "参数可信度", "访问与转化"].map((x, idx) => idx === 3 ? "速度与转化" : x));
    expect(bars[0].score).toBe(96);
    expect(bars[2].score).toBe(68);
  });

  it("buildOperatorVerdict 覆盖未上线、有新询盘、零询盘、未采集与正常获客五种真实场景", () => {
    const makeDaily = (
      count: number,
      opts: { collected: boolean; humanPerDay?: number; botPerDay?: number; inqTotal?: number; aiInqTotal?: number },
    ): SiteLifecycleDayPoint[] =>
      Array.from({ length: count }, (_, idx) => {
        const day = String(idx + 1).padStart(2, "0");
        const isLast = idx === count - 1;
        return {
          date: `2026-12-${day}`,
          trafficCollected: opts.collected,
          botHits: opts.collected ? (opts.botPerDay ?? 0) : 0,
          humanHits: opts.collected ? (opts.humanPerDay ?? 0) : 0,
          searchCitationHits: 0,
          trainingHits: 0,
          status4xx: 0,
          status5xx: 0,
          avgTtfbMs: 120,
          inquiriesCount: isLast ? (opts.inqTotal ?? 0) : 0,
          aiInquiriesCount: isLast ? (opts.aiInqTotal ?? 0) : 0,
          liveCheckTotal: 0,
          liveCheckPassed: 0,
        };
      });

    // 1. 未上线
    const { analytics: draftAnalytics, site: draftSite } = makeFixture();
    const draftFacts = wallFacts({ analytics: draftAnalytics, totalPages: 24, overallScore: 84, activeAgentsCount: 5 }, draftSite);
    const draftIssues = buildTodayPriorityIssues({
      analytics: draftAnalytics,
      site: draftSite,
      isAdmin: true,
      pendingOpsCount: 0,
      exceptions: [],
    });
    const draftVerdict = buildOperatorVerdict(draftFacts, draftAnalytics, draftIssues, 30);
    expect(draftVerdict.tag).toBe("待上线");
    expect(draftVerdict.tone).toBe("warn");
    expect(draftVerdict.leadText).toBe("网站尚未正式上线，");
    expect(draftVerdict.highlightText).toBe("确认预览后即可发布");
    expect(draftVerdict.topActions.length).toBeGreaterThan(0);
    expect(draftVerdict.topActions.length).toBeLessThanOrEqual(3);
    expect(draftVerdict.topActions).toContain("核对产品参数");

    // 2. 已上线 + 已采集流量 + 0 询盘（来的人太少 vs 有人看没人留言）
    const lowTrafficAnalytics: SiteAnalyticsDashboardResponse = {
      ...draftAnalytics,
      dataSources: {
        ...draftAnalytics.dataSources,
        telemetry: { collected: true, probeEventsLast48h: 10 },
        inquiries: { storeExists: true },
      },
      lifecycleTimeline: {
        ...draftAnalytics.lifecycleTimeline,
        daily: makeDaily(30, { collected: true, humanPerDay: 2, botPerDay: 1, inqTotal: 0 }),
      },
    };
    const onlineSite: TenantSiteItem = { ...draftSite, status: "online", published: true };
    const lowFacts = wallFacts({ analytics: lowTrafficAnalytics, totalPages: 68, overallScore: 95, activeAgentsCount: 5 }, onlineSite);
    const lowVerdict = buildOperatorVerdict(lowFacts, lowTrafficAnalytics, draftIssues, 30);
    expect(lowVerdict.tag).toBe("需关注");
    expect(lowVerdict.highlightText).toBe("0 条询盘");
    expect(lowVerdict.tailText).toBe("，问题是来的人太少");
    expect(lowVerdict.leadText).toContain("近 30 天");

    const lowVerdict7 = buildOperatorVerdict(lowFacts, lowTrafficAnalytics, draftIssues, 7);
    expect(lowVerdict7.leadText).toContain("近 7 天");

    const highTrafficAnalytics: SiteAnalyticsDashboardResponse = {
      ...lowTrafficAnalytics,
      lifecycleTimeline: {
        ...lowTrafficAnalytics.lifecycleTimeline,
        daily: makeDaily(30, { collected: true, humanPerDay: 5, botPerDay: 2, inqTotal: 0 }),
      },
    };
    const highFacts = wallFacts({ analytics: highTrafficAnalytics, totalPages: 68, overallScore: 95, activeAgentsCount: 5 }, onlineSite);
    const highVerdict = buildOperatorVerdict(highFacts, highTrafficAnalytics, [], 30);
    expect(highVerdict.tailText).toBe("，有人来看但没人留言");

    // 3. 已上线 + 未采集流量 + 0 询盘
    const uncollectedOnlineFacts = wallFacts(
      { analytics: draftAnalytics, totalPages: 24, overallScore: 84, activeAgentsCount: 5 },
      onlineSite,
    );
    const uncollectedVerdict = buildOperatorVerdict(uncollectedOnlineFacts, draftAnalytics, [], 30);
    expect(uncollectedVerdict.tag).toBe("待统计");
    expect(uncollectedVerdict.highlightText).toBe("暂未采集到访客数据");

    // 4. 已上线 + 有新询盘待回复（超 24h 为 urgent，否则 warn）
    const leadAnalytics: SiteAnalyticsDashboardResponse = {
      ...lowTrafficAnalytics,
      inquiryAttribution: { total: 6, last30d: 6, bySource: [] },
      lifecycleTimeline: {
        ...lowTrafficAnalytics.lifecycleTimeline,
        daily: makeDaily(30, { collected: true, humanPerDay: 10, botPerDay: 2, inqTotal: 6, aiInqTotal: 2 }),
      },
    };
    const urgentLeadSite: TenantSiteItem = {
      ...onlineSite,
      new_inquiries_count: 2,
      wall_metrics: {
        leads: { waiting24h: 1, oldestHours: 30, contacted: 2, quoted: 1, won: 1 },
        content: { published30d: 1, previous30d: 0, coveredProducts: 2 },
      },
    };
    const urgentFacts = wallFacts({ analytics: leadAnalytics, totalPages: 48, overallScore: 91, activeAgentsCount: 5 }, urgentLeadSite);
    const urgentVerdict = buildOperatorVerdict(urgentFacts, leadAnalytics, [], 30);
    expect(urgentVerdict.tag).toBe("有新询盘");
    expect(urgentVerdict.tone).toBe("urgent");
    expect(urgentVerdict.highlightText).toBe("2 条等你回复");
    expect(urgentVerdict.leadText).toContain("已收 6 条询盘");

    const warnLeadSite: TenantSiteItem = {
      ...onlineSite,
      new_inquiries_count: 2,
      wall_metrics: {
        leads: { waiting24h: 0, contacted: 2, quoted: 1, won: 1 },
        content: { published30d: 1, previous30d: 0, coveredProducts: 2 },
      },
    };
    const warnLeadFacts = wallFacts({ analytics: leadAnalytics, totalPages: 48, overallScore: 91, activeAgentsCount: 5 }, warnLeadSite);
    expect(buildOperatorVerdict(warnLeadFacts, leadAnalytics, [], 30).tone).toBe("warn");

    // 5. 已上线 + 获客正常（0 待回复）
    const healthyFacts = wallFacts(
      { analytics: leadAnalytics, totalPages: 48, overallScore: 91, activeAgentsCount: 5 },
      { ...onlineSite, new_inquiries_count: 0 },
    );
    const healthyVerdict = buildOperatorVerdict(healthyFacts, leadAnalytics, [], 30);
    expect(healthyVerdict.tag).toBe("获客正常");
    expect(healthyVerdict.tone).toBe("ok");
    expect(healthyVerdict.highlightText).toBe("6 条询盘");
    expect(healthyVerdict.tailText).toContain("AI 推荐 2 条");
  });

  it("buildOperatorFunnel 严格区分未采集、无抓取、有人看无询盘与正常转化", () => {
    const { analytics: base, site } = makeFixture();
    const onlineSite: TenantSiteItem = { ...site, status: "online", published: true };

    // 未采集：绝不补 0
    const coldFacts = wallFacts({ analytics: base, totalPages: 24, overallScore: 84, activeAgentsCount: 5 }, onlineSite);
    const coldFunnel = buildOperatorFunnel(coldFacts, base, 30);
    expect(coldFunnel.nodes.map((n) => n.valueText)).toEqual(["未采集", "未采集", "未采集"]);
    expect(coldFunnel.nodes.every((n) => n.state === "muted")).toBe(true);
    expect(coldFunnel.arrows[0].reason).toBe("未接统计");

    // 有抓取 + 有访问 + 0 询盘 -> 节点 3 bad，箭头 2 broken "没人留言"
    const daysZeroInq: SiteLifecycleDayPoint[] = Array.from({ length: 30 }, (_, idx) => ({
      date: `2026-12-${String(idx + 1).padStart(2, "0")}`,
      trafficCollected: true,
      botHits: idx < 12 ? 1 : 0,
      humanHits: idx === 0 ? 24 : 1,
      searchCitationHits: 0,
      trainingHits: 0,
      status4xx: 0,
      status5xx: 0,
      avgTtfbMs: 110,
      inquiriesCount: 0,
      aiInquiriesCount: 0,
      liveCheckTotal: 0,
      liveCheckPassed: 0,
    }));
    const zeroInqAnalytics: SiteAnalyticsDashboardResponse = {
      ...base,
      dataSources: {
        ...base.dataSources,
        telemetry: { collected: true, probeEventsLast48h: 10 },
        inquiries: { storeExists: true },
      },
      lifecycleTimeline: { ...base.lifecycleTimeline, daily: daysZeroInq },
    };
    const zeroInqFacts = wallFacts({ analytics: zeroInqAnalytics, totalPages: 68, overallScore: 95, activeAgentsCount: 5 }, onlineSite);
    const zeroInqFunnel = buildOperatorFunnel(zeroInqFacts, zeroInqAnalytics, 30);
    expect(zeroInqFunnel.nodes[0]).toMatchObject({ id: "crawl", valueText: "12", state: "ok" });
    expect(zeroInqFunnel.nodes[1]).toMatchObject({ id: "visit", valueText: "53", state: "normal" });
    expect(zeroInqFunnel.nodes[2]).toMatchObject({ id: "inquiry", valueText: "0", state: "bad" });
    expect(zeroInqFunnel.arrows[0].broken).toBe(false);
    expect(zeroInqFunnel.arrows[1]).toEqual({ broken: true, reason: "没人留言" });

    // 已采集但 0 抓取 -> 箭头 1 broken "尚无抓取"
    const zeroCrawlAnalytics: SiteAnalyticsDashboardResponse = {
      ...zeroInqAnalytics,
      lifecycleTimeline: {
        ...zeroInqAnalytics.lifecycleTimeline,
        daily: daysZeroInq.map((d) => ({ ...d, botHits: 0, humanHits: 0 })),
      },
    };
    const zeroCrawlFacts = wallFacts({ analytics: zeroCrawlAnalytics, totalPages: 68, overallScore: 95, activeAgentsCount: 5 }, onlineSite);
    const zeroCrawlFunnel = buildOperatorFunnel(zeroCrawlFacts, zeroCrawlAnalytics, 30);
    expect(zeroCrawlFunnel.arrows[0]).toEqual({ broken: true, reason: "尚无抓取" });
    expect(zeroCrawlFunnel.nodes[0].state).toBe("bad");

    // 正常转化（演示数据）
    const richAnalytics = buildSiteAnalyticsDemoData({ ...base, slug: "bellmont-valves" });
    const richFacts = wallFacts({ analytics: richAnalytics, totalPages: 48, overallScore: 91, activeAgentsCount: 5 }, onlineSite);
    const richFunnel = buildOperatorFunnel(richFacts, richAnalytics, 30);
    expect(richFunnel.nodes[2].state).toBe("ok");
    expect(richFunnel.arrows[0].broken).toBe(false);
    expect(richFunnel.arrows[1].broken).toBe(false);
  });

  it("buildOperatorAssetStrip 优先透出真实探针覆盖率，缺失时诚实回退", () => {
    const { analytics: base, site } = makeFixture();
    const collectedDays: SiteLifecycleDayPoint[] = [
      {
        date: "2026-12-30",
        trafficCollected: true,
        botHits: 12,
        humanHits: 53,
        searchCitationHits: 10,
        trainingHits: 2,
        status4xx: 0,
        status5xx: 0,
        avgTtfbMs: 120,
        inquiriesCount: 0,
        aiInquiriesCount: 0,
        liveCheckTotal: 0,
        liveCheckPassed: 0,
      },
    ];
    const fullAnalytics: SiteAnalyticsDashboardResponse = {
      ...base,
      zeroCrawlPageTotal: 62,
      dataSources: { ...base.dataSources, telemetry: { collected: true, probeEventsLast48h: 5 } },
      lifecycleTimeline: { ...base.lifecycleTimeline, daily: collectedDays },
      eightLayer: {
        ...base.eightLayer,
        probes: [
          ...base.eightLayer.probes,
          {
            id: "L4_faq_section",
            layer: "L4",
            impact: "medium",
            weightPoints: 5,
            priority: "P1",
            owner: "writer",
            title: "产品页买家问答覆盖",
            status: "warning",
            remediation: "补充产品页问答",
            coverage: { checked: 46, passed: 0, unit: "page" },
          },
          {
            id: "L1_meta_description",
            layer: "L1",
            impact: "medium",
            weightPoints: 5,
            priority: "P1",
            owner: "seo",
            title: "搜索摘要检查",
            status: "warning",
            remediation: "补齐搜索摘要",
            coverage: { checked: 68, passed: 66, unit: "page" },
          },
        ],
      },
    };
    const fullSite: TenantSiteItem = { ...site, status: "online", products_count: 23, published_articles_count: 0 };
    const fullFacts = wallFacts({ analytics: fullAnalytics, totalPages: 68, overallScore: 95, activeAgentsCount: 5 }, fullSite);
    const cells = buildOperatorAssetStrip(fullFacts, fullAnalytics);
    expect(cells).toHaveLength(7);
    expect(cells[0]).toMatchObject({ value: "68", label: "上线页面", tone: "normal" });
    expect(cells[1]).toMatchObject({ value: "23", label: "产品" });
    expect(cells[2]).toMatchObject({ value: "0", label: "已发文章", tone: "bad" });
    expect(cells[3]).toMatchObject({ value: "2", label: "语言" });
    expect(cells[4]).toMatchObject({ value: "62", label: "页面没人看过", tone: "warn" });
    expect(cells[5]).toMatchObject({ value: "0/46", label: "产品页问答达标", tone: "warn" });
    expect(cells[6]).toMatchObject({ value: "66/68", label: "有搜索摘要", tone: "warn" });

    // 回退路径：无采集、无 FAQ/Meta 探针
    const coldFacts = wallFacts({ analytics: base, totalPages: 24, overallScore: 84, activeAgentsCount: 5 }, site);
    const fallbackCells = buildOperatorAssetStrip(coldFacts, base);
    expect(fallbackCells[4]).toMatchObject({ value: "未采集", label: "页面没人看过" });
    expect(fallbackCells[5]).toMatchObject({ value: "2", label: "待审 FAQ", tone: "warn" });
    expect(fallbackCells[6]).toMatchObject({ value: "1/2", label: "体检通过", tone: "warn" });
  });

  it("operatorTodoActionLabel 返回 2-4 字紧凑行动动词", () => {
    const { analytics, site } = makeFixture();
    const facts = wallFacts({ analytics, totalPages: 24, overallScore: 84, activeAgentsCount: 5 }, site);
    const mk = (partial: Partial<TodayIssueItem>): TodayIssueItem => ({
      id: "x",
      severity: "warning",
      baseColumn: "warning",
      kanbanColumn: "warning",
      layerTag: "测试",
      title: "测试待办",
      why: "原因",
      how: "做法",
      targetModule: "seo-geo",
      actionLabel: "去处理",
      ...partial,
    });

    expect(operatorTodoActionLabel(mk({ id: "probe-L6_ssot_numeric_consistency" }), facts, false)).toBe("AI 修正");
    expect(operatorTodoActionLabel(mk({ id: "todo-studio-draft", targetModule: "studio" }), facts, true)).toBe("去预览");
    expect(operatorTodoActionLabel(mk({ id: "struct-zero-crawl", targetModule: "structure" }), facts, false)).toBe("看方案");
    expect(operatorTodoActionLabel(mk({ id: "todo-first-article", targetModule: "articles" }), facts, false)).toBe("AI 写稿");
    expect(operatorTodoActionLabel(mk({ id: "todo-faq-drafts", targetModule: "flywheel" }), facts, true)).toBe("去核对");
    expect(operatorTodoActionLabel(mk({ id: "probe-L1_meta_description", targetModule: "seo-geo" }), facts, false)).toBe("去处理");
  });

  it("buildOperatorModuleBanner、TrendSummary 与 ModuleBriefs 全部由真实数据驱动", () => {
    const { analytics: base, site } = makeFixture();
    const daily30: SiteLifecycleDayPoint[] = Array.from({ length: 30 }, (_, idx) => ({
      date: `2026-12-${String(idx + 1).padStart(2, "0")}`,
      trafficCollected: true,
      botHits: idx < 12 ? 1 : 0,
      humanHits: idx === 0 ? 24 : 1,
      searchCitationHits: 0,
      trainingHits: 0,
      status4xx: 0,
      status5xx: 0,
      avgTtfbMs: 110,
      inquiriesCount: 0,
      aiInquiriesCount: 0,
      liveCheckTotal: 0,
      liveCheckPassed: 0,
    }));
    const liveAnalytics: SiteAnalyticsDashboardResponse = {
      ...base,
      zeroCrawlPageTotal: 62,
      dataSources: {
        ...base.dataSources,
        telemetry: { collected: true, probeEventsLast48h: 10 },
        inquiries: { storeExists: true },
      },
      lifecycleTimeline: { ...base.lifecycleTimeline, daily: daily30 },
    };
    const liveSite: TenantSiteItem = {
      ...site,
      status: "online",
      published: true,
      products_count: 23,
      published_articles_count: 0,
      pending_faq_drafts_count: 0,
      candidate_id: "cand-2",
      wall_metrics: {
        leads: { waiting24h: 0, contacted: 0, quoted: 0, won: 0 },
        content: { published30d: 0, previous30d: 0, coveredProducts: 0 },
        review: { score: 78, open: 10, blocking: 8, finishedAt: "2026-12-30T10:00:00.000Z" },
      },
    };
    const liveFacts = wallFacts({ analytics: liveAnalytics, totalPages: 68, overallScore: 95, activeAgentsCount: 5 }, liveSite);

    // TrendSummary 扩展字段验证
    const liveTrend = buildOperatorTrendSummary(liveAnalytics, liveFacts, 30);
    expect(liveTrend.dailyAvgVisits).toBe(1.8);
    expect(liveTrend.conversionRateLabel).toBe("0%");

    const coldFacts = wallFacts({ analytics: base, totalPages: 24, overallScore: 84, activeAgentsCount: 5 }, site);
    const coldTrend = buildOperatorTrendSummary(base, coldFacts, 30);
    expect(coldTrend.dailyAvgVisits).toBeNull();
    expect(coldTrend.conversionRateLabel).toBe("—");

    // 500 访问 3 询盘 -> 0.6%
    const convAnalytics: SiteAnalyticsDashboardResponse = {
      ...liveAnalytics,
      inquiryAttribution: { total: 3, last30d: 3, bySource: [] },
      lifecycleTimeline: {
        ...liveAnalytics.lifecycleTimeline,
        daily: daily30.map((d, idx) => ({
          ...d,
          humanHits: idx === 0 ? 500 : 0,
          inquiriesCount: idx === 0 ? 3 : 0,
        })),
      },
    };
    const convFacts = wallFacts({ analytics: convAnalytics, totalPages: 68, overallScore: 95, activeAgentsCount: 5 }, liveSite);
    expect(buildOperatorTrendSummary(convAnalytics, convFacts, 30).conversionRateLabel).toBe("0.6%");

    // ModuleBriefs valueMain + valueSub 验证
    const briefs = buildOperatorModuleBriefs(SIX_MODULES, liveFacts, liveAnalytics, [], []);
    expect(briefs.find((b) => b.key === "analytics")).toMatchObject({ valueMain: "53", valueSub: "次访问 · 0 询盘" });
    expect(briefs.find((b) => b.key === "studio")).toMatchObject({ valueMain: "待发布", valueSub: "8 项阻断" });
    expect(briefs.find((b) => b.key === "seo-geo")).toMatchObject({ valueMain: "95 分", valueSub: "1 必改" });
    expect(briefs.find((b) => b.key === "structure")).toMatchObject({ valueMain: "62", valueSub: "页没人看" });
    expect(briefs.find((b) => b.key === "articles")).toMatchObject({ valueMain: "0", valueSub: "篇已发" });
    expect(briefs.find((b) => b.key === "flywheel")).toMatchObject({ valueMain: "未配置", valueSub: "待绑域名" });

    // 六大单模块顶部 Banner 验证
    const analyticsBanner = buildOperatorModuleBanner("analytics", liveFacts, liveAnalytics, []);
    expect(analyticsBanner.tag).toBe("需关注");
    expect(analyticsBanner.kpis.find((k) => k.label === "真人访问")?.value).toBe("53");
    expect(analyticsBanner.kpis.find((k) => k.label === "访问→询盘")?.value).toBe("0%");

    const studioBanner = buildOperatorModuleBanner("studio", liveFacts, liveAnalytics, []);
    expect(studioBanner.tag).toBe("待发布");
    expect(studioBanner.tone).toBe("urgent");
    expect(studioBanner.kpis[0]).toMatchObject({ label: "必须处理", value: "8" });

    const seoBanner = buildOperatorModuleBanner("seo-geo", liveFacts, liveAnalytics, []);
    expect(seoBanner.tag).toBe("1 必改");
    expect(seoBanner.kpis[0]).toMatchObject({ label: "健康分", value: "95" });

    const structureBanner = buildOperatorModuleBanner("structure", liveFacts, liveAnalytics, []);
    expect(structureBanner.tag).toBe("需关注");
    expect(structureBanner.kpis.find((k) => k.label === "没人看过")?.value).toBe("62");

    const articlesBanner = buildOperatorModuleBanner("articles", liveFacts, liveAnalytics, []);
    expect(articlesBanner.tag).toBe("未开始");
    expect(articlesBanner.kpis[0]).toMatchObject({ label: "已发文章", value: "0" });

    const flywheelBanner = buildOperatorModuleBanner("flywheel", liveFacts, liveAnalytics, []);
    expect(flywheelBanner.tag).toBe("未配置");
    expect(flywheelBanner.kpis[0]).toMatchObject({ label: "自动巡检", value: "未配置" });

    // 未采集站点 Banner 不编造数字
    const coldAnalyticsBanner = buildOperatorModuleBanner("analytics", coldFacts, base, []);
    expect(coldAnalyticsBanner.kpis.find((k) => k.label === "真人访问")?.value).toBe("未采集");
    expect(coldAnalyticsBanner.kpis.find((k) => k.label === "访问→询盘")?.value).toBe("—");
  });

  it("buildOperatorFeedItems 与 buildOperatorCrawlSpotlight 按真实数据生成可滚动清单与热页引擎榜", () => {
    const { analytics: base, site } = makeFixture();
    const richAnalytics: SiteAnalyticsDashboardResponse = {
      ...base,
      dataSources: {
        ...base.dataSources,
        telemetry: { collected: true, probeEventsLast48h: 6 },
      },
      topCrawledPaths: [
        { path: "/en/products/pt-601", hits: 8, bots: ["Googlebot", "OAI-SearchBot"] },
        { path: "/en", hits: 4, bots: ["Googlebot"] },
      ],
      zeroCrawlPages: ["/en/products/pt-602", "/zh/products/pt-603", "/en/about"],
      structure: {
        ...base.structure,
        recommendations: [
          { id: "rec-nav", severity: "warning", title: "为产品详情页补充相关推荐内链", detail: "提升深层产品页曝光" },
        ],
      },
      dailyCrawlers: [
        {
          date: "2026-12-30",
          totalHits: 20,
          botHits: 12,
          searchCitationHits: 10,
          openaiLiveAdsHits: 2,
          aiTrainingHits: 0,
          humanHits: 8,
          byBot: { Googlebot: 9, "OAI-SearchBot": 3 },
          status2xx: 20,
          status3xx: 0,
          status4xx: 0,
          status5xx: 0,
          avgTtfbMs: 95,
        },
      ],
    };
    const facts = wallFacts(
      { analytics: richAnalytics, totalPages: 68, overallScore: 95, activeAgentsCount: 5 },
      { ...site, status: "online", published: true },
    );
    const issues = buildTodayPriorityIssues({ analytics: richAnalytics, site, isAdmin: true, pendingOpsCount: 0, exceptions: [] });
    const feed = buildOperatorFeedItems(issues, richAnalytics, facts);
    expect(feed.length).toBeGreaterThan(issues.length);
    expect(feed.some((item) => item.kind === "page" && item.path === "/en/products/pt-602")).toBe(true);
    // 同名结构建议不重复出现；当 issues 为空时由结构建议兜底入列
    expect(feed.filter((item) => item.headline.includes("相关推荐内链"))).toHaveLength(1);
    const structOnlyFeed = buildOperatorFeedItems([], richAnalytics, facts);
    expect(structOnlyFeed.some((item) => item.kind === "structure")).toBe(true);

    const spotlight = buildOperatorCrawlSpotlight(richAnalytics, facts);
    expect(spotlight.collected).toBe(true);
    expect(spotlight.pages[0]).toMatchObject({ valueText: "8 次" });
    expect(spotlight.pages[0].label).toContain("pt-601");
    expect(spotlight.engines[0]).toMatchObject({ label: "Google 搜索", valueText: "9 次" });
    expect(spotlight.blockedTrainersCount).toBe(6);

    // 未采集时不把零访问页面注入滚动清单
    const coldFeed = buildOperatorFeedItems(issues, base, wallFacts({ analytics: base, totalPages: 24, overallScore: 84, activeAgentsCount: 5 }, site));
    expect(coldFeed.some((item) => item.kind === "page")).toBe(false);
  });
});
