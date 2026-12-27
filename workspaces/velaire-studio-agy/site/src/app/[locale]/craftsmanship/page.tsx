import type { Metadata } from "next";
import { InquiryForm } from "../../../components/InquiryForm";
import { SiteFooter } from "../../../components/SiteFooter";
import { SiteHeader } from "../../../components/SiteHeader";
import {
  buildAlternates,
  buildCanonical,
  buildOrganizationJsonLd,
  dossier,
  getBrand,
  getCategories,
  getLocales,
  getProducts,
  t,
} from "../../../lib/dossier";

export const dynamicParams = false;

type PageProps = {
  params: Promise<{ locale: string }>;
};

export function generateStaticParams() {
  return getLocales().map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale } = await params;
  const brand = getBrand(locale);
  const title = t(
    {
      zh: "制版与试样工艺",
      en: "Pattern & Fit Atelier",
    },
    locale
  );
  const description = t(
    {
      zh: "以版型与垂坠感为核心，通过协同制版、立体试样与可追溯改版记录确保大货品质。",
      en: "Fit before volume through collaborative pattern cutting, draping, and documented sample revisions.",
    },
    locale
  );

  return {
    title: `${title} — ${brand}`,
    description,
    alternates: {
      canonical: buildCanonical(`/${locale}/craftsmanship`),
      languages: buildAlternates("/craftsmanship"),
    },
  };
}

export default async function CraftsmanshipPage({ params }: PageProps) {
  const { locale } = await params;
  const brand = getBrand(locale);
  const categories = getCategories(locale);
  const products = getProducts(locale);

  const primaryCategoryHref = categories[0]?.href ?? `/${locale}/categories/dresses`;
  const companySummary = t(dossier.companyProfile?.summary, locale, dossier.legalName);
  const methodology = t(dossier.trustSignals.manufacturingMethodology, locale);
  const metrics = dossier.trustSignals.factoryMetrics;
  const highlights = dossier.highlights ?? [];
  const processSteps = dossier.processSteps ?? [];
  const regions = dossier.trustSignals.clientRegions;

  const looksWithImages = products.filter(
    (item): item is (typeof products)[number] & {
      primaryImage: NonNullable<(typeof products)[number]["primaryImage"]>;
    } => Boolean(item.primaryImage)
  );

  const heroLook = looksWithImages[0];
  const editorialLook = looksWithImages[1] ?? heroLook;
  const editorialImage = editorialLook?.primaryImage ?? dossier.heroMedia;
  const referenceLooks = looksWithImages.slice(0, 3);

  const craftPillars = [
    {
      title: t(
        {
          zh: "制版师与样衣工协同作业",
          en: "Side-by-Side Pattern & Sample Room",
        },
        locale
      ),
      description: t(
        {
          zh: "制版师与样衣工在同一工坊协同配合，在进入小批量生产前反复校准垂坠、比例与上身版型。",
          en: "Pattern cutters and sample makers work side by side to refine drape, proportion, and fit before small-batch production.",
        },
        locale
      ),
    },
    {
      title: t(
        {
          zh: "基于参考样衣或技术包开发",
          en: "Reference Garment or Tech Pack",
        },
        locale
      ),
      description: t(
        {
          zh: "可根据品牌方提供的参考样衣或技术资料包完成初版制版，并在试衣样上记录每一处修改。",
          en: "Develop first patterns from a reference garment or technical pack, with every revision documented on the fit sample.",
        },
        locale
      ),
    },
    {
      title: t(
        {
          zh: "共享尺寸表可追溯改版",
          en: "Shared Measurement Sheet",
        },
        locale
      ),
      description: t(
        {
          zh: "围绕头样上身效果与活动量进行核验，并在共享尺寸表上标注调整数据，确保批产前版型完全锁定。",
          en: "Check the first sample for fit and movement, marking adjustments on a shared measurement sheet before sign-off.",
        },
        locale
      ),
    },
    {
      title: t(
        {
          zh: "按廓形筛选面料色卡比对",
          en: "Curated Swatch Comparison",
        },
        locale
      ),
      description: t(
        {
          zh: "针对每款连衣裙、单品上装或精裁外套筛选适配面料小样，直观对比垂坠感、动态表现与手感。",
          en: "Compare drape, movement, and hand feel with swatches selected specifically for each silhouette.",
        },
        locale
      ),
    },
  ];

  const orgJsonLd = buildOrganizationJsonLd(locale);

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(orgJsonLd) }}
      />

      <SiteHeader locale={locale} currentPath={`/${locale}/craftsmanship`} />

      <main id="main-content">
        <section
          className="sf-section sf-section--flush sf-hero"
          data-sf-section="craftsmanship-hero"
        >
          <div className="sf-container sf-hero-grid">
            <div className="sf-hero-copy">
              <p className="sf-eyebrow">
                {brand} · {t({ zh: "制版与试样", en: "Pattern & Fit" }, locale)}
              </p>

              <h1 className="sf-h1">
                {t(
                  {
                    zh: "制版与试样工艺",
                    en: "Pattern & Fit Atelier",
                  },
                  locale
                )}
              </h1>

              <hr className="sf-hero-rule" />

              <p className="sf-lead">
                {t(
                  {
                    zh: "以版型与垂坠感为核心，通过协同制版、立体试样与可追溯改版记录确保大货品质。",
                    en: "Fit before volume through collaborative pattern cutting, draping, and documented sample revisions.",
                  },
                  locale
                )}
              </p>

              {methodology && <p className="sf-body">{methodology}</p>}

              <div className="sf-hero-actions">
                <a href="#inquiry" className="sf-btn sf-btn--primary">
                  {t({ zh: "预约打样咨询", en: "Request a Sample" }, locale)}
                </a>
                <a href={`/${locale}/small-batch`} className="sf-link-line">
                  {t({ zh: "查看小单研发标准", en: "Small-Batch Program" }, locale)}
                </a>
              </div>
            </div>

            {heroLook && (
              <div className="sf-editorial-media">
                <img
                  src={heroLook.primaryImage.path}
                  alt={t(heroLook.primaryImage.alt, locale, heroLook.name)}
                  width={heroLook.primaryImage.width}
                  height={heroLook.primaryImage.height}
                  className="sf-editorial-img"
                />
              </div>
            )}
          </div>
        </section>

        {metrics.length > 0 && (
          <section className="sf-metrics-strip" data-sf-section="metrics-strip">
            <div className="sf-container sf-metrics-grid">
              {metrics.map((metric) => (
                <div key={metric.key} className="sf-metric-item">
                  <div className="sf-metric-value">{metric.value}</div>
                  {metric.unit && <div className="sf-metric-unit">{metric.unit}</div>}
                  <div className="sf-metric-label">{t(metric.label, locale, metric.key)}</div>
                </div>
              ))}
            </div>
          </section>
        )}

        <section className="sf-section sf-section--surface" data-sf-section="craft-story">
          <div className="sf-container sf-editorial-grid">
            {editorialImage && (
              <div className="sf-editorial-media">
                <img
                  src={editorialImage.path}
                  alt={t(editorialImage.alt, locale, brand)}
                  width={editorialImage.width}
                  height={editorialImage.height}
                  className="sf-editorial-img"
                  loading="lazy"
                />
              </div>
            )}

            <div className="sf-hero-copy">
              <p className="sf-eyebrow">
                {t({ zh: "工坊方法论", en: "Atelier Methodology" }, locale)}
              </p>
              <h2 className="sf-h2">
                {t(
                  {
                    zh: "先定版型与比例，再进入小批量生产",
                    en: "Proportion and Drape Locked Before Production",
                  },
                  locale
                )}
              </h2>
              <p className="sf-lead">{companySummary}</p>
              {regions.length > 0 && (
                <p className="sf-body">
                  {t(
                    {
                      zh: `服务区域：${regions.join(" · ")}`,
                      en: `Partnering with independent labels across ${regions.join(" and ")}.`,
                    },
                    locale
                  )}
                </p>
              )}
              <div>
                <a href={primaryCategoryHref} className="sf-link-line">
                  {t({ zh: "浏览成衣系列", en: "Explore Collections" }, locale)}
                </a>
              </div>
            </div>
          </div>
        </section>

        <section className="sf-section" data-sf-section="atelier-standards">
          <div className="sf-container">
            <div className="sf-section-head">
              <div className="sf-section-head__copy">
                <p className="sf-eyebrow">
                  {t({ zh: "核心制版环节", en: "Pattern & Fitting Disciplines" }, locale)}
                </p>
                <h2 className="sf-h2">
                  {t(
                    {
                      zh: "从草图到批产前封样的四项标准",
                      en: "Four Disciplines From First Pattern to Sign-Off",
                    },
                    locale
                  )}
                </h2>
              </div>
            </div>

            <div
              className="sf-bento-grid"
              style={{ gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))" }}
            >
              {craftPillars.map((pillar, index) => (
                <article key={pillar.title} className="sf-bento-card">
                  <span className="sf-sku">{String(index + 1).padStart(2, "0")}</span>
                  <h3 className="sf-h3">{pillar.title}</h3>
                  <p className="sf-body">{pillar.description}</p>
                </article>
              ))}
            </div>

            {highlights.length > 0 && (
              <div className="sf-bento-grid" style={{ marginTop: "1.5rem" }}>
                {highlights.map((item, index) => (
                  <article
                    key={t(item.title, locale, `highlight-${index}`)}
                    className="sf-bento-card"
                  >
                    <span className="sf-sku">
                      {t({ zh: "工坊标准", en: "Studio Standard" }, locale)}
                    </span>
                    <h3 className="sf-h3">{t(item.title, locale)}</h3>
                    <p className="sf-body">{t(item.description, locale)}</p>
                  </article>
                ))}
              </div>
            )}
          </div>
        </section>

        {processSteps.length > 0 && (
          <section className="sf-section sf-section--dark" data-sf-section="process-steps">
            <div className="sf-container">
              <div className="sf-section-head">
                <div className="sf-section-head__copy">
                  <p className="sf-eyebrow">
                    {t({ zh: "打样与品控流程", en: "Sampling Workflow" }, locale)}
                  </p>
                  <h2 className="sf-h2">
                    {t(
                      {
                        zh: "四阶段试样与批产核验",
                        en: "Four-Stage Sampling & Inspection",
                      },
                      locale
                    )}
                  </h2>
                </div>

                <a href={`/${locale}/small-batch`} className="sf-btn sf-btn--outline">
                  {t({ zh: "查看小单研发", en: "View Small-Batch" }, locale)}
                </a>
              </div>

              <div className="sf-process-grid">
                {processSteps.map((step, index) => (
                  <article
                    key={t(step.title, locale, `step-${index}`)}
                    className="sf-process-step"
                  >
                    <span className="sf-step-num">{String(index + 1).padStart(2, "0")}</span>
                    <h3 className="sf-h3">{t(step.title, locale)}</h3>
                    <p className="sf-body" style={{ color: "var(--sf-ink-on-dark-muted)" }}>
                      {t(step.description, locale)}
                    </p>
                  </article>
                ))}
              </div>
            </div>
          </section>
        )}

        {referenceLooks.length > 0 && (
          <section
            className="sf-section sf-section--surface"
            data-sf-section="lookbook-reference"
          >
            <div className="sf-container">
              <div className="sf-section-head">
                <div className="sf-section-head__copy">
                  <p className="sf-eyebrow">
                    {t({ zh: "版型实例档案", en: "Sample Archive" }, locale)}
                  </p>
                  <h2 className="sf-h2">
                    {t(
                      {
                        zh: "代表性廓形与结构参考",
                        en: "Representative Silhouettes & Specs",
                      },
                      locale
                    )}
                  </h2>
                </div>

                <a href={primaryCategoryHref} className="sf-link-line">
                  {t({ zh: "查看全部系列", en: "All Collections" }, locale)}
                </a>
              </div>

              <div className="sf-product-grid">
                {referenceLooks.map((look) => (
                  <article key={look.slug} className="sf-product-card">
                    <a href={look.href} className="sf-product-media">
                      <img
                        src={look.primaryImage.path}
                        alt={t(look.primaryImage.alt, locale, look.name)}
                        width={look.primaryImage.width}
                        height={look.primaryImage.height}
                        className="sf-product-img"
                        loading="lazy"
                      />
                    </a>
                    <div className="sf-product-body">
                      <div className="sf-product-meta">
                        <span className="sf-sku">{look.sku}</span>
                        <span className="sf-product-cat">{look.categoryName}</span>
                      </div>
                      <h3 className="sf-product-title">
                        <a href={look.href}>{look.name}</a>
                      </h3>
                      {look.summary && <p className="sf-body">{look.summary}</p>}
                      {look.specs.length > 0 && (
                        <ul className="sf-product-specs">
                          {look.specs.slice(0, 2).map((spec) => (
                            <li key={spec.key} className="sf-product-spec-row">
                              <span>{t(spec.label, locale, spec.key)}</span>
                              <span>
                                {spec.value}
                                {spec.unit ? ` ${spec.unit}` : ""}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            </div>
          </section>
        )}

        <section id="inquiry" className="sf-section" data-sf-section="inquiry-band">
          <div className="sf-container sf-inquiry-grid">
            <div className="sf-hero-copy">
              <p className="sf-eyebrow">
                {t({ zh: "打样技术对接", en: "Pattern Studio Inquiry" }, locale)}
              </p>
              <h2 className="sf-h2">
                {t(
                  {
                    zh: "提交参考样衣或技术资料包",
                    en: "Share Your Tech Pack or Reference Look",
                  },
                  locale
                )}
              </h2>
              <p className="sf-lead">
                {t(
                  {
                    zh: "欢迎发送款式草图、面料方向、尺码范围与目标数量，我们的制版与样衣团队将安排评估并回复。",
                    en: "Send your sketch, fabric direction, size range, and target quantities for pattern and sampling evaluation.",
                  },
                  locale
                )}
              </p>

              <hr className="sf-hero-rule" />

              <div style={{ display: "grid", gap: "0.5rem" }}>
                {dossier.contact.email && (
                  <p className="sf-body">
                    <a href={`mailto:${dossier.contact.email}`} className="sf-link-line">
                      {dossier.contact.email}
                    </a>
                  </p>
                )}
                {dossier.contact.phone && (
                  <p className="sf-body">
                    <a
                      href={`tel:${dossier.contact.phone.replace(/\s+/g, "")}`}
                      className="sf-link-line"
                    >
                      {dossier.contact.phone}
                    </a>
                  </p>
                )}
                {dossier.contact.addresses.map((addr, index) => (
                  <p key={`${addr.label}-${index}`} className="sf-body">
                    {addr.label ? `${addr.label}: ` : ""}
                    {t(addr.fullAddress, locale)}
                  </p>
                ))}
              </div>
            </div>

            <InquiryForm
              locale={locale}
              productContext={{ sourcePage: `/${locale}/craftsmanship` }}
            />
          </div>
        </section>
      </main>

      <SiteFooter locale={locale} />
    </>
  );
}
