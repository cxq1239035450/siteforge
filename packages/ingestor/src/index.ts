import { readFileSync, existsSync, readdirSync } from "node:fs";
import { join, extname } from "node:path";
import {
  EnterpriseDossierSchema,
  TemplateBlueprintSchema,
  type EnterpriseDossier,
  type ReferenceInsights,
  type TemplateBlueprint,
} from "@siteforge/contracts";
import { DEFAULT_HOME_TEMPLATE_BLOCKS, type CoreBlockType } from "@siteforge/blocks";
import { parseSpecTable } from "./spec-table";
import { analyzeReferencePage, SECTION_KEYWORD_MAP } from "./reference-style";

export * from "./materials";
export * from "./materials-template";
export * from "./materials-supplement";
export * from "./skeleton-fusion";
export { analyzeReferencePage, SECTION_PATTERN_BLOCKS, type ReferencePageAnalysis } from "./reference-style";
export { SECTION_KEYWORD_MAP };

export interface RawMaterialInput {
  tenantId: string;
  referenceSiteUrl?: string;
  referenceHtml?: string;
  baseTemplateId?: string;
  documentPaths: string[];
  mediaDirectories: string[];
}

export interface BlueprintAnalysisResult {
  blueprint: TemplateBlueprint;
  /** 后台核对用的设计证据，只含颜色、字体与结构类别。 */
  insights: ReferenceInsights;
  matchedBlocks: CoreBlockType[];
  unmatchedSectionsForForge: Array<{
    route: string;
    heading: string;
    suggestedBlockName: string;
  }>;
}

/**
 * Ingestor Engine:
 * 1. 从参考站 HTML / Firecrawl 结果提取视觉 Token 与语义区块树，自动映射到 @siteforge/blocks（未命中项进入 Open-Lovable 沙箱锻造清单）
 * 2. 解析企业 Markdown / JSON / CSV 规格资料并校验所有量化参数的 verifiedSource 锚点
 */
export class IngestorEngine {
  /**
   * 分析参考页的配色、字体、版式与区块结构并生成蓝图。
   * 参考页文字只用于分类，标题与文案不会写入蓝图；未命中的区块标题仅出现在后台锻造清单中。
   */
  analyzeHtmlToBlueprint(
    html: string,
    options: { sourceUrl?: string; templateId?: string; cssTexts?: string[] } = {}
  ): BlueprintAnalysisResult {
    const analysis = analyzeReferencePage(html, options.cssTexts ?? []);
    const hasReference = html.trim().length > 0;
    const matchedBlocks: CoreBlockType[] = [];
    const unmatchedSectionsForForge: BlueprintAnalysisResult["unmatchedSectionsForForge"] = [];

    for (const section of analysis.sections) {
      if (section.blockType) {
        if (!matchedBlocks.includes(section.blockType)) matchedBlocks.push(section.blockType);
        continue;
      }
      if (unmatchedSectionsForForge.length >= 8) continue;
      let suggestedBlockName = section.suggestedBlockName;
      if (section.pattern === "other") {
        if (section.heading.length < 4) continue;
        const words = section.heading
          .replace(/[^a-zA-Z0-9]+/g, " ")
          .trim()
          .split(/\s+/)
          .filter(Boolean)
          .slice(0, 3)
          .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
        if (words.length) suggestedBlockName = words.join("") + "Block";
      }
      if (!unmatchedSectionsForForge.some((item) => item.suggestedBlockName === suggestedBlockName && item.heading === section.heading)) {
        unmatchedSectionsForForge.push({ route: "/", heading: section.heading, suggestedBlockName });
      }
    }

    // 仅对建议布局补全必要区块，分析结果只报告参考页中实际匹配的区块。
    // 参考站命中的区块按其顺序排列；未命中的标准区块排在其后，询盘表单始终收尾，
    // 避免资料中有内容的区块被排到询盘表单之后。参考站没有优势板块时，核心优势紧跟首屏。
    const homeSections = matchedBlocks.length
      ? [
          ...new Set<string>([
            "HeroMetricsBlock",
            ...(matchedBlocks.includes("FeatureHighlightsBlock") ? [] : ["FeatureHighlightsBlock"]),
            ...matchedBlocks,
            ...DEFAULT_HOME_TEMPLATE_BLOCKS,
          ]),
        ]
          .filter((block) => block !== "RfqInquiryFormBlock")
          .concat("RfqInquiryFormBlock")
      : [...DEFAULT_HOME_TEMPLATE_BLOCKS];

    const pageLayouts: TemplateBlueprint["pageLayouts"] = [
      {
        pageType: "home",
        routePattern: "/[locale]",
        sections: homeSections,
        requiredSchemas: ["Organization", "FAQPage"],
      },
      {
        pageType: "category-index",
        routePattern: "/[locale]/categories/[slug]",
        sections: ["ProductShowcaseGridBlock", "CategoryMatrixBlock", "ComparisonMatrixBlock", "RfqInquiryFormBlock"],
        requiredSchemas: ["CollectionPage", "BreadcrumbList"],
      },
      {
        pageType: "product-detail",
        routePattern: "/[locale]/products/[slug]",
        sections: [
          "HeroMetricsBlock",
          "ProductSpecTableBlock",
          "FactoryProofGalleryBlock",
          "BuyerFaqAccordionBlock",
          "RfqInquiryFormBlock",
        ],
        requiredSchemas: ["Product", "BreadcrumbList", "FAQPage"],
      },
      {
        pageType: "about",
        routePattern: "/[locale]/about",
        sections: ["FactoryProofGalleryBlock", "FeatureHighlightsBlock", "RfqInquiryFormBlock"],
        requiredSchemas: ["Organization", "BreadcrumbList"],
      },
      {
        pageType: "contact",
        routePattern: "/[locale]/contact",
        sections: ["RfqInquiryFormBlock", "FactoryProofGalleryBlock"],
        requiredSchemas: ["Organization", "BreadcrumbList"],
      },
    ];
    if (analysis.navKinds.includes("faq")) {
      pageLayouts.push({
        pageType: "faq",
        routePattern: "/[locale]/faq",
        sections: ["BuyerFaqAccordionBlock", "RfqInquiryFormBlock"],
        requiredSchemas: ["FAQPage", "BreadcrumbList"],
      });
    }

    const blueprint = TemplateBlueprintSchema.parse({
      templateId: options.templateId ?? "b2b-industrial-payload-v2",
      sourceUrl: options.sourceUrl,
      stack: "nextjs-payload",
      designTokens: analysis.designTokens,
      ...(hasReference
        ? {
            reference: {
              navKinds: analysis.navKinds,
              sectionPatterns: analysis.sections.map((s) => s.pattern).slice(0, 30),
            },
          }
        : {}),
      pageLayouts,
    });

    const insights: ReferenceInsights = {
      colorEvidence: analysis.colorEvidence,
      fonts: analysis.fonts,
      navKinds: analysis.navKinds,
      sectionOutline: analysis.sections.slice(0, 30).map((s) => ({ pattern: s.pattern, blockType: s.blockType })),
      stylesheets: analysis.stylesheets,
      tokenSources: analysis.tokenSources,
    };

    return {
      blueprint,
      insights,
      matchedBlocks,
      unmatchedSectionsForForge,
    };
  }

  /** 根据参考页（含外链样式表）或默认模板生成蓝图。 */
  async buildTemplateBlueprint(
    input: Pick<RawMaterialInput, "referenceSiteUrl" | "referenceHtml" | "baseTemplateId"> & {
      referenceCss?: string[];
    }
  ): Promise<TemplateBlueprint> {
    if (input.referenceHtml) {
      return this.analyzeHtmlToBlueprint(input.referenceHtml, {
        sourceUrl: input.referenceSiteUrl,
        templateId: input.baseTemplateId,
        cssTexts: input.referenceCss,
      }).blueprint;
    }
    return this.analyzeHtmlToBlueprint("", {
      sourceUrl: input.referenceSiteUrl,
      templateId: input.baseTemplateId ?? "b2b-industrial-payload-v2",
    }).blueprint;
  }
  /**
   * 从 Markdown 参数表文本（例如 `| 参数名 | 参数值 | 单位 |`）提取带溯源锚点的量化指标
   */
  extractSpecsFromMarkdown(
    markdownContent: string,
    sourceLabel: string
  ): Array<{ key: string; label: string; value: string; unit?: string; verifiedSource: string }> {
    return parseSpecTable(markdownContent, sourceLabel).rows;
  }

  /**
   * 扫描租户目录原始素材清单并校验 Dossier 完整性
   */
  inspectTenantWorkspace(tenantDir: string): {
    dossier: EnterpriseDossier;
    discoveredMediaFiles: string[];
    factWarnings: string[];
  } {
    const dossierPath = join(tenantDir, "dossier.json");
    const raw = JSON.parse(readFileSync(dossierPath, "utf-8"));
    const dossier = EnterpriseDossierSchema.parse(raw);

    const mediaDir = join(tenantDir, "raw-media");
    const discoveredMediaFiles: string[] = [];
    if (existsSync(mediaDir)) {
      for (const entry of readdirSync(mediaDir)) {
        if ([".jpg", ".jpeg", ".png", ".webp", ".svg", ".pdf"].includes(extname(entry).toLowerCase())) {
          discoveredMediaFiles.push(entry);
        }
      }
    }

    return {
      dossier,
      discoveredMediaFiles,
      factWarnings: this.validateFactCompleteness(dossier),
    };
  }

  validateFactCompleteness(dossier: EnterpriseDossier): string[] {
    const warnings: string[] = [];
    if (dossier.trustSignals.factoryMetrics.length === 0) {
      warnings.push("Enterprise lacks factoryMetrics (plant area, capacity, or annual output) for E-E-A-T trust proof.");
    }
    for (const product of dossier.products) {
      if (product.specs.length < 3) {
        warnings.push(
          `Product "${product.slug}" has ${product.specs.length} quantitative specs. Check the product sheet for missing buyer selection criteria.`
        );
      }
      if (product.faqs.length === 0) {
        warnings.push(`Product "${product.slug}" has 0 buyer FAQs for AI Query Fan-Out coverage.`);
      }
    }
    return warnings;
  }
}
