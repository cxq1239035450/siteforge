/** @file 独立消费 SiteForge 后台建站与复核任务，不依赖浏览器连接。 */
import { startReviewWorker } from "../apps/platform/src/lib/task-queue";
import { closeStore } from "../apps/platform/src/lib/task-store";

try {
  const close = await startReviewWorker();
  console.log("SiteForge 建站与复核执行器已启动");
  let stopping = false;
  /** 等待在途任务完成后关闭数据库和本机启动器的控制通道。 */
  const stop = async () => {
    if (stopping) return;
    stopping = true;
    try { await close(); await closeStore(); }
    catch { console.error("执行器关闭异常"); process.exitCode = 1; }
    finally { if (process.connected) process.disconnect(); }
  };
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
  if (process.send) {
    process.on("message", message => { if (message === "siteforge-drain") void stop(); });
    process.once("disconnect", stop);
    if (!process.connected) void stop();
  }
} catch {
  console.error("SiteForge 执行器启动失败，请检查任务数据库和 Redis 配置");
  process.exitCode = 1;
}
