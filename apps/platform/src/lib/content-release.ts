/**
 * @file 统一内容热发布血缘与安全重编上线引擎
 * @description 统一管理 FAQ 审批、自主文章发布与 SEO/GEO 自动修复的线上热发布血缘（content-release.json），
 * 向下兼容历史 faq-release.json，并在重编线上版本时严格隔离未发布的设计台草稿。
 */
import { randomUUID } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import {
  ContentReleaseMetaSchema,
  EnterpriseDossierSchema,
  TemplateBlueprintSchema,
  type CompiledTenantSite,
  type ContentReleaseKind,
  type ContentReleaseMeta,
  type TemplateBlueprint,
} from "@siteforge/contracts";
import {
  SiteGeneratorEngine,
  readWorkspaceArticles,
  readWorkspaceBlueprint,
  resolveTenantWorkspacePaths,
} from "@siteforge/generator";
import { IngestorEngine } from "@siteforge/ingestor";
import { AdminHttpError } from "./admin-auth";
import { buildFiles, writeJson } from "./build-files";
import {
  deployment,
  liveDirectory,
  pinLiveVersion,
  promoteVersion,
} from "./release-store";
import { assertLiveConfiguration, guardLiveRelease } from "./live-check";

/** 新版统一内容热发布血缘元数据文件名。 */
export const CONTENT_RELEASE_META_FILE = "content-release.json";

/** 历史 FAQ 热发布血缘元数据文件名（向下兼容只读回退）。 */
export const LEGACY_FAQ_RELEASE_META_FILE = "faq-release.json";

/** 内容热发布随不可变版本一并封存的线上蓝图快照文件名，确保后续文章/FAQ 热发布不会回退已应用的 SEO 覆写。 */
export const CONTENT_RELEASE_BLUEPRINT_FILE = "content-blueprint.json";

const SAFE_SLUG_RE = /^[a-z0-9-]+$/;

/** 安全读取并校验单个血缘元数据文件。 */
function parseReleaseMetaFile(
  filePath: string,
  defaultKind: ContentReleaseKind
): ContentReleaseMeta | null {
  try {
    const raw: unknown = JSON.parse(readFileSync(filePath, "utf-8"));
    const parsed = ContentReleaseMetaSchema.safeParse(raw);
    if (!parsed.success) return null;
    return {
      ...parsed.data,
      kind: parsed.data.kind ?? defaultKind,
    };
  } catch {
    return null;
  }
}

/** 读取指定发布目录的内容热发布血缘元数据（优先 content-release.json，向下兼容 faq-release.json）。 */
export function readContentReleaseMeta(
  releaseDir: string
): ContentReleaseMeta | null {
  if (!releaseDir) return null;
  const contentMetaFile = join(releaseDir, CONTENT_RELEASE_META_FILE);
  if (existsSync(contentMetaFile)) {
    return parseReleaseMetaFile(contentMetaFile, "content");
  }
  const legacyFaqFile = join(releaseDir, LEGACY_FAQ_RELEASE_META_FILE);
  if (existsSync(legacyFaqFile)) {
    return parseReleaseMetaFile(legacyFaqFile, "faq");
  }
  return null;
}

/** 追溯当前线上正式版本对应的已验收基础建站候选 ID，保障链式内容热发布始终保留导出与蓝图溯源。 */
export function resolveBaseBuildId(
  root: string,
  slug: string,
  activeReleaseId: string,
  liveDir: string
): string | null {
  if (!activeReleaseId || !SAFE_SLUG_RE.test(slug)) return null;
  try {
    if (existsSync(buildFiles(root, slug, activeReleaseId).result)) {
      return activeReleaseId;
    }
  } catch {
    // 非标准 UUID 或构建记录不存在时，继续通过内容发布血缘文件回溯基础构建 ID
  }
  if (!liveDir) return null;
  const meta = readContentReleaseMeta(liveDir);
  if (meta && meta.release_id === activeReleaseId) {
    return meta.base_build_id;
  }
  return null;
}

/** 安全读取指定发布目录内随内容热发布封存的不可变蓝图快照。 */
function readContentReleaseBlueprint(
  releaseDir: string
): TemplateBlueprint | null {
  if (!releaseDir) return null;
  const blueprintFile = join(releaseDir, CONTENT_RELEASE_BLUEPRINT_FILE);
  if (!existsSync(blueprintFile)) return null;
  try {
    const raw: unknown = JSON.parse(readFileSync(blueprintFile, "utf-8"));
    const parsed = TemplateBlueprintSchema.safeParse(raw);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** 解析线上热发布应使用的蓝图：已发布站点优先读取当前版本封存蓝图或基础建站候选蓝图，严防未发布设计台草稿泄漏到线上。 */
export function resolveLiveReleaseBlueprint(
  root: string,
  slug: string
): TemplateBlueprint {
  const paths = resolveTenantWorkspacePaths(root, slug);
  let state: ReturnType<typeof deployment>;
  let liveDir: string | null = null;
  try {
    state = deployment(paths);
    liveDir = liveDirectory(root, slug);
  } catch {
    state = undefined;
    liveDir = null;
  }

  if (state?.active && !state.active.legacy && liveDir) {
    const releaseBp = readContentReleaseBlueprint(liveDir);
    if (releaseBp) return releaseBp;

    const baseBuildId = resolveBaseBuildId(root, slug, state.active.id, liveDir);
    if (baseBuildId) {
      try {
        const candidateBp = readWorkspaceBlueprint(
          buildFiles(root, slug, baseBuildId).candidate
        );
        if (candidateBp) return candidateBp;
      } catch {
        // 候选蓝图缺失或异常时平稳回退至工作区当前蓝图
      }
    }
  }

  const workspaceBp = readWorkspaceBlueprint(paths);
  if (workspaceBp) return workspaceBp;

  return new IngestorEngine().analyzeHtmlToBlueprint("", {
    templateId: "b2b-industrial-payload-v2",
  }).blueprint;
}

/** 统一内容热发布执行参数（调用方必须已持有 withSiteJobLock）。 */
export interface RepublishContentOptions {
  kind: ContentReleaseKind;
  actor: string;
  summary?: string;
  entityIds?: string[];
  blueprintMutator?: (blueprint: TemplateBlueprint) => TemplateBlueprint;
}

/** 统一内容热发布执行结果。 */
export interface RepublishContentResult {
  live_updated: boolean;
  published_release_id?: string;
  site: CompiledTenantSite;
}

/**
 * 重编站点并按需原子推进线上不可变发布版本（调用方必须持有 withSiteJobLock）。
 * - 读取最新 dossier.json、已发布文章集合与线上安全蓝图（隔离未发布设计台草稿）；
 * - 刷新工作区 site/ 编译清单、sitemap.xml 与 robots.txt（不覆盖未发布设计台 design.json/structure.json）；
 * - 若站点当前已有正式上线版本，原子晋升新不可变版本并写入 content-release.json 血缘元数据。
 */
export async function republishLiveContentRelease(
  root: string,
  slug: string,
  options: RepublishContentOptions
): Promise<RepublishContentResult> {
  if (!SAFE_SLUG_RE.test(slug)) {
    throw new AdminHttpError(404, `站点 "${slug}" 不存在`);
  }
  const paths = resolveTenantWorkspacePaths(root, slug);
  if (!existsSync(paths.dossierFile)) {
    throw new AdminHttpError(404, `站点 "${slug}" 的企业事实档案不存在`);
  }

  const dossier = EnterpriseDossierSchema.parse(
    JSON.parse(readFileSync(paths.dossierFile, "utf-8"))
  );
  const articles = readWorkspaceArticles(root, slug);

  const currentDeployment = deployment(paths);
  const liveDirBefore = liveDirectory(root, slug);
  const hasActiveLiveRelease = Boolean(
    currentDeployment?.active || (!currentDeployment && liveDirBefore)
  );
  const baseBuildId =
    currentDeployment?.active && !currentDeployment.active.legacy && liveDirBefore
      ? resolveBaseBuildId(root, slug, currentDeployment.active.id, liveDirBefore)
      : null;
  const previousReleaseId = currentDeployment?.active?.id ?? null;

  const baseBlueprint = resolveLiveReleaseBlueprint(root, slug);
  const effectiveBlueprint = TemplateBlueprintSchema.parse(
    options.blueprintMutator
      ? options.blueprintMutator(structuredClone(baseBlueprint))
      : baseBlueprint
  );

  // 未迁移老站在热发布前先快照现有 site/ 为历史基线，保证可一键回滚。
  if (!currentDeployment && liveDirBefore) {
    pinLiveVersion(paths);
  }

  const engine = new SiteGeneratorEngine();
  const site = engine.compileSiteManifest(dossier, effectiveBlueprint, articles);

  mkdirSync(paths.rawMediaDir, { recursive: true });
  mkdirSync(paths.draftsDir, { recursive: true });
  mkdirSync(paths.inquiriesDir, { recursive: true });
  mkdirSync(paths.artifactsDir, { recursive: true });

  engine.registerSiteInFleetRegistry(site, join(root, "apps", "platform", "data"));
  engine.materializeStandaloneSite({
    dossier,
    blueprint: effectiveBlueprint,
    siteDir: paths.siteDir,
    rawMediaDir: paths.rawMediaDir,
    compiledSite: site,
  });

  if (!hasActiveLiveRelease || !liveDirBefore) {
    return { live_updated: false, site };
  }

  const newReleaseId = randomUUID();
  const stagingDir = join(paths.artifactsDir, `.content-stage-${newReleaseId}`);
  try {
    mkdirSync(join(stagingDir, "src", "data"), { recursive: true });
    mkdirSync(join(stagingDir, "public"), { recursive: true });

    // 先继承线上正式版全部静态媒体与资源，再覆盖最新生成的 sitemap.xml、robots.txt 与新增核验媒体。
    if (existsSync(join(liveDirBefore, "public"))) {
      cpSync(join(liveDirBefore, "public"), join(stagingDir, "public"), {
        recursive: true,
      });
    }
    if (existsSync(join(paths.siteDir, "public"))) {
      cpSync(join(paths.siteDir, "public"), join(stagingDir, "public"), {
        recursive: true,
      });
    }
    cpSync(
      paths.siteCompiledJsonFile,
      join(stagingDir, "src", "data", "site.json")
    );

    assertLiveConfiguration(slug, stagingDir);
    const previous = deployment(paths)?.active?.id ?? null;
    promoteVersion(paths, stagingDir, newReleaseId, options.actor);
    const promotedActive = deployment(paths)?.active;
    if (promotedActive?.id === newReleaseId) {
      const releaseDir = join(paths.artifactsDir, "releases", newReleaseId);
      writeJson(
        join(releaseDir, CONTENT_RELEASE_BLUEPRINT_FILE),
        effectiveBlueprint
      );
      if (baseBuildId) {
        const trimmedSummary = options.summary?.trim().slice(0, 240);
        const cleanEntityIds = options.entityIds
          ?.map((id) => id.trim())
          .filter((id) => id.length > 0 && id.length <= 160)
          .slice(0, 50);

        const meta: ContentReleaseMeta = ContentReleaseMetaSchema.parse({
          schema_version: 1,
          kind: options.kind,
          release_id: newReleaseId,
          base_build_id: baseBuildId,
          hash: promotedActive.hash,
          promoted_at: new Date().toISOString(),
          actor: options.actor.slice(0, 120),
          ...(previousReleaseId ? { previous_release_id: previousReleaseId } : {}),
          ...(trimmedSummary ? { summary: trimmedSummary } : {}),
          ...(cleanEntityIds && cleanEntityIds.length > 0
            ? { entity_ids: cleanEntityIds }
            : {}),
        });

        writeJson(join(releaseDir, CONTENT_RELEASE_META_FILE), meta);
      }
    }
    await guardLiveRelease(root, slug, newReleaseId, previous);
  } finally {
    rmSync(stagingDir, { recursive: true, force: true });
  }

  return {
    live_updated: true,
    published_release_id: newReleaseId,
    site,
  };
}
