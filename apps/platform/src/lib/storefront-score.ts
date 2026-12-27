import type { CompiledTenantSite, EnterpriseDossier, SiteSkillQualitySummary } from "@siteforge/contracts";
import type { DimensionScore } from "./site-designer-skill";

/** 按可用条目覆盖率计分，避免单个缺项清空整项分数或四舍五入到满分。 */
function coverage(points: number, hit: number, total: number, label: string, result: DimensionScore) {
  if (!total) return;
  const loss = Math.ceil(points * (total - hit) / total);
  const reason = label + " " + hit + "/" + total;
  if (!loss) result.passes.push(reason);
  else {
    result.score = Math.max(0, result.score - loss);
    result.deductions.push(reason + " (-" + loss + ")");
  }
}

/** 评价清单中真正关联到页面的媒体，路径去重，不由扩展名推断图片真实身份。 */
export function evaluateMediaCoverage(dossier: EnterpriseDossier, site: CompiledTenantSite): DimensionScore {
  const result: DimensionScore = {
    dimension: "1. 主图、产品与生产资料覆盖", score: 20, maxScore: 20, passes: [], deductions: [],
  };
  const pages = new Map(site.pages.map(p => [p.route, p]));
  /** 核对首图路径是否属于对应档案。 */
  function matches(route: string, paths: Set<string>) {
    const img = pages.get(route)?.blocks.find(b => b.blockType === "HeroMetricsBlock")?.props.heroImage;
    return img && typeof img === "object" && "src" in img && typeof img.src === "string" && paths.has(img.src)
      ? img.src : undefined;
  }
  const isRealPhotoPath = (path?: string) => Boolean(path && !/\.svg(?:[?#]|$)/i.test(path));
  const hero = new Set(dossier.heroMedia && isRealPhotoPath(dossier.heroMedia.path) ? [dossier.heroMedia.path] : []);
  const gallery = new Set((dossier.factoryMedia ?? []).map(m => m.path).filter(isRealPhotoPath));
  const homes = dossier.locales.filter(locale => matches("/" + locale, hero)).length;
  coverage(6, homes, dossier.locales.length, "首页主图与档案一致", result);
  const factory = dossier.locales.filter(locale => site.pages.some(p => p.locale === locale && p.blocks.some(b => {
    const blocks = [b, ...Object.values(b.slots ?? {}).flat()];
    return blocks.some(inner => inner.blockType === "FactoryProofGalleryBlock" && Array.isArray(inner.props.gallery)
      && inner.props.gallery.some((photo: unknown) => !!photo && typeof photo === "object" && "src" in photo
        && typeof photo.src === "string" && gallery.has(photo.src)));
  })));
  coverage(4, factory.length, dossier.locales.length, "生产资料图集与档案一致", result);
  let images = 0;
  for (const locale of dossier.locales) {
    const unique = new Set<string>();
    for (const product of dossier.products) {
      const valid = product.mediaAssets.map(m => m.path).filter(path => isRealPhotoPath(path) && !gallery.has(path));
      const path = matches("/" + locale + "/products/" + product.slug, new Set(valid));
      if (path) unique.add(path);
    }
    images += unique.size;
  }
  coverage(10, images, dossier.products.length * dossier.locales.length, "各语言详情页独立配图", result);
  return result;
}

/** 每种语言独立比较文案，替换款号和商品名后相同的模板摘要仅记一次。 */
export function reviewCopyCoverage(dossier: EnterpriseDossier, result: DimensionScore) {
  let hit = 0;
  for (const locale of dossier.locales) {
    const summaries = new Set<string>();
    for (const product of dossier.products) {
      const name = product.names[locale]?.trim();
      if (!name) continue;
      const summary = (product.summaries[locale] ?? "").toLowerCase().replaceAll(name.toLowerCase(), "");
      const stripped = (product.sku ? summary.replaceAll(product.sku.toLowerCase(), "") : summary)
        .normalize("NFKC").replace(/[\s\p{P}]+/gu, "");
      if (stripped) summaries.add(stripped);
    }
    hit += summaries.size;
  }
  coverage(6, hit, dossier.products.length * dossier.locales.length, "去除款号和名称后仍有独立摘要", result);
}

const skillWeights: Record<string, [dimension: number, points: number]> = {
  "modern-web-guidance": [1, 4],
  "site-architecture": [2, 4],
  cro: [2, 5],
  copywriting: [3, 4],
  "ai-seo": [3, 4],
  "seo-audit": [4, 4],
  schema: [4, 3],
};

/** 仅计入已执行的检查，根据受影响比例在对应维度计分，不按技能数或 AI 调用次数奖励。 */
export function applySkillChecks(dimensions: DimensionScore[], checks: NonNullable<SiteSkillQualitySummary["skill_checks"]>) {
  for (const row of checks) {
    const target = skillWeights[row.skill];
    if (!target || !row.checked) continue;
    const [index, points] = target;
    coverage(points, row.checked - row.failed, row.checked, row.skill + " · " + row.label, dimensions[index]);
  }
}
