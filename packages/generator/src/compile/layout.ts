import type { CompiledBlock, CompiledPage, TemplateBlueprint, IndustryKind } from "@siteforge/contracts";
import { REQUIRED_BLOCK_TYPES } from "../structure-rules";
import { resolveDefaultBlockPresentation } from "./presentation";

/** 按结构层的区块顺序与显隐设置整理页面，再套用表现层的默认版式。 */
export function arrangePageBlocks(pages: CompiledPage[], blueprint: TemplateBlueprint, industry: IndustryKind) {
  for (const page of pages) {
    const layout = blueprint.pageLayouts.find(
      (item) => item.pageType === page.pageType
    );
    if (!layout?.sections.length)
      throw new Error(`缺少页面布局：${page.pageType}`);
    const order = new Map(
      layout.sections.map((name, index) => [name, index])
    );
    const extendedAnchor: Record<string, string> = {
      BrandLogoWallBlock: "HeroMetricsBlock",
      ProductShowcaseGridBlock: "CategoryMatrixBlock",
      ProcessTimelineBlock: "FactoryProofGalleryBlock",
    };
    const rfqRank = order.get("RfqInquiryFormBlock") ?? layout.sections.length;
    const rank = (block: CompiledBlock) => {
      const direct = order.get(block.blockType);
      if (direct !== undefined) return direct;
      const anchorName = extendedAnchor[block.blockType];
      const anchorIdx = anchorName ? order.get(anchorName) : undefined;
      if (anchorIdx !== undefined) return anchorIdx + 0.4;
      return Math.max(0, rfqRank - 0.2);
    };
    page.blocks.sort((a, b) => rank(a) - rank(b));
    const hiddenSet = new Set(blueprint.hiddenBlocks ?? []);
    if (hiddenSet.size > 0) {
      page.blocks = page.blocks.filter(
        (block) =>
          REQUIRED_BLOCK_TYPES.has(block.blockType) ||
          (!hiddenSet.has(block.blockId) && !hiddenSet.has(block.blockType))
      );
    }
    for (const block of page.blocks) {
      const resolved = resolveDefaultBlockPresentation(
        block,
        blueprint.designTokens,
        industry,
        blueprint.blockVariants
      );
      if (resolved) block.presentation = resolved;
    }
    // 整站骨架只列出有内容的区块，未列入的首页区块视为空区块隐藏。
    const skeleton = blueprint.designTokens.storefrontSkeleton;
    if (page.pageType === "home" && skeleton && skeleton !== "standard") {
      page.blocks = page.blocks.filter((b) => order.has(b.blockType));
    }
    // 仅调整默认工业蓝图，参考站与自定义区块顺序保持原样。
    if (page.pageType === "home" && blueprint.templateId === "b2b-industrial-payload-v2" &&
        layout.sections.join(",") === "HeroMetricsBlock,FeatureHighlightsBlock,CategoryMatrixBlock,ProductSpecTableBlock,FactoryProofGalleryBlock,ComparisonMatrixBlock,BuyerFaqAccordionBlock,RfqInquiryFormBlock") {
      const sequence = industry === "apparel"
        ? ["HeroMetricsBlock", "ProductShowcaseGridBlock", "CategoryMatrixBlock", "ProcessTimelineBlock", "FactoryProofGalleryBlock", "BrandLogoWallBlock"]
        : industry === "components"
          ? ["HeroMetricsBlock", "ComparisonMatrixBlock", "CategoryMatrixBlock", "FeatureHighlightsBlock", "FactoryProofGalleryBlock"]
          : [];
      if (sequence.length) {
        const priority = (b: CompiledBlock) => sequence.includes(b.blockType) ? sequence.indexOf(b.blockType) : sequence.length;
        page.blocks.sort((a, b) => priority(a) - priority(b));
        if (industry === "components" && page.blocks.some((b) => b.blockType === "ComparisonMatrixBlock")) {
          page.blocks = page.blocks.filter((b) => b.blockType !== "ProductShowcaseGridBlock");
        }
      }
    }
  }

  const zhEyebrows: Record<string, string> = {
    BrandLogoWallBlock: "合作品牌", FeatureHighlightsBlock: "业务能力", CategoryMatrixBlock: "系列目录",
    ProductShowcaseGridBlock: "产品目录", ProductSpecTableBlock: "产品资料", ComparisonMatrixBlock: "型号选型",
    FactoryProofGalleryBlock: "生产基地", ProcessTimelineBlock: "合作流程", BuyerFaqAccordionBlock: "常见问题",
    RfqInquiryFormBlock: "在线询盘",
  };
  for (const page of pages) {
    if (page.locale !== "zh") continue;
    for (const block of page.blocks) {
      if (zhEyebrows[block.blockType]) block.props.eyebrow ??= zhEyebrows[block.blockType];
    }
  }
}
