/** 托管域名只读取已切换的不可变版本，未迁移站点继续使用原有 site/。 */
import { randomUUID } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { ReleasePointer } from "@siteforge/contracts";
import { resolveTenantWorkspacePaths, type TenantWorkspacePaths } from "@siteforge/generator";
import { AdminHttpError } from "./admin-auth";
import { fileSetHash, writeJson } from "./build-files";

const MAX_RECENT_RELEASES = 5;

const Version = z.object({ id: z.string().uuid(), hash: z.string().length(64), legacy: z.boolean() });
const ReleaseEntry = z.object({
  id: z.string().uuid(),
  published_at: z.string(),
  hash: z.string().length(64),
  legacy: z.boolean().optional(),
});
const Deployment = z.object({
  active: Version.nullable(),
  previous: Version.nullable(),
  recent_releases: z.array(ReleaseEntry).optional(),
  events: z.array(z.object({ at: z.string(), actor: z.string(), action: z.string(), id: z.string().uuid().nullable() })),
});
type Deployment = z.infer<typeof Deployment>;

/** 发布指针与切换审计记录位于同一份原子文件，不允许损坏时回退到草稿。 */
function pointer(paths: TenantWorkspacePaths) {
  return join(paths.artifactsDir, "deployment.json");
}

/** 每个版本单独保存渲染清单、站点地图、robots 和媒体，避免切换中混用两版。 */
function versionDir(paths: TenantWorkspacePaths, id: string) {
  return join(paths.artifactsDir, "releases", z.string().uuid().parse(id));
}

/** 从发布记录推导去重且按最新优先排序的近期已发布版本清单（最多保留 5 版）。 */
function deriveRecentReleases(state: Deployment): ReleasePointer[] {
  const seen = new Set<string>();
  const out: ReleasePointer[] = [];
  const push = (entry: ReleasePointer) => {
    if (seen.has(entry.id) || out.length >= MAX_RECENT_RELEASES) return;
    seen.add(entry.id);
    out.push(entry);
  };
  const eventTimeOf = (id: string) => {
    for (let i = state.events.length - 1; i >= 0; i -= 1) {
      const ev = state.events[i];
      if (ev.id === id && (ev.action === "publish" || ev.action === "snapshot")) return ev.at;
    }
    return "";
  };
  for (const item of state.recent_releases ?? []) {
    push({
      id: item.id,
      published_at: item.published_at,
      hash: item.hash,
      ...(item.legacy ? { legacy: true } : {}),
    });
  }
  for (const ptr of [state.active, state.previous]) {
    if (!ptr) continue;
    push({
      id: ptr.id,
      published_at: eventTimeOf(ptr.id),
      hash: ptr.hash,
      ...(ptr.legacy ? { legacy: true } : {}),
    });
  }
  return out;
}

/** 将新发布版本插入近期发布列表头部，去重并裁剪至上限。 */
function recordRecentRelease(existing: ReleasePointer[], entry: ReleasePointer): ReleasePointer[] {
  return [entry, ...existing.filter((item) => item.id !== entry.id)].slice(0, MAX_RECENT_RELEASES);
}

/** 读取发布状态，未迁移与从未发布须明确区分。 */
export function deployment(paths: TenantWorkspacePaths): Deployment | undefined {
  const file = pointer(paths);
  if (!existsSync(file)) return;
  try { return Deployment.parse(JSON.parse(readFileSync(file, "utf8"))); }
  catch { throw new AdminHttpError(409, "发布记录损坏，已停止读取草稿"); }
}

/** 返回磁盘上仍完整存在的近期已发布版本列表（按发布时间倒序，最多 5 条）。 */
export function listRecentReleases(paths: TenantWorkspacePaths): ReleasePointer[] {
  const state = deployment(paths);
  if (!state) return [];
  return deriveRecentReleases(state).filter((entry) =>
    existsSync(join(versionDir(paths, entry.id), "src/data/site.json"))
  );
}

/** 仅返回托管端可以使用的目录。 */
export function liveDirectory(root: string, slug: string): string | null {
  if (!/^[a-z0-9-]+$/.test(slug)) return null;
  const source = resolveTenantWorkspacePaths(root, slug);
  const state = deployment(source);
  if (!state) return existsSync(source.siteCompiledJsonFile) ? source.siteDir : null;
  return state.active ? versionDir(source, state.active.id) : null;
}

/** 先完整复制并核对清单；失败时保持旧指针，未引用的版本不对外提供。 */
function stageVersion(paths: TenantWorkspacePaths, dir: string, id: string, legacy: boolean) {
  const dest = versionDir(paths, id);
  const files = ["src/data/site.json", "public"];
  const expected = fileSetHash(files.map(file => join(dir, file)));
  if (!existsSync(dest)) {
    const pending = dest + "." + randomUUID() + ".tmp";
    mkdirSync(join(pending, "src/data"), { recursive: true });
    for (const file of files) {
      if (existsSync(join(dir, file))) cpSync(join(dir, file), join(pending, file), { recursive: true });
    }
    if (fileSetHash(files.map(file => join(pending, file))) !== expected)
      throw new AdminHttpError(409, "发布副本校验失败");
    renameSync(pending, dest);
  }
  const hash = fileSetHash(files.map(file => join(dest, file)));
  if (hash !== expected) throw new AdminHttpError(409, "发布文件发生变化，请重新核验");
  return { id, hash, legacy };
}

/** 迁移老站保留当前托管内容。新站只预留域名，须管理员明确批准才对外可见。 */
export function pinLiveVersion(paths: TenantWorkspacePaths) {
  const current = deployment(paths);
  if (current) return current;
  const now = new Date().toISOString();
  const active = existsSync(paths.siteCompiledJsonFile) ? stageVersion(paths, paths.siteDir, randomUUID(), true) : null;
  const recent_releases: ReleasePointer[] = active
    ? [{ id: active.id, published_at: now, hash: active.hash, legacy: true }]
    : [];
  const next: Deployment = {
    active,
    previous: null,
    recent_releases,
    events: [{ at: now, actor: "system", action: "snapshot", id: active?.id ?? null }],
  };
  writeJson(pointer(paths), next);
  return next;
}

/** 调用方持有站点锁并已核对管理员与质量证据后，原子切换正式版本。 */
export function promoteVersion(paths: TenantWorkspacePaths, dir: string, id: string, actor: string) {
  const current = pinLiveVersion(paths);
  if (current.active?.id === id) return;
  const now = new Date().toISOString();
  const active = stageVersion(paths, dir, id, false);
  const recent_releases = recordRecentRelease(deriveRecentReleases(current), {
    id: active.id,
    published_at: now,
    hash: active.hash,
  });
  writeJson(pointer(paths), {
    active,
    previous: current.active,
    recent_releases,
    events: [...current.events, { at: now, actor, action: "publish", id }],
  });
}

/** 支持回退至上一版或近期已发布版本清单中的任一完好不可变快照，拒绝将任意历史草稿挂接到域名。 */
export function rollbackVersion(
  paths: TenantWorkspacePaths,
  id?: string,
  actor = "admin",
  targetReleaseId?: string
) {
  const current = deployment(paths);
  if (!current) throw new AdminHttpError(409, "尚未有已发布版本，无法回退");
  const resolvedId = targetReleaseId ?? id ?? current.previous?.id;
  if (!resolvedId) throw new AdminHttpError(409, "上一版本已变化，请刷新");
  if (current.active?.id === resolvedId) throw new AdminHttpError(409, "目标版本已是当前线上版本");

  const recent = deriveRecentReleases(current);
  const targetPointer =
    current.previous?.id === resolvedId
      ? { id: current.previous.id, hash: current.previous.hash, legacy: current.previous.legacy }
      : (() => {
          const hit = recent.find((item) => item.id === resolvedId);
          return hit ? { id: hit.id, hash: hit.hash, legacy: Boolean(hit.legacy) } : null;
        })();

  if (!targetPointer) throw new AdminHttpError(409, "上一版本已变化，请刷新");
  const dir = versionDir(paths, targetPointer.id);
  if (!existsSync(join(dir, "src/data/site.json"))) {
    throw new AdminHttpError(409, "目标历史版本文件缺失，无法回退");
  }
  if (fileSetHash([join(dir, "src/data/site.json"), join(dir, "public")]) !== targetPointer.hash) {
    throw new AdminHttpError(409, "上一版本文件校验失败");
  }
  writeJson(pointer(paths), {
    active: targetPointer,
    previous: current.active,
    recent_releases: recent,
    events: [...current.events, { at: new Date().toISOString(), actor, action: "rollback", id: targetPointer.id }],
  });
}
