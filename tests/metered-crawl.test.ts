/**
 * @file 单页抓取计量测试
 * @description 以采集与数据库替身验证权限、扣费顺序、租户边界和任务结果脱敏。
 */
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { extractWebPage, type FirecrawlScrapeResult } from "@siteforge/adapters";
import { meteredCrawl } from "../apps/platform/src/lib/metered-crawl";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtempSync, rmSync } from "node:fs";
import * as auth from "../apps/platform/src/lib/admin-auth";
import { chargeTask, createTask, updateTask } from "../apps/platform/src/lib/task-store";
import { POST as preview } from "../apps/platform/src/app/api/admin/blueprint/clone/route";
import { POST as provision } from "../apps/platform/src/app/api/admin/sites/route";
import { POST as audit } from "../apps/platform/src/app/api/admin/sites/[slug]/audit/route";
import { POST as legacy } from "../apps/platform/src/app/api/audit/route";

vi.mock("@siteforge/adapters", async (load) => ({
  ...await load<typeof import("@siteforge/adapters")>(),
  extractWebPage: vi.fn(),
}));
vi.mock("../apps/platform/src/lib/task-store", () => ({
  createTask: vi.fn(), updateTask: vi.fn(), chargeTask: vi.fn(), activeBuild: async () => null,
}));
vi.mock("../apps/platform/src/lib/tenant-store", () => ({
  loadCompiledTenantSite: vi.fn(async (tenantId: string) => ({ tenantId, domain: "https://other.example", pages: [] })),
}));

let isolated: string | undefined;
const actor = "admin";
const tenant = "metered-qa";
const url = "https://public.example/path?query=private";
const input = { tenant, actor, url, authorize: vi.fn() };
const page: FirecrawlScrapeResult = {
  url, mode: "crawler-hub", rawHtml: "<html><h1>private page</h1></html>", batchId: "batch-45",
  detectedTokens: { primaryColor: "#111", accentColor: "#222", fonts: [] }, domSections: [], sitemapUrls: [],
};
const session = { id: 7, role: "admin" as const, username: actor, display_name: "Admin", assigned_sites: [] };

/** 构造后台请求，权限均由当前测试替身决定。 */
function request(body: unknown) {
  return new Request("http://localhost/api", { method: "POST", body: JSON.stringify(body) }) as Parameters<typeof preview>[0];
}

beforeEach(() => {
  vi.stubEnv("SITEFORGE_DATABASE_URL", "postgresql://fixture");
  vi.stubEnv("CRAWLER_PROVIDER", "direct");
  vi.stubEnv("CRAWLER_DIRECT_TIMEOUT_MS", "");
  vi.mocked(createTask).mockImplementation(async ({ tenant: selected, revision }) => ({
    tenant: selected, revision, actor, id: "record", kind: "crawl", state: "running", attempts: 1,
    stage: "开始抓取", events: [], units: 0, cost: 0, created_at: "", updated_at: "",
  }));
  vi.mocked(chargeTask).mockResolvedValue(undefined);
  vi.mocked(updateTask).mockResolvedValue(true);
  vi.mocked(extractWebPage).mockResolvedValue(page);
  vi.spyOn(auth, "requireAdminSession").mockReturnValue(session);
  vi.spyOn(auth, "requireSiteAccess").mockReturnValue(session);
});
afterEach(() => {
  if (isolated) { rmSync(isolated, { recursive: true, force: true }); isolated = undefined; }
  vi.restoreAllMocks();
  vi.resetAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("后台抓取计量", () => {
  it("每次主动抓取单独记录，任务中无网址、查询参数和正文", async () => {
    await meteredCrawl(input);
    await meteredCrawl(input);
    const [first, second] = vi.mocked(createTask).mock.calls;
    expect(first[0]).toMatchObject({ tenant, actor, kind: "crawl" });
    expect(first[0].key).not.toBe(second[0].key);
    expect(chargeTask).toHaveBeenCalledTimes(2);
    expect(chargeTask).toHaveBeenCalledWith(tenant, "record", 1, "crawl");
    expect(vi.mocked(chargeTask).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(extractWebPage).mock.invocationCallOrder[0]);
    expect(updateTask).toHaveBeenCalledWith(tenant, "record", 1, expect.objectContaining({
      state: "complete", provider_id: "batch-45",
    }));
    expect(JSON.stringify([vi.mocked(createTask).mock.calls, vi.mocked(updateTask).mock.calls])).not.toMatch(/public\.example|private/);
  });

  it("无可用批次号时只记录提供方", async () => {
    vi.mocked(extractWebPage).mockResolvedValue({ ...page, batchId: url });
    await meteredCrawl(input);
    expect(vi.mocked(updateTask).mock.calls[0][3].provider_id).toBe("crawler-hub");
  });

  it("计费前再次核对额度，拒绝后绝不抓取", async () => {
    vi.mocked(chargeTask).mockRejectedValue(new auth.AdminHttpError(429, "额度不足"));
    await expect(meteredCrawl(input)).rejects.toMatchObject({ status: 429 });
    expect(extractWebPage).not.toHaveBeenCalled();
    expect(vi.mocked(updateTask).mock.calls[0][3].state).toBe("failed");
  });

  it("采集失败仍保留真实尝试，错误不包含远端内容", async () => {
    vi.mocked(extractWebPage).mockRejectedValue(new Error(url));
    await expect(meteredCrawl(input)).rejects.toMatchObject({ status: 502, message: expect.not.stringContaining("private") });
    expect(chargeTask).toHaveBeenCalledOnce();
    expect(vi.mocked(updateTask).mock.calls[0][3]).toMatchObject({ state: "failed", provider_id: "direct" });
    expect(JSON.stringify(vi.mocked(updateTask).mock.calls)).not.toContain("private");
  });

  it("请求前校验权限和目标，拒绝时不创建任务", async () => {
    input.authorize.mockImplementationOnce(() => { throw new auth.AdminHttpError(403, "未授权"); });
    await expect(meteredCrawl(input)).rejects.toMatchObject({ status: 403 });
    await expect(meteredCrawl({ ...input, url: "invalid" })).rejects.toMatchObject({ status: 400 });
    expect(createTask).not.toHaveBeenCalled();
    expect(extractWebPage).not.toHaveBeenCalled();
  });

  it("采集期间账号被撤销，丢弃结果并保留批次号", async () => {
    vi.mocked(extractWebPage).mockImplementationOnce(async () => {
      input.authorize.mockImplementationOnce(() => { throw new auth.AdminHttpError(401, "会话失效"); });
      return page;
    });
    await expect(meteredCrawl(input)).rejects.toMatchObject({ status: 401 });
    expect(vi.mocked(updateTask).mock.calls[0][3]).toMatchObject({ state: "failed", provider_id: "batch-45" });
  });

  it("慢请求续租但不多扣费，丢失租约拒收结果", async () => {
    vi.useFakeTimers();
    vi.mocked(extractWebPage).mockImplementationOnce(() => new Promise((resolve) => setTimeout(() => resolve(page), 65_000)));
    vi.mocked(updateTask).mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const result = expect(meteredCrawl(input)).rejects.toMatchObject({ status: 409 });
    await vi.advanceTimersByTimeAsync(65_000);
    await result;
    expect(vi.mocked(updateTask).mock.calls.slice(0, 2).map((args) => args[3])).toEqual([{}, {}]);
    expect(chargeTask).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("未启用任务数据库时仍检查会话，兼容单进程抓取", async () => {
    vi.stubEnv("SITEFORGE_DATABASE_URL", "");
    await expect(meteredCrawl(input)).resolves.toEqual(page);
    expect(input.authorize).toHaveBeenCalledTimes(2);
    expect(chargeTask).not.toHaveBeenCalled();
    expect(createTask).not.toHaveBeenCalled();
  });

  it("参考页分析与未指定站点的旧审计计入平台，站点审计计入指定站点", async () => {
    expect((await preview(request({ reference_url: url }))).status).toBe(200);
    expect((await legacy(request({ mode: "url", url }))).status).toBe(200);
    expect((await audit(request({ target_url: url }), { params: Promise.resolve({ slug: tenant }) })).status).toBe(200);
    expect(vi.mocked(createTask).mock.calls.map(([item]) => item.tenant)).toEqual(["@platform", "@platform", tenant]);
  });

  it("建站按新站标识检查额度，额度不足不访问参考站也不创建站点", async () => {
    isolated = mkdtempSync(join(tmpdir(), "sf-quota-"));
    vi.stubEnv("SITEFORGE_ROOT", isolated);
    vi.stubEnv("SITEFORGE_REDIS_URL", "redis://fixture");
    vi.spyOn(auth, "requireTaskAdmin").mockReturnValue(undefined);
    vi.mocked(createTask).mockRejectedValueOnce(new auth.AdminHttpError(429, "额度不足"));
    const response = await provision(request({
      slug: tenant, reference_url: url, brand_en: "Demo", brand_zh: "示例", legal_name: "Example Ltd",
      domain: "https://other.example", locales: ["en"], default_locale: "en", contact_email: "demo@example.org",
      contact_phone: "12345678", address_en: "Sample", address_zh: "示例地址", initial_product_name_en: "Press",
      initial_product_name_zh: "冲床", initial_product_sku: "T-01", initial_specs_markdown: "| Power | 10 | kW |",
    }));
    expect(response.status).toBe(429);
    expect(vi.mocked(createTask).mock.calls[0][0]).toMatchObject({ tenant, actor, kind: "build", needsQuota: true });
    expect(extractWebPage).not.toHaveBeenCalled();
  });
});
