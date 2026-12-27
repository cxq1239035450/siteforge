/**
 * @file 企业画像：汇总站点事实档案、证据覆盖、当前版式配色与最近一次建站过程，并提供按画像重新跑七类职责的入口。
 */
import { existsSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import {
  StorefrontSelectionSchema,
  type EnterpriseProfile,
  type SessionProfile,
  type SiteBuildRun,
  type StorefrontSelectionChoice,
  type TemplateBlueprint,
} from "@siteforge/contracts";
import { detectDossierIndustry, readWorkspaceBlueprint, resolveTenantWorkspacePaths } from "@siteforge/generator";
import { buildFiles, candidateRevision, sourceRevision } from "./build-files";
import { visibleBuild } from "./build-versions";
import { AdminHttpError, resolveWorkspaceRoot } from "./admin-auth";
import { loadTenantDossier, readBlueprint, readPendingFacts, readPendingGaps } from "./admin-service";
import { enrichDossierWithMaterialMedia } from "./material-media";
import type { BuildControl } from "./build-journal";
import { readSiteBuildRun, runSiteBuild } from "./site-build-orchestrator";
import { readSiteJobLock, withSiteJobLock } from "./site-job-lock";
import { computeCompleteness, listProfileProducts } from "./site-profile-facts";
import { applyLongTermPreferences } from "./tenant-preferences";
import { readPersistedWebDesignerBrief } from "./web-designer-agent";

export const STOREFRONT_PLAN_FILE = "storefront-plan.json";

/** storefront-plan.json 中画像页与对话优化需要的字段。 */
export interface StoredPlanSummary {
  selection?: StorefrontSelectionChoice;
  planning?: string;
  engine?: string;
  layoutEditable?: boolean;
}

/** 读取最近一次规划回执；文件缺失或损坏时返回 undefined。 */
export function readStoredPlan(artifactsDir: string): StoredPlanSummary | undefined {
  const file = join(artifactsDir, STOREFRONT_PLAN_FILE);
  if (!existsSync(file)) return undefined;
  try {
    const raw = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
    const selection = StorefrontSelectionSchema.safeParse(raw.selection);
    return {
      ...(selection.success ? { selection: selection.data } : {}),
      ...(typeof raw.planning === "string" ? { planning: raw.planning } : {}),
      ...(typeof raw.engine === "string" ? { engine: raw.engine } : {}),
      ...(typeof raw.layoutEditable === "boolean" ? { layoutEditable: raw.layoutEditable } : {}),
    };
  } catch {
    return undefined;
  }
}

/** 参考站蓝图的区块顺序受授权约束，只有平台模板蓝图允许重新排版。 */
export function isLayoutEditable(blueprint: TemplateBlueprint) {
  return !blueprint.sourceUrl && !blueprint.reference;
}

/** 当前实际生效的版式选择：首屏与卡片以设计令牌为准，其余沿用最近一次规划回执。 */
export function currentSelection(blueprint: TemplateBlueprint, stored?: StoredPlanSummary): StorefrontSelectionChoice {
  const tokens = blueprint.designTokens;
  return {
    journey: stored?.selection?.journey ?? "collections",
    layout: stored?.selection?.layout ?? tokens.storefrontLayout ?? "standard",
    hero: tokens.heroVariant,
    cards: tokens.cardStyle,
    detail: stored?.selection?.detail ?? "evidence",
    question: stored?.selection?.question ?? "features",
    proof: stored?.selection?.proof ?? "facilities",
  };
}

/** 画像和对话都从最新且仍能复验的设计起步。过期、损坏的候选不得成为下一次调整的输入。 */
export async function readEditorDesign(slug: string) {
  const root = resolveWorkspaceRoot();
  const paths = resolveTenantWorkspacePaths(root, slug);
  const run = readSiteBuildRun(root, slug);
  if (run && (run.mode === "replan" || run.mode === "optimize") && run.slug === slug && run.input_hash === sourceRevision(paths)) {
    const { candidate, result } = buildFiles(root, slug, run.run_id);
    if (existsSync(candidate.siteCompiledJsonFile) && existsSync(result) &&
        run.candidate_hash === candidateRevision(candidate)) {
      const blueprint = readWorkspaceBlueprint(candidate);
      if (blueprint) return { blueprint, stored: readStoredPlan(candidate.artifactsDir), candidateId: run.run_id };
    }
  }
  return { blueprint: await readBlueprint(slug), stored: readStoredPlan(paths.artifactsDir), candidateId: undefined };
}

/** 组装企业画像，数量统计与建站记录 AGT-01/AGT-03 的口径一致。 */
export async function buildEnterpriseProfile(slug: string, session: SessionProfile): Promise<EnterpriseProfile> {
  const root = resolveWorkspaceRoot();
  const dossier = loadTenantDossier(slug);
  const { blueprint, stored, candidateId } = await readEditorDesign(slug);
  const lock = readSiteJobLock(slug);
  const run: SiteBuildRun | undefined = readSiteBuildRun(root, slug);
  const real = (path?: string) => Boolean(path && !path.endsWith(".svg"));
  const specs = dossier.products.flatMap((p) => p.specs);
  const sources = new Map<string, number>();
  for (const spec of specs) {
    const doc = spec.verifiedSource?.split("#")[0].trim();
    if (doc) sources.set(basename(doc), (sources.get(basename(doc)) ?? 0) + 1);
  }
  const tokens = blueprint.designTokens;
  const gaps = readPendingGaps(slug);
  return {
    slug,
    company: {
      legal_name: dossier.legalName,
      brand_name: dossier.brandName.zh ?? dossier.brandName[dossier.defaultLocale] ?? dossier.legalName,
      domain: dossier.domain,
      industry: dossier.industry ?? detectDossierIndustry(dossier),
      locales: dossier.locales,
      default_locale: dossier.defaultLocale,
      email: dossier.contact.email,
      phone: dossier.contact.phone,
      addresses: dossier.contact.addresses.length,
    },
    counts: {
      products: dossier.products.length,
      categories: dossier.categories.length,
      specs_total: specs.length,
      sourced_specs: specs.filter((s) => s.verifiedSource?.trim()).length,
      products_with_photos: dossier.products.filter((p) => p.mediaAssets.some((m) => real(m.path))).length,
      factory_photos: (dossier.factoryMedia ?? []).filter((m) => real(m.path)).length,
      hero_photo: real(dossier.heroMedia?.path),
      certifications: dossier.trustSignals.certifications.length,
      faqs: dossier.products.reduce((sum, p) => sum + p.faqs.length, 0),
    },
    spec_sources: [...sources].map(([source, count]) => ({ source, count })).sort((a, b) => b.count - a.count),
    pending_facts: gaps.map((gap) => gap.label),
    completeness: computeCompleteness(dossier, gaps),
    products: listProfileProducts(dossier, gaps),
    design: {
      candidate_run_id: candidateId,
      selection: stored?.selection ? currentSelection(blueprint, stored) : null,
      primary_color: tokens.primaryColor,
      accent_color: tokens.accentColor,
      hero_variant: tokens.heroVariant,
      card_style: tokens.cardStyle,
      ...(tokens.surfaceMood ? { surface_mood: tokens.surfaceMood } : {}),
      ...(tokens.density ? { density: tokens.density } : {}),
      ...(tokens.sectionRhythm ? { section_rhythm: tokens.sectionRhythm } : {}),
      ...(tokens.buttonStyle ? { button_style: tokens.buttonStyle } : {}),
      ...(tokens.mediaFrame ? { media_frame: tokens.mediaFrame } : {}),
      ...(tokens.typographyMood ? { typography_mood: tokens.typographyMood } : {}),
      ...(stored?.planning ? { planning: stored.planning } : {}),
      ...(stored?.engine ? { engine: stored.engine } : {}),
      layout_editable: isLayoutEditable(blueprint),
    },
    build_run: run ? visibleBuild(run, session.role === "admin") : null,
    lock: session.role === "admin" ? lock : { ...lock, actor: undefined },
    can_manage: session.role === "admin",
  };
}

/** 对照存储蓝图复查路由、区块及授权来源。不自动重新访问外部参考网址。 */
function inspectStoredTemplate(blueprint: TemplateBlueprint) {
  const layouts = blueprint.pageLayouts;
  const routes = new Set(layouts.map(layout => layout.routePattern));
  if (!layouts.length || !layouts.some(layout => layout.pageType === "home") ||
      routes.size !== layouts.length || layouts.some(layout => !layout.sections.length)) {
    throw new AdminHttpError(409, "存储蓝图存在重复路由或空白页面，请核验参考结构");
  }
  const sections = layouts.reduce((total, layout) => total + layout.sections.length, 0);
  const reference = !isLayoutEditable(blueprint);
  return {
    blueprint,
    summary: (reference ? "沿用已存参考站蓝图，保留授权结构" : "核验本地模板蓝图，未指定外部参考页") +
      "，" + layouts.length + " 类页面、" + sections + " 个区块",
    outputs: { reference_mode: reference ? "stored-reference" : "local-template", sections,
      route_patterns: routes.size, external_requests: 0 },
  };
}

/** 按当前画像重新跑完整 6-Agent 并行流水线：保留已落盘的设计师架构与长期偏好，重新提取素材、精修文案并复审。 */
export async function rebuildSiteFromProfile(slug: string, actor: string, control?: BuildControl): Promise<SiteBuildRun> {
  return withSiteJobLock(slug, "build", actor, async () => {
    const root = resolveWorkspaceRoot();
    const paths = resolveTenantWorkspacePaths(root, slug);
    const dossier = loadTenantDossier(slug);
    const stored = await readBlueprint(slug);
    const persistedArchitecture = isLayoutEditable(stored)
      ? readPersistedWebDesignerBrief(paths.artifactsDir)
      : undefined;
    applyLongTermPreferences(paths.dossierDir, stored.designTokens, stored);
    const { run } = await runSiteBuild({
      workspaceRoot: root,
      slug,
      mode: "replan", control: { ...control, actor },
      source: "admin",
      dossier,
      pendingFacts: readPendingFacts(slug),
      ...(persistedArchitecture ? { designArchitecture: persistedArchitecture } : {}),
      designOverrides: { primaryColor: stored.designTokens.primaryColor, accentColor: stored.designTokens.accentColor },
      planning: { applyPlannedLayout: true },
      collectReference: async () => inspectStoredTemplate(stored),
      curateMedia: (candidate) => {
        enrichDossierWithMaterialMedia({
          dossier,
          sourceDirs: [join(paths.rawDir, "materials"), paths.rawMediaDir],
          rawMediaDir: candidate.rawMediaDir,
        });
      },
    });
    return run;
  });
}
