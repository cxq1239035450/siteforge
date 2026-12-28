import type {
  CompiledBlock,
  CompiledPage,
  IndustryKind,
  ProductEntity,
} from "@siteforge/contracts";
import { resolveFinalPagePlan, type FinalPagePlan } from "../layout";
import { pickLocalized, joinDistinct, buildComparisonBlock, toBlockImage } from "../shared";
import type { PageCompiler } from "../registry";

const NON_COMPARISON_ACTION_RE =
  /lookbook|sample|sampling|gallery|editorial|showcase-only|inquiry-only|画册|看样|询样|图册/i;
const COMPARISON_ACTION_RE =
  /compar|select|spec|filter|matrix|benchmark|选型|对比|筛选|参数/i;

/** 判断分类内是否至少有 2 款产品共享至少 1 个带值的可比规格键，作为插入参数对比表的数据前提。 */
export function hasComparableSpecFields(products: readonly ProductEntity[]): boolean {
  if (products.length < 2) return false;
  const keyCounts = new Map<string, number>();
  for (const product of products) {
    const seenKeys = new Set<string>();
    for (const spec of product.specs) {
      if (!spec.value.trim()) continue;
      const normKey = spec.key.trim().toLowerCase();
      if (!normKey || seenKeys.has(normKey)) continue;
      seenKeys.add(normKey);
      const nextCount = (keyCounts.get(normKey) ?? 0) + 1;
      if (nextCount >= 2) return true;
      keyCounts.set(normKey, nextCount);
    }
  }
  return false;
}

/** 判断当前分类页的买家行动目的与页面计划是否支持展示参数对比表。 */
function doesPagePurposeSupportComparison(
  plan: FinalPagePlan,
  industry: IndustryKind
): boolean {
  const constraint = plan.constraintsByBlockType.get("ComparisonMatrixBlock");
  if (constraint?.rule === "required") return true;
  if (plan.buyerAction) {
    if (COMPARISON_ACTION_RE.test(plan.buyerAction)) return true;
    if (NON_COMPARISON_ACTION_RE.test(plan.buyerAction)) {
      return plan.hasExplicitBlockOrder && plan.orderedSections.includes("ComparisonMatrixBlock");
    }
  }
  if (
    constraint?.rule === "optional" ||
    (plan.hasExplicitBlockOrder && plan.orderedSections.includes("ComparisonMatrixBlock"))
  ) {
    return true;
  }
  return industry !== "apparel";
}

/** 分类页：每个产品系列一页，按最终页面计划支持画册/选型/方案等多形态布局与可选参数对比表。 */
export const categoryPage: PageCompiler = {
  pageType: "category-index",
  compile(ctx) {
    const {
      dossier,
      blueprint,
      baseDomain,
      industry,
      categoryCounts,
      buildAlternates,
      locale,
      ui,
      brand,
      makeRfqBlock,
      makeFactoryBlock,
      makeHighlightsBlock,
      makeProcessBlock,
      makeResourceDownloadsBlock,
      makeCaseStudiesBlock,
      makeMediaStoryBlock,
      makeTestimonialsBlock,
      buildShowcaseBlock,
      deduplicateFaqEntries,
    } = ctx;
    const pages: CompiledPage[] = [];
    for (const cat of dossier.categories) {
      const catName = pickLocalized(cat.names, locale, cat.slug);
      const catProducts = dossier.products.filter(
        (p) => p.categorySlug === cat.slug
      );
      const suffix = `/categories/${cat.slug}`;
      const route = `/${locale}${suffix}`;
      const plan = resolveFinalPagePlan(
        {
          pageType: "category-index",
          route,
          locale,
          category: cat.slug,
        },
        blueprint
      );
      const requestedSections = plan.requestedSections;

      const siblingCategories =
        dossier.categories.length > 1
          ? dossier.categories.map((sibling) => ({
              name: pickLocalized(sibling.names, locale, sibling.slug),
              href: `/${locale}/categories/${sibling.slug}`,
              count: categoryCounts.get(sibling.slug) ?? 0,
              active: sibling.slug === cat.slug,
            }))
          : undefined;

      const catWithSpecs = catProducts.filter((p) => p.specs.length > 0);
      const catCoverAsset = catProducts.flatMap((p) => p.mediaAssets)[0];
      const catHeroImage = toBlockImage(catCoverAsset, locale, catName);
      const heroBlockId = `cat-${cat.slug}-${locale}-hero`;
      const catHeroBlocks: CompiledBlock[] =
        requestedSections.has("HeroMetricsBlock") &&
        !plan.isBlockForbidden("HeroMetricsBlock", {
          blockId: heroBlockId,
          blockType: "HeroMetricsBlock",
        })
          ? [
              {
                blockId: heroBlockId,
                blockType: "HeroMetricsBlock",
                props: {
                  badge: ui.eyebrows.CategoryMatrixBlock,
                  headline: catName,
                  subheadline:
                    pickLocalized(cat.descriptions, locale) || ui.showcaseSubheading,
                  primaryCtaLabel: ui.requestQuote,
                  primaryCtaHref: `/${locale}/contact`,
                  ...(catHeroImage ? { heroImage: catHeroImage } : {}),
                  metrics: [
                    {
                      label: ui.unitVerified,
                      value: String(catProducts.length),
                      verifiedSource: "dossier.json#categories",
                    },
                  ],
                },
                sourceFactRefs: ["categories", "products"],
              },
            ]
          : [];

      const showcaseBlockId = `cat-${cat.slug}-${locale}-showcase`;
      const catShowcaseBlocks: CompiledBlock[] = !plan.isBlockForbidden(
        "ProductShowcaseGridBlock",
        {
          blockId: showcaseBlockId,
          blockType: "ProductShowcaseGridBlock",
        }
      )
        ? buildShowcaseBlock(
            showcaseBlockId,
            catProducts,
            catName,
            pickLocalized(cat.descriptions, locale) || ui.showcaseSubheading,
            {
              eyebrow: ui.eyebrows.CategoryMatrixBlock,
              ...(siblingCategories ? { siblingCategories } : {}),
            }
          )
        : [];

      const matrixBlockId = `cat-${cat.slug}-${locale}-matrix`;
      const comparisonForbidden = plan.isBlockForbidden("ComparisonMatrixBlock", {
        blockId: matrixBlockId,
        blockType: "ComparisonMatrixBlock",
      });
      const comparisonExplicitlyRequired = plan.requiredBlocks.has(
        "ComparisonMatrixBlock"
      );
      const shouldIncludeComparison = comparisonForbidden
        ? false
        : plan.hasPageConstraints
          ? comparisonExplicitlyRequired
            ? catWithSpecs.length > 0
            : hasComparableSpecFields(catProducts) &&
              doesPagePurposeSupportComparison(plan, industry)
          : catWithSpecs.length > 0;

      const catComparisonBlocks: CompiledBlock[] = shouldIncludeComparison
        ? [
            buildComparisonBlock(
              matrixBlockId,
              catWithSpecs,
              locale,
              `${catName} — ${ui.comparisonHeading}`,
              dossier.categories
            ),
          ]
        : [];

      const catFaqs = requestedSections.has("BuyerFaqAccordionBlock")
        ? deduplicateFaqEntries(
            catProducts.flatMap((p) =>
              p.faqs.map((f, idx) => ({
                id: `cat-${cat.slug}-${p.slug}-faq-${idx + 1}`,
                question: pickLocalized(f.question, locale),
                answer: pickLocalized(f.answer, locale),
              }))
            ),
            6
          )
        : [];

      const catBlocks: CompiledBlock[] = [
        ...catHeroBlocks,
        ...catShowcaseBlocks,
        ...catComparisonBlocks,
        ...(requestedSections.has("FeatureHighlightsBlock") &&
        !plan.isBlockForbidden("FeatureHighlightsBlock")
          ? makeHighlightsBlock(`cat-${cat.slug}-${locale}`, 4)
          : []),
        ...(requestedSections.has("CaseStudiesBlock") &&
        !plan.isBlockForbidden("CaseStudiesBlock")
          ? makeCaseStudiesBlock(`cat-${cat.slug}-${locale}`)
          : []),
        ...(requestedSections.has("ResourceDownloadsBlock") &&
        !plan.isBlockForbidden("ResourceDownloadsBlock")
          ? makeResourceDownloadsBlock(`cat-${cat.slug}-${locale}`)
          : []),
        ...(requestedSections.has("ProcessTimelineBlock") &&
        !plan.isBlockForbidden("ProcessTimelineBlock")
          ? makeProcessBlock(`cat-${cat.slug}-${locale}`)
          : []),
        ...(requestedSections.has("FactoryProofGalleryBlock") &&
        !plan.isBlockForbidden("FactoryProofGalleryBlock")
          ? [makeFactoryBlock(`cat-${cat.slug}-${locale}`)]
          : []),
        ...(requestedSections.has("MediaStoryBlock") &&
        !plan.isBlockForbidden("MediaStoryBlock")
          ? makeMediaStoryBlock(`cat-${cat.slug}-${locale}`)
          : []),
        ...(requestedSections.has("TestimonialsBlock") &&
        !plan.isBlockForbidden("TestimonialsBlock")
          ? makeTestimonialsBlock(`cat-${cat.slug}-${locale}`)
          : []),
        ...(catFaqs.length > 0 && !plan.isBlockForbidden("BuyerFaqAccordionBlock")
          ? [
              {
                blockId: `cat-${cat.slug}-${locale}-faq`,
                blockType: "BuyerFaqAccordionBlock",
                props: {
                  heading: ui.faqHeading,
                  groupName: `cat-faq-${cat.slug}-${locale}`,
                  items: catFaqs,
                },
                sourceFactRefs: ["products[].faqs"],
              },
            ]
          : []),
        makeRfqBlock(`cat-${cat.slug}-${locale}`),
      ];

      pages.push({
        route,
        locale,
        pageType: "category-index",
        title: `${catName} | ${brand}`,
        description: joinDistinct(
          [
            catName,
            brand,
            pickLocalized(cat.descriptions, locale) ||
              catProducts
                .slice(0, 3)
                .map((product) => pickLocalized(product.names, locale))
                .join(" / "),
          ],
          " · "
        ),
        canonicalUrl: `${baseDomain}/${locale}${suffix}`,
        alternates: buildAlternates(suffix),
        blocks: catBlocks,
        jsonLdGraph: [
          {
            "@context": "https://schema.org",
            "@type": "CollectionPage",
            name: catName,
            url: `${baseDomain}/${locale}${suffix}`,
          },
          {
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: [
              {
                "@type": "ListItem",
                position: 1,
                name: ui.home,
                item: `${baseDomain}/${locale}`,
              },
              {
                "@type": "ListItem",
                position: 2,
                name: catName,
                item: `${baseDomain}/${locale}${suffix}`,
              },
            ],
          },
        ],
      });
    }
    return pages;
  },
};
