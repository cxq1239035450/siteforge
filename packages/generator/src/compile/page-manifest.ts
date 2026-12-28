/**
 * @file 统一页面完整性清单与产物级对账（WP-05）
 * @description 与 compile/registry.ts 注册的全部页面模块一一对应（含可选文章专栏页与文章详情页），
 * 声明每种页面的生成前提、必需区块、必需 Schema 与人工确认项，
 * 并统一执行 sitemap 逐条比对、canonical 唯一性、hreflang 双向回链与站内/导航零死链检查，产出 blocked/review/unchecked 三级结果。
 */
import {
  ManifestReportSchema,
  normalizeFindingOwner,
  type BuildFinding,
  type CompiledPage,
  type CompiledTenantSite,
  type EnterpriseDossier,
  type ManifestReport,
  type PageManifestCheck,
  type PageManifestReport,
  type PageType,
} from "@siteforge/contracts";
import { availableIndustryPages } from "../industry-pages";
import { flattenPageBlocks } from "../structure-rules";
import { detectDossierIndustry } from "./shared";

/** 每次构建落盘至 builds/<runId>/ 的页面完整性清单产物文件名。 */
export const MANIFEST_REPORT_ARTIFACT_FILE = "manifest-report.json";

export interface PageManifestSpec {
  pageType: PageType;
  label: string;
  requiredBlocks: readonly string[];
  requiredSchemas: readonly string[];
  manualChecks: readonly string[];
  /** 判断该页面类型是否满足生成前提；不满足时记为 unchecked（跳过），不算失败。 */
  precondition: (dossier: EnterpriseDossier, site: CompiledTenantSite) => { satisfied: boolean; reason?: string };
}

/** 全量页面完整性清单，顺序与 compile/registry.ts 中 PAGE_COMPILERS 完全一致。 */
export const PAGE_MANIFEST: readonly PageManifestSpec[] = [
  {
    pageType: "home",
    label: "多语种首页",
    requiredBlocks: ["HeroMetricsBlock", "RfqInquiryFormBlock"],
    requiredSchemas: ["Organization"],
    manualChecks: ["确认首屏主标题与实拍图匹配企业定位", "核对首屏量化指标与原件一致"],
    precondition: () => ({ satisfied: true }),
  },
  {
    pageType: "category-index",
    label: "产品分类目录页",
    requiredBlocks: ["RfqInquiryFormBlock"],
    requiredSchemas: ["CollectionPage", "BreadcrumbList"],
    manualChecks: ["核对分类名称、覆盖产品与封面图对应关系"],
    precondition: (dossier) =>
      dossier.categories.length > 0
        ? { satisfied: true }
        : { satisfied: false, reason: "企业档案未定义产品分类，跳过分类目录页检查" },
  },
  {
    pageType: "product-detail",
    label: "产品详情页",
    requiredBlocks: ["HeroMetricsBlock", "ProductSpecTableBlock", "RfqInquiryFormBlock"],
    requiredSchemas: ["Product", "BreadcrumbList"],
    manualChecks: ["核对逐款实拍图与款号对应", "核对规格参数数值、单位与原件锚点"],
    precondition: (dossier) =>
      dossier.products.length > 0
        ? { satisfied: true }
        : { satisfied: false, reason: "企业档案无在册产品，跳过产品详情页检查" },
  },
  {
    pageType: "about",
    label: "企业实力与制造基地页",
    requiredBlocks: ["FactoryProofGalleryBlock", "RfqInquiryFormBlock"],
    requiredSchemas: ["Organization"],
    manualChecks: ["核对法定公司名、成立年份、认证及工厂实景照片"],
    precondition: () => ({ satisfied: true }),
  },
  {
    pageType: "faq",
    label: "常见问题页",
    requiredBlocks: ["BuyerFaqAccordionBlock", "RfqInquiryFormBlock"],
    requiredSchemas: ["FAQPage"],
    manualChecks: ["确认每条问答均有核实出处且无重复话术"],
    precondition: (_dossier, site) =>
      site.pages.some((p) => p.pageType === "faq")
        ? { satisfied: true }
        : { satisfied: false, reason: "站点未启用独立 FAQ 页或无已核验问答，跳过独立 FAQ 页检查" },
  },
  {
    pageType: "industry-feature",
    label: "行业专题页",
    requiredBlocks: ["HeroMetricsBlock", "RfqInquiryFormBlock"],
    requiredSchemas: ["BreadcrumbList"],
    manualChecks: ["确认专题页内容全部来源于企业档案事实"],
    precondition: (dossier, site) => {
      const industry = dossier.industry ?? detectDossierIndustry(dossier);
      const avail = availableIndustryPages(dossier, industry);
      const rendered = site.pages.some((p) => p.pageType === "industry-feature");
      if (!avail.length || !rendered) {
        return { satisfied: false, reason: "当前档案未生成行业专题页，跳过专题页检查" };
      }
      return { satisfied: true };
    },
  },
  {
    pageType: "articles",
    label: "行业洞察与文章列表页",
    requiredBlocks: ["ArticleListBlock", "RfqInquiryFormBlock"],
    requiredSchemas: ["CollectionPage", "BreadcrumbList"],
    manualChecks: ["核对已发布文章列表的分类、封面图与多语种摘要"],
    precondition: (_dossier, site) =>
      site.pages.some((p) => p.pageType === "articles")
        ? { satisfied: true }
        : { satisfied: false, reason: "站点暂无已发布文章，跳过文章列表页检查" },
  },
  {
    pageType: "article-detail",
    label: "行业文章详情页",
    requiredBlocks: ["ArticleDetailBlock", "RfqInquiryFormBlock"],
    requiredSchemas: ["Article", "BreadcrumbList"],
    manualChecks: ["核对文章正文引用出处、关联产品链接与封面图"],
    precondition: (_dossier, site) =>
      site.pages.some((p) => p.pageType === "article-detail")
        ? { satisfied: true }
        : { satisfied: false, reason: "站点暂无已发布文章，跳过文章详情页检查" },
  },
  {
    pageType: "contact",
    label: "联系与工程询盘页",
    requiredBlocks: ["RfqInquiryFormBlock"],
    requiredSchemas: ["Organization"],
    manualChecks: ["核对联系邮箱、电话、WhatsApp 及地址，实测提交询盘"],
    precondition: () => ({ satisfied: true }),
  },
];

/** 从 XML sitemap 字符串中提取全部 <loc> URL。 */
export function extractSitemapLocs(sitemapXml: string): string[] {
  const locs: string[] = [];
  const re = /<loc>\s*([^<\s]+)\s*<\/loc>/gi;
  let match: RegExpExecArray | null;
  while ((match = re.exec(sitemapXml)) !== null) {
    locs.push(match[1].trim());
  }
  return locs;
}

/** 按编译后的站点页面列表合成标准 XML Sitemap，供未提供磁盘 sitemap 文件时执行产物对账。 */
function buildSitemapXmlFromSite(site: CompiledTenantSite): string {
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

/** 递归收集页面区块 props 中的全部站内相对链接。 */
function collectInternalHrefs(value: unknown, out: Set<string>) {
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const item of value) collectInternalHrefs(item, out);
    return;
  }
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (
      (key === "href" ||
        key === "primaryCtaHref" ||
        key === "secondaryCtaHref" ||
        key === "ctaHref" ||
        key === "backHref") &&
      typeof val === "string"
    ) {
      if (val.startsWith("/") && !val.startsWith("//") && !val.startsWith("/api/") && !val.startsWith("/media/")) {
        out.add(val.split(/[?#]/)[0]);
      }
    } else if (val && typeof val === "object") {
      collectInternalHrefs(val, out);
    }
  }
}

/**
 * 执行统一页面完整性清单与产物级对账：
 * - 按注册表全部页面声明检查前提、必需区块、必需 Schema（FAIL -> blocked / WARN -> review / SKIP -> unchecked）
 * - 校验 canonical 唯一性、双向 hreflang、站内与导航零死链以及 sitemap.xml 与实际页面 1:1 对账
 * - 全部责任归属统一归一化为现役 6-Agent 规范角色标识
 */
export function evaluatePageManifest(
  dossier: EnterpriseDossier,
  site: CompiledTenantSite,
  sitemapXml?: string
): PageManifestReport {
  const checks: PageManifestCheck[] = [];
  const pagesByType = new Map<PageType, CompiledPage[]>();
  const pageByRoute = new Map<string, CompiledPage>();
  const domain = site.domain.replace(/\/$/, "");

  const pushCheck = (check: PageManifestCheck) => {
    checks.push({
      ...check,
      owner: normalizeFindingOwner(check.owner),
    });
  };

  for (const page of site.pages) {
    pageByRoute.set(page.route, page);
    const list = pagesByType.get(page.pageType) ?? [];
    list.push(page);
    pagesByType.set(page.pageType, list);
  }

  // 1. 逐页面类型核对前提、必需区块与必需 Schema
  for (const spec of PAGE_MANIFEST) {
    const pre = spec.precondition(dossier, site);
    if (!pre.satisfied) {
      pushCheck({
        code: `manifest-skip-${spec.pageType}`,
        page_type: spec.pageType,
        status: "unchecked",
        owner: "site-architect-agent",
        reason: pre.reason ?? `前提不满足，跳过 ${spec.label}`,
        next_action: "如需开启该页面，请在企业档案补充对应前提资料后重建",
      });
      continue;
    }

    const rendered = pagesByType.get(spec.pageType) ?? [];
    if (!rendered.length) {
      pushCheck({
        code: `manifest-missing-page-${spec.pageType}`,
        page_type: spec.pageType,
        status: "blocked",
        owner: "ui-forge-agent",
        reason: `前提已满足但未生成任何 ${spec.label}（${spec.pageType}）`,
        next_action: "检查蓝图页面布局与编译器注册表，补齐该页面类型并重新编译",
      });
      continue;
    }

    for (const page of rendered) {
      const blockTypes = new Set(flattenPageBlocks(page.blocks).map((b) => b.blockType));
      for (const reqBlock of spec.requiredBlocks) {
        if (!blockTypes.has(reqBlock)) {
          pushCheck({
            code: "manifest-missing-block",
            page_type: spec.pageType,
            page: page.route,
            status: "blocked",
            owner: "ui-forge-agent",
            reason: `${page.route} 缺少必需区块 ${reqBlock}`,
            next_action: `恢复 ${page.route} 的 ${reqBlock} 区块并重新编译`,
          });
        }
      }

      const schemaTypes = new Set(
        page.jsonLdGraph
          .map((entity) => (typeof entity["@type"] === "string" ? entity["@type"] : ""))
          .filter(Boolean)
      );
      for (const reqSchema of spec.requiredSchemas) {
        if (!schemaTypes.has(reqSchema)) {
          pushCheck({
            code: "manifest-missing-schema",
            page_type: spec.pageType,
            page: page.route,
            status: reqSchema === "BreadcrumbList" ? "review" : "blocked",
            owner: "ui-forge-agent",
            reason: `${page.route} 缺少必需结构化数据 ${reqSchema}`,
            next_action: `在页面编译器中为 ${page.route} 补齐 ${reqSchema} JSON-LD 实体`,
          });
        }
      }
    }
  }

  // 2. Canonical 唯一性与匹配检查 + 双向 Hreflang 回链检查 + 站内链接零死链
  const seenCanonical = new Map<string, string>();
  const seenDeadlinks = new Set<string>();

  for (const page of site.pages) {
    const expectedCanonical = `${domain}${page.route}`;
    if (page.canonicalUrl !== expectedCanonical) {
      pushCheck({
        code: "manifest-canonical-mismatch",
        page_type: page.pageType,
        page: page.route,
        status: "blocked",
        owner: "ui-forge-agent",
        reason: `${page.route} 的 canonical（${page.canonicalUrl || "空"}）与预期 ${expectedCanonical} 不符`,
        next_action: "按站点发布域名与页面路由重新生成 canonicalUrl",
      });
    } else if (seenCanonical.has(page.canonicalUrl)) {
      pushCheck({
        code: "manifest-canonical-duplicate",
        page_type: page.pageType,
        page: page.route,
        status: "blocked",
        owner: "ui-forge-agent",
        reason: `${page.route} 与 ${seenCanonical.get(page.canonicalUrl)} 存在重复 canonical：${page.canonicalUrl}`,
        next_action: "检查重复路由定义，确保每个编译页面 canonical 唯一",
      });
    } else {
      seenCanonical.set(page.canonicalUrl, page.route);
    }

    // 双向 Hreflang 检查
    const suffix = page.route.slice(page.locale.length + 1);
    for (const key of [...site.locales, "x-default"]) {
      const targetLocale = key === "x-default" ? site.defaultLocale : key;
      const targetRoute = `/${targetLocale}${suffix}`;
      const targetUrl = `${domain}${targetRoute}`;
      const peer = pageByRoute.get(targetRoute);
      if (page.alternates[key] !== targetUrl || !peer) {
        pushCheck({
          code: "manifest-hreflang-broken",
          page_type: page.pageType,
          page: page.route,
          status: "blocked",
          owner: "ui-forge-agent",
          reason: `${page.route} 缺少或指向错误的 ${key} 回链（预期 ${targetUrl}）`,
          next_action: "确保各语种路由对称生成并补全双向 hreflang 与 x-default",
        });
      } else if (key !== "x-default" && peer.alternates[page.locale] !== page.canonicalUrl) {
        pushCheck({
          code: "manifest-hreflang-asymmetric",
          page_type: page.pageType,
          page: page.route,
          status: "blocked",
          owner: "ui-forge-agent",
          reason: `${page.route} 与 ${targetRoute} 的双向 hreflang 未互指`,
          next_action: "统一由页面编译器构建对称 alternates 映射",
        });
      }
    }

    // 站内链接零死链检查（递归覆盖 SplitLayout / BentoGrid 嵌套槽位）
    const hrefs = new Set<string>();
    for (const block of flattenPageBlocks(page.blocks)) collectInternalHrefs(block.props, hrefs);
    for (const target of hrefs) {
      if (!pageByRoute.has(target)) {
        const key = `${page.route}->${target}`;
        if (!seenDeadlinks.has(key)) {
          seenDeadlinks.add(key);
          pushCheck({
            code: "manifest-internal-deadlink",
            page_type: page.pageType,
            page: page.route,
            status: "blocked",
            owner: "ui-forge-agent",
            reason: `${page.route} 包含指向不存在站内路由的死链：${target}`,
            next_action: `修正 ${page.route} 中的站内链接目标或补齐目标路由`,
          });
        }
      }
    }
  }

  // 导航链接死链检查
  for (const [locale, links] of Object.entries(site.navigation)) {
    for (const link of links) {
      const target = link.href.split(/[?#]/)[0];
      if (target.startsWith("/") && !pageByRoute.has(target)) {
        pushCheck({
          code: "manifest-nav-deadlink",
          page_type: "site",
          page: `/${locale}`,
          status: "blocked",
          owner: "site-architect-agent",
          reason: `${locale} 主导航「${link.label}」指向不存在页面：${link.href}`,
          next_action: "修正导航目标路由，确保导航项与已编译页面严格一致",
        });
      }
    }
  }

  // 3. Sitemap 与实际渲染页面 1:1 差集对账
  const sitemapMissing: string[] = [];
  const sitemapExtra: string[] = [];
  if (typeof sitemapXml === "string") {
    const expectedUrls = new Set(site.pages.map((p) => p.canonicalUrl));
    const actualUrls = new Set(extractSitemapLocs(sitemapXml));
    for (const url of expectedUrls) {
      if (!actualUrls.has(url)) {
        sitemapMissing.push(url);
        pushCheck({
          code: "manifest-sitemap-missing",
          page_type: "site",
          page: url.replace(domain, "") || "/",
          status: "blocked",
          owner: "ui-forge-agent",
          reason: `实际渲染页面未收录到 sitemap.xml：${url}`,
          next_action: "重新生成 sitemap.xml，确保所有已编译页面与 sitemap 1:1 一致",
        });
      }
    }
    for (const url of actualUrls) {
      if (!expectedUrls.has(url)) {
        sitemapExtra.push(url);
        pushCheck({
          code: "manifest-sitemap-extra",
          page_type: "site",
          page: url.replace(domain, "") || "/",
          status: "blocked",
          owner: "ui-forge-agent",
          reason: `sitemap.xml 包含未渲染的孤立网址：${url}`,
          next_action: "从 sitemap.xml 移除不存在的路由或补齐对应页面编译",
        });
      }
    }
  }

  const failed = checks.filter((c) => c.status === "blocked").length;
  const warnings = checks.filter((c) => c.status === "review").length;
  const skipped = checks.filter((c) => c.status === "unchecked").length;

  return {
    passed: failed === 0,
    failed,
    warnings,
    skipped,
    sitemap_missing: sitemapMissing,
    sitemap_extra: sitemapExtra,
    checks,
  };
}

/**
 * 执行完整页面完整性清单与产物级检查并产出符合 ManifestReportSchema 契约的落盘对象，
 * 供建站编排器写入 builds/<runId>/manifest-report.json。
 */
export function evaluateAndBuildManifestReport(
  site: CompiledTenantSite,
  dossier: EnterpriseDossier,
  sitemapXml?: string
): ManifestReport {
  const effectiveSitemap =
    typeof sitemapXml === "string" ? sitemapXml : buildSitemapXmlFromSite(site);
  const report = evaluatePageManifest(dossier, site, effectiveSitemap);
  return ManifestReportSchema.parse({
    schema_version: 1,
    tenant_id: site.tenantId,
    generated_at: new Date().toISOString(),
    ...report,
  });
}

/** 将页面清单中的阻断项转为标准 BuildFinding，直接附带结构化 code 与规范 6-Agent owner，不再依赖正则分类。 */
export function manifestChecksToFindings(report: PageManifestReport): BuildFinding[] {
  return report.checks
    .filter((c) => c.status === "blocked")
    .map((c) => ({
      code: c.code,
      owner: normalizeFindingOwner(c.owner),
      severity: "blocker" as const,
      status: "blocked" as const,
      resolution: "open" as const,
      page: c.page,
      message: c.reason,
      evidence: c.reason,
      next_action: c.next_action,
      requires_human: false,
      auto_fix: false,
    }));
}
