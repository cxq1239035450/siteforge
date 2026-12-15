import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import {
  CompiledTenantSiteSchema,
  type CompiledBlock,
  type CompiledPage,
  type CompiledTenantSite,
  type EnterpriseDossier,
  type ProductEntity,
  type TemplateBlueprint,
} from "@siteforge/contracts";
import { validateBlockInstance } from "@siteforge/blocks";
import {
  buildStandaloneSiteFiles,
  type ManagedFilePolicy,
} from "./standalone-templates";
import {
  findSiteForgeRoot,
  listWorkspaceTenantIds,
  resolveTenantWorkspacePaths,
  type TenantWorkspacePaths,
} from "./workspace-layout";

export {
  findSiteForgeRoot,
  listWorkspaceTenantIds,
  resolveTenantWorkspacePaths,
  type TenantWorkspacePaths,
};

export type DeliveryMode = "fleet-hosted" | "standalone-eject" | "dual-ready";

export interface ManagedSiteManifest {
  schemaVersion: 1;
  tenantId: string;
  templateVersion: string;
  syncedAt: string;
  managedFiles: Record<
    string,
    {
      sha256: string;
      policy: ManagedFilePolicy;
    }
  >;
}

export interface MaterializeSiteResult {
  site: CompiledTenantSite;
  siteDir: string;
  exportedFiles: string[];
  updatedFiles: string[];
  skippedCustomizedFiles: string[];
}

export interface ProvisionWorkspaceResult extends MaterializeSiteResult {
  paths: TenantWorkspacePaths;
  registryPath: string;
}

const TEMPLATE_VERSION = "nextjs16-dual-v1";

/** 统一换行符计算文本 SHA-256，防止 Windows CRLF 与 LF 差异误判文件已被人工修改。 */
export function computeNormalizedSha256(content: string): string {
  return createHash("sha256")
    .update(content.replace(/\r\n/g, "\n"), "utf-8")
    .digest("hex");
}

/** 检查独立站目录内当前有哪些受管模板文件已被人工定制修改。 */
export function inspectCustomizedSiteFiles(siteDir: string): string[] {
  const lockPath = join(siteDir, "siteforge.manifest.json");
  if (!existsSync(lockPath)) return [];
  try {
    const manifest = JSON.parse(
      readFileSync(lockPath, "utf-8")
    ) as ManagedSiteManifest;
    const customized: string[] = [];
    for (const [relPath, meta] of Object.entries(manifest.managedFiles ?? {})) {
      if (meta.policy !== "template") continue;
      const absPath = join(siteDir, relPath);
      if (!existsSync(absPath)) continue;
      const currentHash = computeNormalizedSha256(
        readFileSync(absPath, "utf-8")
      );
      if (currentHash !== meta.sha256) {
        customized.push(relPath);
      }
    }
    return customized;
  } catch {
    return [];
  }
}

interface UiLabels {
  home: string;
  products: string;
  about: string;
  contact: string;
  requestQuote: string;
  viewCatalog: string;
  categoriesHeading: string;
  specsHeading: string;
  comparisonHeading: string;
  factoryProofHeading: string;
  faqHeading: string;
  inquiryHeading: string;
  inquirySubheading: string;
}

const UI_DICTIONARY: Record<string, UiLabels> = {
  en: {
    home: "Home",
    products: "Equipment",
    about: "Factory & Quality",
    contact: "Request Quote",
    requestQuote: "Request Engineering Quote",
    viewCatalog: "Explore Equipment",
    categoriesHeading: "Industrial Equipment Categories",
    specsHeading: "Technical Specifications",
    comparisonHeading: "Model Selection & Parameter Comparison",
    factoryProofHeading: "Manufacturing Capability & Certifications",
    faqHeading: "Engineering & Buyer FAQs",
    inquiryHeading: "Request a Custom Automation Solution & Quote",
    inquirySubheading:
      "Send your workpiece dimensions, material, and target cycle time.",
  },
  zh: {
    home: "首页",
    products: "核心设备",
    about: "工厂实力与资质",
    contact: "获取报价",
    requestQuote: "获取工程技术方案与报价",
    viewCatalog: "浏览设备矩阵",
    categoriesHeading: "工业自动化设备分类",
    specsHeading: "核心技术参数表",
    comparisonHeading: "设备型号选型与参数对比",
    factoryProofHeading: "生产制造实力与国际认证资质",
    faqHeading: "买家常见技术与交付问答 (FAQ)",
    inquiryHeading: "提交工件需求 · 获取定制自动化方案",
    inquirySubheading: "请提供工件尺寸、材质及目标节拍要求。",
  },
  vi: {
    home: "Trang chủ",
    products: "Thiết bị",
    about: "Nhà máy & Chứng nhận",
    contact: "Yêu cầu báo giá",
    requestQuote: "Nhận tư vấn kỹ thuật & báo giá",
    viewCatalog: "Xem danh mục thiết bị",
    categoriesHeading: "Danh mục thiết bị tự động hóa",
    specsHeading: "Thông số kỹ thuật đã kiểm chứng",
    comparisonHeading: "So sánh thông số & lựa chọn model",
    factoryProofHeading: "Năng lực sản xuất & Chứng nhận quốc tế",
    faqHeading: "Câu hỏi thường gặp từ khách hàng (FAQ)",
    inquiryHeading: "Gửi yêu cầu báo giá giải pháp tự động hóa",
    inquirySubheading:
      "Vui lòng gửi kích thước phôi, vật liệu và chu kỳ mục tiêu.",
  },
};

function getUi(locale: string): UiLabels {
  return UI_DICTIONARY[locale] ?? UI_DICTIONARY.en;
}

function pickLocalized(
  map: Record<string, string> | undefined,
  locale: string,
  fallback = ""
): string {
  if (!map) return fallback;
  return map[locale] ?? map.en ?? Object.values(map)[0] ?? fallback;
}

export class SiteGeneratorEngine {
  /** 将 EnterpriseDossier + TemplateBlueprint 编译为强校验的多语言整站 JSON 清单。 */
  compileSiteManifest(
    dossier: EnterpriseDossier,
    blueprint: TemplateBlueprint
  ): CompiledTenantSite {
    const baseDomain = dossier.domain.replace(/\/$/, "");
    const domainHost = new URL(baseDomain).host;
    const hostnames = Array.from(
      new Set([
        domainHost,
        `${dossier.tenantId}.localhost:3111`,
        `${dossier.tenantId}.siteforge.local`,
        ...dossier.customHostnames,
      ])
    );

    const navigation: CompiledTenantSite["navigation"] = {};
    for (const locale of dossier.locales) {
      const ui = getUi(locale);
      const firstCat = dossier.categories[0];
      navigation[locale] = [
        { label: ui.home, href: `/${locale}` },
        ...(firstCat
          ? [
              {
                label: ui.products,
                href: `/${locale}/categories/${firstCat.slug}`,
              },
            ]
          : []),
        { label: ui.about, href: `/${locale}/about` },
        { label: ui.contact, href: `/${locale}/contact` },
      ];
    }

    const buildAlternates = (suffixPath: string): Record<string, string> => {
      const alts: Record<string, string> = {};
      for (const loc of dossier.locales) {
        alts[loc] = `${baseDomain}/${loc}${suffixPath}`;
      }
      alts["x-default"] = `${baseDomain}/${dossier.defaultLocale}${suffixPath}`;
      return alts;
    };

    const pages: CompiledPage[] = [];

    for (const locale of dossier.locales) {
      const ui = getUi(locale);
      const brand = pickLocalized(dossier.brandName, locale, dossier.legalName);

      const orgSchema: Record<string, unknown> = {
        "@context": "https://schema.org",
        "@type": "Organization",
        name: brand,
        legalName: dossier.legalName,
        url: `${baseDomain}/${locale}`,
        email: dossier.contact.email,
        telephone: dossier.contact.phone,
        ...(dossier.foundedYear
          ? { foundingDate: String(dossier.foundedYear) }
          : {}),
        address: dossier.contact.addresses.map((a) => ({
          "@type": "PostalAddress",
          addressCountry: a.countryCode,
          streetAddress: pickLocalized(a.fullAddress, locale),
        })),
      };

      const makeRfqBlock = (idPrefix: string): CompiledBlock => ({
        blockId: `${idPrefix}-rfq`,
        blockType: "RfqInquiryFormBlock",
        props: {
          heading: ui.inquiryHeading,
          subheading: ui.inquirySubheading,
          tenantId: dossier.tenantId,
          locale,
          contactEmail: dossier.contact.email,
          contactPhone: dossier.contact.phone,
          whatsapp: dossier.contact.whatsapp,
          submitEndpoint: "/api/inquiries",
        },
        sourceFactRefs: ["contact.email", "contact.phone"],
      });

      const makeFactoryBlock = (idPrefix: string): CompiledBlock => ({
        blockId: `${idPrefix}-factory`,
        blockType: "FactoryProofGalleryBlock",
        props: {
          heading: ui.factoryProofHeading,
          legalName: dossier.legalName,
          foundedYear: dossier.foundedYear,
          methodology: pickLocalized(
            dossier.trustSignals.manufacturingMethodology,
            locale
          ),
          certifications: dossier.trustSignals.certifications,
          clientRegions: dossier.trustSignals.clientRegions,
          addresses: dossier.contact.addresses.map((a) => ({
            label: a.label,
            countryCode: a.countryCode,
            fullAddress: pickLocalized(a.fullAddress, locale),
          })),
        },
        sourceFactRefs: [
          "legalName",
          "trustSignals.certifications",
          "contact.addresses",
        ],
      });

      const featuredProduct = dossier.products[0];
      const homeMetrics = [
        ...dossier.trustSignals.factoryMetrics.map((m) => ({
          label: pickLocalized(m.label, locale, m.key),
          value: m.value,
          unit: m.unit,
          verifiedSource: m.verifiedSource,
        })),
        ...(featuredProduct
          ? featuredProduct.specs.slice(0, 3).map((s) => ({
              label: pickLocalized(s.label, locale, s.key),
              value: s.value,
              unit: s.unit,
              verifiedSource: s.verifiedSource,
            }))
          : []),
      ];

      const homeFaqs = dossier.products.flatMap((p) =>
        p.faqs.map((f, idx) => ({
          id: `${p.slug}-faq-${idx + 1}`,
          question: pickLocalized(f.question, locale),
          answer: pickLocalized(f.answer, locale),
        }))
      );

      const heroMedia =
        featuredProduct?.mediaAssets.find((m) => m.isHero) ??
        featuredProduct?.mediaAssets[0];

      const homeBlocks: CompiledBlock[] = [
        {
          blockId: `home-${locale}-hero`,
          blockType: "HeroMetricsBlock",
          props: {
            badge: dossier.trustSignals.certifications.join(" · "),
            headline:
              pickLocalized(dossier.valueProposition?.headline, locale) ||
              `${brand} — ${featuredProduct ? pickLocalized(featuredProduct.names, locale) : dossier.legalName}`,
            subheadline:
              pickLocalized(dossier.valueProposition?.subheadline, locale) ||
              (featuredProduct
                ? pickLocalized(featuredProduct.summaries, locale)
                : ""),
            primaryCtaLabel: ui.requestQuote,
            primaryCtaHref: `/${locale}/contact`,
            secondaryCtaLabel: ui.viewCatalog,
            secondaryCtaHref: dossier.categories[0]
              ? `/${locale}/categories/${dossier.categories[0].slug}`
              : `/${locale}/about`,
            ...(heroMedia
              ? {
                  heroImage: {
                    src: heroMedia.path,
                    alt: pickLocalized(heroMedia.alt, locale, brand),
                    width: heroMedia.width,
                    height: heroMedia.height,
                  },
                }
              : {}),
            metrics: homeMetrics,
          },
          sourceFactRefs: ["brandName", "trustSignals.factoryMetrics"],
        },
        {
          blockId: `home-${locale}-categories`,
          blockType: "CategoryMatrixBlock",
          props: {
            heading: ui.categoriesHeading,
            categories: dossier.categories.map((cat) => ({
              slug: cat.slug,
              name: pickLocalized(cat.names, locale, cat.slug),
              description:
                pickLocalized(cat.descriptions, locale) ||
                dossier.products
                  .filter((p) => p.categorySlug === cat.slug)
                  .map((p) => pickLocalized(p.names, locale))
                  .join(" / "),
              productCount: dossier.products.filter(
                (p) => p.categorySlug === cat.slug
              ).length,
              href: `/${locale}/categories/${cat.slug}`,
            })),
          },
          sourceFactRefs: ["categories", "products"],
        },
        this.buildComparisonBlock(
          `home-${locale}-comparison`,
          dossier.products,
          locale,
          ui.comparisonHeading
        ),
        makeFactoryBlock(`home-${locale}`),
        ...(homeFaqs.length > 0
          ? [
              {
                blockId: `home-${locale}-faq`,
                blockType: "BuyerFaqAccordionBlock",
                props: {
                  heading: ui.faqHeading,
                  groupName: `home-faq-${locale}`,
                  items: homeFaqs,
                },
                sourceFactRefs: ["products[].faqs"],
              },
            ]
          : []),
        makeRfqBlock(`home-${locale}`),
      ];

      const homeSchemas: Array<Record<string, unknown>> = [orgSchema];
      if (homeFaqs.length > 0) {
        homeSchemas.push({
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: homeFaqs.map((f) => ({
            "@type": "Question",
            name: f.question,
            acceptedAnswer: {
              "@type": "Answer",
              text: f.answer,
            },
          })),
        });
      }

      pages.push({
        route: `/${locale}`,
        locale,
        pageType: "home",
        title: `${brand} | ${dossier.legalName}`,
        description: featuredProduct
          ? pickLocalized(featuredProduct.summaries, locale)
          : `${brand} official engineering & manufacturing portal.`,
        canonicalUrl: `${baseDomain}/${locale}`,
        alternates: buildAlternates(""),
        blocks: homeBlocks,
        jsonLdGraph: homeSchemas,
      });

      for (const cat of dossier.categories) {
        const catName = pickLocalized(cat.names, locale, cat.slug);
        const catProducts = dossier.products.filter(
          (p) => p.categorySlug === cat.slug
        );
        const suffix = `/categories/${cat.slug}`;

        const catBlocks: CompiledBlock[] = [
          this.buildComparisonBlock(
            `cat-${cat.slug}-${locale}-matrix`,
            catProducts,
            locale,
            `${catName} — ${ui.comparisonHeading}`
          ),
          makeRfqBlock(`cat-${cat.slug}-${locale}`),
        ];

        pages.push({
          route: `/${locale}${suffix}`,
          locale,
          pageType: "category-index",
          title: `${catName} | ${brand}`,
          description: `${catName} technical comparison and specifications by ${brand}.`,
          canonicalUrl: `${baseDomain}/${locale}${suffix}`,
          alternates: buildAlternates(suffix),
          blocks: catBlocks,
          jsonLdGraph: [
            {
              "@context": "https://schema.org",
              "@type": "CollectionPage",
              name: catName,
              url: `${baseDomain}/${locale}${suffix}`,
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
                  name: catName,
                  item: `${baseDomain}/${locale}${suffix}`,
                },
              ],
            },
          ],
        });
      }

      for (const prod of dossier.products) {
        const prodName = pickLocalized(prod.names, locale, prod.slug);
        const prodSummary = pickLocalized(prod.summaries, locale);
        const suffix = `/products/${prod.slug}`;
        const prodHero =
          prod.mediaAssets.find((m) => m.isHero) ?? prod.mediaAssets[0];

        const localizedSpecs = prod.specs.map((s) => ({
          key: s.key,
          label: pickLocalized(s.label, locale, s.key),
          value: s.value,
          unit: s.unit,
          verifiedSource: s.verifiedSource,
        }));

        const localizedFaqs = prod.faqs.map((f, i) => ({
          id: `${prod.slug}-${locale}-faq-${i + 1}`,
          question: pickLocalized(f.question, locale),
          answer: pickLocalized(f.answer, locale),
        }));

        const prodBlocks: CompiledBlock[] = [
          {
            blockId: `prod-${prod.slug}-${locale}-hero`,
            blockType: "HeroMetricsBlock",
            props: {
              badge: prod.sku ? `SKU: ${prod.sku}` : undefined,
              headline: prodName,
              subheadline: prodSummary,
              primaryCtaLabel: ui.requestQuote,
              primaryCtaHref: `/${locale}/contact`,
              ...(prodHero
                ? {
                    heroImage: {
                      src: prodHero.path,
                      alt: pickLocalized(prodHero.alt, locale, prodName),
                      width: prodHero.width,
                      height: prodHero.height,
                    },
                  }
                : {}),
              metrics: localizedSpecs.slice(0, 4),
            },
            sourceFactRefs: [
              `products.${prod.slug}.names`,
              `products.${prod.slug}.specs`,
            ],
          },
          {
            blockId: `prod-${prod.slug}-${locale}-spectable`,
            blockType: "ProductSpecTableBlock",
            props: {
              heading: ui.specsHeading,
              caption: `${prodName} — ${ui.specsHeading}`,
              productName: prodName,
              sku: prod.sku,
              summary: prodSummary,
              applications: prod.applications,
              specs: localizedSpecs,
            },
            sourceFactRefs: [`products.${prod.slug}.specs`],
          },
          makeFactoryBlock(`prod-${prod.slug}-${locale}`),
          ...(localizedFaqs.length > 0
            ? [
                {
                  blockId: `prod-${prod.slug}-${locale}-faq`,
                  blockType: "BuyerFaqAccordionBlock",
                  props: {
                    heading: ui.faqHeading,
                    groupName: `prod-faq-${prod.slug}-${locale}`,
                    items: localizedFaqs,
                  },
                  sourceFactRefs: [`products.${prod.slug}.faqs`],
                },
              ]
            : []),
          makeRfqBlock(`prod-${prod.slug}-${locale}`),
        ];

        const prodSchemas: Array<Record<string, unknown>> = [
          {
            "@context": "https://schema.org",
            "@type": "Product",
            name: prodName,
            description: prodSummary,
            ...(prod.sku ? { sku: prod.sku } : {}),
            brand: { "@type": "Brand", name: brand },
            additionalProperty: localizedSpecs.map((s) => ({
              "@type": "PropertyValue",
              name: s.label,
              value: s.unit ? `${s.value} ${s.unit}` : s.value,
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
                name: prodName,
                item: `${baseDomain}/${locale}${suffix}`,
              },
            ],
          },
        ];

        if (localizedFaqs.length > 0) {
          prodSchemas.push({
            "@context": "https://schema.org",
            "@type": "FAQPage",
            mainEntity: localizedFaqs.map((f) => ({
              "@type": "Question",
              name: f.question,
              acceptedAnswer: { "@type": "Answer", text: f.answer },
            })),
          });
        }

        pages.push({
          route: `/${locale}${suffix}`,
          locale,
          pageType: "product-detail",
          title: `${prodName} | ${brand}`,
          description: prodSummary,
          canonicalUrl: `${baseDomain}/${locale}${suffix}`,
          alternates: buildAlternates(suffix),
          blocks: prodBlocks,
          jsonLdGraph: prodSchemas,
        });
      }

      pages.push({
        route: `/${locale}/about`,
        locale,
        pageType: "about",
        title: `${ui.about} | ${brand}`,
        description: `${dossier.legalName} — ${dossier.trustSignals.certifications.join(", ")}`,
        canonicalUrl: `${baseDomain}/${locale}/about`,
        alternates: buildAlternates("/about"),
        blocks: [
          makeFactoryBlock(`about-${locale}`),
          makeRfqBlock(`about-${locale}`),
        ],
        jsonLdGraph: [orgSchema],
      });

      pages.push({
        route: `/${locale}/contact`,
        locale,
        pageType: "contact",
        title: `${ui.contact} | ${brand}`,
        description: `${ui.inquirySubheading} (${dossier.contact.email} / ${dossier.contact.phone})`,
        canonicalUrl: `${baseDomain}/${locale}/contact`,
        alternates: buildAlternates("/contact"),
        blocks: [
          makeRfqBlock(`contact-${locale}`),
          makeFactoryBlock(`contact-${locale}`),
        ],
        jsonLdGraph: [orgSchema],
      });
    }

    for (const page of pages) {
      const layout = blueprint.pageLayouts.find(
        (item) => item.pageType === page.pageType
      );
      if (!layout?.sections.length)
        throw new Error(`缺少页面布局：${page.pageType}`);
      const order = new Map(
        layout.sections.map((name, index) => [name, index])
      );
      const rank = (block: CompiledBlock) =>
        order.get(block.blockType) ?? layout.sections.length;
      page.blocks.sort((a, b) => rank(a) - rank(b));
    }

    const validationErrors: string[] = [];
    for (const p of pages) {
      for (const b of p.blocks) {
        const res = validateBlockInstance(b);
        if (!res.valid) {
          validationErrors.push(`${p.route} -> ${res.errors.join("; ")}`);
        }
      }
    }
    if (validationErrors.length > 0) {
      throw new Error(
        `Block validation failed:\n${validationErrors.join("\n")}`
      );
    }

    return CompiledTenantSiteSchema.parse({
      tenantId: dossier.tenantId,
      generatedAt: new Date().toISOString(),
      domain: baseDomain,
      hostnames,
      locales: dossier.locales,
      defaultLocale: dossier.defaultLocale,
      brandName: dossier.brandName,
      contact: dossier.contact,
      designTokens: blueprint.designTokens,
      navigation,
      pages,
    });
  }

  /** 生成放行主流搜索与 AI 回答引擎的 robots.txt。 */
  generateRobotsTxt(site: CompiledTenantSite): string {
    return [
      "User-agent: *",
      "Allow: /",
      "Disallow: /api/",
      "Disallow: /admin/",
      "",
      "# Explicit Search & AI Answer Engine Grounding Access",
      "User-agent: Googlebot",
      "Allow: /",
      "",
      "User-agent: Bingbot",
      "Allow: /",
      "",
      "User-agent: GPTBot",
      "Allow: /",
      "",
      "User-agent: ClaudeBot",
      "Allow: /",
      "",
      "User-agent: PerplexityBot",
      "Allow: /",
      "",
      `Sitemap: ${site.domain}/sitemap.xml`,
      "",
    ].join("\n");
  }

  /** 生成带 xhtml:link 双向自引用 hreflang + x-default 的 XML Sitemap。 */
  generateSitemapXml(site: CompiledTenantSite): string {
    const entries = site.pages
      .map((page) => {
        const altTags = Object.entries(page.alternates)
          .map(
            ([lang, href]) =>
              `    <xhtml:link rel="alternate" hreflang="${lang}" href="${href}" />`
          )
          .join("\n");
        return [
          "  <url>",
          `    <loc>${page.canonicalUrl}</loc>`,
          `    <lastmod>${site.generatedAt}</lastmod>`,
          altTags,
          "  </url>",
        ].join("\n");
      })
      .join("\n");

    return [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
      entries,
      "</urlset>",
      "",
    ].join("\n");
  }

  /**
   * 方案三 + 方案四核心：物化并按 SHA-256 指纹增量同步双态独立站工程。
   * - `data-always` 数据文件（site.json / robots.txt / sitemap.xml）始终刷新；
   * - `template` 工程代码文件仅在未被人工定制修改或显式指定 `force: true` 时覆盖升级。
   */
  materializeStandaloneSite(params: {
    dossier: EnterpriseDossier;
    blueprint: TemplateBlueprint;
    siteDir: string;
    rawMediaDir?: string;
    compiledSite?: CompiledTenantSite;
    force?: boolean;
  }): MaterializeSiteResult {
    const { dossier, blueprint, siteDir, rawMediaDir, force = false } = params;
    const site =
      params.compiledSite ?? this.compileSiteManifest(dossier, blueprint);
    const robotsTxt = this.generateRobotsTxt(site);
    const sitemapXml = this.generateSitemapXml(site);

    mkdirSync(join(siteDir, "public", "media"), { recursive: true });
    if (rawMediaDir && existsSync(rawMediaDir)) {
      cpSync(rawMediaDir, join(siteDir, "public", "media"), {
        recursive: true,
      });
    }

    const lockPath = join(siteDir, "siteforge.manifest.json");
    let previousManifest: ManagedSiteManifest | null = null;
    if (existsSync(lockPath)) {
      try {
        previousManifest = JSON.parse(
          readFileSync(lockPath, "utf-8")
        ) as ManagedSiteManifest;
      } catch {
        previousManifest = null;
      }
    }

    const generatedFiles = buildStandaloneSiteFiles({
      site,
      dossier,
      robotsTxt,
      sitemapXml,
    });

    const nextManagedFiles: ManagedSiteManifest["managedFiles"] = {};
    const exportedFiles: string[] = [];
    const updatedFiles: string[] = [];
    const skippedCustomizedFiles: string[] = [];

    for (const item of generatedFiles) {
      const absPath = join(siteDir, item.relativePath);
      const targetHash = computeNormalizedSha256(item.content);
      const prevRecord = previousManifest?.managedFiles?.[item.relativePath];
      const fileExists = existsSync(absPath);

      if (!fileExists || item.policy === "data-always" || force) {
        mkdirSync(dirname(absPath), { recursive: true });
        const existingHash = fileExists
          ? computeNormalizedSha256(readFileSync(absPath, "utf-8"))
          : "";
        if (!fileExists || existingHash !== targetHash) {
          writeFileSync(absPath, item.content, "utf-8");
          updatedFiles.push(item.relativePath);
        }
        nextManagedFiles[item.relativePath] = {
          sha256: targetHash,
          policy: item.policy,
        };
        exportedFiles.push(absPath);
        continue;
      }

      const diskHash = computeNormalizedSha256(readFileSync(absPath, "utf-8"));
      const isUnmodifiedTemplate =
        !prevRecord ||
        diskHash === prevRecord.sha256 ||
        diskHash === targetHash;

      if (isUnmodifiedTemplate) {
        if (diskHash !== targetHash) {
          writeFileSync(absPath, item.content, "utf-8");
          updatedFiles.push(item.relativePath);
        }
        nextManagedFiles[item.relativePath] = {
          sha256: targetHash,
          policy: item.policy,
        };
      } else {
        skippedCustomizedFiles.push(item.relativePath);
        nextManagedFiles[item.relativePath] = {
          sha256: prevRecord.sha256,
          policy: item.policy,
        };
      }
      exportedFiles.push(absPath);
    }

    const manifestPayload: ManagedSiteManifest = {
      schemaVersion: 1,
      tenantId: site.tenantId,
      templateVersion: TEMPLATE_VERSION,
      syncedAt: new Date().toISOString(),
      managedFiles: nextManagedFiles,
    };
    writeFileSync(lockPath, JSON.stringify(manifestPayload, null, 2), "utf-8");
    exportedFiles.push(lockPath);

    return {
      site,
      siteDir,
      exportedFiles,
      updatedFiles,
      skippedCustomizedFiles,
    };
  }

  /**
   * 建站与重编统一入口：校验域名唯一性后，一次性写入单个企业工作区的 `dossier/`（企业资料）与 `site/`（双态企业独立站）。
   */
  provisionWorkspace(params: {
    workspaceRoot: string;
    dossier: EnterpriseDossier;
    blueprint: TemplateBlueprint;
    forceTemplateSync?: boolean;
  }): ProvisionWorkspaceResult {
    const {
      workspaceRoot,
      dossier,
      blueprint,
      forceTemplateSync = false,
    } = params;
    const site = this.compileSiteManifest(dossier, blueprint);
    const platformDataRoot = join(workspaceRoot, "apps", "platform", "data");
    const registryPath = this.registerSiteInFleetRegistry(
      site,
      platformDataRoot
    );

    const paths = resolveTenantWorkspacePaths(workspaceRoot, site.tenantId);
    mkdirSync(paths.rawMediaDir, { recursive: true });
    mkdirSync(paths.draftsDir, { recursive: true });
    mkdirSync(paths.inquiriesDir, { recursive: true });
    mkdirSync(paths.artifactsDir, { recursive: true });

    writeFileSync(
      paths.blueprintFile,
      JSON.stringify(blueprint, null, 2),
      "utf-8"
    );
    writeFileSync(paths.dossierFile, JSON.stringify(dossier, null, 2), "utf-8");

    const materialized = this.materializeStandaloneSite({
      dossier,
      blueprint,
      siteDir: paths.siteDir,
      rawMediaDir: paths.rawMediaDir,
      compiledSite: site,
      force: forceTemplateSync,
    });

    return {
      ...materialized,
      paths,
      registryPath,
    };
  }

  /** 兼容集群注册接口：校验并写入域名路由表及工作区独立站编译产物。 */
  provisionToFleet(
    dossier: EnterpriseDossier,
    blueprint: TemplateBlueprint,
    platformDataRoot: string
  ): {
    site: CompiledTenantSite;
    siteJsonPath: string;
    registryPath: string;
  } {
    const workspaceRoot = findSiteForgeRoot(
      join(platformDataRoot, "..", "..", "..")
    );
    const site = this.compileSiteManifest(dossier, blueprint);
    const registryPath = this.registerSiteInFleetRegistry(
      site,
      platformDataRoot
    );
    const paths = resolveTenantWorkspacePaths(workspaceRoot, site.tenantId);
    this.materializeStandaloneSite({
      dossier,
      blueprint,
      siteDir: paths.siteDir,
      rawMediaDir: paths.rawMediaDir,
      compiledSite: site,
    });
    return {
      site,
      siteJsonPath: paths.siteCompiledJsonFile,
      registryPath,
    };
  }

  /** 将双态独立站物化或同步到指定目标目录（默认对应 workspaces/<slug>/site）。 */
  ejectStandaloneRepo(
    dossier: EnterpriseDossier,
    blueprint: TemplateBlueprint,
    outputRepoDir: string,
    options: { force?: boolean; rawMediaDir?: string } = {}
  ): MaterializeSiteResult {
    return this.materializeStandaloneSite({
      dossier,
      blueprint,
      siteDir: outputRepoDir,
      rawMediaDir: options.rawMediaDir,
      force: options.force,
    });
  }

  /** 原子更新集群域名注册表并拦截跨租户域名抢占。 */
  private registerSiteInFleetRegistry(
    site: CompiledTenantSite,
    platformDataRoot: string
  ): string {
    mkdirSync(platformDataRoot, { recursive: true });
    const registryPath = join(platformDataRoot, "registry.json");
    let registry: {
      updatedAt: string;
      tenants: Record<
        string,
        {
          tenantId: string;
          domain: string;
          locales: string[];
          defaultLocale: string;
          hostnames: string[];
        }
      >;
      hostnameMap: Record<string, string>;
    } = {
      updatedAt: new Date().toISOString(),
      tenants: {},
      hostnameMap: {},
    };

    if (existsSync(registryPath)) {
      registry = JSON.parse(readFileSync(registryPath, "utf-8"));
    }

    for (const hostname of site.hostnames) {
      const owner = registry.hostnameMap[hostname.toLowerCase()];
      if (owner && owner !== site.tenantId) {
        throw new Error(`域名已分配给其他站点：${hostname}`);
      }
    }
    for (const [hostname, owner] of Object.entries(registry.hostnameMap)) {
      if (owner === site.tenantId) delete registry.hostnameMap[hostname];
    }

    registry.updatedAt = new Date().toISOString();
    registry.tenants[site.tenantId] = {
      tenantId: site.tenantId,
      domain: site.domain,
      locales: site.locales,
      defaultLocale: site.defaultLocale,
      hostnames: site.hostnames,
    };
    for (const h of site.hostnames) {
      registry.hostnameMap[h.toLowerCase()] = site.tenantId;
    }

    const pendingPath = `${registryPath}.${process.pid}.tmp`;
    writeFileSync(pendingPath, JSON.stringify(registry, null, 2), "utf-8");
    renameSync(pendingPath, registryPath);
    return registryPath;
  }

  private buildComparisonBlock(
    blockId: string,
    products: ProductEntity[],
    locale: string,
    heading: string
  ): CompiledBlock {
    const firstSpecs = products[0]?.specs.slice(0, 4) ?? [];
    const specColumns = firstSpecs.map((s) => ({
      key: s.key,
      label: pickLocalized(s.label, locale, s.key),
    }));

    const rows = products.map((p) => {
      const values: Record<string, string> = {};
      for (const col of specColumns) {
        const hit = p.specs.find((s) => s.key === col.key);
        values[col.key] = hit
          ? `${hit.value}${hit.unit ? ` ${hit.unit}` : ""}`
          : "—";
      }
      return {
        productName: pickLocalized(p.names, locale, p.slug),
        sku: p.sku ?? p.slug.toUpperCase(),
        href: `/${locale}/products/${p.slug}`,
        values,
      };
    });

    return {
      blockId,
      blockType: "ComparisonMatrixBlock",
      props: {
        heading,
        caption: heading,
        specColumns,
        rows,
      },
      sourceFactRefs: ["products[].specs"],
    };
  }
}
