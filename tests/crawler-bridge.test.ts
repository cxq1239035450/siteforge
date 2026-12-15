/**
 * @file 单页抓取适配器离线测试
 * @description 模拟 HTTP、DNS 和本地 HTML 文件，所有模式均不访问真实网页。
 */
import { EventEmitter } from "node:events";
import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { extractWebPage, FirecrawlAdapter, getCrawlerStatus } from "@siteforge/adapters";

const mock = vi.hoisted(() => ({
  get: vi.fn(), lookup: vi.fn(), exists: vi.fn(), read: vi.fn(),
}));
vi.mock("node:http", () => ({ get: mock.get }));
vi.mock("node:https", () => ({ get: mock.get }));
vi.mock("node:dns", () => ({ lookup: mock.lookup }));
vi.mock("node:fs", () => ({ existsSync: mock.exists, readFileSync: mock.read }));

const url = "https://example.org/products";
const html = '<html><head><meta name="theme-color" content="#012345"></head><body><section class="hero"><h1>Demo</h1></section></body></html>';
const fetchMock = vi.fn<typeof fetch>();

/** 返回单页任务，数据结构与 KnowFrame 任务响应一致。 */
function batch(result: unknown) {
  return { batch_id: "batch-1", done: true, tasks: [{ status: "succeeded", url, result }] };
}

/** 模拟直连的 HTTP 响应流和重定向。 */
function directResponse(statusCode: number, headers: Record<string, string>, body = html) {
  mock.get.mockImplementationOnce((_url, _options, callback) => {
    callback(Object.assign(Readable.from([Buffer.from(body)]), { statusCode, headers }));
    return new EventEmitter();
  });
}

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("CRAWLER_PROVIDER", "crawler-hub");
  vi.stubEnv("CRAWLER_HUB_URL", "https://hub.example.org/");
  vi.stubEnv("CRAWLER_HUB_API_KEY", "sample-hub-value");
  vi.stubEnv("CRAWLER_HUB_TIMEOUT_MS", "120000");
  vi.stubEnv("FIRECRAWL_API_URL", "https://fire.example.org");
  vi.stubEnv("FIRECRAWL_API_KEY", "sample-fire-value");
  vi.stubEnv("FIRECRAWL_TIMEOUT_MS", "60000");
  vi.stubEnv("CRAWLER_DIRECT_TIMEOUT_MS", "15000");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

describe("KnowFrame 抓取协议", () => {
  it("状态查询不发请求，也不返回密钥；缺少必要配置时不隐式直连", async () => {
    expect(getCrawlerStatus()).toEqual({ provider: "crawler-hub", configured: true });
    vi.stubEnv("CRAWLER_HUB_API_KEY", "");
    expect(getCrawlerStatus()).toEqual({ provider: "crawler-hub", configured: false });
    await expect(extractWebPage(url)).rejects.toThrow("CRAWLER_HUB_API_KEY");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(mock.get).not.toHaveBeenCalled();
  });

  it("提交单页任务并轮询，保留原始 HTML 与页面链接", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ batch_id: "batch-1", done: false, tasks: [] }))
      .mockResolvedValueOnce(Response.json(batch({
        status_code: 200, url, metadata: { url, statusCode: 200 }, links: ["/about"],
        native: { rawHtml: html, html: "<p>Cleaned</p>" },
      })));
    const page = await new FirecrawlAdapter().extractSiteStructure(url);
    expect(page.batchId).toBe("batch-1");
    expect(page).toMatchObject({ mode: "crawler-hub", rawHtml: html, sitemapUrls: ["/about"], detectedTokens: { primaryColor: "#012345" } });
    expect(fetchMock.mock.calls[0][0]).toBe("https://hub.example.org/api/firecrawl/tasks");
    const opts = fetchMock.mock.calls[0][1];
    expect(opts?.headers).toMatchObject({ "X-Client-Name": "siteforge", "X-API-Key": "sample-hub-value" });
    expect(JSON.parse(String(opts?.body))).toMatchObject({
      mode: "scrape", urls: [url], wait: 60, client: "siteforge",
      options: { formats: expect.arrayContaining(["html", "rawHtml"]), onlyMainContent: false },
    });
    expect(String(fetchMock.mock.calls[1][0])).toMatch(/\/api\/batches\/batch-1\?include_results=true&wait=\d+$/);
    expect(fetchMock.mock.calls[1][1]?.method).toBe("GET");
  });

  it("Hub 未返回 rawHtml 时接受 native.html，保留批次号且不直连", async () => {
    fetchMock.mockResolvedValueOnce(Response.json(batch({ status_code: 200, native: { rawHtml: " ", html } })));
    await expect(extractWebPage(url)).resolves.toMatchObject({ rawHtml: html, batchId: "batch-1", mode: "crawler-hub" });
    expect(mock.get).not.toHaveBeenCalled();
  });

  it("超时后尝试取消未完成批次", async () => {
    vi.stubEnv("CRAWLER_HUB_TIMEOUT_MS", "5000");
    fetchMock.mockResolvedValueOnce(Response.json({ batch_id: "batch-1", done: false, tasks: [] }))
      .mockResolvedValueOnce(Response.json({ cancelled: 1 }));
    await expect(extractWebPage(url)).rejects.toThrow("超时");
    expect(fetchMock.mock.calls[1][1]?.method).toBe("DELETE");
  });

  it("批次未结束时保留已成功的页面，即使取消请求失败也不丢弃 HTML", async () => {
    vi.stubEnv("CRAWLER_HUB_TIMEOUT_MS", "5000");
    fetchMock.mockResolvedValueOnce(Response.json({ ...batch({ html }), done: false }))
      .mockRejectedValueOnce(new TypeError("cancel failed"));
    await expect(extractWebPage(url)).resolves.toMatchObject({ mode: "crawler-hub", rawHtml: html, batchId: "batch-1" });
    expect(fetchMock.mock.calls[1][1]?.method).toBe("DELETE");
    expect(mock.get).not.toHaveBeenCalled();
  });

  it.each([
    [batch({ markdown: "# Example" }), "Markdown"],
    [batch({ native: { rawHtml: html }, status_code: 404, metadata: { statusCode: 200 } }), "成功响应"],
    [batch({ html, metadata: { statusCode: 404 } }), "成功响应"],
    [{ batch_id: "x", done: true, tasks: [{ url, status: "failed" }] }, "未成功"],
    [{ unexpected: 1 }, "批次"],
  ])("拒绝不完整、失败或非 HTML 返回 %#", async (body, reason) => {
    fetchMock.mockResolvedValueOnce(Response.json(body));
    await expect(extractWebPage(url)).rejects.toThrow(String(reason));
    expect(mock.get).not.toHaveBeenCalled();
  });

  it("爬虫错误不会透传响应和密钥", async () => {
    fetchMock.mockResolvedValueOnce(new Response("sample-hub-value", { status: 401 }))
      .mockRejectedValueOnce(new TypeError("sample-hub-value"));
    await expect(extractWebPage(url)).rejects.toThrow(/^爬虫服务返回 HTTP 401。$/);
    await expect(extractWebPage(url)).rejects.toThrow(/^抓取连接失败，请检查网络与服务配置。$/);
  });

  it("独立 Firecrawl 使用 Bearer 鉴权，支持自托管服务", async () => {
    vi.stubEnv("CRAWLER_PROVIDER", "firecrawl");
    fetchMock.mockResolvedValueOnce(Response.json({ success: true, data: { html } }));
    expect(await extractWebPage(url)).toMatchObject({ rawHtml: html, mode: "firecrawl-api" });
    expect(fetchMock.mock.calls[0][0]).toBe("https://fire.example.org/v2/scrape");
    expect(fetchMock.mock.calls[0][1]?.headers).toMatchObject({ Authorization: "Bearer sample-fire-value" });
    vi.stubEnv("FIRECRAWL_API_KEY", "");
    expect(getCrawlerStatus()).toEqual({ provider: "firecrawl", configured: true });
  });
});

describe("网页与 CLI 文件分离", () => {
  it("仅 CLI 可读取显式本地 HTML 文件", async () => {
    mock.exists.mockReturnValue(true);
    mock.read.mockReturnValue(html);
    for (const target of ["file:///snapshot.html", "snapshot.html", "https://localhost/", "http://127.0.0.1/"]) {
      await expect(extractWebPage(target)).rejects.toThrow();
    }
    expect(mock.read).not.toHaveBeenCalled();
    expect(mock.exists).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    const result = await new FirecrawlAdapter().extractSiteStructure("snapshot.html");
    expect(result).toMatchObject({ mode: "local-file", rawHtml: html });
  });

  it("直连跟随公开地址跳转，按最终地址提取页面", async () => {
    vi.stubEnv("CRAWLER_PROVIDER", "direct");
    directResponse(301, { location: "/new" });
    directResponse(200, { "content-type": "text/html; charset=utf-8" });
    const result = await extractWebPage(url);
    expect(result).toMatchObject({ mode: "direct", rawHtml: html, url: "https://example.org/new" });
    expect(result.batchId).toBeUndefined();
    expect(mock.get.mock.calls[0][1].headers).not.toHaveProperty("Authorization");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("直连拒绝 HTTP 错误页与非 HTML 内容", async () => {
    vi.stubEnv("CRAWLER_PROVIDER", "direct");
    directResponse(404, { "content-type": "text/html" });
    directResponse(200, { "content-type": "application/json" });
    await expect(extractWebPage(url)).rejects.toThrow("HTTP 404");
    await expect(extractWebPage(url)).rejects.toThrow("HTML");
  });
});
