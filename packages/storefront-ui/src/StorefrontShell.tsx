import React from "react";
import { ForgedSection, type SectionContent } from "./ForgedSection";
import type { BlockPresentation } from "./BlockRenderer";
import {
  brandMonogram,
  buildGoogleFontsHref,
  resolveShellLayouts,
  resolveStorefrontTheme,
  type FooterLayoutVariant,
  type HeaderLayoutVariant,
  type StorefrontTheme,
} from "./theme";
import {
  NavDropdownClient,
  QuoteBasketClient,
  type RfqProductContext,
} from "./RfqFormClient";
import { sfTarget } from "./studio-target";

export interface ShellBlockData {
  blockId: string;
  blockType: string;
  props: Record<string, unknown>;
  presentation?: BlockPresentation;
}

export interface ShellPageData {
  forgedSections?: SectionContent[];
  route: string;
  locale: string;
  pageType: string;
  title: string;
  description: string;
  blocks: ShellBlockData[];
  jsonLdGraph?: Array<Record<string, unknown>>;
}

export interface ShellSocialLink {
  platform: "linkedin" | "youtube" | "facebook" | "tiktok" | "instagram" | "x";
  url: string;
}

export interface ShellUtilityBannerOverride {
  enabled?: boolean;
  announcement?: Record<string, string>;
  showSocials?: boolean;
  tone?: "deep" | "primary" | "surface";
}

export interface ShellFooterCtaOverride {
  enabled?: boolean;
  eyebrow?: Record<string, string>;
  heading?: Record<string, string>;
  subheading?: Record<string, string>;
  primaryCtaLabel?: Record<string, string>;
  primaryCtaHref?: string;
  tone?: "brand" | "dark" | "tinted";
}

export interface ShellChromeOverrides {
  utilityBanner?: ShellUtilityBannerOverride;
  footerCta?: ShellFooterCtaOverride;
}

export interface ShellSiteData {
  tenantId: string;
  industry?: string;
  generatedAt?: string;
  domain: string;
  locales: string[];
  defaultLocale: string;
  brandName: Record<string, string>;
  contact: {
    email?: string;
    phone?: string;
    whatsapp?: string;
    socials?: ShellSocialLink[];
    addresses: Array<{
      label: string;
      countryCode?: string;
      fullAddress: Record<string, string>;
    }>;
  };
  designTokens: Record<string, unknown>;
  chromeOverrides?: ShellChromeOverrides;
  navigation: Record<string, Array<{ label: string; href: string }>>;
  pages: ShellPageData[];
}

export interface StorefrontShellProps {
  site: ShellSiteData;
  page: ShellPageData;
  locale: string;
  slug?: string[];
  theme?: StorefrontTheme;
  linkPrefix?: string;
  mediaPrefix?: string;
  productQuery?: string;
  studioInspectable?: boolean;
  previewBridge?: React.ReactNode;
  children: React.ReactNode;
}

interface ShellUiCopy {
  skipToContent: string;
  primaryNav: string;
  languageNav: string;
  breadcrumb: string;
  menu: string;
  quoteCta: string;
  allProducts: string;
  emailLabel: string;
  phoneLabel: string;
  followUs: string;
  navHeading: string;
  seriesHeading: string;
  contactHeading: string;
  addressLabel: string;
  sendInquiry: string;
  footerCtaEyebrow: string;
  footerCtaHeading: string;
  footerCtaSub: string;
  chromeUtilityLabel: string;
  chromeHeaderLabel: string;
  chromeBreadcrumbLabel: string;
  chromeFooterCtaLabel: string;
  chromeFooterLabel: string;
}

const SHELL_COPY: Record<string, ShellUiCopy> = {
  en: {
    skipToContent: "Skip to main content",
    primaryNav: "Primary",
    languageNav: "Language switcher",
    breadcrumb: "Breadcrumb",
    menu: "Menu",
    quoteCta: "Request a Quote",
    allProducts: "Explore all product series",
    emailLabel: "Email",
    phoneLabel: "Tel",
    followUs: "FOLLOW US",
    navHeading: "Navigation",
    seriesHeading: "Product Series",
    contactHeading: "Contact",
    addressLabel: "Address",
    sendInquiry: "Send an inquiry",
    footerCtaEyebrow: "Direct Engineering Support",
    footerCtaHeading: "Ready to review specifications or request project pricing?",
    footerCtaSub: "Share drawings, quantities, or operating parameters for a verified quotation.",
    chromeUtilityLabel: "Top Utility Banner",
    chromeHeaderLabel: "Site Header",
    chromeBreadcrumbLabel: "Breadcrumb Bar",
    chromeFooterCtaLabel: "Footer CTA Banner",
    chromeFooterLabel: "Site Footer",
  },
  zh: {
    skipToContent: "跳至主要内容",
    primaryNav: "主导航",
    languageNav: "语言切换",
    breadcrumb: "页面路径",
    menu: "菜单",
    quoteCta: "获取报价",
    allProducts: "查看全部产品系列",
    emailLabel: "邮箱",
    phoneLabel: "电话",
    followUs: "关注我们",
    navHeading: "站点导航",
    seriesHeading: "产品系列",
    contactHeading: "联系我们",
    addressLabel: "地址",
    sendInquiry: "在线询盘",
    footerCtaEyebrow: "工程技术直联",
    footerCtaHeading: "需要产品选型确认或项目正式报价？",
    footerCtaSub: "提交规格参数、图纸或采购需求，由工程团队核验后快速响应。",
    chromeUtilityLabel: "顶部联络通栏",
    chromeHeaderLabel: "站点页头导航",
    chromeBreadcrumbLabel: "面包屑路径栏",
    chromeFooterCtaLabel: "页脚询盘转化带",
    chromeFooterLabel: "站点页脚",
  },
  vi: {
    skipToContent: "Chuyển tới nội dung chính",
    primaryNav: "Điều hướng chính",
    languageNav: "Chuyển ngôn ngữ",
    breadcrumb: "Đường dẫn trang",
    menu: "Menu",
    quoteCta: "Yêu cầu báo giá",
    allProducts: "Xem tất cả dòng sản phẩm",
    emailLabel: "Email",
    phoneLabel: "Điện thoại",
    followUs: "THEO DÕI",
    navHeading: "Điều hướng",
    seriesHeading: "Dòng sản phẩm",
    contactHeading: "Liên hệ",
    addressLabel: "Địa chỉ",
    sendInquiry: "Gửi yêu cầu báo giá",
    footerCtaEyebrow: "Hỗ trợ kỹ thuật trực tiếp",
    footerCtaHeading: "Cần xác nhận thông số hoặc báo giá dự án?",
    footerCtaSub: "Gửi bản vẽ, số lượng hoặc điều kiện vận hành để nhận báo giá xác thực.",
    chromeUtilityLabel: "Thanh liên hệ đầu trang",
    chromeHeaderLabel: "Đầu trang & Điều hướng",
    chromeBreadcrumbLabel: "Thanh đường dẫn",
    chromeFooterCtaLabel: "Banner kêu gọi báo giá",
    chromeFooterLabel: "Chân trang",
  },
};

/** 仅按当前页面语种提取壳体覆写文案，避免局部单语覆写跨语种串字。 */
function pickChromeLocalizedText(
  map: Record<string, string> | undefined,
  locale: string
): string | undefined {
  if (!map) return undefined;
  const direct = map[locale]?.trim();
  if (direct) return direct;
  const baseLocale = locale.split("-")[0];
  const base = baseLocale && baseLocale !== locale ? map[baseLocale]?.trim() : undefined;
  return base || undefined;
}

/** 校验并解析壳体按钮的站内安全跳转链接，拒绝外部非安全协议。 */
function resolveSafeShellHref(
  rawHref: string | undefined,
  linkPrefix: string,
  fallbackHref: string
): string {
  const trimmed = rawHref?.trim();
  if (!trimmed) return fallbackHref;
  if (trimmed.startsWith("#")) return trimmed;
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return linkPrefix ? `${linkPrefix}${trimmed}` : trimmed;
  }
  return fallbackHref;
}

/** 将原始 WhatsApp 号码清洗为可直接拨起对话的标准 wa.me 链接。 */
export function formatWhatsappHref(raw?: string): string | null {
  if (!raw) return null;
  const digits = raw.replace(/[^\d]/g, "");
  return digits.length >= 6 ? `https://wa.me/${digits}` : null;
}

/** 从产品详情页抽取核验询盘产品上下文，兼容未内置 product 字段的历史编译产物。 */
export function resolvePageProductContext(page: ShellPageData | undefined): RfqProductContext | undefined {
  if (!page || page.pageType !== "product-detail") return undefined;
  const rfqProps = page.blocks.find((b) => b.blockType === "RfqInquiryFormBlock")?.props;
  const explicit = rfqProps?.product as Record<string, unknown> | undefined;
  if (
    explicit &&
    typeof explicit.productName === "string" &&
    explicit.productName.trim().length > 0 &&
    typeof explicit.sourcePage === "string"
  ) {
    return {
      productName: explicit.productName,
      sku: typeof explicit.sku === "string" ? explicit.sku : "",
      specifications: typeof explicit.specifications === "string" ? explicit.specifications : "",
      sourcePage: explicit.sourcePage,
    };
  }

  const heroProps = page.blocks.find((b) => b.blockType === "HeroMetricsBlock")?.props;
  const specProps = page.blocks.find((b) => b.blockType === "ProductSpecTableBlock")?.props;
  const productName =
    (typeof specProps?.productName === "string" && specProps.productName.trim()) ||
    (typeof heroProps?.headline === "string" && heroProps.headline.trim()) ||
    page.title.split(" | ")[0] ||
    "";
  if (!productName) return undefined;

  const sku =
    typeof specProps?.sku === "string"
      ? specProps.sku
      : typeof heroProps?.badge === "string" && heroProps.badge.startsWith("SKU:")
        ? heroProps.badge.replace(/^SKU:\s*/i, "").trim()
        : "";
  const specs = Array.isArray(specProps?.specs)
    ? (specProps.specs as Array<{ label?: string; value?: string; unit?: string }>)
        .map((s) => [s.label, s.value, s.unit].filter(Boolean).join(" "))
        .filter(Boolean)
    : [];
  const attrs = Array.isArray(specProps?.attributes)
    ? (specProps.attributes as Array<{ label?: string; value?: string }>)
        .map((a) => [a.label, a.value].filter(Boolean).join(" "))
        .filter(Boolean)
    : [];

  return {
    productName,
    sku,
    specifications: [...specs, ...attrs].join(" · "),
    sourcePage: page.route,
  };
}

/** 汇总指定语种的全部产品详情页上下文，供联系页解析 ?product=<slug> 与语言切换保持一致。 */
export function extractProductChoices(
  site: ShellSiteData,
  locale: string
): Record<string, RfqProductContext> {
  const entries: Array<[string, RfqProductContext]> = [];
  for (const entry of site.pages) {
    if (entry.locale !== locale || entry.pageType !== "product-detail") continue;
    const slug = entry.route.split("/").pop();
    const ctx = resolvePageProductContext(entry);
    if (slug && ctx) entries.push([slug, ctx]);
  }
  return Object.fromEntries(entries);
}

interface BreadcrumbEntry {
  name: string;
  href: string;
}

/** 从页面 JSON-LD 的 BreadcrumbList 中直接提取可见面包屑，确保结构化数据与前端路径 100% 一致。 */
function extractBreadcrumbs(
  page: ShellPageData,
  linkPrefix: string
): BreadcrumbEntry[] {
  if (page.pageType === "home" || !Array.isArray(page.jsonLdGraph)) return [];
  const graphEntry = page.jsonLdGraph.find((item) => item["@type"] === "BreadcrumbList");
  const rawList = graphEntry?.itemListElement;
  if (!Array.isArray(rawList) || rawList.length < 2) return [];

  const parsed: Array<{ position: number; name: string; href: string }> = [];
  for (const raw of rawList) {
    if (!raw || typeof raw !== "object") continue;
    const obj = raw as Record<string, unknown>;
    const name = typeof obj.name === "string" ? obj.name.trim() : "";
    const itemUrl = typeof obj.item === "string" ? obj.item.trim() : "";
    const position = typeof obj.position === "number" ? obj.position : parsed.length + 1;
    if (!name) continue;
    let pathname = "";
    if (itemUrl.startsWith("/")) {
      pathname = itemUrl;
    } else if (itemUrl) {
      try {
        pathname = new URL(itemUrl).pathname;
      } catch {
        pathname = "";
      }
    }
    const href = pathname ? `${linkPrefix}${pathname}` : "";
    parsed.push({ position, name, href });
  }
  return parsed
    .sort((a, b) => a.position - b.position)
    .map(({ name, href }) => ({ name, href }));
}

/** 渲染顶部联络条内置矢量图标，零外部图标库依赖。 */
function UtilityContactIcon({ kind }: { kind: "mail" | "whatsapp" | "phone" }) {
  if (kind === "mail") {
    return (
      <svg className="sf-utility-icon is-mail" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
        <rect x="3" y="5" width="18" height="14" rx="2" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M3.5 6.5L12 13l8.5-6.5" />
      </svg>
    );
  }
  if (kind === "whatsapp") {
    return (
      <svg className="sf-utility-icon is-whatsapp" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
        <path strokeLinecap="round" strokeLinejoin="round" d="M12 3a9 9 0 0 0-7.7 13.6L3 21l4.6-1.2A9 9 0 1 0 12 3Z" />
        <path strokeLinecap="round" strokeLinejoin="round" d="M9.4 8.9c.3-.5.7-.4 1 .1l.7 1.3c.2.4.1.8-.2 1.1l-.4.4c.6 1.1 1.5 2 2.6 2.6l.4-.4c.3-.3.7-.4 1.1-.2l1.3.7c.5.3.6.7.1 1-.6.6-1.5 1-2.5.8-2.3-.5-4.7-2.9-5.2-5.2-.2-1 .2-1.9.8-2.2Z" />
      </svg>
    );
  }
  return (
    <svg className="sf-utility-icon is-phone" viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d="M5.5 4.5h3.2l1.4 3.8-1.9 1.6a13 13 0 0 0 5.9 5.9l1.6-1.9 3.8 1.4v3.2a1.5 1.5 0 0 1-1.6 1.5A15.5 15.5 0 0 1 4 6.1 1.5 1.5 0 0 1 5.5 4.5Z" />
    </svg>
  );
}

/** 渲染顶部社媒渠道官方矢量图标。 */
function SocialPlatformIcon({ platform }: { platform: ShellSocialLink["platform"] }) {
  switch (platform) {
    case "linkedin":
      return (
        <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true">
          <path d="M6.94 8.5H3.56V19.5H6.94V8.5ZM5.25 3.5C4.14 3.5 3.25 4.39 3.25 5.5C3.25 6.6 4.14 7.5 5.25 7.5C6.35 7.5 7.25 6.6 7.25 5.5C7.25 4.39 6.35 3.5 5.25 3.5ZM20.44 13.02C20.44 9.88 18.76 8.22 16.28 8.22C14.37 8.22 13.48 9.27 13.01 10.01V8.5H9.64C9.68 9.46 9.64 19.5 9.64 19.5H13.01V13.36C13.01 13.02 13.04 12.69 13.14 12.45C13.4 11.79 14.01 11.11 15.03 11.11C16.36 11.11 17.06 12.13 17.06 13.62V19.5H20.44V13.02Z" />
        </svg>
      );
    case "youtube":
      return (
        <svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true">
          <path d="M21.58 7.19A2.75 2.75 0 0 0 19.65 5.25C17.95 4.8 12 4.8 12 4.8s-5.95 0-7.65.45A2.75 2.75 0 0 0 2.42 7.19 28.9 28.9 0 0 0 2 12a28.9 28.9 0 0 0 .42 4.81 2.75 2.75 0 0 0 1.93 1.94C6.05 19.2 12 19.2 12 19.2s5.95 0 7.65-.45a2.75 2.75 0 0 0 1.93-1.94A28.9 28.9 0 0 0 22 12a28.9 28.9 0 0 0-.42-4.81ZM10 15.15V8.85L15.4 12 10 15.15Z" />
        </svg>
      );
    case "facebook":
      return (
        <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true">
          <path d="M13.5 21v-7.8h2.62l.4-3.05H13.5V8.2c0-.88.25-1.48 1.52-1.48h1.62V4c-.28-.04-1.24-.12-2.36-.12-2.34 0-3.94 1.43-3.94 4.05v2.22H7.7v3.05h2.64V21h3.16Z" />
        </svg>
      );
    case "tiktok":
      return (
        <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true">
          <path d="M16.6 5.82A4.28 4.28 0 0 1 15.54 3h-3.09v12.4a2.59 2.59 0 0 1-2.59 2.5c-1.42 0-2.6-1.16-2.6-2.6 0-1.72 1.66-3.01 3.37-2.48V9.66c-3.45-.46-6.47 2.22-6.47 5.64 0 3.33 2.76 5.7 5.69 5.7 3.14 0 5.69-2.55 5.69-5.7V9.01a7.35 7.35 0 0 0 4.3 1.38V7.3s-1.88.09-3.24-1.48Z" />
        </svg>
      );
    case "instagram":
      return (
        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <rect x="3.5" y="3.5" width="17" height="17" rx="4.5" />
          <circle cx="12" cy="12" r="4" />
          <circle cx="17.2" cy="6.8" r="1" fill="currentColor" stroke="none" />
        </svg>
      );
    case "x":
      return (
        <svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor" aria-hidden="true">
          <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
        </svg>
      );
  }
}

const SOCIAL_PLATFORM_LABEL: Record<ShellSocialLink["platform"], string> = {
  linkedin: "LinkedIn",
  youtube: "YouTube",
  facebook: "Facebook",
  tiktok: "TikTok",
  instagram: "Instagram",
  x: "X",
};

/** 托管 SSR 与独立导出站共享的统一企业独立站外壳：包含顶栏、分类下拉、可见面包屑、多型号询价抽屉与页脚。 */
export function StorefrontShell({
  site,
  page,
  locale,
  slug,
  theme: providedTheme,
  linkPrefix = "",
  mediaPrefix = "",
  productQuery = "",
  studioInspectable = false,
  previewBridge,
  children,
}: StorefrontShellProps) {
  const ui = SHELL_COPY[locale] ?? SHELL_COPY.en;
  const brand = site.brandName[locale] ?? site.brandName.en ?? site.tenantId;
  const monogram = brandMonogram(brand);
  const route = "/" + [locale, ...(slug ?? [])].join("/");
  const suffixAfterLocale = slug && slug.length > 0 ? `/${slug.join("/")}` : "";
  const theme = providedTheme ?? resolveStorefrontTheme(site.designTokens, page.blocks);
  const fontsHref = buildGoogleFontsHref(site.designTokens, locale);

  const navItems = (site.navigation[locale] ?? []).map((item) =>
    item.href === `/${locale}/contact` ? { ...item, href: `${item.href}${productQuery}` } : item
  );

  const categoryLinks = site.pages
    .filter((entry) => entry.locale === locale && entry.pageType === "category-index")
    .map((entry) => {
      const showcase = entry.blocks.find((b) => b.blockType === "ProductShowcaseGridBlock")?.props as
        | { products?: unknown[] }
        | undefined;
      return {
        label: entry.title.split(" | ")[0] ?? entry.route.split("/").pop() ?? "",
        href: `${linkPrefix}${entry.route}`,
        count: Array.isArray(showcase?.products) ? showcase.products.length : 0,
      };
    });

  const quoteHref = `${linkPrefix}/${locale}/contact${productQuery}`;
  const logo = typeof site.designTokens.brandImage === "string" ? site.designTokens.brandImage : undefined;
  const layoutMode =
    typeof site.designTokens.storefrontLayout === "string"
      ? site.designTokens.storefrontLayout
      : undefined;
  const inspectable = Boolean(studioInspectable);
  const { headerLayout, footerLayout } = resolveShellLayouts(site.designTokens);
  const utilityOverride = site.designTokens.headerUtilityBar;
  const utilityBannerCfg = site.chromeOverrides?.utilityBanner;
  const utilityAnnouncement = pickChromeLocalizedText(utilityBannerCfg?.announcement, locale);
  const hasUtilityContact = Boolean(
    site.contact.email || site.contact.phone || site.contact.whatsapp
  );
  const defaultShowUtilityBar =
    hasUtilityContact &&
    (headerLayout === "utility-industrial"
      ? utilityOverride !== false
      : utilityOverride === true);
  const showUtilityBar =
    utilityBannerCfg?.enabled === false
      ? false
      : utilityBannerCfg?.enabled === true
        ? true
        : defaultShowUtilityBar || Boolean(utilityAnnouncement);
  const utilityToneClass =
    utilityBannerCfg?.tone === "primary"
      ? " sf-utility-bar--tone-primary"
      : utilityBannerCfg?.tone === "surface"
        ? " sf-utility-bar--tone-surface"
        : utilityBannerCfg?.tone === "deep"
          ? " sf-utility-bar--tone-deep"
          : "";
  const showUtilitySocials =
    Boolean(site.contact.socials && site.contact.socials.length > 0) &&
    utilityBannerCfg?.showSocials !== false;
  const footerCtaCfg = site.chromeOverrides?.footerCta;
  const showFooterCta =
    footerCtaCfg?.enabled === false
      ? false
      : footerCtaCfg?.enabled === true
        ? true
        : footerLayout === "cta-banded";
  const footerCtaToneClass =
    footerCtaCfg?.tone === "dark"
      ? " sf-footer-cta-band--tone-dark"
      : footerCtaCfg?.tone === "tinted"
        ? " sf-footer-cta-band--tone-tinted"
        : footerCtaCfg?.tone === "brand"
          ? " sf-footer-cta-band--tone-brand"
          : "";
  const footerCtaEyebrow =
    pickChromeLocalizedText(footerCtaCfg?.eyebrow, locale) ?? ui.footerCtaEyebrow;
  const footerCtaHeading =
    pickChromeLocalizedText(footerCtaCfg?.heading, locale) ?? ui.footerCtaHeading;
  const footerCtaSub =
    pickChromeLocalizedText(footerCtaCfg?.subheading, locale) ?? ui.footerCtaSub;
  const footerCtaLabel =
    pickChromeLocalizedText(footerCtaCfg?.primaryCtaLabel, locale) ?? ui.quoteCta;
  const footerCtaHref = resolveSafeShellHref(
    footerCtaCfg?.primaryCtaHref,
    linkPrefix,
    quoteHref
  );
  const whatsappHref = formatWhatsappHref(site.contact.whatsapp);
  const breadcrumbs = extractBreadcrumbs(page, linkPrefix);
  const primaryNavItems = navItems.filter(
    (item) => !item.href.startsWith(`/${locale}/contact`)
  );
  const splitNavIdx = Math.ceil(primaryNavItems.length / 2);
  const leftEditorialNav = primaryNavItems.slice(0, splitNavIdx);
  const rightEditorialNav = primaryNavItems.slice(splitNavIdx);
  const homeDescription =
    site.pages.find((entry) => entry.route === `/${locale}`)?.description ?? "";

  /** 渲染单个主导航条目（含产品系列多级下拉菜单）。 */
  const renderNavItem = (item: { label: string; href: string }) => {
    const isProductsNav =
      categoryLinks.length >= 2 &&
      (item.href.includes("/categories/") ||
        item.href.endsWith("#catalog") ||
        item.href.endsWith("/products"));
    if (isProductsNav) {
      return (
        <NavDropdownClient
          key={item.href}
          className="sf-nav-dropdown"
          label={item.label}
          active={route.includes("/categories/") || route.includes("/products/")}
          allHref={`${linkPrefix}${item.href}`}
          allLabel={ui.allProducts}
          items={categoryLinks}
        />
      );
    }
    return (
      <a
        key={item.href}
        href={`${linkPrefix}${item.href}`}
        className="sf-nav-link"
        aria-current={item.href === route ? "page" : undefined}
      >
        {item.label}
      </a>
    );
  };

  /** 渲染品牌 Logo 或字标，支持编辑风居中字标与工业标徽两种呈现。 */
  const renderBrandLink = (extraClass?: string) => (
    <a
      href={`${linkPrefix}/${locale}`}
      className={extraClass ? `sf-brand-link ${extraClass}` : "sf-brand-link"}
    >
      {logo ? (
        <img
          src={mediaPrefix + logo}
          className="sf-wordmark"
          width={88}
          height={60}
          alt={brand}
        />
      ) : (
        <>
          <span className="sf-brand-mark" aria-hidden="true">
            {monogram}
          </span>
          {headerLayout !== "centered-editorial" ? (
            <span className="sf-brand-divider" aria-hidden="true" />
          ) : null}
          <span className="sf-brand-name">{brand}</span>
        </>
      )}
    </a>
  );

  /** 渲染移动端折叠菜单抽屉，确保四套页头在 375px 视口均单行紧凑且可触达全部入口。 */
  const renderMobileNav = () => (
    <details className="sf-mobile-nav">
      <summary>{ui.menu}</summary>
      <nav aria-label={ui.primaryNav}>
        {navItems.map((item) => (
          <a key={item.href} href={`${linkPrefix}${item.href}`}>
            {item.label}
          </a>
        ))}
        {categoryLinks.length >= 2
          ? categoryLinks.map((cat) => (
              <a key={cat.href} href={cat.href} className="sf-mobile-sublink">
                {cat.label}
                {cat.count > 0 ? ` (${cat.count})` : ""}
              </a>
            ))
          : null}
        {hasUtilityContact ? (
          <div className="sf-mobile-contacts">
            {site.contact.email ? (
              <a href={`mailto:${site.contact.email}`}>
                {ui.emailLabel}: {site.contact.email}
              </a>
            ) : null}
            {site.contact.phone ? (
              <a href={`tel:${site.contact.phone}`}>
                {ui.phoneLabel}: {site.contact.phone}
              </a>
            ) : null}
            {site.contact.whatsapp && whatsappHref ? (
              <a
                href={whatsappHref}
                target="_blank"
                rel="noopener noreferrer"
              >
                WhatsApp: {site.contact.whatsapp}
              </a>
            ) : null}
          </div>
        ) : null}
      </nav>
    </details>
  );

  /** 渲染多语种切换药丸栏，单语站点自动隐藏避免出现指向自身的冗余按钮。 */
  const renderLangSwitch = () => {
    if (site.locales.length <= 1) return null;
    return (
      <nav aria-label={ui.languageNav} className="sf-lang-switch">
        {site.locales.map((loc) => (
          <a
            key={loc}
            href={`${linkPrefix}/${loc}${suffixAfterLocale}${page.pageType === "contact" ? productQuery : ""}`}
            hrefLang={loc}
            className="sf-lang-pill"
            aria-current={loc === locale ? "true" : undefined}
          >
            {loc}
          </a>
        ))}
      </nav>
    );
  };

  /** 渲染页脚社媒按钮组（仅在企业档案配置社媒链接时显示）。 */
  const renderSocialRow = () =>
    site.contact.socials && site.contact.socials.length > 0 ? (
      <div className="sf-footer-socials" aria-label={ui.followUs}>
        {site.contact.socials.map((item) => (
          <a
            key={`${item.platform}-${item.url}`}
            href={item.url}
            target="_blank"
            rel="noopener noreferrer"
            className="sf-footer-social-btn"
            aria-label={SOCIAL_PLATFORM_LABEL[item.platform]}
            title={SOCIAL_PLATFORM_LABEL[item.platform]}
          >
            <SocialPlatformIcon platform={item.platform} />
          </a>
        ))}
      </div>
    ) : null;

  /** 按 headerLayout 渲染四套几何结构完全差异化的企业页头（严格控制桌面 <= 96px、移动 <= 64px）。 */
  const renderHeaderInner = (variant: HeaderLayoutVariant) => {
    if (variant === "centered-editorial") {
      return (
        <div className="sf-container sf-header-inner sf-header-editorial-grid">
          <nav aria-label={ui.primaryNav} className="sf-nav-links sf-editorial-nav-left">
            {leftEditorialNav.map(renderNavItem)}
          </nav>
          {renderBrandLink("sf-brand-centered")}
          <div className="sf-header-editorial-right">
            {rightEditorialNav.length > 0 ? (
              <nav aria-label={ui.primaryNav} className="sf-nav-links sf-editorial-nav-right">
                {rightEditorialNav.map(renderNavItem)}
              </nav>
            ) : null}
            {renderMobileNav()}
            <div className="sf-header-actions">
              {renderLangSwitch()}
              <a href={quoteHref} className="sf-header-cta sf-editorial-cta-link">
                {ui.quoteCta}
              </a>
            </div>
          </div>
        </div>
      );
    }

    if (variant === "split-enterprise") {
      return (
        <div className="sf-container sf-header-inner sf-header-split-enterprise">
          <div className="sf-header-left-cluster">
            {renderBrandLink()}
            <span className="sf-header-cluster-sep" aria-hidden="true" />
            <nav aria-label={ui.primaryNav} className="sf-nav-links sf-nav-left-aligned">
              {primaryNavItems.map(renderNavItem)}
            </nav>
          </div>
          {renderMobileNav()}
          <div className="sf-header-actions">
            {site.contact.phone ? (
              <a href={`tel:${site.contact.phone}`} className="sf-header-direct-chip">
                <UtilityContactIcon kind="phone" />
                <span>{site.contact.phone}</span>
              </a>
            ) : site.contact.email ? (
              <a href={`mailto:${site.contact.email}`} className="sf-header-direct-chip">
                <UtilityContactIcon kind="mail" />
                <span>{site.contact.email}</span>
              </a>
            ) : null}
            {renderLangSwitch()}
            <a href={quoteHref} className="sf-header-cta">
              {ui.quoteCta}
            </a>
          </div>
        </div>
      );
    }

    if (variant === "clean-floating") {
      return (
        <div className="sf-container sf-header-inner sf-header-clean-floating">
          {renderBrandLink()}
          <nav aria-label={ui.primaryNav} className="sf-nav-links sf-nav-pill-rail">
            {primaryNavItems.map(renderNavItem)}
          </nav>
          {renderMobileNav()}
          <div className="sf-header-actions">
            {renderLangSwitch()}
            <a href={quoteHref} className="sf-header-cta">
              {ui.quoteCta}
            </a>
          </div>
        </div>
      );
    }

    return (
      <div className="sf-container sf-header-inner">
        {renderBrandLink()}
        <nav aria-label={ui.primaryNav} className="sf-nav-links">
          {primaryNavItems.map(renderNavItem)}
        </nav>
        {renderMobileNav()}
        <div className="sf-header-actions">
          {renderLangSwitch()}
          <a href={quoteHref} className="sf-header-cta">
            {ui.quoteCta}
          </a>
        </div>
      </div>
    );
  };

  /** 渲染页脚顶部转化横幅，支持 chromeOverrides 文案、链接、显隐与色调覆写及设计台选区锚点。 */
  const renderFooterCtaBand = () => (
    <div
      className={`sf-footer-cta-band${footerCtaToneClass}`}
      {...sfTarget(inspectable, {
        kind: "chrome",
        targetId: "chrome:footer-cta",
        canonicalKey: "chrome:footer-cta",
        targetType: "footer-cta",
        label: ui.chromeFooterCtaLabel,
        parentTargetId: "chrome:footer",
      })}
    >
      <div className="sf-container sf-footer-cta-inner">
        <div className="sf-footer-cta-copy">
          <span className="sf-footer-cta-eyebrow">{footerCtaEyebrow}</span>
          <p className="sf-footer-cta-title">{footerCtaHeading}</p>
          <p className="sf-footer-cta-sub">{footerCtaSub}</p>
        </div>
        <div className="sf-footer-cta-actions">
          <a href={footerCtaHref} className="sf-footer-cta-btn">
            {footerCtaLabel} →
          </a>
          {site.contact.email ? (
            <a href={`mailto:${site.contact.email}`} className="sf-footer-cta-secondary">
              {site.contact.email}
            </a>
          ) : null}
        </div>
      </div>
    </div>
  );

  /** 按 footerLayout 渲染四套几何与信息架构完全差异化的企业页脚，全部包含可追溯的联系询盘入口。 */
  const renderFooterContent = (variant: FooterLayoutVariant) => {
    const extraTopCta = variant !== "cta-banded" && showFooterCta ? renderFooterCtaBand() : null;
    if (variant === "minimal-editorial") {
      return (
        <>
          {extraTopCta}
          <div className="sf-container">
            <div className="sf-footer-editorial-top">
              <div className="sf-footer-editorial-brand">
                <p className="sf-footer-brand sf-footer-brand-large">{brand}</p>
                {homeDescription ? <p className="sf-footer-addr">{homeDescription}</p> : null}
              </div>
              <nav aria-label={ui.navHeading} className="sf-footer-editorial-nav">
                {navItems.map((item) => (
                  <a key={item.href} href={`${linkPrefix}${item.href}`}>
                    {item.label}
                  </a>
                ))}
                {categoryLinks.slice(0, 4).map((cat) => (
                  <a key={cat.href} href={cat.href}>
                    {cat.label}
                  </a>
                ))}
              </nav>
            </div>
            <div className="sf-footer-editorial-meta">
              <div className="sf-footer-editorial-contacts">
                {site.contact.email ? (
                  <a href={`mailto:${site.contact.email}`}>{site.contact.email}</a>
                ) : null}
                {site.contact.phone ? (
                  <a href={`tel:${site.contact.phone}`}>{site.contact.phone}</a>
                ) : null}
                <a href={quoteHref} className="sf-footer-editorial-cta">
                  {ui.sendInquiry} →
                </a>
              </div>
              {site.contact.addresses[0] ? (
                <p className="sf-footer-addr sf-footer-inline-addr">
                  {site.contact.addresses[0].fullAddress[locale] ??
                    site.contact.addresses[0].fullAddress.en}
                </p>
              ) : null}
            </div>
            <div className="sf-footer-bottom">
              <span>
                © {new Date().getFullYear()} {brand}
              </span>
              <span>{site.domain}</span>
            </div>
          </div>
        </>
      );
    }

    if (variant === "enterprise-4col") {
      return (
        <>
          {extraTopCta}
          <div className="sf-container">
            <div className="sf-footer-grid sf-footer-grid-4col">
              <div>
                <p className="sf-footer-brand">{brand}</p>
                <p className="sf-footer-addr">{homeDescription}</p>
                {renderSocialRow()}
              </div>

              <div>
                <p className="sf-footer-heading">{ui.seriesHeading}</p>
                <ul className="sf-footer-links">
                  {(categoryLinks.length > 0
                    ? categoryLinks
                    : primaryNavItems.slice(0, 4).map((n) => ({
                        label: n.label,
                        href: `${linkPrefix}${n.href}`,
                        count: 0,
                      }))
                  ).map((cat) => (
                    <li key={cat.href}>
                      <a href={cat.href}>{cat.label}</a>
                    </li>
                  ))}
                </ul>
              </div>

              <div>
                <p className="sf-footer-heading">{ui.navHeading}</p>
                <ul className="sf-footer-links">
                  {navItems.map((item) => (
                    <li key={item.href}>
                      <a href={`${linkPrefix}${item.href}`}>{item.label}</a>
                    </li>
                  ))}
                </ul>
              </div>

              <div>
                <p className="sf-footer-heading">{ui.contactHeading}</p>
                <p className="sf-footer-meta">
                  {site.contact.email ? (
                    <a href={`mailto:${site.contact.email}`}>{site.contact.email}</a>
                  ) : null}
                  {site.contact.phone ? (
                    <a href={`tel:${site.contact.phone}`}>{site.contact.phone}</a>
                  ) : null}
                  {site.contact.whatsapp && whatsappHref ? (
                    <a href={whatsappHref} target="_blank" rel="noopener noreferrer">
                      WhatsApp: {site.contact.whatsapp}
                    </a>
                  ) : null}
                  <a href={quoteHref}>{ui.sendInquiry}</a>
                </p>
                {site.contact.addresses.map((a) => (
                  <p key={a.label} className="sf-footer-addr">
                    {ui.addressLabel}: {a.fullAddress[locale] ?? a.fullAddress.en}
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
        </>
      );
    }

    if (variant === "cta-banded") {
      return (
        <>
          {showFooterCta ? renderFooterCtaBand() : null}
          <div className="sf-container sf-footer-banded-body">
            <div className="sf-footer-grid">
              <div>
                <p className="sf-footer-brand">{brand}</p>
                <p className="sf-footer-addr">{homeDescription}</p>
                {renderSocialRow()}
              </div>
              <div>
                <p className="sf-footer-heading">{ui.navHeading}</p>
                <ul className="sf-footer-links">
                  {navItems.map((item) => (
                    <li key={item.href}>
                      <a href={`${linkPrefix}${item.href}`}>{item.label}</a>
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <p className="sf-footer-heading">{ui.contactHeading}</p>
                <p className="sf-footer-meta">
                  {site.contact.email ? (
                    <a href={`mailto:${site.contact.email}`}>{site.contact.email}</a>
                  ) : null}
                  {site.contact.phone ? (
                    <a href={`tel:${site.contact.phone}`}>{site.contact.phone}</a>
                  ) : null}
                  {site.contact.whatsapp && whatsappHref ? (
                    <a href={whatsappHref} target="_blank" rel="noopener noreferrer">
                      WhatsApp: {site.contact.whatsapp}
                    </a>
                  ) : null}
                  <a href={quoteHref}>{ui.sendInquiry}</a>
                </p>
                {site.contact.addresses.map((a) => (
                  <p key={a.label} className="sf-footer-addr">
                    {ui.addressLabel}: {a.fullAddress[locale] ?? a.fullAddress.en}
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
        </>
      );
    }

    return (
      <>
        {extraTopCta}
        <div className="sf-container">
          <div className="sf-footer-grid">
            <div>
              <p className="sf-footer-brand">{brand}</p>
              <p className="sf-footer-addr">{homeDescription}</p>
            </div>

            <div>
              <p className="sf-footer-heading">{ui.navHeading}</p>
              <ul className="sf-footer-links">
                {navItems.map((item) => (
                  <li key={item.href}>
                    <a href={`${linkPrefix}${item.href}`}>{item.label}</a>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <p className="sf-footer-heading">{ui.contactHeading}</p>
              <p className="sf-footer-meta">
                {site.contact.email ? (
                  <a href={`mailto:${site.contact.email}`}>{site.contact.email}</a>
                ) : null}
                {site.contact.phone ? (
                  <a href={`tel:${site.contact.phone}`}>{site.contact.phone}</a>
                ) : null}
                {site.contact.whatsapp && whatsappHref ? (
                  <a href={whatsappHref} target="_blank" rel="noopener noreferrer">
                    WhatsApp: {site.contact.whatsapp}
                  </a>
                ) : null}
                <a href={quoteHref}>{ui.sendInquiry}</a>
              </p>
              {site.contact.addresses.map((a) => (
                <p key={a.label} className="sf-footer-addr">
                  {ui.addressLabel}: {a.fullAddress[locale] ?? a.fullAddress.en}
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
      </>
    );
  };

  return (
    <div
      lang={locale}
      className="sf-storefront"
      data-industry={site.industry}
      data-page={page.pageType}
      data-sf-generated={site.generatedAt}
      data-layout={layoutMode}
      data-sf-inspectable={studioInspectable ? "true" : undefined}
      {...theme.dataAttributes}
      style={theme.style as React.CSSProperties}
    >
      {fontsHref ? (
        <>
          <link rel="preconnect" href="https://fonts.googleapis.com" />
          <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
          <link rel="stylesheet" href={fontsHref} />
        </>
      ) : null}
      <a href="#sf-main-content" className="sf-skip-link visually-hidden">
        {ui.skipToContent}
      </a>
      {previewBridge ?? null}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@graph": page.jsonLdGraph ?? [],
          }).replace(/</g, "\\u003c"),
        }}
      />

      <header
        className="sf-site-header"
        data-header-layout={headerLayout}
        {...sfTarget(inspectable, {
          kind: "chrome",
          targetId: "chrome:header",
          canonicalKey: "chrome:header",
          targetType: "header",
          label: ui.chromeHeaderLabel,
        })}
      >
        {showUtilityBar ? (
          <div
            className={`sf-utility-bar${utilityToneClass}`}
            {...sfTarget(inspectable, {
              kind: "chrome",
              targetId: "chrome:utility-banner",
              canonicalKey: "chrome:utility-banner",
              targetType: "utility-banner",
              label: ui.chromeUtilityLabel,
              parentTargetId: "chrome:header",
            })}
          >
            <div className="sf-container sf-utility-inner">
              <div className="sf-utility-contacts">
                {site.contact.email ? (
                  <a href={`mailto:${site.contact.email}`} className="sf-utility-link">
                    <UtilityContactIcon kind="mail" />
                    <span>{site.contact.email}</span>
                  </a>
                ) : null}
                {site.contact.whatsapp && whatsappHref ? (
                  <a
                    href={whatsappHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="sf-utility-link"
                  >
                    <UtilityContactIcon kind="whatsapp" />
                    <span>
                      WhatsApp: <strong className="sf-utility-val">{site.contact.whatsapp}</strong>
                    </span>
                  </a>
                ) : null}
                {site.contact.phone ? (
                  <a href={`tel:${site.contact.phone}`} className="sf-utility-link">
                    <UtilityContactIcon kind="phone" />
                    <span>
                      {ui.phoneLabel}: <strong className="sf-utility-val">{site.contact.phone}</strong>
                    </span>
                  </a>
                ) : null}
              </div>
              {utilityAnnouncement ? (
                <span className="sf-utility-announcement">{utilityAnnouncement}</span>
              ) : null}
              {showUtilitySocials && site.contact.socials ? (
                <div className="sf-utility-socials" aria-label={ui.followUs}>
                  <span className="sf-utility-follow">{ui.followUs}</span>
                  <div className="sf-utility-social-list">
                    {site.contact.socials.map((item) => (
                      <a
                        key={`${item.platform}-${item.url}`}
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="sf-utility-social-btn"
                        aria-label={SOCIAL_PLATFORM_LABEL[item.platform]}
                        title={SOCIAL_PLATFORM_LABEL[item.platform]}
                      >
                        <SocialPlatformIcon platform={item.platform} />
                      </a>
                    ))}
                  </div>
                </div>
              ) : (
                <span className="sf-utility-domain">
                  {site.domain.replace(/^https?:\/\//, "")}
                </span>
              )}
            </div>
          </div>
        ) : null}

        {renderHeaderInner(headerLayout)}
      </header>

      {breadcrumbs.length >= 2 ? (
        <nav
          aria-label={ui.breadcrumb}
          className="sf-breadcrumb-bar"
          {...sfTarget(inspectable, {
            kind: "chrome",
            targetId: "chrome:breadcrumb",
            canonicalKey: "chrome:breadcrumb",
            targetType: "breadcrumb",
            label: ui.chromeBreadcrumbLabel,
          })}
        >
          <div className="sf-container">
            <ol className="sf-breadcrumb-list">
              {breadcrumbs.map((crumb, idx) => {
                const isLast = idx === breadcrumbs.length - 1;
                return (
                  <li key={`${crumb.name}-${idx}`}>
                    {isLast || !crumb.href ? (
                      <span aria-current="page">{crumb.name}</span>
                    ) : (
                      <a href={crumb.href}>{crumb.name}</a>
                    )}
                  </li>
                );
              })}
            </ol>
          </div>
        </nav>
      ) : null}

      <main id="sf-main-content">
        {children}
        {page.forgedSections?.map(section => <ForgedSection key={section.id} section={section}
          locale={locale} linkPrefix={linkPrefix} mediaPrefix={mediaPrefix} />)}
      </main>

      <QuoteBasketClient
        tenantId={site.tenantId}
        locale={locale}
        contactHref={`${linkPrefix}/${locale}/contact#rfq`}
      />

      <footer
        className={
          showFooterCta && footerLayout !== "cta-banded"
            ? "sf-site-footer sf-site-footer--has-cta-band"
            : "sf-site-footer"
        }
        data-footer-layout={footerLayout}
        {...sfTarget(inspectable, {
          kind: "chrome",
          targetId: "chrome:footer",
          canonicalKey: "chrome:footer",
          targetType: "footer",
          label: ui.chromeFooterLabel,
        })}
      >
        {renderFooterContent(footerLayout)}
      </footer>
    </div>
  );
}
