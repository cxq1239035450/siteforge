import type { CompiledPage } from "@siteforge/contracts";
import { pickLocalized } from "../shared";
import type { PageCompiler } from "../registry";

/** FAQ 页：有产品问答且结构层启用时生成。 */
export const faqPage: PageCompiler = {
  pageType: "faq",
  compile(ctx) {
    const { dossier, baseDomain, faqPageEnabled, buildAlternates, locale, ui, brand, makeRfqBlock, deduplicateFaqEntries } = ctx;
    const pages: CompiledPage[] = [];
    if (faqPageEnabled) {
      const faqItems = deduplicateFaqEntries(
        dossier.products.flatMap((p) =>
          p.faqs.map((f, i) => ({
            id: `faq-${locale}-${p.slug}-${i + 1}`,
            question: pickLocalized(f.question, locale),
            answer: pickLocalized(f.answer, locale),
          }))
        ),
        24
      );
      pages.push({
        route: `/${locale}/faq`,
        locale,
        pageType: "faq",
        title: `${ui.faqNav} | ${brand}`,
        description: `${ui.faqHeading} — ${brand}`,
        canonicalUrl: `${baseDomain}/${locale}/faq`,
        alternates: buildAlternates("/faq"),
        blocks: [
          {
            blockId: `faq-${locale}-accordion`,
            blockType: "BuyerFaqAccordionBlock",
            props: {
              heading: ui.faqHeading,
              groupName: `faq-page-${locale}`,
              items: faqItems,
            },
            sourceFactRefs: ["products[].faqs"],
          },
          makeRfqBlock(`faq-${locale}`),
        ],
        jsonLdGraph: [
          {
            "@context": "https://schema.org",
            "@type": "FAQPage",
            mainEntity: faqItems.map((f) => ({
              "@type": "Question",
              name: f.question,
              acceptedAnswer: { "@type": "Answer", text: f.answer },
            })),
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
                name: ui.faqNav,
                item: `${baseDomain}/${locale}/faq`,
              },
            ],
          },
        ],
      });
    }
    return pages;
  },
};
