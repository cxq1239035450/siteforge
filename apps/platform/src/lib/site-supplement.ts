/**
 * @file 待补充清单合并（WP-04 全量结构化补料导出 + 规格缺口增量同步）
 * @description
 * - `syncSpecGapsToSupplement`: 建站收尾阶段增量同步缺少带出处数值参数的产品，不覆盖 raw 阶段登记的其他缺口；
 * - `syncAllGapsToSupplement`: 结合就绪度门禁，将规格、实拍图、联系方式、资质认证、案例、原件复核等全部缺项
 *   落盘至 `artifacts/readiness-supplement.json` 与 `artifacts/readiness-supplement.md`（含目标页面与位置），
 *   同时复用 `syncSpecGapsToSupplement` 增量维护 `artifacts/supplement.json`，避免覆盖 `raw/supplement.json` 或污染 `pending_facts`。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  MaterialsDraftSchema,
  type BuildReadiness,
  type EnterpriseDossier,
  type ProductEntity,
  type SupplementItem,
} from "@siteforge/contracts";
import { buildMaterialsSupplement, type MaterialsGap } from "@siteforge/ingestor";
import {
  buildSupplementItems,
  evaluateBuildReadiness,
  type TenantWorkspacePaths,
} from "@siteforge/generator";

const SUPPLEMENT_JSON = "supplement.json";
const SUPPLEMENT_MARKDOWN = "supplement.md";
export const READINESS_SUPPLEMENT_JSON = "readiness-supplement.json";
export const READINESS_SUPPLEMENT_MARKDOWN = "readiness-supplement.md";
const SPEC_GAP_FIELD = /^products\.[^.]+\.specs$/;

/** 只对已明确款号的产品追踪数值规格，产品线不计入单款参数缺口。 */
export function lacksSourcedSpecs(product: ProductEntity) {
  return Boolean(product.sku) && !product.specs.some((s) => s.verifiedSource?.trim() && /\d/.test(s.value));
}

interface StoredSupplementPayload {
  generated_at?: string;
  gaps?: MaterialsGap[];
}

/** 读取现有待补充缺口：后台补充过的 artifacts 版本优先，其次是建站时的 raw 版本。 */
function readSupplementPayload(paths: TenantWorkspacePaths): StoredSupplementPayload {
  for (const dir of [paths.artifactsDir, paths.rawDir]) {
    if (!dir) continue;
    const file = join(dir, SUPPLEMENT_JSON);
    if (!existsSync(file)) continue;
    try {
      const parsed = JSON.parse(readFileSync(file, "utf8")) as StoredSupplementPayload;
      return {
        generated_at: parsed.generated_at,
        gaps: Array.isArray(parsed.gaps) ? parsed.gaps : [],
      };
    } catch {
      return { gaps: [] };
    }
  }
  return { gaps: [] };
}

/** 重新计算缺参数产品并增量写入待补充清单，返回受影响的产品款号；无变化时不创建新文件。 */
export function syncSpecGapsToSupplement(paths: TenantWorkspacePaths, dossier: EnterpriseDossier): string[] {
  const missing = dossier.products.filter(lacksSourcedSpecs);
  const stored = readSupplementPayload(paths);
  const existing = stored.gaps ?? [];
  const specGaps: MaterialsGap[] = missing.map((p) => {
    const name = p.names.zh ?? p.names[dossier.defaultLocale] ?? p.slug;
    return {
      field: `products.${p.slug}.specs`,
      label: `${name}${p.sku ? `（${p.sku}）` : ""}缺少带出处的数值参数`,
    };
  });
  const next = [...existing.filter((g) => !SPEC_GAP_FIELD.test(g.field)), ...specGaps];
  const ids = missing.map((p) => p.sku || p.slug);
  if (JSON.stringify(next) === JSON.stringify(existing)) return ids;
  mkdirSync(paths.artifactsDir, { recursive: true });
  const generatedAt = new Date().toISOString();
  writeFileSync(
    join(paths.artifactsDir, SUPPLEMENT_JSON),
    JSON.stringify({ generated_at: generatedAt, gaps: next }, null, 2),
    "utf8"
  );
  const draft = MaterialsDraftSchema.parse({
    brandName: dossier.brandName,
    legalName: dossier.legalName,
    contact: { email: dossier.contact.email, phone: dossier.contact.phone, addresses: dossier.contact.addresses },
    products: dossier.products,
  });
  const markdown = buildMaterialsSupplement(draft, next, {
    siteName: dossier.brandName.zh ?? dossier.brandName[dossier.defaultLocale] ?? dossier.legalName,
    slug: dossier.tenantId,
    generatedAt,
  });
  if (markdown) writeFileSync(join(paths.artifactsDir, SUPPLEMENT_MARKDOWN), markdown, "utf8");
  return ids;
}

/**
 * 按 WP-04 就绪度门禁全量汇总所有缺项（规格、图片、联系方式、证书、案例、工厂指标、原件核对）：
 * - 全量结构化补料项（含目标 page / slot）稳定写入 `artifacts/readiness-supplement.json` 与 `artifacts/readiness-supplement.md`；
 * - 既有 `artifacts/supplement.json` / `supplement.md` 仅由 `syncSpecGapsToSupplement` 增量维护，不覆盖 `raw/supplement.json`。
 */
export function syncAllGapsToSupplement(
  paths: TenantWorkspacePaths,
  dossier: EnterpriseDossier
): {
  readiness: BuildReadiness;
  gaps: MaterialsGap[];
  supplement_items: SupplementItem[];
} {
  const readiness = evaluateBuildReadiness(dossier, { workspacePaths: paths, checkCatalogReview: true });
  const supplementItems = readiness.supplement_items ?? buildSupplementItems(readiness);

  const readinessGaps: MaterialsGap[] = readiness.gaps.map((g) => {
    const loc = [g.page, g.slot].filter(Boolean).join(" · ");
    const locPrefix = loc ? `[${loc}] ` : "";
    return {
      field: g.field,
      label: `${locPrefix}${g.item}（${g.accepted_formats}）`,
    };
  });

  mkdirSync(paths.artifactsDir, { recursive: true });
  writeFileSync(
    join(paths.artifactsDir, READINESS_SUPPLEMENT_JSON),
    JSON.stringify(
      {
        generated_at: readiness.checked_at,
        status: readiness.status,
        gaps: readinessGaps,
        items: supplementItems,
      },
      null,
      2
    ),
    "utf8"
  );
  if (readiness.supplement_markdown) {
    writeFileSync(join(paths.artifactsDir, READINESS_SUPPLEMENT_MARKDOWN), readiness.supplement_markdown, "utf8");
  }

  // 保持 artifacts/supplement.json 与 raw/supplement.json 的待补事实口径隔离，仅增量同步缺数值规格项。
  syncSpecGapsToSupplement(paths, dossier);

  return { readiness, gaps: readinessGaps, supplement_items: supplementItems };
}
