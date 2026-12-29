"use client";

import React, { useMemo, useState } from "react";
import {
  Button,
  Empty,
  Input,
  Modal,
  Segmented,
  Space,
  Tag,
  Typography,
  message,
} from "antd";
import {
  AppstoreOutlined,
  BgColorsOutlined,
  BorderBottomOutlined,
  CompassOutlined,
  CopyOutlined,
  DesktopOutlined,
  EyeOutlined,
  GlobalOutlined,
  MobileOutlined,
  PlayCircleOutlined,
  SearchOutlined,
  ThunderboltOutlined,
  ToolOutlined,
} from "@ant-design/icons";
import type { TenantSiteItem } from "@siteforge/contracts";
import type { AdminNavigateOptions } from "../../SiteForgeAdminApp";
import { BlockWireframeThumb } from "./BlockWireframeThumb";
import {
  MODULAR_BLOCK_CATALOG,
  MODULAR_CATEGORY_ORDER,
  type ModularBlockCategory,
  type ModularBlockMeta,
} from "./ModularBlockCatalog";
import {
  B2B_BANNER_CATALOG,
  B2B_FOOTER_TEMPLATES,
  B2B_HEADER_NAV_TEMPLATES,
  B2B_LOCALE_SWITCHER_TEMPLATES,
  B2B_MOTION_TEMPLATES,
  B2B_WIDGET_TEMPLATES,
  BANNER_SECTORS,
  type B2bBannerCatalogItem,
  type B2bBannerSector,
  type B2bComponentTemplateItem,
  type B2bWidgetSubGroup,
} from "./B2bComponentTemplates";
import {
  BannerLayoutPreview,
  ComponentTemplatePreview,
} from "./B2bComponentPreviews";
import "./module-library.css";

type LibraryTabKey =
  | "banners"
  | "header"
  | "locale"
  | "widget"
  | "motion"
  | "footer"
  | "blocks";

const HERO_FIVE_PART_ANATOMY = [
  { num: "01", text: "微信任资质眉标" },
  { num: "02", text: "5 秒清晰 H1" },
  { num: "03", text: "参数/机制副标题" },
  { num: "04", text: "主次双 CTA" },
  { num: "05", text: "折叠线内信任带" },
] as const;

const HEADER_SUBGROUPS: readonly ("全部" | B2bWidgetSubGroup)[] = [
  "全部",
  "顶部联系通栏",
  "主导航栏",
];

const WIDGET_SUBGROUPS: readonly ("全部" | B2bWidgetSubGroup)[] = [
  "全部",
  "咨询球与即时触达",
  "选型与采购工具",
  "信任背书与出海信用",
  "导航交互与合规细节",
];

const MOTION_SUBGROUPS: readonly ("全部" | B2bWidgetSubGroup)[] = [
  "全部",
  "滚动入场动效",
  "悬停微交互",
  "持续氛围与状态",
  "滚动联动与浮层过渡",
];

const MOTION_LAZY_RULES = [
  { num: "01", text: "悬停/循环走 0KB 纯 CSS" },
  { num: "02", text: "Motion 用 LazyMotion 异步分包" },
  { num: "03", text: "首屏 Hero 严禁隐藏保 LCP" },
  { num: "04", text: "未启用站导出零 motion 依赖" },
] as const;

interface ModuleLibraryViewProps {
  selectedSiteSlug?: string;
  site?: TenantSiteItem;
  onNavigate?: (tab: string, options?: AdminNavigateOptions) => void;
}

/** 渲染「B2B 独立站组件与模块模板库」：集中展示首屏 Banner/轮播、顶栏与导航、多语言/币种切换、40 款 B2B 细节与高转化小组件（含咨询球）、页脚架构与全站核心页面积木。 */
export function ModuleLibraryView({
  selectedSiteSlug,
  site,
  onNavigate,
}: ModuleLibraryViewProps) {
  const [messageApi, contextHolder] = message.useMessage();
  const [activeTab, setActiveTab] = useState<LibraryTabKey>("banners");
  const [activeSector, setActiveSector] = useState<B2bBannerSector>("全部");
  const [activeHeaderSub, setActiveHeaderSub] = useState<"全部" | B2bWidgetSubGroup>("全部");
  const [activeWidgetSub, setActiveWidgetSub] = useState<"全部" | B2bWidgetSubGroup>("全部");
  const [activeMotionSub, setActiveMotionSub] = useState<"全部" | B2bWidgetSubGroup>("全部");
  const [activeBlockCat, setActiveBlockCat] = useState<"全部" | ModularBlockCategory>("全部");
  const [keyword, setKeyword] = useState("");
  const [previewBanner, setPreviewBanner] = useState<B2bBannerCatalogItem | null>(null);
  const [previewComponent, setPreviewComponent] = useState<B2bComponentTemplateItem | null>(null);
  const [previewViewport, setPreviewViewport] = useState<"desktop" | "mobile">("desktop");

  const normalizedQuery = keyword.trim().toLowerCase();

  const filteredBanners = useMemo(() => {
    return B2B_BANNER_CATALOG.filter((item) => {
      if (activeSector !== "全部" && !item.sectors.includes(activeSector)) {
        return false;
      }
      if (!normalizedQuery) return true;
      const haystack = [
        item.name,
        item.englishName,
        item.variant,
        item.badge,
        item.recommendedTag,
        item.conversionLogic,
        ...item.sectors,
        ...item.bestIndustries,
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(normalizedQuery);
    });
  }, [activeSector, normalizedQuery]);

  /** 按当前分组、子分类与关键词过滤顶栏/多语言/小组件/动效/页脚模板。 */
  const filteredComponents = useMemo(() => {
    const source: readonly B2bComponentTemplateItem[] =
      activeTab === "header"
        ? B2B_HEADER_NAV_TEMPLATES
        : activeTab === "locale"
          ? B2B_LOCALE_SWITCHER_TEMPLATES
          : activeTab === "widget"
            ? B2B_WIDGET_TEMPLATES
            : activeTab === "motion"
              ? B2B_MOTION_TEMPLATES
              : activeTab === "footer"
                ? B2B_FOOTER_TEMPLATES
                : [];

    return source.filter((item) => {
      if (activeTab === "header" && activeHeaderSub !== "全部" && item.subGroup !== activeHeaderSub) {
        return false;
      }
      if (activeTab === "widget" && activeWidgetSub !== "全部" && item.subGroup !== activeWidgetSub) {
        return false;
      }
      if (activeTab === "motion" && activeMotionSub !== "全部" && item.subGroup !== activeMotionSub) {
        return false;
      }
      if (!normalizedQuery) return true;
      const haystack = [
        item.id,
        item.name,
        item.englishName,
        item.subGroup,
        item.badge,
        item.summary,
        item.placement,
        ...item.bestFor,
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(normalizedQuery);
    });
  }, [activeHeaderSub, activeMotionSub, activeTab, activeWidgetSub, normalizedQuery]);

  const filteredBlocks = useMemo(() => {
    return MODULAR_BLOCK_CATALOG.filter((item) => {
      if (activeBlockCat !== "全部" && item.category !== activeBlockCat) {
        return false;
      }
      if (!normalizedQuery) return true;
      const haystack = [
        item.label,
        item.blockType,
        item.category,
        item.description,
        ...item.variants.map((v) => `${v.id} ${v.label}`),
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(normalizedQuery);
    });
  }, [activeBlockCat, normalizedQuery]);

  /** 复制指定模板的标准化 JSON 配置，便于后续建站直接引入。 */
  const handleCopyJson = async (label: string, payload: unknown) => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
      messageApi.success(`已复制「${label}」模板 JSON 配置`);
    } catch {
      messageApi.warning("浏览器未授予剪贴板权限，请手动复制");
    }
  };

  /** 跳转当前站点的「长期对话与选区改版」设计台继续可视化精修。 */
  const handleOpenDesignStudio = () => {
    if (!selectedSiteSlug) {
      messageApi.info("请先在左上角选择一个企业站点");
      return;
    }
    onNavigate?.("maintenance", {
      siteSlug: selectedSiteSlug,
      subTab: "studio",
    });
  };

  const primaryTabs: ReadonlyArray<{
    key: LibraryTabKey;
    label: string;
    count: number;
    icon: React.ReactNode;
  }> = [
    {
      key: "banners",
      label: "首屏 Banner 与轮播",
      count: B2B_BANNER_CATALOG.length,
      icon: <ThunderboltOutlined />,
    },
    {
      key: "header",
      label: "顶栏与导航栏",
      count: B2B_HEADER_NAV_TEMPLATES.length,
      icon: <CompassOutlined />,
    },
    {
      key: "locale",
      label: "多语言与币种",
      count: B2B_LOCALE_SWITCHER_TEMPLATES.length,
      icon: <GlobalOutlined />,
    },
    {
      key: "widget",
      label: "咨询球与细节小组件",
      count: B2B_WIDGET_TEMPLATES.length,
      icon: <ToolOutlined />,
    },
    {
      key: "motion",
      label: "动效与微交互",
      count: B2B_MOTION_TEMPLATES.length,
      icon: <PlayCircleOutlined />,
    },
    {
      key: "footer",
      label: "页脚架构",
      count: B2B_FOOTER_TEMPLATES.length,
      icon: <BorderBottomOutlined />,
    },
    {
      key: "blocks",
      label: "页面积木区块",
      count: MODULAR_BLOCK_CATALOG.length,
      icon: <AppstoreOutlined />,
    },
  ];

  return (
    <div className="sf-modlib-root">
      {contextHolder}

      <div className="sf-modlib-toolbar">
        <div className="sf-modlib-pills" role="tablist" aria-label="B2B 独立站组件模板分类">
          {primaryTabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.key}
              className={`sf-modlib-pill${activeTab === tab.key ? " is-active" : ""}`}
              onClick={() => setActiveTab(tab.key)}
            >
              {tab.icon}
              <span>{tab.label}</span>
              <span className="sf-modlib-pill-count">{tab.count}</span>
            </button>
          ))}
        </div>

        <Space size={8} wrap>
          <Input
            allowClear
            size="small"
            prefix={<SearchOutlined style={{ color: "#64748b" }} />}
            placeholder="搜索咨询球、轮播、导航、公英制、WhatsApp、多语言…"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            style={{ width: 280 }}
          />
          {site ? (
            <Button
              size="small"
              icon={<BgColorsOutlined />}
              onClick={handleOpenDesignStudio}
            >
              去设计台拼接
            </Button>
          ) : null}
        </Space>
      </div>

      {/* ── 分区 1：20 款首屏 Banner 与轮播图 ── */}
      {activeTab === "banners" ? (
        <>
          <div className="sf-modlib-subbar">
            <div className="sf-modlib-sector-pills" role="group" aria-label="按行业或轮播形态筛选">
              {BANNER_SECTORS.map((sector) => (
                <button
                  key={sector}
                  type="button"
                  className={`sf-modlib-sector-chip${activeSector === sector ? " is-active" : ""}`}
                  onClick={() => setActiveSector(sector)}
                >
                  {sector}
                </button>
              ))}
            </div>

            <div className="sf-modlib-anatomy-row">
              <span className="sf-modlib-anatomy-title">高转化五件套：</span>
              {HERO_FIVE_PART_ANATOMY.map((step) => (
                <span key={step.num} className="sf-modlib-anatomy-step">
                  <span className="sf-modlib-anatomy-num">{step.num}</span>
                  <span>{step.text}</span>
                </span>
              ))}
            </div>
          </div>

          {filteredBanners.length === 0 ? (
            <Empty description="未找到匹配的 B2B Banner 或轮播模板" />
          ) : (
            <div className="sf-banner-grid">
              {filteredBanners.map((item) => (
                <article key={item.variant} className="sf-banner-card">
                  <div className="sf-banner-stage-wrap">
                    <BannerLayoutPreview
                      variant={item.variant}
                      demoSlides={item.demoSlides}
                    />
                  </div>

                  <div className="sf-banner-body">
                    <div className="sf-banner-title-row">
                      <h3 className="sf-banner-title">{item.name}</h3>
                      <span className="sf-banner-code">{item.variant}</span>
                    </div>

                    <Space size={5} wrap>
                      <Tag
                        color={item.badgeColor}
                        style={{ marginInlineEnd: 0, fontSize: 11, lineHeight: "18px" }}
                      >
                        {item.badge}
                      </Tag>
                      {item.isCarousel ? (
                        <Tag
                          color="processing"
                          style={{ marginInlineEnd: 0, fontSize: 11, lineHeight: "18px" }}
                        >
                          可点击切换帧
                        </Tag>
                      ) : null}
                      <Tag style={{ marginInlineEnd: 0, fontSize: 11, lineHeight: "18px" }}>
                        {item.recommendedTag}
                      </Tag>
                    </Space>

                    <p className="sf-banner-desc">{item.conversionLogic}</p>

                    <div className="sf-banner-industries">
                      {item.bestIndustries.map((ind) => (
                        <span key={ind} className="sf-banner-ind-tag">
                          {ind}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="sf-banner-footer">
                    <Button
                      size="small"
                      icon={<EyeOutlined />}
                      onClick={() => {
                        setPreviewViewport("desktop");
                        setPreviewBanner(item);
                      }}
                    >
                      详情与公式
                    </Button>

                    <Button
                      size="small"
                      icon={<CopyOutlined />}
                      onClick={() =>
                        void handleCopyJson(item.name, {
                          blockType: "HeroMetricsBlock",
                          heroVariant: item.variant,
                          ...(item.isCarousel ? { heroCarousel: true } : {}),
                          presentation: {
                            variant: item.variant,
                            tone: item.defaultTone,
                          },
                        })
                      }
                    >
                      复制配置 JSON
                    </Button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      ) : activeTab === "blocks" ? (
        /* ── 分区 6：全站 19 类核心页面积木 ── */
        <>
          <div className="sf-modlib-subbar">
            <div className="sf-modlib-sector-pills" role="group" aria-label="按页面区块分类筛选">
              <button
                type="button"
                className={`sf-modlib-sector-chip${activeBlockCat === "全部" ? " is-active" : ""}`}
                onClick={() => setActiveBlockCat("全部")}
              >
                全部 ({MODULAR_BLOCK_CATALOG.length})
              </button>
              {MODULAR_CATEGORY_ORDER.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  className={`sf-modlib-sector-chip${activeBlockCat === cat ? " is-active" : ""}`}
                  onClick={() => setActiveBlockCat(cat)}
                >
                  {cat}
                </button>
              ))}
            </div>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              支持在「设计台」与「新建站点向导第 3 步」自由拖拽拼接
            </Typography.Text>
          </div>

          {filteredBlocks.length === 0 ? (
            <Empty description="未找到匹配的页面积木模块" />
          ) : (
            <div className="sf-allmod-grid">
              {filteredBlocks.map((block: ModularBlockMeta) => (
                <article key={block.blockType} className="sf-allmod-card">
                  <div className="sf-allmod-head">
                    <BlockWireframeThumb blockType={block.blockType} size="md" />
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div className="sf-banner-title-row">
                        <h3 className="sf-banner-title" style={{ fontSize: 13.5 }}>
                          {block.label}
                        </h3>
                        {block.required ? (
                          <Tag color="blue" style={{ marginInlineEnd: 0, fontSize: 10 }}>
                            必选
                          </Tag>
                        ) : null}
                      </div>
                      <div style={{ marginTop: 3 }}>
                        <span className="sf-banner-code">{block.blockType}</span>
                      </div>
                    </div>
                  </div>

                  <p className="sf-banner-desc">{block.description}</p>

                  {block.variants.length > 0 ? (
                    <div className="sf-allmod-variants">
                      {block.variants.slice(0, 8).map((v) => (
                        <span key={v.id} className="sf-allmod-variant-chip">
                          {v.label}
                        </span>
                      ))}
                      {block.variants.length > 8 ? (
                        <span className="sf-allmod-variant-chip">
                          +{block.variants.length - 8} 款
                        </span>
                      ) : null}
                    </div>
                  ) : (
                    <Typography.Text type="secondary" style={{ fontSize: 11.5 }}>
                      标准单一结构（支持色调与留白密度调节）
                    </Typography.Text>
                  )}

                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      marginTop: "auto",
                      paddingTop: 8,
                      borderTop: "1px solid var(--adm-border)",
                    }}
                  >
                    <Tag style={{ marginInlineEnd: 0 }}>{block.category}</Tag>
                    <Space size={6}>
                      <Button
                        size="small"
                        icon={<CopyOutlined />}
                        onClick={() =>
                          void handleCopyJson(block.label, {
                            blockType: block.blockType,
                            presentation: block.defaultPresentation,
                          })
                        }
                      >
                        复制配置
                      </Button>
                      {site ? (
                        <Button size="small" onClick={handleOpenDesignStudio}>
                          去设计台使用
                        </Button>
                      ) : null}
                    </Space>
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      ) : (
        /* ── 分区 2–6：顶栏与导航 / 多语言切换 / 细节小组件 / 动效与微交互 / 页脚架构 ── */
        <>
          {activeTab === "header" || activeTab === "widget" || activeTab === "motion" ? (
            <div className="sf-modlib-subbar">
              <div className="sf-modlib-sector-pills" role="group" aria-label="组件细分筛选">
                {(activeTab === "header"
                  ? HEADER_SUBGROUPS
                  : activeTab === "widget"
                    ? WIDGET_SUBGROUPS
                    : MOTION_SUBGROUPS
                ).map((sg) => {
                  const selected =
                    activeTab === "header"
                      ? activeHeaderSub === sg
                      : activeTab === "widget"
                        ? activeWidgetSub === sg
                        : activeMotionSub === sg;
                  const groupSource =
                    activeTab === "header"
                      ? B2B_HEADER_NAV_TEMPLATES
                      : activeTab === "widget"
                        ? B2B_WIDGET_TEMPLATES
                        : B2B_MOTION_TEMPLATES;
                  const groupCount =
                    sg === "全部"
                      ? groupSource.length
                      : groupSource.filter((item) => item.subGroup === sg).length;
                  return (
                    <button
                      key={sg}
                      type="button"
                      className={`sf-modlib-sector-chip${selected ? " is-active" : ""}`}
                      onClick={() =>
                        activeTab === "header"
                          ? setActiveHeaderSub(sg)
                          : activeTab === "widget"
                            ? setActiveWidgetSub(sg)
                            : setActiveMotionSub(sg)
                      }
                    >
                      {sg} ({groupCount})
                    </button>
                  );
                })}
              </div>
              {activeTab === "motion" ? (
                <div className="sf-modlib-anatomy-row">
                  <span className="sf-modlib-anatomy-title">建站按需懒加载红线：</span>
                  {MOTION_LAZY_RULES.map((rule) => (
                    <span key={rule.num} className="sf-modlib-anatomy-step">
                      <span className="sf-modlib-anatomy-num">{rule.num}</span>
                      <span>{rule.text}</span>
                    </span>
                  ))}
                </div>
              ) : (
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  {activeTab === "header"
                    ? "含深色邮箱/WhatsApp/电话 + FOLLOW US 社媒通栏、6 类主导航栏与移动端抽屉菜单"
                    : "覆盖悬浮咨询球、AI 选型球、CAD 上传、公英制切换、CBM 装箱、支付条款、移动底栏等 40 款细节组件"}
                </Typography.Text>
              )}
            </div>
          ) : null}

          {filteredComponents.length === 0 ? (
            <Empty description="未找到匹配的组件模板" />
          ) : (
            <div className="sf-banner-grid">
              {filteredComponents.map((item) => (
                <article key={item.id} className="sf-banner-card">
                  <div className="sf-banner-stage-wrap">
                    <ComponentTemplatePreview templateId={item.id} />
                  </div>

                  <div className="sf-banner-body">
                    <div className="sf-banner-title-row">
                      <h3 className="sf-banner-title">{item.name}</h3>
                      <span className="sf-banner-code">{item.id}</span>
                    </div>

                    <Space size={5} wrap>
                      <Tag
                        color={item.badgeColor}
                        style={{ marginInlineEnd: 0, fontSize: 11, lineHeight: "18px" }}
                      >
                        {item.badge}
                      </Tag>
                      <Tag style={{ marginInlineEnd: 0, fontSize: 11, lineHeight: "18px" }}>
                        {item.subGroup}
                      </Tag>
                    </Space>

                    <p className="sf-banner-desc">{item.summary}</p>

                    <div className="sf-banner-industries">
                      {item.bestFor.map((tag) => (
                        <span key={tag} className="sf-banner-ind-tag">
                          {tag}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="sf-banner-footer">
                    <Button
                      size="small"
                      icon={<EyeOutlined />}
                      onClick={() => {
                        setPreviewViewport("desktop");
                        setPreviewComponent(item);
                      }}
                    >
                      详情与规范
                    </Button>

                    <Button
                      size="small"
                      icon={<CopyOutlined />}
                      onClick={() => void handleCopyJson(item.name, item.sampleConfig)}
                    >
                      复制配置 JSON
                    </Button>
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      )}

      {/* ── 首屏 Banner / 轮播详情弹窗 ── */}
      <Modal
        open={Boolean(previewBanner)}
        onCancel={() => setPreviewBanner(null)}
        width={880}
        title={
          previewBanner ? (
            <Space wrap size={8}>
              <span>{previewBanner.name}</span>
              <span className="sf-banner-code">{previewBanner.variant}</span>
              <Tag color={previewBanner.badgeColor} style={{ marginInlineEnd: 0 }}>
                {previewBanner.badge}
              </Tag>
            </Space>
          ) : null
        }
        footer={
          previewBanner ? (
            <Space wrap>
              <Button onClick={() => setPreviewBanner(null)}>关闭</Button>
              <Button
                type="primary"
                icon={<CopyOutlined />}
                onClick={() =>
                  void handleCopyJson(previewBanner.name, {
                    blockType: "HeroMetricsBlock",
                    heroVariant: previewBanner.variant,
                    ...(previewBanner.isCarousel ? { heroCarousel: true } : {}),
                    presentation: {
                      variant: previewBanner.variant,
                      tone: previewBanner.defaultTone,
                    },
                  })
                }
              >
                复制建站配置 JSON
              </Button>
            </Space>
          ) : null
        }
      >
        {previewBanner ? (
          <div>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                flexWrap: "wrap",
                gap: 8,
                marginBottom: 12,
              }}
            >
              <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                {previewBanner.englishName} · 适用行业：{previewBanner.bestIndustries.join(" / ")}
              </Typography.Text>
              <Segmented
                size="small"
                value={previewViewport}
                onChange={(v) => setPreviewViewport(v as "desktop" | "mobile")}
                options={[
                  { label: "桌面 1440", value: "desktop", icon: <DesktopOutlined /> },
                  { label: "手机 390", value: "mobile", icon: <MobileOutlined /> },
                ]}
              />
            </div>

            <div
              style={{
                padding: 16,
                borderRadius: 10,
                background: "var(--adm-canvas)",
                border: "1px solid var(--adm-border)",
              }}
            >
              <BannerLayoutPreview
                variant={previewBanner.variant}
                demoSlides={previewBanner.demoSlides}
                large
                mobile={previewViewport === "mobile"}
              />
            </div>

            <div className="sf-banner-modal-grid">
              <div className="sf-banner-detail-box">
                <h4>核心转化逻辑</h4>
                <p>{previewBanner.conversionLogic}</p>
              </div>
              <div className="sf-banner-detail-box">
                <h4>推荐文案公式与避坑</h4>
                <p style={{ fontWeight: 600, color: "var(--adm-text)", marginBottom: 6 }}>
                  {previewBanner.copyFormula}
                </p>
                <p style={{ color: "#b45309" }}>避坑：{previewBanner.pitfallNote}</p>
              </div>
              <div className="sf-banner-detail-box" style={{ gridColumn: "1 / -1" }}>
                <h4>首屏结构构成清单（后续建站可直接按此变体 ID 接入）</h4>
                <ul>
                  {previewBanner.structureChecklist.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        ) : null}
      </Modal>

      {/* ── 顶栏 / 导航 / 多语言 / 小组件 / 页脚详情弹窗 ── */}
      <Modal
        open={Boolean(previewComponent)}
        onCancel={() => setPreviewComponent(null)}
        width={860}
        title={
          previewComponent ? (
            <Space wrap size={8}>
              <span>{previewComponent.name}</span>
              <span className="sf-banner-code">{previewComponent.id}</span>
              <Tag color={previewComponent.badgeColor} style={{ marginInlineEnd: 0 }}>
                {previewComponent.badge}
              </Tag>
            </Space>
          ) : null
        }
        footer={
          previewComponent ? (
            <Space wrap>
              <Button onClick={() => setPreviewComponent(null)}>关闭</Button>
              <Button
                type="primary"
                icon={<CopyOutlined />}
                onClick={() =>
                  void handleCopyJson(previewComponent.name, previewComponent.sampleConfig)
                }
              >
                复制模板配置 JSON
              </Button>
            </Space>
          ) : null
        }
      >
        {previewComponent ? (
          <div>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                flexWrap: "wrap",
                gap: 8,
                marginBottom: 12,
              }}
            >
              <Typography.Text type="secondary" style={{ fontSize: 12.5 }}>
                {previewComponent.englishName} · 推荐挂载位置：{previewComponent.placement}
              </Typography.Text>
              <Segmented
                size="small"
                value={previewViewport}
                onChange={(v) => setPreviewViewport(v as "desktop" | "mobile")}
                options={[
                  { label: "桌面 1440", value: "desktop", icon: <DesktopOutlined /> },
                  { label: "手机 390", value: "mobile", icon: <MobileOutlined /> },
                ]}
              />
            </div>

            <div
              style={{
                padding: 16,
                borderRadius: 10,
                background: "var(--adm-canvas)",
                border: "1px solid var(--adm-border)",
              }}
            >
              <ComponentTemplatePreview
                templateId={previewComponent.id}
                large
                mobile={previewViewport === "mobile"}
              />
            </div>

            <div className="sf-banner-modal-grid">
              <div className="sf-banner-detail-box">
                <h4>组件定位与适用场景</h4>
                <p style={{ marginBottom: 6 }}>{previewComponent.summary}</p>
                <p style={{ color: "#1d4ed8", fontWeight: 600 }}>
                  适用：{previewComponent.bestFor.join(" / ")}
                </p>
              </div>
              <div className="sf-banner-detail-box">
                <h4>工程接入与建站说明</h4>
                <p>{previewComponent.implementationNotes}</p>
              </div>
              <div className="sf-banner-detail-box" style={{ gridColumn: "1 / -1" }}>
                <h4>交互与无障碍实现清单</h4>
                <ul>
                  {previewComponent.checklist.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
