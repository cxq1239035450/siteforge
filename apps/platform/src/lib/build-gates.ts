/** 事实与素材前置门禁。商品、产品线和公司证明分开检查，禁止用模型补全证据。 */
import { existsSync, lstatSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { createHash } from "node:crypto";
import type { BuildFinding, BuildRoleId, EnterpriseDossier } from "@siteforge/contracts";
import { classifyProductTier, detectDossierIndustry, metricIssue, type TenantWorkspacePaths } from "@siteforge/generator";
import { digest } from "./build-files";
import { extractImagesFromPdfBuffer, isUsableRasterBuffer } from "./material-media";
import { labelPdfImages } from "./pdf-layout";

const facts = "fact-dossier-agent";
const media = "media-art-director-agent";
const instructions: Record<BuildRoleId, string> = {
  [facts]: "对照原件补充或更正企业档案，记录文件与页码后重建",
  "brand-copywriter-agent": "依据核验事实改写或精修双语品牌与产品文案，严禁夸大或编造",
  [media]: "按款号核对实拍图、画幅焦点及出处，消除跨槽位撞图或无效文件",
  "site-architect-agent": "调整全站视觉令牌、首页/内页架构或专题页组合后重新编译",
  "ui-forge-agent": "对照页面与档案修正区块数据，重编后核验",
  "critic-qa-agent": "核对阻断证据并重新验收",
  // 向下兼容历史 7-Agent 运行记录
  "reference-style-agent": "重新核对参考站结构与授权范围",
  "media-curator-agent": "按款号核对实拍图及出处，排除重复或无效文件",
  "industry-architect-agent": "按行业白名单与资料事实重新挑选专题页后重建",
  "ia-cro-planner-agent": "调整信息架构后重新编译，并复查首页入口",
};

/** 生成适合去重和跨轮次比较的稳定标识，保留问题证据与明确下一步。 */
export function describeFinding(item: BuildFinding): BuildFinding {
  const message = item.message.slice(0, 500);
  return {
    ...item, message,
    id: digest([item.owner, item.code, item.page, item.product, item.message]).slice(0, 20),
    severity: item.severity ?? "blocker",
    evidence: (item.evidence ?? message).slice(0, 500),
    requires_human: !item.auto_fix,
    next_action: item.next_action ?? (item.code === "browser-check"
      ? "对该候选的全部语言运行双视口实测，再重新验收" : instructions[item.owner]),
  };
}

/** 将机型与无款号的系列占位条目区分开，待补事项可预览但不能放行。 */
export function factGaps(d: EnterpriseDossier): BuildFinding[] {
  const result: BuildFinding[] = [];
  const add = (code: string, message: string, product?: string) =>
    result.push({ code, message, product, owner: facts, auto_fix: false });
  if (!d.products.length) add("catalog-empty", "没有可用产品");
  if (!d.contact.email?.trim() && !d.contact.phone?.trim()) add("contact-missing", "缺少已确认的联系方式");
  for (const metric of d.trustSignals.factoryMetrics) {
    const issue = metricIssue(metric);
    if (issue) result.push({ code: "metric-conflict", owner: facts, auto_fix: false, message: (metric.label.zh || metric.key) + " " + issue,
      evidence: [metric.value, metric.unit, metric.verifiedSource].filter(Boolean).join(" · "),
      next_action: "对照原件核对数值与单位，再将确认后的指标写入企业档案" });
  }
  const seen = new Set<string>();
  const industry = d.industry ?? detectDossierIndustry(d);
  for (const p of d.products) {
    const id = p.sku || p.slug;
    const tier = classifyProductTier(p, industry);
    if (seen.has(id.toLowerCase())) add("duplicate-product", id + " 款号重复", id);
    seen.add(id.toLowerCase());
    if (!d.categories.some(c => c.slug === p.categorySlug)) add("unknown-category", id + " 分类不存在", id);
    if (p.specs.some(s => !s.verifiedSource?.trim())) add("spec-source", id + " 存在未标注出处的参数", id);
    if (p.sku && !p.specs.some(s => /\d/.test(s.value) && s.verifiedSource?.trim())) {
      // 遵循三档就绪契约：inquiry-detail 缺数值规格自动降级为询盘引导页，记为非阻断审阅提示。
      result.push({
        code: "spec-missing",
        message: id + " 缺少带出处的数值规格",
        product: id,
        owner: facts,
        severity: tier === "inquiry-detail" ? "warning" : "blocker",
        status: tier === "inquiry-detail" ? "review" : "blocked",
        auto_fix: false,
      });
    }
    if (p.reviewNote) add("manual-review", id + " 品类或产品资料待核验", id);
  }
  return result;
}

/** 对照文件内容与 SKU 交叉检查，同图多款、跨槽位撞图、非实拍图和无来源分别记录。 */
export function mediaGaps(d: EnterpriseDossier, paths: TenantWorkspacePaths): BuildFinding[] {
  const result: BuildFinding[] = [];
  const seen = new Map<string, string>();
  const industry = d.industry ?? detectDossierIndustry(d);
  const hashOf = (assetPath: string): string => {
    if (/^\/media\/[^/\\]+$/.test(assetPath)) {
      const file = join(paths.rawMediaDir, basename(assetPath));
      if (existsSync(file) && lstatSync(file).isFile()) {
        return createHash("sha256").update(readFileSync(file)).digest("hex");
      }
    }
    return assetPath;
  };
  const factoryKeys = new Set(
    (d.factoryMedia ?? [])
      .filter((m) => !/\.svg([?#]|$)/i.test(m.path))
      .map((m) => hashOf(m.path))
  );
  for (const p of d.products) {
    const id = p.sku || p.slug;
    const tier = classifyProductTier(p, industry);
    const add = (code: string, message: string, autoFix = false) =>
      result.push({ code, product: id, message: id + " " + message, owner: media, auto_fix: autoFix });
    const photos = p.mediaAssets.filter(m => !/\.svg([?#]|$)/i.test(m.path));
    if (!photos.length && p.sku) {
      // 遵循三档就绪契约：inquiry-detail 缺单款实拍图自动降级为规格卡片，记为非阻断审阅提示。
      result.push({
        code: "photo-missing",
        product: id,
        message: id + " 缺少单款实拍图",
        owner: media,
        severity: tier === "inquiry-detail" ? "warning" : "blocker",
        status: tier === "inquiry-detail" ? "review" : "blocked",
        auto_fix: false,
      });
    }
    const primary = photos.find((m) => m.isHero) ?? photos[0];
    for (const photo of photos) {
      if (!photo.verifiedSource?.trim()) add("photo-source", "产品图缺少来源");
      let key = photo.path;
      if (/^\/media\/[^/\\]+$/.test(photo.path)) {
        const file = join(paths.rawMediaDir, basename(photo.path));
        const bytes = existsSync(file) && lstatSync(file).isFile() ? readFileSync(file) : undefined;
        if (!bytes || !isUsableRasterBuffer(photo.path.slice(photo.path.lastIndexOf(".")).toLowerCase(), bytes)) {
          add("photo-file", "产品图文件缺失或无法识别");
          continue;
        }
        key = createHash("sha256").update(bytes).digest("hex");
      } else if (!/^https?:\/\//i.test(photo.path)) add("photo-path", "图片路径不能在站点使用");
      const other = seen.get(key);
      if (other && other !== id) add("photo-duplicate", "与 " + other + " 共用相同产品图");
      else seen.set(key, id);
      if (primary && photo === primary && factoryKeys.has(key)) {
        add("photo-slot-collision", "主图与工厂图集重复，需由媒体艺术指导自动消解", true);
      }
    }
  }
  return result;
}

/** 只接受同一原件、同一页、单一款号唯一指向的图片，不自动替换冲突实拍或确认人工事实。 */
export async function reconcileProductPhotos(d: EnterpriseDossier, paths: TenantWorkspacePaths) {
  const materials = join(paths.rawDir, "materials");
  const skus = d.products.flatMap(p => p.sku ? [p.sku] : []);
  const conflicts: BuildFinding[] = [];
  let confirmed = 0;
  let bound = 0;
  if (skus.length && existsSync(materials)) for (const doc of readdirSync(materials).filter(f => /\.pdf$/i.test(f))) {
    const products = d.products.filter(p => p.sku && p.verifiedSource?.split("#")[0] === doc);
    if (!products.length) continue;
    const bytes = readFileSync(join(materials, doc));
    const labels = await labelPdfImages(bytes, skus).catch(() => []);
    const images = extractImagesFromPdfBuffer(doc, bytes);
    for (const p of products) {
      const matches = labels.filter(l => l.label === p.sku && p.verifiedSource?.split("@")[0] === doc + "#p" + l.page);
      if (matches.length !== 1 || labels.filter(l => l.objectId === matches[0].objectId).length !== 1) continue;
      const image = images.find(i => i.objectId === matches[0].objectId && i.page === matches[0].page);
      if (!image || images.filter(i => i.sha256 === image.sha256).length !== 1) continue;
      const ref = doc + "#p" + image.page + "@" + p.sku;
      const current = p.mediaAssets.find(m => m.isHero) ?? p.mediaAssets[0];
      if (current) {
        if (!/^\/media\/[^/\\]+$/.test(current.path)) continue;
        const file = join(paths.rawMediaDir, basename(current.path));
        if (existsSync(file) && lstatSync(file).isFile() && createHash("sha256").update(readFileSync(file)).digest("hex") === image.sha256) confirmed++;
        else conflicts.push({ code: "photo-conflict", owner: media, product: p.sku, message: p.sku + " 当前图片与原件款号对应图片不同", evidence: ref, auto_fix: false });
      } else {
        const name = "product-" + image.sha256.slice(0, 20) + image.ext;
        writeFileSync(join(paths.rawMediaDir, name), image.buffer);
        p.mediaAssets.push({ path: "/media/" + name, width: image.width, height: image.height,
          isHero: true, alt: p.names, verifiedSource: ref });
        bound++;
      }
    }
  }
  return { confirmed, bound, conflicts };
}
