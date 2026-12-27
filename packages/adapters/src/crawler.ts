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
/** Hub 内可用的渲染引擎，按 CRAWLER_HUB_ENGINES 指定的顺序尝试。 */
export type HubEngine = "firecrawl" | "crawl4ai";
type CrawlerConfig = { provider: Provider; endpoint: string; key: string; timeout: number; engines: HubEngine[] };
type Payload = Record<string, unknown>;
/** 单次引擎尝试记录，写入参考页来源以便复查。 */
export interface CrawlAttempt {
  engine: HubEngine;
  ok: boolean;
  ms: number;
  error?: string;
  blocked?: boolean;
}
export interface CrawlerPage {
  url: string;
  mode: "crawler-hub" | "firecrawl-api" | "direct";
  /** Hub 返回的批次号，供本次任务计量和复验。 */
  batchId?: string;
  rawHtml: string;
  links: string[];
  /** Hub 模式下实际取得页面的引擎。 */
  engine?: HubEngine;
  /** Hub 模式下按顺序记录的各引擎尝试。 */
  attempts?: CrawlAttempt[];
}

const MAX_BYTES = 8 * 1024 * 1024;
const CLIENT = "siteforge";
const SCRAPE_OPTIONS = { formats: ["rawHtml", "html", "links"], onlyMainContent: false };
class CrawlerError extends Error {}
/** 目标站返回人机校验页，换引擎也无意义，直接停止。 */
export class CrawlerBlockedError extends CrawlerError {}

const CHALLENGE_SIGNATURES: [RegExp, string][] = [
  [/challenges\.cloudflare\.com|cf-chl-|cf_chl_opt|<title>Just a moment\.\.\.<\/title>/i, "Cloudflare"],
  [/TEOJsChallengeSdk|gcaptcha\.eo\.gtimg\.com/i, "EdgeOne"],
  [/_Incapsula_Resource|Incapsula incident ID/i, "Imperva"],
  [/captcha-delivery\.com|datadome/i, "DataDome"],
  [/px-captcha|perimeterx/i, "PerimeterX"],
  [/<title>\s*(?:Access Denied|Attention Required)/i, "WAF"],
];

/** 识别人机校验或拦截页，返回防护名称；正常页面返回 null。 */
export function detectChallengePage(html: string): string | null {
  const head = html.slice(0, 200_000);
  const text = head.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<[^>]+>/gi, " ").replace(/\s+/g, " ").trim();
  for (const [pattern, name] of CHALLENGE_SIGNATURES) {
    if (pattern.test(head) && text.length < 2000) return name;
  }
  return null;
}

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
  const engines = hubEngines();
  if (provider === "direct") return { provider, endpoint: "", key: "", timeout, engines };
  const endpoint = (override ?? (hub ? process.env.CRAWLER_HUB_URL : process.env.FIRECRAWL_API_URL))?.trim();
  if (!endpoint) throw new CrawlerError(hub ? "缺少 CRAWLER_HUB_URL 配置。" : "缺少 FIRECRAWL_API_URL 配置。");
  const url = parseUrl(endpoint);
  if (url.search) throw new CrawlerError("爬虫服务地址不能包含查询参数。");
  const key = (hub ? process.env.CRAWLER_HUB_API_KEY :
    override === undefined || override === process.env.FIRECRAWL_API_URL ? process.env.FIRECRAWL_API_KEY : "")?.trim() ?? "";
  if (!key && (hub || url.hostname === "api.firecrawl.dev")) {
    throw new CrawlerError(hub ? "缺少 CRAWLER_HUB_API_KEY 配置。" : "缺少 FIRECRAWL_API_KEY 配置。");
  }
  return { provider, endpoint: url.href.replace(/\/+$/, ""), key, timeout, engines };
}

/** 读取 Hub 引擎顺序；未配置时只用 Firecrawl，保持单一引擎、不隐式换用。 */
function hubEngines(): HubEngine[] {
  const raw = process.env.CRAWLER_HUB_ENGINES?.trim();
  if (!raw) return ["firecrawl"];
  const list = [...new Set(raw.split(",").map((item) => item.trim().toLowerCase()).filter(Boolean))];
  if (!list.length || list.some((item) => item !== "firecrawl" && item !== "crawl4ai")) {
    throw new CrawlerError("CRAWLER_HUB_ENGINES 只能包含 firecrawl、crawl4ai，用逗号分隔。");
  }
  return list as HubEngine[];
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
  const guard = detectChallengePage(value);
  if (guard) throw new CrawlerBlockedError(`目标站启用了 ${guard} 人机校验，无法读取页面内容，请换用其他参考站。`);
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

/** 按配置顺序尝试 Hub 引擎，记录每次尝试；遇到人机校验立即停止。 */
async function scrapeViaHub(config: CrawlerConfig, url: string, signal: AbortSignal): Promise<CrawlerPage> {
  const deadline = Date.now() + config.timeout;
  const attempts: CrawlAttempt[] = [];
  let fallback: CrawlerPage | null = null;
  for (const [index, engine] of config.engines.entries()) {
    const started = Date.now();
    try {
      const page = engine === "firecrawl"
        ? await scrapeViaFirecrawlTask(config, url, signal, deadline)
        : await scrapeViaCrawl4ai(config, url, signal, deadline);
      const last = index === config.engines.length - 1 || Date.now() >= deadline - 5_000;
      if (!last && thinPage(page.rawHtml) && !metaRefreshTarget(page.rawHtml, page.url)) {
        attempts.push({ engine, ok: false, ms: Date.now() - started, error: "页面内容过少，可能未完成渲染。" });
        fallback ??= { ...page, engine };
        continue;
      }
      attempts.push({ engine, ok: true, ms: Date.now() - started });
      return { ...page, engine, attempts };
    } catch (error) {
      const blocked = error instanceof CrawlerBlockedError;
      const message = failureMessage(error, signal);
      attempts.push({ engine, ok: false, ms: Date.now() - started, error: message, ...(blocked ? { blocked } : {}) });
      if (blocked || signal.aborted || Date.now() >= deadline - 5_000) break;
    }
  }
  if (fallback) return { ...fallback, attempts };
  const failure = attempts.find((item) => item.blocked) ?? attempts.at(-1);
  const summary = attempts.length > 1 ? attempts.map((item) => `${ENGINE_LABEL[item.engine]}：${item.error}`).join("；") : failure?.error;
  const error = failure?.blocked ? new CrawlerBlockedError(failure.error) : new CrawlerError(summary ?? "爬虫未取得页面。");
  throw Object.assign(error, { attempts });
}

const ENGINE_LABEL: Record<HubEngine, string> = { firecrawl: "Firecrawl", crawl4ai: "Crawl4AI" };

/** 正文极少且几乎没有链接的页面多为未渲染完成的单页应用外壳。 */
function thinPage(html: string): boolean {
  const text = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<[^>]+>/gi, " ").replace(/\s+/g, " ").trim();
  return text.length < 300 && (html.match(/<a\b/gi) ?? []).length < 5;
}

/** 把任意失败收敛为固定提示，避免上游响应正文或密钥进入界面。 */
function failureMessage(error: unknown, signal: AbortSignal): string {
  if (error instanceof CrawlerError) return error.message;
  if (signal.aborted || (error instanceof Error && ["TimeoutError", "AbortError"].includes(error.name))) {
    return "页面抓取超时，请稍后再试。";
  }
  return "抓取连接失败，请检查网络与服务配置。";
}

/** 经 Hub 原生透传调用 Crawl4AI；Hub 任务接口只返回 Markdown，透传接口才有渲染后的 HTML。 */
async function scrapeViaCrawl4ai(config: CrawlerConfig, url: string, signal: AbortSignal, deadline: number): Promise<CrawlerPage> {
  const pageTimeout = Math.max(10_000, Math.min(45_000, deadline - Date.now() - 5_000));
  const json = await requestJson(config, signal, "POST", "/api/raw/crawl4ai/crawl", {
    urls: [url],
    crawler_config: { type: "CrawlerRunConfig", params: { cache_mode: "bypass", page_timeout: pageTimeout, delay_before_return_html: 2 } },
  });
  const results = Array.isArray(json.results) ? json.results : [];
  const result = object(results[0] ?? {});
  const reason = typeof result.error_message === "string" ? result.error_message : "";
  if (/anti-bot|challenge|captcha/i.test(reason)) {
    throw new CrawlerBlockedError("目标站启用了人机校验，无法读取页面内容，请换用其他参考站。");
  }
  if (result.success !== true) throw new CrawlerError("Crawl4AI 未成功获取页面。");
  const status = Number(result.status_code ?? 200);
  const finalUrl = typeof result.redirected_url === "string" && result.redirected_url ? result.redirected_url : url;
  // Crawl4AI 记录的是首个响应状态码；浏览器已跟随跳转到其他地址时，3xx 不代表失败。
  const followed = status >= 300 && status < 400 && finalUrl !== url;
  if (!Number.isInteger(status) || ((status < 200 || status >= 300) && !followed)) throw new CrawlerError(`目标站返回 HTTP ${status}。`);
  const linkGroups = result.links && typeof result.links === "object" ? Object.values(result.links as Payload) : [];
  const links = linkGroups.flatMap((group) => Array.isArray(group) ? group : [])
    .map((item) => (item && typeof item === "object" ? (item as Payload).href : item))
    .filter((href): href is string => typeof href === "string")
    .slice(0, 50);
  return { url: publicPage(finalUrl).href, mode: "crawler-hub", rawHtml: htmlDocument(result.html), links };
}

/** 用同一个截止时间提交和轮询 Firecrawl 单页任务，结束时清理未完成批次。 */
async function scrapeViaFirecrawlTask(config: CrawlerConfig, url: string, signal: AbortSignal, deadline: number): Promise<CrawlerPage> {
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
      if (batch.done) {
        const status = /HTTP (\d{3})/.exec(typeof task?.error === "string" ? task.error : "")?.[1];
        throw new CrawlerError(status ? `目标站拒绝了抓取请求（HTTP ${status}）。` : "爬虫批次未成功获取指定页面。");
      }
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
export const publicLookup: LookupFunction = (hostname, options, callback) => {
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

/** 识别只做 meta refresh 跳转的空壳页，返回跳转目标；正常页面返回 null。 */
export function metaRefreshTarget(html: string, pageUrl: string): string | null {
  const head = html.slice(0, 20_000);
  const tag = /<meta\b[^>]*http-equiv\s*=\s*["']?refresh["']?[^>]*>/i.exec(head)?.[0];
  if (!tag) return null;
  const content = /\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
  const match = /^\s*(\d+(?:\.\d+)?)\s*[;,]\s*url\s*=\s*['"]?([^'"\s]+)/i.exec(content?.[1] ?? content?.[2] ?? "");
  if (!match || Number(match[1]) > 5) return null;
  const text = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<[^>]+>/gi, " ").replace(/\s+/g, " ").trim();
  if (text.length > 500 || !URL.canParse(match[2], pageUrl)) return null;
  const next = new URL(match[2], pageUrl);
  next.hash = "";
  return next.href === pageUrl ? null : next.href;
}

/** 按提供方抓取单个地址。 */
async function scrapeOnce(config: CrawlerConfig, target: URL, signal: AbortSignal): Promise<CrawlerPage> {
  if (config.provider === "direct") return scrapeDirect(target, signal);
  if (config.provider === "crawler-hub") return scrapeViaHub(config, target.href, signal);
  const path = /\/v[12]$/.test(config.endpoint) ? "/scrape" : "/v2/scrape";
  const json = await requestJson(config, signal, "POST", path, { url: target.href, ...SCRAPE_OPTIONS });
  if (json.success !== true) throw new CrawlerError("Firecrawl 未成功获取页面。");
  return scrapeResult(json.data, target.href, "firecrawl-api");
}

/** 统一抓取入口，配置不完整或请求失败不会静默切换到直连；跟随最多两次 meta refresh 空壳页。 */
export async function fetchCrawlerPage(value: string, override?: string): Promise<CrawlerPage> {
  const target = publicPage(value);
  const config = configuration(override);
  const signal = AbortSignal.timeout(config.timeout);
  try {
    let page = await scrapeOnce(config, target, signal);
    for (let hop = 0; hop < 2; hop++) {
      const next = metaRefreshTarget(page.rawHtml, page.url);
      if (!next) break;
      const followed = await scrapeOnce(config, publicPage(next), signal);
      page = { ...followed, attempts: [...(page.attempts ?? []), ...(followed.attempts ?? [])] };
    }
    return page;
  } catch (error) {
    if (error instanceof CrawlerError) throw error;
    throw new CrawlerError(failureMessage(error, signal));
  }
}

const STYLESHEET_LIMIT = 8;
const STYLESHEET_BYTES = 1.5 * 1024 * 1024;
const STYLESHEET_TIMEOUT = 15_000;
/** 图标、动画、轮播、播放器、隐私弹窗等第三方样式与品牌视觉无关，不占下载名额。 */
const STYLESHEET_NOISE = /icon|awesome|animate|swiper|owl\.?carousel|slick|video-?js|video7|jquery-ui|lightbox|fancybox|aos\.|cookie|consent|privacy|onetrust|print|spinner|loader/i;
/** 文件名像全站主题或页面主样式的优先下载。 */
const STYLESHEET_CORE = /main|style|common|global|site|theme|app|base|home|index|layout|bundle|core|frame|bootstrap|tailwind|custom/i;

export interface StylesheetFetchResult {
  /** 已发现的样式表地址，含仅记录不下载的字体样式表。 */
  urls: string[];
  /** 成功下载的 CSS 文本，单个失败直接忽略。 */
  texts: string[];
}

/** 从页面标记中读取 <link rel="stylesheet"> 地址，同站优先，最多保留少量地址。 */
function stylesheetLinks(html: string, pageUrl: string): URL[] {
  const base = URL.canParse(pageUrl) ? new URL(pageUrl) : null;
  if (!base) return [];
  const found: URL[] = [];
  for (const match of html.matchAll(/<link\b[^>]{0,2000}>/gi)) {
    const tag = match[0];
    const rel = /\brel\s*=\s*["']?([^"'>]+)/i.exec(tag)?.[1]?.toLowerCase() ?? "";
    const rels = rel.split(/\s+/);
    // 异步加载 CSS 的常见写法：<link rel="preload" as="style" onload="this.rel='stylesheet'">。
    const preloadStyle = rels.includes("preload") && /\bas\s*=\s*["']?style\b/i.test(tag);
    if ((!rels.includes("stylesheet") && !preloadStyle) || rel.includes("alternate")) continue;
    if (/\bmedia\s*=\s*["']?print\b/i.test(tag)) continue;
    const href = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(tag);
    const value = (href?.[1] ?? href?.[2] ?? href?.[3] ?? "").trim().replace(/&amp;/g, "&");
    if (!value || !URL.canParse(value, base)) continue;
    const url = new URL(value, base);
    if (!/^https?:$/.test(url.protocol)) continue;
    url.hash = "";
    if (!found.some((item) => item.href === url.href)) found.push(url);
    if (found.length >= 20) break;
  }
  return found;
}

/** 按与品牌视觉的相关度挑选要下载的样式表，返回值仍保持文档顺序以保证层叠正确。 */
function rankStylesheets(links: URL[], pageUrl: string): URL[] {
  const base = new URL(pageUrl);
  const site = base.hostname.split(".").slice(-2).join(".");
  const sameSite = (url: URL) => url.hostname === base.hostname || url.hostname.endsWith("." + site) || url.hostname === site;
  const score = (url: URL) => {
    const name = url.pathname.split("/").pop() ?? "";
    return (STYLESHEET_NOISE.test(url.pathname) ? -10 : 0) + (STYLESHEET_CORE.test(name) ? 3 : 0) + (sameSite(url) ? 2 : 0);
  };
  const candidates = links.filter((url) => url.hostname !== "fonts.googleapis.com" && score(url) > -5);
  const chosen = new Set([...candidates].sort((a, b) => score(b) - score(a)).slice(0, STYLESHEET_LIMIT));
  return candidates.filter((url) => chosen.has(url));
}

/** 读取单个公开样式表：每次跳转重新校验地址，限定 text/css 与大小。 */
async function fetchStylesheet(target: URL, signal: AbortSignal): Promise<string> {
  let url = publicPage(target.href);
  for (let i = 0; i <= 5; i++) {
    const response = await new Promise<IncomingMessage>((resolve, reject) => {
      const get = url.protocol === "https:" ? getHttps : getHttp;
      get(url, {
        signal, lookup: publicLookup, agent: false,
        headers: { "User-Agent": "SiteForgeBot/2.0", Accept: "text/css", "Accept-Encoding": "identity" },
      }, resolve).on("error", reject);
    });
    const status = response.statusCode ?? 0;
    if (status < 200 || status >= 300) {
      response.destroy();
      if ([301, 302, 303, 307, 308].includes(status) && response.headers.location) {
        url = publicPage(new URL(response.headers.location, url).href);
        continue;
      }
      throw new CrawlerError("样式表返回 HTTP " + status + "。");
    }
    if (!/^text\/css(?:;|\s|$)/i.test(response.headers["content-type"] ?? "")) {
      response.destroy();
      throw new CrawlerError("样式表类型不是 text/css。");
    }
    const declared = Number(response.headers["content-length"] ?? 0);
    if (declared > STYLESHEET_BYTES) {
      response.destroy();
      throw new CrawlerError("样式表过大。");
    }
    let total = 0;
    const chunks: Buffer[] = [];
    for await (const chunk of response) {
      const buffer = Buffer.from(chunk);
      total += buffer.length;
      if (total > STYLESHEET_BYTES) {
        response.destroy();
        throw new CrawlerError("样式表过大。");
      }
      chunks.push(buffer);
    }
    return Buffer.concat(chunks).toString("utf8");
  }
  throw new CrawlerError("样式表跳转次数过多。");
}

/**
 * 下载页面引用的外链样式表，仅用于提取配色与字体。
 * 这是主页面抓取之后的附加请求，失败不会影响页面结果；CRAWLER_STYLESHEETS=off 时只记录地址不联网。
 */
export async function fetchPageStylesheets(html: string, pageUrl: string): Promise<StylesheetFetchResult> {
  let links: URL[];
  try {
    links = stylesheetLinks(html, pageUrl);
  } catch {
    return { urls: [], texts: [] };
  }
  const urls = links.map((url) => url.href);
  const mode = process.env.CRAWLER_STYLESHEETS?.trim().toLowerCase() || "direct";
  if (mode === "off") return { urls, texts: [] };
  const targets = rankStylesheets(links, pageUrl);
  if (!targets.length) return { urls, texts: [] };
  const signal = AbortSignal.timeout(STYLESHEET_TIMEOUT);
  const settled = await Promise.allSettled(targets.map((url) => fetchStylesheet(url, signal)));
  const texts = settled.flatMap((item) => (item.status === "fulfilled" && item.value.trim() ? [item.value] : []));
  return { urls, texts };
}
