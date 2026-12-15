import { describe, expect, it } from "vitest";
import { IngestorEngine } from "@siteforge/ingestor";
import { parseSpecTable } from "../packages/ingestor/src/spec-table";

describe("站点资料录入与参考页分析", () => {
  const ingestor = new IngestorEngine();

  it("空值不会让单位或文件页码移入数值列", () => {
    const text = [
      "| 参数 | 数值 | 单位 | 资料 |",
      "| --- | --- | --- | --- |",
      "| 功率 | | kW | 手册.pdf#p8 |",
      "| | 85 | mm | |",
      "| 允许偏差 | ±0.02 | mm | |",
      "| 工位 | 0 | | 手册.pdf#p2 |",
    ].join("\r\n");
    const preview = parseSpecTable(text, "input.md");
    expect(preview.skipped).toEqual([3, 4]);
    expect(preview.rows).toEqual([
      { key: "允许偏差", label: "允许偏差", value: "±0.02", unit: "mm", verifiedSource: "input.md#L5" },
      { key: "工位", label: "工位", value: "0", unit: undefined, verifiedSource: "手册.pdf#p2" },
    ]);
    expect(ingestor.extractSpecsFromMarkdown(text, "input.md")).toEqual(preview.rows);
  });

  it("空表和占位符不会生成产品参数", () => {
    expect(ingestor.extractSpecsFromMarkdown("| 功率 | 待确认 | kW |\n| 参数名 | 数值 | 单位 |", "input.md")).toEqual([]);
  });

  it("区分真实命中与模板补充的区块", () => {
    const result = ingestor.analyzeHtmlToBlueprint('<section id="faq"><h2>FAQ</h2></section>');
    expect(result.matchedBlocks).toEqual(["BuyerFaqAccordionBlock"]);
    expect(result.blueprint.pageLayouts[0].sections).toContain("HeroMetricsBlock");
    expect(ingestor.analyzeHtmlToBlueprint("").matchedBlocks).toEqual([]);
  });
});
