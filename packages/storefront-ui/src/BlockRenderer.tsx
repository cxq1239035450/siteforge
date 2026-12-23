import React from "react";
import { RfqFormClient, ComparisonFilter, type RfqProductContext } from "./RfqFormClient";

export interface BlockPresentation {
  variant?: string;
  tone?: "default" | "tinted" | "dark" | "brand";
  columns?: "2" | "3" | "4";
  mediaRatio?: "auto" | "16:9" | "4:3" | "1:1" | "3:4";
}

export interface StorefrontBlock {
  blockId: string;
  blockType: string;
  props: Record<string, unknown>;
  sourceFactRefs?: string[];
  presentation?: BlockPresentation;
}

/** 独立站向后兼容别名。 */
export type StandaloneBlock = StorefrontBlock;

interface BlockImage {
  src: string;
  alt: string;
  width: number;
  height: number;
}

interface HeroProps {
  badge?: string;
  headline: string;
  subheadline?: string;
  primaryCtaLabel: string;
  primaryCtaHref: string;
  secondaryCtaLabel?: string;
  secondaryCtaHref?: string;
  collectionLinks?: Array<{ label: string; href: string; count: number }>;
  heroImage?: BlockImage;
  featuredLink?: { label: string; sku?: string; href: string };
  spotlightTitle?: string;
  highlights?: string[];
  metrics: Array<{ label: string; value: string; unit?: string }>;
}

interface BrandWallProps {
  eyebrow?: string;
  heading: string;
  subheading?: string;
  brands: Array<{ name: string; logoUrl?: string }>;
  certifications?: string[];
  regions?: string[];
}

interface HighlightsProps {
  eyebrow?: string;
  heading: string;
  intro?: string;
  items: Array<{
    title: string;
    description: string;
    icon?: string;
    badge?: string;
    verifiedSource?: string;
  }>;
}

interface TopicIndexProps {
  eyebrow?: string;
  heading: string;
  intro?: string;
  countLabel?: string;
  items: Array<{
    name: string;
    note?: string;
    productCount: number;
    products: Array<{ name: string; href: string }>;
  }>;
}

interface CategoryProps {
  eyebrow?: string;
  heading: string;
  subheading?: string;
  unitLabel?: string;
  categories: Array<{
    slug: string;
    name: string;
    description: string;
    productCount: number;
    href: string;
    coverImage?: BlockImage;
    sampleTags?: string[];
  }>;
}

interface ShowcaseProps {
  eyebrow?: string;
  heading: string;
  subheading?: string;
  ctaLabel?: string;
  products: Array<{
    slug: string;
    sku: string;
    name: string;
    summary: string;
    categoryName?: string;
    href: string;
    image?: BlockImage;
    keyFacts: Array<{ label: string; value: string }>;
    tags: string[];
  }>;
}

interface SpecTableProps {
  eyebrow?: string;
  heading: string;
  summary?: string;
  sku?: string;
  caption: string;
  applications: string[];
  gallery?: BlockImage[];
  pendingLabel?: string;
  columnLabels?: { parameter: string; value: string; source: string };
  specs: Array<{ key: string; label: string; value: string; unit?: string; verifiedSource: string }>;
  attributes?: Array<{ key: string; label: string; value: string; verifiedSource: string }>;
}

interface ComparisonProps {
  eyebrow?: string;
  heading: string;
  caption: string;
  specColumns: Array<{ key: string; label: string }>;
  rows: Array<{ sku: string; productName: string; href: string; values: Record<string, string> }>;
}

interface FactoryProps {
  eyebrow?: string;
  heading: string;
  legalName?: string;
  foundedYear?: number;
  methodology?: string;
  pendingLabel?: string;
  certifications: string[];
  clientRegions?: string[];
  regionHeading?: string;
  gallery?: BlockImage[];
  metrics?: Array<{ label: string; value: string; unit?: string }>;
  addresses: Array<{ label: string; countryCode: string; fullAddress: string }>;
}

interface ProcessProps {
  eyebrow?: string;
  heading: string;
  subheading?: string;
  steps: Array<{ stepNumber: string; title: string; description: string }>;
}

interface FaqProps {
  eyebrow?: string;
  heading: string;
  groupName?: string;
  items: Array<{ id: string; question: string; answer: string }>;
}

interface RfqProps {
  eyebrow?: string;
  heading: string;
  subheading: string;
  tenantId: string;
  locale: string;
  contactEmail?: string;
  contactPhone?: string;
  whatsapp?: string;
  submitEndpoint: string;
  product?: RfqProductContext;
  choices?: Record<string, RfqProductContext>;
  formLabels?: {
    requirementsLabel?: string;
    requirementsHint?: string;
    submitLabel?: string;
  };
}

/** 优先在尺寸分隔符处换行，保持单个数值完整。 */
function wrapMeasurement(value: string) {
  return value.split(/(?=×)|(?<=\/)/).map((part, index) => (
    <React.Fragment key={index}>
      {index > 0 && <wbr />}
      {part}
    </React.Fragment>
  ));
}

/** 渲染核心优势与视觉占位卡片共用的轻量语义矢量图标，零外部图标库依赖。 */
function FeatureIconSvg({ name }: { name?: string }) {
  switch (name) {
    case "sparkles":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09zM18.259 8.715L18 9.75l-.259-1.035a3.375 3.375 0 00-2.455-2.456L14.25 6l1.036-.259a3.375 3.375 0 002.455-2.456L18 2.25l.259 1.035a3.375 3.375 0 002.456 2.456L21.75 6l-1.035.259a3.375 3.375 0 00-2.456 2.456z" />
        </svg>
      );
    case "award":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <circle cx="12" cy="9" r="5.25" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M8.5 13.2L7 21l5-2.6L17 21l-1.5-7.8" />
        </svg>
      );
    case "globe":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <path strokeLinecap="round" d="M3.6 9h16.8M3.6 15h16.8M12 3c2.6 2.5 4 5.6 4 9s-1.4 6.5-4 9c-2.6-2.5-4-5.6-4-9s1.4-6.5 4-9z" />
        </svg>
      );
    case "shield":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 3l7.5 3v5.6c0 4.6-3.1 8.6-7.5 9.9-4.4-1.3-7.5-5.3-7.5-9.9V6L12 3z" />
          <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.2l2 2 4-4.2" />
        </svg>
      );
    case "layers":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 3.5L3.5 8 12 12.5 20.5 8 12 3.5zM3.5 12.5L12 17l8.5-4.5M3.5 16.5L12 21l8.5-4.5" />
        </svg>
      );
    case "bolt":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 2.5L5.5 13h6l-1 8.5L18.5 11h-6l1-8.5z" />
        </svg>
      );
    case "factory":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M3 20.5h18M4.5 20.5V9.5l5 3V9.5l5 3V6.5h5v14M8 16.5h1.5M13 16.5h1.5" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
          <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
          <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
          <rect x="13.5" y="13.5" width="7" height="7" rx="1.5" />
        </svg>
      );
  }
}

/** 提取品牌或产品名称前两个字符用于无图视觉封面的几何徽标。 */
function shortMonogram(label: string): string {
  return (
    label
      .replace(/[^a-zA-Z0-9\u4e00-\u9fa5]/g, "")
      .slice(0, 2)
      .toUpperCase() || "SF"
  );
}

/** 汇总单个区块的变体、色调、列数与画幅数据属性，并在预览设计台模式下附带定位锚点。 */
function sectionAttrs(
  block: StorefrontBlock,
  inspectable = false
): Record<string, string | undefined> {
  const pres = block.presentation;
  return {
    ...(inspectable
      ? {
          "data-sf-block-id": block.blockId,
          "data-sf-block-type": block.blockType,
          "data-sf-variant": pres?.variant ?? "default",
        }
      : {}),
    ...(pres?.variant ? { "data-variant": pres.variant } : {}),
    ...(pres?.tone && pres.tone !== "default" ? { "data-tone": pres.tone } : {}),
    ...(pres?.columns ? { "data-columns": pres.columns } : {}),
    ...(pres?.mediaRatio && pres.mediaRatio !== "auto" ? { "data-media-ratio": pres.mediaRatio } : {}),
  };
}

/** 按区块协议顺序渲染客户独立站语义化 SSR 区块，平台托管端与独立导出站共用同一源码。 */
export function BlockRenderer({
  blocks,
  sections,
  linkPrefix = "",
  mediaPrefix = "",
  inspectable = false,
}: {
  blocks: StorefrontBlock[];
  sections?: Record<string, React.ReactNode>;
  linkPrefix?: string;
  mediaPrefix?: string;
  inspectable?: boolean;
}) {
  /** 为多租户本地预览路径自动补齐站点路由前缀。 */
  const resolveHref = (href: string) =>
    href.startsWith("/") && linkPrefix ? `${linkPrefix}${href}` : href;

  /** 将 /media/* 静态资源解析到当前站点工作区媒体路由。 */
  const resolveMedia = (src: string) =>
    src.startsWith("/media/") && mediaPrefix ? `${mediaPrefix}${src}` : src;

  return (
    <>
      {blocks.map((block, index) => {
        if (sections && Object.hasOwn(sections, block.blockId)) {
          const section = sections[block.blockId];
          if (inspectable && section) {
            return <div key={block.blockId} {...sectionAttrs(block, true)}>{section}</div>;
          }
          return <React.Fragment key={block.blockId}>{section}</React.Fragment>;
        }
        const HeadingTag = index === 0 ? "h1" : "h2";
        const presAttrs = sectionAttrs(block, inspectable);

        switch (block.blockType) {
          case "HeroMetricsBlock": {
            const p = block.props as unknown as HeroProps;
            const hasValidImage = Boolean(
              p.heroImage &&
                (p.heroImage.src.startsWith("http") || p.heroImage.src.startsWith("/"))
            );
            const hasSpotlight =
              !hasValidImage && Boolean(p.highlights && p.highlights.length > 0);
            const splitClass =
              hasValidImage || hasSpotlight
                ? "sf-hero-split has-visual"
                : "sf-hero-split";

            return (
              <section
                key={block.blockId}
                className={hasValidImage ? "sf-hero has-hero-image" : "sf-hero"}
                {...presAttrs}
              >
                <div className="sf-container sf-hero-inner">
                  <div className={splitClass}>
                    <div className="sf-hero-copy">
                      {p.badge ? <p className="sf-badge">{p.badge}</p> : null}
                      <HeadingTag className="sf-hero-title">
                        {p.headline}
                      </HeadingTag>
                      {p.subheadline ? (
                        <p className="sf-hero-lead">{p.subheadline}</p>
                      ) : null}
                      <div className="sf-cta-row">
                        <a
                          className="sf-btn"
                          href={resolveHref(p.primaryCtaHref)}
                        >
                          {p.primaryCtaLabel}
                        </a>
                        {p.secondaryCtaLabel && p.secondaryCtaHref ? (
                          <a
                            className="sf-btn sf-btn-secondary"
                            href={resolveHref(p.secondaryCtaHref)}
                          >
                            {p.secondaryCtaLabel}
                          </a>
                        ) : null}
                      </div>
                      {p.collectionLinks?.length ? (
                        <nav className="sf-collection-links" aria-label={p.secondaryCtaLabel}>
                          {p.collectionLinks.map((link) => (
                            <a key={link.href} href={resolveHref(link.href)}>
                              {link.label}
                              <small>
                                ({link.count}) <span aria-hidden="true">↗</span>
                              </small>
                            </a>
                          ))}
                        </nav>
                      ) : null}
                    </div>

                    {hasValidImage && p.heroImage ? (
                      <div className="sf-hero-media">
                        <img
                          src={resolveMedia(p.heroImage.src)}
                          alt={p.heroImage.alt}
                          width={p.heroImage.width}
                          height={p.heroImage.height}
                          fetchPriority={index === 0 ? "high" : undefined}
                          loading={index === 0 ? undefined : "lazy"}
                        />
                        {p.featuredLink ? (
                          <a
                            className="sf-hero-product"
                            href={resolveHref(p.featuredLink.href)}
                          >
                            {p.featuredLink.sku ? (
                              <span>{p.featuredLink.sku}</span>
                            ) : null}
                            {p.featuredLink.label}
                            <span aria-hidden="true">→</span>
                          </a>
                        ) : null}
                      </div>
                    ) : hasSpotlight && p.highlights ? (
                      <aside
                        className="sf-hero-spotlight"
                        aria-label={p.spotlightTitle ?? "Core capabilities"}
                      >
                        <div className="sf-spotlight-head">
                          <span className="sf-spotlight-icon">
                            <FeatureIconSvg name="layers" />
                          </span>
                          <span>{p.spotlightTitle ?? "Core Capabilities"}</span>
                        </div>
                        <ul className="sf-spotlight-list">
                          {p.highlights.map((item) => (
                            <li key={item}>
                              <span className="sf-spotlight-dot" aria-hidden="true" />
                              <span>{item}</span>
                            </li>
                          ))}
                        </ul>
                      </aside>
                    ) : null}
                  </div>

                  {p.metrics.length > 0 ? (
                    <dl className="sf-metrics-grid">
                      {p.metrics.map((m) => (
                        <div
                          key={`${m.label}-${m.value}`}
                          className="sf-metric-card"
                        >
                          <dt>{m.label}</dt>
                          <dd>
                            {wrapMeasurement(String(m.value))}
                            {m.unit ? (
                              <span className="sf-metric-unit"> {m.unit}</span>
                            ) : null}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  ) : null}
                </div>
              </section>
            );
          }

          case "BrandLogoWallBlock": {
            const p = block.props as unknown as BrandWallProps;
            if (!p.brands?.length && !p.certifications?.length) return null;
            const headingId = `${block.blockId}-heading`;
            return (
              <section
                key={block.blockId}
                className="sf-section sf-brand-wall-section"
                aria-labelledby={headingId}
                {...presAttrs}
              >
                <div className="sf-container">
                  <div className="sf-brand-wall-head">
                    <div>
                      <span className="sf-eyebrow">
                        {p.eyebrow ?? "TRUSTED PARTNERSHIPS"}
                      </span>
                      <HeadingTag id={headingId} className="sf-brand-wall-title">
                        {p.heading}
                      </HeadingTag>
                      {p.subheading ? (
                        <p className="sf-section-subtitle">{p.subheading}</p>
                      ) : null}
                    </div>
                    {p.regions && p.regions.length > 0 ? (
                      <div className="sf-brand-regions">
                        {p.regions.slice(0, 6).map((reg) => (
                          <span key={reg} className="sf-pill-neutral">
                            {reg}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>

                  {p.brands.length > 0 ? (
                    <ul className="sf-brand-wall-grid">
                      {p.brands.map((brand) => (
                        <li key={brand.name} className="sf-brand-tile">
                          <span className="sf-brand-tile-mark" aria-hidden="true">
                            {shortMonogram(brand.name)}
                          </span>
                          <span className="sf-brand-tile-name">{brand.name}</span>
                        </li>
                      ))}
                    </ul>
                  ) : p.certifications && p.certifications.length > 0 ? (
                    <div className="sf-cert-grid">
                      {p.certifications.map((cert) => (
                        <span key={cert} className="sf-cert-pill">
                          <span className="sf-cert-check" aria-hidden="true">
                            ✓
                          </span>
                          <span>{cert}</span>
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>
              </section>
            );
          }

          case "FeatureHighlightsBlock": {
            const p = block.props as unknown as HighlightsProps;
            if (!p.items || p.items.length === 0) return null;
            const headingId = `${block.blockId}-heading`;
            return (
              <section
                key={block.blockId}
                className="sf-section sf-feature-section"
                aria-labelledby={headingId}
                {...presAttrs}
              >
                <div className="sf-container">
                  <div className="sf-section-header">
                    <span className="sf-eyebrow">
                      {p.eyebrow ?? "CORE STRENGTHS"}
                    </span>
                    <HeadingTag id={headingId} className="sf-section-title">
                      {p.heading}
                    </HeadingTag>
                    {p.intro ? (
                      <p className="sf-feature-intro">{p.intro}</p>
                    ) : null}
                  </div>
                  <div className="sf-feature-grid">
                    {p.items.map((item, idx) => (
                      <article key={item.title} className="sf-feature-card">
                        <div className="sf-feature-card-top">
                          <span className="sf-feature-icon">
                            <FeatureIconSvg name={item.icon} />
                          </span>
                          <span className="sf-feature-index" aria-hidden="true">
                            {item.badge ?? String(idx + 1).padStart(2, "0")}
                          </span>
                        </div>
                        <div className="sf-feature-body">
                          <h3>{item.title}</h3>
                          <p>{item.description}</p>
                        </div>
                      </article>
                    ))}
                  </div>
                </div>
              </section>
            );
          }

          case "TopicIndexBlock": {
            const p = block.props as unknown as TopicIndexProps;
            if (!p.items?.length) return null;
            const headingId = `${block.blockId}-heading`;
            return (
              <section
                key={block.blockId}
                className="sf-section"
                aria-labelledby={headingId}
                {...presAttrs}
              >
                <div className="sf-container">
                  <div className="sf-section-header">
                    {p.eyebrow ? (
                      <span className="sf-eyebrow">{p.eyebrow}</span>
                    ) : null}
                    <HeadingTag id={headingId} className="sf-section-title">
                      {p.heading}
                    </HeadingTag>
                    {p.intro ? (
                      <p className="sf-feature-intro">{p.intro}</p>
                    ) : null}
                  </div>
                  <div className="sf-feature-grid">
                    {p.items.map((item) => (
                      <article key={item.name} className="sf-feature-card">
                        <div className="sf-feature-card-top">
                          <span className="sf-feature-index">
                            {item.productCount}
                            {p.countLabel ? ` ${p.countLabel}` : ""}
                          </span>
                        </div>
                        <h3>{item.name}</h3>
                        {item.note ? <p>{item.note}</p> : null}
                        <ul>
                          {item.products.map((prod) => (
                            <li key={prod.href}>
                              <a href={resolveHref(prod.href)}>{prod.name}</a>
                            </li>
                          ))}
                        </ul>
                      </article>
                    ))}
                  </div>
                </div>
              </section>
            );
          }

          case "CategoryMatrixBlock": {
            const p = block.props as unknown as CategoryProps;
            if (!p.categories || p.categories.length === 0) return null;
            return (
              <section
                id="catalog"
                key={block.blockId}
                className="sf-section sf-section-alt sf-category-section"
                {...presAttrs}
              >
                <div className="sf-container">
                  <div className="sf-section-header">
                    <span className="sf-eyebrow">
                      {p.eyebrow ?? "PRODUCT PORTFOLIO"}
                    </span>
                    <HeadingTag className="sf-section-title">
                      {p.heading}
                    </HeadingTag>
                    {p.subheading ? (
                      <p className="sf-section-subtitle">{p.subheading}</p>
                    ) : null}
                  </div>
                  <div className="sf-card-grid">
                    {p.categories.map((cat) => {
                      const hasCover = Boolean(
                        cat.coverImage &&
                          (cat.coverImage.src.startsWith("/") ||
                            cat.coverImage.src.startsWith("http"))
                      );
                      return (
                        <article
                          key={cat.slug}
                          className={hasCover ? "sf-card has-cover" : "sf-card"}
                        >
                          {hasCover && cat.coverImage ? (
                            <img
                              className="sf-card-cover"
                              src={resolveMedia(cat.coverImage.src)}
                              alt={cat.coverImage.alt}
                              width={cat.coverImage.width}
                              height={cat.coverImage.height}
                              loading="lazy"
                            />
                          ) : null}
                          <h3>
                            <a
                              className="sf-card-link"
                              href={resolveHref(cat.href)}
                            >
                              {cat.name}
                            </a>
                          </h3>
                          <div className="sf-card-content">
                            <p>{cat.description}</p>
                            {cat.sampleTags && cat.sampleTags.length > 0 ? (
                              <div className="sf-tag-row">
                                {cat.sampleTags.map((tag) => (
                                  <span key={tag} className="sf-tag-chip">
                                    {tag}
                                  </span>
                                ))}
                              </div>
                            ) : null}
                          </div>
                          <footer>
                            <span className="sf-pill-neutral">
                              {cat.productCount} {p.unitLabel ?? "models verified"}
                            </span>
                            <span aria-hidden="true">→</span>
                          </footer>
                        </article>
                      );
                    })}
                  </div>
                </div>
              </section>
            );
          }

          case "ProductShowcaseGridBlock": {
            const p = block.props as unknown as ShowcaseProps;
            if (!p.products || p.products.length === 0) return null;
            const headingId = `${block.blockId}-heading`;
            return (
              <section
                key={block.blockId}
                className="sf-section sf-showcase-section"
                aria-labelledby={headingId}
                {...presAttrs}
              >
                <div className="sf-container">
                  <div className="sf-section-header">
                    <span className="sf-eyebrow">
                      {p.eyebrow ?? "FEATURED CATALOG"}
                    </span>
                    <HeadingTag id={headingId} className="sf-section-title">
                      {p.heading}
                    </HeadingTag>
                    {p.subheading ? (
                      <p className="sf-section-subtitle">{p.subheading}</p>
                    ) : null}
                  </div>

                  <div className="sf-product-grid">
                    {p.products.map((prod, position) => {
                      const firstCard = index === 0 && position === 0;
                      const hasImg = Boolean(
                        prod.image &&
                          (prod.image.src.startsWith("/") ||
                            prod.image.src.startsWith("http"))
                      );
                      return (
                        <article
                          key={prod.slug}
                          className={
                            hasImg
                              ? "sf-product-card has-image"
                              : "sf-product-card"
                          }
                        >
                          {hasImg && prod.image ? (
                            <img
                              className="sf-product-img"
                              src={resolveMedia(prod.image.src)}
                              alt={prod.image.alt}
                              width={prod.image.width}
                              height={prod.image.height}
                              fetchPriority={firstCard ? "high" : undefined}
                              loading={firstCard ? "eager" : "lazy"}
                            />
                          ) : (
                            <div
                              className="sf-product-visual-placeholder"
                              aria-hidden="true"
                            >
                              <span className="sf-placeholder-monogram">
                                {shortMonogram(prod.sku || prod.name)}
                              </span>
                              {prod.categoryName ? (
                                <span className="sf-placeholder-cat">
                                  {prod.categoryName}
                                </span>
                              ) : null}
                            </div>
                          )}

                          <header className="sf-product-head">
                            <div className="sf-product-badges">
                              {prod.sku ? (
                                <span className="sf-sku-chip">{prod.sku}</span>
                              ) : null}
                              {prod.categoryName ? (
                                <span className="sf-cat-chip">
                                  {prod.categoryName}
                                </span>
                              ) : null}
                            </div>
                            <h3>
                              <a
                                className="sf-card-link"
                                href={resolveHref(prod.href)}
                              >
                                {prod.name}
                              </a>
                            </h3>
                          </header>

                          <div className="sf-product-body">
                            <p className="sf-product-summary">{prod.summary}</p>
                            {prod.keyFacts.length > 0 ? (
                              <dl className="sf-product-facts">
                                {prod.keyFacts.map((fact) => (
                                  <div key={fact.label}>
                                    <dt>{fact.label}</dt>
                                    <dd>{wrapMeasurement(fact.value)}</dd>
                                  </div>
                                ))}
                              </dl>
                            ) : prod.tags.length > 0 ? (
                              <div className="sf-tag-row">
                                {prod.tags.map((tag) => (
                                  <span key={tag} className="sf-tag-chip">
                                    {tag}
                                  </span>
                                ))}
                              </div>
                            ) : null}
                          </div>

                          <footer className="sf-product-foot">
                            <span>{p.ctaLabel ?? "View Specifications"}</span>
                            <span aria-hidden="true">→</span>
                          </footer>
                        </article>
                      );
                    })}
                  </div>
                </div>
              </section>
            );
          }

          case "ProductSpecTableBlock": {
            const p = block.props as unknown as SpecTableProps;
            const captionId = `${block.blockId}-caption`;
            const rows = [
              ...p.specs.map((spec) => ({
                key: `spec-${spec.key}`,
                label: spec.label,
                value: `${spec.value}${spec.unit ? ` ${spec.unit}` : ""}`,
                verifiedSource: spec.verifiedSource,
              })),
              ...(p.attributes ?? []).map((attr) => ({
                key: `attr-${attr.key}`,
                label: attr.label,
                value: attr.value,
                verifiedSource: attr.verifiedSource,
              })),
            ];
            const cols = p.columnLabels ?? {
              parameter: "Parameter",
              value: "Value",
              source: "Source Anchor",
            };

            return (
              <section key={block.blockId} className="sf-section" {...presAttrs}>
                <div className="sf-container">
                  <div className="sf-section-header">
                    <span className="sf-eyebrow">
                      {p.eyebrow ?? "VERIFIED DATASHEET"}
                    </span>
                    <HeadingTag className="sf-section-title">
                      {p.heading}
                    </HeadingTag>
                    {p.summary ? (
                      <p className="sf-section-subtitle">{p.summary}</p>
                    ) : null}
                  </div>

                  {p.sku || p.applications.length > 0 ? (
                    <div className="sf-spec-meta-bar">
                      {p.sku ? (
                        <span className="sf-pill-neutral">SKU · {p.sku}</span>
                      ) : null}
                      {p.applications.map((app) => (
                        <span key={app} className="sf-pill-neutral">
                          {app}
                        </span>
                      ))}
                    </div>
                  ) : null}

                  {p.gallery && p.gallery.length > 1 ? (
                    <div className="sf-spec-gallery">
                      {p.gallery.map((img) => (
                        <img
                          key={img.src}
                          src={resolveMedia(img.src)}
                          alt={img.alt}
                          width={img.width}
                          height={img.height}
                          loading="lazy"
                        />
                      ))}
                    </div>
                  ) : null}

                  {rows.length === 0 ? (
                    p.pendingLabel ? (
                      <p className="sf-pending">{p.pendingLabel}</p>
                    ) : null
                  ) : (
                    <div
                      tabIndex={0}
                      role="region"
                      aria-labelledby={captionId}
                      className="table-wrapper"
                    >
                      <table
                        className="sf-data-table"
                        style={
                          {
                            "--label-2": `"${cols.value.replace(/"/g, "")}"`,
                            "--label-3": `"${cols.source.replace(/"/g, "")}"`,
                          } as React.CSSProperties
                        }
                      >
                        <caption id={captionId}>{p.caption}</caption>
                        <thead>
                          <tr>
                            <th scope="col">{cols.parameter}</th>
                            <th scope="col">{cols.value}</th>
                            <th scope="col">{cols.source}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {rows.map((row) => (
                            <tr key={row.key}>
                              <th scope="row">{row.label}</th>
                              <td className="sf-td-mono">{row.value}</td>
                              <td>
                                <span className="sf-td-source">
                                  {row.verifiedSource}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </section>
            );
          }

          case "ComparisonMatrixBlock": {
            const p = block.props as unknown as ComparisonProps;
            if (p.rows.length === 0) return null;
            const captionId = `${block.blockId}-caption`;
            const cssVars: Record<string, string> = { "--label-2": '"SKU"' };
            p.specColumns.forEach((col, i) => {
              cssVars[`--label-${i + 3}`] = `"${col.label.replace(/"/g, "")}"`;
            });

            return (
              <section
                key={block.blockId}
                className="sf-section sf-section-alt"
                {...presAttrs}
              >
                <div className="sf-container">
                  <div className="sf-section-header">
                    <span className="sf-eyebrow">
                      {p.eyebrow ?? "PARAMETER MATRIX"}
                    </span>
                    <HeadingTag className="sf-section-title">
                      {p.heading}
                    </HeadingTag>
                  </div>
                  <ComparisonFilter
                    captionId={captionId}
                    zh={/[一-龥]/.test(p.heading)}
                  />
                  <div
                    tabIndex={0}
                    role="region"
                    aria-labelledby={captionId}
                    className="table-wrapper"
                  >
                    <table
                      className="sf-data-table"
                      style={cssVars as React.CSSProperties}
                    >
                      <caption id={captionId}>{p.caption}</caption>
                      <thead>
                        <tr>
                          <th scope="col">
                            {/[一-龥]/.test(p.heading) ? "型号" : "Model"}
                          </th>
                          <th scope="col">SKU</th>
                          {p.specColumns.map((col) => (
                            <th key={col.key} scope="col">
                              {col.label}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {p.rows.map((row) => (
                          <tr key={row.sku}>
                            <th scope="row">
                              <a href={resolveHref(row.href)}>
                                {row.productName}
                              </a>
                            </th>
                            <td className="sf-td-mono">{row.sku}</td>
                            {p.specColumns.map((col) => (
                              <td key={col.key} className="sf-td-mono">
                                {row.values[col.key] ?? "—"}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </section>
            );
          }

          case "FactoryProofGalleryBlock": {
            const p = block.props as unknown as FactoryProps;
            const validGallery = (p.gallery ?? []).filter(
              (img) => img.src.startsWith("/") || img.src.startsWith("http")
            );
            return (
              <section
                key={block.blockId}
                className="sf-section sf-factory-section"
                {...presAttrs}
              >
                <div className="sf-container">
                  <div className="sf-section-header">
                    <span className="sf-eyebrow">
                      {p.eyebrow ?? "MANUFACTURING & QUALITY"}
                    </span>
                    <HeadingTag className="sf-section-title">
                      {p.heading}
                    </HeadingTag>
                  </div>

                  {validGallery.length > 0 ? (
                    <div className="sf-factory-gallery">
                      {validGallery.slice(0, 3).map((img) => (
                        <figure key={img.src} className="sf-factory-photo">
                          <img
                            src={resolveMedia(img.src)}
                            alt={img.alt}
                            width={img.width}
                            height={img.height}
                            loading="lazy"
                          />
                        </figure>
                      ))}
                    </div>
                  ) : null}

                  <div className="sf-factory-grid">
                    <div className="sf-factory-panel">
                      <div className="sf-factory-entity">
                        {p.legalName ? (
                          <strong>{p.legalName}</strong>
                        ) : p.pendingLabel ? (
                          <strong className="sf-pending">
                            {p.pendingLabel}
                          </strong>
                        ) : null}
                        {p.foundedYear ? (
                          <span className="sf-pill-neutral">
                            Est. {p.foundedYear}
                          </span>
                        ) : null}
                      </div>
                      {p.methodology ? (
                        <p className="sf-factory-methodology">{p.methodology}</p>
                      ) : null}
                      {p.metrics && p.metrics.length > 0 ? (
                        <dl className="sf-factory-kpis">
                          {p.metrics.slice(0, 6).map((m) => (
                            <div key={`${m.label}-${m.value}`}>
                              <dt>{m.label}</dt>
                              <dd>
                                {m.value}
                                {m.unit ? ` ${m.unit}` : ""}
                              </dd>
                            </div>
                          ))}
                        </dl>
                      ) : null}
                      {p.certifications.length > 0 ? (
                        <div className="sf-cert-grid">
                          {p.certifications.map((cert) => (
                            <span key={cert} className="sf-cert-pill">
                              <span
                                className="sf-cert-check"
                                aria-hidden="true"
                              >
                                ✓
                              </span>
                              <span>{cert}</span>
                            </span>
                          ))}
                        </div>
                      ) : null}
                    </div>

                    <div className="sf-address-list">
                      {p.addresses.map((addr) => (
                        <div key={addr.label} className="sf-address-card">
                          <div className="sf-address-head">
                            <span>{addr.label}</span>
                            <span className="sf-pill-neutral">
                              {addr.countryCode}
                            </span>
                          </div>
                          <p>{addr.fullAddress}</p>
                        </div>
                      ))}
                      {p.addresses.length === 0 && p.pendingLabel ? (
                        <div className="sf-address-card">
                          <div className="sf-address-head">
                            <span>Address</span>
                          </div>
                          <p className="sf-pending">{p.pendingLabel}</p>
                        </div>
                      ) : null}
                      {p.clientRegions && p.clientRegions.length > 0 ? (
                        <div className="sf-address-card">
                          <div className="sf-address-head">
                            <span>
                              {p.regionHeading ?? "Service & Delivery Regions"}
                            </span>
                          </div>
                          <p>{p.clientRegions.join(" · ")}</p>
                        </div>
                      ) : null}
                    </div>
                  </div>
                </div>
              </section>
            );
          }

          case "ProcessTimelineBlock": {
            const p = block.props as unknown as ProcessProps;
            if (!p.steps || p.steps.length === 0) return null;
            const headingId = `${block.blockId}-heading`;
            return (
              <section
                key={block.blockId}
                className="sf-section sf-section-alt sf-process-section"
                aria-labelledby={headingId}
                {...presAttrs}
              >
                <div className="sf-container sf-process-shell">
                  <div className="sf-section-header">
                    <span className="sf-eyebrow">
                      {p.eyebrow ?? "PRODUCTION WORKFLOW"}
                    </span>
                    <HeadingTag id={headingId} className="sf-section-title">
                      {p.heading}
                    </HeadingTag>
                    {p.subheading ? (
                      <p className="sf-section-subtitle">{p.subheading}</p>
                    ) : null}
                  </div>
                  <ol className="sf-process-grid">
                    {p.steps.map((step) => (
                      <li key={step.stepNumber} className="sf-process-step">
                        <span className="sf-process-num" aria-hidden="true">
                          {step.stepNumber}
                        </span>
                        <div className="sf-process-copy">
                          <h3>{step.title}</h3>
                          <p>{step.description}</p>
                        </div>
                      </li>
                    ))}
                  </ol>
                </div>
              </section>
            );
          }

          case "BuyerFaqAccordionBlock": {
            const p = block.props as unknown as FaqProps;
            const headingId = `${block.blockId}-heading`;
            return (
              <section
                key={block.blockId}
                className="sf-section sf-section-alt sf-accordion"
                aria-labelledby={headingId}
                {...presAttrs}
              >
                <div className="sf-container">
                  <div className="sf-section-header">
                    <span className="sf-eyebrow">
                      {p.eyebrow ?? "TECHNICAL Q&A"}
                    </span>
                    <HeadingTag id={headingId} className="sf-section-title">
                      {p.heading}
                    </HeadingTag>
                  </div>
                  <div className="sf-accordion-list">
                    {p.items.map((item) => (
                      <details key={item.id} name={p.groupName || undefined}>
                        <summary>{item.question}</summary>
                        <div className="sf-accordion-answer">
                          <p style={{ margin: 0 }}>{item.answer}</p>
                        </div>
                      </details>
                    ))}
                  </div>
                </div>
              </section>
            );
          }

          case "RfqInquiryFormBlock": {
            const p = block.props as unknown as RfqProps;
            const headingId = `${block.blockId}-rfq-heading`;
            return (
              <section
                key={block.blockId}
                className="sf-section sf-section-alt sf-rfq-section"
                {...presAttrs}
              >
                <div className="sf-container">
                  <div className="sf-rfq-layout">
                    <div>
                      <span className="sf-eyebrow">
                        {p.eyebrow ?? "DIRECT FACTORY INQUIRY"}
                      </span>
                      <HeadingTag id={headingId} className="sf-section-title">
                        {p.heading}
                      </HeadingTag>
                      <p className="sf-section-subtitle">{p.subheading}</p>

                      {(p.contactEmail || p.contactPhone || p.whatsapp) && (
                        <div className="sf-rfq-contact-cards">
                          {p.contactEmail && (
                            <a href={"mailto:" + p.contactEmail}>
                              {p.contactEmail}
                            </a>
                          )}
                          {p.contactPhone && (
                            <a href={"tel:" + p.contactPhone}>
                              {p.contactPhone}
                            </a>
                          )}
                          {p.whatsapp && (
                            <span className="sf-pill-neutral">
                              WhatsApp: {p.whatsapp}
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <div className="sf-rfq-form-card">
                      <RfqFormClient
                        headingId={headingId}
                        tenantId={p.tenantId}
                        locale={p.locale}
                        submitEndpoint={
                          linkPrefix.startsWith("/preview/")
                            ? linkPrefix + "/inquiries"
                            : p.submitEndpoint
                        }
                        product={p.product}
                        choices={p.choices}
                        customLabels={p.formLabels}
                      />
                    </div>
                  </div>
                </div>
              </section>
            );
          }

          default:
            return null;
        }
      })}
    </>
  );
}
