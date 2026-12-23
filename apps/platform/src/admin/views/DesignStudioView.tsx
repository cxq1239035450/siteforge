"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Empty,
  Input,
  Popconfirm,
  Segmented,
  Select,
  Skeleton,
  Slider,
  Space,
  Switch,
  Tabs,
  Tag,
  Tooltip,
  Typography,
  message,
} from "antd";
import {
  ArrowDownOutlined,
  ArrowUpOutlined,
  CheckCircleOutlined,
  DesktopOutlined,
  EyeInvisibleOutlined,
  EyeOutlined,
  LockOutlined,
  MobileOutlined,
  ReloadOutlined,
  RollbackOutlined,
  SaveOutlined,
  SendOutlined,
  WarningOutlined,
} from "@ant-design/icons";
import { previewStudioDraft } from "./studio-preview";
import type {
  BlockPresentation,
  DesignStudioState,
  DesignTokens,
  PageType,
  ThemeOverrides,
} from "@siteforge/contracts";
import {
  AdminRequestError,
  fetchDesignStudio,
  saveDesignStudio,
  sendOptimizeMessage,
  undoDesignStudio,
} from "../api";

interface DesignStudioViewProps {
  slug: string;
  onNavigate?: (key: string) => void;
}

const PAGE_TYPE_LABELS: Record<PageType, string> = {
  home: "首页",
  "category-index": "分类列表",
  "product-detail": "产品详情",
  about: "关于我们",
  contact: "联系与询盘",
  faq: "买家问答",
  "industry-feature": "行业专题",
};

const BLOCK_TYPE_LABELS: Record<string, string> = {
  HeroMetricsBlock: "首屏主视觉",
  BrandLogoWallBlock: "品牌与认证墙",
  FeatureHighlightsBlock: "核心优势",
  CategoryMatrixBlock: "分类导航矩阵",
  ProductShowcaseGridBlock: "产品目录展示",
  ProductSpecTableBlock: "产品规格参数表",
  ComparisonMatrixBlock: "型号参数对比表",
  FactoryProofGalleryBlock: "工厂与资质实景",
  ProcessTimelineBlock: "生产工艺流程",
  BuyerFaqAccordionBlock: "买家常见问题",
  TopicIndexBlock: "专题索引",
  RfqInquiryFormBlock: "在线询盘表单",
};

const VARIANT_LABELS: Record<string, string> = {
  split: "左右分栏",
  centered: "居中构图",
  banner: "主色渐变通栏",
  "editorial-fullbleed": "全幅画册深底",
  "bento-showcase": "拼盘网格首屏",
  "industrial-spec": "工业规格总览",
  "spec-cards": "标准参数卡",
  "lookbook-grid": "3:4 画册网格",
  "asymmetric-feature": "首款主推不对称",
  "compact-list": "紧凑工程目录行",
  cards: "标准等宽卡",
  "bento-grid": "错落 Bento 网格",
  "numbered-editorial": "编号杂志横栏",
  "editorial-tiles": "大图叠层砖块",
  "compact-directory": "双栏紧凑索引",
  mosaic: "标准画廊双栏",
  "split-showcase": "左大右双拼贴",
  "editorial-dossier": "杂志左栏档案",
  grid: "等宽步骤卡",
  "connected-rail": "顶线贯穿轨道",
  "vertical-editorial": "左黏性右纵列",
};

/** 在客户端实时估算任意颜色与纯白背景的对比度，保存前仍由服务端强制复核。 */
function estimateContrastOnWhite(hex: string): number {
  const m = hex.trim().match(/^#([0-9a-f]{6})$/i);
  if (!m) return 1;
  const ch = (i: number) => {
    const c = parseInt(m[1].slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const lum = 0.2126 * ch(0) + 0.7152 * ch(2) + 0.0722 * ch(4);
  return Math.round((1.05 / (lum + 0.05)) * 100) / 100;
}

/** 方案二：三栏区块级可视化设计台（左栏大纲排序显隐 + 中栏双视口预览 + 右栏属性与选区 AI 局部改版）。 */
export function DesignStudioView({ slug, onNavigate }: DesignStudioViewProps) {
  const [messageApi, contextHolder] = message.useMessage();
  const [studio, setStudio] = useState<DesignStudioState | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [undoing, setUndoing] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);

  const [activeLocale, setActiveLocale] = useState("");
  const [activePageType, setActivePageType] = useState<PageType>("home");
  const [viewport, setViewport] = useState<"desktop" | "mobile">("desktop");
  const [selectedBlockId, setSelectedBlockId] = useState<string>("");
  const [iframeTick, setIframeTick] = useState(0);
  const [aiPrompt, setAiPrompt] = useState("");

  // 本地草稿编辑态（点击“保存为隔离候选”才提交服务端编译，绝不直接改动线上站）
  const [tokens, setTokens] = useState<DesignTokens | null>(null);
  const [overrides, setOverrides] = useState<ThemeOverrides>({});
  const [blockVariants, setBlockVariants] = useState<Record<string, BlockPresentation>>({});
  const [hiddenBlocks, setHiddenBlocks] = useState<string[]>([]);
  const [pageLayouts, setPageLayouts] = useState<Array<{ pageType: PageType; sections: string[] }>>([]);
  const [dirty, setDirty] = useState(false);

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [frameReady, setFrameReady] = useState(0);
  const [overflow, setOverflow] = useState(0);
  const frameWidth = viewport === "desktop" ? 1440 : 375;

  /** 将服务端状态同步到本地草稿表单。 */
  const hydrateFromState = useCallback((data: DesignStudioState) => {
    setStudio(data);
    setTokens(data.design_tokens);
    setOverrides(data.theme_overrides ?? {});
    setBlockVariants(data.block_variants ?? {});
    setHiddenBlocks(data.hidden_blocks ?? []);
    setPageLayouts(data.page_layouts ?? []);
    setDirty(false);
    setActiveLocale((prev) =>
      prev && data.locales.includes(prev) ? prev : data.default_locale
    );
  }, []);

  /** 拉取当前站点可视化设计台状态。 */
  const loadStudio = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchDesignStudio(slug);
      hydrateFromState(data);
    } catch (error) {
      messageApi.error(
        error instanceof AdminRequestError ? error.message : "加载可视化设计台失败"
      );
    } finally {
      setLoading(false);
    }
  }, [slug, hydrateFromState, messageApi]);

  useEffect(() => {
    void loadStudio();
  }, [loadStudio]);

  const pagesInLocale = useMemo(
    () => (studio?.pages ?? []).filter((p) => p.locale === activeLocale),
    [studio, activeLocale]
  );

  const activePage = useMemo(
    () =>
      pagesInLocale.find((p) => p.page_type === activePageType) ??
      pagesInLocale[0] ??
      null,
    [pagesInLocale, activePageType]
  );

  useEffect(() => {
    if (!activePage) return;
    setSelectedBlockId((prev) =>
      activePage.blocks.some((b) => b.block_id === prev)
        ? prev
        : activePage.blocks[0]?.block_id ?? ""
    );
  }, [activePage]);

  /** 监听预览 iframe 传回的点击选区消息，实现画布点选与大纲/属性面板双向同步。 */
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== iframeRef.current?.contentWindow) return;
      const data = event.data as { type?: string; blockId?: string } | null;
      if (data?.type === "sf-studio-select" && typeof data.blockId === "string") {
        setSelectedBlockId(data.blockId);
      } else if (data?.type === "sf-studio-ready" && selectedBlockId) {
        iframeRef.current?.contentWindow?.postMessage(
          { type: "sf-studio-highlight", blockId: selectedBlockId },
          window.location.origin
        );
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [selectedBlockId]);

  /** 选中左栏区块时通知预览 iframe 高亮并滚动至该区块。 */
  const handleSelectBlock = (blockId: string) => {
    setSelectedBlockId(blockId);
    iframeRef.current?.contentWindow?.postMessage(
      { type: "sf-studio-highlight", blockId },
      window.location.origin
    );
  };

  const selectedBlock = useMemo(
    () => activePage?.blocks.find((b) => b.block_id === selectedBlockId) ?? null,
    [activePage, selectedBlockId]
  );

  /** 更新全局设计令牌的单个字段。 */
  const patchToken = <K extends keyof DesignTokens>(key: K, value: DesignTokens[K]) => {
    setTokens((prev) => (prev ? { ...prev, [key]: value } : prev));
    setDirty(true);
  };

  /** 更新选中区块的受控 presentation 字段。 */
  const patchSelectedBlockPresentation = (patch: Partial<BlockPresentation>) => {
    if (!selectedBlock) return;
    const key = selectedBlock.block_id;
    setBlockVariants((prev) => {
      const current = prev[key] ?? {};
      const next: BlockPresentation = { ...current, ...patch };
      if (!next.variant) delete next.variant;
      if (!next.tone || next.tone === "default") delete next.tone;
      if (!next.columns) delete next.columns;
      if (!next.mediaRatio || next.mediaRatio === "auto") delete next.mediaRatio;
      return { ...prev, [key]: next };
    });
    setDirty(true);
  };

  /** 切换非核心区块在当前站点的显隐状态。 */
  const toggleBlockHidden = (blockId: string, hide: boolean) => {
    setHiddenBlocks((prev) => {
      const set = new Set(prev);
      if (hide) set.add(blockId);
      else {
        set.delete(blockId);
        const blockType = activePage?.blocks.find(block => block.block_id === blockId)?.block_type;
        if (blockType) set.delete(blockType);
      }
      return [...set];
    });
    setDirty(true);
  };

  const orderedBlocks = useMemo(() => {
    if (!activePage) return [];
    const layout = pageLayouts.find(l => l.pageType === activePage.page_type);
    const original = studio?.page_layouts.find(l => l.pageType === activePage.page_type);
    if (!layout || layout === original) return activePage.blocks;
    const rank = new Map(layout.sections.map((s, idx) => [s, idx]));
    return [...activePage.blocks].sort((a, b) => (rank.get(a.block_type) ?? 99) - (rank.get(b.block_type) ?? 99));
  }, [activePage, pageLayouts, studio]);

  const heroFirst = orderedBlocks[0]?.block_type === "HeroMetricsBlock";

  /** 按可见大纲移动区块，保留模板中因资料不足暂未渲染的条目。 */
  const moveBlockOrder = (from: number, to: number) => {
    if (!activePage || !studio?.can_manage || !studio.layout_editable || from === to ||
      !orderedBlocks[from] || !orderedBlocks[to] || (heroFirst && (from === 0 || to === 0))) return;
    const order = orderedBlocks.map(b => b.block_type);
    const [moved] = order.splice(from, 1);
    order.splice(to, 0, moved);
    setPageLayouts(prev => prev.map(layout => layout.pageType === activePage.page_type
      ? { ...layout, sections: [...new Set([...order, ...layout.sections])] } : layout));
    setDirty(true);
  };

  /** 固定 iframe 的布局视口，按可用空间缩放并观察当前草稿的横向溢出。 */
  useEffect(() => {
    const frame = iframeRef.current;
    const stage = frame?.parentElement;
    if (!frame || !stage) return;
    const resize = () => {
      const scale = Math.min(1, Math.max(1, stage.clientWidth - 24) / frameWidth);
      frame.style.transform = "scale(" + scale + ")";
      frame.style.height = Math.ceil((stage.clientHeight - 24) / scale) + "px";
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [frameWidth, frameReady, activePage]);

  useEffect(() => {
    const frame = iframeRef.current;
    const doc = frame?.contentDocument;
    if (!frame || !doc?.documentElement || !tokens || !studio?.candidate_run_id) {
      setOverflow(0);
      return;
    }
    if (dirty) previewStudioDraft(frame, tokens, overrides, orderedBlocks, blockVariants, hiddenBlocks);
    const measure = () => setOverflow(Math.max(0, doc.documentElement.scrollWidth - doc.documentElement.clientWidth));
    const observer = new ResizeObserver(measure);
    observer.observe(doc.documentElement);
    const id = requestAnimationFrame(measure);
    return () => {
      cancelAnimationFrame(id);
      observer.disconnect();
    };
  }, [studio, tokens, overrides, orderedBlocks, blockVariants, hiddenBlocks, frameReady, frameWidth, dirty]);

  /** 应用整套行业视觉预设到草稿令牌。 */
  const applyPreset = (presetId: string) => {
    const preset = studio?.presets.find((p) => p.id === presetId);
    if (!preset) return;
    setTokens((prev) => ({
      ...prev,
      ...preset.tokens,
      ...(prev?.storefrontLayout ? { storefrontLayout: prev.storefrontLayout } : {}),
      ...(prev?.brandImage ? { brandImage: prev.brandImage } : {}),
    }));
    setDirty(true);
    messageApi.info(`已载入预设「${preset.id}」，点击“保存为隔离候选”后生成预览`);
  };

  /** 保存所有草稿更改并生成新的隔离候选，随后刷新预览画布。 */
  const handleSaveDraft = async () => {
    if (!tokens || !studio?.can_manage) return;
    setSaving(true);
    try {
      const changed = (next: unknown, old: unknown) => JSON.stringify(next) !== JSON.stringify(old);
      const tokenChanges = Object.fromEntries(Object.entries(tokens)
        .filter(([key, value]) => key !== "themeOverrides" && value !== studio.design_tokens[key as keyof DesignTokens]));
      const layouts = pageLayouts.filter(layout => changed(layout.sections,
        studio.page_layouts.find(item => item.pageType === layout.pageType)?.sections));
      const res = await saveDesignStudio(slug, {
        base_revision: studio.revision,
        ...(Object.keys(tokenChanges).length ? { design_tokens: tokenChanges } : {}),
        ...(changed(overrides, studio.theme_overrides) ? { theme_overrides: overrides } : {}),
        ...(changed(blockVariants, studio.block_variants) ? { block_variants: blockVariants } : {}),
        ...(changed(hiddenBlocks, studio.hidden_blocks) ? { hidden_blocks: hiddenBlocks } : {}),
        ...(studio.layout_editable && layouts.length ? { page_layouts: layouts } : {}),
      });
      hydrateFromState(res.state);
      setIframeTick((t) => t + 1);
      messageApi.success(
        `已生成隔离候选 ${res.candidate_run_id.slice(0, 8)}（质量分 ${res.score_before} → ${res.score_after}）`
      );
    } catch (error) {
      messageApi.error(
        error instanceof AdminRequestError ? error.message : "保存隔离候选失败"
      );
    } finally {
      setSaving(false);
    }
  };

  /** 撤销最近一次设计台保存。 */
  const handleUndo = async () => {
    setUndoing(true);
    try {
      const res = await undoDesignStudio(slug);
      hydrateFromState(res.state);
      setIframeTick((t) => t + 1);
      messageApi.success("已撤销上一次设计台修改并刷新预览");
    } catch (error) {
      messageApi.error(
        error instanceof AdminRequestError ? error.message : "撤销失败"
      );
    } finally {
      setUndoing(false);
    }
  };

  /** 针对当前选中区块发送一句话指令，执行选区级 AI 局部改版。 */
  const handleBlockAiOptimize = async () => {
    if (!selectedBlock || !aiPrompt.trim()) return;
    setAiBusy(true);
    try {
      const res = await sendOptimizeMessage(slug, {
        message: aiPrompt.trim(),
        target_block_id: selectedBlock.block_id,
        target_block_type: selectedBlock.block_type,
      });
      if (res.turn.status === "applied") {
        messageApi.success(res.turn.reply || "已完成选中区块的局部改版");
        setAiPrompt("");
        await loadStudio();
        setIframeTick((t) => t + 1);
      } else {
        messageApi.warning(res.turn.warning || res.turn.reply || "未应用改动");
      }
    } catch (error) {
      messageApi.error(
        error instanceof AdminRequestError ? error.message : "选区 AI 改版失败"
      );
    } finally {
      setAiBusy(false);
    }
  };

  const liveContrast = useMemo(() => {
    if (!tokens) return null;
    const primary = estimateContrastOnWhite(tokens.primaryColor);
    const accent = estimateContrastOnWhite(tokens.accentColor);
    return { primary, accent, pass: primary >= 4.5 && accent >= 3.0 };
  }, [tokens]);

  if (loading && !studio) {
    return (
      <Card>
        <Skeleton active paragraph={{ rows: 10 }} />
      </Card>
    );
  }

  if (!studio || !tokens) {
    return <Empty description="暂无可用的站点设计配置" />;
  }

  const currentPres: BlockPresentation = selectedBlock
    ? {
        ...selectedBlock.presentation,
        ...(blockVariants[selectedBlock.block_type] ?? {}),
        ...(blockVariants[selectedBlock.block_id] ?? {}),
      }
    : {};

  const iframeSrc = activePage
    ? `${studio.preview_base_url}${activePage.route}?studio=1&v=${iframeTick}`
    : "";

  return (
    <div className="design-studio-root">
      {contextHolder}

      <div className="design-studio-toolbar">
        <Space wrap size={10}>
          <Select
            size="middle"
            style={{ width: 100 }}
            value={activeLocale}
            onChange={setActiveLocale}
            options={studio.locales.map((l) => ({ value: l, label: l.toUpperCase() }))}
          />
          <Select
            size="middle"
            style={{ width: 170 }}
            value={activePage?.page_type}
            onChange={(val) => setActivePageType(val)}
            options={pagesInLocale.map((p) => ({
              value: p.page_type,
              label: PAGE_TYPE_LABELS[p.page_type] ?? p.page_type,
            }))}
          />
          <Segmented
            value={viewport}
            onChange={(val) => setViewport(val as "desktop" | "mobile")}
            options={[
              { label: "1440 桌面", value: "desktop", icon: <DesktopOutlined /> },
              { label: "375 手机", value: "mobile", icon: <MobileOutlined /> },
            ]}
          />
          {liveContrast ? (
            <Tooltip title={`主色对比度 ${liveContrast.primary}:1，强调色对比度 ${liveContrast.accent}:1`}>
              <Tag
                icon={liveContrast.pass ? <CheckCircleOutlined /> : <WarningOutlined />}
                color={liveContrast.pass ? "success" : "error"}
                style={{ marginInlineEnd: 0 }}
              >
                WCAG {liveContrast.primary}:1 / {liveContrast.accent}:1
              </Tag>
            </Tooltip>
          ) : null}
          {studio.score !== null ? (
            <Tag color={studio.score >= 85 ? "geekblue" : "warning"} style={{ marginInlineEnd: 0 }}>
              质量分 {studio.score}
            </Tag>
          ) : null}
          {dirty ? <Tag color="processing">有未保存草稿</Tag> : null}
        </Space>

        <Space wrap size={8}>
          <Button icon={<ReloadOutlined />} onClick={() => setIframeTick((t) => t + 1)}>
            刷新画布
          </Button>
          {studio.can_manage && studio.can_undo ? (
            <Popconfirm
              title="撤销上一次设计台修改？"
              okText="撤销"
              cancelText="取消"
              onConfirm={() => void handleUndo()}
            >
              <Button icon={<RollbackOutlined />} loading={undoing}>
                撤销
              </Button>
            </Popconfirm>
          ) : null}
          {studio.can_manage ? (
            <Button
              type="primary"
              icon={<SaveOutlined />}
              loading={saving}
              disabled={(!dirty && Boolean(studio.candidate_run_id)) || (dirty && (overflow > 1 || !liveContrast?.pass))}
              onClick={() => void handleSaveDraft()}
            >
              保存为隔离候选
            </Button>
          ) : (
            <Tag>只读预览模式</Tag>
          )}
          {onNavigate ? (
            <Button onClick={() => onNavigate("profile")}>前往审批发布</Button>
          ) : null}
        </Space>
      </div>

      {dirty && overflow > 1 ? <Alert type="error" showIcon message={`当前视口横向溢出 ${overflow}px，请调整样式后保存`} /> : null}
      {dirty && !liveContrast?.pass ? <Alert type="error" showIcon message="配色对比度不足，主色需达到 4.5:1，强调色需达到 3:1" /> : null}

      {!studio.layout_editable ? (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 12 }}
          message="当前站点基于参考站授权蓝图构建：区块顺序已锁定，仍可自由调节全局视觉维度、单区块变体与白名单 CSS 变量。"
        />
      ) : null}

      <div className="design-studio-grid">
        {/* 左栏：页面区块大纲树 */}
        <Card
          size="small"
          title="页面区块大纲"
          className="design-studio-outline"
          extra={<Typography.Text type="secondary">{orderedBlocks.length} 个区块</Typography.Text>}
        >
          <div className="design-studio-block-list">
            {orderedBlocks.map((block, idx) => {
              const isSelected = block.block_id === selectedBlockId;
              const isHidden = !block.locked && (hiddenBlocks.includes(block.block_id) || hiddenBlocks.includes(block.block_type));
              const pres = {
                ...block.presentation,
                ...(blockVariants[block.block_type] ?? {}),
                ...(blockVariants[block.block_id] ?? {}),
              };
              return (
                <div
                  key={block.block_id}
                  draggable={studio.can_manage && studio.layout_editable && !(heroFirst && idx === 0)}
                  onDragStart={e => e.dataTransfer.setData("application/x-siteforge-block", String(idx))}
                  onDragOver={e => {
                    if (e.dataTransfer.types.includes("application/x-siteforge-block")) e.preventDefault();
                  }}
                  onDrop={e => {
                    e.preventDefault();
                    const from = e.dataTransfer.getData("application/x-siteforge-block");
                    if (from) moveBlockOrder(Number(from), idx);
                  }}
                  className={`design-studio-block-item ${isSelected ? "is-selected" : ""} ${isHidden ? "is-hidden" : ""}`}
                  onClick={() => handleSelectBlock(block.block_id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") handleSelectBlock(block.block_id);
                  }}
                >
                  <div className="design-studio-block-meta">
                    <Space size={6} wrap>
                      <strong>{BLOCK_TYPE_LABELS[block.block_type] ?? block.block_type}</strong>
                      {block.locked ? (
                        <Tooltip title="核心事实/转化区块禁止隐藏">
                          <LockOutlined style={{ color: "#94a3b8", fontSize: 12 }} />
                        </Tooltip>
                      ) : null}
                    </Space>
                    <Typography.Text type="secondary" ellipsis style={{ fontSize: 12 }}>
                      {block.heading}
                    </Typography.Text>
                    <Space size={4} wrap>
                      {pres.variant ? (
                        <Tag style={{ marginInlineEnd: 0, fontSize: 11 }}>
                          {VARIANT_LABELS[pres.variant] ?? pres.variant}
                        </Tag>
                      ) : null}
                      {pres.tone && pres.tone !== "default" ? (
                        <Tag color="geekblue" style={{ marginInlineEnd: 0, fontSize: 11 }}>
                          {pres.tone}
                        </Tag>
                      ) : null}
                    </Space>
                  </div>

                  {studio.can_manage ? (
                    <Space size={2} onClick={(e) => e.stopPropagation()}>
                      {studio.layout_editable ? (
                        <>
                          <Button
                            type="text"
                            size="small"
                            aria-label="上移区块"
                            disabled={idx === 0 || (heroFirst && idx <= 1)}
                            icon={<ArrowUpOutlined />}
                            onClick={() => moveBlockOrder(idx, idx - 1)}
                          />
                          <Button
                            type="text"
                            size="small"
                            aria-label="下移区块"
                            disabled={idx === orderedBlocks.length - 1 || (heroFirst && idx === 0)}
                            icon={<ArrowDownOutlined />}
                            onClick={() => moveBlockOrder(idx, idx + 1)}
                          />
                        </>
                      ) : null}
                      {!block.locked ? (
                        <Tooltip title={isHidden ? "恢复显示该区块" : "隐藏该区块"}>
                          <Button
                            type="text"
                            size="small"
                            icon={isHidden ? <EyeInvisibleOutlined /> : <EyeOutlined />}
                            onClick={() => toggleBlockHidden(block.block_id, !isHidden)}
                          />
                        </Tooltip>
                      ) : null}
                    </Space>
                  ) : null}
                </div>
              );
            })}
          </div>
        </Card>

        {/* 中栏：双视口实时预览画布 */}
        <Card
          size="small"
          className="design-studio-canvas-card"
          title={
            <Space size={8}>
              <span>实时预览画布</span>
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                点击画布内任意区块可直接定位编辑
              </Typography.Text>
            </Space>
          }
          extra={
            studio.candidate_run_id ? (
              <Tag color="cyan" style={{ marginInlineEnd: 0 }}>
                隔离候选 · {studio.candidate_run_id.slice(0, 8)}
              </Tag>
            ) : (
              <Tag style={{ marginInlineEnd: 0 }}>当前工作区预览</Tag>
            )
          }
        >
          <div className={`design-studio-stage is-${viewport}`}>
            {iframeSrc ? (
              <iframe
                ref={iframeRef}
                onLoad={() => setFrameReady(value => value + 1)}
                style={{ width: frameWidth }}
                key={iframeSrc}
                src={iframeSrc}
                title="SiteForge Visual Design Preview"
                className="design-studio-iframe"
              />
            ) : (
              <Empty description="当前语种暂无可预览页面" />
            )}
          </div>
        </Card>

        {/* 右栏：Schema 驱动属性面板 + 选区 AI 局部改版 + 白名单 CSS 变量 */}
        <Card size="small" className="design-studio-inspector" title="样式与属性检查器">
          <Tabs
            size="small"
            items={[
              {
                key: "block",
                label: "选中区块",
                children: selectedBlock ? (
                  <Space direction="vertical" size={14} style={{ width: "100%" }}>
                    <div>
                      <Typography.Text strong>
                        {BLOCK_TYPE_LABELS[selectedBlock.block_type] ?? selectedBlock.block_type}
                      </Typography.Text>
                      <div>
                        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                          ID: <code>{selectedBlock.block_id}</code>
                        </Typography.Text>
                      </div>
                    </div>

                    {selectedBlock.allowed_variants.length > 0 ? (
                      <div>
                        <div className="design-studio-field-label">区块版式变体 (variant)</div>
                        <Select
                          style={{ width: "100%" }}
                          disabled={!studio.can_manage}
                          value={currentPres.variant ?? ""}
                          onChange={(val) =>
                            patchSelectedBlockPresentation({ variant: val || undefined })
                          }
                          options={[
                            { value: "", label: "自动默认" },
                            ...selectedBlock.allowed_variants.map((v) => ({
                              value: v,
                              label: `${VARIANT_LABELS[v] ?? v} (${v})`,
                            })),
                          ]}
                        />
                      </div>
                    ) : (
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        该区块使用标准语义排版，仍可调整背景色调。
                      </Typography.Text>
                    )}

                    <div>
                      <div className="design-studio-field-label">背景色调 (tone)</div>
                      <Segmented
                        block
                        disabled={!studio.can_manage}
                        value={currentPres.tone ?? "default"}
                        onChange={(val) =>
                          patchSelectedBlockPresentation({
                            tone: val as BlockPresentation["tone"],
                          })
                        }
                        options={[
                          { label: "默认", value: "default" },
                          { label: "浅表面", value: "tinted" },
                          { label: "深主色", value: "dark" },
                          { label: "品牌渐变", value: "brand" },
                        ]}
                      />
                    </div>

                    <div>
                      <div className="design-studio-field-label">网格列数 (columns)</div>
                      <Segmented
                        block
                        disabled={!studio.can_manage}
                        value={currentPres.columns ?? ""}
                        onChange={(val) =>
                          patchSelectedBlockPresentation({
                            columns: (val || undefined) as BlockPresentation["columns"],
                          })
                        }
                        options={[
                          { label: "自动", value: "" },
                          { label: "2 列", value: "2" },
                          { label: "3 列", value: "3" },
                          { label: "4 列", value: "4" },
                        ]}
                      />
                    </div>

                    <div>
                      <div className="design-studio-field-label">图片画幅 (mediaRatio)</div>
                      <Select
                        style={{ width: "100%" }}
                        disabled={!studio.can_manage}
                        value={currentPres.mediaRatio ?? "auto"}
                        onChange={(val) =>
                          patchSelectedBlockPresentation({
                            mediaRatio: val as BlockPresentation["mediaRatio"],
                          })
                        }
                        options={[
                          { value: "auto", label: "自动原比例" },
                          { value: "16:9", label: "16:9 宽屏" },
                          { value: "4:3", label: "4:3 标准" },
                          { value: "1:1", label: "1:1 方图" },
                          { value: "3:4", label: "3:4 竖版画册" },
                        ]}
                      />
                    </div>

                    {!selectedBlock.locked ? (
                      <div className="design-studio-inline-row">
                        <span>在站点中隐藏该区块</span>
                        <Switch
                          disabled={!studio.can_manage}
                          checked={hiddenBlocks.includes(selectedBlock.block_id) || hiddenBlocks.includes(selectedBlock.block_type)}
                          onChange={(checked) =>
                            toggleBlockHidden(selectedBlock.block_id, checked)
                          }
                        />
                      </div>
                    ) : null}

                    {studio.can_manage ? (
                      <div className="design-studio-ai-box">
                        <div className="design-studio-field-label">
                          AI 选区局部改版（仅修改当前区块表现）
                        </div>
                        <Input.TextArea
                          rows={2}
                          maxLength={300}
                          value={aiPrompt}
                          onChange={(e) => setAiPrompt(e.target.value)}
                          placeholder="例如：把这一屏改成深色背景的 Bento 网格，3 列展示"
                        />
                        <Button
                          type="primary"
                          size="small"
                          icon={<SendOutlined />}
                          loading={aiBusy}
                          disabled={dirty || !aiPrompt.trim()}
                          title={dirty ? "请先保存当前草稿" : undefined}
                          onClick={() => void handleBlockAiOptimize()}
                          style={{ marginTop: 8 }}
                        >
                          仅调优当前区块
                        </Button>
                      </div>
                    ) : null}
                  </Space>
                ) : (
                  <Empty description="请在左侧或画布中选中区块" />
                ),
              },
              {
                key: "global",
                label: "全局风格",
                children: (
                  <Space direction="vertical" size={12} style={{ width: "100%" }}>
                    <div>
                      <div className="design-studio-field-label">一键行业预设</div>
                      <Select
                        style={{ width: "100%" }}
                        disabled={!studio.can_manage}
                        placeholder="选择行业美学预设..."
                        onChange={applyPreset}
                        options={studio.presets.map((p) => ({
                          value: p.id,
                          label: p.label,
                        }))}
                      />
                    </div>

                    <div className="design-studio-color-grid">
                      {(
                        [
                          ["primaryColor", "主色"],
                          ["accentColor", "强调色"],
                          ["surfaceColor", "表面色"],
                          ["textColor", "文字色"],
                        ] as const
                      ).map(([field, label]) => (
                        <label key={field} className="design-studio-color-field">
                          <span>{label}</span>
                          <div className="design-studio-color-input">
                            <input
                              type="color"
                              disabled={!studio.can_manage}
                              value={/^#[0-9a-f]{6}$/i.test(tokens[field]) ? tokens[field] : "#0F172A"}
                              onChange={(e) => patchToken(field, e.target.value.toUpperCase())}
                            />
                            <code>{tokens[field]}</code>
                          </div>
                        </label>
                      ))}
                    </div>

                    <div>
                      <div className="design-studio-field-label">视觉气质 (surfaceMood)</div>
                      <Select
                        style={{ width: "100%" }}
                        disabled={!studio.can_manage}
                        value={tokens.surfaceMood ?? "clean-white"}
                        onChange={(val) => patchToken("surfaceMood", val)}
                        options={[
                          { value: "clean-white", label: "纯白清爽 (clean-white)" },
                          { value: "warm-editorial", label: "暖调画册 (warm-editorial)" },
                          { value: "industrial-grid", label: "精密网格 (industrial-grid)" },
                          { value: "dark-tech", label: "深色科技 (dark-tech)" },
                        ]}
                      />
                    </div>

                    <div>
                      <div className="design-studio-field-label">首屏版式 (heroVariant)</div>
                      <Select
                        style={{ width: "100%" }}
                        disabled={!studio.can_manage}
                        value={tokens.heroVariant}
                        onChange={(val) => patchToken("heroVariant", val)}
                        options={[
                          { value: "split", label: "左右分栏 (split)" },
                          { value: "centered", label: "居中构图 (centered)" },
                          { value: "banner", label: "渐变通栏 (banner)" },
                          { value: "editorial-fullbleed", label: "全幅画册深底 (editorial-fullbleed)" },
                          { value: "bento-showcase", label: "拼盘网格 (bento-showcase)" },
                          { value: "industrial-spec", label: "工业规格总览 (industrial-spec)" },
                        ]}
                      />
                    </div>

                    <div>
                      <div className="design-studio-field-label">排版气质 (typographyMood)</div>
                      <Select
                        style={{ width: "100%" }}
                        disabled={!studio.can_manage}
                        value={tokens.typographyMood ?? "modern-sans"}
                        onChange={(val) => patchToken("typographyMood", val)}
                        options={[
                          { value: "modern-sans", label: "现代无衬线" },
                          { value: "editorial-serif", label: "优雅衬线编辑部" },
                          { value: "technical-mono", label: "工程等宽数字" },
                          { value: "geometric-bold", label: "几何粗黑大字" },
                        ]}
                      />
                    </div>

                    <div>
                      <div className="design-studio-field-label">版面密度 (density)</div>
                      <Segmented
                        block
                        disabled={!studio.can_manage}
                        value={tokens.density ?? "balanced"}
                        onChange={(val) => patchToken("density", val as DesignTokens["density"])}
                        options={[
                          { label: "大留白", value: "airy" },
                          { label: "标准", value: "balanced" },
                          { label: "紧凑", value: "compact" },
                        ]}
                      />
                    </div>

                    <div>
                      <div className="design-studio-field-label">区块明暗节奏 (sectionRhythm)</div>
                      <Select
                        style={{ width: "100%" }}
                        disabled={!studio.can_manage}
                        value={tokens.sectionRhythm ?? "alternating-tint"}
                        onChange={(val) => patchToken("sectionRhythm", val)}
                        options={[
                          { value: "uniform", label: "统一底色" },
                          { value: "alternating-tint", label: "交替浅底" },
                          { value: "high-contrast-bands", label: "高对比深色节奏带" },
                        ]}
                      />
                    </div>

                    <div>
                      <div className="design-studio-field-label">按钮形态 (buttonStyle)</div>
                      <Select
                        style={{ width: "100%" }}
                        disabled={!studio.can_manage}
                        value={tokens.buttonStyle ?? "solid"}
                        onChange={(val) => patchToken("buttonStyle", val)}
                        options={[
                          { value: "solid", label: "实心标准" },
                          { value: "pill", label: "全胶囊圆弧" },
                          { value: "outline-mono", label: "等宽线框" },
                          { value: "underline-editorial", label: "编辑部底线" },
                        ]}
                      />
                    </div>

                    <div>
                      <div className="design-studio-field-label">图片画框 (mediaFrame)</div>
                      <Segmented
                        block
                        disabled={!studio.can_manage}
                        value={tokens.mediaFrame ?? "edge-to-edge"}
                        onChange={(val) => patchToken("mediaFrame", val as DesignTokens["mediaFrame"])}
                        options={[
                          { label: "满出血", value: "edge-to-edge" },
                          { label: "画框", value: "framed-border" },
                          { label: "棚拍", value: "studio-cutout" },
                        ]}
                      />
                    </div>

                    <div>
                      <div className="design-studio-field-label">顶栏 / 卡片 / 圆角</div>
                      <Space direction="vertical" size={8} style={{ width: "100%" }}>
                        <Segmented
                          block
                          disabled={!studio.can_manage}
                          value={tokens.headerStyle}
                          onChange={(val) => patchToken("headerStyle", val as DesignTokens["headerStyle"])}
                          options={[
                            { label: "浅顶栏", value: "light" },
                            { label: "深顶栏", value: "dark" },
                            { label: "品牌顶栏", value: "brand" },
                          ]}
                        />
                        <Segmented
                          block
                          disabled={!studio.can_manage}
                          value={tokens.cardStyle}
                          onChange={(val) => patchToken("cardStyle", val as DesignTokens["cardStyle"])}
                          options={[
                            { label: "描边卡", value: "bordered" },
                            { label: "阴影浮起", value: "elevated" },
                            { label: "平铺无框", value: "flat" },
                          ]}
                        />
                        <Segmented
                          block
                          disabled={!studio.can_manage}
                          value={tokens.radius}
                          onChange={(val) => patchToken("radius", val as DesignTokens["radius"])}
                          options={[
                            { label: "直角", value: "sharp" },
                            { label: "小圆角", value: "soft" },
                            { label: "大圆角", value: "round" },
                          ]}
                        />
                      </Space>
                    </div>
                  </Space>
                ),
              },
              {
                key: "overrides",
                label: "CSS 变量",
                children: (
                  <Space direction="vertical" size={14} style={{ width: "100%" }}>
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      白名单受控变量将同时作用于平台预览、正式托管站与独立导出工程，超出安全阈值的值会被服务端拒绝。
                    </Typography.Text>

                    <div>
                      <div className="design-studio-inline-row">
                        <span>容器最大宽度</span>
                        <code>{overrides.containerMaxPx ?? 1200}px</code>
                      </div>
                      <Slider
                        disabled={!studio.can_manage}
                        min={960}
                        max={1440}
                        step={20}
                        value={overrides.containerMaxPx ?? 1200}
                        onChange={(v) => {
                          setOverrides((prev) => ({ ...prev, containerMaxPx: v }));
                          setDirty(true);
                        }}
                      />
                    </div>

                    <div>
                      <div className="design-studio-inline-row">
                        <span>区块上下间距</span>
                        <code>{overrides.sectionPyPx ?? 64}px</code>
                      </div>
                      <Slider
                        disabled={!studio.can_manage}
                        min={32}
                        max={120}
                        step={4}
                        value={overrides.sectionPyPx ?? 64}
                        onChange={(v) => {
                          setOverrides((prev) => ({ ...prev, sectionPyPx: v }));
                          setDirty(true);
                        }}
                      />
                    </div>

                    <div>
                      <div className="design-studio-inline-row">
                        <span>卡片圆角覆写</span>
                        <code>{overrides.cardRadiusPx ?? 12}px</code>
                      </div>
                      <Slider
                        disabled={!studio.can_manage}
                        min={0}
                        max={32}
                        step={2}
                        value={overrides.cardRadiusPx ?? 12}
                        onChange={(v) => {
                          setOverrides((prev) => ({ ...prev, cardRadiusPx: v }));
                          setDirty(true);
                        }}
                      />
                    </div>

                    <div>
                      <div className="design-studio-inline-row">
                        <span>标题字号比例</span>
                        <code>{(overrides.headingScale ?? 1).toFixed(2)}×</code>
                      </div>
                      <Slider
                        disabled={!studio.can_manage}
                        min={0.85}
                        max={1.3}
                        step={0.05}
                        value={overrides.headingScale ?? 1}
                        onChange={(v) => {
                          setOverrides((prev) => ({ ...prev, headingScale: v }));
                          setDirty(true);
                        }}
                      />
                    </div>

                    <div>
                      <div className="design-studio-inline-row">
                        <span>标题字距</span>
                        <code>{(overrides.headingLetterSpacingEm ?? -0.02).toFixed(2)}em</code>
                      </div>
                      <Slider
                        disabled={!studio.can_manage}
                        min={-0.06}
                        max={0.12}
                        step={0.01}
                        value={overrides.headingLetterSpacingEm ?? -0.02}
                        onChange={(v) => {
                          setOverrides((prev) => ({ ...prev, headingLetterSpacingEm: v }));
                          setDirty(true);
                        }}
                      />
                    </div>

                    <div>
                      <div className="design-studio-inline-row">
                        <span>卡片边框粗细</span>
                        <code>{overrides.borderWidthPx ?? 1}px</code>
                      </div>
                      <Slider
                        disabled={!studio.can_manage}
                        min={0}
                        max={3}
                        step={1}
                        value={overrides.borderWidthPx ?? 1}
                        onChange={(v) => {
                          setOverrides((prev) => ({ ...prev, borderWidthPx: v }));
                          setDirty(true);
                        }}
                      />
                    </div>

                    {studio.can_manage ? (
                      <Button
                        block
                        onClick={() => {
                          setOverrides({});
                          setDirty(true);
                        }}
                      >
                        清空全部变量覆写
                      </Button>
                    ) : null}
                  </Space>
                ),
              },
            ]}
          />
        </Card>
      </div>
    </div>
  );
}
