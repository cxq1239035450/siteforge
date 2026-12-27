/**
 * @file KnowFrame 配置桥
 * @description 仅在用户选择联动启动时加载服务端配置白名单，禁止把整个工作空间环境复制给 Next。
 */
import { parseEnv } from "node:util";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const platform = join(root,"apps/platform");
const load = createRequire(join(platform,"package.json"));
const [action, ...args] = process.argv.slice(2);
const allowed = [
  "CRAWLER_PROVIDER","CRAWLER_HUB_URL","CRAWLER_HUB_API_KEY","CRAWLER_HUB_TIMEOUT_MS",
  "FIRECRAWL_API_URL","FIRECRAWL_API_KEY","FIRECRAWL_TIMEOUT_MS",
  "AGENT_PROVIDER","MASTRA_API_URL","MASTRA_API_KEY","MASTRA_ENGINE","MASTRA_ASSISTANT_ENGINE",
  "MASTRA_AGY_WORKFLOW_ID","MASTRA_CODEX_WORKFLOW_ID","MASTRA_REQUEST_TIMEOUT_MS","MASTRA_POLL_INTERVAL_MS",
  "MASTRA_TASK_TIMEOUT_MS","CODEX_CLI_PATH","CODEX_CLI_MODEL","CODEX_CLI_REASONING","CODEX_CLI_TIMEOUT_MS",
  "AGY_CLI_BIN","AGY_CLI_MODEL","AGY_CLI_EFFORT","AGY_CLI_NO_SERVER","AGY_CLI_TIMEOUT_MS","AGY_CLI_CONCURRENCY",
  "AGY_FORGE_MODEL","AGY_FORGE_EFFORT","AGY_FORGE_TIMEOUT_MS","AGY_FORGE_MODE","MASTRA_VISION","MASTRA_VISION_MODEL","MASTRA_MODEL",
  "CODEX_CLI_CONCURRENCY","CODEX_FORGE_MODEL","CODEX_FORGE_REASONING","CODEX_FORGE_TIMEOUT_MS","CODEX_FORGE_MODE",
  "REVIEWER_PROVIDER","RAKAZO_URL","RAKAZO_API_KEY",
  "RAKAZO_REQUEST_TIMEOUT_MS","RAKAZO_POLL_INTERVAL_MS","RAKAZO_REVIEW_TIMEOUT_MS","RAKAZO_SITEFORGE_BOT",
];
const source = resolve(root, "../KnowFrame/apps/server/.env");
const stage = process.env.NODE_ENV || (action === "start" ? "production" : "development");
const localOnly = action === "stack" || (action === "build" && ["agy-cli", "codex-cli"].includes(process.env.AGENT_PROVIDER) && !process.env.SITEFORGE_KNOWFRAME_ENV);
const paths = localOnly ? [] : process.env.SITEFORGE_KNOWFRAME_ENV ? [process.env.SITEFORGE_KNOWFRAME_ENV]
  : [source, ...(/^[a-z0-9_-]+$/i.test(stage) ? [source + "." + stage] : [])];
const layers = [];
for (const file of paths) {
  try {
    layers.push(parseEnv(readFileSync(file, "utf8")));
  } catch (error) {
    if (error.code !== "ENOENT") throw new Error("无法读取 KnowFrame 服务端配置");
  }
}
if (!layers.length && !localOnly && (action !== "build" || process.env.SITEFORGE_KNOWFRAME_ENV))
  throw new Error("找不到 KnowFrame 服务端配置，请设置 SITEFORGE_KNOWFRAME_ENV。");
const pairs = [
  ["CRAWLER_HUB_URL", "CRAWLER_HUB_API_KEY"], ["FIRECRAWL_API_URL", "FIRECRAWL_API_KEY"],
  ["MASTRA_API_URL", "MASTRA_API_KEY"], ["RAKAZO_URL", "RAKAZO_API_KEY"],
];
const config = {};
// 地址变更时不把上一环境的密钥带给新服务。
for (const layer of [...layers, process.env]) {
  for (const [url, key] of pairs) {
    if (layer[url] !== undefined && layer[url] !== config[url] && layer[key] === undefined) delete config[key];
  }
  for (const key of allowed) {
    if (layer[key] !== undefined) config[key] = layer[key];
  }
}
const env = { ...process.env };
for (const key of allowed) {
  if (config[key] !== undefined) env[key] = config[key];
}
env.RAKAZO_SITEFORGE_BOT ??= "SiteForge 站点复核";
const localPath = join(root, ".env.siteforge-local");
const local = existsSync(localPath) ? parseEnv(readFileSync(localPath, "utf8")) : {};
for (const name of ["SITEFORGE_DATABASE_URL", "SITEFORGE_REDIS_URL"]) {
  if (local[name]) env[name] ??= local[name];
}
const scripts = {
  build: "tools/site-build.ts", forge: "apps/cli/src/index.ts", check: "tools/check-knowframe.ts",
  smoke: "tools/smoke-knowframe.ts", worker: "tools/review-worker.ts",
};
const web = action === "dev" || action === "start" || action === "stack";
if (!web && !Object.hasOwn(scripts, action)) throw new Error("不支持的启动模式");
const needsQueue = web || (action === "build" && !args.some(arg => ["--check-readiness", "--verify", "--inspect", "--rescore"].includes(arg))) || action === "smoke" || action === "worker";
if (needsQueue && !(env.SITEFORGE_DATABASE_URL && env.SITEFORGE_REDIS_URL)) {
  throw new Error("请先 pnpm infra:up 或配置 SITEFORGE_DATABASE_URL 和 SITEFORGE_REDIS_URL");
}
const children = new Set();
let closing = false;
/** 父进程退出时一并关闭 Web 和后台执行器。 */
function stop(code) {
  if (closing) return;
  closing = true;
  process.exitCode = code;
  for (const child of children) child.kill("SIGTERM");
}
/** 使用当前运行时启动，凭据不经过命令行。 */
function launch(command, cwd) {
  const child = spawn(process.execPath, command, { cwd, env, stdio: "inherit", windowsHide: true });
  children.add(child);
  child.once("error", () => stop(1));
  child.once("exit", code => { children.delete(child); stop(code ?? 1); });
}
process.on("SIGINT", () => stop(130));
process.on("SIGTERM", () => stop(143));
if (web) {
  env.PORT ??= "3111";
  if (env.SITEFORGE_EXTERNAL_WORKER !== "1") launch(["--import","tsx",scripts.worker],root);
  launch([load.resolve("next/dist/bin/next"), action === "stack" ? "dev" : action,
    ...(action !== "start" ? ["--webpack"] : []), ...(action === "stack" && !args.includes("--hostname") && !args.includes("-H") ? ["--hostname", "127.0.0.1"] : []), ...args], platform);
} else {
  launch(["--import","tsx",scripts[action], ...args], root);
}
