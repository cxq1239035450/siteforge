"use client";

import React, { useEffect, useId, useMemo, useState } from "react";

export type ParametricFacetKind =
  | "material"
  | "dimension"
  | "pressure"
  | "wavelength"
  | "certification"
  | "attribute";

export interface ParametricSpecEntry {
  key?: string;
  label: string;
  value: string;
  unit?: string;
}

export interface ParametricProductItem {
  slug: string;
  sku?: string;
  name: string;
  categoryName?: string;
  keyFacts?: Array<{ label: string; value: string }>;
  specs?: ParametricSpecEntry[];
  attributes?: Array<{ key?: string; label: string; value: string }>;
  tags?: string[];
  certifications?: string[];
}

export interface ParametricFacetOption {
  value: string;
  count: number;
}

export interface ParametricFacetGroup {
  key: string;
  label: string;
  kind: ParametricFacetKind;
  options: ParametricFacetOption[];
}

export interface ParametricFilterClientProps {
  gridId: string;
  products: ParametricProductItem[];
  contactHref: string;
  categoryName?: string;
  locale?: string;
  maxGroups?: number;
}

type SupportedLocale = "en" | "zh" | "vi";

const PARAMETRIC_CHANGE_EVENT = "sf:parametric-filter-change";

const FACET_KIND_PRIORITY: Record<ParametricFacetKind, number> = {
  material: 0,
  dimension: 1,
  pressure: 2,
  wavelength: 3,
  certification: 4,
  attribute: 5,
};

const MATERIAL_RE =
  /material|body|alloy|steel|fabric|gsm|polymer|ceramic|seal|housing|trim|材质|阀体|面料|材料|主体|密封|vật\s*liệu|chất\s*liệu/i;
const PRESSURE_RE =
  /pressure|rating|class\b|pn\b|bar\b|mpa\b|psi\b|torque|load|压力|公称压力|耐压|磅级|áp\s*suất/i;
const WAVELENGTH_RE =
  /wavelength|spectrum|laser|band|nm\b|optics|optical|frequency|波长|波段|光谱|激光|频率|bước\s*sóng/i;
const DIMENSION_RE =
  /size|dn\b|bore|diameter|dimension|port|range|length|width|thickness|accuracy|power|voltage|口径|尺寸|通径|量程|规格|精度|功率|电压|kích\s*thước|dải\s*đo/i;
const CERTIFICATION_RE =
  /cert|standard|compliance|approval|iso\b|api\b|atex|ce\b|ul\b|rohs|fda|sil\b|认证|标准|资质|防爆|chứng\s*nhận|tiêu\s*chuẩn/i;

/** 将站点语言标识归一化为内置三语字典键。 */
function resolveParametricLocale(locale?: string): SupportedLocale {
  if (locale === "zh") return "zh";
  if (locale === "vi") return "vi";
  return "en";
}

/** 构造稳定的参数筛选维度键名，兼容中英文标签。 */
function normalizeFacetKey(label: string, explicitKey?: string): string {
  const raw = (explicitKey || label).trim().toLowerCase();
  const ascii = raw
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return ascii || raw;
}

/** 识别参数项所属的 B2B 工程选型维度（材质、尺寸/量程、压力、波长、认证或通用属性）。 */
export function classifyParametricFacetKind(
  label: string,
  key?: string
): ParametricFacetKind {
  const token = `${key ?? ""} ${label}`.trim();
  if (CERTIFICATION_RE.test(token)) return "certification";
  if (MATERIAL_RE.test(token)) return "material";
  if (PRESSURE_RE.test(token)) return "pressure";
  if (WAVELENGTH_RE.test(token)) return "wavelength";
  if (DIMENSION_RE.test(token)) return "dimension";
  return "attribute";
}

/** 从单款产品真实的 specs、attributes、keyFacts 与 certifications 中提取标准化键值对（按产品去重）。 */
function extractProductFacetPairs(
  product: ParametricProductItem,
  certificationLabel: string,
  tagLabel: string
): Array<{ key: string; label: string; value: string; kind: ParametricFacetKind }> {
  const result: Array<{
    key: string;
    label: string;
    value: string;
    kind: ParametricFacetKind;
  }> = [];
  const seen = new Set<string>();

  const pushEntry = (
    label: string,
    value: string,
    explicitKey?: string,
    forcedKind?: ParametricFacetKind
  ) => {
    const cleanLabel = label.trim();
    const cleanVal = value.trim();
    if (!cleanLabel || !cleanVal || cleanVal.length > 48) return;
    const key = normalizeFacetKey(cleanLabel, explicitKey);
    const dedup = `${key}::${cleanVal.toLowerCase()}`;
    if (seen.has(dedup)) return;
    seen.add(dedup);
    result.push({
      key,
      label: cleanLabel,
      value: cleanVal,
      kind: forcedKind ?? classifyParametricFacetKind(cleanLabel, explicitKey),
    });
  };

  for (const spec of product.specs ?? []) {
    const fullVal = spec.unit
      ? `${spec.value.trim()} ${spec.unit.trim()}`.trim()
      : spec.value.trim();
    pushEntry(spec.label, fullVal, spec.key);
  }

  for (const attr of product.attributes ?? []) {
    pushEntry(attr.label, attr.value, attr.key);
  }

  for (const fact of product.keyFacts ?? []) {
    pushEntry(fact.label, fact.value);
  }

  for (const cert of product.certifications ?? []) {
    pushEntry(certificationLabel, cert, "certification", "certification");
  }

  for (const tag of product.tags ?? []) {
    const clean = tag.trim();
    if (!clean || clean.length > 36) continue;
    if (CERTIFICATION_RE.test(clean)) {
      pushEntry(certificationLabel, clean, "certification", "certification");
    } else {
      pushEntry(tagLabel, clean, "applications-tags", "attribute");
    }
  }

  return result;
}

/**
 * 动态聚合分类产品的真实参数化筛选维度：
 * 严格基于产品实有 specs / attributes / keyFacts / certifications，按 B2B 核心选型维度排序并剔除不可区分的噪声项。
 */
export function aggregateParametricFacets(
  products: readonly ParametricProductItem[],
  options?: {
    maxGroups?: number;
    maxValuesPerGroup?: number;
    certificationLabel?: string;
    tagLabel?: string;
  }
): ParametricFacetGroup[] {
  if (products.length < 2) return [];
  const maxGroups = options?.maxGroups ?? 4;
  const maxValuesPerGroup = options?.maxValuesPerGroup ?? 8;
  const certificationLabel = options?.certificationLabel ?? "Certification";
  const tagLabel = options?.tagLabel ?? "Application";

  const buckets = new Map<
    string,
    {
      key: string;
      label: string;
      kind: ParametricFacetKind;
      values: Map<string, number>;
    }
  >();

  for (const prod of products) {
    const pairs = extractProductFacetPairs(prod, certificationLabel, tagLabel);
    for (const pair of pairs) {
      let bucket = buckets.get(pair.key);
      if (!bucket) {
        bucket = {
          key: pair.key,
          label: pair.label,
          kind: pair.kind,
          values: new Map<string, number>(),
        };
        buckets.set(pair.key, bucket);
      }
      bucket.values.set(pair.value, (bucket.values.get(pair.value) ?? 0) + 1);
    }
  }

  const total = products.length;
  const ranked = [...buckets.values()]
    .map((bucket) => {
      const sortedOptions = [...bucket.values.entries()]
        .filter(([, count]) => count >= 1 && count < total)
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, maxValuesPerGroup)
        .map(([value, count]) => ({ value, count }));
      const sharedHits = sortedOptions.filter((opt) => opt.count >= 2).length;
      return {
        key: bucket.key,
        label: bucket.label,
        kind: bucket.kind,
        options: sortedOptions,
        sharedHits,
      };
    })
    .filter((entry) => entry.options.length >= 2)
    .sort((a, b) => {
      const prioDiff = FACET_KIND_PRIORITY[a.kind] - FACET_KIND_PRIORITY[b.kind];
      if (prioDiff !== 0) return prioDiff;
      if (b.sharedHits !== a.sharedHits) return b.sharedHits - a.sharedHits;
      return a.options.length - b.options.length;
    });

  return ranked.slice(0, maxGroups).map(({ key, label, kind, options: opts }) => ({
    key,
    label,
    kind,
    options: opts,
  }));
}

/**
 * 按多维参数条件过滤产品：
 * 同维度多选为 OR（并集），跨维度筛选为 AND（交集），可选叠加关键词词元匹配。
 */
export function filterParametricProducts<T extends ParametricProductItem>(
  products: readonly T[],
  selectedByGroup: Readonly<Record<string, readonly string[]>>,
  query = "",
  options?: {
    certificationLabel?: string;
    tagLabel?: string;
  }
): T[] {
  const activeEntries = Object.entries(selectedByGroup).filter(
    ([, values]) => Array.isArray(values) && values.length > 0
  );
  const tokens = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (activeEntries.length === 0 && tokens.length === 0) {
    return [...products];
  }

  const certificationLabel = options?.certificationLabel ?? "Certification";
  const tagLabel = options?.tagLabel ?? "Application";

  return products.filter((prod) => {
    const pairs = extractProductFacetPairs(prod, certificationLabel, tagLabel);
    const byKey = new Map<string, Set<string>>();
    for (const pair of pairs) {
      let set = byKey.get(pair.key);
      if (!set) {
        set = new Set<string>();
        byKey.set(pair.key, set);
      }
      set.add(pair.value.toLowerCase());
    }

    for (const [groupKey, wantedValues] of activeEntries) {
      const normalizedKey = normalizeFacetKey(groupKey);
      const prodVals = byKey.get(groupKey) ?? byKey.get(normalizedKey);
      if (!prodVals) return false;
      const groupMatch = wantedValues.some((val) => prodVals.has(val.trim().toLowerCase()));
      if (!groupMatch) return false;
    }

    if (tokens.length > 0) {
      const haystack = [
        prod.name,
        prod.sku ?? "",
        prod.categoryName ?? "",
        ...pairs.map((p) => `${p.label} ${p.value}`),
      ]
        .join(" ")
        .toLowerCase();
      if (!tokens.every((tk) => haystack.includes(tk))) return false;
    }

    return true;
  });
}

/** 构造"带着已选规格询盘"一键跳转 URL，将已选参数维度、分类与命中型号安全编码进查询参数。 */
export function buildParametricRfqHref(params: {
  contactHref: string;
  selectedByGroup: Readonly<Record<string, readonly string[]>>;
  facetLabels?: Readonly<Record<string, string>>;
  categoryName?: string;
  matchedSkus?: readonly string[];
  query?: string;
}): string {
  const { contactHref, selectedByGroup, facetLabels, categoryName, matchedSkus, query } = params;
  const [withoutHash, rawHash] = contactHref.split("#");
  const [basePath, existingQuery] = withoutHash.split("?");
  const search = new URLSearchParams(existingQuery ?? "");

  if (!search.get("intent")) {
    search.set("intent", "quote");
  }
  if (categoryName?.trim()) {
    search.set("category", categoryName.trim().slice(0, 80));
  }

  const specParts: string[] = [];
  for (const [groupKey, values] of Object.entries(selectedByGroup)) {
    const cleanVals = values.map((v) => v.trim()).filter(Boolean);
    if (cleanVals.length === 0) continue;
    const label = (facetLabels?.[groupKey] ?? groupKey).trim().slice(0, 40);
    specParts.push(`${label}: ${cleanVals.join(" / ")}`);
  }
  if (specParts.length > 0) {
    search.set("specs", specParts.join("; ").slice(0, 400));
  }

  const cleanSkus = (matchedSkus ?? [])
    .map((sku) => sku.trim())
    .filter(Boolean)
    .slice(0, 8);
  if (cleanSkus.length > 0 && specParts.length > 0) {
    search.set("skus", cleanSkus.join(","));
  }

  if (query?.trim()) {
    search.set("q", query.trim().slice(0, 80));
  }

  const hash = rawHash ? `#${rawHash}` : "#rfq";
  const qs = search.toString();
  return `${basePath}${qs ? `?${qs}` : ""}${hash}`;
}

const PARAMETRIC_COPY: Record<
  SupportedLocale,
  {
    region: string;
    heading: string;
    certLabel: string;
    tagLabel: string;
    matched: (m: number, total: number) => string;
    selectedCount: (n: number) => string;
    reset: string;
    inquireCta: string;
    inquireWithCount: (n: number) => string;
    emptyHint: string;
  }
> = {
  en: {
    region: "Parametric specification selector",
    heading: "Parametric Selector",
    certLabel: "Certification",
    tagLabel: "Application",
    matched: (m, total) => `${m} / ${total} models match`,
    selectedCount: (n) => `${n} selected`,
    reset: "Clear Specs",
    inquireCta: "Inquire with Selected Specs",
    inquireWithCount: (n) => `Inquire with Selected Specs (${n})`,
    emptyHint: "No exact standard match. Send your selected specs for custom OEM engineering.",
  },
  zh: {
    region: "参数化选型筛选器",
    heading: "参数化选型器",
    certLabel: "认证与标准",
    tagLabel: "应用场景",
    matched: (m, total) => `已匹配 ${m} / ${total} 款型号`,
    selectedCount: (n) => `已选 ${n} 项参数`,
    reset: "清空参数",
    inquireCta: "带着已选规格询盘",
    inquireWithCount: (n) => `带着已选规格询盘 (${n})`,
    emptyHint: "当前组合暂无标准现货，可直接带着已选参数提交非标 OEM 定制询盘。",
  },
  vi: {
    region: "Bộ lọc chọn mẫu theo thông số kỹ thuật",
    heading: "Chọn mẫu theo thông số",
    certLabel: "Chứng nhận",
    tagLabel: "Ứng dụng",
    matched: (m, total) => `Khớp ${m} / ${total} mẫu`,
    selectedCount: (n) => `Đã chọn ${n} tiêu chí`,
    reset: "Xóa bộ lọc",
    inquireCta: "Yêu cầu báo giá theo thông số đã chọn",
    inquireWithCount: (n) => `Yêu cầu báo giá theo thông số (${n})`,
    emptyHint: "Chưa có mẫu tiêu chuẩn trùng khớp. Gửi ngay thông số đã chọn để đặt gia công OEM.",
  },
};

/**
 * 分类页参数化选型器客户端组件：
 * - 基于产品真实 specs/attributes/certifications 动态聚合材质、口径/尺寸、压力、波长、认证等维度；
 * - 零刷新客户端多维筛选（同组 OR / 跨组 AND）并与关键词搜索无冲突协同；
 * - 提供一键“带着已选规格询盘” CTA，将所选规格与匹配型号直接带入联系页 RFQ 表单。
 */
export function ParametricFilterClient({
  gridId,
  products,
  contactHref,
  categoryName,
  locale,
  maxGroups = 4,
}: ParametricFilterClientProps) {
  const uiLocale = resolveParametricLocale(locale);
  const copy = PARAMETRIC_COPY[uiLocale];
  const headingId = useId();
  const [selectedByGroup, setSelectedByGroup] = useState<Record<string, string[]>>({});
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setReady(true);
  }, []);

  const facets = useMemo(
    () =>
      aggregateParametricFacets(products, {
        maxGroups,
        certificationLabel: copy.certLabel,
        tagLabel: copy.tagLabel,
      }),
    [products, maxGroups, copy.certLabel, copy.tagLabel]
  );

  const facetLabels = useMemo(
    () => Object.fromEntries(facets.map((group) => [group.key, group.label])),
    [facets]
  );

  const matchedProducts = useMemo(
    () =>
      filterParametricProducts(products, selectedByGroup, "", {
        certificationLabel: copy.certLabel,
        tagLabel: copy.tagLabel,
      }),
    [products, selectedByGroup, copy.certLabel, copy.tagLabel]
  );

  const selectedCount = useMemo(
    () => Object.values(selectedByGroup).reduce((sum, list) => sum + list.length, 0),
    [selectedByGroup]
  );

  const matchedSlugSet = useMemo(
    () => new Set(matchedProducts.map((item) => item.slug)),
    [matchedProducts]
  );

  useEffect(() => {
    if (typeof document === "undefined") return;
    const grid = document.getElementById(gridId);
    if (!grid) return;
    const cards = Array.from(grid.querySelectorAll<HTMLElement>(".sf-product-card"));
    for (const card of cards) {
      const slug = card.dataset.sfSlug ?? "";
      const allowedByParametric = selectedCount === 0 || (slug ? matchedSlugSet.has(slug) : true);
      if (allowedByParametric) {
        delete card.dataset.sfParametricHidden;
      } else {
        card.dataset.sfParametricHidden = "true";
      }
      const hiddenBySearch = card.dataset.sfSearchHidden === "true";
      card.toggleAttribute("hidden", !allowedByParametric || hiddenBySearch);
    }
    window.dispatchEvent(
      new CustomEvent(PARAMETRIC_CHANGE_EVENT, {
        detail: { gridId, matchedCount: matchedProducts.length, selectedCount },
      })
    );
  }, [gridId, matchedSlugSet, matchedProducts.length, selectedCount]);

  if (facets.length === 0) return null;

  /** 切换某个参数维度下的单个规格值选中状态。 */
  function toggleOption(groupKey: string, value: string) {
    setSelectedByGroup((prev) => {
      const current = prev[groupKey] ?? [];
      const nextValues = current.includes(value)
        ? current.filter((v) => v !== value)
        : [...current, value];
      const next = { ...prev };
      if (nextValues.length === 0) {
        delete next[groupKey];
      } else {
        next[groupKey] = nextValues;
      }
      return next;
    });
  }

  /** 清空全部已选参数筛选条件。 */
  function handleReset() {
    setSelectedByGroup({});
  }

  const rfqHref = buildParametricRfqHref({
    contactHref,
    selectedByGroup,
    facetLabels,
    categoryName,
    matchedSkus: matchedProducts
      .map((item) => item.sku || item.name)
      .filter(Boolean),
  });

  return (
    <section
      className="sf-parametric-filter"
      role="region"
      aria-labelledby={headingId}
      data-parametric-selector="true"
    >
      <div className="sf-parametric-head">
        <div className="sf-parametric-title-wrap">
          <h3 id={headingId} className="sf-parametric-title">
            {copy.heading}
          </h3>
          <output className="sf-parametric-status" aria-live="polite">
            {copy.matched(matchedProducts.length, products.length)}
          </output>
          {selectedCount > 0 ? (
            <span className="sf-parametric-selected-badge">
              {copy.selectedCount(selectedCount)}
            </span>
          ) : null}
        </div>

        <div className="sf-parametric-actions">
          {selectedCount > 0 ? (
            <button
              type="button"
              className="sf-range-reset"
              disabled={!ready}
              onClick={handleReset}
            >
              {copy.reset}
            </button>
          ) : null}
          <a
            href={rfqHref}
            className="sf-btn sf-parametric-rfq-cta"
            data-parametric-rfq-cta="true"
          >
            <span>
              {selectedCount > 0 ? copy.inquireWithCount(selectedCount) : copy.inquireCta}
            </span>
            <span aria-hidden="true">→</span>
          </a>
        </div>
      </div>

      <div className="sf-parametric-groups">
        {facets.map((group) => {
          const activeValues = selectedByGroup[group.key] ?? [];
          return (
            <fieldset
              key={group.key}
              className="sf-parametric-group"
              data-facet-kind={group.kind}
            >
              <legend className="sf-parametric-legend">{group.label}</legend>
              <div className="sf-parametric-chips">
                {group.options.map((opt) => {
                  const isActive = activeValues.includes(opt.value);
                  return (
                    <button
                      key={`${group.key}-${opt.value}`}
                      type="button"
                      className="sf-facet-chip sf-parametric-chip"
                      aria-pressed={isActive}
                      disabled={!ready}
                      onClick={() => toggleOption(group.key, opt.value)}
                    >
                      <span>{opt.value}</span>
                      <span className="sf-range-pill-count">{opt.count}</span>
                    </button>
                  );
                })}
              </div>
            </fieldset>
          );
        })}
      </div>

      {selectedCount > 0 && matchedProducts.length === 0 ? (
        <div className="sf-parametric-empty" role="status">
          <span>{copy.emptyHint}</span>
          <a href={rfqHref} className="sf-btn sf-btn-secondary">
            {copy.inquireWithCount(selectedCount)} →
          </a>
        </div>
      ) : null}
    </section>
  );
}
