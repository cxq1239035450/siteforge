/**
 * 编译快照：用仓库内已跟踪的样本档案编译整站，按页面记录摘要，作为拆分生成器等重构前后的输出基准。
 * 不在默认测试范围内，单独运行：
 *   pnpm exec vitest run --config vitest.snapshot.config.ts                       比对基准
 *   $env:UPDATE_COMPILE_SNAPSHOT="1"; pnpm exec vitest run --config vitest.snapshot.config.ts   重新生成基准
 * 基准只含路由、页面类型与摘要，不含档案原文。
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  EnterpriseDossierSchema,
  TemplateBlueprintSchema,
  type CompiledTenantSite,
  type EnterpriseDossier,
  type TemplateBlueprint,
} from "@siteforge/contracts";
import { SiteGeneratorEngine, applyIndustryPlan, defaultIndustryPlan } from "@siteforge/generator";
import { apparelFixture } from "../fixtures/apparel";

const root = join(__dirname, "..", "..");
const baselineDir = join(__dirname, "compile");
const update = process.env.UPDATE_COMPILE_SNAPSHOT === "1";

interface SiteSnapshot {
  pages: Record<string, { pageType: string; digest: string }>;
  navigation: string;
  extras: string;
}

/** 已跟踪的工作区样本：直接读取仓库中的档案与蓝图。 */
function trackedWorkspace(slug: string) {
  const dir = join(root, "tests", "fixtures", "workspaces", slug, "dossier");
  return {
    dossier: EnterpriseDossierSchema.parse(JSON.parse(readFileSync(join(dir, "dossier.json"), "utf8"))),
    blueprint: TemplateBlueprintSchema.parse(JSON.parse(readFileSync(join(dir, "blueprint.json"), "utf8"))),
  };
}

/** 服装样本额外写入行业方案，覆盖行业专题页的编译路径。 */
function apparelWithIndustry() {
  const { dossier, blueprint } = apparelFixture();
  applyIndustryPlan(blueprint, defaultIndustryPlan(dossier, dossier.industry ?? "apparel"));
  return { dossier, blueprint };
}

const SAMPLES: Record<string, () => { dossier: EnterpriseDossier; blueprint: TemplateBlueprint }> = {
  "demo-industrial": () => trackedWorkspace("demo-industrial"),
  "huachen-laser": () => trackedWorkspace("huachen-laser"),
  "apparel-fixture": () => apparelFixture(),
  "apparel-industry": apparelWithIndustry,
};

const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 16);

/** 去掉编译时间等每次都会变化的字段后按页面计算摘要。 */
function snapshot(site: CompiledTenantSite): SiteSnapshot {
  const { pages, navigation, generatedAt: _generatedAt, ...rest } = site;
  return {
    pages: Object.fromEntries([...pages]
      .sort((a, b) => a.route.localeCompare(b.route))
      .map((page) => [page.route, { pageType: page.pageType, digest: digest(page) }])),
    navigation: digest(navigation),
    extras: digest(rest),
  };
}

/** 列出两份快照之间新增、删除与内容变化的页面。 */
function compare(expected: SiteSnapshot, actual: SiteSnapshot): string[] {
  const issues: string[] = [];
  for (const route of Object.keys(expected.pages)) {
    if (!actual.pages[route]) issues.push(`缺少页面 ${route}`);
    else if (actual.pages[route].digest !== expected.pages[route].digest) issues.push(`页面变化 ${route}`);
  }
  for (const route of Object.keys(actual.pages)) {
    if (!expected.pages[route]) issues.push(`新增页面 ${route}`);
  }
  if (expected.navigation !== actual.navigation) issues.push("导航变化");
  if (expected.extras !== actual.extras) issues.push("站点级字段变化");
  return issues;
}

describe("编译快照", () => {
  const generator = new SiteGeneratorEngine();
  for (const [name, load] of Object.entries(SAMPLES)) {
    it(`${name} 编译输出与基准一致`, () => {
      const { dossier, blueprint } = load();
      const first = snapshot(generator.compileSiteManifest(dossier, blueprint));
      const again = snapshot(generator.compileSiteManifest(load().dossier, load().blueprint));
      expect(again, "同一输入两次编译结果应一致").toEqual(first);
      const file = join(baselineDir, `${name}.json`);
      if (update) {
        mkdirSync(baselineDir, { recursive: true });
        writeFileSync(file, JSON.stringify(first, null, 2) + "\n");
        return;
      }
      expect(existsSync(file), `${name} 没有基准，请设置 UPDATE_COMPILE_SNAPSHOT=1 生成`).toBe(true);
      const issues = compare(JSON.parse(readFileSync(file, "utf8")) as SiteSnapshot, first);
      expect(issues, "确认是预期变化后重新生成基准").toEqual([]);
    });
  }
});
