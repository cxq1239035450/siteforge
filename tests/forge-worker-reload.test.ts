/** 以独立的本机启动器和临时 IPC 子进程模拟建站热更新，不连接实际队列。 */
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { expect, it } from "vitest";

it("本机 Worker 等在途任务排空才重载，合并源码改动并忽略站点产物", async () => {
  const root = mkdtempSync(join(process.cwd(), ".sf-worker-test-"));
  for (const name of ["apps/platform/src/lib", "packages/generator/src", "workspaces/demo/site/src", "tools"])
    mkdirSync(join(root, name), { recursive: true });
  writeFileSync(join(root, "apps/platform/.env.local"), "SF_TEST_VALUE=v1\n");
  writeFileSync(join(root, ".env.siteforge-local"), "");
  writeFileSync(join(root, "tools/review-worker.ts"), [
    'import {appendFileSync,existsSync} from "node:fs";',
    'const log = value => appendFileSync("history.txt", value + "\\n");',
    'process.once("disconnect", () => process.exit(0));',
    'process.on("message", message => {',
    '  if (message !== "siteforge-drain") return;',
    '  log("drain");',
    '  const timer = setInterval(() => {',
    '    if (!existsSync("finished")) return;',
    '    clearInterval(timer); log("finished"); process.exit(0);',
    '  }, 25);',
    '});',
    'log("ready " + process.env.SF_TEST_VALUE);',
  ].join("\n"));
  const worker = spawn(process.execPath, [resolve("tools/local-worker.mjs")], {
    cwd: root, windowsHide: true, stdio: "ignore",
  });
  const closed = once(worker, "exit");
  const file = join(root, "history.txt");
  /** 等待独立进程落盘，若启动器提前停止则立即报告。 */
  async function events(n: number) {
    const end = Date.now() + 12000;
    while (Date.now() < end && worker.exitCode === null) {
      const history = existsSync(file) ? readFileSync(file, "utf8").trim().split("\n") : [];
      if (history.length >= n) return history;
      await delay(50);
    }
    throw new Error("等待本机执行器事件超时");
  }
  try {
    expect(await events(1)).toEqual(["ready v1"]);
    writeFileSync(join(root, "workspaces/demo/site/src/page.tsx"), "export {}");
    await delay(1800);
    expect(await events(1)).toEqual(["ready v1"]);
    writeFileSync(join(root, "packages/generator/src/forge-critic.ts"), "export {}");
    writeFileSync(join(root, "apps/platform/src/lib/forge-build.ts"), "export {}");
    expect(await events(2)).toEqual(["ready v1", "drain"]);
    writeFileSync(join(root, "apps/platform/.env.local"), "SF_TEST_VALUE=v2\n");
    await delay(1150);
    expect(await events(2)).toHaveLength(2);
    writeFileSync(join(root, "finished"), "");
    expect(await events(4)).toEqual(["ready v1", "drain", "finished", "ready v2"]);
  } finally {
    if (worker.exitCode === null) worker.kill("SIGTERM");
    await closed;
    rmSync(root, { recursive: true, force: true, maxRetries: 6, retryDelay: 175 });
  }
}, 40000);
