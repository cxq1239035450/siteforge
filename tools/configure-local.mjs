/** @file 将本站的本机 CLI、数据库与队列配置同步到 Web 和 Worker 共用的私有环境文件。 */
import { existsSync, lstatSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { delimiter, dirname, isAbsolute, join, resolve } from "node:path";
import { parseEnv } from "node:util";
import { randomUUID } from "node:crypto";

const platform = resolve("apps/platform/.env.local");
const infra = resolve(".env.siteforge-local");
const start = "# SiteForge local runtime (managed)";
const end = "# End SiteForge local runtime";
const windows = process.platform === "win32";

/** 优先解析 npm 安装的原生 Codex，不把 shell 垫片或命令行片段传给 spawn。 */
function executable(name, override) {
  const dirs = [...new Set([dirname(process.execPath), ...(process.env.PATH ?? "").split(delimiter)])]
    .filter(dir => isAbsolute(dir));
  const native = windows ? name + ".exe" : name;
  const target = process.arch === "arm64" ? "aarch64-pc-windows-msvc" : "x86_64-pc-windows-msvc";
  const npm = name === "codex" && windows ? dirs.flatMap(dir => {
    const base = join(dir, "node_modules", "@openai", "codex");
    return [join(base, "node_modules", "@openai", "codex-win32-" + process.arch), base]
      .flatMap(pkg => ["bin", "codex"].map(bin => join(pkg, "vendor", target, bin, native)));
  }) : [];
  const candidates = override && ![name, native].includes(override) ? [override] : [...npm, ...dirs.map(dir => join(dir, native))];
  return candidates.find(file => isAbsolute(file) && (!windows || /\.exe$/i.test(file))
    && !/[\r\n"$]/.test(file) && statSync(file, { throwIfNoEntry: false })?.isFile())?.replaceAll("\\", "/");
}

/** 只接受 infra:up 在回环地址生成的本站连接，避免混用已有外部环境。 */
function localUrl(config, key, protocol, port) {
  const url = URL.parse(config[key] ?? "");
  if (!url || url.protocol !== protocol || url.hostname !== "127.0.0.1" || !url.password || url.port !== port
      || !/^[a-zA-Z0-9]+$/.test(url.password) || url.search || url.hash) {
    throw new Error("请检查 " + key + " 与 pnpm infra:up 的本机端口配置");
  }
  return url.href;
}

/** 原子更新托管段，其他账号、密钥及自定义变量保留原文。 */
function configure() {
  if (!existsSync(infra)) throw new Error("请先运行 pnpm infra:up");
  if (existsSync(platform) && !lstatSync(platform).isFile()) throw new Error("拒绝写入非普通环境文件");
  const old = existsSync(platform) ? readFileSync(platform, "utf8") : "";
  const config = parseEnv(old);
  const db = parseEnv(readFileSync(infra, "utf8"));
  const provider = process.argv[2] || config.AGENT_PROVIDER || "agy-cli";
  if (!["codex-cli", "agy-cli"].includes(provider) || process.argv.length > 3) {
    throw new Error("用法：pnpm local:configure agy-cli 或 pnpm local:configure codex-cli");
  }
  const codex = executable("codex", process.env.CODEX_CLI_PATH || config.CODEX_CLI_PATH);
  const agy = executable("agy", process.env.AGY_CLI_BIN || config.AGY_CLI_BIN);
  if (provider === "codex-cli" ? !codex : !agy) throw new Error("没有找到 " + provider + " 的原生可执行文件");
  const begin = old.indexOf(start);
  const finish = old.indexOf(end);
  if ((begin === -1) !== (finish === -1) || finish < begin || begin !== old.lastIndexOf(start) || finish !== old.lastIndexOf(end)) {
    throw new Error("本机托管配置边界不完整，未修改环境文件");
  }
  let keep = begin === -1 ? old : old.slice(0, begin) + old.slice(finish + end.length).replace(/^\r?\n/, "");
  const existing = parseEnv(keep);
  const managed = {
    AGENT_PROVIDER: provider,
    ...(codex ? { CODEX_CLI_PATH: codex } : {}),
    ...(agy ? { AGY_CLI_BIN: agy } : {}),
    SITEFORGE_DATABASE_URL: localUrl(db, "SITEFORGE_DATABASE_URL", "postgresql:", db.SF_PG_PORT || "55436"),
    SITEFORGE_REDIS_URL: localUrl(db, "SITEFORGE_REDIS_URL", "redis:", db.SF_REDIS_PORT || "56386"),
  };
  for (const [key, value] of Object.entries(managed)) {
    if (key === "AGENT_PROVIDER") {
      keep = keep.replace(/^[ \t]*(?:export[ \t]+)?AGENT_PROVIDER[ \t]*=.*(?:\r?\n|$)/gm, "");
    } else if (existing[key] !== undefined) {
      if (existing[key].replaceAll("\\", "/") !== value) throw new Error("已存在其他 " + key + "，保留原配置，未切换");
      delete managed[key];
    }
  }
  const defaults = {
    CODEX_CLI_REASONING: "low", CODEX_CLI_TIMEOUT_MS: "300000", CODEX_FORGE_REASONING: "medium",
    CODEX_FORGE_TIMEOUT_MS: "900000", CODEX_FORGE_MODE: "structured",
    AGY_CLI_MODEL: "gemini-4-hydrogen-medium", AGY_CLI_EFFORT: "medium",
    AGY_CLI_TIMEOUT_MS: "300000", AGY_CLI_NO_SERVER: "1", AGY_FORGE_EFFORT: "medium", AGY_FORGE_TIMEOUT_MS: "900000",
    AGY_FORGE_MODE: "structured",
    SITEFORGE_QUEUE_NAME: "siteforge-local-v1", SITEFORGE_WORKER_CONCURRENCY: "2", SITEFORGE_VERIFY_PORT: "3111",
    ...(windows ? { BROWSER_CHANNEL: "msedge" } : {}),
  };
  for (const [key, value] of Object.entries(defaults)) {
    if (existing[key] === undefined) managed[key] = config[key] ?? value;
  }
  // 保留用户在托管段中另加的模型名、并发参数等，遇到不能安全重写的值则保留原文件。
  for (const [key, value] of Object.entries(config)) {
    if (!Object.hasOwn(existing, key) && !Object.hasOwn(managed, key)) managed[key] = value;
  }
  const newline = old.includes("\r\n") ? "\r\n" : "\n";
  const lines = Object.entries(managed).map(([name, value]) => {
    if (/[\r\n"$]/.test(value)) throw new Error("无效本机配置项 " + name);
    return name + '="' + value + '"';
  });
  const content = (keep && !keep.endsWith("\n") ? keep + newline : keep) + [start, ...lines, end, ""].join(newline);
  if (content !== old) {
    const temp = platform + "." + randomUUID();
    try {
      writeFileSync(temp, content, { flag: "wx", mode: 0o600 });
      renameSync(temp, platform);
    } finally {
      if (existsSync(temp)) unlinkSync(temp);
    }
  }
  console.log("选用 " + provider + " · Codex CLI " + (codex ? "已定位" : "未找到") + " · AGY CLI " + (agy ? "已定位" : "未找到"));
  console.log("已同步本站 PostgreSQL 和 Redis 地址。独立执行器使用 pnpm worker:local，可在空闲时重载配置。");
}

try { configure(); }
catch (error) {
  console.error(error.code ? "本机环境读写失败，请检查文件权限和工具安装" : error.message);
  process.exitCode = 1;
}
