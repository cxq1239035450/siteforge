import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EnterpriseDossierSchema, TemplateBlueprintSchema } from "@siteforge/contracts";
import { SiteGeneratorEngine, resolveTenantWorkspacePaths } from "@siteforge/generator";

/** 固定编译时钟，只记录已有示例站的摘要，不保存原文或客户快照。 */
function compileFixture(slug: string) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
  const paths = resolveTenantWorkspacePaths(process.cwd(), slug);
  const dossier = EnterpriseDossierSchema.parse(JSON.parse(readFileSync(paths.dossierFile, "utf8")));
  const blueprint = TemplateBlueprintSchema.parse(JSON.parse(readFileSync(paths.blueprintFile, "utf8")));
  const site = new SiteGeneratorEngine().compileSiteManifest(dossier, blueprint);
  return { dossier, blueprint, site };
}

afterEach(() => { vi.useRealTimers(); });

describe("蓝图分层迁移", () => {
  it.each([
    ["demo-industrial", "6bd12fdec130c59563a982e61bfd99b8224d62b5b475bfd0589138934ddd2c5c"],
    ["huachen-laser", "fa37f42661f05aac204ad7b50d1a54dd260c93ea18588a7cd92ceca2761c68f0"],
  ])("%s 的编译输出与迁移前完全一致", (slug, hash) => {
    const { site } = compileFixture(slug);
    expect(createHash("sha256").update(JSON.stringify(site)).digest("hex")).toBe(hash);
  });
});
