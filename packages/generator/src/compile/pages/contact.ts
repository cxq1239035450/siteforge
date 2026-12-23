import type { CompiledPage } from "@siteforge/contracts";
import { joinDistinct } from "../shared";
import type { PageCompiler } from "../registry";

/** 联系页：询盘表单与工厂地址。 */
export const contactPage: PageCompiler = {
  pageType: "contact",
  compile(ctx) {
    const { dossier, baseDomain, buildAlternates, locale, ui, brand, orgSchema, makeRfqBlock, makeFactoryBlock } = ctx;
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
        makeRfqBlock(`contact-${locale}`),
        makeFactoryBlock(`contact-${locale}`),
      ],
      jsonLdGraph: [orgSchema],
    });
    return pages;
  },
};
