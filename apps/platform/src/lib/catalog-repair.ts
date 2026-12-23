/** 基于本地同款属性返工明显的模板占位。只改候选展示文案，保留款号、出处、品类与待确认状态。 */
import type { BuildFinding, EnterpriseDossier, ProductEntity } from "@siteforge/contracts";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { HIGHLIGHT_DRAFT, digest } from "./build-files";

type Highlight = NonNullable<EnterpriseDossier["highlights"]>[number];

/** 只允许替换历史自动占位，不以译文覆盖人工撰写的内容。 */
function placeholder(h: Highlight) {
  return /^Backed by .+ verified operational capability \(Source:/i.test(h.description.en ?? "") ||
    /^Verified Manufacturing Strength \d+$/i.test(h.title.en ?? "");
}

/** 绑定原始段落与来源，重排、跨租户、替换原文后不再套用旧译文。 */
export function highlightRevision(d: EnterpriseDossier) {
  return digest([d.tenantId, d.highlights?.map(h => [h.verifiedSource, h.title.zh, h.description.zh, h.title.en, h.description.en])]);
}

const EnglishCopy = z.string().trim().min(2).max(650).refine(t =>
  !/[\p{Script=Han}<>@]|https?:|Verified Manufacturing Strength|verified operational capability/iu.test(t));
const CopyDraft = z.object({
  source: z.string().regex(/^[a-f0-9]{64}$/),
  items: z.array(z.object({
    index: z.number().int().nonnegative(), title: EnglishCopy.refine(t => t.length <= 90), description: EnglishCopy,
  }).strict()).min(1).max(100),
}).strict();

/** 对全部译文先校验再替换，仅写入候选副本。草稿的存在始终阻止审批。 */
export function previewHighlights(d: EnterpriseDossier, dir: string) {
  const file = join(dir, HIGHLIGHT_DRAFT);
  if (!d.locales.includes("en") || !existsSync(file) || statSync(file).size > 128 * 1024) return 0;
  let raw: unknown;
  try { raw = JSON.parse(readFileSync(file, "utf8")); } catch { return 0; }
  const copy = CopyDraft.safeParse(raw);
  if (!copy.success || copy.data.source !== highlightRevision(d)) return 0;
  const seen = new Set<number>();
  const patches: Array<{ target: Highlight; title: string; description: string }> = [];
  for (const { index, title, description } of copy.data.items) {
    const target = d.highlights?.[index];
    if (!target || seen.has(index) ||
        !/^Backed by .+ verified operational capability \(Source:/i.test(target.description.en ?? "")) return 0;
    const known = new Set((target.title.zh + " " + target.description.zh).match(/\d+(?:[.,]\d+)?/g));
    const numbers = (title + " " + description).match(/\d+(?:[.,]\d+)?/g) ?? [];
    if (numbers.some(n => !known.has(n))) return 0;
    seen.add(index);
    patches.push({ target, title, description });
  }
  for (const { target, title, description } of patches) {
    if (!target.title.en || /^Verified Manufacturing Strength \d+$/i.test(target.title.en)) target.title.en = title;
    target.description.en = description;
  }
  return patches.length;
}

/** 复验从候选目录重新判断草稿状态，不能通过修改评分或浏览器报告解除。 */
export function highlightFindings(d: EnterpriseDossier, dir: string): BuildFinding[] {
  const draft = existsSync(join(dir, HIGHLIGHT_DRAFT));
  const gaps = d.locales.includes("en") ? d.highlights?.filter(placeholder) ?? [] : [];
  if (!draft && !gaps.length) return [];
  return [{
    owner: "ui-forge-agent", code: "highlight-localization", auto_fix: false, page: "/en/about",
    message: gaps.length ? "英文企业优势仍有 " + gaps.length + " 处占位，请核对翻译与原件" : "企业优势英文译稿待人工复核",
    evidence: draft ? HIGHLIGHT_DRAFT + " · 仅用于候选预览" : gaps.map(h => h.verifiedSource).join(" · ").slice(0, 500),
    next_action: "对照原件确认英文表述与品牌使用范围，将确认后的内容写入企业档案，移除预览草稿后重建",
  }];
}

const apparel: Record<string, string> = {
  "男女时尚运动鞋": "Lifestyle trainers for men and women", "男女专业跑鞋": "Running shoes for men and women",
  "男女飞织鞋": "Knit trainers for men and women", "童鞋": "Children’s shoes",
  "女士瑜伽紧身裤": "Women’s yoga leggings", "紧身衣": "Fitted activewear", "运动文胸": "Sports bras",
  "健身衣": "Workout tops", "健身裤": "Training pants", "男士针梭织短裤": "Men’s knit and woven shorts",
  "女士棒球裙": "Women’s baseball skirts", "T恤衫": "T-shirts", "休闲时尚T恤衫": "Casual T-shirts",
  "短袖足球运动套装": "Short-sleeve soccer kits", "功能T恤": "Performance T-shirts", "梭织棉衣": "Padded woven jackets",
  "羽绒服": "Down jackets", "马甲": "Vests", "针织羊羔绒夹克": "Knit sherpa jackets",
  "针梭织复合夹克": "Knit and woven jackets", "运动休闲装系列": "Athleisure", "POLO休闲系列套": "Casual polo sets",
  "童装系列": "Children’s clothing", "棉羽系列": "Padded and down outerwear", "摇粒绒系列": "Fleece",
  "开衫系列": "Cardigans", "长款棉服系列": "Long padded coats", "夹克": "Jackets", "牛仔裤": "Jeans",
  "针织卫衣": "Knit sweatshirts",
};

/** 产品线展示的是采购方可提供的偏好，不能当成工厂已经具备的材料、性能或交期。 */
const briefByStyle: Array<[RegExp, string, string]> = [
  [/童鞋/, "请注明年龄段、脚长范围和穿脱方式。", "Specify the age group, foot length range and preferred fastening."],
  [/跑鞋/, "说明跑步路面、尺码表和缓震偏好。", "Describe the running surface, size chart and cushioning preferences."],
  [/飞织鞋/, "请提供鞋面织纹参考、配色和鞋底偏好。", "Share an upper knit reference, colourway and sole preference."],
  [/鞋/, "说明穿着场景、楦型偏好和男女码段。", "Describe how the shoes will be worn, the preferred fit and size ranges."],
  [/文胸/, "请注明运动强度、支撑需求和肩带样式。", "Specify the activity, support level and strap design you need."],
  [/紧身裤/, "请注明裤长、腰高和包裹感偏好。", "Specify the inseam, rise and preferred level of compression."],
  [/紧身衣/, "说明运动场景、袖长和贴合度要求。", "Describe the activity, sleeve length and close-fit requirements."],
  [/短裤/, "说明裤内长、内衬和口袋需求。", "Include the inseam, lining preference and pocket requirements."],
  [/牛仔裤/, "请提供版型、洗水效果参考和腰围尺码表。", "Share the cut, a wash reference and waist size chart."],
  [/健身裤/, "说明腰头、裤脚和运动时的活动量需求。", "Describe the waistband, ankle finish and freedom of movement needed."],
  [/裙/, "请注明裙长、褶型和是否需要内衬。", "Specify the skirt length, pleat style and lining preference."],
  [/足球/, "请提供球队配色、队徽位置和各尺码的号码清单。", "Send team colours, crest placement and a list of player numbers by size."],
  [/POLO/i, "请提供领型、门襟和上下装配色参考。", "Share the collar design, placket and coordinating colours for the set."],
  [/功能T恤/, "注明运动场景、面料性能目标和所需测试标准。", "Include the activity, fabric performance targets and required test standards."],
  [/休闲.*T恤/, "提供廓形、图案位置和面料手感参考。", "Share the silhouette, artwork placement and desired fabric feel."],
  [/T恤/, "请注明领口、袖长以及印花的位置和尺寸。", "Specify neckline, sleeve length and the placement and size of any prints."],
  [/健身衣/, "说明训练类型、版型和透气区域需求。", "Describe the training activity, cut and preferred ventilation zones."],
  [/童装/, "请按身高提供尺码分组，并注明销售市场和辅料要求。", "Include height-based sizes, destination market and trim requirements."],
  [/卫衣/, "说明连帽或圆领偏好，以及袖口和下摆做法。", "Specify a hood or crew neck and your preferred cuff and hem finishes."],
  [/摇粒绒/, "请提供绒面效果参考、目标克重和保暖需求。", "Share a fleece texture reference, target fabric weight and warmth requirements."],
  [/羊羔绒/, "注明绒毛长度、内里和拼接部位要求。", "Describe pile length, lining and contrast panel placement."],
  [/复合夹克/, "请标注不同面料的拼接部位和接缝要求。", "Mark the fabric panels and seam construction on a reference sketch."],
  [/夹克/, "说明外层面料偏好、拉链样式和口袋位置。", "Specify shell fabric preferences, zip style and pocket placement."],
  [/马甲/, "请注明穿着层次、臂孔尺寸和口袋需求。", "Describe the intended layering, armhole size and pocket needs."],
  [/开衫/, "请注明开合方式、针织纹理和袖口要求。", "Specify the closure, knit texture and cuff finish."],
  [/长款棉服/, "请注明衣长、开衩位置和填充偏好。", "Include coat length, vent placement and filling preferences."],
  [/羽绒/, "说明适用气温、绒种偏好和目标充绒量。", "Specify the intended temperature range, down type and target fill weight."],
  [/梭织棉衣/, "注明梭织面料偏好、填充厚度和绗缝样式。", "Describe the woven shell, padding thickness and quilting pattern."],
  [/棉羽/, "先说明偏好的填充材料、季节和目标保暖程度。", "Start with the preferred insulation, season and target warmth."],
  [/运动休闲/, "请说明日常或运动场景、套装搭配和版型偏好。", "Describe the intended use, matching pieces and preferred fit."],
];

const metricNames: Record<string, string> = {
  员工人数: "Headcount", 销售额: "Sales", 出口服装总额: "Garment exports", 出口额: "Exports",
  内销占比: "Domestic sales share", 出口占比: "Export share", 体育产业园区配套: "Sports industry park area",
  国内工厂智能吊挂生产流水线: "Domestic production lines", 国内工厂员工: "Domestic factory staff",
  国内工厂年产量: "Domestic annual output", 孟加拉工厂占地: "Bangladesh site area",
  孟加拉工厂生产车间: "Bangladesh workshops", 孟加拉工厂员工: "Bangladesh factory staff",
  孟加拉工厂年产量: "Bangladesh annual output",
};

/** 仅当首屏包含旧版生成器拼接的目录与统计模板时，才使用带出处且只对应一款的实拍图。 */
function heroSource(d: EnterpriseDossier) {
  if (d.industry !== "apparel" || !d.valueProposition || d.heroMedia?.verifiedSource ||
    !/^Verified Metric \d+:/i.test(d.valueProposition.subheadline.en ?? "") ||
    !d.valueProposition.headline.zh?.startsWith(d.brandName.zh + " — ")) return;
  const shots = d.products.flatMap(p => p.sku ? p.mediaAssets.filter(m =>
    m.verifiedSource?.trim() && /^\/media\/[^/]+\.(?:jpe?g|webp|png|avif)$/i.test(m.path)) : []);
  const cover = shots.find(m => shots.filter(a => a.path === m.path).length === 1);
  return cover && { cover, rows: d.products.filter(p => p.sku && p.mediaAssets.some(m => shots.includes(m))).length };
}

/** 对照原始颜色、结构等定性属性重写机械的目录句，不生成数值、产品承诺或审核结论。 */
function styleDescription(p: ProductEntity, locale: "zh" | "en") {
  const values = (p.attributes ?? []).filter(a => a.verifiedSource?.trim() && a.key !== "garment")
    .map(a => a.value[locale]?.trim()).filter(Boolean);
  if (!p.sku || !values.length) return;
  const text = p.summaries[locale] ?? "";
  if (locale === "zh" && /产品目录，隶属.+「产品目录」/.test(text))
    return [p.sku, ...values].join(" · ");
  if (locale === "en" && /Catalog \(\d+\) in the Catalog lineup by/i.test(text))
    return [p.sku, ...values].join(" · ");
}

/** 识别系列名和编译器生成的旧英文占位，只有存在完整词条才翻译。 */
function lineName(p: ProductEntity) {
  if (p.sku || !/^PRODUCT-\d+ .+ \(\d+\)$/i.test(p.names.en ?? "")) return;
  return apparel[p.names.zh?.trim()];
}

/** 无法直接翻译的条目交给人工。单个问题对应一条产品，便于后台追踪。 */
export function catalogFindings(d: EnterpriseDossier, reviewed: boolean): BuildFinding[] {
  const items: BuildFinding[] = [];
  if (heroSource(d)) items.push({ owner: "ia-cro-planner-agent", code: "catalog-hero",
    message: "首屏包含自动拼接的分类长标题与未译指标", page: "/", auto_fix: !reviewed });
  for (const category of d.categories) {
    if (!/\bPRODUCT-\d+ .+ \(\d+\)/i.test(category.descriptions?.en ?? "")) continue;
    const names = d.products.filter(p => p.categorySlug === category.slug);
    items.push({ owner: "ui-forge-agent", code: "category-copy", page: "/en/categories/" + category.slug,
      message: category.slug + " 分类摘要仍在引用旧的产品编号",
      auto_fix: !reviewed && names.some(p => !!lineName(p) || (p.names.en && !/^PRODUCT-\d+/i.test(p.names.en))) });
  }
  for (const p of d.products) {
    const numbered = /^PRODUCT-\d+ .+ \(\d+\)$/i.test(p.names.en ?? "");
    const summary = Boolean(styleDescription(p, "zh") || styleDescription(p, "en"));
    if (!numbered && !summary) continue;
    items.push({ owner: "ui-forge-agent", code: "catalog-copy", product: p.sku || p.slug,
      message: (p.sku || p.slug) + (numbered ? " 英文名仍是机器编号" : " 摘要重复通用目录名"),
      auto_fix: !reviewed && (summary || (d.industry === "apparel" && !!lineName(p))) });
  }
  return items;
}

/** 首页只说明当前可选系列与询价方式，不把无款号系列计作有实拍图的商品。 */
export function repairCatalogHero(d: EnterpriseDossier) {
  const source = heroSource(d);
  if (!source || !d.valueProposition) return [];
  const footwear = d.categories.some(c => /鞋|footwear/i.test(c.names.zh + c.names.en));
  const { cover, rows } = source;
  d.heroMedia = structuredClone(cover);
  d.valueProposition.headline.zh = footwear ? "运动服饰与鞋履" : "运动服饰";
  d.valueProposition.headline.en = footwear ? "Sportswear & footwear" : "Sportswear";
  d.valueProposition.subheadline.zh = "查看 " + rows + " 款样衣的配色和设计细节。选定款式后，询价单会自动带上款号。";
  d.valueProposition.subheadline.en = "Compare photos, colours and design details for " + rows +
    (rows === 1 ? " style." : " styles.") + " Select a style to include its code in your quote request.";
  return ["首屏改用有出处的单款图", "区分款号与系列数量"];
}

/** 用原名、已知款式属性和询盘表单已有字段替代自动编号，不改写人工撰写的摘要。 */
export function repairCatalogCopy(d: EnterpriseDossier, findings: BuildFinding[]) {
  const ids = new Set(findings.filter(f => f.code === "catalog-copy").map(f => f.product));
  let names = 0;
  let summaries = 0;
  for (const p of d.products) {
    if (!ids.has(p.sku || p.slug)) continue;
    const name = d.industry === "apparel" && lineName(p);
    if (name) {
      p.names.en = name;
      const brief = briefByStyle.find(([match]) => match.test(p.names.zh));
      if (/^PRODUCT-\d+ /i.test(p.summaries.en ?? "")) {
        p.summaries.en = name + ". " + (brief?.[2] ?? "Include the size range, preferred colours and quantities in your request.");
      }
      if (p.summaries.zh === p.names.zh) {
        p.summaries.zh = p.names.zh + "。" + (brief?.[1] ?? "询价时请注明所需尺码、配色和各尺码数量。");
      }
      names++;
    }
    for (const locale of ["en", "zh"] as const) {
      const description = styleDescription(p, locale);
      if (description) { p.summaries[locale] = description; summaries++; }
    }
  }
  let categories = 0;
  for (const c of d.categories) {
    if (!findings.some(f => f.code === "category-copy" && f.page === "/en/categories/" + c.slug)) continue;
    const names = d.products.filter(p => p.categorySlug === c.slug).map(p => p.names.en)
      .filter(name => name && !/^PRODUCT-\d+/i.test(name));
    if (c.descriptions && names.length) {
      c.descriptions.en = [...new Set(names)].slice(0, 3).join(", ");
      categories++;
    }
  }
  let metrics = 0;
  for (const m of d.trustSignals.factoryMetrics) {
    if (!/^Verified Metric \d+$/i.test(m.label.en ?? "")) continue;
    const [, year, key] = /^(?:(\d{4})年)?(.+)$/.exec(m.label.zh ?? "") ?? [];
    if (!key || !metricNames[key]) continue;
    m.label.en = (year ? year + " " : "") + metricNames[key];
    metrics++;
  }
  return [names && "翻译系列名 " + names + " 条", summaries && "按属性重写摘要 " + summaries + " 条",
    categories && "同步分类摘要 " + categories + " 条", metrics && "翻译指标标签 " + metrics + " 条"].filter((a): a is string => typeof a === "string");
}
