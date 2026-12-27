/** @file 本机独立执行器。配置变化后先等旧任务结束，再按最新配置启动子进程。 */
import { fork } from "node:child_process";
import { existsSync, unwatchFile, watchFile } from "node:fs";
import { resolve } from "node:path";

const files = ["apps/platform/.env.local", ".env.siteforge-local"].map(file => resolve(file));
if (!files.every(file => existsSync(file))) throw new Error("请先执行 pnpm infra:up 和 pnpm local:configure");
let stopped = false;
let reload = false;
let worker;

/** 仅给本进程创建的子进程发出排空请求，防止误停其他服务。 */
function drain() {
  if (worker?.connected) worker.send("siteforge-drain", () => undefined);
}

/** 退出时移除文件监听，允许队列中在途任务正常落库。 */
function shutdown() {
  stopped = true;
  for (const file of files) unwatchFile(file);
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
for (const file of files) {
  watchFile(file, { interval: 1000 }, current => {
    if (stopped || reload || !current.isFile() || !files.every(path => existsSync(path))) return;
    reload = true;
    console.log("配置已变化，等待在途任务结束后重载");
    drain();
  });
}
launch();
