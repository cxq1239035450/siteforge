import React from "react";
import { notFound } from "next/navigation";
import { PREVIEW_COOKIE, previewSite } from "../lib/build-preview";
import { cookies, headers } from "next/headers";
import type { Metadata } from "next";
import {
  BlockRenderer,
  StorefrontShell,
  buildMonogramFavicon,
  extractProductChoices,
  resolvePageProductContext,
  resolveStorefrontTheme,
  type ShellSiteData,
} from "@siteforge/storefront-ui";
import { loadPublishedSite } from "../lib/tenant-store";
import { issueVitalTicket } from "../lib/field-vitals";
import { FieldVitals } from "./FieldVitals";
import { StudioPreviewBridge } from "./StudioPreviewBridge";
import { editorialSections } from "./editorial/Editorial";
import "./editorial/editorial.css";

interface RouteParams {
  tenantId: string;
  locale: string;
  runId?: string;
  slug?: string[];
}

/** 正式站和候选共用 SSR 渲染，预览仅从获授权的候选目录加载。 */
async function getStorefront(tenantId: string, runId?: string) {
  return runId
    ? previewSite(tenantId, runId, (await cookies()).get(PREVIEW_COOKIE)?.value)
    : loadPublishedSite(tenantId);
}

/** 生成客户独立站页面的 Canonical、多语种双向 Hreflang 与品牌内联 Favicon 元数据。 */
export async function generateMetadata({
  params,
}: {
  params: Promise<RouteParams>;
}): Promise<Metadata> {
  const { tenantId, locale, slug, runId } = await params;
  const site = await getStorefront(tenantId, runId);
  if (!site) return {};

  const route = "/" + [locale, ...(slug ?? [])].join("/");
  const page = site.pages.find((p) => p.route === route);
  if (!page) return {};

  const brand = site.brandName[locale] ?? site.brandName.en ?? site.tenantId;
  const primaryColor = resolveStorefrontTheme(site.designTokens).style["--sf-primary"] ?? "#0F172A";
  const icon =
    site.designTokens.brandImage
      ? (runId ? `/preview/${tenantId}/${runId}` : `/sites/${tenantId}`) + site.designTokens.brandImage
      : buildMonogramFavicon(brand, primaryColor);

  return {
    title: page.title,
    ...(runId ? { robots: { index: false, follow: false } } : {}),
    description: page.description,
    alternates: {
      canonical: page.canonicalUrl,
      languages: page.alternates,
    },
    icons: { icon },
  };
}

/** 渲染零后台 UI 库污染的多租户企业独立站纯净语义 SSR 页面，复用共享 StorefrontShell 外壳。 */
export default async function TenantStorefrontPage({
  params,
  searchParams,
}: {
  params: Promise<RouteParams>;
  searchParams: Promise<{ product?: string | string[]; studio?: string | string[] }>;
}) {
  const { tenantId, locale, slug, runId } = await params;
  const site = await getStorefront(tenantId, runId);
  if (!site) notFound();

  const route = "/" + [locale, ...(slug ?? [])].join("/");
  const page = site.pages.find((p) => p.route === route);
  if (!page) notFound();

  const hdrs = await headers();
  // Next 内部重写可能将 Host 改为回环地址，以代理实际匹配的租户域名区分正式导航。
  const isDirectPreview = !hdrs.get("x-siteforge-public-host");
  const mediaPrefix = runId ? `/preview/${tenantId}/${runId}` : `/sites/${tenantId}`;
  const linkPrefix = runId || isDirectPreview ? mediaPrefix : "";
  const resolvedSearch = await searchParams;
  const studioInspectable = Boolean(runId && resolvedSearch.studio === "1");
  const ticket = !runId && !isDirectPreview ? issueVitalTicket(tenantId, hdrs, site.domain) : undefined;

  const shellSite: ShellSiteData = {
    ...(site as unknown as ShellSiteData),
    ...(site.chromeOverrides ? { chromeOverrides: site.chromeOverrides } : {}),
  };
  const brand = site.brandName[locale] ?? site.brandName.en ?? site.tenantId;
  const requested = page.pageType === "contact" ? resolvedSearch.product : undefined;
  const model =
    page.pageType === "product-detail"
      ? slug?.[1]
      : typeof requested === "string" && /^[a-z0-9-]+$/.test(requested)
        ? requested
        : undefined;
  const choices =
    page.pageType === "contact" ? extractProductChoices(shellSite, locale) : undefined;
  const sourcePage = model
    ? shellSite.pages.find((entry) => entry.route === `/${locale}/products/${model}`)
    : undefined;
  const product = resolvePageProductContext(sourcePage);
  const query = product && model ? `?product=${model}` : "";

  const blocks = page.blocks.map((b) =>
    (product || choices) && b.blockType === "RfqInquiryFormBlock"
      ? {
          ...b,
          props: {
            ...b.props,
            ...(product ? { product } : {}),
            ...(choices ? { choices } : {}),
          },
        }
      : b
  );

  const theme = resolveStorefrontTheme(site.designTokens, blocks);
  const editorial = site.designTokens.storefrontLayout === "editorial";

  return (
    <StorefrontShell
      site={shellSite}
      page={page as unknown as ShellSiteData["pages"][number]}
      locale={locale}
      slug={slug}
      theme={theme}
      linkPrefix={linkPrefix}
      mediaPrefix={mediaPrefix}
      productQuery={query}
      studioInspectable={studioInspectable}
      previewBridge={
        studioInspectable ? (
          <StudioPreviewBridge pageRoute={page.route} locale={locale} />
        ) : undefined
      }
    >
      {ticket && <FieldVitals ticket={ticket} />}
      <BlockRenderer
        blocks={blocks}
        sections={
          editorial || site.designTokens.catalogFinder
            ? editorialSections({
                blocks,
                pages: site.pages,
                brand,
                locale,
                pageType: page.pageType,
                linkPrefix,
                mediaPrefix,
                catalogOnly: !editorial,
              })
            : undefined
        }
        linkPrefix={linkPrefix}
        mediaPrefix={mediaPrefix}
        inspectable={studioInspectable}
        locale={locale}
        tenantId={site.tenantId}
        heroVariant={theme.dataAttributes["data-hero"]}
        heroCarousel={
          typeof site.designTokens.heroCarousel === "boolean"
            ? site.designTokens.heroCarousel
            : undefined
        }
        pageType={page.pageType}
        mediaFrame={theme.dataAttributes["data-media-frame"]}
      />
    </StorefrontShell>
  );
}
