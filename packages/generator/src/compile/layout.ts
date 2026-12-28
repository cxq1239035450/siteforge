import { DEFAULT_HOME_TEMPLATE_BLOCKS, REGISTERED_CORE_BLOCKS } from "@siteforge/blocks";
import {
  deriveCanonicalBlockKey,
  matchScopedPageConstraints,
  type CompiledBlock,
  type CompiledPage,
  type IndustryKind,
  type InnerPageLayout,
  type PageBlockConstraintRule,
  type PagePlanDiagnostic,
  type ScopedPageConstraint,
  type TemplateBlueprint,
} from "@siteforge/contracts";
import { INDUSTRY_FEATURE_LAYOUT } from "../industry-pages";
import { REQUIRED_BLOCK_TYPES, flattenPageBlocks } from "../structure-rules";
import {
  collectStudioLockedBlocks,
  isBlockLockedByStudio,
  type StudioBlockLocks,
} from "./overrides";
import {
  resolveDefaultBlockPresentation,
  resolveInnerPageKey,
  resolveInnerPageLayout,
} from "./presentation";
import { getUi } from "./shared";

/**
 * 页面区块裁决优先级（从高到低，全链路唯一权威顺序）：
 * 结构硬规则 (唯一 H1 + 可达询盘入口) > 设计台人工锁定 (Design Studio overrides/hiddenBlocks) > 页面计划 (pageConstraints / pageLayouts / innerPageLayouts) > 编译器默认补齐
 */
export const PAGE_PLAN_PRIORITY_ORDER = [
  "structural-hard-rules",
  "design-studio-locks",
  "page-plan",
  "compiler-defaults",
] as const;

export interface PagePlanTarget {
  pageType: CompiledPage["pageType"];
  route: string;
  locale?: string;
  category?: string;
  productSlug?: string;
}

export interface ResolvedBlockConstraint {
  blockType: string;
  rule: PageBlockConstraintRule;
  position?: number;
  reason?: string;
  sourceScope: string;
  specificity: number;
}

/**
 * 单一最终页面计划：统一收敛 `overrides.ts`、`hiddenBlocks`、`customBlocks`、
 * `pageConstraints`、`innerPageLayouts`、`pageLayouts` 与 `requestedSections`，
 * 页面编译器与布局阶段只消费该解析结果。
 */
export interface FinalPagePlan {
  pageType: CompiledPage["pageType"];
  route: string;
  locale?: string;
  innerKey: string;
  category?: string;
  productSlug?: string;
  hasPageConstraints: boolean;
  matchedConstraints: ScopedPageConstraint[];
  orderedSections: string[];
  hasExplicitBlockOrder: boolean;
  constraintsByBlockType: ReadonlyMap<string, ResolvedBlockConstraint>;
  requiredBlocks: ReadonlySet<string>;
  optionalBlocks: ReadonlySet<string>;
  forbiddenBlocks: ReadonlySet<string>;
  blockPositions: ReadonlyMap<string, number>;
  requestedSections: ReadonlySet<string>;
  studioLocks: StudioBlockLocks;
  buyerAction?: string;
  allowHeroHoist: boolean;
  innerLayout?: InnerPageLayout;
  layoutSections: string[];
  isBlockForbidden(
    blockType: string,
    block?: Pick<CompiledBlock, "blockId" | "canonicalKey" | "blockType">,
    slotContext?: { parentBlockId: string; slotName: string }
  ): boolean;
}

const LEGACY_DEFAULT_HOME_SECTIONS =
  "HeroMetricsBlock,FeatureHighlightsBlock,CategoryMatrixBlock,ProductSpecTableBlock,FactoryProofGalleryBlock,ComparisonMatrixBlock,BuyerFaqAccordionBlock,RfqInquiryFormBlock";

const LEGACY_DEFAULT_ABOUT_SECTIONS = new Set([
  "FactoryProofGalleryBlock,RfqInquiryFormBlock",
  "FactoryProofGalleryBlock,FeatureHighlightsBlock,RfqInquiryFormBlock",
]);

const LEGACY_DEFAULT_INDUSTRY_SECTIONS = INDUSTRY_FEATURE_LAYOUT.sections.join(",");

const DEFAULT_ARTICLE_SECTIONS: Partial<Record<CompiledPage["pageType"], readonly string[]>> = {
  articles: ["ArticleListBlock", "RfqInquiryFormBlock"],
  "article-detail": ["ArticleDetailBlock", "RfqInquiryFormBlock"],
};

/** 规范化路由路径（去除尾随斜杠与查询串），确保约束匹配与多语种路由一致。 */
function normalizeRoutePath(route: string): string {
  const clean = route.split(/[?#]/)[0].trim();
  if (!clean || clean === "/") return "/";
  return clean.endsWith("/") ? clean.slice(0, -1) : clean;
}

/** 从路由推导语种、分类 slug 与产品 slug。 */
function extractTargetMeta(target: PagePlanTarget): {
  locale?: string;
  category?: string;
  productSlug?: string;
} {
  const normalized = normalizeRoutePath(target.route);
  const segments = normalized.split("/").filter(Boolean);
  const locale = target.locale ?? segments[0];
  let category = target.category;
  let productSlug = target.productSlug;
  if (!category && segments.length >= 3 && segments[1] === "categories") {
    category = segments[2];
  }
  if (!productSlug && segments.length >= 3 && segments[1] === "products") {
    productSlug = segments[2];
  }
  return { locale, category, productSlug };
}

/**
 * 判断区块类型在当前页面是否受第 1 级“结构硬规则”保护（不可被设计台隐藏或页面计划禁用）：
 * - 所有页面必须保留可达询盘入口（RfqInquiryFormBlock）；
 * - 产品详情页必须保留核验规格表（ProductSpecTableBlock）；
 * - 除分类页外（分类页可由 ProductShowcaseGridBlock 提供唯一 H1），其余页面保留 HeroMetricsBlock 作为唯一 H1 载体。
 */
export function isStructuralHardRuleBlock(
  blockType: string,
  pageType: CompiledPage["pageType"]
): boolean {
  if (blockType === "RfqInquiryFormBlock") return true;
  if (blockType === "ProductSpecTableBlock" && pageType === "product-detail") return true;
  if (blockType === "HeroMetricsBlock" && pageType !== "category-index") return true;
  return false;
}

/**
 * 统一解析单个页面的最终编译计划，强制执行四层优先级：
 * `结构硬规则 (唯一 H1 + 可达询盘入口) > 设计台人工锁定 (Design Studio overrides/hiddenBlocks) > 页面计划 (pageConstraints / pageLayouts / innerPageLayouts) > 编译器默认补齐`。
 */
export function resolveFinalPagePlan(
  target: PagePlanTarget,
  blueprint: TemplateBlueprint
): FinalPagePlan {
  const { locale, category, productSlug } = extractTargetMeta(target);
  const innerKey = resolveInnerPageKey({ pageType: target.pageType, route: target.route });
  const innerLayout =
    target.pageType !== "home"
      ? resolveInnerPageLayout(
          { pageType: target.pageType, route: target.route },
          blueprint.innerPageLayouts
        )
      : undefined;

  const layout = blueprint.pageLayouts.find((item) => item.pageType === target.pageType);
  const defaultSections = DEFAULT_ARTICLE_SECTIONS[target.pageType];
  const layoutSections = layout?.sections.length
    ? [...layout.sections]
    : defaultSections
      ? [...defaultSections]
      : [];

  const studioLocks = collectStudioLockedBlocks(blueprint, target.pageType);

  const matchedScored = matchScopedPageConstraints(blueprint.pageConstraints, {
    pageType: target.pageType,
    route: target.route,
    locale,
    innerKey,
    category,
    productSlug,
  });

  const hasPageConstraints = matchedScored.length > 0;
  const matchedConstraints = matchedScored.map((item) => item.constraint);

  const constraintsByBlockType = new Map<string, ResolvedBlockConstraint>();
  let explicitBlockOrder: string[] | undefined;
  let buyerAction: string | undefined;
  let explicitAllowHeroHoist: boolean | undefined;

  for (const entry of matchedScored) {
    const { constraint, specificity, scopeLabel } = entry;
    if (constraint.blockOrder?.length) {
      explicitBlockOrder = [...constraint.blockOrder];
    }
    if (constraint.buyerAction !== undefined) {
      buyerAction = constraint.buyerAction;
    }
    if (constraint.allowHeroHoist !== undefined) {
      explicitAllowHeroHoist = constraint.allowHeroHoist;
    }
    for (const ruleItem of constraint.constraints) {
      constraintsByBlockType.set(ruleItem.blockType, {
        blockType: ruleItem.blockType,
        rule: ruleItem.rule,
        ...(ruleItem.position !== undefined ? { position: ruleItem.position } : {}),
        ...(ruleItem.reason !== undefined ? { reason: ruleItem.reason } : {}),
        sourceScope: scopeLabel,
        specificity,
      });
    }
  }

  const requiredBlocks = new Set<string>();
  const optionalBlocks = new Set<string>();
  const forbiddenBlocks = new Set<string>();
  const blockPositions = new Map<string, number>();

  for (const [blockType, item] of constraintsByBlockType.entries()) {
    if (item.position !== undefined) {
      blockPositions.set(blockType, item.position);
    }
    if (item.rule === "forbidden") {
      // 第 1 级结构硬规则高于一切，不得禁用核心硬规则区块。
      if (!isStructuralHardRuleBlock(blockType, target.pageType)) {
        forbiddenBlocks.add(blockType);
      }
    } else if (item.rule === "required") {
      requiredBlocks.add(blockType);
    } else {
      optionalBlocks.add(blockType);
    }
  }

  const orderedSections = explicitBlockOrder?.length
    ? explicitBlockOrder
    : innerLayout?.sections?.length
      ? [...innerLayout.sections]
      : [...layoutSections];

  const isBlockForbidden = (
    blockType: string,
    block?: Pick<CompiledBlock, "blockId" | "canonicalKey" | "blockType">,
    slotContext?: { parentBlockId: string; slotName: string }
  ): boolean => {
    // 优先级 1：结构硬规则（唯一 H1 + 可达询盘入口 + 详情页核验规格表）
    if (isStructuralHardRuleBlock(blockType, target.pageType)) {
      return false;
    }
    // 优先级 2：设计台人工锁定（blockOverrides / customBlocks）高于页面计划禁用
    if (block) {
      if (isBlockLockedByStudio(block, locale, blueprint, studioLocks, slotContext)) {
        return false;
      }
    } else if (studioLocks.customBlockTypes.has(blockType)) {
      return false;
    }
    // 优先级 3：页面计划 forbidden 声明
    return forbiddenBlocks.has(blockType);
  };

  // 合并统一 requestedSections：供各页面编译器只读消费（同时过滤已被禁用的区块）。
  const requestedSections = new Set<string>(innerLayout?.sections ?? []);
  for (const blockType of explicitBlockOrder ?? []) {
    requestedSections.add(blockType);
  }
  for (const blockType of requiredBlocks) {
    requestedSections.add(blockType);
  }
  for (const blockType of optionalBlocks) {
    requestedSections.add(blockType);
  }
  for (const blockType of forbiddenBlocks) {
    if (!studioLocks.customBlockTypes.has(blockType)) {
      requestedSections.delete(blockType);
    }
  }

  // 主视觉位次由页面计划控制：显式 allowHeroHoist 优先，其次依据 blockOrder / Hero position 判断；旧蓝图默认保持 true。
  const heroPosition = blockPositions.get("HeroMetricsBlock");
  const heroOrderIndex = explicitBlockOrder?.indexOf("HeroMetricsBlock") ?? -1;
  const allowHeroHoist =
    explicitAllowHeroHoist !== undefined
      ? explicitAllowHeroHoist
      : heroPosition !== undefined && heroPosition > 0
        ? false
        : explicitBlockOrder?.length
          ? heroOrderIndex === 0 || (heroOrderIndex === -1 && explicitBlockOrder[0] === "HeroMetricsBlock")
          : true;

  return {
    pageType: target.pageType,
    route: target.route,
    locale,
    innerKey,
    category,
    productSlug,
    hasPageConstraints,
    matchedConstraints,
    orderedSections,
    hasExplicitBlockOrder: Boolean(explicitBlockOrder?.length),
    constraintsByBlockType,
    requiredBlocks,
    optionalBlocks,
    forbiddenBlocks,
    blockPositions,
    requestedSections,
    studioLocks,
    buyerAction,
    allowHeroHoist,
    innerLayout,
    layoutSections,
    isBlockForbidden,
  };
}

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

/** 判断某类区块是否已被设计台 hiddenBlocks 显式隐藏（用于区分“缺数据”与“人工主动隐藏”）。 */
function isBlockTypeHiddenByStudio(
  blockType: string,
  page: CompiledPage,
  innerKey: string,
  hiddenSet: ReadonlySet<string>
): boolean {
  if (REQUIRED_BLOCK_TYPES.has(blockType)) return false;
  return (
    hiddenSet.has(blockType) ||
    hiddenSet.has(`${page.pageType}:${blockType}`) ||
    hiddenSet.has(`${innerKey}:${blockType}`)
  );
}

/** 过滤页面顶层物化区块及双层槽位子区块中的隐藏项与页面计划禁用项，同时保留含必备子区块的容器。 */
function filterHiddenAndForbiddenPageBlocksAndSlots(
  page: CompiledPage,
  plan: FinalPagePlan
): void {
  const hiddenSet = plan.studioLocks.hiddenKeys;
  const hasHidden = hiddenSet.size > 0;
  const hasForbidden = plan.forbiddenBlocks.size > 0;
  if (!hasHidden && !hasForbidden) return;

  const nextBlocks: CompiledBlock[] = [];
  for (const block of page.blocks) {
    const containsRequired =
      Boolean(block.slots) &&
      flattenPageBlocks([block]).some((b) => REQUIRED_BLOCK_TYPES.has(b.blockType));
    if (
      !containsRequired &&
      ((hasHidden && isBlockHidden(block, page, plan.innerKey, hiddenSet)) ||
        (hasForbidden && plan.isBlockForbidden(block.blockType, block)))
    ) {
      continue;
    }

    if (block.slots) {
      const parentCanonical =
        block.canonicalKey ?? deriveCanonicalBlockKey(block.blockId, page.locale);
      const nextSlots: NonNullable<CompiledBlock["slots"]> = {};
      for (const [slotName, children] of Object.entries(block.slots)) {
        const visibleChildren = children.filter((child) => {
          const hidden =
            hasHidden &&
            isBlockHidden(child, page, plan.innerKey, hiddenSet, {
              parentBlockId: block.blockId,
              parentCanonical,
              slotName,
            });
          const forbidden =
            hasForbidden &&
            plan.isBlockForbidden(child.blockType, child, {
              parentBlockId: block.blockId,
              slotName,
            });
          return !hidden && !forbidden;
        });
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

/** 按最终页面计划的区块顺序与显隐/禁用规则整理页面基础区块（在 customBlocks 物化前运行）。 */
export function orderAndFilterPageBlocks(
  pages: CompiledPage[],
  blueprint: TemplateBlueprint,
  industry: IndustryKind
) {
  const defaultV2Key = DEFAULT_HOME_TEMPLATE_BLOCKS.join(",");
  const defaultSectionsKey = REGISTERED_CORE_BLOCKS.join(",");
  const bespokeDesign = Boolean(
    blueprint.designTokens.headerLayout ||
      blueprint.designTokens.surfaceMood ||
      blueprint.innerPageLayouts
  );

  for (const page of pages) {
    const plan = resolveFinalPagePlan(
      { pageType: page.pageType, route: page.route, locale: page.locale },
      blueprint
    );
    const effectiveSections = plan.layoutSections;
    if (!effectiveSections.length)
      throw new Error(`缺少页面布局：${page.pageType}`);

    const layoutKey = effectiveSections.join(",");
    const innerLayout = plan.innerLayout;
    const innerKey = plan.innerKey;

    if (plan.hasPageConstraints) {
      // 显式页面计划生效：按“结构硬规则 > 设计台锁定 > 页面计划 > 编译器默认补齐”过滤禁用块并按计划排布。
      if (plan.forbiddenBlocks.size > 0) {
        page.blocks = page.blocks.filter(
          (block) => !plan.isBlockForbidden(block.blockType, block)
        );
      }
      if (plan.studioLocks.hiddenKeys.size > 0) {
        page.blocks = page.blocks.filter(
          (block) => !isBlockHidden(block, page, innerKey, plan.studioLocks.hiddenKeys)
        );
      }

      const orderList = plan.orderedSections;
      const orderMap = new Map(orderList.map((name, index) => [name, index]));
      const rfqRank =
        plan.blockPositions.get("RfqInquiryFormBlock") ??
        orderMap.get("RfqInquiryFormBlock") ??
        orderList.length + 10;
      const originalIndex = new Map(page.blocks.map((b, i) => [b.blockId, i]));

      const rank = (block: CompiledBlock) => {
        const explicitPos = plan.blockPositions.get(block.blockType);
        if (explicitPos !== undefined) {
          return explicitPos - 0.0001;
        }
        const direct = orderMap.get(block.blockType);
        if (direct !== undefined) {
          return direct;
        }
        if (block.blockType === "HeroMetricsBlock" && plan.allowHeroHoist) {
          return -1;
        }
        if (block.blockType === "RfqInquiryFormBlock") {
          return rfqRank;
        }
        return (
          Math.max(0, rfqRank - 0.5) +
          (originalIndex.get(block.blockId) ?? 0) * 0.001
        );
      };
      page.blocks.sort((a, b) => rank(a) - rank(b));

      if (plan.forbiddenBlocks.size > 0) {
        page.forbiddenBlocks = [...plan.forbiddenBlocks].sort();
      }
      if (!plan.allowHeroHoist) {
        page.heroHoistDisabled = true;
      }
      continue;
    }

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
    const hiddenSet = plan.studioLocks.hiddenKeys;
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

/** 为最终页面（含 customBlocks 与双层槽位子区块）过滤隐藏/禁用项、按页面计划控制首屏位置、记录必需区块缺数据诊断并套用表现层默认版式。 */
export function applyPageBlockPresentations(
  pages: CompiledPage[],
  blueprint: TemplateBlueprint,
  industry: IndustryKind,
  eyebrowsOverride?: Record<string, string>
) {
  for (const page of pages) {
    const plan = resolveFinalPagePlan(
      { pageType: page.pageType, route: page.route, locale: page.locale },
      blueprint
    );
    const innerLayout = plan.innerLayout;
    const innerKey = plan.innerKey;

    filterHiddenAndForbiddenPageBlocksAndSlots(page, plan);

    if (plan.allowHeroHoist) {
      const heroIdx = page.blocks.findIndex((b) => b.blockType === "HeroMetricsBlock");
      if (heroIdx > 0) {
        const [hero] = page.blocks.splice(heroIdx, 1);
        page.blocks.unshift(hero);
      }
    }

    if (plan.hasPageConstraints && plan.requiredBlocks.size > 0) {
      const renderedTypes = new Set(flattenPageBlocks(page.blocks).map((b) => b.blockType));
      const diagnostics: PagePlanDiagnostic[] = [];
      for (const reqType of plan.requiredBlocks) {
        if (renderedTypes.has(reqType)) continue;
        // 若由设计台人工锁定隐藏（优先级第 2 层 > 页面计划第 3 层），不视为档案缺数据。
        if (isBlockTypeHiddenByStudio(reqType, page, innerKey, plan.studioLocks.hiddenKeys)) {
          continue;
        }
        const meta = plan.constraintsByBlockType.get(reqType);
        const isHardRule = isStructuralHardRuleBlock(reqType, page.pageType);
        diagnostics.push({
          blockType: reqType,
          rule: "required",
          status: isHardRule ? "blocked" : "degraded",
          reason: meta?.reason
            ? `必需区块 ${reqType} 因档案数据缺失未能渲染，已显式${isHardRule ? "阻断" : "降级"}（约束说明：${meta.reason}）`
            : `必需区块 ${reqType} 因档案数据缺失未能渲染，已显式${isHardRule ? "阻断" : "降级"}`,
          ...(meta?.sourceScope ? { sourceScope: meta.sourceScope } : {}),
        });
      }
      if (diagnostics.length > 0) {
        page.planDiagnostics = diagnostics;
      }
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
