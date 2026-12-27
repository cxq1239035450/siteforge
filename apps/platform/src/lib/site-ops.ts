/** @file 多租户周期巡检与人工复查。调度配置和结果留在私有工作区，只有管理员可操作。 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  OpsScheduleSchema, type BudgetReport, type LiveReport, type OpsAction, type OpsSchedule, type SiteOperations,
} from "@siteforge/contracts";
import { listWorkspaceTenantIds, resolveTenantWorkspacePaths, type TenantWorkspacePaths } from "@siteforge/generator";
import { AdminHttpError, requireTaskAdmin, resolveWorkspaceRoot } from "./admin-auth";
import { writeJson } from "./build-files";
import { fieldConfigured, fieldReport } from "./field-vitals";
import { flushInquiryNotices, mailConfigured, outboxStatus } from "./inquiry-mail";
import { confirmProbeMail, probeEnabled } from "./inquiry-probe";
import { lighthouseConfigured, runLighthouse } from "./lighthouse-budget";
import { configuredOrigin, inspectLive, liveTarget, saveLiveReport } from "./live-check";
import { deployment } from "./release-store";
import { assertSiteSlug, readSiteJobLock, withSiteJobLock } from "./site-job-lock";
import { workerPresence } from "./task-queue";
import { tryOperationsLock } from "./task-store";

export const defaultSchedule: OpsSchedule = {
  interval_hours: 24, maintenance: false, live: false, lighthouse: false, field_vitals: false,
  max_lcp_ms: 2500, max_cls: 0.1, min_accessibility: 90, max_inp_ms: 200,
};
interface LastRun { at: string; errors: string[]; release: string | null; revision: string }

/** 运维配置与报告不进入客户站点和公开目录。 */
function directory(paths: TenantWorkspacePaths) {
  return join(paths.artifactsDir, "operations");
}

/** 仅读取平台自身写入的固定文件，配置损坏时停止对应租户调度。 */
function load<T>(paths: TenantWorkspacePaths, name: string): T | undefined {
  const file = join(directory(paths), name + ".json");
  if (!existsSync(file)) return;
  try { return JSON.parse(readFileSync(file, "utf8")) as T; }
  catch { throw new AdminHttpError(409, "站点运维记录损坏，请检查 " + name); }
}

/** 为尚未启用定时任务的站点保持全部关闭。 */
function readSchedule(paths: TenantWorkspacePaths) {
  return OpsScheduleSchema.parse(load(paths, "schedule") ?? defaultSchedule);
}

/** 只返回配置是否可用，避免在客户端暴露邮件地址、运维密钥和本机路径。 */
export async function siteOperations(slug: string): Promise<SiteOperations> {
  assertSiteSlug(slug);
  const paths = resolveTenantWorkspacePaths(resolveWorkspaceRoot(), slug);
  const last = load<LastRun>(paths, "last");
  const { workers, scheduler } = await workerPresence();
  let live = false;
  try { live = Boolean(configuredOrigin(slug)); } catch { /* 配置错误与未配置均禁用外网操作 */ }
  const schedule = readSchedule(paths);
  const field = live && fieldConfigured();
  const active = deployment(paths)?.active;
  return {
    schedule, live: load<LiveReport>(paths, "live"), budget: load<BudgetReport>(paths, "budget"),
    field: field && active && schedule.field_vitals ? await fieldReport(slug, active.id, schedule).catch(() => undefined) : undefined,
    last_run: last?.at, last_errors: last?.errors ?? [], workers, outbox: outboxStatus(paths),
    configured: {
      live, field, scheduler, mail: mailConfigured(slug), test_mail: mailConfigured(slug, true), probe: probeEnabled(),
      lighthouse: lighthouseConfigured(), rollback: process.env.SITEFORGE_AUTO_ROLLBACK === "1",
    },
  };
}

/** 人工复查与定时复查不允许切换线上指针。 */
async function inspectSite(slug: string, action: "live" | "lighthouse", actor: string, schedule: OpsSchedule) {
  return withSiteJobLock(slug, "operations", actor, async () => {
    const root = resolveWorkspaceRoot();
    const paths = resolveTenantWorkspacePaths(root, slug);
    const target = liveTarget(root, slug);
    if (action === "live") {
      const result = await inspectLive(target);
      saveLiveReport(paths, result);
      return result;
    }
    const result = await runLighthouse(target, schedule);
    writeJson(join(directory(paths), "history", result.checked_at.replace(/[:.]/g, "-") + "-budget.json"), result);
    writeJson(join(directory(paths), "budget.json"), result);
    return result;
  });
}

/** 后台与命令行共用同一管理员核验、白名单和站点锁。 */
export async function applyOperations(slug: string, actor: string, input: OpsAction) {
  requireTaskAdmin(actor);
  assertSiteSlug(slug);
  const paths = resolveTenantWorkspacePaths(resolveWorkspaceRoot(), slug);
  if (input.action === "configure") {
    return withSiteJobLock(slug, "operations", actor, async () => {
      const schedule = OpsScheduleSchema.parse(input.schedule);
      if ((schedule.live || schedule.lighthouse || schedule.field_vitals) && !configuredOrigin(slug))
        throw new AdminHttpError(409, "未配置本站正式 HTTPS 源");
      if (schedule.field_vitals && !fieldConfigured()) throw new AdminHttpError(409, "真实访客指标需要数据库和独立的指标签名密钥");
      if (schedule.lighthouse && !lighthouseConfigured()) throw new AdminHttpError(409, "未配置 Lighthouse CLI");
      writeJson(join(directory(paths), "schedule.json"), schedule);
    });
  }
  if (input.action === "confirm-mail") {
    return withSiteJobLock(slug, "operations", actor, async () => {
      const result = confirmProbeMail(paths, load<LiveReport>(paths, "live"), input.code);
      saveLiveReport(paths, result);
      return result;
    });
  }
  return inspectSite(slug, input.action, actor, readSchedule(paths));
}

/** 租户调度锁内再次检查上次完成时间。更改周期或发布版本后，下个扫描周期重新检查。 */
export async function runDueOperations(slug: string, scheduler: boolean) {
  assertSiteSlug(slug);
  const paths = resolveTenantWorkspacePaths(resolveWorkspaceRoot(), slug);
  await flushInquiryNotices(paths, slug);
  if (!scheduler || readSiteJobLock(slug).busy) return;
  const schedule = readSchedule(paths);
  if (!schedule.live && !schedule.lighthouse && !schedule.maintenance && !schedule.field_vitals) return;
  const last = load<LastRun>(paths, "last");
  const revision = JSON.stringify(schedule);
  const release = deployment(paths)?.active?.id ?? null;
  if (last && last.revision === revision && last.release === release &&
      Date.now() - Date.parse(last.at) < schedule.interval_hours * 3_600_000) return;
  const errors: string[] = [];
  if (schedule.field_vitals) {
    try {
      if (!release || !fieldConfigured() || !configuredOrigin(slug)) throw new Error();
      const report = await fieldReport(slug, release, schedule);
      writeJson(join(directory(paths), "field-vitals.json"), report);
      for (const item of report.readings) if (item.state === "over") errors.push("真实访客 " + item.name + " P75 超过预算");
    } catch { errors.push("真实访客指标不可用，请检查配置与正式版本"); }
  }
  if (schedule.maintenance) {
    try {
      const { executeSiteMaintenance } = await import("./admin-service");
      await executeSiteMaintenance(slug, "system:scheduler");
    } catch { errors.push("整站巡检失败，请检查工作区与站点任务"); }
  }
  for (const action of ["live", "lighthouse"] as const) {
    if (!schedule[action]) continue;
    try {
      const result = await inspectSite(slug, action, "system:scheduler", schedule);
      errors.push(...result.failures);
    } catch (error) {
      errors.push(error instanceof AdminHttpError ? error.message : "线上检查未完成，请检查配置");
    }
  }
  writeJson(join(directory(paths), "last.json"), { at: new Date().toISOString(), errors, release, revision });
}

/** 仅对开启调度或有积压邮件的租户竞争数据库锁，单站异常不影响其他站点。 */
export async function scanOperations(scheduler: boolean) {
  const root = resolveWorkspaceRoot();
  for (const slug of listWorkspaceTenantIds(root)) {
    try {
      assertSiteSlug(slug);
      const paths = resolveTenantWorkspacePaths(root, slug);
      if ((!scheduler || !existsSync(join(directory(paths), "schedule.json"))) &&
          (!mailConfigured(slug) || !outboxStatus(paths).pending)) continue;
      await tryOperationsLock(slug, () => runDueOperations(slug, scheduler));
    } catch { console.error("站点运维调度失败", slug); }
  }
}
