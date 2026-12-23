/** 托管域名只读取已切换的不可变版本，未迁移站点继续使用原有 site/。 */
import { randomUUID } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { resolveTenantWorkspacePaths, type TenantWorkspacePaths } from "@siteforge/generator";
import { AdminHttpError } from "./admin-auth";
import { fileSetHash, writeJson } from "./build-files";

const Version = z.object({ id: z.string().uuid(), hash: z.string().length(64), legacy: z.boolean() });
const Deployment = z.object({
  active: Version.nullable(), previous: Version.nullable(),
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

/** 读取发布状态，未迁移与从未发布须明确区分。 */
export function deployment(paths: TenantWorkspacePaths): Deployment | undefined {
  const file = pointer(paths);
  if (!existsSync(file)) return;
  try { return Deployment.parse(JSON.parse(readFileSync(file, "utf8"))); }
  catch { throw new AdminHttpError(409, "发布记录损坏，已停止读取草稿"); }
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
  const active = existsSync(paths.siteCompiledJsonFile) ? stageVersion(paths, paths.siteDir, randomUUID(), true) : null;
  const next: Deployment = { active, previous: null, events: [
    { at: new Date().toISOString(), actor: "system", action: "snapshot", id: active?.id ?? null },
  ] };
  writeJson(pointer(paths), next);
  return next;
}

/** 调用方持有站点锁并已核对管理员与质量证据后，原子切换正式版本。 */
export function promoteVersion(paths: TenantWorkspacePaths, dir: string, id: string, actor: string) {
  const current = pinLiveVersion(paths);
  if (current.active?.id === id) return;
  const active = stageVersion(paths, dir, id, false);
  writeJson(pointer(paths), { active, previous: current.active, events: [
    ...current.events, { at: new Date().toISOString(), actor, action: "publish", id },
  ] });
}

/** 只能回到发布记录指定的上一版，拒绝直接将任意历史草稿挂接到域名。 */
export function rollbackVersion(paths: TenantWorkspacePaths, id: string, actor: string) {
  const current = deployment(paths);
  const previous = current?.previous;
  if (!current || !previous || previous.id !== id) throw new AdminHttpError(409, "上一版本已变化，请刷新");
  const dir = versionDir(paths, id);
  if (fileSetHash([join(dir, "src/data/site.json"), join(dir, "public")]) !== previous.hash)
    throw new AdminHttpError(409, "上一版本文件校验失败");
  writeJson(pointer(paths), { active: previous, previous: current.active, events: [
    ...current.events, { at: new Date().toISOString(), actor, action: "rollback", id },
  ] });
}
