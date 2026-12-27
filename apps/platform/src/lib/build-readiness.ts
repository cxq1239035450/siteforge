/**
 * @file 平台层建站前就绪度评估服务
 * @description 既支持评估已存在的企业工作区（含原始媒体目录与 catalog-review.json 检查），
 * 也支持在调用新建站接口前直接对上传解析后的草稿做预检，避免资料缺失时启动构建。
 */
import {
  BuildReadinessSchema,
  EnterpriseDossierSchema,
  type BuildReadiness,
  type EnterpriseDossier,
  type MaterialsDraft,
} from "@siteforge/contracts";
import { evaluateBuildReadiness, resolveTenantWorkspacePaths } from "@siteforge/generator";
import { buildDossierFromMaterials } from "@siteforge/ingestor";
import { resolveWorkspaceRoot } from "./admin-auth";
import { loadTenantDossier } from "./admin-service";
import { catalogOutdated } from "./catalog-review";

/** 评估已存在站点的建站前就绪度，复用工作区真实媒体目录与原件复核状态。 */
export function assessWorkspaceReadiness(slug: string): BuildReadiness {
  const root = resolveWorkspaceRoot();
  const paths = resolveTenantWorkspacePaths(root, slug);
  const dossier = loadTenantDossier(slug);
  return BuildReadinessSchema.parse(
    evaluateBuildReadiness(dossier, {
      workspacePaths: paths,
      checkCatalogReview: true,
      catalogOutdated: catalogOutdated(slug),
    })
  );
}

/** 评估尚未落盘的企业档案对象（如新建站向导提交前预检）。 */
export function assessDossierReadiness(dossier: EnterpriseDossier): BuildReadiness {
  return BuildReadinessSchema.parse(
    evaluateBuildReadiness(EnterpriseDossierSchema.parse(dossier), {
      checkCatalogReview: false,
    })
  );
}

/** 评估已解析的资料草稿是否具备一次性建站条件，供后台向导第 4 步展示就绪度面板。 */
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
  return BuildReadinessSchema.parse(
    evaluateBuildReadiness(dossier, { checkCatalogReview: false })
  );
}
