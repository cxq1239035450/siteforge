import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import {
  EnterpriseDossierSchema,
  MaterialsDraftSchema,
  type AdminDashboardSummary,
  type BlueprintClonePreview,
  type CreateSiteFromDossierInput,
  type CreateSiteFromMaterialsInput,
  type EnterpriseDossier,
  type FaqDraftProposalItem,
  type MaintenanceExecutionSummary,
  type SessionProfile,
  type SiteInquiryCollection,
  type SiteInquiryItem,
  type SiteProductsPayload,
  type SiteSupplementPayload,
  type TenantSiteItem,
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
  resolveTenantWorkspacePaths,
  readWorkspaceBlueprint,
  type TenantWorkspacePaths,
} from "@siteforge/generator";
import { SeoGeoAuditor } from "@siteforge/seo-geo";
import { MaintainerEngine } from "@siteforge/maintainer";
import { AdminHttpError, resolveWorkspaceRoot } from "./admin-auth";
import { listAllTenantIds, loadCompiledTenantSite } from "./tenant-store";
import { claimMaterialUpload, inspectMaterialUpload, inspectQueuedUpload } from "./material-uploads";
import { archiveMaterialIntakeToWorkspace } from "./material-intake-workspace";
import { enrichDossierWithMaterialMedia } from "./material-media";
import { readStoredSkillQuality } from "./site-designer-skill";
import type { BuildControl } from "./build-journal";
import { deployment, pinLiveVersion } from "./release-store";
import { readSiteBuildRun, runSiteBuild } from "./site-build-orchestrator";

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

/** 读取指定站点工作区 dossier/inquiries/inquiries.jsonl 中的全部询盘记录。 */
function readRawInquiries(slug: string): SiteInquiryItem[] {
  const root = resolveWorkspaceRoot();
  const paths = resolveTenantWorkspacePaths(root, slug);
  const candidates = [
    paths.inquiriesFile,
    join(root, "apps", "platform", "data", "inquiries", `${slug}.jsonl`),
    join(process.cwd(), "data", "inquiries", `${slug}.jsonl`),
  ];
  for (const file of candidates) {
    if (!existsSync(file)) continue;
    const lines = readFileSync(file, "utf-8")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    return lines
      .map((line, index) => {
        const parsed = JSON.parse(line) as Record<string, string>;
        return {
          id: `${slug}-inq-${index + 1}`,
          tenant_id: parsed.tenantId || slug,
          locale: parsed.locale || "en",
          full_name: parsed.fullName || "-",
          email: parsed.email || "",
          phone: parsed.phone || "",
          requirements: [parsed.productName, parsed.sku, parsed.specifications, parsed.sourcePage, parsed.requirements].filter(Boolean).join("\n"),
          received_at: parsed.receivedAt || new Date(0).toISOString(),
        };
      })
      .reverse();
  }
  return [];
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

/** 读取草稿并兼容历史上未保存 ID 的文件。 */
function readFaqDraftProposals(slug: string): FaqDraftProposalItem[] {
  const root = resolveWorkspaceRoot();
  const draftPath = resolveTenantWorkspacePaths(root, slug).draftProposalsFile;
  if (!existsSync(draftPath)) return [];
  try {
    const parsed = JSON.parse(readFileSync(draftPath, "utf-8")) as {
      proposals?: FaqDraftProposalItem[];
    };
    const dossier = loadTenantDossier(slug);
    return (parsed.proposals ?? []).map((item) => ({
      ...item,
      id: revision([
        slug,
        item.productSlug,
        item.proposedFaq,
        item.groundedSourceRefs,
        dossier,
      ]),
    }));
  } catch {
    return [];
  }
}

/** 按当前登录账号的租户授权过滤可见站点列表并汇总双分区工作区状态。 */
export async function listAuthorizedSites(
  session: SessionProfile
): Promise<TenantSiteItem[]> {
  const root = resolveWorkspaceRoot();
  const auditor = new SeoGeoAuditor();
  const allIds = listAllTenantIds();
  const allowedIds =
    session.role === "admin"
      ? allIds
      : allIds.filter((id) => session.assigned_sites.includes(id));

  const items: TenantSiteItem[] = [];
  for (const slug of allowedIds) {
    const site = await loadCompiledTenantSite(slug);
    if (!site) continue;
    const dossier = loadTenantDossier(slug);
    const paths = resolveTenantWorkspacePaths(root, slug);
    const audit = auditor.auditCompiledSite(site);
    const inquiries = readRawInquiries(slug);
    const standaloneReady = existsSync(join(paths.siteDir, "package.json"));
    const customizedCount = standaloneReady
      ? inspectCustomizedSiteFiles(paths.siteDir).length
      : 0;
    const supplement = readStoredSupplement(paths);
    const skillQuality = readStoredSkillQuality(paths.artifactsDir);
    const buildRun = readSiteBuildRun(root, slug);
    const published = deployment(paths);

    items.push({
      slug,
      name:
        site.brandName.zh ??
        site.brandName[site.defaultLocale] ??
        dossier.legalName,
      legal_name: dossier.legalName,
      domain: site.domain,
      preview_url: `/sites/${slug}/${site.defaultLocale}`,
      locales: site.locales,
      default_locale: site.defaultLocale,
      status: existsSync(paths.siteCompiledJsonFile) ? "compiled" : "draft",
      delivery_mode: standaloneReady ? "dual-ready" : "fleet-hosted",
      workspace_dir: `workspaces/${slug}`,
      customized_files_count: customizedCount,
      pages_count: site.pages.length,
      products_count: dossier.products.length,
      inquiries_count: inquiries.length,
      geo_score: audit.overallScore,
      updated_at: site.generatedAt,
      ...(supplement
        ? { pending_facts: supplement.gaps.map((gap) => gap.label) }
        : {}),
      ...(skillQuality ? { skill_quality: skillQuality } : {}),
      published: published ? !!published.active : existsSync(paths.siteCompiledJsonFile),
      ...(buildRun?.candidate_hash && buildRun.run_id !== published?.active?.id ? { candidate_id: buildRun.run_id } : {}),
      ...(buildRun ? { build_outcome: buildRun.outcome } : {}),
    });
  }
  return items;
}

/** 构建当前账号授权范围内的管理总览统计数据。 */
export async function buildAdminDashboard(
  session: SessionProfile
): Promise<AdminDashboardSummary> {
  const sites = await listAuthorizedSites(session);
  const pagesTotal = sites.reduce((sum, s) => sum + s.pages_count, 0);
  const productsTotal = sites.reduce((sum, s) => sum + s.products_count, 0);
  const inquiriesTotal = sites.reduce((sum, s) => sum + s.inquiries_count, 0);
  const avgGeo =
    sites.length > 0
      ? Math.round(
          sites.reduce((sum, s) => sum + s.geo_score, 0) / sites.length
        )
      : 0;
  const pendingDrafts = sites.reduce(
    (sum, s) =>
      sum +
      readFaqDraftProposals(s.slug).filter(
        (d) => d.status === "draft_pending_review"
      ).length,
    0
  );

  return {
    sites_total: sites.length,
    pages_total: pagesTotal,
    products_total: productsTotal,
    inquiries_total: inquiriesTotal,
    average_geo_score: avgGeo,
    pending_faq_drafts: pendingDrafts,
    sites,
  };
}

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
    afterProvision: (paths) => {
      writeFileSync(paths.intakeFile, input.initial_specs_markdown, "utf8");
    },
  });
}

/** 抓取参考页（可选）、生成蓝图并交由建站总控按七类职责开通工作区，两种建站入口共用此流程。 */
async function provisionTenantSite(options: {
  control?: BuildControl;
  slug: string;
  dossier: EnterpriseDossier;
  access?: CrawlAccess;
  referenceUrl?: string;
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
    collectReference: async () => {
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
      const overrides = options.designOverrides;
      if (overrides?.primaryColor) blueprint.designTokens.primaryColor = overrides.primaryColor;
      if (overrides?.accentColor) blueprint.designTokens.accentColor = overrides.accentColor;
      return {
        blueprint,
        record: origin, skipped: !origin,
        summary: origin
          ? `采集参考页 ${origin.url}（${origin.engine ?? origin.mode}），外链样式 ${referenceCss.length} 份`
          : "未提供参考页，使用平台基础模板",
        outputs: origin ? { reference_mode: origin.mode, stylesheets: referenceCss.length } : {},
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

/** 仅刷新本地预览和双态模板，不将同步结果视为交付验收。 */
export async function syncTenantWorkspace(slug: string, options: { force?: boolean } = {}): Promise<WorkspaceSyncResult> {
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

/** 查询指定租户站点的核验产品与量化技术规格。 */
export function getTenantProductsPayload(slug: string): SiteProductsPayload {
  const dossier = loadTenantDossier(slug);
  return {
    site_slug: dossier.tenantId,
    locales: dossier.locales,
    certifications: dossier.trustSignals.certifications,
    products: dossier.products,
  };
}

/** 分页与关键词检索指定站点的精确询盘记录。 */
export function queryTenantInquiries(
  slug: string,
  params: { keyword?: string; page?: number; page_size?: number }
): SiteInquiryCollection {
  const all = readRawInquiries(slug);
  const kw = (params.keyword ?? "").trim().toLowerCase();
  const filtered = kw
    ? all.filter((item) =>
        `${item.full_name} ${item.email} ${item.phone} ${item.requirements}`
          .toLowerCase()
          .includes(kw)
      )
    : all;

  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, params.page_size ?? 15));
  const start = (page - 1) * pageSize;

  return {
    list: filtered.slice(start, start + pageSize),
    total: filtered.length,
    page,
    page_size: pageSize,
  };
}

/** 保存的巡检仅代表运行时的档案与页面版本，不用于预测在线可用性。 */
function snapshotPath(slug: string) {
  return resolveTenantWorkspacePaths(resolveWorkspaceRoot(), slug)
    .maintenanceSnapshotFile;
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
  const saved = existsSync(path)
    ? (JSON.parse(readFileSync(path, "utf8")) as {
        revision: string;
        summary: Omit<MaintenanceExecutionSummary, "proposals">;
      })
    : null;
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

/** 执行站点清单巡检并保存当前版本的结果到 dossier/artifacts/。 */
export async function executeSiteMaintenance(
  slug: string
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

  const summary = {
    tenant_id: sweep.tenantId,
    executed_at: sweep.executedAt,
    scanned_pages: sweep.crawlSummary.scannedPages,
    broken_links: sweep.crawlSummary.brokenLinks.length,
    broken_hreflang_pairs: sweep.crawlSummary.brokenHreflangPairs.length,
    geo_score: sweep.geoAudit.overallScore,
    blockers_count: sweep.geoAudit.confirmedBlockers.length,
    drafted_faq_count: sweep.draftedFaqCount,
  };
  mkdirSync(paths.artifactsDir, { recursive: true });
  writeFileSync(
    snapshotPath(slug),
    JSON.stringify({
      revision: revision([dossier, { ...site, generatedAt: undefined }]),
      summary,
    }),
    "utf8"
  );
  return {
    ...summary,
    locales: dossier.locales,
    proposals: readFaqDraftProposals(slug),
  };
}

/** 审核通过单条 FAQ 草案，写回 dossier/dossier.json 并按受管哈希安全刷新工作区 site/。 */
export async function approveFaqProposal(
  slug: string,
  draftId: string
): Promise<MaintenanceExecutionSummary> {
  const root = resolveWorkspaceRoot();
  const blueprint = await readBlueprint(slug);
  const snapshot = await getMaintenanceSnapshot(slug);
  if (!snapshot || snapshot.snapshot_stale)
    throw new AdminHttpError(409, "请先重新巡检并核对最新草稿");
  const proposals = readFaqDraftProposals(slug);
  const index = proposals.findIndex((p) => p.id === draftId);
  const target = proposals[index];
  if (!target) {
    throw new AdminHttpError(404, "未找到对应的 FAQ 草案条目");
  }

  const dossier = loadTenantDossier(slug);
  const product = dossier.products.find((p) => p.slug === target.productSlug);
  if (!product || target.status !== "draft_pending_review") {
    throw new AdminHttpError(409, "产品或草稿状态已变更");
  }
  if (
    !target.groundedSourceRefs.some((ref) => ref.trim()) ||
    dossier.locales.some(
      (lang) =>
        !target.proposedFaq.question[lang]?.trim() ||
        !target.proposedFaq.answer[lang]?.trim()
    )
  ) {
    throw new AdminHttpError(422, "缺少问答来源或必要的语言版本");
  }
  if (
    product.faqs.some((f) => f.question.en === target.proposedFaq.question.en)
  ) {
    throw new AdminHttpError(409, "该问题已存在，请重新巡检");
  }
  product.faqs.push({
    question: target.proposedFaq.question,
    answer: target.proposedFaq.answer,
    verifiedSource: target.groundedSourceRefs.join(", "),
  });

  pinLiveVersion(resolveTenantWorkspacePaths(root, slug));
  const { paths } = new SiteGeneratorEngine().provisionWorkspace({
    workspaceRoot: root,
    dossier,
    blueprint,
  });

  proposals[index] = { ...target, status: "approved" };
  mkdirSync(paths.draftsDir, { recursive: true });
  writeFileSync(
    paths.draftProposalsFile,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        policy: "draft-pr-review",
        proposals,
      },
      null,
      2
    ),
    "utf-8"
  );

  return executeSiteMaintenance(slug);
}
