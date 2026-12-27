import type { CompiledBlock, CompiledPage } from "@siteforge/contracts";
import { INDUSTRY_PAGE_SLUGS, collectTopicGroups, industryPageCopy, qualitySteps, samplingSteps, topicFaqs, topicProductLinks } from "../../industry-pages";
import { resolveInnerPageLayout } from "../presentation";
import { pickLocalized, toBlockImage } from "../shared";
import type { PageCompiler } from "../registry";

/** 行业专题页：按行业方案逐个生成专题；定制架构站点自动配置核验实景头图与深度专题区块。 */
export const industryFeaturePage: PageCompiler = {
  pageType: "industry-feature",
  compile(ctx) {
    const {
      dossier,
      blueprint,
      baseDomain,
      industry,
      processSteps,
      industryPages,
      catalogHref,
      buildAlternates,
      locale,
      ui,
      brand,
      makeRfqBlock,
      factoryGallery,
      factoryMetrics,
      makeFactoryBlock,
      makeHighlightsBlock,
      makeCaseStudiesBlock,
      makeResourceDownloadsBlock,
      makeTestimonialsBlock,
      makeMediaStoryBlock,
    } = ctx;
    const bespoke = Boolean(
      blueprint.designTokens.headerLayout ||
        blueprint.designTokens.surfaceMood ||
        blueprint.innerPageLayouts
    );
    const isRaster = <T extends { src: string; alt: string; width: number; height: number }>(
      img: T | undefined
    ): img is T =>
      Boolean(img && !/\.svg(?:[?#]|$)/i.test(img.src));

    const heroPhotoFallback = toBlockImage(dossier.heroMedia, locale, brand);
    const storyPhoto = toBlockImage(dossier.stories?.[0]?.image, locale, brand);
    const casePhoto = toBlockImage(dossier.caseStudies?.[0]?.image, locale, brand);
    const productPhoto = toBlockImage(
      dossier.products.flatMap((p) => p.mediaAssets)[0],
      locale,
      brand
    );

    const resolveTopicHeroImage = (kind: (typeof industryPages)[number]) => {
      if (!bespoke) {
        return kind === "capability" && factoryGallery[0] ? factoryGallery[0] : undefined;
      }
      const candidates =
        kind === "capability"
          ? [factoryGallery[0], heroPhotoFallback, productPhoto]
          : kind === "quality"
            ? [factoryGallery[1], factoryGallery[0], heroPhotoFallback]
            : kind === "applications"
              ? [casePhoto, heroPhotoFallback, productPhoto, factoryGallery[0]]
              : kind === "fabrics-craft"
                ? [storyPhoto, productPhoto, heroPhotoFallback, factoryGallery[0]]
                : [factoryGallery[0], storyPhoto, heroPhotoFallback, productPhoto];
      return candidates.find(isRaster) ?? candidates.find(Boolean);
    };

    const pages: CompiledPage[] = [];
    for (const kind of industryPages) {
      const copy = industryPageCopy(kind, industry, locale);
      const slug = INDUSTRY_PAGE_SLUGS[kind];
      const route = `/${locale}/${slug}`;
      const id = `industry-${slug}-${locale}`;
      const innerLayout = resolveInnerPageLayout(
        { pageType: "industry-feature", route },
        blueprint.innerPageLayouts
      );
      const requestedSections = new Set(innerLayout?.sections ?? []);
      const topicHeroImage = resolveTopicHeroImage(kind);
      const showHeroMetrics = kind === "capability" || (bespoke && kind === "quality");
      const blocks: CompiledBlock[] = [{
        blockId: `${id}-hero`,
        blockType: "HeroMetricsBlock",
        props: {
          badge: brand,
          headline: copy.title,
          subheadline: copy.intro,
          primaryCtaLabel: ui.requestQuote,
          primaryCtaHref: `/${locale}/contact`,
          ...(dossier.categories.length ? { secondaryCtaLabel: ui.viewCatalog, secondaryCtaHref: catalogHref(locale) } : {}),
          ...(topicHeroImage ? { heroImage: topicHeroImage } : {}),
          metrics: showHeroMetrics ? factoryMetrics.slice(0, 4) : [],
        },
        sourceFactRefs: ["brandName", ...(showHeroMetrics ? ["trustSignals.factoryMetrics"] : [])],
      }];
      const stepsBlock = (steps: typeof processSteps, heading: string): CompiledBlock[] => steps.length ? [{
        blockId: `${id}-process`,
        blockType: "ProcessTimelineBlock",
        props: {
          heading,
          steps: steps.map((s, idx) => ({
            stepNumber: String(idx + 1).padStart(2, "0"),
            title: pickLocalized(s.title, locale),
            description: pickLocalized(s.description, locale),
            verifiedSource: s.verifiedSource,
          })),
        },
        sourceFactRefs: ["processSteps"],
      }] : [];
      const faqItems = kind === "sampling" || kind === "customization"
        ? topicFaqs(dossier, kind).slice(0, 12).map((f, i) => ({
            id: `${id}-faq-${i + 1}`,
            question: pickLocalized(f.question, locale),
            answer: pickLocalized(f.answer, locale),
          })).filter((f) => f.question && f.answer)
        : [];
      if (kind === "applications" || kind === "fabrics-craft") {
        const groups = collectTopicGroups(dossier, kind, locale);
        blocks.push({
          blockId: `${id}-topics`,
          blockType: "TopicIndexBlock",
          props: {
            heading: copy.title,
            countLabel: ui.unitVerified,
            items: groups.map((g) => ({
              name: g.name,
              ...(g.note ? { note: g.note } : {}),
              productCount: g.products.length,
              products: topicProductLinks(g.products, locale),
              ...(g.verifiedSource ? { verifiedSource: g.verifiedSource } : {}),
            })),
          },
          sourceFactRefs: [kind === "applications" ? "products[].applications" : "products[].attributes"],
        });
        if (bespoke && kind === "applications") {
          blocks.push(...makeCaseStudiesBlock(id));
        }
        if (kind === "fabrics-craft") {
          if (bespoke) blocks.push(...makeMediaStoryBlock(id));
          blocks.push(...makeHighlightsBlock(id));
        }
      } else if (kind === "customization") {
        blocks.push(...stepsBlock(processSteps, copy.title));
      } else if (kind === "sampling") {
        blocks.push(...stepsBlock(samplingSteps(dossier), copy.title));
      } else if (kind === "capability") {
        blocks.push(...makeHighlightsBlock(id), makeFactoryBlock(id));
        if (bespoke) {
          blocks.push(...stepsBlock(processSteps, ui.processHeading), ...makeResourceDownloadsBlock(id));
        }
      } else if (kind === "quality") {
        if (dossier.trustSignals.certifications.length) {
          blocks.push({
            blockId: `${id}-certifications`,
            blockType: "BrandLogoWallBlock",
            props: {
              heading: copy.title,
              brands: [],
              certifications: dossier.trustSignals.certifications,
              regions: dossier.trustSignals.clientRegions,
            },
            sourceFactRefs: ["trustSignals.certifications"],
          });
        }
        blocks.push(...stepsBlock(qualitySteps(dossier), ui.processHeading), makeFactoryBlock(id));
        if (bespoke) {
          blocks.push(...makeResourceDownloadsBlock(id));
        }
      }
      if (requestedSections.size > 0) {
        const hasType = (type: string) => blocks.some((b) => b.blockType === type);
        if (requestedSections.has("CaseStudiesBlock") && !hasType("CaseStudiesBlock")) {
          blocks.push(...makeCaseStudiesBlock(id));
        }
        if (requestedSections.has("MediaStoryBlock") && !hasType("MediaStoryBlock")) {
          blocks.push(...makeMediaStoryBlock(id));
        }
        if (requestedSections.has("ResourceDownloadsBlock") && !hasType("ResourceDownloadsBlock")) {
          blocks.push(...makeResourceDownloadsBlock(id));
        }
        if (requestedSections.has("TestimonialsBlock") && !hasType("TestimonialsBlock")) {
          blocks.push(...makeTestimonialsBlock(id));
        }
      }
      if (faqItems.length) {
        blocks.push({
          blockId: `${id}-faq`,
          blockType: "BuyerFaqAccordionBlock",
          props: { heading: ui.faqHeading, groupName: `${id}-faq`, items: faqItems },
          sourceFactRefs: ["products[].faqs"],
        });
      }
      blocks.push(makeRfqBlock(id));
      pages.push({
        route,
        locale,
        pageType: "industry-feature",
        title: `${copy.title} | ${brand}`,
        description: `${copy.intro} — ${brand}`,
        canonicalUrl: `${baseDomain}${route}`,
        alternates: buildAlternates(`/${slug}`),
        blocks,
        jsonLdGraph: [
          {
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: [
              { "@type": "ListItem", position: 1, name: ui.home, item: `${baseDomain}/${locale}` },
              { "@type": "ListItem", position: 2, name: copy.nav, item: `${baseDomain}${route}` },
            ],
          },
          ...(faqItems.length ? [{
            "@context": "https://schema.org",
            "@type": "FAQPage",
            mainEntity: faqItems.map((f) => ({
              "@type": "Question",
              name: f.question,
              acceptedAnswer: { "@type": "Answer", text: f.answer },
            })),
          }] : []),
        ],
      });
    }
    return pages;
  },
};
