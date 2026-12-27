/**
 * @file 后台单页抓取计量
 * @description 每次调用统一核验管理员会话、站点额度和执行租约。任务仅保存用途与提供方标识。
 */
import { createHash, randomUUID } from "node:crypto";
import {
  CrawlerBlockedError, extractWebPage, getCrawlerStatus, validateCrawlTarget, type FirecrawlScrapeResult,
} from "@siteforge/adapters";
import { AdminHttpError, requireAdminSession } from "./admin-auth";
import { chargeTask, createTask, updateTask } from "./task-store";

const LABELS = { audit: "页面审计", build: "建站参考页", blueprint: "参考页分析" };
const PROVIDERS = new Set(["crawler-hub", "firecrawl", "firecrawl-api", "direct"]);
const HEARTBEAT_MS = 30_000;
const CrawlerErrorBase: unknown = Object.getPrototypeOf(CrawlerBlockedError);

/** 识别适配器内部构造的脱敏中文 CrawlerError，排除任意未知错误以防泄露网址或页面正文。 */
function isSafeCrawlerError(error: unknown): error is Error {
  if (!(error instanceof Error)) return false;
  return (
    typeof CrawlerErrorBase === "function" &&
    CrawlerErrorBase !== Error &&
    error instanceof (CrawlerErrorBase as typeof Error)
  );
}

/** 将适配器受控错误语义映射为对应 HTTP 状态码。 */
function crawlerErrorStatus(message: string): number {
  if (/本机或内网|公网地址|完整的 HTTP|账号或密码/.test(message)) return 400;
  if (/超过 8 MiB|没有返回 HTML|未返回可用的 HTML/.test(message)) return 422;
  if (/超时/.test(message)) return 504;
  return 502;
}

export interface CrawlAccess {
  actor: string;
  authorize: () => void;
  signal?: AbortSignal;
}

/** 从请求提取操作者，延迟执行时重新核验账户和会话。 */
export function adminCrawlAccess(req: Request): CrawlAccess {
  const session = requireAdminSession(req);
  return {
    actor: session.username,
    signal: req.signal,
    authorize: () => {
      if (requireAdminSession(req).id !== session.id) throw new AdminHttpError(403, "当前账号已变化");
    },
  };
}

/** 检查权限和请求生命周期，避免把失效会话的结果保存到站点。 */
function checkAccess(access: CrawlAccess): void {
  if (access.signal?.aborted) throw new AdminHttpError(409, "请求已中断");
  try {
    access.authorize();
  } catch (error) {
    throw new AdminHttpError(error instanceof AdminHttpError && error.status === 401 ? 401 : 403, "请重新确认管理员权限");
  }
}

/** 保留适配器受控中文错误语义，同时防止未知异常中的网址或正文透传到界面。 */
async function readPage(target: string): Promise<FirecrawlScrapeResult> {
  try {
    return await extractWebPage(target);
  } catch (error) {
    // 人机校验提示由适配器固定生成，不含页面正文，可直接告知管理员换参考站。
    if (error instanceof CrawlerBlockedError) throw new AdminHttpError(422, error.message);
    if (isSafeCrawlerError(error)) {
      const message = error.message.trim();
      if (message && message.length <= 300) {
        throw new AdminHttpError(crawlerErrorStatus(message), message);
      }
    }
    throw new AdminHttpError(502, "页面抓取失败，请核对公开页面和爬虫服务");
  }
}

/** 计量一次逻辑抓取，轮询同一上游批次不会二次扣费。 */
export async function meteredCrawl(input: CrawlAccess & {
  tenant: string; url: string; purpose?: keyof typeof LABELS;
}): Promise<FirecrawlScrapeResult> {
  checkAccess(input);
  const { tenant, actor, purpose = "audit" } = input;
  if (!actor || (tenant !== "@platform" && !/^[a-z0-9-]+$/.test(tenant))) {
    throw new AdminHttpError(400, "站点或操作账号无效");
  }
  let target: string;
  try {
    target = validateCrawlTarget(input.url).href;
  } catch (error) {
    if (isSafeCrawlerError(error) && error.message.trim()) {
      throw new AdminHttpError(400, error.message.trim());
    }
    throw new AdminHttpError(400, "请使用不含账号密码的公开 HTTP 或 HTTPS 网址");
  }
  const crawler = getCrawlerStatus();
  if (!crawler.configured) throw new AdminHttpError(503, "请检查爬虫服务配置");
  if (!process.env.SITEFORGE_DATABASE_URL?.trim()) {
    const page = await readPage(target);
    checkAccess(input);
    return page;
  }

  // 同一网址的两次主动采集分别计量，随机请求号也使目标摘要不能被跨任务关联。
  const key = randomUUID();
  const revision = createHash("sha256").update(JSON.stringify([key, tenant, purpose, target])).digest("hex");
  const task = await createTask({ tenant, actor, kind: "crawl", revision, key });
  const save = (patch: Parameters<typeof updateTask>[3]) => updateTask(tenant, task.id, task.attempts, patch);
  const label = LABELS[purpose];
  let provider = PROVIDERS.has(crawler.provider) ? crawler.provider : undefined;
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let pending: Promise<void> | undefined;
  let lostLease = false;
  let page: FirecrawlScrapeResult;
  try {
    checkAccess(input);
    await chargeTask(tenant, task.id, task.attempts, "crawl");
    checkAccess(input);
    heartbeat = setInterval(() => {
      if (pending || lostLease) return;
      pending = save({}).then((accepted) => { lostLease = !accepted; })
        .catch(() => { lostLease = true; })
        .finally(() => { pending = undefined; });
    }, HEARTBEAT_MS);
    page = await readPage(target);
    clearInterval(heartbeat);
    await pending;
    const batch = page.batchId;
    provider = batch && /^[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,127}$/.test(batch)
      ? batch : PROVIDERS.has(page.mode) ? page.mode : provider;
    checkAccess(input);
    if (lostLease || !await save({ state: "complete", stage: label + "抓取完成", provider_id: provider })) {
      throw new AdminHttpError(409, "采集任务状态已变更，请重新检查任务记录");
    }
  } catch (error) {
    const safe = error instanceof AdminHttpError ? error : new AdminHttpError(503, "无法确认采集任务状态");
    await save({ state: "failed", stage: label + "抓取未完成", error: safe.message, provider_id: provider });
    throw safe;
  } finally {
    clearInterval(heartbeat);
  }
  checkAccess(input);
  return page;
}
