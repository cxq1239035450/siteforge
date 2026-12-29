import type { CompiledTenantSite, EnterpriseDossier, SiteSkillQualitySummary } from "@siteforge/contracts";
import { BlockMediaImageSchema } from "@siteforge/blocks";
import { z } from "zod";

const breadcrumbList = z.array(z.object({ item: z.string(), name: z.string(), position: z.number() }));

// 固定取自项目 .agents/skills 的建站规则（融入 B2B 外贸 60/30/10 单强调色、8pt 节律、视觉同源、WCAG 叠图蒙层与行动导向 CTA 约束）。外部手册中的工具调用、联网和营销流程不进入运行时。
const guidance = {
  "site-architecture": "按买家目的安排简短主导航与8pt间距节律。首页前3屏前置信任证据，资料支持1-2次点击获取；首页到品类再到详情可回溯，证据不足不猜分类。",
  copywriting: "首屏7秒内说清品牌、品类与优势，严禁Learn More、Submit、Best Quality、Leading Manufacturer等空洞套话；每款给出差异化选购要点与可溯源数字。",
  cro: "先明确买家需查目录、看实证还是比规格。主按钮用行动导向结果文案，询盘保留语言、型号、规格和来源，禁止承诺价格或交期。",
  "ai-seo": "摘要可独立理解。将可追溯参数与认证写为采购者具体问答。缺证据时保留待核查，不跨款复制答案。",
  "seo-audit": "首页解决品牌定位，系列页解释选择范围，款式页说明具体差异。同语言标题与摘要去重，保留对等译文链接。",
  schema: "面包屑对应真实入口。产品名称、编号与问答必须与可见事实一致。禁止代写交易、评级、合作或认证信息。",
  "modern-web-guidance": "严守60/30/10单强调色与视觉隐喻同源（统一底盒光影，禁混搭插画与抠图）；叠图文字加WCAG AA压暗蒙层或底卡；图片保留宽高与alt，移动主按钮>=44px。",
};

const HOLLOW_PRIMARY_CTA_EXACT_RE =
  /^(?:learn\s+more|read\s+more|click\s+here|submit|submit\s+now|more\s+info|view\s+more|get\s+started|了解更多|查看更多|点击这里|提交|立即提交)$/i;
const HOLLOW_CTA_CLICHE_RE =
  /\b(?:best\s+quality|leading\s+manufacturer|top\s+quality|world[- ]class)\b|最佳品质|最佳质量|行业领先|领先制造商/i;

const TRUST_EVIDENCE_BLOCK_TYPES = new Set([
  "BrandLogoWallBlock",
  "FactoryProofGalleryBlock",
  "CaseStudiesBlock",
  "TestimonialsBlock",
  "BentoGridBlock",
  "FeatureHighlightsBlock",
]);

/** 判断主 CTA 文案是否落入 Learn More / Submit / Best Quality 等空洞外贸套话。 */
function isHollowPrimaryCta(label: string): boolean {
  const trimmed = label.trim();
  if (!trimmed) return false;
  return HOLLOW_PRIMARY_CTA_EXACT_RE.test(trimmed) || HOLLOW_CTA_CLICHE_RE.test(trimmed);
}

/** 核查首页前 3 屏区块是否前置了档案中真实存在的信任证据（认证/指标/合作品牌/案例）。 */
function hasTrustEvidenceInFirstThreeScreens(page: CompiledTenantSite["pages"][number]): boolean {
  const firstThree = page.blocks
    .slice(0, 3)
    .flatMap((block) => [block, ...Object.values(block.slots ?? {}).flat()]);
  for (const block of firstThree) {
    if (TRUST_EVIDENCE_BLOCK_TYPES.has(block.blockType)) {
      return true;
    }
    if (block.blockType === "HeroMetricsBlock") {
      const badge = String(block.props.badge ?? "").trim();
      const metrics = block.props.metrics;
      if (badge.length > 0 || (Array.isArray(metrics) && metrics.length > 0)) {
        return true;
      }
    }
  }
  return false;
}

/** 核查目标语种站点是否在 1–2 次点击内可达档案中的技术资料与证书下载链接。 */
function hasReachableResourceLinks(
  site: CompiledTenantSite,
  locale: string,
  resources: NonNullable<EnterpriseDossier["resources"]>
): boolean {
  const expectedHrefs = new Set(resources.map((r) => r.href.trim()).filter(Boolean));
  const localePages = site.pages.filter((page) => page.locale === locale);
  for (const page of localePages) {
    const allBlocks = page.blocks.flatMap((b) => [b, ...Object.values(b.slots ?? {}).flat()]);
    for (const block of allBlocks) {
      if (block.blockType === "ResourceDownloadsBlock") {
        const items = block.props.items;
        if (
          Array.isArray(items) &&
          items.some(
            (row) =>
              row &&
              typeof row === "object" &&
              "href" in row &&
              typeof row.href === "string" &&
              row.href.trim().length > 0
          )
        ) {
          return true;
        }
      }
      if (expectedHrefs.size > 0) {
        const serialized = JSON.stringify(block.props);
        for (const href of expectedHrefs) {
          if (serialized.includes(href)) return true;
        }
      }
    }
  }
  return false;
}

/** 精修阶段只提供与建站补丁有关的简短规则，短上下文引擎同样完整接收。 */
export function storefrontSkillGuidance(): string {
  return Object.entries(guidance).map(([id, rule]) => `[${id}] ${rule}`).join("\n");
}

/** 以实际清单检查建站规则，区分未适用和未通过，不替代原件复核或浏览器实测。 */
export function inspectStorefrontSkills(dossier: EnterpriseDossier, site: CompiledTenantSite, version: "v1" | "v2" = "v2") {
  type Result = NonNullable<SiteSkillQualitySummary["skill_checks"]>[number];
  const checks = new Map<string, Result>();
  const pages = new Map(site.pages.map(page => [page.route, page]));
  const products = new Map(dossier.products.map(product => [product.slug, product]));
  const descriptions = new Set<string>();
  const deep = version === "v2";
  const childLinks = new Map<string, Set<string>>();
  const models = new Set(dossier.products.map(p => p.sku?.trim().toLowerCase()).filter(Boolean));
  if (deep) {
    for (const page of site.pages) {
      if (page.pageType !== "category-index" && page.pageType !== "home") continue;
      const category = page.pageType === "category-index";
      const allBlocks = page.blocks.flatMap((b) => [b, ...Object.values(b.slots ?? {}).flat()]);
      const links = new Set<string>();
      const addHref = (value: unknown) => {
        if (typeof value === "string" && value.startsWith("/")) links.add(value);
      };
      if (category) {
        const grid = allBlocks.find((b) => b.blockType === "ProductShowcaseGridBlock");
        const entries = grid?.props.products;
        if (Array.isArray(entries)) {
          for (const row of entries) {
            if (row && typeof row === "object" && "href" in row) addHref(row.href);
          }
        }
      } else {
        const catPrefix = "/" + page.locale + "/categories/";
        const catMatrix = allBlocks.find((b) => b.blockType === "CategoryMatrixBlock");
        if (catMatrix) {
          // 当首页显式渲染 CategoryMatrixBlock 时，以该分类矩阵本身为真源（若矩阵被清空则应检出单向断链）
          if (Array.isArray(catMatrix.props.categories)) {
            for (const row of catMatrix.props.categories) {
              if (row && typeof row === "object" && "href" in row) addHref(row.href);
            }
          }
        } else {
          // 当设计师架构隐藏了 CategoryMatrixBlock 时，识别 Hero collectionLinks / BentoGrid / siblingCategories / 页头分类导航为合法首页→分类入口（修复 P0-3 误杀）
          let hasBodyCategoryPathway = false;
          for (const block of allBlocks) {
            if (block.blockType === "HeroMetricsBlock" && Array.isArray(block.props.collectionLinks)) {
              for (const row of block.props.collectionLinks) {
                if (row && typeof row === "object" && "href" in row) {
                  addHref(row.href);
                  hasBodyCategoryPathway = true;
                }
              }
            }
            if (block.blockType === "BentoGridBlock" && Array.isArray(block.props.items)) {
              for (const row of block.props.items) {
                if (
                  row &&
                  typeof row === "object" &&
                  "href" in row &&
                  typeof row.href === "string" &&
                  row.href.startsWith(catPrefix)
                ) {
                  addHref(row.href);
                  hasBodyCategoryPathway = true;
                }
              }
            }
            if (block.blockType === "ProductShowcaseGridBlock" && Array.isArray(block.props.siblingCategories)) {
              for (const row of block.props.siblingCategories) {
                if (
                  row &&
                  typeof row === "object" &&
                  "href" in row &&
                  typeof row.href === "string" &&
                  row.href.startsWith(catPrefix)
                ) {
                  addHref(row.href);
                  hasBodyCategoryPathway = true;
                }
              }
            }
          }
          const navItems = site.navigation[page.locale] ?? [];
          for (const nav of navItems) {
            if (nav.href.startsWith(catPrefix)) addHref(nav.href);
          }
          // 当页头已开启多系列下拉菜单且首页具备至少一处正文分类入口时，页头下拉可直达全部系列（含超过 4 个系列的长尾分类）。
          const hasHeaderCatalogMenu = navItems.some(
            (nav) => nav.href.includes("/categories/") || nav.href.endsWith("#catalog")
          );
          if (hasHeaderCatalogMenu && hasBodyCategoryPathway) {
            const localeCategories = site.pages.filter(
              (entry) => entry.locale === page.locale && entry.pageType === "category-index"
            );
            if (localeCategories.length >= 2) {
              for (const entry of localeCategories) links.add(entry.route);
            }
          }
        }
      }
      childLinks.set(page.route, links);
    }
  }
  const titles = new Set<string>();
  const hasTrustAssets =
    dossier.trustSignals.certifications.length > 0 ||
    dossier.trustSignals.factoryMetrics.length > 0 ||
    (dossier.partnerBrands?.length ?? 0) > 0 ||
    (dossier.caseStudies?.length ?? 0) > 0;
  const dossierResources = dossier.resources ?? [];
  /** 每项保留少量异常路由，避免大型目录撑大后台响应。 */
  function check(skill: keyof typeof guidance | "b2b-export-craft", label: string, route: string, pass: boolean) {
    let row = checks.get(skill);
    if (!row) {
      row = { skill, label, checked: 0, failed: 0, examples: [] };
      checks.set(skill, row);
    }
    row.checked++;
    if (!pass) {
      row.failed++;
      if (row.examples.length < 3) row.examples.push(route);
    }
  }
  for (const page of site.pages) {
    const { route, locale, blocks } = page;
    const hero = blocks.find(block => block.blockType === "HeroMetricsBlock")?.props;
    const title = locale + "/" + page.title.trim().toLowerCase();
    const description = locale + "/" + page.description.trim().toLowerCase();
    check("seo-audit", "同语言标题与摘要去重", route, Boolean(page.title.trim() && page.description.trim())
      && !descriptions.has(description) && !titles.has(title));
    descriptions.add(description);
    titles.add(title);
    if (page.pageType === "home") {
      const title = String(hero?.headline ?? "").trim();
      check("copywriting", deep ? "首页主张有实义且摘要一致" : "首页摘要对应首屏主张", route,
        Boolean(hero?.subheadline) && page.description === hero?.subheadline &&
        (!deep || Boolean(title && !models.has(title.toLowerCase()) && title !== hero?.subheadline)));

      if (deep) {
        const primaryCta = String(hero?.primaryCtaLabel ?? "").trim();
        const rfqProps = blocks.find((b) => b.blockType === "RfqInquiryFormBlock")?.props;
        const rfqFormLabels =
          rfqProps?.formLabels && typeof rfqProps.formLabels === "object"
            ? (rfqProps.formLabels as { submitLabel?: unknown })
            : undefined;
        const rfqSubmit = typeof rfqFormLabels?.submitLabel === "string" ? rfqFormLabels.submitLabel.trim() : "";
        const hollowCtaDetected = isHollowPrimaryCta(primaryCta) || isHollowPrimaryCta(rfqSubmit);
        if (hasTrustAssets || dossierResources.length > 0 || hollowCtaDetected) {
          const trustOk = !hasTrustAssets || hasTrustEvidenceInFirstThreeScreens(page);
          const resourcesOk =
            dossierResources.length === 0 || hasReachableResourceLinks(site, locale, dossierResources);
          check(
            "b2b-export-craft",
            "首页前3屏信任证据、1-2次点击资料与行动导向CTA",
            route,
            trustOk && resourcesOk && !hollowCtaDetected
          );
        }
      }
    }
    if (page.pageType === "home" || page.pageType === "product-detail") {
      const contact = "/" + locale + "/contact";
      const expected = page.pageType === "home" ? contact : contact + "?product=" + route.split("/").at(-1);
      const output = pages.get(contact)?.blocks.find(b => b.blockType === "RfqInquiryFormBlock");
      const input = blocks.find(b => b.blockType === "RfqInquiryFormBlock")?.props.product;
      const product = products.get(route.split("/").at(-1) ?? "");
      const context = page.pageType === "home" || Boolean(product && input && typeof input === "object" &&
        "sourcePage" in input && input.sourcePage === route && "productName" in input && input.productName === hero?.headline &&
        "sku" in input && input.sku === (product.sku ?? ""));
      check("cro", deep ? "询盘入口、语言与产品上下文" : "询盘入口与目标表单", route,
        hero?.primaryCtaHref === expected && Boolean(output) && (!deep || Boolean(context &&
          output?.props.tenantId === dossier.tenantId && output.props.locale === locale &&
          output.props.submitEndpoint === "/api/inquiries" && String(hero?.primaryCtaLabel ?? "").trim())));
    }
    if (page.pageType === "product-detail") {
      const product = products.get(route.split("/").at(-1) ?? "");
      const parent = "/" + locale + "/categories/" + product?.categorySlug;
      check("site-architecture", deep ? "首页、所属分类与详情双向可达" : "产品返回所属分类", route,
        pages.has(parent) && hero?.secondaryCtaHref === parent &&
        (!deep || Boolean(childLinks.get("/" + locale)?.has(parent) && childLinks.get(parent)?.has(route))));
      const entity = page.jsonLdGraph.find(node => node["@type"] === "Product");
      const crumbs = breadcrumbList.safeParse(page.jsonLdGraph.find(node => node["@type"] === "BreadcrumbList")?.itemListElement).data;
      check("schema", deep ? "产品编号、分类与面包屑一致" : "分类链接与面包屑一致", route,
        (!deep || (entity?.sku ?? "") === (product?.sku ?? "")) && crumbs?.length === 3
        && crumbs.every((crumb, index) => crumb.position === index + 1)
        && crumbs[0].item === pages.get("/" + locale)?.canonicalUrl
        && crumbs[1]?.item === pages.get(parent)?.canonicalUrl && crumbs[1]?.name === hero?.secondaryCtaLabel
        && crumbs[2]?.item === page.canonicalUrl && crumbs[2]?.name === hero?.headline);
      const original = product?.summaries[locale]?.trim();
      check("ai-seo", deep ? "产品实体、页面与同语种原始摘要一致" : "产品实体与可见摘要一致", route,
        Boolean(hero?.subheadline) && (!deep || Boolean(original && original === page.description.trim()))
        && entity?.name === hero?.headline && entity?.description === hero?.subheadline
        && page.description === hero?.subheadline);
    }
    const first = blocks[0];
    const cards = first?.props.products;
    const card: unknown = Array.isArray(cards) ? cards[0] : undefined;
    const image = first?.blockType === "HeroMetricsBlock" ? first.props.heroImage
      : card && typeof card === "object" && "image" in card ? card.image : undefined;
    const images: unknown[] = image ? [image] : [];
    if (deep) for (const block of blocks.flatMap((b) => [b, ...Object.values(b.slots ?? {}).flat()])) {
      const { gallery, categories, products } = block.props;
      if (Array.isArray(gallery)) images.push(...gallery);
      for (const rows of [categories, products]) if (Array.isArray(rows)) {
        for (const row of rows) if (row && typeof row === "object" && (row.coverImage || row.image)) {
          images.push(row.coverImage ?? row.image);
        }
      }
    }
    if (images.length) {
      check("modern-web-guidance", deep ? "主图、目录和画廊尺寸与替代文字" : "首图尺寸与替代文字", route, images.every(asset => {
        const parsed = BlockMediaImageSchema.safeParse(asset);
        return parsed.success && parsed.data.width > 0 && parsed.data.height > 0 && Boolean(parsed.data.alt.trim());
      }));
    }
  }
  return [...checks.values()];
}
