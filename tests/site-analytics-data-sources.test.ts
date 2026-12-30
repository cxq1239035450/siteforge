import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { LiveReport, SiteAnalyticsDashboardResponse } from "@siteforge/contracts";
import { resolveTenantWorkspacePaths } from "@siteforge/generator";
import {
  authenticateAccount,
  createTenantSubAccount,
  deleteTenantSubAccount,
} from "../apps/platform/src/lib/admin-auth";
import {
  getSiteAnalyticsDashboard,
  recordSiteCrawlerHit,
  redactAnalyticsForRole,
  runLiveBotProbe,
} from "../apps/platform/src/lib/site-analytics";
import {
  GET as getAnalyticsRoute,
  PATCH as patchAnalyticsRoute,
  POST as postAnalyticsRoute,
} from "../apps/platform/src/app/api/admin/sites/[slug]/analytics/route";

const slug = "demo-industrial";
const fixtureDir = resolve("tests/fixtures/workspaces", slug);
const fixtureRoutes = (
  JSON.parse(readFileSync(join(fixtureDir, "site", "src", "data", "site.json"), "utf-8")) as {
    pages: Array<{ route: string }>;
  }
).pages.map((page) => page.route);

/** 构造携带鉴权令牌的 NextRequest 模拟对象。 */
function makeRequest(url: string, token?: string): NextRequest {
  return new Request(url, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  }) as unknown as NextRequest;
}

/** 生成一份线上巡检报告，用于模拟运维巡检历史。 */
function liveReport(checkedAt: Date, ok: boolean, failures: string[] = []): LiveReport {
  return {
    checked_at: checkedAt.toISOString(),
    release: "11111111-1111-4111-8111-111111111111",
    ok,
    failures,
    inquiry: "skipped",
    mail: "not-configured",
    rollback: "none",
  };
}

describe("Site analytics dashboard data-source states", () => {
  let root: string;

  beforeAll(() => {
    // 询盘和巡检分别回溯 1、2 小时，固定在 UTC 白天，确保与当天的抓取记录落在同一日。
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-30T12:00:00.000Z"));
    root = mkdtempSync(join(tmpdir(), "sf-analytics-sources-"));
    vi.stubEnv("SITEFORGE_ROOT", root);
    vi.stubEnv("SITEFORGE_LIVE_ORIGINS", "");
    vi.stubEnv("SITEFORGE_DATABASE_URL", "");
    vi.stubEnv("SITEFORGE_VITALS_SECRET", "");
    vi.stubEnv("SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD", "qa-admin-pass-2026");
    cpSync(fixtureDir, resolveTenantWorkspacePaths(root, slug).workspaceDir, { recursive: true });
  });

  afterAll(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    rmSync(root, { recursive: true, force: true });
  });

  it("reports missing sources as not collected instead of zero", async () => {
    const data = await getSiteAnalyticsDashboard(slug, 7);
    const sources = data.dataSources;

    expect(sources.timezone).toBe("UTC");
    expect(sources.telemetry.collected).toBe(false);
    expect(sources.telemetry.firstDate).toBeUndefined();
    expect(sources.telemetry.lastRecordedAt).toBeUndefined();
    expect(sources.searchConsole.connected).toBe(false);
    expect(sources.inquiries.storeExists).toBe(false);
    expect(sources.liveCheck).toEqual({
      configured: false,
      scheduled: false,
      windowTotal: 0,
      windowPassed: 0,
    });
    expect(sources.fieldVitals.state).toBe("not_configured");

    expect(data.zeroCrawlPageTotal).toBe(fixtureRoutes.length);
    expect(data.zeroCrawlPages).toHaveLength(Math.min(30, fixtureRoutes.length));
  });

  it("marks telemetry as collected, counts probe events and keeps the untruncated never-requested total", async () => {
    const [first, second] = fixtureRoutes;
    for (const route of [first, second]) {
      recordSiteCrawlerHit(slug, {
        userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0",
        path: `/sites/${slug}${route}`,
        status: 200,
        ttfbMs: 40,
        source: "live_traffic",
      });
    }
    const afterLive = await getSiteAnalyticsDashboard(slug, 7);
    expect(afterLive.dataSources.telemetry.collected).toBe(true);
    expect(afterLive.dataSources.telemetry.firstDate).toBe(new Date().toISOString().slice(0, 10));
    expect(afterLive.dataSources.telemetry.lastRecordedAt).toBeDefined();
    expect(afterLive.dataSources.telemetry.probeEventsLast48h).toBe(0);
    expect(afterLive.zeroCrawlPageTotal).toBe(new Set(fixtureRoutes).size - new Set([first, second]).size);

    const afterProbe = await runLiveBotProbe(slug, "http://127.0.0.1:9", 7);
    expect(afterProbe.dataSources.telemetry.probeEventsLast48h).toBe(8);
  });

  it("summarises inquiry store presence and latest received time", async () => {
    const receivedAt = new Date(Date.now() - 3_600_000).toISOString();
    const { inquiriesFile } = resolveTenantWorkspacePaths(root, slug);
    mkdirSync(resolve(inquiriesFile, ".."), { recursive: true });
    writeFileSync(
      inquiriesFile,
      JSON.stringify({ id: "inq-1", receivedAt, email: "buyer@example.com", aiSource: "google" }) + "\n",
      "utf-8"
    );

    const data = await getSiteAnalyticsDashboard(slug, 7);
    expect(data.dataSources.inquiries.storeExists).toBe(true);
    expect(data.dataSources.inquiries.lastReceivedAt).toBe(receivedAt);
    expect(data.inquiryAttribution.last30d).toBe(1);
  });

  it("counts live checks inside the window and exposes the latest result", async () => {
    const { artifactsDir } = resolveTenantWorkspacePaths(root, slug);
    const opsDir = join(artifactsDir, "operations");
    const historyDir = join(opsDir, "history");
    mkdirSync(historyDir, { recursive: true });
    const now = Date.now();
    const reports = [
      liveReport(new Date(now - 12 * 86_400_000), true),
      liveReport(new Date(now - 86_400_000), true),
      liveReport(new Date(now - 2 * 3_600_000), false, ["HTTPS 首页访问失败"]),
    ];
    for (const report of reports) {
      writeFileSync(
        join(historyDir, `${report.checked_at.replace(/[:.]/g, "-")}-live.json`),
        JSON.stringify(report),
        "utf-8"
      );
    }
    writeFileSync(join(opsDir, "live.json"), JSON.stringify(reports[2]), "utf-8");
    writeFileSync(
      join(opsDir, "schedule.json"),
      JSON.stringify({
        interval_hours: 12,
        maintenance: false,
        live: true,
        lighthouse: false,
        max_lcp_ms: 2500,
        max_cls: 0.1,
        min_accessibility: 90,
      }),
      "utf-8"
    );

    const data = await getSiteAnalyticsDashboard(slug, 7);
    expect(data.dataSources.liveCheck).toEqual({
      configured: false,
      scheduled: true,
      intervalHours: 12,
      windowTotal: 2,
      windowPassed: 1,
      last: {
        checkedAt: reports[2].checked_at,
        ok: false,
        failures: ["HTTPS 首页访问失败"],
      },
    });

    const wide = await getSiteAnalyticsDashboard(slug, 14);
    expect(wide.dataSources.liveCheck.windowTotal).toBe(3);
    expect(wide.dataSources.liveCheck.windowPassed).toBe(2);
  });

  it("hides live-check failure details from tenant accounts only", async () => {
    const adminToken = authenticateAccount("admin", "qa-admin-pass-2026").access_token;
    const tenant = createTenantSubAccount({
      username: "qa_sources_tenant",
      display_name: "QA Sources Tenant",
      password: "TenantPassword#2026",
      assigned_sites: [slug],
    });
    try {
      const tenantToken = authenticateAccount("qa_sources_tenant", "TenantPassword#2026").access_token;
      const url = `http://localhost:3129/api/admin/sites/${slug}/analytics?days=7`;
      const ctx = () => ({ params: Promise.resolve({ slug }) });

      const adminRes = await getAnalyticsRoute(makeRequest(url, adminToken), ctx());
      const adminBody = (await adminRes.json()) as { data: SiteAnalyticsDashboardResponse };
      expect(adminRes.status).toBe(200);
      expect(adminBody.data.dataSources.liveCheck.last?.failures).toEqual(["HTTPS 首页访问失败"]);

      const tenantRes = await getAnalyticsRoute(makeRequest(url, tenantToken), ctx());
      const tenantBody = (await tenantRes.json()) as { data: SiteAnalyticsDashboardResponse };
      expect(tenantRes.status).toBe(200);
      expect(tenantBody.data.dataSources.liveCheck.last).toMatchObject({ ok: false, failures: [] });
      expect(tenantBody.data.dataSources.liveCheck.windowTotal).toBe(2);
    } finally {
      deleteTenantSubAccount(tenant.id);
    }
  });

  it("lets only admins change the crawl policy while tenants keep read and refresh access", async () => {
    const adminToken = authenticateAccount("admin", "qa-admin-pass-2026").access_token;
    const tenant = createTenantSubAccount({
      username: "qa_policy_tenant",
      display_name: "QA Policy Tenant",
      password: "TenantPassword#2026",
      assigned_sites: [slug],
    });
    try {
      const tenantToken = authenticateAccount("qa_policy_tenant", "TenantPassword#2026").access_token;
      const url = `http://localhost:3129/api/admin/sites/${slug}/analytics?days=7`;
      const ctx = () => ({ params: Promise.resolve({ slug }) });
      const send = (method: "POST" | "PATCH", token: string, body: unknown) =>
        new Request(url, {
          method,
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }) as unknown as NextRequest;

      const tenantPatch = await patchAnalyticsRoute(send("PATCH", tenantToken, { allow_gpt_bot: false }), ctx());
      expect(tenantPatch.status).toBe(403);
      const tenantRollback = await postAnalyticsRoute(send("POST", tenantToken, { action: "rollback_robots" }), ctx());
      expect(tenantRollback.status).toBe(403);
      const tenantRefresh = await postAnalyticsRoute(send("POST", tenantToken, { action: "refresh_l8" }), ctx());
      expect(tenantRefresh.status).toBe(200);

      const adminPatch = await patchAnalyticsRoute(send("PATCH", adminToken, { allow_gpt_bot: false }), ctx());
      expect(adminPatch.status).toBe(200);
      const adminBody = (await adminPatch.json()) as { data: SiteAnalyticsDashboardResponse };
      expect(adminBody.data.botPolicy.allowGptBot).toBe(false);
    } finally {
      deleteTenantSubAccount(tenant.id);
    }
  });

  it("leaves admin payloads untouched when redacting", async () => {
    const data = await getSiteAnalyticsDashboard(slug, 7);
    expect(redactAnalyticsForRole(data, "admin")).toBe(data);
    const tenantRedacted = redactAnalyticsForRole(data, "tenant");
    expect(tenantRedacted.dataSources.liveCheck.last?.failures).toEqual([]);
    const liveFailEvents = tenantRedacted.history.events.filter(
      (ev) => ev.source === "live_check" && ev.diffs.some((d) => d.tone === "warn")
    );
    expect(liveFailEvents.length).toBeGreaterThan(0);
    for (const ev of liveFailEvents) {
      expect(ev.summary).not.toContain("HTTPS 首页访问失败");
    }
  });

  it("aggregates monthly crawler buckets and full publish-to-now site history", async () => {
    const { artifactsDir, siteDir } = resolveTenantWorkspacePaths(root, slug);
    const depFile = join(artifactsDir, "deployment.json");
    const rel1 = "11111111-1111-4111-8111-111111111111";
    const rel2 = "22222222-2222-4222-8222-222222222222";
    const hash1 = "a".repeat(64);
    const hash2 = "b".repeat(64);
    cpSync(siteDir, join(artifactsDir, "releases", rel2), { recursive: true });
    writeFileSync(
      depFile,
      JSON.stringify({
        active: { id: rel2, hash: hash2, legacy: false },
        previous: { id: rel1, hash: hash1, legacy: false },
        events: [
          { at: "2026-10-01T08:00:00.000Z", actor: "admin", action: "publish", id: rel1 },
          { at: "2026-11-15T10:30:00.000Z", actor: "admin", action: "publish", id: rel2 },
          { at: "2026-11-16T09:00:00.000Z", actor: "admin", action: "rollback", id: rel1 },
        ],
      }),
      "utf-8"
    );

    const data = await getSiteAnalyticsDashboard(slug, 30);
    expect(data.monthlyCrawlers.length).toBeGreaterThanOrEqual(1);
    expect(data.monthlyCrawlers[0].month).toMatch(/^\d{4}-\d{2}$/);
    expect(data.monthlyCrawlers[0].totalHits).toBeGreaterThan(0);

    expect(data.history.publishedAt).toBe("2026-10-01T08:00:00.000Z");
    expect(data.history.releasesCount).toBe(2);
    expect(data.history.rollbacksCount).toBe(1);
    expect(data.history.currentVersionLabel).toBe("v2.0");
    expect(data.history.totalEvents).toBe(data.history.events.length);

    const sources = new Set(data.history.events.map((ev) => ev.source));
    expect(sources.has("deployment")).toBe(true);
    expect(sources.has("seo")).toBe(true);
    expect(sources.has("crawler")).toBe(true);
    expect(sources.has("inquiry")).toBe(true);
    expect(sources.has("live_check")).toBe(true);

    // 验证事件按时间倒序排列且管理员可见失败明细、租户不可见
    for (let i = 1; i < data.history.events.length; i += 1) {
      expect(data.history.events[i - 1].at >= data.history.events[i].at).toBe(true);
    }
    const adminLiveFail = data.history.events.find(
      (ev) => ev.source === "live_check" && ev.diffs.some((d) => d.tone === "warn")
    );
    expect(adminLiveFail?.summary).toContain("HTTPS 首页访问失败");
  });

  it("builds a continuous full-lifecycle timeline aligning crawler, service metrics, and multi-event dates without leaking tenant secrets", async () => {
    const { artifactsDir, dossierDir, siteDir } = resolveTenantWorkspacePaths(root, slug);
    const rel2 = "22222222-2222-4222-8222-222222222222";
    const rel3 = "33333333-3333-4333-8333-333333333333";
    const hash2 = "b".repeat(64);
    const hash3 = "c".repeat(64);

    // 1. 构造带有 content-release.json（文章热发布血缘）的站点发布与同日已发布文章
    const rel3Dir = join(artifactsDir, "releases", rel3);
    cpSync(siteDir, rel3Dir, { recursive: true });
    writeFileSync(
      join(rel3Dir, "content-release.json"),
      JSON.stringify({
        schema_version: 1,
        release_id: rel3,
        base_build_id: rel2,
        kind: "article",
        actor: "admin",
        summary: "发布工业阀门选型指南并热更新多语种文章页",
      }),
      "utf-8"
    );

    const sameDayDate = "2026-11-20";
    writeFileSync(
      join(artifactsDir, "deployment.json"),
      JSON.stringify({
        active: { id: rel3, hash: hash3, legacy: false },
        previous: { id: rel2, hash: hash2, legacy: false },
        events: [
          { at: "2026-11-10T08:00:00.000Z", actor: "admin", action: "publish", id: rel2 },
          { at: `${sameDayDate}T09:15:00.000Z`, actor: "admin", action: "publish", id: rel3 },
        ],
      }),
      "utf-8"
    );

    const articlesDir = join(dossierDir, "articles");
    mkdirSync(articlesDir, { recursive: true });
    writeFileSync(
      join(articlesDir, "articles.json"),
      JSON.stringify([
        {
          id: "art-valve-guide-1",
          slug: "industrial-valve-selection-guide",
          status: "published",
          origin: "ai-topic",
          layout: "editorial-guide",
          locales: ["en"],
          category: "Selection Guide",
          tags: ["valve", "engineering"],
          title: { en: "Industrial Valve Selection Guide" },
          summary: { en: "Practical sizing and pressure rating guide for B2B buyers." },
          sections: [
            {
              id: "sec-overview",
              kind: "prose",
              heading: { en: "Overview" },
              body: { en: "Compare gate, globe, and ball valves by pressure class and media." },
            },
          ],
          faqs: [],
          relatedProductSlugs: [],
          sourceRefs: ["dossier"],
          readingMinutes: 5,
          authorName: "SiteForge Editorial",
          createdAt: `${sameDayDate}T08:30:00.000Z`,
          updatedAt: `${sameDayDate}T09:00:00.000Z`,
          publishedAt: `${sameDayDate}T09:00:00.000Z`,
        },
      ]),
      "utf-8"
    );

    // 2. 在今日写入 1 条 500 错误请求，验证 HTTP 成功率与异常数准确计算
    recordSiteCrawlerHit(slug, {
      userAgent: "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
      path: `/sites/${slug}/en/broken-check`,
      status: 500,
      ttfbMs: 320,
      source: "probe",
    });

    const data = await getSiteAnalyticsDashboard(slug, 30);
    const tl = data.lifecycleTimeline;
    const todayKey = new Date().toISOString().slice(0, 10);

    expect(tl.originDate <= "2026-11-10").toBe(true);
    expect(tl.endDate).toBe(todayKey);
    expect(tl.totalDays).toBe(tl.daily.length);
    expect(tl.daily[0].date).toBe(tl.originDate);
    expect(tl.daily[tl.daily.length - 1].date).toBe(todayKey);

    // 验证早期无爬虫流量日（2026-11-20）仍完整保留同日网站热发布 + 文章发布 2 条事件，且未伪造爬虫/HTTP 成功率
    const sameDayPoint = tl.daily.find((pt) => pt.date === sameDayDate);
    expect(sameDayPoint).toBeDefined();
    expect(sameDayPoint?.trafficCollected).toBe(false);
    expect(sameDayPoint?.httpSuccessRate).toBeNull();
    expect(sameDayPoint?.avgTtfbMs).toBeNull();
    expect(sameDayPoint?.eventIds.length).toBeGreaterThanOrEqual(2);

    const sameDayEvents = data.history.events.filter((ev) =>
      sameDayPoint?.eventIds.includes(ev.id)
    );
    expect(sameDayEvents.some((ev) => ev.source === "article")).toBe(true);
    expect(
      sameDayEvents.some(
        (ev) => ev.source === "deployment" && ev.title.includes("文章热发布上线")
      )
    ).toBe(true);

    // 验证今日同时对齐爬虫、HTTP 5xx 异常、成功率 < 100%、线上巡检与询盘计数
    const todayPoint = tl.daily[tl.daily.length - 1];
    expect(todayPoint.trafficCollected).toBe(true);
    expect(todayPoint.botHits).toBeGreaterThan(0);
    expect(todayPoint.status5xx).toBeGreaterThanOrEqual(1);
    expect(todayPoint.httpSuccessRate).not.toBeNull();
    expect(todayPoint.httpSuccessRate!).toBeLessThan(100);
    expect(todayPoint.avgTtfbMs).not.toBeNull();
    expect(todayPoint.inquiriesCount).toBeGreaterThanOrEqual(1);
    expect(todayPoint.liveCheckFailed).toBeGreaterThanOrEqual(1);

    // 验证逐类爬虫首次访问自动记入历史事件并挂接到当日 lifecycleTimeline.eventIds
    const botFirstEvents = data.history.events.filter(
      (ev) => ev.source === "crawler" && Boolean(ev.version?.includes("首访"))
    );
    const botFirstActors = new Set(botFirstEvents.map((ev) => ev.actor));
    expect(botFirstActors.has("Googlebot")).toBe(true);
    expect(botFirstActors.has("OAI-SearchBot")).toBe(true);
    expect(botFirstActors.has("GPTBot")).toBe(true);
    const googleFirstEv = botFirstEvents.find((ev) => ev.actor === "Googlebot");
    expect(googleFirstEv?.title).toContain("Googlebot");
    expect(todayPoint.eventIds).toContain(googleFirstEv!.id);

    // 验证租户脱敏后 lifecycleTimeline 不包含运维堆栈与客户邮箱 PII
    const tenantView = redactAnalyticsForRole(data, "tenant");
    const serializedTimeline = JSON.stringify(tenantView.lifecycleTimeline);
    expect(serializedTimeline).not.toContain("HTTPS 首页访问失败");
    expect(serializedTimeline).not.toContain("buyer@example.com");
  });
});
