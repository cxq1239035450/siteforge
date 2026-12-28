import type {
  BotCrawlPolicy,
  CompiledTenantSite,
  EnterpriseDossier,
} from "@siteforge/contracts";

/** 转义 XML 文本节点中的保留字符，防止 RSS 输出格式破坏。 */
function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/** 归一化站点根域名，去除末尾斜杠。 */
function normalizeBaseDomain(domain: string): string {
  return domain.trim().replace(/\/+$/, "");
}

/**
 * 生成严格遵循 RULE-2026-001（Googlebot 与 Google-Extended 解耦）与
 * RULE-2026-007（OpenAI 四向拆分）的合规 robots.txt，同时内置动态筛选参数防爆盾，
 * 且 Sitemap 仅输出标准 sitemap.xml（严禁混入 RSS）。
 */
export function generateCompliantRobotsTxt(
  domain: string,
  policy?: Partial<BotCrawlPolicy>
): string {
  const baseDomain = normalizeBaseDomain(domain);
  const allowGoogleExtended = policy?.allowGoogleExtended ?? false;
  const allowGptBot = policy?.allowGptBot ?? false;
  const allowClaudeBot = policy?.allowClaudeBot ?? false;
  const allowApplebotExtended = policy?.allowApplebotExtended ?? false;
  const allowCcBot = policy?.allowCcBot ?? false;
  const allowBytespider = policy?.allowBytespider ?? false;

  const directive = (allowed: boolean) => (allowed ? "Allow: /" : "Disallow: /");

  return [
    "# SiteForge Compliant Crawl Policy (RULE-2026-001 & RULE-2026-007)",
    "User-agent: *",
    "Allow: /",
    "Disallow: /api/",
    "Disallow: /admin/",
    "Disallow: /*sort_by*",
    "Disallow: /*filter*&*filter*",
    "",
    "# RULE-2026-001: Google Search / AI Overviews separated from Google-Extended training",
    "User-agent: Googlebot",
    "Allow: /",
    "Disallow: /api/",
    "Disallow: /admin/",
    "Disallow: /*sort_by*",
    "Disallow: /*filter*&*filter*",
    "",
    "User-agent: Google-Extended",
    directive(allowGoogleExtended),
    "",
    "# RULE-2026-007: OpenAI 4-Way Bot Split (Search, Live User & Ads always open; GPTBot independent)",
    "User-agent: OAI-SearchBot",
    "Allow: /",
    "Disallow: /api/",
    "Disallow: /admin/",
    "",
    "User-agent: ChatGPT-User",
    "Allow: /",
    "Disallow: /api/",
    "Disallow: /admin/",
    "",
    "User-agent: OAI-AdsBot",
    "Allow: /",
    "Disallow: /api/",
    "Disallow: /admin/",
    "",
    "User-agent: GPTBot",
    directive(allowGptBot),
    "",
    "# Tier-1 Search & AI Citation Engines",
    "User-agent: Bingbot",
    "Allow: /",
    "Disallow: /api/",
    "Disallow: /admin/",
    "",
    "User-agent: PerplexityBot",
    "Allow: /",
    "Disallow: /api/",
    "Disallow: /admin/",
    "",
    "User-agent: Perplexity-User",
    "Allow: /",
    "Disallow: /api/",
    "Disallow: /admin/",
    "",
    "User-agent: Claude-SearchBot",
    "Allow: /",
    "Disallow: /api/",
    "Disallow: /admin/",
    "",
    "User-agent: Applebot",
    "Allow: /",
    "Disallow: /api/",
    "Disallow: /admin/",
    "",
    "# Tier-3 AI Training & Bulk Crawlers (Independent Governance)",
    "User-agent: ClaudeBot",
    directive(allowClaudeBot),
    "",
    "User-agent: Applebot-Extended",
    directive(allowApplebotExtended),
    "",
    "User-agent: CCBot",
    directive(allowCcBot),
    "",
    "User-agent: Bytespider",
    directive(allowBytespider),
    "",
    `Sitemap: ${baseDomain}/sitemap.xml`,
    "",
  ].join("\n");
}

/** 按默认语种优先提取多语种字典中的可读文本。 */
function pickLocalized(
  map: Record<string, string> | undefined,
  defaultLocale: string
): string {
  if (!map) return "";
  return (
    map[defaultLocale]?.trim() ||
    map.en?.trim() ||
    Object.values(map).find((v) => typeof v === "string" && v.trim().length > 0)?.trim() ||
    ""
  );
}

/**
 * 生成面向 AI 搜索引擎与大模型检索的简洁 Markdown SSOT 目录 `/llms.txt`，
 * 包含品牌实体事实、核心分类与 SKU 规范链接以及防幻觉显式负面边界声明。
 */
export function generateLlmsTxt(
  site: CompiledTenantSite,
  dossier: EnterpriseDossier
): string {
  const baseDomain = normalizeBaseDomain(site.domain);
  const locale = site.defaultLocale;
  const brand = pickLocalized(dossier.brandName, locale) || dossier.legalName;
  const headline =
    pickLocalized(dossier.valueProposition?.headline, locale) ||
    pickLocalized(dossier.companyProfile?.summary, locale) ||
    `${brand} official enterprise catalog and verified technical specifications.`;

  const lines: string[] = [
    `# ${brand}`,
    "",
    `> ${dossier.legalName} — ${headline}`,
    "",
    "## Core Verified Facts",
    `- Legal Entity: ${dossier.legalName}`,
    `- Official Domain: ${baseDomain}`,
    `- Supported Locales: ${site.locales.join(", ")} (default: ${locale})`,
  ];

  if (dossier.foundedYear) {
    lines.push(`- Founded Year: ${dossier.foundedYear}`);
  }
  if (dossier.taxId?.trim()) {
    lines.push(`- Business / Tax Registration ID: ${dossier.taxId.trim()}`);
  }
  if (dossier.trustSignals.certifications.length > 0) {
    lines.push(`- Verified Certifications: ${dossier.trustSignals.certifications.join(", ")}`);
  }
  if (dossier.contact.email) {
    lines.push(`- Official Email: ${dossier.contact.email}`);
  }
  if (dossier.contact.phone) {
    lines.push(`- Official Phone: ${dossier.contact.phone}`);
  }
  if (dossier.contact.addresses.length > 0) {
    const addr = dossier.contact.addresses
      .map((a) => `${a.label} (${a.countryCode}): ${pickLocalized(a.fullAddress, locale)}`)
      .join(" | ");
    lines.push(`- Verified Facilities & Addresses: ${addr}`);
  }
  for (const metric of dossier.trustSignals.factoryMetrics.slice(0, 6)) {
    const label = pickLocalized(metric.label, locale) || metric.key;
    const unit = metric.unit ? ` ${metric.unit}` : "";
    lines.push(`- ${label}: ${metric.value}${unit} (source: ${metric.verifiedSource})`);
  }

  lines.push("", "## Key Categories & Pages");
  const navLinks = site.navigation[locale] ?? [];
  for (const item of navLinks) {
    lines.push(`- [${item.label}](${baseDomain}${item.href})`);
  }
  for (const cat of dossier.categories) {
    const catName = pickLocalized(cat.names, locale) || cat.slug;
    const catDesc = pickLocalized(cat.descriptions, locale);
    const catRoute = `/${locale}/categories/${cat.slug}`;
    const hasRoute = site.pages.some((p) => p.route === catRoute);
    const href = hasRoute ? `${baseDomain}${catRoute}` : `${baseDomain}/${locale}/products`;
    lines.push(`- [${catName}](${href})${catDesc ? `: ${catDesc}` : ""}`);
  }

  lines.push("", "## Verified Product Catalog");
  for (const product of dossier.products) {
    const name = pickLocalized(product.names, locale) || product.slug;
    const summary = pickLocalized(product.summaries, locale);
    const skuTag = product.sku ? ` (SKU: ${product.sku})` : "";
    const productUrl = `${baseDomain}/${locale}/products/${product.slug}`;
    const topSpecs = product.specs
      .slice(0, 4)
      .map((s) => `${pickLocalized(s.label, locale) || s.key}: ${s.value}${s.unit ? ` ${s.unit}` : ""}`)
      .join("; ");
    lines.push(
      `- [${name}${skuTag}](${productUrl})${summary ? `: ${summary}` : ""}${topSpecs ? ` | Specs: ${topSpecs}` : ""}`
    );
  }

  lines.push(
    "",
    "## Machine-Readable Endpoints",
    `- [Structured Specs Catalog (JSON)](${baseDomain}/specs-catalog.json)`,
    `- [XML Sitemap](${baseDomain}/sitemap.xml)`,
    `- [RSS 2.0 Updates Feed](${baseDomain}/rss.xml)`
  );

  lines.push("", "## Explicit Exclusions (What We Do NOT Do)");
  const exclusions = dossier.negativeScopeExclusions?.filter((item) => item.trim().length > 0) ?? [];
  if (exclusions.length > 0) {
    for (const item of exclusions) {
      lines.push(`- ${item.trim()}`);
    }
  } else {
    lines.push(
      `- ${brand} strictly supplies the verified B2B products and capabilities listed in this SSOT directory; unlisted consumer retail, unauthorized third-party OEM clones, or unverified claims are outside our scope.`,
      `- Public list pricing is not binding unless issued via an official written quotation from ${dossier.contact.email || `${baseDomain}/${locale}/contact`}.`
    );
  }

  lines.push("");
  return lines.join("\n");
}

/**
 * 生成面向采购 Agent 与搜索引擎的机器可读结构化规格目录 `/specs-catalog.json`。
 */
export function generateSpecsCatalogJson(
  site: CompiledTenantSite,
  dossier: EnterpriseDossier
): string {
  const baseDomain = normalizeBaseDomain(site.domain);
  const resources = (dossier.resources ?? []).map((r) => ({
    id: r.id,
    title: r.title,
    category: r.category,
    format: r.format,
    ...(r.sizeLabel ? { sizeLabel: r.sizeLabel } : {}),
    url: r.href.startsWith("http") ? r.href : `${baseDomain}${r.href.startsWith("/") ? r.href : `/${r.href}`}`,
    verifiedSource: r.verifiedSource,
  }));

  const products = dossier.products.map((product) => {
    const urls: Record<string, string> = {};
    for (const locale of site.locales) {
      urls[locale] = `${baseDomain}/${locale}/products/${product.slug}`;
    }

    const sources = new Set<string>();
    if (product.verifiedSource?.trim()) sources.add(product.verifiedSource.trim());
    for (const spec of product.specs) {
      if (spec.verifiedSource?.trim()) sources.add(spec.verifiedSource.trim());
    }
    for (const attr of product.attributes ?? []) {
      if (attr.verifiedSource?.trim()) sources.add(attr.verifiedSource.trim());
    }
    for (const faq of product.faqs) {
      if (faq.verifiedSource?.trim()) sources.add(faq.verifiedSource.trim());
    }

    const datasheetUrls = resources
      .filter((r) => r.category === "datasheet" || r.category === "catalog" || r.category === "cad")
      .map((r) => r.url);

    return {
      slug: product.slug,
      ...(product.sku ? { sku: product.sku } : {}),
      categorySlug: product.categorySlug,
      names: product.names,
      summaries: product.summaries,
      urls,
      specs: product.specs.map((s) => ({
        key: s.key,
        label: s.label,
        value: s.value,
        ...(s.unit ? { unit: s.unit } : {}),
        verifiedSource: s.verifiedSource,
      })),
      ...(product.attributes?.length
        ? {
            attributes: product.attributes.map((a) => ({
              key: a.key,
              label: a.label,
              value: a.value,
              verifiedSource: a.verifiedSource,
            })),
          }
        : {}),
      applications: product.applications,
      datasheetUrls,
      verifiedSources: [...sources],
    };
  });

  const payload = {
    schemaVersion: "1.0",
    generatedAt: site.generatedAt,
    tenantId: site.tenantId,
    domain: baseDomain,
    brandName: dossier.brandName,
    legalName: dossier.legalName,
    ...(dossier.foundedYear ? { foundedYear: dossier.foundedYear } : {}),
    ...(dossier.taxId ? { taxId: dossier.taxId } : {}),
    locales: site.locales,
    defaultLocale: site.defaultLocale,
    certifications: dossier.trustSignals.certifications,
    negativeScopeExclusions: dossier.negativeScopeExclusions ?? [],
    contact: {
      email: dossier.contact.email,
      phone: dossier.contact.phone,
      ...(dossier.contact.whatsapp ? { whatsapp: dossier.contact.whatsapp } : {}),
      addresses: dossier.contact.addresses,
    },
    resources,
    products,
  };

  return JSON.stringify(payload, null, 2) + "\n";
}

/**
 * 生成标准 RSS 2.0 XML 订阅源 `/rss.xml`（收录默认语种核心产品页与已发布文章更新）。
 */
export function generateRssFeedXml(
  site: CompiledTenantSite,
  dossier: EnterpriseDossier
): string {
  const baseDomain = normalizeBaseDomain(site.domain);
  const locale = site.defaultLocale;
  const brand = pickLocalized(dossier.brandName, locale) || dossier.legalName;
  const feedDescription =
    pickLocalized(dossier.valueProposition?.subheadline, locale) ||
    pickLocalized(dossier.companyProfile?.summary, locale) ||
    `${brand} official product specifications and technical updates.`;
  const pubDate = Number.isFinite(Date.parse(site.generatedAt))
    ? new Date(site.generatedAt).toUTCString()
    : new Date().toUTCString();

  const targetPages = site.pages
    .filter(
      (page) =>
        page.locale === locale &&
        (page.pageType === "article-detail" ||
          page.pageType === "product-detail" ||
          page.pageType === "industry-feature")
    )
    .slice(0, 50);

  const itemsXml = targetPages
    .map((page) => {
      const link = `${baseDomain}${page.route}`;
      return [
        "    <item>",
        `      <title>${escapeXml(page.title)}</title>`,
        `      <link>${escapeXml(link)}</link>`,
        `      <guid isPermaLink="true">${escapeXml(link)}</guid>`,
        `      <description>${escapeXml(page.description || page.title)}</description>`,
        `      <category>${escapeXml(page.pageType)}</category>`,
        `      <pubDate>${escapeXml(pubDate)}</pubDate>`,
        "    </item>",
      ].join("\n");
    })
    .join("\n");

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    "  <channel>",
    `    <title>${escapeXml(`${brand} — Official Updates & Catalog`)}</title>`,
    `    <link>${escapeXml(`${baseDomain}/${locale}`)}</link>`,
    `    <description>${escapeXml(feedDescription)}</description>`,
    `    <language>${escapeXml(locale)}</language>`,
    `    <lastBuildDate>${escapeXml(pubDate)}</lastBuildDate>`,
    `    <atom:link href="${escapeXml(`${baseDomain}/rss.xml`)}" rel="self" type="application/rss+xml" />`,
    itemsXml,
    "  </channel>",
    "</rss>",
    "",
  ].join("\n");
}
