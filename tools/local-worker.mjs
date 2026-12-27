/** @file 本机独立执行器。建站逻辑或配置变化时先排空旧任务，再启动新的执行器。 */
import { fork } from "node:child_process";
import { existsSync, unwatchFile, watch, watchFile } from "node:fs";
import { resolve } from "node:path";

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
