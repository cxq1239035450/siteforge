/** @file 本机独立执行器。建站逻辑或配置变化时先排空旧任务，再启动新的执行器，并预留可选非阻塞异步抠图任务槽位。 */
import { fork } from "node:child_process";
import { existsSync, unwatchFile, watch, watchFile } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const CUTOUT_TOP_PRODUCTS_TASK = "cutout_top_products";
export const DEFAULT_MAX_CUTOUT_PRODUCTS = 6;
const SAFE_TENANT_SLUG_RE = /^[a-z0-9-]+$/;

/** 读取可选外部/旁路抠图服务配置，严禁在 Web 主线程或未配置环境下运行重型本地 ONNX 模型。 */
export function resolveCutoutProviderConfig(env = process.env) {
  const endpointRaw = (env.SITEFORGE_CUTOUT_PROVIDER_URL || env.SITEFORGE_CUTOUT_ENDPOINT || "").trim();
  const timeoutParsed = Number.parseInt(env.SITEFORGE_CUTOUT_TIMEOUT_MS || "", 10);
  const timeoutMs = Number.isFinite(timeoutParsed)
    ? Math.min(60_000, Math.max(1_000, timeoutParsed))
    : 15_000;
  let validEndpoint = null;
  if (endpointRaw) {
    try {
      const parsed = new URL(endpointRaw);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        validEndpoint = parsed.toString();
      }
    } catch {
      validEndpoint = null;
    }
  }
  return {
    configured: Boolean(validEndpoint),
    endpoint: validEndpoint,
    timeoutMs,
    providerKind: validEndpoint ? "http-sidecar" : "none",
    hasApiKey: Boolean((env.SITEFORGE_CUTOUT_API_KEY || "").trim()),
  };
}

/**
 * 可选非阻塞异步抠图任务槽位（`cutout_top_products`）：
 * - 仅针对首屏/主推 Top N（默认 6）产品杂底图在独立 Worker 异步触发，绝不阻塞 Web 请求；
 * - 未配置外部/旁路抠图服务时优雅回报 `status: "unavailable"` 并 100% 回退原图；
 * - 单图超时或失败自动跳过并保留原图，不中断整批任务。
 */
export async function handleCutoutTopProductsTask(payload = {}, options = {}) {
  const tenantId = typeof payload?.tenantId === "string" ? payload.tenantId.trim() : "";
  const rawProducts = Array.isArray(payload?.products) ? payload.products : [];
  const requestedLimit = Number.isFinite(payload?.maxProducts)
    ? Math.floor(payload.maxProducts)
    : DEFAULT_MAX_CUTOUT_PRODUCTS;
  const maxProducts = Math.min(12, Math.max(1, requestedLimit));
  const selected = rawProducts
    .filter((item) => item && typeof item === "object" && typeof item.sourcePath === "string" && item.sourcePath.trim())
    .slice(0, maxProducts);

  if (!SAFE_TENANT_SLUG_RE.test(tenantId)) {
    return {
      task: CUTOUT_TOP_PRODUCTS_TASK,
      tenantId,
      status: "unavailable",
      available: false,
      provider: "none",
      reason: "invalid-tenant-id",
      fallbackToOriginal: true,
      processed: [],
      skipped: selected.map((item) => ({
        sku: typeof item.sku === "string" ? item.sku : "unknown",
        sourcePath: item.sourcePath,
        reason: "invalid-tenant-id",
      })),
    };
  }

  const env = options.env ?? process.env;
  const config = resolveCutoutProviderConfig(env);
  const customProvider = typeof options.provider === "function" ? options.provider : null;

  if (!customProvider && !config.configured) {
    return {
      task: CUTOUT_TOP_PRODUCTS_TASK,
      tenantId,
      status: "unavailable",
      available: false,
      provider: "none",
      reason: "cutout-provider-not-configured",
      fallbackToOriginal: true,
      processed: [],
      skipped: selected.map((item) => ({
        sku: typeof item.sku === "string" ? item.sku : typeof item.assetId === "string" ? item.assetId : "unknown",
        sourcePath: item.sourcePath,
        reason: "cutout-provider-not-configured",
      })),
    };
  }

  const processed = [];
  const skipped = [];
  const timeoutMs = Number.isFinite(options.timeoutMs)
    ? Math.min(60_000, Math.max(100, Math.floor(options.timeoutMs)))
    : config.timeoutMs;
  const fetchImpl = typeof options.fetch === "function" ? options.fetch : globalThis.fetch;

  for (const item of selected) {
    const sku = typeof item.sku === "string" && item.sku.trim()
      ? item.sku.trim()
      : typeof item.assetId === "string" && item.assetId.trim()
        ? item.assetId.trim()
        : "unknown";
    try {
      if (customProvider) {
        const result = await customProvider({
          tenantId,
          sku,
          assetId: typeof item.assetId === "string" ? item.assetId : sku,
          sourcePath: item.sourcePath,
        });
        if (result && result.ok && typeof result.outputPath === "string" && result.outputPath.trim()) {
          processed.push({
            sku,
            sourcePath: item.sourcePath,
            outputPath: result.outputPath,
          });
        } else {
          skipped.push({
            sku,
            sourcePath: item.sourcePath,
            reason: result?.reason || "cutout-provider-rejected",
          });
        }
        continue;
      }

      const headers = { "content-type": "application/json" };
      const apiKey = (env.SITEFORGE_CUTOUT_API_KEY || "").trim();
      if (apiKey) {
        headers.authorization = `Bearer ${apiKey}`;
      }
      const response = await fetchImpl(config.endpoint, {
        method: "POST",
        headers,
        body: JSON.stringify({
          task: CUTOUT_TOP_PRODUCTS_TASK,
          tenantId,
          sku,
          assetId: typeof item.assetId === "string" ? item.assetId : sku,
          sourcePath: item.sourcePath,
          foregroundLocked: true,
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) {
        skipped.push({
          sku,
          sourcePath: item.sourcePath,
          reason: `cutout-http-${response.status}`,
        });
        continue;
      }
      const body = await response.json();
      if (body && typeof body.outputPath === "string" && body.outputPath.trim()) {
        processed.push({
          sku,
          sourcePath: item.sourcePath,
          outputPath: body.outputPath.trim(),
        });
      } else {
        skipped.push({
          sku,
          sourcePath: item.sourcePath,
          reason: "cutout-empty-output",
        });
      }
    } catch (error) {
      const msg = error instanceof Error ? error.name : "cutout-error";
      skipped.push({
        sku,
        sourcePath: item.sourcePath,
        reason: msg === "TimeoutError" || msg === "AbortError" ? "cutout-timeout" : "cutout-provider-error",
      });
    }
  }

  return {
    task: CUTOUT_TOP_PRODUCTS_TASK,
    tenantId,
    status: processed.length === selected.length ? "completed" : processed.length > 0 ? "partial" : "fallback",
    available: true,
    provider: customProvider ? "custom-plugin" : config.providerKind,
    fallbackToOriginal: skipped.length > 0,
    processed,
    skipped,
  };
}

/** 已注册的可选后台异步任务槽位表（与主建站/复核队列解耦，按需启用）。 */
export const OPTIONAL_WORKER_TASK_HANDLERS = Object.freeze({
  [CUTOUT_TOP_PRODUCTS_TASK]: handleCutoutTopProductsTask,
});

/** 统一分发可选 Worker 异步任务，未知任务或未配置能力均安全回报 unavailable。 */
export async function dispatchOptionalWorkerTask(taskName, payload, options = {}) {
  const handler = OPTIONAL_WORKER_TASK_HANDLERS[taskName];
  if (typeof handler !== "function") {
    return {
      task: String(taskName ?? ""),
      status: "unavailable",
      available: false,
      provider: "none",
      reason: "unknown-optional-task",
      fallbackToOriginal: true,
      processed: [],
      skipped: [],
    };
  }
  return handler(payload, options);
}

/** 启动本机 Worker 守护进程与源码变更热重载监听。 */
function startLocalWorkerCli() {
  const files = ["apps/platform/.env.local", ".env.siteforge-local"].map(file => resolve(file));
  if (!files.every(file => existsSync(file))) throw new Error("请先执行 pnpm infra:up 和 pnpm local:configure");
  let stopped = false;
  let reload = false;
  let worker;
  let debounce;
  const watchers = [];

  /** 合并一次保存或拉取涉及的多次变更，仅重载本启动器持有的子进程。 */
  function requestReload() {
    if (stopped || reload) return;
    clearTimeout(debounce);
    debounce = setTimeout(() => {
      if (stopped || reload || !files.every(file => existsSync(file))) return;
      reload = true;
      console.log("建站逻辑或配置已变化，等待在途任务结束后重载");
      drain();
    }, 1500);
  }

  /** 仅给本进程创建的子进程发出排空请求，防止误停其他服务。 */
  function drain() {
    if (worker?.connected) worker.send("siteforge-drain", () => undefined);
  }

  /** 退出时移除文件监听，允许队列中在途任务正常落库。 */
  function shutdown() {
    stopped = true;
    clearTimeout(debounce);
    for (const watcher of watchers) watcher.close();
    for (const file of [...files, resolve("tools/review-worker.ts")]) unwatchFile(file);
    drain();
  }

  /** 每轮从私有环境文件取值，不在命令行或日志中传递实际配置。 */
  function launch() {
    reload = false;
    worker = fork(resolve("tools/review-worker.ts"), [], {
      execArgv: [...files.map(file => "--env-file=" + file), "--import", "tsx"],
      windowsHide: true, stdio: ["ignore", "inherit", "inherit", "ipc"],
    });
    worker.on("message", message => {
      if (!message || typeof message !== "object" || message.type !== "siteforge-optional-task") return;
      const requestId = message.requestId;
      void dispatchOptionalWorkerTask(message.task, message.payload).then(result => {
        if (worker?.connected) {
          worker.send({ type: "siteforge-optional-task-result", requestId, result }, () => undefined);
        }
      });
    });
    worker.once("error", () => {
      console.error("本机 Worker 子进程无法启动");
      process.exitCode = 1;
      shutdown();
    });
    worker.once("exit", code => {
      if (reload && !stopped && code === 0) launch();
      else {
        process.exitCode = code ?? 1;
        shutdown();
      }
    });
  }

  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);
  for (const file of [...files, resolve("tools/review-worker.ts")]) {
    watchFile(file, { interval: 1000 }, current => { if (current.isFile()) requestReload(); });
  }
  // 只监听平台业务源码，排除站点产物、数据目录和任务日志，防止建站本身造成重载循环。
  for (const path of ["apps/platform/src/lib", "packages/adapters/src", "packages/generator/src",
    "packages/contracts/src", "packages/ingestor/src", "packages/blocks/src", "packages/seo-geo/src", "packages/maintainer/src"]) {
    if (!existsSync(path)) continue;
    try {
      const watcher = watch(resolve(path), { recursive: true }, (_, filename) => {
        if (filename && /\.(?:tsx?|mjs|cjs|js)$/.test(filename)) requestReload();
      });
      watcher.on("error", () => { watcher.close(); console.warn("源码变更监听已停止，请在更新后重启本机 Worker"); });
      watchers.push(watcher);
    } catch { console.warn("当前系统不支持源码监听，更新后请重启本机 Worker"); }
  }
  launch();
}

const isEntrypoint = Boolean(process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url)));
if (isEntrypoint) {
  startLocalWorkerCli();
}
