/** @file 仅验证接入配置的完整性，不发送请求或输出凭据。 */
import { getCrawlerStatus } from "../packages/adapters/src/index";
import { getMastraStatus } from "../packages/adapters/src/mastra";
import { getRakazoStatus } from "../packages/adapters/src/rakazo";

const rows = [getCrawlerStatus(), getMastraStatus(), getRakazoStatus()];
console.log("本地配置检查，不代表远端可用性");
for (const row of rows) console.log(row.provider, row.configured ? "配置已就绪" : "未启用或配置缺失");
console.log("Rakazo 专用 Bot", process.env.RAKAZO_SITEFORGE_BOT === "SiteForge 站点复核" ? "SiteForge 站点复核" : "自定义");
console.log("任务中心", process.env.SITEFORGE_DATABASE_URL && process.env.SITEFORGE_REDIS_URL ? "配置已就绪" : "缺少本地配置，请 pnpm infra:up");
if (rows.some(row => !row.configured) || !process.env.SITEFORGE_DATABASE_URL || !process.env.SITEFORGE_REDIS_URL) process.exitCode = 1;
