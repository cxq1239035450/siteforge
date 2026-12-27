"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Empty,
  Input,
  List,
  Progress,
  Segmented,
  Skeleton,
  Space,
  Tag,
  Tooltip,
  message,
} from "antd";
import {
  ArrowRightOutlined,
  DownloadOutlined,
  FileSearchOutlined,
  GlobalOutlined,
  LinkOutlined,
  ReadOutlined,
  ReloadOutlined,
} from "@ant-design/icons";
import type {
  AuditFinding,
  SessionProfile,
  SiteAuditPayload,
  TenantSiteItem,
} from "@siteforge/contracts";
import { fetchSiteProducts, fetchSites, runSiteAudit } from "../api";
import "./seo-audit.css";

/** 跨工作区联动跳转参数契约。 */
export interface AdminNavigateOptions {
  siteSlug?: string;
  route?: string;
  focusProductSku?: string;
}

interface SeoGeoAuditViewProps {
  session: SessionProfile;
  selectedSiteSlug: string;
  onNavigate?: (tab: string, options?: AdminNavigateOptions) => void;
}

interface QuickRouteOption {
  label: string;
  url: string;
}

interface FixDestination {
  tab: string;
  label: string;
  options?: AdminNavigateOptions;
}

type DimensionFilter = "all" | "SEO" | "GEO";
type SeverityFilter = "all" | AuditFinding["severity"];

const checks = {
  "gatekeeper-indexing": [
    "SEO",
    "索引准入与规范网址",
    "校验 Canonical 规范网址与编译路由一致性",
    "校验 Canonical、meta robots 与索引指令",
  ],
  "i18n-hreflang": [
    "SEO",
    "多语种 Hreflang 互链",
    "校验 x-default 默认语言、译文路由与双向回链",
    "校验 html[lang]、多语言 alternate 与目录规范",
  ],
  "cwv-performance": [
    "SEO",
    "首屏媒体与图像标记",
    "",
    "校验 LCP 主图 fetchpriority、懒加载冲突与 alt 属性",
  ],
  "snippability-parsing": [
    "GEO",
    "AI 片段抽取与语义结构",
    "校验产品规格表与买家 FAQ 问答区块完整性",
    "校验唯一 H1 主标题、语义化 HTML 表格与折叠问答",
  ],
  "eeat-geo-evidence": [
    "GEO",
    "量化事实与溯源锚点",
    "核对每项规格是否绑定原始资料出处字段",
    "统计量化技术参数密度并拦截无依据夸大宣传词",
  ],
  "schema-parity": [
    "GEO",
    "JSON-LD 与正文一致性",
    "交叉核对 Product / FAQPage 结构化数据与区块字段",
    "交叉核对页面 JSON-LD 脚本与可见静态正文文本",
  ],
} as const;

const LAYER_SCORE_KEYS: Record<
  AuditFinding["layer"],
  keyof SiteAuditPayload["scores"]
> = {
  "gatekeeper-indexing": "gatekeeperIndexing",
  "i18n-hreflang": "i18nHreflang",
  "cwv-performance": "cwvPerformance",
  "snippability-parsing": "snippabilityParsing",
  "eeat-geo-evidence": "eeatGeoEvidence",
  "schema-parity": "schemaParity",
};

const EXTRACTION_MODE_LABELS: Record<string, string> = {
  "crawler-hub": "爬虫中枢",
  "firecrawl-api": "Firecrawl",
  direct: "直连抓取",
};

const layers = Object.keys(checks) as AuditFinding["layer"][];
const levels: Record<AuditFinding["severity"], string> = {
  blocker: "阻断项",
  warning: "警告",
  opportunity: "优化建议",
};
const colors: Record<AuditFinding["severity"], string> = {
  blocker: "error",
  warning: "warning",
  opportunity: "geekblue",
};

/** 将单页抓取模式标识转换为运营可读中文名称。 */
function formatExtractionMode(mode?: string): string {
  if (!mode) return "直连抓取";
  return EXTRACTION_MODE_LABELS[mode] ?? mode;
}

/** 按 0-100 分值区间返回三档视觉语义样式名。 */
function scoreTierClass(score: number): "is-ok" | "is-warn" | "is-danger" {
  if (score >= 90) return "is-ok";
  if (score >= 60) return "is-warn";
  return "is-danger";
}

/** 将每条审计问题精确映射到可编辑修复的目标运营模块。 */
function resolveFixDestination(finding: AuditFinding): FixDestination {
  const id = finding.id.toUpperCase();
  const routeOption: AdminNavigateOptions | undefined =
    finding.urlOrFile.startsWith("/") ? { route: finding.urlOrFile } : undefined;

  if (
    id.includes("FAQ_COVERAGE") ||
    id.includes("FAQ_REPETITION") ||
    id.startsWith("GEO_EXPAND_BUYER_FAQ") ||
    id.includes("SCHEMA_FAQ")
  ) {
    return { tab: "maintain", label: "去修复 · 运维飞轮" };
  }
  if (
    id.includes("MISSING_SOURCE") ||
    id.includes("MODEL_MEASUREMENT_MISSING") ||
    id.includes("PRODUCT_MISSING_SPECS") ||
    id.startsWith("GEO_LOW_SPEC_DENSITY") ||
    id.includes("PRODUCT_PAGE_MISSING_HTML_SPEC_TABLE") ||
    id.includes("LOW_GEO_QUANTITATIVE_DENSITY") ||
    id.includes("PRODUCT_SCHEMA") ||
    id.includes("SCHEMA_PRODUCT")
  ) {
    return { tab: "profile", label: "去修复 · 企业资料" };
  }
  if (
    id.includes("IMAGES_MISSING_ALT") ||
    id.includes("LCP_IMAGE_CONFLICTING_LAZY") ||
    id.includes("H1_STRUCTURE_ISSUE") ||
    id.includes("PROMOTIONAL_FLUFF_DETECTED")
  ) {
    return {
      tab: "studio",
      label: "去修复 · 页面设计",
      options: routeOption,
    };
  }
  if (
    id.includes("CANONICAL") ||
    id.includes("ALTERNATE") ||
    id.includes("HREFLANG") ||
    id.includes("X_DEFAULT") ||
    id.includes("I18N_") ||
    id.includes("ROBOTS_") ||
    id.includes("META_NOINDEX") ||
    id.includes("META_NOSNIPPET") ||
    id.includes("QUERY_PARAM_LOCALE") ||
    id.includes("MISSING_HTML_LANG")
  ) {
    return { tab: "maintain", label: "去修复 · 运维飞轮" };
  }

  switch (finding.layer) {
    case "gatekeeper-indexing":
    case "i18n-hreflang":
    case "snippability-parsing":
      return { tab: "maintain", label: "去修复 · 运维飞轮" };
    case "cwv-performance":
      return {
        tab: "studio",
        label: "去修复 · 页面设计",
        options: routeOption,
      };
    case "eeat-geo-evidence":
    case "schema-parity":
      return { tab: "profile", label: "去修复 · 企业资料" };
  }
}

/** 对 CSV 单元格进行转义并防御公式注入。 */
function escapeCsvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

/** 生成可读的 6 层 SEO/GEO 体检 Markdown 报告文本。 */
function buildAuditMarkdown(report: SiteAuditPayload, slug: string): string {
  const isHtml = report.scope === "html";
  const auditedAt = new Date(report.auditedAt).toLocaleString("zh-CN", {
    hour12: false,
  });
  const lines: string[] = [
    `# SiteForge 6 层 SEO & GEO 体检报告`,
    ``,
    `- **站点标识**：\`${slug}\``,
    `- **体检目标**：${report.target}`,
    `- **体检方式**：${isHtml ? `单页实时抓取（${formatExtractionMode(report.extractionMode)}）` : "整站编译清单静态体检"}`,
    `- **执行时间**：${auditedAt}`,
    `- **综合评分**：**${report.overallScore} / 100**`,
    `- **关键指标**：覆盖页面 ${report.metrics.pagesAudited} 个 ｜ 量化参数 ${report.metrics.quantitativeFactsCount} 条 ｜ 规格表格 ${report.metrics.tablesCount} 张 ｜ FAQ ${report.metrics.faqItemsCount} 条 ｜ JSON-LD 实体 ${report.metrics.jsonLdEntitiesValidated} 个`,
    ``,
    `## 六层维度得分`,
    ``,
    `| 所属维度 | 检查层级 | 得分 | 状态 |`,
    `| --- | --- | --- | --- |`,
  ];

  const allFindings = [...report.confirmedBlockers, ...report.recommendations];
  for (const key of layers) {
    const checked = report.checkedLayers?.includes(key) ?? false;
    const score = report.scores[LAYER_SCORE_KEYS[key]];
    const count = allFindings.filter((f) => f.layer === key).length;
    lines.push(
      `| ${checks[key][0]} | ${checks[key][1]} | ${checked ? `${score} / 100` : "未纳入"} | ${!checked ? "未检查" : count === 0 ? "通过" : `${count} 项待处理`} |`
    );
  }

  lines.push(``, `## 诊断发现与整改建议（共 ${allFindings.length} 项）`, ``);
  if (allFindings.length === 0) {
    lines.push(`本次体检未发现阻断项或待优化问题。`);
  } else {
    allFindings.forEach((item, index) => {
      const dest = resolveFixDestination(item);
      lines.push(
        `### ${index + 1}. [${levels[item.severity]}] ${item.message}`,
        `- **层级**：${checks[item.layer][0]} · ${checks[item.layer][1]}`,
        `- **定位**：\`${item.urlOrFile}\``,
        ...(item.evidence ? [`- **实测证据**：${item.evidence}`] : []),
        `- **整改建议**：${item.remediation}`,
        `- **建议入口**：${dest.label}`,
        ``
      );
    });
  }
  return lines.join("\n");
}

/** 生成带 UTF-8 BOM 的审计问题清单 CSV 文本。 */
function buildAuditCsv(report: SiteAuditPayload): string {
  const header = [
    "严重级别",
    "所属维度",
    "检查层级",
    "层级得分",
    "页面或路径",
    "问题说明",
    "实测证据",
    "整改建议",
    "建议修复入口",
  ];
  const allFindings = [...report.confirmedBlockers, ...report.recommendations];
  const rows = allFindings.map((item) => {
    const score = report.scores[LAYER_SCORE_KEYS[item.layer]];
    const dest = resolveFixDestination(item);
    return [
      levels[item.severity],
      checks[item.layer][0],
      checks[item.layer][1],
      String(score),
      item.urlOrFile,
      item.message,
      item.evidence ?? "",
      item.remediation,
      dest.label,
    ].map(escapeCsvCell).join(",");
  });
  return `\uFEFF${[header.map(escapeCsvCell).join(","), ...rows].join("\r\n")}\r\n`;
}

/** 触发浏览器下载本地文本报告并及时释放对象 URL。 */
function triggerTextDownload(
  content: string,
  filename: string,
  mimeType: string
): void {
  const blob = new Blob([content], { type: mimeType });
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = filename;
  link.style.display = "none";
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  }
}

/** 按站点切换重建视图，避免显示上一家企业的审计报告。 */
export function SeoGeoAuditView(props: SeoGeoAuditViewProps) {
  return (
    <AuditWorkspace
      key={props.selectedSiteSlug + ":" + props.session.role}
      {...props}
    />
  );
}

/** 把站点编译清单诊断和外部单页 HTML 抓取诊断放在隔离的请求上下文中。 */
function AuditWorkspace({
  session,
  selectedSiteSlug,
  onNavigate,
}: SeoGeoAuditViewProps) {
  const [messageApi, contextHolder] = message.useMessage();
  const [mode, setMode] = useState<"site" | "url">("site");
  const [target, setTarget] = useState("");
  const [task, setTask] = useState<DimensionFilter>("all");
  const [severity, setSeverity] = useState<SeverityFilter>("all");
  const [keyword, setKeyword] = useState("");
  const [layer, setLayer] = useState<AuditFinding["layer"] | null>(null);
  const [loading, setLoading] = useState(false);
  const [report, setReport] = useState<SiteAuditPayload | null>(null);
  const [error, setError] = useState("");
  const [siteMeta, setSiteMeta] = useState<TenantSiteItem | null>(null);
  const [quickRoutes, setQuickRoutes] = useState<QuickRouteOption[]>([]);
  const requestId = useRef(0);
  const isAdmin = session.role === "admin";
  const external = isAdmin && mode === "url";

  /** 仅最后一次请求可以更新报告，失败时不保留旧检查结论。 */
  async function execute(url?: string) {
    const id = ++requestId.current;
    setError("");
    setLoading(true);
    setReport(null);
    setLayer(null);
    try {
      const result = await runSiteAudit(selectedSiteSlug, url);
      if (requestId.current === id) setReport(result);
    } catch (err) {
      if (requestId.current === id)
        setError(
          err instanceof Error ? err.message : "检查未完成，请稍后重试。"
        );
    } finally {
      if (requestId.current === id) setLoading(false);
    }
  }

  useEffect(() => {
    if (selectedSiteSlug && !external) void execute();
    return () => {
      requestId.current++;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [external, selectedSiteSlug]);

  /** 管理员模式下静默读取当前站点域名与产品路由，供单页抽检快速点选。 */
  useEffect(() => {
    if (!isAdmin || !selectedSiteSlug) return;
    let active = true;
    Promise.all([
      fetchSites().catch(() => [] as TenantSiteItem[]),
      fetchSiteProducts(selectedSiteSlug).catch(() => null),
    ]).then(([sites, productsPayload]) => {
      if (!active) return;
      const current = sites.find((s) => s.slug === selectedSiteSlug) ?? null;
      setSiteMeta(current);
      const baseDomain = current?.domain?.replace(/\/$/, "") ?? "";
      const defaultLocale =
        current?.default_locale ?? productsPayload?.default_locale ?? "en";
      const options: QuickRouteOption[] = [];
      const seen = new Set<string>();
      const pushOption = (label: string, url: string) => {
        if (!url || seen.has(url)) return;
        seen.add(url);
        options.push({ label, url });
      };

      if (baseDomain && /^https?:\/\//i.test(baseDomain)) {
        pushOption(
          `站点首页 (/${defaultLocale})`,
          `${baseDomain}/${defaultLocale}`
        );
        for (const loc of current?.locales ?? []) {
          if (loc !== defaultLocale && options.length < 3) {
            pushOption(`多语首页 (/${loc})`, `${baseDomain}/${loc}`);
          }
        }
        pushOption(`常见问题页`, `${baseDomain}/${defaultLocale}/faq`);
        for (const product of (productsPayload?.products ?? []).slice(0, 3)) {
          const title =
            product.names.zh ?? product.names.en ?? product.slug;
          pushOption(
            `产品页 · ${title}`,
            `${baseDomain}/${defaultLocale}/products/${product.slug}`
          );
        }
      } else if (typeof window !== "undefined") {
        const previewPath =
          current?.preview_url || `/sites/${selectedSiteSlug}/${defaultLocale}`;
        pushOption(
          `站点预览首页`,
          `${window.location.origin}${previewPath}`
        );
      }
      setQuickRoutes(options);
    });
    return () => {
      active = false;
    };
  }, [isAdmin, selectedSiteSlug]);

  /** 清除过期报告，切换范围时取消尚未返回的结果。 */
  function clearResult() {
    requestId.current++;
    setReport(null);
    setError("");
    setLoading(false);
    setTask("all");
    setSeverity("all");
    setKeyword("");
    setLayer(null);
  }

  /** 导出当前审计结果为 Markdown 或 CSV 文件。 */
  function handleExport(format: "md" | "csv") {
    if (!report) return;
    if (format === "md") {
      triggerTextDownload(
        buildAuditMarkdown(report, selectedSiteSlug),
        `${selectedSiteSlug}-seo-geo-audit.md`,
        "text/markdown;charset=utf-8"
      );
      void messageApi.success("已导出 Markdown 体检报告");
      return;
    }
    triggerTextDownload(
      buildAuditCsv(report),
      `${selectedSiteSlug}-seo-geo-audit.csv`,
      "text/csv;charset=utf-8"
    );
    void messageApi.success("已导出 CSV 问题清单");
  }

  const findings = useMemo(
    () => (report ? [...report.confirmedBlockers, ...report.recommendations] : []),
    [report]
  );

  const severityCounts = useMemo(() => {
    const scopeMatches = findings.filter((f) =>
      layer ? f.layer === layer : task === "all" || checks[f.layer][0] === task
    );
    return {
      all: scopeMatches.length,
      blocker: scopeMatches.filter((f) => f.severity === "blocker").length,
      warning: scopeMatches.filter((f) => f.severity === "warning").length,
      opportunity: scopeMatches.filter((f) => f.severity === "opportunity").length,
    };
  }, [findings, layer, task]);

  const filtered = useMemo(() => {
    const query = keyword.trim().toLowerCase();
    return findings.filter((f) => {
      if (layer ? f.layer !== layer : task !== "all" && checks[f.layer][0] !== task) {
        return false;
      }
      if (severity !== "all" && f.severity !== severity) {
        return false;
      }
      if (!query) return true;
      return (
        f.urlOrFile.toLowerCase().includes(query) ||
        f.message.toLowerCase().includes(query) ||
        (f.evidence?.toLowerCase().includes(query) ?? false) ||
        f.remediation.toLowerCase().includes(query) ||
        checks[f.layer][1].toLowerCase().includes(query)
      );
    });
  }, [findings, layer, task, severity, keyword]);

  if (!selectedSiteSlug) {
    return (
      <Card className="panel-card">
        <Empty description="请先选择要检查的站点" />
      </Card>
    );
  }

  const html = report?.scope === "html";
  const hasActiveFilter =
    layer !== null ||
    task !== "all" ||
    severity !== "all" ||
    keyword.trim().length > 0;
  const urlPlaceholder = siteMeta?.domain
    ? `${siteMeta.domain.replace(/\/$/, "")}/${siteMeta.default_locale}`
    : `/sites/${selectedSiteSlug}`;

  return (
    <div className="sf-audit">
      {contextHolder}
      <div className="page-heading">
        <div>
          <h1>6 层技术 SEO &amp; GEO 体检</h1>
          <p>
            排查搜索引擎索引准入、多语言互链、AI 回答引擎片段抽取度及结构化数据与页面正文的事实一致性。
          </p>
        </div>
        <Space wrap>
          {report && (
            <>
              <Button
                icon={<DownloadOutlined />}
                onClick={() => handleExport("md")}
              >
                导出 Markdown
              </Button>
              <Button
                icon={<DownloadOutlined />}
                onClick={() => handleExport("csv")}
              >
                导出 CSV
              </Button>
            </>
          )}
          {isAdmin && (
            <Segmented
              value={mode}
              options={[
                { label: "当前站点编译清单", value: "site" },
                { label: "线上单页抓取", value: "url" },
              ]}
              onChange={(v) => {
                clearResult();
                setMode(v === "url" ? "url" : "site");
              }}
            />
          )}
        </Space>
      </div>

      <Card className="sf-audit-bar">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void execute(external ? target.trim() : undefined);
          }}
        >
          {external ? (
            <Input
              required
              type="url"
              aria-label="线上或外部页面网址"
              placeholder={urlPlaceholder}
              value={target}
              onChange={(event) => {
                clearResult();
                setTarget(event.target.value);
              }}
            />
          ) : (
            <div>
              <strong style={{ color: "#0f172a" }}>
                已编译多语种整站清单体检
              </strong>
              <div className="sf-audit-note">
                离线校验全部已生成路由、双向 Hreflang、规格溯源出处与 JSON-LD
                结构化数据，不发起外部网络请求。
              </div>
            </div>
          )}
          <Button
            type="primary"
            htmlType="submit"
            icon={external ? <FileSearchOutlined /> : <ReloadOutlined />}
            disabled={external && !target.trim()}
            loading={loading}
          >
            {external ? "抓取并体检单页" : "重新执行体检"}
          </Button>
        </form>

        {external && quickRoutes.length > 0 && (
          <div className="sf-audit-quick-picks">
            <span className="sf-audit-quick-label">快捷选择本站页面：</span>
            {quickRoutes.map((item) => (
              <button
                key={item.url}
                type="button"
                className="sf-audit-quick-chip"
                data-active={target.trim() === item.url ? "true" : undefined}
                onClick={() => {
                  clearResult();
                  setTarget(item.url);
                }}
              >
                <LinkOutlined />
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        )}

        {external && (
          <div className="sf-audit-note">
            仅支持抓取公开可访问的 HTTP/HTTPS 网页（本机或内网地址受安全策略拦截）。若目标网址与本站已编译规范域名一致，检查摘要会自动纳入智能复核。
          </div>
        )}
      </Card>

      {error && (
        <Alert
          type="error"
          showIcon
          message={error}
          action={
            <Button
              size="small"
              onClick={() => void execute(external ? target.trim() : undefined)}
              disabled={external && !target.trim()}
            >
              重新尝试
            </Button>
          }
        />
      )}

      {loading && (
        <Card>
          <Skeleton active paragraph={{ rows: 5 }} />
        </Card>
      )}

      {report && (
        <>
          <div className="sf-audit-summary-grid">
            <div className="sf-audit-summary-tile">
              <div style={{ minInlineSize: 0 }}>
                <div className="sf-audit-summary-label">综合准备度评分</div>
                <div className="sf-audit-summary-val">
                  {report.overallScore}{" "}
                  <span
                    style={{
                      fontSize: 14,
                      fontWeight: 500,
                      color: "#64748b",
                    }}
                  >
                    / 100
                  </span>
                </div>
                <div className="sf-audit-summary-sub">
                  {html
                    ? `单页 HTML · ${formatExtractionMode(report.extractionMode)}`
                    : "站点编译清单"}
                </div>
                <div className="sf-audit-target-row">
                  <Tooltip title={report.target}>
                    <span className="mono-chip sf-audit-target-chip">
                      {report.target}
                    </span>
                  </Tooltip>
                  {html && (
                    <Tag
                      color={report.workspaceEvidenceSaved ? "success" : "default"}
                      style={{ marginInlineEnd: 0 }}
                    >
                      {report.workspaceEvidenceSaved
                        ? "已纳入本站复核依据"
                        : "仅本次临时查看"}
                    </Tag>
                  )}
                </div>
              </div>
              <Progress
                type="circle"
                size={60}
                percent={report.overallScore}
                strokeColor={
                  report.overallScore >= 90
                    ? "#059669"
                    : report.overallScore >= 60
                      ? "#d97706"
                      : "#dc2626"
                }
              />
            </div>

            <div className="sf-audit-summary-tile is-metric">
              <span className="sf-audit-summary-label">覆盖页面 / 路由</span>
              <strong className="sf-audit-summary-val">
                {report.metrics.pagesAudited}
              </strong>
              <span className="sf-audit-summary-sub">
                {new Date(report.auditedAt).toLocaleString("zh-CN", {
                  hour12: false,
                })}
              </span>
            </div>

            <div className="sf-audit-summary-tile is-metric">
              <span className="sf-audit-summary-label">量化参数与规格表</span>
              <strong className="sf-audit-summary-val">
                {report.metrics.quantitativeFactsCount}
              </strong>
              <span className="sf-audit-summary-sub">
                关联 {report.metrics.tablesCount} 张结构化表格
              </span>
            </div>

            <div className="sf-audit-summary-tile is-metric">
              <span className="sf-audit-summary-label">JSON-LD 实体与问答</span>
              <strong className="sf-audit-summary-val">
                {report.metrics.jsonLdEntitiesValidated}
              </strong>
              <span className="sf-audit-summary-sub">
                含 {report.metrics.faqItemsCount} 条可抽取 FAQ
              </span>
            </div>
          </div>

          {html && report.workspaceEvidenceSaved === false && (
            <Alert
              type="info"
              showIcon
              message="本次单页体检仅作临时查看，未写入本站复核依据"
              description="当前抓取的页面域名或路径与本站已编译规范网址不一致，因此不会覆盖本站「智能复核」中的单页抽检记录。如需更新本站抽检依据，请选择上方本站规范网址重新抓取。"
            />
          )}

          <div className="sf-audit-groups">
            {(["SEO", "GEO"] as const).map((group) => (
              <Card key={group} className="sf-audit-group">
                <h2>
                  {group === "SEO" ? <GlobalOutlined /> : <ReadOutlined />}
                  {group === "SEO"
                    ? "SEO · 搜索索引准入与多语言架构"
                    : "GEO · AI 回答引擎引用与事实对齐"}
                </h2>
                {layers
                  .filter((key) => checks[key][0] === group)
                  .map((key) => {
                    const layerFindings = findings.filter(
                      (f) => f.layer === key
                    );
                    const count = layerFindings.length;
                    const hasBlocker = layerFindings.some(
                      (f) => f.severity === "blocker"
                    );
                    const checked = report.checkedLayers?.includes(key) ?? false;
                    const score = report.scores[LAYER_SCORE_KEYS[key]];
                    const tier = scoreTierClass(score);
                    return (
                      <button
                        type="button"
                        className="sf-audit-check"
                        key={key}
                        aria-pressed={layer === key}
                        disabled={!checked}
                        onClick={() => {
                          if (layer === key) {
                            setLayer(null);
                          } else {
                            setTask(group);
                            setLayer(key);
                          }
                        }}
                      >
                        <span className="sf-audit-check-main">
                          <strong>{checks[key][1]}</strong>
                          <span className="sf-audit-note">
                            {checks[key][html ? 3 : 2] ||
                              "需在单页 HTML 抓取模式下检测"}
                          </span>
                          {checked && (
                            <span
                              className="sf-audit-layer-bar"
                              aria-hidden="true"
                            >
                              <span
                                className={`sf-audit-layer-fill ${tier}`}
                                style={{ width: `${score}%` }}
                              />
                            </span>
                          )}
                        </span>
                        <span className="sf-audit-check-metrics">
                          <span
                            className={`sf-audit-score-pill ${
                              checked ? tier : "is-muted"
                            }`}
                          >
                            {checked ? `${score} 分` : "—"}
                          </span>
                          <span
                            className={`sf-audit-badge ${
                              !checked
                                ? "is-muted"
                                : hasBlocker
                                  ? "is-danger"
                                  : count
                                    ? "is-attention"
                                    : "is-ok"
                            }`}
                          >
                            {!checked
                              ? "未纳入"
                              : count
                                ? `${count} 项发现`
                                : "通过"}
                          </span>
                        </span>
                      </button>
                    );
                  })}
              </Card>
            ))}
          </div>

          <Card className="sf-audit-findings">
            <div className="sf-audit-meta">
              <Space wrap size={10}>
                <h2>诊断发现与整改建议</h2>
                <Tag
                  color={report.confirmedBlockers.length ? "error" : "success"}
                  style={{ marginInlineEnd: 0 }}
                >
                  {report.confirmedBlockers.length} 项阻断
                </Tag>
                <Tag style={{ marginInlineEnd: 0 }}>
                  {report.recommendations.length} 项提醒与建议
                </Tag>
                {layer && (
                  <Tag
                    color="geekblue"
                    closable
                    onClose={() => setLayer(null)}
                    style={{ marginInlineEnd: 0 }}
                  >
                    单层筛选：{checks[layer][1]}
                  </Tag>
                )}
              </Space>

              <Segmented
                value={task}
                onChange={(value) => {
                  const next = String(value) as DimensionFilter;
                  setTask(next);
                  setLayer(null);
                }}
                options={[
                  { label: "全部层级", value: "all" },
                  { label: "SEO", value: "SEO" },
                  { label: "GEO", value: "GEO" },
                ]}
              />
            </div>

            <div className="sf-audit-filter-bar">
              <Segmented
                size="small"
                value={severity}
                onChange={(value) =>
                  setSeverity(String(value) as SeverityFilter)
                }
                options={[
                  { label: `全部 (${severityCounts.all})`, value: "all" },
                  {
                    label: `阻断项 (${severityCounts.blocker})`,
                    value: "blocker",
                  },
                  {
                    label: `警告 (${severityCounts.warning})`,
                    value: "warning",
                  },
                  {
                    label: `优化建议 (${severityCounts.opportunity})`,
                    value: "opportunity",
                  },
                ]}
              />
              <Input.Search
                allowClear
                aria-label="搜索页面路径或问题描述"
                placeholder="搜索页面路径、问题描述或证据关键词…"
                value={keyword}
                onChange={(event) => setKeyword(event.target.value)}
                style={{ width: "min(300px, 100%)" }}
              />
            </div>

            <List
              dataSource={filtered}
              pagination={
                filtered.length > 8
                  ? { pageSize: 8, showSizeChanger: false }
                  : false
              }
              key={`${layer ?? "all"}-${task}-${severity}-${keyword}`}
              locale={{
                emptyText: (
                  <Empty
                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                    description={
                      findings.length > 0 && hasActiveFilter
                        ? "当前筛选条件下没有匹配的诊断条目"
                        : "当前范围内未发现阻断或待优化问题"
                    }
                  >
                    {findings.length > 0 && hasActiveFilter && (
                      <Button
                        size="small"
                        onClick={() => {
                          setLayer(null);
                          setTask("all");
                          setSeverity("all");
                          setKeyword("");
                        }}
                      >
                        重置筛选条件
                      </Button>
                    )}
                  </Empty>
                ),
              }}
              renderItem={(item) => {
                const destination = resolveFixDestination(item);
                return (
                  <List.Item>
                    <div className="sf-audit-item">
                      <div className="sf-audit-item-head">
                        <div className="sf-audit-item-title-group">
                          <Tag
                            color={colors[item.severity]}
                            style={{ marginInlineEnd: 0 }}
                          >
                            {levels[item.severity]}
                          </Tag>
                          <strong style={{ color: "#0f172a" }}>
                            {item.message}
                          </strong>
                          <span className="sf-audit-item-layer">
                            {checks[item.layer][0]} · {checks[item.layer][1]}
                          </span>
                          <span className="mono-chip">{item.urlOrFile}</span>
                        </div>
                        {onNavigate && (
                          <Button
                            size="small"
                            type="link"
                            icon={<ArrowRightOutlined />}
                            iconPosition="end"
                            className="sf-audit-fix-btn"
                            onClick={() =>
                              onNavigate(destination.tab, destination.options)
                            }
                          >
                            {destination.label}
                          </Button>
                        )}
                      </div>
                      {item.evidence && (
                        <div className="sf-audit-item-row">
                          <b>实测证据</b>
                          <span className="sf-audit-evidence">
                            {item.evidence}
                          </span>
                        </div>
                      )}
                      <div className="sf-audit-item-row">
                        <b>整改建议</b>
                        <span>{item.remediation}</span>
                      </div>
                    </div>
                  </List.Item>
                );
              }}
            />
          </Card>
        </>
      )}
    </div>
  );
}
