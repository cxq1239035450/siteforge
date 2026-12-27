/**
 * @file 建站前就绪度门禁、行业属性模板与三档产品降级判定
 * @description 供路线 A（确定性七角色建站）与路线 B（Coding Agent 实时源码锻造）共同调用，
 * 在耗时构建前一次性识别全部资料缺口、自动区分可降级项与硬阻断项，并生成可直接转交客户的补料清单。
 */
import { createHash } from "node:crypto";
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import type {
  BuildReadiness,
  BuildReadinessStatus,
  EnterpriseDossier,
  IndustryKind,
  ProductEntity,
  ProductReadinessTier,
  ReadinessGap,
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

function isRasterPhoto(path?: string): boolean {
  return Boolean(path && !/\.svg(?:[?#]|$)/i.test(path));
}

function hasVerifiedNumericSpec(product: ProductEntity): boolean {
  return product.specs.some((s) => Boolean(s.verifiedSource?.trim()) && /\d/.test(s.value));
}

function hasVerifiedAttributes(product: ProductEntity): boolean {
  return Boolean(product.attributes?.some((a) => Boolean(a.verifiedSource?.trim())));
}

/**
 * 将单个产品划分为三档就绪层级，避免“缺规格一刀切删光详情页”或“无任何素材却强出空详情页”：
 * - full-detail：有款号 + 实拍图 + 带出处数值规格 → 完整产品详情页（含核验参数表）
 * - inquiry-detail：有款号或实拍图或核验定性属性（如服装画册款式） → 降级详情页（保留画廊/属性与询盘引导，不判规格阻断）
 * - series-only：既无款号又无实拍图、无规格与属性 → 纯系列概览条目，建议仅在系列/分类页展示
 */
export function classifyProductTier(product: ProductEntity, _industry?: IndustryKind): ProductReadinessTier {
  const hasSku = Boolean(product.sku?.trim());
  const hasPhoto = product.mediaAssets.some((m) => isRasterPhoto(m.path));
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

/** 生成面向客户的中文结构化补料清单 Markdown，包含缺什么、为什么需要和可接受格式。 */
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
    `- 就绪度结论：${status === "ready" ? "可发布建站" : status === "ready-with-downgrade" ? "降级后可建站（建议补齐以下资料提升转化）" : "暂不可正式建站（请先补齐阻断项）"}`,
    "- 填写说明：请只提供经过核实的真实企业材料与原件页码；未提供项系统绝不编造。",
    "",
  ];

  const appendSection = (title: string, list: ReadinessGap[]) => {
    if (!list.length) return;
    lines.push(`## ${title}`, "");
    lines.push("| 序号 | 缺失项 | 为什么需要 | 可接受的文件/提供格式 |");
    lines.push("| --- | --- | --- | --- |");
    list.forEach((gap, i) => {
      const esc = (s: string) => s.replace(/\|/g, "/").replace(/\r?\n/g, " ");
      lines.push(`| ${i + 1} | ${esc(gap.item)} | ${esc(gap.why)} | ${esc(gap.accepted_formats)} |`);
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
 * 在调用耗时编排流水线前一次性列出全部缺项，并给出 ready / ready-with-downgrade / not-ready 三态结论。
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
    gaps.push(gap);
  };

  // 1. 不可妥协的硬阻断项（决定 not-ready）
  if (!dossier.products.length) {
    pushGap({
      code: "catalog-empty",
      severity: "blocker",
      owner: "fact-dossier-agent",
      field: "products",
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
        severity: "blocker",
        owner: "fact-dossier-agent",
        field: `trustSignals.factoryMetrics.${metric.key}`,
        item: `工厂指标「${metric.label.zh || metric.key}」存在冲突：${issue}`,
        why: "数值与单位自相矛盾会直接削弱 B2B 采购方信任并触发事实验收阻断。",
        accepted_formats: "核对原件后提供准确的数值、单位及出处页码（如 公司简介.pdf#p2）",
      });
    }
  }

  // 2. 逐款检查：区分硬冲突 vs 可降级缺口 + 三档分层统计
  const tiers = { full_detail: 0, inquiry_detail: 0, series_only: 0 };
  const seenIds = new Set<string>();
  const seenPhotoHash = new Map<string, string>();
  let missingSpecCount = 0;
  let missingPhotoCount = 0;

  for (const product of dossier.products) {
    const id = product.sku || product.slug;
    const tier = classifyProductTier(product, industry);
    if (tier === "full-detail") tiers.full_detail += 1;
    else if (tier === "inquiry-detail") tiers.inquiry_detail += 1;
    else tiers.series_only += 1;

    if (seenIds.has(id.toLowerCase())) {
      pushGap({
        code: "duplicate-product",
        severity: "blocker",
        owner: "fact-dossier-agent",
        field: `products.${product.slug}`,
        product: id,
        item: `产品款号/标识重复：${id}`,
        why: "重复款号会导致产品路由、对比表与询盘上下文指向歧义。",
        accepted_formats: "确认每款产品的唯一型号 SKU 或合并重复条目",
      });
    }
    seenIds.add(id.toLowerCase());

    if (!dossier.categories.some((c) => c.slug === product.categorySlug)) {
      pushGap({
        code: "unknown-category",
        severity: "blocker",
        owner: "fact-dossier-agent",
        field: `products.${product.slug}.categorySlug`,
        product: id,
        item: `${id} 所属分类「${product.categorySlug}」未在分类表中定义`,
        why: "未定义分类会造成分类导航断链与目录索引缺失。",
        accepted_formats: "在分类清单中补充该分类的中英文名称，或修正产品的分类归属",
      });
    }

    if (product.specs.some((s) => !s.verifiedSource?.trim())) {
      pushGap({
        code: "spec-source",
        severity: "blocker",
        owner: "fact-dossier-agent",
        field: `products.${product.slug}.specs`,
        product: id,
        item: `${id} 存在未标注原件出处的参数`,
        why: "SiteForge 要求每条公开技术参数均可回溯到原厂手册或检测文件，防止幻觉参数上线。",
        accepted_formats: "补充每条参数的出处锚点（格式：文件名#页码，例如 datasheet.pdf#p3）",
      });
    }

    if (product.reviewNote) {
      pushGap({
        code: "manual-review",
        severity: "blocker",
        owner: "fact-dossier-agent",
        field: `products.${product.slug}.reviewNote`,
        product: id,
        item: `${id} 存在待人工核验标记：${product.reviewNote}`,
        why: "资料解析阶段发现品类/属性存在不确定性，需人工对照原件确认后才能放行。",
        accepted_formats: "在后台「企业画像 → 补充事实」核对原件后保存确认",
      });
    }

    // 实拍图文件完整性与跨款重复检测
    const photos = product.mediaAssets.filter((m) => isRasterPhoto(m.path));
    for (const photo of photos) {
      if (!photo.verifiedSource?.trim()) {
        pushGap({
          code: "photo-source",
          severity: "downgrade",
          owner: "media-curator-agent",
          field: `products.${product.slug}.mediaAssets`,
          product: id,
          item: `${id} 产品实拍图缺少原件来源标注`,
          why: "标注图片来源可防止跨款错配，保障正式验收通过。",
          accepted_formats: "标注图片来源文件与页码（如 catalog.pdf#p5@SKU）或标注为实拍原图文件名",
        });
      }
      if (paths?.rawMediaDir && /^\/media\/[^/\\]+$/.test(photo.path)) {
        const file = join(paths.rawMediaDir, basename(photo.path));
        if (!existsSync(file) || !lstatSync(file).isFile()) {
          pushGap({
            code: "photo-file",
            severity: "blocker",
            owner: "media-curator-agent",
            field: `products.${product.slug}.mediaAssets`,
            product: id,
            item: `${id} 引用的图片文件不存在或已损坏（${photo.path}）`,
            why: "缺失的图片会在前台产生裂图并直接阻断浏览器实测验收。",
            accepted_formats: "上传清晰的高清实拍图（JPG / PNG / WebP，建议 ≥ 800×600px）",
          });
          continue;
        }
        const sha = createHash("sha256").update(readFileSync(file)).digest("hex");
        const other = seenPhotoHash.get(sha);
        if (other && other !== id) {
          pushGap({
            code: "photo-duplicate",
            severity: "blocker",
            owner: "media-curator-agent",
            field: `products.${product.slug}.mediaAssets`,
            product: id,
            item: `${id} 与 ${other} 共用完全相同的产品图`,
            why: "多款不同产品复用同一张图会误导采购方选型并触发媒体验收阻断。",
            accepted_formats: "为每款产品提供各自对应的实拍图（JPG / PNG / WebP）",
          });
        } else {
          seenPhotoHash.set(sha, id);
        }
      }
    }

    // 降级项：有款号但缺带出处数值规格 / 缺实拍图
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
        item: `${id} 缺少带出处的数值规格（建议补齐：${hint}）`,
        why: "B2B 工程师依赖量化参数做初步选型；缺失时该产品页将自动降级为「询盘前准备/选型引导」形态，不渲染空规格表。",
        accepted_formats: missingAttrs[0]?.acceptedFormats ?? "产品规格表 Excel / CSV / PDF（含数值、单位与出处页码）",
      });
    }

    if (product.sku && photos.length === 0) {
      missingPhotoCount += 1;
      pushGap({
        code: "photo-missing",
        severity: "downgrade",
        owner: "media-curator-agent",
        field: `products.${product.slug}.mediaAssets`,
        product: id,
        item: `${id} 缺少单款实拍产品图`,
        why: "产品实拍图是目录页与详情页转化核心；缺失时卡片将自动降级为无图工业规格卡片样式。",
        accepted_formats: "单款高清实拍图（JPG / PNG / WebP，白底或车间实拍，建议宽 ≥ 800px，按款号命名）",
      });
    }
  }

  // 3. 模块前提降级检查（证书、工厂指标、原件复核记录）
  if (!dossier.trustSignals.certifications.length) {
    downgrades.push("未提供质量/行业认证：自动跳过认证徽章模块，不编造或展示空证书区");
    pushGap({
      code: "certifications-missing",
      severity: "advisory",
      owner: "fact-dossier-agent",
      field: "trustSignals.certifications",
      item: "未提供企业资质与产品认证（如 ISO 9001 / CE / API / OEKO-TEX）",
      why: "资质认证是外贸采购商评估工厂合规性的核心信任背书；未提供时系统将自动跳过认证模块。",
      accepted_formats: "有效期内认证证书扫描件 PDF/JPG 或带编号的认证清单",
    });
  }

  if (!dossier.trustSignals.factoryMetrics.length) {
    downgrades.push("未提供工厂量化指标：首屏 KPI 条仅展示已核验的年份与目录规模");
    pushGap({
      code: "factory-metrics-missing",
      severity: "advisory",
      owner: "fact-dossier-agent",
      field: "trustSignals.factoryMetrics",
      item: "未提供工厂量化实力数据（如厂房面积、年产能、产线数、检测设备）",
      why: "首屏与工厂实力区的量化数字条能快速建立制造规模信任感。",
      accepted_formats: "公司简介 PDF/PPT 中的真实数字及页码（如 厂房面积 15,000 m² · 简介.pdf#p3）",
    });
  }

  if (missingSpecCount > 0) {
    downgrades.push(`${missingSpecCount} 款产品缺少带出处数值规格：详情页自动降级为询盘选型引导，不输出空规格表`);
  }
  if (missingPhotoCount > 0) {
    downgrades.push(`${missingPhotoCount} 款产品缺少实拍图：自动降级为精密规格卡片，绝不用占位假图或图库素材冒充`);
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
        item: options.catalogOutdated ? "原件、图片或档案已变化，请重新逐款核对并签署" :
          "尚未完成原件与商品逐款核对记录（catalog-review.json）",
        why: "正式上线审批前需核对原件文件哈希与图文对应关系，防止错图、错类上线。",
        accepted_formats: "对照原始画册/表格在后台完成逐款核验并生成 catalog-review.json",
      });
    }
  }

  const blockerCount = gaps.filter((g) => g.severity === "blocker").length;
  const downgradeCount = gaps.filter((g) => g.severity === "downgrade").length;
  const status: BuildReadinessStatus =
    blockerCount > 0 ? "not-ready" : downgradeCount > 0 || downgrades.length > 0 ? "ready-with-downgrade" : "ready";

  const summary =
    status === "ready"
      ? `资料就绪：${tiers.full_detail} 款完整产品、联络与基础背书齐全，可直接一次性建站并进入验收。`
      : status === "ready-with-downgrade"
        ? `降级可建站：0 项阻断，${downgradeCount} 项资料缺口将自动降级处理（完整详情 ${tiers.full_detail}、询盘详情 ${tiers.inquiry_detail}、纯系列 ${tiers.series_only}）。`
        : `暂不可正式建站：发现 ${blockerCount} 项硬阻断（及 ${downgradeCount} 项降级缺口），请先按补料清单修复，当前仅允许预览。`;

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
    supplement_markdown: renderReadinessSupplementMarkdown(dossier, status, gaps, downgrades, checkedAt),
  };
}
