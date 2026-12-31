/**
 * @file 公司资料解析与档案组装
 * @description 解析资料模板（Markdown / CSV / JSON）为待核对草稿，合并多份资料并在建站前组装企业档案。
 * 只做纯文本处理，不读写文件；所有量化事实保留「文件名#L行号」或资料自带的来源锚点。
 */
import {
  EnterpriseDossierSchema,
  IndustryKindEnum,
  MaterialsDraftSchema,
  type EnterpriseDossier,
  type IndustryKind,
  type MaterialsDraft,
  type ProductAttribute,
  type ProductEntity,
  type QuantitativeSpec,
} from "@siteforge/contracts";
import { parseSpecTable } from "./spec-table";

type Localized = Record<string, string>;
type DraftProduct = MaterialsDraft["products"][number];
type DraftCategory = MaterialsDraft["categories"][number];
type DraftHighlight = MaterialsDraft["highlights"][number];
type DraftAddress = MaterialsDraft["contact"]["addresses"][number];

export interface StructuredParseResult {
  draft: MaterialsDraft;
  recognized: boolean;
  warnings: string[];
}

/** 连品牌名称与公司全称都没有、无法确定建站主体时抛出，`missing` 为可直接展示的中文字段名。 */
export class MaterialsIncompleteError extends Error {
  constructor(public readonly missing: string[]) {
    super(`资料缺少必填事实：${missing.join("、")}`);
    this.name = "MaterialsIncompleteError";
  }
}

const CJK = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;
const DEFAULT_CATEGORY = "core-equipment";

/** 创建空草稿，所有默认值与草稿契约保持一致。 */
export function createEmptyMaterialsDraft(): MaterialsDraft {
  return MaterialsDraftSchema.parse({});
}

/** 将「中文 / English」按文字脚本拆分为 zh 与 en；单个值按是否含汉字归入 zh 或 en。 */
export function splitLocalizedText(raw: string): Localized {
  const text = raw.trim();
  if (!text) return {};
  const parts = text.split(/\s+\/\s+/).map((part) => part.trim()).filter(Boolean);
  if (parts.length === 2) {
    const [first, second] = parts;
    const firstCjk = CJK.test(first);
    const secondCjk = CJK.test(second);
    if (firstCjk && !secondCjk) return { zh: first, en: second };
    if (!firstCjk && secondCjk) return { zh: second, en: first };
  }
  return CJK.test(text) ? { zh: text } : { en: text };
}

/** 由型号或英文名生成产品与分类的 URL 标识。 */
export function slugifyMaterialKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

/** 去除款号尾部由文件副本名带入的序号（如「REP253 (2)」），用于识别同一款式。 */
export function normalizeStyleNumber(value: string): string {
  return value.trim().replace(/(?:\s*[(（]\s*\d{1,2}\s*[)）])+$/u, "").trim();
}

/** 与参数表解析一致地生成参数键，保证不同格式的同名参数能去重。 */
function specKey(label: string): string {
  return label.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "_").replace(/^_|_$/g, "");
}

/** 统一键名：小写、全角括号转半角、去除空白与下划线差异。 */
function normalizeKey(key: string): string {
  return key
    .trim()
    .toLowerCase()
    .replace(/（/g, "(")
    .replace(/）/g, ")")
    .replace(/[\s_\-]+/g, "");
}

const COMPANY_KEYS: Record<string, string[]> = {
  industry: ["行业", "所属行业", "行业类型", "industry", "sector"],
  brand_en: ["英文品牌", "品牌英文", "英文品牌名", "brand(en)", "branden", "englishbrand"],
  brand_zh: ["中文品牌", "品牌中文", "中文品牌名", "brand(zh)", "brandzh", "chinesebrand"],
  brand_vi: ["越南语品牌", "brand(vi)", "brandvi"],
  brand: ["品牌", "品牌名称", "brand", "brandname"],
  legal_name: ["公司全称", "公司名称", "企业全称", "legalname", "companyname", "legalcompanyname"],
  founded: ["成立年份", "成立时间", "founded", "foundedyear", "yearfounded", "established"],
  email: ["邮箱", "电子邮箱", "联系邮箱", "email", "e-mail", "mail"],
  phone: ["电话", "联系电话", "phone", "tel", "telephone"],
  whatsapp: ["whatsapp"],
  address_en: ["英文地址", "address(en)", "addressen", "englishaddress"],
  address_zh: ["中文地址", "address(zh)", "addresszh", "chineseaddress"],
  address: ["地址", "公司地址", "address"],
  country: ["国家代码", "国家", "country", "countrycode"],
  certifications: ["认证", "资质认证", "资质", "certifications", "certificates", "certification"],
  regions: ["服务地区", "客户地区", "出口地区", "市场", "regions", "markets", "clientregions"],
  slogan_en: ["英文标语", "slogan(en)", "sloganen", "tagline(en)"],
  slogan_zh: ["中文标语", "slogan(zh)", "sloganzh", "tagline(zh)"],
  slogan: ["标语", "slogan", "tagline", "headline"],
  sub_en: ["英文副标语", "subheadline(en)"],
  sub_zh: ["中文副标语", "subheadline(zh)"],
  sub: ["副标语", "subheadline"],
};

const PRODUCT_KEYS: Record<string, string[]> = {
  sku: ["型号", "sku", "model", "产品型号"],
  category: ["分类", "category", "产品分类"],
  summary: ["简介", "summary", "描述", "description", "产品简介"],
  applications: ["应用", "applications", "应用领域", "application"],
  name_en: ["英文名", "英文名称", "name(en)", "nameen"],
  name_zh: ["中文名", "中文名称", "name(zh)", "namezh"],
  attr_material: ["材质", "面料", "材料", "material", "fabric"],
  attr_craft: ["工艺", "制程", "表面处理", "craft", "finish", "process"],
  attr_color: ["颜色", "配色", "color", "colour", "colors"],
  attr_size: ["尺码", "规格范围", "尺寸范围", "size", "sizes", "sizing"],
  attr_moq: ["起订量", "定制方式", "包装", "packaging", "customization"],
};

/** 构造别名到规范字段的查找表。 */
function buildAliasMap(table: Record<string, string[]>): Map<string, string> {
  const map = new Map<string, string>();
  for (const [field, aliases] of Object.entries(table)) {
    for (const alias of aliases) map.set(normalizeKey(alias), field);
  }
  return map;
}

const COMPANY_ALIAS = buildAliasMap(COMPANY_KEYS);
const PRODUCT_ALIAS = buildAliasMap(PRODUCT_KEYS);

const COUNTRY_NAMES: Record<string, string> = {
  中国: "CN", china: "CN", 越南: "VN", vietnam: "VN", 美国: "US", usa: "US",
  德国: "DE", germany: "DE", 日本: "JP", japan: "JP", 印度: "IN", india: "IN",
};

/** 拆分逗号、顿号或分号分隔的列表并去重。 */
function splitList(value: string): string[] {
  return uniqueStrings(value.split(/[,，、;；]/).map((item) => item.trim()).filter(Boolean));
}

/** 忽略大小写去重并保留首次出现的写法。 */
function uniqueStrings(values: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const key = value.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(value.trim());
  }
  return result;
}

/** 解析「- 键: 值」列表项，兼容中英文冒号。 */
function parseKeyValue(line: string): { key: string; value: string } | null {
  const match = line.match(/^[-*+]\s*([^:：]+?)\s*[:：]\s*(.*)$/);
  if (!match) return null;
  return { key: match[1], value: match[2].trim() };
}

/** 拆出行尾「| 来源」标注。 */
function splitTrailingSource(value: string): { value: string; source?: string } {
  const index = value.lastIndexOf("|");
  if (index < 0) return { value: value.trim() };
  const source = value.slice(index + 1).trim();
  return { value: value.slice(0, index).trim(), source: source || undefined };
}

/** 识别「来源: xxx」或「Source: xxx」行。 */
function matchSourceLine(line: string): string | null {
  const match = line.match(/^(?:来源|出处|source|ref)\s*[:：]\s*(.+)$/i);
  return match ? match[1].trim() : null;
}

/** 合并两个多语言文本，已有语言保留原值并返回冲突语言。 */
function mergeLocalized(target: Localized, incoming: Localized): string[] {
  const conflicts: string[] = [];
  for (const [locale, text] of Object.entries(incoming)) {
    if (!text?.trim()) continue;
    const existing = target[locale];
    if (!existing?.trim()) target[locale] = text;
    else if (existing.trim() !== text.trim()) conflicts.push(locale);
  }
  return conflicts;
}

/** 解析参数表行，使用全文行号定位来源，跳过的行转为警告。 */
function collectSpecs(
  lines: Array<{ text: string; line: number }>,
  totalLines: number,
  fileName: string,
  warnings: string[],
): QuantitativeSpec[] {
  if (!lines.length) return [];
  const buffer = new Array<string>(totalLines).fill("");
  for (const item of lines) buffer[item.line - 1] = item.text;
  const { rows, skipped } = parseSpecTable(buffer.join("\n"), fileName);
  for (const line of skipped) {
    warnings.push(`${fileName}#L${line} 参数行缺少数值或列数不符，已跳过`);
  }
  const seen = new Set<string>();
  const specs: QuantitativeSpec[] = [];
  for (const row of rows) {
    if (seen.has(row.key)) {
      warnings.push(`${row.verifiedSource} 参数「${row.label}」重复，已保留第一条`);
      continue;
    }
    seen.add(row.key);
    specs.push({
      key: row.key,
      label: splitLocalizedText(row.label),
      value: row.value,
      unit: row.unit,
      verifiedSource: row.verifiedSource,
    });
  }
  return specs;
}

/** 根据分类名称生成分类条目，英文名缺失时用稳定摘要区分中文分类，避免多品类被合并到同一默认分类。 */
export function categoryFromName(raw: string): DraftCategory {
  const names = splitLocalizedText(raw);
  const label = (names.en ?? Object.values(names)[0] ?? "").trim();
  // 仅有中文名的分类无法生成英文 URL，用名称摘要区分，避免不同分类被合并。
  const slug = slugifyMaterialKey(names.en ?? "") || (label ? `category-${shortDigest(label)}` : DEFAULT_CATEGORY);
  return { slug, names };
}

/** 生成稳定的短摘要（FNV-1a），用于非拉丁文名称的 URL 标识。 */
function shortDigest(value: string): string {
  let hash = 0x811c9dc5;
  for (const char of value) {
    hash ^= char.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(36).padStart(7, "0");
}

/** 将分类合并进草稿，同一标识的多语言名称互相补齐。 */
function upsertCategory(categories: DraftCategory[], category: DraftCategory): void {
  const existing = categories.find((item) => item.slug === category.slug);
  if (existing) mergeLocalized(existing.names, category.names);
  else categories.push({ ...category, names: { ...category.names } });
}

/** 由型号或英文名确定产品标识。 */
function productSlug(sku: string | undefined, names: Localized, fallbackIndex: number): string {
  return (
    slugifyMaterialKey(sku ?? "") ||
    slugifyMaterialKey(names.en ?? "") ||
    `product-${fallbackIndex}`
  );
}

interface MarkdownProductState {
  product: DraftProduct;
  specLines: Array<{ text: string; line: number }>;
  faq?: { question: Localized; answer: Localized; line: number; source?: string };
  headerLine: number;
}

/** 解析资料模板 Markdown（或纯文本），未命中任何模板段落时视为非结构化资料。 */
function parseMarkdownMaterial(fileName: string, text: string): StructuredParseResult {
  const draft = createEmptyMaterialsDraft();
  const warnings: string[] = [];
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  const total = lines.length;
  let section: "none" | "company" | "profile" | "metrics" | "highlights" | "partners" | "process" | "product" | "faq" | "other" = "none";
  let recognized = false;
  const metricLines: Array<{ text: string; line: number }> = [];
  const profile = { zh: [] as string[], en: [] as string[], line: 0, source: undefined as string | undefined };
  const products: MarkdownProductState[] = [];
  let current: MarkdownProductState | undefined;
  const company: { addressEn?: string; addressZh?: string; address?: string; country?: string; countryLine?: number } = {};
  const slogan: Localized = {};
  const subheadline: Localized = {};

  /** 关闭当前 FAQ，问题和答案齐全才保留。 */
  const flushFaq = () => {
    if (!current?.faq) return;
    const faq = current.faq;
    if (Object.keys(faq.question).length && Object.keys(faq.answer).length) {
      current.product.faqs.push({
        question: faq.question,
        answer: faq.answer,
        verifiedSource: faq.source ?? `${fileName}#L${faq.line}`,
      });
    } else {
      warnings.push(`${fileName}#L${faq.line} 常见问题缺少问题或答案，已跳过`);
    }
    current.faq = undefined;
  };

  lines.forEach((rawLine, index) => {
    const lineNo = index + 1;
    const line = rawLine.trim();
    const heading = line.match(/^(#{1,6})\s+(.+?)\s*#*$/);
    if (heading) {
      const level = heading[1].length;
      const title = heading[2].trim();
      if (level >= 3 && current && /^(常见问题|faqs?|q\s*&\s*a|问答)/i.test(title)) {
        flushFaq();
        section = "faq";
        return;
      }
      if (level >= 3 && current) {
        flushFaq();
        section = "product";
        return;
      }
      flushFaq();
      const productMatch = title.match(/^(?:产品|product)\s*[:：]\s*(.+)$/i);
      if (productMatch) {
        recognized = true;
        const names = splitLocalizedText(productMatch[1]);
        current = {
          product: {
            slug: "",
            sku: undefined,
            categorySlug: DEFAULT_CATEGORY,
            names,
            summaries: {},
            specs: [],
            applications: [],
            mediaAssets: [],
            faqs: [],
          },
          specLines: [],
          headerLine: lineNo,
        };
        products.push(current);
        section = "product";
        return;
      }
      current = undefined;
      if (/^(公司信息|企业信息|基本信息|company(\s+info(rmation)?)?|company\s+profile\s+facts)$/i.test(title)) {
        section = "company";
      } else if (/^(公司简介|企业简介|关于我们|about(\s+us)?|company\s+(profile|overview))$/i.test(title)) {
        section = "profile";
      } else if (/^(工厂实力|工厂数据|生产实力|factory(\s+metrics|\s+strength)?|capabilities)$/i.test(title)) {
        section = "metrics";
      } else if (/^(核心优势|企业优势|优势|highlights|advantages|why\s+(us|choose\s+us))$/i.test(title)) {
        section = "highlights";
      } else if (/^(合作品牌|合作伙伴|客户名录|partner\s*brands?|partners|clients)$/i.test(title)) {
        section = "partners";
      } else if (/^(合作流程|工艺流程|定制流程|生产流程|process|workflow|oem\s*process)$/i.test(title)) {
        section = "process";
      } else {
        section = "other";
      }
      if (section !== "other") recognized = true;
      return;
    }
    if (!line) return;

    switch (section) {
      case "company": {
        const kv = parseKeyValue(line);
        if (!kv) return;
        const field = COMPANY_ALIAS.get(normalizeKey(kv.key));
        const { value } = splitTrailingSource(kv.value);
        if (!field || !value) {
          if (!field) warnings.push(`${fileName}#L${lineNo} 未识别的公司字段「${kv.key.slice(0, 40)}」`);
          return;
        }
        switch (field) {
          case "industry": {
            const parsedInd = IndustryKindEnum.safeParse(value.toLowerCase());
            if (parsedInd.success) draft.industry = parsedInd.data;
            break;
          }
          case "brand_en": draft.brandName.en = value; break;
          case "brand_zh": draft.brandName.zh = value; break;
          case "brand_vi": draft.brandName.vi = value; break;
          case "brand": Object.assign(draft.brandName, { ...splitLocalizedText(value), ...draft.brandName }); break;
          case "legal_name": draft.legalName = value; break;
          case "founded": {
            const year = Number(value.match(/\d{4}/)?.[0]);
            if (year >= 1800 && year <= 2100) draft.foundedYear = year;
            else warnings.push(`${fileName}#L${lineNo} 成立年份格式无法识别`);
            break;
          }
          case "email": draft.contact.email = value; break;
          case "phone": draft.contact.phone = value; break;
          case "whatsapp": draft.contact.whatsapp = value; break;
          case "address_en": company.addressEn = value; break;
          case "address_zh": company.addressZh = value; break;
          case "address": company.address = value; break;
          case "country": company.country = value; company.countryLine = lineNo; break;
          case "certifications":
            draft.trustSignals.certifications = uniqueStrings([...draft.trustSignals.certifications, ...splitList(value)]);
            break;
          case "regions":
            draft.trustSignals.clientRegions = uniqueStrings([...draft.trustSignals.clientRegions, ...splitList(value)]);
            break;
          case "slogan_en": slogan.en = value; break;
          case "slogan_zh": slogan.zh = value; break;
          case "slogan": Object.assign(slogan, { ...splitLocalizedText(value), ...slogan }); break;
          case "sub_en": subheadline.en = value; break;
          case "sub_zh": subheadline.zh = value; break;
          case "sub": Object.assign(subheadline, { ...splitLocalizedText(value), ...subheadline }); break;
        }
        return;
      }
      case "profile": {
        const source = matchSourceLine(line);
        if (source) {
          profile.source = source;
          return;
        }
        if (!profile.line) profile.line = lineNo;
        (CJK.test(line) ? profile.zh : profile.en).push(line);
        return;
      }
      case "metrics":
        if (line.startsWith("|")) metricLines.push({ text: rawLine, line: lineNo });
        return;
      case "highlights": {
        const item = line.match(/^[-*+]\s*(.+)$/);
        if (!item) return;
        const cells = item[1].split("|").map((cell) => cell.trim());
        const [title, description, source] = cells;
        if (!title) return;
        draft.highlights.push({
          title: splitLocalizedText(title),
          description: splitLocalizedText(description || title),
          verifiedSource: source || `${fileName}#L${lineNo}`,
        });
        return;
      }
      case "partners": {
        const item = line.match(/^[-*+]\s*(.+)$/);
        if (!item) return;
        const { value, source } = splitTrailingSource(item[1]);
        for (const brand of splitList(value)) {
          if (!draft.partnerBrands.some((b) => b.name.toLowerCase() === brand.toLowerCase())) {
            draft.partnerBrands.push({ name: brand, verifiedSource: source || `${fileName}#L${lineNo}` });
          }
        }
        return;
      }
      case "process": {
        const item = line.match(/^(?:[-*+]|\d+[.)、])\s*(.+)$/);
        if (!item) return;
        const cells = item[1].split("|").map((cell) => cell.trim());
        const [title, description, source] = cells;
        if (!title) return;
        draft.processSteps.push({
          title: splitLocalizedText(title),
          description: splitLocalizedText(description || title),
          verifiedSource: source || `${fileName}#L${lineNo}`,
        });
        return;
      }
      case "product":
      case "faq": {
        if (!current) return;
        if (line.startsWith("|")) {
          current.specLines.push({ text: rawLine, line: lineNo });
          return;
        }
        if (section === "faq") {
          const question = line.match(/^(?:q|问|问题)\s*[:：]\s*(.+)$/i);
          const answer = line.match(/^(?:a|答|回答)\s*[:：]\s*(.+)$/i);
          const source = matchSourceLine(line);
          if (question) {
            flushFaq();
            current.faq = { question: splitLocalizedText(question[1]), answer: {}, line: lineNo };
          } else if (answer && current.faq) {
            current.faq.answer = splitLocalizedText(answer[1]);
          } else if (source && current.faq) {
            current.faq.source = source;
          }
          return;
        }
        const kv = parseKeyValue(line);
        if (!kv) return;
        const field = PRODUCT_ALIAS.get(normalizeKey(kv.key));
        const { value, source } = splitTrailingSource(kv.value);
        if (!field || !value) return;
        const product = current.product;
        if (field === "sku") product.sku = value;
        else if (field === "category") {
          const category = categoryFromName(value);
          product.categorySlug = category.slug;
          upsertCategory(draft.categories, category);
        } else if (field === "summary") mergeLocalized(product.summaries, splitLocalizedText(value));
        else if (field === "applications") product.applications = uniqueStrings([...product.applications, ...splitList(value)]);
        else if (field === "name_en") product.names.en = value;
        else if (field === "name_zh") product.names.zh = value;
        else if (field.startsWith("attr_")) {
          const key = specKey(kv.key);
          if (!key) return;
          product.attributes ??= [];
          if (!product.attributes.some((a) => a.key === key)) {
            product.attributes.push({
              key,
              label: splitLocalizedText(kv.key),
              value: splitLocalizedText(value),
              verifiedSource: source || `${fileName}#L${lineNo}`,
            });
          }
        }
        return;
      }
      default:
        return;
    }
  });
  flushFaq();

  if (Object.keys(slogan).length) {
    draft.valueProposition = { headline: slogan, subheadline };
  }
  if (profile.zh.length || profile.en.length) {
    const summary: Localized = {};
    if (profile.zh.length) summary.zh = profile.zh.join("\n");
    if (profile.en.length) summary.en = profile.en.join("\n");
    draft.companyProfile = { summary, verifiedSource: profile.source ?? `${fileName}#L${profile.line}` };
  }
  const fullAddress: Localized = {};
  if (company.address) Object.assign(fullAddress, splitLocalizedText(company.address));
  if (company.addressEn) fullAddress.en = company.addressEn;
  if (company.addressZh) fullAddress.zh = company.addressZh;
  if (Object.keys(fullAddress).length) {
    draft.contact.addresses.push({
      label: "Headquarters",
      countryCode: resolveCountryCode(company.country, `${fileName}#L${company.countryLine ?? 0}`, warnings),
      fullAddress,
    });
  }
  draft.trustSignals.factoryMetrics = collectSpecs(metricLines, total, fileName, warnings);

  const usedSlugs = new Set<string>();
  products.forEach((state, index) => {
    const product = state.product;
    product.specs = collectSpecs(state.specLines, total, fileName, warnings);
    let slug = productSlug(product.sku, product.names, index + 1);
    if (usedSlugs.has(slug)) {
      warnings.push(`${fileName}#L${state.headerLine} 产品标识「${slug}」重复，已追加序号`);
      slug = `${slug}-${index + 1}`;
    }
    usedSlugs.add(slug);
    product.slug = slug;
    if (!product.categorySlug || !draft.categories.some((c) => c.slug === product.categorySlug)) {
      product.categorySlug = product.categorySlug || DEFAULT_CATEGORY;
    }
    draft.products.push(product);
  });

  draft.warnings = warnings;
  return { draft, recognized, warnings };
}

/** 识别两位国家代码或常见国家名，无法识别时暂记为 CN 并提示核对。 */
function resolveCountryCode(raw: string | undefined, anchor: string, warnings: string[]): string {
  const value = raw?.trim() ?? "";
  if (/^[A-Za-z]{2}$/.test(value)) return value.toUpperCase();
  const mapped = COUNTRY_NAMES[value.toLowerCase()];
  if (mapped) return mapped;
  warnings.push(value ? `${anchor} 国家代码无法识别，暂按 CN 记录，请核对` : "未提供国家代码，暂按 CN 记录，请核对");
  return "CN";
}

/** 按 RFC 4180 解析 CSV，返回每条记录及其起始行号。 */
function parseCsvRecords(text: string): Array<{ cells: string[]; line: number }> {
  const records: Array<{ cells: string[]; line: number }> = [];
  let cells: string[] = [];
  let cell = "";
  let quoted = false;
  let line = 1;
  let recordLine = 1;
  const source = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"') {
        if (source[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        if (ch === "\n") line += 1;
        cell += ch;
      }
      continue;
    }
    if (ch === '"' && cell === "") {
      quoted = true;
    } else if (ch === ",") {
      cells.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && source[i + 1] === "\n") i += 1;
      cells.push(cell);
      if (cells.some((value) => value.trim())) records.push({ cells, line: recordLine });
      cells = [];
      cell = "";
      line += 1;
      recordLine = line;
    } else {
      cell += ch;
    }
  }
  cells.push(cell);
  if (cells.some((value) => value.trim())) records.push({ cells, line: recordLine });
  return records;
}

const CSV_HEADERS = buildAliasMap({
  sku: ["sku", "型号", "model", "产品型号", "款号", "货号", "partno", "partnumber", "itemcode"],
  name_en: ["name_en", "英文名称", "英文名", "englishname", "name(en)", "productname(en)"],
  name_zh: ["name_zh", "中文名称", "中文名", "chinesename", "name(zh)", "productname(zh)"],
  name: ["name", "产品名称", "品名", "productname", "product", "title", "名称"],
  category: ["category", "分类", "产品分类", "系列", "series", "collection"],
  summary: ["summary", "简介", "描述", "description", "产品简介", "说明"],
  applications: ["applications", "应用", "应用领域", "application", "场景"],
  spec_label: ["spec_label", "参数名", "参数", "参数名称", "parameter", "label", "speclabel"],
  spec_value: ["spec_value", "数值", "参数值", "value", "specvalue"],
  spec_unit: ["spec_unit", "单位", "unit", "specunit"],
  source: ["source", "来源", "出处", "ref"],
});

const WIDE_META_FIELDS = new Set(["sku", "name_en", "name_zh", "name", "category", "summary", "applications", "source"]);
const EMPTY_CELL_RE = /^[-—–/]+$|^(?:n\/a|na|none|null|待定|暂无)$/i;
const SIMPLE_VALUE_UNIT_RE = /^([±<>~≤≥]?\s*\d+(?:,\d{3})*(?:\.\d+)?(?:\s*[-–~]\s*\d+(?:,\d{3})*(?:\.\d+)?)?)\s*(mm|cm|m|m²|sqm|kW|MW|W|kg|g|gsm|bar|MPa|kPa|rpm|V|Hz|°C|℃|%|inch|in|pcs|sets|L\/min|m³\/h)$/i;

/** 从宽表列头拆分参数名称与括号单位（例如 `Power (kW)` 或 `工作幅面（mm）`）。 */
function parseWideColumnHeader(rawHeader: string): { label: string; unit?: string } {
  const trimmed = rawHeader.trim();
  const match = trimmed.match(/^(.+?)\s*[(（\[]([^()（）\[\]]{1,16})[)）\]]\s*$/);
  if (match) {
    const label = match[1].trim();
    const candidateUnit = match[2].trim();
    if (label && !/^(?:en|zh|vi|cn|us|required|optional)$/i.test(candidateUnit)) {
      return { label, unit: candidateUnit };
    }
  }
  return { label: trimmed };
}

/** 解析宽格式产品参数表：每行一款产品，其余列按数值自动归入规格参数或定性属性。 */
function parseWideCsvMaterial(
  fileName: string,
  header: { cells: string[]; line: number },
  records: Array<{ cells: string[]; line: number }>,
  columns: Map<string, number>,
): StructuredParseResult {
  const draft = createEmptyMaterialsDraft();
  const warnings: string[] = [];
  const metaIndexes = new Set<number>();
  for (const field of WIDE_META_FIELDS) {
    const idx = columns.get(field);
    if (idx !== undefined) metaIndexes.add(idx);
  }
  const specColumns: Array<{ index: number; key: string; label: string; unit?: string }> = [];
  header.cells.forEach((rawCell, index) => {
    if (metaIndexes.has(index)) return;
    const { label, unit } = parseWideColumnHeader(rawCell);
    const key = specKey(label);
    if (!label || !key) return;
    specColumns.push({ index, key, label, unit });
  });
  if (!specColumns.length) {
    warnings.push(`${fileName} 表头需包含型号或产品名称，以及至少一列规格参数`);
    draft.warnings = warnings;
    return { draft, recognized: false, warnings };
  }

  const read = (cells: string[], field: string) => {
    const index = columns.get(field);
    return index === undefined ? "" : (cells[index] ?? "").trim();
  };
  const byKey = new Map<string, DraftProduct>();
  for (const { cells, line } of records) {
    const anchor = `${fileName}#L${line}`;
    const sku = read(cells, "sku");
    const nameEn = read(cells, "name_en");
    const nameZh = read(cells, "name_zh");
    const rawName = read(cells, "name");
    const splitName = rawName ? splitLocalizedText(rawName) : {};
    const names: Localized = {
      ...splitName,
      ...(nameEn ? { en: nameEn } : {}),
      ...(nameZh ? { zh: nameZh } : {}),
    };
    const identity = (sku || names.en || names.zh || rawName).toLowerCase();
    if (!identity) {
      warnings.push(`${anchor} 缺少型号或产品名称，已跳过`);
      continue;
    }
    let product = byKey.get(identity);
    if (!product) {
      product = {
        slug: productSlug(sku, names, byKey.size + 1),
        sku: sku || undefined,
        categorySlug: DEFAULT_CATEGORY,
        names,
        summaries: {},
        specs: [],
        applications: [],
        mediaAssets: [],
        faqs: [],
      };
      byKey.set(identity, product);
    } else {
      const conflicts = mergeLocalized(product.names, names);
      if (conflicts.length) warnings.push(`${anchor} 产品名称与前文不一致，已保留首次出现的名称`);
    }

    const categoryRaw = read(cells, "category");
    if (categoryRaw) {
      const category = categoryFromName(categoryRaw);
      if (product.categorySlug === DEFAULT_CATEGORY || product.categorySlug === category.slug) {
        product.categorySlug = category.slug;
        upsertCategory(draft.categories, category);
      } else {
        warnings.push(`${anchor} 产品分类与前文不一致，已保留首次出现的分类`);
      }
    }
    const summaryRaw = read(cells, "summary");
    if (summaryRaw) mergeLocalized(product.summaries, splitLocalizedText(summaryRaw));
    const appsRaw = read(cells, "applications");
    if (appsRaw) product.applications = uniqueStrings([...product.applications, ...splitList(appsRaw)]);

    const rowSource = read(cells, "source") || anchor;
    for (const col of specColumns) {
      const cellVal = (cells[col.index] ?? "").trim();
      if (!cellVal || EMPTY_CELL_RE.test(cellVal)) continue;
      if (/[0-9]/.test(cellVal)) {
        const existing = product.specs.find((spec) => spec.key === col.key);
        let value = cellVal;
        let unit = col.unit;
        if (!unit) {
          const splitUnit = cellVal.match(SIMPLE_VALUE_UNIT_RE);
          if (splitUnit) {
            value = splitUnit[1].replace(/\s+/g, " ").trim();
            unit = splitUnit[2];
          }
        }
        if (existing) {
          if (existing.value !== value) warnings.push(`${anchor} 参数「${col.label}」与前文数值冲突，已保留第一条`);
          continue;
        }
        product.specs.push({
          key: col.key,
          label: splitLocalizedText(col.label),
          value,
          ...(unit ? { unit } : {}),
          verifiedSource: rowSource,
        });
      } else {
        product.attributes ??= [];
        const existingAttr = product.attributes.find((attr) => attr.key === col.key);
        if (existingAttr) {
          mergeLocalized(existingAttr.value, splitLocalizedText(cellVal));
        } else {
          product.attributes.push({
            key: col.key,
            label: splitLocalizedText(col.label),
            value: splitLocalizedText(cellVal),
            verifiedSource: rowSource,
          });
        }
      }
    }
  }
  draft.products = Array.from(byKey.values());
  draft.warnings = warnings;
  return { draft, recognized: draft.products.length > 0, warnings };
}

/** 解析产品参数表：同时兼容长格式（每行一条参数）与宽格式 B2B 规格矩阵（每行一款型号、按列展开参数）。 */
function parseCsvMaterial(fileName: string, text: string): StructuredParseResult {
  const draft = createEmptyMaterialsDraft();
  const warnings: string[] = [];
  const records = parseCsvRecords(text);
  const header = records.shift();
  if (!header) {
    warnings.push(`${fileName} 是空表格`);
    return { draft, recognized: false, warnings };
  }
  const columns = new Map<string, number>();
  header.cells.forEach((cell, index) => {
    const field = CSV_HEADERS.get(normalizeKey(cell));
    if (field && !columns.has(field)) columns.set(field, index);
  });
  const hasIdentity = columns.has("sku") || columns.has("name_en") || columns.has("name_zh") || columns.has("name");
  if (!hasIdentity) {
    warnings.push(`${fileName} 表头需包含型号或产品名称、参数名和数值列`);
    draft.warnings = warnings;
    return { draft, recognized: false, warnings };
  }
  if (!columns.has("spec_label") || !columns.has("spec_value")) {
    return parseWideCsvMaterial(fileName, header, records, columns);
  }
  const read = (cells: string[], field: string) => {
    const index = columns.get(field);
    return index === undefined ? "" : (cells[index] ?? "").trim();
  };
  const byKey = new Map<string, DraftProduct>();
  for (const { cells, line } of records) {
    const anchor = `${fileName}#L${line}`;
    const sku = read(cells, "sku");
    const nameEn = read(cells, "name_en");
    const nameZh = read(cells, "name_zh");
    const rawName = read(cells, "name");
    const splitName = rawName ? splitLocalizedText(rawName) : {};
    const names: Localized = {
      ...splitName,
      ...(nameEn ? { en: nameEn } : {}),
      ...(nameZh ? { zh: nameZh } : {}),
    };
    const identity = (sku || names.en || names.zh || rawName).toLowerCase();
    if (!identity) {
      warnings.push(`${anchor} 缺少型号或产品名称，已跳过`);
      continue;
    }
    let product = byKey.get(identity);
    if (!product) {
      product = {
        slug: productSlug(sku, names, byKey.size + 1),
        sku: sku || undefined,
        categorySlug: DEFAULT_CATEGORY,
        names,
        summaries: {},
        specs: [],
        applications: [],
        mediaAssets: [],
        faqs: [],
      };
      byKey.set(identity, product);
    } else {
      const conflicts = mergeLocalized(product.names, names);
      if (conflicts.length) warnings.push(`${anchor} 产品名称与前文不一致，已保留首次出现的名称`);
    }
    const categoryRaw = read(cells, "category");
    if (categoryRaw) {
      const category = categoryFromName(categoryRaw);
      if (product.categorySlug === DEFAULT_CATEGORY || product.categorySlug === category.slug) {
        product.categorySlug = category.slug;
        upsertCategory(draft.categories, category);
      } else {
        warnings.push(`${anchor} 产品分类与前文不一致，已保留首次出现的分类`);
      }
    }
    const label = read(cells, "spec_label");
    const value = read(cells, "spec_value");
    if (!label && !value) continue;
    if (!label || !value || !/[0-9]/.test(value)) {
      warnings.push(`${anchor} 参数名或数值缺失（数值需含数字），已跳过`);
      continue;
    }
    const key = specKey(label);
    const existing = product.specs.find((spec) => spec.key === key);
    if (existing) {
      if (existing.value !== value) warnings.push(`${anchor} 参数「${label}」与前文数值冲突，已保留第一条`);
      continue;
    }
    product.specs.push({
      key,
      label: splitLocalizedText(label),
      value,
      unit: read(cells, "spec_unit") || undefined,
      verifiedSource: read(cells, "source") || anchor,
    });
  }
  draft.products = Array.from(byKey.values());
  draft.warnings = warnings;
  return { draft, recognized: draft.products.length > 0, warnings };
}

/** 解析 JSON：接受草稿结构或完整企业档案，校验问题转为警告。 */
function parseJsonMaterial(fileName: string, text: string): StructuredParseResult {
  const warnings: string[] = [];
  let raw: unknown;
  try {
    raw = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    warnings.push(`${fileName} 不是有效的 JSON`);
    const draft = createEmptyMaterialsDraft();
    draft.warnings = warnings;
    return { draft, recognized: false, warnings };
  }
  if (raw && typeof raw === "object" && !Array.isArray(raw) && "tenantId" in raw) {
    const dossier = EnterpriseDossierSchema.safeParse(raw);
    if (dossier.success) {
      const { tenantId: _t, locales: _l, defaultLocale: _d, domain: _m, customHostnames: _c, ...facts } = dossier.data;
      const draft = MaterialsDraftSchema.parse({ ...facts, sources: [], warnings: [] });
      return { draft, recognized: true, warnings };
    }
  }
  const parsed = MaterialsDraftSchema.safeParse(raw);
  if (!parsed.success) {
    for (const issue of parsed.error.issues.slice(0, 20)) {
      warnings.push(`${fileName} 字段 ${issue.path.join(".") || "(根)"}：${issue.message}`);
    }
    const draft = createEmptyMaterialsDraft();
    draft.warnings = warnings;
    return { draft, recognized: false, warnings };
  }
  const draft = { ...parsed.data, sources: [], warnings };
  return { draft, recognized: true, warnings };
}

/** 按扩展名解析结构化资料；未识别模板时 `recognized` 为 false，由调用方决定是否走 AI 抽取。 */
export function parseStructuredMaterial(fileName: string, text: string): StructuredParseResult {
  const ext = fileName.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? "";
  if (ext === "csv") return parseCsvMaterial(fileName, text);
  if (ext === "json") return parseJsonMaterial(fileName, text);
  return parseMarkdownMaterial(fileName, text);
}

/** 合并多份资料草稿：同一事实以首份为准，冲突写入警告而不静默覆盖。 */
export function mergeMaterialDrafts(drafts: MaterialsDraft[]): MaterialsDraft {
  const merged = createEmptyMaterialsDraft();
  const warnings: string[] = [];
  const pickScalar = (label: string, current: string, next: string | undefined): string => {
    const value = next?.trim() ?? "";
    if (!value) return current;
    if (!current) return value;
    if (current !== value) warnings.push(`${label}在多份资料中不一致，已保留第一份：${current}`);
    return current;
  };

  for (const draft of drafts) {
    warnings.push(...draft.warnings);
    merged.sources.push(...draft.sources);
    if (mergeLocalized(merged.brandName, draft.brandName).length) {
      warnings.push("品牌名称在多份资料中不一致，已保留第一份");
    }
    merged.legalName = pickScalar("公司全称", merged.legalName, draft.legalName);
    if (draft.foundedYear !== undefined) {
      if (merged.foundedYear === undefined) merged.foundedYear = draft.foundedYear;
      else if (merged.foundedYear !== draft.foundedYear) warnings.push(`成立年份在多份资料中不一致，已保留第一份：${merged.foundedYear}`);
    }
    merged.contact.email = pickScalar("联系邮箱", merged.contact.email, draft.contact.email);
    merged.contact.phone = pickScalar("联系电话", merged.contact.phone, draft.contact.phone);
    const whatsapp = pickScalar("WhatsApp", merged.contact.whatsapp ?? "", draft.contact.whatsapp);
    merged.contact.whatsapp = whatsapp || undefined;
    for (const address of draft.contact.addresses) mergeAddress(merged.contact.addresses, address);

    if (draft.valueProposition) {
      if (!merged.valueProposition) {
        merged.valueProposition = {
          headline: { ...draft.valueProposition.headline },
          subheadline: { ...draft.valueProposition.subheadline },
        };
      } else if (
        mergeLocalized(merged.valueProposition.headline, draft.valueProposition.headline).length +
        mergeLocalized(merged.valueProposition.subheadline, draft.valueProposition.subheadline).length
      ) {
        warnings.push("品牌标语在多份资料中不一致，已保留第一份");
      }
    }
    if (draft.companyProfile) {
      if (!merged.companyProfile) {
        merged.companyProfile = { summary: { ...draft.companyProfile.summary }, verifiedSource: draft.companyProfile.verifiedSource };
      } else {
        const before = Object.keys(merged.companyProfile.summary).length;
        if (mergeLocalized(merged.companyProfile.summary, draft.companyProfile.summary).length) {
          warnings.push("公司简介存在多个版本，已保留第一份");
        } else if (Object.keys(merged.companyProfile.summary).length > before) {
          merged.companyProfile.verifiedSource = uniqueStrings([
            ...merged.companyProfile.verifiedSource.split(/,\s*/),
            draft.companyProfile.verifiedSource,
          ]).join(", ");
        }
      }
    }

    if (!merged.industry && draft.industry) merged.industry = draft.industry;
    if (!merged.heroMedia && draft.heroMedia) merged.heroMedia = { ...draft.heroMedia, alt: { ...draft.heroMedia.alt } };
    for (const asset of draft.factoryMedia) {
      if (!merged.factoryMedia.some((m) => m.path === asset.path)) {
        merged.factoryMedia.push({ ...asset, alt: { ...asset.alt } });
      }
    }
    for (const brand of draft.partnerBrands) {
      if (!merged.partnerBrands.some((b) => b.name.toLowerCase() === brand.name.toLowerCase())) {
        merged.partnerBrands.push({ ...brand });
      }
    }
    for (const step of draft.processSteps) {
      const stepTitles = Object.values(step.title).map((v) => v.trim().toLowerCase());
      const hit = merged.processSteps.find((s) =>
        Object.values(s.title).some((v) => stepTitles.includes(v.trim().toLowerCase()))
      );
      if (hit) {
        mergeLocalized(hit.title, step.title);
        mergeLocalized(hit.description, step.description);
      } else {
        merged.processSteps.push({ ...step, title: { ...step.title }, description: { ...step.description } });
      }
    }
    const trust = merged.trustSignals;
    trust.certifications = uniqueStrings([...trust.certifications, ...draft.trustSignals.certifications]);
    trust.clientRegions = uniqueStrings([...trust.clientRegions, ...draft.trustSignals.clientRegions]);
    if (draft.trustSignals.manufacturingMethodology && !trust.manufacturingMethodology) {
      trust.manufacturingMethodology = { ...draft.trustSignals.manufacturingMethodology };
    }
    mergeSpecs(trust.factoryMetrics, draft.trustSignals.factoryMetrics, "工厂实力", warnings);
    for (const highlight of draft.highlights) mergeHighlight(merged.highlights, highlight);
    for (const category of draft.categories) upsertCategory(merged.categories, category);
    for (const product of draft.products) mergeProduct(merged.products, product, warnings);
  }
  merged.warnings = uniqueStrings(warnings);
  return merged;
}

/** 合并地址，多语言地址相同的条目只保留一份。 */
function mergeAddress(target: DraftAddress[], address: DraftAddress): void {
  const values = Object.values(address.fullAddress).map((v) => v.trim().toLowerCase());
  const existing = target.find((item) =>
    Object.values(item.fullAddress).some((v) => values.includes(v.trim().toLowerCase())),
  );
  if (existing) mergeLocalized(existing.fullAddress, address.fullAddress);
  else target.push({ ...address, fullAddress: { ...address.fullAddress } });
}

/** 合并核心优势，标题相同视为同一条。 */
function mergeHighlight(target: DraftHighlight[], highlight: DraftHighlight): void {
  const titles = Object.values(highlight.title).map((v) => v.trim().toLowerCase());
  const existing = target.find((item) =>
    Object.values(item.title).some((v) => titles.includes(v.trim().toLowerCase())),
  );
  if (existing) {
    mergeLocalized(existing.title, highlight.title);
    mergeLocalized(existing.description, highlight.description);
  } else {
    target.push({ ...highlight, title: { ...highlight.title }, description: { ...highlight.description } });
  }
}

/** 按参数键合并量化参数，数值冲突时保留首条并记录来源。 */
function mergeSpecs(target: QuantitativeSpec[], incoming: QuantitativeSpec[], owner: string, warnings: string[]): void {
  for (const spec of incoming) {
    const existing = target.find((item) => item.key === spec.key);
    if (!existing) {
      target.push({ ...spec, label: { ...spec.label } });
      continue;
    }
    mergeLocalized(existing.label, spec.label);
    if (existing.value.trim() !== spec.value.trim() || (existing.unit ?? "") !== (spec.unit ?? "")) {
      warnings.push(
        `${owner}参数「${existing.label.zh ?? existing.label.en ?? existing.key}」数值冲突：${existing.value}${existing.unit ?? ""}（${existing.verifiedSource}）与 ${spec.value}${spec.unit ?? ""}（${spec.verifiedSource}），已保留第一条`,
      );
    }
  }
}

/** 无型号、无英文名时按出现顺序生成的标识，不同资料中同号不代表同一产品。 */
const POSITIONAL_PRODUCT_SLUG = /^product-\d+(?:-\d+)?$/;

/** 判断两份资料中的产品是否为同一产品：型号优先，其次是由型号或英文名生成的标识，最后比对名称。 */
function isSameProduct(a: DraftProduct, b: DraftProduct): boolean {
  const skuA = a.sku && normalizeStyleNumber(a.sku).toLowerCase();
  const skuB = b.sku && normalizeStyleNumber(b.sku).toLowerCase();
  if (skuA && skuB) return skuA === skuB;
  if (a.slug === b.slug && !POSITIONAL_PRODUCT_SLUG.test(a.slug)) return true;
  const names = new Set(Object.values(a.names).map((v) => v.trim().toLowerCase()).filter(Boolean));
  return Object.values(b.names).some((v) => names.has(v.trim().toLowerCase()));
}

/** 产品标识已被其他产品占用时追加序号。 */
function uniqueProductSlug(target: DraftProduct[], slug: string): string {
  let candidate = slug;
  for (let n = 2; target.some((item) => item.slug === candidate); n += 1) candidate = `${slug}-${n}`;
  return candidate;
}

/** 按型号、标识或名称合并产品，补齐缺失字段并记录冲突。 */
function mergeProduct(target: DraftProduct[], product: DraftProduct, warnings: string[]): void {
  const existing = target.find((item) => isSameProduct(item, product));
  if (!existing) {
    target.push({
      ...product,
      slug: uniqueProductSlug(target, product.slug),
      names: { ...product.names },
      summaries: { ...product.summaries },
      specs: product.specs.map((spec) => ({ ...spec, label: { ...spec.label } })),
      ...(product.attributes?.length
        ? {
            attributes: product.attributes.map((attr) => ({
              ...attr,
              label: { ...attr.label },
              value: { ...attr.value },
            })),
          }
        : {}),
      applications: [...product.applications],
      mediaAssets: [...product.mediaAssets],
      faqs: [...product.faqs],
    });
    return;
  }
  const owner = `产品 ${existing.sku ?? existing.slug} 的`;
  if (mergeLocalized(existing.names, product.names).length) warnings.push(`${owner}名称在多份资料中不一致，已保留第一份`);
  if (mergeLocalized(existing.summaries, product.summaries).length) warnings.push(`${owner}简介在多份资料中不一致，已保留第一份`);
  if (!existing.sku && product.sku) existing.sku = product.sku;
  if (existing.categorySlug === DEFAULT_CATEGORY && product.categorySlug !== DEFAULT_CATEGORY) {
    existing.categorySlug = product.categorySlug;
  } else if (product.categorySlug !== DEFAULT_CATEGORY && product.categorySlug !== existing.categorySlug) {
    warnings.push(`${owner}分类在多份资料中不一致，已保留第一份`);
  }
  mergeSpecs(existing.specs, product.specs, owner, warnings);
  if (product.attributes?.length) {
    existing.attributes ??= [];
    for (const attr of product.attributes) {
      const hit = existing.attributes.find((a) => a.key === attr.key);
      if (hit) {
        mergeLocalized(hit.label, attr.label);
        mergeLocalized(hit.value, attr.value);
      } else {
        existing.attributes.push({ ...attr, label: { ...attr.label }, value: { ...attr.value } });
      }
    }
  }
  existing.applications = uniqueStrings([...existing.applications, ...product.applications]);
  existing.mediaAssets.push(...product.mediaAssets);
  for (const faq of product.faqs) {
    const questions = Object.values(faq.question).map((v) => v.trim().toLowerCase());
    const duplicate = existing.faqs.some((item) =>
      Object.values(item.question).some((v) => questions.includes(v.trim().toLowerCase())),
    );
    if (!duplicate) existing.faqs.push(faq);
  }
}

/** 为站点每种语言补齐文本：缺失时依次回退到英文与任意已有语言，全部为空时返回 null。 */
function fillLocales(map: Localized | undefined, locales: string[]): Localized | null {
  const values = Object.entries(map ?? {}).filter(([, v]) => v?.trim());
  if (!values.length) return null;
  const source = Object.fromEntries(values);
  const fallback = source.en ?? values[0][1];
  return Object.fromEntries(locales.map((locale) => [locale, source[locale] ?? fallback]));
}

/** 建站时资料缺失的条目：`field` 为档案字段路径，`label` 为可直接展示的中文说明。 */
export interface MaterialsGap {
  field: string;
  label: string;
}

/** 为站点每种语言填入同一段文本。 */
function sameForLocales(value: string, locales: string[]): Localized {
  return Object.fromEntries(locales.map((locale) => [locale, value]));
}

const GENERIC_CATEGORY_NAMES: Localized = { en: "Products", zh: "产品", vi: "Sản phẩm" };

/**
 * 将人工核对后的草稿组装为企业档案。
 * 只有品牌名称与公司全称都缺失时抛出 MaterialsIncompleteError；其余缺失项留空并在 `gaps` 中列出，
 * 由网站显示「待补充」并生成待补充资料，绝不用推测值填充。
 */
export function buildDossierFromMaterials(
  draft: MaterialsDraft,
  site: { tenantId: string; domain: string; locales: string[]; defaultLocale: string },
): { dossier: EnterpriseDossier; gaps: MaterialsGap[] } {
  const input = MaterialsDraftSchema.parse(draft);
  const locales = site.locales.includes(site.defaultLocale)
    ? Array.from(new Set(site.locales))
    : [site.defaultLocale, ...new Set(site.locales)];
  const gaps: MaterialsGap[] = [];

  const legalName = input.legalName.trim();
  let brandName = fillLocales(input.brandName, locales);
  if (!brandName && !legalName) throw new MaterialsIncompleteError(["品牌名称或公司全称（至少一项）"]);
  if (!brandName) {
    brandName = sameForLocales(legalName, locales);
    gaps.push({ field: "brandName", label: "品牌名称（网站暂用公司全称）" });
  }
  if (!legalName) gaps.push({ field: "legalName", label: "公司全称" });

  const rawEmail = input.contact.email.trim();
  const email = EnterpriseDossierSchema.shape.contact.shape.email.safeParse(rawEmail).success ? rawEmail : "";
  if (!rawEmail) gaps.push({ field: "contact.email", label: "联系邮箱" });
  else if (!email) gaps.push({ field: "contact.email", label: `联系邮箱（「${rawEmail.slice(0, 80)}」格式无效）` });
  const phone = input.contact.phone.trim();
  if (!phone) gaps.push({ field: "contact.phone", label: "联系电话" });

  const addresses = input.contact.addresses.flatMap((address) => {
    const fullAddress = fillLocales(address.fullAddress, locales);
    return fullAddress ? [{ ...address, fullAddress }] : [];
  });
  if (!addresses.length) gaps.push({ field: "contact.addresses", label: "公司地址" });
  if (!input.products.length) gaps.push({ field: "products", label: "至少一个产品（名称、型号与参数）" });

  const products: ProductEntity[] = [];
  for (const product of input.products) {
    const label = product.sku?.trim() || Object.values(product.names).find((v) => v.trim()) || product.slug;
    let names = fillLocales(product.names, locales);
    if (!names) {
      names = sameForLocales(label, locales);
      gaps.push({ field: `products.${product.slug}.names`, label: `产品名称（${label}，网站暂用型号）` });
    }
    const specs = product.specs.flatMap((spec) => {
      if (!/[0-9]/.test(spec.value) || !spec.verifiedSource.trim()) return [];
      return [{ ...spec, label: fillLocales(spec.label, locales) ?? sameForLocales(spec.key, locales) }];
    });
    if (!specs.length) {
      gaps.push({ field: `products.${product.slug}.specs`, label: `产品参数（${label}，需至少一条带数值与来源的参数）` });
    }
    const attributes: ProductAttribute[] = (product.attributes ?? []).flatMap((attr) => {
      if (!attr.verifiedSource.trim()) return [];
      const attrValue = fillLocales(attr.value, locales);
      if (!attrValue) return [];
      return [
        {
          key: attr.key,
          label: fillLocales(attr.label, locales) ?? sameForLocales(attr.key, locales),
          value: attrValue,
          verifiedSource: attr.verifiedSource,
        },
      ];
    });
    const productNames = names;
    const faqs = product.faqs.flatMap((faq) => {
      const question = fillLocales(faq.question, locales);
      const answer = fillLocales(faq.answer, locales);
      return question && answer ? [{ ...faq, question, answer }] : [];
    });
    const { attributes: _rawAttrs, ...restProduct } = product;
    products.push({
      ...restProduct,
      names: productNames,
      summaries: fillLocales(product.summaries, locales) ?? productNames,
      specs,
      ...(attributes.length ? { attributes } : {}),
      faqs,
      mediaAssets: product.mediaAssets.map((asset) => ({ ...asset, alt: fillLocales(asset.alt, locales) ?? productNames })),
    });
  }
  const categories = input.categories.flatMap((category) => {
    const names = fillLocales(category.names, locales);
    if (!names) return [];
    const descriptions = fillLocales(category.descriptions, locales) ?? undefined;
    return [{ ...category, names, ...(descriptions ? { descriptions } : { descriptions: undefined }) }];
  });
  for (const product of products) {
    if (!categories.some((category) => category.slug === product.categorySlug)) {
      categories.push({
        slug: product.categorySlug,
        names: fillLocales(GENERIC_CATEGORY_NAMES, locales) ?? GENERIC_CATEGORY_NAMES,
        descriptions: undefined,
      });
    }
  }

  const headline = fillLocales(input.valueProposition?.headline, locales);
  const profileSummary = fillLocales(input.companyProfile?.summary, locales);
  const highlights = input.highlights.flatMap((item) => {
    const title = fillLocales(item.title, locales);
    if (!title) return [];
    return [{ title, description: fillLocales(item.description, locales) ?? title, verifiedSource: item.verifiedSource }];
  });

  const processSteps = input.processSteps.flatMap((step) => {
    const title = fillLocales(step.title, locales);
    if (!title || !step.verifiedSource.trim()) return [];
    return [{ title, description: fillLocales(step.description, locales) ?? title, verifiedSource: step.verifiedSource }];
  });
  const partnerBrands = input.partnerBrands.filter((b) => b.name.trim() && b.verifiedSource.trim());
  const caseStudies = input.caseStudies.flatMap((cs) => {
    const title = fillLocales(cs.title, locales);
    const industry = fillLocales(cs.industry, locales);
    const summary = fillLocales(cs.summary, locales);
    const outcome = fillLocales(cs.outcome, locales);
    if (!title || !industry || !summary || !outcome || !cs.verifiedSource.trim()) return [];
    const metrics = cs.metrics?.flatMap((m) => {
      const label = fillLocales(m.label, locales);
      return label && m.value.trim() ? [{ label, value: m.value.trim() }] : [];
    });
    return [
      {
        ...cs,
        title,
        industry,
        summary,
        outcome,
        ...(metrics?.length ? { metrics } : { metrics: undefined }),
        ...(cs.image
          ? { image: { ...cs.image, alt: fillLocales(cs.image.alt, locales) ?? title } }
          : {}),
      },
    ];
  });
  const resources = input.resources.flatMap((res) => {
    const title = fillLocales(res.title, locales);
    if (!title || !res.href.trim() || !res.verifiedSource.trim()) return [];
    const description = fillLocales(res.description, locales) ?? undefined;
    return [{ ...res, title, ...(description ? { description } : { description: undefined }) }];
  });
  const testimonials = input.testimonials.flatMap((item) => {
    const quote = fillLocales(item.quote, locales);
    const role = fillLocales(item.role, locales);
    if (!quote || !role || !item.author.trim() || !item.company.trim() || !item.verifiedSource.trim()) {
      return [];
    }
    return [{ ...item, quote, role }];
  });
  const stories = input.stories.flatMap((story) => {
    const title = fillLocales(story.title, locales);
    const body = fillLocales(story.body, locales);
    if (!title || !body || !story.verifiedSource.trim()) return [];
    const eyebrow = fillLocales(story.eyebrow, locales) ?? undefined;
    const ctaLabel = fillLocales(story.ctaLabel, locales) ?? undefined;
    const highlightsList = story.highlights?.flatMap((h) => {
      const filled = fillLocales(h, locales);
      return filled ? [filled] : [];
    });
    return [
      {
        ...story,
        title,
        body,
        ...(eyebrow ? { eyebrow } : { eyebrow: undefined }),
        ...(ctaLabel ? { ctaLabel } : { ctaLabel: undefined }),
        ...(highlightsList?.length ? { highlights: highlightsList } : { highlights: undefined }),
        ...(story.image
          ? { image: { ...story.image, alt: fillLocales(story.image.alt, locales) ?? title } }
          : {}),
      },
    ];
  });
  const defaultBrand = brandName[site.defaultLocale] ?? Object.values(brandName)[0] ?? site.tenantId;
  const heroMedia = input.heroMedia
    ? { ...input.heroMedia, alt: fillLocales(input.heroMedia.alt, locales) ?? sameForLocales(defaultBrand, locales) }
    : undefined;
  const factoryMedia = input.factoryMedia.map((asset) => ({
    ...asset,
    alt: fillLocales(asset.alt, locales) ?? sameForLocales(defaultBrand, locales),
  }));

  const dossier = EnterpriseDossierSchema.parse({
    tenantId: site.tenantId,
    ...(input.industry ? { industry: input.industry as IndustryKind } : {}),
    ...(input.subVertical ? { subVertical: input.subVertical } : {}),
    brandName,
    legalName,
    foundedYear: input.foundedYear,
    locales,
    defaultLocale: site.defaultLocale,
    domain: site.domain,
    customHostnames: [],
    ...(heroMedia ? { heroMedia } : {}),
    ...(factoryMedia.length ? { factoryMedia } : {}),
    ...(partnerBrands.length ? { partnerBrands } : {}),
    ...(processSteps.length ? { processSteps } : {}),
    ...(caseStudies.length ? { caseStudies } : {}),
    ...(resources.length ? { resources } : {}),
    ...(testimonials.length ? { testimonials } : {}),
    ...(stories.length ? { stories } : {}),
    valueProposition: headline
      ? { headline, subheadline: fillLocales(input.valueProposition?.subheadline, locales) ?? {} }
      : undefined,
    contact: {
      email,
      phone,
      whatsapp: input.contact.whatsapp?.trim() || undefined,
      ...(input.contact.socials?.length ? { socials: input.contact.socials } : {}),
      addresses,
    },
    trustSignals: {
      certifications: input.trustSignals.certifications,
      manufacturingMethodology: fillLocales(input.trustSignals.manufacturingMethodology, locales) ?? undefined,
      factoryMetrics: input.trustSignals.factoryMetrics
        .filter((metric) => /[0-9]/.test(metric.value) && metric.verifiedSource.trim())
        .map((metric) => ({ ...metric, label: fillLocales(metric.label, locales) ?? sameForLocales(metric.key, locales) })),
      clientRegions: input.trustSignals.clientRegions,
    },
    companyProfile: profileSummary && input.companyProfile
      ? { summary: profileSummary, verifiedSource: input.companyProfile.verifiedSource }
      : undefined,
    highlights: highlights.length ? highlights : undefined,
    categories,
    products,
  });
  return { dossier, gaps };
}
