/**
 * @file SEO/GEO 自主诊断与可执行修复建议引擎（A3）
 * @description 结合 6 层 SEO/GEO 审计、离线链接巡检、工作区证据与已发布文章状态，
 * 生成涵盖 5 类结构化载荷的可执行修复建议（支持离线确定性生成与可选 AI 文案润色），
 * 并在加锁审批应用后通过统一内容热发布机制即时上线、保留血缘与回滚链路并计算真实分数增量。
 */
import { createHash, randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";
import { getAgentStatus, runAgentTask } from "@siteforge/adapters/src/agent";
import {
  BlockContentOverrideSchema,
  EnterpriseDossierSchema,
  SafeInternalHrefSchema,
  SeoFixProposalItemSchema,
  deriveCanonicalBlockKey,
  deriveCanonicalSlideKey,
  type ArticleLayout,
  type BlockContentOverride,
  type CompiledBlockLeaf,
  type CompiledPage,
  type CompiledTenantSite,
  type EnterpriseDossier,
  type LocalizedDisplayCopy,
  type ProductEntity,
  type SeoFixApplyResult,
  type SeoFixOverride,
  type SeoFixPayload,
  type SeoFixProposalItem,
  type SeoFixProposalSeverity,
  type SeoFixWorkspaceResponse,
  type SeoGeoAuditReport,
  type SessionProfile,
  type SiteArticle,
  type TemplateBlueprint,
  type WorkspaceSnapshot,
} from "@siteforge/contracts";
import {
  SiteGeneratorEngine,
  detectDossierIndustry,
  readWorkspaceArticles,
  readWorkspaceBlueprint,
  resolveTenantWorkspacePaths,
  writeWorkspaceBlueprint,
} from "@siteforge/generator";
import { IngestorEngine } from "@siteforge/ingestor";
import { MaintainerEngine } from "@siteforge/maintainer";
import {
  SeoGeoAuditor,
  findAiFluffMatches,
  flattenCompiledBlocks,
  stripAiFluffFromDossierFields,
  stripAiFluffText,
} from "@siteforge/seo-geo";
import { AdminHttpError, resolveWorkspaceRoot } from "./admin-auth";
import { republishLiveContentRelease } from "./content-release";
import { assertSiteSlug, withSiteJobLock } from "./site-job-lock";
import { loadCompiledTenantSite, loadPublishedSite } from "./tenant-store";

const SEO_FIX_PROPOSALS_FILE = "seo-fix-proposals.json";
const MAX_FAQ_PROPOSALS = 8;
const MAX_MEDIA_HINT_PROPOSALS = 6;
const MAX_LINK_PROPOSALS = 8;
const MAX_COPY_PROPOSALS = 6;

interface StoredSeoFixFile {
  schema_version: 1;
  last_generated_at?: string;
  proposals: SeoFixProposalItem[];
}

interface StoredFaqDraftRecord {
  productSlug: string;
  status: "draft_pending_review" | "approved" | "rejected";
  groundedSourceRefs: string[];
  proposedFaq: {
    question: Record<string, string>;
    answer: Record<string, string>;
  };
  source?: "sweep" | "inquiry" | "manual";
  inquiry_id?: string;
  edited?: boolean;
  rejected_at?: string;
  rejected_reason?: string;
}

const AiCopyPolishOutputSchema = z.object({
  items: z
    .array(
      z.object({
        id: z.string().min(1),
        headline: z.record(z.string(), z.string()).optional(),
        subheadline: z.record(z.string(), z.string()).optional(),
      })
    )
    .max(10)
    .default([]),
});

const AI_COPY_POLISH_JSON_SCHEMA: Record<string, unknown> = {
  type: "object",
  additionalProperties: false,
  required: ["items"],
  properties: {
    items: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id"],
        properties: {
          id: { type: "string" },
          headline: { type: "object", additionalProperties: { type: "string" } },
          subheadline: { type: "object", additionalProperties: { type: "string" } },
        },
      },
    },
  },
};

const SEVERITY_RANK: Record<SeoFixProposalSeverity, number> = {
  blocker: 0,
  warning: 1,
  opportunity: 2,
};

const STATUS_RANK: Record<SeoFixProposalItem["status"], number> = {
  pending: 0,
  applied: 1,
  dismissed: 2,
};

/** 截断超长文本以严格满足契约字符上限并避免残留多余空白。 */
function clampText(text: string, maxLen: number): string {
  const normalized = text.replace(/\r\n/g, "\n").trim();
  if (normalized.length <= maxLen) return normalized;
  return `${normalized.slice(0, Math.max(1, maxLen - 1)).trimEnd()}…`;
}

/** 生成稳定短哈希标识，用于构建确定性修复建议 ID。 */
function shortHash(parts: ReadonlyArray<string>): string {
  return createHash("sha256")
    .update(JSON.stringify(parts))
    .digest("hex")
    .slice(0, 12);
}

/** 将任意标识片段清洗为安全的短键名，便于拼装确定性 ID。 */
function sanitizeKeyFragment(raw: string): string {
  return (
    raw
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "item"
  );
}

/** 规范化问句文本用于跨语种重复比对。 */
function normalizeFaqText(value: unknown): string {
  return typeof value === "string"
    ? value.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ")
    : "";
}

/** 判断候选产品 FAQ 是否与已有问答在默认语种或任意站点语种上重复。 */
function isDuplicateProductFaq(
  existingFaqs: ProductEntity["faqs"],
  candidateQuestion: Record<string, string>,
  defaultLocale: string,
  locales: ReadonlyArray<string>
): boolean {
  const checkLocales = Array.from(new Set([defaultLocale, ...locales]));
  return existingFaqs.some((faq) =>
    checkLocales.some((lang) => {
      const existingText = normalizeFaqText(faq.question[lang]);
      const candidateText = normalizeFaqText(candidateQuestion[lang]);
      return Boolean(
        existingText && candidateText && existingText === candidateText
      );
    })
  );
}

/** 按同卷临时文件 + 原子重命名安全写入 JSON，异常时自动清理临时文件。 */
function atomicWriteJsonFile(targetPath: string, data: unknown): void {
  mkdirSync(dirname(targetPath), { recursive: true });
  const tmpPath = `${targetPath}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  try {
    writeFileSync(tmpPath, JSON.stringify(data, null, 2), {
      encoding: "utf-8",
      flag: "wx",
    });
    renameSync(tmpPath, targetPath);
  } catch (error) {
    rmSync(tmpPath, { force: true });
    throw error;
  }
}

/** 获取指定站点 SEO/GEO 修复建议持久化文件路径。 */
function seoFixProposalsPath(root: string, slug: string): string {
  return join(
    resolveTenantWorkspacePaths(root, slug).draftsDir,
    SEO_FIX_PROPOSALS_FILE
  );
}

/** 安全读取站点已持久化的 SEO/GEO 修复建议，文件缺失或损坏时平稳降级。 */
function readStoredSeoFixState(
  root: string,
  slug: string
): { exists: boolean; last_generated_at?: string; proposals: SeoFixProposalItem[] } {
  const file = seoFixProposalsPath(root, slug);
  if (!existsSync(file)) {
    return { exists: false, proposals: [] };
  }
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf-8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { exists: false, proposals: [] };
    }
    const obj = parsed as Record<string, unknown>;
    const rawList = Array.isArray(obj.proposals) ? obj.proposals : [];
    const proposals: SeoFixProposalItem[] = [];
    const seen = new Set<string>();
    for (const item of rawList) {
      const validated = SeoFixProposalItemSchema.safeParse(item);
      if (!validated.success) continue;
      if (seen.has(validated.data.id)) continue;
      seen.add(validated.data.id);
      proposals.push(validated.data);
    }
    const lastGeneratedAt =
      typeof obj.last_generated_at === "string" && obj.last_generated_at.trim()
        ? obj.last_generated_at.trim()
        : undefined;
    return {
      exists: true,
      ...(lastGeneratedAt ? { last_generated_at: lastGeneratedAt } : {}),
      proposals,
    };
  } catch (error) {
    console.warn(
      `[seo-self-optimizer] 站点 "${slug}" seo-fix-proposals.json 解析异常，已降级重算:`,
      error instanceof Error ? error.message : String(error)
    );
    return { exists: false, proposals: [] };
  }
}

/** 原子持久化站点 SEO/GEO 修复建议列表。 */
function writeStoredSeoFixState(
  root: string,
  slug: string,
  proposals: SeoFixProposalItem[],
  lastGeneratedAt?: string
): void {
  const payload: StoredSeoFixFile = {
    schema_version: 1,
    ...(lastGeneratedAt ? { last_generated_at: lastGeneratedAt } : {}),
    proposals,
  };
  atomicWriteJsonFile(seoFixProposalsPath(root, slug), payload);
}

/** 读取并校验指定站点工作区的企业单一事实档案。 */
function loadDossier(root: string, slug: string): EnterpriseDossier {
  const paths = resolveTenantWorkspacePaths(root, slug);
  if (!existsSync(paths.dossierFile)) {
    throw new AdminHttpError(404, `站点 "${slug}" 的企业事实档案不存在`);
  }
  return EnterpriseDossierSchema.parse(
    JSON.parse(readFileSync(paths.dossierFile, "utf-8"))
  );
}

/** 校验磁盘中的单条维护飞轮 FAQ 草案结构。 */
function isStoredFaqDraftRecord(value: unknown): value is StoredFaqDraftRecord {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  if (typeof item.productSlug !== "string" || !item.productSlug.trim()) return false;
  if (
    item.status !== "draft_pending_review" &&
    item.status !== "approved" &&
    item.status !== "rejected"
  ) {
    return false;
  }
  if (!Array.isArray(item.groundedSourceRefs)) return false;
  const faq = item.proposedFaq;
  if (!faq || typeof faq !== "object" || Array.isArray(faq)) return false;
  const faqObj = faq as Record<string, unknown>;
  return (
    Boolean(faqObj.question) &&
    typeof faqObj.question === "object" &&
    !Array.isArray(faqObj.question) &&
    Boolean(faqObj.answer) &&
    typeof faqObj.answer === "object" &&
    !Array.isArray(faqObj.answer)
  );
}

/** 安全读取维护飞轮 FAQ 草案列表。 */
function readFaqDrafts(root: string, slug: string): StoredFaqDraftRecord[] {
  const file = resolveTenantWorkspacePaths(root, slug).draftProposalsFile;
  if (!existsSync(file)) return [];
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf-8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return [];
    const raw = (parsed as { proposals?: unknown }).proposals;
    if (!Array.isArray(raw)) return [];
    return raw.filter(isStoredFaqDraftRecord);
  } catch {
    return [];
  }
}

/** 原子写回维护飞轮 FAQ 草案文件。 */
function writeFaqDrafts(
  root: string,
  slug: string,
  proposals: StoredFaqDraftRecord[]
): void {
  const paths = resolveTenantWorkspacePaths(root, slug);
  atomicWriteJsonFile(paths.draftProposalsFile, {
    generatedAt: new Date().toISOString(),
    policy: "draft-pr-review",
    proposals,
  });
}

/** 读取当前生效的编译站点清单（优先线上已发布版本，否则读取编译清单或即时编译回退）。 */
async function loadActiveSiteForSeo(
  root: string,
  slug: string,
  dossier: EnterpriseDossier,
  articles: SiteArticle[]
): Promise<CompiledTenantSite> {
  try {
    const published = loadPublishedSite(slug);
    if (published) return published;
  } catch {
    // 已发布清单异常时回退到编译态检查
  }
  try {
    const compiled = await loadCompiledTenantSite(slug);
    if (compiled) return compiled;
  } catch {
    // 编译清单缺失或损坏时回退即时编译
  }
  const paths = resolveTenantWorkspacePaths(root, slug);
  const blueprint =
    readWorkspaceBlueprint(paths) ??
    (await new IngestorEngine().buildTemplateBlueprint({
      baseTemplateId: "b2b-industrial-payload-v2",
    }));
  return new SiteGeneratorEngine().compileSiteManifest(dossier, blueprint, articles);
}

/** 提取指定语种下的品牌名、产品名或通用多语文本。 */
function pickLocaleText(
  map: Record<string, string> | undefined,
  locale: string,
  defaultLocale: string,
  fallback: string
): string {
  if (!map) return fallback;
  return (
    map[locale]?.trim() ||
    map[defaultLocale]?.trim() ||
    map.en?.trim() ||
    Object.values(map).find((v) => v.trim())?.trim() ||
    fallback
  );
}

/** 将多语字典严格裁剪为站点已启用语种集合，并满足长度限制。 */
function filterToSiteLocales(
  input: Record<string, string> | undefined,
  locales: ReadonlyArray<string>,
  maxLen: number
): Record<string, string> {
  const result: Record<string, string> = {};
  if (!input) return result;
  for (const lang of locales) {
    const raw = input[lang];
    if (typeof raw !== "string") continue;
    const trimmed = clampText(raw, maxLen);
    if (trimmed) result[lang] = trimmed;
  }
  return result;
}

/** 从产品档案生成不含夸大词与引流占位语的核验事实型多语 FAQ 问答。 */
function buildGroundedProductFaq(
  product: ProductEntity,
  dossier: EnterpriseDossier
): {
  question: Record<string, string>;
  answer: Record<string, string>;
  sourceRef: string;
} | null {
  const category = dossier.categories.find((c) => c.slug === product.categorySlug);
  const certs = dossier.trustSignals.certifications.slice(0, 3);
  const validSpecs = product.specs.filter(
    (s) => s.value.trim() && s.verifiedSource.trim()
  );
  const validAttrs = (product.attributes ?? []).filter(
    (a) => a.verifiedSource.trim()
  );

  const specSummary = (lang: string): string => {
    const isZh = lang === "zh" || lang.startsWith("zh-");
    return validSpecs
      .slice(0, 5)
      .map((s) => {
        const label = pickLocaleText(s.label, lang, dossier.defaultLocale, s.key);
        return `${label}${isZh ? "：" : ": "}${s.value}${s.unit ? ` ${s.unit}` : ""}`;
      })
      .join(isZh ? "；" : ", ");
  };

  const attrSummary = (lang: string): string => {
    const isZh = lang === "zh" || lang.startsWith("zh-");
    return validAttrs
      .slice(0, 4)
      .map((a) => {
        const label = pickLocaleText(a.label, lang, dossier.defaultLocale, a.key);
        const val = pickLocaleText(a.value, lang, dossier.defaultLocale, "");
        return val ? `${label}${isZh ? "：" : ": "}${val}` : "";
      })
      .filter(Boolean)
      .join(isZh ? "；" : ", ");
  };

  const buildVariant = (useSecondaryAngle: boolean) => {
    const question: Record<string, string> = {};
    const answer: Record<string, string> = {};
    for (const lang of dossier.locales) {
      const prodName = pickLocaleText(
        product.names,
        lang,
        dossier.defaultLocale,
        product.slug
      );
      const catName = category
        ? pickLocaleText(category.names, lang, dossier.defaultLocale, category.slug)
        : "";
      const summaryText = stripAiFluffText(
        pickLocaleText(product.summaries, lang, dossier.defaultLocale, "")
      );
      const specsText = specSummary(lang);
      const attrsText = attrSummary(lang);
      const appsText = product.applications.slice(0, 3).join(", ");
      const certsText = certs.join(", ");
      const isZh = lang === "zh" || lang.startsWith("zh-");
      const isVi = lang === "vi" || lang.startsWith("vi-");

      if (isZh) {
        question[lang] = useSecondaryAngle
          ? `${prodName} 适用于哪些典型场景与品质配置？`
          : `${prodName} 的核心核验参数与规格配置是什么？`;
        const parts: string[] = [];
        if (specsText) parts.push(`${prodName} 经核验的核心参数包括${specsText}`);
        else if (attrsText) parts.push(`${prodName} 的核验配置特征包括${attrsText}`);
        else if (summaryText) parts.push(`${prodName} 定位为${summaryText}`);
        else parts.push(`${prodName} 属于 ${dossier.legalName} 的 ${catName || "核心产品"} 系列`);
        if (appsText) parts.push(`主要应用于 ${appsText}`);
        if (certsText) parts.push(`工厂生产符合 ${certsText} 认证体系要求`);
        else if (catName && specsText) parts.push(`归属 ${catName} 产品线并由 ${dossier.legalName} 供货`);
        answer[lang] = clampText(`${parts.join("，")}。`, 1200);
      } else if (isVi) {
        question[lang] = useSecondaryAngle
          ? `${prodName} phù hợp cho những ứng dụng và tiêu chuẩn nào?`
          : `Thông số kỹ thuật xác thực chính của ${prodName} là gì?`;
        const parts: string[] = [];
        if (specsText) parts.push(`${prodName} có các thông số kỹ thuật xác thực gồm ${specsText}`);
        else if (attrsText) parts.push(`${prodName} có cấu hình xác thực gồm ${attrsText}`);
        else if (summaryText) parts.push(`${prodName}: ${summaryText}`);
        else parts.push(`${prodName} thuộc dòng ${catName || "sản phẩm chính"} của ${dossier.legalName}`);
        if (appsText) parts.push(`Ứng dụng tiêu biểu: ${appsText}`);
        if (certsText) parts.push(`Sản xuất theo tiêu chuẩn ${certsText}`);
        answer[lang] = clampText(`${parts.join(". ")}.`, 1200);
      } else {
        question[lang] = useSecondaryAngle
          ? `What applications and verified build standards apply to ${prodName}?`
          : `What are the verified technical specifications of ${prodName}?`;
        const parts: string[] = [];
        if (specsText) parts.push(`${prodName} delivers verified specifications including ${specsText}`);
        else if (attrsText) parts.push(`${prodName} features verified configuration attributes including ${attrsText}`);
        else if (summaryText) parts.push(`${prodName} is configured as ${summaryText}`);
        else parts.push(`${prodName} is supplied within the ${catName || "core catalog"} line by ${dossier.legalName}`);
        if (appsText) parts.push(`Typical applications cover ${appsText}`);
        if (certsText) parts.push(`Manufacturing complies with ${certsText} standards`);
        else if (catName && specsText) parts.push(`It belongs to the ${catName} line manufactured by ${dossier.legalName}`);
        answer[lang] = clampText(`${parts.join(". ")}.`, 1200);
      }
    }
    return { question, answer };
  };

  const primary = buildVariant(false);
  const chosen = !isDuplicateProductFaq(
    product.faqs,
    primary.question,
    dossier.defaultLocale,
    dossier.locales
  )
    ? primary
    : buildVariant(true);

  if (
    isDuplicateProductFaq(
      product.faqs,
      chosen.question,
      dossier.defaultLocale,
      dossier.locales
    )
  ) {
    return null;
  }

  const refs = Array.from(
    new Set([
      ...validSpecs.map((s) => s.verifiedSource.trim()),
      ...validAttrs.map((a) => a.verifiedSource.trim()),
    ])
  );
  const sourceRef = clampText(
    refs.length > 0 ? refs.join(", ") : `dossier.json#products.${product.slug}`,
    200
  );

  return {
    question: chosen.question,
    answer: chosen.answer,
    sourceRef,
  };
}

/** 合成第 1 类（faq_coverage）自动可执行修复建议：优先复用待审 FAQ 草稿，并补齐零问答或低问答产品。 */
function synthesizeFaqCoverageProposals(
  root: string,
  slug: string,
  dossier: EnterpriseDossier,
  audit: SeoGeoAuditReport,
  nowIso: string
): SeoFixProposalItem[] {
  const proposals: SeoFixProposalItem[] = [];
  const coveredSlugs = new Set<string>();
  const faqDrafts = readFaqDrafts(root, slug);
  const productBySlug = new Map(dossier.products.map((p) => [p.slug, p]));

  for (const draft of faqDrafts) {
    if (proposals.length >= MAX_FAQ_PROPOSALS) break;
    if (draft.status !== "draft_pending_review") continue;
    const product = productBySlug.get(draft.productSlug);
    if (!product) continue;

    const question = filterToSiteLocales(
      draft.proposedFaq.question,
      dossier.locales,
      260
    );
    const answer = filterToSiteLocales(
      draft.proposedFaq.answer,
      dossier.locales,
      1200
    );
    if (
      dossier.locales.some((lang) => !question[lang] || !answer[lang]) ||
      isDuplicateProductFaq(
        product.faqs,
        question,
        dossier.defaultLocale,
        dossier.locales
      )
    ) {
      continue;
    }

    const sourceRef = clampText(
      draft.groundedSourceRefs.filter((r) => r.trim()).join(", ") ||
        `dossier.json#products.${product.slug}`,
      200
    );
    const prodLabel = pickLocaleText(
      product.names,
      dossier.defaultLocale,
      dossier.defaultLocale,
      product.slug
    );
    const defQ = question[dossier.defaultLocale] ?? Object.values(question)[0] ?? "";
    const defA = answer[dossier.defaultLocale] ?? Object.values(answer)[0] ?? "";
    const id = `seo-faq-${sanitizeKeyFragment(product.slug)}-${shortHash([
      product.slug,
      normalizeFaqText(defQ),
    ])}`;

    proposals.push({
      id,
      kind: "faq_coverage",
      status: "pending",
      severity: product.faqs.length === 0 ? "warning" : "opportunity",
      layer: "snippability-parsing",
      title: clampText(`为「${prodLabel}」补齐待审买家 FAQ 并同步 FAQPage Schema`, 240),
      description: clampText(
        `检测到维护飞轮待审问答草稿（来源：${sourceRef}），应用后将直接写入产品核验档案并同步发布 FAQPage 结构化数据，提升 AI 回答引擎引用率。`,
        800
      ),
      expected_impact: "预计提升「可提取结构」得分并增强产品详情页 FAQPage 丰富摘要覆盖",
      target_label: clampText(
        product.sku ? `${prodLabel} (${product.sku})` : prodLabel,
        200
      ),
      target_route: `/${dossier.defaultLocale}/products/${product.slug}`,
      before_preview: `当前已发布产品 FAQ：${product.faqs.length} 条`,
      after_preview: clampText(`Q: ${defQ}\nA: ${defA}`, 600),
      auto_applicable: true,
      payload: {
        kind: "faq_coverage",
        product_slug: product.slug,
        question,
        answer,
        source_ref: sourceRef,
      },
      created_at: nowIso,
    });
    coveredSlugs.add(product.slug);
  }

  const auditFlaggedRoutes = new Set(
    audit.recommendations
      .filter((f) => f.id === "FAQ_COVERAGE")
      .map((f) => f.urlOrFile)
  );

  for (const product of dossier.products) {
    if (proposals.length >= MAX_FAQ_PROPOSALS) break;
    if (coveredSlugs.has(product.slug)) continue;
    const productSuffix = `/products/${product.slug}`;
    const flaggedByAudit = [...auditFlaggedRoutes].some((route) =>
      route.endsWith(productSuffix)
    );
    if (product.faqs.length > 0 && !(product.faqs.length < 2 && flaggedByAudit)) {
      continue;
    }

    const generated = buildGroundedProductFaq(product, dossier);
    if (!generated) continue;

    const prodLabel = pickLocaleText(
      product.names,
      dossier.defaultLocale,
      dossier.defaultLocale,
      product.slug
    );
    const defQ =
      generated.question[dossier.defaultLocale] ??
      Object.values(generated.question)[0] ??
      "";
    const defA =
      generated.answer[dossier.defaultLocale] ??
      Object.values(generated.answer)[0] ??
      "";
    const id = `seo-faq-${sanitizeKeyFragment(product.slug)}-${shortHash([
      product.slug,
      normalizeFaqText(defQ),
    ])}`;

    proposals.push({
      id,
      kind: "faq_coverage",
      status: "pending",
      severity: product.faqs.length === 0 ? "warning" : "opportunity",
      layer: "snippability-parsing",
      title: clampText(
        product.faqs.length === 0
          ? `为无问答产品「${prodLabel}」补充核验事实 FAQ`
          : `为「${prodLabel}」扩充第 ${product.faqs.length + 1} 条差异化买家 FAQ`,
        240
      ),
      description: clampText(
        `该产品当前仅有 ${product.faqs.length} 条问答，严格基于企业档案核验规格（${generated.sourceRef}）生成覆盖全部语种（${dossier.locales.join(" / ")}）的工程 FAQ。`,
        800
      ),
      expected_impact: "补齐双语/多语独立问答槽位，直接拉升可提取结构分与 GEO 引用密度",
      target_label: clampText(
        product.sku ? `${prodLabel} (${product.sku})` : prodLabel,
        200
      ),
      target_route: `/${dossier.defaultLocale}/products/${product.slug}`,
      before_preview:
        product.faqs.length === 0
          ? "当前产品页无买家 FAQ，缺少 FAQPage 结构化数据"
          : `当前已发布产品 FAQ：${product.faqs.length} 条（建议至少 2 条独立问答）`,
      after_preview: clampText(`Q: ${defQ}\nA: ${defA}`, 600),
      auto_applicable: true,
      payload: {
        kind: "faq_coverage",
        product_slug: product.slug,
        question: generated.question,
        answer: generated.answer,
        source_ref: generated.sourceRef,
      },
      created_at: nowIso,
    });
    coveredSlugs.add(product.slug);
  }

  return proposals;
}

/** 构造基于企业档案核验事实、零夸大词的首屏标题或副标题回退文案。 */
function buildFactualHeroCopy(
  dossier: EnterpriseDossier,
  locale: string,
  field: "headline" | "subheadline"
): string {
  const brand = pickLocaleText(
    dossier.brandName,
    locale,
    dossier.defaultLocale,
    dossier.legalName
  );
  const categories = dossier.categories
    .slice(0, 3)
    .map((c) => pickLocaleText(c.names, locale, dossier.defaultLocale, c.slug));
  const certs = dossier.trustSignals.certifications.slice(0, 2);
  const prodCount = dossier.products.length;
  const isZh = locale === "zh" || locale.startsWith("zh-");
  const isVi = locale === "vi" || locale.startsWith("vi-");

  if (field === "headline") {
    if (isZh) {
      return clampText(
        categories.length > 0
          ? `${brand}｜${categories.slice(0, 2).join("与")}工程制造与源头供应`
          : `${brand}｜${dossier.legalName} 工业制造与规格供应`,
        260
      );
    }
    if (isVi) {
      return clampText(
        categories.length > 0
          ? `${brand} — Sản xuất ${categories.slice(0, 2).join(" & ")} theo thông số kỹ thuật`
          : `${brand} — Nhà cung cấp sản xuất công nghiệp ${dossier.legalName}`,
        260
      );
    }
    return clampText(
      categories.length > 0
        ? `${brand} — ${categories.slice(0, 2).join(" & ")} Manufacturing`
        : `${brand} — Industrial Manufacturing by ${dossier.legalName}`,
      260
    );
  }

  if (isZh) {
    const segs: string[] = [];
    if (categories.length > 0) {
      segs.push(`覆盖 ${categories.join("、")} 等 ${prodCount} 款核验产品`);
    } else {
      segs.push(`由 ${dossier.legalName} 提供 ${prodCount} 款带核验参数表的产品型号`);
    }
    if (certs.length > 0) segs.push(`符合 ${certs.join(" / ")} 质量认证`);
    segs.push("支持规格核对与工程询价交付");
    return clampText(`${segs.join("，")}。`, 260);
  }
  if (isVi) {
    const segs: string[] = [];
    if (categories.length > 0) {
      segs.push(`Cung cấp ${prodCount} dòng sản phẩm xác thực gồm ${categories.join(", ")}`);
    } else {
      segs.push(`${dossier.legalName} cung cấp ${prodCount} mẫu sản phẩm có bảng thông số xác thực`);
    }
    if (certs.length > 0) segs.push(`đạt chuẩn ${certs.join(" / ")}`);
    return clampText(`${segs.join(", ")}.`, 260);
  }
  const segs: string[] = [];
  if (categories.length > 0) {
    segs.push(`Verified catalog of ${prodCount} models across ${categories.join(", ")}`);
  } else {
    segs.push(`${dossier.legalName} supplies ${prodCount} models with traceable technical datasheets`);
  }
  if (certs.length > 0) segs.push(`manufactured under ${certs.join(" / ")} standards`);
  return clampText(`${segs.join(", ")}.`, 260);
}

/** 读取区块主标题与副标题在当前语言下的展示文本。 */
function extractBlockHeadlineAndSub(block: CompiledBlockLeaf): {
  eyebrow: string;
  headline: string;
  subheadline: string;
} {
  const p = block.props;
  const readStr = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const eyebrow = readStr(p.eyebrow);
  const headline =
    block.blockType === "HeroMetricsBlock"
      ? readStr(p.headline)
      : readStr(p.heading) || readStr(p.headline);
  const subheadline =
    block.blockType === "HeroMetricsBlock"
      ? readStr(p.subheadline)
      : readStr(p.subheading) ||
        readStr(p.intro) ||
        readStr(p.summary) ||
        readStr(p.caption) ||
        readStr(p.body);
  return { eyebrow, headline, subheadline };
}

/** 合成第 2 类（meta_and_copy）自动可执行修复建议：清除夸大/AI 腔并强化缺失或偏弱的首屏副标题/H1。 */
function synthesizeMetaAndCopyProposals(
  site: CompiledTenantSite,
  dossier: EnterpriseDossier,
  audit: SeoGeoAuditReport,
  nowIso: string
): SeoFixProposalItem[] {
  const proposals: SeoFixProposalItem[] = [];
  const emittedCanonicalKeys = new Set<string>();

  interface CanonicalBlockGroup {
    canonicalKey: string;
    blockType: string;
    pageType: CompiledPage["pageType"];
    defaultRoute: string;
    byLocale: Map<
      string,
      { route: string; eyebrow: string; headline: string; subheadline: string }
    >;
  }

  const groups = new Map<string, CanonicalBlockGroup>();
  for (const page of site.pages) {
    const flattened = flattenCompiledBlocks(page.blocks);
    for (const block of flattened) {
      const canonicalKey =
        block.canonicalKey ?? deriveCanonicalBlockKey(block.blockId, page.locale);
      if (!canonicalKey) continue;
      let group = groups.get(canonicalKey);
      if (!group) {
        group = {
          canonicalKey,
          blockType: block.blockType,
          pageType: page.pageType,
          defaultRoute: page.route,
          byLocale: new Map(),
        };
        groups.set(canonicalKey, group);
      }
      if (page.locale === dossier.defaultLocale) {
        group.defaultRoute = page.route;
      }
      const copy = extractBlockHeadlineAndSub(block);
      group.byLocale.set(page.locale, {
        route: page.route,
        ...copy,
      });
    }
  }

  // 2a. 扫描各区块标题/副标题/眉标中的 AI 腔与夸大宣传词
  for (const group of groups.values()) {
    if (proposals.length >= MAX_COPY_PROPOSALS) break;
    const fluffTerms = new Set<string>();
    const nextHeadline: Record<string, string> = {};
    const nextSubheadline: Record<string, string> = {};
    const nextEyebrow: Record<string, string> = {};
    let headlineChanged = false;
    let subheadlineChanged = false;
    let eyebrowChanged = false;
    let sampleBefore = "";
    let sampleAfter = "";

    for (const lang of dossier.locales) {
      const entry = group.byLocale.get(lang);
      if (!entry) continue;

      const hlMatches = findAiFluffMatches(entry.headline);
      if (hlMatches.length > 0) {
        for (const m of hlMatches) fluffTerms.add(m.match);
        const cleaned = stripAiFluffText(entry.headline);
        const safeText =
          cleaned.length >= 4
            ? clampText(cleaned, 260)
            : buildFactualHeroCopy(dossier, lang, "headline");
        nextHeadline[lang] = safeText;
        headlineChanged = true;
        if (!sampleBefore || lang === dossier.defaultLocale) {
          sampleBefore = entry.headline;
          sampleAfter = safeText;
        }
      }

      const subMatches = findAiFluffMatches(entry.subheadline);
      if (subMatches.length > 0) {
        for (const m of subMatches) fluffTerms.add(m.match);
        const cleaned = stripAiFluffText(entry.subheadline);
        const safeText =
          cleaned.length >= 8
            ? clampText(cleaned, 260)
            : buildFactualHeroCopy(dossier, lang, "subheadline");
        nextSubheadline[lang] = safeText;
        subheadlineChanged = true;
        if (!sampleBefore || lang === dossier.defaultLocale) {
          sampleBefore = entry.subheadline;
          sampleAfter = safeText;
        }
      }

      const ebMatches = findAiFluffMatches(entry.eyebrow);
      if (ebMatches.length > 0) {
        for (const m of ebMatches) fluffTerms.add(m.match);
        const cleaned = stripAiFluffText(entry.eyebrow);
        if (cleaned.length >= 2) {
          nextEyebrow[lang] = clampText(cleaned, 260);
          eyebrowChanged = true;
        }
      }
    }

    if (fluffTerms.size === 0 || (!headlineChanged && !subheadlineChanged && !eyebrowChanged)) {
      continue;
    }

    const terms = Array.from(fluffTerms).slice(0, 20);
    const id = `seo-copy-fluff-${sanitizeKeyFragment(group.canonicalKey)}`;
    const payload: SeoFixPayload = {
      kind: "meta_and_copy",
      target_scope: "block_override",
      canonical_key: group.canonicalKey,
      ...(headlineChanged ? { headline: nextHeadline } : {}),
      ...(subheadlineChanged ? { subheadline: nextSubheadline } : {}),
      ...(eyebrowChanged ? { eyebrow: nextEyebrow } : {}),
      fluff_terms: terms,
    };

    proposals.push({
      id,
      kind: "meta_and_copy",
      status: "pending",
      severity: "warning",
      layer: "eeat-geo-evidence",
      title: clampText(
        `清除「${group.canonicalKey}」中的夸大宣传词（${terms.slice(0, 3).join("、")}）`,
        240
      ),
      description: clampText(
        `区块 ${group.canonicalKey} 检出无实测依据的营销套话，已按核验档案重写为客观工程表述并写入 design.json blockOverrides，不触碰页面结构。`,
        800
      ),
      expected_impact: "消除 PROMOTIONAL_FLUFF_DETECTED 警告，提升 E-E-A-T 与 AI 搜索可信度",
      target_label: clampText(`${group.blockType} · ${group.canonicalKey}`, 200),
      target_route: group.defaultRoute,
      before_preview: clampText(sampleBefore, 600),
      after_preview: clampText(sampleAfter, 600),
      auto_applicable: true,
      payload,
      created_at: nowIso,
    });
    emittedCanonicalKeys.add(group.canonicalKey);
  }

  // 2b. 若审计报告仍有 PROMOTIONAL_FLUFF_DETECTED（例如位于档案简介/产品摘要/优势条），生成档案去水与首屏文案修复
  const fluffAuditFinding = audit.recommendations.find(
    (f) => f.id === "PROMOTIONAL_FLUFF_DETECTED"
  );
  const homeHeroGroup = Array.from(groups.values()).find(
    (g) => g.pageType === "home" && g.blockType === "HeroMetricsBlock"
  );
  if (fluffAuditFinding && proposals.length === 0) {
    const terms = (fluffAuditFinding.evidence ?? "")
      .split("、")
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 20);
    const vpHeadline: Record<string, string> = {};
    const vpSubheadline: Record<string, string> = {};
    for (const lang of dossier.locales) {
      const rawH =
        dossier.valueProposition?.headline?.[lang] ??
        homeHeroGroup?.byLocale.get(lang)?.headline ??
        "";
      const rawS =
        dossier.valueProposition?.subheadline?.[lang] ??
        homeHeroGroup?.byLocale.get(lang)?.subheadline ??
        "";
      const cleanH = stripAiFluffText(rawH);
      const cleanS = stripAiFluffText(rawS);
      vpHeadline[lang] =
        cleanH.length >= 4
          ? clampText(cleanH, 260)
          : buildFactualHeroCopy(dossier, lang, "headline");
      vpSubheadline[lang] =
        cleanS.length >= 8
          ? clampText(cleanS, 260)
          : buildFactualHeroCopy(dossier, lang, "subheadline");
    }
    const defLang = dossier.defaultLocale;
    const beforeSample =
      fluffAuditFinding.evidence ||
      dossier.valueProposition?.subheadline?.[defLang] ||
      "检测到未核实夸大宣传词";
    const afterSample = vpSubheadline[defLang] ?? Object.values(vpSubheadline)[0] ?? "";
    const canonicalKey = homeHeroGroup?.canonicalKey ?? "home-hero";

    proposals.push({
      id: "seo-copy-vp-fluff",
      kind: "meta_and_copy",
      status: "pending",
      severity: "warning",
      layer: "eeat-geo-evidence",
      title: clampText(
        `一键清理全站档案与首屏中的夸大宣传用语（${terms.slice(0, 3).join("、") || "宣传词"}）`,
        240
      ),
      description: clampText(
        `6 层审计在 ${fluffAuditFinding.urlOrFile} 检出夸大营销用语，应用后将按核验事实清理档案宣传词并同步更新首屏表达。`,
        800
      ),
      expected_impact: "清零 promotionalFluffHits 计数，提升 E-E-A-T 与 GEO 权威可信度",
      target_label: "站点价值主张与档案文案",
      target_route: fluffAuditFinding.urlOrFile,
      before_preview: clampText(beforeSample, 600),
      after_preview: clampText(afterSample, 600),
      auto_applicable: true,
      payload: {
        kind: "meta_and_copy",
        target_scope: "value_proposition",
        canonical_key: canonicalKey,
        headline: vpHeadline,
        subheadline: vpSubheadline,
        ...(terms.length > 0 ? { fluff_terms: terms } : {}),
      },
      created_at: nowIso,
    });
    emittedCanonicalKeys.add(canonicalKey);
  }

  // 2c. 检查首页 Hero 缺失/偏弱副标题或 H1_STRUCTURE_ISSUE
  const hasH1Issue = [
    ...audit.confirmedBlockers,
    ...audit.recommendations,
  ].some((f) => f.id === "H1_STRUCTURE_ISSUE");

  if (
    homeHeroGroup &&
    !emittedCanonicalKeys.has(homeHeroGroup.canonicalKey) &&
    proposals.length < MAX_COPY_PROPOSALS
  ) {
    const nextHeadline: Record<string, string> = {};
    const nextSubheadline: Record<string, string> = {};
    let needsHeadlineFix = hasH1Issue;
    let needsSubFix = false;

    for (const lang of dossier.locales) {
      const entry = homeHeroGroup.byLocale.get(lang);
      const brand = pickLocaleText(
        dossier.brandName,
        lang,
        dossier.defaultLocale,
        dossier.legalName
      );
      const currentH = entry?.headline ?? "";
      const currentS = entry?.subheadline ?? "";
      const isZh = lang === "zh" || lang.startsWith("zh-");
      const minSubLen = isZh ? 10 : 24;

      if (!currentH || currentH.length < 4 || hasH1Issue) {
        needsHeadlineFix = true;
        nextHeadline[lang] = buildFactualHeroCopy(dossier, lang, "headline");
      } else {
        nextHeadline[lang] = clampText(currentH, 260);
      }

      if (
        !currentS ||
        currentS.length < minSubLen ||
        currentS.toLowerCase() === currentH.toLowerCase() ||
        currentS.toLowerCase() === brand.toLowerCase()
      ) {
        needsSubFix = true;
        nextSubheadline[lang] = buildFactualHeroCopy(dossier, lang, "subheadline");
      } else {
        nextSubheadline[lang] = clampText(currentS, 260);
      }
    }

    if (needsHeadlineFix || needsSubFix) {
      const defLang = dossier.defaultLocale;
      const beforeEntry = homeHeroGroup.byLocale.get(defLang);
      const beforeText = needsSubFix
        ? beforeEntry?.subheadline || "（当前首页首屏副标题缺失）"
        : beforeEntry?.headline || "（当前首页 H1 主标题缺失或结构异常）";
      const afterText = needsSubFix
        ? nextSubheadline[defLang] ?? Object.values(nextSubheadline)[0] ?? ""
        : nextHeadline[defLang] ?? Object.values(nextHeadline)[0] ?? "";

      proposals.push({
        id: `seo-copy-hero-${sanitizeKeyFragment(homeHeroGroup.canonicalKey)}`,
        kind: "meta_and_copy",
        status: "pending",
        severity: hasH1Issue ? "warning" : "opportunity",
        layer: "snippability-parsing",
        title: hasH1Issue
          ? "修复首页 H1 主标题结构并补强工程定位副标题"
          : "强化首页首屏副标题以提升搜索摘要与买家首屏转化",
        description: clampText(
          "检测到首页首屏主标题/副标题信息密度不足或存在 H1 结构告警，已基于企业档案品类与核验认证生成清晰多语首屏表达。",
          800
        ),
        expected_impact: "优化搜索结果摘要首段抓取与首屏 B2B 工程定位辨识度",
        target_label: `首页首屏 · ${homeHeroGroup.canonicalKey}`,
        target_route: homeHeroGroup.defaultRoute,
        before_preview: clampText(beforeText, 600),
        after_preview: clampText(afterText, 600),
        auto_applicable: true,
        payload: {
          kind: "meta_and_copy",
          target_scope: "block_override",
          canonical_key: homeHeroGroup.canonicalKey,
          ...(needsHeadlineFix ? { headline: nextHeadline } : {}),
          ...(needsSubFix ? { subheadline: nextSubheadline } : {}),
        },
        created_at: nowIso,
      });
    }
  }

  return proposals;
}

/** 规范化站内链接路径（去除查询串与锚点）以便与巡检断链目标匹配。 */
function normalizeInternalPath(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return "";
  return trimmed.split(/[?#]/)[0] ?? "";
}

/** 根据失效路径语义与页面语种，从站点真实有效路由中匹配最佳替换目标。 */
function suggestValidInternalRoute(
  brokenTarget: string,
  locale: string,
  validRoutes: ReadonlySet<string>
): string {
  const lower = brokenTarget.toLowerCase();
  const candidates: string[] = [];
  if (/(?:contact|rfq|quote|inquir|consult)/i.test(lower)) {
    candidates.push(`/${locale}/contact`);
  } else if (/(?:product|catalog|categor|series|model|spec)/i.test(lower)) {
    candidates.push(`/${locale}/products`);
  } else if (/(?:about|factory|company|quality|cert)/i.test(lower)) {
    candidates.push(`/${locale}/about`);
  } else if (/(?:faq|help|question)/i.test(lower)) {
    candidates.push(`/${locale}/faq`);
  } else if (/(?:article|blog|news|insight|guide)/i.test(lower)) {
    candidates.push(`/${locale}/articles`, `/${locale}/products`);
  }
  candidates.push(`/${locale}/contact`, `/${locale}/products`, `/${locale}`);

  for (const candidate of candidates) {
    if (validRoutes.has(candidate)) return candidate;
  }
  return Array.from(validRoutes).find((r) => r.startsWith(`/${locale}`)) ?? `/${locale}`;
}

/** 合成第 3 类（internal_link）自动可执行修复建议：针对巡检发现的失效区块/页脚 CTA 链接给出精确站内路由替换。 */
function synthesizeInternalLinkProposals(
  site: CompiledTenantSite,
  dossier: EnterpriseDossier,
  nowIso: string
): SeoFixProposalItem[] {
  const proposals: SeoFixProposalItem[] = [];
  const sweep = new MaintainerEngine().runAutonomousSweep({ site, dossier });
  if (sweep.brokenLinks.length === 0) return proposals;

  const validRoutes = new Set(site.pages.map((p) => p.route));
  const pagesByRoute = new Map(site.pages.map((p) => [p.route, p]));
  const emittedIds = new Set<string>();

  for (const broken of sweep.brokenLinks) {
    if (proposals.length >= MAX_LINK_PROPOSALS) break;
    const page = pagesByRoute.get(broken.source);
    const locale = page?.locale ?? dossier.defaultLocale;
    const suggestedHref = suggestValidInternalRoute(
      broken.target,
      locale,
      validRoutes
    );
    if (!SafeInternalHrefSchema.safeParse(suggestedHref).success) continue;

    let matchedKey: string | null = null;
    let matchedSlot: "primary" | "secondary" | "footer" = "primary";
    let matchedBlockType = "CTA";

    if (page) {
      for (const block of flattenCompiledBlocks(page.blocks)) {
        const props = block.props;
        if (
          normalizeInternalPath(props.primaryCtaHref) === broken.target ||
          normalizeInternalPath(props.ctaHref) === broken.target
        ) {
          // 多语种站点使用精确 blockId 避免跨语种串链；单语站点亦能精准覆写
          matchedKey = block.blockId;
          matchedSlot = "primary";
          matchedBlockType = block.blockType;
          break;
        }
        if (normalizeInternalPath(props.secondaryCtaHref) === broken.target) {
          matchedKey = block.blockId;
          matchedSlot = "secondary";
          matchedBlockType = block.blockType;
          break;
        }
        if (Array.isArray(props.slides)) {
          for (const rawSlide of props.slides) {
            if (!rawSlide || typeof rawSlide !== "object") continue;
            const slide = rawSlide as Record<string, unknown>;
            if (normalizeInternalPath(slide.ctaHref) === broken.target) {
              matchedKey = block.blockId;
              matchedSlot = "primary";
              matchedBlockType = block.blockType;
              break;
            }
            if (normalizeInternalPath(slide.secondaryCtaHref) === broken.target) {
              matchedKey = block.blockId;
              matchedSlot = "secondary";
              matchedBlockType = block.blockType;
              break;
            }
          }
          if (matchedKey) break;
        }
      }
    }

    if (
      !matchedKey &&
      normalizeInternalPath(site.chromeOverrides?.footerCta?.primaryCtaHref) ===
        broken.target
    ) {
      matchedKey = "chrome:footerCta";
      matchedSlot = "footer";
      matchedBlockType = "FooterCta";
    }

    if (!matchedKey) continue;

    const id = `seo-link-${sanitizeKeyFragment(matchedKey)}-${matchedSlot}-${shortHash([
      matchedKey,
      matchedSlot,
      broken.target,
    ])}`;
    if (emittedIds.has(id)) continue;
    emittedIds.add(id);

    proposals.push({
      id,
      kind: "internal_link",
      status: "pending",
      severity: "blocker",
      layer: "gatekeeper-indexing",
      title: clampText(`修复失效站内链接：${broken.target} → ${suggestedHref}`, 240),
      description: clampText(
        `巡检发现页面 ${broken.source} 中的 ${matchedBlockType}（${matchedKey}）按钮指向不存在路由 ${broken.target}，应用后将通过 blockOverrides 精准替换为有效站内路由 ${suggestedHref}。`,
        800
      ),
      expected_impact: "消除 404 站内断链，保障爬虫抓取深度与买家询盘跳转闭环",
      target_label: clampText(`${matchedBlockType} · ${matchedKey}`, 200),
      target_route: broken.source,
      before_preview: clampText(`失效目标链接：${broken.target}（HTTP 404）`, 600),
      after_preview: clampText(`有效站内链接：${suggestedHref}`, 600),
      auto_applicable: true,
      payload: {
        kind: "internal_link",
        canonical_key: matchedKey,
        cta_slot: matchedSlot,
        current_href: clampText(broken.target, 240),
        suggested_href: suggestedHref,
      },
      created_at: nowIso,
    });
  }

  return proposals;
}

/** 合成第 4 类（article_topic）内容增长建议：支持一键跳转至文章工作室自主生成并排版发布。 */
function synthesizeArticleTopicProposals(
  dossier: EnterpriseDossier,
  audit: SeoGeoAuditReport,
  articles: SiteArticle[],
  nowIso: string
): SeoFixProposalItem[] {
  const proposals: SeoFixProposalItem[] = [];
  const publishedArticles = articles.filter((a) => a.status === "published");
  const needArticles = publishedArticles.length === 0;
  const needGeoBoost =
    audit.scores.snippabilityParsing < 90 || audit.scores.eeatGeoEvidence < 90;

  if (!needArticles && !needGeoBoost) return proposals;

  const industry = detectDossierIndustry(dossier);
  const defLocale = dossier.defaultLocale;
  const isZh = defLocale === "zh" || defLocale.startsWith("zh-");
  const brand = pickLocaleText(
    dossier.brandName,
    defLocale,
    defLocale,
    dossier.legalName
  );
  const primaryCategory = dossier.categories[0];
  const catLabel = primaryCategory
    ? pickLocaleText(primaryCategory.names, defLocale, defLocale, primaryCategory.slug)
    : brand;
  const topProducts = dossier.products.slice(0, 3);
  const topSlugs = topProducts.map((p) => p.slug);
  const existingTitles = new Set(
    articles.flatMap((a) => Object.values(a.title).map((t) => normalizeFaqText(t)))
  );

  if (needArticles) {
    const layout: ArticleLayout =
      dossier.products.length >= 2 ? "comparison-brief" : "editorial-guide";
    const topic = isZh
      ? `${catLabel}采购与工程选型指南：核心参数对照与验收要点`
      : `${catLabel} Buyer & Engineering Selection Guide: Verified Specs & Comparison`;
    if (!existingTitles.has(normalizeFaqText(topic))) {
      const targetKeyword = isZh
        ? `${catLabel} 选型指南`
        : `${catLabel} selection guide`;
      const angle = isZh
        ? `结合 ${brand} 的 ${topProducts.length} 款核验型号参数表，对比关键规格、适用工况与认证交付标准，直接解答 B2B 采购前期选型疑虑。`
        : `Compare ${topProducts.length} verified ${brand} configurations using traceable datasheet parameters, target applications, and compliance standards.`;

      proposals.push({
        id: `seo-article-guide-${sanitizeKeyFragment(primaryCategory?.slug ?? industry)}`,
        kind: "article_topic",
        status: "pending",
        severity: "opportunity",
        layer: "eeat-geo-evidence",
        title: clampText(`补齐独立站首篇 GEO 选型洞察文章：${topic}`, 240),
        description: clampText(
          "当前站点尚未发布任何独立文章，缺少长尾搜索着陆页与 Article 结构化数据。一键转交文章工作室即可基于核验档案自动成稿与多语排版。",
          800
        ),
        expected_impact: "激活 /articles 内容中心与 Article + FAQPage JSON-LD，拓展长尾词与 AI 答案引用入口",
        target_label: "自主文章工作室 · 首篇选型指南",
        target_route: `/${defLocale}/articles`,
        before_preview: "已发布文章：0 篇（导航与 Sitemap 尚未激活内容洞察频道）",
        after_preview: clampText(
          `推荐选题：${topic}\n推荐版式：${layout} · 关联产品：${topSlugs.join(", ") || "全系"}`,
          600
        ),
        auto_applicable: false,
        payload: {
          kind: "article_topic",
          topic: clampText(topic, 240),
          angle: clampText(angle, 400),
          target_keyword: clampText(targetKeyword, 160),
          recommended_layout: layout,
          category: "Buying Guide",
          related_product_slugs: topSlugs,
          origin_ref: "seo-gap:no-published-articles",
        },
        created_at: nowIso,
      });
    }
  }

  if (needGeoBoost && topProducts.length > 0) {
    const spotlight = topProducts[0];
    const prodName = pickLocaleText(
      spotlight.names,
      defLocale,
      defLocale,
      spotlight.slug
    );
    const hasCases = (dossier.caseStudies?.length ?? 0) > 0;
    const layout: ArticleLayout = hasCases ? "case-deep-dive" : "product-spotlight";
    const topic = isZh
      ? `${prodName} 深度技术解析：核验规格、工况应用与质检体系`
      : `${prodName} Technical Deep-Dive: Verified Specifications & Quality Standards`;
    if (!existingTitles.has(normalizeFaqText(topic))) {
      const targetKeyword = isZh
        ? `${prodName} 技术参数`
        : `${prodName} technical specifications`;
      const angle = isZh
        ? `围绕 ${prodName}（${spotlight.sku || spotlight.slug}）的核验规格与工厂质量体系展开深度解析，弥补当前可提取结构（${audit.scores.snippabilityParsing} 分）与事实证据（${audit.scores.eeatGeoEvidence} 分）短板。`
        : `Detail verified technical parameters and manufacturing QA for ${prodName} (${spotlight.sku || spotlight.slug}) to strengthen snippability (${audit.scores.snippabilityParsing}) and E-E-A-T evidence (${audit.scores.eeatGeoEvidence}).`;

      proposals.push({
        id: `seo-article-geo-${sanitizeKeyFragment(spotlight.slug)}`,
        kind: "article_topic",
        status: "pending",
        severity: "opportunity",
        layer: "snippability-parsing",
        title: clampText(`发布深度技术解析文章以提升 GEO 权威度：${prodName}`, 240),
        description: clampText(
          `当前站点可提取结构得分 ${audit.scores.snippabilityParsing}、事实证据得分 ${audit.scores.eeatGeoEvidence}（低于 90 分目标），建议通过深度规格解析文章补充对比表格与核验 FAQ。`,
          800
        ),
        expected_impact: "增加高密度结构化参数对比表与行业实体语义关联，提升 AI 引擎引用概率",
        target_label: clampText(`文章工作室 · ${prodName}`, 200),
        target_route: `/${defLocale}/articles`,
        before_preview: `当前可提取结构 ${audit.scores.snippabilityParsing} 分 / 事实证据 ${audit.scores.eeatGeoEvidence} 分`,
        after_preview: clampText(
          `推荐选题：${topic}\n推荐版式：${layout}`,
          600
        ),
        auto_applicable: false,
        payload: {
          kind: "article_topic",
          topic: clampText(topic, 240),
          angle: clampText(angle, 400),
          target_keyword: clampText(targetKeyword, 160),
          recommended_layout: layout,
          category: "Technical Guide",
          related_product_slugs: [spotlight.slug],
          origin_ref: "seo-gap:geo-score-below-90",
        },
        created_at: nowIso,
      });
    }
  }

  return proposals;
}

/** 校验单语种图片替代文本是否缺失或仅为文件名占位。 */
function isWeakAltText(alt: string | undefined): boolean {
  const trimmed = alt?.trim() ?? "";
  if (!trimmed || trimmed.length < 4) return true;
  return /\.(?:png|jpe?g|webp|gif|svg)$/i.test(trimmed);
}

/** 为指定媒体构建符合多语种 SEO 规范的替代文本建议。 */
function buildSuggestedMediaAlt(
  dossier: EnterpriseDossier,
  owner: "hero" | "factory" | "product",
  product?: ProductEntity
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const lang of dossier.locales) {
    const brand = pickLocaleText(
      dossier.brandName,
      lang,
      dossier.defaultLocale,
      dossier.legalName
    );
    const isZh = lang === "zh" || lang.startsWith("zh-");
    const isVi = lang === "vi" || lang.startsWith("vi-");

    if (owner === "product" && product) {
      const prodName = pickLocaleText(
        product.names,
        lang,
        dossier.defaultLocale,
        product.slug
      );
      const skuPart = product.sku ? ` (${product.sku})` : "";
      result[lang] = clampText(
        isZh
          ? `${brand} ${prodName}${skuPart} 工业实拍图`
          : isVi
            ? `Hình ảnh thực tế ${prodName}${skuPart} của ${brand}`
            : `${brand} ${prodName}${skuPart} industrial product view`,
        200
      );
    } else if (owner === "factory") {
      result[lang] = clampText(
        isZh
          ? `${brand} 制造产线与质检车间实景`
          : isVi
            ? `Cơ sở sản xuất và kiểm định chất lượng ${brand}`
            : `${brand} manufacturing workshop and quality inspection facility`,
        200
      );
    } else {
      result[lang] = clampText(
        isZh
          ? `${brand} 核心工程设备与制造能力展示`
          : isVi
            ? `Năng lực sản xuất và thiết bị chủ lực của ${brand}`
            : `${brand} core engineering equipment and manufacturing showcase`,
        200
      );
    }
  }
  return result;
}

/** 合成第 5 类（media_alt_hint）图片素材与 Alt 补齐建议：精准定位缺失实拍图的产品 SKU 或缺少多语 Alt 的素材。 */
function synthesizeMediaAltHintProposals(
  dossier: EnterpriseDossier,
  audit: SeoGeoAuditReport,
  nowIso: string
): SeoFixProposalItem[] {
  const proposals: SeoFixProposalItem[] = [];
  const emittedIds = new Set<string>();
  const defLocale = dossier.defaultLocale;

  const pushHint = (item: SeoFixProposalItem) => {
    if (proposals.length >= MAX_MEDIA_HINT_PROPOSALS) return;
    if (emittedIds.has(item.id)) return;
    emittedIds.add(item.id);
    proposals.push(item);
  };

  // 5a. 缺失产品实拍图的产品条目
  for (const product of dossier.products) {
    if (proposals.length >= MAX_MEDIA_HINT_PROPOSALS) break;
    const hasRealMedia = product.mediaAssets.some((asset) => {
      const p = asset.path?.trim() ?? "";
      return /^\/media\/[A-Za-z0-9._-]+\.(?:jpe?g|png|webp)$/i.test(p) || /^https?:\/\//i.test(p);
    });
    const prodLabel = pickLocaleText(product.names, defLocale, defLocale, product.slug);
    const route = `/${defLocale}/products/${product.slug}`;

    if (!hasRealMedia) {
      const assetMarker = `missing-media:${product.sku || product.slug}`;
      const suggestedAlt = buildSuggestedMediaAlt(dossier, "product", product);
      pushHint({
        id: `seo-media-missing-${sanitizeKeyFragment(product.slug)}`,
        kind: "media_alt_hint",
        status: "pending",
        severity: "warning",
        layer: "cwv-performance",
        title: clampText(
          `产品「${prodLabel}」${product.sku ? `（SKU: ${product.sku}）` : ""}缺少核验实拍主图`,
          240
        ),
        description: clampText(
          `该产品详情页当前未绑定已核验实拍图片，影响首屏视觉信任度与图片搜索索引。请前往「企业画像 / 补充事实」上传实拍图并标注原件出处。`,
          800
        ),
        expected_impact: "补齐产品主图与多语 Alt，提升详情页图文完整度与买家询盘转化率",
        target_label: clampText(
          product.sku ? `${prodLabel} (${product.sku})` : prodLabel,
          200
        ),
        target_route: route,
        before_preview: `产品 ${product.sku || product.slug} 当前实拍图数量：0 张`,
        after_preview: clampText(
          `建议补充实拍主图并设置 Alt：${suggestedAlt[defLocale] ?? ""}`,
          600
        ),
        auto_applicable: false,
        payload: {
          kind: "media_alt_hint",
          asset_path: clampText(assetMarker, 240),
          media_owner: "product",
          product_slug: product.slug,
          suggested_alt: suggestedAlt,
        },
        created_at: nowIso,
      });
      continue;
    }

    // 5b. 已有产品图片但缺少部分语种 Alt 或 Alt 仅为文件名
    for (const asset of product.mediaAssets) {
      const missingLocales = dossier.locales.filter((lang) =>
        isWeakAltText(asset.alt?.[lang])
      );
      if (missingLocales.length === 0) continue;
      const suggestedAlt = buildSuggestedMediaAlt(dossier, "product", product);
      const currentAlt = filterToSiteLocales(asset.alt, dossier.locales, 200);
      pushHint({
        id: `seo-media-alt-product-${sanitizeKeyFragment(product.slug)}-${shortHash([
          asset.path,
        ])}`,
        kind: "media_alt_hint",
        status: "pending",
        severity: "warning",
        layer: "cwv-performance",
        title: clampText(
          `补全产品「${prodLabel}」图片的多语种 Alt 文本（缺 ${missingLocales.join("/")}）`,
          240
        ),
        description: clampText(
          `素材 ${asset.path} 在 ${missingLocales.join("、")} 语种下缺少有效替代文本，建议在企业画像或设计台中按规范补齐。`,
          800
        ),
        expected_impact: "改善无障碍可读性与图片搜索引擎关键词匹配度",
        target_label: clampText(
          product.sku ? `${prodLabel} (${product.sku})` : prodLabel,
          200
        ),
        target_route: route,
        before_preview: clampText(
          currentAlt[defLocale] || `素材 ${asset.path} 缺少有效 Alt`,
          600
        ),
        after_preview: clampText(suggestedAlt[defLocale] ?? "", 600),
        auto_applicable: false,
        payload: {
          kind: "media_alt_hint",
          asset_path: clampText(asset.path, 240),
          media_owner: "product",
          product_slug: product.slug,
          ...(Object.keys(currentAlt).length > 0 ? { current_alt: currentAlt } : {}),
          suggested_alt: suggestedAlt,
        },
        created_at: nowIso,
      });
      break;
    }
  }

  // 5c. 检查首屏主图与工厂实景图的多语 Alt 完整性
  if (dossier.heroMedia && proposals.length < MAX_MEDIA_HINT_PROPOSALS) {
    const missing = dossier.locales.filter((lang) =>
      isWeakAltText(dossier.heroMedia?.alt?.[lang])
    );
    if (missing.length > 0) {
      const suggestedAlt = buildSuggestedMediaAlt(dossier, "hero");
      const currentAlt = filterToSiteLocales(
        dossier.heroMedia.alt,
        dossier.locales,
        200
      );
      pushHint({
        id: `seo-media-alt-hero-${shortHash([dossier.heroMedia.path])}`,
        kind: "media_alt_hint",
        status: "pending",
        severity: "warning",
        layer: "cwv-performance",
        title: clampText(`补全首页主图多语 Alt 文本（缺 ${missing.join("/")}）`, 240),
        description: clampText(
          `首页主图 ${dossier.heroMedia.path} 缺少 ${missing.join("、")} 语种的有效替代文本，请在设计台或企业画像核对补齐。`,
          800
        ),
        expected_impact: "提升首页 LCP 主图语义可读性与品牌图搜相关性",
        target_label: `首页主图 · ${dossier.heroMedia.path}`,
        target_route: `/${defLocale}`,
        before_preview: clampText(
          currentAlt[defLocale] || `主图 ${dossier.heroMedia.path} 缺少有效 Alt`,
          600
        ),
        after_preview: clampText(suggestedAlt[defLocale] ?? "", 600),
        auto_applicable: false,
        payload: {
          kind: "media_alt_hint",
          asset_path: clampText(dossier.heroMedia.path, 240),
          media_owner: "hero",
          ...(Object.keys(currentAlt).length > 0 ? { current_alt: currentAlt } : {}),
          suggested_alt: suggestedAlt,
        },
        created_at: nowIso,
      });
    }
  }

  for (const factoryAsset of dossier.factoryMedia ?? []) {
    if (proposals.length >= MAX_MEDIA_HINT_PROPOSALS) break;
    const missing = dossier.locales.filter((lang) =>
      isWeakAltText(factoryAsset.alt?.[lang])
    );
    if (missing.length === 0) continue;
    const suggestedAlt = buildSuggestedMediaAlt(dossier, "factory");
    const currentAlt = filterToSiteLocales(
      factoryAsset.alt,
      dossier.locales,
      200
    );
    pushHint({
      id: `seo-media-alt-factory-${shortHash([factoryAsset.path])}`,
      kind: "media_alt_hint",
      status: "pending",
      severity: "opportunity",
      layer: "cwv-performance",
      title: clampText(`补全工厂实景图多语 Alt（缺 ${missing.join("/")}）`, 240),
      description: clampText(
        `工厂实景图 ${factoryAsset.path} 在 ${missing.join("、")} 语种下缺少有效替代文本。`,
        800
      ),
      expected_impact: "增强工厂资质实景区的可访问性与视觉证据信号",
      target_label: `工厂实景 · ${factoryAsset.path}`,
      target_route: `/${defLocale}/about`,
      before_preview: clampText(
        currentAlt[defLocale] || `工厂图 ${factoryAsset.path} 缺少有效 Alt`,
        600
      ),
      after_preview: clampText(suggestedAlt[defLocale] ?? "", 600),
      auto_applicable: false,
      payload: {
        kind: "media_alt_hint",
        asset_path: clampText(factoryAsset.path, 240),
        media_owner: "factory",
        ...(Object.keys(currentAlt).length > 0 ? { current_alt: currentAlt } : {}),
        suggested_alt: suggestedAlt,
      },
      created_at: nowIso,
    });
  }

  // 5d. 若审计直接报告 IMAGES_MISSING_ALT 且上述未覆盖，补发页面级图片 Alt 定位建议
  const altFindings = [
    ...audit.confirmedBlockers,
    ...audit.recommendations,
  ].filter((f) => f.id === "IMAGES_MISSING_ALT");
  for (const finding of altFindings) {
    if (proposals.length >= MAX_MEDIA_HINT_PROPOSALS) break;
    const suggestedAlt = buildSuggestedMediaAlt(dossier, "hero");
    const assetHint = clampText(finding.evidence || finding.urlOrFile, 240);
    pushHint({
      id: `seo-media-alt-audit-${shortHash([finding.urlOrFile, assetHint])}`,
      kind: "media_alt_hint",
      status: "pending",
      severity: "warning",
      layer: "cwv-performance",
      title: clampText(`页面 ${finding.urlOrFile} 检测到图片缺少 alt 属性`, 240),
      description: clampText(
        `审计证据：${finding.evidence || "存在缺失 alt 的 <img> 元素"}。请前往设计台或企业画像补全图片多语替代文本。`,
        800
      ),
      expected_impact: "消除 IMAGES_MISSING_ALT 告警，完善无障碍与图片索引规范",
      target_label: clampText(finding.urlOrFile, 200),
      target_route: finding.urlOrFile.startsWith("/") ? finding.urlOrFile : `/${defLocale}`,
      before_preview: clampText(assetHint, 600),
      after_preview: clampText(suggestedAlt[defLocale] ?? "", 600),
      auto_applicable: false,
      payload: {
        kind: "media_alt_hint",
        asset_path: assetHint,
        media_owner: "hero",
        suggested_alt: suggestedAlt,
      },
      created_at: nowIso,
    });
  }

  return proposals;
}

/** 合并并按状态、严重度与可执行性排序修复建议，严格保留已应用与已忽略记录。 */
function mergeSeoFixProposals(
  existing: ReadonlyArray<SeoFixProposalItem>,
  fresh: ReadonlyArray<SeoFixProposalItem>
): SeoFixProposalItem[] {
  const preserved = existing.filter(
    (item) => item.status === "applied" || item.status === "dismissed"
  );
  const preservedIds = new Set(preserved.map((item) => item.id));
  const freshUnique: SeoFixProposalItem[] = [];
  const seen = new Set<string>(preservedIds);

  for (const candidate of fresh) {
    if (seen.has(candidate.id)) continue;
    seen.add(candidate.id);
    freshUnique.push(candidate);
  }

  return [...freshUnique, ...preserved].sort((a, b) => {
    const statusDiff = STATUS_RANK[a.status] - STATUS_RANK[b.status];
    if (statusDiff !== 0) return statusDiff;
    const sevDiff = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
    if (sevDiff !== 0) return sevDiff;
    if (a.auto_applicable !== b.auto_applicable) {
      return a.auto_applicable ? -1 : 1;
    }
    return a.id.localeCompare(b.id);
  });
}

/** 运行确定性 5 类 SEO/GEO 修复建议合成（零外部网络依赖、无磁盘副作用）。 */
function synthesizeDeterministicProposals(params: {
  root: string;
  slug: string;
  site: CompiledTenantSite;
  dossier: EnterpriseDossier;
  audit: SeoGeoAuditReport;
  articles: SiteArticle[];
  snapshot?: WorkspaceSnapshot | null;
  nowIso?: string;
}): SeoFixProposalItem[] {
  const { root, slug, site, dossier, audit, articles, snapshot } = params;
  const nowIso = params.nowIso ?? new Date().toISOString();

  const rawProposals: SeoFixProposalItem[] = [
    ...synthesizeInternalLinkProposals(site, dossier, nowIso),
    ...synthesizeMetaAndCopyProposals(site, dossier, audit, nowIso),
    ...synthesizeFaqCoverageProposals(root, slug, dossier, audit, nowIso),
    ...synthesizeArticleTopicProposals(dossier, audit, articles, nowIso),
    ...synthesizeMediaAltHintProposals(dossier, audit, nowIso),
  ];

  // 若工作区快照提示存在待补产品媒体或链接风险，附加可复核上下文说明
  if (snapshot) {
    const catalogCheck = snapshot.checks.find((c) => c.id === "build.catalog");
    if (catalogCheck && catalogCheck.status !== "ok") {
      for (const item of rawProposals) {
        if (
          item.kind === "media_alt_hint" &&
          !item.description.includes(catalogCheck.evidence)
        ) {
          item.description = clampText(
            `${item.description}（工作区核验：${catalogCheck.evidence}）`,
            800
          );
        }
      }
    }
  }

  return rawProposals.filter(
    (item) => SeoFixProposalItemSchema.safeParse(item).success
  );
}

export interface GenerateSeoFixProposalsKernelOptions {
  polish?: boolean;
  beforeModelCall?: () => Promise<void> | void;
}

export interface GenerateSeoFixProposalsKernelResult {
  slug: string;
  audit: SeoGeoAuditReport;
  proposals: SeoFixProposalItem[];
  last_generated_at: string;
  model_called: boolean;
  model_error?: string;
}

/** 可选调用已配置的 AI Agent 润色 meta_and_copy 修复建议文案；离线或失败时静默回退确定性结果并返回模型调用状态。 */
async function tryAiPolishCopyProposals(
  dossier: EnterpriseDossier,
  proposals: SeoFixProposalItem[],
  beforeModelCall?: () => Promise<void> | void
): Promise<{
  proposals: SeoFixProposalItem[];
  modelCalled: boolean;
  modelError?: string;
}> {
  if (!getAgentStatus().configured) {
    return { proposals, modelCalled: false };
  }
  const copyTargets = proposals.filter((p) => p.payload.kind === "meta_and_copy");
  if (copyTargets.length === 0) {
    return { proposals, modelCalled: false };
  }

  if (beforeModelCall) {
    try {
      await beforeModelCall();
    } catch (error) {
      return {
        proposals,
        modelCalled: false,
        modelError: error instanceof Error ? error.message : String(error),
      };
    }
  }

  const factBrief = {
    brandName: dossier.brandName,
    legalName: dossier.legalName,
    locales: dossier.locales,
    certifications: dossier.trustSignals.certifications,
    categories: dossier.categories.slice(0, 6).map((c) => c.names),
    productsCount: dossier.products.length,
    targets: copyTargets.map((item) => ({
      id: item.id,
      headline:
        item.payload.kind === "meta_and_copy" ? item.payload.headline : undefined,
      subheadline:
        item.payload.kind === "meta_and_copy" ? item.payload.subheadline : undefined,
    })),
  };

  const prompt = [
    "You are a factual B2B industrial technical editor.",
    "Polish the provided multi-locale headline/subheadline items so they are concise, concrete, and free of any promotional fluff or fabricated numbers.",
    "STRICT RULES:",
    `- Output ONLY locales in ${JSON.stringify(dossier.locales)}.`,
    "- Do NOT invent certifications, years, percentages, or superlatives (no 'world-class', 'leading', 'revolutionary', '顶尖', '领先', etc.).",
    "- Return JSON matching the schema with an 'items' array containing each target 'id'.",
    "",
    JSON.stringify(factBrief),
  ].join("\n");

  try {
    const res = await runAgentTask(
      prompt,
      AbortSignal.timeout(15_000),
      AI_COPY_POLISH_JSON_SCHEMA
    );
    const parsed = AiCopyPolishOutputSchema.safeParse(JSON.parse(res.text));
    if (!parsed.success) {
      return {
        proposals,
        modelCalled: true,
        modelError: "AI 文案润色返回结构未通过校验，已回退确定性结果",
      };
    }

    const polishedById = new Map(parsed.data.items.map((item) => [item.id, item]));
    const updatedProposals = proposals.map((proposal) => {
      if (proposal.payload.kind !== "meta_and_copy") return proposal;
      const polished = polishedById.get(proposal.id);
      if (!polished) return proposal;

      const nextPayload = { ...proposal.payload };
      let updated = false;

      if (polished.headline && proposal.payload.headline) {
        const cleanH = filterToSiteLocales(polished.headline, dossier.locales, 260);
        const allSafe =
          Object.keys(cleanH).length > 0 &&
          Object.values(cleanH).every((v) => findAiFluffMatches(v).length === 0);
        if (allSafe) {
          nextPayload.headline = { ...proposal.payload.headline, ...cleanH };
          updated = true;
        }
      }

      if (polished.subheadline && proposal.payload.subheadline) {
        const cleanS = filterToSiteLocales(polished.subheadline, dossier.locales, 260);
        const allSafe =
          Object.keys(cleanS).length > 0 &&
          Object.values(cleanS).every((v) => findAiFluffMatches(v).length === 0);
        if (allSafe) {
          nextPayload.subheadline = { ...proposal.payload.subheadline, ...cleanS };
          updated = true;
        }
      }

      if (!updated) return proposal;
      const defLang = dossier.defaultLocale;
      const nextPreview =
        nextPayload.subheadline?.[defLang] ??
        nextPayload.headline?.[defLang] ??
        proposal.after_preview;

      return {
        ...proposal,
        ...(nextPreview ? { after_preview: clampText(nextPreview, 600) } : {}),
        payload: nextPayload,
      };
    });
    return { proposals: updatedProposals, modelCalled: true };
  } catch (error) {
    return {
      proposals,
      modelCalled: true,
      modelError: error instanceof Error ? error.message : String(error),
    };
  }
}

/** 根据审计报告与当前建议列表组装工作台响应载荷。 */
function buildSeoFixWorkspaceResponse(params: {
  slug: string;
  audit: SeoGeoAuditReport;
  proposals: SeoFixProposalItem[];
  lastGeneratedAt?: string;
  session: SessionProfile;
}): SeoFixWorkspaceResponse {
  const { slug, audit, proposals, lastGeneratedAt, session } = params;
  const warningsCount = audit.recommendations.filter(
    (item) => item.severity === "warning"
  ).length;

  return {
    site_slug: slug,
    overall_score: audit.overallScore,
    layer_scores: { ...audit.scores },
    blockers_count: audit.confirmedBlockers.length,
    warnings_count: warningsCount,
    proposals,
    ...(lastGeneratedAt ? { last_generated_at: lastGeneratedAt } : {}),
    can_manage: session.role === "admin",
  };
}

/** 读取站点 SEO/GEO 自主修复工作台（只读无副作用；首次打开自动合成确定性可执行建议）。 */
export async function readSeoFixWorkspace(
  slug: string,
  session: SessionProfile
): Promise<SeoFixWorkspaceResponse> {
  assertSiteSlug(slug);
  const root = resolveWorkspaceRoot();
  const dossier = loadDossier(root, slug);
  const articles = readWorkspaceArticles(root, slug);
  const site = await loadActiveSiteForSeo(root, slug, dossier, articles);
  const audit = new SeoGeoAuditor().auditCompiledSite(site);
  const stored = readStoredSeoFixState(root, slug);

  const proposals = stored.exists
    ? stored.proposals
    : mergeSeoFixProposals(
        [],
        synthesizeDeterministicProposals({
          root,
          slug,
          site,
          dossier,
          audit,
          articles,
        })
      );

  return buildSeoFixWorkspaceResponse({
    slug,
    audit,
    proposals,
    lastGeneratedAt: stored.last_generated_at,
    session,
  });
}

/** 轻量级计算指定站点当前待自动修复的 SEO/GEO 建议数量，供站点列表与管理总览聚合展示。 */
export function countSiteSeoFixableProposals(
  slug: string,
  context: {
    root?: string;
    site: CompiledTenantSite;
    dossier: EnterpriseDossier;
    audit: SeoGeoAuditReport;
    articles: SiteArticle[];
  }
): number {
  try {
    const root = context.root ?? resolveWorkspaceRoot();
    const stored = readStoredSeoFixState(root, slug);
    if (stored.exists) {
      return stored.proposals.filter(
        (p) => p.status === "pending" && p.auto_applicable
      ).length;
    }
    const synthesized = synthesizeDeterministicProposals({
      root,
      slug,
      site: context.site,
      dossier: context.dossier,
      audit: context.audit,
      articles: context.articles,
    });
    return synthesized.filter((p) => p.status === "pending" && p.auto_applicable)
      .length;
  } catch {
    return 0;
  }
}

/** 无会话依赖的 SEO/GEO 修复建议生成内核：持站内优化锁执行确定性合成、可选 AI 文案润色与历史状态合并落盘。 */
export async function generateSeoFixProposalsKernel(
  slug: string,
  actor: string,
  options?: GenerateSeoFixProposalsKernelOptions
): Promise<GenerateSeoFixProposalsKernelResult> {
  assertSiteSlug(slug);
  const lockActor = actor.trim() || "system:scheduler";
  const shouldPolish = options?.polish !== false;

  return withSiteJobLock(slug, "optimize", lockActor, async () => {
    const root = resolveWorkspaceRoot();
    const dossier = loadDossier(root, slug);
    const articles = readWorkspaceArticles(root, slug);
    const site = await loadActiveSiteForSeo(root, slug, dossier, articles);
    const audit = new SeoGeoAuditor().auditCompiledSite(site);
    const stored = readStoredSeoFixState(root, slug);

    let snapshot: WorkspaceSnapshot | null = null;
    try {
      const { inspectWorkspace } = await import("./workspace");
      snapshot = await inspectWorkspace(slug);
    } catch {
      snapshot = null;
    }

    const nowIso = new Date().toISOString();
    let fresh = synthesizeDeterministicProposals({
      root,
      slug,
      site,
      dossier,
      audit,
      articles,
      snapshot,
      nowIso,
    });

    let modelCalled = false;
    let modelError: string | undefined;
    if (shouldPolish) {
      const polished = await tryAiPolishCopyProposals(
        dossier,
        fresh,
        options?.beforeModelCall
      );
      fresh = polished.proposals;
      modelCalled = polished.modelCalled;
      modelError = polished.modelError;
    }

    const merged = mergeSeoFixProposals(stored.proposals, fresh);
    writeStoredSeoFixState(root, slug, merged, nowIso);

    return {
      slug,
      audit,
      proposals: merged,
      last_generated_at: nowIso,
      model_called: modelCalled,
      ...(modelError ? { model_error: modelError } : {}),
    };
  });
}

/** 触发全量 SEO/GEO 自主诊断并重新生成修复建议（保留历史已应用与已忽略状态，支持可选 AI 润色）。 */
export async function generateSeoFixProposals(
  slug: string,
  session: SessionProfile
): Promise<SeoFixWorkspaceResponse> {
  const generated = await generateSeoFixProposalsKernel(
    slug,
    session.username,
    { polish: true }
  );
  return buildSeoFixWorkspaceResponse({
    slug: generated.slug,
    audit: generated.audit,
    proposals: generated.proposals,
    lastGeneratedAt: generated.last_generated_at,
    session,
  });
}

/** 合并两份 BlockContentOverride，新补丁字段覆盖旧字段并保留未触及字段。 */
function mergeSingleBlockOverride(
  existing: BlockContentOverride | undefined,
  patch: Partial<BlockContentOverride>
): BlockContentOverride {
  const mergeLocalized = (
    base: LocalizedDisplayCopy | undefined,
    top: LocalizedDisplayCopy | undefined
  ): LocalizedDisplayCopy | undefined => {
    if (!base && !top) return undefined;
    const combined: LocalizedDisplayCopy = { ...(base ?? {}), ...(top ?? {}) };
    return Object.keys(combined).length > 0 ? combined : undefined;
  };

  const eyebrow = mergeLocalized(existing?.eyebrow, patch.eyebrow);
  const badge = mergeLocalized(existing?.badge, patch.badge);
  const headline = mergeLocalized(existing?.headline, patch.headline);
  const subheadline = mergeLocalized(existing?.subheadline, patch.subheadline);
  const primaryCtaLabel = mergeLocalized(
    existing?.primaryCtaLabel,
    patch.primaryCtaLabel
  );
  const secondaryCtaLabel = mergeLocalized(
    existing?.secondaryCtaLabel,
    patch.secondaryCtaLabel
  );

  return BlockContentOverrideSchema.parse({
    ...(existing ?? {}),
    ...patch,
    ...(eyebrow ? { eyebrow } : {}),
    ...(badge ? { badge } : {}),
    ...(headline ? { headline } : {}),
    ...(subheadline ? { subheadline } : {}),
    ...(primaryCtaLabel ? { primaryCtaLabel } : {}),
    ...(secondaryCtaLabel ? { secondaryCtaLabel } : {}),
  });
}

/** 批量应用选中的可执行 SEO/GEO 修复建议，落盘事实/design.json 并热发布线上站点，返回真实分数变化。 */
export async function applySeoFixProposals(
  slug: string,
  session: SessionProfile,
  proposalIds: string[],
  overrides?: Record<string, SeoFixOverride>
): Promise<SeoFixApplyResult> {
  assertSiteSlug(slug);
  const uniqueIds = Array.from(
    new Set(proposalIds.map((id) => id.trim()).filter(Boolean))
  );
  if (uniqueIds.length === 0) {
    throw new AdminHttpError(400, "请至少选择一条待应用的修复建议");
  }

  return withSiteJobLock(slug, "optimize", session.username, async () => {
    const root = resolveWorkspaceRoot();
    const paths = resolveTenantWorkspacePaths(root, slug);
    const auditor = new SeoGeoAuditor();
    const dossier = loadDossier(root, slug);
    const articles = readWorkspaceArticles(root, slug);
    const beforeSite = await loadActiveSiteForSeo(root, slug, dossier, articles);
    const beforeAudit = auditor.auditCompiledSite(beforeSite);
    const beforeScore = beforeAudit.overallScore;
    const beforeLayerScores: Record<string, number> = { ...beforeAudit.scores };
    const validRoutes = new Set(beforeSite.pages.map((p) => p.route));

    const stored = readStoredSeoFixState(root, slug);
    const proposals: SeoFixProposalItem[] = stored.exists
      ? stored.proposals.map((item) => ({ ...item }))
      : mergeSeoFixProposals(
          [],
          synthesizeDeterministicProposals({
            root,
            slug,
            site: beforeSite,
            dossier,
            audit: beforeAudit,
            articles,
          })
        );

    const proposalIndexById = new Map<string, number>();
    proposals.forEach((item, index) => {
      proposalIndexById.set(item.id, index);
    });

    const appliedIds: string[] = [];
    const skippedIds: string[] = [];
    let dossierChanged = false;
    let faqDraftsChanged = false;
    let shouldStripDossierFluff = false;
    let currentBatchChangedBlueprint = false;
    const blockOverridePatches = new Map<string, Partial<BlockContentOverride>>();
    const repairedBrokenLinks: Array<{
      targetKey: string;
      slot: "primary" | "secondary";
      brokenHref: string;
      fixedHref: string;
    }> = [];
    let pendingFooterCtaHref: string | undefined;

    const rawFaqDrafts = readFaqDrafts(root, slug);

    const queueBlockPatch = (
      key: string,
      patch: Partial<BlockContentOverride>
    ) => {
      const prev = blockOverridePatches.get(key);
      blockOverridePatches.set(key, mergeSingleBlockOverride(prev, patch));
    };

    // 重放历史已应用的 SEO 文案与内链修复覆写，确保连续多轮 SEO 修复基于封存候选重编时不会覆盖前序已生效的 SEO 补丁
    for (const prior of proposals) {
      if (prior.status !== "applied") continue;
      if (prior.payload.kind === "meta_and_copy" && prior.payload.canonical_key) {
        const priorEyebrow = filterToSiteLocales(
          prior.payload.eyebrow,
          dossier.locales,
          260
        );
        const priorHeadline = filterToSiteLocales(
          prior.payload.headline,
          dossier.locales,
          260
        );
        const priorSubheadline = filterToSiteLocales(
          prior.payload.subheadline,
          dossier.locales,
          260
        );
        if (
          Object.keys(priorEyebrow).length > 0 ||
          Object.keys(priorHeadline).length > 0 ||
          Object.keys(priorSubheadline).length > 0
        ) {
          queueBlockPatch(prior.payload.canonical_key, {
            ...(Object.keys(priorEyebrow).length > 0
              ? { eyebrow: priorEyebrow }
              : {}),
            ...(Object.keys(priorHeadline).length > 0
              ? { headline: priorHeadline }
              : {}),
            ...(Object.keys(priorSubheadline).length > 0
              ? { subheadline: priorSubheadline }
              : {}),
          });
        }
      } else if (prior.payload.kind === "internal_link") {
        if (
          prior.payload.cta_slot === "footer" ||
          prior.payload.canonical_key === "chrome:footerCta"
        ) {
          pendingFooterCtaHref = prior.payload.suggested_href;
        } else {
          const slot =
            prior.payload.cta_slot === "secondary" ? "secondary" : "primary";
          const priorLabels = filterToSiteLocales(
            prior.payload.suggested_label,
            dossier.locales,
            260
          );
          queueBlockPatch(prior.payload.canonical_key, {
            ...(slot === "secondary"
              ? {
                  secondaryCtaHref: prior.payload.suggested_href,
                  ...(Object.keys(priorLabels).length > 0
                    ? { secondaryCtaLabel: priorLabels }
                    : {}),
                }
              : {
                  primaryCtaHref: prior.payload.suggested_href,
                  ...(Object.keys(priorLabels).length > 0
                    ? { primaryCtaLabel: priorLabels }
                    : {}),
                }),
          });
          if (prior.payload.current_href) {
            repairedBrokenLinks.push({
              targetKey: prior.payload.canonical_key,
              slot,
              brokenHref: prior.payload.current_href,
              fixedHref: prior.payload.suggested_href,
            });
          }
        }
      }
    }

    for (const id of uniqueIds) {
      const idx = proposalIndexById.get(id);
      if (idx === undefined) {
        skippedIds.push(id);
        continue;
      }
      const proposal = proposals[idx];
      if (proposal.status !== "pending" || !proposal.auto_applicable) {
        skippedIds.push(id);
        continue;
      }

      const manual = overrides?.[id];
      const payload = proposal.payload;

      if (payload.kind === "faq_coverage") {
        const product = dossier.products.find(
          (p) => p.slug === payload.product_slug
        );
        if (!product) {
          skippedIds.push(id);
          continue;
        }
        const mergedQuestion = filterToSiteLocales(
          { ...payload.question, ...(manual?.question ?? {}) },
          dossier.locales,
          260
        );
        const mergedAnswer = filterToSiteLocales(
          { ...payload.answer, ...(manual?.answer ?? {}) },
          dossier.locales,
          1200
        );
        const sourceRef = payload.source_ref.trim();
        if (
          !sourceRef ||
          dossier.locales.some(
            (lang) => !mergedQuestion[lang] || !mergedAnswer[lang]
          )
        ) {
          throw new AdminHttpError(
            422,
            `修复建议「${proposal.title}」缺少问答来源或必要的站点语种文案`
          );
        }
        if (
          isDuplicateProductFaq(
            product.faqs,
            mergedQuestion,
            dossier.defaultLocale,
            dossier.locales
          )
        ) {
          skippedIds.push(id);
          continue;
        }

        product.faqs.push({
          question: mergedQuestion,
          answer: mergedAnswer,
          verifiedSource: sourceRef,
        });
        dossierChanged = true;

        // 同步将维护飞轮中匹配的待审 FAQ 草稿标为 approved
        for (let i = 0; i < rawFaqDrafts.length; i += 1) {
          const draft = rawFaqDrafts[i];
          if (
            draft.status !== "draft_pending_review" ||
            draft.productSlug !== product.slug
          ) {
            continue;
          }
          const matchesDraft = dossier.locales.some((lang) => {
            const draftQ = normalizeFaqText(draft.proposedFaq.question[lang]);
            const origQ = normalizeFaqText(payload.question[lang]);
            const finalQ = normalizeFaqText(mergedQuestion[lang]);
            return Boolean(draftQ && (draftQ === origQ || draftQ === finalQ));
          });
          if (matchesDraft) {
            rawFaqDrafts[i] = {
              ...draft,
              status: "approved",
              proposedFaq: { question: mergedQuestion, answer: mergedAnswer },
            };
            faqDraftsChanged = true;
          }
        }

        const defQ = mergedQuestion[dossier.defaultLocale] ?? "";
        const defA = mergedAnswer[dossier.defaultLocale] ?? "";
        proposals[idx] = {
          ...proposal,
          after_preview: clampText(`Q: ${defQ}\nA: ${defA}`, 600),
          payload: {
            ...payload,
            question: mergedQuestion,
            answer: mergedAnswer,
          },
        };
        appliedIds.push(id);
        continue;
      }

      if (payload.kind === "meta_and_copy") {
        const mergedHeadline = filterToSiteLocales(
          { ...(payload.headline ?? {}), ...(manual?.headline ?? {}) },
          dossier.locales,
          260
        );
        const mergedSubheadline = filterToSiteLocales(
          { ...(payload.subheadline ?? {}), ...(manual?.subheadline ?? {}) },
          dossier.locales,
          260
        );
        const mergedEyebrow = filterToSiteLocales(
          payload.eyebrow,
          dossier.locales,
          260
        );

        const hasHeadline = Object.keys(mergedHeadline).length > 0;
        const hasSubheadline = Object.keys(mergedSubheadline).length > 0;
        const hasEyebrow = Object.keys(mergedEyebrow).length > 0;

        if (!hasHeadline && !hasSubheadline && !hasEyebrow) {
          skippedIds.push(id);
          continue;
        }

        if (payload.canonical_key) {
          queueBlockPatch(payload.canonical_key, {
            ...(hasEyebrow ? { eyebrow: mergedEyebrow } : {}),
            ...(hasHeadline ? { headline: mergedHeadline } : {}),
            ...(hasSubheadline ? { subheadline: mergedSubheadline } : {}),
          });
          currentBatchChangedBlueprint = true;
        }

        if (payload.target_scope === "value_proposition") {
          const prevVp = dossier.valueProposition ?? {
            headline: {},
            subheadline: {},
          };
          dossier.valueProposition = {
            headline: hasHeadline
              ? { ...prevVp.headline, ...mergedHeadline }
              : prevVp.headline,
            subheadline: hasSubheadline
              ? { ...prevVp.subheadline, ...mergedSubheadline }
              : prevVp.subheadline,
          };
          dossierChanged = true;
          if (payload.fluff_terms?.length) {
            shouldStripDossierFluff = true;
          }
        } else if (
          payload.fluff_terms?.length &&
          payload.canonical_key?.includes("hero") &&
          dossier.valueProposition
        ) {
          // 若首页 Hero 夸大词源自 valueProposition，一并清理源头字段防止残留
          const vpText = [
            ...Object.values(dossier.valueProposition.headline),
            ...Object.values(dossier.valueProposition.subheadline),
          ].join(" ");
          if (findAiFluffMatches(vpText).length > 0) {
            shouldStripDossierFluff = true;
          }
        }

        const defLang = dossier.defaultLocale;
        const nextPreview =
          mergedSubheadline[defLang] ??
          mergedHeadline[defLang] ??
          proposal.after_preview;
        proposals[idx] = {
          ...proposal,
          ...(nextPreview ? { after_preview: clampText(nextPreview, 600) } : {}),
          payload: {
            ...payload,
            ...(hasHeadline ? { headline: mergedHeadline } : {}),
            ...(hasSubheadline ? { subheadline: mergedSubheadline } : {}),
          },
        };
        appliedIds.push(id);
        continue;
      }

      if (payload.kind === "internal_link") {
        const targetHref = (manual?.ctaHref ?? payload.suggested_href).trim();
        const parsedHref = SafeInternalHrefSchema.safeParse(targetHref);
        if (!parsedHref.success) {
          throw new AdminHttpError(
            400,
            `修复链接「${targetHref}」格式无效，仅允许站内安全相对路径`
          );
        }
        const normalizedTarget = normalizeInternalPath(parsedHref.data);
        if (normalizedTarget && !validRoutes.has(normalizedTarget)) {
          throw new AdminHttpError(
            400,
            `目标站内路径「${normalizedTarget}」当前不存在，请填写站点有效路由`
          );
        }

        if (
          payload.cta_slot === "footer" ||
          payload.canonical_key === "chrome:footerCta"
        ) {
          pendingFooterCtaHref = parsedHref.data;
          currentBatchChangedBlueprint = true;
        } else {
          const slot = payload.cta_slot === "secondary" ? "secondary" : "primary";
          const labelMap = filterToSiteLocales(
            payload.suggested_label,
            dossier.locales,
            260
          );
          const hasLabel = Object.keys(labelMap).length > 0;
          queueBlockPatch(payload.canonical_key, {
            ...(slot === "secondary"
              ? {
                  secondaryCtaHref: parsedHref.data,
                  ...(hasLabel ? { secondaryCtaLabel: labelMap } : {}),
                }
              : {
                  primaryCtaHref: parsedHref.data,
                  ...(hasLabel ? { primaryCtaLabel: labelMap } : {}),
                }),
          });
          currentBatchChangedBlueprint = true;
          if (payload.current_href) {
            repairedBrokenLinks.push({
              targetKey: payload.canonical_key,
              slot,
              brokenHref: payload.current_href,
              fixedHref: parsedHref.data,
            });
          }
        }

        proposals[idx] = {
          ...proposal,
          after_preview: clampText(`有效站内链接：${parsedHref.data}`, 600),
          payload: {
            ...payload,
            suggested_href: parsedHref.data,
          },
        };
        appliedIds.push(id);
        continue;
      }

      skippedIds.push(id);
    }

    if (appliedIds.length === 0) {
      const zeroDeltas: Record<string, number> = {};
      for (const layer of Object.keys(beforeLayerScores)) {
        zeroDeltas[layer] = 0;
      }
      return {
        applied_ids: [],
        skipped_ids: skippedIds,
        before_score: beforeScore,
        after_score: beforeScore,
        layer_deltas: zeroDeltas,
        live_updated: false,
        workspace: buildSeoFixWorkspaceResponse({
          slug,
          audit: beforeAudit,
          proposals,
          lastGeneratedAt: stored.last_generated_at,
          session,
        }),
      };
    }

    if (shouldStripDossierFluff) {
      stripAiFluffFromDossierFields(dossier);
      dossierChanged = true;
    }

    if (dossierChanged) {
      const validatedDossier = EnterpriseDossierSchema.parse(dossier);
      atomicWriteJsonFile(paths.dossierFile, validatedDossier);
    }

    if (faqDraftsChanged) {
      writeFaqDrafts(root, slug, rawFaqDrafts);
    }

    const hasBlueprintChanges =
      blockOverridePatches.size > 0 || pendingFooterCtaHref !== undefined;

    /** 将校验通过的 blockOverrides 与 chromeOverrides 合并到蓝图副本，不修改页面结构层。 */
    const applyBlueprintMutation = (bp: TemplateBlueprint): TemplateBlueprint => {
      const nextBlockOverrides: Record<string, BlockContentOverride> = {
        ...(bp.blockOverrides ?? {}),
      };

      // 先清理旧 canonical/slide 覆写中残留的相同失效链接，避免多语或轮播帧覆盖本次修复
      for (const repair of repairedBrokenLinks) {
        const canonicalOfTarget = deriveCanonicalBlockKey(repair.targetKey);
        for (const existingKey of [canonicalOfTarget, repair.targetKey]) {
          const existingOv = nextBlockOverrides[existingKey];
          if (!existingOv) continue;
          const updatedOv: BlockContentOverride = { ...existingOv };
          if (
            repair.slot === "primary" &&
            normalizeInternalPath(updatedOv.primaryCtaHref) === repair.brokenHref
          ) {
            delete updatedOv.primaryCtaHref;
          }
          if (
            repair.slot === "secondary" &&
            normalizeInternalPath(updatedOv.secondaryCtaHref) === repair.brokenHref
          ) {
            delete updatedOv.secondaryCtaHref;
          }
          if (updatedOv.slides?.length) {
            updatedOv.slides = updatedOv.slides.map((slide) => {
              const slideNext = { ...slide };
              if (
                repair.slot === "primary" &&
                normalizeInternalPath(slideNext.ctaHref) === repair.brokenHref
              ) {
                slideNext.ctaHref = repair.fixedHref;
              }
              if (
                repair.slot === "secondary" &&
                normalizeInternalPath(slideNext.secondaryCtaHref) === repair.brokenHref
              ) {
                slideNext.secondaryCtaHref = repair.fixedHref;
              }
              return slideNext;
            });
          }
          nextBlockOverrides[existingKey] =
            BlockContentOverrideSchema.parse(updatedOv);
        }

        // 若失效链接出现在非 slide-hero 的编译轮播帧中，追加精准单帧覆写确保彻底清除断链
        for (const page of beforeSite.pages) {
          for (const block of flattenCompiledBlocks(page.blocks)) {
            if (block.blockId !== repair.targetKey) continue;
            if (!Array.isArray(block.props.slides)) continue;
            const slidePatches: NonNullable<BlockContentOverride["slides"]> = [];
            for (const rawSlide of block.props.slides) {
              if (!rawSlide || typeof rawSlide !== "object") continue;
              const s = rawSlide as Record<string, unknown>;
              const slideKey =
                typeof s.slideKey === "string"
                  ? s.slideKey
                  : typeof s.id === "string"
                    ? deriveCanonicalSlideKey(s.id, page.locale)
                    : "";
              if (!slideKey) continue;
              if (
                repair.slot === "primary" &&
                normalizeInternalPath(s.ctaHref) === repair.brokenHref
              ) {
                slidePatches.push({ slideKey, ctaHref: repair.fixedHref });
              } else if (
                repair.slot === "secondary" &&
                normalizeInternalPath(s.secondaryCtaHref) === repair.brokenHref
              ) {
                slidePatches.push({ slideKey, secondaryCtaHref: repair.fixedHref });
              }
            }
            if (slidePatches.length > 0) {
              const prevOv = nextBlockOverrides[repair.targetKey];
              const existingSlides = prevOv?.slides ?? [];
              const byKey = new Map(
                existingSlides.map((item) => [item.slideKey, item])
              );
              for (const sp of slidePatches) {
                byKey.set(sp.slideKey, { ...(byKey.get(sp.slideKey) ?? {}), ...sp });
              }
              nextBlockOverrides[repair.targetKey] = mergeSingleBlockOverride(
                prevOv,
                { slides: Array.from(byKey.values()) }
              );
            }
          }
        }
      }

      for (const [key, patch] of blockOverridePatches.entries()) {
        nextBlockOverrides[key] = mergeSingleBlockOverride(
          nextBlockOverrides[key],
          patch
        );
      }

      const nextChromeOverrides =
        pendingFooterCtaHref !== undefined
          ? {
              ...(bp.chromeOverrides ?? {}),
              footerCta: {
                ...(bp.chromeOverrides?.footerCta ?? {}),
                primaryCtaHref: pendingFooterCtaHref,
              },
            }
          : bp.chromeOverrides;

      return {
        ...bp,
        ...(Object.keys(nextBlockOverrides).length > 0
          ? { blockOverrides: nextBlockOverrides }
          : {}),
        ...(nextChromeOverrides ? { chromeOverrides: nextChromeOverrides } : {}),
      };
    };

    const republishResult = await republishLiveContentRelease(root, slug, {
      kind: "seo-fix",
      actor: session.username,
      summary: `SEO/GEO 自动修复：应用 ${appliedIds.length} 项建议`,
      ...(hasBlueprintChanges ? { blueprintMutator: applyBlueprintMutation } : {}),
    });

    // 仅在本次批量应用实际改动区块/页脚覆写时写入 design.json，严禁修改 structure.json
    if (currentBatchChangedBlueprint) {
      const currentWorkspaceBp = readWorkspaceBlueprint(paths);
      if (currentWorkspaceBp) {
        const updatedWorkspaceBp = applyBlueprintMutation(currentWorkspaceBp);
        writeWorkspaceBlueprint(paths, updatedWorkspaceBp, ["design"]);
      }
    }

    const afterAudit = auditor.auditCompiledSite(republishResult.site);
    const afterScore = afterAudit.overallScore;
    const layerDeltas: Record<string, number> = {};
    for (const [layer, afterVal] of Object.entries(afterAudit.scores)) {
      layerDeltas[layer] = afterVal - (beforeLayerScores[layer] ?? 0);
    }

    const appliedAt = new Date().toISOString();
    const appliedSet = new Set(appliedIds);
    const updatedProposals = proposals.map((item) =>
      appliedSet.has(item.id)
        ? { ...item, status: "applied" as const, applied_at: appliedAt }
        : item
    );
    const sortedProposals = mergeSeoFixProposals(
      updatedProposals.filter(
        (p) => p.status === "applied" || p.status === "dismissed"
      ),
      updatedProposals.filter((p) => p.status === "pending")
    );
    const lastGenAt = stored.last_generated_at ?? appliedAt;
    writeStoredSeoFixState(root, slug, sortedProposals, lastGenAt);

    return {
      applied_ids: appliedIds,
      skipped_ids: skippedIds,
      before_score: beforeScore,
      after_score: afterScore,
      layer_deltas: layerDeltas,
      live_updated: republishResult.live_updated,
      ...(republishResult.published_release_id
        ? { published_release_id: republishResult.published_release_id }
        : {}),
      workspace: buildSeoFixWorkspaceResponse({
        slug,
        audit: afterAudit,
        proposals: sortedProposals,
        lastGeneratedAt: lastGenAt,
        session,
      }),
    };
  });
}

/** 批量忽略选中的 SEO/GEO 修复建议并原子持久化，后续重新诊断时不再重复弹出。 */
export async function dismissSeoFixProposals(
  slug: string,
  session: SessionProfile,
  proposalIds: string[]
): Promise<SeoFixWorkspaceResponse> {
  assertSiteSlug(slug);
  const targetSet = new Set(
    proposalIds.map((id) => id.trim()).filter(Boolean)
  );
  if (targetSet.size === 0) {
    throw new AdminHttpError(400, "请至少选择一条待忽略的修复建议");
  }

  return withSiteJobLock(slug, "optimize", session.username, async () => {
    const root = resolveWorkspaceRoot();
    const dossier = loadDossier(root, slug);
    const articles = readWorkspaceArticles(root, slug);
    const site = await loadActiveSiteForSeo(root, slug, dossier, articles);
    const audit = new SeoGeoAuditor().auditCompiledSite(site);
    const stored = readStoredSeoFixState(root, slug);

    const baseProposals = stored.exists
      ? stored.proposals
      : mergeSeoFixProposals(
          [],
          synthesizeDeterministicProposals({
            root,
            slug,
            site,
            dossier,
            audit,
            articles,
          })
        );

    const dismissedAt = new Date().toISOString();
    const updated = baseProposals.map((item) =>
      targetSet.has(item.id) && item.status === "pending"
        ? { ...item, status: "dismissed" as const, dismissed_at: dismissedAt }
        : item
    );
    const sorted = mergeSeoFixProposals(
      updated.filter((p) => p.status === "applied" || p.status === "dismissed"),
      updated.filter((p) => p.status === "pending")
    );
    const lastGenAt = stored.last_generated_at ?? dismissedAt;
    writeStoredSeoFixState(root, slug, sorted, lastGenAt);

    return buildSeoFixWorkspaceResponse({
      slug,
      audit,
      proposals: sorted,
      lastGeneratedAt: lastGenAt,
      session,
    });
  });
}
