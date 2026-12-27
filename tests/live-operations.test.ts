/** 使用临时工作区、真实发布指针与进程内响应验证上线保护。不会访问外网或向任何邮箱发送邮件。 */
import { randomUUID } from "node:crypto";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import type { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resolveTenantWorkspacePaths } from "@siteforge/generator";
import { authenticateAccount } from "../apps/platform/src/lib/admin-auth";
import { handleInquiry } from "../apps/platform/src/lib/handle-inquiry";
import { OPTIONS as preflight, POST as incoming } from "../apps/platform/src/app/api/inquiries/route";
import { deployment, pinLiveVersion, promoteVersion } from "../apps/platform/src/lib/release-store";
import { acceptInquiryProbe, confirmProbeMail, createInquiryProbe, probeHeader } from "../apps/platform/src/lib/inquiry-probe";
import { flushInquiryNotices, outboxStatus } from "../apps/platform/src/lib/inquiry-mail";
import { configuredOrigin, guardLiveRelease, inspectLive, liveTarget } from "../apps/platform/src/lib/live-check";
import { evaluateBudget } from "../apps/platform/src/lib/lighthouse-budget";
import { defaultSchedule, runDueOperations, siteOperations } from "../apps/platform/src/lib/site-ops";
import { readSiteJobLock, SITE_JOB_LOCK_STALE_MS, withSiteJobLock } from "../apps/platform/src/lib/site-job-lock";
import { GET, POST } from "../apps/platform/src/app/api/admin/sites/[slug]/operations/route";
import { GET as getBlock, POST as postBlock } from "../apps/platform/src/app/api/admin/sites/[slug]/block-forge/route";
import { POST as prepareInput } from "../apps/platform/src/app/api/admin/sites/forge-input/route";
import { POST as captures } from "../apps/platform/src/app/api/admin/sites/forge-compare/captures/route";
import { POST as compareInput } from "../apps/platform/src/app/api/admin/sites/forge-compare/route";
import { GET as readiness } from "../apps/platform/src/app/api/admin/sites/readiness/route";
import { writeJson } from "../apps/platform/src/lib/build-files";
import { utimesSync } from "node:fs";

const slug = "demo-industrial";
const origin = "https://example-automation.com";
const ctx = { params: Promise.resolve({ slug }) };
let root: string;
let previous: string;
let release: string;
const paths = () => resolveTenantWorkspacePaths(root, slug);
const target = () => liveTarget(root, slug);

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "sf-live-"));
  vi.stubEnv("SITEFORGE_ROOT", root);
  for (const key of ["DATABASE_URL", "REDIS_URL", "TEST_INBOX", "SMTP_HOST", "SMTP_PASS", "LIGHTHOUSE_CLI", "MAIL_TO", "INQUIRY_ORIGINS"])
    vi.stubEnv("SITEFORGE_" + key, "");
  vi.stubEnv("SITEFORGE_AUTO_ROLLBACK", "1");
  vi.stubEnv("SITEFORGE_LIVE_ORIGINS", JSON.stringify({ [slug]: origin }));
  vi.stubEnv("SITEFORGE_PROBE_SECRET", randomUUID());
  const s = paths();
  cpSync(resolve("tests/fixtures/workspaces", slug), s.workspaceDir, { recursive: true });
  previous = pinLiveVersion(s).active!.id;
  release = randomUUID();
  promoteVersion(s, s.siteDir, release, "test");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  rmSync(root, { recursive: true, force: true });
});

it("独立站跨域仅对精确租户域名及 JSON POST 开放，不转发凭据或探针", async () => {
  const url = "https://hub.example/api/inquiries";
  const options = (from = origin, requested = "Content-Type") => preflight(new Request(url, {
    method: "OPTIONS", headers: { origin: from, "access-control-request-method": "POST", "access-control-request-headers": requested },
  }) as NextRequest);
  const submit = (from: string, type = "application/json", extra = {}) => incoming(new Request(url, { method: "POST",
    headers: { "content-type": type, origin: from, ...extra },
    body: JSON.stringify({ tenantId: slug, fullName: "Test", email: "demo@example.invalid", requirements: "Please quote my order." }),
  }) as NextRequest);
  expect(options().status).toBe(403);
  vi.stubEnv("SITEFORGE_INQUIRY_ORIGINS", JSON.stringify({ [slug]: origin, another: "https://other.example" }));
  expect(options().status).toBe(204);
  expect(options().headers.get("access-control-allow-credentials")).toBeNull();
  expect(options(origin, "content-type, authorization").status).toBe(403);
  expect(options(origin + ".invalid").status).toBe(403);
  expect((await submit("https://other.example")).status).toBe(403);
  expect((await submit("null")).status).toBe(403);
  expect((await submit(origin, "text/plain")).status).toBe(403);
  expect((await submit(origin, "application/json", { [probeHeader]: "test" })).status).toBe(403);
  expect(existsSync(paths().inquiriesFile)).toBe(false);
  const allowed = await submit(origin);
  expect(allowed.status).toBe(200);
  expect(allowed.headers.get("access-control-allow-origin")).toBe(origin);
  expect(allowed.headers.get("vary")).toContain("Origin");
});

/** 模拟白名单内的公开站点，同时调用实际的询盘处理器。 */
async function healthy(url: string, probe?: ReturnType<typeof createInquiryProbe>) {
  if (probe) {
    const req = new Request(url, { method: "POST", headers: { [probeHeader]: probe.signature }, body: JSON.stringify(probe.body) });
    const res = await handleInquiry(req as NextRequest);
    return { status: res.status, text: await res.text() };
  }
  const site = target();
  const text = url.endsWith("robots.txt") ? "User-agent: *\nDisallow: /api/\nSitemap: " + origin + "/sitemap.xml" :
    url.endsWith("sitemap.xml") ? "<urlset>" + site.urls.map(u => "<url><loc>" + u + "</loc></url>").join("") + "</urlset>" :
    '<html><head><link href="' + site.home + '" rel="canonical"></head><body></body></html>';
  return { status: 200, text, release };
}

/** 不连接邮件服务器，发送函数在用例中替换为明确的测试桩。 */
function enableMail() {
  vi.stubEnv("SITEFORGE_SMTP_HOST", "smtp.example.invalid");
  vi.stubEnv("SITEFORGE_SMTP_FROM", "notices@example.invalid");
  vi.stubEnv("SITEFORGE_SMTP_USER", "notice");
  vi.stubEnv("SITEFORGE_SMTP_PASS", randomUUID());
  vi.stubEnv("SITEFORGE_TEST_INBOX", "delivery@example.invalid");
  vi.stubEnv("SITEFORGE_MAIL_TO", JSON.stringify({ [slug]: "office@example.invalid" }));
}

describe("发布后 HTTPS 自检", () => {
  it("确认当次询盘回执，保留正式版本且不向客户线索写入测试记录", async () => {
    const report = await guardLiveRelease(root, slug, release, previous, healthy);
    expect(report).toMatchObject({ ok: true, rollback: "none", mail: "not-configured", inquiry: "verified" });
    expect(existsSync(paths().inquiriesFile)).toBe(false);
    expect(deployment(paths())?.active?.id).toBe(release);
    expect((await siteOperations(slug)).live).toEqual(report);
  });
  it("正式首页不能链接到内部预览，允许站点媒体和其他域名上的正常导航", async () => {
    vi.stubEnv("SITEFORGE_PROBE_SECRET", "");
    const inspect = (href: string) => inspectLive(target(), async url => {
      const result = await healthy(url);
      return { ...result, text: result.text.replace("<body>", '<body><a href="' + href + '">More</a>') };
    });
    for (const href of ["/sites/" + slug + "/en/contact", origin + "/preview/site/run/en", "/forge-preview/site/run/"]) {
      expect((await inspect(href)).failures).toContain("首页导航包含平台内部预览路径");
    }
    for (const href of ["/en/contact", "/sites/" + slug + "/media/file.pdf", "https://elsewhere.example/sites/abc/en"]) {
      expect((await inspect(href)).ok).toBe(true);
    }
  });
  it("表单 500 时恢复上一不可变版本，手动检查本身没有切换权限", async () => {
    const failed = async (url: string) => url.endsWith("/api/inquiries") ? { status: 500, text: "" } : healthy(url);
    expect(await inspectLive(target(), failed)).toMatchObject({ ok: false, inquiry: "failed" });
    expect(deployment(paths())?.active?.id).toBe(release);
    await expect(guardLiveRelease(root, slug, release, previous, failed)).rejects.toThrow("已回滚到上一版本");
    expect(deployment(paths())?.active?.id).toBe(previous);
    expect((await siteOperations(slug)).live?.rollback).toBe("restored");
  });
  it("检测期间下一版本上线时放弃回滚，不覆盖后续发布", async () => {
    const next = randomUUID();
    await expect(guardLiveRelease(root, slug, release, previous, async url => {
      if (!url.endsWith("inquiries")) return healthy(url);
      promoteVersion(paths(), paths().siteDir, next, "other");
      return { status: 500, text: "server error" };
    })).rejects.toThrow("未修改后续版本");
    expect(deployment(paths())?.active?.id).toBe(next);
  });
  it("篡改历史快照时拒绝回滚并明确报告", async () => {
    writeFileSync(join(paths().artifactsDir, "releases", previous, "src/data/site.json"), "{}", "utf8");
    await expect(guardLiveRelease(root, slug, release, previous, async () => ({ status: 503, text: "" })))
      .rejects.toThrow("回滚失败");
    expect(deployment(paths())?.active?.id).toBe(release);
  });
  it("关闭开关或没有前版时不移除线上内容", async () => {
    vi.stubEnv("SITEFORGE_AUTO_ROLLBACK", "0");
    const down = async () => ({ status: 302, text: "" });
    await expect(guardLiveRelease(root, slug, release, previous, down)).rejects.toThrow("自动回滚未启用");
    vi.stubEnv("SITEFORGE_AUTO_ROLLBACK", "1");
    const state = deployment(paths())!;
    writeJson(join(paths().artifactsDir, "deployment.json"), { ...state, previous: null });
    await expect(guardLiveRelease(root, slug, release, null, down)).rejects.toThrow("首发无上一版本");
    expect(deployment(paths())?.active?.id).toBe(release);
  });
  it("同时发现版本错配、错误 canonical、禁止索引和站点地图缺页，禁止发出测试 POST", async () => {
    const request = vi.fn(async () => ({ status: 200, release: previous, text: "User-agent: *\nDisallow: /\n<urlset></urlset>" }));
    const result = await inspectLive(target(), request);
    expect(result.failures).toHaveLength(4);
    expect(request).toHaveBeenCalledTimes(3);
    expect(result.inquiry).toBe("skipped");
  });
  it("配置缺失时零出站，不接受内网、HTTP、路径、端口或错租户", async () => {
    const send = vi.fn();
    vi.stubEnv("SITEFORGE_LIVE_ORIGINS", "");
    expect(await guardLiveRelease(root, slug, release, previous, send)).toBeUndefined();
    expect(send).not.toHaveBeenCalled();
    for (const value of ["https://127.0.0.1", "http://demo.example", "https://demo.example/foo", "https://example.com:8443"]) {
      vi.stubEnv("SITEFORGE_LIVE_ORIGINS", JSON.stringify({ [slug]: value }));
      expect(() => configuredOrigin(slug)).toThrow();
    }
    vi.stubEnv("SITEFORGE_LIVE_ORIGINS", JSON.stringify({ [slug]: "https://different.example" }));
    expect(target).toThrow("授权源不符");
  });
  it("未配置探测密钥时诚实跳过询盘检查", async () => {
    vi.stubEnv("SITEFORGE_PROBE_SECRET", "");
    expect(await inspectLive(target(), healthy)).toMatchObject({ ok: true, inquiry: "skipped" });
  });
});

describe("询盘测试与持久通知", () => {
  it("签名绑定正文、版本与有效期，拒绝重复提交、伪造和失效回执", async () => {
    const probe = createInquiryProbe(slug, "en", release);
    const req = (body: object) => new Request(origin + "/api/inquiries", {
      method: "POST", headers: { [probeHeader]: probe.signature }, body: JSON.stringify(body),
    }) as NextRequest;
    expect((await handleInquiry(req({ ...probe.body, email: "buyer@example.invalid" }))).status).toBe(400);
    expect((await handleInquiry(req({ ...probe.body, requirements: "" }))).status).toBe(400);
    expect((await handleInquiry(req(probe.body))).status).toBe(200);
    expect((await handleInquiry(req(probe.body))).status).toBe(400);
    const expired = createInquiryProbe(slug, "en", release);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 130_000);
    expect(await acceptInquiryProbe(paths(), expired.body, expired.signature)).toBeNull();
    const old = createInquiryProbe(slug, "en", previous);
    expect(await acceptInquiryProbe(paths(), old.body, old.signature)).toBeNull();
    expect(existsSync(paths().inquiriesFile)).toBe(false);
  });
  it("SMTP 接受和最终确认分离，验证码不写入回执或普通邮件队列", async () => {
    enableMail();
    const probe = createInquiryProbe(slug, "en", release);
    let code = "";
    const result = await acceptInquiryProbe(paths(), probe.body, probe.signature,
      async (_slug, _id, proof) => { code = proof || ""; });
    expect(result?.mail).toBe("accepted");
    expect(code).toHaveLength(36);
    const file = join(paths().artifactsDir, "probes", probe.body.probe_id + ".json");
    expect(readFileSync(file, "utf8")).not.toContain(code);
    expect(outboxStatus(paths())).toEqual({ pending: 0, failed: 0 });
    const report = { ...await inspectLive(target(), async () => ({ status: 500, text: "" })),
      probe_id: probe.body.probe_id, mail: "accepted" as const };
    expect(() => confirmProbeMail(paths(), report, randomUUID())).toThrow();
    expect(confirmProbeMail(paths(), report, code).mail).toBe("confirmed");
    const another = createInquiryProbe(slug, "en", release);
    expect((await acceptInquiryProbe(paths(), another.body, another.signature, async () => { throw new Error(); }))?.mail).toBe("failed");
  });
  it("真实表单通过蜜罐与字段校验后归档，通知仅含编号，重试成功后清理", async () => {
    enableMail();
    const inquiry = { tenantId: slug, fullName: "Buyer Test", email: "buyer@example.invalid", requirements: "Please quote P-4 pumps." };
    const req = (fields: object) => new Request(origin + "/api/inquiries", { method: "POST", body: JSON.stringify(fields) }) as NextRequest;
    await handleInquiry(req({ ...inquiry, company_website_fax: "spam" }));
    expect(outboxStatus(paths()).pending).toBe(0);
    const res = await handleInquiry(req(inquiry));
    const { id } = await res.json();
    expect(readFileSync(paths().inquiriesFile, "utf8")).toContain(inquiry.email);
    const file = join(paths().artifactsDir, "mail-outbox", id + ".json");
    expect(readFileSync(file, "utf8")).not.toContain(inquiry.email);
    const failed = vi.fn(async () => { throw new Error("offline"); });
    await flushInquiryNotices(paths(), slug, failed);
    await flushInquiryNotices(paths(), slug, failed);
    expect(failed).toHaveBeenCalledTimes(1);
    expect(outboxStatus(paths()).pending).toBe(1);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 61_000);
    const sent = vi.fn(async () => undefined);
    await flushInquiryNotices(paths(), slug, sent);
    expect(sent).toHaveBeenCalledWith(slug, id);
    expect(outboxStatus(paths()).pending).toBe(0);
  });
});

describe("管理员运维、跨机器占用与定时检查", () => {
  it("以相同站点的管理员和租户校验运维、区块与执行环境入口，并拒绝额外请求字段", async () => {
    const password = randomUUID();
    vi.stubEnv("SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD", password);
    vi.stubEnv("SITEFORGE_BOOTSTRAP_TENANT_PASSWORD", password);
    const admin = authenticateAccount("admin", password).access_token;
    const tenant = authenticateAccount("demo_operator", password).access_token;
    const req = (token: string, body?: object) => new Request("http://localhost:3111/api/admin/sites/" + slug + "/operations", {
      method: body ? "POST" : "GET", headers: token ? { Authorization: "Bearer " + token } : {}, body: body && JSON.stringify(body),
    }) as NextRequest;
    for (const route of [GET, getBlock]) {
      expect((await route(req(""), ctx)).status).toBe(401);
      expect((await route(req(tenant), ctx)).status).toBe(403);
      expect((await route(req(admin), ctx)).status).toBe(200);
    }
    for (const route of [prepareInput, compareInput, captures]) {
      expect((await route(req("", {}))).status).toBe(401);
      expect((await route(req(tenant, { kind: "velaire" }))).status).toBe(403);
      expect((await route(req(admin, { kind: "velaire", path: "../../.env" }))).status).toBe(400);
      expect((await route(req(admin, { kind: "candidate", slug: "../demo", run_id: randomUUID() }))).status).toBe(400);
    }
    expect((await readiness(req(""))).status).toBe(401);
    expect((await readiness(req(tenant))).status).toBe(403);
    const runtime = await readiness(req(admin));
    expect(runtime.status).toBe(200);
    expect((await runtime.json()).data).toMatchObject({ agy: expect.any(Boolean), codex: expect.any(Boolean),
      providers: expect.any(Array), workers: null, database: false, redis: false });
    for (const route of [POST, postBlock]) {
      expect((await route(req("", {}), ctx)).status).toBe(401);
      expect((await route(req(tenant, {}), ctx)).status).toBe(403);
      expect((await route(req(admin, { action: "live", url: "https://bogus.example" }), ctx)).status).toBe(400);
    }
    const schedule = { ...defaultSchedule, interval_hours: 12 };
    const response = await POST(req(admin, { action: "configure", schedule }), ctx);
    expect(response.status).toBe(200);
    expect((await response.json()).data.schedule).toEqual(schedule);
    expect((await POST(req(admin, { action: "configure", schedule: { ...schedule, interval_hours: 0 } }), ctx)).status).toBe(400);
  });
  it("配置停用时跳过，同一周期不会重跑，配置变更触发复查，单站失败记录可见", async () => {
    vi.stubEnv("SITEFORGE_LIVE_ORIGINS", "");
    const file = join(paths().artifactsDir, "operations", "schedule.json");
    writeJson(file, { ...defaultSchedule, live: true });
    await runDueOperations(slug, false);
    expect((await siteOperations(slug)).last_run).toBeUndefined();
    await runDueOperations(slug, true);
    const state = await siteOperations(slug);
    expect(state.last_errors[0]).toContain("SITEFORGE_LIVE_ORIGINS");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + 3600_000);
    await runDueOperations(slug, true);
    expect((await siteOperations(slug)).last_run).toBe(state.last_run);
    writeJson(file, { ...defaultSchedule, live: true, interval_hours: 6 });
    await runDueOperations(slug, true);
    expect((await siteOperations(slug)).last_run).not.toBe(state.last_run);
  });
  it("不以本机 PID 猜测远端进程状态，只允许接管心跳过期的跨机锁", async () => {
    const file = join(paths().artifactsDir, ".site-job.lock");
    writeJson(file, { host: "other-host.invalid", kind: "build", actor: "worker", pid: process.pid, since: new Date().toISOString() });
    expect(readSiteJobLock(slug).busy).toBe(true);
    await expect(withSiteJobLock(slug, "operations", "test", async () => true)).rejects.toThrow("正在执行");
    const old = new Date(Date.now() - SITE_JOB_LOCK_STALE_MS - 1000);
    utimesSync(file, old, old);
    expect(readSiteJobLock(slug).busy).toBe(false);
    await withSiteJobLock(slug, "operations", "test", async () => {
      expect(readSiteJobLock(slug).busy).toBe(true);
    });
    expect(existsSync(file)).toBe(false);
  });
  it("预算阈值允许等于边界，缺失、超限与跳转均不能冒充成功", () => {
    const data = {
      finalDisplayedUrl: target().home,
      audits: { "largest-contentful-paint": { numericValue: 2500 }, "cumulative-layout-shift": { numericValue: 0.1 } },
      categories: { accessibility: { score: 0.9 } },
    };
    const check = (result: unknown) => evaluateBudget(target(), defaultSchedule, result);
    expect(check(data)).toMatchObject({ ok: true, accessibility: 90, cls: 0.1, lcp_ms: 2500 });
    expect(check(null)).toMatchObject({ ok: false, lcp_ms: null });
    expect(check({ ...data, finalDisplayedUrl: "https://elsewhere.example" }).ok).toBe(false);
    data.audits["largest-contentful-paint"].numericValue += 0.1;
    data.audits["cumulative-layout-shift"].numericValue += 0.001;
    data.categories.accessibility.score = 0.899;
    expect(check(data).failures).toHaveLength(3);
  });
});
