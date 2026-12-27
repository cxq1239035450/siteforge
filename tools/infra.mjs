/** @file 启动隔离的本地任务库与 Redis。首次启动为本站生成独立随机凭据。 */
import { randomBytes } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createServer } from "node:net";

/** 首次运行时排除已占用端口和 Windows 保留端口，后续复用保存的配置。 */
async function localPort(name, candidates) {
  const requested = process.env[name]?.trim();
  for (const port of requested ? [Number(requested)] : candidates) {
    if (!Number.isSafeInteger(port) || port < 1024 || port > 65535) break;
    const available = await new Promise(resolve => {
      const server = createServer();
      server.once("error", () => resolve(false));
      server.listen(port, "127.0.0.1", () => server.close(() => resolve(true)));
    });
    if (available) return port;
  }
  throw new Error(name + " 未找到可用的本机端口");
}

const file = ".env.siteforge-local";
const action = process.argv[2];
if (!["up", "stop"].includes(action)) throw new Error("仅支持 up 或 stop");
if (!existsSync(file)) {
  if (action === "stop") throw new Error("未配置本地环境");
  const pg = randomBytes(24).toString("hex");
  const redis = randomBytes(24).toString("hex");
  const pgPort = await localPort("SF_PG_PORT", [55436, 45436, 35436, 25436]);
  const redisPort = await localPort("SF_REDIS_PORT", [56386, 46386, 36386, 26386]);
  if (pgPort === redisPort) throw new Error("PostgreSQL 和 Redis 不能共用同一端口");
  writeFileSync(file, [
    "SF_PG_PORT=" + pgPort, "SF_REDIS_PORT=" + redisPort,
    "SF_PG_SECRET=" + pg, "SF_REDIS_SECRET=" + redis,
    "SITEFORGE_DATABASE_URL=postgresql://siteforge:" + pg + "@127.0.0.1:" + pgPort + "/siteforge",
    "SITEFORGE_REDIS_URL=redis://:" + redis + "@127.0.0.1:" + redisPort + "/0", "",
  ].join("\n"), { flag: "wx", mode: 0o600 });
}
const args = ["compose", "--env-file", file, "-f", "compose.siteforge.yml", action];
if (action === "up") args.push("-d","--wait");
const result = spawnSync("docker", args, { stdio: "inherit", windowsHide: true });
if (result.error) console.error("请检查 Docker 是否可用");
process.exitCode = result.status ?? 1;
