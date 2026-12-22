import React from "react";
import { notFound } from "next/navigation";
import { headers } from "next/headers";
import type { Metadata } from "next";
import { resolveStorefrontTheme } from "@siteforge/generator";
import { loadCompiledTenantSite } from "../../../../../lib/tenant-store";
import { BlockRenderer } from "../../../../../components/BlockRenderer";
import { editorialSections } from "../../../../../components/editorial/Editorial";
import "../../../../../components/editorial/editorial.css";

interface RouteParams {
  tenantId: string;
  locale: string;
  slug?: string[];
}

const FOOTER_LABELS: Record<string, { nav: string; contact: string; address: string }> = {
  en: { nav: "Navigation", contact: "Contact", address: "Address" },
  zh: { nav: "站点导航", contact: "联系我们", address: "地址" },
  vi: { nav: "Điều hướng", contact: "Liên hệ", address: "Địa chỉ" },
};

/** 生成客户独立站页面的 Canonical 与多语种双向 Hreflang 元数据。 */
export async function generateMetadata({
  params,
}: {
  params: Promise<RouteParams>;
}): Promise<Metadata> {
  const { tenantId, locale, slug } = await params;
  const site = await loadCompiledTenantSite(tenantId);
  if (!site) return {};

  const route = "/" + [locale, ...(slug ?? [])].join("/");
  const page = site.pages.find((p) => p.route === route);
  if (!page) return {};

  return {
    title: page.title,
    description: page.description,
    alternates: {
      canonical: page.canonicalUrl,
      languages: page.alternates,
    },
    icons: { icon: monogramIcon(site, locale) },
  };
}

/** 生成站点图标：品牌主色底 + 品牌缩写的内联 SVG，避免浏览器请求不存在的 /favicon.ico。 */
function monogramIcon(
  site: NonNullable<Awaited<ReturnType<typeof loadCompiledTenantSite>>>,
  locale: string
): string {
  const brand = site.brandName[locale] ?? site.brandName.en ?? site.tenantId;
  const letters = brandMonogram(brand).replace(/[<>&"']/g, "");
  const color = resolveStorefrontTheme(site.designTokens).style["--sf-primary"] ?? "#0F172A";
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="${color}"/><text x="32" y="42" font-family="Arial,sans-serif" font-size="28" font-weight="700" fill="#fff" text-anchor="middle">${letters}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/** 取品牌名中的前两个字母或汉字作为缩写。 */
function brandMonogram(brand: string): string {
  return brand.replace(/[^a-zA-Z0-9\u4e00-\u9fa5]/g, "").slice(0, 2).toUpperCase() || "SF";
}

/** 渲染零后台 UI 库污染的多租户企业独立站纯净语义 SSR 页面。 */
export default async function TenantStorefrontPage({
  params, searchParams,
}: {
  params: Promise<RouteParams>;
  searchParams: Promise<{ product?: string | string[] }>;
}) {
  const { tenantId, locale, slug } = await params;
  const site = await loadCompiledTenantSite(tenantId);
  if (!site) notFound();

  const route = "/" + [locale, ...(slug ?? [])].join("/");
  const page = site.pages.find((p) => p.route === route);
  if (!page) notFound();

  const hdrs = await headers();
  const host = (hdrs.get("host") ?? "localhost:3111").toLowerCase();
  const isDirectPreview =
    host === "localhost:3111" ||
    host === "127.0.0.1:3111" ||
    /^(?:localhost|127\.0\.0\.1)(?::\d+)?$/.test(host);
  const linkPrefix = isDirectPreview ? `/sites/${tenantId}` : "";

  const brand = site.brandName[locale] ?? site.brandName.en ?? site.tenantId;
  const monogram = brandMonogram(brand);

  const requested = page.pageType === "contact" ? (await searchParams).product : undefined;
  const model = page.pageType === "product-detail" ? slug?.[1]
    : typeof requested === "string" && /^[a-z0-9-]+$/.test(requested) ? requested : undefined;
  const source = model && site.pages.find((entry) => entry.route === "/" + locale + "/products/" + model);
  const product = source && (source.blocks.find((b) => b.blockType === "RfqInquiryFormBlock")?.props as Record<string, unknown> | undefined)?.product;
  const query = product ? "?product=" + model : "";
  const navItems = (site.navigation[locale] ?? []).map((item) =>
    item.href === "/" + locale + "/contact" ? { ...item, href: item.href + query } : item
  );
  const blocks = page.blocks.map((b) => product && b.blockType === "RfqInquiryFormBlock"
    ? { ...b, props: { ...b.props, product } } : b);

  const suffixAfterLocale =
    slug && slug.length > 0 ? `/${slug.join("/")}` : "";
  const fl = FOOTER_LABELS[locale] ?? FOOTER_LABELS.en;
  const theme = resolveStorefrontTheme(site.designTokens);
  const editorial = site.designTokens.storefrontLayout === "editorial";
  const logo = site.designTokens.brandImage;

  return (
    <div
      lang={locale}
      className="sf-storefront"
      data-industry={site.industry}
      data-page={page.pageType}
      data-layout={site.designTokens.storefrontLayout}
      {...theme.dataAttributes}
      style={theme.style as React.CSSProperties}
    >
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@graph": page.jsonLdGraph,
          }).replace(/</g, "\\u003c"),
        }}
      />

      <header className="sf-site-header">
        <div className="sf-container sf-header-inner">
          <a href={`${linkPrefix}/${locale}`} className="sf-brand-link">
            {logo ? <img src={"/sites/" + tenantId + logo} className="sf-wordmark" width={88} height={60} alt={brand}/> :
              <><span className="sf-brand-mark" aria-hidden="true">{monogram}</span><span>{brand}</span></>}
          </a>

          <nav aria-label="Primary" className="sf-nav-links">
            {navItems.map((item) => (
              <a
                key={item.href}
                href={`${linkPrefix}${item.href}`}
                className="sf-nav-link"
                aria-current={item.href === route ? "page" : undefined}
              >
                {item.label}
              </a>
            ))}
          </nav>
          <details className="sf-mobile-nav">
            <summary>{locale === "zh" ? "菜单" : "Menu"}</summary>
            <nav>
              {navItems.map((item) => (
                <a key={item.href} href={linkPrefix + item.href}>{item.label}</a>
              ))}
            </nav>
          </details>

          <div className="sf-header-actions">
            <nav aria-label="Language switcher" className="sf-lang-switch">
              {site.locales.map((loc) => (
                <a
                  key={loc}
                  href={`${linkPrefix}/${loc}${suffixAfterLocale}${page.pageType === "contact" ? query : ""}`}
                  hrefLang={loc}
                  className="sf-lang-pill"
                  aria-current={loc === locale ? "true" : undefined}
                >
                  {loc}
                </a>
              ))}
            </nav>
          </div>
        </div>
      </header>

      <main>
        <BlockRenderer
          blocks={blocks}
          sections={editorial ? editorialSections({ blocks, pages: site.pages, brand, locale, pageType: page.pageType, linkPrefix, mediaPrefix: "/sites/" + tenantId }) : undefined}
          linkPrefix={linkPrefix}
          mediaPrefix={`/sites/${tenantId}`}
        />
      </main>

      <footer className="sf-site-footer">
        <div className="sf-container">
          <div className="sf-footer-grid">
            <div>
              <p className="sf-footer-brand">{brand}</p>
              <p className="sf-footer-addr">{site.pages.find((entry) => entry.route === "/" + locale)?.description}</p>
            </div>

            <div>
              <p className="sf-footer-heading">{fl.nav}</p>
              <ul className="sf-footer-links">
                {navItems.map((item) => (
                  <li key={item.href}>
                    <a href={`${linkPrefix}${item.href}`}>{item.label}</a>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <p className="sf-footer-heading">{fl.contact}</p>
              <p className="sf-footer-meta">
                {site.contact.email && <a href={"mailto:" + site.contact.email}>{site.contact.email}</a>}
                {site.contact.phone && <a href={"tel:" + site.contact.phone}>{site.contact.phone}</a>}
                <a href={linkPrefix + "/" + locale + "/contact" + query}>{locale === "zh" ? "在线询盘" : "Send an inquiry"}</a>
              </p>
              {site.contact.addresses.map((a) => (
                <p key={a.label} className="sf-footer-addr">
                  {fl.address}: {a.fullAddress[locale] ?? a.fullAddress.en}
                </p>
              ))}
            </div>
          </div>

          <div className="sf-footer-bottom">
            <span>
              © {new Date().getFullYear()} {brand}
            </span>
            <span>{site.domain}</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
