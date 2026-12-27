import type { Metadata } from "next";
import { InquiryForm } from "../../../components/InquiryForm";
import { SiteFooter } from "../../../components/SiteFooter";
import { SiteHeader } from "../../../components/SiteHeader";
import {
  buildAlternates,
  buildCanonical,
  buildOrganizationJsonLd,
  dossier,
  getAllFaqs,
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
      zh: "小批量研发与贴牌",
      en: "Small-Batch Development",
    },
    locale
  );
  const description = t(
    {
      zh: "专为独立女装品牌打造的四阶段打样与小批量生产体系，兼顾灵活起订与品控标准。",
      en: "Structured four-stage sampling and small-batch production tailored for emerging womenswear labels.",
    },
    locale
  );

  return {
    title: `${title} — ${brand}`,
    description,
    alternates: {
      canonical: buildCanonical(`/${locale}/small-batch`),
      languages: buildAlternates("/small-batch"),
    },
  };
}

export default async function SmallBatchPage({ params }: PageProps) {
  const { locale } = await params;
  const brand = getBrand(locale);
  const categories = getCategories(locale);
  const products = getProducts(locale);
  const faqs = getAllFaqs(locale, 6);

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

  const heroLook = looksWithImages[2] ?? looksWithImages[0];
  const heroImage = heroLook?.primaryImage ?? dossier.heroMedia;
  const editorialLook = looksWithImages[3] ?? looksWithImages[1] ?? heroLook;
  const editorialImage = editorialLook?.primaryImage ?? dossier.heroMedia;

  const programPillars = [
    {
      title: t(
        {
          zh: "10 个工作日初样交付",
          en: "10-Day First Sample Turnaround",
        },
        locale
      ),
      description: t(
        {
          zh: "需求确认后 10 个工作日内完成首版试衣样制作，支持快速上身试穿与尺寸核验。",
          en: "First sample turnaround in 10 working days from brief approval, ready for fit and movement review.",
        },
        locale
      ),
    },
    {
      title: t(
        {
          zh: "单款 60 件灵活起订",
          en: "60-Piece Minimum Order per Style",
        },
        locale
      ),
      description: t(
        {
          zh: "面向独立设计师女装品牌提供单款 60 件起订的小批量精裁生产，降低库存压力。",
          en: "Flexible 60-piece minimum order quantity per style for independent labels launching focused collections.",
        },
        locale
      ),
    },
    {
      title: t(
        {
          zh: "月产能 1,800 件与逐批终检",
          en: "1,800-Piece Monthly Capacity",
        },
        locale
      ),
      description: t(
        {
          zh: "工坊具备每月 1,800 件小批量成衣产能，每批大货出货前均对照确认封样逐件核验。",
          en: "1,800-piece monthly small-batch capacity with batch-level final inspection against the approved sample.",
        },
        locale
      ),
    },
    {
      title: t(
        {
          zh: "定制织唛与洗水标贴牌",
          en: "Custom Woven & Care Labelling",
        },
        locale
      ),
      description: t(
        {
          zh: "按品牌方提供的图稿与缝制位置说明，完成定制主唛、尺码标与洗水标缝制及包装。",
          en: "Custom woven brand labels and care label placement executed from client artwork and placement notes.",
        },
        locale
      ),
    },
  ];

  const orgJsonLd = buildOrganizationJsonLd(locale);
  const faqJsonLd =
    faqs.length > 0
      ? {
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: faqs.map((item) => ({
            "@type": "Question",
            name: item.question,
            acceptedAnswer: {
              "@type": "Answer",
              text: item.answer,
            },
          })),
        }
      : null;

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(orgJsonLd) }}
      />
      {faqJsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }}
        />
      )}

      <SiteHeader locale={locale} currentPath={`/${locale}/small-batch`} />

      <main id="main-content">
        <section
          className="sf-section sf-section--flush sf-hero"
          data-sf-section="small-batch-hero"
        >
          <div className="sf-container sf-hero-grid">
            <div className="sf-hero-copy">
              <p className="sf-eyebrow">
                {brand} · {t({ zh: "小单研发", en: "Small-Batch Program" }, locale)}
              </p>

              <h1 className="sf-h1">
                {t(
                  {
                    zh: "小批量研发与贴牌",
                    en: "Small-Batch Development",
                  },
                  locale
                )}
              </h1>

              <hr className="sf-hero-rule" />

              <p className="sf-lead">
                {t(
                  {
                    zh: "专为独立女装品牌打造的四阶段打样与小批量生产体系，兼顾灵活起订与品控标准。",
                    en: "Structured four-stage sampling and small-batch production tailored for emerging womenswear labels.",
                  },
                  locale
                )}
              </p>

              {methodology && <p className="sf-body">{methodology}</p>}

              <div className="sf-hero-actions">
                <a href="#inquiry" className="sf-btn sf-btn--primary">
                  {t({ zh: "预约打样咨询", en: "Request a Sample" }, locale)}
                </a>
                <a href={`/${locale}/craftsmanship`} className="sf-link-line">
                  {t({ zh: "查看制版与试样工艺", en: "Fit & Pattern Atelier" }, locale)}
                </a>
              </div>
            </div>

            {heroImage && (
              <div className="sf-editorial-media">
                <img
                  src={heroImage.path}
                  alt={
                    heroLook
                      ? t(heroLook.primaryImage.alt, locale, heroLook.name)
                      : t(heroImage.alt, locale, brand)
                  }
                  width={heroImage.width}
                  height={heroImage.height}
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

        <section className="sf-section" data-sf-section="small-batch-pillars">
          <div className="sf-container">
            <div className="sf-section-head">
              <div className="sf-section-head__copy">
                <p className="sf-eyebrow">
                  {t({ zh: "小单研发标准", en: "Program Parameters" }, locale)}
                </p>
                <h2 className="sf-h2">
                  {t(
                    {
                      zh: "面向独立品牌的起订量、交期与贴牌规范",
                      en: "Lead Times, Minimums & Private Labelling",
                    },
                    locale
                  )}
                </h2>
              </div>

              <a href={primaryCategoryHref} className="sf-link-line">
                {t({ zh: "浏览成衣系列", en: "Explore Collections" }, locale)}
              </a>
            </div>

            <div
              className="sf-bento-grid"
              style={{ gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))" }}
            >
              {programPillars.map((pillar, index) => (
                <article key={pillar.title} className="sf-bento-card">
                  <span className="sf-sku">{String(index + 1).padStart(2, "0")}</span>
                  <h3 className="sf-h3">{pillar.title}</h3>
                  <p className="sf-body">{pillar.description}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {processSteps.length > 0 && (
          <section className="sf-section sf-section--dark" data-sf-section="process-steps">
            <div className="sf-container">
              <div className="sf-section-head">
                <div className="sf-section-head__copy">
                  <p className="sf-eyebrow">
                    {t({ zh: "四阶段合作流程", en: "Development Workflow" }, locale)}
                  </p>
                  <h2 className="sf-h2">
                    {t(
                      {
                        zh: "从款式沟通到终检出货",
                        en: "Four-Stage Sampling & Production",
                      },
                      locale
                    )}
                  </h2>
                </div>

                <a href="#inquiry" className="sf-btn sf-btn--outline">
                  {t({ zh: "提交打样需求", en: "Start Your Brief" }, locale)}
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

        <section className="sf-section sf-section--surface" data-sf-section="private-labelling">
          <div className="sf-container sf-editorial-grid">
            {editorialImage && (
              <div className="sf-editorial-media">
                <img
                  src={editorialImage.path}
                  alt={
                    editorialLook
                      ? t(editorialLook.primaryImage.alt, locale, editorialLook.name)
                      : t(editorialImage.alt, locale, brand)
                  }
                  width={editorialImage.width}
                  height={editorialImage.height}
                  className="sf-editorial-img"
                  loading="lazy"
                />
              </div>
            )}

            <div className="sf-hero-copy">
              <p className="sf-eyebrow">
                {t({ zh: "工坊标准与服务区域", en: "Finishing & Regions" }, locale)}
              </p>
              <h2 className="sf-h2">
                {t(
                  {
                    zh: "逐批对照封样核验，支持独立品牌贴牌交付",
                    en: "Consistent Finishing for Independent Labels",
                  },
                  locale
                )}
              </h2>
              <p className="sf-lead">{companySummary}</p>
              {regions.length > 0 && (
                <p className="sf-body">
                  {t(
                    {
                      zh: `合作覆盖区域：${regions.join(" · ")}`,
                      en: `Serving emerging and independent womenswear labels across ${regions.join(" and ")}.`,
                    },
                    locale
                  )}
                </p>
              )}

              {highlights.length > 0 && (
                <ul className="sf-product-specs">
                  {highlights.map((item, index) => (
                    <li
                      key={t(item.title, locale, `highlight-${index}`)}
                      className="sf-product-spec-row"
                    >
                      <span>{t(item.title, locale)}</span>
                      <span>{t(item.description, locale)}</span>
                    </li>
                  ))}
                </ul>
              )}

              <div>
                <a href={`/${locale}/about`} className="sf-link-line">
                  {t({ zh: "了解工作室详情", en: "About the Studio" }, locale)}
                </a>
              </div>
            </div>
          </div>
        </section>

        {faqs.length > 0 && (
          <section className="sf-section" data-sf-section="faq-section">
            <div className="sf-container">
              <div className="sf-section-head">
                <div className="sf-section-head__copy">
                  <p className="sf-eyebrow">
                    {t({ zh: "合作答疑", en: "Production FAQ" }, locale)}
                  </p>
                  <h2 className="sf-h2">
                    {t(
                      {
                        zh: "小批量生产与打样常见问题",
                        en: "Minimums, Lead Times & Sampling Questions",
                      },
                      locale
                    )}
                  </h2>
                </div>
              </div>

              <div className="sf-faq-list">
                {faqs.map((faq) => (
                  <details key={faq.id} className="sf-faq-item">
                    <summary className="sf-faq-summary">
                      <span>{faq.question}</span>
                      <span aria-hidden="true">+</span>
                    </summary>
                    <p className="sf-faq-answer">{faq.answer}</p>
                  </details>
                ))}
              </div>
            </div>
          </section>
        )}

        <section
          id="inquiry"
          className="sf-section sf-section--surface"
          data-sf-section="inquiry-band"
        >
          <div className="sf-container sf-inquiry-grid">
            <div className="sf-hero-copy">
              <p className="sf-eyebrow">
                {t({ zh: "小单研发咨询", en: "Small-Batch Inquiry" }, locale)}
              </p>
              <h2 className="sf-h2">
                {t(
                  {
                    zh: "预约小批量打样与生产排期",
                    en: "Request Sampling & Batch Scheduling",
                  },
                  locale
                )}
              </h2>
              <p className="sf-lead">
                {t(
                  {
                    zh: "请提供款式草图、面料方向、尺码分布与目标件数，我们的团队将为您安排打样评估与排期回复。",
                    en: "Share your brief, fabric direction, size range, and target quantities for sampling and batch scheduling.",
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
              productContext={{ sourcePage: `/${locale}/small-batch` }}
            />
          </div>
        </section>
      </main>

      <SiteFooter locale={locale} />
    </>
  );
}
