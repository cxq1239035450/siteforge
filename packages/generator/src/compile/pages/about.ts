import type { CompiledPage } from "@siteforge/contracts";
import { joinDistinct } from "../shared";
import type { PageCompiler } from "../registry";

/** 关于页：企业优势、工厂证明、流程与合作品牌。 */
export const aboutPage: PageCompiler = {
  pageType: "about",
  compile(ctx) {
    const { dossier, baseDomain, partnerBrands, industryPages, buildAlternates, locale, ui, brand, registeredName, orgSchema, makeRfqBlock, makeFactoryBlock, makeHighlightsBlock, makeProcessBlock } = ctx;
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
        ...makeHighlightsBlock(`about-${locale}`),
        makeFactoryBlock(`about-${locale}`),
        // 工艺流程已有独立的定制专题页时，关于页不再重复展示。
        ...(industryPages.includes("customization") ? [] : makeProcessBlock(`about-${locale}`)),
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
