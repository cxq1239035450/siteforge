/** @file 启动隔离的本地任务库与 Redis。首次启动为本站生成独立随机凭据。 */
import { randomBytes } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const file = ".env.siteforge-local";
const action = process.argv[2];
if (!["up", "stop"].includes(action)) throw new Error("仅支持 up 或 stop");
if (!existsSync(file)) {
  if (action === "stop") throw new Error("未配置本地环境");
  const pg = randomBytes(24).toString("hex");
  const redis = randomBytes(24).toString("hex");
  writeFileSync(file, [
    "SF_PG_SECRET=" + pg, "SF_REDIS_SECRET=" + redis,
    "SITEFORGE_DATABASE_URL=postgresql://siteforge:" + pg + "@127.0.0.1:55436/siteforge",
    "SITEFORGE_REDIS_URL=redis://:" + redis + "@127.0.0.1:56386/0", "",
  ].join("\n"), { flag: "wx", mode: 0o600 });
}
const args = ["compose", "--env-file", file, "-f", "compose.siteforge.yml", action];
if (action === "up") args.push("-d","--wait");
const result = spawnSync("docker", args, { stdio: "inherit", windowsHide: true });
if (result.error) console.error("请检查 Docker 是否可用");
process.exitCode = result.status ?? 1;
