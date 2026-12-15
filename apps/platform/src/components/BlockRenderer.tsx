import React from "react";
import type { CompiledBlock } from "@siteforge/contracts";
import type {
  BuyerFaqAccordionBlockPropsSchema,
  CategoryMatrixBlockPropsSchema,
  ComparisonMatrixBlockPropsSchema,
  FactoryProofGalleryBlockPropsSchema,
  HeroMetricsBlockPropsSchema,
  ProductSpecTableBlockPropsSchema,
  RfqInquiryFormBlockPropsSchema,
} from "@siteforge/blocks";
import type { z } from "zod";
import { RfqFormClient } from "./RfqFormClient";

type HeroProps = z.infer<typeof HeroMetricsBlockPropsSchema>;
type CategoryProps = z.infer<typeof CategoryMatrixBlockPropsSchema>;
type SpecTableProps = z.infer<typeof ProductSpecTableBlockPropsSchema>;
type FactoryProps = z.infer<typeof FactoryProofGalleryBlockPropsSchema>;
type ComparisonProps = z.infer<typeof ComparisonMatrixBlockPropsSchema>;
type FaqProps = z.infer<typeof BuyerFaqAccordionBlockPropsSchema>;
type RfqProps = z.infer<typeof RfqInquiryFormBlockPropsSchema>;

/** 按区块协议顺序渲染客户独立站语义化 SSR 区块，确保每页仅输出唯一 H1 并与 JSON-LD 完全对齐。 */
export function BlockRenderer({
  blocks,
  linkPrefix = "",
}: {
  blocks: CompiledBlock[];
  linkPrefix?: string;
}) {
  /** 为多租户本地预览路径自动补齐站点路由前缀。 */
  const resolveHref = (href: string) =>
    href.startsWith("/") && linkPrefix ? `${linkPrefix}${href}` : href;

  return (
    <>
      {blocks.map((block, index) => {
        const HeadingTag = index === 0 ? "h1" : "h2";

        switch (block.blockType) {
          case "HeroMetricsBlock": {
            const p = block.props as unknown as HeroProps;
            const hasValidImage =
              p.heroImage &&
              (p.heroImage.src.startsWith("http") ||
                p.heroImage.src.startsWith("/"));

            return (
              <section key={block.blockId} className="sf-hero">
                <div className="sf-container sf-hero-inner">
                  <div className="sf-hero-split">
                    <div>
                      {p.badge ? <p className="sf-badge">{p.badge}</p> : null}
                      <HeadingTag className="sf-hero-title">
                        {p.headline}
                      </HeadingTag>
                      <p className="sf-hero-lead">{p.subheadline}</p>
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
                    </div>

                    {hasValidImage && p.heroImage ? (
                      <div className="sf-hero-media">
                        <img
                          src={p.heroImage.src}
                          alt={p.heroImage.alt}
                          width={p.heroImage.width}
                          height={p.heroImage.height}
                          fetchPriority={index === 0 ? "high" : undefined}
                          loading={index === 0 ? undefined : "lazy"}
                        />
                      </div>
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
                            {m.value}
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

          case "CategoryMatrixBlock": {
            const p = block.props as unknown as CategoryProps;
            return (
              <section key={block.blockId} className="sf-section">
                <div className="sf-container">
                  <div className="sf-section-header">
                    <span className="sf-eyebrow">PRODUCT PORTFOLIO</span>
                    <HeadingTag className="sf-section-title">
                      {p.heading}
                    </HeadingTag>
                  </div>
                  <div className="sf-card-grid">
                    {p.categories.map((cat) => (
                      <article key={cat.slug} className="sf-card">
                        <h3>
                          <a
                            className="sf-card-link"
                            href={resolveHref(cat.href)}
                          >
                            {cat.name}
                          </a>
                        </h3>
                        <p>{cat.description}</p>
                        <footer>
                          <span className="sf-pill-neutral">
                            {cat.productCount} models verified
                          </span>
                          <span aria-hidden="true">→</span>
                        </footer>
                      </article>
                    ))}
                  </div>
                </div>
              </section>
            );
          }

          case "ProductSpecTableBlock": {
            const p = block.props as unknown as SpecTableProps;
            const captionId = `${block.blockId}-caption`;
            return (
              <section key={block.blockId} className="sf-section">
                <div className="sf-container">
                  <div className="sf-section-header">
                    <span className="sf-eyebrow">VERIFIED DATASHEET</span>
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
                        <span className="sf-pill-neutral">Model: {p.sku}</span>
                      ) : null}
                      {p.applications.map((app) => (
                        <span key={app} className="sf-pill-neutral">
                          {app}
                        </span>
                      ))}
                    </div>
                  ) : null}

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
                          "--label-2": '"Specification Value"',
                          "--label-3": '"Verified Dossier Source"',
                        } as React.CSSProperties
                      }
                    >
                      <caption id={captionId}>{p.caption}</caption>
                      <thead>
                        <tr>
                          <th scope="col">Parameter</th>
                          <th scope="col">Value</th>
                          <th scope="col">Source Anchor</th>
                        </tr>
                      </thead>
                      <tbody>
                        {p.specs.map((spec) => (
                          <tr key={spec.key}>
                            <th scope="row">{spec.label}</th>
                            <td className="sf-td-mono">
                              {spec.value}
                              {spec.unit ? ` ${spec.unit}` : ""}
                            </td>
                            <td>
                              <span className="sf-td-source">
                                {spec.verifiedSource}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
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
              >
                <div className="sf-container">
                  <div className="sf-section-header">
                    <span className="sf-eyebrow">PARAMETER MATRIX</span>
                    <HeadingTag className="sf-section-title">
                      {p.heading}
                    </HeadingTag>
                  </div>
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
                          <th scope="col">Model</th>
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
            return (
              <section key={block.blockId} className="sf-section">
                <div className="sf-container">
                  <div className="sf-section-header">
                    <span className="sf-eyebrow">MANUFACTURING &amp; QUALITY</span>
                    <HeadingTag className="sf-section-title">
                      {p.heading}
                    </HeadingTag>
                  </div>

                  <div className="sf-factory-grid">
                    <div className="sf-factory-panel">
                      <div className="sf-factory-entity">
                        <strong>{p.legalName}</strong>
                        {p.foundedYear ? (
                          <span className="sf-pill-neutral">
                            Est. {p.foundedYear}
                          </span>
                        ) : null}
                      </div>
                      {p.methodology ? (
                        <p
                          style={{
                            margin: 0,
                            color: "var(--sf-muted)",
                            lineHeight: 1.7,
                          }}
                        >
                          {p.methodology}
                        </p>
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
                      {p.clientRegions && p.clientRegions.length > 0 ? (
                        <div className="sf-address-card">
                          <div className="sf-address-head">
                            <span>Service &amp; Delivery Regions</span>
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

          case "BuyerFaqAccordionBlock": {
            const p = block.props as unknown as FaqProps;
            const headingId = `${block.blockId}-heading`;
            return (
              <section
                key={block.blockId}
                className="sf-section sf-section-alt sf-accordion"
                aria-labelledby={headingId}
              >
                <div className="sf-container">
                  <div className="sf-section-header">
                    <span className="sf-eyebrow">TECHNICAL Q&amp;A</span>
                    <HeadingTag id={headingId} className="sf-section-title">
                      {p.heading}
                    </HeadingTag>
                  </div>
                  <div className="sf-accordion-list">
                    {p.items.map((item) => (
                      <details key={item.id}>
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
                className="sf-section sf-section-alt"
              >
                <div className="sf-container">
                  <div className="sf-rfq-layout">
                    <div>
                      <span className="sf-eyebrow">ENGINEERING RFQ</span>
                      <HeadingTag id={headingId} className="sf-section-title">
                        {p.heading}
                      </HeadingTag>
                      <p className="sf-section-subtitle">{p.subheading}</p>

                      <div className="sf-rfq-contact-cards">
                        <div className="sf-rfq-contact-item">
                          <span>Direct Engineering Email</span>
                          <a href={`mailto:${p.contactEmail}`}>
                            {p.contactEmail}
                          </a>
                        </div>
                        <div className="sf-rfq-contact-item">
                          <span>Factory Phone / WhatsApp</span>
                          <a href={`tel:${p.contactPhone}`}>
                            {p.contactPhone}
                          </a>
                        </div>
                      </div>
                    </div>

                    <div className="sf-rfq-form-card">
                      <RfqFormClient
                        headingId={headingId}
                        tenantId={p.tenantId}
                        locale={p.locale}
                        submitEndpoint={p.submitEndpoint}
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
