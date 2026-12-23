import type { EnterpriseDossier } from "@siteforge/contracts";

type Metric = EnterpriseDossier["trustSignals"]["factoryMetrics"][number];

/** 识别金额片段错误拼接、计量对象与人数单位冲突。只隔离可疑数据，不推算替代值。 */
export function metricIssue(metric: Metric) {
  const label = Object.values(metric.label).join(" ");
  if (/(?:销售额|出口.*额|营收|turnover|revenue|sales value|exports? value)/i.test(label) &&
      /\d\s*[MB万亿]\s*\d+\s*[MB万亿]/i.test(metric.value)) return "金额包含多段相连的数量级";
  if (/(?:员工|人数|职工|headcount|employees?|staff)/i.test(label) &&
      /^(?:pieces?|pcs?|件|台|套|kg|m²)$/i.test(metric.unit?.trim() ?? "")) return "人数与单位不符";
}

const factoryUnitsZh: Record<string, string> = {
  staff: "人", employees: "人", pcs: "件", pieces: "件", buildings: "栋", lines: "条", mu: "亩",
  "×100M CNY": "亿元人民币", "×10M CNY": "千万元人民币",
};

/** 不展示存在解析冲突的数值或机器生成的空标签，保留原始指标供管理员核验。 */
export function visibleMetrics(dossier: EnterpriseDossier, locale: string) {
  return dossier.trustSignals.factoryMetrics.filter(metric => !metricIssue(metric) &&
    !/^Verified Metric \d+$/i.test(metric.label[locale] ?? ""))
    .map(metric => locale === "zh" && metric.unit && Object.hasOwn(factoryUnitsZh, metric.unit)
      ? { ...metric, unit: factoryUnitsZh[metric.unit] } : metric);
}
