import rawDossier from "../data/dossier.json";

export interface LocalizedMap {
  [locale: string]: string;
}

export interface DossierMedia {
  path: string;
  alt: LocalizedMap;
  width: number;
  height: number;
  verifiedSource?: string;
}

export interface DossierSpec {
  key: string;
  label: LocalizedMap;
  value: string;
  unit?: string;
  verifiedSource: string;
}

export interface DossierAttribute {
  key: string;
  label: LocalizedMap;
  value: LocalizedMap;
  verifiedSource: string;
}

export interface DossierFaq {
  question: LocalizedMap;
  answer: LocalizedMap;
  verifiedSource: string;
}

export interface DossierProduct {
  slug: string;
  categorySlug: string;
  sku: string;
  names: LocalizedMap;
  summaries: LocalizedMap;
  applications: string[];
  mediaAssets: DossierMedia[];
  specs: DossierSpec[];
  attributes?: DossierAttribute[];
  faqs: DossierFaq[];
  verifiedSource?: string;
}

export interface DossierCategory {
  slug: string;
  names: LocalizedMap;
  descriptions?: LocalizedMap;
}

export interface DossierHighlight {
  title: LocalizedMap;
  description: LocalizedMap;
  verifiedSource?: string;
}

export interface DossierProcessStep {
  title: LocalizedMap;
  description: LocalizedMap;
  verifiedSource?: string;
}

export interface EnterpriseDossierData {
  tenantId: string;
  industry?: string;
  brandName: LocalizedMap;
  legalName: string;
  foundedYear?: number;
  domain: string;
  locales: string[];
  defaultLocale: string;
  heroMedia?: DossierMedia;
  factoryMedia?: DossierMedia[];
  companyProfile?: { summary?: LocalizedMap };
  contact: {
    email: string;
    phone: string;
    whatsapp?: string;
    addresses: Array<{ label: string; countryCode: string; fullAddress: LocalizedMap }>;
  };
  trustSignals: {
    certifications: string[];
    clientRegions: string[];
    manufacturingMethodology?: LocalizedMap;
    factoryMetrics: DossierSpec[];
  };
  partnerBrands?: Array<{ name: string; logoUrl?: string }>;
  highlights?: DossierHighlight[];
  processSteps?: DossierProcessStep[];
  categories: DossierCategory[];
  products: DossierProduct[];
}

export const dossier = rawDossier as unknown as EnterpriseDossierData;

/** 安全选取对应语种文本，缺失时依次回退英文与任意非空语种。 */
export function t(map: LocalizedMap | undefined, locale: string, fallback = ""): string {
  if (!map) return fallback;
  return map[locale]?.trim() || map.en?.trim() || Object.values(map).find((v) => v?.trim())?.trim() || fallback;
}

export function getLocales(): string[] {
  return dossier.locales;
}

export function getDefaultLocale(): string {
  return dossier.defaultLocale;
}

export function getBrand(locale: string): string {
  return t(dossier.brandName, locale, dossier.legalName);
}

export function getCategories(locale: string) {
  return dossier.categories.map((cat) => {
    const items = dossier.products.filter((p) => p.categorySlug === cat.slug);
    const cover = items.flatMap((p) => p.mediaAssets).find((m) => m.path.startsWith("/media/"));
    return {
      slug: cat.slug,
      name: t(cat.names, locale, cat.slug),
      description: t(cat.descriptions, locale, ""),
      count: items.length,
      cover,
      href: `/${locale}/categories/${cat.slug}`,
    };
  });
}

export function getProducts(locale: string) {
  const catMap = new Map(dossier.categories.map((c) => [c.slug, t(c.names, locale, c.slug)]));
  return dossier.products.map((p) => ({
    ...p,
    name: t(p.names, locale, p.sku || p.slug),
    summary: t(p.summaries, locale, ""),
    categoryName: catMap.get(p.categorySlug) ?? p.categorySlug,
    primaryImage: p.mediaAssets.find((m) => m.path.startsWith("/media/")),
    href: `/${locale}/products/${p.slug}`,
  }));
}

export function getProductBySlug(slug: string, locale: string) {
  return getProducts(locale).find((p) => p.slug === slug) ?? null;
}

export function getProductsByCategory(categorySlug: string, locale: string) {
  return getProducts(locale).filter((p) => p.categorySlug === categorySlug);
}

export function getAllFaqs(locale: string, limit = 16) {
  const seen = new Set<string>();
  const list: Array<{ id: string; question: string; answer: string; source: string }> = [];
  for (const p of dossier.products) {
    for (let i = 0; i < p.faqs.length; i++) {
      const f = p.faqs[i];
      const q = t(f.question, locale);
      const a = t(f.answer, locale);
      const key = q.toLowerCase().replace(/\s+/g, "");
      if (!q || !a || seen.has(key)) continue;
      seen.add(key);
      list.push({ id: `${p.slug}-faq-${i + 1}`, question: q, answer: a, source: f.verifiedSource });
      if (list.length >= limit) return list;
    }
  }
  return list;
}

export function buildCanonical(route: string): string {
  const base = dossier.domain.replace(/\/$/, "");
  return `${base}${route.startsWith("/") ? route : "/" + route}`;
}

export function buildAlternates(suffix = ""): Record<string, string> {
  const base = dossier.domain.replace(/\/$/, "");
  const clean = suffix && !suffix.startsWith("/") ? "/" + suffix : suffix;
  const alts: Record<string, string> = {};
  for (const loc of dossier.locales) alts[loc] = `${base}/${loc}${clean}`;
  alts["x-default"] = `${base}/${dossier.defaultLocale}${clean}`;
  return alts;
}

export function buildOrganizationJsonLd(locale: string): Record<string, unknown> {
  const base = dossier.domain.replace(/\/$/, "");
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: getBrand(locale),
    ...(dossier.legalName ? { legalName: dossier.legalName } : {}),
    url: `${base}/${locale}`,
    ...(dossier.contact.email ? { email: dossier.contact.email } : {}),
    ...(dossier.contact.phone ? { telephone: dossier.contact.phone } : {}),
    ...(dossier.foundedYear ? { foundingDate: String(dossier.foundedYear) } : {}),
  };
}

export function buildProductJsonLd(product: ReturnType<typeof getProducts>[number], locale: string): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    sku: product.sku,
    description: product.summary || product.name,
    brand: { "@type": "Brand", name: getBrand(locale) },
    ...(product.primaryImage ? { image: buildCanonical(product.primaryImage.path) } : {}),
    ...(product.specs.length > 0
      ? {
          additionalProperty: product.specs.map((s) => ({
            "@type": "PropertyValue",
            name: t(s.label, locale, s.key),
            value: `${s.value}${s.unit ? " " + s.unit : ""}`,
          })),
        }
      : {}),
  };
}
