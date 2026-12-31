import React from "react";
import { existsSync, readFileSync } from "node:fs";
import { notFound } from "next/navigation";
import { cookies, headers } from "next/headers";
import type { Metadata } from "next";
import {
  EnterpriseDossierSchema,
  isVerifiedRealPhoto,
  type CompiledPage,
  type CompiledTenantSite,
  type EnterpriseDossier,
  type MediaAsset,
} from "@siteforge/contracts";
import { findSiteForgeRoot, resolveTenantWorkspacePaths } from "@siteforge/generator";
import {
  BlockRenderer,
  StorefrontShell,
  buildMonogramFavicon,
  extractProductChoices,
  resolvePageProductContext,
  resolveStorefrontTheme,
  type ShellSiteData,
} from "@siteforge/storefront-ui";
import { PREVIEW_COOKIE, previewSite } from "../lib/build-preview";
import { buildFiles } from "../lib/build-files";
import { loadPublishedSite } from "../lib/tenant-store";
import { issueVitalTicket } from "../lib/field-vitals";
import { FieldVitals } from "./FieldVitals";
import { PreviewHotPatchBridge } from "./PreviewHotPatchBridge";
import { StudioPreviewBridge } from "./StudioPreviewBridge";
import { editorialSections } from "./editorial/Editorial";
import "./editorial/editorial.css";

interface RouteParams {
  tenantId: string;
  locale: string;
  runId?: string;
  slug?: string[];
}

const SVG_PATH_RE = /\.svg(?:[?#]|$)/i;
const GENERATED_HINT_RE = /(?:^|\/)(?:skill-hero|skill-factory|generated[-_]|composite[-_])/i;

/** 仅读方式加载与当前独立站对应的企业档案，用于 SSR 阶段校验实拍媒体来源。 */
function loadStorefrontDossier(tenantId: string, runId?: string): EnterpriseDossier | null {
  if (!/^[a-z0-9-]+$/.test(tenantId)) return null;
  try {
    const root = findSiteForgeRoot();
    const candidates: string[] = [];
    if (runId && runId !== "live" && /^[0-9a-f-]{36}$/i.test(runId)) {
      candidates.push(buildFiles(root, tenantId, runId).candidate.dossierFile);
    }
    candidates.push(resolveTenantWorkspacePaths(root, tenantId).dossierFile);
    for (const file of candidates) {
      if (!existsSync(file)) continue;
      const parsed = EnterpriseDossierSchema.safeParse(JSON.parse(readFileSync(file, "utf8")));
      if (parsed.success && parsed.data.tenantId === tenantId) {
        return parsed.data;
      }
    }
  } catch {
    return null;
  }
  return null;
}

/** 汇总企业档案全部媒体资产映射（按相对路径与完整规范 URL 双键索引）。 */
function buildDossierAssetLookup(
  dossier: EnterpriseDossier | null,
  baseDomain: string
): Map<string, MediaAsset> {
  const map = new Map<string, MediaAsset>();
  if (!dossier) return map;
  const register = (asset?: MediaAsset) => {
    if (!asset?.path) return;
    const trimmed = asset.path.trim();
    if (!trimmed) return;
    map.set(trimmed, asset);
    if (trimmed.startsWith("/")) {
      map.set(`${baseDomain}${trimmed}`, asset);
    }
  };
  register(dossier.heroMedia);
  for (const m of dossier.factoryMedia ?? []) register(m);
  for (const p of dossier.products) {
    for (const m of p.mediaAssets) register(m);
  }
  for (const cs of dossier.caseStudies ?? []) register(cs.image);
  for (const st of dossier.stories ?? []) register(st.image);
  return map;
}

/** 判断图片 URL 是否通过已核验实拍证据校验（严禁 SVG、generated、composite 与未核验图）。 */
function isVerifiedEvidenceImageUrl(
  rawUrl: string | undefined,
  baseDomain: string,
  assetLookup: ReadonlyMap<string, MediaAsset>,
  hasDossier: boolean
): boolean {
  const trimmed = rawUrl?.trim();
  if (!trimmed) return false;
  if (SVG_PATH_RE.test(trimmed)) return false;
  if (!trimmed.startsWith("/") && !/^https?:\/\//i.test(trimmed)) return false;

  const relativePath = trimmed.startsWith(baseDomain)
    ? trimmed.slice(baseDomain.length)
    : trimmed;
  const asset = assetLookup.get(trimmed) ?? assetLookup.get(relativePath);
  if (asset) {
    return isVerifiedRealPhoto(asset);
  }
  if (GENERATED_HINT_RE.test(relativePath)) return false;
  return !hasDossier;
}

/** 将相对或绝对图片地址转为规范绝对 URL。 */
function toAbsoluteImageUrl(rawPath: string, baseDomain: string): string {
  return /^https?:\/\//i.test(rawPath) ? rawPath : `${baseDomain}${rawPath}`;
}

/** 解析页面安全的 og:image 绝对地址：仅允许通过 isVerifiedRealPhoto 的实拍图，生成图与合成图一律过滤。 */
export function resolveVerifiedPageOgImage(
  site: Pick<CompiledTenantSite, "domain">,
  page: Pick<CompiledPage, "pageType" | "route" | "blocks">,
  dossier: EnterpriseDossier | null
): string | undefined {
  const baseDomain = site.domain.replace(/\/$/, "");
  const assetLookup = buildDossierAssetLookup(dossier, baseDomain);
  const hasDossier = Boolean(dossier);

  if (page.pageType === "product-detail" && dossier) {
    const productSlug = page.route.split("/").pop();
    const matched = dossier.products.find((p) => p.slug === productSlug);
    const verifiedProdPhoto =
      matched?.mediaAssets.find((m) => m.isHero && isVerifiedRealPhoto(m)) ??
      matched?.mediaAssets.find((m) => isVerifiedRealPhoto(m));
    if (verifiedProdPhoto) {
      return toAbsoluteImageUrl(verifiedProdPhoto.path, baseDomain);
    }
    return undefined;
  }

  const candidateSrcs: string[] = [];
  for (const block of page.blocks) {
    const props = block.props as Record<string, unknown>;
    if (block.blockType === "HeroMetricsBlock") {
      const heroImg = props.heroImage as { src?: unknown } | undefined;
      if (typeof heroImg?.src === "string") candidateSrcs.push(heroImg.src);
    } else if (block.blockType === "ProductShowcaseGridBlock" && Array.isArray(props.products)) {
      for (const item of props.products as Array<{ image?: { src?: unknown } }>) {
        if (typeof item?.image?.src === "string") candidateSrcs.push(item.image.src);
      }
    } else if (block.blockType === "FactoryProofGalleryBlock" && Array.isArray(props.gallery)) {
      for (const img of props.gallery as Array<{ src?: unknown }>) {
        if (typeof img?.src === "string") candidateSrcs.push(img.src);
      }
    }
  }
  if (dossier) {
    if (dossier.heroMedia?.path) candidateSrcs.push(dossier.heroMedia.path);
    for (const p of dossier.products) {
      for (const m of p.mediaAssets) candidateSrcs.push(m.path);
    }
    for (const m of dossier.factoryMedia ?? []) candidateSrcs.push(m.path);
  }

  for (const src of candidateSrcs) {
    if (isVerifiedEvidenceImageUrl(src, baseDomain, assetLookup, hasDossier)) {
      return toAbsoluteImageUrl(src, baseDomain);
    }
  }
  return undefined;
}

/** 净化托管 SSR 输出的 JSON-LD 图谱：过滤 Product.image 中未通过 isVerifiedRealPhoto 的生成/合成图，并兜底清除无依据 Offer 与 AggregateRating。 */
export function sanitizeStorefrontJsonLdGraph(
  page: Pick<CompiledPage, "pageType" | "route" | "jsonLdGraph">,
  baseDomain: string,
  dossier: EnterpriseDossier | null
): Array<Record<string, unknown>> {
  const cleanBase = baseDomain.replace(/\/$/, "");
  const assetLookup = buildDossierAssetLookup(dossier, cleanBase);
  const hasDossier = Boolean(dossier);
  const productSlug =
    page.pageType === "product-detail" ? page.route.split("/").pop() : undefined;
  const matchedProduct = productSlug
    ? dossier?.products.find((p) => p.slug === productSlug)
    : undefined;

  return (page.jsonLdGraph ?? []).map((entity) => {
    if (entity["@type"] !== "Product") return entity;
    const { offers: _offers, aggregateRating: _rating, image, sku, ...rest } = entity;
    const resolvedSku =
      (typeof sku === "string" && sku.trim()) ||
      matchedProduct?.sku?.trim() ||
      matchedProduct?.slug ||
      undefined;

    const rawImages = Array.isArray(image) ? image : image !== undefined ? [image] : [];
    const verifiedImages = rawImages
      .filter((item): item is string => typeof item === "string")
      .filter((url) => isVerifiedEvidenceImageUrl(url, cleanBase, assetLookup, hasDossier));

    let nextImage: string | string[] | undefined =
      verifiedImages.length === 1
        ? verifiedImages[0]
        : verifiedImages.length > 1
          ? verifiedImages
          : undefined;

    if (!nextImage && matchedProduct) {
      const fallbackPhoto =
        matchedProduct.mediaAssets.find((m) => m.isHero && isVerifiedRealPhoto(m)) ??
        matchedProduct.mediaAssets.find((m) => isVerifiedRealPhoto(m));
      if (fallbackPhoto) {
        nextImage = toAbsoluteImageUrl(fallbackPhoto.path, cleanBase);
      }
    }

    return {
      ...rest,
      ...(resolvedSku ? { sku: resolvedSku } : {}),
      ...(nextImage ? { image: nextImage } : {}),
    };
  });
}

/** 正式站和候选共用 SSR 渲染，预览仅从获授权的候选目录加载。 */
async function getStorefront(tenantId: string, runId?: string) {
  return runId
    ? previewSite(tenantId, runId, (await cookies()).get(PREVIEW_COOKIE)?.value)
    : loadPublishedSite(tenantId);
}

/** 生成客户独立站页面的 Canonical、多语种双向 Hreflang、受证据守卫保护的 og:image 与品牌内联 Favicon 元数据。 */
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

  const dossier = loadStorefrontDossier(tenantId, runId);
  const brand = site.brandName[locale] ?? site.brandName.en ?? site.tenantId;
  const primaryColor = resolveStorefrontTheme(site.designTokens).style["--sf-primary"] ?? "#0F172A";
  const icon =
    site.designTokens.brandImage
      ? (runId ? `/preview/${tenantId}/${runId}` : `/sites/${tenantId}`) + site.designTokens.brandImage
      : buildMonogramFavicon(brand, primaryColor);
  const ogImage = resolveVerifiedPageOgImage(site, page, dossier);

  return {
    title: page.title,
    ...(runId ? { robots: { index: false, follow: false } } : {}),
    description: page.description,
    alternates: {
      canonical: page.canonicalUrl,
      languages: page.alternates,
    },
    openGraph: {
      title: page.title,
      description: page.description,
      url: page.canonicalUrl,
      siteName: brand,
      type: "website",
      ...(ogImage ? { images: [{ url: ogImage }] } : {}),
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
  // Next.js App Router RSC 严禁在服务端直接调用 `"use client"` 模块导出的普通函数（会触发 React Error #441）
  const previewHotPatchEnabled = typeof runId === "string" && runId.trim().length > 0;
  const studioInspectable = Boolean(previewHotPatchEnabled && resolvedSearch.studio === "1");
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

  const dossier = loadStorefrontDossier(tenantId, runId);
  const sanitizedPage = {
    ...page,
    jsonLdGraph: sanitizeStorefrontJsonLdGraph(page, site.domain, dossier),
  };

  const theme = resolveStorefrontTheme(site.designTokens, blocks);
  const editorial = site.designTokens.storefrontLayout === "editorial";

  return (
    <StorefrontShell
      site={shellSite}
      page={sanitizedPage as unknown as ShellSiteData["pages"][number]}
      locale={locale}
      slug={slug}
      theme={theme}
      linkPrefix={linkPrefix}
      mediaPrefix={mediaPrefix}
      productQuery={query}
      studioInspectable={studioInspectable}
      previewBridge={
        studioInspectable ? (
          <>
            <StudioPreviewBridge pageRoute={page.route} locale={locale} />
            <PreviewHotPatchBridge pageRoute={page.route} locale={locale} />
          </>
        ) : previewHotPatchEnabled ? (
          <PreviewHotPatchBridge pageRoute={page.route} locale={locale} />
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
        motionProfile={site.designTokens.motionProfile}
      />
    </StorefrontShell>
  );
}
