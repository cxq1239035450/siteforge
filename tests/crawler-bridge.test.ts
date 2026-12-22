/**
 * @file 单页抓取适配器离线测试
 * @description 模拟 HTTP、DNS 和本地 HTML 文件，所有模式均不访问真实网页。
 */
import { EventEmitter } from "node:events";
import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CrawlerBlockedError, detectChallengePage, extractWebPage, FirecrawlAdapter, getCrawlerStatus } from "@siteforge/adapters";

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

describe("Hub 双引擎与人机校验", () => {
  const challenge = '<html><head><title>Just a moment...</title></head><body><script src="https://challenges.cloudflare.com/x.js"></script></body></html>';
  const failed = { batch_id: "batch-1", done: true, tasks: [{ url, status: "failed", error: "HTTP 403 Forbidden" }] };
  const crawl4ai = (result: Record<string, unknown>) => Response.json({ success: true, results: [result] });

  it("未配置 CRAWLER_HUB_ENGINES 时只用 Firecrawl，失败不换引擎", async () => {
    fetchMock.mockResolvedValueOnce(Response.json(failed));
    await expect(extractWebPage(url)).rejects.toThrow("HTTP 403");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("显式配置双引擎时 Firecrawl 失败转 Crawl4AI 透传，并记录尝试", async () => {
    vi.stubEnv("CRAWLER_HUB_ENGINES", "firecrawl, crawl4ai");
    fetchMock.mockResolvedValueOnce(Response.json(failed)).mockResolvedValueOnce(crawl4ai({
      success: true, status_code: 200, html, redirected_url: "https://example.org/en/products",
      links: { internal: [{ href: "https://example.org/about" }], external: [] },
    }));
    const page = await extractWebPage(url);
    expect(page).toMatchObject({ mode: "crawler-hub", engine: "crawl4ai", rawHtml: html, url: "https://example.org/en/products" });
    expect(page.attempts?.map((item) => [item.engine, item.ok])).toEqual([["firecrawl", false], ["crawl4ai", true]]);
    expect(page.attempts?.[0].error).toContain("HTTP 403");
    expect(fetchMock.mock.calls[1][0]).toBe("https://hub.example.org/api/raw/crawl4ai/crawl");
    expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body))).toMatchObject({
      urls: [url], crawler_config: { type: "CrawlerRunConfig", params: { cache_mode: "bypass" } },
    });
    expect(fetchMock.mock.calls[1][1]?.headers).toMatchObject({ "X-API-Key": "sample-hub-value" });
  });

  it("人机校验页直接停止，不再尝试其他引擎", async () => {
    vi.stubEnv("CRAWLER_HUB_ENGINES", "firecrawl,crawl4ai");
    fetchMock.mockResolvedValueOnce(Response.json(batch({ status_code: 200, native: { rawHtml: challenge } })));
    const error = await extractWebPage(url).catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(CrawlerBlockedError);
    expect(String((error as Error).message)).toContain("Cloudflare");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("Crawl4AI 报告反爬拦截时识别为人机校验，失败汇总不含上游正文", async () => {
    vi.stubEnv("CRAWLER_HUB_ENGINES", "crawl4ai,firecrawl");
    fetchMock.mockResolvedValueOnce(crawl4ai({ success: false, error_message: "Blocked by anti-bot protection: sample-hub-value" }));
    const error = await extractWebPage(url).catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(CrawlerBlockedError);
    expect(String((error as Error).message)).not.toContain("sample-hub-value");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("两个引擎都失败时汇总各自原因", async () => {
    vi.stubEnv("CRAWLER_HUB_ENGINES", "firecrawl,crawl4ai");
    fetchMock.mockResolvedValueOnce(Response.json(failed)).mockResolvedValueOnce(crawl4ai({ success: false, error_message: "net::ERR" }));
    await expect(extractWebPage(url)).rejects.toThrow(/Firecrawl：.*HTTP 403.*；Crawl4AI：Crawl4AI 未成功获取页面/);
  });

  it("拒绝未知引擎配置", async () => {
    vi.stubEnv("CRAWLER_HUB_ENGINES", "firecrawl,puppeteer");
    expect(getCrawlerStatus()).toEqual({ provider: "crawler-hub", configured: false });
    await expect(extractWebPage(url)).rejects.toThrow("CRAWLER_HUB_ENGINES");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("Crawl4AI 已跟随跳转时接受首个 3xx 状态码，未跳转的 3xx 仍拒绝", async () => {
    vi.stubEnv("CRAWLER_HUB_ENGINES", "crawl4ai");
    fetchMock.mockResolvedValueOnce(crawl4ai({ success: true, status_code: 301, html, redirected_url: "https://example.org/cn/en/" }))
      .mockResolvedValueOnce(crawl4ai({ success: true, status_code: 301, html, redirected_url: url }));
    await expect(extractWebPage(url)).resolves.toMatchObject({ engine: "crawl4ai", url: "https://example.org/cn/en/" });
    await expect(extractWebPage(url)).rejects.toThrow("HTTP 301");
  });

  it("跟随 meta refresh 空壳页并重新校验跳转地址", async () => {
    const shell = '<html><head><meta http-equiv="refresh" content="0; url=de-en.html"><title>x</title></head><body><p>Loading...</p></body></html>';
    const next = "https://example.org/de-en.html";
    fetchMock.mockResolvedValueOnce(Response.json(batch({ status_code: 200, native: { rawHtml: shell } })))
      .mockResolvedValueOnce(Response.json({ batch_id: "batch-2", done: true, tasks: [{ status: "succeeded", url: next, result: { status_code: 200, native: { rawHtml: html } } }] }));
    const page = await extractWebPage(url);
    expect(page).toMatchObject({ url: next, rawHtml: html, batchId: "batch-2" });
    expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body))).toMatchObject({ urls: [next] });
    const internal = '<html><head><meta http-equiv="refresh" content="0;url=http://127.0.0.1/admin"></head><body></body></html>';
    fetchMock.mockResolvedValueOnce(Response.json(batch({ status_code: 200, native: { rawHtml: internal } })));
    await expect(extractWebPage(url)).rejects.toThrow("内网");
  });

  it("首个引擎返回未渲染外壳时换下一个引擎，全部过薄时退回首个结果", async () => {
    vi.stubEnv("CRAWLER_HUB_ENGINES", "firecrawl,crawl4ai");
    const rich = "<html><body>" + Array.from({ length: 8 }, (_, i) => `<a href="/p${i}">Product line ${i}</a>`).join("") + "<p>" + "Pumps and valves. ".repeat(30) + "</p></body></html>";
    fetchMock.mockResolvedValueOnce(Response.json(batch({ status_code: 200, native: { rawHtml: html } })))
      .mockResolvedValueOnce(crawl4ai({ success: true, status_code: 200, html: rich }));
    const page = await extractWebPage(url);
    expect(page).toMatchObject({ engine: "crawl4ai", rawHtml: rich });
    expect(page.attempts?.[0]).toMatchObject({ engine: "firecrawl", ok: false, error: expect.stringContaining("过少") });
    fetchMock.mockResolvedValueOnce(Response.json(batch({ status_code: 200, native: { rawHtml: html } })))
      .mockResolvedValueOnce(crawl4ai({ success: false, error_message: "timeout" }));
    const thin = await extractWebPage(url);
    expect(thin).toMatchObject({ engine: "firecrawl", rawHtml: html });
    expect(thin.attempts).toHaveLength(2);
  });

  it("正文充足的正常页面即使引用 Cloudflare 脚本也不误判", () => {
    expect(detectChallengePage(challenge)).toBe("Cloudflare");
    const normal = '<html><head><script src="https://challenges.cloudflare.com/turnstile.js"></script></head><body><p>' + "Industrial pumps and valves. ".repeat(100) + "</p></body></html>";
    expect(detectChallengePage(normal)).toBeNull();
    expect(detectChallengePage(html)).toBeNull();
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

describe("外链样式表附加下载", () => {
  const page = (links: string) =>
    `<html><head>${links}</head><body><section class="hero"><h1>Demo</h1></section></body></html>`;

  it("按文档顺序下载 text/css，字体样式表只记录地址", async () => {
    vi.stubEnv("CRAWLER_PROVIDER", "direct");
    directResponse(200, { "content-type": "text/html" }, page(
      '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter&amp;display=swap">' +
      '<link rel="stylesheet" href="https://cdn.other.net/lib.css"><link href="/assets/site.css" rel="stylesheet">'
    ));
    directResponse(200, { "content-type": "text/css" }, ".lib{color:#123456}");
    directResponse(200, { "content-type": "text/css; charset=utf-8" }, ".btn{background:#e4572e}");
    const result = await extractWebPage(url);
    expect(result.stylesheetUrls).toEqual([
      "https://fonts.googleapis.com/css2?family=Inter&display=swap",
      "https://cdn.other.net/lib.css",
      "https://example.org/assets/site.css",
    ]);
    expect(result.stylesheets).toEqual([".lib{color:#123456}", ".btn{background:#e4572e}"]);
    expect(mock.get).toHaveBeenCalledTimes(3);
    expect(String(mock.get.mock.calls[2][0])).toBe("https://example.org/assets/site.css");
    expect(mock.get.mock.calls[1][1]).toMatchObject({ lookup: expect.any(Function), agent: false });
  });

  it("识别 preload 异步样式，跳过图标、动画与打印样式，最多下载 8 个且优先主题样式", async () => {
    vi.stubEnv("CRAWLER_PROVIDER", "direct");
    const names = ["v1", "v2", "v3", "v4", "v5", "v6", "v7", "v8"].map((n) => `<link rel="stylesheet" href="https://cdn.other.net/${n}.css">`).join("");
    directResponse(200, { "content-type": "text/html" }, page(
      '<link rel="stylesheet" href="/iconfont.css"><link rel="stylesheet" href="/animate.min.css">' +
      '<link rel="stylesheet" media="print" href="/p.css">' + names +
      '<link rel="preload" as="style" href="/theme.css" onload="this.rel=\'stylesheet\'">'
    ));
    for (let i = 0; i < 8; i++) directResponse(200, { "content-type": "text/css" }, `.s${i}{}`);
    const result = await extractWebPage(url);
    const fetched = mock.get.mock.calls.slice(1).map((call) => String(call[0]));
    expect(fetched).toHaveLength(8);
    expect(fetched).toContain("https://example.org/theme.css");
    expect(fetched.at(-1)).toBe("https://example.org/theme.css");
    expect(fetched.some((u) => /iconfont|animate|p\.css/.test(u))).toBe(false);
    expect(result.stylesheetUrls).not.toContain("https://example.org/p.css");
  });
  it("CRAWLER_STYLESHEETS=off 时不发起额外请求", async () => {
    vi.stubEnv("CRAWLER_PROVIDER", "direct");
    vi.stubEnv("CRAWLER_STYLESHEETS", "off");
    directResponse(200, { "content-type": "text/html" }, page('<link rel="stylesheet" href="/a.css">'));
    const result = await extractWebPage(url);
    expect(result.stylesheetUrls).toEqual(["https://example.org/a.css"]);
    expect(result.stylesheets).toEqual([]);
    expect(mock.get).toHaveBeenCalledTimes(1);
  });

  it("拒绝内网地址与跳转到内网的样式表，主页面结果不受影响", async () => {
    vi.stubEnv("CRAWLER_PROVIDER", "direct");
    directResponse(200, { "content-type": "text/html" }, page(
      '<link rel="stylesheet" href="http://127.0.0.1/a.css"><link rel="stylesheet" href="https://intranet.local/b.css">' +
      '<link rel="stylesheet" href="/redirect.css">'
    ));
    directResponse(302, { location: "http://10.0.0.5/x.css" }, "");
    const result = await extractWebPage(url);
    expect(result.rawHtml).toContain("Demo");
    expect(result.stylesheets).toEqual([]);
    expect(mock.get).toHaveBeenCalledTimes(2);
    expect(String(mock.get.mock.calls[1][0])).toBe("https://example.org/redirect.css");
  });

  it("忽略非 text/css 与超过 1.5 MiB 的样式表", async () => {
    vi.stubEnv("CRAWLER_PROVIDER", "direct");
    directResponse(200, { "content-type": "text/html" }, page(
      ["a", "b", "c", "d"].map((n) => `<link rel="stylesheet" href="/${n}.css">`).join("")
    ));
    directResponse(200, { "content-type": "text/html" }, "<p>not css</p>");
    directResponse(200, { "content-type": "text/css" }, "x".repeat(1.6 * 1024 * 1024));
    directResponse(200, { "content-type": "text/css", "content-length": String(5 * 1024 * 1024) }, ".big{}");
    directResponse(200, { "content-type": "text/css" }, ".ok{color:#0b5fff}");
    const result = await extractWebPage(url);
    expect(result.stylesheets).toEqual([".ok{color:#0b5fff}"]);
    expect(result.stylesheetUrls).toHaveLength(4);
    expect(mock.get).toHaveBeenCalledTimes(5);
  });
  it("Hub 抓取的页面同样只追加样式表请求，不改变抓取通道", async () => {
    fetchMock.mockResolvedValueOnce(Response.json(batch({ status_code: 200, native: { rawHtml: page('<link rel="stylesheet" href="/s.css">') } })));
    directResponse(200, { "content-type": "text/css" }, ".s{color:#111}");
    const result = await extractWebPage(url);
    expect(result).toMatchObject({ mode: "crawler-hub", batchId: "batch-1", stylesheets: [".s{color:#111}"] });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
