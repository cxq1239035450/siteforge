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
  /^(?:welcome(?:\s+to\b.*)?|leading\s+(?:global\s+)?(?:manufacturer|supplier|provider)|professional\s+(?:manufacturer|supplier|factory)|high[\s-]quality\s+products?|best\s+quality(?:\s+products?)?|your\s+trusted\s+(?:b2b\s+)?partner|one[\s-]stop\s+(?:solution|service)|global\s+industrial\s+solutions?|quality\s+you\s+can\s+trust|欢迎来到|欢迎光临|专业生产|领先制造商|行业领先|一站式解决方案|优质产品与服务|值得信赖的合作伙伴)$/i;

const GENERIC_CTA_LABEL_RE =
  /^(?:learn\s+more|submit(?:\s+(?:now|form))?|click\s+here|read\s+more|view\s+more|see\s+more|more(?:\s+(?:info|details))?|best\s+quality|high\s+quality|top\s+quality|了解更多|查看更多|阅读更多|提交|立即提交|点击这里|点击查看|最佳品质|品质保证)(?:[\s→>»!！.。]*)$/i;

const EMPTY_HYPE_PHRASE_RE =
  /\b(?:best\s+quality|world[\s-]class\s+quality|top[\s-]notch\s+quality|number\s+one\s+supplier)\b/i;

const STOCK_MEDIA_URL_RE =
  /(?:unsplash\.com|pexels\.com|shutterstock\.com|istockphoto\.com|gettyimages\.com|via\.placeholder\.com|placehold\.co|picsum\.photos)/i;

/** B2B 外贸 8 项上线前 QA 单项判定状态。 */
export type B2bQaCheckStatus = "pass" | "warn" | "fail" | "na";

/** B2B 外贸 8 项上线前 QA 单项明细。 */
export interface B2bExportQaCheck {
  id:
    | "seven-second-clarity"
    | "color-restraint"
    | "overlay-contrast"
    | "trust-front-loaded"
    | "resources-reachable"
    | "lightweight-rfq"
    | "visual-metaphor-unity"
    | "mobile-exhibition-readiness";
  label: string;
  status: B2bQaCheckStatus;
  detail: string;
}

/** B2B 外贸 8 项上线前 QA 客观评分报告。 */
export interface B2bExportQaReport {
  score: number;
  maxScore: 100;
  checks: B2bExportQaCheck[];
}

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

  // 5. 空泛 CTA / 模板套话按钮检测（Learn More / Submit / Click Here / Read More / Best Quality）
  const weakCtaHits = new Set<string>();
  const recordWeakCta = (raw: unknown) => {
    if (typeof raw !== "string") return;
    const text = raw.replace(/\s+/g, " ").trim();
    if (!text) return;
    if (GENERIC_CTA_LABEL_RE.test(text) || EMPTY_HYPE_PHRASE_RE.test(text)) {
      weakCtaHits.add(text);
    }
  };
  for (const page of targetPages) {
    for (const block of flattenPageBlocks(page.blocks)) {
      const props = block.props;
      recordWeakCta(props.primaryCtaLabel);
      recordWeakCta(props.secondaryCtaLabel);
      recordWeakCta(props.ctaLabel);
      if (Array.isArray(props.slides)) {
        for (const slide of props.slides) {
          if (slide && typeof slide === "object") {
            const slideRecord = slide as Record<string, unknown>;
            recordWeakCta(slideRecord.ctaLabel);
            recordWeakCta(slideRecord.secondaryCtaLabel);
          }
        }
      }
      if (props.formLabels && typeof props.formLabels === "object") {
        recordWeakCta((props.formLabels as Record<string, unknown>).submitLabel);
      }
      if (block.blockType === "HeroMetricsBlock") {
        if (typeof props.headline === "string" && EMPTY_HYPE_PHRASE_RE.test(props.headline)) {
          weakCtaHits.add(props.headline.trim().slice(0, 40));
        }
        if (typeof props.subheadline === "string" && EMPTY_HYPE_PHRASE_RE.test(props.subheadline)) {
          weakCtaHits.add(props.subheadline.trim().slice(0, 40));
        }
      }
    }
  }
  const footerCtaLabels = site.chromeOverrides?.footerCta?.primaryCtaLabel;
  if (footerCtaLabels) {
    for (const label of Object.values(footerCtaLabels)) recordWeakCta(label);
  }
  if (weakCtaHits.size > 0) {
    const penalty = Math.min(20, weakCtaHits.size * 8);
    score -= penalty;
    const sample = [...weakCtaHits].slice(0, 3).join(" / ");
    deductions.push(`检出 ${weakCtaHits.size} 处空洞 CTA 或模板套话（${sample}） (-${penalty})`.slice(0, 240));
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

/** 展平页面顶层及容器槽位内的区块实例，保留块结构供静态门禁分析。 */
function flattenPageBlocks(blocks: CompiledTenantSite["pages"][number]["blocks"]) {
  const result: Array<CompiledTenantSite["pages"][number]["blocks"][number]> = [];
  for (const block of blocks) {
    result.push(block);
    if (block.slots) {
      for (const children of Object.values(block.slots)) {
        for (const child of children) {
          result.push(child);
        }
      }
    }
  }
  return result;
}

/** 解析 3/6 位十六进制颜色为 sRGB 通道值（0–255）。 */
function parseHexRgb(color: string): { r: number; g: number; b: number } | null {
  const m = color.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) return null;
  const hex = m[1];
  if (hex.length === 3) {
    return {
      r: parseInt(hex[0] + hex[0], 16),
      g: parseInt(hex[1] + hex[1], 16),
      b: parseInt(hex[2] + hex[2], 16),
    };
  }
  return {
    r: parseInt(hex.slice(0, 2), 16),
    g: parseInt(hex.slice(2, 4), 16),
    b: parseInt(hex.slice(4, 6), 16),
  };
}

/** 计算两个十六进制颜色之间的 WCAG 2.2 对比度比值。 */
function hexContrastRatio(hexA: string, hexB: string): number | null {
  const a = parseHexRgb(hexA);
  const b = parseHexRgb(hexB);
  if (!a || !b) return null;
  const lum = (rgb: { r: number; g: number; b: number }) => {
    const norm = (c: number) => {
      const s = c / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * norm(rgb.r) + 0.7152 * norm(rgb.g) + 0.0722 * norm(rgb.b);
  };
  const l1 = lum(a);
  const l2 = lum(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

/** 将 RGB 转换为 HSL 及 RGB 彩度，用于判断 60/30/10 中性面与主强调色克制。 */
function hexToHslChroma(hex: string): { h: number; s: number; l: number; chroma: number } | null {
  const rgb = parseHexRgb(hex);
  if (!rgb) return null;
  const r = rgb.r / 255;
  const g = rgb.g / 255;
  const b = rgb.b / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const chroma = max - min;
  const l = (max + min) / 2;
  if (chroma === 0) return { h: 0, s: 0, l, chroma: 0 };
  const s = chroma / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (max === r) h = ((g - b) / chroma) % 6;
  else if (max === g) h = (b - r) / chroma + 2;
  else h = (r - g) / chroma + 4;
  h *= 60;
  if (h < 0) h += 360;
  return { h, s, l, chroma };
}

/** 归一化内部或静态资源路径，便于比对档案资源与渲染链接。 */
function normalizeInternalPath(raw: string): string {
  let clean = raw.trim();
  if (!clean) return "";
  try {
    if (/^https?:\/\//i.test(clean)) clean = new URL(clean).pathname;
  } catch {
    // 保留原始相对路径
  }
  return clean.split(/[?#]/)[0].replace(/\/+$/, "").toLowerCase();
}

/**
 * 依据 B2B 外贸独立站 8 项上线前 QA 自检清单对已编译站点执行纯函数客观打分：
 * 1. 7 秒清晰度；2. 60/30/10 色彩克制；3. 对比度与叠图可读性；4. 前 3 屏信任证据前置；
 * 5. 1–2 次点击资料获取（无资源站记 na 不扣分）；6. 轻量分流 RFQ 与行动导向 CTA；
 * 7. 视觉隐喻同源统一；8. 移动端展会体验就绪度。
 */
export function evaluateB2bExportQa(
  dossier: EnterpriseDossier,
  site: CompiledTenantSite
): B2bExportQaReport {
  const defaultLocale = site.defaultLocale || dossier.defaultLocale;
  const defaultPages = site.pages.filter((p) => p.locale === defaultLocale);
  const scopedPages = defaultPages.length > 0 ? defaultPages : site.pages;
  const home =
    scopedPages.find((p) => p.pageType === "home") ??
    site.pages.find((p) => p.pageType === "home");
  const heroIndex = home ? home.blocks.findIndex((b) => b.blockType === "HeroMetricsBlock") : -1;
  const hero = heroIndex >= 0 && home ? home.blocks[heroIndex] : undefined;

  const checks: B2bExportQaCheck[] = [];

  // 1. 7 秒清晰度测试
  const headline = typeof hero?.props.headline === "string" ? hero.props.headline.trim() : "";
  const subheadline = typeof hero?.props.subheadline === "string" ? hero.props.subheadline.trim() : "";
  const primaryCtaLabel =
    typeof hero?.props.primaryCtaLabel === "string" ? hero.props.primaryCtaLabel.trim() : "";
  const primaryCtaHref =
    typeof hero?.props.primaryCtaHref === "string" ? hero.props.primaryCtaHref.trim() : "";
  const brandName = (dossier.brandName[defaultLocale] ?? Object.values(dossier.brandName)[0] ?? "").trim();
  const minHeadlineLen = defaultLocale === "zh" ? 4 : 10;
  const minSubLen = defaultLocale === "zh" ? 6 : 12;
  const headlineWeak =
    !headline ||
    headline.length < minHeadlineLen ||
    (Boolean(brandName) && headline.toLowerCase() === brandName.toLowerCase()) ||
    GENERIC_HERO_HEADLINE_RE.test(headline) ||
    EMPTY_HYPE_PHRASE_RE.test(headline);
  const ctaWeak =
    !primaryCtaLabel ||
    !primaryCtaHref ||
    GENERIC_CTA_LABEL_RE.test(primaryCtaLabel) ||
    EMPTY_HYPE_PHRASE_RE.test(primaryCtaLabel);
  if (!hero || headlineWeak || ctaWeak) {
    const reasons = [
      !hero ? "首页缺少 Hero 首屏模块" : "",
      hero && headlineWeak ? `首屏标题空泛或过短（"${headline || "空"}"）` : "",
      hero && ctaWeak ? `主 CTA 缺失或过于空泛（"${primaryCtaLabel || "空"}"）` : "",
    ].filter(Boolean);
    checks.push({
      id: "seven-second-clarity",
      label: "1. 7 秒清晰度测试",
      status: "fail",
      detail: reasons.join("；"),
    });
  } else if (subheadline.length < minSubLen || EMPTY_HYPE_PHRASE_RE.test(subheadline)) {
    checks.push({
      id: "seven-second-clarity",
      label: "1. 7 秒清晰度测试",
      status: "warn",
      detail: "首屏具备明确主标题与行动导向 CTA，但副文案定位说明偏短或空泛",
    });
  } else {
    checks.push({
      id: "seven-second-clarity",
      label: "1. 7 秒清晰度测试",
      status: "pass",
      detail: `首屏明确呈现品类主标题、定位副文案与行动导向主 CTA（${primaryCtaLabel}）`,
    });
  }

  // 2. 60/30/10 色彩克制
  const tokens = site.designTokens;
  const surfaceHsl = hexToHslChroma(tokens.surfaceColor);
  const textHsl = hexToHslChroma(tokens.textColor);
  const surfaceNeutral =
    !surfaceHsl || surfaceHsl.chroma <= 0.16 || surfaceHsl.s <= 0.25 || surfaceHsl.l >= 0.92 || surfaceHsl.l <= 0.16;
  const textNeutral =
    !textHsl || textHsl.chroma <= 0.22 || textHsl.s <= 0.3 || textHsl.l <= 0.22 || textHsl.l >= 0.85;
  const accentHues: number[] = [];
  for (const hex of [tokens.primaryColor, tokens.accentColor, tokens.surfaceColor, tokens.textColor]) {
    const hsl = hexToHslChroma(hex);
    if (!hsl) continue;
    if (hsl.s <= 0.35 || hsl.chroma <= 0.22 || hsl.l < 0.12 || hsl.l > 0.9) continue;
    const exists = accentHues.some((center) => {
      const diff = Math.abs(center - hsl.h);
      return Math.min(diff, 360 - diff) <= 32;
    });
    if (!exists) accentHues.push(Math.round(hsl.h));
  }
  if (!surfaceNeutral || !textNeutral || accentHues.length > 2) {
    const reasons = [
      !surfaceNeutral ? `画布底色 ${tokens.surfaceColor} 饱和度偏高，未守住中性底面` : "",
      !textNeutral ? `正文墨色 ${tokens.textColor} 非中性高可读色` : "",
      accentHues.length > 2 ? `检出 ${accentHues.length} 个高饱和主色相，超出单强调色规范` : "",
    ].filter(Boolean);
    checks.push({
      id: "color-restraint",
      label: "2. 60/30/10 色彩克制",
      status: "fail",
      detail: reasons.join("；"),
    });
  } else if (accentHues.length === 2) {
    checks.push({
      id: "color-restraint",
      label: "2. 60/30/10 色彩克制",
      status: "warn",
      detail: `中性底面与文字色受控，但主色与强调色存在 2 个不同高饱和色相（建议收敛为 1 个主强调色）`,
    });
  } else {
    checks.push({
      id: "color-restraint",
      label: "2. 60/30/10 色彩克制",
      status: "pass",
      detail: `严格控制在中性画布/墨色与 ${accentHues.length} 个主品牌强调色（${tokens.accentColor}）以内`,
    });
  }

  // 3. 对比度与叠图可读性
  const bodyRatio = hexContrastRatio(tokens.textColor, tokens.surfaceColor);
  const accentOnWhite = hexContrastRatio(tokens.accentColor, "#FFFFFF");
  const accentOnDark = hexContrastRatio(tokens.accentColor, "#0F172A");
  const bestAccentButtonRatio =
    accentOnWhite !== null && accentOnDark !== null
      ? Math.max(accentOnWhite, accentOnDark)
      : null;
  const heroOverlayOpacity = hero?.localStyle?.overlayOpacity;
  const heroHasImage = Boolean(hero?.props.heroImage);
  const fullbleedHero =
    tokens.heroVariant === "editorial-fullbleed" || tokens.heroVariant === "banner";
  if (
    (bodyRatio !== null && bodyRatio < 4.5) ||
    (bestAccentButtonRatio !== null && bestAccentButtonRatio < 3.0) ||
    (heroHasImage && typeof heroOverlayOpacity === "number" && heroOverlayOpacity < 0.25)
  ) {
    const reasons = [
      bodyRatio !== null && bodyRatio < 4.5
        ? `正文与画布对比度 ${bodyRatio.toFixed(2)}:1 < 4.5:1`
        : "",
      bestAccentButtonRatio !== null && bestAccentButtonRatio < 3.0
        ? `强调色 ${tokens.accentColor} 按钮文字最佳对比度仅 ${bestAccentButtonRatio.toFixed(2)}:1`
        : "",
      heroHasImage && typeof heroOverlayOpacity === "number" && heroOverlayOpacity < 0.25
        ? `首屏叠图蒙层不透明度 ${heroOverlayOpacity} 过低`
        : "",
    ].filter(Boolean);
    checks.push({
      id: "overlay-contrast",
      label: "3. 对比度与叠图可读性",
      status: "fail",
      detail: reasons.join("；"),
    });
  } else if (
    (bestAccentButtonRatio !== null && bestAccentButtonRatio < 4.5) ||
    (fullbleedHero && heroHasImage && typeof heroOverlayOpacity === "number" && heroOverlayOpacity < 0.4)
  ) {
    checks.push({
      id: "overlay-contrast",
      label: "3. 对比度与叠图可读性",
      status: "warn",
      detail: `正文对比度 ${bodyRatio?.toFixed(2) ?? "?"}:1 达标，但强调按钮或满幅叠图蒙层余量偏紧`,
    });
  } else {
    checks.push({
      id: "overlay-contrast",
      label: "3. 对比度与叠图可读性",
      status: "pass",
      detail: `正文对比度 ${bodyRatio?.toFixed(2) ?? "达标"}:1，强调按钮可达 ${bestAccentButtonRatio?.toFixed(2) ?? "达标"}:1，符合 WCAG AA`,
    });
  }

  // 4. 信任证据前 3 屏前置
  const hasDossierTrust =
    dossier.trustSignals.certifications.length > 0 ||
    dossier.trustSignals.factoryMetrics.length > 0 ||
    (dossier.partnerBrands?.length ?? 0) > 0 ||
    (dossier.caseStudies?.length ?? 0) > 0 ||
    dossier.trustSignals.clientRegions.length > 0;
  const blockHasTrustEvidence = (block: CompiledTenantSite["pages"][number]["blocks"][number]): boolean => {
    const props = block.props;
    if (block.blockType === "HeroMetricsBlock") {
      return Array.isArray(props.metrics) && props.metrics.length > 0;
    }
    if (block.blockType === "BrandLogoWallBlock") {
      return (
        (Array.isArray(props.brands) && props.brands.length > 0) ||
        (Array.isArray(props.certifications) && props.certifications.length > 0) ||
        (Array.isArray(props.regions) && props.regions.length > 0)
      );
    }
    if (block.blockType === "FactoryProofGalleryBlock") {
      return (
        (Array.isArray(props.certifications) && props.certifications.length > 0) ||
        (Array.isArray(props.metrics) && props.metrics.length > 0) ||
        (Array.isArray(props.clientRegions) && props.clientRegions.length > 0)
      );
    }
    if (block.blockType === "CaseStudiesBlock" || block.blockType === "TestimonialsBlock") {
      return Array.isArray(props.items) && props.items.length > 0;
    }
    if (block.blockType === "BentoGridBlock" || block.blockType === "FeatureHighlightsBlock") {
      return block.sourceFactRefs.some((ref) => /(?:trust|cert|factory|case|brand|metric)/i.test(ref));
    }
    return false;
  };
  const topThreeSections = home ? home.blocks.slice(0, 3) : [];
  const remainingSections = home ? home.blocks.slice(3) : [];
  const trustInTopThree = topThreeSections.some((section) =>
    flattenPageBlocks([section]).some(blockHasTrustEvidence)
  );
  const trustOnlyBuried =
    !trustInTopThree &&
    remainingSections.some((section) => flattenPageBlocks([section]).some(blockHasTrustEvidence));
  if (!hasDossierTrust) {
    checks.push({
      id: "trust-front-loaded",
      label: "4. 信任证据前 3 屏前置",
      status: "warn",
      detail: "企业档案暂未提供认证、量化产能、合作品牌或案例等信任资产，建议补充",
    });
  } else if (trustInTopThree) {
    checks.push({
      id: "trust-front-loaded",
      label: "4. 信任证据前 3 屏前置",
      status: "pass",
      detail: "首页前 3 个区块内已前置呈现认证、量化指标、合作品牌或工程实证",
    });
  } else {
    checks.push({
      id: "trust-front-loaded",
      label: "4. 信任证据前 3 屏前置",
      status: "fail",
      detail: trustOnlyBuried
        ? "信任证据被埋在首页第 4 屏及以后，未前置至前 3 屏"
        : "档案包含信任资产，但首页前 3 屏未呈现任何可见信任证据",
    });
  }

  // 5. 1–2 次点击资料获取（无资源站记 na 不误杀）
  const dossierResources = dossier.resources ?? [];
  if (dossierResources.length === 0) {
    checks.push({
      id: "resources-reachable",
      label: "5. 1–2 次点击资料获取",
      status: "na",
      detail: "企业档案未收录规格书/型录/CAD/证书等可下载资源，记为不适用（不扣分）",
    });
  } else {
    const navRoutes = new Set(
      (site.navigation[defaultLocale] ?? []).map((item) => normalizeInternalPath(item.href))
    );
    const renderedResourceHrefs = new Set<string>();
    const quickReachResourceHrefs = new Set<string>();
    for (const page of scopedPages) {
      const pageNorm = normalizeInternalPath(page.route);
      const withinTwoClicks =
        page.pageType === "home" ||
        page.pageType === "product-detail" ||
        page.pageType === "category-index" ||
        navRoutes.has(pageNorm);
      for (const block of flattenPageBlocks(page.blocks)) {
        if (block.blockType === "ResourceDownloadsBlock" && Array.isArray(block.props.items)) {
          for (const item of block.props.items) {
            if (item && typeof item === "object" && typeof (item as Record<string, unknown>).href === "string") {
              const norm = normalizeInternalPath((item as Record<string, unknown>).href as string);
              if (!norm) continue;
              renderedResourceHrefs.add(norm);
              if (withinTwoClicks) quickReachResourceHrefs.add(norm);
            }
          }
        }
        for (const key of ["primaryCtaHref", "secondaryCtaHref", "ctaHref"] as const) {
          const val = block.props[key];
          if (typeof val === "string") {
            const norm = normalizeInternalPath(val);
            if (norm) {
              renderedResourceHrefs.add(norm);
              if (withinTwoClicks) quickReachResourceHrefs.add(norm);
            }
          }
        }
      }
    }
    const quickHit = dossierResources.filter((r) => quickReachResourceHrefs.has(normalizeInternalPath(r.href))).length;
    const totalHit = dossierResources.filter((r) => renderedResourceHrefs.has(normalizeInternalPath(r.href))).length;
    if (quickHit === dossierResources.length) {
      checks.push({
        id: "resources-reachable",
        label: "5. 1–2 次点击资料获取",
        status: "pass",
        detail: `档案全部 ${dossierResources.length} 份技术资料均可在首页或一级导航/产品页 1–2 次点击直达`,
      });
    } else if (totalHit > 0) {
      checks.push({
        id: "resources-reachable",
        label: "5. 1–2 次点击资料获取",
        status: "warn",
        detail: `仅 ${quickHit}/${dossierResources.length} 份技术资料支持 1–2 次点击直达（总挂载 ${totalHit}/${dossierResources.length}）`,
      });
    } else {
      checks.push({
        id: "resources-reachable",
        label: "5. 1–2 次点击资料获取",
        status: "fail",
        detail: `档案含 ${dossierResources.length} 份技术资料，但站点未渲染对应下载链接`,
      });
    }
  }

  // 6. 轻量分流 RFQ 漏斗与行动导向 CTA
  const allRfqBlocks = scopedPages.flatMap((page) =>
    flattenPageBlocks(page.blocks)
      .filter((b) => b.blockType === "RfqInquiryFormBlock")
      .map((block) => ({ pageType: page.pageType, block }))
  );
  const homeHasRfq = allRfqBlocks.some((entry) => entry.pageType === "home");
  const rfqSubmitLabels = allRfqBlocks
    .map((entry) => {
      const labels = entry.block.props.formLabels;
      return labels && typeof labels === "object" && typeof (labels as Record<string, unknown>).submitLabel === "string"
        ? ((labels as Record<string, unknown>).submitLabel as string).trim()
        : "";
    })
    .filter(Boolean);
  const weakRfqLabels = rfqSubmitLabels.filter(
    (label) => GENERIC_CTA_LABEL_RE.test(label) || EMPTY_HYPE_PHRASE_RE.test(label)
  );
  const hasChecklist = allRfqBlocks.some(
    (entry) => Array.isArray(entry.block.props.checklistItems) && entry.block.props.checklistItems.length > 0
  );
  if (allRfqBlocks.length === 0) {
    checks.push({
      id: "lightweight-rfq",
      label: "6. 轻量分流 RFQ 与行动导向 CTA",
      status: "fail",
      detail: "站点缺少 RfqInquiryFormBlock 询盘表单入口",
    });
  } else if (weakRfqLabels.length > 0 || ctaWeak) {
    checks.push({
      id: "lightweight-rfq",
      label: "6. 轻量分流 RFQ 与行动导向 CTA",
      status: "fail",
      detail: `检出空泛转化按钮文案（${[...weakRfqLabels, ...(ctaWeak && primaryCtaLabel ? [primaryCtaLabel] : [])].join(" / ") || "空"}），应改为行动导向文案`,
    });
  } else if (!homeHasRfq || !hasChecklist) {
    checks.push({
      id: "lightweight-rfq",
      label: "6. 轻量分流 RFQ 与行动导向 CTA",
      status: "warn",
      detail: !homeHasRfq
        ? "询盘表单仅在内页出现，建议首页底部内嵌轻量分流 RFQ"
        : "询盘表单缺少采购需求清单引导项（checklistItems）",
    });
  } else {
    checks.push({
      id: "lightweight-rfq",
      label: "6. 轻量分流 RFQ 与行动导向 CTA",
      status: "pass",
      detail: `首页内置分流 RFQ 表单且按钮采用行动导向文案（${rfqSubmitLabels[0] ?? primaryCtaLabel}）`,
    });
  }

  // 7. 视觉隐喻同源统一
  const productPhotos = dossier.products.flatMap((p) => p.mediaAssets);
  const allMedia = [
    ...(dossier.heroMedia ? [dossier.heroMedia] : []),
    ...(dossier.factoryMedia ?? []),
    ...productPhotos,
    ...(dossier.caseStudies ?? []).flatMap((c) => (c.image ? [c.image] : [])),
    ...(dossier.stories ?? []).flatMap((s) => (s.image ? [s.image] : [])),
  ];
  const badEvidenceCount = productPhotos.filter(
    (asset) =>
      /\.svg(?:[?#]|$)/i.test(asset.path) ||
      STOCK_MEDIA_URL_RE.test(asset.path) ||
      resolveMediaProvenance(asset) === "generated"
  ).length;
  const nonRealRatio =
    allMedia.length > 0
      ? allMedia.filter(
          (asset) =>
            /\.svg(?:[?#]|$)/i.test(asset.path) ||
            STOCK_MEDIA_URL_RE.test(asset.path) ||
            resolveMediaProvenance(asset) === "generated"
        ).length / allMedia.length
      : 1;
  const productRoles = new Set(
    productPhotos
      .filter(isVerifiedRealPhoto)
      .map((m) => m.mediaRole)
      .filter((role): role is NonNullable<typeof role> => role === "cutout" || role === "scene")
  );
  const primaryRatios = dossier.products
    .map((p) => p.mediaAssets.find(isVerifiedRealPhoto))
    .filter((m): m is NonNullable<typeof m> => Boolean(m && m.width > 0 && m.height > 0))
    .map((m) => m.width / m.height);
  const ratioSpread =
    primaryRatios.length >= 2
      ? Math.max(...primaryRatios) / Math.min(...primaryRatios)
      : 1;
  const unifiedFrame =
    tokens.mediaFrame === "framed-border" || tokens.mediaFrame === "studio-cutout";
  if (allMedia.length === 0 || badEvidenceCount > 0 || nonRealRatio > 0.25) {
    checks.push({
      id: "visual-metaphor-unity",
      label: "7. 视觉隐喻同源统一",
      status: "fail",
      detail:
        allMedia.length === 0
          ? "缺少已核验实拍素材，无法建立一致的制造工艺视觉质感"
          : `产品实拍中混入 ${badEvidenceCount} 张 SVG/生成/图库素材（全站非实拍占比 ${Math.round(nonRealRatio * 100)}%）`,
    });
  } else if ((productRoles.size > 1 && !unifiedFrame) || ratioSpread > 2.2) {
    checks.push({
      id: "visual-metaphor-unity",
      label: "7. 视觉隐喻同源统一",
      status: "warn",
      detail:
        productRoles.size > 1 && !unifiedFrame
          ? "产品图混用白底抠图与实景照片且未启用统一画框（studio-cutout/framed-border）"
          : `产品主图纵横比离散度过高（${ratioSpread.toFixed(2)}x），建议统一裁切画幅`,
    });
  } else {
    checks.push({
      id: "visual-metaphor-unity",
      label: "7. 视觉隐喻同源统一",
      status: "pass",
      detail: `全站 ${allMedia.length} 份核心视觉资产同源度高、无图库/SVG 拼贴污染`,
    });
  }

  // 8. 移动端展会体验就绪度
  const navItems = site.navigation[defaultLocale] ?? [];
  const hasDirectContactNav = navItems.some((item) => /contact|rfq|quote|inquiry/i.test(item.href));
  const headlineTooLongForMobile = headline.length > 140;
  const headlineTightForMobile = headline.length > 95;
  if (!hero || heroIndex !== 0 || !primaryCtaLabel || !primaryCtaHref || headlineTooLongForMobile) {
    const reasons = [
      !hero ? "首页缺少首屏模块" : "",
      hero && heroIndex !== 0 ? "Hero 未置于首页首位，移动端首屏首折无法立刻呈现 CTA" : "",
      hero && (!primaryCtaLabel || !primaryCtaHref) ? "首屏缺少主 CTA 按钮" : "",
      headlineTooLongForMobile ? `首屏标题长达 ${headline.length} 字符，易将移动端 CTA 挤出 812px 首折` : "",
    ].filter(Boolean);
    checks.push({
      id: "mobile-exhibition-readiness",
      label: "8. 移动端展会体验就绪度",
      status: "fail",
      detail: reasons.join("；"),
    });
  } else if (navItems.length > 7 || headlineTightForMobile || (!hasDirectContactNav && !homeHasRfq)) {
    const reasons = [
      navItems.length > 7 ? `顶栏导航共 ${navItems.length} 项（建议 <= 7 项便于移动端快速操作）` : "",
      headlineTightForMobile ? `首屏标题偏长（${headline.length} 字符），建议控制在 95 字符内` : "",
      !hasDirectContactNav && !homeHasRfq ? "导航与首页缺少直达报价/联系入口" : "",
    ].filter(Boolean);
    checks.push({
      id: "mobile-exhibition-readiness",
      label: "8. 移动端展会体验就绪度",
      status: "warn",
      detail: reasons.join("；"),
    });
  } else {
    checks.push({
      id: "mobile-exhibition-readiness",
      label: "8. 移动端展会体验就绪度",
      status: "pass",
      detail: `首屏置顶且主 CTA 直达（${primaryCtaHref}），顶栏 ${navItems.length} 项精简适配展会移动端浏览`,
    });
  }

  const applicable = checks.filter((c) => c.status !== "na");
  const credit = applicable.reduce(
    (sum, item) => sum + (item.status === "pass" ? 1 : item.status === "warn" ? 0.5 : 0),
    0
  );
  const totalScore = applicable.length > 0 ? Math.round((credit / applicable.length) * 100) : 100;

  return {
    score: Math.max(0, Math.min(100, totalScore)),
    maxScore: 100,
    checks,
  };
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
