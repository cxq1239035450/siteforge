import type { CompiledBlock, CompiledPage } from "@siteforge/contracts";
import { INDUSTRY_PAGE_SLUGS, collectTopicGroups, industryPageCopy, qualitySteps, samplingSteps, topicFaqs, topicProductLinks } from "../../industry-pages";
import { pickLocalized } from "../shared";
import type { PageCompiler } from "../registry";

/** 行业专题页：按行业方案逐个生成专题。 */
export const industryFeaturePage: PageCompiler = {
  pageType: "industry-feature",
  compile(ctx) {
    const { dossier, baseDomain, industry, processSteps, industryPages, catalogHref, buildAlternates, locale, ui, brand, makeRfqBlock, factoryGallery, factoryMetrics, makeFactoryBlock, makeHighlightsBlock } = ctx;
    const pages: CompiledPage[] = [];
    for (const kind of industryPages) {
      const copy = industryPageCopy(kind, industry, locale);
      const slug = INDUSTRY_PAGE_SLUGS[kind];
      const route = `/${locale}/${slug}`;
      const id = `industry-${slug}-${locale}`;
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
          ...(kind === "capability" && factoryGallery[0] ? { heroImage: factoryGallery[0] } : {}),
          metrics: kind === "capability" ? factoryMetrics.slice(0, 4) : [],
        },
        sourceFactRefs: ["brandName", ...(kind === "capability" ? ["trustSignals.factoryMetrics"] : [])],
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
        if (kind === "fabrics-craft") blocks.push(...makeHighlightsBlock(id));
      } else if (kind === "customization") {
        blocks.push(...stepsBlock(processSteps, copy.title));
      } else if (kind === "sampling") {
        blocks.push(...stepsBlock(samplingSteps(dossier), copy.title));
      } else if (kind === "capability") {
        blocks.push(...makeHighlightsBlock(id), makeFactoryBlock(id));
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
