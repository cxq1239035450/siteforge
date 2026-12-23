/** @file 独立消费 SiteForge 后台建站与复核任务，不依赖浏览器连接。 */
import { startReviewWorker } from "../apps/platform/src/lib/task-queue";
import { closeStore } from "../apps/platform/src/lib/task-store";

try {
  const close = await startReviewWorker();
  console.log("SiteForge 建站与复核执行器已启动");
  const stop = async () => { await close(); await closeStore(); };
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
} catch {
  console.error("SiteForge 执行器启动失败，请检查任务数据库和 Redis 配置");
  process.exitCode = 1;
}
