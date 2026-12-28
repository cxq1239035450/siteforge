/**
 * @file 平台层建站前就绪度评估与产物落盘服务（WP-04）
 * @description 既支持评估已存在的企业工作区（复用 factGaps / mediaGaps / lacksSourcedSpecs、真实媒体目录与 catalog-review.json），
 * 也支持在调用新建站接口前直接对上传解析后的草稿做预检，并提供原子化写入 builds/<runId>/readiness.json 的统一入口。
 */
import { join } from "node:path";
import {
  BuildReadinessSchema,
  EnterpriseDossierSchema,
  normalizeFindingOwner,
  type BuildFinding,
  type BuildReadiness,
  type EnterpriseDossier,
  type MaterialsDraft,
  type ReadinessGap,
} from "@siteforge/contracts";
import {
  buildSupplementItems,
  evaluateBuildReadiness,
  renderReadinessSupplementMarkdown,
  resolveTenantWorkspacePaths,
  type TenantWorkspacePaths,
} from "@siteforge/generator";
import { buildDossierFromMaterials } from "@siteforge/ingestor";
import { resolveWorkspaceRoot } from "./admin-auth";
import { loadTenantDossier } from "./admin-service";
import { writeJson } from "./build-files";
import { factGaps, mediaGaps } from "./build-gates";
import { catalogOutdated } from "./catalog-review";
import { lacksSourcedSpecs } from "./site-supplement";

/** 每次构建落盘至 builds/<runId>/ 的建站就绪度产物文件名。 */
export const READINESS_ARTIFACT_FILE = "readiness.json";

/** 将构建前门禁发现映射为带目标页面与位置的 ReadinessGap，保持与就绪度降级口径一致。 */
function mapGateFindingToReadinessGap(
  finding: BuildFinding,
  dossier: EnterpriseDossier
): ReadinessGap {
  const matchedProduct = finding.product
    ? dossier.products.find((p) => p.sku === finding.product || p.slug === finding.product)
    : undefined;
  const page =
    finding.page ??
    (matchedProduct
      ? `/products/${matchedProduct.slug}`
      : finding.code === "contact-missing"
        ? "/contact"
        : finding.code === "catalog-empty"
          ? "/products"
          : "/");
  const isMedia =
    finding.code.startsWith("photo-") || finding.code.startsWith("media-");
  const slot = isMedia
    ? "product-gallery"
    : finding.code.startsWith("spec-")
      ? "product-spec-table"
      : finding.code === "contact-missing"
        ? "contact-channels"
        : finding.code === "catalog-empty"
          ? "product-catalog"
          : "fact-dossier";
  const field = matchedProduct
    ? isMedia
      ? `products.${matchedProduct.slug}.mediaAssets`
      : `products.${matchedProduct.slug}.specs`
    : finding.code;
  const isHardBlocker =
    finding.code === "catalog-empty" || finding.code === "contact-missing";

  return {
    code: finding.code,
    severity: isHardBlocker ? "blocker" : "downgrade",
    owner: normalizeFindingOwner(finding.owner),
    field,
    page,
    slot,
    product: finding.product,
    item: finding.message.slice(0, 240),
    why: (finding.next_action ?? "该项属于构建期事实/素材门禁检查项，建议建站前提前核验补齐。").slice(0, 320),
    accepted_formats: isMedia
      ? "核验真实产品实拍图（JPG / PNG / WebP，注明原件出处与对应款号）"
      : "核验后的企业原件材料（PDF / Excel / Word，附页码或行号出处）",
  };
}

/** 融合共享 factGaps / mediaGaps / lacksSourcedSpecs 检查项，避免工作区构建期才冒出前置遗漏缺口。 */
function enrichWithSharedGateChecks(
  base: BuildReadiness,
  dossier: EnterpriseDossier,
  paths?: TenantWorkspacePaths
): BuildReadiness {
  const existingKeys = new Set(
    base.gaps.map((g) => `${g.code}::${g.product ?? ""}::${g.field}`)
  );
  const existingCodeProduct = new Set(
    base.gaps.map((g) => `${g.code}::${g.product ?? ""}`)
  );
  const extraGaps: ReadinessGap[] = [];

  const sharedFindings: BuildFinding[] = [
    ...factGaps(dossier),
    ...(paths ? mediaGaps(dossier, paths) : []),
  ];

  for (const finding of sharedFindings) {
    const mapped = mapGateFindingToReadinessGap(finding, dossier);
    const fullKey = `${mapped.code}::${mapped.product ?? ""}::${mapped.field}`;
    const shortKey = `${mapped.code}::${mapped.product ?? ""}`;
    if (existingKeys.has(fullKey) || existingCodeProduct.has(shortKey)) continue;
    existingKeys.add(fullKey);
    existingCodeProduct.add(shortKey);
    extraGaps.push(mapped);
  }

  for (const product of dossier.products) {
    if (!lacksSourcedSpecs(product)) continue;
    const id = product.sku || product.slug;
    const shortKey = `spec-missing::${id}`;
    if (existingCodeProduct.has(shortKey)) continue;
    existingCodeProduct.add(shortKey);
    extraGaps.push({
      code: "spec-missing",
      severity: "downgrade",
      owner: "fact-dossier-agent",
      field: `products.${product.slug}.specs`,
      product: id,
      page: `/products/${product.slug}`,
      slot: "product-spec-table",
      item: `${id} 缺少带出处的数值规格`,
      why: "缺少带出处数值规格时该产品将自动降级为系列/询盘展示，不输出空规格表。",
      accepted_formats: "产品规格表 Excel / CSV / PDF（含数值、单位与出处页码）",
    });
  }

  if (!extraGaps.length) {
    return BuildReadinessSchema.parse(base);
  }

  const gaps = [...base.gaps, ...extraGaps];
  const hasHardBlocker = gaps.some((g) => g.severity === "blocker");
  const hasDowngrade = gaps.some((g) => g.severity === "downgrade");
  const status = hasHardBlocker
    ? "not-ready"
    : hasDowngrade || base.status === "ready-with-downgrade"
      ? "ready-with-downgrade"
      : base.status;
  const supplementItems = buildSupplementItems({ slug: base.slug, gaps });

  return BuildReadinessSchema.parse({
    ...base,
    status,
    can_build_release: status !== "not-ready",
    gaps,
    supplement_items: supplementItems,
    supplement_markdown: renderReadinessSupplementMarkdown(
      dossier,
      status,
      gaps,
      base.downgrades,
      base.checked_at
    ),
  });
}

/** 评估已存在站点的建站前就绪度，复用工作区真实媒体目录、factGaps/mediaGaps/lacksSourcedSpecs 与原件复核状态。 */
export function assessSiteReadiness(slug: string): BuildReadiness {
  const root = resolveWorkspaceRoot();
  const paths = resolveTenantWorkspacePaths(root, slug);
  const dossier = loadTenantDossier(slug);
  const base = evaluateBuildReadiness(dossier, {
    workspacePaths: paths,
    checkCatalogReview: true,
    catalogOutdated: catalogOutdated(slug),
  });
  return enrichWithSharedGateChecks(base, dossier, paths);
}

/** 兼容既有命名：评估已存在站点的建站前就绪度。 */
export function assessWorkspaceReadiness(slug: string): BuildReadiness {
  return assessSiteReadiness(slug);
}

/** 评估尚未落盘的企业档案对象（如新建站向导提交前预检）。 */
export function assessDossierReadiness(dossier: EnterpriseDossier): BuildReadiness {
  const parsed = EnterpriseDossierSchema.parse(dossier);
  const base = evaluateBuildReadiness(parsed, {
    checkCatalogReview: false,
  });
  return enrichWithSharedGateChecks(base, parsed);
}

/** 评估已解析的资料草稿是否具备一次性建站条件，供后台向导核对页展示就绪度面板。 */
export function assessMaterialsDraftReadiness(input: {
  slug: string;
  domain: string;
  locales: string[];
  default_locale: string;
  materials: MaterialsDraft;
}): BuildReadiness {
  const { dossier } = buildDossierFromMaterials(input.materials, {
    tenantId: input.slug || "preview-draft",
    domain: input.domain || "https://preview.example.com",
    locales: input.locales.length ? input.locales : ["en", "zh"],
    defaultLocale: input.default_locale || "en",
  });
  const base = evaluateBuildReadiness(dossier, { checkCatalogReview: false });
  return enrichWithSharedGateChecks(base, dossier);
}

/** 将建站就绪度评估结果校验后原子写入 builds/<runId>/readiness.json，返回落盘文件路径。 */
export function writeReadinessArtifact(
  buildDir: string,
  readiness: BuildReadiness
): string {
  const validated = BuildReadinessSchema.parse(readiness);
  const targetFile = join(buildDir, READINESS_ARTIFACT_FILE);
  writeJson(targetFile, validated);
  return targetFile;
}
