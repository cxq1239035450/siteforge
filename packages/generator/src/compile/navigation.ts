import type { CompiledTenantSite } from "@siteforge/contracts";
import { INDUSTRY_PAGE_SLUGS, industryPageCopy } from "../industry-pages";
import { getUi, orderNavigation, PLAIN_ABOUT_LABELS, type NavKey } from "./shared";
import type { SiteCompileContext } from "./context";

/** 按页面清单生成各语言导航，参考站导航类别决定顺序。 */
export function buildNavigation(site: SiteCompileContext): CompiledTenantSite["navigation"] {
  const { dossier, blueprint, industry, faqPageEnabled, industryPages, plainAbout, catalogHref } = site;
  const navigation: CompiledTenantSite["navigation"] = {};
  for (const locale of dossier.locales) {
    const ui = getUi(locale, industry);
    const firstCat = dossier.categories[0];
    const navEntries: Array<{
      key: NavKey;
      item: { label: string; href: string };
    }> = [
      { key: "home", item: { label: ui.home, href: `/${locale}` } },
      ...(firstCat
        ? [
            {
              key: "products" as const,
              item: {
                label: ui.products,
                href: catalogHref(locale),
              },
            },
          ]
        : []),
      ...industryPages.map((kind) => ({
        key: "industry" as const,
        item: {
          label: industryPageCopy(kind, industry, locale).nav,
          href: `/${locale}/${INDUSTRY_PAGE_SLUGS[kind]}`,
        },
      })),
      { key: "about", item: { label: plainAbout ? PLAIN_ABOUT_LABELS[locale] ?? PLAIN_ABOUT_LABELS.en : ui.about, href: `/${locale}/about` } },
      ...(faqPageEnabled
        ? [
            {
              key: "faq" as const,
              item: { label: ui.faqNav, href: `/${locale}/faq` },
            },
          ]
        : []),
      {
        key: "contact",
        item: { label: ui.contact, href: `/${locale}/contact` },
      },
    ];
    navigation[locale] = orderNavigation(
      navEntries,
      blueprint.reference?.navKinds
    );
  }
  return navigation;
}
