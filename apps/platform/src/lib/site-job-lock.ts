/**
 * @file 站点任务占用锁：自动建站、对话优化、撤销、读图提取与保存补充事实共用一把落盘锁，跨请求与开发热重载都能生效。
 */
import { randomUUID } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, statSync, writeSync } from "node:fs";
import { join } from "node:path";
import type { SiteJobLock } from "@siteforge/contracts";
import { resolveTenantWorkspacePaths } from "@siteforge/generator";
import { AdminHttpError, resolveWorkspaceRoot } from "./admin-auth";

const LOCK_FILE = ".site-job.lock";
/** 超过这个时长的锁视为进程异常退出遗留，可以被下一个任务接管。 */
export const SITE_JOB_LOCK_STALE_MS = 20 * 60 * 1000;

type LockKind = NonNullable<SiteJobLock["kind"]>;

const SITE_JOB_LABELS: Record<LockKind, string> = {
  build: "自动建站", optimize: "对话优化", undo: "撤销", extract: "读图提取", facts: "保存补充事实",
};

/** 站点标识只允许小写字母、数字与连字符。 */
export const SITE_SLUG_PATTERN = /^[a-z0-9-]+$/;

/** 站点标识只允许小写字母、数字与连字符，且工作区必须已存在。 */
export function assertSiteSlug(slug: string) {
  if (!SITE_SLUG_PATTERN.test(slug) || !existsSync(resolveTenantWorkspacePaths(resolveWorkspaceRoot(), slug).dossierFile)) {
    throw new AdminHttpError(404, `站点 "${slug}" 不存在`);
  }
}

function lockPath(slug: string) {
  return join(resolveTenantWorkspacePaths(resolveWorkspaceRoot(), slug).artifactsDir, LOCK_FILE);
}

/** 读取站点当前占用状态；过期锁按空闲处理。 */
export function readSiteJobLock(slug: string): SiteJobLock {
  const file = lockPath(slug);
  if (!existsSync(file)) return { busy: false };
  try {
    const held = JSON.parse(readFileSync(file, "utf8")) as { kind: LockKind; actor: string; since: string; pid?: number };
    if (held.pid) {
      try { process.kill(held.pid, 0); }
      catch (error) { if ((error as NodeJS.ErrnoException).code === "ESRCH") return { busy: false }; }
    } else if (Date.now() - Date.parse(held.since) > SITE_JOB_LOCK_STALE_MS) return { busy: false };
    return { busy: true, kind: held.kind, actor: held.actor, since: held.since };
  } catch {
    // 锁刚创建、内容尚未写完时按占用处理，避免被并发请求误判为遗留锁。
    try {
      return { busy: Date.now() - statSync(file).mtimeMs < SITE_JOB_LOCK_STALE_MS };
    } catch {
      return { busy: false };
    }
  }
}

/** 独占执行站点任务，已有任务进行中时返回 409，结束后无论成败都释放。 */
export async function withSiteJobLock<T>(slug: string, kind: LockKind, actor: string, run: () => Promise<T>): Promise<T> {
  assertSiteSlug(slug);
  const file = lockPath(slug);
  mkdirSync(join(file, ".."), { recursive: true });
  /** 原子创建锁文件；已存在且未过期时报告占用方，过期遗留锁清理后重试一次。 */
  const acquire = (retry: boolean): number => {
    try {
      return openSync(file, "wx");
    } catch {
      const held = readSiteJobLock(slug);
      if (held.busy) {
        const label = SITE_JOB_LABELS[held.kind ?? "build"];
        throw new AdminHttpError(409, `该站点正在执行${label}（${held.actor ?? "未知账号"}），请稍后再试`);
      }
      if (!retry) throw new AdminHttpError(409, "该站点已有任务在执行，请稍后再试");
      rmSync(file, { force: true });
      return acquire(false);
    }
  };
  const token = randomUUID();
  const fd = acquire(true);
  try {
    writeSync(fd, JSON.stringify({ kind, actor, token, pid: process.pid, since: new Date().toISOString() }));
  } finally {
    closeSync(fd);
  }
  try {
    return await run();
  } finally {
    if (existsSync(file) && JSON.parse(readFileSync(file, "utf8")).token === token) rmSync(file, { force: true });
  }
}
