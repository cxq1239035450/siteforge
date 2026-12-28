/**
 * @file 建站问题编码注册表与关闭证据规则（WP-01 / WP-02 共享单一事实源）
 * @description 统一维护所有建站门禁、内容守卫、页面清单、媒体审计与视觉审稿的编码归属、
 * 自动返工策略及关闭证据类型，供编排器、发布前复验与生成器共同消费。
 */
import { z } from "zod";

/** 现役 6-Agent 规范化责任角色枚举（与 admin.ts 中 ActiveBuildRoleId 保持一致，避免循环依赖）。 */
export const CanonicalFindingOwnerEnum = z.enum([
  "fact-dossier-agent",
  "brand-copywriter-agent",
  "media-art-director-agent",
  "site-architect-agent",
  "ui-forge-agent",
  "critic-qa-agent",
]);
export type CanonicalFindingOwner = z.infer<typeof CanonicalFindingOwnerEnum>;

/** 允许关闭某类问题的检查证据类型：只有对应检查在当前候选上明确通过，问题才可关闭。 */
export const FindingCloseCheckEnum = z.enum([
  "compile-gate",
  "media-audit",
  "fact-audit",
  "content-guard",
  "page-manifest",
  "browser-check",
  "visual-semantic",
  "industry-audit",
  "delivery-gate",
  "human-review",
]);
export type FindingCloseCheck = z.infer<typeof FindingCloseCheckEnum>;

/** 单条问题编码的注册表元数据。 */
export interface FindingCodeRule {
  code: string;
  owner: CanonicalFindingOwner;
  auto_fix: boolean;
  close_check: FindingCloseCheck;
  default_severity: "blocker" | "warning";
  summary: string;
}

/** 禁止仅凭 browser-check 通过就关闭的语义、事实与内容检查集合。 */
const NON_BROWSER_CLOSABLE_CHECKS: ReadonlySet<FindingCloseCheck> = new Set<FindingCloseCheck>([
  "visual-semantic",
  "industry-audit",
  "content-guard",
  "fact-audit",
  "human-review",
]);

/** 全仓统一的问题编码注册表（code -> 规范责任 Agent / 自动返工 / 关闭检查 / 默认严重级别）。 */
export const FINDING_CODE_REGISTRY: Readonly<Record<string, FindingCodeRule>> = {
  // ── 事实与档案前置门禁 (fact-audit / human-review) ──
  facts: {
    code: "facts",
    owner: "fact-dossier-agent",
    auto_fix: false,
    close_check: "fact-audit",
    default_severity: "blocker",
    summary: "原件核对记录或档案核心事实不一致",
  },
  "catalog-empty": {
    code: "catalog-empty",
    owner: "fact-dossier-agent",
    auto_fix: false,
    close_check: "fact-audit",
    default_severity: "blocker",
    summary: "企业档案缺少可用产品目录",
  },
  "contact-missing": {
    code: "contact-missing",
    owner: "fact-dossier-agent",
    auto_fix: false,
    close_check: "fact-audit",
    default_severity: "blocker",
    summary: "缺少已核验的企业联系邮箱与电话",
  },
  "metric-conflict": {
    code: "metric-conflict",
    owner: "fact-dossier-agent",
    auto_fix: false,
    close_check: "fact-audit",
    default_severity: "blocker",
    summary: "工厂指标数值与单位存在冲突",
  },
  "duplicate-product": {
    code: "duplicate-product",
    owner: "fact-dossier-agent",
    auto_fix: false,
    close_check: "fact-audit",
    default_severity: "blocker",
    summary: "产品款号或标识重复",
  },
  "unknown-category": {
    code: "unknown-category",
    owner: "fact-dossier-agent",
    auto_fix: false,
    close_check: "fact-audit",
    default_severity: "blocker",
    summary: "产品指向未定义的分类",
  },
  "spec-source": {
    code: "spec-source",
    owner: "fact-dossier-agent",
    auto_fix: false,
    close_check: "fact-audit",
    default_severity: "blocker",
    summary: "产品参数缺少原件出处锚点",
  },
  "spec-missing": {
    code: "spec-missing",
    owner: "fact-dossier-agent",
    auto_fix: false,
    close_check: "fact-audit",
    default_severity: "warning",
    summary: "单款产品缺少带出处的数值规格",
  },
  "manual-review": {
    code: "manual-review",
    owner: "fact-dossier-agent",
    auto_fix: false,
    close_check: "human-review",
    default_severity: "blocker",
    summary: "品类或产品资料带有待人工核验标记",
  },
  "manual-review-summary": {
    code: "manual-review-summary",
    owner: "fact-dossier-agent",
    auto_fix: false,
    close_check: "human-review",
    default_severity: "blocker",
    summary: "交付复核汇总存在待人工核验的品类或产品",
  },
  "catalog-review-missing": {
    code: "catalog-review-missing",
    owner: "fact-dossier-agent",
    auto_fix: false,
    close_check: "fact-audit",
    default_severity: "blocker",
    summary: "缺少已签署的原件与商品逐款复核记录",
  },
  "catalog-review-outdated": {
    code: "catalog-review-outdated",
    owner: "fact-dossier-agent",
    auto_fix: false,
    close_check: "fact-audit",
    default_severity: "blocker",
    summary: "原件复核记录已过期，需重新核对签署",
  },

  // ── 视觉素材与来源审计 (media-audit) ──
  "media-source": {
    code: "media-source",
    owner: "media-art-director-agent",
    auto_fix: false,
    close_check: "media-audit",
    default_severity: "blocker",
    summary: "商品图片文件哈希或出处与复核记录不符",
  },
  "photo-missing": {
    code: "photo-missing",
    owner: "media-art-director-agent",
    auto_fix: false,
    close_check: "media-audit",
    default_severity: "warning",
    summary: "单款产品缺少已核验实拍图",
  },
  "photo-source": {
    code: "photo-source",
    owner: "media-art-director-agent",
    auto_fix: false,
    close_check: "media-audit",
    default_severity: "blocker",
    summary: "产品实拍图缺少原件出处",
  },
  "photo-file": {
    code: "photo-file",
    owner: "media-art-director-agent",
    auto_fix: false,
    close_check: "media-audit",
    default_severity: "blocker",
    summary: "产品实拍图文件缺失或无法识别",
  },
  "photo-path": {
    code: "photo-path",
    owner: "media-art-director-agent",
    auto_fix: false,
    close_check: "media-audit",
    default_severity: "blocker",
    summary: "图片路径不合法，无法在站点使用",
  },
  "photo-duplicate": {
    code: "photo-duplicate",
    owner: "media-art-director-agent",
    auto_fix: false,
    close_check: "media-audit",
    default_severity: "blocker",
    summary: "多款产品共用同一张实拍图",
  },
  "photo-slot-collision": {
    code: "photo-slot-collision",
    owner: "media-art-director-agent",
    auto_fix: true,
    close_check: "media-audit",
    default_severity: "blocker",
    summary: "产品主图与工厂图集跨槽位撞图",
  },
  "photo-conflict": {
    code: "photo-conflict",
    owner: "media-art-director-agent",
    auto_fix: false,
    close_check: "human-review",
    default_severity: "blocker",
    summary: "当前产品图片与原件款号对应实拍不一致",
  },
  "photo-provenance-unknown": {
    code: "photo-provenance-unknown",
    owner: "media-art-director-agent",
    auto_fix: false,
    close_check: "media-audit",
    default_severity: "warning",
    summary: "图片缺少明确来源属性（unknown），待人工核验",
  },
  "photo-provenance-invalid": {
    code: "photo-provenance-invalid",
    owner: "media-art-director-agent",
    auto_fix: false,
    close_check: "media-audit",
    default_severity: "blocker",
    summary: "生成图或合成图被误用于需要真实证据的槽位",
  },

  // ── 内容守卫与行业一致性 (content-guard / industry-audit) ──
  "content-ai-fluff": {
    code: "content-ai-fluff",
    owner: "brand-copywriter-agent",
    auto_fix: true,
    close_check: "content-guard",
    default_severity: "blocker",
    summary: "页面正文检出 AI 腔模板词或无依据夸大宣传",
  },
  "content-homogeneity": {
    code: "content-homogeneity",
    owner: "ui-forge-agent",
    auto_fix: false,
    close_check: "content-guard",
    default_severity: "blocker",
    summary: "产品摘要高度同质化，低于独立性阈值",
  },
  "content-invalid-cta": {
    code: "content-invalid-cta",
    owner: "ui-forge-agent",
    auto_fix: false,
    close_check: "content-guard",
    default_severity: "blocker",
    summary: "首屏 CTA 或询盘提交端点无效",
  },
  "content-fabricated-offer": {
    code: "content-fabricated-offer",
    owner: "ui-forge-agent",
    auto_fix: false,
    close_check: "content-guard",
    default_severity: "blocker",
    summary: "无真实标价依据却输出 Offer 结构化数据",
  },
  "content-fabricated-rating": {
    code: "content-fabricated-rating",
    owner: "ui-forge-agent",
    auto_fix: false,
    close_check: "content-guard",
    default_severity: "blocker",
    summary: "无真实评价依据却输出 AggregateRating 结构化数据",
  },
  "content-unverified-claim": {
    code: "content-unverified-claim",
    owner: "fact-dossier-agent",
    auto_fix: false,
    close_check: "content-guard",
    default_severity: "blocker",
    summary: "文案出现无法追溯到已核验事实的数字、引语或认证声明",
  },
  "content-industry-conflict": {
    code: "content-industry-conflict",
    owner: "brand-copywriter-agent",
    auto_fix: false,
    close_check: "industry-audit",
    default_severity: "blocker",
    summary: "页面文案行业表述与企业档案所属行业冲突",
  },
  "industry-conflict": {
    code: "industry-conflict",
    owner: "brand-copywriter-agent",
    auto_fix: false,
    close_check: "industry-audit",
    default_severity: "blocker",
    summary: "行业定位与页面标题或目录术语存在冲突",
  },
  "industry-mismatch": {
    code: "industry-mismatch",
    owner: "site-architect-agent",
    auto_fix: false,
    close_check: "industry-audit",
    default_severity: "blocker",
    summary: "行业专题或页面结构与企业行业不匹配",
  },
  "catalog-hero": {
    code: "catalog-hero",
    owner: "site-architect-agent",
    auto_fix: true,
    close_check: "content-guard",
    default_severity: "blocker",
    summary: "首屏包含自动拼接的分类长标题或未译指标",
  },
  "catalog-copy": {
    code: "catalog-copy",
    owner: "brand-copywriter-agent",
    auto_fix: true,
    close_check: "content-guard",
    default_severity: "blocker",
    summary: "产品英文名仍是机器编号或摘要重复通用目录名",
  },
  "category-copy": {
    code: "category-copy",
    owner: "brand-copywriter-agent",
    auto_fix: true,
    close_check: "content-guard",
    default_severity: "blocker",
    summary: "分类摘要仍在引用旧的机器产品编号",
  },
  "highlight-localization": {
    code: "highlight-localization",
    owner: "ui-forge-agent",
    auto_fix: false,
    close_check: "human-review",
    default_severity: "blocker",
    summary: "企业优势英文译稿存在占位或待人工复核",
  },

  // ── 编译、对比度与交付结构门禁 (compile-gate / delivery-gate) ──
  render: {
    code: "render",
    owner: "ui-forge-agent",
    auto_fix: false,
    close_check: "delivery-gate",
    default_severity: "blocker",
    summary: "编译页面区块数据、参数表或询盘预填与档案不一致",
  },
  "media-render": {
    code: "media-render",
    owner: "ui-forge-agent",
    auto_fix: false,
    close_check: "delivery-gate",
    default_severity: "blocker",
    summary: "页面主图或分类卡片图片与档案不一致",
  },
  "home-featured": {
    code: "home-featured",
    owner: "site-architect-agent",
    auto_fix: true,
    close_check: "delivery-gate",
    default_severity: "blocker",
    summary: "首页前三区块缺少行业核心选型或系列展示入口",
  },
  "structure-empty-page": {
    code: "structure-empty-page",
    owner: "site-architect-agent",
    auto_fix: false,
    close_check: "compile-gate",
    default_severity: "blocker",
    summary: "编译页面缺少任何有效区块",
  },
  "structure-hero-order": {
    code: "structure-hero-order",
    owner: "site-architect-agent",
    auto_fix: false,
    close_check: "compile-gate",
    default_severity: "blocker",
    summary: "页面首屏区块顺序不符合结构硬规则",
  },
  "structure-rfq-missing": {
    code: "structure-rfq-missing",
    owner: "site-architect-agent",
    auto_fix: false,
    close_check: "compile-gate",
    default_severity: "blocker",
    summary: "页面缺少可达的询盘区块",
  },
  "structure-spec-missing": {
    code: "structure-spec-missing",
    owner: "site-architect-agent",
    auto_fix: false,
    close_check: "compile-gate",
    default_severity: "blocker",
    summary: "产品详情页缺少核验规格表区块",
  },
  "structure-nav-duplicate": {
    code: "structure-nav-duplicate",
    owner: "site-architect-agent",
    auto_fix: false,
    close_check: "compile-gate",
    default_severity: "blocker",
    summary: "主导航存在同名重复入口",
  },
  "structure-nav-broken": {
    code: "structure-nav-broken",
    owner: "site-architect-agent",
    auto_fix: false,
    close_check: "compile-gate",
    default_severity: "blocker",
    summary: "主导航指向不存在的站内路由",
  },
  "structure-topic-empty": {
    code: "structure-topic-empty",
    owner: "site-architect-agent",
    auto_fix: false,
    close_check: "compile-gate",
    default_severity: "blocker",
    summary: "行业专题页缺少有效正文内容区块",
  },
  "contrast-primary": {
    code: "contrast-primary",
    owner: "ui-forge-agent",
    auto_fix: true,
    close_check: "compile-gate",
    default_severity: "blocker",
    summary: "品牌主色与浅色背景对比度低于 WCAG 标准",
  },
  "contrast-accent": {
    code: "contrast-accent",
    owner: "ui-forge-agent",
    auto_fix: true,
    close_check: "compile-gate",
    default_severity: "blocker",
    summary: "强调色与浅色背景对比度低于 WCAG 标准",
  },
  "contrast-hero": {
    code: "contrast-hero",
    owner: "ui-forge-agent",
    auto_fix: true,
    close_check: "compile-gate",
    default_severity: "blocker",
    summary: "首屏文字与实际背景对比度低于 WCAG 标准",
  },
  "seo-blocker": {
    code: "seo-blocker",
    owner: "ui-forge-agent",
    auto_fix: false,
    close_check: "delivery-gate",
    default_severity: "blocker",
    summary: "SEO/GEO 审计存在阻断项",
  },
  "deadlink-hreflang": {
    code: "deadlink-hreflang",
    owner: "ui-forge-agent",
    auto_fix: false,
    close_check: "page-manifest",
    default_severity: "blocker",
    summary: "站内存在死链或语言回链异常",
  },
  "quality-score": {
    code: "quality-score",
    owner: "critic-qa-agent",
    auto_fix: false,
    close_check: "delivery-gate",
    default_severity: "blocker",
    summary: "综合质量分未达到放行参考线",
  },

  // ── 页面完整性清单与产物对账 (page-manifest) ──
  "manifest-missing-block": {
    code: "manifest-missing-block",
    owner: "ui-forge-agent",
    auto_fix: false,
    close_check: "page-manifest",
    default_severity: "blocker",
    summary: "页面缺少清单声明的必需区块",
  },
  "manifest-missing-schema": {
    code: "manifest-missing-schema",
    owner: "ui-forge-agent",
    auto_fix: false,
    close_check: "page-manifest",
    default_severity: "blocker",
    summary: "页面缺少清单声明的必需结构化数据",
  },
  "manifest-canonical-mismatch": {
    code: "manifest-canonical-mismatch",
    owner: "ui-forge-agent",
    auto_fix: false,
    close_check: "page-manifest",
    default_severity: "blocker",
    summary: "页面 canonicalUrl 与站点域名或路由不匹配",
  },
  "manifest-canonical-duplicate": {
    code: "manifest-canonical-duplicate",
    owner: "ui-forge-agent",
    auto_fix: false,
    close_check: "page-manifest",
    default_severity: "blocker",
    summary: "多个页面存在重复的 canonicalUrl",
  },
  "manifest-hreflang-broken": {
    code: "manifest-hreflang-broken",
    owner: "ui-forge-agent",
    auto_fix: false,
    close_check: "page-manifest",
    default_severity: "blocker",
    summary: "页面缺少对应语种或 x-default 回链",
  },
  "manifest-hreflang-asymmetric": {
    code: "manifest-hreflang-asymmetric",
    owner: "ui-forge-agent",
    auto_fix: false,
    close_check: "page-manifest",
    default_severity: "blocker",
    summary: "多语种页面之间的 hreflang 未双向互指",
  },
  "manifest-internal-deadlink": {
    code: "manifest-internal-deadlink",
    owner: "ui-forge-agent",
    auto_fix: false,
    close_check: "page-manifest",
    default_severity: "blocker",
    summary: "页面内容包含指向不存在路由的站内死链",
  },
  "manifest-nav-deadlink": {
    code: "manifest-nav-deadlink",
    owner: "site-architect-agent",
    auto_fix: false,
    close_check: "page-manifest",
    default_severity: "blocker",
    summary: "站点导航包含指向不存在路由的死链",
  },
  "manifest-sitemap-missing": {
    code: "manifest-sitemap-missing",
    owner: "ui-forge-agent",
    auto_fix: false,
    close_check: "page-manifest",
    default_severity: "blocker",
    summary: "已编译页面未收录进 sitemap.xml",
  },
  "manifest-sitemap-extra": {
    code: "manifest-sitemap-extra",
    owner: "ui-forge-agent",
    auto_fix: false,
    close_check: "page-manifest",
    default_severity: "blocker",
    summary: "sitemap.xml 包含未渲染的孤立路由",
  },

  // ── 浏览器实测与多模态视觉语义审稿 (browser-check vs visual-semantic) ──
  "browser-check": {
    code: "browser-check",
    owner: "critic-qa-agent",
    auto_fix: false,
    close_check: "browser-check",
    default_severity: "blocker",
    summary: "缺少当前版本完整的全语言双视口浏览器实测或实测未通过",
  },
  "visual-image-crop": {
    code: "visual-image-crop",
    owner: "media-art-director-agent",
    auto_fix: true,
    close_check: "browser-check",
    default_severity: "blocker",
    summary: "浏览器实测检出产品实拍图裁切异常",
  },
  "visual-broken-image": {
    code: "visual-broken-image",
    owner: "media-art-director-agent",
    auto_fix: false,
    close_check: "browser-check",
    default_severity: "blocker",
    summary: "浏览器实测检出损坏或无法加载图片",
  },
  "visual-layout-overflow": {
    code: "visual-layout-overflow",
    owner: "ui-forge-agent",
    auto_fix: false,
    close_check: "browser-check",
    default_severity: "blocker",
    summary: "浏览器实测检出水平溢出、卡片裁切或款号拆行",
  },
  "visual-contrast": {
    code: "visual-contrast",
    owner: "ui-forge-agent",
    auto_fix: true,
    close_check: "browser-check",
    default_severity: "blocker",
    summary: "浏览器计算样式检出 WCAG 对比度不达标",
  },
  "visual-header-overlap": {
    code: "visual-header-overlap",
    owner: "site-architect-agent",
    auto_fix: false,
    close_check: "browser-check",
    default_severity: "blocker",
    summary: "浏览器实测检出页头导航与控件物理重叠",
  },
  "visual-header-height": {
    code: "visual-header-height",
    owner: "site-architect-agent",
    auto_fix: false,
    close_check: "browser-check",
    default_severity: "blocker",
    summary: "浏览器实测检出导航栏高度超出合理范围",
  },
  "visual-placeholder-copy": {
    code: "visual-placeholder-copy",
    owner: "brand-copywriter-agent",
    auto_fix: true,
    close_check: "visual-semantic",
    default_severity: "blocker",
    summary: "视觉/页面检出占位文案或跨行业错位用语",
  },
  "visual-semantic": {
    code: "visual-semantic",
    owner: "critic-qa-agent",
    auto_fix: false,
    close_check: "visual-semantic",
    default_severity: "blocker",
    summary: "多模态视觉语义审稿检出图文、行业或语义偏差",
  },
  "visual-industry-mismatch": {
    code: "visual-industry-mismatch",
    owner: "brand-copywriter-agent",
    auto_fix: false,
    close_check: "visual-semantic",
    default_severity: "blocker",
    summary: "多模态视觉审稿发现页面标题或行业定位与档案冲突",
  },
  "visual-sku-mismatch": {
    code: "visual-sku-mismatch",
    owner: "media-art-director-agent",
    auto_fix: false,
    close_check: "visual-semantic",
    default_severity: "blocker",
    summary: "多模态视觉审稿发现展示图片与款号或产品不符",
  },
  "visual-text-overlap": {
    code: "visual-text-overlap",
    owner: "ui-forge-agent",
    auto_fix: false,
    close_check: "visual-semantic",
    default_severity: "blocker",
    summary: "多模态视觉审稿发现文字压图或按钮遮挡",
  },
  "visual-copy-mismatch": {
    code: "visual-copy-mismatch",
    owner: "brand-copywriter-agent",
    auto_fix: false,
    close_check: "visual-semantic",
    default_severity: "blocker",
    summary: "多模态视觉审稿发现文案与页面语境不匹配",
  },
};

/** 将任意角色标识（含历史 7-Agent 标识与大小写/空白变体）归一化为现役 6-Agent 规范标识。 */
export function normalizeFindingOwner(rawOwner: string): CanonicalFindingOwner {
  const normalized = rawOwner.trim().toLowerCase();
  switch (normalized) {
    case "fact-dossier-agent":
      return "fact-dossier-agent";
    case "brand-copywriter-agent":
      return "brand-copywriter-agent";
    case "media-art-director-agent":
    case "media-curator-agent":
      return "media-art-director-agent";
    case "site-architect-agent":
    case "reference-style-agent":
    case "industry-architect-agent":
    case "ia-cro-planner-agent":
      return "site-architect-agent";
    case "ui-forge-agent":
      return "ui-forge-agent";
    case "critic-qa-agent":
    default:
      return "critic-qa-agent";
  }
}

/** 按编码查询注册表规则；对已知动态前缀（manifest-* / structure-* / visual-* / industry-* / content-* / photo-*）提供严格前缀回退，未知编码默认需人工复核关闭。 */
export function lookupFindingRule(code: string): FindingCodeRule {
  const trimmed = code.trim();
  const exact = FINDING_CODE_REGISTRY[trimmed];
  if (exact) return exact;

  if (trimmed.startsWith("manifest-missing-page-")) {
    return {
      code: trimmed,
      owner: "ui-forge-agent",
      auto_fix: false,
      close_check: "page-manifest",
      default_severity: "blocker",
      summary: "页面前提满足但未生成对应页面类型",
    };
  }
  if (trimmed.startsWith("manifest-skip-")) {
    return {
      code: trimmed,
      owner: "site-architect-agent",
      auto_fix: false,
      close_check: "page-manifest",
      default_severity: "warning",
      summary: "页面生成前提不满足，按清单跳过",
    };
  }
  if (trimmed.startsWith("manifest-")) {
    return {
      code: trimmed,
      owner: "ui-forge-agent",
      auto_fix: false,
      close_check: "page-manifest",
      default_severity: "blocker",
      summary: "页面完整性清单检查未通过",
    };
  }
  if (trimmed.startsWith("structure-")) {
    return {
      code: trimmed,
      owner: "site-architect-agent",
      auto_fix: false,
      close_check: "compile-gate",
      default_severity: "blocker",
      summary: "页面结构硬规则校验未通过",
    };
  }
  if (trimmed.startsWith("industry-")) {
    return {
      code: trimmed,
      owner: "brand-copywriter-agent",
      auto_fix: false,
      close_check: "industry-audit",
      default_severity: "blocker",
      summary: "行业一致性检查未通过",
    };
  }
  if (trimmed.startsWith("content-")) {
    return {
      code: trimmed,
      owner: "brand-copywriter-agent",
      auto_fix: false,
      close_check: "content-guard",
      default_severity: "blocker",
      summary: "内容质量或防编造守卫检查未通过",
    };
  }
  if (trimmed.startsWith("photo-") || trimmed.startsWith("media-")) {
    return {
      code: trimmed,
      owner: "media-art-director-agent",
      auto_fix: false,
      close_check: "media-audit",
      default_severity: "blocker",
      summary: "素材来源或图片绑定审计未通过",
    };
  }
  if (trimmed.startsWith("visual-")) {
    return {
      code: trimmed,
      owner: "critic-qa-agent",
      auto_fix: false,
      close_check: "visual-semantic",
      default_severity: "blocker",
      summary: "多模态视觉语义审稿未通过",
    };
  }
  return {
    code: trimmed || "unknown-finding",
    owner: "critic-qa-agent",
    auto_fix: false,
    close_check: "human-review",
    default_severity: "blocker",
    summary: "未登记的门禁问题，必须经人工复核关闭",
  };
}

/**
 * 判断本次已通过的检查集合是否具备关闭指定问题编码的合法证据：
 * - 只有问题对应的 `close_check` 明确出现在 `passedChecks` 中才允许关闭；
 * - `browser-check` 通过绝不能关闭 `visual-semantic`、`industry-audit`、`content-guard`、`fact-audit` 或 `human-review` 类问题。
 */
export function canCloseFindingWithChecks(
  code: string,
  passedChecks: ReadonlySet<string>
): boolean {
  const rule = lookupFindingRule(code);
  if (NON_BROWSER_CLOSABLE_CHECKS.has(rule.close_check)) {
    // 语义、行业、内容、事实及人工核验类问题必须由其精确对应的检查通过才能关闭
    return passedChecks.has(rule.close_check);
  }
  return passedChecks.has(rule.close_check);
}
