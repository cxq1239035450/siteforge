"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Descriptions,
  Drawer,
  Empty,
  Input,
  Skeleton,
  Space,
  Tag,
  Tooltip,
  message,
} from "antd";
import {
  AppstoreOutlined,
  BlockOutlined,
  CheckCircleOutlined,
  CrownOutlined,
  ExportOutlined,
  EyeOutlined,
  FireOutlined,
  PlusOutlined,
  RocketOutlined,
  SearchOutlined,
  TrophyOutlined,
} from "@ant-design/icons";
import type {
  BlueprintClonePreview,
  SessionProfile,
  TemplateSiteCatalog,
  TemplateSiteDimension,
  TemplateSiteDimensionKey,
  TemplateSiteItem,
} from "@siteforge/contracts";
import { cloneReferenceBlueprint, fetchTemplateSites } from "../api";
import { MiniSitePreview, ReferenceStylePreview } from "./ReferenceStylePreview";
import "./intake.css";
import "./templates.css";

interface TemplateSitesViewProps {
  session: SessionProfile;
  onUseTemplate: (referenceUrl: string) => void;
  onNavigate: (menuKey: string) => void;
}

const DIMENSION_TAG_COLORS: Record<TemplateSiteDimension["tone"], string> = {
  indigo: "geekblue",
  violet: "purple",
  emerald: "green",
  sky: "blue",
  amber: "orange",
  rose: "magenta",
};

const RADIUS_LABELS: Record<TemplateSiteItem["design_tokens"]["radius"], string> = {
  sharp: "直角",
  soft: "小圆角",
  round: "大圆角",
};

const HEADER_LABELS: Record<TemplateSiteItem["design_tokens"]["headerStyle"], string> = {
  light: "浅色导航",
  dark: "深色导航",
  brand: "品牌色导航",
};

const HERO_LABELS: Record<TemplateSiteItem["design_tokens"]["heroVariant"], string> = {
  split: "左右分栏",
  centered: "居中构图",
  banner: "通栏横幅",
  "editorial-fullbleed": "全幅画册深底",
  "bento-showcase": "拼盘网格",
  "industrial-spec": "工业规格总览",
};

const CARD_LABELS: Record<TemplateSiteItem["design_tokens"]["cardStyle"], string> = {
  bordered: "描边卡片",
  elevated: "阴影浮起",
  flat: "极简平铺",
};

/** 展示按搜索引擎、设计风格、AI 引用、工业 B2B、CRO 与性能 6 大维度检索的 Top 3 标杆模板站库。 */
export function TemplateSitesView({
  session,
  onUseTemplate,
  onNavigate,
}: TemplateSitesViewProps) {
  const isAdmin = session.role === "admin";
  const [messageApi, contextHolder] = message.useMessage();
  const [catalog, setCatalog] = useState<TemplateSiteCatalog | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeDimension, setActiveDimension] = useState<TemplateSiteDimensionKey | "all">("all");
  const [keyword, setKeyword] = useState("");
  const [selectedSite, setSelectedSite] = useState<TemplateSiteItem | null>(null);
  const [cloning, setCloning] = useState(false);
  const [livePreview, setLivePreview] = useState<BlueprintClonePreview | null>(null);

  useEffect(() => {
    fetchTemplateSites()
      .then(setCatalog)
      .catch((err) =>
        messageApi.error(
          err instanceof Error ? err.message : "读取模板站库失败"
        )
      )
      .finally(() => setLoading(false));
  }, [messageApi]);

  const dimensions = catalog?.dimensions ?? [];
  const allSites = catalog?.sites ?? [];

  const filteredSites = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return allSites.filter((site) => {
      if (activeDimension !== "all" && site.dimension !== activeDimension) {
        return false;
      }
      if (!q) return true;
      return [
        site.name,
        site.domain,
        site.industry,
        site.tagline,
        site.ranking_basis,
        ...site.tags,
        ...site.highlights,
      ]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [allSites, activeDimension, keyword]);

  const groupedSections = useMemo(() => {
    return dimensions
      .map((dim) => ({
        dimension: dim,
        sites: filteredSites
          .filter((site) => site.dimension === dim.key)
          .sort((a, b) => a.rank - b.rank),
      }))
      .filter((group) => group.sites.length > 0);
  }, [dimensions, filteredSites]);

  const dimensionCountMap = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const site of allSites) {
      counts[site.dimension] = (counts[site.dimension] ?? 0) + 1;
    }
    return counts;
  }, [allSites]);

  /** 打开单个标杆模板站的深度拆解抽屉并重置上次实时抓取结果。 */
  const openSiteDetail = (site: TemplateSiteItem) => {
    setSelectedSite(site);
    setLivePreview(null);
  };

  /** 对当前选中的模板站发起实时逆向蓝图抓取分析（仅管理员可用）。 */
  const handleLiveAnalyze = async (url: string) => {
    setCloning(true);
    setLivePreview(null);
    try {
      const result = await cloneReferenceBlueprint(url);
      setLivePreview(result);
      messageApi.success("已完成模板站视觉与区块逆向分析");
    } catch (err) {
      messageApi.error(
        err instanceof Error ? err.message : "实时逆向抓取失败，请检查网络或采集配置"
      );
    } finally {
      setCloning(false);
    }
  };

  const selectedDimension = selectedSite
    ? dimensions.find((d) => d.key === selectedSite.dimension)
    : null;

  return (
    <div>
      {contextHolder}
      <div className="page-heading">
        <div>
          <h1>标杆模板站库</h1>
          <p>
            围绕搜索引擎靠前、设计风格靠前、AI 搜索引用（GEO/AEO）、B2B 工业制造、高转化落地页（CRO）与极致性能 6 大维度，各精选 3 个全球排名靠前的代表站点，供建站配色、版式与结构直接参考复用。
          </p>
        </div>
        {isAdmin ? (
          <Button
            type="primary"
            icon={<PlusOutlined />}
            onClick={() => onNavigate("sites")}
          >
            前往建站工坊
          </Button>
        ) : null}
      </div>

      <div className="dashboard-kpi-grid">
        <div className="dashboard-kpi-card">
          <div className="dashboard-kpi-top">
            <span className="dashboard-kpi-label">已收录标杆模板站</span>
            <span className="dashboard-kpi-icon is-indigo">
              <AppstoreOutlined />
            </span>
          </div>
          <div className="dashboard-kpi-value">{catalog?.total_sites ?? 18}</div>
          <div className="dashboard-kpi-foot">全库去重收录 · 实时可访问官网</div>
        </div>

        <div className="dashboard-kpi-card">
          <div className="dashboard-kpi-top">
            <span className="dashboard-kpi-label">榜单评估维度</span>
            <span className="dashboard-kpi-icon is-violet">
              <TrophyOutlined />
            </span>
          </div>
          <div className="dashboard-kpi-value">{dimensions.length || 6} 类</div>
          <div className="dashboard-kpi-foot">每个维度精选 Top 3 领跑站点</div>
        </div>

        <div className="dashboard-kpi-card">
          <div className="dashboard-kpi-top">
            <span className="dashboard-kpi-label">当前筛选命中</span>
            <span className="dashboard-kpi-icon is-emerald">
              <FireOutlined />
            </span>
          </div>
          <div className="dashboard-kpi-value">{filteredSites.length}</div>
          <div className="dashboard-kpi-foot">
            {activeDimension === "all"
              ? "覆盖全部 6 大榜单维度"
              : dimensions.find((d) => d.key === activeDimension)?.title ?? ""}
          </div>
        </div>

        <div className="dashboard-kpi-card">
          <div className="dashboard-kpi-top">
            <span className="dashboard-kpi-label">建站复用能力</span>
            <span className="dashboard-kpi-icon is-sky">
              <RocketOutlined />
            </span>
          </div>
          <div className="dashboard-kpi-value">{isAdmin ? "一键带入" : "拆解参考"}</div>
          <div className="dashboard-kpi-foot">
            {isAdmin
              ? "支持实时逆向解析并直接带入建站向导"
              : "可浏览配色方案、版式拆解与直达官网"}
          </div>
        </div>
      </div>

      <Card className="panel-card sf-tpl-filter-card">
        <div className="sf-tpl-filter-top">
          <div className="sf-toolbar-title">
            <span>按榜单维度筛选</span>
            <span className="sf-count-pill">{filteredSites.length}</span>
          </div>
          <search>
            <Input
              allowClear
              aria-label="搜索模板站"
              prefix={<SearchOutlined style={{ color: "#94a3b8" }} />}
              placeholder="搜索站点名、行业、SEO/设计标签..."
              style={{ width: 290, maxWidth: "100%" }}
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
            />
          </search>
        </div>

        <div
          className="sf-tpl-dimension-pills"
          role="group"
          aria-label="模板站榜单维度筛选"
        >
          <button
            type="button"
            className={`sf-tpl-pill ${activeDimension === "all" ? "is-active" : ""}`}
            aria-pressed={activeDimension === "all"}
            onClick={() => setActiveDimension("all")}
          >
            <span>全部维度</span>
            <span className="sf-tpl-pill-count">{allSites.length}</span>
          </button>
          {dimensions.map((dim) => (
            <button
              key={dim.key}
              type="button"
              className={`sf-tpl-pill ${activeDimension === dim.key ? "is-active" : ""}`}
              aria-pressed={activeDimension === dim.key}
              onClick={() => setActiveDimension(dim.key)}
            >
              <span className={`sf-tpl-pill-dot is-${dim.tone}`} aria-hidden="true" />
              <span>{dim.title}</span>
              <span className="sf-tpl-pill-count">
                {dimensionCountMap[dim.key] ?? 0}
              </span>
            </button>
          ))}
        </div>
      </Card>

      {loading ? (
        <div className="sf-tpl-grid">
          {[1, 2, 3].map((item) => (
            <Card key={item} className="panel-card">
              <Skeleton active paragraph={{ rows: 5 }} />
            </Card>
          ))}
        </div>
      ) : groupedSections.length === 0 ? (
        <Card className="panel-card">
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="未找到匹配的标杆模板站，请更换关键词或切换维度"
          >
            <Button
              onClick={() => {
                setKeyword("");
                setActiveDimension("all");
              }}
            >
              重置筛选条件
            </Button>
          </Empty>
        </Card>
      ) : (
        groupedSections.map(({ dimension, sites }) => (
          <section
            key={dimension.key}
            className="sf-tpl-section"
            aria-labelledby={`tpl-dim-${dimension.key}`}
          >
            <div className="sf-tpl-section-head">
              <div>
                <div className="sf-tpl-section-title-row">
                  <Tag
                    color={DIMENSION_TAG_COLORS[dimension.tone]}
                    style={{ marginInlineEnd: 0, fontWeight: 600 }}
                  >
                    {dimension.badge}
                  </Tag>
                  <h2 id={`tpl-dim-${dimension.key}`}>{dimension.title}</h2>
                  <span className="sf-count-pill">Top {sites.length}</span>
                </div>
                <p className="sf-tpl-section-sub">{dimension.subtitle}</p>
              </div>
              <div className="sf-tpl-criteria">{dimension.criteria}</div>
            </div>

            <div className="sf-tpl-grid">
              {sites.map((site) => (
                <article key={site.id} className="sf-tpl-card">
                  <div className="sf-tpl-card-media">
                    <span className={`sf-tpl-rank-badge is-rank-${site.rank}`}>
                      <CrownOutlined aria-hidden="true" />
                      TOP {site.rank}
                    </span>
                    <MiniSitePreview tokens={site.design_tokens} />
                  </div>

                  <header className="sf-tpl-card-header">
                    <div className="sf-tpl-title-row">
                      <h3>
                        <a
                          href={site.url}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {site.name}
                        </a>
                      </h3>
                      <Tag
                        color={DIMENSION_TAG_COLORS[dimension.tone]}
                        style={{ marginInlineEnd: 0, flexShrink: 0 }}
                      >
                        {dimension.badge}
                      </Tag>
                    </div>
                    <div className="sf-tpl-domain-row">
                      <span className="mono-chip">{site.domain}</span>
                      <span className="sf-tpl-industry">{site.industry}</span>
                    </div>
                  </header>

                  <div className="sf-tpl-card-body">
                    <p className="sf-tpl-tagline">{site.tagline}</p>
                    <p className="sf-tpl-basis">{site.ranking_basis}</p>

                    <div className="sf-tpl-metrics">
                      {site.metrics.map((m) => (
                        <div className="sf-tpl-metric" key={m.label}>
                          <span>{m.label}</span>
                          <strong title={m.value}>{m.value}</strong>
                        </div>
                      ))}
                    </div>

                    <div className="sf-tpl-palette-row">
                      <div className="sf-tpl-swatches" aria-label="站点配色方案">
                        {[
                          ["主色", site.design_tokens.primaryColor],
                          ["强调色", site.design_tokens.accentColor],
                          ["背景色", site.design_tokens.surfaceColor],
                          ["文字色", site.design_tokens.textColor],
                        ].map(([label, hex]) => (
                          <Tooltip key={label} title={`${label} ${hex}`}>
                            <span
                              className="sf-tpl-swatch"
                              style={{ background: hex }}
                            />
                          </Tooltip>
                        ))}
                      </div>
                      <span className="sf-tpl-font-chip">
                        {site.design_tokens.headingFont} ·{" "}
                        {HERO_LABELS[site.design_tokens.heroVariant]}
                      </span>
                    </div>

                    <div className="sf-tpl-tags">
                      {site.tags.map((tag) => (
                        <Tag key={tag}>{tag}</Tag>
                      ))}
                    </div>
                  </div>

                  <footer className="sf-tpl-card-footer">
                    <div className="sf-tpl-footer-left">
                      <Button
                        size="small"
                        icon={<EyeOutlined />}
                        onClick={() => openSiteDetail(site)}
                      >
                        查看拆解
                      </Button>
                      <Button
                        size="small"
                        icon={<ExportOutlined />}
                        href={site.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`访问 ${site.name} 官网`}
                      >
                        官网
                      </Button>
                    </div>
                    {isAdmin ? (
                      <Button
                        size="small"
                        type="primary"
                        onClick={() => onUseTemplate(site.url)}
                      >
                        以此建站
                      </Button>
                    ) : null}
                  </footer>
                </article>
              ))}
            </div>
          </section>
        ))
      )}

      <Drawer
        title={
          selectedSite ? (
            <Space size={8} wrap>
              <span>{selectedSite.name}</span>
              <Tag color="gold" style={{ marginInlineEnd: 0 }}>
                TOP {selectedSite.rank}
              </Tag>
              {selectedDimension ? (
                <Tag
                  color={DIMENSION_TAG_COLORS[selectedDimension.tone]}
                  style={{ marginInlineEnd: 0 }}
                >
                  {selectedDimension.title}
                </Tag>
              ) : null}
            </Space>
          ) : (
            "模板站深度拆解"
          )
        }
        width={600}
        open={!!selectedSite}
        onClose={() => {
          setSelectedSite(null);
          setLivePreview(null);
        }}
        extra={
          selectedSite ? (
            <Space>
              <Button
                icon={<ExportOutlined />}
                href={selectedSite.url}
                target="_blank"
                rel="noopener noreferrer"
              >
                访问官网
              </Button>
              {isAdmin ? (
                <Button
                  type="primary"
                  onClick={() => {
                    const url = selectedSite.url;
                    setSelectedSite(null);
                    onUseTemplate(url);
                  }}
                >
                  带入新建站点
                </Button>
              ) : null}
            </Space>
          ) : null
        }
      >
        {selectedSite ? (
          <div className="sf-tpl-drawer-body">
            <MiniSitePreview tokens={selectedSite.design_tokens} />

            <Descriptions bordered size="small" column={1}>
              <Descriptions.Item label="官网地址">
                <a
                  href={selectedSite.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {selectedSite.url}
                </a>
              </Descriptions.Item>
              <Descriptions.Item label="所属行业">
                {selectedSite.industry}
              </Descriptions.Item>
              <Descriptions.Item label="上榜依据">
                {selectedSite.ranking_basis}
              </Descriptions.Item>
              <Descriptions.Item label="视觉与版式">
                <Space wrap size={[6, 6]}>
                  <Tag>标题字体：{selectedSite.design_tokens.headingFont}</Tag>
                  <Tag>{HEADER_LABELS[selectedSite.design_tokens.headerStyle]}</Tag>
                  <Tag>{HERO_LABELS[selectedSite.design_tokens.heroVariant]}</Tag>
                  <Tag>{CARD_LABELS[selectedSite.design_tokens.cardStyle]}</Tag>
                  <Tag>圆角：{RADIUS_LABELS[selectedSite.design_tokens.radius]}</Tag>
                </Space>
              </Descriptions.Item>
              <Descriptions.Item label="核心色板">
                <Space wrap size={6}>
                  {(
                    [
                      ["主色", selectedSite.design_tokens.primaryColor],
                      ["强调色", selectedSite.design_tokens.accentColor],
                      ["背景色", selectedSite.design_tokens.surfaceColor],
                      ["文字色", selectedSite.design_tokens.textColor],
                    ] as const
                  ).map(([label, hex]) => (
                    <span className="sf-swatch-pill" key={label}>
                      <span
                        className="sf-swatch-dot"
                        style={{ background: hex }}
                      />
                      {label} {hex}
                    </span>
                  ))}
                </Space>
              </Descriptions.Item>
            </Descriptions>

            <div>
              <div className="sf-intake-section-title">为什么排名靠前</div>
              <ul className="sf-tpl-drawer-list">
                {selectedSite.highlights.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>

            <div>
              <div className="sf-intake-section-title">可复用到企业独立站的结构模式</div>
              <ul className="sf-tpl-pattern-list">
                {selectedSite.reusable_patterns.map((pattern) => (
                  <li key={pattern}>
                    <CheckCircleOutlined className="sf-tpl-pattern-icon" />
                    <span>{pattern}</span>
                  </li>
                ))}
              </ul>
            </div>

            {isAdmin ? (
              <div>
                <div className="sf-intake-section-title">实时逆向抓取蓝图</div>
                <Alert
                  type="info"
                  showIcon
                  style={{ marginBottom: 12 }}
                  message="仅提取配色、字体与页面区块顺序，建站时所有文字、产品与参数均严格来自上传的公司资料。"
                />
                <Button
                  icon={<BlockOutlined />}
                  loading={cloning}
                  onClick={() => void handleLiveAnalyze(selectedSite.url)}
                >
                  {livePreview ? "重新抓取实时蓝图" : "实时抓取当前官网视觉与区块"}
                </Button>
                {livePreview ? (
                  <div style={{ marginTop: 14 }}>
                    <ReferenceStylePreview preview={livePreview} />
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}
      </Drawer>
    </div>
  );
}
