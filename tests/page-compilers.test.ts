import { describe, expect, it } from "vitest";
import { PageTypeEnum } from "@siteforge/contracts";
import { PAGE_COMPILERS, SiteGeneratorEngine } from "@siteforge/generator";
import { apparelFixture } from "./fixtures/apparel";

describe("页面编译器注册表", () => {
  it("每种页面类型恰好注册一个编译模块", () => {
    const types = PAGE_COMPILERS.map((compiler) => compiler.pageType);
    expect(new Set(types).size).toBe(types.length);
    expect([...types].sort()).toEqual([...PageTypeEnum.options].sort());
  });

  it("编译结果中的页面按注册顺序分组输出", () => {
    const { dossier, blueprint } = apparelFixture();
    const site = new SiteGeneratorEngine().compileSiteManifest(dossier, blueprint);
    const order = PAGE_COMPILERS.map((compiler) => compiler.pageType);
    for (const locale of site.locales) {
      const ranks = site.pages.filter((page) => page.locale === locale).map((page) => order.indexOf(page.pageType));
      expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
    }
  });
});
