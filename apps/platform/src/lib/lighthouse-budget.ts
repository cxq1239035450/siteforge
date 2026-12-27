/** @file 只接受部署者指定的 Lighthouse CLI。保存实验室指标，不把它们当作真实访客数据。 */
import { execFile } from "node:child_process";
import { isAbsolute } from "node:path";
import { statSync } from "node:fs";
import { promisify } from "node:util";
import { z } from "zod";
import type { BudgetReport, OpsSchedule } from "@siteforge/contracts";
import { AdminHttpError } from "./admin-auth";
import type { LiveTarget } from "./live-check";

const cli = promisify(execFile);
const metric = z.number().finite().nonnegative();
const Lighthouse = z.object({
  finalDisplayedUrl: z.string().url().optional(),
  finalUrl: z.string().url().optional(),
  audits: z.object({
    "largest-contentful-paint": z.object({ numericValue: metric }),
    "cumulative-layout-shift": z.object({ numericValue: metric }),
  }),
  categories: z.object({ accessibility: z.object({ score: metric.max(1) }) }),
});

/** 禁止请求参数指定可执行程序或 shell 命令。 */
export function lighthouseConfigured() {
  const file = process.env.SITEFORGE_LIGHTHOUSE_CLI;
  return Boolean(file && isAbsolute(file) && /\.[cm]?js$/i.test(file) && statSync(file, { throwIfNoEntry: false })?.isFile());
}

/** 从 LHR 读取未四舍五入的数据，缺项和跨页跳转均不能通过预算。 */
export function evaluateBudget(target: LiveTarget, schedule: OpsSchedule, data: unknown): BudgetReport {
  const report: BudgetReport = {
    release: target.release, checked_at: new Date().toISOString(), ok: false,
    lcp_ms: null, cls: null, accessibility: null, failures: [],
  };
  const result = Lighthouse.safeParse(data);
  if (!result.success || (result.data.finalDisplayedUrl || result.data.finalUrl) !== target.home) {
    report.failures.push("Lighthouse 未返回完整的正式首页指标");
    return report;
  }
  report.lcp_ms = result.data.audits["largest-contentful-paint"].numericValue;
  report.cls = result.data.audits["cumulative-layout-shift"].numericValue;
  report.accessibility = result.data.categories.accessibility.score * 100;
  if (report.lcp_ms > schedule.max_lcp_ms) report.failures.push("LCP 超过 " + schedule.max_lcp_ms + " ms");
  if (report.cls > schedule.max_cls) report.failures.push("CLS 超过 " + schedule.max_cls);
  if (report.accessibility < schedule.min_accessibility) report.failures.push("无障碍评分低于 " + schedule.min_accessibility);
  report.ok = report.failures.length === 0;
  return report;
}

/** 仅传入浏览器运行所需的环境，不把数据库、邮件、模型和认证凭据交给子进程。 */
export async function runLighthouse(target: LiveTarget, schedule: OpsSchedule): Promise<BudgetReport> {
  if (!lighthouseConfigured()) throw new AdminHttpError(409, "请先配置 Lighthouse CLI 的绝对路径");
  const env: NodeJS.ProcessEnv = { NODE_ENV: "production" };
  for (const key of ["PATH", "HOME", "USERPROFILE", "LOCALAPPDATA", "SystemRoot", "TMP", "TEMP", "TMPDIR", "CHROME_PATH", "ProgramFiles", "ProgramFiles(x86)"]) {
    if (process.env[key]) env[key] = process.env[key];
  }
  try {
    const { stdout } = await cli(process.execPath, [
      process.env.SITEFORGE_LIGHTHOUSE_CLI!, target.home, "--quiet", "--output=json", "--output-path=stdout",
      "--only-categories=performance,accessibility", "--chrome-flags=--headless --disable-background-networking --disable-extensions",
    ], { env, timeout: 120_000, maxBuffer: 20 * 1024 * 1024, windowsHide: true });
    return evaluateBudget(target, schedule, JSON.parse(stdout));
  } catch {
    return { ...evaluateBudget(target, schedule, null), failures: ["Lighthouse 执行失败，请检查浏览器、网络、CLI 或超时"] };
  }
}
