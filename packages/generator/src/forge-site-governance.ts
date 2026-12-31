/**
 * @file 路线 B 独立站三大定死建站约束与全站规划治理引擎
 * @description 统一定义并校验三条不可妥协的建站红线：
 * 1) 首页第一块强制为交互式多图轮播图（`hero-carousel`）；
 * 2) 整站同语种内任意图片重复次数受控（同页最多 1 次，全站场景/编辑图最多 2 次，产品图严禁跨内页与关联产品刷屏）；
 * 3) 全站各业务板块按“一页一使命”矩阵有计划呈现，杜绝每页千篇一律堆砌表单、流程条、PDF 卡片与案例区。
 * 本模块同时驱动 AGT-04（规划与 `DESIGN.md`）、AGT-05（Wave C 并行批次提示词）与 AGT-06（确定性浏览器/静态产物验收门禁）。
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { isVerifiedRealPhoto, type EnterpriseDossier } from "@siteforge/contracts";

/** 首页第一块强制锁定为交互式多图轮播图。 */
export const FORGE_LOCKED_HOME_HERO_CAROUSEL = true;
/** 首页轮播图最少帧数。 */
export const FORGE_CAROUSEL_MIN_SLIDES = 2;
/** 首页轮播图最多帧数。 */
export const FORGE_CAROUSEL_MAX_SLIDES = 4;
/** 同一页面内单张规范化图片资产最多出现次数（零同页重复）。 */
export const FORGE_MAX_IMAGE_USES_PER_PAGE = 1;
/** 同一语种整站内单张非产品场景/厂景/轮播图最多出现次数。 */
export const FORGE_MAX_IMAGE_USES_PER_LOCALE = 2;
/** 首页最多允许出现的完整询盘表单数量。 */
export const FORGE_MAX_HOME_INQUIRY_FORMS = 1;

/** 全站标准化业务板块标识（用于 `DESIGN.md` 规划矩阵与 `data-sf-section` 确定性核验）。 */
export type ForgeCanonicalSectionId =
  | "hero-carousel"
  | "metrics-strip"
  | "product-showcase"
  | "operating-conditions"
  | "case-studies"
  | "process-timeline"
  | "factory-strength"
  | "certifications-compliance"
  | "resource-downloads"
  | "faq-accordion"
  | "inquiry-form"
  | "category-catalog"
  | "product-detail-workbench"
  | "contact-channels";

/** 单帧首页轮播图的素材与叙事分配。 */
export interface ForgeCarouselSlideAssignment {
  index: number;
  imagePath?: string;
  theme: "flagship-positioning" | "core-series" | "manufacturing-quality";
  label: string;
}

/** 单个页面路由的使命、独占板块、禁止重复板块与可用场景图配额。 */
export interface ForgePageAllocationEntry {
  routeKey: string;
  routePattern: string;
  pageTitleHint: string;
  mission: string;
  ownedSections: ForgeCanonicalSectionId[];
  forbiddenSections: ForgeCanonicalSectionId[];
  allowInquiryForm: boolean;
  maxInquiryForms: number;
  assignedSceneImages: string[];
}

/** 整站确定性板块与图片配额治理规划。 */
export interface ForgeSiteGovernancePlan {
  heroCarouselSlides: ForgeCarouselSlideAssignment[];
  pages: ForgePageAllocationEntry[];
  sceneImageBudget: Record<string, string[]>;
  singletonOwners: Partial<Record<ForgeCanonicalSectionId, string>>;
}

/** 首页首块轮播图实时 DOM 与点击交互检测快照。 */
export interface HomeHeroCarouselSnapshot {
  firstSectionIsCarousel: boolean;
  slideCount: number;
  hasInteractiveControls: boolean;
  activeSlideChangedAfterClick: boolean;
  firstSlideVisible: boolean;
  duplicateSlideImageKeys: string[];
  firstSectionTag?: string;
}

/** 单页渲染图片清单，用于同页去重与跨页最多 2 次复现审计。 */
export interface PageImageAuditRecord {
  route: string;
  locale: string;
  isProductDetail: boolean;
  productSlug?: string;
  imageSrcs: string[];
}

/** 单页板块与表单分布采样记录，用于全站有计划呈现审计。 */
export interface PageSectionAuditRecord {
  route: string;
  locale: string;
  pageKind: "home" | "category" | "product-detail" | "about" | "contact" | "custom";
  sectionIds: string[];
  inquiryFormCount: number;
  categorySwitcherCount: number;
  detectedSignals?: {
    hasProcessTimeline?: boolean;
    hasCaseStudies?: boolean;
    hasResourceDownloadSection?: boolean;
    hasMetricsStrip?: boolean;
    hasProductShowcase?: boolean;
    hasHeroCarousel?: boolean;
  };
}

/** 供规划矩阵消费的自定义频道精简描述。 */
export interface ForgeCustomPageSummary {
  slug: string;
  title?: { zh?: string; en?: string };
  sections?: string[];
}

const SOLUTIONS_INTENT_RE =
  /(?:solution|application|industr|case|scenario|project|sector|field|方案|应用|工况|案例|行业)/i;
const QUALITY_OEM_INTENT_RE =
  /(?:quality|oem|odm|manufactur|process|cert|compliance|inspection|calibration|resource|download|质检|品控|认证|定制|工艺|制造|资料|下载)/i;

const DERIVED_VARIANT_SUFFIX_RE =
  /-[a-f0-9]{8}-(?:scene|stage-alpha|stage|contain|cover|thumb|card|hero)\.(?:webp|avif|jpe?g|png)$/i;
const SIMPLE_MEDIA_EXT_RE = /\.(?:jpe?g|png|webp|avif|gif)$/i;

/** 构建从派生 WebP/AVIF 路径到原始规范化素材路径的映射表。 */
function buildDerivedToCanonicalMap(dossier?: EnterpriseDossier): Map<string, string> {
  const map = new Map<string, string>();
  if (!dossier) return map;
  const register = (asset?: {
    path?: string;
    derivedWebpPath?: string;
    derivedAvifPath?: string;
  }) => {
    if (!asset?.path) return;
    const canonical = stripPathPrefixAndQuery(asset.path, "");
    if (!canonical) return;
    map.set(canonical, canonical);
    if (asset.derivedWebpPath) {
      const w = stripPathPrefixAndQuery(asset.derivedWebpPath, "");
      if (w) map.set(w, canonical);
    }
    if (asset.derivedAvifPath) {
      const a = stripPathPrefixAndQuery(asset.derivedAvifPath, "");
      if (a) map.set(a, canonical);
    }
  };
  register(dossier.heroMedia);
  for (const m of dossier.factoryMedia ?? []) register(m);
  for (const p of dossier.products) {
    for (const m of p.mediaAssets) register(m);
  }
  for (const c of dossier.caseStudies ?? []) register(c.image);
  for (const s of dossier.stories ?? []) register(s.image);
  return map;
}

/** 剥离 URL 域名、查询串、哈希与可选预览 base 前缀，输出小写路径。 */
function stripPathPrefixAndQuery(rawSrc: string, basePath = ""): string {
  const trimmed = rawSrc.trim();
  if (!trimmed || trimmed.startsWith("data:") || trimmed.startsWith("blob:")) return "";
  let pathOnly = trimmed;
  if (/^https?:\/\//i.test(pathOnly)) {
    try {
      pathOnly = new URL(pathOnly).pathname;
    } catch {
      return "";
    }
  }
  pathOnly = pathOnly.split(/[?#]/, 1)[0] ?? "";
  try {
    pathOnly = decodeURIComponent(pathOnly);
  } catch {
    // 保留原始路径
  }
  const cleanBase = basePath.replace(/\/+$/, "");
  if (cleanBase && pathOnly.startsWith(`${cleanBase}/`)) {
    pathOnly = pathOnly.slice(cleanBase.length);
  }
  const mediaIdx = pathOnly.toLowerCase().indexOf("/media/");
  if (mediaIdx >= 0) {
    pathOnly = pathOnly.slice(mediaIdx);
  }
  return pathOnly.toLowerCase();
}

/**
 * 将任意渲染出的图片地址（含预览前缀或 `/media/derived/*.webp|avif` 派生图）归一化为唯一规范资产键，
 * 避免同一张素材的 AVIF / WebP / 原图被错算成不同图片。
 */
export function normalizeCanonicalMediaAssetKey(
  rawSrc: string,
  basePath = "",
  dossier?: EnterpriseDossier
): string | null {
  const normalized = stripPathPrefixAndQuery(rawSrc, basePath);
  if (!normalized || !normalized.startsWith("/media/")) return null;
  if (normalized.endsWith(".svg")) return null;

  const derivedMap = buildDerivedToCanonicalMap(dossier);
  const direct = derivedMap.get(normalized);
  if (direct) return direct;

  if (normalized.startsWith("/media/derived/")) {
    const fileName = normalized.slice("/media/derived/".length);
    const strippedStem = fileName.replace(DERIVED_VARIANT_SUFFIX_RE, "");
    for (const canonical of new Set(derivedMap.values())) {
      const baseStem = canonical
        .replace(/^\/media\//, "")
        .replace(SIMPLE_MEDIA_EXT_RE, "");
      if (baseStem && (strippedStem === baseStem || strippedStem.startsWith(`${baseStem}-`))) {
        return canonical;
      }
    }
    return `/media/${strippedStem}`;
  }

  return normalized;
}

/** 收集企业档案中全部去重后的已核验非产品场景/厂景/首屏素材路径。 */
function collectUniqueSceneMediaPaths(dossier: EnterpriseDossier): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  const push = (asset?: EnterpriseDossier["heroMedia"]) => {
    if (!asset?.path || !asset.path.startsWith("/media/")) return;
    if (!isVerifiedRealPhoto(asset)) return;
    const key = normalizeCanonicalMediaAssetKey(asset.path, "", dossier) ?? asset.path.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    result.push(asset.path);
  };
  push(dossier.heroMedia);
  for (const m of dossier.factoryMedia ?? []) push(m);
  for (const c of dossier.caseStudies ?? []) push(c.image);
  for (const s of dossier.stories ?? []) push(s.image);
  return result;
}

/** 为首页轮播图及各业务页面确定性生成板块归属矩阵与最多 2 次图片配额表。 */
export function buildForgeSiteGovernancePlan(
  dossier: EnterpriseDossier,
  customPages: readonly ForgeCustomPageSummary[] = []
): ForgeSiteGovernancePlan {
  const scenePaths = collectUniqueSceneMediaPaths(dossier);
  const sceneUsage = new Map<string, string[]>();
  const recordSceneUse = (path: string, slotLabel: string): boolean => {
    const list = sceneUsage.get(path) ?? [];
    if (list.length >= FORGE_MAX_IMAGE_USES_PER_LOCALE) return false;
    list.push(slotLabel);
    sceneUsage.set(path, list);
    return true;
  };

  // 1. 首页第一块强制轮播图分配（2–3 帧，每帧使用不同图片；不足 2 张厂景时第 2 帧改用结构化工程排版或独立代表图，严禁同图重复）
  const targetSlideCount = scenePaths.length >= 3 ? 3 : 2;
  const slideDefs: Array<{
    theme: ForgeCarouselSlideAssignment["theme"];
    label: string;
  }> = [
    { theme: "flagship-positioning", label: "第 1 帧：品牌核心定位与源头制造实力" },
    { theme: "core-series", label: "第 2 帧：主力产品矩阵与精密工程参数" },
    { theme: "manufacturing-quality", label: "第 3 帧：制造产线、检测标定与国际合规认证" },
  ];

  const usedOnHome = new Set<string>();
  const heroCarouselSlides: ForgeCarouselSlideAssignment[] = [];
  for (let i = 0; i < targetSlideCount; i += 1) {
    const def = slideDefs[i] ?? slideDefs[0];
    const candidate = scenePaths[i];
    if (candidate && !usedOnHome.has(candidate) && recordSceneUse(candidate, `home:hero-carousel-slide-${i + 1}`)) {
      usedOnHome.add(candidate);
      heroCarouselSlides.push({ index: i, imagePath: candidate, theme: def.theme, label: def.label });
    } else {
      heroCarouselSlides.push({ index: i, theme: def.theme, label: def.label });
    }
  }

  // 若存在尚未在首页轮播用过的剩余厂景图，分配 1 张给首页下方场景/实力模块（确保同页零重复）
  const homeAssignedImages = heroCarouselSlides
    .map((s) => s.imagePath)
    .filter((p): p is string => Boolean(p));
  for (const path of scenePaths) {
    if (usedOnHome.has(path)) continue;
    if (recordSceneUse(path, "home:below-fold-scene")) {
      usedOnHome.add(path);
      homeAssignedImages.push(path);
      break;
    }
  }

  // 2. 识别专属频道角色（Solutions/应用案例页 vs Quality/OEM/流程资料页）
  let solutionsCustomSlug: string | undefined;
  let qualityOemCustomSlug: string | undefined;
  for (const cp of customPages) {
    const corpus = `${cp.slug} ${cp.title?.en ?? ""} ${cp.title?.zh ?? ""} ${(cp.sections ?? []).join(" ")}`;
    if (!qualityOemCustomSlug && QUALITY_OEM_INTENT_RE.test(corpus)) {
      qualityOemCustomSlug = cp.slug;
    } else if (!solutionsCustomSlug && SOLUTIONS_INTENT_RE.test(corpus)) {
      solutionsCustomSlug = cp.slug;
    }
  }

  const singletonOwners: Partial<Record<ForgeCanonicalSectionId, string>> = {
    "hero-carousel": "home",
    "metrics-strip": "home",
    "product-showcase": "home",
    "case-studies": solutionsCustomSlug ? `custom:${solutionsCustomSlug}` : "home",
    "process-timeline": qualityOemCustomSlug ? `custom:${qualityOemCustomSlug}` : "about",
    "certifications-compliance": qualityOemCustomSlug ? `custom:${qualityOemCustomSlug}` : "about",
    "resource-downloads": qualityOemCustomSlug ? `custom:${qualityOemCustomSlug}` : "home",
    "factory-strength": "about",
  };

  /** 为指定非首页页面分配尚未用满 2 次的场景图（同页绝不重复，整站 <= 2 次）。 */
  const pickImagesForPage = (routeKey: string, maxCount: number, preferReverse = false): string[] => {
    const picked: string[] = [];
    const pool = preferReverse ? [...scenePaths].reverse() : [...scenePaths];
    for (const path of pool) {
      if (picked.length >= maxCount) break;
      const used = sceneUsage.get(path) ?? [];
      if (used.length >= FORGE_MAX_IMAGE_USES_PER_LOCALE) continue;
      if (used.some((entry) => entry.startsWith(`${routeKey}:`))) continue;
      if (recordSceneUse(path, `${routeKey}:visual`)) {
        picked.push(path);
      }
    }
    return picked;
  };

  // 3. 构造各页面独占板块与禁止重复清单
  const pages: ForgePageAllocationEntry[] = [];

  const homeOwned: ForgeCanonicalSectionId[] = [
    "hero-carousel",
    "metrics-strip",
    "product-showcase",
    ...(solutionsCustomSlug ? (["operating-conditions"] as const) : (["operating-conditions", "case-studies"] as const)),
    ...(!qualityOemCustomSlug ? (["resource-downloads"] as const) : []),
    "faq-accordion",
    "inquiry-form",
  ];
  const homeForbidden: ForgeCanonicalSectionId[] = [
    "process-timeline",
    "factory-strength",
    "certifications-compliance",
    ...(solutionsCustomSlug ? (["case-studies"] as const) : []),
    ...(qualityOemCustomSlug ? (["resource-downloads"] as const) : []),
  ];
  pages.push({
    routeKey: "home",
    routePattern: "/[locale]/",
    pageTitleHint: "首页（品牌总览与快速路由枢纽）",
    mission:
      "第一块强制为多图交互轮播图；下方依次呈现核验指标条、产品选型中心、工况引流、采购 FAQ 与页尾唯一 1 个询盘带（严禁首屏与页尾双表单，严禁复贴 OEM 流程条或整套厂房画廊）。",
    ownedSections: homeOwned,
    forbiddenSections: homeForbidden,
    allowInquiryForm: true,
    maxInquiryForms: FORGE_MAX_HOME_INQUIRY_FORMS,
    assignedSceneImages: homeAssignedImages,
  });

  // 专属频道页
  for (const cp of customPages) {
    const routeKey = `custom:${cp.slug}`;
    const titleHint = cp.title?.zh || cp.title?.en || cp.slug;
    if (cp.slug === solutionsCustomSlug) {
      pages.push({
        routeKey,
        routePattern: `/[locale]/${cp.slug}/`,
        pageTitleHint: `${titleHint}（行业工况与标杆案例专区）`,
        mission:
          "深度呈现行业工况匹配矩阵与交互式主从案例档案柜（CaseStudyDossier），底部用紧凑 CTA 引导至联系页（严禁复贴完整询盘表单、OEM 流程条、PDF 资料卡片墙与大数字条）。",
        ownedSections: ["operating-conditions", "case-studies"],
        forbiddenSections: [
          "hero-carousel",
          "metrics-strip",
          "product-showcase",
          "process-timeline",
          "factory-strength",
          "certifications-compliance",
          "resource-downloads",
          "faq-accordion",
          "inquiry-form",
        ],
        allowInquiryForm: false,
        maxInquiryForms: 0,
        assignedSceneImages: pickImagesForPage(routeKey, 1, true),
      });
    } else if (cp.slug === qualityOemCustomSlug) {
      pages.push({
        routeKey,
        routePattern: `/[locale]/${cp.slug}/`,
        pageTitleHint: `${titleHint}（OEM/质检流程、认证合规与资料下载中心）`,
        mission:
          "独占呈现无框顶线编号制造/OEM 流程步进条（01/02/03）、合规认证矩阵与 Master Catalog/技术手册下载中心，底部用紧凑 CTA 引导至联系页（严禁复贴完整询盘表单、产品选型中心与案例柜）。",
        ownedSections: ["process-timeline", "certifications-compliance", "resource-downloads"],
        forbiddenSections: [
          "hero-carousel",
          "metrics-strip",
          "product-showcase",
          "case-studies",
          "factory-strength",
          "faq-accordion",
          "inquiry-form",
        ],
        allowInquiryForm: false,
        maxInquiryForms: 0,
        assignedSceneImages: pickImagesForPage(routeKey, 1, false),
      });
    } else {
      pages.push({
        routeKey,
        routePattern: `/[locale]/${cp.slug}/`,
        pageTitleHint: `${titleHint}（专项能力频道）`,
        mission:
          "围绕本频道专属主题展开差异化图文与技术要点，底部用紧凑 CTA 引导至联系页（严禁复贴首页大数字条、OEM 流程条、案例柜、PDF 下载墙与完整询盘表单）。",
        ownedSections: [],
        forbiddenSections: [
          "hero-carousel",
          "metrics-strip",
          "product-showcase",
          "case-studies",
          "process-timeline",
          "resource-downloads",
          "inquiry-form",
        ],
        allowInquiryForm: false,
        maxInquiryForms: 0,
        assignedSceneImages: pickImagesForPage(routeKey, 1, false),
      });
    }
  }

  // 分类页
  pages.push({
    routeKey: "category",
    routePattern: "/[locale]/categories/[slug]/",
    pageTitleHint: "产品分类目录页",
    mission:
      "聚焦该系列全部型号的筛选与防裁切产品卡片（页面内仅保留 1 组系列切换胶囊，严禁重复渲染两组系列标签）；底部仅放紧凑 CTA 横幅跳转联系页（严禁复贴厂房图、流程条、PDF 卡片墙、大数字条与完整表单）。",
    ownedSections: ["category-catalog"],
    forbiddenSections: [
      "hero-carousel",
      "metrics-strip",
      "product-showcase",
      "case-studies",
      "process-timeline",
      "factory-strength",
      "certifications-compliance",
      "resource-downloads",
      "faq-accordion",
      "inquiry-form",
    ],
    allowInquiryForm: false,
    maxInquiryForms: 0,
    assignedSceneImages: [],
  });

  // 产品详情页
  pages.push({
    routeKey: "product-detail",
    routePattern: "/[locale]/products/[slug]/",
    pageTitleHint: "单品工程规格工作台",
    mission:
      "呈现本型号完整无裁切产品图、参数矩阵、单品专属 FAQ（仅当 product.faqs 非空）与右侧吸顶单品轻询盘表单；文末「同系列其他型号」必须采用纯规格对比文字链接表（严禁渲染其他产品的缩略图造成跨页刷屏）。",
    ownedSections: ["product-detail-workbench", "faq-accordion", "inquiry-form"],
    forbiddenSections: [
      "hero-carousel",
      "metrics-strip",
      "product-showcase",
      "case-studies",
      "process-timeline",
      "factory-strength",
      "resource-downloads",
    ],
    allowInquiryForm: true,
    maxInquiryForms: 1,
    assignedSceneImages: [],
  });

  // 关于我们页
  const aboutOwned: ForgeCanonicalSectionId[] = [
    "factory-strength",
    ...(!qualityOemCustomSlug ? (["process-timeline", "certifications-compliance"] as const) : []),
  ];
  const aboutForbidden: ForgeCanonicalSectionId[] = [
    "hero-carousel",
    "metrics-strip",
    "product-showcase",
    "case-studies",
    "resource-downloads",
    "faq-accordion",
    "inquiry-form",
    ...(qualityOemCustomSlug ? (["process-timeline", "certifications-compliance"] as const) : []),
  ];
  pages.push({
    routeKey: "about",
    routePattern: "/[locale]/about/",
    pageTitleHint: "关于我们与制造基地实力页",
    mission:
      "以 50/50 厂房实拍叙事呈现企业沿革、研发产能、出口区域与合作品牌，底部用紧凑 CTA 横幅引导至联系页（严禁复贴首页大数字条、案例柜、PDF 卡片墙与完整询盘表单）。",
    ownedSections: aboutOwned,
    forbiddenSections: aboutForbidden,
    allowInquiryForm: false,
    maxInquiryForms: 0,
    assignedSceneImages: pickImagesForPage("about", 2, false),
  });

  // 联系与报价页
  pages.push({
    routeKey: "contact",
    routePattern: "/[locale]/contact/",
    pageTitleHint: "专属询盘与工程直联页",
    mission:
      "桌面 1.25fr : 1fr 首屏直达全功能分流 InquiryForm（支持 ?intent= 与自定义多语图纸上传）+ 右侧真实直联通道与地址（严禁复贴厂房图、大数字条、流程条、PDF 卡片墙与案例柜）。",
    ownedSections: ["contact-channels", "inquiry-form"],
    forbiddenSections: [
      "hero-carousel",
      "metrics-strip",
      "product-showcase",
      "case-studies",
      "process-timeline",
      "factory-strength",
      "certifications-compliance",
      "resource-downloads",
      "faq-accordion",
    ],
    allowInquiryForm: true,
    maxInquiryForms: 1,
    assignedSceneImages: [],
  });

  const sceneImageBudget: Record<string, string[]> = {};
  for (const [path, uses] of sceneUsage.entries()) {
    sceneImageBudget[path] = uses;
  }

  return {
    heroCarouselSlides,
    pages,
    sceneImageBudget,
    singletonOwners,
  };
}

/** 将整站三大定死约束与板块/图片配额矩阵渲染为精炼 Markdown，直接写入工作区 `DESIGN.md`。 */
export function renderForgeGovernanceMarkdown(governance: ForgeSiteGovernancePlan): string {
  const slideLines = governance.heroCarouselSlides.map((s) =>
    `- Slide ${s.index + 1} (${s.theme}): ${s.imagePath ? `\`${s.imagePath}\`` : "Typographic/spec showcase slide (no recycled photo)"} — ${s.label}`
  );

  const matrixLines = governance.pages.map((p) => {
    const owned = p.ownedSections.length ? p.ownedSections.map((s) => `\`${s}\``).join(", ") : "custom narrative only";
    const forbidden = p.forbiddenSections.slice(0, 7).map((s) => `\`${s}\``).join(", ");
    const imgs = p.assignedSceneImages.length
      ? p.assignedSceneImages.map((i) => `\`${i}\``).join(", ")
      : "NONE (0 recycled scene/factory photos)";
    const formRule = p.allowInquiryForm
      ? `<= ${p.maxInquiryForms} \`<form>\``
      : "0 `<form>` (use compact CTA link to `/{locale}/contact`)";
    return `- **\`${p.routePattern}\`** (${p.pageTitleHint}): **OWNED** [${owned}] | **FORBIDDEN** [${forbidden}] | **Forms**: ${formRule} | **Allowed Scene Photos**: ${imgs}`;
  });

  return [
    "### HARD LOCKED RULE 1 — Homepage Section #1 MUST Be an Interactive Hero Carousel",
    "- The very first `<section data-sf-section=\"hero-carousel\">` inside `<main>` on `/[locale]/` MUST render an interactive multi-slide Hero Carousel (`HeroCarousel` client component exported from `src/components/ProductShowcaseTabs.tsx`, `>= 2` slides, `aria-roledescription=\"carousel\"`, `data-sf-carousel=\"hero\"`, each slide marked `data-sf-slide=\"0|1|2\"` & `data-sf-slide-active=\"true|false\"`).",
    "- Include visible Prev/Next buttons + clickable slide dots/thumbnail tabs (`min-width: 44px; min-height: 44px`), keyboard Left/Right support, hover/focus pause, `prefers-reduced-motion` auto-stop, and immediate `opacity: 1` LCP visibility on Slide 1.",
    ...slideLines,
    "",
    "### HARD LOCKED RULE 2 — Strict Image Reuse Cap (<= 1 per page, <= 2 across locale)",
    "- **Intra-page (`<= 1`)**: NEVER render the same image twice on any single page (Hero Carousel slides MUST all use distinct images; Home below-fold MUST NEVER reuse any Hero Carousel image).",
    "- **Site-wide scene/factory images (`<= 2` per locale)**: Each page may ONLY use the scene/factory images explicitly assigned to it in the matrix below; NEVER spray all factory photos onto every inner page.",
    "- **Product images**: Render each product's photo ONLY on its own `/products/[slug]`, its own `/categories/[slug]`, and (if featured) Homepage `ProductShowcaseTabs`. NEVER render sibling product thumbnails in \"Related / More Models\" on `/products/[slug]` (use clean SKU spec text-link rows instead), and NEVER recycle product photos on About / Solutions / Quality-OEM / Contact.",
    "",
    "### HARD LOCKED RULE 3 — Planned Site-Wide Section Matrix (No Copy-Paste Boilerplate Across Pages)",
    "- Every top-level `<section>` on EVERY page MUST declare its canonical `data-sf-section=\"<id>\"`. Render each major module ONLY on its planned owner page(s) — NEVER duplicate Forms, Process Timelines, Case Studies, Metrics Bars, or PDF Download Cards across every page:",
    ...matrixLines,
    "- Category pages (`/categories/[slug]`) MUST render strictly ONE series switcher bar (never duplicate category pill strips).",
    "- Footer (`SiteFooter`) may keep concise text links to `dossier.resources` PDFs for global reachability without duplicating the full `resource-downloads` card wall.",
  ].join("\n");
}

/** 为 Wave C 并行页面批次裁切出本批专属的板块归属与可用场景图硬约束，确保并行写作零撞图、零跨页重复板块。 */
export function renderBatchGovernanceSlice(
  governance: ForgeSiteGovernancePlan,
  routeKeys: readonly string[]
): string {
  const matched = governance.pages.filter((p) => routeKeys.includes(p.routeKey));
  if (matched.length === 0) return "";

  const lines: string[] = [
    "【本批定死红线（跨页零撞图 & 有计划板块呈现，违者自动退回返工）】",
  ];
  for (const p of matched) {
    lines.push(
      `- 路由 \`${p.routePattern}\`（${p.pageTitleHint}）：${p.mission}`,
      `  • 允许/专属板块（\`data-sf-section\`）：${p.ownedSections.length ? p.ownedSections.join(", ") : "仅本频道专属图文"}`,
      `  • 严禁重复板块（绝对不要在此页渲染）：${p.forbiddenSections.join(", ")}`,
      `  • 表单上限：${p.allowInquiryForm ? `最多 ${p.maxInquiryForms} 个 <form>` : "0 个 <form>（底部仅用紧凑 CTA 链接跳往 /contact）"}`,
      `  • 本页允许使用的场景/厂景图（每图同页最多 1 次，严禁挪用其他页配额）：${p.assignedSceneImages.length ? p.assignedSceneImages.join(", ") : "无（严禁复贴厂房/场景图）"}`
    );
  }
  if (routeKeys.includes("home")) {
    lines.push(
      `- 首页第 1 块强制轮播图分配（${governance.heroCarouselSlides.length} 帧，互不撞图）：${governance.heroCarouselSlides
        .map((s) => `帧${s.index + 1}=${s.imagePath ?? "纯排版工程展板"}`)
        .join(" | ")}`
    );
  }
  return lines.join("\n");
}

/**
 * 确定性门禁 1：校验首页第一块是否为真实可交互的多图轮播图。
 * 阻断静态非轮播 Hero、单帧伪轮播、点击无切换与轮播帧内重复用图。
 */
export function evaluateHomeHeroCarousel(snapshot: HomeHeroCarouselSnapshot): string[] {
  const issues: string[] = [];
  if (!snapshot.firstSectionIsCarousel) {
    issues.push(
      `首页第一块必须为交互式轮播图（Hero Carousel），当前首块${snapshot.firstSectionTag ? `（${snapshot.firstSectionTag}）` : ""}未检测到轮播容器（aria-roledescription="carousel" 或 data-sf-section="hero-carousel"）`
    );
    return issues;
  }
  if (snapshot.slideCount < FORGE_CAROUSEL_MIN_SLIDES) {
    issues.push(
      `首页首块轮播图帧数不足（实测 ${snapshot.slideCount} 帧，至少需要 ${FORGE_CAROUSEL_MIN_SLIDES} 帧）`
    );
  }
  if (!snapshot.hasInteractiveControls) {
    issues.push("首页首块轮播图缺少可点击切换控件（上一帧/下一帧按钮或分页指示点/缩略导轨）");
  } else if (snapshot.slideCount >= FORGE_CAROUSEL_MIN_SLIDES && !snapshot.activeSlideChangedAfterClick) {
    issues.push("首页首块轮播图点击切换控件后未发生真实帧切换，请检查客户端交互状态");
  }
  if (!snapshot.firstSlideVisible) {
    issues.push("首页首块轮播图第 1 帧初始不可见（须立即以 opacity: 1 渲染，保障 LCP）");
  }
  if (snapshot.duplicateSlideImageKeys.length > 0) {
    issues.push(
      `首页轮播图不同帧重复使用了同一张图片（${snapshot.duplicateSlideImageKeys.slice(0, 3).join(", ")}），每帧必须使用不同素材`
    );
  }
  return issues;
}

/** 构建产品规范图片键 → 归属产品 slug 集合与产品自有图片数映射。 */
function buildProductMediaOwnership(dossier?: EnterpriseDossier): {
  ownersByAssetKey: Map<string, Set<string>>;
  photoCountByProductSlug: Map<string, number>;
} {
  const ownersByAssetKey = new Map<string, Set<string>>();
  const photoCountByProductSlug = new Map<string, number>();
  if (!dossier) return { ownersByAssetKey, photoCountByProductSlug };

  for (const product of dossier.products) {
    const distinctKeys = new Set<string>();
    for (const asset of product.mediaAssets) {
      const key = normalizeCanonicalMediaAssetKey(asset.path, "", dossier);
      if (!key) continue;
      distinctKeys.add(key);
      const owners = ownersByAssetKey.get(key) ?? new Set<string>();
      owners.add(product.slug);
      ownersByAssetKey.set(key, owners);
    }
    photoCountByProductSlug.set(product.slug, distinctKeys.size);
  }
  return { ownersByAssetKey, photoCountByProductSlug };
}

/**
 * 确定性门禁 2：审计单语种内所有页面的图片重复使用次数。
 * - 同页内任何图片出现 >= 2 次一律阻断；
 * - 场景/厂景/轮播/编辑图在单语种整站出现 > 2 次一律阻断；
 * - 产品图严禁跨其他产品详情页复贴（关联型号须用纯文字规格表），在非自有详情页出现 > 2 次（或整站超出允许上限）一律阻断。
 */
export function evaluateSiteImageReuseBudget(
  records: readonly PageImageAuditRecord[],
  dossier?: EnterpriseDossier,
  basePath = ""
): string[] {
  const issues: string[] = [];
  const { ownersByAssetKey, photoCountByProductSlug } = buildProductMediaOwnership(dossier);

  const byLocale = new Map<string, PageImageAuditRecord[]>();
  for (const rec of records) {
    const list = byLocale.get(rec.locale) ?? [];
    list.push(rec);
    byLocale.set(rec.locale, list);
  }

  for (const [locale, localePages] of byLocale.entries()) {
    // 1. 同页重复检查（同一页面内任意图片最多 1 次）
    const crossPageCounts = new Map<
      string,
      {
        total: number;
        routes: string[];
        nonOwnerCount: number;
        nonOwnerRoutes: string[];
        otherProductDetailRoutes: string[];
      }
    >();

    for (const page of localePages) {
      const pageCounts = new Map<string, number>();
      for (const rawSrc of page.imageSrcs) {
        const key = normalizeCanonicalMediaAssetKey(rawSrc, basePath, dossier);
        if (!key) continue;
        pageCounts.set(key, (pageCounts.get(key) ?? 0) + 1);
      }

      for (const [key, count] of pageCounts.entries()) {
        if (count > FORGE_MAX_IMAGE_USES_PER_PAGE) {
          issues.push(
            `页面 ${page.route} 内图片 ${key} 重复出现 ${count} 次（同页最多 ${FORGE_MAX_IMAGE_USES_PER_PAGE} 次）`
          );
        }

        const owners = ownersByAssetKey.get(key);
        const isProductAsset = Boolean(owners && owners.size > 0);
        const isOwnProductDetail =
          isProductAsset && page.isProductDetail && Boolean(page.productSlug && owners?.has(page.productSlug));
        const isOtherProductDetail =
          isProductAsset && page.isProductDetail && !isOwnProductDetail;

        const stat = crossPageCounts.get(key) ?? {
          total: 0,
          routes: [],
          nonOwnerCount: 0,
          nonOwnerRoutes: [],
          otherProductDetailRoutes: [],
        };
        stat.total += count;
        if (!stat.routes.includes(page.route)) stat.routes.push(page.route);
        if (!isOwnProductDetail) {
          stat.nonOwnerCount += count;
          if (!stat.nonOwnerRoutes.includes(page.route)) stat.nonOwnerRoutes.push(page.route);
        }
        if (isOtherProductDetail && !stat.otherProductDetailRoutes.includes(page.route)) {
          stat.otherProductDetailRoutes.push(page.route);
        }
        crossPageCounts.set(key, stat);
      }
    }

    // 2. 跨页重复检查（场景图总计 <= 2；产品图非自有详情页 <= 2 且其他产品详情页 == 0）
    for (const [key, stat] of crossPageCounts.entries()) {
      const owners = ownersByAssetKey.get(key);
      const isProductAsset = Boolean(owners && owners.size > 0);

      if (!isProductAsset) {
        if (stat.total > FORGE_MAX_IMAGE_USES_PER_LOCALE) {
          issues.push(
            `图片 ${key} 在 /${locale}/ 全站重复出现 ${stat.total} 次（超过最多 ${FORGE_MAX_IMAGE_USES_PER_LOCALE} 次上限：${stat.routes.slice(0, 4).join(", ")}）`
          );
        }
        continue;
      }

      if (stat.otherProductDetailRoutes.length > 0) {
        issues.push(
          `产品图 ${key} 在其他产品详情页重复出现（${stat.otherProductDetailRoutes.slice(0, 3).join(", ")}），关联型号请改用纯规格文字链接表，严禁跨产品复贴缩略图`
        );
        continue;
      }

      if (stat.nonOwnerCount > FORGE_MAX_IMAGE_USES_PER_LOCALE) {
        issues.push(
          `产品图 ${key} 在 /${locale}/ 非自有详情页重复出现 ${stat.nonOwnerCount} 次（超过最多 ${FORGE_MAX_IMAGE_USES_PER_LOCALE} 次上限：${stat.nonOwnerRoutes.slice(0, 4).join(", ")}）`
        );
        continue;
      }

      // 若该产品档案本身拥有 >= 2 张不同实拍图，仍把同一张图用到 3 次及以上也拦截
      const ownerMultiPhoto = [...(owners ?? [])].every(
        (slug) => (photoCountByProductSlug.get(slug) ?? 0) >= 2
      );
      if (ownerMultiPhoto && stat.total > FORGE_MAX_IMAGE_USES_PER_LOCALE) {
        issues.push(
          `多图产品图片 ${key} 在 /${locale}/ 全站重复出现 ${stat.total} 次（超过最多 ${FORGE_MAX_IMAGE_USES_PER_LOCALE} 次上限，请在不同页面轮换使用该产品的其余实拍图）`
        );
      }
    }
  }

  return issues;
}

/** 归一化 `data-sf-section` 别名到全站标准板块键。 */
function normalizeSectionAlias(raw: string): ForgeCanonicalSectionId | null {
  const value = raw.trim().toLowerCase();
  if (!value) return null;
  if (/^hero(?:-carousel|-banner)?$/.test(value)) return "hero-carousel";
  if (/^(?:metrics|metrics-strip|key-metrics|factory-metrics)$/.test(value)) return "metrics-strip";
  if (/^(?:product-showcase|product-selection|featured-products)$/.test(value)) return "product-showcase";
  if (/^(?:operating-conditions|application-scenarios|solutions-matrix)$/.test(value)) return "operating-conditions";
  if (/^(?:case-studies|case-dossier|verified-cases)$/.test(value)) return "case-studies";
  if (/^(?:process-timeline|oem-process|manufacturing-process|workflow-steps)$/.test(value)) return "process-timeline";
  if (/^(?:factory-strength|manufacturing-strength|factory-gallery|company-overview)$/.test(value)) return "factory-strength";
  if (/^(?:certifications|certifications-compliance|compliance-matrix|quality-assurance)$/.test(value)) return "certifications-compliance";
  if (/^(?:resource-downloads|resources-faq|technical-resources|downloads|catalog-downloads)$/.test(value)) return "resource-downloads";
  if (/^(?:faq|faq-accordion|technical-faq)$/.test(value)) return "faq-accordion";
  if (/^(?:inquiry-form|closing-conversion|closing-cta|rfq-section)$/.test(value)) return "inquiry-form";
  if (/^(?:category-catalog|category-products)$/.test(value)) return "category-catalog";
  return null;
}

/**
 * 确定性门禁 3：审计整站同语种内各业务板块是否按计划呈现，拦截跨页千篇一律复贴表单/流程条/案例/资料墙与页内重复板块。
 */
export function evaluatePlannedSectionDistribution(
  records: readonly PageSectionAuditRecord[]
): string[] {
  const issues: string[] = [];
  const byLocale = new Map<string, PageSectionAuditRecord[]>();
  for (const rec of records) {
    const list = byLocale.get(rec.locale) ?? [];
    list.push(rec);
    byLocale.set(rec.locale, list);
  }

  for (const [locale, localePages] of byLocale.entries()) {
    const hasDedicatedContact = localePages.some((p) => p.pageKind === "contact");
    const singletonTracker = new Map<ForgeCanonicalSectionId, Set<string>>();
    const trackSingleton = (id: ForgeCanonicalSectionId, route: string) => {
      const set = singletonTracker.get(id) ?? new Set<string>();
      set.add(route);
      singletonTracker.set(id, set);
    };

    for (const page of localePages) {
      // 1. 首页询盘表单数量上限（最多 1 个）
      if (page.pageKind === "home" && page.inquiryFormCount > FORGE_MAX_HOME_INQUIRY_FORMS) {
        issues.push(
          `板块规划违规：首页 ${page.route} 出现 ${page.inquiryFormCount} 个完整询盘表单（首页最多保留 ${FORGE_MAX_HOME_INQUIRY_FORMS} 个，严禁首屏与页尾双表单堆叠）`
        );
      }

      // 2. 非表单专属内页禁止堆砌完整询盘表单（存在联系页时，关于/分类/专属频道页改用 CTA 引导条）
      if (
        hasDedicatedContact &&
        page.inquiryFormCount > 0 &&
        (page.pageKind === "about" || page.pageKind === "category" || page.pageKind === "custom")
      ) {
        issues.push(
          `板块规划违规：${page.route} 不应重复堆砌完整询盘表单，请改用紧凑 CTA 横幅引导至 /${locale}/contact`
        );
      }

      // 3. 分类页禁止渲染 2 组重复的系列切换胶囊栏
      if (page.pageKind === "category" && page.categorySwitcherCount > 1) {
        issues.push(
          `板块规划违规：分类页 ${page.route} 重复渲染了 ${page.categorySwitcherCount} 组分类/系列切换导航，仅允许保留 1 组`
        );
      }

      // 4. 单页内部禁止重复声明相同 data-sf-section
      const localSectionCounts = new Map<string, number>();
      const normalizedOnPage = new Set<ForgeCanonicalSectionId>();
      for (const rawId of page.sectionIds) {
        const clean = rawId.trim().toLowerCase();
        if (!clean || clean === "site-header" || clean === "site-footer") continue;
        localSectionCounts.set(clean, (localSectionCounts.get(clean) ?? 0) + 1);
        const canonical = normalizeSectionAlias(clean);
        if (canonical) normalizedOnPage.add(canonical);
      }
      for (const [secId, count] of localSectionCounts.entries()) {
        if (count > 1) {
          issues.push(`板块规划违规：页面 ${page.route} 重复出现了 ${count} 次相同板块 "${secId}"`);
        }
      }

      // 5. 结合 data-sf-section 与静态信号追踪跨页独占板块
      const sig = page.detectedSignals;
      if (
        (normalizedOnPage.has("hero-carousel") || sig?.hasHeroCarousel) &&
        page.pageKind !== "home"
      ) {
        issues.push(`板块规划违规：首页轮播图仅允许出现在首页，禁止在 ${page.route} 复现`);
      }
      if (normalizedOnPage.has("process-timeline") || sig?.hasProcessTimeline) {
        trackSingleton("process-timeline", page.route);
      }
      if (normalizedOnPage.has("case-studies") || sig?.hasCaseStudies) {
        trackSingleton("case-studies", page.route);
      }
      if (normalizedOnPage.has("resource-downloads") || sig?.hasResourceDownloadSection) {
        if (page.pageKind !== "product-detail") {
          trackSingleton("resource-downloads", page.route);
        }
      }
      if (normalizedOnPage.has("metrics-strip") || sig?.hasMetricsStrip) {
        trackSingleton("metrics-strip", page.route);
      }
      if (normalizedOnPage.has("product-showcase") || sig?.hasProductShowcase) {
        trackSingleton("product-showcase", page.route);
      }
    }

    const singletonLabels: ReadonlyArray<[ForgeCanonicalSectionId, string]> = [
      ["process-timeline", "制造/OEM 流程步进条（process-timeline）"],
      ["case-studies", "客户案例区（case-studies）"],
      ["resource-downloads", "PDF 资料下载卡片区（resource-downloads）"],
      ["metrics-strip", "工厂核心指标大数字条（metrics-strip）"],
      ["product-showcase", "首页产品选型中心（product-showcase）"],
    ];
    for (const [id, label] of singletonLabels) {
      const routes = [...(singletonTracker.get(id) ?? [])];
      if (routes.length > 1) {
        issues.push(
          `板块规划违规：${label} 在 /${locale}/ 跨 ${routes.length} 个页面重复出现（${routes.slice(0, 4).join(", ")}），请按规划矩阵仅在专属页面呈现`
        );
      }
    }
  }

  return issues;
}

/** 剥离 `<header>`、`<footer>`、`<script>`、`<style>`，仅提取页面主体 `<main>`（回退至 `<body>`）HTML。 */
function extractMainBodyHtml(html: string): string {
  const mainMatch = /<main\b[^>]*>([\s\S]*?)<\/main>/i.exec(html);
  let body = mainMatch ? mainMatch[1] : html;
  body = body
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ")
    .replace(/<header\b[^>]*>[\s\S]*?<\/header>/gi, " ")
    .replace(/<footer\b[^>]*>[\s\S]*?<\/footer>/gi, " ");
  return body;
}

/** 判定单条路由的页面类型与可选产品 slug。 */
function classifyStaticRoute(
  route: string,
  locale: string
): {
  pageKind: PageSectionAuditRecord["pageKind"];
  isProductDetail: boolean;
  productSlug?: string;
} {
  const stripped = route.replace(/\/+$/, "");
  const localePrefix = `/${locale}`;
  const sub = stripped === localePrefix ? "" : stripped.startsWith(`${localePrefix}/`) ? stripped.slice(localePrefix.length) : stripped;
  if (!sub || sub === "/") return { pageKind: "home", isProductDetail: false };
  if (sub === "/about") return { pageKind: "about", isProductDetail: false };
  if (sub === "/contact") return { pageKind: "contact", isProductDetail: false };
  if (sub.startsWith("/categories/")) return { pageKind: "category", isProductDetail: false };
  if (sub.startsWith("/products/")) {
    const slug = sub.slice("/products/".length).split("/")[0];
    return { pageKind: "product-detail", isProductDetail: true, productSlug: slug || undefined };
  }
  return { pageKind: "custom", isProductDetail: false };
}

/**
 * 扫描静态导出目录 `out/<locale>/**\/*.html`，全覆盖提取图片与板块分布记录（覆盖未逐一访问的全部内页与产品详情页）。
 */
export function collectStaticSiteAuditRecords(
  outDir: string,
  locales: readonly string[],
  basePath = ""
): {
  imageRecords: PageImageAuditRecord[];
  sectionRecords: PageSectionAuditRecord[];
} {
  const imageRecords: PageImageAuditRecord[] = [];
  const sectionRecords: PageSectionAuditRecord[] = [];
  if (!existsSync(outDir)) return { imageRecords, sectionRecords };

  const walkHtml = (dir: string, acc: string[] = []): string[] => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walkHtml(full, acc);
      else if (entry.name.endsWith(".html")) acc.push(full);
    }
    return acc;
  };

  for (const locale of locales) {
    const localeDir = join(outDir, locale);
    if (!existsSync(localeDir)) continue;
    for (const filePath of walkHtml(localeDir)) {
      const rel = relative(localeDir, filePath).replace(/\\/g, "/");
      if (rel === "404.html" || rel.endsWith("/404.html")) continue;
      const routeSuffix = rel === "index.html"
        ? "/"
        : rel.endsWith("/index.html")
          ? `/${rel.slice(0, -"/index.html".length)}/`
          : `/${rel.replace(/\.html$/, "")}`;
      const route = `/${locale}${routeSuffix}`;
      const { pageKind, isProductDetail, productSlug } = classifyStaticRoute(route, locale);

      const rawHtml = readFileSync(filePath, "utf8");
      const mainHtml = extractMainBodyHtml(rawHtml);

      // 提取 <main> 内可见 <img> src（忽略明确隐藏或纯装饰小图）
      const imageSrcs: string[] = [];
      for (const match of mainHtml.matchAll(/<img\b[^>]*\bsrc="([^"]+)"[^>]*>/gi)) {
        const tag = match[0];
        const src = match[1];
        if (!src) continue;
        if (/\b(?:aria-hidden="true"|hidden\b)/i.test(tag) && !/data-sf-slide/i.test(tag)) {
          // 轮播图或英雄背景图若被标 aria-hidden 也需计入图片配额，仅跳过 data: 像素占位
          if (src.startsWith("data:")) continue;
        }
        imageSrcs.push(src);
      }

      const sectionIds = [...mainHtml.matchAll(/data-sf-section="([^"]+)"/gi)]
        .map((m) => m[1]?.trim() ?? "")
        .filter(Boolean);

      // 统计含 name="requirements" 的完整询盘表单数量
      let inquiryFormCount = 0;
      for (const formMatch of mainHtml.matchAll(/<form\b[\s\S]*?<\/form>/gi)) {
        if (/name=["']requirements["']/i.test(formMatch[0])) {
          inquiryFormCount += 1;
        }
      }

      // 分类页重复系列切换栏检测（按独立 nav/tablist/role="group" 容器包含 >= 2 条 /categories/ 链接统计）
      let categorySwitcherCount = 0;
      if (pageKind === "category") {
        for (const groupMatch of mainHtml.matchAll(
          /<(?:nav|div|ul)\b[^>]*(?:class="[^"]*(?:category-pills|series-tabs|category-tabs|filter-pills|category-nav)[^"]*"|role="(?:tablist|group)")[^>]*>[\s\S]*?<\/(?:nav|div|ul)>/gi
        )) {
          const catLinks = (groupMatch[0].match(/\/categories\/[a-z0-9-]+/gi) ?? []).length;
          if (catLinks >= 2) categorySwitcherCount += 1;
        }
      }

      // 结构信号兜底检测（即使某页漏写 data-sf-section 也能精准捕获跨页重复大板块）
      const mainH2s = [...mainHtml.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/gi)].map((m) =>
        m[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()
      );
      const pdfLinksInMain = (mainHtml.match(/href="[^"]*\.pdf(?:[?#][^"]*)?"/gi) ?? []).length;
      const hasHeroCarousel =
        /aria-roledescription="carousel"|data-sf-carousel=/i.test(mainHtml);
      const hasProcessTimeline =
        mainH2s.some((h) => /(?:sampling\s*&\s*fulfillment|oem\s+process|manufacturing\s+process|workflow|合作流程|制造流程|打样.*交付)/i.test(h)) ||
        /data-sf-section="(?:process-timeline|oem-process)"/i.test(mainHtml);
      const hasCaseStudies =
        mainH2s.some((h) => /(?:case\s+stud|field\s+cases|标杆案例|客户案例)/i.test(h)) ||
        /data-sf-component="CaseStudyDossier"/i.test(mainHtml);
      const hasResourceDownloadSection =
        pageKind !== "product-detail" &&
        pdfLinksInMain >= 2 &&
        mainH2s.some((h) => /(?:catalog|datasheet|manual|download|spec\s+sheet|资料|手册|型录|下载)/i.test(h));
      const hasMetricsStrip = /class="[^"]*metrics-(?:bar|grid)[^"]*"|data-sf-section="metrics(?:-strip)?"/i.test(mainHtml);
      const hasProductShowcase = /data-sf-component="ProductShowcaseTabs"/i.test(mainHtml);

      imageRecords.push({
        route,
        locale,
        isProductDetail,
        ...(productSlug ? { productSlug } : {}),
        imageSrcs,
      });
      sectionRecords.push({
        route,
        locale,
        pageKind,
        sectionIds,
        inquiryFormCount,
        categorySwitcherCount,
        detectedSignals: {
          hasHeroCarousel,
          hasProcessTimeline,
          hasCaseStudies,
          hasResourceDownloadSection,
          hasMetricsStrip,
          hasProductShowcase,
        },
      });
    }
  }

  // 确保 basePath 参数用于校验外部传入时一致（静态 HTML 里 src 已按路径处理）
  void basePath;
  return { imageRecords, sectionRecords };
}
