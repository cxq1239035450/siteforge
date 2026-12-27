import { DEFAULT_HOME_TEMPLATE_BLOCKS, REGISTERED_CORE_BLOCKS } from "@siteforge/blocks";
import {
  deriveCanonicalBlockKey,
  type CompiledBlock,
  type CompiledPage,
  type TemplateBlueprint,
  type IndustryKind,
} from "@siteforge/contracts";
import { INDUSTRY_FEATURE_LAYOUT } from "../industry-pages";
import { REQUIRED_BLOCK_TYPES, flattenPageBlocks } from "../structure-rules";
import {
  resolveDefaultBlockPresentation,
  resolveInnerPageKey,
  resolveInnerPageLayout,
} from "./presentation";
import { getUi } from "./shared";

const LEGACY_DEFAULT_HOME_SECTIONS =
  "HeroMetricsBlock,FeatureHighlightsBlock,CategoryMatrixBlock,ProductSpecTableBlock,FactoryProofGalleryBlock,ComparisonMatrixBlock,BuyerFaqAccordionBlock,RfqInquiryFormBlock";

const LEGACY_DEFAULT_ABOUT_SECTIONS = new Set([
  "FactoryProofGalleryBlock,RfqInquiryFormBlock",
  "FactoryProofGalleryBlock,FeatureHighlightsBlock,RfqInquiryFormBlock",
]);

const LEGACY_DEFAULT_INDUSTRY_SECTIONS = INDUSTRY_FEATURE_LAYOUT.sections.join(",");

/** 判断内页的 pageLayouts.sections 是否仅为旧版最小默认清单，避免反向打乱新内页编译器的叙事顺序。 */
function isLegacyInnerPageDefault(pageType: CompiledPage["pageType"], layoutKey: string): boolean {
  if (pageType === "about") return LEGACY_DEFAULT_ABOUT_SECTIONS.has(layoutKey);
  if (pageType === "industry-feature") return layoutKey === LEGACY_DEFAULT_INDUSTRY_SECTIONS;
  return false;
}

/** 判断区块（含跨语种 canonicalKey 与嵌套槽位限定键）是否被结构层 hiddenBlocks 隐藏，必备区块始终放行。 */
function isBlockHidden(
  block: CompiledBlock,
  page: CompiledPage,
  innerKey: string,
  hiddenSet: ReadonlySet<string>,
  slotContext?: { parentBlockId: string; parentCanonical: string; slotName: string }
): boolean {
  if (REQUIRED_BLOCK_TYPES.has(block.blockType)) return false;
  const canonical =
    block.canonicalKey ?? deriveCanonicalBlockKey(block.blockId, page.locale);
  if (
    hiddenSet.has(block.blockId) ||
    hiddenSet.has(canonical) ||
    hiddenSet.has(block.blockType) ||
    hiddenSet.has(`${page.pageType}:${block.blockType}`) ||
    hiddenSet.has(`${innerKey}:${block.blockType}`)
  ) {
    return true;
  }
  if (slotContext) {
    const scopedExact = `${slotContext.parentBlockId}/slots.${slotContext.slotName}/${block.blockId}`;
    const scopedCanonical = `${slotContext.parentCanonical}/slots.${slotContext.slotName}/${canonical}`;
    if (hiddenSet.has(scopedExact) || hiddenSet.has(scopedCanonical)) {
      return true;
    }
  }
  return false;
}

/** 过滤页面顶层物化区块及双层槽位子区块中的隐藏项，同时保留含必备子区块的容器。 */
function filterHiddenPageBlocksAndSlots(
  page: CompiledPage,
  innerKey: string,
  hiddenSet: ReadonlySet<string>
): void {
  if (hiddenSet.size === 0) return;

  const nextBlocks: CompiledBlock[] = [];
  for (const block of page.blocks) {
    const containsRequired =
      Boolean(block.slots) &&
      flattenPageBlocks([block]).some((b) => REQUIRED_BLOCK_TYPES.has(b.blockType));
    if (!containsRequired && isBlockHidden(block, page, innerKey, hiddenSet)) {
      continue;
    }

    if (block.slots) {
      const parentCanonical =
        block.canonicalKey ?? deriveCanonicalBlockKey(block.blockId, page.locale);
      const nextSlots: NonNullable<CompiledBlock["slots"]> = {};
      for (const [slotName, children] of Object.entries(block.slots)) {
        const visibleChildren = children.filter(
          (child) =>
            !isBlockHidden(child, page, innerKey, hiddenSet, {
              parentBlockId: block.blockId,
              parentCanonical,
              slotName,
            })
        );
        if (visibleChildren.length > 0) {
          nextSlots[slotName] = visibleChildren;
        }
      }
      if (Object.keys(nextSlots).length > 0) {
        block.slots = nextSlots;
      } else {
        delete block.slots;
        if (block.blockType === "SplitLayoutBlock") {
          continue;
        }
      }
    }

    nextBlocks.push(block);
  }
  page.blocks = nextBlocks;
}

const DEFAULT_ARTICLE_SECTIONS: Partial<Record<CompiledPage["pageType"], readonly string[]>> = {
  articles: ["ArticleListBlock", "RfqInquiryFormBlock"],
  "article-detail": ["ArticleDetailBlock", "RfqInquiryFormBlock"],
};

/** 按结构层的区块顺序与显隐设置整理页面基础区块（在 customBlocks 物化前运行）。 */
export function orderAndFilterPageBlocks(pages: CompiledPage[], blueprint: TemplateBlueprint, industry: IndustryKind) {
  const defaultV2Key = DEFAULT_HOME_TEMPLATE_BLOCKS.join(",");
  const defaultSectionsKey = REGISTERED_CORE_BLOCKS.join(",");
  const bespokeDesign = Boolean(
    blueprint.designTokens.headerLayout ||
      blueprint.designTokens.surfaceMood ||
      blueprint.innerPageLayouts
  );

  for (const page of pages) {
    const layout = blueprint.pageLayouts.find(
      (item) => item.pageType === page.pageType
    );
    const defaultSections = DEFAULT_ARTICLE_SECTIONS[page.pageType];
    const effectiveSections = layout?.sections.length
      ? layout.sections
      : defaultSections
        ? [...defaultSections]
        : [];
    if (!effectiveSections.length)
      throw new Error(`缺少页面布局：${page.pageType}`);

    const layoutKey = effectiveSections.join(",");
    const innerLayout =
      page.pageType !== "home"
        ? resolveInnerPageLayout(page, blueprint.innerPageLayouts)
        : undefined;
    const innerKey = resolveInnerPageKey(page);

    if (innerLayout?.sections?.length) {
      // 优先执行站点架构师为该内页声明的专属区块排布顺序，其余块保留相对顺序落在询盘前。
      const innerOrder = new Map(
        innerLayout.sections.map((name, index) => [name, index])
      );
      const rfqRank =
        innerOrder.get("RfqInquiryFormBlock") ?? innerLayout.sections.length;
      const originalIndex = new Map(page.blocks.map((b, i) => [b.blockId, i]));
      const rank = (block: CompiledBlock) => {
        const direct = innerOrder.get(block.blockType);
        if (direct !== undefined) return direct;
        if (block.blockType === "HeroMetricsBlock") return -1;
        if (block.blockType === "RfqInquiryFormBlock") return rfqRank;
        return Math.max(0, rfqRank - 0.5) + (originalIndex.get(block.blockId) ?? 0) * 0.001;
      };
      page.blocks.sort((a, b) => rank(a) - rank(b));
    } else if (
      !(bespokeDesign && isLegacyInnerPageDefault(page.pageType, layoutKey))
    ) {
      const order = new Map(
        effectiveSections.map((name, index) => [name, index])
      );
      const extendedAnchor: Record<string, string> = {
        BrandLogoWallBlock: "HeroMetricsBlock",
        ProductShowcaseGridBlock: "CategoryMatrixBlock",
        ProcessTimelineBlock: "FactoryProofGalleryBlock",
        CaseStudiesBlock: "FactoryProofGalleryBlock",
        MediaStoryBlock: "FactoryProofGalleryBlock",
        ResourceDownloadsBlock: "ProcessTimelineBlock",
        TestimonialsBlock: "ProcessTimelineBlock",
        BentoGridBlock: "CategoryMatrixBlock",
        SplitLayoutBlock: "FactoryProofGalleryBlock",
      };
      const rfqRank = order.get("RfqInquiryFormBlock") ?? effectiveSections.length;
      const rank = (block: CompiledBlock) => {
        const direct = order.get(block.blockType);
        if (direct !== undefined) return direct;
        const anchorName = extendedAnchor[block.blockType];
        const anchorIdx = anchorName ? order.get(anchorName) : undefined;
        if (anchorIdx !== undefined) return anchorIdx + 0.4;
        return Math.max(0, rfqRank - 0.2);
      };
      page.blocks.sort((a, b) => rank(a) - rank(b));
    }

    // 显隐完全由 hiddenBlocks 与数据存在性控制（支持精确 blockId、去语种 canonicalKey 与 pageType:BlockType 页面级精准隐藏），不再因旧版 layout.sections 漏列而静默删除有数据的区块。
    const hiddenSet = new Set(blueprint.hiddenBlocks ?? []);
    if (hiddenSet.size > 0) {
      page.blocks = page.blocks.filter(
        (block) => !isBlockHidden(block, page, innerKey, hiddenSet)
      );
    }

    // 仅对未自定义的默认平台工业蓝图按行业排布首页默认顺序，参考站与已选骨架/手工排序保持原样。
    const skeleton = blueprint.designTokens.storefrontSkeleton;
    const isDefaultHome =
      page.pageType === "home" &&
      blueprint.templateId === "b2b-industrial-payload-v2" &&
      !blueprint.sourceUrl &&
      !blueprint.reference &&
      (!skeleton || skeleton === "standard") &&
      (layoutKey === LEGACY_DEFAULT_HOME_SECTIONS ||
        layoutKey === defaultV2Key ||
        layoutKey === defaultSectionsKey);

    if (isDefaultHome) {
      const sequence =
        industry === "apparel"
          ? ["HeroMetricsBlock", "ProductShowcaseGridBlock", "CategoryMatrixBlock", "ProcessTimelineBlock", "FactoryProofGalleryBlock", "BrandLogoWallBlock"]
          : industry === "components"
            ? ["HeroMetricsBlock", "ComparisonMatrixBlock", "CategoryMatrixBlock", "FeatureHighlightsBlock", "FactoryProofGalleryBlock"]
            : [];
      if (sequence.length) {
        const priority = (b: CompiledBlock) =>
          sequence.includes(b.blockType) ? sequence.indexOf(b.blockType) : sequence.length;
        page.blocks.sort((a, b) => priority(a) - priority(b));
        if (industry === "components" && page.blocks.some((b) => b.blockType === "ComparisonMatrixBlock")) {
          page.blocks = page.blocks.filter((b) => b.blockType !== "ProductShowcaseGridBlock");
        }
      }
    }
  }
}

/** 为最终页面（含 customBlocks 与双层槽位子区块）过滤隐藏槽位项并套用表现层默认版式与多语种区块眉标。 */
export function applyPageBlockPresentations(
  pages: CompiledPage[],
  blueprint: TemplateBlueprint,
  industry: IndustryKind,
  eyebrowsOverride?: Record<string, string>
) {
  const hiddenSet = new Set(blueprint.hiddenBlocks ?? []);
  for (const page of pages) {
    const innerLayout =
      page.pageType !== "home"
        ? resolveInnerPageLayout(page, blueprint.innerPageLayouts)
        : undefined;
    const innerKey = resolveInnerPageKey(page);

    if (hiddenSet.size > 0) {
      filterHiddenPageBlocksAndSlots(page, innerKey, hiddenSet);
    }

    const heroIdx = page.blocks.findIndex((b) => b.blockType === "HeroMetricsBlock");
    if (heroIdx > 0) {
      const [hero] = page.blocks.splice(heroIdx, 1);
      page.blocks.unshift(hero);
    }

    const eyebrows = eyebrowsOverride ?? getUi(page.locale, industry).eyebrows;
    const applyPresentation = (block: CompiledBlock, index?: number) => {
      const resolved = resolveDefaultBlockPresentation(
        block,
        blueprint.designTokens,
        industry,
        blueprint.blockVariants,
        index,
        page.pageType,
        innerLayout,
        innerKey
      );
      if (resolved) block.presentation = resolved;
      if (eyebrows[block.blockType]) {
        block.props.eyebrow ??= eyebrows[block.blockType];
      }
      if (block.slots) {
        for (const children of Object.values(block.slots)) {
          for (const child of children) {
            applyPresentation(child, undefined);
          }
        }
      }
    };
    page.blocks.forEach((block, index) => applyPresentation(block, index));

    // 若 FAQ 区块已按设计师构思或设计台设置从当前页面隐藏，则同步移除不可见的 FAQPage JSON-LD，保证结构化数据与可见 DOM 100% 对齐。
    const hasVisibleFaq = flattenPageBlocks(page.blocks).some((b) => {
      if (b.blockType === "BuyerFaqAccordionBlock") return true;
      if (b.blockType === "ArticleDetailBlock") {
        const faqs = (b.props as { faqs?: unknown }).faqs;
        return Array.isArray(faqs) && faqs.length > 0;
      }
      return false;
    });
    if (!hasVisibleFaq && page.jsonLdGraph.some((node) => node["@type"] === "FAQPage")) {
      page.jsonLdGraph = page.jsonLdGraph.filter((node) => node["@type"] !== "FAQPage");
    }
  }
}

/** 按结构层的区块顺序与显隐设置整理页面，再套用表现层的默认版式与多语种区块眉标。 */
export function arrangePageBlocks(
  pages: CompiledPage[],
  blueprint: TemplateBlueprint,
  industry: IndustryKind,
  eyebrowsOverride?: Record<string, string>
) {
  orderAndFilterPageBlocks(pages, blueprint, industry);
  applyPageBlockPresentations(pages, blueprint, industry, eyebrowsOverride);
}
