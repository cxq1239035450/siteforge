/**
 * @file SiteForge 的 Rakazo Tasks API 客户端
 * @description 每次评审创建独立任务，控制追问、轮询和超时。业务层负责核对评审口令和评分表。
 */
import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";

const provider = "rakazo";
const followUp = "请直接根据已有材料完成评审，仅回复指定格式的 JSON 对象，并原样保留 reviewToken。";
const duration = z.coerce.number().int().positive().max(2_147_483_647);
const settingsSchema = z.object({
  url: z.string().trim().url().refine((value) => {
    const url = URL.parse(value);
    return url && ["https:", "http:"].includes(url.protocol) &&
      !url.username && !url.password && !url.search && !url.hash;
  }),
  key: z.string().trim().min(1),
  bot: z.string().trim().min(1),
  requestMs: duration.default(30_000),
  pollMs: duration.min(1_000).default(5_000),
  reviewMs: duration.default(900_000),
});
type Settings = z.infer<typeof settingsSchema>;

const taskSchema = z.object({
  id: z.string().trim().min(1).refine((id) => id !== "." && id !== ".."),
  status: z.string().trim().min(1),
  output: z.string().nullish(),
});
type Task = z.infer<typeof taskSchema>;

/** 所有可向调用方返回的错误都由客户端生成，不携带远端正文或网络错误对象。 */
export class ReviewError extends Error {}

/** 仅在服务端显式选择 Rakazo 且配置完整时创建任务。 */
function settings(): Settings | null {
  if (process.env.REVIEWER_PROVIDER !== provider) return null;
  const parsed = settingsSchema.safeParse({
    url: process.env.RAKAZO_URL,
    key: process.env.RAKAZO_API_KEY,
    bot: process.env.RAKAZO_SITEFORGE_BOT,
    requestMs: process.env.RAKAZO_REQUEST_TIMEOUT_MS || undefined,
    pollMs: process.env.RAKAZO_POLL_INTERVAL_MS || undefined,
    reviewMs: process.env.RAKAZO_REVIEW_TIMEOUT_MS || undefined,
  });
  return parsed.success ? parsed.data : null;
}

/** 返回本地配置状态，不连接外部服务，也不向浏览器暴露地址或凭证。 */
export function getRakazoStatus(): { provider: string; configured: boolean } {
  return { provider, configured: settings() !== null };
}

/** 只读取最后一个顶层对象，允许代码围栏、说明文字及字符串中的花括号。 */
function reviewJson(output: string): string {
  let start = -1;
  let depth = 0;
  let quoted = false;
  let last = "";
  for (let i = 0; i < output.length; i++) {
    const char = output[i];
    if (!depth) {
      if (char !== "{") continue;
      start = i;
    }
    if (quoted) {
      if (char === "\\") i++;
      else if (char === '"') quoted = false;
      continue;
    }
    if (char === '"') quoted = true;
    else if (char === "{") depth++;
    else if (char === "}" && --depth === 0) last = output.slice(start, i + 1);
  }
  if (!last || depth) throw new ReviewError("Rakazo 未返回完整的评审结果");
  let value: unknown;
  try {
    value = JSON.parse(last);
  } catch {
    throw new ReviewError("Rakazo 评审结果不是有效的 JSON");
  }
  if (!z.object({ reviewToken: z.string().trim().min(1) }).safeParse(value).success) {
    throw new ReviewError("Rakazo 评审结果缺少校验口令");
  }
  return last;
}

/** 支持秒数和 HTTP 日期，不以低于配置的间隔重试限流请求。 */
function nextPoll(retryAfter: string | null, interval: number): number {
  const seconds = Number(retryAfter);
  if (retryAfter?.trim() && Number.isFinite(seconds) && seconds >= 0) {
    return Math.max(interval, Math.ceil(seconds * 1000));
  }
  const date = Date.parse(retryAfter ?? "");
  return Math.max(interval, Number.isFinite(date) ? date - Date.now() : 60_000);
}

/** 单次 HTTP 请求包含读取响应体的超时，只有幂等的轮询允许退避后重试。 */
async function requestTask(
  config: Settings,
  signal: AbortSignal,
  path: string,
  body?: { input: string; bot?: string }
): Promise<Task | { retryMs: number }> {
  const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(config.requestMs)]);
  const base = config.url.replace(/\/+$/, "").replace(/\/api\/v1$/, "");
  try {
    const response = await fetch(base + "/api/v1/tasks" + path, {
      method: body ? "POST" : "GET",
      headers: {
        Accept: "application/json",
        Authorization: "Bearer " + config.key,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: requestSignal,
      redirect: "error",
      cache: "no-store",
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      if (!body && response.status === 429) {
        return { retryMs: nextPoll(response.headers.get("Retry-After"), config.pollMs) };
      }
      throw new ReviewError("Rakazo 请求失败（HTTP " + response.status + "）");
    }
    const parsed = taskSchema.safeParse(await response.json());
    if (!parsed.success) throw new ReviewError("Rakazo 返回了无效的任务信息");
    return parsed.data;
  } catch (err) {
    if (requestSignal.aborted) throw new ReviewError("Rakazo 请求超时");
    if (err instanceof ReviewError) throw err;
    throw new ReviewError(err instanceof SyntaxError ? "Rakazo 响应格式错误" : "无法连接 Rakazo");
  }
}

/** 按任务标识隔离评审，只有补发说明时允许 Rakazo 切换到新的任务。 */
export async function runRakazoReview(
  prompt: string,
  signal?: AbortSignal
): Promise<{ text: string; runId: string }> {
  const config = settings();
  if (!config) throw new ReviewError("Rakazo 评审服务未启用或配置不完整");
  if (!prompt.trim()) throw new ReviewError("评审材料不能为空");
  const timeout = AbortSignal.timeout(config.reviewMs);
  const stop = signal ? AbortSignal.any([signal, timeout]) : timeout;
  let followedUp = false;
  try {
    stop.throwIfAborted();
    let result = await requestTask(config, stop, "", { bot: config.bot, input: prompt });
    for (;;) {
      stop.throwIfAborted();
      if ("retryMs" in result) throw new ReviewError("Rakazo 创建任务失败");
      const path = "/" + encodeURIComponent(result.id);
      switch (result.status) {
        case "completed":
          return { text: reviewJson(result.output ?? ""), runId: result.id };
        case "failed":
          throw new ReviewError("Rakazo 评审任务失败");
        case "cancelled":
          throw new ReviewError("Rakazo 已取消评审任务");
        case "needs_input":
          if (followedUp) throw new ReviewError("Rakazo 仍需补充材料，无法完成本次评审");
          followedUp = true;
          result = await requestTask(config, stop, path + "/messages", { input: followUp });
          continue;
      }

      let waitMs = config.pollMs;
      for (;;) {
        await sleep(Math.min(waitMs, config.reviewMs), undefined, { signal: stop });
        const next = await requestTask(config, stop, path);
        if ("retryMs" in next) {
          waitMs = next.retryMs;
          continue;
        }
        if (next.id !== result.id) throw new ReviewError("Rakazo 返回的任务标识不匹配");
        result = next;
        break;
      }
    }
  } catch (err) {
    if (signal?.aborted) throw new ReviewError("已停止等待 Rakazo 评审");
    if (timeout.aborted) throw new ReviewError("Rakazo 评审超时");
    if (err instanceof ReviewError) throw err;
    throw new ReviewError("Rakazo 评审未完成");
  }
}
