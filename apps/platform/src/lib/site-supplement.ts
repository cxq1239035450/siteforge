/**
 * @file 待补充清单合并（P0 全量补料导出 + 规格缺口增量同步）
 * @description
 * - `syncSpecGapsToSupplement`: 建站收尾阶段增量同步缺少带出处数值参数的产品，不覆盖 raw 阶段登记的其他缺口；
 * - `syncAllGapsToSupplement`: 结合 P0 就绪度门禁，将规格、实拍图、联系方式、资质认证、原件复核等全部缺项
 *   合并为可直接转交客户的中文补料清单（含缺什么、为什么需要、可接受格式）。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { MaterialsDraftSchema, type EnterpriseDossier, type ProductEntity } from "@siteforge/contracts";
import { buildMaterialsSupplement, type MaterialsGap } from "@siteforge/ingestor";
import { evaluateBuildReadiness, type TenantWorkspacePaths } from "@siteforge/generator";

const SUPPLEMENT_JSON = "supplement.json";
const SUPPLEMENT_MARKDOWN = "supplement.md";
const READINESS_SUPPLEMENT_MARKDOWN = "readiness-supplement.md";
const SPEC_GAP_FIELD = /^products\.[^.]+\.specs$/;
const MANAGED_FULL_GAP_FIELD =
  /^(?:products\.[^.]+\.(?:specs|mediaAssets|reviewNote)|contact\.email|trustSignals\.(?:certifications|factoryMetrics)|catalog-review\.json)$/;

/** 只对已明确款号的产品追踪数值规格，产品线不计入单款参数缺口。 */
export function lacksSourcedSpecs(product: ProductEntity) {
  return Boolean(product.sku) && !product.specs.some((s) => s.verifiedSource?.trim() && /\d/.test(s.value));
}

/** 读取现有待补充缺口：后台补充过的 artifacts 版本优先，其次是建站时的 raw 版本。 */
function readGaps(paths: TenantWorkspacePaths): MaterialsGap[] {
  for (const dir of [paths.artifactsDir, paths.rawDir]) {
    if (!dir) continue;
    const file = join(dir, SUPPLEMENT_JSON);
    if (!existsSync(file)) continue;
    try {
      const parsed = JSON.parse(readFileSync(file, "utf8")) as { gaps?: MaterialsGap[] };
      return Array.isArray(parsed.gaps) ? parsed.gaps : [];
    } catch {
      return [];
    }
  }
  return [];
}

/** 重新计算缺参数产品并增量写入待补充清单，返回受影响的产品款号；无变化时不创建新文件。 */
export function syncSpecGapsToSupplement(paths: TenantWorkspacePaths, dossier: EnterpriseDossier): string[] {
  const missing = dossier.products.filter(lacksSourcedSpecs);
  const existing = readGaps(paths);
  const specGaps: MaterialsGap[] = missing.map((p) => {
    const name = p.names.zh ?? p.names[dossier.defaultLocale] ?? p.slug;
    return { field: `products.${p.slug}.specs`, label: `${name}${p.sku ? `（${p.sku}）` : ""}缺少带出处的数值参数` };
  });
  const next = [...existing.filter((g) => !SPEC_GAP_FIELD.test(g.field)), ...specGaps];
  const ids = missing.map((p) => p.sku || p.slug);
  if (JSON.stringify(next) === JSON.stringify(existing)) return ids;
  mkdirSync(paths.artifactsDir, { recursive: true });
  const generatedAt = new Date().toISOString();
  writeFileSync(join(paths.artifactsDir, SUPPLEMENT_JSON), JSON.stringify({ generated_at: generatedAt, gaps: next }, null, 2), "utf8");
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

/** 按 P0 就绪度门禁全量汇总所有缺项（规格、图片、联系方式、证书、原件核对），生成客户可直接填写的补料清单。 */
export function syncAllGapsToSupplement(paths: TenantWorkspacePaths, dossier: EnterpriseDossier) {
  const readiness = evaluateBuildReadiness(dossier, { workspacePaths: paths, checkCatalogReview: true });
  const existing = readGaps(paths);
  const autoGaps: MaterialsGap[] = readiness.gaps
    .filter((g) => g.severity === "blocker" || g.severity === "downgrade")
    .map((g) => ({
      field: g.field,
      label: `${g.item}（${g.accepted_formats}）`,
    }));

  const deduped = new Map<string, MaterialsGap>();
  for (const g of existing.filter((item) => !MANAGED_FULL_GAP_FIELD.test(item.field))) {
    deduped.set(`${g.field}::${g.label}`, g);
  }
  for (const g of autoGaps) {
    deduped.set(`${g.field}::${g.label}`, g);
  }
  const next = [...deduped.values()];

  mkdirSync(paths.artifactsDir, { recursive: true });
  if (readiness.supplement_markdown) {
    writeFileSync(join(paths.artifactsDir, READINESS_SUPPLEMENT_MARKDOWN), readiness.supplement_markdown, "utf8");
  }
  if (JSON.stringify(next) !== JSON.stringify(existing)) {
    const generatedAt = readiness.checked_at;
    writeFileSync(join(paths.artifactsDir, SUPPLEMENT_JSON), JSON.stringify({ generated_at: generatedAt, gaps: next }, null, 2), "utf8");
    const draft = MaterialsDraftSchema.parse({
      brandName: dossier.brandName,
      legalName: dossier.legalName,
      contact: { email: dossier.contact.email, phone: dossier.contact.phone, addresses: dossier.contact.addresses },
      products: dossier.products,
    });
    const baseMarkdown = buildMaterialsSupplement(draft, next, {
      siteName: dossier.brandName.zh ?? dossier.brandName[dossier.defaultLocale] ?? dossier.legalName,
      slug: dossier.tenantId,
      generatedAt,
    });
    const combined = readiness.supplement_markdown
      ? [readiness.supplement_markdown, baseMarkdown ? `\n---\n\n${baseMarkdown}` : ""].join("").trimEnd() + "\n"
      : baseMarkdown;
    if (combined) writeFileSync(join(paths.artifactsDir, SUPPLEMENT_MARKDOWN), combined, "utf8");
  }
  return { readiness, gaps: next };
}
