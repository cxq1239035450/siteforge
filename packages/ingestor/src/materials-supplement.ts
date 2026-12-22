/**
 * @file 待补充资料生成
 * @description 把建站时缺失的事实整理成资料模板格式的 Markdown：已知值预填，缺失值留空，
 * 客户填好后可直接上传，由资料解析器按模板读回（冒号后为空的项会被跳过）。
 */
import type { MaterialsDraft } from "@siteforge/contracts";
import type { MaterialsGap } from "./materials";

export interface SupplementMeta {
  siteName: string;
  slug: string;
  generatedAt: string;
}

/** 去掉换行与行内「|」，避免预填值破坏模板的行结构。 */
function cell(value: string | undefined): string {
  return (value ?? "").replace(/[\r\n]+/g, " ").replace(/\|/g, "/").trim();
}

/** 生成「- 键: 值」行，缺失项保留空值供客户填写。 */
function line(key: string, value?: string): string {
  const text = cell(value);
  return text ? `- ${key}: ${text}` : `- ${key}: `;
}

/** 按建站缺失清单生成待补充资料 Markdown；没有缺失项时返回 null。 */
export function buildMaterialsSupplement(
  draft: MaterialsDraft,
  gaps: MaterialsGap[],
  meta: SupplementMeta,
): string | null {
  if (!gaps.length) return null;
  const fields = new Set(gaps.map((gap) => gap.field));
  const address = draft.contact.addresses[0];
  const out: string[] = [
    `# 待补充资料：${cell(meta.siteName)}（站点 ${meta.slug}）`,
    "",
    `生成时间：${meta.generatedAt}`,
    "请补齐以下资料。前台只展示已提供的联络信息，并保留在线询盘。",
    "请只填写经过核实的信息，冒号后留空的项不会被导入；填好后保存本文件，在后台「上传资料」中上传即可自动解析。",
    "",
    "## 缺失清单",
    ...gaps.map((gap) => `- [ ] ${gap.label}`),
    "",
    "# 公司信息",
    line("英文品牌", draft.brandName.en),
    line("中文品牌", draft.brandName.zh),
    line("公司全称", draft.legalName),
    line("邮箱", fields.has("contact.email") ? "" : draft.contact.email),
    line("电话", draft.contact.phone),
    line("英文地址", address?.fullAddress.en),
    line("中文地址", address?.fullAddress.zh),
    line("国家代码", address?.countryCode),
  ];

  if (fields.has("products")) {
    out.push(
      "",
      "## 产品填写说明",
      "每个产品新起一段，标题写成「## 产品: 中文名 / English Name」，其下填写「- 型号: 」「- 分类: 」「- 简介: 」，",
      "参数每行一条，格式为「| 参数名称 | 数值 | 单位 | 来源（文件名#页码） |」，数值必须含数字。",
    );
  }

  for (const product of draft.products) {
    const missingName = fields.has(`products.${product.slug}.names`);
    const missingSpecs = fields.has(`products.${product.slug}.specs`);
    if (!missingName && !missingSpecs) continue;
    const sku = product.sku?.trim();
    const title = product.names.zh && product.names.en
      ? `${product.names.zh} / ${product.names.en}`
      : product.names.zh || product.names.en || sku || product.slug;
    out.push("", `## 产品: ${cell(title)}`);
    if (missingName) out.push("（标题目前是型号，请替换为「中文名 / English Name」）");
    out.push(line("型号", sku));
    if (missingSpecs) {
      out.push("参数（每行一条，格式「| 参数名称 | 数值 | 单位 | 来源（文件名#页码） |」，数值必须含数字）：");
    }
  }
  return `${out.join("\n")}\n`;
}
