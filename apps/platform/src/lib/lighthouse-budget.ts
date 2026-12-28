/** @file 只接受部署者指定的 Lighthouse CLI。保存实验室指标，不把它们当作真实访客数据。 */
import { execFile } from "node:child_process";
import { isAbsolute } from "node:path";
import { statSync } from "node:fs";
import { promisify } from "node:util";
import { z } from "zod";
import {
  CandidateLighthouseBudgetSchema,
  type BudgetReport,
  type CandidateLighthouseBudget,
  type OpsSchedule,
} from "@siteforge/contracts";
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

/** 候选构建默认性能与无障碍预算（WP-12）。 */
export const DEFAULT_CANDIDATE_LIGHTHOUSE_BUDGETS = {
  max_lcp_ms: 2500,
  max_cls: 0.1,
  min_accessibility: 90,
} as const;

export interface CandidateLighthouseOptions {
  targetUrl?: string;
  budgets?: Partial<{ max_lcp_ms: number; max_cls: number; min_accessibility: number }>;
  /** 可选预采集的 LHR JSON，便于离线复算与单测注入。 */
  rawLhr?: unknown;
  /** 可选自定义执行器，用于单测或受控生产构建探测。 */
  runner?: (url: string) => Promise<unknown>;
}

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

/** 对隔离候选生产构建执行 Lighthouse LCP/CLS/无障碍预算评估；外部 CLI 不可用时返回优雅 skipped 结果。 */
export async function evaluateCandidateLighthouseBudget(
  options: CandidateLighthouseOptions = {}
): Promise<CandidateLighthouseBudget> {
  const checkedAt = new Date().toISOString();
  const budgets = {
    max_lcp_ms: options.budgets?.max_lcp_ms ?? DEFAULT_CANDIDATE_LIGHTHOUSE_BUDGETS.max_lcp_ms,
    max_cls: options.budgets?.max_cls ?? DEFAULT_CANDIDATE_LIGHTHOUSE_BUDGETS.max_cls,
    min_accessibility:
      options.budgets?.min_accessibility ?? DEFAULT_CANDIDATE_LIGHTHOUSE_BUDGETS.min_accessibility,
  };

  const evaluateLhr = (data: unknown): CandidateLighthouseBudget => {
    const parsed = Lighthouse.safeParse(data);
    if (!parsed.success) {
      return CandidateLighthouseBudgetSchema.parse({
        status: "failed",
        checked_at: checkedAt,
        ...(options.targetUrl ? { target_url: options.targetUrl } : {}),
        lcp_ms: null,
        cls: null,
        accessibility: null,
        budgets,
        failures: ["Lighthouse 未返回完整的候选页面指标（缺少 LCP、CLS 或无障碍分）"],
      });
    }
    const lcpMs = Number(parsed.data.audits["largest-contentful-paint"].numericValue.toFixed(1));
    const cls = Number(parsed.data.audits["cumulative-layout-shift"].numericValue.toFixed(4));
    const accessibility = Number((parsed.data.categories.accessibility.score * 100).toFixed(1));
    const failures: string[] = [];
    if (lcpMs > budgets.max_lcp_ms) failures.push(`LCP ${lcpMs}ms 超过预算 ${budgets.max_lcp_ms}ms`);
    if (cls > budgets.max_cls) failures.push(`CLS ${cls} 超过预算 ${budgets.max_cls}`);
    if (accessibility < budgets.min_accessibility) {
      failures.push(`无障碍评分 ${accessibility} 低于预算 ${budgets.min_accessibility}`);
    }
    return CandidateLighthouseBudgetSchema.parse({
      status: failures.length === 0 ? "passed" : "failed",
      checked_at: checkedAt,
      ...(options.targetUrl ? { target_url: options.targetUrl } : {}),
      lcp_ms: lcpMs,
      cls,
      accessibility,
      budgets,
      failures,
    });
  };

  if (options.rawLhr !== undefined) {
    return evaluateLhr(options.rawLhr);
  }

  if (!options.targetUrl) {
    return CandidateLighthouseBudgetSchema.parse({
      status: "skipped",
      checked_at: checkedAt,
      lcp_ms: null,
      cls: null,
      accessibility: null,
      budgets,
      failures: [],
      reason: "未提供候选构建实测地址，已跳过 Lighthouse 预算评估",
    });
  }

  if (options.runner) {
    try {
      const data = await options.runner(options.targetUrl);
      return evaluateLhr(data);
    } catch {
      return CandidateLighthouseBudgetSchema.parse({
        status: "failed",
        checked_at: checkedAt,
        target_url: options.targetUrl,
        lcp_ms: null,
        cls: null,
        accessibility: null,
        budgets,
        failures: ["候选 Lighthouse 执行器异常，未能采集指标"],
      });
    }
  }

  if (!lighthouseConfigured()) {
    return CandidateLighthouseBudgetSchema.parse({
      status: "skipped",
      checked_at: checkedAt,
      target_url: options.targetUrl,
      lcp_ms: null,
      cls: null,
      accessibility: null,
      budgets,
      failures: [],
      reason: "未配置外部 Lighthouse CLI（SITEFORGE_LIGHTHOUSE_CLI），已优雅跳过预算实测",
    });
  }

  const env: NodeJS.ProcessEnv = { NODE_ENV: "production" };
  for (const key of ["PATH", "HOME", "USERPROFILE", "LOCALAPPDATA", "SystemRoot", "TMP", "TEMP", "TMPDIR", "CHROME_PATH", "ProgramFiles", "ProgramFiles(x86)"]) {
    if (process.env[key]) env[key] = process.env[key];
  }
  try {
    const { stdout } = await cli(process.execPath, [
      process.env.SITEFORGE_LIGHTHOUSE_CLI!, options.targetUrl, "--quiet", "--output=json", "--output-path=stdout",
      "--only-categories=performance,accessibility", "--chrome-flags=--headless --disable-background-networking --disable-extensions",
    ], { env, timeout: 120_000, maxBuffer: 20 * 1024 * 1024, windowsHide: true });
    return evaluateLhr(JSON.parse(stdout));
  } catch {
    return CandidateLighthouseBudgetSchema.parse({
      status: "failed",
      checked_at: checkedAt,
      target_url: options.targetUrl,
      lcp_ms: null,
      cls: null,
      accessibility: null,
      budgets,
      failures: ["候选 Lighthouse 执行失败，请检查浏览器、网络、CLI 或超时"],
    });
  }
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
