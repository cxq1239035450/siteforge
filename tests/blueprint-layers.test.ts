import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EnterpriseDossierSchema, TemplateBlueprintSchema } from "@siteforge/contracts";
import { SiteGeneratorEngine, readWorkspaceBlueprint, resolveTenantWorkspacePaths, writeWorkspaceBlueprint } from "@siteforge/generator";
import { candidateRevision, sourceRevision, writeJson } from "../apps/platform/src/lib/build-files";

const roots: string[] = [];

/** 只在临时工作区模拟旧站升级。 */
function tempPaths() {
  const root = mkdtempSync(join(tmpdir(), "sf-blueprint-"));
  roots.push(root);
  return resolveTenantWorkspacePaths(root, "demo-industrial");
}

/** 固定编译时钟，只记录已有示例站的摘要，不保存原文或客户快照。 */
function compileFixture(slug: string) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
  const paths = resolveTenantWorkspacePaths(join(process.cwd(), "tests", "fixtures"), slug);
  const dossier = EnterpriseDossierSchema.parse(JSON.parse(readFileSync(paths.dossierFile, "utf8")));
  const blueprint = TemplateBlueprintSchema.parse(JSON.parse(readFileSync(paths.blueprintFile, "utf8")));
  const site = new SiteGeneratorEngine().compileSiteManifest(dossier, blueprint);
  return { dossier, blueprint, site };
}

afterEach(() => {
  vi.useRealTimers();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("蓝图分层迁移", () => {
  it.each([
    ["demo-industrial", "1d010e5c9d3204cd216999d62d16fd54cbb93b14468eb2be58ac8d1d351b17be"],
    ["huachen-laser", "a8e7fe684f5a7dcc8566903047564ba468a2781a551411e0d96a311435b4da0e"],
  ])("%s 的编译输出与迁移前完全一致", (slug, hash) => {
    const { dossier, blueprint, site } = compileFixture(slug);
    const paths = tempPaths();
    writeWorkspaceBlueprint(paths, blueprint);
    const migrated = new SiteGeneratorEngine().compileSiteManifest(dossier, readWorkspaceBlueprint(paths)!);
    expect(JSON.stringify(migrated)).toBe(JSON.stringify(site));
    expect(createHash("sha256").update(JSON.stringify(site)).digest("hex")).toBe(hash);
  });

  it("旧站只读不写回，初始化合并白名单样式，清空后不复活旧文件", () => {
    const { blueprint } = compileFixture("demo-industrial");
    const paths = tempPaths();
    blueprint.designTokens.themeOverrides = { cardRadiusPx: 0 };
    blueprint.designTokens.catalogFinder = false;
    blueprint.hiddenBlocks = ["home-en-factory"];
    blueprint.blockVariants = { "home-en-hero": { variant: "banner" } };
    writeJson(paths.blueprintFile, blueprint);
    writeJson(paths.legacyOverridesFile, { cardRadiusPx: 20, sectionPyPx: 60 });
    const legacy = readFileSync(paths.blueprintFile, "utf8");
    const merged = readWorkspaceBlueprint(paths)!;
    expect(merged.designTokens.themeOverrides).toEqual({ cardRadiusPx: 0, sectionPyPx: 60 });
    expect(existsSync(paths.designFile)).toBe(false);
    writeWorkspaceBlueprint(paths, merged);
    expect(JSON.parse(readFileSync(paths.designFile, "utf8"))).toEqual({
      designTokens: merged.designTokens, blockVariants: merged.blockVariants,
    });
    const structure = JSON.parse(readFileSync(paths.structureFile, "utf8"));
    expect(structure.hiddenBlocks).toEqual(merged.hiddenBlocks);
    expect(structure).not.toHaveProperty("designTokens");
    expect(structure).not.toHaveProperty("blockVariants");
    delete merged.designTokens.themeOverrides;
    writeWorkspaceBlueprint(paths, merged, ["design"]);
    expect(readWorkspaceBlueprint(paths)).toEqual(merged);
    expect(readFileSync(paths.blueprintFile, "utf8")).toBe(legacy);
  });

  it("单层写入不得覆盖另一层，源文件和候选的摘要覆盖两份新文件", () => {
    const paths = tempPaths();
    const { blueprint } = compileFixture("demo-industrial");
    writeWorkspaceBlueprint(paths, blueprint);
    const hashes = () => [sourceRevision(paths), candidateRevision(paths)];
    const initial = hashes();
    const structure = readFileSync(paths.structureFile, "utf8");
    blueprint.hiddenBlocks = ["home-en-factory"];
    blueprint.designTokens.primaryColor = "#112233";
    writeWorkspaceBlueprint(paths, blueprint, ["design"]);
    expect(readFileSync(paths.structureFile, "utf8")).toBe(structure);
    const updated = hashes();
    updated.forEach((value, i) => expect(value).not.toBe(initial[i]));
    blueprint.designTokens.primaryColor = "#333333";
    writeWorkspaceBlueprint(paths, blueprint, ["structure"]);
    hashes().forEach((value, i) => expect(value).not.toBe(updated[i]));
    expect(readWorkspaceBlueprint(paths)).toMatchObject({
      hiddenBlocks: ["home-en-factory"], designTokens: { primaryColor: "#112233" },
    });
  });

  it("分层文件缺失、损坏或夹带上游字段时拒绝读取，不回退到旧蓝图", () => {
    const paths = tempPaths();
    const { blueprint } = compileFixture("demo-industrial");
    writeJson(paths.blueprintFile, blueprint);
    writeJson(paths.designFile, { designTokens: blueprint.designTokens });
    expect(() => readWorkspaceBlueprint(paths)).toThrow(/structure.json/);
    writeJson(paths.structureFile, blueprint);
    expect(() => readWorkspaceBlueprint(paths)).toThrow();
    writeFileSync(paths.designFile, "{");
    expect(() => readWorkspaceBlueprint(paths)).toThrow();
  });
});
