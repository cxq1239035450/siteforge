"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Collapse,
  Empty,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Segmented,
  Select,
  Skeleton,
  Space,
  Tabs,
  Tag,
  Tooltip,
  message,
} from "antd";
import {
  ArrowDownOutlined,
  ArrowUpOutlined,
  BookOutlined,
  BulbOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  CloudUploadOutlined,
  DeleteOutlined,
  EditOutlined,
  ExportOutlined,
  EyeOutlined,
  FileTextOutlined,
  LayoutOutlined,
  PictureOutlined,
  PlusOutlined,
  QuestionCircleOutlined,
  ReloadOutlined,
  RollbackOutlined,
  SaveOutlined,
  SearchOutlined,
  StarOutlined,
  TableOutlined,
  ThunderboltOutlined,
} from "@ant-design/icons";
import type {
  ArticleFaqItem,
  ArticleLayout,
  ArticleOrigin,
  ArticleSection,
  ArticleSectionKind,
  ArticleStatus,
  ArticleTopicSuggestion,
  ArticleUpdateRequest,
  ProductEntity,
  SessionProfile,
  SiteArticle,
  SiteArticlesWorkspaceResponse,
  SiteMediaAssetItem,
  TenantSiteItem,
} from "@siteforge/contracts";
import {
  AdminRequestError,
  createSiteArticle,
  deleteSiteArticle,
  fetchSiteArticles,
  fetchSiteMediaPool,
  fetchSiteProducts,
  generateSiteArticle,
  suggestSiteArticleTopics,
  transitionSiteArticle,
  updateSiteArticle,
} from "../api";
import "./articles.css";

/** 跨工作台传入的文章选题预填载荷（来自询盘 CRM 或 SEO/GEO 优化中心）。 */
export interface ArticleTopicPrefill {
  topic: string;
  angle?: string;
  category?: string;
  layout?: ArticleLayout;
  relatedProductSlugs?: string[];
  origin?: ArticleOrigin;
  originRef?: string;
}

/** 文章中心工作台组件入参契约。 */
export interface ArticlesStudioViewProps {
  selectedSiteSlug: string;
  fromWall?: boolean;
  site?: TenantSiteItem;
  session: SessionProfile;
  initialTopic?: ArticleTopicPrefill | null;
  onTopicConsumed?: () => void;
  onNavigate?: (
    tab: string,
    options?: {
      siteSlug?: string;
      subTab?: string;
      route?: string;
      focusProductSku?: string;
      articleTopic?: ArticleTopicPrefill;
    }
  ) => void;
  onSiteChanged?: () => void;
}

type StudioInnerTab = "library" | "topics" | "editor";
type StatusFilter = "all" | ArticleStatus;
type MediaRoleFilter = "all" | SiteMediaAssetItem["source_role"];
type MediaPickerTarget =
  | { kind: "cover" }
  | { kind: "section"; sectionIndex: number };

interface PublishBannerState {
  title: string;
  liveUpdated: boolean;
  articleUrl?: string;
  articlesUrl?: string;
  actionLabel: string;
}

interface CustomGeneratorForm {
  topic: string;
  angle: string;
  category: string;
  layout: ArticleLayout;
  relatedProductSlugs: string[];
  origin: ArticleOrigin;
  originRef?: string;
}

const LAYOUT_PRESETS: Array<{
  value: ArticleLayout;
  label: string;
  shortLabel: string;
  color: string;
  description: string;
}> = [
  {
    value: "editorial-guide",
    label: "深度指南",
    shortLabel: "深度指南",
    color: "geekblue",
    description: "21:10 宽幅封面 + 目录导航 + 沉浸式长文阅读",
  },
  {
    value: "case-deep-dive",
    label: "案例拆解",
    shortLabel: "案例拆解",
    color: "purple",
    description: "图文分栏首屏 + 编号工程章节 + 量化实证",
  },
  {
    value: "comparison-brief",
    label: "选型对比",
    shortLabel: "选型对比",
    color: "cyan",
    description: "左侧脉络导读 + 高密度参数对比表 + 快捷锚点",
  },
  {
    value: "product-spotlight",
    label: "产品专题",
    shortLabel: "产品专题",
    color: "gold",
    description: "杂志级视觉卡片首屏 + 核心机型卖点 + 询盘转化",
  },
];

const LAYOUT_LABEL_MAP: Record<ArticleLayout, { label: string; color: string }> = {
  "editorial-guide": { label: "深度指南", color: "geekblue" },
  "case-deep-dive": { label: "案例拆解", color: "purple" },
  "comparison-brief": { label: "选型对比", color: "cyan" },
  "product-spotlight": { label: "产品专题", color: "gold" },
};

const ORIGIN_META: Record<
  ArticleOrigin,
  { label: string; topicLabel: string; color: string }
> = {
  "ai-topic": { label: "AI 选题", topicLabel: "企业画像推荐", color: "geekblue" },
  inquiry: { label: "来自询盘", topicLabel: "来自客户询盘", color: "purple" },
  "seo-gap": { label: "SEO 缺口", topicLabel: "SEO/GEO 缺口", color: "orange" },
  manual: { label: "手动创建", topicLabel: "自定义选题", color: "default" },
};

const STATUS_META: Record<
  ArticleStatus,
  { label: string; color: "success" | "warning" | "default" }
> = {
  published: { label: "已发布", color: "success" },
  draft: { label: "草稿", color: "warning" },
  archived: { label: "已归档", color: "default" },
};

const SECTION_KIND_META: Record<
  ArticleSectionKind,
  { label: string; color: string; hint: string }
> = {
  prose: {
    label: "正文",
    color: "default",
    hint: "标准长文段落，空行自动分段，适合原理阐述与背景分析",
  },
  "key-takeaways": {
    label: "核心要点",
    color: "geekblue",
    hint: "高亮重点提炼框，适合买家快速抓取选型结论",
  },
  "comparison-table": {
    label: "对比表",
    color: "cyan",
    hint: "结构化规格对比表格，大幅提升 AI 搜索抽取率",
  },
  "media-callout": {
    label: "图文说明",
    color: "purple",
    hint: "左右图文并排模块，仅支持从站内已核验实拍库选图",
  },
  "cta-banner": {
    label: "询盘横幅",
    color: "gold",
    hint: "高转化行动引导条，直接导流至站内询盘或产品页",
  },
};

const MEDIA_ROLE_LABELS: Record<SiteMediaAssetItem["source_role"], string> = {
  hero: "首屏主图",
  factory: "工厂实拍",
  product: "产品实拍",
  raw: "原始素材",
};

const LOCALE_LABELS: Record<string, string> = {
  zh: "中文",
  en: "英语",
  vi: "越南语",
  de: "德语",
  fr: "法语",
  es: "西班牙语",
  ja: "日语",
  ko: "韩语",
};

const QUICK_CATEGORIES = [
  "选型指南",
  "应用案例",
  "产品专题",
  "技术对比",
  "采购百科",
  "Buyer Guide",
  "Case Study",
];

const QUICK_INTERNAL_HREFS = [
  { label: "询盘联系页", href: "/contact" },
  { label: "产品中心", href: "/products" },
  { label: "常见问题", href: "/faq" },
  { label: "关于工厂", href: "/about" },
];

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SAFE_INTERNAL_HREF_RE = /^(?:\/[A-Za-z0-9/_?#=&%-]*|#[A-Za-z0-9_-]+)$/;
const VERIFIED_MEDIA_RE = /^\/media\/[A-Za-z0-9._-]+\.(?:jpe?g|png|webp)$/i;

/** 格式化语种展示名称。 */
function formatLocaleName(locale: string): string {
  const known = LOCALE_LABELS[locale.toLowerCase()];
  return known ? `${known} (${locale.toUpperCase()})` : locale.toUpperCase();
}

/** 从 `/media/<file>` 路径提取安全文件名。 */
function extractMediaFilename(path: string): string {
  return path.replace(/^\/media\//, "").replace(/^\/+/, "");
}

/** 构造受鉴权原始媒体缩略图 URL（依赖 GET /articles 签发的 raw 预览 Cookie）。 */
function buildRawMediaUrl(siteSlug: string, mediaPath: string): string {
  return `/preview/${encodeURIComponent(siteSlug)}/raw/media/${encodeURIComponent(
    extractMediaFilename(mediaPath)
  )}`;
}

/** 构造正式站媒体回退 URL。 */
function buildLiveMediaUrl(siteSlug: string, mediaPath: string): string {
  return `/sites/${encodeURIComponent(siteSlug)}/media/${encodeURIComponent(
    extractMediaFilename(mediaPath)
  )}`;
}

/** 构造已发布独立站文章频道或文章详情的正式访问路径。 */
function buildLiveArticleUrl(
  siteSlug: string,
  locale: string,
  articleSlug?: string
): string {
  const base = `/sites/${encodeURIComponent(siteSlug)}/${encodeURIComponent(locale)}/articles`;
  return articleSlug ? `${base}/${encodeURIComponent(articleSlug)}` : base;
}

/** 从多语种文案字典按当前语种、默认语种和其余语种依次回退读取有效文本。 */
function pickLocaleText(
  dict: Record<string, string> | undefined,
  locale: string,
  defaultLocale: string,
  locales: string[],
  fallback = ""
): string {
  if (!dict) return fallback;
  const direct = dict[locale]?.trim();
  if (direct) return direct;
  for (const cand of [defaultLocale, "zh", "en", ...locales, ...Object.keys(dict)]) {
    const val = dict[cand]?.trim();
    if (val) return val;
  }
  return fallback;
}

/** 判断指定语种是否完整覆盖标题、摘要与全部章节标题和正文。 */
function isLocaleComplete(article: SiteArticle, locale: string): boolean {
  if (!article.title[locale]?.trim()) return false;
  if (!article.summary[locale]?.trim()) return false;
  return article.sections.every(
    (sec) => Boolean(sec.heading[locale]?.trim()) && Boolean(sec.body[locale]?.trim())
  );
}

/** 深拷贝文章实体，供编辑器隔离修改而不污染列表缓存。 */
function cloneArticle(article: SiteArticle): SiteArticle {
  return {
    ...article,
    tags: [...article.tags],
    locales: [...article.locales],
    title: { ...article.title },
    summary: { ...article.summary },
    ...(article.seoTitle ? { seoTitle: { ...article.seoTitle } } : {}),
    ...(article.seoDescription ? { seoDescription: { ...article.seoDescription } } : {}),
    relatedProductSlugs: [...article.relatedProductSlugs],
    sourceRefs: [...article.sourceRefs],
    sections: article.sections.map((sec) => ({
      ...sec,
      heading: { ...sec.heading },
      body: { ...sec.body },
      ...(sec.bullets
        ? {
            bullets: Object.fromEntries(
              Object.entries(sec.bullets).map(([k, list]) => [k, [...list]])
            ),
          }
        : {}),
      ...(sec.tableHeaders
        ? {
            tableHeaders: Object.fromEntries(
              Object.entries(sec.tableHeaders).map(([k, list]) => [k, [...list]])
            ),
          }
        : {}),
      ...(sec.tableRows
        ? {
            tableRows: Object.fromEntries(
              Object.entries(sec.tableRows).map(([k, rows]) => [
                k,
                rows.map((r) => [...r]),
              ])
            ),
          }
        : {}),
      ...(sec.imageCaption ? { imageCaption: { ...sec.imageCaption } } : {}),
      ...(sec.ctaLabel ? { ctaLabel: { ...sec.ctaLabel } } : {}),
    })),
    ...(article.faqs
      ? {
          faqs: article.faqs.map((faq) => ({
            question: { ...faq.question },
            answer: { ...faq.answer },
            sourceRef: faq.sourceRef,
          })),
        }
      : {}),
  };
}

/** 构造新建结构化章节时的多语种默认骨架。 */
function createDefaultSection(
  kind: ArticleSectionKind,
  locales: string[],
  index: number
): ArticleSection {
  const id = `sec-${kind}-${Date.now().toString(36)}-${index}`;
  const heading: Record<string, string> = {};
  const body: Record<string, string> = {};
  const bullets: Record<string, string[]> = {};
  const tableHeaders: Record<string, string[]> = {};
  const tableRows: Record<string, string[][]> = {};
  const ctaLabel: Record<string, string> = {};

  for (const loc of locales) {
    const isZh = loc.startsWith("zh");
    if (kind === "prose") {
      heading[loc] = isZh ? "核心技术解析与选型说明" : "Technical Overview & Selection Criteria";
      body[loc] = isZh
        ? "请在此补充基于企业核验档案的详细工况说明、材质工艺或交付标准。"
        : "Add verified technical specifications, manufacturing processes, or operational criteria grounded in your enterprise dossier.";
    } else if (kind === "key-takeaways") {
      heading[loc] = isZh ? "采购决策核心要点" : "Key Buyer Takeaways";
      body[loc] = isZh
        ? "在正式下单或打样前，建议重点核对以下三项量化指标："
        : "Review these verified specifications before requesting samples or formal quotations:";
      bullets[loc] = isZh
        ? ["明确核心性能指标与目标工况匹配度", "核验国际认证、质检报告与交期承诺"]
        : [
            "Match rated capacity and tolerances with target operating conditions",
            "Verify compliance certifications, QA inspection scope, and lead times",
          ];
    } else if (kind === "comparison-table") {
      heading[loc] = isZh ? "关键方案参数对比" : "Specification Comparison Matrix";
      body[loc] = isZh
        ? "下表汇总不同配置在关键性能参数与适用场景上的差异："
        : "Compare verified metrics and recommended operating profiles across configurations:";
      tableHeaders[loc] = isZh
        ? ["对比维度", "标准配置", "高配方案"]
        : ["Parameter", "Standard Configuration", "High-Output Option"];
      tableRows[loc] = isZh
        ? [
            ["适用场景", "常规批量生产", "高强度连续产线"],
            ["质保与支持", "标准质保与技术文档", "定制调试与专项备件"],
          ]
        : [
            ["Target Application", "Standard batch production", "High-duty continuous line"],
            ["Support Scope", "Standard documentation", "Commissioning & spare parts"],
          ];
    } else if (kind === "media-callout") {
      heading[loc] = isZh ? "产线实拍与工艺细节" : "Production Floor & Engineering Details";
      body[loc] = isZh
        ? "可点击下方按钮从已核验实拍图库中挑选工厂设备或产品细节照片，增强买家信任度。"
        : "Select a verified photo from the site media pool to visually substantiate manufacturing quality and equipment build.";
    } else {
      heading[loc] = isZh ? "获取一对一技术选型与报价方案" : "Request Engineering Consultation & Quote";
      body[loc] = isZh
        ? "提供您的目标工况、产能需求与交付地区，我们的技术团队将在 24 小时内反馈匹配型号与参数表。"
        : "Share your operating requirements, target throughput, and destination market to receive matched models and datasheets.";
      ctaLabel[loc] = isZh ? "立即获取选型报价" : "Request Technical Quote";
    }
  }

  return {
    id,
    kind,
    heading,
    body,
    ...(kind === "key-takeaways" ? { bullets } : {}),
    ...(kind === "comparison-table" ? { tableHeaders, tableRows } : {}),
    ...(kind === "cta-banner" ? { ctaLabel, ctaHref: "/contact" } : {}),
  };
}

/** 构造新建文末 FAQ 条目的多语种默认骨架。 */
function createDefaultFaq(locales: string[]): ArticleFaqItem {
  const question: Record<string, string> = {};
  const answer: Record<string, string> = {};
  for (const loc of locales) {
    const isZh = loc.startsWith("zh");
    question[loc] = isZh
      ? "如何确认该方案是否符合我们的现场工况要求？"
      : "How can we verify compatibility with our facility requirements?";
    answer[loc] = isZh
      ? "您可通过站内询盘表单提交目标工况参数与认证要求，我们将依据企业核验规格表提供针对性选型建议。"
      : "Submit your operating parameters and compliance requirements via the inquiry form to receive a dossier-verified technical recommendation.";
  }
  return {
    question,
    answer,
    sourceRef: "dossier.json",
  };
}

/** 清理多语种字典：去除空字符串并裁剪长度上限。 */
function sanitizeLocalizedRecord(
  dict: Record<string, string> | undefined,
  maxLen: number
): Record<string, string> | undefined {
  if (!dict) return undefined;
  const out: Record<string, string> = {};
  for (const [loc, raw] of Object.entries(dict)) {
    const trimmed = raw.trim();
    if (trimmed) {
      out[loc] = trimmed.slice(0, maxLen);
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** 校验并将编辑器文章状态序列化为严格符合契约的 PUT 更新载荷。 */
function buildValidatedArticlePatch(
  draft: SiteArticle,
  defaultLocale: string
): { patch: ArticleUpdateRequest } | { error: string } {
  const trimmedSlug = draft.slug.trim().toLowerCase();
  if (!SLUG_RE.test(trimmedSlug) || trimmedSlug.length > 120) {
    return {
      error: "文章网址标识（Slug）仅支持小写字母、数字和连字符，例如 buyer-selection-guide",
    };
  }

  const trimmedCategory = draft.category.trim();
  if (!trimmedCategory) {
    return { error: "请填写文章分类" };
  }

  const cleanTitle = sanitizeLocalizedRecord(draft.title, 260);
  if (!cleanTitle) {
    return { error: "请至少填写一个语种的文章标题" };
  }

  const cleanSummary = sanitizeLocalizedRecord(draft.summary, 500);
  if (!cleanSummary) {
    return { error: "请至少填写一个语种的文章摘要" };
  }

  if (draft.coverImage && !VERIFIED_MEDIA_RE.test(draft.coverImage)) {
    return { error: "封面图必须从当前站点已核验实拍图库中选择" };
  }

  if (draft.sections.length === 0) {
    return { error: "文章至少需要包含 1 个正文或排版章节" };
  }

  const cleanSections: ArticleSection[] = [];
  for (let i = 0; i < draft.sections.length; i += 1) {
    const sec = draft.sections[i];
    const heading = sanitizeLocalizedRecord(sec.heading, 260);
    const body = sanitizeLocalizedRecord(sec.body, 4000);
    if (!heading || !body) {
      return {
        error: `第 ${i + 1} 个章节缺少标题或正文内容，请补全后再保存`,
      };
    }

    if (sec.imagePath && !VERIFIED_MEDIA_RE.test(sec.imagePath)) {
      return {
        error: `第 ${i + 1} 个章节的配图路径不合法，请重新从已核验媒体库选择`,
      };
    }

    const trimmedHref = sec.ctaHref?.trim();
    if (
      trimmedHref &&
      (!SAFE_INTERNAL_HREF_RE.test(trimmedHref) || trimmedHref.startsWith("//"))
    ) {
      return {
        error: `第 ${i + 1} 个章节的按钮跳转路径仅支持站内路径（如 /contact）或页内锚点`,
      };
    }

    let bullets: Record<string, string[]> | undefined;
    if (sec.bullets) {
      const nextBullets: Record<string, string[]> = {};
      for (const [loc, list] of Object.entries(sec.bullets)) {
        const cleaned = list
          .map((item) => item.trim().slice(0, 300))
          .filter(Boolean)
          .slice(0, 8);
        if (cleaned.length > 0) nextBullets[loc] = cleaned;
      }
      if (Object.keys(nextBullets).length > 0) bullets = nextBullets;
    }

    let tableHeaders: Record<string, string[]> | undefined;
    let tableRows: Record<string, string[][]> | undefined;
    if (sec.kind === "comparison-table") {
      if (sec.tableHeaders) {
        const nextHeaders: Record<string, string[]> = {};
        for (const [loc, hdrs] of Object.entries(sec.tableHeaders)) {
          const cleaned = hdrs
            .map((h) => h.trim().slice(0, 100))
            .filter(Boolean)
            .slice(0, 6);
          if (cleaned.length > 0) nextHeaders[loc] = cleaned;
        }
        if (Object.keys(nextHeaders).length > 0) tableHeaders = nextHeaders;
      }
      if (sec.tableRows && tableHeaders) {
        const nextRows: Record<string, string[][]> = {};
        for (const [loc, rows] of Object.entries(sec.tableRows)) {
          const colCount = tableHeaders[loc]?.length ?? 0;
          if (colCount === 0) continue;
          const cleanedRows = rows
            .slice(0, 12)
            .map((row) =>
              Array.from({ length: colCount }, (_, colIdx) =>
                (row[colIdx] ?? "").trim().slice(0, 200)
              )
            )
            .filter((row) => row.some((cell) => cell.length > 0));
          if (cleanedRows.length > 0) nextRows[loc] = cleanedRows;
        }
        if (Object.keys(nextRows).length > 0) tableRows = nextRows;
      }
    }

    const imageCaption = sanitizeLocalizedRecord(sec.imageCaption, 260);
    const ctaLabel = sanitizeLocalizedRecord(sec.ctaLabel, 260);

    cleanSections.push({
      id: sec.id.trim().slice(0, 60) || `sec-${i + 1}`,
      kind: sec.kind,
      heading,
      body,
      ...(bullets ? { bullets } : {}),
      ...(tableHeaders ? { tableHeaders } : {}),
      ...(tableRows ? { tableRows } : {}),
      ...(sec.imagePath ? { imagePath: sec.imagePath } : {}),
      ...(sec.imagePath && imageCaption ? { imageCaption } : {}),
      ...(ctaLabel ? { ctaLabel } : {}),
      ...(trimmedHref ? { ctaHref: trimmedHref } : {}),
    });
  }

  const cleanFaqs: ArticleFaqItem[] = [];
  for (let i = 0; i < (draft.faqs ?? []).length; i += 1) {
    const faq = draft.faqs![i];
    const question = sanitizeLocalizedRecord(faq.question, 260);
    const answer = sanitizeLocalizedRecord(faq.answer, 1200);
    const sourceRef = faq.sourceRef.trim().slice(0, 200);
    if (!question || !answer) {
      return { error: `第 ${i + 1} 条 FAQ 缺少问题或回答内容，请补全或删除该条目` };
    }
    if (!sourceRef) {
      return { error: `第 ${i + 1} 条 FAQ 必须填写核验来源出处（例如 dossier.json）` };
    }
    cleanFaqs.push({ question, answer, sourceRef });
  }

  const cleanSeoTitle = sanitizeLocalizedRecord(draft.seoTitle, 260);
  const cleanSeoDescription = sanitizeLocalizedRecord(draft.seoDescription, 320);
  const cleanTags = Array.from(
    new Set(draft.tags.map((t) => t.trim().slice(0, 40)).filter(Boolean))
  ).slice(0, 8);
  const cleanSources = Array.from(
    new Set(draft.sourceRefs.map((s) => s.trim().slice(0, 200)).filter(Boolean))
  ).slice(0, 20);
  const cleanRelated = Array.from(new Set(draft.relatedProductSlugs)).slice(0, 6);
  const readingMinutes = Math.max(
    1,
    Math.min(60, Math.round(draft.readingMinutes || 4))
  );
  const authorName =
    draft.authorName.trim().slice(0, 80) ||
    (defaultLocale.startsWith("zh") ? "技术编辑团队" : "Editorial Team");

  const patch: ArticleUpdateRequest = {
    slug: trimmedSlug,
    layout: draft.layout,
    category: trimmedCategory.slice(0, 60),
    tags: cleanTags,
    locales: draft.locales.length > 0 ? draft.locales : [defaultLocale],
    title: cleanTitle,
    summary: cleanSummary,
    ...(cleanSeoTitle ? { seoTitle: cleanSeoTitle } : {}),
    ...(cleanSeoDescription ? { seoDescription: cleanSeoDescription } : {}),
    ...(draft.coverImage ? { coverImage: draft.coverImage } : {}),
    sections: cleanSections,
    faqs: cleanFaqs,
    relatedProductSlugs: cleanRelated,
    sourceRefs: cleanSources.length > 0 ? cleanSources : ["dossier.json"],
    readingMinutes,
    authorName,
  };

  return { patch };
}

/** 将正文按空行拆分为展示段落数组。 */
function splitParagraphs(text: string): string[] {
  return text
    .split(/\n{2,}|\r\n\r\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}

/** 格式化日期时间为紧凑中文展示。 */
function formatShortDate(iso?: string): string {
  if (!iso) return "—";
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso;
  return new Date(ts).toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

/** 渲染已核验站内图片并自动在 raw 预览失败时回退至线上地址。 */
function VerifiedThumb({
  siteSlug,
  mediaPath,
  alt,
  mediaUrlMap,
}: {
  siteSlug: string;
  mediaPath: string;
  alt: string;
  mediaUrlMap: Map<string, string>;
}) {
  const preferredUrl =
    mediaUrlMap.get(mediaPath) ?? buildRawMediaUrl(siteSlug, mediaPath);
  const [src, setSrc] = useState(preferredUrl);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setSrc(mediaUrlMap.get(mediaPath) ?? buildRawMediaUrl(siteSlug, mediaPath));
    setFailed(false);
  }, [siteSlug, mediaPath, mediaUrlMap]);

  if (failed) {
    return (
      <div className="sf-article-lib-cover-placeholder">
        <span>已核验图片：{extractMediaFilename(mediaPath)}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      onError={() => {
        const fallback = buildLiveMediaUrl(siteSlug, mediaPath);
        if (src !== fallback) {
          setSrc(fallback);
        } else {
          setFailed(true);
        }
      }}
    />
  );
}

/** 文章中心外部壳组件：按站点与角色键控重建，彻底隔离换站残留状态。 */
export function ArticlesStudioView(props: ArticlesStudioViewProps) {
  if (!props.selectedSiteSlug) {
    return (
      <Card className="panel-card">
        <Empty description="请先选择要管理的企业站点" />
      </Card>
    );
  }
  return (
    <ArticlesStudioWorkspace
      key={`${props.selectedSiteSlug}:${props.session.role}`}
      {...props}
    />
  );
}

/** 站点自主文章中心主工作台：涵盖文章管理、AI 选题与生成、双栏自设计编辑与实时杂志级预览。 */
function ArticlesStudioWorkspace({
  selectedSiteSlug: slug,
  fromWall,
  site,
  session,
  initialTopic,
  onTopicConsumed,
  onSiteChanged,
}: ArticlesStudioViewProps) {
  const [messageApi, contextHolder] = message.useMessage();
  const [activeTab, setActiveTab] = useState<StudioInnerTab>("library");

  // 工作台数据与辅助资产
  const [workspace, setWorkspace] = useState<SiteArticlesWorkspaceResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [products, setProducts] = useState<ProductEntity[]>([]);
  const [mediaPool, setMediaPool] = useState<SiteMediaAssetItem[]>([]);
  const [mediaLoading, setMediaLoading] = useState(false);

  // Tab 1 筛选状态
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [searchKeyword, setSearchKeyword] = useState("");
  const [busyArticleId, setBusyArticleId] = useState<string | null>(null);
  const [publishBanner, setPublishBanner] = useState<PublishBannerState | null>(null);

  // Tab 2 选题与生成状态
  const [focusInput, setFocusInput] = useState("");
  const [suggestingTopics, setSuggestingTopics] = useState(false);
  const [generatingKey, setGeneratingKey] = useState<string | null>(null);
  const [creatingBlank, setCreatingBlank] = useState(false);
  const [prefillHighlight, setPrefillHighlight] = useState<string | null>(null);
  const [customForm, setCustomForm] = useState<CustomGeneratorForm>({
    topic: "",
    angle: "",
    category: "选型指南",
    layout: "editorial-guide",
    relatedProductSlugs: [],
    origin: "manual",
  });

  // Tab 3 编辑器与预览状态
  const [draft, setDraft] = useState<SiteArticle | null>(null);
  const [editorLocale, setEditorLocale] = useState<string>(site?.default_locale || "zh");
  const [dirty, setDirty] = useState(false);
  const [savingMode, setSavingMode] = useState<"idle" | "save" | "publish" | "unpublish">(
    "idle"
  );
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>({});
  const [mediaPickerTarget, setMediaPickerTarget] = useState<MediaPickerTarget | null>(null);
  const [mediaRoleFilter, setMediaRoleFilter] = useState<MediaRoleFilter>("all");
  const [mediaSearch, setMediaSearch] = useState("");

  const customCardRef = useRef<HTMLDivElement | null>(null);
  const previewScrollRef = useRef<HTMLDivElement | null>(null);
  const lastPrefillSigRef = useRef<string>("");
  const loadSeqRef = useRef(0);

  const canManage = workspace
    ? Boolean(workspace.can_manage && session.role === "admin")
    : session.role === "admin";

  const locales = useMemo(() => {
    const list = workspace?.locales?.length
      ? workspace.locales
      : site?.locales?.length
        ? site.locales
        : ["en", "zh"];
    return Array.from(new Set(list));
  }, [workspace?.locales, site?.locales]);

  const defaultLocale = workspace?.default_locale || site?.default_locale || locales[0] || "en";

  const mediaUrlMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of mediaPool) {
      map.set(item.path, item.preview_url);
    }
    return map;
  }, [mediaPool]);

  const productLabelMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const prod of products) {
      const name = pickLocaleText(prod.names, defaultLocale, defaultLocale, locales, prod.slug);
      map.set(prod.slug, prod.sku ? `${name} (${prod.sku})` : name);
    }
    return map;
  }, [products, defaultLocale, locales]);

  /** 加载当前站点的文章工作台数据。 */
  const loadWorkspace = useCallback(
    async (silent = false) => {
      const seq = ++loadSeqRef.current;
      if (!silent) setLoading(true);
      setLoadError("");
      try {
        const res = await fetchSiteArticles(slug);
        if (seq !== loadSeqRef.current) return;
        setWorkspace(res);
        setEditorLocale((prev) =>
          res.locales.includes(prev) ? prev : res.default_locale || res.locales[0] || "en"
        );
      } catch (err) {
        if (seq !== loadSeqRef.current) return;
        setLoadError(
          err instanceof AdminRequestError ? err.message : "加载文章工作台失败，请稍后重试"
        );
      } finally {
        if (seq === loadSeqRef.current) setLoading(false);
      }
    },
    [slug]
  );

  /** 加载站点核验产品目录，供选题关联产品和编辑器多选使用。 */
  const loadProducts = useCallback(async () => {
    try {
      const res = await fetchSiteProducts(slug);
      setProducts(res.products ?? []);
    } catch {
      setProducts([]);
    }
  }, [slug]);

  /** 加载站点已核验 `/media/*` 实拍资产池，供封面与图文说明模块选图。 */
  const loadMediaPool = useCallback(async () => {
    setMediaLoading(true);
    try {
      const res = await fetchSiteMediaPool(slug);
      setMediaPool(res.items ?? []);
    } catch (err) {
      void messageApi.error(
        err instanceof AdminRequestError ? err.message : "加载已核验媒体池失败"
      );
    } finally {
      setMediaLoading(false);
    }
  }, [slug, messageApi]);

  useEffect(() => {
    void loadWorkspace();
    void loadProducts();
  }, [loadWorkspace, loadProducts]);

  /** 接收来自询盘 CRM 或 SEO/GEO 优化中心的跨工作台选题预填，并自动切到选题生成页高亮展示。 */
  useEffect(() => {
    if (!initialTopic?.topic?.trim()) {
      lastPrefillSigRef.current = "";
      return;
    }
    const signature = JSON.stringify(initialTopic);
    if (lastPrefillSigRef.current === signature) return;
    lastPrefillSigRef.current = signature;

    const origin: ArticleOrigin = initialTopic.origin ?? "manual";
    setCustomForm({
      topic: initialTopic.topic.trim(),
      angle: initialTopic.angle?.trim() ?? "",
      category: initialTopic.category?.trim() || "选型指南",
      layout: initialTopic.layout ?? "editorial-guide",
      relatedProductSlugs: initialTopic.relatedProductSlugs ?? [],
      origin,
      ...(initialTopic.originRef ? { originRef: initialTopic.originRef } : {}),
    });
    setPrefillHighlight(
      origin === "inquiry"
        ? "已从「客户询盘」带入买家关注选题，核对版式与关联产品后即可一键生成"
        : origin === "seo-gap"
          ? "已从「SEO/GEO 优化中心」带入内容缺口选题，确认后可一键自设计生成"
          : "已自动带入推荐选题，确认版式后即可生成文章"
    );
    setActiveTab("topics");
    onTopicConsumed?.();
    window.setTimeout(() => {
      customCardRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }, 120);
  }, [initialTopic, onTopicConsumed]);

  /** 打开单篇文章进入 Tab 3 编辑器并重置未保存标记。 */
  const openArticleInEditor = useCallback(
    (article: SiteArticle) => {
      setDraft(cloneArticle(article));
      setDirty(false);
      setCollapsedSections({});
      setEditorLocale((prev) =>
        article.locales.includes(prev)
          ? prev
          : article.locales[0] || defaultLocale
      );
      setActiveTab("editor");
    },
    [defaultLocale]
  );

  /** 更新编辑器中当前草稿状态并标记为有未保存改动。 */
  const patchDraft = useCallback(
    (updater: (prev: SiteArticle) => SiteArticle) => {
      if (!canManage) return;
      setDraft((prev) => (prev ? updater(prev) : prev));
      setDirty(true);
    },
    [canManage]
  );

  /** 刷新 AI 选题建议，可结合运营输入的关注方向定向策划。 */
  const handleSuggestTopics = useCallback(async () => {
    if (!canManage || suggestingTopics) return;
    setSuggestingTopics(true);
    try {
      const res = await suggestSiteArticleTopics(slug, focusInput);
      setWorkspace((prev) => (prev ? { ...prev, topics: res.topics } : prev));
      void messageApi.success(`已更新 ${res.topics.length} 条高转化文章选题灵感`);
    } catch (err) {
      void messageApi.error(
        err instanceof AdminRequestError ? err.message : "刷新 AI 选题失败，请稍后重试"
      );
    } finally {
      setSuggestingTopics(false);
    }
  }, [canManage, suggestingTopics, slug, focusInput, messageApi]);

  /** 触发 AI 自主选版式、配核验实拍图并生成多语种文章草稿，生成后自动打开编辑器。 */
  const handleGenerateArticle = useCallback(
    async (
      key: string,
      payload: {
        topic: string;
        angle?: string;
        category?: string;
        layout?: ArticleLayout;
        related_product_slugs?: string[];
        origin?: ArticleOrigin;
        origin_ref?: string;
      }
    ) => {
      if (!canManage || generatingKey) return;
      const trimmedTopic = payload.topic.trim();
      if (trimmedTopic.length < 2) {
        void messageApi.warning("请至少输入 2 个字的文章主题");
        return;
      }
      setGeneratingKey(key);
      try {
        const res = await generateSiteArticle(slug, {
          topic: trimmedTopic,
          ...(payload.angle?.trim() ? { angle: payload.angle.trim() } : {}),
          ...(payload.category?.trim() ? { category: payload.category.trim() } : {}),
          ...(payload.layout ? { layout: payload.layout } : {}),
          ...(payload.related_product_slugs?.length
            ? { related_product_slugs: payload.related_product_slugs.slice(0, 6) }
            : {}),
          ...(payload.origin ? { origin: payload.origin } : {}),
          ...(payload.origin_ref?.trim()
            ? { origin_ref: payload.origin_ref.trim() }
            : {}),
        });
        await loadWorkspace(true);
        onSiteChanged?.();
        setPrefillHighlight(null);
        openArticleInEditor(res.article);
        void messageApi.success(
          `AI 已完成多语种文章自设计与排版（版式：${LAYOUT_LABEL_MAP[res.article.layout].label}），可在右侧实时预览后一键发布`
        );
      } catch (err) {
        void messageApi.error(
          err instanceof AdminRequestError ? err.message : "AI 生成文章失败，请稍后重试"
        );
      } finally {
        setGeneratingKey(null);
      }
    },
    [canManage, generatingKey, slug, loadWorkspace, onSiteChanged, openArticleInEditor, messageApi]
  );

  /** 创建空白多语种草稿并直接进入编辑器，方便运营手工撰写。 */
  const handleCreateBlankDraft = useCallback(async () => {
    if (!canManage || creatingBlank) return;
    setCreatingBlank(true);
    try {
      const stamp = Date.now().toString(36);
      const title: Record<string, string> = {};
      const summary: Record<string, string> = {};
      for (const loc of locales) {
        const isZh = loc.startsWith("zh");
        title[loc] = isZh
          ? customForm.topic.trim() || "未命名行业洞察草稿"
          : customForm.topic.trim() || "Untitled Industry Guide Draft";
        summary[loc] = isZh
          ? "基于企业核验档案整理的选型与技术参考摘要，请编辑完善后发布。"
          : "Buyer reference summary grounded in your verified enterprise dossier. Edit and publish when ready.";
      }
      const starterSections: ArticleSection[] = [
        createDefaultSection("prose", locales, 0),
        createDefaultSection("key-takeaways", locales, 1),
        createDefaultSection("cta-banner", locales, 2),
      ];
      const res = await createSiteArticle(slug, {
        slug: `article-${stamp}`,
        layout: customForm.layout,
        category: customForm.category.trim() || "行业洞察",
        tags: [],
        locales,
        title,
        summary,
        sections: starterSections,
        faqs: [createDefaultFaq(locales)],
        relatedProductSlugs: customForm.relatedProductSlugs.slice(0, 6),
        sourceRefs: ["dossier.json"],
        origin: "manual",
      });
      await loadWorkspace(true);
      onSiteChanged?.();
      openArticleInEditor(res.article);
      void messageApi.success("已创建多语种空白草稿，正在进入自设计编辑器");
    } catch (err) {
      void messageApi.error(
        err instanceof AdminRequestError ? err.message : "创建草稿失败，请稍后重试"
      );
    } finally {
      setCreatingBlank(false);
    }
  }, [
    canManage,
    creatingBlank,
    locales,
    customForm.topic,
    customForm.layout,
    customForm.category,
    customForm.relatedProductSlugs,
    slug,
    loadWorkspace,
    onSiteChanged,
    openArticleInEditor,
    messageApi,
  ]);

  /** 展示发布成功后的 Toast 与顶部直达链接横幅。 */
  const notifyArticlePublished = useCallback(
    (
      article: SiteArticle,
      liveUpdated: boolean,
      articleUrl?: string,
      articlesUrl?: string
    ) => {
      const displayTitle = pickLocaleText(
        article.title,
        defaultLocale,
        defaultLocale,
        locales,
        article.slug
      );
      const resolvedArticleUrl =
        articleUrl || buildLiveArticleUrl(slug, defaultLocale, article.slug);
      const resolvedArticlesUrl =
        articlesUrl || buildLiveArticleUrl(slug, defaultLocale);

      setPublishBanner({
        title: displayTitle,
        liveUpdated,
        articleUrl: resolvedArticleUrl,
        articlesUrl: resolvedArticlesUrl,
        actionLabel: liveUpdated ? "已发布上线并同步独立站" : "已标记为发布状态",
      });

      void messageApi.success({
        duration: 6,
        content: (
          <Space size={8}>
            <span>
              {liveUpdated
                ? `《${displayTitle}》已发布上线！`
                : `《${displayTitle}》已设为已发布（站点上线后自动展示）`}
            </span>
            {liveUpdated && (
              <a
                href={resolvedArticleUrl}
                target="_blank"
                rel="noopener noreferrer"
                style={{ fontWeight: 600 }}
              >
                打开正式页 ↗
              </a>
            )}
          </Space>
        ),
      });
    },
    [defaultLocale, locales, slug, messageApi]
  );

  /** 在列表或编辑器中切换文章状态（一键发布、撤回草稿或归档）。 */
  const handleTransitionStatus = useCallback(
    async (
      article: SiteArticle,
      action: "publish" | "unpublish" | "archive"
    ) => {
      if (!canManage) return;
      setBusyArticleId(article.id);
      if (draft?.id === article.id) {
        setSavingMode(action === "publish" ? "publish" : "unpublish");
      }
      try {
        const res = await transitionSiteArticle(slug, article.id, action);
        await loadWorkspace(true);
        onSiteChanged?.();
        if (draft?.id === article.id) {
          setDraft(cloneArticle(res.article));
          setDirty(false);
        }
        if (action === "publish") {
          notifyArticlePublished(
            res.article,
            Boolean(res.live_updated),
            res.article_url,
            res.articles_url
          );
        } else if (action === "unpublish") {
          void messageApi.success(
            res.live_updated
              ? "已撤回为草稿并同步从线上站点下线"
              : "已撤回为草稿"
          );
        } else {
          void messageApi.success("文章已归档");
        }
      } catch (err) {
        void messageApi.error(
          err instanceof AdminRequestError ? err.message : "切换文章状态失败，请稍后重试"
        );
      } finally {
        setBusyArticleId(null);
        setSavingMode("idle");
      }
    },
    [
      canManage,
      draft?.id,
      slug,
      loadWorkspace,
      onSiteChanged,
      notifyArticlePublished,
      messageApi,
    ]
  );

  /** 删除指定文章并在需要时同步更新线上版本与编辑器状态。 */
  const handleDeleteArticle = useCallback(
    async (article: SiteArticle) => {
      if (!canManage) return;
      setBusyArticleId(article.id);
      try {
        const res = await deleteSiteArticle(slug, article.id);
        await loadWorkspace(true);
        onSiteChanged?.();
        if (draft?.id === article.id) {
          setDraft(null);
          setDirty(false);
        }
        void messageApi.success(
          res.live_updated ? "已删除文章并同步更新线上独立站" : "已删除文章草稿"
        );
      } catch (err) {
        void messageApi.error(
          err instanceof AdminRequestError ? err.message : "删除文章失败，请稍后重试"
        );
      } finally {
        setBusyArticleId(null);
      }
    },
    [canManage, slug, loadWorkspace, onSiteChanged, draft?.id, messageApi]
  );

  /** 在 Tab 3 保存草稿，或保存并一键发布上线。 */
  const handleSaveEditor = useCallback(
    async (andPublish: boolean) => {
      if (!canManage || !draft || savingMode !== "idle") return;
      const validated = buildValidatedArticlePatch(draft, defaultLocale);
      if ("error" in validated) {
        void messageApi.warning(validated.error);
        return;
      }

      setSavingMode(andPublish ? "publish" : "save");
      try {
        const saved = await updateSiteArticle(slug, draft.id, validated.patch);
        let finalRes = saved;
        if (andPublish && saved.article.status !== "published") {
          finalRes = await transitionSiteArticle(slug, draft.id, "publish");
        }
        await loadWorkspace(true);
        onSiteChanged?.();
        setDraft(cloneArticle(finalRes.article));
        setDirty(false);

        if (andPublish || finalRes.article.status === "published") {
          notifyArticlePublished(
            finalRes.article,
            Boolean(finalRes.live_updated),
            finalRes.article_url,
            finalRes.articles_url
          );
        } else {
          void messageApi.success("文章草稿已保存");
        }
      } catch (err) {
        void messageApi.error(
          err instanceof AdminRequestError ? err.message : "保存文章失败，请核对内容后重试"
        );
      } finally {
        setSavingMode("idle");
      }
    },
    [
      canManage,
      draft,
      savingMode,
      defaultLocale,
      slug,
      loadWorkspace,
      onSiteChanged,
      notifyArticlePublished,
      messageApi,
    ]
  );

  /** 打开已核验实拍图选择器弹窗，并按需加载站点媒体池。 */
  const openMediaPicker = useCallback(
    (target: MediaPickerTarget) => {
      if (!canManage) return;
      setMediaPickerTarget(target);
      setMediaRoleFilter("all");
      setMediaSearch("");
      void loadMediaPool();
    },
    [canManage, loadMediaPool]
  );

  /** 选定已核验媒体路径并回填至封面图或指定章节配图。 */
  const handleSelectVerifiedMedia = useCallback(
    (asset: SiteMediaAssetItem) => {
      if (!mediaPickerTarget || !canManage) return;
      if (mediaPickerTarget.kind === "cover") {
        patchDraft((prev) => ({ ...prev, coverImage: asset.path }));
      } else {
        const targetIndex = mediaPickerTarget.sectionIndex;
        patchDraft((prev) => {
          const nextSections = prev.sections.map((sec, idx) =>
            idx === targetIndex
              ? {
                  ...sec,
                  imagePath: asset.path,
                  imageCaption: sec.imageCaption?.[editorLocale]?.trim()
                    ? sec.imageCaption
                    : {
                        ...(sec.imageCaption ?? {}),
                        [editorLocale]: asset.label,
                      },
                }
              : sec
          );
          return { ...prev, sections: nextSections };
        });
      }
      setMediaPickerTarget(null);
      void messageApi.success(`已选用已核验图片：${asset.label}`);
    },
    [mediaPickerTarget, canManage, patchDraft, editorLocale, messageApi]
  );

  // ==================== 衍生统计与过滤列表 ====================
  const articles = useMemo(() => {
    const list = workspace?.articles ?? [];
    if (!fromWall) return list;
    return [...list].sort((a, b) => Number(b.status === "draft") - Number(a.status === "draft"));
  }, [fromWall, workspace?.articles]);
  const topics = useMemo(() => workspace?.topics ?? [], [workspace?.topics]);

  /** 将已有选题带入可编辑表单，实际生成与发布仍需用户分别操作。 */
  function prepareTopic(item: ArticleTopicSuggestion) {
    if (!canManage || generatingKey) return;
    setCustomForm({
      topic: item.topic,
      angle: item.angle,
      category: item.category,
      layout: item.recommended_layout,
      relatedProductSlugs: [...item.related_product_slugs],
      origin: item.origin,
      originRef: item.origin_ref,
    });
    setPrefillHighlight("已带入选题，可修改主题、角度与关联产品后再生成。");
    setActiveTab("topics");
    window.requestAnimationFrame(() => {
      customCardRef.current?.scrollIntoView({ block: "nearest" });
      customCardRef.current?.querySelector<HTMLInputElement>("#sf-custom-topic")?.focus();
    });
  }

  const statusCounts = useMemo(() => {
    let published = 0;
    let draftCount = 0;
    let archived = 0;
    for (const item of articles) {
      if (item.status === "published") published += 1;
      else if (item.status === "archived") archived += 1;
      else draftCount += 1;
    }
    return { all: articles.length, published, draft: draftCount, archived };
  }, [articles]);

  const filteredArticles = useMemo(() => {
    const kw = searchKeyword.trim().toLowerCase();
    return articles.filter((item) => {
      if (statusFilter !== "all" && item.status !== statusFilter) return false;
      if (!kw) return true;
      const allTitles = Object.values(item.title).join(" ").toLowerCase();
      const allSummaries = Object.values(item.summary).join(" ").toLowerCase();
      return (
        allTitles.includes(kw) ||
        allSummaries.includes(kw) ||
        item.slug.toLowerCase().includes(kw) ||
        item.category.toLowerCase().includes(kw) ||
        item.tags.some((t) => t.toLowerCase().includes(kw))
      );
    });
  }, [articles, statusFilter, searchKeyword]);

  const filteredMediaPool = useMemo(() => {
    const kw = mediaSearch.trim().toLowerCase();
    return mediaPool.filter((item) => {
      if (mediaRoleFilter !== "all" && item.source_role !== mediaRoleFilter) {
        return false;
      }
      if (!kw) return true;
      return (
        item.label.toLowerCase().includes(kw) ||
        item.path.toLowerCase().includes(kw) ||
        (item.related_sku?.toLowerCase().includes(kw) ?? false)
      );
    });
  }, [mediaPool, mediaRoleFilter, mediaSearch]);

  // ==================== 编辑器章节与 FAQ 交互辅助 ====================
  const updateSection = useCallback(
    (index: number, updater: (sec: ArticleSection) => ArticleSection) => {
      patchDraft((prev) => ({
        ...prev,
        sections: prev.sections.map((sec, idx) =>
          idx === index ? updater(sec) : sec
        ),
      }));
    },
    [patchDraft]
  );

  const moveSection = useCallback(
    (index: number, direction: -1 | 1) => {
      patchDraft((prev) => {
        const nextIdx = index + direction;
        if (nextIdx < 0 || nextIdx >= prev.sections.length) return prev;
        const copy = [...prev.sections];
        const [moved] = copy.splice(index, 1);
        copy.splice(nextIdx, 0, moved);
        return { ...prev, sections: copy };
      });
    },
    [patchDraft]
  );

  const addSection = useCallback(
    (kind: ArticleSectionKind) => {
      if (!draft || draft.sections.length >= 10) {
        void messageApi.warning("单篇文章最多支持编排 10 个章节");
        return;
      }
      const next = createDefaultSection(kind, locales, draft.sections.length);
      patchDraft((prev) => ({
        ...prev,
        sections: [...prev.sections, next],
      }));
    },
    [draft, locales, patchDraft, messageApi]
  );

  const removeSection = useCallback(
    (index: number) => {
      if (!draft || draft.sections.length <= 1) {
        void messageApi.warning("文章至少保留 1 个章节");
        return;
      }
      patchDraft((prev) => ({
        ...prev,
        sections: prev.sections.filter((_, idx) => idx !== index),
      }));
    },
    [draft, patchDraft, messageApi]
  );

  const addFaq = useCallback(() => {
    if (!draft) return;
    if ((draft.faqs?.length ?? 0) >= 8) {
      void messageApi.warning("单篇文章最多添加 8 条文末 FAQ");
      return;
    }
    patchDraft((prev) => ({
      ...prev,
      faqs: [...(prev.faqs ?? []), createDefaultFaq(locales)],
    }));
  }, [draft, locales, patchDraft, messageApi]);

  const updateFaq = useCallback(
    (index: number, updater: (faq: ArticleFaqItem) => ArticleFaqItem) => {
      patchDraft((prev) => ({
        ...prev,
        faqs: (prev.faqs ?? []).map((item, idx) =>
          idx === index ? updater(item) : item
        ),
      }));
    },
    [patchDraft]
  );

  const removeFaq = useCallback(
    (index: number) => {
      patchDraft((prev) => ({
        ...prev,
        faqs: (prev.faqs ?? []).filter((_, idx) => idx !== index),
      }));
    },
    [patchDraft]
  );

  // ==================== 实时预览渲染数据 ====================
  const previewModel = useMemo(() => {
    if (!draft) return null;
    const title = pickLocaleText(
      draft.title,
      editorLocale,
      defaultLocale,
      locales,
      "未填写标题"
    );
    const summary = pickLocaleText(
      draft.summary,
      editorLocale,
      defaultLocale,
      locales,
      ""
    );
    const toc = draft.sections.map((sec, idx) => ({
      id: sec.id,
      anchorId: `sf-prev-sec-${idx}`,
      indexLabel: String(idx + 1).padStart(2, "0"),
      heading: pickLocaleText(
        sec.heading,
        editorLocale,
        defaultLocale,
        locales,
        `章节 ${idx + 1}`
      ),
    }));

    const completeLocaleCount = locales.filter((loc) =>
      isLocaleComplete(draft, loc)
    ).length;
    const validFaqCount = (draft.faqs ?? []).filter(
      (f) =>
        Boolean(pickLocaleText(f.question, editorLocale, defaultLocale, locales)) &&
        Boolean(pickLocaleText(f.answer, editorLocale, defaultLocale, locales)) &&
        Boolean(f.sourceRef.trim())
    ).length;
    const articleSchemaReady =
      Boolean(title.trim()) &&
      Boolean(summary.trim()) &&
      SLUG_RE.test(draft.slug.trim()) &&
      draft.sections.length > 0;

    return {
      title,
      summary,
      toc,
      completeLocaleCount,
      validFaqCount,
      articleSchemaReady,
      faqSchemaReady: validFaqCount > 0,
    };
  }, [draft, editorLocale, defaultLocale, locales]);

  const currentMediaSelection = useMemo(() => {
    if (!mediaPickerTarget || !draft) return "";
    if (mediaPickerTarget.kind === "cover") return draft.coverImage ?? "";
    return draft.sections[mediaPickerTarget.sectionIndex]?.imagePath ?? "";
  }, [mediaPickerTarget, draft]);

  const liveChannelUrl = buildLiveArticleUrl(slug, defaultLocale);
  const siteDisplayName = site?.name || slug;
  const publishedCount = workspace?.published_count ?? statusCounts.published;
  const draftCount = workspace?.draft_count ?? statusCounts.draft;

  return (
    <div className="sf-articles">
      {contextHolder}

      {/* ==================== 1. Top Hero Strip & 3-Step Flow ==================== */}
      <section className="sf-articles-hero" aria-label="文章中心工作台概览">
        <div className="sf-articles-hero-top">
          {fromWall ? <div className="sf-wall-panel-heading">
            <h1>文章发布</h1><span>草稿 {draftCount} 篇 · 已发布 {publishedCount} 篇</span>
          </div> : <div className="sf-articles-hero-copy">
            <span className="sf-articles-hero-eyebrow">
              <StarOutlined /> 自主排版 · 多语种发布 · AI 搜索引用引擎
            </span>
            <h1>文章中心 · 自我设计与发布</h1>
            <p>
              结合本站核验产品档案、真实客户询盘与 SEO/GEO 缺口，由 AI 自动挑选杂志级版式并配齐站内实拍图，在线实时预览后一键发布同步至独立站与站点地图。
            </p>
          </div>}
          <div className="sf-articles-hero-actions">
            <Button
              icon={<BulbOutlined />}
              loading={suggestingTopics}
              onClick={() => {
                setActiveTab("topics");
                if (canManage) {
                  void handleSuggestTopics();
                }
              }}
            >
              AI 推荐选题
            </Button>
            {canManage && (
              <Button
                type="primary"
                icon={<ThunderboltOutlined />}
                onClick={() => {
                  setActiveTab("topics");
                  window.setTimeout(() => {
                    customCardRef.current?.scrollIntoView({
                      behavior: "smooth",
                      block: "nearest",
                    });
                  }, 80);
                }}
              >
                新建 / AI 生成文章
              </Button>
            )}
            {publishedCount > 0 && (
              <Button
                icon={<ExportOutlined />}
                href={liveChannelUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                打开线上文章频道
              </Button>
            )}
          </div>
        </div>

        {!fromWall && <><div className="sf-articles-hero-meta">
          <span className="sf-articles-stat-chip">
            当前站点：<strong>{siteDisplayName}</strong>
          </span>
          <span className="sf-articles-stat-chip is-live">
            已发布：<strong>{publishedCount}</strong> 篇
          </span>
          <span className="sf-articles-stat-chip is-draft">
            草稿：<strong>{draftCount}</strong> 篇
          </span>
          <span className="sf-articles-stat-chip">
            支持语种：<strong>{locales.map((l) => l.toUpperCase()).join(" / ")}</strong>
          </span>
        </div>

        <div className="sf-articles-flow-strip">
          <div className="sf-articles-flow-step">
            <span className="sf-articles-flow-num">1</span>
            <div className="sf-articles-flow-text">
              <strong>AI 洞察选题</strong>
              <span>自动从客户询盘、SEO 缺口与产品矩阵中提炼高转化主题</span>
            </div>
          </div>
          <div className="sf-articles-flow-step">
            <span className="sf-articles-flow-num">2</span>
            <div className="sf-articles-flow-text">
              <strong>自主设计与实时排版</strong>
              <span>4 套杂志级视觉版式随心切换，全站核验实拍图一键配图</span>
            </div>
          </div>
          <div className="sf-articles-flow-step">
            <span className="sf-articles-flow-num">3</span>
            <div className="sf-articles-flow-text">
              <strong>一键热发布同步上线</strong>
              <span>即时重编独立站文章频道、Article + FAQPage 结构化数据与站点地图</span>
            </div>
          </div>
        </div></>}
      </section>

      {!canManage && (
        <Alert
          type="info"
          showIcon
          message="当前账号为只读查看视角"
          description="您可自由浏览本站文章列表、AI 选题建议以及多语种杂志级排版预览；文章生成、编辑、发布与删除操作仅限系统管理员执行。"
        />
      )}

      {loadError && (
        <Alert
          type="error"
          showIcon
          message={loadError}
          action={
            <Button size="small" onClick={() => void loadWorkspace()}>
              重新加载
            </Button>
          }
        />
      )}

      {publishBanner && (
        <Alert
          type="success"
          showIcon
          closable
          onClose={() => setPublishBanner(null)}
          message={`${publishBanner.actionLabel}：《${publishBanner.title}》`}
          description={
            publishBanner.liveUpdated
              ? "独立站文章详情页、频道列表、多语种 Hreflang、JSON-LD 与 sitemap.xml 已全部同步更新。"
              : "文章已切换为「已发布」状态；当前站点尚未首次发布上线，待站点正式上线后该文章将自动对外公开。"
          }
          action={
            publishBanner.liveUpdated && publishBanner.articleUrl ? (
              <Space wrap>
                <Button
                  size="small"
                  type="primary"
                  icon={<ExportOutlined />}
                  href={publishBanner.articleUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  打开正式文章页
                </Button>
                {publishBanner.articlesUrl && (
                  <Button
                    size="small"
                    href={publishBanner.articlesUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    查看文章频道
                  </Button>
                )}
              </Space>
            ) : undefined
          }
        />
      )}

      {/* ==================== 2. 3 Clear Inner Tabs ==================== */}
      <Card className="panel-card sf-articles-tabs-card">
        <Tabs
          className="sf-articles-tabs"
          activeKey={activeTab}
          onChange={(key) => setActiveTab(key as StudioInnerTab)}
          items={[
            {
              key: "library",
              label: (
                <span className="sf-articles-tab-label">
                  <BookOutlined />
                  <span>文章管理</span>
                  <span className="sf-articles-tab-badge">{articles.length}</span>
                </span>
              ),
              children: (
                <div>
                  <div className="sf-articles-toolbar">
                    <div className="sf-articles-toolbar-left">
                      <div className="sf-status-pills" style={{ marginBlockEnd: 0 }}>
                        {(
                          [
                            { key: "all", label: "全部", count: statusCounts.all },
                            {
                              key: "published",
                              label: "已发布",
                              count: statusCounts.published,
                              tone: "is-won",
                            },
                            {
                              key: "draft",
                              label: "草稿",
                              count: statusCounts.draft,
                              tone: "is-new",
                            },
                            {
                              key: "archived",
                              label: "已归档",
                              count: statusCounts.archived,
                            },
                          ] as Array<{
                            key: StatusFilter;
                            label: string;
                            count: number;
                            tone?: string;
                          }>
                        ).map((pill) => (
                          <button
                            key={pill.key}
                            type="button"
                            className={`sf-status-pill ${pill.tone ?? ""} ${
                              statusFilter === pill.key ? "is-active" : ""
                            }`}
                            onClick={() => setStatusFilter(pill.key)}
                          >
                            <span>{pill.label}</span>
                            <span className="sf-status-pill-count">{pill.count}</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="sf-articles-toolbar-right">
                      <Input
                        allowClear
                        prefix={<SearchOutlined />}
                        placeholder="搜索标题、分类、标签或路径..."
                        value={searchKeyword}
                        onChange={(e) => setSearchKeyword(e.target.value)}
                        style={{ inlineSize: 240 }}
                      />
                      <Button
                        icon={<ReloadOutlined />}
                        loading={loading}
                        onClick={() => void loadWorkspace()}
                      >
                        刷新
                      </Button>
                      {canManage && (
                        <Button
                          icon={<PlusOutlined />}
                          loading={creatingBlank}
                          onClick={() => void handleCreateBlankDraft()}
                        >
                          新建空白草稿
                        </Button>
                      )}
                    </div>
                  </div>

                  {loading ? (
                    <Skeleton active paragraph={{ rows: 6 }} />
                  ) : fromWall && !articles.length && topics.length > 0 && statusFilter === "all" && !searchKeyword.trim() ? (
                    <section aria-label="首篇文章推荐选题" className="sf-wall-topics">
                      <div>
                        <strong>首篇文章可以从这些选题开始</strong>
                        <Button type="link" onClick={() => setActiveTab("topics")}>查看全部 {topics.length} 个选题</Button>
                      </div>
                      {topics.slice(0, 3).map(item => <article key={item.id}>
                        <Tag color={ORIGIN_META[item.origin].color}>{ORIGIN_META[item.origin].topicLabel}</Tag>
                        <div>
                          <h3>{item.topic}</h3>
                          <p>{item.angle || item.reason}</p>
                        </div>
                        {canManage && <Button disabled={!!generatingKey} onClick={() => prepareTopic(item)}>编辑选题</Button>}
                      </article>)}
                    </section>
                  ) : filteredArticles.length === 0 ? (
                    <Empty
                      description={
                        articles.length === 0
                          ? "当前站点还没有文章，去「AI 选题灵感」一键生成首篇深度图文文章吧"
                          : "没有符合当前筛选条件的文章"
                      }
                    >
                      {articles.length === 0 && canManage && (
                        <Space>
                          <Button
                            type="primary"
                            icon={<BulbOutlined />}
                            onClick={() => setActiveTab("topics")}
                          >
                            去挑选 AI 选题并生成
                          </Button>
                          <Button
                            icon={<PlusOutlined />}
                            loading={creatingBlank}
                            onClick={() => void handleCreateBlankDraft()}
                          >
                            手工新建草稿
                          </Button>
                        </Space>
                      )}
                    </Empty>
                  ) : (
                    <div className="sf-articles-grid">
                      {filteredArticles.map((article) => {
                        const titleText = pickLocaleText(
                          article.title,
                          defaultLocale,
                          defaultLocale,
                          locales,
                          article.slug
                        );
                        const summaryText = pickLocaleText(
                          article.summary,
                          defaultLocale,
                          defaultLocale,
                          locales,
                          ""
                        );
                        const statusInfo = STATUS_META[article.status];
                        const layoutInfo = LAYOUT_LABEL_MAP[article.layout];
                        const originInfo = ORIGIN_META[article.origin];
                        const liveUrl = buildLiveArticleUrl(
                          slug,
                          defaultLocale,
                          article.slug
                        );
                        const isBusy = busyArticleId === article.id;

                        return (
                          <article key={article.id} className="sf-article-lib-card">
                            <div className="sf-article-lib-cover">
                              {article.coverImage ? (
                                <VerifiedThumb
                                  siteSlug={slug}
                                  mediaPath={article.coverImage}
                                  alt={titleText}
                                  mediaUrlMap={mediaUrlMap}
                                />
                              ) : (
                                <div className="sf-article-lib-cover-placeholder">
                                  <div>
                                    <PictureOutlined style={{ fontSize: 22 }} />
                                    <div style={{ marginBlockStart: 4 }}>
                                      暂未设置封面实拍图
                                    </div>
                                  </div>
                                </div>
                              )}
                              <div className="sf-article-lib-cover-badges">
                                <Tag
                                  color={statusInfo.color}
                                  style={{ marginInlineEnd: 0, fontWeight: 600 }}
                                >
                                  {statusInfo.label}
                                </Tag>
                                <Tag
                                  color={layoutInfo.color}
                                  style={{ marginInlineEnd: 0 }}
                                >
                                  {layoutInfo.label}
                                </Tag>
                              </div>
                            </div>

                            <div className="sf-article-lib-body">
                              <div className="sf-article-lib-kicker">
                                <Tag style={{ marginInlineEnd: 0 }}>{article.category}</Tag>
                                <Tag
                                  color={originInfo.color}
                                  style={{ marginInlineEnd: 0 }}
                                >
                                  {originInfo.label}
                                </Tag>
                                <span className="mono-chip">/{article.slug}</span>
                              </div>

                              <h3 className="sf-article-lib-title" title={titleText}>
                                {titleText}
                              </h3>

                              {summaryText && (
                                <p className="sf-article-lib-summary">{summaryText}</p>
                              )}

                              <div className="sf-article-lib-meta">
                                <span>
                                  <ClockCircleOutlined /> 约 {article.readingMinutes} 分钟阅读
                                </span>
                                <span>{article.sections.length} 个章节</span>
                                <span>{article.faqs?.length ?? 0} 条 FAQ</span>
                                <span>更新于 {formatShortDate(article.updatedAt)}</span>
                              </div>

                              <div className="sf-article-lib-locales">
                                {locales.map((loc) => {
                                  const ok = isLocaleComplete(article, loc);
                                  return (
                                    <Tag
                                      key={loc}
                                      color={ok ? "success" : "warning"}
                                      style={{ marginInlineEnd: 0, fontSize: 11 }}
                                    >
                                      {loc.toUpperCase()} {ok ? "✓" : "待补"}
                                    </Tag>
                                  );
                                })}
                              </div>
                            </div>

                            <footer className="sf-article-lib-footer">
                              <Space size={6} wrap>
                                <Button
                                  size="small"
                                  type="primary"
                                  ghost
                                  icon={canManage ? <EditOutlined /> : <EyeOutlined />}
                                  onClick={() => openArticleInEditor(article)}
                                >
                                  {canManage ? "编辑与排版" : "查看与预览"}
                                </Button>

                                {canManage && article.status !== "published" && (
                                  <Button
                                    size="small"
                                    type="primary"
                                    icon={<CloudUploadOutlined />}
                                    loading={isBusy}
                                    onClick={() =>
                                      void handleTransitionStatus(article, "publish")
                                    }
                                  >
                                    一键发布上线
                                  </Button>
                                )}

                                {canManage && article.status === "published" && (
                                  <Popconfirm
                                    title="确认将该文章撤回为草稿？"
                                    description="撤回后线上独立站将自动移除此文章页面，内容会完整保留在草稿箱。"
                                    okText="确认撤回"
                                    cancelText="取消"
                                    onConfirm={() =>
                                      void handleTransitionStatus(article, "unpublish")
                                    }
                                  >
                                    <Button
                                      size="small"
                                      icon={<RollbackOutlined />}
                                      loading={isBusy}
                                    >
                                      撤回为草稿
                                    </Button>
                                  </Popconfirm>
                                )}

                                {canManage && article.status === "draft" && (
                                  <Popconfirm
                                    title="确认将该草稿归档？"
                                    description="归档后可在「已归档」筛选中随时恢复或发布。"
                                    okText="确认归档"
                                    cancelText="取消"
                                    onConfirm={() =>
                                      void handleTransitionStatus(article, "archive")
                                    }
                                  >
                                    <Button size="small" loading={isBusy}>
                                      归档
                                    </Button>
                                  </Popconfirm>
                                )}

                                {canManage && article.status === "archived" && (
                                  <Button
                                    size="small"
                                    icon={<RollbackOutlined />}
                                    loading={isBusy}
                                    onClick={() =>
                                      void handleTransitionStatus(article, "unpublish")
                                    }
                                  >
                                    恢复为草稿
                                  </Button>
                                )}

                                {article.status === "published" && (
                                  <Button
                                    size="small"
                                    icon={<ExportOutlined />}
                                    href={liveUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                  >
                                    打开正式页
                                  </Button>
                                )}
                              </Space>

                              {canManage && (
                                <Popconfirm
                                  title="确定永久删除这篇文章吗？"
                                  description={
                                    article.status === "published"
                                      ? "该文章当前在线上展示，删除后将自动重编并从正式独立站移除。"
                                      : "删除后将无法恢复，请确认。"
                                  }
                                  okText="确认删除"
                                  okButtonProps={{ danger: true }}
                                  cancelText="取消"
                                  onConfirm={() => void handleDeleteArticle(article)}
                                >
                                  <Button
                                    size="small"
                                    danger
                                    type="text"
                                    icon={<DeleteOutlined />}
                                    loading={isBusy}
                                    aria-label={`删除文章 ${titleText}`}
                                  >
                                    删除
                                  </Button>
                                </Popconfirm>
                              )}
                            </footer>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </div>
              ),
            },
            {
              key: "topics",
              label: (
                <span className="sf-articles-tab-label">
                  <BulbOutlined />
                  <span>AI 选题灵感</span>
                  <span className="sf-articles-tab-badge">{topics.length}</span>
                </span>
              ),
              children: (
                <div className="sf-topics-layout">
                  {/* 自定义主题生成与跨模块预填区 */}
                  <div
                    ref={customCardRef}
                    className={`sf-topic-custom-card ${
                      prefillHighlight ? "is-prefilled" : ""
                    }`}
                  >
                    <div className="sf-topic-custom-head">
                      <div>
                        <h2>
                          <ThunderboltOutlined style={{ color: "var(--adm-primary)" }} />
                          <span>自定义主题 · AI 自设计生成文章</span>
                        </h2>
                        <p>
                          输入您想写的选题或从下方灵感卡片一键带入，AI 将基于本站已核验事实和实拍图库自动完成多语种排版。
                        </p>
                      </div>
                      {prefillHighlight && (
                        <Tag color="processing" style={{ marginInlineEnd: 0 }}>
                          已自动带入联动选题
                        </Tag>
                      )}
                    </div>

                    {prefillHighlight && (
                      <Alert
                        type="info"
                        showIcon
                        closable
                        onClose={() => setPrefillHighlight(null)}
                        message={prefillHighlight}
                        style={{ marginBlockEnd: 14 }}
                      />
                    )}

                    <div className="sf-topic-form-grid">
                      <div className="sf-topic-form-field">
                        <label className="sf-field-label" htmlFor="sf-custom-topic">
                          <span>文章主题 *</span>
                          <span className="sf-field-hint">
                            建议包含买家核心问题或产品品类
                          </span>
                        </label>
                        <Input
                          id="sf-custom-topic"
                          disabled={!canManage}
                          maxLength={240}
                          placeholder="例如：不锈钢抛光产线如何按产能与光洁度选型？"
                          value={customForm.topic}
                          onChange={(e) =>
                            setCustomForm((prev) => ({ ...prev, topic: e.target.value }))
                          }
                        />
                      </div>

                      <div className="sf-topic-form-field">
                        <label className="sf-field-label" htmlFor="sf-custom-category">
                          <span>文章分类</span>
                          <span className="sf-field-hint">用于独立站频道分组展示</span>
                        </label>
                        <Select
                          id="sf-custom-category"
                          disabled={!canManage}
                          mode="tags"
                          maxCount={1}
                          value={customForm.category ? [customForm.category] : []}
                          options={QUICK_CATEGORIES.map((c) => ({ label: c, value: c }))}
                          placeholder="选择或输入自定义分类"
                          onChange={(vals) =>
                            setCustomForm((prev) => ({
                              ...prev,
                              category: vals[0]?.trim() || "选型指南",
                            }))
                          }
                        />
                      </div>

                      <div className="sf-topic-form-field is-full">
                        <label className="sf-field-label" htmlFor="sf-custom-angle">
                          <span>切入角度与重点方向（可选）</span>
                          <span className="sf-field-hint">
                            可补充目标国家、工况痛点或想重点突出的数据维度
                          </span>
                        </label>
                        <Input.TextArea
                          id="sf-custom-angle"
                          disabled={!canManage}
                          rows={2}
                          maxLength={400}
                          placeholder="例如：重点对比四工位与多工位机型在批量件抛光节拍、能耗与维护成本上的差异，结合站内认证与实测参数说明"
                          value={customForm.angle}
                          onChange={(e) =>
                            setCustomForm((prev) => ({ ...prev, angle: e.target.value }))
                          }
                        />
                      </div>

                      <div className="sf-topic-form-field is-full">
                        <span className="sf-field-label">
                          <span>选择视觉排版预设（4 套杂志级版式）</span>
                          <span className="sf-field-hint">
                            生成后仍可在编辑器随时切换预览
                          </span>
                        </span>
                        <div
                          className="sf-layout-picker-grid"
                          role="radiogroup"
                          aria-label="选择文章排版预设"
                        >
                          {LAYOUT_PRESETS.map((preset) => {
                            const selected = customForm.layout === preset.value;
                            return (
                              <label
                                key={preset.value}
                                className={`sf-layout-choice ${
                                  selected ? "is-selected" : ""
                                } ${!canManage ? "is-disabled" : ""}`}
                              >
                                <input
                                  type="radio"
                                  name="sf-custom-layout"
                                  value={preset.value}
                                  disabled={!canManage}
                                  checked={selected}
                                  onChange={() =>
                                    setCustomForm((prev) => ({
                                      ...prev,
                                      layout: preset.value,
                                    }))
                                  }
                                />
                                <div
                                  className={`sf-layout-wireframe is-${preset.value}`}
                                  aria-hidden="true"
                                >
                                  <span />
                                  <span />
                                  <span />
                                </div>
                                <div className="sf-layout-choice-head">
                                  <strong>{preset.label}</strong>
                                  {selected && (
                                    <CheckCircleOutlined
                                      style={{ color: "var(--adm-primary)" }}
                                    />
                                  )}
                                </div>
                                <span className="sf-layout-choice-desc">
                                  {preset.description}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      </div>

                      <div className="sf-topic-form-field is-full">
                        <label className="sf-field-label" htmlFor="sf-custom-products">
                          <span>关联本站核验产品（可选，最多 6 款）</span>
                          <span className="sf-field-hint">
                            文章底部将自动挂载对应产品卡片并引用其核验参数
                          </span>
                        </label>
                        <Select
                          id="sf-custom-products"
                          mode="multiple"
                          allowClear
                          disabled={!canManage}
                          maxCount={6}
                          placeholder="留空则由 AI 自动按主题匹配相关产品"
                          value={customForm.relatedProductSlugs}
                          options={products.map((prod) => ({
                            value: prod.slug,
                            label: productLabelMap.get(prod.slug) ?? prod.slug,
                          }))}
                          onChange={(vals) =>
                            setCustomForm((prev) => ({
                              ...prev,
                              relatedProductSlugs: vals,
                            }))
                          }
                        />
                      </div>
                    </div>

                    <div
                      style={{
                        display: "flex",
                        flexWrap: "wrap",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 10,
                        marginBlockStart: 16,
                      }}
                    >
                      <span className="muted-text" style={{ fontSize: 12 }}>
                        零幻觉承诺：正文量化指标、认证与配图均严格溯源至本站企业核验档案与 `/media/*` 实拍库。
                      </span>
                      <Space wrap>
                        <Button
                          icon={<PlusOutlined />}
                          disabled={!canManage || Boolean(generatingKey)}
                          loading={creatingBlank}
                          onClick={() => void handleCreateBlankDraft()}
                        >
                          新建空白草稿
                        </Button>
                        <Button
                          type="primary"
                          icon={<StarOutlined />}
                          disabled={!canManage || !customForm.topic.trim()}
                          loading={generatingKey === "__custom__"}
                          onClick={() =>
                            void handleGenerateArticle("__custom__", {
                              topic: customForm.topic,
                              angle: customForm.angle,
                              category: customForm.category,
                              layout: customForm.layout,
                              related_product_slugs: customForm.relatedProductSlugs,
                              origin: customForm.origin,
                              origin_ref: customForm.originRef,
                            })
                          }
                        >
                          立即自设计生成文章
                        </Button>
                      </Space>
                    </div>
                  </div>

                  {/* AI 选题推荐筛选条 */}
                  <div className="sf-topics-discover-bar">
                    <div className="sf-topics-discover-input">
                      <Input
                        allowClear
                        disabled={!canManage}
                        prefix={<BulbOutlined style={{ color: "var(--adm-primary)" }} />}
                        placeholder="输入期望聚焦的选题方向（可选），例如：外贸选型指南 / 激光切割应用场景 / 出口资质认证"
                        value={focusInput}
                        onChange={(e) => setFocusInput(e.target.value)}
                        onPressEnter={() => {
                          if (canManage) void handleSuggestTopics();
                        }}
                      />
                    </div>
                    <Button
                      type="primary"
                      ghost
                      icon={<ReloadOutlined />}
                      disabled={!canManage}
                      loading={suggestingTopics}
                      onClick={() => void handleSuggestTopics()}
                    >
                      刷新 AI 选题
                    </Button>
                  </div>

                  {generatingKey && (
                    <Alert
                      type="info"
                      showIcon
                      message="AI 正在自主设计并撰写多语种文章..."
                      description="正在结合企业核验档案、匹配站内已核验实拍图并编排结构化章节与文末 FAQ，完成后将自动打开双栏实时预览。"
                    />
                  )}

                  {loading ? (
                    <Skeleton active paragraph={{ rows: 5 }} />
                  ) : topics.length === 0 ? (
                    <Empty description="暂无推荐选题，点击「刷新 AI 选题」结合本站资料立即生成" />
                  ) : (
                    <div className="sf-topics-grid">
                      {topics.map((item) => {
                        const originInfo = ORIGIN_META[item.origin];
                        const layoutInfo = LAYOUT_LABEL_MAP[item.recommended_layout];
                        const isGeneratingThis = generatingKey === item.id;

                        return (
                          <article key={item.id} className="sf-topic-card">
                            <div className="sf-topic-card-head">
                              <Tag
                                color={originInfo.color}
                                style={{ marginInlineEnd: 0, fontWeight: 600 }}
                              >
                                {originInfo.topicLabel}
                              </Tag>
                              <Tag
                                color={layoutInfo.color}
                                style={{ marginInlineEnd: 0 }}
                              >
                                推荐版式：{layoutInfo.label}
                              </Tag>
                              <Tag style={{ marginInlineEnd: 0 }}>{item.category}</Tag>
                            </div>

                            <h3 className="sf-topic-card-title">{item.topic}</h3>
                            <p className="sf-topic-card-angle">{item.angle}</p>

                            <div className="sf-topic-card-reason">
                              <strong>策划依据：</strong>
                              {item.reason}
                            </div>

                            <div className="sf-topic-card-meta">
                              <span className="mono-chip">
                                关键词：{item.target_keyword}
                              </span>
                              {item.related_product_slugs.map((prodSlug) => (
                                <Tag key={prodSlug} style={{ marginInlineEnd: 0 }}>
                                  {productLabelMap.get(prodSlug) ?? prodSlug}
                                </Tag>
                              ))}
                            </div>

                            <footer className="sf-topic-card-actions">
                              <Button
                                size="small"
                                disabled={!canManage || Boolean(generatingKey)}
                                onClick={() => prepareTopic(item)}
                              >
                                填入上方微调
                              </Button>

                              <Button
                                size="small"
                                type="primary"
                                icon={<StarOutlined />}
                                disabled={!canManage || (Boolean(generatingKey) && !isGeneratingThis)}
                                loading={isGeneratingThis}
                                onClick={() =>
                                  void handleGenerateArticle(item.id, {
                                    topic: item.topic,
                                    angle: item.angle,
                                    category: item.category,
                                    layout: item.recommended_layout,
                                    related_product_slugs: item.related_product_slugs,
                                    origin: item.origin,
                                    origin_ref: item.origin_ref,
                                  })
                                }
                              >
                                立即自设计生成
                              </Button>
                            </footer>
                          </article>
                        );
                      })}
                    </div>
                  )}
                </div>
              ),
            },
            {
              key: "editor",
              label: (
                <span className="sf-articles-tab-label">
                  <LayoutOutlined />
                  <span>自设计编辑器与实时预览</span>
                  {dirty && <span className="sf-articles-tab-badge">未保存</span>}
                </span>
              ),
              children: !draft || !previewModel ? (
                <Empty description="尚未选中要编辑的文章，请从文章管理中选择一篇或通过 AI 生成新文章">
                  <Space>
                    <Button onClick={() => setActiveTab("library")}>
                      前往文章管理选择
                    </Button>
                    <Button
                      type="primary"
                      icon={<BulbOutlined />}
                      onClick={() => setActiveTab("topics")}
                    >
                      去 AI 选题灵感生成
                    </Button>
                  </Space>
                </Empty>
              ) : (
                <div className="sf-editor-shell">
                  {/* Sticky Editor Top Action Bar */}
                  <div className="sf-editor-actionbar">
                    <div className="sf-editor-actionbar-left">
                      <Select
                        style={{ minInlineSize: 210, maxInlineSize: 280 }}
                        value={draft.id}
                        aria-label="切换正在编辑的文章"
                        options={articles.map((item) => ({
                          value: item.id,
                          label: `[${STATUS_META[item.status].label}] ${pickLocaleText(
                            item.title,
                            defaultLocale,
                            defaultLocale,
                            locales,
                            item.slug
                          )}`,
                        }))}
                        onChange={(nextId) => {
                          const target = articles.find((a) => a.id === nextId);
                          if (target) openArticleInEditor(target);
                        }}
                      />

                      <Tag
                        color={STATUS_META[draft.status].color}
                        style={{ marginInlineEnd: 0, fontWeight: 600 }}
                      >
                        {STATUS_META[draft.status].label}
                      </Tag>

                      {dirty && (
                        <span className="sf-editor-dirty-pill">有未保存改动</span>
                      )}

                      <Segmented
                        size="small"
                        value={editorLocale}
                        options={locales.map((loc) => ({
                          value: loc,
                          label: `${loc.toUpperCase()}${
                            isLocaleComplete(draft, loc) ? " ✓" : ""
                          }`,
                        }))}
                        onChange={(val) => setEditorLocale(String(val))}
                      />
                    </div>

                    <div className="sf-editor-actionbar-right">
                      {draft.status === "published" && (
                        <Button
                          size="small"
                          icon={<ExportOutlined />}
                          href={buildLiveArticleUrl(slug, editorLocale, draft.slug)}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          打开正式页
                        </Button>
                      )}

                      {canManage && draft.status === "published" && (
                        <Popconfirm
                          title="确认将此文章撤回下线？"
                          description="撤回后线上独立站将移除此页面，文章内容转为草稿保留。"
                          okText="确认下线"
                          cancelText="取消"
                          onConfirm={() =>
                            void handleTransitionStatus(draft, "unpublish")
                          }
                        >
                          <Button
                            size="small"
                            icon={<RollbackOutlined />}
                            loading={savingMode === "unpublish"}
                            disabled={savingMode !== "idle"}
                          >
                            撤回下线
                          </Button>
                        </Popconfirm>
                      )}

                      {canManage && (
                        <Button
                          icon={<SaveOutlined />}
                          loading={savingMode === "save"}
                          disabled={savingMode !== "idle"}
                          onClick={() => void handleSaveEditor(false)}
                        >
                          {draft.status === "published" ? "保存并同步线上" : "保存草稿"}
                        </Button>
                      )}

                      {canManage && draft.status !== "published" && (
                        <Button
                          type="primary"
                          icon={<CloudUploadOutlined />}
                          loading={savingMode === "publish"}
                          disabled={savingMode !== "idle"}
                          onClick={() => void handleSaveEditor(true)}
                        >
                          保存并发布上线
                        </Button>
                      )}
                    </div>
                  </div>

                  {/* Split-Pane Editor + Real-Time Magazine Preview */}
                  <div className="sf-editor-split">
                    {/* ==================== Left Pane: Structured Editor ==================== */}
                    <div className="sf-editor-pane">
                      {/* 1. 版式自设计选择器 */}
                      <section className="sf-editor-panel">
                        <div className="sf-editor-panel-head">
                          <h3>
                            <LayoutOutlined style={{ color: "var(--adm-primary)" }} />
                            <span>版式自设计预设</span>
                          </h3>
                          <Tag color="geekblue" style={{ marginInlineEnd: 0 }}>
                            正在编辑：{formatLocaleName(editorLocale)}
                          </Tag>
                        </div>

                        <div
                          className="sf-layout-picker-grid is-compact"
                          role="radiogroup"
                          aria-label="切换文章版式预设"
                        >
                          {LAYOUT_PRESETS.map((preset) => {
                            const selected = draft.layout === preset.value;
                            return (
                              <label
                                key={preset.value}
                                className={`sf-layout-choice ${
                                  selected ? "is-selected" : ""
                                } ${!canManage ? "is-disabled" : ""}`}
                              >
                                <input
                                  type="radio"
                                  name="sf-editor-layout"
                                  value={preset.value}
                                  disabled={!canManage}
                                  checked={selected}
                                  onChange={() =>
                                    patchDraft((prev) => ({
                                      ...prev,
                                      layout: preset.value,
                                    }))
                                  }
                                />
                                <div
                                  className={`sf-layout-wireframe is-${preset.value}`}
                                  aria-hidden="true"
                                >
                                  <span />
                                  <span />
                                  <span />
                                </div>
                                <div className="sf-layout-choice-head">
                                  <strong>{preset.label}</strong>
                                  {selected && (
                                    <CheckCircleOutlined
                                      style={{ color: "var(--adm-primary)" }}
                                    />
                                  )}
                                </div>
                                <span className="sf-layout-choice-desc">
                                  {preset.description}
                                </span>
                              </label>
                            );
                          })}
                        </div>
                      </section>

                      {/* 2. 文章基础信息、封面实拍图与 SEO */}
                      <section className="sf-editor-panel">
                        <div className="sf-editor-panel-head">
                          <h3>
                            <FileTextOutlined style={{ color: "var(--adm-primary)" }} />
                            <span>文章元信息与封面实拍图</span>
                          </h3>
                          <span className="muted-text" style={{ fontSize: 12 }}>
                            切换上方语种可分别维护各语言译文
                          </span>
                        </div>

                        <div className="sf-topic-form-field">
                          <label className="sf-field-label" htmlFor="sf-ed-title">
                            <span>文章主标题（{editorLocale.toUpperCase()}）*</span>
                            <span className="sf-field-hint">
                              {(draft.title[editorLocale] ?? "").length} / 260
                            </span>
                          </label>
                          <Input
                            id="sf-ed-title"
                            disabled={!canManage}
                            maxLength={260}
                            value={draft.title[editorLocale] ?? ""}
                            placeholder="请输入清晰具体的 B2B 专业标题"
                            onChange={(e) =>
                              patchDraft((prev) => ({
                                ...prev,
                                title: { ...prev.title, [editorLocale]: e.target.value },
                              }))
                            }
                          />
                        </div>

                        <div className="sf-topic-form-field">
                          <label className="sf-field-label" htmlFor="sf-ed-summary">
                            <span>导语摘要（{editorLocale.toUpperCase()}）*</span>
                            <span className="sf-field-hint">
                              {(draft.summary[editorLocale] ?? "").length} / 500
                            </span>
                          </label>
                          <Input.TextArea
                            id="sf-ed-summary"
                            disabled={!canManage}
                            rows={3}
                            maxLength={500}
                            value={draft.summary[editorLocale] ?? ""}
                            placeholder="用于频道列表卡片与正文开头导读，提炼核心价值与结论"
                            onChange={(e) =>
                              patchDraft((prev) => ({
                                ...prev,
                                summary: {
                                  ...prev.summary,
                                  [editorLocale]: e.target.value,
                                },
                              }))
                            }
                          />
                        </div>

                        <div className="sf-editor-grid-2">
                          <div className="sf-topic-form-field">
                            <label className="sf-field-label" htmlFor="sf-ed-category">
                              <span>所属分类 *</span>
                            </label>
                            <Input
                              id="sf-ed-category"
                              disabled={!canManage}
                              maxLength={60}
                              value={draft.category}
                              onChange={(e) =>
                                patchDraft((prev) => ({
                                  ...prev,
                                  category: e.target.value,
                                }))
                              }
                            />
                          </div>

                          <div className="sf-topic-form-field">
                            <label className="sf-field-label" htmlFor="sf-ed-slug">
                              <span>网址路径标识（Slug）*</span>
                            </label>
                            <Input
                              id="sf-ed-slug"
                              disabled={!canManage}
                              maxLength={120}
                              status={
                                draft.slug && !SLUG_RE.test(draft.slug.trim())
                                  ? "error"
                                  : undefined
                              }
                              value={draft.slug}
                              onChange={(e) =>
                                patchDraft((prev) => ({
                                  ...prev,
                                  slug: e.target.value.toLowerCase(),
                                }))
                              }
                            />
                          </div>

                          <div className="sf-topic-form-field">
                            <label className="sf-field-label" htmlFor="sf-ed-author">
                              <span>署名作者 / 团队</span>
                            </label>
                            <Input
                              id="sf-ed-author"
                              disabled={!canManage}
                              maxLength={80}
                              value={draft.authorName}
                              onChange={(e) =>
                                patchDraft((prev) => ({
                                  ...prev,
                                  authorName: e.target.value,
                                }))
                              }
                            />
                          </div>

                          <div className="sf-topic-form-field">
                            <label className="sf-field-label" htmlFor="sf-ed-mins">
                              <span>预计阅读分钟数</span>
                            </label>
                            <InputNumber
                              id="sf-ed-mins"
                              disabled={!canManage}
                              min={1}
                              max={60}
                              value={draft.readingMinutes}
                              style={{ inlineSize: "100%" }}
                              onChange={(val) =>
                                patchDraft((prev) => ({
                                  ...prev,
                                  readingMinutes: typeof val === "number" ? val : 4,
                                }))
                              }
                            />
                          </div>
                        </div>

                        <div className="sf-editor-grid-2">
                          <div className="sf-topic-form-field">
                            <label className="sf-field-label" htmlFor="sf-ed-tags">
                              <span>文章标签（最多 8 个）</span>
                            </label>
                            <Select
                              id="sf-ed-tags"
                              mode="tags"
                              disabled={!canManage}
                              maxCount={8}
                              value={draft.tags}
                              placeholder="输入后回车添加标签"
                              onChange={(vals) =>
                                patchDraft((prev) => ({ ...prev, tags: vals }))
                              }
                            />
                          </div>

                          <div className="sf-topic-form-field">
                            <label className="sf-field-label" htmlFor="sf-ed-related">
                              <span>文末关联核验产品（最多 6 款）</span>
                            </label>
                            <Select
                              id="sf-ed-related"
                              mode="multiple"
                              allowClear
                              disabled={!canManage}
                              maxCount={6}
                              value={draft.relatedProductSlugs}
                              placeholder="选择要联动推荐的本站产品"
                              options={products.map((prod) => ({
                                value: prod.slug,
                                label: productLabelMap.get(prod.slug) ?? prod.slug,
                              }))}
                              onChange={(vals) =>
                                patchDraft((prev) => ({
                                  ...prev,
                                  relatedProductSlugs: vals,
                                }))
                              }
                            />
                          </div>
                        </div>

                        {/* 封面实拍图选择器 */}
                        <div className="sf-topic-form-field">
                          <span className="sf-field-label">
                            <span>封面实拍图（仅限本站已核验 `/media/*` 媒体库）</span>
                          </span>
                          <div className="sf-cover-picker-box">
                            <div className="sf-cover-picker-thumb">
                              {draft.coverImage ? (
                                <VerifiedThumb
                                  siteSlug={slug}
                                  mediaPath={draft.coverImage}
                                  alt={previewModel.title}
                                  mediaUrlMap={mediaUrlMap}
                                />
                              ) : (
                                <span>未设封面</span>
                              )}
                            </div>
                            <div className="sf-cover-picker-info">
                              <strong style={{ fontSize: 13 }}>
                                {draft.coverImage
                                  ? extractMediaFilename(draft.coverImage)
                                  : "尚未挑选封面实拍图"}
                              </strong>
                              <span className="muted-text" style={{ fontSize: 12 }}>
                                {draft.coverImage
                                  ? `路径：${draft.coverImage}`
                                  : "建议选择工厂实景或核心产品高清照片，提升频道列表点击率"}
                              </span>
                            </div>
                            <Button
                              icon={<PictureOutlined />}
                              disabled={!canManage}
                              onClick={() => openMediaPicker({ kind: "cover" })}
                            >
                              {draft.coverImage ? "更换实拍图" : "从媒体库选图"}
                            </Button>
                          </div>
                        </div>

                        {/* 可折叠 SEO 元信息 */}
                        <Collapse
                          size="small"
                          ghost
                          items={[
                            {
                              key: "seo",
                              label: (
                                <span style={{ fontWeight: 600 }}>
                                  SEO 标题、元描述与核验出处（可选高级设置）
                                </span>
                              ),
                              children: (
                                <div style={{ display: "grid", gap: 10 }}>
                                  <div className="sf-topic-form-field">
                                    <label
                                      className="sf-field-label"
                                      htmlFor="sf-ed-seo-title"
                                    >
                                      <span>SEO 标题（{editorLocale.toUpperCase()}）</span>
                                      <span className="sf-field-hint">
                                        留空则默认沿用文章主标题
                                      </span>
                                    </label>
                                    <Input
                                      id="sf-ed-seo-title"
                                      disabled={!canManage}
                                      maxLength={260}
                                      value={draft.seoTitle?.[editorLocale] ?? ""}
                                      placeholder="面向搜索引擎展示的精炼标题"
                                      onChange={(e) =>
                                        patchDraft((prev) => ({
                                          ...prev,
                                          seoTitle: {
                                            ...(prev.seoTitle ?? {}),
                                            [editorLocale]: e.target.value,
                                          },
                                        }))
                                      }
                                    />
                                  </div>

                                  <div className="sf-topic-form-field">
                                    <label
                                      className="sf-field-label"
                                      htmlFor="sf-ed-seo-desc"
                                    >
                                      <span>
                                        SEO 元描述（{editorLocale.toUpperCase()}）
                                      </span>
                                      <span className="sf-field-hint">
                                        {(draft.seoDescription?.[editorLocale] ?? "").length} / 320
                                      </span>
                                    </label>
                                    <Input.TextArea
                                      id="sf-ed-seo-desc"
                                      disabled={!canManage}
                                      rows={2}
                                      maxLength={320}
                                      value={draft.seoDescription?.[editorLocale] ?? ""}
                                      placeholder="建议 110–160 字符，概括文章解决的核心采购问题"
                                      onChange={(e) =>
                                        patchDraft((prev) => ({
                                          ...prev,
                                          seoDescription: {
                                            ...(prev.seoDescription ?? {}),
                                            [editorLocale]: e.target.value,
                                          },
                                        }))
                                      }
                                    />
                                  </div>

                                  <div className="sf-topic-form-field">
                                    <label
                                      className="sf-field-label"
                                      htmlFor="sf-ed-sources"
                                    >
                                      <span>核验事实出处清单</span>
                                    </label>
                                    <Select
                                      id="sf-ed-sources"
                                      mode="tags"
                                      disabled={!canManage}
                                      maxCount={20}
                                      value={draft.sourceRefs}
                                      placeholder="例如：dossier.json / 产品型录 P12"
                                      onChange={(vals) =>
                                        patchDraft((prev) => ({
                                          ...prev,
                                          sourceRefs: vals,
                                        }))
                                      }
                                    />
                                  </div>
                                </div>
                              ),
                            },
                          ]}
                        />
                      </section>

                      {/* 3. 结构化章节编排器 (sections) */}
                      <section className="sf-editor-panel">
                        <div className="sf-editor-panel-head">
                          <h3>
                            <TableOutlined style={{ color: "var(--adm-primary)" }} />
                            <span>结构化章节编排（{draft.sections.length} / 10）</span>
                          </h3>
                          {canManage && (
                            <Space size={6} wrap>
                              {(
                                [
                                  "prose",
                                  "key-takeaways",
                                  "comparison-table",
                                  "media-callout",
                                  "cta-banner",
                                ] as ArticleSectionKind[]
                              ).map((kind) => (
                                <Button
                                  key={kind}
                                  size="small"
                                  icon={<PlusOutlined />}
                                  disabled={draft.sections.length >= 10}
                                  onClick={() => addSection(kind)}
                                >
                                  {SECTION_KIND_META[kind].label}
                                </Button>
                              ))}
                            </Space>
                          )}
                        </div>

                        <div className="sf-section-editor-list">
                          {draft.sections.map((sec, secIdx) => {
                            const kindMeta = SECTION_KIND_META[sec.kind];
                            const isCollapsed = Boolean(collapsedSections[sec.id]);
                            const locBullets = sec.bullets?.[editorLocale] ?? [];
                            const locHeaders = sec.tableHeaders?.[editorLocale] ?? [
                              "参数项目",
                              "方案 A",
                              "方案 B",
                            ];
                            const locRows = sec.tableRows?.[editorLocale] ?? [];

                            return (
                              <div key={sec.id} className="sf-section-editor-card">
                                <div className="sf-section-editor-head">
                                  <div className="sf-section-editor-title-group">
                                    <span className="sf-section-num-pill">
                                      {String(secIdx + 1).padStart(2, "0")}
                                    </span>
                                    <Select
                                      size="small"
                                      disabled={!canManage}
                                      value={sec.kind}
                                      style={{ inlineSize: 112 }}
                                      options={(
                                        Object.keys(
                                          SECTION_KIND_META
                                        ) as ArticleSectionKind[]
                                      ).map((k) => ({
                                        value: k,
                                        label: SECTION_KIND_META[k].label,
                                      }))}
                                      onChange={(nextKind: ArticleSectionKind) =>
                                        updateSection(secIdx, (prevSec) => {
                                          const base: ArticleSection = {
                                            ...prevSec,
                                            kind: nextKind,
                                          };
                                          if (
                                            nextKind === "comparison-table" &&
                                            !prevSec.tableHeaders?.[editorLocale]?.length
                                          ) {
                                            base.tableHeaders = {
                                              ...(prevSec.tableHeaders ?? {}),
                                              [editorLocale]: ["对比项", "标准型", "高配型"],
                                            };
                                            base.tableRows = {
                                              ...(prevSec.tableRows ?? {}),
                                              [editorLocale]: [["指标说明", "—", "—"]],
                                            };
                                          }
                                          if (
                                            nextKind === "key-takeaways" &&
                                            !prevSec.bullets?.[editorLocale]?.length
                                          ) {
                                            base.bullets = {
                                              ...(prevSec.bullets ?? {}),
                                              [editorLocale]: ["补充关键选型结论"],
                                            };
                                          }
                                          if (nextKind === "cta-banner" && !prevSec.ctaHref) {
                                            base.ctaHref = "/contact";
                                            base.ctaLabel = {
                                              ...(prevSec.ctaLabel ?? {}),
                                              [editorLocale]: editorLocale.startsWith("zh")
                                                ? "立即获取技术方案与报价"
                                                : "Request Technical Quote",
                                            };
                                          }
                                          return base;
                                        })
                                      }
                                    />
                                    <span
                                      style={{
                                        fontSize: 13,
                                        fontWeight: 600,
                                        color: "var(--adm-text)",
                                      }}
                                    >
                                      {sec.heading[editorLocale]?.trim() ||
                                        `未命名章节 (${editorLocale.toUpperCase()})`}
                                    </span>
                                  </div>

                                  <Space size={4}>
                                    <Button
                                      size="small"
                                      type="text"
                                      onClick={() =>
                                        setCollapsedSections((prev) => ({
                                          ...prev,
                                          [sec.id]: !prev[sec.id],
                                        }))
                                      }
                                    >
                                      {isCollapsed ? "展开" : "收起"}
                                    </Button>
                                    {canManage && (
                                      <>
                                        <Tooltip title="上移章节">
                                          <Button
                                            size="small"
                                            type="text"
                                            icon={<ArrowUpOutlined />}
                                            disabled={secIdx === 0}
                                            aria-label="上移章节"
                                            onClick={() => moveSection(secIdx, -1)}
                                          />
                                        </Tooltip>
                                        <Tooltip title="下移章节">
                                          <Button
                                            size="small"
                                            type="text"
                                            icon={<ArrowDownOutlined />}
                                            disabled={secIdx === draft.sections.length - 1}
                                            aria-label="下移章节"
                                            onClick={() => moveSection(secIdx, 1)}
                                          />
                                        </Tooltip>
                                        <Tooltip title="删除章节">
                                          <Button
                                            size="small"
                                            type="text"
                                            danger
                                            icon={<DeleteOutlined />}
                                            disabled={draft.sections.length <= 1}
                                            aria-label="删除章节"
                                            onClick={() => removeSection(secIdx)}
                                          />
                                        </Tooltip>
                                      </>
                                    )}
                                  </Space>
                                </div>

                                {!isCollapsed && (
                                  <div className="sf-section-editor-body">
                                    <div className="muted-text" style={{ fontSize: 12 }}>
                                      {kindMeta.hint}
                                    </div>

                                    <div className="sf-topic-form-field">
                                      <label className="sf-field-label">
                                        <span>
                                          章节标题（{editorLocale.toUpperCase()}）*
                                        </span>
                                      </label>
                                      <Input
                                        disabled={!canManage}
                                        maxLength={260}
                                        value={sec.heading[editorLocale] ?? ""}
                                        onChange={(e) =>
                                          updateSection(secIdx, (prevSec) => ({
                                            ...prevSec,
                                            heading: {
                                              ...prevSec.heading,
                                              [editorLocale]: e.target.value,
                                            },
                                          }))
                                        }
                                      />
                                    </div>

                                    <div className="sf-topic-form-field">
                                      <label className="sf-field-label">
                                        <span>
                                          正文内容（{editorLocale.toUpperCase()}）*
                                        </span>
                                        <span className="sf-field-hint">
                                          连续空行自动分段
                                        </span>
                                      </label>
                                      <Input.TextArea
                                        disabled={!canManage}
                                        rows={3}
                                        maxLength={4000}
                                        value={sec.body[editorLocale] ?? ""}
                                        onChange={(e) =>
                                          updateSection(secIdx, (prevSec) => ({
                                            ...prevSec,
                                            body: {
                                              ...prevSec.body,
                                              [editorLocale]: e.target.value,
                                            },
                                          }))
                                        }
                                      />
                                    </div>

                                    {/* 要点列表（核心要点必显，其余类型支持按需追加） */}
                                    {(sec.kind === "key-takeaways" ||
                                      locBullets.length > 0) && (
                                      <div className="sf-topic-form-field">
                                        <div className="sf-field-label">
                                          <span>
                                            要点条目（{editorLocale.toUpperCase()}，最多 8 条）
                                          </span>
                                          {canManage && locBullets.length < 8 && (
                                            <Button
                                              size="small"
                                              type="link"
                                              icon={<PlusOutlined />}
                                              style={{ padding: 0, blockSize: "auto" }}
                                              onClick={() =>
                                                updateSection(secIdx, (prevSec) => ({
                                                  ...prevSec,
                                                  bullets: {
                                                    ...(prevSec.bullets ?? {}),
                                                    [editorLocale]: [
                                                      ...(prevSec.bullets?.[editorLocale] ??
                                                        []),
                                                      "",
                                                    ],
                                                  },
                                                }))
                                              }
                                            >
                                              添加要点
                                            </Button>
                                          )}
                                        </div>
                                        <div style={{ display: "grid", gap: 6 }}>
                                          {locBullets.map((bullet, bIdx) => (
                                            <div key={bIdx} className="sf-bullet-row">
                                              <Input
                                                size="small"
                                                disabled={!canManage}
                                                maxLength={300}
                                                value={bullet}
                                                placeholder={`要点 ${bIdx + 1}`}
                                                onChange={(e) =>
                                                  updateSection(secIdx, (prevSec) => {
                                                    const list = [
                                                      ...(prevSec.bullets?.[editorLocale] ??
                                                        []),
                                                    ];
                                                    list[bIdx] = e.target.value;
                                                    return {
                                                      ...prevSec,
                                                      bullets: {
                                                        ...(prevSec.bullets ?? {}),
                                                        [editorLocale]: list,
                                                      },
                                                    };
                                                  })
                                                }
                                              />
                                              {canManage && (
                                                <Button
                                                  size="small"
                                                  type="text"
                                                  danger
                                                  icon={<DeleteOutlined />}
                                                  aria-label="删除要点"
                                                  onClick={() =>
                                                    updateSection(secIdx, (prevSec) => {
                                                      const list = (
                                                        prevSec.bullets?.[editorLocale] ?? []
                                                      ).filter((_, idx) => idx !== bIdx);
                                                      return {
                                                        ...prevSec,
                                                        bullets: {
                                                          ...(prevSec.bullets ?? {}),
                                                          [editorLocale]: list,
                                                        },
                                                      };
                                                    })
                                                  }
                                                />
                                              )}
                                            </div>
                                          ))}
                                        </div>
                                      </div>
                                    )}

                                    {canManage &&
                                      sec.kind !== "key-takeaways" &&
                                      locBullets.length === 0 && (
                                        <div>
                                          <Button
                                            size="small"
                                            type="dashed"
                                            icon={<PlusOutlined />}
                                            onClick={() =>
                                              updateSection(secIdx, (prevSec) => ({
                                                ...prevSec,
                                                bullets: {
                                                  ...(prevSec.bullets ?? {}),
                                                  [editorLocale]: [""],
                                                },
                                              }))
                                            }
                                          >
                                            为此章节附加要点列表
                                          </Button>
                                        </div>
                                      )}

                                    {/* 对比表可视化网格编辑器 */}
                                    {sec.kind === "comparison-table" && (
                                      <div className="sf-topic-form-field">
                                        <div className="sf-field-label">
                                          <span>
                                            对比表格内容（{editorLocale.toUpperCase()}）
                                          </span>
                                          {canManage && (
                                            <Space size={6}>
                                              <Button
                                                size="small"
                                                disabled={locHeaders.length >= 6}
                                                onClick={() =>
                                                  updateSection(secIdx, (prevSec) => {
                                                    const nextHeaders = [
                                                      ...locHeaders,
                                                      `列 ${locHeaders.length + 1}`,
                                                    ];
                                                    const nextRows = locRows.map((r) => [
                                                      ...r,
                                                      "",
                                                    ]);
                                                    return {
                                                      ...prevSec,
                                                      tableHeaders: {
                                                        ...(prevSec.tableHeaders ?? {}),
                                                        [editorLocale]: nextHeaders,
                                                      },
                                                      tableRows: {
                                                        ...(prevSec.tableRows ?? {}),
                                                        [editorLocale]: nextRows,
                                                      },
                                                    };
                                                  })
                                                }
                                              >
                                                + 加列
                                              </Button>
                                              <Button
                                                size="small"
                                                disabled={locRows.length >= 12}
                                                onClick={() =>
                                                  updateSection(secIdx, (prevSec) => ({
                                                    ...prevSec,
                                                    tableHeaders: {
                                                      ...(prevSec.tableHeaders ?? {}),
                                                      [editorLocale]: locHeaders,
                                                    },
                                                    tableRows: {
                                                      ...(prevSec.tableRows ?? {}),
                                                      [editorLocale]: [
                                                        ...locRows,
                                                        Array.from(
                                                          { length: locHeaders.length },
                                                          () => ""
                                                        ),
                                                      ],
                                                    },
                                                  }))
                                                }
                                              >
                                                + 加行
                                              </Button>
                                            </Space>
                                          )}
                                        </div>

                                        <div className="sf-table-editor-wrap">
                                          <table className="sf-table-editor-grid">
                                            <thead>
                                              <tr>
                                                {locHeaders.map((hdr, colIdx) => (
                                                  <th key={colIdx}>
                                                    <div style={{ display: "flex", gap: 4 }}>
                                                      <Input
                                                        size="small"
                                                        disabled={!canManage}
                                                        maxLength={100}
                                                        value={hdr}
                                                        placeholder={`列标题 ${colIdx + 1}`}
                                                        onChange={(e) =>
                                                          updateSection(
                                                            secIdx,
                                                            (prevSec) => {
                                                              const next = [...locHeaders];
                                                              next[colIdx] = e.target.value;
                                                              return {
                                                                ...prevSec,
                                                                tableHeaders: {
                                                                  ...(prevSec.tableHeaders ??
                                                                    {}),
                                                                  [editorLocale]: next,
                                                                },
                                                              };
                                                            }
                                                          )
                                                        }
                                                      />
                                                      {canManage && locHeaders.length > 2 && (
                                                        <Button
                                                          size="small"
                                                          type="text"
                                                          danger
                                                          icon={<DeleteOutlined />}
                                                          aria-label="删除列"
                                                          onClick={() =>
                                                            updateSection(
                                                              secIdx,
                                                              (prevSec) => ({
                                                                ...prevSec,
                                                                tableHeaders: {
                                                                  ...(prevSec.tableHeaders ??
                                                                    {}),
                                                                  [editorLocale]:
                                                                    locHeaders.filter(
                                                                      (_, i) => i !== colIdx
                                                                    ),
                                                                },
                                                                tableRows: {
                                                                  ...(prevSec.tableRows ??
                                                                    {}),
                                                                  [editorLocale]: locRows.map(
                                                                    (row) =>
                                                                      row.filter(
                                                                        (_, i) =>
                                                                          i !== colIdx
                                                                      )
                                                                  ),
                                                                },
                                                              })
                                                            )
                                                          }
                                                        />
                                                      )}
                                                    </div>
                                                  </th>
                                                ))}
                                                {canManage && <th style={{ inlineSize: 34 }} />}
                                              </tr>
                                            </thead>
                                            <tbody>
                                              {locRows.map((row, rIdx) => (
                                                <tr key={rIdx}>
                                                  {locHeaders.map((_, colIdx) => (
                                                    <td key={colIdx}>
                                                      <Input
                                                        size="small"
                                                        disabled={!canManage}
                                                        maxLength={200}
                                                        value={row[colIdx] ?? ""}
                                                        placeholder={
                                                          colIdx === 0
                                                            ? "指标名称"
                                                            : "数值或说明"
                                                        }
                                                        onChange={(e) =>
                                                          updateSection(
                                                            secIdx,
                                                            (prevSec) => {
                                                              const nextRows = locRows.map(
                                                                (item, idx) => {
                                                                  if (idx !== rIdx) return item;
                                                                  const padded = Array.from(
                                                                    {
                                                                      length:
                                                                        locHeaders.length,
                                                                    },
                                                                    (__, ci) => item[ci] ?? ""
                                                                  );
                                                                  padded[colIdx] =
                                                                    e.target.value;
                                                                  return padded;
                                                                }
                                                              );
                                                              return {
                                                                ...prevSec,
                                                                tableRows: {
                                                                  ...(prevSec.tableRows ??
                                                                    {}),
                                                                  [editorLocale]: nextRows,
                                                                },
                                                              };
                                                            }
                                                          )
                                                        }
                                                      />
                                                    </td>
                                                  ))}
                                                  {canManage && (
                                                    <td>
                                                      <Button
                                                        size="small"
                                                        type="text"
                                                        danger
                                                        icon={<DeleteOutlined />}
                                                        aria-label="删除行"
                                                        onClick={() =>
                                                          updateSection(
                                                            secIdx,
                                                            (prevSec) => ({
                                                              ...prevSec,
                                                              tableRows: {
                                                                ...(prevSec.tableRows ?? {}),
                                                                [editorLocale]: locRows.filter(
                                                                  (_, i) => i !== rIdx
                                                                ),
                                                              },
                                                            })
                                                          )
                                                        }
                                                      />
                                                    </td>
                                                  )}
                                                </tr>
                                              ))}
                                            </tbody>
                                          </table>
                                        </div>
                                      </div>
                                    )}

                                    {/* 图文说明 / 正文配图：严格对接已核验媒体池 */}
                                    {(sec.kind === "media-callout" ||
                                      sec.kind === "prose") && (
                                      <div className="sf-topic-form-field">
                                        <span className="sf-field-label">
                                          <span>
                                            章节实拍配图（仅限本站已核验 `/media/*` 实拍库）
                                          </span>
                                        </span>
                                        <div className="sf-cover-picker-box">
                                          <div className="sf-cover-picker-thumb">
                                            {sec.imagePath ? (
                                              <VerifiedThumb
                                                siteSlug={slug}
                                                mediaPath={sec.imagePath}
                                                alt={sec.heading[editorLocale] ?? "章节配图"}
                                                mediaUrlMap={mediaUrlMap}
                                              />
                                            ) : (
                                              <span>无配图</span>
                                            )}
                                          </div>
                                          <div className="sf-cover-picker-info">
                                            <strong style={{ fontSize: 12.5 }}>
                                              {sec.imagePath
                                                ? extractMediaFilename(sec.imagePath)
                                                : "未选择章节配图"}
                                            </strong>
                                            {sec.imagePath && (
                                              <Input
                                                size="small"
                                                disabled={!canManage}
                                                maxLength={260}
                                                placeholder={`图片图注说明（${editorLocale.toUpperCase()}）`}
                                                value={
                                                  sec.imageCaption?.[editorLocale] ?? ""
                                                }
                                                onChange={(e) =>
                                                  updateSection(secIdx, (prevSec) => ({
                                                    ...prevSec,
                                                    imageCaption: {
                                                      ...(prevSec.imageCaption ?? {}),
                                                      [editorLocale]: e.target.value,
                                                    },
                                                  }))
                                                }
                                              />
                                            )}
                                          </div>
                                          <Space size={6}>
                                            <Button
                                              size="small"
                                              icon={<PictureOutlined />}
                                              disabled={!canManage}
                                              onClick={() =>
                                                openMediaPicker({
                                                  kind: "section",
                                                  sectionIndex: secIdx,
                                                })
                                              }
                                            >
                                              {sec.imagePath ? "换图" : "选实拍图"}
                                            </Button>
                                            {canManage && sec.imagePath && (
                                              <Button
                                                size="small"
                                                danger
                                                type="text"
                                                onClick={() =>
                                                  updateSection(secIdx, (prevSec) => {
                                                    const copy = { ...prevSec };
                                                    delete copy.imagePath;
                                                    delete copy.imageCaption;
                                                    return copy;
                                                  })
                                                }
                                              >
                                                移除
                                              </Button>
                                            )}
                                          </Space>
                                        </div>
                                      </div>
                                    )}

                                    {/* 询盘横幅 / 图文说明 CTA 跳转设置 */}
                                    {(sec.kind === "cta-banner" ||
                                      sec.kind === "media-callout") && (
                                      <div className="sf-editor-grid-2">
                                        <div className="sf-topic-form-field">
                                          <label className="sf-field-label">
                                            <span>
                                              转化按钮文案（{editorLocale.toUpperCase()}）
                                            </span>
                                          </label>
                                          <Input
                                            size="small"
                                            disabled={!canManage}
                                            maxLength={260}
                                            placeholder="例如：获取参数表与定制报价"
                                            value={sec.ctaLabel?.[editorLocale] ?? ""}
                                            onChange={(e) =>
                                              updateSection(secIdx, (prevSec) => ({
                                                ...prevSec,
                                                ctaLabel: {
                                                  ...(prevSec.ctaLabel ?? {}),
                                                  [editorLocale]: e.target.value,
                                                },
                                              }))
                                            }
                                          />
                                        </div>

                                        <div className="sf-topic-form-field">
                                          <label className="sf-field-label">
                                            <span>站内跳转路径（严禁外链）</span>
                                          </label>
                                          <Input
                                            size="small"
                                            disabled={!canManage}
                                            maxLength={240}
                                            placeholder="/contact"
                                            status={
                                              sec.ctaHref?.trim() &&
                                              (!SAFE_INTERNAL_HREF_RE.test(
                                                sec.ctaHref.trim()
                                              ) ||
                                                sec.ctaHref.trim().startsWith("//"))
                                                ? "error"
                                                : undefined
                                            }
                                            value={sec.ctaHref ?? ""}
                                            onChange={(e) =>
                                              updateSection(secIdx, (prevSec) => ({
                                                ...prevSec,
                                                ctaHref: e.target.value,
                                              }))
                                            }
                                          />
                                          {canManage && (
                                            <div className="sf-cta-quick-pills">
                                              {QUICK_INTERNAL_HREFS.map((q) => (
                                                <button
                                                  key={q.href}
                                                  type="button"
                                                  className="sf-cta-quick-pill"
                                                  onClick={() =>
                                                    updateSection(secIdx, (prevSec) => ({
                                                      ...prevSec,
                                                      ctaHref: q.href,
                                                    }))
                                                  }
                                                >
                                                  {q.label} {q.href}
                                                </button>
                                              ))}
                                            </div>
                                          )}
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </section>

                      {/* 4. 文末 FAQ 编排器 (feeds FAQPage JSON-LD) */}
                      <section className="sf-editor-panel">
                        <div className="sf-editor-panel-head">
                          <h3>
                            <QuestionCircleOutlined
                              style={{ color: "var(--adm-primary)" }}
                            />
                            <span>
                              文末买家 FAQ（{draft.faqs?.length ?? 0} / 8 · 自动生成 FAQPage
                              JSON-LD）
                            </span>
                          </h3>
                          {canManage && (
                            <Button
                              size="small"
                              icon={<PlusOutlined />}
                              disabled={(draft.faqs?.length ?? 0) >= 8}
                              onClick={addFaq}
                            >
                              添加问答
                            </Button>
                          )}
                        </div>

                        {(draft.faqs?.length ?? 0) === 0 ? (
                          <Empty
                            image={Empty.PRESENTED_IMAGE_SIMPLE}
                            description="建议补充 2–3 条核验买家问答，让文章同时输出 FAQPage 结构化数据"
                          />
                        ) : (
                          <div style={{ display: "grid", gap: 10 }}>
                            {(draft.faqs ?? []).map((faq, fIdx) => (
                              <div key={fIdx} className="sf-faq-editor-card">
                                <div className="sf-faq-editor-head">
                                  <strong style={{ fontSize: 13 }}>
                                    FAQ #{fIdx + 1}（{editorLocale.toUpperCase()}）
                                  </strong>
                                  {canManage && (
                                    <Button
                                      size="small"
                                      type="text"
                                      danger
                                      icon={<DeleteOutlined />}
                                      onClick={() => removeFaq(fIdx)}
                                    >
                                      删除
                                    </Button>
                                  )}
                                </div>

                                <Input
                                  disabled={!canManage}
                                  maxLength={260}
                                  placeholder="输入海外买家高频提问"
                                  value={faq.question[editorLocale] ?? ""}
                                  onChange={(e) =>
                                    updateFaq(fIdx, (prevFaq) => ({
                                      ...prevFaq,
                                      question: {
                                        ...prevFaq.question,
                                        [editorLocale]: e.target.value,
                                      },
                                    }))
                                  }
                                />

                                <Input.TextArea
                                  disabled={!canManage}
                                  rows={2}
                                  maxLength={1200}
                                  placeholder="输入基于核验档案的准确答复"
                                  value={faq.answer[editorLocale] ?? ""}
                                  onChange={(e) =>
                                    updateFaq(fIdx, (prevFaq) => ({
                                      ...prevFaq,
                                      answer: {
                                        ...prevFaq.answer,
                                        [editorLocale]: e.target.value,
                                      },
                                    }))
                                  }
                                />

                                <Input
                                  size="small"
                                  disabled={!canManage}
                                  maxLength={200}
                                  addonBefore="核验出处"
                                  placeholder="例如：dossier.json / 技术参数表"
                                  value={faq.sourceRef}
                                  onChange={(e) =>
                                    updateFaq(fIdx, (prevFaq) => ({
                                      ...prevFaq,
                                      sourceRef: e.target.value,
                                    }))
                                  }
                                />
                              </div>
                            ))}
                          </div>
                        )}
                      </section>
                    </div>

                    {/* ==================== Right Pane: Real-Time Magazine Preview ==================== */}
                    <aside
                      className="sf-preview-pane"
                      aria-label="独立站实时杂志级排版预览"
                    >
                      <div className="sf-preview-chrome">
                        <div className="sf-preview-topbar">
                          <span className="sf-preview-topbar-title">
                            <EyeOutlined style={{ color: "var(--adm-primary)" }} />
                            <span>实时独立站杂志预览</span>
                          </span>
                          <Space size={6} wrap>
                            <Tag
                              color={LAYOUT_LABEL_MAP[draft.layout].color}
                              style={{ marginInlineEnd: 0 }}
                            >
                              {LAYOUT_LABEL_MAP[draft.layout].label}
                            </Tag>
                            <Tag style={{ marginInlineEnd: 0 }}>
                              {editorLocale.toUpperCase()}
                            </Tag>
                          </Space>
                        </div>

                        {/* Article + FAQPage JSON-LD Readiness Pill Bar */}
                        <div className="sf-preview-readiness-bar">
                          <Tooltip title="发布后将在服务端静态 HTML 直出完整 Article 结构化数据，便于 Google 与 AI 搜索引用">
                            <Tag
                              color={
                                previewModel.articleSchemaReady ? "success" : "warning"
                              }
                              icon={<CheckCircleOutlined />}
                              style={{ marginInlineEnd: 0 }}
                            >
                              Article JSON-LD{" "}
                              {previewModel.articleSchemaReady ? "就绪" : "待补标题/路径"}
                            </Tag>
                          </Tooltip>

                          <Tooltip title="文末配置带核验出处的问答后自动输出 FAQPage JSON-LD">
                            <Tag
                              color={previewModel.faqSchemaReady ? "success" : "default"}
                              style={{ marginInlineEnd: 0 }}
                            >
                              FAQPage JSON-LD{" "}
                              {previewModel.faqSchemaReady
                                ? `就绪 (${previewModel.validFaqCount} 问)`
                                : "未配置问答"}
                            </Tag>
                          </Tooltip>

                          <Tag
                            color={
                              previewModel.completeLocaleCount === locales.length
                                ? "processing"
                                : "warning"
                            }
                            style={{ marginInlineEnd: 0 }}
                          >
                            多语种完整度 {previewModel.completeLocaleCount}/{locales.length}
                          </Tag>

                          {!isLocaleComplete(draft, editorLocale) && (
                            <Tag color="warning" style={{ marginInlineEnd: 0 }}>
                              {editorLocale.toUpperCase()} 译文待补（缺省段回退默认语种）
                            </Tag>
                          )}
                        </div>

                        <div ref={previewScrollRef} className="sf-preview-scroll">
                          <article
                            className={`sf-preview-canvas is-layout-${draft.layout}`}
                          >
                            {/* Hero */}
                            <header
                              className={`sf-prev-hero ${
                                draft.coverImage ? "has-cover" : ""
                              }`}
                            >
                              <div className="sf-prev-hero-copy">
                                <div className="sf-prev-kicker">
                                  <span className="sf-prev-cat-pill">
                                    {draft.category || "行业洞察"}
                                  </span>
                                  <span className="sf-prev-preset-pill">
                                    {LAYOUT_LABEL_MAP[draft.layout].label}
                                  </span>
                                </div>

                                <h2 className="sf-prev-title">{previewModel.title}</h2>

                                {previewModel.summary && (
                                  <p className="sf-prev-summary">
                                    {previewModel.summary}
                                  </p>
                                )}

                                <div className="sf-prev-meta">
                                  <span>作者：{draft.authorName || "技术编辑团队"}</span>
                                  <span>·</span>
                                  <span>约 {draft.readingMinutes} 分钟阅读</span>
                                  <span>·</span>
                                  <span>/{draft.slug || "slug"}</span>
                                </div>

                                {draft.tags.length > 0 && (
                                  <div className="sf-prev-tags">
                                    {draft.tags.map((tag) => (
                                      <span key={tag} className="sf-prev-tag">
                                        #{tag}
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>

                              {draft.coverImage && (
                                <figure className="sf-prev-cover">
                                  <VerifiedThumb
                                    siteSlug={slug}
                                    mediaPath={draft.coverImage}
                                    alt={previewModel.title}
                                    mediaUrlMap={mediaUrlMap}
                                  />
                                </figure>
                              )}
                            </header>

                            {/* Interactive TOC / Jump Nav */}
                            {previewModel.toc.length >= 2 && (
                              <nav className="sf-prev-toc" aria-label="文章章节目录预览">
                                <p className="sf-prev-toc-title">目录导航 / Contents</p>
                                {draft.layout === "comparison-brief" ||
                                draft.layout === "product-spotlight" ? (
                                  <div className="sf-prev-toc-pills">
                                    {previewModel.toc.map((entry) => (
                                      <button
                                        key={entry.id}
                                        type="button"
                                        className="sf-prev-toc-pill"
                                        onClick={() => {
                                          const target =
                                            previewScrollRef.current?.querySelector(
                                              `#${entry.anchorId}`
                                            );
                                          target?.scrollIntoView({
                                            behavior: "smooth",
                                            block: "start",
                                          });
                                        }}
                                      >
                                        {entry.heading}
                                      </button>
                                    ))}
                                  </div>
                                ) : (
                                  <ol className="sf-prev-toc-list">
                                    {previewModel.toc.map((entry) => (
                                      <li key={entry.id}>
                                        <button
                                          type="button"
                                          className="sf-prev-toc-btn"
                                          onClick={() => {
                                            const target =
                                              previewScrollRef.current?.querySelector(
                                                `#${entry.anchorId}`
                                              );
                                            target?.scrollIntoView({
                                              behavior: "smooth",
                                              block: "start",
                                            });
                                          }}
                                        >
                                          <span className="sf-prev-toc-num">
                                            {entry.indexLabel}
                                          </span>
                                          <span>{entry.heading}</span>
                                        </button>
                                      </li>
                                    ))}
                                  </ol>
                                )}
                              </nav>
                            )}

                            {/* Rendered Section Blocks */}
                            <div className="sf-prev-sections">
                              {draft.sections.map((sec, secIdx) => {
                                const secHeading = pickLocaleText(
                                  sec.heading,
                                  editorLocale,
                                  defaultLocale,
                                  locales,
                                  `章节 ${secIdx + 1}`
                                );
                                const secBody = pickLocaleText(
                                  sec.body,
                                  editorLocale,
                                  defaultLocale,
                                  locales,
                                  ""
                                );
                                const paragraphs = splitParagraphs(secBody);
                                const bullets = (
                                  sec.bullets?.[editorLocale] ??
                                  sec.bullets?.[defaultLocale] ??
                                  []
                                ).filter((b) => b.trim());
                                const secNum = String(secIdx + 1).padStart(2, "0");
                                const anchorId = `sf-prev-sec-${secIdx}`;

                                if (sec.kind === "key-takeaways") {
                                  return (
                                    <section
                                      key={sec.id}
                                      id={anchorId}
                                      className="sf-prev-section sf-prev-takeaways"
                                    >
                                      <span className="sf-prev-takeaways-eyebrow">
                                        Key Takeaways · 核心要点
                                      </span>
                                      <h3 className="sf-prev-section-h">{secHeading}</h3>
                                      {paragraphs.map((para, pIdx) => (
                                        <p key={pIdx} className="sf-prev-p">
                                          {para}
                                        </p>
                                      ))}
                                      {bullets.length > 0 && (
                                        <ul className="sf-prev-bullets">
                                          {bullets.map((b, bi) => (
                                            <li key={bi}>{b}</li>
                                          ))}
                                        </ul>
                                      )}
                                    </section>
                                  );
                                }

                                if (sec.kind === "comparison-table") {
                                  const headers = (
                                    sec.tableHeaders?.[editorLocale] ??
                                    sec.tableHeaders?.[defaultLocale] ??
                                    []
                                  ).filter((h) => h.trim());
                                  const rows =
                                    sec.tableRows?.[editorLocale] ??
                                    sec.tableRows?.[defaultLocale] ??
                                    [];
                                  const captionId = `${anchorId}-cap`;
                                  const tableVars: Record<string, string> = {};
                                  headers.slice(1).forEach((hdr, colIdx) => {
                                    tableVars[`--label-${colIdx + 2}`] = `"${hdr.replace(
                                      /["\\]/g,
                                      ""
                                    )}"`;
                                  });

                                  return (
                                    <section
                                      key={sec.id}
                                      id={anchorId}
                                      className="sf-prev-section"
                                    >
                                      <h3 className="sf-prev-section-h">
                                        {draft.layout === "case-deep-dive" && (
                                          <span className="sf-prev-sec-num">{secNum}</span>
                                        )}
                                        <span>{secHeading}</span>
                                      </h3>
                                      {paragraphs.map((para, pIdx) => (
                                        <p key={pIdx} className="sf-prev-p">
                                          {para}
                                        </p>
                                      ))}
                                      {headers.length > 0 && rows.length > 0 && (
                                        <div
                                          tabIndex={0}
                                          role="region"
                                          aria-labelledby={captionId}
                                          className="sf-prev-table-wrap"
                                        >
                                          <table
                                            className="sf-prev-table"
                                            style={tableVars as React.CSSProperties}
                                          >
                                            <caption
                                              id={captionId}
                                              className="sf-sr-only"
                                            >
                                              {secHeading}
                                            </caption>
                                            <thead>
                                              <tr>
                                                {headers.map((hdr, ci) => (
                                                  <th key={ci} scope="col">
                                                    {hdr}
                                                  </th>
                                                ))}
                                              </tr>
                                            </thead>
                                            <tbody>
                                              {rows.map((row, ri) => (
                                                <tr key={ri}>
                                                  <th scope="row">{row[0] || "—"}</th>
                                                  {headers.slice(1).map((_, ci) => (
                                                    <td key={ci}>
                                                      {row[ci + 1] || "—"}
                                                    </td>
                                                  ))}
                                                </tr>
                                              ))}
                                            </tbody>
                                          </table>
                                        </div>
                                      )}
                                      {bullets.length > 0 && (
                                        <ul className="sf-prev-bullets">
                                          {bullets.map((b, bi) => (
                                            <li key={bi}>{b}</li>
                                          ))}
                                        </ul>
                                      )}
                                    </section>
                                  );
                                }

                                if (sec.kind === "media-callout") {
                                  const caption = pickLocaleText(
                                    sec.imageCaption,
                                    editorLocale,
                                    defaultLocale,
                                    locales,
                                    ""
                                  );
                                  const ctaText = pickLocaleText(
                                    sec.ctaLabel,
                                    editorLocale,
                                    defaultLocale,
                                    locales,
                                    ""
                                  );
                                  return (
                                    <section
                                      key={sec.id}
                                      id={anchorId}
                                      className={`sf-prev-media-callout ${
                                        sec.imagePath ? "has-image" : ""
                                      }`}
                                    >
                                      <div className="sf-prev-section">
                                        <h3 className="sf-prev-section-h">
                                          {draft.layout === "case-deep-dive" && (
                                            <span className="sf-prev-sec-num">
                                              {secNum}
                                            </span>
                                          )}
                                          <span>{secHeading}</span>
                                        </h3>
                                        {paragraphs.map((para, pIdx) => (
                                          <p key={pIdx} className="sf-prev-p">
                                            {para}
                                          </p>
                                        ))}
                                        {bullets.length > 0 && (
                                          <ul className="sf-prev-bullets">
                                            {bullets.map((b, bi) => (
                                              <li key={bi}>{b}</li>
                                            ))}
                                          </ul>
                                        )}
                                        {ctaText && sec.ctaHref && (
                                          <div>
                                            <Tag color="geekblue">
                                              {ctaText} → ({sec.ctaHref})
                                            </Tag>
                                          </div>
                                        )}
                                      </div>

                                      {sec.imagePath && (
                                        <figure className="sf-prev-figure">
                                          <VerifiedThumb
                                            siteSlug={slug}
                                            mediaPath={sec.imagePath}
                                            alt={caption || secHeading}
                                            mediaUrlMap={mediaUrlMap}
                                          />
                                          {caption && <figcaption>{caption}</figcaption>}
                                        </figure>
                                      )}
                                    </section>
                                  );
                                }

                                if (sec.kind === "cta-banner") {
                                  const ctaText = pickLocaleText(
                                    sec.ctaLabel,
                                    editorLocale,
                                    defaultLocale,
                                    locales,
                                    "获取选型报价"
                                  );
                                  return (
                                    <section
                                      key={sec.id}
                                      id={anchorId}
                                      className="sf-prev-cta-banner"
                                    >
                                      <div className="sf-prev-section" style={{ flex: 1 }}>
                                        <h3 className="sf-prev-section-h">{secHeading}</h3>
                                        {paragraphs.map((para, pIdx) => (
                                          <p key={pIdx} className="sf-prev-p">
                                            {para}
                                          </p>
                                        ))}
                                      </div>
                                      <span className="sf-prev-cta-btn">
                                        {ctaText} →
                                      </span>
                                    </section>
                                  );
                                }

                                // Default: prose
                                const caption = pickLocaleText(
                                  sec.imageCaption,
                                  editorLocale,
                                  defaultLocale,
                                  locales,
                                  ""
                                );
                                return (
                                  <section
                                    key={sec.id}
                                    id={anchorId}
                                    className="sf-prev-section"
                                  >
                                    <h3 className="sf-prev-section-h">
                                      {draft.layout === "case-deep-dive" && (
                                        <span className="sf-prev-sec-num">{secNum}</span>
                                      )}
                                      <span>{secHeading}</span>
                                    </h3>
                                    {paragraphs.map((para, pIdx) => (
                                      <p key={pIdx} className="sf-prev-p">
                                        {para}
                                      </p>
                                    ))}
                                    {bullets.length > 0 && (
                                      <ul className="sf-prev-bullets">
                                        {bullets.map((b, bi) => (
                                          <li key={bi}>{b}</li>
                                        ))}
                                      </ul>
                                    )}
                                    {sec.imagePath && (
                                      <figure className="sf-prev-figure">
                                        <VerifiedThumb
                                          siteSlug={slug}
                                          mediaPath={sec.imagePath}
                                          alt={caption || secHeading}
                                          mediaUrlMap={mediaUrlMap}
                                        />
                                        {caption && <figcaption>{caption}</figcaption>}
                                      </figure>
                                    )}
                                  </section>
                                );
                              })}
                            </div>

                            {/* Rendered Native Accessible FAQ Accordion */}
                            {(draft.faqs?.length ?? 0) > 0 && (
                              <section
                                className="sf-prev-faq"
                                aria-labelledby="sf-prev-faq-heading"
                              >
                                <h3
                                  id="sf-prev-faq-heading"
                                  className="sf-prev-section-h"
                                >
                                  买家常见问题（FAQ）
                                </h3>
                                <div className="sf-prev-faq-list">
                                  {(draft.faqs ?? []).map((faq, fi) => {
                                    const q = pickLocaleText(
                                      faq.question,
                                      editorLocale,
                                      defaultLocale,
                                      locales,
                                      `问题 ${fi + 1}`
                                    );
                                    const a = pickLocaleText(
                                      faq.answer,
                                      editorLocale,
                                      defaultLocale,
                                      locales,
                                      ""
                                    );
                                    return (
                                      <details
                                        key={fi}
                                        className="sf-prev-faq-item"
                                        open={fi === 0}
                                      >
                                        <summary>{q}</summary>
                                        <div className="sf-prev-faq-answer">
                                          <div>{a}</div>
                                          {faq.sourceRef.trim() && (
                                            <span className="sf-prev-faq-source">
                                              ✓ 核验出处：{faq.sourceRef}
                                            </span>
                                          )}
                                        </div>
                                      </details>
                                    );
                                  })}
                                </div>
                              </section>
                            )}

                            {/* Related Products & Verified Sources Footer */}
                            {(draft.relatedProductSlugs.length > 0 ||
                              draft.sourceRefs.length > 0) && (
                              <footer className="sf-prev-footer-meta">
                                {draft.relatedProductSlugs.length > 0 && (
                                  <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                                    <strong>关联产品卡片：</strong>
                                    {draft.relatedProductSlugs.map((ps) => (
                                      <Tag key={ps} style={{ marginInlineEnd: 0 }}>
                                        {productLabelMap.get(ps) ?? ps}
                                      </Tag>
                                    ))}
                                  </div>
                                )}
                                {draft.sourceRefs.length > 0 && (
                                  <div>
                                    <strong>核验事实来源：</strong>
                                    {draft.sourceRefs.join(" · ")}
                                  </div>
                                )}
                              </footer>
                            )}
                          </article>
                        </div>
                      </div>
                    </aside>
                  </div>
                </div>
              ),
            },
          ]}
        />
      </Card>

      {/* ==================== 3. Verified Media Pool Modal ==================== */}
      <Modal
        open={mediaPickerTarget !== null}
        title={
          mediaPickerTarget?.kind === "cover"
            ? "选择文章封面实拍图（仅限本站已核验媒体库）"
            : "选择章节实拍配图（仅限本站已核验媒体库）"
        }
        width={780}
        footer={null}
        onCancel={() => setMediaPickerTarget(null)}
      >
        <div className="sf-media-modal-toolbar">
          <Segmented
            size="small"
            value={mediaRoleFilter}
            options={[
              { label: `全部 (${mediaPool.length})`, value: "all" },
              { label: "首屏主图", value: "hero" },
              { label: "工厂实拍", value: "factory" },
              { label: "产品实拍", value: "product" },
              { label: "原始素材", value: "raw" },
            ]}
            onChange={(val) => setMediaRoleFilter(val as MediaRoleFilter)}
          />
          <Input
            allowClear
            size="small"
            prefix={<SearchOutlined />}
            placeholder="按名称、文件名或 SKU 筛选..."
            value={mediaSearch}
            onChange={(e) => setMediaSearch(e.target.value)}
            style={{ inlineSize: 220 }}
          />
        </div>

        <Alert
          type="info"
          showIcon
          style={{ marginBlockEnd: 12 }}
          message="所有可选图片均来自当前站点已核验 /media/* 实拍资产池，杜绝失效外链，保障海外访问与 SEO 稳定性。"
        />

        {mediaLoading ? (
          <Skeleton active paragraph={{ rows: 4 }} />
        ) : filteredMediaPool.length === 0 ? (
          <Empty description="当前筛选条件下暂无已核验实拍图片，可先在「企业画像 → 企业资料」补充上传实拍素材" />
        ) : (
          <div className="sf-media-picker-grid">
            {filteredMediaPool.map((asset) => {
              const selected = currentMediaSelection === asset.path;
              return (
                <button
                  key={asset.path}
                  type="button"
                  className={`sf-media-tile ${selected ? "is-selected" : ""}`}
                  onClick={() => handleSelectVerifiedMedia(asset)}
                >
                  <img src={asset.preview_url} alt={asset.label} loading="lazy" />
                  <div className="sf-media-tile-meta">
                    <span className="sf-media-tile-label" title={asset.label}>
                      {asset.label}
                    </span>
                    <div className="sf-media-tile-sub">
                      <span>{MEDIA_ROLE_LABELS[asset.source_role]}</span>
                      <span>
                        {asset.width}×{asset.height}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </Modal>
    </div>
  );
}
