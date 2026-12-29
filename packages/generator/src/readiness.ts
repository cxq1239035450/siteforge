/**
 * @file 建站前就绪度门禁、行业属性模板与三档产品降级判定
 * @description 供路线 A（确定性六角色建站）与路线 B（Coding Agent 实时源码锻造）共同调用，
 * 在耗时构建前一次性识别全部资料缺口、自动区分可降级项与硬阻断项，并生成可直接转交客户的补料清单。
 */
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import {
  SupplementItemSchema,
  getMediaOriginKey,
  isVerifiedRealPhoto,
  normalizeFindingOwner,
  resolveMediaProvenance,
  type BuildReadiness,
  type BuildReadinessStatus,
  type EnterpriseDossier,
  type IndustryKind,
  type ProductEntity,
  type ProductReadinessTier,
  type ReadinessGap,
  type SupplementItem,
} from "@siteforge/contracts";
import {
  detectDossierIndustry,
  detectDossierSubVertical,
  normalizeSubVertical,
  type IndustrySubVertical,
} from "./compile/shared";
import { metricIssue } from "./factory-metrics";
import type { TenantWorkspacePaths } from "./workspace-layout";

/** 按行业定义推荐/必备核心规格属性模板，统一用于就绪度评估、补料清单与规格表提示。 */
export interface IndustryAttributeTemplate {
  key: string;
  labelZh: string;
  labelEn: string;
  patterns: RegExp[];
  acceptedFormats: string;
}

export const INDUSTRY_ATTRIBUTE_TEMPLATES: Record<IndustryKind, readonly IndustryAttributeTemplate[]> = {
  industrial: [
    {
      key: "capacity_or_size",
      labelZh: "外形尺寸 / 加工幅面 / 规格",
      labelEn: "Dimensions / Working Envelope",
      patterns: [/size|dimension|envelope|area|stroke|travel|bed|diameter|dn|尺寸|幅面|行程|规格|通径/i],
      acceptedFormats: "PDF 规格书 / Excel 型号表（含 mm、m 等单位及出处页码）",
    },
    {
      key: "performance_or_power",
      labelZh: "额定功率 / 产能节拍 / 精度",
      labelEn: "Rated Power / Throughput / Precision",
      patterns: [/power|kw|repeat|precision|accuracy|speed|cycle|payload|load|pressure|pn|temp|功率|精度|节拍|负载|转速|压力|温度/i],
      acceptedFormats: "技术手册 / 出厂检测报告（含 kW、mm、kg、pcs/hr 等单位及页码）",
    },
    {
      key: "material_or_standard",
      labelZh: "主体材质 / 适用标准",
      labelEn: "Construction Material / Standard",
      patterns: [/material|frame|structure|standard|iso|ce|din|gb|steel|stainless|aluminum|材质|结构|标准/i],
      acceptedFormats: "材质说明 / 认证清单（如 ISO 9001、CE、碳钢/不锈钢/铝合金牌号）",
    },
  ],
  components: [
    {
      key: "dimensions",
      labelZh: "外形尺寸（长×宽×深）",
      labelEn: "Dimensions",
      patterns: [/size|dimension|width|depth|length|header|尺寸|边框|厚度|规格/i],
      acceptedFormats: "产品规格表 Excel/Word/PDF（含 mm 单位及原件行号/页码）",
    },
    {
      key: "material",
      labelZh: "主体材质 / 结构形式",
      labelEn: "Material / Construction",
      patterns: [/material|abs|pvc|ps|steel|aluminum|structure|材质|结构/i],
      acceptedFormats: "产品分类表或材质说明文档（注明页码/行号）",
    },
  ],
  apparel: [
    {
      key: "fabric",
      labelZh: "面料成分 / 克重",
      labelEn: "Fabric Composition / GSM",
      patterns: [/fabric|composition|gsm|weight|cotton|polyester|面料|成分|克重/i],
      acceptedFormats: "面料吊牌 / 报价单 / 画册文字表（含成分百分比或 GSM）",
    },
    {
      key: "sizing",
      labelZh: "尺码范围 / 款式工艺",
      labelEn: "Size Range / Craftsmanship",
      patterns: [/size|fit|craft|collar|sleeve|color|garment|尺码|工艺|颜色|款式/i],
      acceptedFormats: "尺码对照表 PDF/Excel 或原厂款式说明",
    },
  ],
  general: [
    {
      key: "core_spec",
      labelZh: "核心量化规格参数",
      labelEn: "Core Quantitative Specification",
      patterns: [/size|dimension|power|weight|capacity|material|spec|尺寸|参数|规格|材质|重量/i],
      acceptedFormats: "产品参数表 CSV / Excel / PDF（每项带数值、单位与出处）",
    },
  ],
};

/** 仅在命中阀门/泵管件等流体控制关键词时启用的专属属性模板，避免污染数控、激光与通用装备站。 */
export const FLUID_CONTROL_ATTRIBUTE_TEMPLATES: readonly IndustryAttributeTemplate[] = [
  {
    key: "nominal_size",
    labelZh: "公称通径 / 口径（DN / Inch）",
    labelEn: "Nominal Size (DN / Inch)",
    patterns: [/size|dn|diameter|inch|bore|口径|通径|尺寸/i],
    acceptedFormats: "PDF 阀门选型手册 / Excel 规格表（含 DN/Inch 及出处页码）",
  },
  {
    key: "pressure_or_temp",
    labelZh: "压力等级（PN / Class）与适用温度",
    labelEn: "Pressure Rating (PN / Class) & Temperature",
    patterns: [/pressure|pn|class|bar|mpa|temp|压力|温度/i],
    acceptedFormats: "出厂试压报告 / 技术手册（含 PN/Class/bar/℃ 及页码）",
  },
  {
    key: "body_material_or_standard",
    labelZh: "阀体材质 / 执行标准",
    labelEn: "Body Material / Design Standard",
    patterns: [/material|body|trim|standard|api|asme|iso|din|gb|wcb|cf8m|steel|材质|阀体|标准/i],
    acceptedFormats: "材质证明 / 标准清单（如 WCB、CF8M、API 6D、ASME B16.34）",
  },
];

function hasVerifiedNumericSpec(product: ProductEntity): boolean {
  return product.specs.some((s) => Boolean(s.verifiedSource?.trim()) && /\d/.test(s.value));
}

function hasVerifiedAttributes(product: ProductEntity): boolean {
  return Boolean(product.attributes?.some((a) => Boolean(a.verifiedSource?.trim())));
}

/** 按缺口编码归类结构化补料清单类别，便于后台分组展示与导出。 */
function resolveSupplementCategory(code: string): string {
  if (code.startsWith("photo-") || code.startsWith("media-") || code.includes("photo")) return "media";
  if (code.startsWith("spec-")) return "specs";
  if (code.startsWith("contact-")) return "contact";
  if (code === "export_resources_downloadable") return "resources";
  if (
    code.startsWith("certifications-") ||
    code.startsWith("factory-metrics-") ||
    code.startsWith("export_")
  ) {
    return "trust";
  }
  if (code.startsWith("case-studies-")) return "cases";
  if (code.startsWith("catalog-review")) return "review";
  if (code === "catalog-empty" || code === "duplicate-product" || code === "unknown-category" || code === "manual-review") {
    return "catalog";
  }
  return "facts";
}

/**
 * 将单个产品划分为三档就绪层级，避免“缺规格一刀切删光详情页”或“无任何素材却强出空详情页”：
 * - full-detail：有款号 + 已核验实拍图 + 带出处数值规格 → 完整产品详情页（含核验参数表）
 * - inquiry-detail：有款号或已核验实拍图或核验定性属性（如服装画册款式） → 降级详情页（保留画廊/属性与询盘引导，不判规格阻断）
 * - series-only：既无款号又无已核验实拍图、无规格与属性 → 纯系列概览条目，仅在系列/分类页展示
 */
export function classifyProductTier(product: ProductEntity, _industry?: IndustryKind): ProductReadinessTier {
  const hasSku = Boolean(product.sku?.trim());
  const hasPhoto = product.mediaAssets.some((m) => isVerifiedRealPhoto(m));
  const hasNumSpec = hasVerifiedNumericSpec(product);
  const hasAttrs = hasVerifiedAttributes(product);

  if (hasSku && hasPhoto && hasNumSpec) return "full-detail";
  if (hasSku || hasPhoto || hasNumSpec || hasAttrs) return "inquiry-detail";
  return "series-only";
}

/** 检查产品是否缺少所属行业（及细分垂直领域）的推荐关键属性。 */
export function missingIndustryAttributes(
  product: ProductEntity,
  industry: IndustryKind,
  subVertical: IndustrySubVertical | "fluid-control" = "default"
): IndustryAttributeTemplate[] {
  const normalizedSub = normalizeSubVertical(subVertical) ?? "default";
  const templates =
    industry === "industrial" && normalizedSub === "valve-fluid"
      ? FLUID_CONTROL_ATTRIBUTE_TEMPLATES
      : INDUSTRY_ATTRIBUTE_TEMPLATES[industry] ?? INDUSTRY_ATTRIBUTE_TEMPLATES.general;
  const corpus = [
    ...product.specs.map((s) => `${s.key} ${s.label.zh ?? ""} ${s.label.en ?? ""}`),
    ...(product.attributes ?? []).map((a) => `${a.key} ${a.label.zh ?? ""} ${a.label.en ?? ""}`),
  ].join(" ");
  return templates.filter((tpl) => !tpl.patterns.some((re) => re.test(corpus)));
}

/** 将建站就绪度缺口转换为强校验的结构化补料清单（含目标页面、位置、缺什么、为什么需要与可接受格式）。 */
export function buildSupplementItems(
  readiness: Pick<BuildReadiness, "slug" | "gaps">
): SupplementItem[] {
  const seenIds = new Map<string, number>();
  return readiness.gaps.map((gap) => {
    const baseId = [gap.code, gap.field, gap.product].filter(Boolean).join(":").slice(0, 148);
    const count = seenIds.get(baseId) ?? 0;
    seenIds.set(baseId, count + 1);
    const id = count === 0 ? baseId : `${baseId}#${count + 1}`.slice(0, 160);

    return SupplementItemSchema.parse({
      id,
      category: resolveSupplementCategory(gap.code),
      title: gap.item.slice(0, 240),
      what_missing: gap.item.slice(0, 320),
      why_needed: gap.why.slice(0, 400),
      accepted_formats: gap.accepted_formats.slice(0, 320),
      ...(gap.page ? { page: gap.page } : {}),
      ...(gap.slot ? { slot: gap.slot } : {}),
      blocking: gap.severity === "blocker",
    });
  });
}

/** 生成面向客户的中文结构化补料清单 Markdown，包含目标页面与位置、缺什么、为什么需要和可接受格式。 */
export function renderReadinessSupplementMarkdown(
  dossier: EnterpriseDossier,
  status: BuildReadinessStatus,
  gaps: ReadinessGap[],
  downgrades: string[],
  checkedAt: string
): string | undefined {
  if (!gaps.length) return undefined;
  const siteName = dossier.brandName.zh ?? dossier.brandName[dossier.defaultLocale] ?? dossier.legalName;
  const blockers = gaps.filter((g) => g.severity === "blocker");
  const downgradeGaps = gaps.filter((g) => g.severity === "downgrade");
  const advisories = gaps.filter((g) => g.severity === "advisory");

  const lines: string[] = [
    `# 建站前客户补料清单：${siteName}（${dossier.tenantId}）`,
    "",
    `- 检查时间：${checkedAt}`,
    `- 就绪度结论：${status === "ready" ? "可发布建站" : status === "ready-with-downgrade" ? "降级后可建站（建议补齐以下资料提升转化）" : "暂不可正式建站（请先补齐阻断项，当前仅允许预览）"}`,
    "- 填写说明：请只提供经过核实的真实企业材料与原件页码；未提供项系统绝不编造。",
    "",
  ];

  const appendSection = (title: string, list: ReadinessGap[]) => {
    if (!list.length) return;
    lines.push(`## ${title}`, "");
    lines.push("| 序号 | 目标页面 / 位置 | 缺失项 | 为什么需要 | 可接受的文件/提供格式 |");
    lines.push("| --- | --- | --- | --- | --- |");
    list.forEach((gap, i) => {
      const esc = (s: string) => s.replace(/\|/g, "/").replace(/\r?\n/g, " ");
      const location = [gap.page, gap.slot].filter(Boolean).join(" · ") || "全站";
      lines.push(`| ${i + 1} | ${esc(location)} | ${esc(gap.item)} | ${esc(gap.why)} | ${esc(gap.accepted_formats)} |`);
    });
    lines.push("");
  };

  appendSection("一、必须补齐项（阻断正式建站）", blockers);
  appendSection("二、建议补齐项（不补将按降级模式建站）", downgradeGaps);
  appendSection("三、转化增强建议（可选）", advisories);

  if (downgrades.length) {
    lines.push("## 当前启用的自动降级策略", "");
    for (const d of downgrades) lines.push(`- ${d}`);
    lines.push("");
  }

  return `${lines.join("\n").trimEnd()}\n`;
}

export interface EvaluateReadinessOptions {
  workspacePaths?: TenantWorkspacePaths;
  /** 是否要求具备已签署的原件逐款核对文件 catalog-review.json（正式上线放行检查用）。 */
  checkCatalogReview?: boolean;
  catalogOutdated?: boolean;
}

/**
 * 建站前就绪度综合评估：
 * 在调用耗时编排流水线前一次性列出全部缺项并标明目标页面与位置，执行显式降级规则：
 * - 产品缺带出处规格 → 降级为系列/询盘展示（无规格表），不阻断构建；
 * - 缺资质认证 → 跳过认证模块（降级，不判失败）；
 * - 缺项目案例 → 跳过案例页（降级，不判失败）；
 * - 仅零产品或零联系方式时判为 `not-ready`（锁定仅预览）。
 */
export function evaluateBuildReadiness(
  dossier: EnterpriseDossier,
  options: EvaluateReadinessOptions = {}
): BuildReadiness {
  const industry = dossier.industry ?? detectDossierIndustry(dossier);
  const subVertical = detectDossierSubVertical(dossier, industry);
  const checkedAt = new Date().toISOString();
  const gaps: ReadinessGap[] = [];
  const downgrades: string[] = [];
  const paths = options.workspacePaths;

  const pushGap = (gap: ReadinessGap) => {
    gaps.push({
      ...gap,
      owner: normalizeFindingOwner(gap.owner),
    });
  };

  // 1. 硬阻断项：仅零产品或零联系方式才判 not-ready
  if (!dossier.products.length) {
    pushGap({
      code: "catalog-empty",
      severity: "blocker",
      owner: "fact-dossier-agent",
      field: "products",
      page: "/products",
      slot: "product-catalog",
      item: "缺少可用产品目录",
      why: "独立站至少需要 1 款已核实产品或核心系列才能生成目录、产品页与询盘承接。",
      accepted_formats: "产品参数表 Excel / CSV / Markdown 或带型号的 PDF 产品画册",
    });
  }

  if (!dossier.contact.email?.trim() && !dossier.contact.phone?.trim()) {
    pushGap({
      code: "contact-missing",
      severity: "blocker",
      owner: "fact-dossier-agent",
      field: "contact.email",
      page: "/contact",
      slot: "contact-channels",
      item: "缺少已确认的企业联系邮箱与电话",
      why: "B2B 外贸买家需要可验证的官方联络渠道，且系统严禁虚构邮箱或电话。",
      accepted_formats: "官方业务邮箱（如 sales@domain.com）或办公/WhatsApp 电话及出处说明",
    });
  }

  for (const metric of dossier.trustSignals.factoryMetrics) {
    const issue = metricIssue(metric);
    if (issue) {
      pushGap({
        code: "metric-conflict",
        severity: "downgrade",
        owner: "fact-dossier-agent",
        field: `trustSignals.factoryMetrics.${metric.key}`,
        page: "/",
        slot: "hero-metrics",
        item: `工厂指标「${metric.label.zh || metric.key}」存在冲突：${issue}`,
        why: "数值与单位自相矛盾会直接削弱 B2B 采购方信任并触发事实验收门禁，建议建站前修正。",
        accepted_formats: "核对原件后提供准确的数值、单位及出处页码（如 公司简介.pdf#p2）",
      });
    }
  }

  // 2. 逐款检查：基于媒体来源模型判定实拍图、按原件键去重，并对缺规格/缺图执行显式降级
  const tiers = { full_detail: 0, inquiry_detail: 0, series_only: 0 };
  const seenIds = new Set<string>();
  const seenOriginToProduct = new Map<string, string>();
  const seenPhotoHashToProduct = new Map<string, string>();
  let missingSpecCount = 0;
  let missingPhotoCount = 0;

  for (const product of dossier.products) {
    const id = product.sku || product.slug;
    const productPage = `/products/${product.slug}`;
    const tier = classifyProductTier(product, industry);
    if (tier === "full-detail") tiers.full_detail += 1;
    else if (tier === "inquiry-detail") tiers.inquiry_detail += 1;
    else tiers.series_only += 1;

    if (seenIds.has(id.toLowerCase())) {
      pushGap({
        code: "duplicate-product",
        severity: "downgrade",
        owner: "fact-dossier-agent",
        field: `products.${product.slug}`,
        product: id,
        page: productPage,
        slot: "product-identity",
        item: `产品款号/标识重复：${id}`,
        why: "重复款号会导致产品路由、对比表与询盘上下文指向歧义。",
        accepted_formats: "确认每款产品的唯一型号 SKU 或合并重复条目",
      });
    }
    seenIds.add(id.toLowerCase());

    if (!dossier.categories.some((c) => c.slug === product.categorySlug)) {
      pushGap({
        code: "unknown-category",
        severity: "downgrade",
        owner: "fact-dossier-agent",
        field: `products.${product.slug}.categorySlug`,
        product: id,
        page: `/categories/${product.categorySlug}`,
        slot: "category-directory",
        item: `${id} 所属分类「${product.categorySlug}」未在分类表中定义`,
        why: "未定义分类会造成分类导航断链与目录索引缺失。",
        accepted_formats: "在分类清单中补充该分类的中英文名称，或修正产品的分类归属",
      });
    }

    if (product.specs.some((s) => !s.verifiedSource?.trim())) {
      pushGap({
        code: "spec-source",
        severity: "downgrade",
        owner: "fact-dossier-agent",
        field: `products.${product.slug}.specs`,
        product: id,
        page: productPage,
        slot: "product-spec-table",
        item: `${id} 存在未标注原件出处的参数`,
        why: "SiteForge 要求每条公开技术参数均可回溯到原厂手册或检测文件，未标注出处的参数将降级不展示。",
        accepted_formats: "补充每条参数的出处锚点（格式：文件名#页码，例如 datasheet.pdf#p3）",
      });
    }

    if (product.reviewNote) {
      pushGap({
        code: "manual-review",
        severity: "downgrade",
        owner: "fact-dossier-agent",
        field: `products.${product.slug}.reviewNote`,
        product: id,
        page: productPage,
        slot: "product-detail-summary",
        item: `${id} 存在待人工核验标记：${product.reviewNote}`,
        why: "资料解析阶段发现品类/属性存在不确定性，需人工对照原件确认后方可正式发布。",
        accepted_formats: "在后台「企业画像 → 补充事实」核对原件后保存确认",
      });
    }

    // 基于来源模型筛选已核验实拍图，同一原件的多尺寸派生图按原件键去重为 1 张
    const uniqueVerifiedOrigins = new Map<string, (typeof product.mediaAssets)[number]>();
    let unknownSourceReported = false;
    for (const asset of product.mediaAssets) {
      const provenance = resolveMediaProvenance(asset);
      if (provenance === "unknown" && !unknownSourceReported) {
        unknownSourceReported = true;
        pushGap({
          code: "photo-source",
          severity: "downgrade",
          owner: "media-art-director-agent",
          field: `products.${product.slug}.mediaAssets`,
          product: id,
          page: productPage,
          slot: "product-gallery",
          item: `${id} 产品图片缺少原件来源标注（provenance: unknown）`,
          why: "无出处的图片不计入已核验实拍证据，标注来源可防止跨款错配并提升验收通过率。",
          accepted_formats: "标注图片来源文件与页码（如 catalog.pdf#p5@SKU）或标注为实拍原图文件名",
        });
      }
      if (isVerifiedRealPhoto(asset)) {
        const originKey = getMediaOriginKey(asset);
        if (!uniqueVerifiedOrigins.has(originKey)) {
          uniqueVerifiedOrigins.set(originKey, asset);
        }
      }
    }

    for (const [originKey, photo] of uniqueVerifiedOrigins.entries()) {
      const originOwner = seenOriginToProduct.get(originKey);
      if (originOwner && originOwner !== id) {
        pushGap({
          code: "photo-duplicate",
          severity: "downgrade",
          owner: "media-art-director-agent",
          field: `products.${product.slug}.mediaAssets`,
          product: id,
          page: productPage,
          slot: "product-gallery",
          item: `${id} 与 ${originOwner} 共用同一原始产品图`,
          why: "多款不同产品复用同一张原图会误导采购方选型并触发媒体验收阻断。",
          accepted_formats: "为每款产品提供各自对应的实拍图（JPG / PNG / WebP）",
        });
      } else {
        seenOriginToProduct.set(originKey, id);
      }

      if (paths?.rawMediaDir && /^\/media\/[^/\\]+$/.test(photo.path)) {
        const file = join(paths.rawMediaDir, basename(photo.path));
        if (!existsSync(file) || !lstatSync(file).isFile()) {
          pushGap({
            code: "photo-file",
            severity: "downgrade",
            owner: "media-art-director-agent",
            field: `products.${product.slug}.mediaAssets`,
            product: id,
            page: productPage,
            slot: "product-gallery",
            item: `${id} 引用的图片文件不存在或已损坏（${photo.path}）`,
            why: "缺失的图片会在前台产生裂图并在构建验收阶段阻断发布。",
            accepted_formats: "上传清晰的高清实拍图（JPG / PNG / WebP，建议 ≥ 800×600px）",
          });
          continue;
        }
        const sha = createHash("sha256").update(readFileSync(file)).digest("hex");
        const other = seenPhotoHashToProduct.get(sha);
        if (other && other !== id && originOwner !== other) {
          pushGap({
            code: "photo-duplicate",
            severity: "downgrade",
            owner: "media-art-director-agent",
            field: `products.${product.slug}.mediaAssets`,
            product: id,
            page: productPage,
            slot: "product-gallery",
            item: `${id} 与 ${other} 共用完全相同的产品图`,
            why: "多款不同产品复用同一张图会误导采购方选型并触发媒体验收阻断。",
            accepted_formats: "为每款产品提供各自对应的实拍图（JPG / PNG / WebP）",
          });
        } else {
          seenPhotoHashToProduct.set(sha, id);
        }
      }
    }

    // 降级项：产品缺带出处数值规格 -> 自动降级为系列/询盘展示（无规格表），不阻断构建
    if (product.sku && !hasVerifiedNumericSpec(product)) {
      missingSpecCount += 1;
      const missingAttrs = missingIndustryAttributes(product, industry, subVertical);
      const hint = missingAttrs.map((a) => a.labelZh).slice(0, 2).join("、") || "核心尺寸/性能参数";
      pushGap({
        code: "spec-missing",
        severity: "downgrade",
        owner: "fact-dossier-agent",
        field: `products.${product.slug}.specs`,
        product: id,
        page: productPage,
        slot: "product-spec-table",
        item: `${id} 缺少带出处的数值规格（建议补齐：${hint}）`,
        why: "B2B 工程师依赖量化参数做初步选型；缺失时该产品自动降级为系列/询盘引导展示，不渲染空规格表。",
        accepted_formats: missingAttrs[0]?.acceptedFormats ?? "产品规格表 Excel / CSV / PDF（含数值、单位与出处页码）",
      });
    }

    if (product.sku && uniqueVerifiedOrigins.size === 0) {
      missingPhotoCount += 1;
      pushGap({
        code: "photo-missing",
        severity: "downgrade",
        owner: "media-art-director-agent",
        field: `products.${product.slug}.mediaAssets`,
        product: id,
        page: productPage,
        slot: "product-gallery",
        item: `${id} 缺少单款已核验实拍产品图`,
        why: "产品实拍图是目录页与详情页转化核心；生成图或无出处图不计入实拍，缺失时自动降级为无图工业规格卡片。",
        accepted_formats: "单款高清实拍图（JPG / PNG / WebP，白底或车间实拍，建议宽 ≥ 800px，按款号命名）",
      });
    }
  }

  // 3. 模块前提降级检查（资质认证、项目案例、工厂量化指标、原件复核记录）
  if (!dossier.trustSignals.certifications.length) {
    downgrades.push("未提供质量/行业认证：自动跳过认证徽章模块，不编造或展示空证书区");
    pushGap({
      code: "certifications-missing",
      severity: "downgrade",
      owner: "fact-dossier-agent",
      field: "trustSignals.certifications",
      page: "/about",
      slot: "certifications-badges",
      item: "未提供企业资质与产品认证（如 ISO 9001 / CE / API / OEKO-TEX）",
      why: "资质认证是外贸采购商评估工厂合规性的核心信任背书；未提供时系统将自动跳过认证模块。",
      accepted_formats: "有效期内认证证书扫描件 PDF/JPG 或带编号的认证清单",
    });
  }

  if (!dossier.caseStudies?.length) {
    downgrades.push("未提供项目案例：自动跳过案例页，不编造或展示空案例区");
    pushGap({
      code: "case-studies-missing",
      severity: "advisory",
      owner: "fact-dossier-agent",
      field: "caseStudies",
      page: "/cases",
      slot: "case-studies-page",
      item: "未提供已核验客户项目案例或工况应用实证",
      why: "真实项目案例可强化大客户交付信任；未提供时系统自动跳过案例页，不计为失败。",
      accepted_formats: "项目案例说明文档 / 现场实拍图及交付成效数据（附出处页码）",
    });
  }

  if (!dossier.trustSignals.factoryMetrics.length) {
    downgrades.push("未提供工厂量化指标：首屏 KPI 条仅展示已核验的年份与目录规模");
    pushGap({
      code: "factory-metrics-missing",
      severity: "advisory",
      owner: "fact-dossier-agent",
      field: "trustSignals.factoryMetrics",
      page: "/",
      slot: "hero-metrics",
      item: "未提供工厂量化实力数据（如厂房面积、年产能、产线数、检测设备）",
      why: "首屏与工厂实力区的量化数字条能快速建立制造规模信任感。",
      accepted_formats: "公司简介 PDF/PPT 中的真实数字及页码（如 厂房面积 15,000 m² · 简介.pdf#p3）",
    });
  }

  // 3b. B2B 外贸信任弹药非阻塞检查项（仅提醒补齐，不阻断正式建站或改变阻断判定）
  if (!dossier.resources?.length) {
    pushGap({
      code: "export_resources_downloadable",
      severity: "advisory",
      owner: "fact-dossier-agent",
      field: "resources",
      page: "/",
      slot: "resource-download-center",
      item: "缺少可 1–2 次点击直链下载的外贸技术资料（型录、规格书、CAD/BIM 或 ISO/CE 证书 PDF）",
      why: "海外 B2B 采购需快速获取 PDF 规格书、电子目录与合规文件用于内部立项审批，补齐可显著缩短决策链路。",
      accepted_formats: "PDF 电子目录 / Datasheet / ISO·CE·FSC 证书扫描件 / STEP·DXF·BIM 文件及原件出处",
    });
  }

  if (!dossier.trustSignals.certifications.length && !dossier.caseStudies?.length) {
    pushGap({
      code: "export_certs_or_cases",
      severity: "advisory",
      owner: "fact-dossier-agent",
      field: "trustSignals.certifications",
      page: "/",
      slot: "trust-bar",
      item: "同时缺少国际资质认证与标杆项目案例，首页前 3 屏缺乏核心风险排除背书",
      why: "海外陌生买家首看风险排除与能力验证，建议至少补齐 1 项国际认证（ISO/CE/UL/FSC）或真实客户交付案例。",
      accepted_formats: "有效认证证书编号/扫描件，或带实景图与量化交付结果的真实客户项目说明",
    });
  }

  if (!dossier.trustSignals.clientRegions.length && !dossier.partnerBrands?.length) {
    pushGap({
      code: "export_regions_or_brands",
      severity: "advisory",
      owner: "fact-dossier-agent",
      field: "trustSignals.clientRegions",
      page: "/",
      slot: "global-delivery-proof",
      item: "缺少真实出口交付区域或合作品牌背书，无法展示全球供应链履约覆盖",
      why: "真实的出口市场版图或合作品牌名录能直观证明跨境交付经验，降低外贸大单合作顾虑。",
      accepted_formats: "原件可核实的出口国家/区域清单（如 欧盟、北美、东南亚）或已授权公开的合作品牌名录",
    });
  }

  if (missingSpecCount > 0) {
    downgrades.push(`${missingSpecCount} 款产品缺少带出处数值规格：自动降级为系列/询盘展示，不输出空规格表`);
  }
  if (missingPhotoCount > 0) {
    downgrades.push(`${missingPhotoCount} 款产品缺少已核验实拍图：自动降级为精密规格卡片，绝不用占位假图或生成图冒充`);
  }
  if (tiers.series_only > 0) {
    downgrades.push(`${tiers.series_only} 项纯系列概览（无款号/图/参数）：归类为系列展示，建议后续补充单款画册后开放独立详情`);
  }

  if (options.checkCatalogReview && paths?.dossierDir && dossier.products.length > 0) {
    const reviewFile = join(paths.dossierDir, "catalog-review.json");
    if (options.catalogOutdated || !existsSync(reviewFile)) {
      pushGap({
        code: "catalog-review-missing",
        severity: "advisory",
        owner: "fact-dossier-agent",
        field: "catalog-review.json",
        page: "/products",
        slot: "catalog-review-signoff",
        item: options.catalogOutdated
          ? "原件、图片或档案已变化，请重新逐款核对并签署"
          : "尚未完成原件与商品逐款核对记录（catalog-review.json）",
        why: "正式上线审批前需核对原件文件哈希与图文对应关系，防止错图、错类上线。",
        accepted_formats: "对照原始画册/表格在后台完成逐款核验并生成 catalog-review.json",
      });
    }
  }

  const blockerCount = gaps.filter((g) => g.severity === "blocker").length;
  const downgradeCount = gaps.filter((g) => g.severity === "downgrade").length;
  const hasSubstantiveDowngrade =
    downgradeCount > 0 ||
    !dossier.trustSignals.factoryMetrics.length ||
    missingSpecCount > 0 ||
    missingPhotoCount > 0 ||
    tiers.series_only > 0;
  const status: BuildReadinessStatus =
    blockerCount > 0 ? "not-ready" : hasSubstantiveDowngrade ? "ready-with-downgrade" : "ready";

  const summary =
    status === "ready"
      ? `资料就绪：${tiers.full_detail} 款完整产品、联络与基础背书齐全，可直接一次性建站并进入验收。`
      : status === "ready-with-downgrade"
        ? `降级可建站：0 项阻断，${downgradeCount} 项资料缺口将自动降级处理（完整详情 ${tiers.full_detail}、询盘详情 ${tiers.inquiry_detail}、纯系列 ${tiers.series_only}）。`
        : `暂不可正式建站：发现 ${blockerCount} 项硬阻断（及 ${downgradeCount} 项降级缺口），请先按补料清单补齐产品或联系方式，当前仅允许预览。`;

  const supplementItems = buildSupplementItems({ slug: dossier.tenantId, gaps });

  return {
    slug: dossier.tenantId,
    industry,
    status,
    can_build_release: status !== "not-ready",
    can_preview: dossier.products.length > 0,
    checked_at: checkedAt,
    summary,
    product_tiers: tiers,
    downgrades,
    gaps,
    supplement_items: supplementItems,
    supplement_markdown: renderReadinessSupplementMarkdown(dossier, status, gaps, downgrades, checkedAt),
  };
}
