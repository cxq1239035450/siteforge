"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Collapse,
  Empty,
  Image,
  Input,
  Segmented,
  Select,
  Space,
  Table,
  Tag,
  Tooltip,
  Typography,
} from "antd";
import {
  BgColorsOutlined,
  CheckCircleOutlined,
  EditOutlined,
  ExclamationCircleOutlined,
  ExportOutlined,
  FileProtectOutlined,
  FileTextOutlined,
  FolderOutlined,
  PictureOutlined,
  ReloadOutlined,
  SearchOutlined,
} from "@ant-design/icons";
import type {
  BuildVersions,
  ProductEntity,
  SiteMediaPoolResponse,
  SiteProductsPayload,
} from "@siteforge/contracts";
import {
  fetchBuildVersions,
  fetchSiteMediaPool,
  fetchSiteProducts,
} from "../api";
import "./intake.css";

/** 跨视图跳转上下文参数（与控制台壳层导航契约一致）。 */
export type AdminNavigateOptions = {
  siteSlug?: string;
  route?: string;
  focusProductSku?: string;
};

interface ProductsDossierViewProps {
  selectedSiteSlug: string;
  onNavigate?: (tab: string, options?: AdminNavigateOptions) => void;
}

type CompletenessFilter =
  | "all"
  | "missing-photo"
  | "missing-specs"
  | "missing-faqs"
  | "needs-review";

const LOCALE_LABELS: Record<string, string> = {
  zh: "中文",
  en: "英文",
  vi: "越南语",
  de: "德语",
  fr: "法语",
  es: "西班牙语",
  ja: "日语",
  ko: "韩语",
};

/** 格式化语种展示标签。 */
function formatLocaleLabel(locale: string): string {
  const known = LOCALE_LABELS[locale.toLowerCase()];
  return known ? `${known} (${locale.toUpperCase()})` : locale.toUpperCase();
}

/** 判断媒体路径是否为已核验的非 SVG 实拍位图。 */
function isVerifiedRealPhoto(path?: string): boolean {
  return Boolean(path && path.trim() && !path.trim().toLowerCase().endsWith(".svg"));
}

/** 从 `/media/<file>` 路径提取安全文件名。 */
function extractMediaFilename(path: string): string {
  return path.replace(/^\/media\//, "").replace(/^\/+/, "");
}

/** 构造受鉴权原始素材预览地址（供媒体池未命中时的兜底加载）。 */
function buildRawMediaUrl(siteSlug: string, path: string): string {
  return `/preview/${encodeURIComponent(siteSlug)}/raw/media/${encodeURIComponent(extractMediaFilename(path))}`;
}

/** 构造已发布正式站媒体回退地址。 */
function buildLiveMediaUrl(siteSlug: string, path: string): string {
  return `/sites/${encodeURIComponent(siteSlug)}/media/${encodeURIComponent(extractMediaFilename(path))}`;
}

/** 按当前语种提取多语种字典中的文本，缺失时按默认语种与其余可用语种安全回退。 */
function pickLocaleValue(
  record: Record<string, string> | undefined,
  activeLocale: string,
  defaultLocale: string,
  allLocales: string[]
): { text: string; matchedLocale: string; missingInActive: boolean } {
  if (!record) return { text: "", matchedLocale: "", missingInActive: false };
  const exact = record[activeLocale]?.trim();
  if (exact) return { text: exact, matchedLocale: activeLocale, missingInActive: false };
  const order = [defaultLocale, ...allLocales, ...Object.keys(record)];
  for (const loc of order) {
    const candidate = record[loc]?.trim();
    if (candidate) {
      return { text: candidate, matchedLocale: loc, missingInActive: true };
    }
  }
  return { text: "", matchedLocale: "", missingInActive: false };
}

/** 汇总单款产品的完整度指标与待核对标记，供筛选条与卡片徽标共用。 */
interface ProductHealth {
  realPhotos: ProductEntity["mediaAssets"];
  hasPhoto: boolean;
  hasSpecs: boolean;
  hasFaqs: boolean;
  duplicateSpecKeys: Set<string>;
  hasSpecIssues: boolean;
  hasReviewNote: boolean;
  needsReview: boolean;
  isComplete: boolean;
}

/** 评估单款产品在实拍图、参数、买家问答及人工复核状态上的完整度。 */
function inspectProductHealth(product: ProductEntity): ProductHealth {
  const realPhotos = product.mediaAssets.filter((m) => isVerifiedRealPhoto(m.path));
  const seen = new Set<string>();
  const duplicateSpecKeys = new Set<string>();
  let hasEmptyValueOrSource = false;

  for (const spec of product.specs) {
    if (seen.has(spec.key)) duplicateSpecKeys.add(spec.key);
    seen.add(spec.key);
    if (!spec.value.trim() || !spec.verifiedSource?.trim()) {
      hasEmptyValueOrSource = true;
    }
  }

  const hasPhoto = realPhotos.length > 0;
  const hasSpecs = product.specs.some(
    (s) => /\d/.test(s.value) && Boolean(s.verifiedSource?.trim())
  );
  const hasFaqs = product.faqs.length > 0;
  const hasSpecIssues = duplicateSpecKeys.size > 0 || hasEmptyValueOrSource;
  const hasReviewNote = Boolean(product.reviewNote?.trim());
  const needsReview = hasSpecIssues || hasReviewNote;
  const isComplete = hasPhoto && hasSpecs && hasFaqs && !needsReview;

  return {
    realPhotos,
    hasPhoto,
    hasSpecs,
    hasFaqs,
    duplicateSpecKeys,
    hasSpecIssues,
    hasReviewNote,
    needsReview,
    isComplete,
  };
}

/** 将原稿行号和原始资料页码显示为便于人工复核的溯源徽标。 */
function SourceLabel({ source }: { source?: string }) {
  if (!source?.trim()) return <Tag color="warning">未记录来源</Tag>;
  const line = source.match(/^admin-dossier-intake\.md#L(\d+)$/);
  if (line) {
    return (
      <span className="sf-source-pill" title={source}>
        <FileTextOutlined style={{ color: "#4f46e5" }} />
        建站录入表 · 第 {line[1]} 行
      </span>
    );
  }
  const page = source.match(/^([^#]+)#p(\d+)$/i);
  if (page) {
    return (
      <span className="sf-source-pill" title={source}>
        <FileProtectOutlined style={{ color: "#4f46e5" }} />
        {page[1]} · 第 {page[2]} 页
      </span>
    );
  }
  return (
    <span className="sf-source-pill" title={source}>
      <FileProtectOutlined style={{ color: "#64748b" }} />
      {source}
    </span>
  );
}

/** 带媒体池优先、原始预览与正式站自动回退的产品实拍缩略图组件，杜绝裂图。 */
function ProductThumbnail({
  siteSlug,
  productName,
  photos,
  mediaUrlMap,
}: {
  siteSlug: string;
  productName: string;
  photos: ProductEntity["mediaAssets"];
  mediaUrlMap: Map<string, string>;
}) {
  const orderedPhotos = useMemo(() => {
    const hero = photos.filter((m) => m.isHero);
    const rest = photos.filter((m) => !m.isHero);
    return [...hero, ...rest];
  }, [photos]);

  const primary = orderedPhotos[0];
  const primaryPath = primary?.path ?? "";
  const [fallbackStep, setFallbackStep] = useState<0 | 1 | 2>(0);

  useEffect(() => {
    setFallbackStep(0);
  }, [siteSlug, primaryPath]);

  const resolveUrl = useCallback(
    (path: string, step: 0 | 1): string => {
      if (step === 0) {
        return mediaUrlMap.get(path) ?? buildRawMediaUrl(siteSlug, path);
      }
      return buildLiveMediaUrl(siteSlug, path);
    },
    [mediaUrlMap, siteSlug]
  );

  if (!primary || fallbackStep === 2) {
    return (
      <div
        aria-label={primary ? `${productName} 图片暂不可用` : `${productName} 缺少实拍图`}
        style={{
          inlineSize: 96,
          blockSize: 96,
          flex: "0 0 96px",
          borderRadius: 10,
          border: "1px dashed #cbd5e1",
          background: "#f8fafc",
          color: "#64748b",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 4,
          fontSize: 12,
          textAlign: "center",
          padding: 6,
        }}
      >
        <PictureOutlined style={{ fontSize: 20, color: "#94a3b8" }} />
        <span>{primary ? "暂不可用" : "缺实拍图"}</span>
      </div>
    );
  }

  const primarySrc = resolveUrl(primary.path, fallbackStep);
  const previewItems = orderedPhotos.map((asset) =>
    resolveUrl(asset.path, fallbackStep)
  );

  return (
    <div style={{ position: "relative", inlineSize: 96, blockSize: 96, flex: "0 0 96px" }}>
      <Image.PreviewGroup items={previewItems}>
        <Image
          src={primarySrc}
          alt={`${productName} 实拍图`}
          width={96}
          height={96}
          style={{
            objectFit: "cover",
            borderRadius: 10,
            border: "1px solid #e2e8f0",
            background: "#f8fafc",
          }}
          onError={() => {
            setFallbackStep((prev) => (prev === 0 ? 1 : 2));
          }}
        />
      </Image.PreviewGroup>
      {orderedPhotos.length > 1 ? (
        <span
          style={{
            position: "absolute",
            insetInlineEnd: 4,
            insetBlockEnd: 4,
            padding: "1px 6px",
            borderRadius: 999,
            background: "rgba(15, 23, 42, 0.72)",
            color: "#ffffff",
            fontSize: 11,
            lineHeight: 1.4,
            pointerEvents: "none",
          }}
        >
          {orderedPhotos.length} 张
        </span>
      ) : null}
    </div>
  );
}

/** 渲染多语种对照文本块（单语种模式展示当前语种 + 参考语种；全语种模式并列展示）。 */
function LocalizedTextBlock({
  record,
  localeMode,
  defaultLocale,
  locales,
  strong,
}: {
  record: Record<string, string>;
  localeMode: string;
  defaultLocale: string;
  locales: string[];
  strong?: boolean;
}) {
  if (localeMode === "all") {
    const entries = locales
      .map((loc) => ({ loc, text: record[loc]?.trim() ?? "" }))
      .filter((item) => item.text);
    if (!entries.length) return <span className="muted-text">—</span>;
    return (
      <Space direction="vertical" size={4} style={{ width: "100%" }}>
        {entries.map((item) => (
          <div key={item.loc} style={{ display: "flex", alignItems: "baseline", gap: 6 }}>
            <Tag style={{ fontSize: 11, lineHeight: "18px", flex: "none" }}>
              {item.loc.toUpperCase()}
            </Tag>
            <span style={strong ? { fontWeight: 500, color: "#0f172a" } : undefined}>
              {item.text}
            </span>
          </div>
        ))}
      </Space>
    );
  }

  const picked = pickLocaleValue(record, localeMode, defaultLocale, locales);
  const secondaryLocale = locales.find(
    (loc) =>
      loc !== localeMode &&
      record[loc]?.trim() &&
      record[loc]?.trim() !== picked.text
  );

  return (
    <div>
      <div
        style={{
          fontWeight: strong ? 500 : undefined,
          color: strong ? "#0f172a" : "#334155",
          display: "flex",
          alignItems: "center",
          gap: 6,
          flexWrap: "wrap",
        }}
      >
        <span>{picked.text || "—"}</span>
        {picked.missingInActive && picked.matchedLocale ? (
          <Tag color="default" style={{ fontSize: 11 }}>
            暂示 {picked.matchedLocale.toUpperCase()}
          </Tag>
        ) : null}
      </div>
      {secondaryLocale ? (
        <div className="muted-text" style={{ fontSize: 12, marginTop: 2 }}>
          {secondaryLocale.toUpperCase()}：{record[secondaryLocale]}
        </div>
      ) : null}
    </div>
  );
}

/** 将产品缩略图、分类与属性、完整度状态、参数表、问答与跨模块闭环操作集中呈现。 */
function ProductCard({
  siteSlug,
  product,
  health,
  categoryLabel,
  localeMode,
  linkLocale,
  defaultLocale,
  locales,
  mediaUrlMap,
  canManage,
  isPublished,
  onNavigate,
}: {
  siteSlug: string;
  product: ProductEntity;
  health: ProductHealth;
  categoryLabel: string;
  localeMode: string;
  linkLocale: string;
  defaultLocale: string;
  locales: string[];
  mediaUrlMap: Map<string, string>;
  canManage: boolean;
  isPublished: boolean;
  onNavigate?: (tab: string, options?: AdminNavigateOptions) => void;
}) {
  const primaryName = pickLocaleValue(
    product.names,
    localeMode === "all" ? defaultLocale : localeMode,
    defaultLocale,
    locales
  );
  const displayName = primaryName.text || product.slug;
  const secondaryNames = locales.filter(
    (loc) =>
      loc !== (localeMode === "all" ? defaultLocale : localeMode) &&
      product.names[loc]?.trim() &&
      product.names[loc]?.trim() !== displayName
  );

  const liveProductUrl = `/sites/${encodeURIComponent(siteSlug)}/${encodeURIComponent(linkLocale)}/products/${encodeURIComponent(product.slug)}`;
  const studioProductRoute = `/${linkLocale}/products/${product.slug}`;
  const verifiedAttributes = product.attributes ?? [];

  return (
    <Card className="panel-card sf-intake-card sf-spec-product">
      <div className="sf-intake-row" style={{ alignItems: "flex-start" }}>
        <div style={{ display: "flex", alignItems: "flex-start", gap: 14, minInlineSize: 0, flex: 1 }}>
          <ProductThumbnail
            siteSlug={siteSlug}
            productName={displayName}
            photos={health.realPhotos}
            mediaUrlMap={mediaUrlMap}
          />
          <div style={{ minInlineSize: 0, flex: 1 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <strong style={{ fontSize: 16, color: "#0f172a" }}>{displayName}</strong>
              {product.sku ? <span className="mono-chip">SKU: {product.sku}</span> : null}
              {categoryLabel ? (
                <Tag icon={<FolderOutlined />} color="blue">
                  {categoryLabel}
                </Tag>
              ) : null}
              {primaryName.missingInActive && localeMode !== "all" ? (
                <Tag color="warning">当前语种暂未翻译</Tag>
              ) : null}
            </div>

            {secondaryNames.length > 0 ? (
              <div className="muted-text" style={{ fontSize: 12.5, marginTop: 4 }}>
                {secondaryNames
                  .map((loc) => `${loc.toUpperCase()}：${product.names[loc]}`)
                  .join("  ·  ")}
              </div>
            ) : null}

            <Space wrap size={[6, 6]} style={{ marginTop: 8 }}>
              {health.isComplete ? (
                <Tag icon={<CheckCircleOutlined />} color="success">
                  档案完整
                </Tag>
              ) : null}
              {!health.hasPhoto ? <Tag color="error">缺实拍图</Tag> : null}
              {!health.hasSpecs ? <Tag color="warning">缺量化参数</Tag> : null}
              {!health.hasFaqs ? <Tag color="default">缺买家问答</Tag> : null}
              {health.hasSpecIssues ? (
                <Tag icon={<ExclamationCircleOutlined />} color="warning">
                  参数待核对
                </Tag>
              ) : null}
              <Tag color="geekblue">{product.specs.length} 项量化参数</Tag>
              <Tag>{product.faqs.length} 条买家问答</Tag>
              {health.hasPhoto ? (
                <Tag color="cyan">{health.realPhotos.length} 张实拍图</Tag>
              ) : null}
            </Space>
          </div>
        </div>

        <Space wrap size={8}>
          {onNavigate ? (
            <Tooltip title="直达可视化设计台并定位到此产品详情页，调整首屏横幅与模块样式">
              <Button
                size="small"
                type="primary"
                ghost
                icon={<BgColorsOutlined />}
                onClick={() =>
                  onNavigate("studio", {
                    siteSlug,
                    route: studioProductRoute,
                  })
                }
              >
                设计此产品页
              </Button>
            </Tooltip>
          ) : null}
          {canManage && onNavigate ? (
            <Tooltip title="跳转到企业资料补充核验事实表单，并自动定位到该产品">
              <Button
                size="small"
                icon={<EditOutlined />}
                onClick={() =>
                  onNavigate("profile", {
                    siteSlug,
                    focusProductSku: product.sku || product.slug,
                  })
                }
              >
                补充产品事实
              </Button>
            </Tooltip>
          ) : null}
          <Tooltip
            title={
              isPublished
                ? `在新标签页打开线上正式产品页（${studioProductRoute}）`
                : "站点尚未正式发布上线，可先点击「设计此产品页」预览草稿效果"
            }
          >
            <Button
              size="small"
              icon={<ExportOutlined />}
              disabled={!isPublished}
              href={isPublished ? liveProductUrl : undefined}
              target={isPublished ? "_blank" : undefined}
              rel={isPublished ? "noopener noreferrer" : undefined}
            >
              预览产品页
            </Button>
          </Tooltip>
        </Space>
      </div>

      {health.hasReviewNote ? (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 12 }}
          message={`人工复核备注：${product.reviewNote}`}
        />
      ) : null}

      {Object.values(product.summaries).some((v) => v.trim()) ? (
        <div className="sf-product-summary">
          <LocalizedTextBlock
            record={product.summaries}
            localeMode={localeMode}
            defaultLocale={defaultLocale}
            locales={locales}
          />
        </div>
      ) : null}

      {verifiedAttributes.length > 0 ? (
        <div
          style={{
            marginBottom: 12,
            display: "flex",
            alignItems: "center",
            gap: 6,
            flexWrap: "wrap",
          }}
        >
          <span className="muted-text" style={{ fontSize: 12.5 }}>
            核验外观与属性：
          </span>
          {verifiedAttributes.map((attr) => {
            const labelPicked = pickLocaleValue(
              attr.label,
              localeMode === "all" ? defaultLocale : localeMode,
              defaultLocale,
              locales
            );
            const valuePicked = pickLocaleValue(
              attr.value,
              localeMode === "all" ? defaultLocale : localeMode,
              defaultLocale,
              locales
            );
            return (
              <Tooltip
                key={attr.key}
                title={`来源：${attr.verifiedSource || "未记录"}`}
              >
                <Tag color="purple">
                  {labelPicked.text || attr.key}：{valuePicked.text || "—"}
                </Tag>
              </Tooltip>
            );
          })}
        </div>
      ) : null}

      {product.applications.length > 0 ? (
        <div
          style={{
            marginBottom: 14,
            display: "flex",
            alignItems: "center",
            gap: 6,
            flexWrap: "wrap",
          }}
        >
          <span className="muted-text" style={{ fontSize: 12.5 }}>
            适用工艺场景：
          </span>
          {product.applications.map((app) => (
            <Tag key={app}>{app}</Tag>
          ))}
        </div>
      ) : null}

      <Table
        size="small"
        rowKey="id"
        pagination={false}
        scroll={{ x: 580 }}
        dataSource={product.specs.map((spec, id) => ({ ...spec, id }))}
        locale={{ emptyText: "尚未录入产品技术参数，可点击右上角「补充产品事实」完善" }}
        columns={[
          {
            title: "技术参数名称",
            render: (_, spec) => (
              <div>
                <LocalizedTextBlock
                  record={spec.label}
                  localeMode={localeMode}
                  defaultLocale={defaultLocale}
                  locales={locales}
                  strong
                />
                {health.duplicateSpecKeys.has(spec.key) ? (
                  <Tag color="warning" style={{ marginTop: 4 }}>
                    重名待核对
                  </Tag>
                ) : null}
              </div>
            ),
          },
          {
            title: "核验数值与单位",
            width: 210,
            render: (_, spec) =>
              spec.value.trim() ? (
                <strong className="sf-spec-value">
                  {spec.value}
                  {spec.unit ? ` ${spec.unit}` : ""}
                </strong>
              ) : (
                <Tag color="warning">未填数值</Tag>
              ),
          },
          {
            title: "资料溯源依据",
            width: 240,
            render: (_, spec) => <SourceLabel source={spec.verifiedSource} />,
          },
        ]}
      />

      {product.faqs.length > 0 ? (
        <Collapse
          size="small"
          style={{ marginTop: 16, background: "#f8fafc" }}
          items={product.faqs.map((faq, index) => {
            const qPicked = pickLocaleValue(
              faq.question,
              localeMode === "all" ? defaultLocale : localeMode,
              defaultLocale,
              locales
            );
            return {
              key: String(index),
              label: (
                <span style={{ fontWeight: 500, color: "#0f172a" }}>
                  {qPicked.text || `问答 ${index + 1}`}
                </span>
              ),
              children: (
                <Space direction="vertical" size={8} style={{ width: "100%" }}>
                  {localeMode === "all" ? (
                    <LocalizedTextBlock
                      record={faq.question}
                      localeMode="all"
                      defaultLocale={defaultLocale}
                      locales={locales}
                      strong
                    />
                  ) : null}
                  <div style={{ lineHeight: 1.65 }}>
                    <LocalizedTextBlock
                      record={faq.answer}
                      localeMode={localeMode}
                      defaultLocale={defaultLocale}
                      locales={locales}
                    />
                  </div>
                  <div style={{ marginTop: 2 }}>
                    <SourceLabel source={faq.verifiedSource} />
                  </div>
                </Space>
              ),
            };
          })}
        />
      ) : null}
    </Card>
  );
}

/** 产品与事实档案视图：支持多语种对照、分类与缺项筛选、核验实拍预览及直达设计台/补料闭环。 */
export function ProductsDossierView({
  selectedSiteSlug,
  onNavigate,
}: ProductsDossierViewProps) {
  const [payload, setPayload] = useState<SiteProductsPayload | null>(null);
  const [mediaPool, setMediaPool] = useState<SiteMediaPoolResponse | null>(null);
  const [versions, setVersions] = useState<BuildVersions | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [refreshTick, setRefreshTick] = useState(0);

  const [keyword, setKeyword] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [completenessFilter, setCompletenessFilter] =
    useState<CompletenessFilter>("all");
  const [localeMode, setLocaleMode] = useState<string>("");

  const active = payload?.site_slug === selectedSiteSlug ? payload : null;

  useEffect(() => {
    let disposed = false;
    setPayload(null);
    setMediaPool(null);
    setVersions(null);
    setError("");
    setKeyword("");
    setCategoryFilter("all");
    setCompletenessFilter("all");
    setLocaleMode("");

    if (!selectedSiteSlug) {
      setLoading(false);
      return;
    }

    setLoading(true);
    Promise.all([
      fetchSiteProducts(selectedSiteSlug),
      fetchSiteMediaPool(selectedSiteSlug).catch(() => null),
      fetchBuildVersions(selectedSiteSlug).catch(() => null),
    ])
      .then(([productsData, poolData, versionsData]) => {
        if (disposed) return;
        setPayload(productsData);
        setMediaPool(poolData);
        setVersions(versionsData);
        const preferredLocale =
          productsData.default_locale &&
          productsData.locales.includes(productsData.default_locale)
            ? productsData.default_locale
            : productsData.locales[0] ?? "zh";
        setLocaleMode(preferredLocale);
      })
      .catch((err) => {
        if (!disposed) {
          setError(err instanceof Error ? err.message : "读取产品资料失败");
        }
      })
      .finally(() => {
        if (!disposed) setLoading(false);
      });

    return () => {
      disposed = true;
    };
  }, [selectedSiteSlug, refreshTick]);

  const availableLocales = useMemo(() => {
    const raw = active?.locales?.length ? active.locales : ["zh"];
    return [...new Set(raw)];
  }, [active]);

  const defaultLocale = useMemo(() => {
    if (
      active?.default_locale &&
      availableLocales.includes(active.default_locale)
    ) {
      return active.default_locale;
    }
    return availableLocales[0] ?? "zh";
  }, [active, availableLocales]);

  const effectiveLocaleMode =
    localeMode && (localeMode === "all" || availableLocales.includes(localeMode))
      ? localeMode
      : defaultLocale;

  const linkLocale =
    effectiveLocaleMode === "all" ? defaultLocale : effectiveLocaleMode;

  const mediaUrlMap = useMemo(() => {
    const map = new Map<string, string>();
    if (mediaPool?.site_slug === selectedSiteSlug) {
      for (const item of mediaPool.items) {
        map.set(item.path, item.preview_url);
      }
    }
    return map;
  }, [mediaPool, selectedSiteSlug]);

  const categoryNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const cat of active?.categories ?? []) {
      const picked = pickLocaleValue(
        cat.names,
        linkLocale,
        defaultLocale,
        availableLocales
      );
      map.set(cat.slug, picked.text || cat.slug);
    }
    return map;
  }, [active, linkLocale, defaultLocale, availableLocales]);

  const categoryOptions = useMemo(() => {
    const slugs = new Set<string>();
    const options: Array<{ value: string; label: string }> = [
      { value: "all", label: "全部产品分类" },
    ];
    for (const cat of active?.categories ?? []) {
      slugs.add(cat.slug);
      options.push({
        value: cat.slug,
        label: categoryNameMap.get(cat.slug) ?? cat.slug,
      });
    }
    for (const product of active?.products ?? []) {
      if (product.categorySlug && !slugs.has(product.categorySlug)) {
        slugs.add(product.categorySlug);
        options.push({
          value: product.categorySlug,
          label: product.categorySlug,
        });
      }
    }
    return options;
  }, [active, categoryNameMap]);

  const enrichedProducts = useMemo(
    () =>
      (active?.products ?? []).map((product) => ({
        product,
        health: inspectProductHealth(product),
        categoryLabel:
          categoryNameMap.get(product.categorySlug) ?? product.categorySlug,
      })),
    [active, categoryNameMap]
  );

  const filterCounts = useMemo(() => {
    let missingPhoto = 0;
    let missingSpecs = 0;
    let missingFaqs = 0;
    let needsReview = 0;
    for (const item of enrichedProducts) {
      if (!item.health.hasPhoto) missingPhoto += 1;
      if (!item.health.hasSpecs) missingSpecs += 1;
      if (!item.health.hasFaqs) missingFaqs += 1;
      if (item.health.needsReview) needsReview += 1;
    }
    return {
      all: enrichedProducts.length,
      "missing-photo": missingPhoto,
      "missing-specs": missingSpecs,
      "missing-faqs": missingFaqs,
      "needs-review": needsReview,
    };
  }, [enrichedProducts]);

  const filteredProducts = useMemo(() => {
    const query = keyword.trim().toLowerCase();
    return enrichedProducts.filter(({ product, health, categoryLabel }) => {
      if (categoryFilter !== "all" && product.categorySlug !== categoryFilter) {
        return false;
      }
      if (completenessFilter === "missing-photo" && health.hasPhoto) return false;
      if (completenessFilter === "missing-specs" && health.hasSpecs) return false;
      if (completenessFilter === "missing-faqs" && health.hasFaqs) return false;
      if (completenessFilter === "needs-review" && !health.needsReview) {
        return false;
      }
      if (!query) return true;
      const haystack = [
        product.sku ?? "",
        product.slug,
        categoryLabel,
        ...Object.values(product.names),
        ...Object.values(product.summaries),
        ...product.applications,
        ...product.specs.flatMap((s) => [
          s.key,
          s.value,
          s.unit ?? "",
          ...Object.values(s.label),
        ]),
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(query);
    });
  }, [enrichedProducts, categoryFilter, completenessFilter, keyword]);

  const totalSpecs =
    active?.products.reduce((sum, p) => sum + p.specs.length, 0) ?? 0;
  const totalFaqs =
    active?.products.reduce((sum, p) => sum + p.faqs.length, 0) ?? 0;
  const productsWithPhotos = enrichedProducts.filter(
    (item) => item.health.hasPhoto
  ).length;
  const canManage = Boolean(versions?.can_manage);
  const isPublished = Boolean(versions?.live);
  const hasActiveFilters =
    Boolean(keyword.trim()) ||
    categoryFilter !== "all" ||
    completenessFilter !== "all";

  /** 清空搜索词、分类与缺项筛选条件。 */
  function resetFilters() {
    setKeyword("");
    setCategoryFilter("all");
    setCompletenessFilter("all");
  }

  const completenessOptions: Array<{
    value: CompletenessFilter;
    label: string;
  }> = [
    { value: "all", label: `全部 (${filterCounts.all})` },
    { value: "missing-photo", label: `缺实拍图 (${filterCounts["missing-photo"]})` },
    { value: "missing-specs", label: `缺参数 (${filterCounts["missing-specs"]})` },
    { value: "missing-faqs", label: `缺问答 (${filterCounts["missing-faqs"]})` },
    { value: "needs-review", label: `参数待核对 (${filterCounts["needs-review"]})` },
  ];

  const localeOptions = [
    ...availableLocales.map((loc) => ({
      value: loc,
      label: formatLocaleLabel(loc),
    })),
    ...(availableLocales.length > 1
      ? [{ value: "all", label: "全语种对照" }]
      : []),
  ];

  return (
    <div>
      <div className="page-heading">
        <div>
          <h1>产品与事实档案</h1>
          <p>
            集中核验当前站点的产品实拍图、量化技术参数与买家问答，并可直达页面设计台或补充产品事实。
          </p>
        </div>
        <Space wrap size={8}>
          {active && active.certifications.length > 0 ? (
            <Space wrap size={6}>
              <span className="muted-text" style={{ fontSize: 12.5 }}>
                企业认证资质：
              </span>
              {active.certifications.map((cert) => (
                <Tag key={cert} color="geekblue" style={{ marginInlineEnd: 0 }}>
                  {cert}
                </Tag>
              ))}
            </Space>
          ) : null}
          <Button
            icon={<ReloadOutlined />}
            loading={loading}
            disabled={!selectedSiteSlug}
            onClick={() => setRefreshTick((n) => n + 1)}
          >
            刷新
          </Button>
        </Space>
      </div>

      {active && active.products.length > 0 ? (
        <div className="sf-dossier-stats">
          <div className="sf-dossier-stat-tile">
            <span>在册核验产品</span>
            <strong>{active.products.length}</strong>
          </div>
          <div className="sf-dossier-stat-tile">
            <span>已配实拍图产品</span>
            <strong>
              {productsWithPhotos}/{active.products.length}
            </strong>
          </div>
          <div className="sf-dossier-stat-tile">
            <span>量化技术参数</span>
            <strong>{totalSpecs}</strong>
          </div>
          <div className="sf-dossier-stat-tile">
            <span>已发布买家问答</span>
            <strong>{totalFaqs}</strong>
          </div>
          <div className="sf-dossier-stat-tile">
            <span>国际认证记录</span>
            <strong>{active.certifications.length}</strong>
          </div>
        </div>
      ) : null}

      {error ? (
        <Alert
          showIcon
          type="error"
          message={error}
          action={
            <Button size="small" onClick={() => setRefreshTick((n) => n + 1)}>
              重试
            </Button>
          }
        />
      ) : !active?.products.length ? (
        <Card
          className="panel-card sf-intake-card"
          loading={loading || (Boolean(selectedSiteSlug) && !active)}
        >
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={
              selectedSiteSlug
                ? "当前站点尚未录入核验产品"
                : "请先在上方选择站点查看产品档案"
            }
          />
        </Card>
      ) : (
        <>
          <Card size="small" className="panel-card" style={{ marginBottom: 16 }}>
            <search aria-label="产品档案筛选与语种切换">
              <Space direction="vertical" size={12} style={{ width: "100%" }}>
                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 10,
                  }}
                >
                  <Space wrap size={10}>
                    <Input
                      allowClear
                      aria-label="按款号或关键词搜索产品"
                      prefix={<SearchOutlined style={{ color: "#94a3b8" }} />}
                      placeholder="搜索款号 (SKU)、产品名称、应用场景或参数..."
                      style={{ inlineSize: 300, maxWidth: "100%" }}
                      value={keyword}
                      onChange={(e) => setKeyword(e.target.value)}
                      autoCorrect="off"
                      autoCapitalize="none"
                      spellCheck={false}
                    />
                    <Select
                      aria-label="按产品分类筛选"
                      style={{ minInlineSize: 170 }}
                      value={categoryFilter}
                      onChange={setCategoryFilter}
                      options={categoryOptions}
                      popupMatchSelectWidth={false}
                    />
                    {hasActiveFilters ? (
                      <Button size="small" onClick={resetFilters}>
                        重置筛选
                      </Button>
                    ) : null}
                  </Space>

                  <Space wrap size={8} align="center">
                    <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                      展示语种：
                    </Typography.Text>
                    {localeOptions.length <= 5 ? (
                      <Segmented
                        size="small"
                        aria-label="产品档案语种切换"
                        options={localeOptions}
                        value={effectiveLocaleMode}
                        onChange={(val) => setLocaleMode(String(val))}
                      />
                    ) : (
                      <Select
                        size="small"
                        aria-label="产品档案语种切换"
                        style={{ minInlineSize: 140 }}
                        value={effectiveLocaleMode}
                        onChange={setLocaleMode}
                        options={localeOptions}
                      />
                    )}
                  </Space>
                </div>

                <div
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 10,
                  }}
                >
                  <Space wrap size={[6, 6]}>
                    {completenessOptions.map((opt) => {
                      const activePill = completenessFilter === opt.value;
                      return (
                        <Tag.CheckableTag
                          key={opt.value}
                          checked={activePill}
                          onChange={() => setCompletenessFilter(opt.value)}
                          style={{
                            border: activePill
                              ? "1px solid #4f46e5"
                              : "1px solid #e2e8f0",
                            borderRadius: 999,
                            padding: "2px 10px",
                            fontSize: 12.5,
                          }}
                        >
                          {opt.label}
                        </Tag.CheckableTag>
                      );
                    })}
                  </Space>
                  <Typography.Text
                    type="secondary"
                    style={{ fontSize: 12.5 }}
                    aria-live="polite"
                  >
                    当前显示 {filteredProducts.length} / {active.products.length} 款产品
                  </Typography.Text>
                </div>
              </Space>
            </search>
          </Card>

          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 16 }}
            message="溯源核验提示：每项参数均关联原始检验文件页码或建站录入表行号；点击卡片右上角可直接设计该产品页或补充核验事实。"
          />

          {filteredProducts.length === 0 ? (
            <Card className="panel-card sf-intake-card">
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description="没有符合当前筛选条件的产品"
              >
                <Button onClick={resetFilters}>清除筛选条件</Button>
              </Empty>
            </Card>
          ) : (
            filteredProducts.map(({ product, health, categoryLabel }) => (
              <ProductCard
                key={product.slug}
                siteSlug={selectedSiteSlug}
                product={product}
                health={health}
                categoryLabel={categoryLabel}
                localeMode={effectiveLocaleMode}
                linkLocale={linkLocale}
                defaultLocale={defaultLocale}
                locales={availableLocales}
                mediaUrlMap={mediaUrlMap}
                canManage={canManage}
                isPublished={isPublished}
                onNavigate={onNavigate}
              />
            ))
          )}
        </>
      )}
    </div>
  );
}
