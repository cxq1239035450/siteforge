import type { CompiledBlock, CompiledPage } from "@siteforge/contracts";
import { resolveInnerPageLayout } from "../presentation";
import { joinDistinct, toBlockImage } from "../shared";
import type { PageCompiler } from "../registry";

/** 联系页：询盘表单与工厂地址；若内页版式编排了额外区块则按核验资料补充。 */
export const contactPage: PageCompiler = {
  pageType: "contact",
  compile(ctx) {
    const {
      dossier,
      blueprint,
      baseDomain,
      buildAlternates,
      locale,
      ui,
      brand,
      orgSchema,
      factoryGallery,
      factoryMetrics,
      makeRfqBlock,
      makeFactoryBlock,
      makeProcessBlock,
      makeResourceDownloadsBlock,
    } = ctx;
    const innerLayout = resolveInnerPageLayout(
      { pageType: "contact", route: `/${locale}/contact` },
      blueprint.innerPageLayouts
    );
    const requestedSections = new Set(innerLayout?.sections ?? []);
    const contactHeroImage =
      factoryGallery[0] ?? toBlockImage(dossier.heroMedia, locale, brand);
    const heroBlocks: CompiledBlock[] = requestedSections.has("HeroMetricsBlock")
      ? [
          {
            blockId: `contact-${locale}-hero`,
            blockType: "HeroMetricsBlock",
            props: {
              badge: brand,
              headline: ui.inquiryHeading,
              subheadline: ui.inquirySubheading,
              primaryCtaLabel: ui.requestQuote,
              primaryCtaHref: "#rfq",
              ...(contactHeroImage ? { heroImage: contactHeroImage } : {}),
              metrics: factoryMetrics.slice(0, 3),
            },
            sourceFactRefs: ["brandName", "contact.email"],
          },
        ]
      : [];

    const pages: CompiledPage[] = [];
    pages.push({
      route: `/${locale}/contact`,
      locale,
      pageType: "contact",
      title: `${ui.contact} | ${brand}`,
      description: [
        ui.inquirySubheading,
        joinDistinct([dossier.contact.email, dossier.contact.phone], " / "),
      ]
        .filter(Boolean)
        .join(" "),
      canonicalUrl: `${baseDomain}/${locale}/contact`,
      alternates: buildAlternates("/contact"),
      blocks: [
        ...heroBlocks,
        makeRfqBlock(`contact-${locale}`),
        makeFactoryBlock(`contact-${locale}`),
        ...(requestedSections.has("ProcessTimelineBlock")
          ? makeProcessBlock(`contact-${locale}`)
          : []),
        ...(requestedSections.has("ResourceDownloadsBlock")
          ? makeResourceDownloadsBlock(`contact-${locale}`)
          : []),
      ],
      jsonLdGraph: [orgSchema],
    });
    return pages;
  },
};
