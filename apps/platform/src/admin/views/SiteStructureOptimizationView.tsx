"use client";

import React, { useMemo, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Empty,
  Input,
  Segmented,
  Select,
  Skeleton,
  Space,
  Table,
  Tag,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import {
  ApartmentOutlined,
  ArrowRightOutlined,
  BgColorsOutlined,
  CheckCircleOutlined,
  ExclamationCircleOutlined,
  LinkOutlined,
  ReadOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined,
  SearchOutlined,
  ThunderboltOutlined,
  WarningOutlined,
} from "@ant-design/icons";
import type {
  SessionProfile,
  SiteAnalyticsDashboardResponse,
  SiteStructureNode,
  TenantSiteItem,
} from "@siteforge/contracts";
import type { AdminNavigateOptions } from "../SiteForgeAdminApp";
import type { MaintenanceSubTab } from "./SiteAnalyticsDashboardView";
import "./maintenance-hub.css";

export interface SiteStructureOptimizationViewProps {
  selectedSiteSlug: string;
  fromWall?: boolean;
  onEditPage?: (route: string) => void;
  site?: TenantSiteItem;
  session: SessionProfile;
  analyticsData: SiteAnalyticsDashboardResponse | null;
  loading: boolean;
  error: string;
  onReload: () => Promise<void>;
  onNavigate?: (tab: string, options?: AdminNavigateOptions) => void;
  onSwitchMaintenanceTab?: (subTab: MaintenanceSubTab) => void;
}

type NodeIssueFilter =
  | "all"
  | "orphan"
  | "deep"
  | "unvisited"
  | "missing-h1"
  | "non-self-canonical"
  | "missing-hreflang";

const SEVERITY_META = {
  blocker: { label: "阻断项", color: "error" },
  warning: { label: "警告", color: "warning" },
  opportunity: { label: "结构优化建议", color: "geekblue" },
} as const;

const PAGE_TYPE_LABELS: Record<string, string> = {
  home: "首页",
  "category-index": "品类聚合",
  "product-detail": "SKU 详情",
  about: "关于我们",
  faq: "常见问题",
  contact: "询盘联系",
  "industry-feature": "行业/工况专题",
  articles: "文章频道",
  "article-detail": "文章详情",
};

/** 渲染「站点维护」支柱下的「网站结构优化」视图：拓扑深度、孤岛页、商业骨架清单与内链优化建议。 */
export function SiteStructureOptimizationView({
  selectedSiteSlug,
  fromWall,
  onEditPage,
  analyticsData,
  loading,
  error,
  onReload,
  onNavigate,
  onSwitchMaintenanceTab,
}: SiteStructureOptimizationViewProps) {
  const [keyword, setKeyword] = useState("");
  const [localeFilter, setLocaleFilter] = useState<string>("all");
  const [issueFilter, setIssueFilter] = useState<NodeIssueFilter>("all");
  const [section, setSection] = useState("pages");
  const unvisited = useMemo(() => new Set(analyticsData?.dataSources.telemetry.collected
    ? analyticsData.zeroCrawlPages : []), [analyticsData]);

  const structure = analyticsData?.structure ?? null;

  const localeOptions = useMemo(() => {
    const set = new Set<string>();
    for (const node of structure?.nodes ?? []) {
      if (node.locale) set.add(node.locale);
    }
    return [
      { label: "全部语种", value: "all" },
      ...Array.from(set).map((loc) => ({
        label: `/${loc.toUpperCase()}`,
        value: loc,
      })),
    ];
  }, [structure?.nodes]);

  const filteredNodes = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return (structure?.nodes ?? []).filter((node) => {
      if (localeFilter !== "all" && node.locale !== localeFilter) {
        return false;
      }
      if (issueFilter === "orphan" && !node.isOrphan) return false;
      if (issueFilter === "deep" && node.depth <= 3) return false;
      if (issueFilter === "unvisited" && !unvisited.has(node.path)) return false;
      if (issueFilter === "missing-h1" && node.hasH1) return false;
      if (issueFilter === "non-self-canonical" && node.canonicalSelfRef) {
        return false;
      }
      if (issueFilter === "missing-hreflang" && node.hreflangCount > 0) {
        return false;
      }
      if (q) {
        const hay = `${node.path} ${node.title} ${node.pageType}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [issueFilter, keyword, localeFilter, structure?.nodes, unvisited]);

  /** 将结构建议的 actionTab 精准路由到对应工作区。 */
  const handleJumpRecommendation = (actionTab?: string) => {
    if (!actionTab) {
      onSwitchMaintenanceTab?.("seo-geo");
      return;
    }
    if (actionTab === "articles") {
      onSwitchMaintenanceTab?.("articles");
      return;
    }
    if (actionTab === "seo-geo" || actionTab === "fix" || actionTab === "seo-loop") {
      onSwitchMaintenanceTab?.("seo-geo");
      return;
    }
    if (actionTab === "flywheel" || actionTab === "maintain") {
      onSwitchMaintenanceTab?.("flywheel");
      return;
    }
    if (actionTab === "studio" || actionTab === "builder") {
      onSwitchMaintenanceTab?.("studio");
      return;
    }
    onNavigate?.(actionTab, { siteSlug: selectedSiteSlug });
  };

  const columns: ColumnsType<SiteStructureNode> = [
    {
      title: "页面路径与标题",
      key: "path",
      width: 280,
      render: (_val, node) => (
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <span className="mono-chip">{node.path}</span>
            {fromWall && unvisited.has(node.path) && <Tag color="gold">无访问记录</Tag>}
            {node.isOrphan ? (
              <Tag color="error" style={{ marginInlineEnd: 0, fontSize: 11 }}>
                孤岛页
              </Tag>
            ) : null}
          </div>
          <div className="muted-text" style={{ fontSize: 12, marginTop: 3 }}>
            {node.title || "未命名页面"}
          </div>
        </div>
      ),
    },
    {
      title: "语种 / 类型",
      key: "type",
      width: 145,
      render: (_val, node) => (
        <Space size={4} wrap>
          <Tag color="geekblue" style={{ marginInlineEnd: 0 }}>
            /{node.locale.toUpperCase()}
          </Tag>
          <Tag style={{ marginInlineEnd: 0 }}>
            {PAGE_TYPE_LABELS[node.pageType] ?? node.pageType}
          </Tag>
        </Space>
      ),
    },
    {
      title: "点击深度 (BFS)",
      dataIndex: "depth",
      width: 120,
      sorter: (a, b) => a.depth - b.depth,
      render: (depth: number) => {
        if (depth < 0) {
          return <Tag color="error">不可达</Tag>;
        }
        return (
          <Tag
            color={depth <= 2 ? "success" : depth === 3 ? "processing" : "error"}
            style={{ marginInlineEnd: 0, fontVariantNumeric: "tabular-nums" }}
          >
            {depth} 跳
          </Tag>
        );
      },
    },
    {
      title: "入链 / 出链",
      key: "links",
      width: 120,
      sorter: (a, b) => a.inboundLinks - b.inboundLinks,
      render: (_val, node) => (
        <span style={{ fontVariantNumeric: "tabular-nums", fontSize: 12.5 }}>
          <strong
            style={{
              color: node.inboundLinks === 0 && node.depth > 0 ? "#dc2626" : "#0f172a",
            }}
          >
            {node.inboundLinks}
          </strong>{" "}
          入 / {node.outboundLinks} 出
        </span>
      ),
    },
    {
      title: "正文词数",
      dataIndex: "wordCount",
      width: 96,
      sorter: (a, b) => a.wordCount - b.wordCount,
      render: (words: number) => (
        <span style={{ fontVariantNumeric: "tabular-nums", fontSize: 12.5 }}>
          {words}
        </span>
      ),
    },
    {
      title: "技术健康度",
      key: "health",
      width: 220,
      render: (_val, node) => (
        <Space size={4} wrap>
          <Tag
            color={node.hasH1 ? "success" : "error"}
            style={{ marginInlineEnd: 0, fontSize: 11 }}
          >
            {node.hasH1 ? "H1 正常" : "缺 H1"}
          </Tag>
          <Tag
            color={node.canonicalSelfRef ? "success" : "warning"}
            style={{ marginInlineEnd: 0, fontSize: 11 }}
          >
            {node.canonicalSelfRef ? "Canonical 自指" : "Canonical 异常"}
          </Tag>
          <Tag
            color={node.hreflangCount > 0 ? "geekblue" : "warning"}
            style={{ marginInlineEnd: 0, fontSize: 11 }}
          >
            hreflang ×{node.hreflangCount}
          </Tag>
        </Space>
      ),
    },
    {
      title: "操作",
      key: "actions",
      width: 110,
      fixed: fromWall ? "right" : undefined,
      render: (_val, node) => (
        <Button
          size="small"
          type="link"
          icon={<BgColorsOutlined />}
          onClick={() => {
            if (onEditPage && node.path.startsWith("/")) return onEditPage(node.path);
            onNavigate?.("maintenance", {
              siteSlug: selectedSiteSlug,
              subTab: "studio",
              route: node.path.startsWith("/") ? node.path : undefined,
            });
          }}
        >
          {onEditPage ? "打开此页" : "去设计台"}
        </Button>
      ),
    },
  ];

  if (loading && !structure) {
    return (
      <Card className="panel-card">
        <Skeleton active paragraph={{ rows: 7 }} />
      </Card>
    );
  }

  if (error && !structure) {
    return (
      <Alert
        type="error"
        showIcon
        message="加载网站结构分析报告失败"
        description={error}
        action={
          <Button size="small" onClick={() => void onReload()}>
            重试加载
          </Button>
        }
      />
    );
  }

  if (!structure) {
    return (
      <Card className="panel-card">
        <Empty description="暂无网站拓扑结构分析数据">
          <Button type="primary" onClick={() => void onReload()}>
            刷新结构诊断
          </Button>
        </Empty>
      </Card>
    );
  }

  const hreflangPct = Math.round(structure.hreflangReciprocalRate * 100);
  const canonicalPct = Math.round(structure.canonicalSelfRefRate * 100);
  const weakAnchorPct = Math.round(structure.weakAnchorRatio * 100);

  return (
    <div className="sf-maint-stack">
      {/* 顶部标题条 */}
      <section className="sf-an-header-bar" aria-label="网站结构优化概览">
        {fromWall ? <div className="sf-wall-panel-heading">
          <h1>网站结构优化</h1>
          <span>{structure.totalPages} 页 · 孤岛页 {structure.orphanPages.length} 页 · 超过 3 跳 {structure.deepPages.length} 页</span>
        </div> : <div className="sf-an-header-left">
          <div className="sf-an-header-title-row">
            <h3>网站信息架构与内链拓扑优化</h3>
            <Tag color="geekblue" style={{ marginInlineEnd: 0 }}>
              已分析 {structure.totalPages} 个编译页面
            </Tag>
            <Tag
              color={structure.facetedGuardActive ? "success" : "warning"}
              style={{ marginInlineEnd: 0 }}
            >
              {structure.facetedGuardActive
                ? "筛选参数抓取预算防护已启用"
                : "未开启筛选参数抓取防护"}
            </Tag>
          </div>
          <p className="sf-an-header-sub">
            基于整站 BFS 广度优先遍历计算点击深度、孤岛页、正文入链密度、双向 hreflang 互链与 B2B 核心商业页面骨架完整度。
          </p>
        </div>}

        <Space wrap>
          <Button
            icon={<ReloadOutlined />}
            loading={loading}
            onClick={() => void onReload()}
          >
            刷新结构诊断
          </Button>
          <Button
            type="primary"
            ghost
            icon={<ThunderboltOutlined />}
            onClick={() => onSwitchMaintenanceTab?.("seo-geo")}
          >
            前往 SEO/GEO 修复
          </Button>
        </Space>
      </section>

      {fromWall && <Segmented aria-label="网站结构内容" value={section} onChange={setSection} options={[
        { label: "页面明细", value: "pages" },
        { label: "整改建议 " + structure.recommendations.length, value: "actions" },
        { label: "结构概览", value: "summary" },
      ]} />}

      {/* 6 项核心网站结构健康 KPI 卡片 */}
      {(!fromWall || section === "summary") && <>
      <section className="sf-struct-kpi-grid" aria-label="网站结构关键指标">
        <div className="sf-an-kpi-card">
          <div className="sf-an-kpi-top">
            <span className="sf-an-kpi-label">最大点击深度 (BFS)</span>
            <span
              className={`sf-an-kpi-icon ${
                structure.maxDepth <= 3 ? "is-emerald" : "is-danger"
              }`}
            >
              <ApartmentOutlined />
            </span>
          </div>
          <div className="sf-an-kpi-value-row">
            <span className="sf-an-kpi-value">{structure.maxDepth}</span>
            <span className="sf-an-kpi-unit">跳（目标 &lt;= 3）</span>
          </div>
          <div className="sf-an-kpi-foot">
            过深页面（&gt;3跳）：{structure.deepPages.length} 个
          </div>
        </div>

        <div className="sf-an-kpi-card">
          <div className="sf-an-kpi-top">
            <span className="sf-an-kpi-label">孤岛页数量</span>
            <span
              className={`sf-an-kpi-icon ${
                structure.orphanPages.length === 0 ? "is-emerald" : "is-danger"
              }`}
            >
              <ExclamationCircleOutlined />
            </span>
          </div>
          <div className="sf-an-kpi-value-row">
            <span className="sf-an-kpi-value">
              {structure.orphanPages.length}
            </span>
            <span className="sf-an-kpi-unit">页（目标 0）</span>
          </div>
          <div className="sf-an-kpi-foot">
            {structure.orphanPages.length === 0
              ? "全部页面均有有效站内入链"
              : "建议从首页或品类页补充正文内链"}
          </div>
        </div>

        <div className="sf-an-kpi-card">
          <div className="sf-an-kpi-top">
            <span className="sf-an-kpi-label">&lt;main&gt; 正文入链密度</span>
            <span className="sf-an-kpi-icon is-indigo">
              <LinkOutlined />
            </span>
          </div>
          <div className="sf-an-kpi-value-row">
            <span className="sf-an-kpi-value">
              {structure.mainBodyLinkDensity.toFixed(1)}
            </span>
            <span className="sf-an-kpi-unit">条 / 页</span>
          </div>
          <div className="sf-an-kpi-foot">
            整站平均入链：{structure.avgInboundLinks.toFixed(1)} 条
          </div>
        </div>

        <div className="sf-an-kpi-card">
          <div className="sf-an-kpi-top">
            <span className="sf-an-kpi-label">双向 hreflang 完整率</span>
            <span
              className={`sf-an-kpi-icon ${
                hreflangPct >= 95 ? "is-emerald" : "is-amber"
              }`}
            >
              <SafetyCertificateOutlined />
            </span>
          </div>
          <div className="sf-an-kpi-value-row">
            <span className="sf-an-kpi-value">{hreflangPct}%</span>
          </div>
          <div className="sf-an-kpi-foot">多语种双向回链与 x-default 覆盖</div>
        </div>

        <div className="sf-an-kpi-card">
          <div className="sf-an-kpi-top">
            <span className="sf-an-kpi-label">自指 canonical 完整率</span>
            <span
              className={`sf-an-kpi-icon ${
                canonicalPct >= 95 ? "is-emerald" : "is-amber"
              }`}
            >
              <CheckCircleOutlined />
            </span>
          </div>
          <div className="sf-an-kpi-value-row">
            <span className="sf-an-kpi-value">{canonicalPct}%</span>
          </div>
          <div className="sf-an-kpi-foot">防止多语种/参数页规范网址冲突</div>
        </div>

        <div className="sf-an-kpi-card">
          <div className="sf-an-kpi-top">
            <span className="sf-an-kpi-label">水词锚文本占比</span>
            <span
              className={`sf-an-kpi-icon ${
                weakAnchorPct < 25 ? "is-emerald" : "is-amber"
              }`}
            >
              <WarningOutlined />
            </span>
          </div>
          <div className="sf-an-kpi-value-row">
            <span className="sf-an-kpi-value">{weakAnchorPct}%</span>
            <span className="sf-an-kpi-unit">（目标 &lt; 25%）</span>
          </div>
          <div className="sf-an-kpi-foot">
            避免「查看更多 / Read More」等空洞锚文本
          </div>
        </div>
      </section>

      {/* B2B 五大核心商业页型骨架清单 */}
      <Card className="panel-card">
        <div className="sf-an-card-head">
          <div>
            <div className="sf-an-card-title">
              <ApartmentOutlined style={{ color: "#2563eb" }} />
              <span>B2B 独立站五大核心商业页型骨架清单</span>
            </div>
            <div className="sf-an-card-sub">
              首页 / 品类聚合 / SKU 详情 / 工况应用 / 选型对比五类商业承载页完整度检查
            </div>
          </div>
        </div>

        <div className="sf-skeleton-grid">
          {structure.commercialPageTypes.map((item) => (
            <div
              key={item.key}
              className={`sf-skeleton-card ${
                item.healthy ? "is-healthy" : "is-missing"
              }`}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 6,
                }}
              >
                <strong style={{ fontSize: 13 }}>{item.label}</strong>
                <Tag
                  color={item.healthy ? "success" : "warning"}
                  style={{ marginInlineEnd: 0, fontSize: 11 }}
                >
                  {item.healthy ? "健全" : "待补强"}
                </Tag>
              </div>
              <div className="sf-skeleton-count">
                {item.count}{" "}
                <span style={{ fontSize: 12, fontWeight: 500, color: "#64748b" }}>
                  页
                </span>
              </div>
            </div>
          ))}
        </div>

        {structure.discontinuedRedirects.length > 0 ? (
          <div style={{ marginTop: 14 }}>
            <div style={{ fontSize: 12.5, fontWeight: 700, marginBottom: 8 }}>
              停产/下线 SKU 重定向映射（{structure.discontinuedRedirects.length}）
            </div>
            <ul className="sf-url-list">
              {structure.discontinuedRedirects.map((item) => (
                <li
                  key={`${item.oldPath}-${item.replacementPath}`}
                  className="sf-url-row"
                >
                  <Space size={6} wrap>
                    <Tag color="blue" style={{ marginInlineEnd: 0 }}>
                      {item.status}
                    </Tag>
                    <span className="mono-chip">{item.oldPath}</span>
                    <ArrowRightOutlined style={{ color: "#94a3b8" }} />
                    <span className="mono-chip">{item.replacementPath}</span>
                  </Space>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </Card>
      </>}

      {/* 可执行结构优化建议 */}
      {(!fromWall || section === "actions") && <Card className="panel-card">
        <div className="sf-an-card-head">
          <div>
            <div className="sf-an-card-title">
              <ThunderboltOutlined style={{ color: "#d97706" }} />
              <span>可执行网站结构整改建议（{structure.recommendations.length}）</span>
            </div>
            <div className="sf-an-card-sub">
              按严重级别排序，一键直达可视化设计台、文章中心或 SEO/GEO 修复工作台
            </div>
          </div>
        </div>

        {structure.recommendations.length === 0 ? (
          <Alert
            type="success"
            showIcon
            message="当前网站结构健康，暂未检测到点击深度超标、孤岛页或商业骨架缺口。"
          />
        ) : (
          <div className="sf-struct-rec-list">
            {structure.recommendations.map((rec) => {
              const sev = SEVERITY_META[rec.severity];
              return (
                <div key={rec.id} className="sf-struct-rec-item">
                  <div style={{ minInlineSize: 0, flex: "1 1 360px" }}>
                    <Space size={6} wrap style={{ marginBottom: 4 }}>
                      <Tag color={sev.color} style={{ marginInlineEnd: 0 }}>
                        {sev.label}
                      </Tag>
                      <strong style={{ fontSize: 13.5 }}>{rec.title}</strong>
                    </Space>
                    <div className="muted-text" style={{ fontSize: 12.5 }}>
                      {rec.detail}
                    </div>
                  </div>
                  <Space size={6} wrap>
                    <Button
                      size="small"
                      type="primary"
                      ghost
                      icon={<ArrowRightOutlined />}
                      iconPosition="end"
                      onClick={() => handleJumpRecommendation(rec.actionTab)}
                    >
                      {rec.actionTab === "articles"
                        ? "前往文章发布"
                        : rec.actionTab === "studio" || rec.actionTab === "builder"
                          ? "前往设计台优化"
                          : "前往 SEO/GEO 修复"}
                    </Button>
                    {rec.actionTab !== "articles" ? (
                      <Button
                        size="small"
                        icon={<ReadOutlined />}
                        onClick={() => onSwitchMaintenanceTab?.("articles")}
                      >
                        用专题文章补强内链
                      </Button>
                    ) : null}
                  </Space>
                </div>
              );
            })}
          </div>
        )}
      </Card>}

      {/* 交互式全站页面拓扑明细表 */}
      {(!fromWall || section === "pages") && <Card className="panel-card">
        <div className="sf-toolbar">
          <div className="sf-toolbar-title">
            <span>{fromWall ? "页面与内链诊断" : "全站页面拓扑与内链诊断表"}</span>
            <span className="sf-count-pill">{filteredNodes.length}</span>
          </div>
          <Space wrap size={8}>
            <Input
              allowClear
              aria-label="筛选页面路径或标题"
              prefix={<SearchOutlined style={{ color: "#94a3b8" }} />}
              placeholder="搜索路径、标题或页面类型"
              style={{ width: 220 }}
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
            />
            <Select
              aria-label="按语种筛选"
              style={{ width: 120 }}
              value={localeFilter}
              options={localeOptions}
              onChange={setLocaleFilter}
            />
            <Select
              aria-label="按结构问题筛选"
              style={{ width: 168 }}
              value={issueFilter}
              options={[
                { label: "全部页面", value: "all" },
                  ...(fromWall && unvisited.size ? [{
                    label: (analyticsData?.zeroCrawlPageTotal ?? 0) > unvisited.size ? "无访问记录（前 30 页）" : "无访问记录",
                    value: "unvisited",
                  }] : []),
                { label: "仅看孤岛页", value: "orphan" },
                { label: "过深页面 (>3跳)", value: "deep" },
                { label: "缺失 H1 标题", value: "missing-h1" },
                { label: "Canonical 非自指", value: "non-self-canonical" },
                { label: "缺失 Hreflang", value: "missing-hreflang" },
              ]}
              onChange={(val) => setIssueFilter(val as NodeIssueFilter)}
            />
          </Space>
        </div>

        <Table<SiteStructureNode>
          rowKey="path"
          size="middle"
          columns={columns}
          dataSource={filteredNodes}
          scroll={{ x: 1040 }}
          pagination={
            filteredNodes.length > 12
              ? { pageSize: 12, showSizeChanger: false }
              : false
          }
          locale={{
            emptyText: (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description="当前筛选条件下没有匹配的页面节点"
              />
            ),
          }}
        />
      </Card>}
    </div>
  );
}
