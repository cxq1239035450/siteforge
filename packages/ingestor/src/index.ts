import { readFileSync, existsSync, readdirSync } from "node:fs";
import { join, extname } from "node:path";
import {
  EnterpriseDossierSchema,
  TemplateBlueprintSchema,
  type EnterpriseDossier,
  type TemplateBlueprint,
} from "@siteforge/contracts";
import { REGISTERED_CORE_BLOCKS, type CoreBlockType } from "@siteforge/blocks";
import { parseSpecTable } from "./spec-table";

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
  matchedBlocks: CoreBlockType[];
  unmatchedSectionsForForge: Array<{
    route: string;
    heading: string;
    suggestedBlockName: string;
  }>;
}

const SECTION_KEYWORD_MAP: Array<{ pattern: RegExp; blockType: CoreBlockType }> = [
  { pattern: /hero|banner|headline|kpi|capacity/i, blockType: "HeroMetricsBlock" },
  { pattern: /categor|catalog|series|lineup|product-grid/i, blockType: "CategoryMatrixBlock" },
  { pattern: /spec|parameter|datasheet|technical|tolerance/i, blockType: "ProductSpecTableBlock" },
  { pattern: /compar|vs|matrix|model-select/i, blockType: "ComparisonMatrixBlock" },
  { pattern: /cert|iso|factory|workshop|quality|about|proof/i, blockType: "FactoryProofGalleryBlock" },
  { pattern: /faq|question|q&a|ask/i, blockType: "BuyerFaqAccordionBlock" },
  { pattern: /contact|inquiry|rfq|quote|form/i, blockType: "RfqInquiryFormBlock" },
];

/**
 * Ingestor Engine:
 * 1. 从参考站 HTML / Firecrawl 结果提取视觉 Token 与语义区块树，自动映射到 @siteforge/blocks（未命中项进入 Open-Lovable 沙箱锻造清单）
 * 2. 解析企业 Markdown / JSON / CSV 规格资料并校验所有量化参数的 verifiedSource 锚点
 */
export class IngestorEngine {
  analyzeHtmlToBlueprint(
    html: string,
    options: { sourceUrl?: string; templateId?: string } = {}
  ): BlueprintAnalysisResult {
    // 提取主色调 (CSS 变量或 theme-color meta)
    const themeColorMatch =
      html.match(/<meta[^>]+name=["']theme-color["'][^>]+content=["'](#[0-9a-fA-F]{3,8})["']/i) ??
      html.match(/--primary(?:-color)?:\s*(#[0-9a-fA-F]{3,8})/i);
    const accentColorMatch = html.match(/--accent(?:-color)?:\s*(#[0-9a-fA-F]{3,8})/i);

    // 提取 <section> 或带标题的核心区块
    const sectionRegex = /<(?:section|article|div)[^>]*?(?:id|class)=["']([^"']+)["'][^>]*>([\s\S]*?)<\/(?:section|article|div)>/gi;
    const matchedBlocks = new Set<CoreBlockType>();
    const unmatchedSectionsForForge: BlueprintAnalysisResult["unmatchedSectionsForForge"] = [];

    let match: RegExpExecArray | null;
    while ((match = sectionRegex.exec(html)) !== null) {
      const attrHint = match[1] ?? "";
      const innerHtml = match[2] ?? "";
      const headingMatch = innerHtml.match(/<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/i);
      const headingText = headingMatch
        ? headingMatch[1].replace(/<[^>]+>/g, "").trim()
        : attrHint;
      const combinedSignal = `${attrHint} ${headingText}`;

      const hit = SECTION_KEYWORD_MAP.find((entry) => entry.pattern.test(combinedSignal));
      if (hit) {
        matchedBlocks.add(hit.blockType);
      } else if (headingText.length >= 4 && unmatchedSectionsForForge.length < 5) {
        const cleanName =
          headingText
            .replace(/[^a-zA-Z0-9]+/g, " ")
            .trim()
            .split(/\s+/)
            .slice(0, 3)
            .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
            .join("") + "Block";
        if (cleanName !== "Block") {
          unmatchedSectionsForForge.push({
            route: "/",
            heading: headingText,
            suggestedBlockName: cleanName,
          });
        }
      }
    }

    // 仅对建议布局补全必要区块，分析结果只报告参考页中实际匹配的区块。
    const homeSections = matchedBlocks.size
      ? Array.from(new Set(["HeroMetricsBlock", ...matchedBlocks, "RfqInquiryFormBlock"]))
      : [...REGISTERED_CORE_BLOCKS];

    const blueprint = TemplateBlueprintSchema.parse({
      templateId: options.templateId ?? "b2b-industrial-payload-v2",
      sourceUrl: options.sourceUrl,
      stack: "nextjs-payload",
      designTokens: {
        primaryColor: themeColorMatch?.[1] ?? "#0F172A",
        accentColor: accentColorMatch?.[1] ?? "#4F46E5",
        surfaceColor: "#F8FAFC",
        neutralPalette: "slate",
        headingFont: "Geist",
        bodyFont: "Inter",
      },
      pageLayouts: [
        {
          pageType: "home",
          routePattern: "/[locale]",
          sections: homeSections,
          requiredSchemas: ["Organization", "FAQPage"],
        },
        {
          pageType: "category-index",
          routePattern: "/[locale]/categories/[slug]",
          sections: ["CategoryMatrixBlock", "ComparisonMatrixBlock", "RfqInquiryFormBlock"],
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
          sections: ["FactoryProofGalleryBlock", "RfqInquiryFormBlock"],
          requiredSchemas: ["Organization", "BreadcrumbList"],
        },
        {
          pageType: "contact",
          routePattern: "/[locale]/contact",
          sections: ["RfqInquiryFormBlock", "FactoryProofGalleryBlock"],
          requiredSchemas: ["Organization", "BreadcrumbList"],
        },
      ],
    });

    return {
      blueprint,
      matchedBlocks: Array.from(matchedBlocks),
      unmatchedSectionsForForge,
    };
  }

  async buildTemplateBlueprint(
    input: Pick<RawMaterialInput, "referenceSiteUrl" | "referenceHtml" | "baseTemplateId">
  ): Promise<TemplateBlueprint> {
    if (input.referenceHtml) {
      return this.analyzeHtmlToBlueprint(input.referenceHtml, {
        sourceUrl: input.referenceSiteUrl,
        templateId: input.baseTemplateId,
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
