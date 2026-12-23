import { EnterpriseDossierSchema } from "@siteforge/contracts";
import { fixtureBlueprint } from "./apparel";

/** 合成两种语言的零部件目录，覆盖有规格的型号和只有名称的产品线。 */
export function componentsFixture() {
  const blueprint = fixtureBlueprint();
  blueprint.pageLayouts.push({
    pageType: "faq", routePattern: "/[locale]/faq",
    sections: ["BuyerFaqAccordionBlock", "RfqInquiryFormBlock"], requiredSchemas: ["FAQPage", "BreadcrumbList"],
  });
  const dossier = EnterpriseDossierSchema.parse({
    tenantId: "test-components", industry: "components", brandName: { zh: "样品配件", en: "Test Components" },
    legalName: "Fixture Ltd", locales: ["en", "zh"], defaultLocale: "en", domain: "https://parts.example",
    contact: { email: "parts@example.invalid", phone: "", addresses: [] },
    trustSignals: { certifications: [], factoryMetrics: [], clientRegions: [] }, partnerBrands: [],
    categories: [
      { slug: "caps", names: { zh: "保护盖", en: "Protective caps" } },
      { slug: "lines", names: { zh: "配件系列", en: "Component ranges" } },
    ],
    products: Array.from({ length: 38 }, (_, i) => {
      const number = i + 1;
      const sku = i < 30 ? String(number).padStart(3, "0") + "ISUN" : undefined;
      const names = sku ? { zh: "保护盖 " + sku, en: "Protective cap " + sku } :
        { zh: "配件系列 " + number, en: "Component range " + number };
      const verifiedSource = "fixture.pdf#p" + number;
      return {
        sku, slug: sku?.toLowerCase() ?? "line-" + number, names, verifiedSource,
        categorySlug: sku ? "caps" : "lines", applications: [],
        summaries: sku ? { zh: "外盖配有可拆卸的内衬。", en: "The cap has a removable liner." } : {},
        specs: sku ? [{ key: "diameter", label: { zh: "直径", en: "Diameter" },
          value: String(number + 10), unit: "mm", verifiedSource }] : [],
        attributes: sku ? [
          { key: "material", label: { zh: "材质", en: "Material" }, value: { zh: "PS", en: "PS" }, verifiedSource },
          { key: "liner", label: { zh: "内衬", en: "Liner" }, value: { zh: "PVC 内衬", en: "PVC liner" }, verifiedSource },
        ] : [],
        mediaAssets: sku ? [{ path: "/media/cap-" + number + ".jpg", alt: names, isHero: true,
          verifiedSource: verifiedSource + "@" + sku }] : [],
        faqs: i === 0 ? [{
          question: { zh: "外盖与内衬的材料有什么区别？", en: "Which materials are used for the cap and liner?" },
          answer: { zh: "外盖采用 PS 制作，可拆卸内衬使用 PVC。", en: "The cap is made of PS and the removable liner is PVC." },
          verifiedSource,
        }] : [],
      };
    }),
  });
  return { blueprint, dossier };
}
