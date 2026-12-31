import { describe, expect, it } from "vitest";
import type {
  CrawlerEventRecord,
  DailyCrawlerBucket,
  MaintenanceCopilotStateResponse,
  OperationsWallOrder,
  SiteAnalyticsDashboardResponse,
  SiteHistoryEvent,
  SiteLifecycleDayPoint,
  SpecialistAgentState,
  TenantSiteItem,
} from "@siteforge/contracts";
import type { TodayIssueItem } from "../apps/platform/src/admin/views/mission-control/MissionControlTypes";
import { wallFacts } from "../apps/platform/src/admin/views/mission-control/wall-summary";
import { buildSiteAnalyticsDemoData } from "../apps/platform/src/admin/views/site-analytics-demo";
import {
  buildAgentReasoning,
  buildCommandTrendSeries,
  buildControlledPages,
  buildCrawlerRadar,
  buildGlobalMarketNodes,
  getRingAgent,
  WALL_RING_AGENTS,
  type WallModuleKey,
} from "../apps/platform/src/admin/views/mission-control/wall-command-data";

/** 生成连续 UTC 日期序列（升序，截至 endDate）。 */
function makeDateSequence(count: number, endDate = "2026-12-29"): string[] {
  const endMs = Date.parse(`${endDate}T00:00:00.000Z`);
  return Array.from({ length: count }, (_, idx) => {
    const offset = count - 1 - idx;
    return new Date(endMs - offset * 86_400_000).toISOString().slice(0, 10);
  });
}

/** 构造单个空的每日爬虫聚合桶（模拟真实冷启动站点补零结构）。 */
function makeEmptyCrawlerBucket(date: string): DailyCrawlerBucket {
  return {
    date,
    totalHits: 0,
    botHits: 0,
    searchCitationHits: 0,
    openaiLiveAdsHits: 0,
    aiTrainingHits: 0,
    humanHits: 0,
    byBot: {},
    status2xx: 0,
    status3xx: 0,
    status4xx: 0,
    status5xx: 0,
    avgTtfbMs: 0,
  };
}

/** 构造单个生命周期自然日数据点。 */
function makeLifecycleDay(
  date: string,
  overrides: Partial<SiteLifecycleDayPoint> = {},
): SiteLifecycleDayPoint {
  return {
    date,
    trafficCollected: false,
    totalHits: 0,
    botHits: 0,
    searchCitationHits: 0,
    openaiLiveAdsHits: 0,
    aiTrainingHits: 0,
    humanHits: 0,
    avgTtfbMs: null,
    errorRate: null,
    inquiriesCount: 0,
    aiInquiriesCount: 0,
    seoScore: 86,
    pagesCount: 24,
    liveCheckTotal: 0,
    liveCheckPassed: 0,
    eventIds: [],
    ...overrides,
  };
}

/** 构造标准站点分析测试夹具（默认冷启动未采集态，可按需注入真实遥测）。 */
function makeAnalyticsFixture(
  overrides: Partial<SiteAnalyticsDashboardResponse> = {},
): SiteAnalyticsDashboardResponse {
  const dates30 = makeDateSequence(30, "2026-12-29");
  return {
    slug: "bellmont-valves",
    days: 30,
    generatedAt: "2026-12-29T10:00:00.000Z",
    lifecycle: {
      stage: "L1_COLD_START",
      label: "L1 冷启动",
      domainAgeDays: 30,
      indexedPagesEstimate: 18,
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
      updatedAt: "2026-12-29T00:00:00.000Z",
    },
    eightLayer: {
      auditedAt: "2026-12-29T09:00:00.000Z",
      tenantId: "bellmont-valves",
      weightedScore: 88,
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
          id: "L6_specs_tolerance",
          layer: "L6",
          impact: "high",
          weightPoints: 10,
          priority: "P0",
          owner: "seo",
          title: "球阀公差与压力等级原件锚点缺失",
          status: "fail",
          evidence: "4 款型号缺少测试标准锚点",
          remediation: "从企业事实库回填压力等级原件锚点",
          urlOrFile: "/en/products/cryogenic-ball-valve",
        },
      ],
      activeRules: [],
      lifecycle: {
        stage: "L1_COLD_START",
        label: "L1 冷启动",
        domainAgeDays: 30,
        indexedPagesEstimate: 18,
        totalPages: 24,
        seoFocus: "基础收录",
        geoFocus: "结构化规格",
        forbiddenRedlines: [],
        graduationCriteria: [],
        indexNowQuota: { initialMax: 20, dailyMax: 10, pushedToday: 0 },
      },
    },
    structure: {
      tenantId: "bellmont-valves",
      auditedAt: "2026-12-29T09:00:00.000Z",
      totalPages: 24,
      maxDepth: 4,
      orphanPages: ["/en/products/orphan-gate-valve"],
      deepPages: ["/en/products/orphan-gate-valve"],
      avgInboundLinks: 2.3,
      mainBodyLinkDensity: 0.42,
      weakAnchorRatio: 0.08,
      hreflangReciprocalRate: 1,
      canonicalSelfRefRate: 1,
      commercialPageTypes: [],
      facetedGuardActive: true,
      discontinuedRedirects: [],
      nodes: [],
      recommendations: [],
    },
    dailyCrawlers: dates30.map((d) => makeEmptyCrawlerBucket(d)),
    monthlyCrawlers: [],
    dailySeo: [],
    topCrawledPaths: [],
    zeroCrawlPages: [],
    zeroCrawlPageTotal: 0,
    recentBotEvents: [],
    inquiryAttribution: { total: 0, last30d: 0, bySource: [] },
    lifecycleTimeline: {
      originDate: dates30[0],
      endDate: dates30[dates30.length - 1],
      totalDays: dates30.length,
      defaultGranularity: "day",
      daily: dates30.map((d) => makeLifecycleDay(d)),
    },
    history: {
      publishedAt: "2026-12-01T00:00:00.000Z",
      firstEventAt: "2026-12-01T00:00:00.000Z",
      runningDays: 28,
      releasesCount: 2,
      rollbacksCount: 0,
      scoreFrom: 76,
      scoreNow: 88,
      pagesNow: 24,
      totalEvents: 0,
      events: [],
    },
    dataSources: {
      timezone: "UTC",
      telemetry: { collected: false, probeEventsLast48h: 0 },
      searchConsole: { connected: false },
      inquiries: { storeExists: false },
      liveCheck: { configured: true, scheduled: true, windowTotal: 0, windowPassed: 0 },
      fieldVitals: { state: "not_configured", samples: 0, minimum: 25, overBudget: [] },
    },
    ...overrides,
  };
}

/** 构造站点元数据测试夹具。 */
function makeSiteFixture(overrides: Partial<TenantSiteItem> = {}): TenantSiteItem {
  return {
    slug: "bellmont-valves",
    name: "贝蒙阀门",
    legal_name: "Bellmont Industrial Valves Co.",
    domain: "https://bellmont.example.com",
    preview_url: "/sites/bellmont-valves/en",
    locales: ["en", "de", "ru"],
    default_locale: "en",
    status: "online",
    delivery_mode: "fleet-hosted",
    pages_count: 24,
    products_count: 12,
    inquiries_count: 0,
    geo_score: 88,
    updated_at: "2026-12-29T09:00:00.000Z",
    published_articles_count: 2,
    draft_articles_count: 1,
    pending_faq_drafts_count: 2,
    ...overrides,
  };
}

/** 构造 AI 专员列表夹具。 */
function makeSpecialistsFixture(): SpecialistAgentState[] {
  return [
    {
      id: "seo",
      name: "SEO/GEO 巡检员",
      roleTitle: "技术体检与 AI 搜索可见度",
      status: "attention",
      statusLabel: "存在必改",
      headline: "发现 1 项 L6 参数原件锚点阻断",
      metricText: "88 分",
      pendingCount: 1,
      targetModule: "seo-geo",
      evidence: ["L6 层 4 款球阀缺压力等级锚点", "其余 7 层门禁全部通过"],
      recommendedActionLabel: "生成并审核 SEO/GEO 补丁",
    },
    {
      id: "design",
      name: "网页视觉设计师",
      roleTitle: "首屏转化与多端视觉",
      status: "active",
      statusLabel: "实时守护",
      headline: "线上桌面与移动端布局正常",
      metricText: "v2.4",
      pendingCount: 0,
      targetModule: "studio",
      evidence: ["首屏 LCP 1.2s", "移动端 CTA 按钮可见"],
    },
    {
      id: "struct",
      name: "站内结构架构师",
      roleTitle: "分类层级与内链拓扑",
      status: "attention",
      statusLabel: "发现孤立页",
      headline: "存在 1 个 4 跳孤立产品页",
      metricText: "1 孤立页",
      pendingCount: 1,
      targetModule: "structure",
      evidence: ["/en/products/orphan-gate-valve 无分类入口", "最大深度 4 跳"],
    },
    {
      id: "writer",
      name: "内容与 FAQ 主笔",
      roleTitle: "多语种技术文章与问答",
      status: "attention",
      statusLabel: "待审核",
      headline: "1 篇行业选型草稿等待发布",
      metricText: "1 篇待审",
      pendingCount: 1,
      targetModule: "articles",
      evidence: ["《低温球阀密封选型指南》已完成规格校对"],
    },
    {
      id: "bot",
      name: "流量与爬虫守门员",
      roleTitle: "搜索引擎与 AI 爬虫访问治理",
      status: "active",
      statusLabel: "实时守护",
      headline: "6 类训练爬虫拦截规则生效中",
      metricText: "正常",
      pendingCount: 0,
      targetModule: "analytics",
      evidence: ["OAI-SearchBot 允许访问", "GPTBot / CCBot 已拦截"],
    },
  ];
}

describe("wall-command-data: 6 位 AI 专员协同环与实时思考链", () => {
  it("准确定义 6 位外圈 AI 专员节点、色值与左右槽位布局", () => {
    expect(WALL_RING_AGENTS).toHaveLength(6);
    expect(
      WALL_RING_AGENTS.map((a) => [a.key, a.label, a.color, a.side, a.slot]),
    ).toEqual([
      ["analytics", "数据转化", "#59A5F5", "left", 0],
      ["studio", "视觉改版", "#A78BFA", "left", 1],
      ["seo-geo", "SEO/GEO", "#F87171", "left", 2],
      ["structure", "站点结构", "#42D3F2", "right", 0],
      ["articles", "文章主笔", "#F5BF56", "right", 1],
      ["flywheel", "爬虫飞轮", "#52E8C0", "right", 2],
    ]);

    for (const agent of WALL_RING_AGENTS) {
      expect(getRingAgent(agent.key)).toBe(agent);
    }
  });

  it("从真实派单、高优待办、动态日志与专员证据派生 3 步实时思考链", () => {
    const analytics = makeAnalyticsFixture();
    const facts = wallFacts(
      { analytics, totalPages: 24, overallScore: 88, activeAgentsCount: 5 },
      makeSiteFixture(),
    );
    const specialists = makeSpecialistsFixture();
    const issue: TodayIssueItem = {
      id: "probe-l6-fail",
      title: "球阀公差与压力等级原件锚点缺失",
      why: "4 款型号缺少测试标准锚点",
      how: "从企业事实库回填压力等级原件锚点",
      severity: "critical",
      baseColumn: "critical",
      kanbanColumn: "critical",
      layerTag: "L6 · 防幻觉",
      targetModule: "seo-geo",
      actionLabel: "生成补丁",
    };
    const activities: MaintenanceCopilotStateResponse["activities"] = [
      {
        id: "act-1",
        specialistId: "seo",
        specialistName: "SEO/GEO 巡检员",
        text: "已完成 24 页结构化 Schema 复核，定位 L6 原件缺失页",
        tone: "warn",
        at: "2026-12-29T09:50:00.000Z",
      },
    ];
    const runningOrder: OperationsWallOrder = {
      id: "ord-run-1",
      at: "2026-12-29T09:59:00.000Z",
      status: "running",
      module: "articles",
      task: "article_draft",
      summary: "正在撰写《低温球阀选型指南》英文稿",
      details: [],
    };
    const reviewOrder: OperationsWallOrder = {
      id: "ord-rev-1",
      at: "2026-12-29T09:30:00.000Z",
      status: "review",
      module: "seo-geo",
      task: "seo_plan",
      review: { kind: "seo", ids: ["fix-1"] },
      summary: "已生成 1 项 L6 参数锚点修复补丁，待审核",
      details: [],
    };

    const seoReasoning = buildAgentReasoning("seo-geo", {
      specialists,
      issues: [issue],
      orders: [reviewOrder],
      activities,
      facts,
      analytics,
      focus: issue,
    });
    expect(seoReasoning.steps).toHaveLength(3);
    expect(seoReasoning.phaseLabel).toBe("LIVE · 1 项待办");
    expect(seoReasoning.steps[0].tag).toBe("巡检捕获");
    expect(seoReasoning.steps[0].text).toContain("4 款型号缺少测试标准锚点");
    expect(seoReasoning.steps[1].tag).toBe("事实核验");
    expect(seoReasoning.steps[1].text).toContain("已完成 24 页结构化 Schema 复核");
    expect(seoReasoning.steps[2].tag).toBe("待审核");
    expect(seoReasoning.steps[2].highlight).toBe("等待确认");

    const articleReasoning = buildAgentReasoning("articles", {
      specialists,
      issues: [],
      orders: [runningOrder],
      activities: [],
      facts,
      analytics,
    });
    expect(articleReasoning.phaseLabel).toBe("SYNC · 执行中");
    expect(articleReasoning.steps[0]).toMatchObject({
      tag: "派单执行",
      highlight: "执行中",
    });
    expect(articleReasoning.steps[0].text).toContain("低温球阀选型指南");
  });

  it("所有 6 个板块在 0 待办与 0 派单时优雅降级为诚实实况监测文案", () => {
    const analytics = makeAnalyticsFixture();
    const facts = wallFacts(
      { analytics, totalPages: 24, overallScore: 88, activeAgentsCount: 5 },
      makeSiteFixture(),
    );
    const allModules: WallModuleKey[] = [
      "analytics",
      "studio",
      "seo-geo",
      "structure",
      "articles",
      "flywheel",
    ];
    for (const mod of allModules) {
      const res = buildAgentReasoning(mod, {
        specialists: [],
        issues: [],
        orders: [],
        activities: [],
        facts,
        analytics,
      });
      expect(res.phaseLabel).toBe("LIVE · 3/3");
      expect(res.steps).toHaveLength(3);
      for (const step of res.steps) {
        expect(step.tag.length).toBeGreaterThan(0);
        expect(step.text.length).toBeGreaterThan(0);
      }
    }
  });
});

describe("wall-command-data: 爬虫雷达、盯防落地页与全球买方热点映射", () => {
  it("优先按 dailyCrawlers.byBot 汇总前 4 名非真人爬虫，缺失时回退至 recentBotEvents 与分桶计数", () => {
    const analytics = makeAnalyticsFixture({
      dataSources: {
        timezone: "UTC",
        telemetry: { collected: true, probeEventsLast48h: 2 },
        searchConsole: { connected: false },
        inquiries: { storeExists: true },
        liveCheck: { configured: true, scheduled: true, windowTotal: 10, windowPassed: 10 },
        fieldVitals: { state: "not_configured", samples: 0, minimum: 25, overBudget: [] },
      },
      dailyCrawlers: [
        {
          ...makeEmptyCrawlerBucket("2026-12-28"),
          totalHits: 210,
          botHits: 180,
          humanHits: 30,
          byBot: {
            Googlebot: 95,
            "OAI-SearchBot": 42,
            PerplexityBot: 25,
            ClaudeBot: 12,
            YandexBot: 6,
            human: 30,
          },
        },
        {
          ...makeEmptyCrawlerBucket("2026-12-29"),
          totalHits: 90,
          botHits: 70,
          humanHits: 20,
          byBot: {
            Googlebot: 40,
            "OAI-SearchBot": 30,
            human: 20,
          },
        },
      ],
    });

    const radar = buildCrawlerRadar(analytics);
    expect(radar.collected).toBe(true);
    expect(radar.totalHits).toBe(250);
    expect(radar.rows).toHaveLength(4);
    expect(radar.rows.map((r) => [r.name, r.hits])).toEqual([
      ["Googlebot", 135],
      ["OAI-Search", 72],
      ["Perplexity", 25],
      ["ClaudeBot", 12],
    ]);
    expect(radar.rows[0].ratio).toBe(1);
    expect(radar.rows.every((r) => r.ratio >= 0.08 && r.ratio <= 1)).toBe(true);

    // 回退 1：byBot 为空时从 recentBotEvents 提取真实爬虫事件（排除 human）
    const fromEvents = buildCrawlerRadar(
      makeAnalyticsFixture({
        dailyCrawlers: [],
        recentBotEvents: [
          {
            at: "2026-12-29T08:00:00.000Z",
            bot: "OAI-SearchBot",
            tier: "search_citation",
            path: "/en/products/ball-valve",
            status: 200,
            ttfbMs: 85,
            source: "live_traffic",
          },
          {
            at: "2026-12-29T08:10:00.000Z",
            bot: "OAI-SearchBot",
            tier: "search_citation",
            path: "/en/specs",
            status: 200,
            ttfbMs: 90,
            source: "live_traffic",
          },
          {
            at: "2026-12-29T08:12:00.000Z",
            bot: "PerplexityBot",
            tier: "search_citation",
            path: "/en/products/ball-valve",
            status: 200,
            ttfbMs: 74,
            source: "live_traffic",
          },
          {
            at: "2026-12-29T08:15:00.000Z",
            bot: "human",
            tier: "human",
            path: "/en/contact",
            status: 200,
            ttfbMs: 60,
            source: "live_traffic",
          },
        ],
      }),
    );
    expect(fromEvents.collected).toBe(true);
    expect(fromEvents.totalHits).toBe(3);
    expect(fromEvents.rows.map((r) => [r.name, r.hits])).toEqual([
      ["OAI-Search", 2],
      ["Perplexity", 1],
    ]);

    // 回退 2：byBot 和 recentBotEvents 均为空时，从分桶字段聚合
    const fromBuckets = buildCrawlerRadar(
      makeAnalyticsFixture({
        dailyCrawlers: [
          {
            ...makeEmptyCrawlerBucket("2026-12-29"),
            totalHits: 50,
            botHits: 40,
            searchCitationHits: 22,
            openaiLiveAdsHits: 10,
            aiTrainingHits: 5,
            humanHits: 10,
          },
        ],
      }),
    );
    expect(fromBuckets.collected).toBe(true);
    expect(fromBuckets.totalHits).toBe(40);
    expect(fromBuckets.rows.map((r) => [r.id, r.hits])).toEqual([
      ["search_citation", 22],
      ["openai_live", 10],
      ["ai_training", 5],
      ["other_bot", 3],
    ]);
  });

  it("从热门询盘产品、SEO 阻断页、高频抓取路径与草稿构造最多 4 个盯防落地页", () => {
    const analytics = makeAnalyticsFixture({
      topCrawledPaths: [
        { path: "/en/articles/cryogenic-selection", hits: 64, bots: ["OAI-SearchBot"] },
        { path: "/en", hits: 52, bots: ["Googlebot"] },
        { path: "/en/faq", hits: 31, bots: ["PerplexityBot"] },
      ],
    });
    const site = makeSiteFixture({
      candidate_id: "cand-12",
      inquiry_products_30d: [{ name: "API 6D 低温球阀", count: 7 }],
    });
    const facts = wallFacts(
      { analytics, totalPages: 24, overallScore: 88, activeAgentsCount: 5 },
      site,
    );

    const pages = buildControlledPages(analytics, facts, []);
    expect(pages).toHaveLength(4);
    expect(pages[0]).toMatchObject({
      moduleKey: "analytics",
      name: "API 6D 低温球阀",
      badge: "7 询盘",
    });
    expect(pages[1]).toMatchObject({
      moduleKey: "seo-geo",
      badge: "1 项必改",
      tone: "coral",
    });
    expect(pages.some((p) => p.moduleKey === "articles" && p.badge === "64 次抓取")).toBe(true);
    expect(pages.some((p) => p.moduleKey === "studio" && p.badge === "52 次抓取")).toBe(true);
  });

  it("有真实真人访问量时，全球 6 城热度按语种与来源加权分配且总和严格等于实测访问量", () => {
    const dates = makeDateSequence(30, "2026-12-29");
    const analytics = makeAnalyticsFixture({
      dataSources: {
        timezone: "UTC",
        telemetry: { collected: true, probeEventsLast48h: 1 },
        searchConsole: { connected: false },
        inquiries: { storeExists: true },
        liveCheck: { configured: true, scheduled: true, windowTotal: 10, windowPassed: 10 },
        fieldVitals: { state: "not_configured", samples: 0, minimum: 25, overBudget: [] },
      },
      inquiryAttribution: {
        total: 5,
        last30d: 5,
        bySource: [
          { source: "yandex", label: "Yandex", count: 2, count30d: 2, share: 0.4 },
          { source: "chatgpt", label: "ChatGPT", count: 3, count30d: 3, share: 0.6 },
        ],
      },
      lifecycleTimeline: {
        originDate: dates[0],
        endDate: dates[dates.length - 1],
        totalDays: 30,
        defaultGranularity: "day",
        daily: dates.map((d, idx) =>
          makeLifecycleDay(d, {
            trafficCollected: true,
            humanHits: idx === 29 ? 107 : 10,
            botHits: 20,
            inquiriesCount: idx >= 25 ? 1 : 0,
            aiInquiriesCount: idx >= 27 ? 1 : 0,
          }),
        ),
      },
    });
    const facts = wallFacts(
      { analytics, totalPages: 24, overallScore: 88, activeAgentsCount: 5 },
      makeSiteFixture({ locales: ["en", "ru"] }),
    );
    expect(facts.latest.visits).toBe(397);

    const markets = buildGlobalMarketNodes(facts, analytics, false);
    expect(markets.isStandby).toBe(false);
    expect(markets.totalVisits).toBe(397);
    expect(markets.nodes).toHaveLength(6);
    expect(markets.nodes[0]?.name).toBe("真人访客");
    expect(markets.nodes[0]?.visits).toBe(397);
    expect(markets.nodes[0]?.statLabel).toBe("397 次");
    expect(markets.nodes.some((n) => n.name === "AI 来源询盘" && n.visits === 3)).toBe(true);
    expect(markets.nodes.every((n) => !["东京", "新德里", "新加坡", "迪拜", "悉尼", "莫斯科"].includes(n.name))).toBe(true);
  });
});

describe("wall-command-data: 冷启动诚实性（绝不虚构访问、抓取或推演数字）", () => {
  it("未采集冷启动站（含补零 dailyCrawlers 桶）在爬虫雷达、来源信标和走势图中均不编造数字", () => {
    const analytics = makeAnalyticsFixture();
    // 确认夹具包含真实后端行为：telemetry.collected=false 但 dailyCrawlers 有 30 个补零桶
    expect(analytics.dataSources.telemetry.collected).toBe(false);
    expect(analytics.dailyCrawlers).toHaveLength(30);

    const radar = buildCrawlerRadar(analytics);
    expect(radar.collected).toBe(false);
    expect(radar.totalHits).toBe(0);
    expect(radar.rows).toHaveLength(4);
    expect(radar.rows.every((r) => r.hits === 0 && r.ratio === 0 && r.statusText === "待采集")).toBe(
      true,
    );

    const facts = wallFacts(
      { analytics, totalPages: 24, overallScore: 88, activeAgentsCount: 5 },
      makeSiteFixture({ draft_articles_count: 0, published_articles_count: 0 }),
    );
    expect(facts.latest.visits).toBeNull();
    expect(facts.latest.crawls).toBeNull();
    expect(facts.latest.inquiries).toBeNull();

    const markets = buildGlobalMarketNodes(facts, analytics, false);
    expect(markets.isStandby).toBe(true);
    expect(markets.totalVisits).toBeNull();
    // 前 5 个通道（真人访客 + 4 爬虫引擎）均诚实显示待采集，第 6 槽如实展示 1 项体检阻断告警
    expect(markets.nodes.slice(0, 5).every((n) => n.visits === null && n.statLabel === "待采集")).toBe(true);
    expect(markets.nodes[5]?.id).toBe("source-seo-blockers");
    expect(markets.nodes[5]?.alert).toBe(true);

    const pages = buildControlledPages(analytics, facts, []);
    expect(pages.length).toBeGreaterThan(0);
    expect(pages.length).toBeLessThanOrEqual(4);
    expect(pages.every((p) => !p.badge.includes("次抓取") && !p.badge.includes("询盘"))).toBe(true);

    const trend = buildCommandTrendSeries(analytics, facts, 30);
    expect(trend.hasSignal).toBe(false);
    expect(trend.hasCollectedTraffic).toBe(false);
    expect(trend.hasInquiries).toBe(false);
    expect(trend.forecast).toBeNull();
    expect(trend.takeaway).toContain("待采集");
  });

  it("已采集但全零访问/抓取时显示监测中与 0，不生成线性推演", () => {
    const dates = makeDateSequence(10, "2026-12-29");
    const analytics = makeAnalyticsFixture({
      dataSources: {
        timezone: "UTC",
        telemetry: { collected: true, probeEventsLast48h: 0 },
        searchConsole: { connected: false },
        inquiries: { storeExists: true },
        liveCheck: { configured: true, scheduled: true, windowTotal: 0, windowPassed: 0 },
        fieldVitals: { state: "not_configured", samples: 0, minimum: 25, overBudget: [] },
      },
      lifecycleTimeline: {
        originDate: dates[0],
        endDate: dates[dates.length - 1],
        totalDays: 10,
        defaultGranularity: "day",
        daily: dates.map((d) =>
          makeLifecycleDay(d, { trafficCollected: true, humanHits: 0, botHits: 0 }),
        ),
      },
    });
    const facts = wallFacts(
      { analytics, totalPages: 24, overallScore: 88, activeAgentsCount: 5 },
      makeSiteFixture(),
    );

    const radar = buildCrawlerRadar(analytics);
    expect(radar.collected).toBe(true);
    expect(radar.totalHits).toBe(0);
    expect(radar.rows.every((r) => r.hits === 0 && r.statusText === "0")).toBe(true);

    const markets = buildGlobalMarketNodes(facts, analytics, false);
    expect(markets.isStandby).toBe(true);
    expect(markets.totalVisits).toBe(0);
    expect(markets.nodes.slice(0, 5).every((n) => n.visits === null && n.statLabel === "0 次")).toBe(true);

    const trend = buildCommandTrendSeries(analytics, facts, 7);
    expect(trend.hasSignal).toBe(false);
    expect(trend.forecast).toBeNull();
  });

  it("有效采集样本少于 4 天或时间轴为空时，线性推演返回 null", () => {
    const dates = makeDateSequence(7, "2026-12-29");
    const sparseAnalytics = makeAnalyticsFixture({
      lifecycleTimeline: {
        originDate: dates[0],
        endDate: dates[dates.length - 1],
        totalDays: 7,
        defaultGranularity: "day",
        daily: dates.map((d, idx) =>
          makeLifecycleDay(d, {
            trafficCollected: idx >= 4, // 仅 3 天有效采集
            humanHits: idx >= 4 ? 15 + idx : 0,
            botHits: idx >= 4 ? 20 + idx : 0,
          }),
        ),
      },
    });
    const facts = wallFacts(
      { analytics: sparseAnalytics, totalPages: 24, overallScore: 88, activeAgentsCount: 5 },
      makeSiteFixture(),
    );

    const sparseTrend = buildCommandTrendSeries(sparseAnalytics, facts, 7);
    expect(sparseTrend.hasSignal).toBe(true);
    expect(sparseTrend.forecast).toBeNull();

    const emptyAnalytics = makeAnalyticsFixture({
      lifecycleTimeline: {
        originDate: "2026-12-29",
        endDate: "2026-12-29",
        totalDays: 0,
        defaultGranularity: "day",
        daily: [],
      },
    });
    const emptyTrend = buildCommandTrendSeries(emptyAnalytics, facts, 30);
    expect(emptyTrend.points).toEqual([]);
    expect(emptyTrend.events).toEqual([]);
    expect(emptyTrend.hasSignal).toBe(false);
    expect(emptyTrend.forecast).toBeNull();
  });
});

describe("wall-command-data: 爬虫首访提取与 7/30/90 天因果走势融合", () => {
  it("提取各爬虫家族最早首访、去重已有爬虫历史事件，并在 7/30/90 天窗口内干净降采样与合并", () => {
    const dates90 = makeDateSequence(90, "2026-12-29");
    const daily = dates90.map((date, idx) =>
      makeLifecycleDay(date, {
        trafficCollected: true,
        humanHits: 20 + Math.round(idx * 0.8),
        botHits: 35 + Math.round(idx * 1.4),
        totalHits: 55 + Math.round(idx * 2.2),
        inquiriesCount: idx % 10 === 0 ? 2 : idx % 15 === 0 ? 1 : 0,
        aiInquiriesCount: idx % 20 === 0 ? 1 : 0,
      }),
    );

    const historyEvents: SiteHistoryEvent[] = [
      {
        id: "hist-deploy",
        at: `${dates90[10]}T04:00:00.000Z`,
        date: dates90[10],
        category: "release",
        source: "deployment",
        version: "v2.0",
        title: "发布新版本上线",
        summary: "上线多语种工业参数目录与结构化规格页",
        actor: "admin",
        diffs: [{ label: "页面 +12", tone: "positive" }],
      },
      {
        id: "hist-seo",
        at: `${dates90[68]}T08:00:00.000Z`,
        date: dates90[68],
        category: "seo",
        source: "seo",
        title: "补齐产品 Schema 与 llms.txt",
        summary: "全站 L6 得分提升至 92 分",
        actor: "admin",
        diffs: [{ label: "体检 +9 分", tone: "positive" }],
      },
      {
        id: "hist-google-crawler",
        at: `${dates90[75]}T09:00:00.000Z`,
        date: dates90[75],
        category: "traffic",
        source: "crawler",
        version: "Googlebot 首访",
        title: "Googlebot 首次收录规格页",
        summary: "历史时间轴已记录当日 Googlebot 首访",
        actor: "Googlebot",
        diffs: [],
      },
      {
        id: "hist-article",
        at: `${dates90[85]}T10:00:00.000Z`,
        date: dates90[85],
        category: "content",
        source: "article",
        title: "发布文章：低温阀门选型白皮书",
        summary: "新增低温工况选型指南并互链 6 款产品",
        actor: "admin",
        diffs: [{ label: "文章 +1", tone: "positive" }],
      },
    ];

    const recentBotEvents: CrawlerEventRecord[] = [
      // OAI-SearchBot 多次到访：必须仅保留最早一次（dates90[84]）
      {
        at: `${dates90[88]}T12:00:00.000Z`,
        bot: "OAI-SearchBot",
        tier: "search_citation",
        path: "/en/products/ball-valve",
        status: 200,
        ttfbMs: 88,
        source: "live_traffic",
      },
      {
        at: `${dates90[84]}T06:30:00.000Z`,
        bot: "OAI-SearchBot",
        tier: "search_citation",
        path: "/llms.txt",
        status: 200,
        ttfbMs: 64,
        source: "live_traffic",
      },
      // PerplexityBot 首访在 30 天内但在 7 天窗口前（dates90[80]）
      {
        at: `${dates90[80]}T11:00:00.000Z`,
        bot: "PerplexityBot",
        tier: "search_citation",
        path: "/en/specs-catalog.json",
        status: 200,
        ttfbMs: 79,
        source: "live_traffic",
      },
      // Googlebot 与同日 hist-google-crawler 重复，应被去重
      {
        at: `${dates90[75]}T09:05:00.000Z`,
        bot: "Googlebot",
        tier: "search_citation",
        path: "/sitemap.xml",
        status: 200,
        ttfbMs: 52,
        source: "live_traffic",
      },
      // 真人访问不得作为爬虫首访信标
      {
        at: `${dates90[87]}T14:00:00.000Z`,
        bot: "human",
        tier: "human",
        path: "/en/contact",
        status: 200,
        ttfbMs: 45,
        source: "live_traffic",
      },
    ];

    const analytics = makeAnalyticsFixture({
      dataSources: {
        timezone: "UTC",
        telemetry: { collected: true, probeEventsLast48h: 2 },
        searchConsole: { connected: false },
        inquiries: { storeExists: true },
        liveCheck: { configured: true, scheduled: true, windowTotal: 10, windowPassed: 10 },
        fieldVitals: { state: "not_configured", samples: 0, minimum: 25, overBudget: [] },
      },
      lifecycleTimeline: {
        originDate: dates90[0],
        endDate: dates90[89],
        totalDays: 90,
        defaultGranularity: "day",
        daily,
      },
      history: {
        publishedAt: `${dates90[0]}T00:00:00.000Z`,
        firstEventAt: `${dates90[0]}T00:00:00.000Z`,
        runningDays: 90,
        releasesCount: 3,
        rollbacksCount: 0,
        scoreFrom: 76,
        scoreNow: 88,
        pagesNow: 24,
        totalEvents: historyEvents.length,
        events: historyEvents,
      },
      recentBotEvents,
    });
    const facts = wallFacts(
      { analytics, totalPages: 24, overallScore: 88, activeAgentsCount: 5 },
      makeSiteFixture(),
    );

    // 7 天窗口：保留全部 7 日点，包含 OAI-Search 最早首访（dates90[84]）且不含窗口外的 PerplexityBot
    const series7 = buildCommandTrendSeries(analytics, facts, 7);
    expect(series7.points).toHaveLength(7);
    expect(series7.forecast).not.toBeNull();
    expect(series7.forecast?.forecastVisits).toHaveLength(3);
    expect(series7.forecast?.forecastCrawls).toHaveLength(3);
    expect(series7.forecast?.basisDays).toBe(7);
    const oai7 = series7.events.find((e) => e.id.startsWith("crawler-first-oai-search-"));
    expect(oai7).toBeDefined();
    expect(oai7?.date).toBe(dates90[84]);
    expect(oai7?.source).toBe("crawler_first_seen");
    expect(series7.events.some((e) => e.id.includes("perplexity"))).toBe(false);
    expect(series7.events.some((e) => e.label.toLowerCase().includes("human"))).toBe(false);

    // 30 天窗口：降采样后 <= 16 点，合并爬虫首访与历史事件且同日 Googlebot 不重复
    const series30 = buildCommandTrendSeries(analytics, facts, 30);
    expect(series30.points.length).toBeLessThanOrEqual(16);
    expect(series30.events.length).toBeGreaterThanOrEqual(2);
    expect(series30.events.length).toBeLessThanOrEqual(4);
    expect(series30.events.some((e) => e.id.startsWith("crawler-first-googlebot-"))).toBe(false);
    for (let i = 1; i < series30.events.length; i += 1) {
      expect(series30.events[i].idx).toBeGreaterThanOrEqual(series30.events[i - 1].idx);
    }
    for (const ev of series30.events) {
      expect(ev.idx).toBeGreaterThanOrEqual(0);
      expect(ev.idx).toBeLessThan(series30.points.length);
      expect(ev.tag.length).toBeGreaterThan(0);
      expect(ev.desc.length).toBeGreaterThan(0);
      expect(ev.impact.length).toBeGreaterThan(0);
    }

    // 90 天窗口：智能降采样至 <= 20 点，且合并桶保留完整询盘总量
    const series90 = buildCommandTrendSeries(analytics, facts, 90);
    expect(series90.points.length).toBeGreaterThan(0);
    expect(series90.points.length).toBeLessThanOrEqual(20);
    const rawInquiries90 = daily.reduce((sum, d) => sum + d.inquiriesCount, 0);
    const mergedInquiries90 = series90.points.reduce((sum, p) => sum + p.inquiries, 0);
    expect(mergedInquiries90).toBe(rawInquiries90);
    expect(series90.accelStartIdx).not.toBeNull();
    expect(series90.forecast).not.toBeNull();
    expect(series90.forecast?.basisDays).toBe(14);
  });

  it("兼容 120 天完整演示样本，在 7/30/90 天窗口均产生无 NaN 的有效走势与推演", () => {
    const demoAnalytics = buildSiteAnalyticsDemoData(makeAnalyticsFixture(), makeSiteFixture());
    const facts = wallFacts(
      { analytics: demoAnalytics, totalPages: 48, overallScore: 91, activeAgentsCount: 5 },
      makeSiteFixture(),
    );
    for (const range of [7, 30, 90] as const) {
      const series = buildCommandTrendSeries(demoAnalytics, facts, range);
      expect(series.hasSignal).toBe(true);
      expect(series.points.length).toBeGreaterThan(0);
      expect(series.points.length).toBeLessThanOrEqual(20);
      expect(series.forecast).not.toBeNull();
      expect(Number.isFinite(series.maxTraffic)).toBe(true);
      expect(Number.isFinite(series.maxInquiries)).toBe(true);
      for (const pt of series.points) {
        expect(Number.isFinite(pt.visits)).toBe(true);
        expect(Number.isFinite(pt.crawls)).toBe(true);
      }
    }
  });
});
