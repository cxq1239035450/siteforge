import {
  TemplateFeelBreakdownSchema,
  getMediaOriginKey,
  isVerifiedRealPhoto,
  resolveMediaProvenance,
  type CompiledTenantSite,
  type EnterpriseDossier,
  type SiteSkillQualitySummary,
  type TemplateFeelBreakdown,
} from "@siteforge/contracts";
import type { DimensionScore } from "./site-designer-skill";

const GENERIC_HERO_HEADLINE_RE =
  /^(?:welcome(?:\s+to\b.*)?|leading\s+(?:global\s+)?(?:manufacturer|supplier|provider)|professional\s+(?:manufacturer|supplier|factory)|high[\s-]quality\s+products?|your\s+trusted\s+(?:b2b\s+)?partner|one[\s-]stop\s+(?:solution|service)|global\s+industrial\s+solutions?|quality\s+you\s+can\s+trust|欢迎来到|欢迎光临|专业生产|领先制造商|行业领先|一站式解决方案|优质产品与服务|值得信赖的合作伙伴)$/i;

const STOCK_MEDIA_URL_RE =
  /(?:unsplash\.com|pexels\.com|shutterstock\.com|istockphoto\.com|gettyimages\.com|via\.placeholder\.com|placehold\.co|picsum\.photos)/i;

/** 按可用条目覆盖率计分，避免单个缺项清空整项分数或四舍五入到满分。 */
function coverage(points: number, hit: number, total: number, label: string, result: DimensionScore) {
  if (!total) return;
  const loss = Math.ceil(points * (total - hit) / total);
  const reason = label + " " + hit + "/" + total;
  if (!loss) result.passes.push(reason);
  else {
    result.score = Math.max(0, result.score - loss);
    result.deductions.push(reason + " (-" + loss + ")");
  }
}

/** 评价清单中真正关联到页面的已核验实拍媒体，基于 provenance 筛选并按原始素材标识去重，生成图与合成图不计分。 */
export function evaluateMediaCoverage(dossier: EnterpriseDossier, site: CompiledTenantSite): DimensionScore {
  const result: DimensionScore = {
    dimension: "1. 主图、产品与生产资料覆盖", score: 20, maxScore: 20, passes: [], deductions: [],
  };
  const pages = new Map(site.pages.map(p => [p.route, p]));
  /** 核对首图路径是否属于对应档案。 */
  function matches(route: string, paths: Set<string>) {
    const img = pages.get(route)?.blocks.find(b => b.blockType === "HeroMetricsBlock")?.props.heroImage;
    return img && typeof img === "object" && "src" in img && typeof img.src === "string" && paths.has(img.src)
      ? img.src : undefined;
  }
  const hero = new Set(
    dossier.heroMedia && isVerifiedRealPhoto(dossier.heroMedia) ? [dossier.heroMedia.path] : []
  );
  const verifiedFactory = (dossier.factoryMedia ?? []).filter(isVerifiedRealPhoto);
  const galleryPaths = new Set(verifiedFactory.map((m) => m.path));
  const galleryOrigins = new Set(verifiedFactory.map((m) => getMediaOriginKey(m)));
  const homes = dossier.locales.filter(locale => matches("/" + locale, hero)).length;
  coverage(6, homes, dossier.locales.length, "首页主图与档案一致", result);
  const factory = dossier.locales.filter(locale => site.pages.some(p => p.locale === locale && p.blocks.some(b => {
    const blocks = [b, ...Object.values(b.slots ?? {}).flat()];
    return blocks.some(inner => inner.blockType === "FactoryProofGalleryBlock" && Array.isArray(inner.props.gallery)
      && inner.props.gallery.some((photo: unknown) => !!photo && typeof photo === "object" && "src" in photo
        && typeof photo.src === "string" && galleryPaths.has(photo.src)));
  })));
  coverage(4, factory.length, dossier.locales.length, "生产资料图集与档案一致", result);
  let images = 0;
  for (const locale of dossier.locales) {
    const uniqueOrigins = new Set<string>();
    for (const product of dossier.products) {
      const validByPath = new Map<string, string>();
      for (const asset of product.mediaAssets) {
        if (!isVerifiedRealPhoto(asset)) continue;
        const originKey = getMediaOriginKey(asset);
        if (galleryPaths.has(asset.path) || galleryOrigins.has(originKey)) continue;
        validByPath.set(asset.path, originKey);
      }
      const matchedPath = matches("/" + locale + "/products/" + product.slug, new Set(validByPath.keys()));
      if (matchedPath) uniqueOrigins.add(validByPath.get(matchedPath) ?? matchedPath);
    }
    images += uniqueOrigins.size;
  }
  coverage(10, images, dossier.products.length * dossier.locales.length, "各语言详情页独立配图", result);
  return result;
}

/** 每种语言独立比较文案，替换款号和商品名后相同的模板摘要仅记一次。 */
export function reviewCopyCoverage(dossier: EnterpriseDossier, result: DimensionScore) {
  let hit = 0;
  for (const locale of dossier.locales) {
    const summaries = new Set<string>();
    for (const product of dossier.products) {
      const name = product.names[locale]?.trim();
      if (!name) continue;
      const summary = (product.summaries[locale] ?? "").toLowerCase().replaceAll(name.toLowerCase(), "");
      const stripped = (product.sku ? summary.replaceAll(product.sku.toLowerCase(), "") : summary)
        .normalize("NFKC").replace(/[\s\p{P}]+/gu, "");
      if (stripped) summaries.add(stripped);
    }
    hit += summaries.size;
  }
  coverage(6, hit, dossier.products.length * dossier.locales.length, "去除款号和名称后仍有独立摘要", result);
}

/** 评估独立站「模板感」维度（0-100，分数越高越具定制感、模板感越低），检测连续重复区块、卡片摘要雷同、首屏空泛标题与图库/SVG 占比过高。 */
export function evaluateTemplateFeel(
  dossier: EnterpriseDossier,
  site: CompiledTenantSite
): TemplateFeelBreakdown {
  let score = 100;
  const deductions: string[] = [];

  // 1. 连续重复区块检测（同页相邻 blockType 重复）
  let repeatedConsecutiveBlocks = 0;
  const defaultPages = site.pages.filter((p) => p.locale === site.defaultLocale);
  const targetPages = defaultPages.length > 0 ? defaultPages : site.pages;
  for (const page of targetPages) {
    for (let i = 1; i < page.blocks.length; i += 1) {
      if (page.blocks[i].blockType === page.blocks[i - 1].blockType) {
        repeatedConsecutiveBlocks += 1;
      }
    }
  }
  if (repeatedConsecutiveBlocks > 0) {
    const penalty = Math.min(25, repeatedConsecutiveBlocks * 10);
    score -= penalty;
    deductions.push(`存在 ${repeatedConsecutiveBlocks} 处相邻重复区块排列 (-${penalty})`);
  }

  // 2. 产品卡片摘要雷同检测（去除商品名与款号后撞文）
  let homogeneousCardSummaries = 0;
  let totalProductSummaries = 0;
  for (const locale of dossier.locales) {
    const seen = new Set<string>();
    for (const product of dossier.products) {
      const raw = (product.summaries[locale] ?? "").trim();
      if (!raw) continue;
      totalProductSummaries += 1;
      const name = (product.names[locale] ?? "").trim().toLowerCase();
      let stripped = raw.toLowerCase();
      if (name) stripped = stripped.replaceAll(name, "");
      if (product.sku) stripped = stripped.replaceAll(product.sku.toLowerCase(), "");
      const normalized = stripped.normalize("NFKC").replace(/[\s\p{P}]+/gu, "");
      if (!normalized || seen.has(normalized)) {
        homogeneousCardSummaries += 1;
      } else {
        seen.add(normalized);
      }
    }
  }
  if (homogeneousCardSummaries > 0 && totalProductSummaries > 0) {
    const penalty = Math.min(25, Math.ceil((25 * homogeneousCardSummaries) / totalProductSummaries));
    score -= penalty;
    deductions.push(
      `检出 ${homogeneousCardSummaries}/${totalProductSummaries} 条产品卡片摘要雷同或空洞 (-${penalty})`
    );
  }

  // 3. 首屏空泛标题检测（空标题、套话标题或仅剩纯品牌名）
  let genericHeroHeadlines = 0;
  const homePages = site.pages.filter((p) => p.pageType === "home");
  for (const home of homePages) {
    const hero = home.blocks.find((b) => b.blockType === "HeroMetricsBlock");
    const headline = typeof hero?.props.headline === "string" ? hero.props.headline.trim() : "";
    const brandName = (dossier.brandName[home.locale] ?? dossier.brandName[site.defaultLocale] ?? "").trim();
    const isTooShort = home.locale === "zh" ? headline.length < 4 : headline.length < 10;
    const isBareBrand = Boolean(brandName && headline.toLowerCase() === brandName.toLowerCase());
    if (!headline || isTooShort || isBareBrand || GENERIC_HERO_HEADLINE_RE.test(headline)) {
      genericHeroHeadlines += 1;
    }
  }
  if (genericHeroHeadlines > 0) {
    const penalty = Math.min(25, genericHeroHeadlines * 15);
    score -= penalty;
    deductions.push(`存在 ${genericHeroHeadlines} 个语言首页首屏标题空泛或套话化 (-${penalty})`);
  }

  // 4. 图库素材 / SVG 示意图占比过高检测
  const allAssets = [
    ...(dossier.heroMedia ? [dossier.heroMedia] : []),
    ...(dossier.factoryMedia ?? []),
    ...dossier.products.flatMap((p) => p.mediaAssets),
    ...(dossier.caseStudies ?? []).flatMap((c) => (c.image ? [c.image] : [])),
    ...(dossier.stories ?? []).flatMap((s) => (s.image ? [s.image] : [])),
  ];
  let stockOrSvgCount = 0;
  for (const asset of allAssets) {
    const provenance = resolveMediaProvenance(asset);
    const isSvg = /\.svg(?:[?#]|$)/i.test(asset.path);
    const isStock = STOCK_MEDIA_URL_RE.test(asset.path);
    if (isSvg || isStock || provenance === "generated") {
      stockOrSvgCount += 1;
    }
  }
  const stockOrSvgHeavyRatio =
    allAssets.length > 0 ? Number((stockOrSvgCount / allAssets.length).toFixed(3)) : 0;
  if (allAssets.length > 0 && stockOrSvgHeavyRatio > 0.25) {
    const penalty = Math.min(25, Math.round(stockOrSvgHeavyRatio * 25));
    score -= penalty;
    deductions.push(
      `SVG/生成/图库素材占比 ${Math.round(stockOrSvgHeavyRatio * 100)}%（${stockOrSvgCount}/${allAssets.length}）偏高 (-${penalty})`
    );
  }

  return TemplateFeelBreakdownSchema.parse({
    score: Math.max(0, Math.min(100, Math.round(score))),
    repeated_consecutive_blocks: repeatedConsecutiveBlocks,
    homogeneous_card_summaries: homogeneousCardSummaries,
    generic_hero_headlines: genericHeroHeadlines,
    stock_or_svg_heavy_ratio: stockOrSvgHeavyRatio,
    deductions,
  });
}

const skillWeights: Record<string, [dimension: number, points: number]> = {
  "modern-web-guidance": [1, 4],
  "site-architecture": [2, 4],
  cro: [2, 5],
  copywriting: [3, 4],
  "ai-seo": [3, 4],
  "seo-audit": [4, 4],
  schema: [4, 3],
};

/** 仅计入已执行的检查，根据受影响比例在对应维度计分，不按技能数或 AI 调用次数奖励。 */
export function applySkillChecks(dimensions: DimensionScore[], checks: NonNullable<SiteSkillQualitySummary["skill_checks"]>) {
  for (const row of checks) {
    const target = skillWeights[row.skill];
    if (!target || !row.checked) continue;
    const [index, points] = target;
    coverage(points, row.checked - row.failed, row.checked, row.skill + " · " + row.label, dimensions[index]);
  }
}
