import { AsyncLocalStorage } from "node:async_hooks";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, resolve, sep } from "node:path";
import {
  EnterpriseDossierSchema,
  InquiryStatusEnum,
  MaterialsDraftSchema,
  type AdminDashboardSummary,
  type BlueprintClonePreview,
  type CreateSiteFromDossierInput,
  type CreateSiteFromMaterialsInput,
  type DeleteSiteResult,
  type EnterpriseDossier,
  type FaqDraftProposalItem,
  type InquiryCrmCounts,
  type InquiryLineItem,
  type InquiryProductContext,
  type InquiryStatus,
  type InquiryToFaqRequest,
  type InquiryUpdateRequest,
  type MaintenanceAction,
  type MaintenanceBrokenLinkItem,
  type MaintenanceExecutionSummary,
  type MaintenanceHreflangItem,
  type MaintenanceRedirectItem,
  type OperationsWallMetrics,
  type SessionProfile,
  type SiteArticle,
  type SiteInquiryCollection,
  type SiteInquiryItem,
  type SiteProductsPayload,
  type SiteSupplementPayload,
  type TenantSiteItem,
  type WebDesignArchitecture,
  type WorkspaceSyncResult,
} from "@siteforge/contracts";
import { meteredCrawl, type CrawlAccess } from "./metered-crawl";
import { parseSpecTable } from "@siteforge/ingestor/src/spec-table";
import {
  IngestorEngine,
  MaterialsIncompleteError,
  buildDossierFromMaterials,
  buildMaterialsSupplement,
  type MaterialsGap,
} from "@siteforge/ingestor";
import {
  SiteGeneratorEngine,
  inspectCustomizedSiteFiles,
  readWorkspaceArticles,
  resolveTenantWorkspacePaths,
  readWorkspaceBlueprint,
  type TenantWorkspacePaths,
} from "@siteforge/generator";
import { SeoGeoAuditor } from "@siteforge/seo-geo";
import { MaintainerEngine } from "@siteforge/maintainer";
import {
  AdminHttpError,
  removeSiteFromAccountAssignments,
  resolveWorkspaceRoot,
} from "./admin-auth";
import { listAllTenantIds, loadCompiledTenantSite } from "./tenant-store";
import { candidateProvider, forgeCandidate } from "./forge-build";
import { claimMaterialUpload, inspectMaterialUpload, inspectQueuedUpload } from "./material-uploads";
import { archiveMaterialIntakeToWorkspace } from "./material-intake-workspace";
import { enrichDossierWithMaterialMedia } from "./material-media";
import { readStoredSkillQuality } from "./site-designer-skill";
import { writeJson } from "./build-files";
import type { BuildControl } from "./build-journal";
import { republishLiveContentRelease } from "./content-release";
import { deployment, pinLiveVersion } from "./release-store";
import { countSiteSeoFixableProposals } from "./seo-self-optimizer";
import { countPendingOpsProposals } from "./site-self-operate";
import { readLatestSiteBuildRun } from "./build-versions";
import { runSiteBuild } from "./site-build-orchestrator";
import {
  SITE_SLUG_PATTERN,
  assertSiteSlug,
  readSiteJobLock,
  withSiteJobLock,
} from "./site-job-lock";
import { activeBuild } from "./task-store";
import {
  architectWebDesignWithTelemetry,
  selectStructuralCandidate,
} from "./web-designer-agent";

const maintenanceActorStorage = new AsyncLocalStorage<string>();

/** 在异步调用链内传递当前维护操作者账号，保持旧版函数参数签名向后兼容。 */
export function runWithMaintenanceActor<T>(
  actor: string,
  fn: () => Promise<T>
): Promise<T> {
  return maintenanceActorStorage.run(actor, fn);
}

/** 获取当前维护操作者标识（优先显式参数，其次异步上下文，最后回退 system）。 */
function resolveMaintenanceActor(actor?: string): string {
  return actor?.trim() || maintenanceActorStorage.getStore() || "system";
}

interface InquiryCrmEntry {
  status: InquiryStatus;
  notes?: string;
  owner?: string;
  updated_at: string;
  updated_by: string;
  linked_faq_draft_id?: string;
}

type InquiryCrmStateMap = Record<string, InquiryCrmEntry>;

interface StoredFaqProposalRecord {
  productSlug: string;
  status: FaqDraftProposalItem["status"];
  groundedSourceRefs: string[];
  proposedFaq: {
    question: Record<string, string>;
    answer: Record<string, string>;
  };
  source?: FaqDraftProposalItem["source"];
  inquiry_id?: string;
  edited?: boolean;
  rejected_at?: string;
  rejected_reason?: string;
}

/** 读取指定站点工作区 dossier/dossier.json 中的企业单一事实源档案。 */
export function loadTenantDossier(slug: string): EnterpriseDossier {
  const root = resolveWorkspaceRoot();
  const paths = resolveTenantWorkspacePaths(root, slug);
  if (!existsSync(paths.dossierFile)) {
    throw new AdminHttpError(404, `站点 "${slug}" 的企业事实档案不存在`);
  }
  return EnterpriseDossierSchema.parse(
    JSON.parse(readFileSync(paths.dossierFile, "utf-8"))
  );
}

/** 安全读取非空修剪字符串字段。 */
function readTrimmedString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

/** 解析单条询盘记录中的多型号 BOM 询价篮明细数组。 */
function parseInquiryLineItems(raw: unknown): InquiryLineItem[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const items: InquiryLineItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const obj = entry as Record<string, unknown>;
    const productName =
      readTrimmedString(obj.productName) || readTrimmedString(obj.product_name);
    if (!productName) continue;
    const slug = readTrimmedString(obj.slug);
    const sku = readTrimmedString(obj.sku);
    const quantity =
      typeof obj.quantity === "number" && Number.isFinite(obj.quantity)
        ? String(obj.quantity)
        : readTrimmedString(obj.quantity);
    const specifications = readTrimmedString(obj.specifications);
    const sourcePage =
      readTrimmedString(obj.sourcePage) || readTrimmedString(obj.source_page);
    items.push({
      product_name: productName,
      ...(slug ? { slug } : {}),
      ...(sku ? { sku } : {}),
      ...(quantity ? { quantity } : {}),
      ...(specifications ? { specifications } : {}),
      ...(sourcePage ? { source_page: sourcePage } : {}),
    });
  }
  return items.length > 0 ? items : undefined;
}

/** 为无显式 ID 的历史询盘行计算确定性去重标识。 */
function buildLegacyInquiryId(slug: string, obj: Record<string, unknown>): string {
  const digestHex = createHash("sha256")
    .update(
      JSON.stringify([
        slug,
        obj.receivedAt ?? "",
        obj.email ?? "",
        obj.fullName ?? "",
        obj.phone ?? "",
        obj.requirements ?? "",
        obj.productName ?? "",
        obj.sku ?? "",
        obj.specifications ?? "",
        obj.sourcePage ?? "",
        obj.requestType ?? "",
        obj.quantity ?? "",
        obj.lineItems ?? null,
      ])
    )
    .digest("hex")
    .slice(0, 16);
  return `${slug}-inq-${digestHex}`;
}

/** 获取指定站点的询盘 CRM 侧栏状态文件路径。 */
function inquiryCrmStatePath(slug: string): string {
  const paths = resolveTenantWorkspacePaths(resolveWorkspaceRoot(), slug);
  return join(paths.inquiriesDir, "crm-state.json");
}

/** 安全读取站点询盘 CRM 跟进状态映射，文件缺失或损坏时平稳降级为空对象。 */
function readInquiryCrmState(slug: string): InquiryCrmStateMap {
  const file = inquiryCrmStatePath(slug);
  if (!existsSync(file)) return {};
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf-8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const result: InquiryCrmStateMap = {};
    for (const [id, rawEntry] of Object.entries(
      parsed as Record<string, unknown>
    )) {
      if (!rawEntry || typeof rawEntry !== "object" || Array.isArray(rawEntry)) {
        continue;
      }
      const entry = rawEntry as Record<string, unknown>;
      const parsedStatus = InquiryStatusEnum.safeParse(entry.status);
      const status: InquiryStatus = parsedStatus.success
        ? parsedStatus.data
        : "new";
      const notes = readTrimmedString(entry.notes);
      const owner = readTrimmedString(entry.owner);
      const updatedAt = readTrimmedString(entry.updated_at);
      const updatedBy = readTrimmedString(entry.updated_by);
      const linkedFaqDraftId = readTrimmedString(entry.linked_faq_draft_id);
      result[id] = {
        status,
        ...(notes ? { notes } : {}),
        ...(owner ? { owner } : {}),
        updated_at: updatedAt || new Date(0).toISOString(),
        updated_by: updatedBy || "system",
        ...(linkedFaqDraftId ? { linked_faq_draft_id: linkedFaqDraftId } : {}),
      };
    }
    return result;
  } catch (error) {
    console.warn(
      `[admin-service] 站点 "${slug}" 询盘 crm-state.json 解析异常，已降级为空:`,
      error instanceof Error ? error.message : String(error)
    );
    return {};
  }
}

/** 原子持久化站点询盘 CRM 跟进状态映射。 */
function writeInquiryCrmState(slug: string, state: InquiryCrmStateMap): void {
  writeJson(inquiryCrmStatePath(slug), state);
}

/** 读取并合并工作区与历史数据目录下的全部询盘 JSONL 记录，自动去重并跳过损坏行。 */
function readRawInquiries(slug: string): SiteInquiryItem[] {
  const root = resolveWorkspaceRoot();
  const paths = resolveTenantWorkspacePaths(root, slug);
  const rawCandidates = [
    paths.inquiriesFile,
    join(root, "apps", "platform", "data", "inquiries", `${slug}.jsonl`),
    join(process.cwd(), "data", "inquiries", `${slug}.jsonl`),
  ];
  const seenFiles = new Set<string>();
  const uniqueFiles: string[] = [];
  for (const file of rawCandidates) {
    const resolved = resolve(file);
    if (seenFiles.has(resolved)) continue;
    seenFiles.add(resolved);
    if (existsSync(resolved)) uniqueFiles.push(resolved);
  }

  const byId = new Map<string, SiteInquiryItem>();
  for (const file of uniqueFiles) {
    let content: string;
    try {
      content = readFileSync(file, "utf-8");
    } catch {
      continue;
    }
    const lines = content
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    let malformedCount = 0;

    for (const line of lines) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(line);
      } catch {
        malformedCount += 1;
        continue;
      }
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        malformedCount += 1;
        continue;
      }
      const obj = parsed as Record<string, unknown>;
      const explicitId = readTrimmedString(obj.id);
      const id = explicitId || buildLegacyInquiryId(slug, obj);
      if (byId.has(id)) continue;

      const productName = readTrimmedString(obj.productName);
      const sku = readTrimmedString(obj.sku);
      const specifications = readTrimmedString(obj.specifications);
      const sourcePage = readTrimmedString(obj.sourcePage);
      const productContext: InquiryProductContext | undefined =
        productName || sku || specifications || sourcePage
          ? {
              ...(productName ? { product_name: productName } : {}),
              ...(sku ? { sku } : {}),
              ...(specifications ? { specifications } : {}),
              ...(sourcePage ? { source_page: sourcePage } : {}),
            }
          : undefined;

      const lineItems = parseInquiryLineItems(obj.lineItems);
      const requestType = readTrimmedString(obj.requestType);
      const aiSource =
        readTrimmedString(obj.aiSource) || readTrimmedString(obj.ai_source);
      const quantity =
        typeof obj.quantity === "number" && Number.isFinite(obj.quantity)
          ? String(obj.quantity)
          : readTrimmedString(obj.quantity);
      const rawRequirements = readTrimmedString(obj.requirements);
      const fallbackRequirements =
        rawRequirements ||
        [
          productName,
          sku ? `SKU: ${sku}` : "",
          specifications,
          lineItems
            ?.map((item) =>
              [item.product_name, item.sku, item.quantity ? `x${item.quantity}` : ""]
                .filter(Boolean)
                .join(" ")
            )
            .join("; "),
        ]
          .filter(Boolean)
          .join("\n");

      byId.set(id, {
        id,
        tenant_id: readTrimmedString(obj.tenantId) || slug,
        locale: readTrimmedString(obj.locale) || "en",
        full_name: readTrimmedString(obj.fullName) || "-",
        email: readTrimmedString(obj.email),
        phone: readTrimmedString(obj.phone),
        requirements: fallbackRequirements,
        received_at: readTrimmedString(obj.receivedAt) || new Date(0).toISOString(),
        ...(productContext ? { product_context: productContext } : {}),
        ...(lineItems ? { line_items: lineItems } : {}),
        ...(requestType ? { request_type: requestType } : {}),
        ...(quantity ? { quantity } : {}),
        ...(aiSource ? { ai_source: aiSource } : {}),
      });
    }

    if (malformedCount > 0) {
      console.warn(
        `[admin-service] 站点 "${slug}" 询盘日志跳过 ${malformedCount} 条格式损坏记录`
      );
    }
  }

  return Array.from(byId.values()).sort((a, b) => {
    const timeA = Date.parse(a.received_at);
    const timeB = Date.parse(b.received_at);
    const validA = Number.isFinite(timeA) ? timeA : 0;
    const validB = Number.isFinite(timeB) ? timeB : 0;
    return validB - validA;
  });
}

/** 读取合并 CRM 侧栏状态后的站点询盘完整列表。 */
function readSiteInquiriesWithCrm(slug: string): SiteInquiryItem[] {
  const raw = readRawInquiries(slug);
  const crm = readInquiryCrmState(slug);
  return raw.map((item) => {
    const state = crm[item.id];
    return {
      ...item,
      status: state?.status ?? "new",
      ...(state?.notes ? { notes: state.notes } : {}),
      ...(state?.owner ? { owner: state.owner } : {}),
      ...(state?.updated_at ? { updated_at: state.updated_at } : {}),
      ...(state?.updated_by ? { updated_by: state.updated_by } : {}),
      ...(state?.linked_faq_draft_id
        ? { linked_faq_draft_id: state.linked_faq_draft_id }
        : {}),
    };
  });
}

const SUPPLEMENT_JSON = "supplement.json";
const SUPPLEMENT_MARKDOWN = "supplement.md";

interface StoredSupplement {
  generated_at: string;
  gaps: MaterialsGap[];
}

/** 读取建站时落盘的待补充资料清单，没有缺失项或文件损坏时返回 null。 */
function readStoredSupplement(paths: TenantWorkspacePaths): StoredSupplement | null {
  const file = join(existsSync(join(paths.artifactsDir, SUPPLEMENT_JSON)) ? paths.artifactsDir : paths.rawDir, SUPPLEMENT_JSON);
  if (!existsSync(file)) return null;
  try {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as Partial<StoredSupplement>;
    if (!Array.isArray(parsed.gaps) || !parsed.gaps.length) return null;
    return { generated_at: String(parsed.generated_at ?? ""), gaps: parsed.gaps };
  } catch {
    return null;
  }
}

/** 返回站点的待补充资料 Markdown，供管理员或被授权的租户下载后补齐。 */
export function getSiteSupplement(slug: string): SiteSupplementPayload {
  if (!/^[a-z0-9-]+$/.test(slug)) throw new AdminHttpError(404, "该站点没有待补充资料");
  const paths = resolveTenantWorkspacePaths(resolveWorkspaceRoot(), slug);
  const stored = readStoredSupplement(paths);
  const markdownFile = join(existsSync(join(paths.artifactsDir, SUPPLEMENT_JSON)) ? paths.artifactsDir : paths.rawDir, SUPPLEMENT_MARKDOWN);
  if (!stored || !existsSync(markdownFile)) {
    throw new AdminHttpError(404, "该站点没有待补充资料");
  }
  return {
    slug,
    file_name: `待补充资料-${slug}.md`,
    generated_at: stored.generated_at,
    pending_facts: stored.gaps.map((gap) => gap.label),
    content: readFileSync(markdownFile, "utf8"),
  };
}

/** 绑定审批请求与站点、草稿内容和资料版本。 */
function revision(value: unknown): string {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

/** 返回建站时登记的待补充事实标签，没有缺失项时为空数组。 */
export function readPendingFacts(slug: string): string[] {
  const stored = readStoredSupplement(resolveTenantWorkspacePaths(resolveWorkspaceRoot(), slug));
  return stored ? stored.gaps.map((gap) => gap.label) : [];
}

/** 返回建站时登记的待补充事实（含字段路径），没有缺失项时为空数组。 */
export function readPendingGaps(slug: string): MaterialsGap[] {
  return readStoredSupplement(resolveTenantWorkspacePaths(resolveWorkspaceRoot(), slug))?.gaps ?? [];
}

/** 补充事实后把剩余缺口写入 artifacts，原始 raw 清单保留作建站时的记录；清单为空时画像不再显示待补项。 */
export function writePendingGaps(slug: string, gaps: MaterialsGap[], dossier: EnterpriseDossier): void {
  const paths = resolveTenantWorkspacePaths(resolveWorkspaceRoot(), slug);
  mkdirSync(paths.artifactsDir, { recursive: true });
  const generatedAt = new Date().toISOString();
  const stored: StoredSupplement = { generated_at: generatedAt, gaps };
  writeFileSync(join(paths.artifactsDir, SUPPLEMENT_JSON), JSON.stringify(stored, null, 2), "utf8");
  const draft = MaterialsDraftSchema.parse({
    brandName: dossier.brandName,
    legalName: dossier.legalName,
    contact: { email: dossier.contact.email, phone: dossier.contact.phone, addresses: dossier.contact.addresses },
    products: dossier.products,
  });
  const siteName = dossier.brandName.zh ?? dossier.brandName[dossier.defaultLocale] ?? dossier.legalName;
  const markdown = buildMaterialsSupplement(draft, gaps, { siteName, slug, generatedAt });
  if (markdown) writeFileSync(join(paths.artifactsDir, SUPPLEMENT_MARKDOWN), markdown, "utf8");
}
/** 复用工作区的结构与表现文件，兼容仅有旧蓝图的站点。 */
export async function readBlueprint(slug: string) {
  const paths = resolveTenantWorkspacePaths(resolveWorkspaceRoot(), slug);
  return readWorkspaceBlueprint(paths) ?? new IngestorEngine().buildTemplateBlueprint({
    baseTemplateId: "b2b-industrial-payload-v2",
  });
}

/** 校验磁盘中的单条 FAQ 草案记录是否结构完整。 */
function isStoredFaqProposalRecord(
  value: unknown
): value is StoredFaqProposalRecord {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  if (typeof item.productSlug !== "string" || !item.productSlug.trim()) {
    return false;
  }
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
  if (
    !faqObj.question ||
    typeof faqObj.question !== "object" ||
    Array.isArray(faqObj.question) ||
    !faqObj.answer ||
    typeof faqObj.answer !== "object" ||
    Array.isArray(faqObj.answer)
  ) {
    return false;
  }
  return true;
}

/** 安全读取磁盘中原始 FAQ 草案数组，文件损坏时平稳降级为空数组。 */
function readRawFaqProposals(slug: string): StoredFaqProposalRecord[] {
  const draftPath = resolveTenantWorkspacePaths(
    resolveWorkspaceRoot(),
    slug
  ).draftProposalsFile;
  if (!existsSync(draftPath)) return [];
  try {
    const parsed: unknown = JSON.parse(readFileSync(draftPath, "utf-8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return [];
    }
    const raw = (parsed as { proposals?: unknown }).proposals;
    if (!Array.isArray(raw)) return [];
    return raw.filter(isStoredFaqProposalRecord);
  } catch (error) {
    console.warn(
      `[admin-service] 站点 "${slug}" flywheel-faq-proposals.json 解析异常，已降级为空:`,
      error instanceof Error ? error.message : String(error)
    );
    return [];
  }
}

/** 原子持久化 FAQ 草案文件。 */
function writeRawFaqProposals(
  slug: string,
  proposals: StoredFaqProposalRecord[]
): void {
  const paths = resolveTenantWorkspacePaths(resolveWorkspaceRoot(), slug);
  mkdirSync(paths.draftsDir, { recursive: true });
  writeJson(paths.draftProposalsFile, {
    generatedAt: new Date().toISOString(),
    policy: "draft-pr-review",
    proposals,
  });
}

/** 计算单条 FAQ 草案与当前站点档案绑定的确定性标识。 */
function computeFaqProposalId(
  slug: string,
  item: StoredFaqProposalRecord,
  dossier: EnterpriseDossier
): string {
  return revision([
    slug,
    item.productSlug,
    item.proposedFaq,
    item.groundedSourceRefs,
    dossier,
  ]);
}

/** 读取草稿并兼容历史上未保存 ID 的文件。 */
function readFaqDraftProposals(
  slug: string,
  preloadedDossier?: EnterpriseDossier
): FaqDraftProposalItem[] {
  const raw = readRawFaqProposals(slug);
  if (raw.length === 0) return [];
  try {
    const dossier = preloadedDossier ?? loadTenantDossier(slug);
    return raw.map((item) => ({
      ...item,
      id: computeFaqProposalId(slug, item, dossier),
    }));
  } catch {
    return [];
  }
}

/** 只统计与在册产品匹配的近 30 天询盘。一封询盘内同款只计一次，忽略垃圾记录和买家自填名称。 */
export function summarizeInquiredProducts(
  dossier: EnterpriseDossier, inquiries: readonly SiteInquiryItem[], now = new Date()
) {
  const start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 29);
  const bySlug = new Map(dossier.products.map(product => [product.slug.toLowerCase(), product]));
  const bySku = new Map(dossier.products.filter(product => product.sku)
    .map(product => [product.sku!.trim().toLowerCase(), product]));
  const counts = new Map<EnterpriseDossier["products"][number], number>();
  for (const inquiry of inquiries) {
    const date = Date.parse(inquiry.received_at);
    if (inquiry.status === "spam" || !Number.isFinite(date) || date < start || date > now.getTime()) continue;
    const selected = new Set<EnterpriseDossier["products"][number]>();
    const context = inquiry.product_context;
    const pageSlug = context?.source_page?.split(/[?#]/)[0].match(/\/products\/([^/]+)\/?$/i)?.[1];
    const items = [...(inquiry.line_items ?? []), { sku: context?.sku, slug: pageSlug }];
    for (const item of items) {
      const product = bySku.get(item.sku?.trim().toLowerCase() || "") ?? bySlug.get(item.slug?.toLowerCase() || "");
      if (product) selected.add(product);
    }
    for (const product of selected) counts.set(product, (counts.get(product) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([product, count]) => ({
    name: product.names.zh || product.names[dossier.defaultLocale] || product.names.en || product.slug,
    count,
  }));
}

/** 按 CRM 当前状态计算未跟进时长，统计已发布文章的近两期篇数与在册产品覆盖。 */
export function summarizeWallMetrics(
  dossier: EnterpriseDossier, inquiries: readonly SiteInquiryItem[],
  articles: readonly Pick<SiteArticle, "status" | "relatedProductSlugs" | "publishedAt">[], now = new Date()
): OperationsWallMetrics {
  const leads: OperationsWallMetrics["leads"] = { waiting24h: 0, contacted: 0, quoted: 0, won: 0 };
  for (const inquiry of inquiries) {
    const state = inquiry.status ?? "new";
    if (state === "new") {
      // 旧记录缺少收件时间时使用 Unix 纪元占位，不能计入超时提醒。
      const received = Date.parse(inquiry.received_at);
      if (!Number.isFinite(received) || received <= 0 || received > now.getTime()) continue;
      const hours = Math.floor((now.getTime() - received) / 3_600_000);
      if (hours >= 24) leads.waiting24h++;
      leads.oldestHours = Math.max(hours, leads.oldestHours ?? 0);
    } else if (state === "contacted" || state === "quoted" || state === "won") {
      leads[state]++;
    }
  }
  const linked = new Set<string>();
  const content: OperationsWallMetrics["content"] = { published30d: 0, previous30d: 0, coveredProducts: 0 };
  const today = Math.floor(now.getTime() / 86_400_000);
  for (const article of articles) {
    if (article.status !== "published") continue;
    for (const slug of article.relatedProductSlugs) linked.add(slug);
    const time = Date.parse(article.publishedAt ?? "");
    if (!Number.isFinite(time) || time > now.getTime()) continue;
    const age = today - Math.floor(time / 86_400_000);
    if (age < 30) content.published30d++;
    else if (age < 60) content.previous30d++;
    content.sinceLastDays = Math.min(content.sinceLastDays ?? age, age);
  }
  content.coveredProducts = dossier.products.filter(item => linked.has(item.slug)).length;
  return { leads, content };
}

/** 安全读取文件修改时间作为缓存站点列表的更新时间回退值。 */
function readFileUpdatedAtIso(filePath: string): string {
  try {
    return statSync(filePath).mtime.toISOString();
  } catch {
    return new Date().toISOString();
  }
}

/** 在账号授权范围内读取全部或指定单站的汇总，单站损坏时隔离降级。 */
export async function listAuthorizedSites(
  session: SessionProfile,
  onlySlug?: string
): Promise<TenantSiteItem[]> {
  const root = resolveWorkspaceRoot();
  let auditor: SeoGeoAuditor | undefined;
  const allIds = listAllTenantIds();
  const allowedIds =
    session.role === "admin"
      ? allIds
      : allIds.filter((id) => session.assigned_sites.includes(id));

  const items: TenantSiteItem[] = [];
  for (const slug of allowedIds) {
    if (onlySlug !== undefined && slug !== onlySlug) continue;
    const paths = resolveTenantWorkspacePaths(root, slug);
    try {
      const published = deployment(paths);
      const forge = published?.active ? undefined : forgeCandidate(slug);
      const hasCompiledSiteJson = existsSync(paths.siteCompiledJsonFile);
      const buildRun = readLatestSiteBuildRun(root, slug);

      // 源码定制候选站无托管 site.json：跳过内存模板编译与无效 SEO/GEO 重算，直接读取缓存页数与档案事实
      if (forge && !hasCompiledSiteJson) {
        if (!existsSync(paths.dossierFile)) continue;
        const dossier = loadTenantDossier(slug);
        const inquiries = readSiteInquiriesWithCrm(slug);
        const newInquiriesCount = inquiries.filter(
          (item) => (item.status ?? "new") === "new"
        ).length;
        const pendingFaqDraftsCount = readFaqDraftProposals(slug, dossier).filter(
          (d) => d.status === "draft_pending_review"
        ).length;
        const articles = readWorkspaceArticles(root, slug);
        const publishedArticlesCount = articles.filter(
          (article) => article.status === "published"
        ).length;
        let pendingOpsProposalsCount: number | undefined;
        if (session.role === "admin") {
          try {
            pendingOpsProposalsCount = await countPendingOpsProposals(slug);
          } catch {
            pendingOpsProposalsCount = 0;
          }
        }
        const standaloneReady = existsSync(join(paths.siteDir, "package.json"));
        const customizedCount = standaloneReady
          ? inspectCustomizedSiteFiles(paths.siteDir).length
          : 0;
        const supplement = readStoredSupplement(paths);
        const skillQuality = readStoredSkillQuality(paths.artifactsDir);
        const updatedAt =
          buildRun?.finished_at ??
          readFileUpdatedAtIso(join(paths.artifactsDir, "forge-candidate.json"));

        items.push({
          slug,
          name:
            dossier.brandName.zh ??
            dossier.brandName[dossier.defaultLocale] ??
            dossier.legalName,
          legal_name: dossier.legalName,
          domain: dossier.domain,
          preview_url: `/sites/${slug}/${dossier.defaultLocale}`,
          forge_candidate: forge.id,
          ...(forge.visual_score !== undefined
            ? { forge_visual_score: forge.visual_score }
            : {}),
          ...(session.role === "admin"
            ? { forge_provider: candidateProvider(slug, forge) }
            : {}),
          locales: dossier.locales,
          default_locale: dossier.defaultLocale,
          status: "draft",
          delivery_mode: "forge-candidate",
          workspace_dir: `workspaces/${slug}`,
          customized_files_count: customizedCount,
          pages_count: forge.pages ?? 0,
          products_count: dossier.products.length,
          inquiries_count: inquiries.length,
          geo_score: 0,
          updated_at: updatedAt,
          new_inquiries_count: newInquiriesCount,
          pending_faq_drafts_count: pendingFaqDraftsCount,
          seo_blockers_count: 0,
          published_articles_count: publishedArticlesCount,
          ...(onlySlug
            ? {
                draft_articles_count: articles.filter(
                  (article) => article.status === "draft"
                ).length,
                inquiry_products_30d: summarizeInquiredProducts(dossier, inquiries),
                wall_metrics: {
                  ...summarizeWallMetrics(dossier, inquiries, articles),
                  ...(buildRun
                    ? {
                        review: {
                          score: buildRun.quality.total_score,
                          open: buildRun.open_findings.length,
                          blocking: buildRun.open_findings.filter(
                            (item) =>
                              item.resolution !== "closed" &&
                              (item.status === "blocked" ||
                                (!item.status && item.severity === "blocker"))
                          ).length,
                          finishedAt: buildRun.finished_at,
                        },
                      }
                    : {}),
                },
              }
            : {}),
          seo_fixable_count: 0,
          ...(pendingOpsProposalsCount !== undefined
            ? { pending_ops_proposals_count: pendingOpsProposalsCount }
            : {}),
          ...(supplement
            ? { pending_facts: supplement.gaps.map((gap) => gap.label) }
            : {}),
          ...(skillQuality ? { skill_quality: skillQuality } : {}),
          published: false,
          ...(buildRun?.candidate_hash &&
          buildRun.run_id !== published?.active?.id &&
          !published?.events.some(
            (ev) => ev.action === "publish" && ev.id === buildRun.run_id
          )
            ? { candidate_id: buildRun.run_id }
            : {}),
          ...(buildRun ? { build_outcome: buildRun.outcome } : {}),
        });
        continue;
      }

      const site = await loadCompiledTenantSite(slug);
      if (!site) {
        if (!existsSync(paths.dossierFile)) continue;
        throw new Error("编译站点清单缺失");
      }
      const dossier = loadTenantDossier(slug);
      auditor ??= new SeoGeoAuditor();
      const audit = auditor.auditCompiledSite(site);
      const inquiries = readSiteInquiriesWithCrm(slug);
      const newInquiriesCount = inquiries.filter(
        (item) => (item.status ?? "new") === "new"
      ).length;
      const pendingFaqDraftsCount = readFaqDraftProposals(slug, dossier).filter(
        (d) => d.status === "draft_pending_review"
      ).length;
      const seoBlockersCount = audit.confirmedBlockers.length;
      const articles = readWorkspaceArticles(root, slug);
      const publishedArticlesCount = articles.filter(
        (article) => article.status === "published"
      ).length;
      const seoFixableCount = countSiteSeoFixableProposals(slug, {
        root,
        site,
        dossier,
        audit,
        articles,
      });
      let pendingOpsProposalsCount: number | undefined;
      if (session.role === "admin") {
        try {
          pendingOpsProposalsCount = await countPendingOpsProposals(slug);
        } catch {
          pendingOpsProposalsCount = 0;
        }
      }
      const standaloneReady = existsSync(join(paths.siteDir, "package.json"));
      const customizedCount = standaloneReady
        ? inspectCustomizedSiteFiles(paths.siteDir).length
        : 0;
      const supplement = readStoredSupplement(paths);
      const skillQuality = readStoredSkillQuality(paths.artifactsDir);

      items.push({
        slug,
        name:
          site.brandName.zh ??
          site.brandName[site.defaultLocale] ??
          dossier.legalName,
        legal_name: dossier.legalName,
        domain: site.domain,
        preview_url: `/sites/${slug}/${site.defaultLocale}`,
        ...(forge ? { forge_candidate: forge.id, forge_visual_score: forge.visual_score,
          ...(session.role === "admin" ? { forge_provider: candidateProvider(slug, forge) } : {}) } : {}),
        locales: site.locales,
        default_locale: site.defaultLocale,
        status: hasCompiledSiteJson ? "compiled" : "draft",
        delivery_mode: forge ? "forge-candidate" : standaloneReady ? "dual-ready" : "fleet-hosted",
        workspace_dir: `workspaces/${slug}`,
        customized_files_count: customizedCount,
        pages_count: forge ? (forge.pages ?? 0) : site.pages.length,
        products_count: dossier.products.length,
        inquiries_count: inquiries.length,
        geo_score: forge ? 0 : audit.overallScore,
        updated_at: site.generatedAt,
        new_inquiries_count: newInquiriesCount,
        pending_faq_drafts_count: pendingFaqDraftsCount,
        seo_blockers_count: forge ? 0 : seoBlockersCount,
        published_articles_count: publishedArticlesCount,
        ...(onlySlug ? {
          draft_articles_count: articles.filter(article => article.status === "draft").length,
          inquiry_products_30d: summarizeInquiredProducts(dossier, inquiries),
          wall_metrics: {
            ...summarizeWallMetrics(dossier, inquiries, articles),
            ...(buildRun ? { review: {
              score: buildRun.quality.total_score, open: buildRun.open_findings.length,
              blocking: buildRun.open_findings.filter(item => item.resolution !== "closed" &&
                (item.status === "blocked" || (!item.status && item.severity === "blocker"))).length,
              finishedAt: buildRun.finished_at,
            } } : {}),
          },
        } : {}),
        seo_fixable_count: forge ? 0 : seoFixableCount,
        ...(pendingOpsProposalsCount !== undefined
          ? { pending_ops_proposals_count: pendingOpsProposalsCount }
          : {}),
        ...(supplement
          ? { pending_facts: supplement.gaps.map((gap) => gap.label) }
          : {}),
        ...(skillQuality ? { skill_quality: skillQuality } : {}),
        published: published
          ? !!published.active
          : hasCompiledSiteJson,
        ...(buildRun?.candidate_hash &&
        buildRun.run_id !== published?.active?.id &&
        !published?.events.some(
          (ev) => ev.action === "publish" && ev.id === buildRun.run_id
        )
          ? { candidate_id: buildRun.run_id }
          : {}),
        ...(buildRun ? { build_outcome: buildRun.outcome } : {}),
      });
    } catch (error) {
      console.error(
        `[admin-service] 站点 "${slug}" 汇总加载异常，已触发单站降级:`,
        error instanceof Error ? error.message : String(error)
      );
      items.push({
        slug,
        name: slug,
        legal_name: slug,
        domain: "",
        preview_url: `/sites/${slug}`,
        locales: [],
        default_locale: "en",
        status: "draft",
        delivery_mode: "fleet-hosted",
        workspace_dir: `workspaces/${slug}`,
        customized_files_count: 0,
        pages_count: 0,
        products_count: 0,
        inquiries_count: 0,
        geo_score: 0,
        updated_at: new Date(0).toISOString(),
        published: false,
        new_inquiries_count: 0,
        pending_faq_drafts_count: 0,
        seo_blockers_count: 0,
        published_articles_count: 0,
        seo_fixable_count: 0,
        ...(session.role === "admin" ? { pending_ops_proposals_count: 0 } : {}),
        degraded: true,
        degraded_reason: "站点工作区数据损坏或发布记录异常，请前往排查",
      });
    }
  }
  return items;
}

/** 构建当前账号授权范围内的管理总览统计数据与待办聚合指标。 */
export async function buildAdminDashboard(
  session: SessionProfile
): Promise<AdminDashboardSummary> {
  const sites = await listAuthorizedSites(session);
  const healthySites = sites.filter((s) => !s.degraded);
  const pagesTotal = sites.reduce((sum, s) => sum + s.pages_count, 0);
  const productsTotal = sites.reduce((sum, s) => sum + s.products_count, 0);
  const inquiriesTotal = sites.reduce((sum, s) => sum + s.inquiries_count, 0);
  const newInquiriesTotal = sites.reduce(
    (sum, s) => sum + (s.new_inquiries_count ?? 0),
    0
  );
  const pendingDraftsTotal = sites.reduce(
    (sum, s) => sum + (s.pending_faq_drafts_count ?? 0),
    0
  );
  const seoBlockersTotal = sites.reduce(
    (sum, s) => sum + (s.seo_blockers_count ?? 0),
    0
  );
  const publishedArticlesTotal = sites.reduce(
    (sum, s) => sum + (s.published_articles_count ?? 0),
    0
  );
  const seoFixableTotal = sites.reduce(
    (sum, s) => sum + (s.seo_fixable_count ?? 0),
    0
  );
  const pendingOpsProposalsTotal =
    session.role === "admin"
      ? sites.reduce((sum, s) => sum + (s.pending_ops_proposals_count ?? 0), 0)
      : undefined;
  const unpublishedCandidatesTotal = healthySites.filter((s) =>
    Boolean(s.candidate_id || s.forge_candidate)
  ).length;
  const degradedSites = sites.filter((s) => s.degraded).map((s) => s.slug);
  const auditedSites = healthySites.filter(s => !s.forge_candidate);
  const avgGeo =
    auditedSites.length > 0
      ? Math.round(
          auditedSites.reduce((sum, s) => sum + s.geo_score, 0) /
            auditedSites.length
        )
      : 0;

  return {
    sites_total: sites.length,
    pages_total: pagesTotal,
    products_total: productsTotal,
    inquiries_total: inquiriesTotal,
    average_geo_score: avgGeo,
    pending_faq_drafts: pendingDraftsTotal,
    new_inquiries_total: newInquiriesTotal,
    pending_faq_drafts_total: pendingDraftsTotal,
    seo_blockers_total: seoBlockersTotal,
    published_articles_total: publishedArticlesTotal,
    seo_fixable_total: seoFixableTotal,
    ...(pendingOpsProposalsTotal !== undefined
      ? { pending_ops_proposals_total: pendingOpsProposalsTotal }
      : {}),
    unpublished_candidates_total: unpublishedCandidatesTotal,
    degraded_sites: degradedSites,
    sites,
  };
}

/** 管理总览聚合查询别名。 */
export const getAdminDashboardSummary = buildAdminDashboard;

/** 参考页记录仅保留公开路径，避免查询参数或片段写入租户档案。 */
function referencePath(url: string): string {
  const target = new URL(url);
  return target.origin + target.pathname;
}

/** 核验建站资料并一次性生成单个企业工作区的 dossier/（企业资料）与 site/（双态独立站）。 */
export async function createAndProvisionSite(
  input: CreateSiteFromDossierInput,
  access?: CrawlAccess,
  control?: BuildControl
): Promise<TenantSiteItem> {
  const root = resolveWorkspaceRoot();
  const paths = resolveTenantWorkspacePaths(root, input.slug);
  if (existsSync(paths.dossierFile)) {
    throw new AdminHttpError(409, `站点标识 "${input.slug}" 已存在`);
  }

  const { rows: parsedSpecs, skipped } = parseSpecTable(
    input.initial_specs_markdown,
    "admin-dossier-intake.md"
  );
  if (
    skipped.length ||
    new Set(parsedSpecs.map((s) => s.key)).size !== parsedSpecs.length
  ) {
    throw new AdminHttpError(422, "请核对参数表中的空值、列数和重名参数");
  }
  if (!parsedSpecs.length) {
    throw new AdminHttpError(422, "请填写包含数值的产品参数，未生成站点。");
  }
  const normalizedSpecs = parsedSpecs.map((s) => ({
    ...s,
    label: { en: s.label, zh: s.label, vi: s.label },
  }));

  const productSlug =
    input.initial_product_sku
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "flagship-equipment-01";

  const locales = input.locales.includes(input.default_locale)
    ? input.locales
    : [input.default_locale, ...input.locales];

  const dossier: EnterpriseDossier = EnterpriseDossierSchema.parse({
    tenantId: input.slug,
    brandName: {
      en: input.brand_en,
      zh: input.brand_zh,
      vi: input.brand_en,
    },
    legalName: input.legal_name,
    locales,
    defaultLocale: input.default_locale,
    domain: input.domain,
    customHostnames: [],
    contact: {
      email: input.contact_email,
      phone: input.contact_phone,
      addresses: [
        {
          label: "Headquarters",
          countryCode: "CN",
          fullAddress: {
            en: input.address_en,
            zh: input.address_zh,
            vi: input.address_en,
          },
        },
      ],
    },
    trustSignals: {
      certifications: input.certifications,
      factoryMetrics: [],
      clientRegions: [],
    },
    categories: [
      {
        slug: "core-equipment",
        names: {
          en: `${input.brand_en} Core Systems`,
          zh: `${input.brand_zh}核心设备`,
          vi: `Thiết bị chính ${input.brand_en}`,
        },
      },
    ],
    products: [
      {
        slug: productSlug,
        sku: input.initial_product_sku,
        categorySlug: "core-equipment",
        names: {
          en: input.initial_product_name_en,
          zh: input.initial_product_name_zh,
          vi: input.initial_product_name_en,
        },
        summaries: {
          en: `${input.initial_product_name_en} · ${input.legal_name}`,
          zh: `${input.initial_product_name_zh} · ${input.legal_name}`,
          vi: `${input.initial_product_name_en} được sản xuất bởi ${input.legal_name}.`,
        },
        specs: normalizedSpecs,
        applications: [],
        mediaAssets: [],
        faqs: [
          {
            question: {
              en: `How to request technical drawings or a quote for ${input.initial_product_name_en}?`,
              zh: `如何获取 ${input.initial_product_name_zh} 的技术图纸与工程报价？`,
              vi: `Làm thế nào để nhận bản vẽ kỹ thuật và báo giá cho ${input.initial_product_name_en}?`,
            },
            answer: {
              en: `Contact ${input.contact_email} or submit workpiece dimensions via our engineering RFQ form.`,
              zh: `请发送工件参数至 ${input.contact_email} 或直接通过站内工程询盘表单提交。`,
              vi: `Vui lòng gửi thông số phôi tới ${input.contact_email} hoặc biểu mẫu báo giá trên trang.`,
            },
            verifiedSource: "dossier.json#contact.email",
          },
        ],
      },
    ],
  });

  return provisionTenantSite({
    slug: input.slug,
    dossier,
    access, control,
    referenceUrl: input.reference_url || undefined,
    designBrief: input.design_brief,
    designArchitecture: input.design_architecture,
    afterProvision: (paths) => {
      writeFileSync(paths.intakeFile, input.initial_specs_markdown, "utf8");
    },
  });
}

/** 呼叫首席网页设计师 Agent 构思异构蓝图（或采集参考页），并交由建站总控按七类职责开通工作区。 */
async function provisionTenantSite(options: {
  control?: BuildControl;
  slug: string;
  dossier: EnterpriseDossier;
  access?: CrawlAccess;
  referenceUrl?: string;
  designBrief?: string;
  designArchitecture?: WebDesignArchitecture;
  designOverrides?: { primaryColor?: string; accentColor?: string };
  recordStylesheets?: boolean;
  pendingFacts?: string[];
  beforeProvision?: (candidate: TenantWorkspacePaths) => void;
  afterProvision?: (paths: TenantWorkspacePaths) => void;
}): Promise<TenantSiteItem> {
  const { slug, dossier, access } = options;
  const root = resolveWorkspaceRoot();
  const paths = resolveTenantWorkspacePaths(root, slug);
  const ingestor = new IngestorEngine();

  let origin:
    | {
        url: string; mode: string; collected_at: string; digest: string; stylesheets_count?: number;
        engine?: string; attempts?: Array<{ engine: string; ok: boolean; ms: number; error?: string }>;
      }
    | undefined;

  const { site, quality: skillQuality, run } = await runSiteBuild({
    workspaceRoot: root,
    slug,
    mode: "create", control: options.control,
    source: "admin",
    dossier,
    pendingFacts: options.pendingFacts,
    designOverrides: options.designOverrides,
    designBrief: options.designBrief,
    designArchitecture: options.designArchitecture,
    collectReference: async (ctx) => {
      let referenceHtml = "";
      let referenceCss: string[] = [];
      if (options.referenceUrl) {
        if (!access) throw new AdminHttpError(403, "抓取参考页需要管理员授权");
        const scraped = await meteredCrawl({
          ...access,
          tenant: slug,
          url: options.referenceUrl,
          purpose: "build",
        });
        referenceHtml = scraped.rawHtml;
        referenceCss = scraped.stylesheets ?? [];
        origin = {
          url: referencePath(scraped.url),
          mode: scraped.mode,
          ...(scraped.engine ? { engine: scraped.engine } : {}),
          ...(scraped.attempts && scraped.attempts.length > 1 ? { attempts: scraped.attempts } : {}),
          collected_at: new Date().toISOString(),
          digest: revision(referenceHtml),
          ...(options.recordStylesheets ? { stylesheets_count: referenceCss.length } : {}),
        };
      }
      const blueprint = await ingestor.buildTemplateBlueprint({
        referenceSiteUrl: origin?.url,
        referenceHtml: referenceHtml || undefined,
        baseTemplateId: "b2b-industrial-payload-v2",
        referenceCss: referenceCss.length ? referenceCss : undefined,
      });

      if (!origin) {
        if (options.designArchitecture) {
          return {
            blueprint,
            architecture: options.designArchitecture,
            skipped: false,
            summary: `采纳设计师构思「${options.designArchitecture.concept_name}」（${options.designArchitecture.design_tokens.headerLayout ?? "default"} / ${options.designArchitecture.design_tokens.heroVariant}）`,
            outputs: {
              archetype: options.designArchitecture.archetype_id,
              designer_engine: options.designArchitecture.engine,
            },
          };
        }
        const activeDossier = ctx?.dossier ?? dossier;
        const candidateSelection = selectStructuralCandidate(activeDossier, blueprint, {
          mediaProfile: ctx?.mediaProfile,
          designBrief: options.designBrief,
          overrides: options.designOverrides,
        });
        const archResult = await architectWebDesignWithTelemetry({
          beforeModel: options.control?.beforeModel,
          signal: options.control?.signal,
          dossier: activeDossier,
          baseBlueprint: blueprint,
          mediaProfile: ctx?.mediaProfile,
          slug,
          design_brief: options.designBrief,
          variation_index: candidateSelection.variationIndex,
          primary_color: options.designOverrides?.primaryColor,
          accent_color: options.designOverrides?.accentColor,
        });
        const architecture = archResult.architecture;
        const pageDesignPlan = archResult.pageDesignPlan ?? candidateSelection.pageDesignPlan;
        const pageConstraints = archResult.pageConstraints ?? candidateSelection.blueprint.pageConstraints;
        return {
          blueprint,
          architecture,
          pageDesignPlan,
          pageConstraints,
          llmCalls: archResult.llmCalls,
          llmEngine: archResult.engine,
          llmRunId: archResult.runId,
          skipped: false,
          summary: `全站架构师构思「${architecture.concept_name}」（${architecture.design_tokens.headerLayout ?? "default"} / ${architecture.design_tokens.heroVariant}，结构候选 ${pageDesignPlan.selected_candidate_id}）`,
          outputs: {
            archetype: architecture.archetype_id,
            designer_engine: architecture.engine,
            selected_candidate: pageDesignPlan.selected_candidate_id,
            variation_index: candidateSelection.variationIndex,
          },
        };
      }

      const overrides = options.designOverrides;
      if (overrides?.primaryColor) blueprint.designTokens.primaryColor = overrides.primaryColor;
      if (overrides?.accentColor) blueprint.designTokens.accentColor = overrides.accentColor;
      return {
        blueprint,
        record: {
          ...origin,
          unmatched_sections: ingestor.analyzeHtmlToBlueprint(referenceHtml || "", {
            sourceUrl: origin.url, cssTexts: referenceCss,
          }).unmatchedSectionsForForge.map(({ suggestedBlockName }) => ({ suggestedBlockName })),
        }, skipped: false,
        summary: `采集参考页 ${origin.url}（${origin.engine ?? origin.mode}），外链样式 ${referenceCss.length} 份`,
        outputs: { reference_mode: origin.mode, stylesheets: referenceCss.length },
      };
    },
    preflight: () => {
      access?.authorize();
      if (existsSync(paths.dossierFile)) {
        throw new AdminHttpError(409, "站点标识已被使用");
      }
    },
    curateMedia: options.beforeProvision,
    crawlSkeletonSample: access ? async (url) => {
      const page = await meteredCrawl({ ...access, tenant: "@platform", url, purpose: "blueprint" });
      return { html: page.rawHtml, css: page.stylesheets ?? [] };
    } : undefined,
    afterWrite: (workspacePaths, record) => {
      options.afterProvision?.(workspacePaths);
      if (record) {
        writeFileSync(workspacePaths.referenceFile, JSON.stringify(record, null, 2), "utf8");
      }
    },
  });
  const audit = new SeoGeoAuditor().auditCompiledSite(site);

  return {
    slug: site.tenantId,
    name: site.brandName.zh ?? site.brandName.en ?? dossier.legalName,
    legal_name: dossier.legalName,
    domain: site.domain,
    preview_url: `/sites/${site.tenantId}/${site.defaultLocale}`,
    locales: site.locales,
    default_locale: site.defaultLocale,
    status: "compiled",
    delivery_mode: "dual-ready",
    workspace_dir: `workspaces/${site.tenantId}`,
    customized_files_count: 0,
    pages_count: site.pages.length,
    products_count: dossier.products.length,
    inquiries_count: 0,
    geo_score: audit.overallScore,
    updated_at: site.generatedAt,
    skill_quality: skillQuality,
    build_outcome: run.outcome,
    candidate_id: run.run_id,
    published: false,
  };
}
/** 依据人工核对后的公司资料草稿与参考模板站生成企业站，只采用资料中的事实。 */
export async function createSiteFromMaterials(
  input: CreateSiteFromMaterialsInput,
  access: CrawlAccess,
  actor: string = access.actor,
  control?: BuildControl
): Promise<TenantSiteItem> {
  const root = resolveWorkspaceRoot();
  const paths = resolveTenantWorkspacePaths(root, input.slug);
  if (existsSync(paths.dossierFile)) {
    throw new AdminHttpError(409, `站点标识 "${input.slug}" 已存在`);
  }
  let dossier: EnterpriseDossier;
  let gaps: MaterialsGap[];
  try {
    ({ dossier, gaps } = buildDossierFromMaterials(input.materials, {
      tenantId: input.slug,
      domain: input.domain,
      locales: input.locales,
      defaultLocale: input.default_locale,
    }));
  } catch (error) {
    if (error instanceof MaterialsIncompleteError) {
      throw new AdminHttpError(422, `请补全：${error.missing.join("、")}`);
    }
    throw new AdminHttpError(422, "资料草稿未通过企业档案校验，请核对字段格式");
  }
  const upload = () => input.upload_id
    ? control?.uploadSnapshot ? inspectQueuedUpload(control.uploadSnapshot, actor) : inspectMaterialUpload(input.upload_id, actor)
    : null;
  upload();
  const generatedAt = new Date().toISOString();
  const siteName =
    dossier.brandName.zh ?? dossier.brandName[dossier.defaultLocale] ?? dossier.legalName;
  const supplement = buildMaterialsSupplement(input.materials, gaps, {
    siteName,
    slug: input.slug,
    generatedAt,
  });

  const created = await provisionTenantSite({
    slug: input.slug,
    dossier,
    access, control,
    referenceUrl: input.reference_url || undefined,
    designBrief: input.design_brief,
    designArchitecture: input.design_architecture,
    designOverrides: input.design_overrides,
    recordStylesheets: true,
    pendingFacts: gaps.map((gap) => gap.label),
    beforeProvision: (candidate) => {
      const verified = upload();
      if (!verified) return;
      // 在素材角色执行之前提供原件，以便按 PDF 页码和图像对象核验款号。
      const original = join(candidate.rawDir, "materials");
      cpSync(join(verified.dir, "files"), original, { recursive: true });
      enrichDossierWithMaterialMedia({
        dossier,
        sourceDirs: [original, join(verified.dir, "media"), paths.rawMediaDir],
        rawMediaDir: candidate.rawMediaDir,
      });
    },
    afterProvision: (workspacePaths) => {
      mkdirSync(workspacePaths.rawDir, { recursive: true });
      writeFileSync(
        join(workspacePaths.rawDir, "materials-draft.json"),
        JSON.stringify(input.materials, null, 2),
        "utf8"
      );
      if (supplement) {
        const stored: StoredSupplement = { generated_at: generatedAt, gaps };
        writeFileSync(join(workspacePaths.rawDir, SUPPLEMENT_MARKDOWN), supplement, "utf8");
        writeFileSync(join(workspacePaths.rawDir, SUPPLEMENT_JSON), JSON.stringify(stored, null, 2), "utf8");
      }
      if (input.upload_id) {
        claimMaterialUpload(input.upload_id, actor, join(workspacePaths.rawDir, "materials"), control?.uploadSnapshot);
      }
      if (input.intake_id) {
        try {
          archiveMaterialIntakeToWorkspace(
            input.intake_id,
            actor,
            join(workspacePaths.rawDir, "normalized"),
          );
        } catch {
          // 可读目录归档为增强留存，若暂存已过期不阻断主站开通
        }
      }
    },
  });
  return gaps.length ? { ...created, pending_facts: gaps.map((gap) => gap.label) } : created;
}

/** 交付只复制通过审批的版本，不重编工作目录。 */
export async function ejectTenantStandalone(slug: string, _options: { force?: boolean } = {}): Promise<WorkspaceSyncResult> {
  const { exportApprovedSite } = await import("./build-versions");
  return exportApprovedSite(slug);
}

/** 管理员删除指定企业站点工作区，并同步注销域名注册、清理账号授权与关联导出产物。 */
export async function deleteTenantSite(
  slug: string,
  actor: string
): Promise<DeleteSiteResult> {
  if (!SITE_SLUG_PATTERN.test(slug)) {
    throw new AdminHttpError(400, `站点标识 "${slug}" 格式不正确`);
  }
  const root = resolveWorkspaceRoot();
  const workspacesRoot = resolve(root, "workspaces");
  const paths = resolveTenantWorkspacePaths(root, slug);
  const resolvedWorkspaceDir = resolve(paths.workspaceDir);
  if (!resolvedWorkspaceDir.startsWith(workspacesRoot + sep)) {
    throw new AdminHttpError(400, "站点目录路径无效");
  }
  if (!existsSync(resolvedWorkspaceDir)) {
    throw new AdminHttpError(404, `站点 "${slug}" 不存在`);
  }
  if (process.env.SITEFORGE_DATABASE_URL && (await activeBuild(slug))) {
    throw new AdminHttpError(409, "本站仍有进行中的建站任务，请先取消或等待完成后再删除");
  }

  const executeDelete = async (): Promise<DeleteSiteResult> => {
    rmSync(resolvedWorkspaceDir, { recursive: true, force: true });
    new SiteGeneratorEngine().unregisterSiteFromFleetRegistry(
      slug,
      join(root, "apps", "platform", "data")
    );
    const removedFromAccounts = removeSiteFromAccountAssignments(slug);

    const legacyInquiriesFile = join(
      root,
      "apps",
      "platform",
      "data",
      "inquiries",
      `${slug}.jsonl`
    );
    if (existsSync(legacyInquiriesFile)) {
      rmSync(legacyInquiriesFile, { force: true });
    }

    const exportsRoot = resolve(root, "output-sites");
    const exportDir = resolve(exportsRoot, slug);
    let removedExports = false;
    if (exportDir.startsWith(exportsRoot + sep) && existsSync(exportDir)) {
      rmSync(exportDir, { recursive: true, force: true });
      removedExports = true;
    }

    return {
      slug,
      deleted: true,
      removed_from_accounts: removedFromAccounts,
      removed_exports: removedExports,
    };
  };

  if (existsSync(paths.dossierFile)) {
    return withSiteJobLock(slug, "build", actor, executeDelete);
  }
  const lock = readSiteJobLock(slug);
  if (lock.busy) {
    throw new AdminHttpError(409, "该站点正在执行任务，请稍后再试");
  }
  return executeDelete();
}

/** 仅刷新本地预览和双态模板，不将同步结果视为交付验收。 */
export async function syncTenantWorkspace(slug: string, options: { force?: boolean } = {}): Promise<WorkspaceSyncResult> {
  if (forgeCandidate(slug)) throw new AdminHttpError(409, "源码候选不能同步标准母版，请在源码设计台改版");
  const root = resolveWorkspaceRoot();
  const dossier = loadTenantDossier(slug);
  const blueprint = await readBlueprint(slug);
  pinLiveVersion(resolveTenantWorkspacePaths(root, slug));
  const result = new SiteGeneratorEngine().provisionWorkspace({
    workspaceRoot: root,
    dossier,
    blueprint,
    forceTemplateSync: options.force,
  });
  return {
    output_dir: result.paths.siteDir,
    dossier_dir: result.paths.dossierDir,
    files_count: result.exportedFiles.length,
    updated_files: result.updatedFiles,
    skipped_customized_files: result.skippedCustomizedFiles,
  };
}

/** 逆向解析参考网站结构与视觉 Token 并返回区块匹配报告。 */
export async function previewReferenceBlueprint(
  referenceUrl: string,
  access: CrawlAccess
): Promise<BlueprintClonePreview> {
  const ingestor = new IngestorEngine();
  const scraped = await meteredCrawl({
    ...access,
    tenant: "@platform",
    url: referenceUrl,
    purpose: "blueprint",
  });
  const analyzed = ingestor.analyzeHtmlToBlueprint(scraped.rawHtml, {
    sourceUrl: referencePath(scraped.url),
    cssTexts: scraped.stylesheets ?? [],
  });

  return {
    source_url: referenceUrl,
    extraction_mode: scraped.mode,
    collected_at: new Date().toISOString(),
    blueprint: analyzed.blueprint,
    insights: analyzed.insights,
    matched_blocks: analyzed.matchedBlocks,
    unmatched_sections: analyzed.unmatchedSectionsForForge,
  };
}

/** 查询指定租户站点的核验产品、目录分类与量化技术规格。 */
export function getTenantProductsPayload(slug: string): SiteProductsPayload {
  const dossier = loadTenantDossier(slug);
  return {
    site_slug: dossier.tenantId,
    locales: dossier.locales,
    default_locale: dossier.defaultLocale,
    certifications: dossier.trustSignals.certifications,
    categories: dossier.categories.map((category) => ({
      slug: category.slug,
      names: category.names,
    })),
    products: dossier.products,
  };
}

export interface SiteInquiriesFilterParams {
  keyword?: string;
  status?: string;
  locale?: string;
  page?: number;
  page_size?: number;
}

/** 汇总全站询盘按 CRM 状态分布的计数。 */
function summarizeInquiryCounts(items: SiteInquiryItem[]): InquiryCrmCounts {
  const counts: InquiryCrmCounts = {
    total: items.length,
    new: 0,
    contacted: 0,
    quoted: 0,
    won: 0,
    archived: 0,
    spam: 0,
  };
  for (const item of items) {
    const status = item.status ?? "new";
    counts[status] += 1;
  }
  return counts;
}

/** 按状态、语种与全文关键词过滤询盘列表，供列表分页与 CSV 导出共用。 */
function filterSiteInquiries(
  all: SiteInquiryItem[],
  params: Omit<SiteInquiriesFilterParams, "page" | "page_size">
): SiteInquiryItem[] {
  const statusFilter = (params.status ?? "").trim();
  const validStatus =
    statusFilter && statusFilter !== "all"
      ? InquiryStatusEnum.safeParse(statusFilter)
      : null;
  const localeFilter = (params.locale ?? "").trim();
  const kw = (params.keyword ?? "").trim().toLowerCase();

  return all.filter((item) => {
    if (validStatus?.success && (item.status ?? "new") !== validStatus.data) {
      return false;
    }
    if (localeFilter && localeFilter !== "all" && item.locale !== localeFilter) {
      return false;
    }
    if (!kw) return true;
    const bomText = (item.line_items ?? [])
      .map((line) =>
        [line.product_name, line.sku, line.specifications, line.quantity]
          .filter(Boolean)
          .join(" ")
      )
      .join(" ");
    const haystack = [
      item.full_name,
      item.email,
      item.phone,
      item.requirements,
      item.notes,
      item.owner,
      item.request_type,
      item.quantity,
      item.product_context?.product_name,
      item.product_context?.sku,
      item.product_context?.specifications,
      item.product_context?.source_page,
      bomText,
    ]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return haystack.includes(kw);
  });
}

/** 分页、多维筛选与 CRM 状态汇总查询指定站点的精确询盘记录。 */
export function listSiteInquiries(
  slug: string,
  params: SiteInquiriesFilterParams = {}
): SiteInquiryCollection {
  const all = readSiteInquiriesWithCrm(slug);
  const statusCounts = summarizeInquiryCounts(all);
  const locales = Array.from(
    new Set(all.map((item) => item.locale).filter(Boolean))
  ).sort();
  const filtered = filterSiteInquiries(all, params);

  const page =
    typeof params.page === "number" && Number.isFinite(params.page)
      ? Math.max(1, Math.trunc(params.page))
      : 1;
  const pageSize =
    typeof params.page_size === "number" && Number.isFinite(params.page_size)
      ? Math.min(100, Math.max(1, Math.trunc(params.page_size)))
      : 15;
  const start = (page - 1) * pageSize;

  return {
    list: filtered.slice(start, start + pageSize),
    total: filtered.length,
    page,
    page_size: pageSize,
    status_counts: statusCounts,
    locales,
  };
}

/** 兼容旧版调用名称的询盘查询入口。 */
export const queryTenantInquiries = listSiteInquiries;

/** 更新单条询盘的 CRM 跟进状态、备注或负责人并原子持久化至侧栏文件。 */
export function updateSiteInquiryCrm(
  slug: string,
  session: SessionProfile,
  input: InquiryUpdateRequest
): SiteInquiryItem {
  assertSiteSlug(slug);
  const existingItem = readRawInquiries(slug).find((item) => item.id === input.id);
  if (!existingItem) {
    throw new AdminHttpError(404, "未找到对应的询盘记录");
  }

  const state = readInquiryCrmState(slug);
  const prev = state[input.id];
  const nextNotes =
    input.notes !== undefined ? input.notes.trim() : prev?.notes;
  const nextOwner =
    input.owner !== undefined ? input.owner.trim() : prev?.owner;

  const updatedEntry: InquiryCrmEntry = {
    status: input.status ?? prev?.status ?? "new",
    ...(nextNotes ? { notes: nextNotes } : {}),
    ...(nextOwner ? { owner: nextOwner } : {}),
    updated_at: new Date().toISOString(),
    updated_by: session.username,
    ...(prev?.linked_faq_draft_id
      ? { linked_faq_draft_id: prev.linked_faq_draft_id }
      : {}),
  };
  state[input.id] = updatedEntry;
  writeInquiryCrmState(slug, state);

  return {
    ...existingItem,
    status: updatedEntry.status,
    ...(updatedEntry.notes ? { notes: updatedEntry.notes } : {}),
    ...(updatedEntry.owner ? { owner: updatedEntry.owner } : {}),
    updated_at: updatedEntry.updated_at,
    updated_by: updatedEntry.updated_by,
    ...(updatedEntry.linked_faq_draft_id
      ? { linked_faq_draft_id: updatedEntry.linked_faq_draft_id }
      : {}),
  };
}

/** 根据询盘上下文自动匹配或显式定位要关联的产品档案条目。 */
function resolveTargetProductForInquiry(
  dossier: EnterpriseDossier,
  inquiry: SiteInquiryItem,
  requestedSlug?: string
): EnterpriseDossier["products"][number] {
  if (dossier.products.length === 0) {
    throw new AdminHttpError(422, "该站点尚未录入产品档案，无法生成产品 FAQ 草稿");
  }
  if (requestedSlug) {
    const matched = dossier.products.find((p) => p.slug === requestedSlug);
    if (!matched) {
      throw new AdminHttpError(404, `未找到目标产品 "${requestedSlug}"`);
    }
    return matched;
  }

  const candidateSlugs = new Set<string>();
  const candidateSkus = new Set<string>();
  if (inquiry.product_context?.sku) {
    candidateSkus.add(inquiry.product_context.sku.trim().toLowerCase());
  }
  const sourcePage = inquiry.product_context?.source_page;
  if (sourcePage) {
    const seg = sourcePage.split("/").filter(Boolean).pop();
    if (seg) candidateSlugs.add(seg.toLowerCase());
  }
  for (const line of inquiry.line_items ?? []) {
    if (line.slug) candidateSlugs.add(line.slug.trim().toLowerCase());
    if (line.sku) candidateSkus.add(line.sku.trim().toLowerCase());
  }

  const byMatch = dossier.products.find(
    (p) =>
      candidateSlugs.has(p.slug.toLowerCase()) ||
      (p.sku ? candidateSkus.has(p.sku.trim().toLowerCase()) : false)
  );
  return byMatch ?? dossier.products[0];
}

/** 结合买家询盘内容与产品核验事实，生成覆盖站点全部语种的待审 FAQ 草案并关联至询盘记录。 */
export function convertInquiryToFaqDraft(
  slug: string,
  session: SessionProfile,
  input: InquiryToFaqRequest
): {
  draft_id: string;
  inquiry: SiteInquiryItem;
  proposal: FaqDraftProposalItem;
} {
  assertSiteSlug(slug);
  const dossier = loadTenantDossier(slug);
  const inquiry = readSiteInquiriesWithCrm(slug).find(
    (item) => item.id === input.id
  );
  if (!inquiry) {
    throw new AdminHttpError(404, "未找到对应的询盘记录");
  }

  const product = resolveTargetProductForInquiry(
    dossier,
    inquiry,
    input.product_slug
  );
  const buyerSnippet = inquiry.requirements
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);

  const productNameFor = (lang: string): string =>
    product.names[lang]?.trim() ||
    product.names[dossier.defaultLocale]?.trim() ||
    product.names.en?.trim() ||
    Object.values(product.names).find((v) => v.trim())?.trim() ||
    product.slug;

  const specSummaryFor = (lang: string): string => {
    const isZh = lang === "zh" || lang.startsWith("zh-");
    return product.specs
      .slice(0, 6)
      .map((spec) => {
        const label =
          spec.label[lang]?.trim() ||
          spec.label[dossier.defaultLocale]?.trim() ||
          spec.label.en?.trim() ||
          spec.key;
        return `${label}${isZh ? "：" : ": "}${spec.value}${spec.unit ? ` ${spec.unit}` : ""}`;
      })
      .join(isZh ? "；" : ", ");
  };

  const question: Record<string, string> = {};
  const answer: Record<string, string> = {};
  for (const lang of dossier.locales) {
    const prodName = productNameFor(lang);
    const specsText = specSummaryFor(lang);
    const isZh = lang === "zh" || lang.startsWith("zh-");
    const isVi = lang === "vi" || lang.startsWith("vi-");

    const customQ = input.question?.[lang]?.trim();
    const customA = input.answer?.[lang]?.trim();

    if (customQ) {
      question[lang] = customQ;
    } else if (isZh) {
      question[lang] = buyerSnippet
        ? `关于 ${prodName} 的采购与技术咨询：${buyerSnippet}`
        : `如何确认 ${prodName} 的适用规格与工程报价？`;
    } else if (isVi) {
      question[lang] = buyerSnippet
        ? `Câu hỏi mua hàng về ${prodName}: ${buyerSnippet}`
        : `Làm thế nào để xác nhận thông số và báo giá cho ${prodName}?`;
    } else {
      question[lang] = buyerSnippet
        ? `Buyer question on ${prodName}: ${buyerSnippet}`
        : `How can buyers confirm specifications and quotation details for ${prodName}?`;
    }

    if (customA) {
      answer[lang] = customA;
    } else if (isZh) {
      answer[lang] = specsText
        ? `${prodName} 核验参数包括：${specsText}。如需结合具体工况获取方案或报价，请联系 ${dossier.contact.email}。`
        : `如需确认 ${prodName} 的详细规格与交付周期，请联系工程团队邮箱 ${dossier.contact.email}。`;
    } else if (isVi) {
      answer[lang] = specsText
        ? `Thông số xác thực của ${prodName}: ${specsText}. Vui lòng liên hệ ${dossier.contact.email} để nhận báo giá chi tiết.`
        : `Vui lòng liên hệ đội ngũ kỹ thuật qua ${dossier.contact.email} để xác nhận thông số và báo giá cho ${prodName}.`;
    } else {
      answer[lang] = specsText
        ? `Verified specifications for ${prodName}: ${specsText}. Contact ${dossier.contact.email} with your project requirements for an engineering quotation.`
        : `Please contact our engineering team at ${dossier.contact.email} to confirm specifications and quotation terms for ${prodName}.`;
    }
  }

  const sourceRefs = Array.from(
    new Set([
      ...product.specs
        .map((spec) => spec.verifiedSource.trim())
        .filter(Boolean),
      `inquiry:${inquiry.id}`,
      "dossier.json#contact.email",
    ])
  );

  const newRecord: StoredFaqProposalRecord = {
    productSlug: product.slug,
    status: "draft_pending_review",
    source: "inquiry",
    inquiry_id: inquiry.id,
    groundedSourceRefs: sourceRefs,
    proposedFaq: { question, answer },
  };

  const existing = readRawFaqProposals(slug);
  const existingIdx = existing.findIndex(
    (entry) =>
      entry.status === "draft_pending_review" &&
      entry.source === "inquiry" &&
      entry.inquiry_id === inquiry.id &&
      entry.productSlug === product.slug
  );
  if (existingIdx >= 0) {
    existing[existingIdx] = newRecord;
  } else {
    existing.unshift(newRecord);
  }
  writeRawFaqProposals(slug, existing);

  const draftId = computeFaqProposalId(slug, newRecord, dossier);
  const crmState = readInquiryCrmState(slug);
  const prev = crmState[inquiry.id];
  const updatedEntry: InquiryCrmEntry = {
    status: prev?.status ?? "new",
    ...(prev?.notes ? { notes: prev.notes } : {}),
    ...(prev?.owner ? { owner: prev.owner } : {}),
    updated_at: new Date().toISOString(),
    updated_by: session.username,
    linked_faq_draft_id: draftId,
  };
  crmState[inquiry.id] = updatedEntry;
  writeInquiryCrmState(slug, crmState);

  return {
    draft_id: draftId,
    inquiry: {
      ...inquiry,
      status: updatedEntry.status,
      updated_at: updatedEntry.updated_at,
      updated_by: updatedEntry.updated_by,
      linked_faq_draft_id: draftId,
    },
    proposal: {
      ...newRecord,
      id: draftId,
    },
  };
}

/** 对 CSV 单元格执行公式注入中和与标准转义，防止表格软件执行恶意公式。 */
function escapeCsvCell(raw: string): string {
  let value = raw.replace(/\r\n/g, "\n");
  if (/^[=+\-@\t\r]/.test(value)) {
    value = `'${value}`;
  }
  if (/[",\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

/** 按筛选条件导出带 UTF-8 BOM 的站点询盘 CSV 文本。 */
export function exportSiteInquiriesCsv(
  slug: string,
  params: Omit<SiteInquiriesFilterParams, "page" | "page_size"> = {}
): string {
  const rows = filterSiteInquiries(readSiteInquiriesWithCrm(slug), params);
  const headers = [
    "询盘ID",
    "提交时间",
    "状态",
    "语种",
    "联系人",
    "邮箱",
    "电话",
    "询价类型",
    "数量",
    "关联产品",
    "SKU",
    "多型号BOM清单",
    "采购需求说明",
    "跟进负责人",
    "跟进备注",
    "关联FAQ草稿ID",
  ];
  const lines = [headers.map(escapeCsvCell).join(",")];
  for (const item of rows) {
    const bomSummary = (item.line_items ?? [])
      .map((line) =>
        [
          line.product_name,
          line.sku ? `SKU:${line.sku}` : "",
          line.quantity ? `Qty:${line.quantity}` : "",
          line.specifications ?? "",
        ]
          .filter(Boolean)
          .join(" | ")
      )
      .join(" ; ");
    const values = [
      item.id,
      item.received_at,
      item.status ?? "new",
      item.locale,
      item.full_name,
      item.email,
      item.phone,
      item.request_type ?? "",
      item.quantity ?? "",
      item.product_context?.product_name ?? "",
      item.product_context?.sku ?? "",
      bomSummary,
      item.requirements,
      item.owner ?? "",
      item.notes ?? "",
      item.linked_faq_draft_id ?? "",
    ];
    lines.push(values.map(escapeCsvCell).join(","));
  }
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

/** 保存的巡检仅代表运行时的档案与页面版本，不用于预测在线可用性。 */
function snapshotPath(slug: string) {
  return resolveTenantWorkspacePaths(resolveWorkspaceRoot(), slug)
    .maintenanceSnapshotFile;
}

/** 将 SiteOne 输出的 Hreflang 异常字符串解析为结构化诊断明细。 */
function parseBrokenHreflangItems(
  entries: ReadonlyArray<string>
): MaintenanceHreflangItem[] {
  return entries.map((raw) => {
    const arrowMatch = raw.match(
      /^(\/\S*)\s+->\s+([^:\s]+):(\S+)\s+\((.+)\)$/
    );
    if (arrowMatch) {
      return {
        route: arrowMatch[1],
        locale: arrowMatch[2],
        target: arrowMatch[3],
        detail: arrowMatch[4],
      };
    }
    const biMatch = raw.match(/^(\/\S*)\s+<->\s+(\/\S*)\s+\((.+)\)$/);
    if (biMatch) {
      return {
        route: biMatch[1],
        target: biMatch[2],
        detail: biMatch[3],
      };
    }
    const singleMatch = raw.match(/^(\/\S*)\s+\((.+)\)$/);
    if (singleMatch) {
      return {
        route: singleMatch[1],
        detail: singleMatch[2],
      };
    }
    return {
      route: raw.split(/\s+/)[0] || "/",
      detail: raw,
    };
  });
}

interface StoredMaintenanceSnapshot {
  revision: string;
  summary: Omit<MaintenanceExecutionSummary, "proposals">;
}

/** 安全读取上次保存的巡检快照文件，损坏时平稳返回 null 并提示重新巡检。 */
function readSavedMaintenanceSnapshot(
  slug: string
): StoredMaintenanceSnapshot | null {
  const file = snapshotPath(slug);
  if (!existsSync(file)) return null;
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf-8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    const obj = parsed as Record<string, unknown>;
    if (
      typeof obj.revision !== "string" ||
      !obj.summary ||
      typeof obj.summary !== "object" ||
      Array.isArray(obj.summary)
    ) {
      return null;
    }
    return {
      revision: obj.revision,
      summary: obj.summary as Omit<MaintenanceExecutionSummary, "proposals">,
    };
  } catch (error) {
    console.warn(
      `[admin-service] 站点 "${slug}" maintenance.json 解析异常，已按过期快照降级:`,
      error instanceof Error ? error.message : String(error)
    );
    return null;
  }
}

/** 查看巡检与待审草稿，无运行记录时仍可查看历史草稿。 */
export async function getMaintenanceSnapshot(
  slug: string
): Promise<MaintenanceExecutionSummary | null> {
  const path = snapshotPath(slug);
  const proposals = readFaqDraftProposals(slug);
  if (!existsSync(path) && !proposals.length) return null;
  const dossier = loadTenantDossier(slug);
  const site = await loadCompiledTenantSite(slug);
  const saved = readSavedMaintenanceSnapshot(slug);
  return {
    tenant_id: slug,
    executed_at: null,
    scanned_pages: 0,
    broken_links: 0,
    broken_hreflang_pairs: 0,
    geo_score: 0,
    blockers_count: 0,
    ...saved?.summary,
    locales: dossier.locales,
    proposals,
    snapshot_stale:
      !saved ||
      saved.revision !==
        revision([dossier, { ...site, generatedAt: undefined }]),
    drafted_faq_count: proposals.filter(
      (p) => p.status === "draft_pending_review"
    ).length,
  };
}

/** 在已持锁或内部流程中执行站点巡检并保存可操作诊断明细至 dossier/artifacts/。 */
async function runSiteMaintenanceUnlocked(
  slug: string,
  publishInfo?: { live_updated?: boolean; published_release_id?: string }
): Promise<MaintenanceExecutionSummary> {
  const root = resolveWorkspaceRoot();
  const dossier = loadTenantDossier(slug);
  const site = await loadCompiledTenantSite(slug);
  if (!site) {
    throw new AdminHttpError(404, `站点 "${slug}" 尚未编译生成`);
  }
  const paths = resolveTenantWorkspacePaths(root, slug);
  const sweep = new MaintainerEngine().runAutonomousSweep({
    site,
    dossier,
    tenantWorkspaceDir: paths.dossierDir,
  });

  const brokenLinkItems: MaintenanceBrokenLinkItem[] = sweep.brokenLinks;
  const brokenHreflangItems: MaintenanceHreflangItem[] = parseBrokenHreflangItems(
    sweep.brokenHreflangPairs
  );
  const missingCanonicals: string[] = sweep.missingCanonicals;
  const redirectSuggestions: MaintenanceRedirectItem[] =
    sweep.autoGeneratedRedirects;

  const summary: Omit<MaintenanceExecutionSummary, "proposals"> = {
    tenant_id: sweep.tenantId,
    executed_at: sweep.executedAt,
    scanned_pages: sweep.crawlSummary.scannedPages,
    broken_links: brokenLinkItems.length,
    broken_hreflang_pairs: brokenHreflangItems.length,
    geo_score: sweep.geoAudit.overallScore,
    blockers_count: sweep.geoAudit.confirmedBlockers.length,
    drafted_faq_count: sweep.draftedFaqCount,
    broken_link_items: brokenLinkItems,
    broken_hreflang_items: brokenHreflangItems,
    missing_canonicals: missingCanonicals,
    redirect_suggestions: redirectSuggestions,
    ...(publishInfo?.live_updated !== undefined
      ? { live_updated: publishInfo.live_updated }
      : {}),
    ...(publishInfo?.published_release_id
      ? { published_release_id: publishInfo.published_release_id }
      : {}),
  };

  mkdirSync(paths.artifactsDir, { recursive: true });
  writeJson(snapshotPath(slug), {
    revision: revision([dossier, { ...site, generatedAt: undefined }]),
    summary,
  });

  return {
    ...summary,
    locales: dossier.locales,
    snapshot_stale: false,
    proposals: readFaqDraftProposals(slug, dossier),
  };
}

/** 持站点写锁执行清单巡检、死链/Hreflang 诊断并刷新待审 FAQ 草案。 */
export async function executeSiteMaintenance(
  slug: string,
  actor?: string
): Promise<MaintenanceExecutionSummary> {
  return withSiteJobLock(
    slug,
    "facts",
    resolveMaintenanceActor(actor),
    () => runSiteMaintenanceUnlocked(slug)
  );
}

/** 规范化单条 FAQ 问句以便跨语种去重比对。 */
function normalizeFaqQuestion(value: unknown): string {
  return typeof value === "string"
    ? value.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ")
    : "";
}

/** 按默认语种与全部启用语种检查问题是否重复，避免非英文站点出现 undefined === undefined 误判。 */
function isDuplicateProductFaq(
  existingFaqs: EnterpriseDossier["products"][number]["faqs"],
  candidateQuestion: Record<string, string>,
  defaultLocale: string,
  locales: string[]
): boolean {
  const checkLocales = Array.from(new Set([defaultLocale, ...locales]));
  return existingFaqs.some((faq) =>
    checkLocales.some((lang) => {
      const existingText = normalizeFaqQuestion(faq.question[lang]);
      const candidateText = normalizeFaqQuestion(candidateQuestion[lang]);
      return Boolean(
        existingText && candidateText && existingText === candidateText
      );
    })
  );
}

/** 写回更新后的企业档案并经统一内容热发布管线重编上线，保留已发布文章、基础构建血缘与回滚链路。 */
async function applyApprovedFaqsAndRepublish(
  slug: string,
  dossier: EnterpriseDossier,
  actor: string
): Promise<{ live_updated: boolean; published_release_id?: string }> {
  const root = resolveWorkspaceRoot();
  const paths = resolveTenantWorkspacePaths(root, slug);
  writeJson(paths.dossierFile, dossier);
  const result = await republishLiveContentRelease(root, slug, {
    kind: "faq",
    actor,
    summary: "审核通过 FAQ 飞轮草案并同步上线",
  });
  return {
    live_updated: result.live_updated,
    ...(result.published_release_id
      ? { published_release_id: result.published_release_id }
      : {}),
  };
}

/** 合并人工编辑后的多语种问答与来源字段，返回待写入的草案快照。 */
function applyFaqEdits(
  target: StoredFaqProposalRecord,
  options?: ApproveFaqProposalOptions
): {
  question: Record<string, string>;
  answer: Record<string, string>;
  groundedSourceRefs: string[];
  edited: boolean;
} {
  const question: Record<string, string> = { ...target.proposedFaq.question };
  const answer: Record<string, string> = { ...target.proposedFaq.answer };
  let edited = Boolean(target.edited);

  if (options?.question) {
    for (const [lang, text] of Object.entries(options.question)) {
      const trimmed = text.trim();
      if (trimmed) {
        if (question[lang]?.trim() !== trimmed) edited = true;
        question[lang] = trimmed;
      }
    }
  }
  if (options?.answer) {
    for (const [lang, text] of Object.entries(options.answer)) {
      const trimmed = text.trim();
      if (trimmed) {
        if (answer[lang]?.trim() !== trimmed) edited = true;
        answer[lang] = trimmed;
      }
    }
  }
  let groundedSourceRefs = [...target.groundedSourceRefs];
  if (options?.source_ref !== undefined) {
    const trimmedRef = options.source_ref.trim();
    if (trimmedRef) {
      if (groundedSourceRefs.join(", ") !== trimmedRef) edited = true;
      groundedSourceRefs = [trimmedRef];
    }
  }

  return { question, answer, groundedSourceRefs, edited };
}

export interface ApproveFaqProposalOptions {
  question?: Record<string, string>;
  answer?: Record<string, string>;
  source_ref?: string;
  actor?: string;
}

/** 审核通过单条 FAQ 草案（支持审批前编辑），写回档案、同步上线已发布站点并刷新巡检得分。 */
export async function approveFaqProposal(
  slug: string,
  draftId: string,
  options?: ApproveFaqProposalOptions
): Promise<MaintenanceExecutionSummary> {
  const actor = resolveMaintenanceActor(options?.actor);
  return withSiteJobLock(slug, "facts", actor, async () => {
    const dossier = loadTenantDossier(slug);
    const rawProposals = readRawFaqProposals(slug);
    const index = rawProposals.findIndex(
      (item) => computeFaqProposalId(slug, item, dossier) === draftId
    );
    const target = index >= 0 ? rawProposals[index] : undefined;

    if (!target || target.source !== "inquiry") {
      const snapshot = await getMaintenanceSnapshot(slug);
      if (!snapshot || snapshot.snapshot_stale) {
        throw new AdminHttpError(409, "请先重新巡检并核对最新草稿");
      }
    }
    if (!target) {
      throw new AdminHttpError(404, "未找到对应的 FAQ 草案条目");
    }

    const product = dossier.products.find((p) => p.slug === target.productSlug);
    if (!product || target.status !== "draft_pending_review") {
      throw new AdminHttpError(409, "产品或草稿状态已变更");
    }

    const merged = applyFaqEdits(target, options);
    if (
      !merged.groundedSourceRefs.some((ref) => ref.trim()) ||
      dossier.locales.some(
        (lang) =>
          !merged.question[lang]?.trim() || !merged.answer[lang]?.trim()
      )
    ) {
      throw new AdminHttpError(422, "缺少问答来源或必要的语言版本");
    }
    if (
      isDuplicateProductFaq(
        product.faqs,
        merged.question,
        dossier.defaultLocale,
        dossier.locales
      )
    ) {
      throw new AdminHttpError(409, "该问题已存在，请重新巡检");
    }

    product.faqs.push({
      question: merged.question,
      answer: merged.answer,
      verifiedSource: merged.groundedSourceRefs.join(", "),
    });

    rawProposals[index] = {
      ...target,
      status: "approved",
      groundedSourceRefs: merged.groundedSourceRefs,
      proposedFaq: {
        question: merged.question,
        answer: merged.answer,
      },
      ...(merged.edited ? { edited: true } : {}),
    };

    const publishInfo = await applyApprovedFaqsAndRepublish(
      slug,
      dossier,
      actor
    );
    writeRawFaqProposals(slug, rawProposals);
    return runSiteMaintenanceUnlocked(slug, publishInfo);
  });
}

/** 驳回单条待审 FAQ 草案并持久化驳回时间与原因（后续巡检不会重复起草）。 */
export async function rejectFaqProposal(
  slug: string,
  draftId: string,
  reason?: string,
  actor?: string
): Promise<MaintenanceExecutionSummary> {
  const resolvedActor = resolveMaintenanceActor(actor);
  return withSiteJobLock(slug, "facts", resolvedActor, async () => {
    const dossier = loadTenantDossier(slug);
    const rawProposals = readRawFaqProposals(slug);
    const index = rawProposals.findIndex(
      (item) => computeFaqProposalId(slug, item, dossier) === draftId
    );
    const target = index >= 0 ? rawProposals[index] : undefined;
    if (!target) {
      throw new AdminHttpError(404, "未找到对应的 FAQ 草案条目");
    }
    if (target.status !== "draft_pending_review") {
      throw new AdminHttpError(409, "该草稿当前不是待审状态，无法驳回");
    }

    const trimmedReason = reason?.trim();
    rawProposals[index] = {
      ...target,
      status: "rejected",
      rejected_at: new Date().toISOString(),
      ...(trimmedReason ? { rejected_reason: trimmedReason } : {}),
    };
    writeRawFaqProposals(slug, rawProposals);

    const snapshot = await getMaintenanceSnapshot(slug);
    if (snapshot) return snapshot;
    return {
      tenant_id: slug,
      executed_at: null,
      locales: dossier.locales,
      snapshot_stale: true,
      scanned_pages: 0,
      broken_links: 0,
      broken_hreflang_pairs: 0,
      geo_score: 0,
      blockers_count: 0,
      drafted_faq_count: rawProposals.filter(
        (p) => p.status === "draft_pending_review"
      ).length,
      proposals: readFaqDraftProposals(slug, dossier),
    };
  });
}

/** 批量审批或批量驳回 FAQ 草案；批量审批仅在全部校验通过后执行一次站点重编与上线。 */
export async function batchFaqProposals(
  slug: string,
  action: "batch_approve" | "batch_reject",
  proposalIds: string[],
  reason?: string,
  actor?: string
): Promise<MaintenanceExecutionSummary> {
  const resolvedActor = resolveMaintenanceActor(actor);
  const uniqueIds = Array.from(
    new Set(proposalIds.map((id) => id.trim()).filter(Boolean))
  );
  if (uniqueIds.length === 0) {
    throw new AdminHttpError(400, "请至少选择一条草稿");
  }

  return withSiteJobLock(slug, "facts", resolvedActor, async () => {
    const dossier = loadTenantDossier(slug);
    const rawProposals = readRawFaqProposals(slug);
    const idToIndex = new Map<string, number>();
    rawProposals.forEach((item, idx) => {
      idToIndex.set(computeFaqProposalId(slug, item, dossier), idx);
    });

    const indices: number[] = [];
    for (const id of uniqueIds) {
      const idx = idToIndex.get(id);
      if (idx === undefined) {
        throw new AdminHttpError(404, "存在未找到或已过期的 FAQ 草案条目，请刷新后重试");
      }
      if (rawProposals[idx].status !== "draft_pending_review") {
        throw new AdminHttpError(409, "所选草稿包含已处理条目，请刷新后重试");
      }
      indices.push(idx);
    }

    if (action === "batch_reject") {
      const nowIso = new Date().toISOString();
      const trimmedReason = reason?.trim();
      for (const idx of indices) {
        rawProposals[idx] = {
          ...rawProposals[idx],
          status: "rejected",
          rejected_at: nowIso,
          ...(trimmedReason ? { rejected_reason: trimmedReason } : {}),
        };
      }
      writeRawFaqProposals(slug, rawProposals);
      const snapshot = await getMaintenanceSnapshot(slug);
      if (snapshot) return snapshot;
      return {
        tenant_id: slug,
        executed_at: null,
        locales: dossier.locales,
        snapshot_stale: true,
        scanned_pages: 0,
        broken_links: 0,
        broken_hreflang_pairs: 0,
        geo_score: 0,
        blockers_count: 0,
        drafted_faq_count: rawProposals.filter(
          (p) => p.status === "draft_pending_review"
        ).length,
        proposals: readFaqDraftProposals(slug, dossier),
      };
    }

    // batch_approve: 若包含自动巡检草稿，需确保巡检快照未过期
    if (indices.some((idx) => rawProposals[idx].source !== "inquiry")) {
      const snapshot = await getMaintenanceSnapshot(slug);
      if (!snapshot || snapshot.snapshot_stale) {
        throw new AdminHttpError(409, "请先重新巡检并核对最新草稿");
      }
    }

    // 预校验全部选中条目，任一不合法时整体中止不产生半写入
    const plannedAdditions: Array<{
      index: number;
      product: EnterpriseDossier["products"][number];
      target: StoredFaqProposalRecord;
    }> = [];
    const stagedQuestionsByProduct = new Map<
      string,
      EnterpriseDossier["products"][number]["faqs"]
    >();

    for (const idx of indices) {
      const target = rawProposals[idx];
      const product = dossier.products.find(
        (p) => p.slug === target.productSlug
      );
      if (!product) {
        throw new AdminHttpError(409, `草稿关联产品 "${target.productSlug}" 不存在`);
      }
      if (
        !target.groundedSourceRefs.some((ref) => ref.trim()) ||
        dossier.locales.some(
          (lang) =>
            !target.proposedFaq.question[lang]?.trim() ||
            !target.proposedFaq.answer[lang]?.trim()
        )
      ) {
        throw new AdminHttpError(422, "所选草稿缺少问答来源或必要的语言版本");
      }

      const combinedFaqs = [
        ...product.faqs,
        ...(stagedQuestionsByProduct.get(product.slug) ?? []),
      ];
      if (
        isDuplicateProductFaq(
          combinedFaqs,
          target.proposedFaq.question,
          dossier.defaultLocale,
          dossier.locales
        )
      ) {
        throw new AdminHttpError(409, "所选草稿存在重复问题，请刷新后核对");
      }

      const entry = {
        question: target.proposedFaq.question,
        answer: target.proposedFaq.answer,
        verifiedSource: target.groundedSourceRefs.join(", "),
      };
      stagedQuestionsByProduct.set(product.slug, [
        ...(stagedQuestionsByProduct.get(product.slug) ?? []),
        entry,
      ]);
      plannedAdditions.push({ index: idx, product, target });
    }

    for (const item of plannedAdditions) {
      item.product.faqs.push({
        question: item.target.proposedFaq.question,
        answer: item.target.proposedFaq.answer,
        verifiedSource: item.target.groundedSourceRefs.join(", "),
      });
      rawProposals[item.index] = {
        ...item.target,
        status: "approved",
      };
    }

    const publishInfo = await applyApprovedFaqsAndRepublish(
      slug,
      dossier,
      resolvedActor
    );
    writeRawFaqProposals(slug, rawProposals);
    return runSiteMaintenanceUnlocked(slug, publishInfo);
  });
}

/** 统一分发维护飞轮 FAQ 草案变更操作（单条审批/编辑、驳回、批量审批/驳回）。 */
export async function handleMaintenanceAction(
  slug: string,
  action: MaintenanceAction,
  actor?: string
): Promise<MaintenanceExecutionSummary> {
  if ("proposal_ids" in action) {
    return batchFaqProposals(
      slug,
      action.action,
      action.proposal_ids,
      action.reason,
      actor
    );
  }
  if (action.action === "reject") {
    const draftId = (action.proposal_id ?? action.draft_id)!.trim();
    return rejectFaqProposal(slug, draftId, action.reason, actor);
  }
  const draftId = (action.proposal_id ?? action.draft_id)!.trim();
  return approveFaqProposal(slug, draftId, {
    question: action.question,
    answer: action.answer,
    source_ref: action.source_ref,
    actor,
  });
}
