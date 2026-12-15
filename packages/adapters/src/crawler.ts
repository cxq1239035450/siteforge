/**
 * @file 单页抓取服务
 * @description 按 KnowFrame 的 Firecrawl 批次协议或独立 API 获取 HTML。直连模式只读取公开网页，不读取本地快照。
 */
import { lookup } from "node:dns";
import { get as getHttp, type IncomingMessage } from "node:http";
import { get as getHttps } from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import { setTimeout as delay } from "node:timers/promises";

type Provider = "crawler-hub" | "firecrawl" | "direct";
type CrawlerConfig = { provider: Provider; endpoint: string; key: string; timeout: number };
type Payload = Record<string, unknown>;
export interface CrawlerPage {
  url: string;
  mode: "crawler-hub" | "firecrawl-api" | "direct";
  /** Hub 返回的批次号，供本次任务计量和复验。 */
  batchId?: string;
  rawHtml: string;
  links: string[];
}

const MAX_BYTES = 8 * 1024 * 1024;
const CLIENT = "siteforge";
const SCRAPE_OPTIONS = { formats: ["rawHtml", "html", "links"], onlyMainContent: false };
class CrawlerError extends Error {}

/** 源站地址必须是完整 HTTP(S) 地址，认证参数只允许来自服务端配置。 */
function parseUrl(value: string): URL {
  if (typeof value !== "string" || !/^https?:\/\/[^/\\]/i.test(value.trim()) || !URL.canParse(value)) {
    throw new CrawlerError("请输入完整的 HTTP 或 HTTPS 网址。");
  }
  const url = new URL(value);
  if (url.username || url.password) throw new CrawlerError("网址中不能包含账号或密码。");
  url.hash = "";
  return url;
}

const restricted = new BlockList();
for (const cidr of [
  "0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16",
  "172.16.0.0/12", "192.0.0.0/24", "192.0.2.0/24", "192.168.0.0/16", "198.18.0.0/15",
  "198.51.100.0/24", "203.0.113.0/24", "224.0.0.0/3", "2001:db8::/32", "2002::/16",
]) {
  const [addr, prefix] = cidr.split("/");
  restricted.addSubnet(addr, Number(prefix), addr.includes(":") ? "ipv6" : "ipv4");
}

/** IPv6 只允许全局单播，避免回环、映射地址和链路本地地址。 */
function publicAddress(address: string): boolean {
  if (isIP(address) === 6) return /^[23][0-9a-f]{3}:/i.test(address) && !restricted.check(address, "ipv6");
  return isIP(address) === 4 && !restricted.check(address, "ipv4");
}

/** 服务端爬虫地址可位于内网，用户提交的目标与重定向地址不可位于内网。 */
export function publicPage(value: string): URL {
  const url = parseUrl(value);
  const host = url.hostname.replace(/^\[|\]$|\.$/g, "");
  if (isIP(host) ? !publicAddress(host) : !host.includes(".") || /(?:^|\.)(?:localhost|local|internal|lan)$/i.test(host)) {
    throw new CrawlerError("仅支持公开网页，不能读取本机或内网地址。");
  }
  return url;
}

/** 从环境中选择提供方，不把任意环境变量内容回显到状态接口。 */
function selectedProvider(): Provider | "unknown" {
  const p = process.env.CRAWLER_PROVIDER?.trim();
  if (!p) return process.env.CRAWLER_HUB_URL?.trim() ? "crawler-hub" : process.env.FIRECRAWL_API_URL?.trim() ? "firecrawl" : "direct";
  return p === "crawler-hub" || p === "firecrawl" || p === "direct" ? p : "unknown";
}

/** 兼容显式指定的旧版 Firecrawl 服务地址；密钥只发送到配置的服务端。 */
function configuration(override?: string): CrawlerConfig {
  const provider = override === undefined ? selectedProvider() : override ? "firecrawl" : "direct";
  if (provider === "unknown") throw new CrawlerError("CRAWLER_PROVIDER 必须是 crawler-hub、firecrawl 或 direct。");
  const hub = provider === "crawler-hub";
  const setting = hub ? process.env.CRAWLER_HUB_TIMEOUT_MS :
    provider === "firecrawl" ? process.env.FIRECRAWL_TIMEOUT_MS : process.env.CRAWLER_DIRECT_TIMEOUT_MS;
  const timeout = Number(setting?.trim() || (hub ? 120_000 : provider === "firecrawl" ? 60_000 : 15_000));
  if (!Number.isSafeInteger(timeout) || timeout <= 0 || timeout > 2_147_483_647) {
    throw new CrawlerError("抓取超时时间必须是有效的正整数毫秒数。");
  }
  if (provider === "direct") return { provider, endpoint: "", key: "", timeout };
  const endpoint = (override ?? (hub ? process.env.CRAWLER_HUB_URL : process.env.FIRECRAWL_API_URL))?.trim();
  if (!endpoint) throw new CrawlerError(hub ? "缺少 CRAWLER_HUB_URL 配置。" : "缺少 FIRECRAWL_API_URL 配置。");
  const url = parseUrl(endpoint);
  if (url.search) throw new CrawlerError("爬虫服务地址不能包含查询参数。");
  const key = (hub ? process.env.CRAWLER_HUB_API_KEY :
    override === undefined || override === process.env.FIRECRAWL_API_URL ? process.env.FIRECRAWL_API_KEY : "")?.trim() ?? "";
  if (!key && (hub || url.hostname === "api.firecrawl.dev")) {
    throw new CrawlerError(hub ? "缺少 CRAWLER_HUB_API_KEY 配置。" : "缺少 FIRECRAWL_API_KEY 配置。");
  }
  return { provider, endpoint: url.href.replace(/\/+$/, ""), key, timeout };
}

/** 仅说明配置是否完整，不发出探测请求，也不返回密钥或服务地址。 */
export function getCrawlerStatus(): { provider: string; configured: boolean } {
  try {
    return { provider: configuration().provider, configured: true };
  } catch {
    return { provider: selectedProvider(), configured: false };
  }
}

/** 校验单页内容，拒绝仅有 Markdown 的响应，避免编造 DOM。 */
function htmlDocument(value: unknown): string {
  if (typeof value !== "string" || !/<[a-z][\w:-]*(?:\s|\/?>)/i.test(value)) {
    throw new CrawlerError("未返回可用的 HTML。若爬虫仅支持 Markdown，请配置 HTML 输出或选择 direct。");
  }
  if (Buffer.byteLength(value) > MAX_BYTES) throw new CrawlerError("目标页面超过 8 MiB，未执行截断分析。");
  return value;
}

/** 约束第三方数据结构，避免将响应正文或错误堆栈带到界面。 */
function object(value: unknown): Payload {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new CrawlerError("爬虫返回格式异常。");
  return value as Payload;
}

/** 只接收成功的目标站响应，优先保留 head 与原始页面标记。 */
function scrapeResult(result: unknown, url: string, mode: CrawlerPage["mode"]): CrawlerPage {
  const page = object(result);
  const metadata = page.metadata == null ? {} : object(page.metadata);
  // Hub 统一摘要字段采用下划线格式，Firecrawl 返回的 HTML 单独保存在 result.native。
  const native = mode === "crawler-hub" && page.native != null ? object(page.native) : {};
  for (const status of [page.status_code, metadata.statusCode, page.statusCode]) {
    if (status != null && (!Number.isInteger(Number(status)) || Number(status) < 200 || Number(status) >= 300)) {
      throw new CrawlerError("爬虫未获取到目标站的成功响应。");
    }
  }
  const finalUrl = metadata.url ?? page.url ?? url;
  const raw = [native.rawHtml, page.rawHtml, native.html, page.html]
    .find(value => typeof value === "string" && value.trim());
  return {
    url: publicPage(typeof finalUrl === "string" ? finalUrl : url).href,
    mode, rawHtml: htmlDocument(raw),
    links: Array.isArray(page.links) ? page.links.filter((v): v is string => typeof v === "string").slice(0, 50) : [],
  };
}

/** 调用受信任的服务端点，不跟随会转发凭据的重定向。 */
async function requestJson(config: CrawlerConfig, signal: AbortSignal, method: string, path: string, body?: Payload): Promise<Payload> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (body) headers["Content-Type"] = "application/json";
  if (config.provider === "crawler-hub") {
    headers["X-Client-Name"] = CLIENT;
    headers["X-API-Key"] = config.key;
  } else if (config.key) headers.Authorization = "Bearer " + config.key;

  const response = await fetch(config.endpoint + path, {
    method, headers, body: body && JSON.stringify(body), signal, cache: "no-store", redirect: "error",
  });
  if (!response.ok || method === "DELETE") {
    await response.body?.cancel().catch(() => undefined);
    if (!response.ok) throw new CrawlerError("爬虫服务返回 HTTP " + response.status + "。");
    return {};
  }
  const reader = response.body?.getReader();
  if (!reader) throw new CrawlerError("爬虫服务响应为空。");
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  for (;;) {
    const chunk = await reader.read();
    if (chunk.done) break;
    bytes += chunk.value.byteLength;
    if (bytes > 3 * MAX_BYTES) {
      await reader.cancel().catch(() => undefined);
      throw new CrawlerError("爬虫服务响应过大。");
    }
    chunks.push(chunk.value);
  }
  try {
    return object(JSON.parse(Buffer.concat(chunks).toString("utf8")));
  } catch {
    throw new CrawlerError("爬虫服务未返回有效的 JSON 对象。");
  }
}

/** 用同一个截止时间提交和轮询单页任务，结束时清理未完成批次。 */
async function scrapeViaHub(config: CrawlerConfig, url: string, signal: AbortSignal): Promise<CrawlerPage> {
  const deadline = Date.now() + config.timeout;
  const wait = () => Math.min(60, Math.max(0, Math.floor((deadline - Date.now() - 15_000) / 1000)));
  let batch = await requestJson(config, signal, "POST", "/api/firecrawl/tasks", {
    mode: "scrape", urls: [url], options: SCRAPE_OPTIONS, client: CLIENT, max_retries: 1, wait: wait(),
  });
  const batchId = batch.batch_id;
  if (typeof batchId !== "string" || !/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,127}$/.test(batchId)) {
    throw new CrawlerError("爬虫未返回有效批次编号。");
  }
  const path = "/api/batches/" + encodeURIComponent(batchId);
  try {
    while (true) {
      if (batch.batch_id !== batchId || typeof batch.done !== "boolean" || !Array.isArray(batch.tasks)) {
        throw new CrawlerError("爬虫批次返回格式异常。");
      }
      // KnowFrame 在批次超时后仍使用已成功的任务。单页任务有结果即可返回，
      // 避免批次尚未标为完成时，已经取得的 HTML 被超时或取消错误覆盖。
      const task = batch.tasks.map(object).find(item => item.url === url);
      if (task?.status === "succeeded" && task.result != null) {
        return { ...scrapeResult(task.result, url, "crawler-hub"), batchId };
      }
      if (batch.done) throw new CrawlerError("爬虫批次未成功获取指定页面。");
      const seconds = wait();
      if (!seconds) throw new CrawlerError("爬虫批次等待超时。");
      await delay(150, undefined, { signal });
      batch = await requestJson(config, signal, "GET", path + "?include_results=true&wait=" + seconds);
    }
  } finally {
    if (batch.done === false) {
      await requestJson(config, AbortSignal.timeout(2000), "DELETE", path).catch(() => undefined);
    }
  }
}

/** 直连模式在建立连接时使用校验过的解析结果，不二次解析域名。 */
const publicLookup: LookupFunction = (hostname, options, callback) => {
  lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, "");
    const safe = addresses.filter(item => publicAddress(item.address));
    if (!safe.length) return callback(new CrawlerError("域名未解析到公网地址。"), "");
    if (options.all) callback(null, safe);
    else callback(null, safe[0].address, safe[0].family);
  });
};

/** 直接访问网页，每次跳转重新校验地址，限制响应大小。 */
async function scrapeDirect(target: URL, signal: AbortSignal): Promise<CrawlerPage> {
  let url = target;
  for (let i = 0; i <= 5; i++) {
    const response = await new Promise<IncomingMessage>((resolve, reject) => {
      const get = url.protocol === "https:" ? getHttps : getHttp;
      get(url, {
        signal, lookup: publicLookup, agent: false,
        headers: { "User-Agent": "SiteForgeBot/2.0", Accept: "text/html, application/xhtml+xml", "Accept-Encoding": "identity" },
      }, resolve).on("error", reject);
    });
    const status = response.statusCode ?? 0;
    if (status < 200 || status >= 300) {
      response.destroy();
      if ([301, 302, 303, 307, 308].includes(status) && response.headers.location) {
        url = publicPage(new URL(response.headers.location, url).href);
        continue;
      }
      throw new CrawlerError("目标网站返回 HTTP " + status + "。");
    }
    if (!/^(?:text\/html|application\/xhtml\+xml)(?:;|\s|$)/i.test(response.headers["content-type"] ?? "")) {
      response.destroy();
      throw new CrawlerError("目标网址没有返回 HTML 页面。");
    }
    let total = 0;
    const chunks: Buffer[] = [];
    for await (const chunk of response) {
      const buffer = Buffer.from(chunk);
      total += buffer.length;
      if (total > MAX_BYTES) throw new CrawlerError("目标页面超过 8 MiB，未执行截断分析。");
      chunks.push(buffer);
    }
    const rawHtml = htmlDocument(Buffer.concat(chunks).toString("utf8"));
    return { url: url.href, rawHtml, links: [], mode: "direct" };
  }
  throw new CrawlerError("页面跳转次数过多。");
}

/** 统一抓取入口，配置不完整或请求失败不会静默切换到直连。 */
export async function fetchCrawlerPage(value: string, override?: string): Promise<CrawlerPage> {
  const target = publicPage(value);
  const config = configuration(override);
  const signal = AbortSignal.timeout(config.timeout);
  try {
    if (config.provider === "direct") return await scrapeDirect(target, signal);
    if (config.provider === "crawler-hub") return await scrapeViaHub(config, target.href, signal);
    const path = /\/v[12]$/.test(config.endpoint) ? "/scrape" : "/v2/scrape";
    const json = await requestJson(config, signal, "POST", path, { url: target.href, ...SCRAPE_OPTIONS });
    if (json.success !== true) throw new CrawlerError("Firecrawl 未成功获取页面。");
    return scrapeResult(json.data, target.href, "firecrawl-api");
  } catch (error) {
    if (error instanceof CrawlerError) throw error;
    if (signal.aborted || (error instanceof Error && ["TimeoutError", "AbortError"].includes(error.name))) {
      throw new CrawlerError("页面抓取超时，请稍后再试。");
    }
    throw new CrawlerError("抓取连接失败，请检查网络与服务配置。");
  }
}
