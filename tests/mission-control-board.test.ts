import { describe, expect, it } from "vitest";
import type {
  CopilotExceptionCard,
  OperationsWallOrder,
  SiteAnalyticsDashboardResponse,
  TenantSiteItem,
} from "@siteforge/contracts";
import {
  buildHealthTrendMeta,
  buildTodayPriorityIssues,
  groupIssuesIntoKanbanColumns,
} from "../apps/platform/src/admin/views/mission-control/MissionControlTypes";
import { buildSiteAnalyticsDemoData, shouldPreviewSample } from "../apps/platform/src/admin/views/site-analytics-demo";
import { describeModules } from "../apps/platform/src/admin/views/mission-control/wall-module-summary";
import { buildWallQueue, visibleWallQueue } from "../apps/platform/src/admin/views/mission-control/wall-queue";
import { ALL_CHECKS, issueReview, planIssue, routeWallMessage, wallDialogCommand } from "../apps/platform/src/admin/views/mission-control/wall-routing";
import { capturedTraffic, groupWallIssues, wallComparison, wallFacts, wallIssueText, wallPeriod, wallSources } from "../apps/platform/src/admin/views/mission-control/wall-summary";
import {
  aggregateLifecycleBuckets, buildOverviewPeriod, defaultServiceMetric, periodResponseTime, summarizeEvents,
} from "../apps/platform/src/admin/views/analytics/lifecycle";
import { buildLifecycleChart } from "../apps/platform/src/admin/views/analytics/lifecycle-chart";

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
    lifecycleTimeline: {
      originDate: "2026-12-20", endDate: "2026-12-29", totalDays: 10, defaultGranularity: "day", daily: [],
    },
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

describe("大屏对话派单识别", () => {
  it("可以用对话打开待办、派单面板或历史回执，不误截具体任务", () => {
    expect(wallDialogCommand("处理待办事项")).toBe("tasks");
    expect(wallDialogCommand("查看派单记录")).toBe("records");
    expect(wallDialogCommand("我要派单")).toBe("picker");
    expect(wallDialogCommand("派单写一篇文章")).toBeUndefined();
  });
  it.each(["对买家有什么影响？", "待跟进的询盘等了多久？", "近 30 天询盘从哪来？", "怎么生成文章草稿",
    "不要发布文章", "不需要运行巡检", "如果调整首页主色会怎样", "为什么 SEO 降了", "可以写一篇文章吗",
    "查看上次巡检结果", "技术体检得分", "最近一次生成的改版候选", "查看历史派单记录"])(
    "普通提问或否定句不派单 · %s", text => expect(routeWallMessage(text, undefined, true)).toBeUndefined()
  );
  it.each([
    ["分析近 7 天的访问和询盘", "report"], ["把首页背景改为深蓝", "design_draft"], ["复查改版候选", "design_review"],
    ["给 SEO/GEO 生成修复方案", "seo_plan"], ["排查孤立页", "structure"], ["补齐未收录页的内链", "link_plan"],
    ["派给文章发布，写一篇《球阀选型指南》", "article_draft"], ["检查文章草稿", "articles"],
    ["帮我整理 FAQ", "faq"], ["运行全站巡检", "maintenance"], ["拦截训练爬虫", "bot_policy"],
  ])("派单给指定模块 · %s", (text, task) => {
    expect(routeWallMessage(text, undefined, true)?.tasks).toEqual([task]);
  });
  it("多模块派单去重，关联待办优先使用已有产物", () => {
    expect(routeWallMessage("给六个模块全部做一次检查", undefined, true)?.tasks).toEqual(ALL_CHECKS);
    expect(routeWallMessage("分析询盘、排查结构、检查内链、运行巡检", undefined, true)?.tasks)
      .toEqual(["report", "structure", "maintenance"]);
    const items = buildTodayPriorityIssues({ exceptions: [], isAdmin: true, pendingOpsCount: 0,
      site: { ...makeSiteFixture(), draft_articles_count: 2, published_articles_count: 0, new_inquiries_count: 3 } });
    const article = items.find(item => item.id === "todo-article-drafts")!;
    expect(items.some(item => item.id === "todo-first-article")).toBe(false);
    expect(issueReview(items.find(item => item.id === "todo-followups")!)).toEqual({ kind: "leads" });
    expect(issueReview(article)).toEqual({ kind: "articles" });
    expect(routeWallMessage("处理这条待办", article, true)).toEqual(planIssue(article, true));
    expect(planIssue(article, true).tasks).toEqual(["articles"]);
  });

  it("涉及文章发布、FAQ 和运营审批的对话只进入复核，不以派单代替确认", () => {
    expect(routeWallMessage("审核文章", undefined, true)?.review).toEqual({ kind: "articles" });
    expect(routeWallMessage("处理待审 FAQ", undefined, false)?.review).toEqual({ kind: "faq" });
    expect(routeWallMessage("批准运营提案", undefined, true)?.review).toEqual({ kind: "proposals" });
    expect(routeWallMessage("修掉必改问题", undefined, true)?.tasks).toEqual(["seo_plan"]);
    expect(routeWallMessage("取消发布文章", undefined, true)).toBeUndefined();
  });
});

describe("派单回执和待办合并", () => {
  const order: OperationsWallOrder = {
    id: "a", at: "2026-12-29T12:00:00.000Z", status: "review", module: "articles", task: "article_draft",
    review: { kind: "articles", id: "article-1" }, summary: "已生成草稿《工业选型》，尚未发布", details: [],
  };
  it("订单复用原待办，优先展示草稿标题并可直接审核同一篇，刷新后仍然只有一条", () => {
    const site = { ...makeSiteFixture(), draft_articles_count: 1, new_inquiries_count: 2 };
    const entries = buildTodayPriorityIssues({ exceptions: [], site, isAdmin: true, pendingOpsCount: 0 });
    const orders: OperationsWallOrder[] = [order, { ...order, id: "old" }, { ...order, id: "leads", module: "analytics",
      task: "report", review: { kind: "leads" }, summary: "2 条新询盘" }];
    const queue = buildWallQueue(entries, orders, site);
    expect(queue.length).toBe(entries.length);
    expect(queue.filter(item => item.wallOrderId)).toHaveLength(2);
    expect(queue[0]).toMatchObject({ id: "todo-article-drafts", wallOrderId: "a", title: "《工业选型》" });
    expect(issueReview(queue[0])).toEqual(order.review);
    expect(issueReview(queue[1])).toEqual({ kind: "leads" });
    expect(buildWallQueue(queue, orders, site)).toEqual(queue);
  });

  it("同一内链方案只排一次，普通检查与失败结果不会冒充审核任务", () => {
    const queue = buildWallQueue([], [
      { ...order, id: "seo", module: "seo-geo", task: "seo_plan", review: { kind: "seo", ids: ["s", "l"] } },
      { ...order, id: "link", module: "structure", task: "link_plan", review: { kind: "links", ids: ["l"] } },
      { ...order, id: "done", status: "done" }, { ...order, id: "error", status: "failed" },
    ]);
    expect(queue.map(item => issueReview(item))).toEqual([{ kind: "seo", ids: ["s"] }, { kind: "links", ids: ["l"] }]);
  });

  it("有多项必改时仍保留首要风险与直接审核入口", () => {
    const [review] = buildWallQueue([], [order]);
    const urgent = Array.from({ length: 7 }, (_, index) => ({ ...review, id: "risk" + index,
      kanbanColumn: "critical" as const, wallOrderId: undefined, wallReview: undefined }));
    const rows = visibleWallQueue(groupWallIssues([...urgent, review]).pending);
    expect(rows).toHaveLength(5);
    expect(rows[0].id).toBe("risk0");
    expect(rows[1]).toBe(review);
  });

  it("同一检查只等待复核最新报告，已复核结果归入完成，失败重试不冲掉旧报告", () => {
    const report: OperationsWallOrder = { ...order, id: "report1", task: "audit", module: "seo-geo",
      status: "manual", review: undefined, summary: "复查后仍有一项必改" };
    const recent = { ...report, id: "report2" };
    expect(buildWallQueue([], [recent, report]).map(item => item.wallOrderId)).toEqual(["report2"]);
    expect(buildWallQueue([], [{ ...recent, status: "failed" }, report])[0].wallOrderId).toBe("report1");
    const closed = buildWallQueue([], [{ ...recent, status: "done", checkedAt: new Date().toISOString() }, report]);
    expect(groupWallIssues(closed).pending).toHaveLength(0);
    expect(closed[0].isAutoCompleted).toBe(true);
  });
});

describe("AI 运营大屏与站点数据看板", () => {
  it("无询盘时给出表单核查结果，断采时不推断有多少页面无人访问", () => {
    const analytics = makeAnalyticsFixture();
    analytics.inquiryAttribution.total = 0;
    analytics.dataSources.inquiries.storeExists = false;
    const sample = analytics.eightLayer.probes[0];
    analytics.eightLayer.probes.push({
      ...sample, id: "L8_form_exists", layer: "L8", status: "warning",
      coverage: { checked: 3, passed: 2, unit: "form" },
    });
    for (const day of analytics.lifecycleTimeline.daily) day.trafficCollected = false;
    const facts = wallFacts({ analytics, totalPages: 24, overallScore: 86, activeAgentsCount: 5 }, makeSiteFixture());
    const cards = describeModules(facts, analytics, []);
    expect(cards.analytics).toMatchObject({ value: 2, unit: "处有效表单", next: "修复表单提交地址" });
    expect(cards.structure.unit).not.toBe("页无访问");
    expect(cards.flywheel.value).not.toBe("100%");
    expect(cards["seo-geo"].unit).toBe("项必改");
  });

  it("七日趋势和三十日渠道都来自同期明细，不将累计占比或缺失日期当成本期值", () => {
    const data = buildSiteAnalyticsDemoData({ ...makeAnalyticsFixture(), slug: "bellmont-valves" });
    const daily = data.lifecycleTimeline.daily;
    const week = wallPeriod(daily, true, 7);
    const month = wallPeriod(daily, true, 30);
    expect(week.latest).toMatchObject({ visits: 671, inquiries: 12, aiInquiries: 5, days: 7 });
    expect(wallComparison(week, "inquiries")?.delta).toBe(10);
    expect(wallComparison(week, "aiInquiries")?.delta).toBe(4);
    expect(wallComparison(wallPeriod(daily.slice(-13), true, 7), "inquiries")).toBeNull();
    const sources = data.inquiryAttribution.bySource;
    const rows = wallSources(sources, month.latest.inquiries);
    expect(rows.map(row => [row.label, row.count])).toEqual([["Google", 8], ["ChatGPT", 6], ["直接访问", 3]]);
    expect(wallSources(sources, week.latest.inquiries)).toEqual([]);
    expect(wallSources(sources.map(row => ({ ...row, count30d: undefined })), month.latest.inquiries)).toEqual([]);
    expect(wallSources([{ label: "未核实", source: "unexpected", count: 1, count30d: 1, share: 1 }], 1)[0].label).toBe("其他");
    daily.at(-9)!.trafficCollected = false;
    expect(wallComparison(wallPeriod(daily, true, 7), "visits")).toBeNull();
    expect(wallPeriod(daily, false, 7).latest.inquiries).toBeNull();
  });

  it("大屏按最近 30 个 UTC 自然日对比，断采或零基数不会产生误导的涨跌幅", () => {
    const analytics = buildSiteAnalyticsDemoData({ ...makeAnalyticsFixture(), slug: "bellmont-valves" });
    const state = { analytics, totalPages: 48, overallScore: 91, activeAgentsCount: 5 };
    const site = { ...makeSiteFixture(), new_inquiries_count: 3 };
    const facts = wallFacts(state, site);
    expect(facts.latest).toMatchObject({ inquiries: 17, aiInquiries: 6, visits: 2959, crawls: 6083 });
    expect(facts.previous).toMatchObject({ inquiries: 8, aiInquiries: 0, visits: 2276, crawls: 3756 });
    expect(wallComparison(facts, "inquiries")).toMatchObject({ delta: 9, label: "+9 条" });
    expect(wallComparison(facts, "visits")).toMatchObject({ delta: 683, label: "+30%" });
    expect(facts.newInquiries).toBe(3);
    const days = analytics.lifecycleTimeline.daily;
    for (const day of days.slice(-60, -30)) day.botHits = 0;
    expect(wallComparison(wallFacts(state, site), "crawls")?.label).toBe("+6083 次");
    days.at(-4)!.trafficCollected = false;
    expect(wallComparison(wallFacts(state, site), "visits")).toBeNull();
    for (const day of days) day.trafficCollected = false;
    analytics.dataSources.inquiries.storeExists = false;
    analytics.inquiryAttribution.total = 0;
    const empty = wallFacts(state, { ...site, published: false });
    expect(empty.online).toBe(false);
    expect(empty.latest).toMatchObject({ inquiries: null, aiInquiries: null, visits: null, crawls: null });
    expect(empty.responseMs).toBeNull();
    expect(empty.newInquiries).toBeUndefined();
  });

  it("日视图只统计当天，周视图只统计当周周一至今天，跨年也不混入上周或未来的数据", () => {
    const demo = buildSiteAnalyticsDemoData(makeAnalyticsFixture());
    const dates = ["2026-12-27", "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"];
    const daily = dates.map((date, i) => ({
      ...demo.lifecycleTimeline.daily[0], date, trafficCollected: true,
      botHits: i + 1, humanHits: 10 * i, inquiriesCount: i % 2,
    }));
    const timeline = { ...demo.lifecycleTimeline, originDate: dates[0], endDate: dates[5], totalDays: dates.length, daily };
    expect(buildOverviewPeriod(timeline, "day", true)).toEqual({
      startDate: dates[5], endDate: dates[5], bot: 6, human: 50, inquiries: 1,
    });
    expect(buildOverviewPeriod(timeline, "week", true)).toEqual({
      startDate: dates[1], endDate: dates[5], bot: 20, human: 150, inquiries: 3,
    });
    const monday = { ...timeline, endDate: dates[1] };
    expect(buildOverviewPeriod(monday, "week", true)).toEqual(buildOverviewPeriod(monday, "day", true));
    expect(buildOverviewPeriod({ ...timeline, endDate: dates[0] }, "week", true).startDate).toBe("2026-12-21");
  });

  it("今日未采集时不挪用昨日读数，保留真实零值与缺失询盘库的区别", () => {
    const { lifecycleTimeline: timeline } = buildSiteAnalyticsDemoData(makeAnalyticsFixture());
    const today = timeline.daily.at(-1)!;
    today.trafficCollected = false;
    today.inquiriesCount = 0;
    expect(buildOverviewPeriod(timeline, "day", true)).toMatchObject({ bot: null, human: null, inquiries: 0 });
    const yesterday = timeline.daily.at(-2)!;
    expect(buildOverviewPeriod(timeline, "week", false))
      .toMatchObject({ bot: yesterday.botHits, human: yesterday.humanHits, inquiries: null });
    today.trafficCollected = true;
    today.botHits = today.humanHits = 0;
    expect(buildOverviewPeriod(timeline, "day", true)).toMatchObject({ bot: 0, human: 0, inquiries: 0 });
    expect(buildOverviewPeriod({ ...timeline, daily: [] }, "day", true))
      .toMatchObject({ bot: null, human: null, inquiries: null });
  });

  it("只有贝蒙阀门未采集且没有真实询盘时才自动展示模拟数据", () => {
    const source = makeAnalyticsFixture();
    source.dataSources.telemetry.collected = false;
    source.inquiryAttribution.total = 0;
    expect(shouldPreviewSample(source.slug, source)).toBe(false);
    expect(shouldPreviewSample("bellmont-valves", source)).toBe(false);
    source.slug = "bellmont-valves";
    expect(shouldPreviewSample(source.slug, source)).toBe(true);
    const original = structuredClone(source);
    const sample = buildSiteAnalyticsDemoData(source, makeSiteFixture());
    expect(source).toEqual(original);
    expect(sample.history.events.some(e => e.title.includes("球阀"))).toBe(true);
    expect(sample.lifecycleTimeline.daily).toHaveLength(120);
    expect(sample.inquiryAttribution.total).toBe(sample.lifecycleTimeline.daily.reduce((n, d) => n + d.inquiriesCount, 0));
    expect(sample.inquiryAttribution.bySource.reduce((n, s) => n + s.count, 0)).toBe(sample.inquiryAttribution.total);
    source.inquiryAttribution.total = 1;
    expect(shouldPreviewSample(source.slug, source)).toBe(false);
    source.inquiryAttribution.total = 0;
    source.dataSources.telemetry.collected = true;
    expect(shouldPreviewSample(source.slug, source)).toBe(false);
  });

  it("区分未采集、零流量和正常流量，按请求数加权响应耗时", () => {
    const empty = { trafficCollected: false, botHits: 32, humanHits: 8 };
    const zero = { trafficCollected: true, botHits: 0, humanHits: 0 };
    expect(capturedTraffic([empty])).toBeNull();
    expect(capturedTraffic([empty, zero])).toEqual({ bot: 0, human: 0 });
    expect(capturedTraffic([{ ...empty, trafficCollected: true }, zero])).toEqual({ bot: 32, human: 8 });
    const daily = buildSiteAnalyticsDemoData(makeAnalyticsFixture()).lifecycleTimeline.daily;
    expect(periodResponseTime([
      { ...daily[0], totalHits: 30, avgTtfbMs: 1 },
      { ...daily[1], totalHits: 1, avgTtfbMs: 60 },
      { ...daily[2], totalHits: 3, avgTtfbMs: 120 },
    ], daily[1].date)).toBe(105);
  });

  it.each(["day", "week", "month"] as const)("图表和表格在 %s 粒度沿用同一日期范围与分类", (granularityMode) => {
    const demo = buildSiteAnalyticsDemoData({ ...makeAnalyticsFixture(), slug: "bellmont-valves", days: 7 });
    const daily = demo.lifecycleTimeline.daily;
    const eventById = new Map(demo.history.events.map(ev => [ev.id, ev]));
    const { buckets } = aggregateLifecycleBuckets({
      daily, eventById, granularityMode, rangePreset: "7d", eventCategoryFilter: "release",
    });
    expect(buckets.reduce((total, b) => total + b.daysCount, 0)).toBe(7);
    expect(buckets.reduce((total, b) => total + b.bot, 0)).toBe(capturedTraffic(daily.slice(-7))?.bot);
    expect(buckets.flatMap(b => b.events.map(e => e.id))).toEqual(["demo-dep-v4"]);
    expect(summarizeEvents(buckets)).toEqual({ all: 4, release: 1, content: 1, seo: 1, traffic: 1, ops: 0 });
    expect(defaultServiceMetric(buckets)).toBe("ttfb");
    expect(defaultServiceMetric(buckets.map(b => ({ ...b, avgTtfbMs: null })))).toBe("health");
    expect(demo.dataSources.liveCheck.windowTotal).toBe(buckets.reduce((n, b) => n + b.liveCheckTotal, 0));
    const options = buildLifecycleChart({ lifecycleBuckets: buckets, showBotLine: false, showHumanLine: false,
      splitBots: false, showServiceAxis: true, serviceMetricMode: "growth", focus: "pages", hasInquiryStore: true });
    expect(options.series).toMatchObject([{ id: "pages", type: "line" }, { type: "scatter" }]);
  });

  it("同一项技术修复合并检查证据和工作台入口，不吞掉其他检查项", () => {
    const analytics = makeAnalyticsFixture();
    const probe = analytics.eightLayer.probes[0];
    probe.id = "L6_ssot_numeric_consistency";
    probe.evidence = "参数原件锚点覆盖率 68% · 未核验声明 2 处";
    const card: CopilotExceptionCard = {
      id: "exc-seo-blockers", specialistId: "seo", severity: "critical", badge: "必改 · 1 项拦截",
      title: "修复「" + probe.title + "」", evidenceSummary: "汇总证据", proposedSummary: "修复",
      relatedProbeId: probe.id, diffLines: [], riskTier: "L1", canUndo: true, actionKind: "apply_seo_fix",
      targetModule: "seo-geo", actionLabel: "复核修复",
    };
    const list = buildTodayPriorityIssues({ analytics, isAdmin: true, pendingOpsCount: 0, exceptions: [card] });
    const critical = list.filter(item => item.targetModule === "seo-geo" && item.severity === "critical");
    expect(critical).toHaveLength(1);
    expect(critical[0]).toMatchObject({ exceptionCard: card, why: probe.evidence, how: probe.remediation });
    expect(list.some(item => item.id === "probe-p-l2-warn")).toBe(true);
    const facts = wallFacts({ analytics, totalPages: 24, overallScore: 86, activeAgentsCount: 5 }, makeSiteFixture());
    expect(wallIssueText(critical[0], facts)).toMatchObject({
      headline: "核对产品参数与原件", area: "L6 · 参数核验", why: "原件覆盖 68% · 未核验 2 处",
    });
  });

  it("没有访问样本时不误报，已有结构卡时只统计一次任务", () => {
    const analytics = makeAnalyticsFixture();
    const card: CopilotExceptionCard = {
      id: "exc-struct-zero-crawl", specialistId: "struct", severity: "warning", badge: "未触达",
      title: "3 个页面尚无访问记录", evidenceSummary: "样本", proposedSummary: "检查入口",
      diffLines: [], riskTier: "L0", canUndo: false, actionKind: "open_module",
      targetModule: "structure", actionLabel: "查看结构",
    };
    const input = { analytics, isAdmin: true, pendingOpsCount: 0, exceptions: [card], todayDateKey: "2026-12-29" };
    analytics.dataSources.telemetry.collected = false;
    expect(buildTodayPriorityIssues(input).filter(item => item.id.includes("zero-crawl"))).toHaveLength(0);
    analytics.dataSources.telemetry.collected = true;
    const issues = buildTodayPriorityIssues(input);
    const summary = groupWallIssues(issues);
    expect(summary.pending.filter(item => item.id.includes("zero-crawl"))).toHaveLength(1);
    expect(summary.pending.length + summary.groups.done.length).toBe(issues.length);
    expect(new Set(summary.all.map(issue => issue.id)).size).toBe(issues.length);
  });
});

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
