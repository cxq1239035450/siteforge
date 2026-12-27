import type { CompiledBlock, CompiledPage } from "@siteforge/contracts";
import { resolveInnerPageLayout } from "../presentation";
import { joinDistinct, toBlockImage } from "../shared";
import type { PageCompiler } from "../registry";

/** 关于页：企业优势、工厂证明、流程与合作品牌；定制架构站点增加实景首屏与制造叙事区。 */
export const aboutPage: PageCompiler = {
  pageType: "about",
  compile(ctx) {
    const {
      dossier,
      blueprint,
      baseDomain,
      partnerBrands,
      industryPages,
      buildAlternates,
      locale,
      ui,
      brand,
      registeredName,
      orgSchema,
      catalogHref,
      profileSummary,
      methodologyText,
      factoryGallery,
      factoryMetrics,
      makeRfqBlock,
      makeFactoryBlock,
      makeHighlightsBlock,
      makeProcessBlock,
      makeCaseStudiesBlock,
      makeResourceDownloadsBlock,
      makeTestimonialsBlock,
      makeMediaStoryBlock,
    } = ctx;
    const innerLayout = resolveInnerPageLayout(
      { pageType: "about", route: `/${locale}/about` },
      blueprint.innerPageLayouts
    );
    const requestedSections = new Set(innerLayout?.sections ?? []);
    const bespoke = Boolean(
      blueprint.designTokens.headerLayout ||
        blueprint.designTokens.surfaceMood ||
        innerLayout
    );
    const aboutHeroImage =
      factoryGallery[0] ?? toBlockImage(dossier.heroMedia, locale, brand);
    const aboutBadge =
      dossier.foundedYear
        ? (locale === "zh"
            ? `创立于 ${dossier.foundedYear}`
            : locale === "vi"
              ? `Thành lập ${dossier.foundedYear}`
              : `Est. ${dossier.foundedYear}`)
        : dossier.trustSignals.certifications[0] ?? brand;

    const aboutHeroBlocks: CompiledBlock[] = bespoke
      ? [
          {
            blockId: `about-${locale}-hero`,
            blockType: "HeroMetricsBlock",
            props: {
              badge: aboutBadge,
              headline: joinDistinct([brand, ui.about], " — "),
              subheadline:
                profileSummary ||
                methodologyText ||
                registeredName ||
                brand,
              primaryCtaLabel: ui.requestQuote,
              primaryCtaHref: `/${locale}/contact`,
              ...(dossier.categories.length
                ? {
                    secondaryCtaLabel: ui.viewCatalog,
                    secondaryCtaHref: catalogHref(locale),
                  }
                : {}),
              ...(aboutHeroImage ? { heroImage: aboutHeroImage } : {}),
              metrics: factoryMetrics.slice(0, 4),
            },
            sourceFactRefs: ["brandName", "trustSignals.factoryMetrics"],
          },
        ]
      : [];

    const pages: CompiledPage[] = [];
    pages.push({
      route: `/${locale}/about`,
      locale,
      pageType: "about",
      title: `${ui.about} | ${brand}`,
      description: joinDistinct(
        [registeredName || brand, dossier.trustSignals.certifications.join(", ")],
        " — "
      ),
      canonicalUrl: `${baseDomain}/${locale}/about`,
      alternates: buildAlternates("/about"),
      blocks: [
        ...aboutHeroBlocks,
        ...(bespoke ? makeMediaStoryBlock(`about-${locale}`) : []),
        ...makeHighlightsBlock(`about-${locale}`),
        makeFactoryBlock(`about-${locale}`),
        // 工艺流程已有独立的定制专题页时，关于页不再重复展示；若内页版式显式编排则按需输出。
        ...(industryPages.includes("customization") && !requestedSections.has("ProcessTimelineBlock")
          ? []
          : makeProcessBlock(`about-${locale}`)),
        ...(requestedSections.has("CaseStudiesBlock") ? makeCaseStudiesBlock(`about-${locale}`) : []),
        ...(requestedSections.has("ResourceDownloadsBlock") ? makeResourceDownloadsBlock(`about-${locale}`) : []),
        ...(requestedSections.has("TestimonialsBlock") ? makeTestimonialsBlock(`about-${locale}`) : []),
        ...(partnerBrands.length > 0
          ? [
              {
                blockId: `about-${locale}-brands`,
                blockType: "BrandLogoWallBlock",
                props: {
                  heading: ui.brandsHeading,
                  brands: partnerBrands,
                  certifications: dossier.trustSignals.certifications,
                  regions: dossier.trustSignals.clientRegions,
                },
                sourceFactRefs: ["partnerBrands"],
              },
            ]
          : []),
        makeRfqBlock(`about-${locale}`),
      ],
      jsonLdGraph: [orgSchema],
    });
    return pages;
  },
};
