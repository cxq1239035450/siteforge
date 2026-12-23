import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import {
  composeBlueprint, splitBlueprint, TemplateBlueprintSchema, ThemeOverridesSchema,
  type TemplateBlueprint,
} from "@siteforge/contracts";
import type { TenantWorkspacePaths } from "./workspace-layout";

export type BlueprintLayer = "design" | "structure";

/** 只在没有分层文件时启用旧格式，残缺的新文件不得回退到过期蓝图。 */
export function blueprintFiles(paths: TenantWorkspacePaths): string[] {
  if (existsSync(paths.structureFile) || existsSync(paths.designFile)) return [paths.structureFile, paths.designFile];
  return [paths.blueprintFile, ...(existsSync(paths.legacyOverridesFile) ? [paths.legacyOverridesFile] : [])];
}

/** 分层加载不触发写入，旧站兼容原本独立存储的白名单样式。 */
export function readWorkspaceBlueprint(paths: TenantWorkspacePaths): TemplateBlueprint | undefined {
  const [first, second] = blueprintFiles(paths);
  if (first === paths.structureFile) {
    if (!existsSync(first) || !existsSync(second)) throw new Error("工作区缺少 structure.json 或 design.json，请恢复完整文件");
    return composeBlueprint(JSON.parse(readFileSync(first, "utf8")), JSON.parse(readFileSync(second, "utf8")));
  }
  if (!existsSync(first)) return undefined;
  const blueprint = TemplateBlueprintSchema.parse(JSON.parse(readFileSync(first, "utf8")));
  if (second) {
    const overrides = ThemeOverridesSchema.parse(JSON.parse(readFileSync(second, "utf8")));
    if (Object.keys(overrides).length) {
      blueprint.designTokens.themeOverrides = { ...overrides, ...blueprint.designTokens.themeOverrides };
    }
  }
  return blueprint;
}

/** 在站点写锁内提交指定层。首次迁移保留旧原件，未编辑层从源文件复制。 */
export function writeWorkspaceBlueprint(
  paths: TenantWorkspacePaths,
  blueprint: TemplateBlueprint,
  layers: readonly BlueprintLayer[] = ["structure", "design"],
) {
  const next = splitBlueprint(blueprint);
  const current = readWorkspaceBlueprint(paths);
  const before = current && splitBlueprint(current);
  const changes = (["structure", "design"] as const).flatMap((layer) => {
    const file = layer === "structure" ? paths.structureFile : paths.designFile;
    const prior = before?.[layer];
    const data = !prior || layers.includes(layer) ? next[layer] : prior;
    if (existsSync(file) && JSON.stringify(prior) === JSON.stringify(data)) return [];
    return [{ file, pending: file + "." + randomUUID() + ".tmp", data }];
  });
  if (!changes.length) return;
  mkdirSync(paths.dossierDir, { recursive: true });
  const committed: Array<{ file: string; original?: Buffer }> = [];
  try {
    for (const { pending, data } of changes) {
      writeFileSync(pending, JSON.stringify(data, null, 2), { encoding: "utf8", flag: "wx" });
    }
    for (const { file, pending } of changes) {
      const original = existsSync(file) ? readFileSync(file) : undefined;
      renameSync(pending, file);
      committed.push({ file, original });
    }
  } catch (error) {
    for (const { file, original } of committed) {
      if (original) writeFileSync(file, original);
      else rmSync(file, { force: true });
    }
    throw error;
  } finally {
    for (const { pending } of changes) rmSync(pending, { force: true });
  }
}
