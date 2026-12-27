/** @file 本机双 CLI 与建站依赖自检，不调用模型、不投递任务，也不输出登录信息或连接串。 */
import { createRequire } from "node:module";
import { chromium } from "playwright-core";
import { workerPresence } from "../apps/platform/src/lib/task-queue";
import { probeAgyCli } from "../packages/adapters/src/agy-cli";
import { probeCodexCli } from "../packages/adapters/src/codex-cli";

const requirePlatform = createRequire(new URL("../apps/platform/package.json", import.meta.url));
const { Client } = requirePlatform("pg") as typeof import("../apps/platform/node_modules/@types/pg");
const selected = process.env.AGENT_PROVIDER?.trim();

/** 自检进程依次按两个引擎的原生参数检查登录，保留现有 Web 与 Worker 的选择。 */
async function logins() {
  const previous = process.env.AGENT_PROVIDER;
  try {
    process.env.AGENT_PROVIDER = "codex-cli";
    const codex = await probeCodexCli().catch(() => undefined);
    process.env.AGENT_PROVIDER = "agy-cli";
    const agy = await probeAgyCli().catch(() => undefined);
    return { codex, agy };
  } finally {
    if (previous === undefined) delete process.env.AGENT_PROVIDER;
    else process.env.AGENT_PROVIDER = previous;
  }
}

/** 只读查询验证现有任务表，不触发迁移，也不使用系统默认数据库。 */
async function taskDatabase() {
  const connectionString = process.env.SITEFORGE_DATABASE_URL?.trim();
  if (!connectionString || !/^postgres(?:ql)?:\/\//i.test(connectionString)) return false;
  const client = new Client({ connectionString, connectionTimeoutMillis: 5000, statement_timeout: 5000 });
  try {
    await client.connect();
    await client.query("SELECT 1 FROM sf_tasks LIMIT 0");
    return true;
  } finally {
    await client.end().catch(() => undefined);
  }
}

/** 复用源码验收的浏览器渠道，无头启动后立即关闭，不访问页面。 */
async function browserReady() {
  const browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || "msedge", headless: true, timeout: 10_000,
    args: ["--disable-background-networking", "--disable-quic", "--host-resolver-rules=MAP * ~NOTFOUND"],
  });
  await browser.close();
  return true;
}

/** 仅把选中引擎和建站所需服务的失败纳入退出码，允许只安装一种 CLI。 */
async function check() {
  const [{ codex, agy }, database, { workers }, browser] = await Promise.all([
    logins(), taskDatabase().catch(() => false), workerPresence().catch(() => ({ workers: null })), browserReady().catch(() => false),
  ]);
  const ready = selected === "codex-cli" ? codex?.status === "ok" : selected === "agy-cli" && agy?.status === "ok";
  console.log("Codex CLI" + (selected === "codex-cli" ? "（当前）" : ""), codex?.detail ?? "登录检查失败");
  console.log("AGY CLI" + (selected === "agy-cli" ? "（当前）" : ""), agy?.detail ?? "登录检查失败");
  console.log("PostgreSQL", database ? "任务表可读" : "任务表不可用，请检查 pnpm infra:up 和 Worker 启动情况");
  console.log("Redis / BullMQ", workers === null ? "连接不可用" : "已连接，在线 Worker " + workers);
  console.log("Playwright", browser ? "浏览器已就绪" : "浏览器不可用，请检查 BROWSER_CHANNEL");
  if (!ready) console.error("请检查所选 CLI 的配置和登录状态，可用 pnpm local:configure 切换");
  if (workers === 0) console.error("队列中未发现执行器心跳，请运行 pnpm worker:local");
  if (!ready || !database || !workers || !browser) process.exitCode = 1;
}

check().catch(() => {
  console.error("本机自检中断，请检查环境配置与依赖");
  process.exitCode = 1;
});
