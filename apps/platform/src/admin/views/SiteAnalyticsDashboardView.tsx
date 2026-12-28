"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Empty,
  Popconfirm,
  Progress,
  Segmented,
  Skeleton,
  Space,
  Switch,
  Table,
  Tag,
  Tooltip,
  message,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import {
  ApartmentOutlined,
  CheckCircleOutlined,
  ClockCircleOutlined,
  ExportOutlined,
  FormOutlined,
  GlobalOutlined,
  LockOutlined,
  RadarChartOutlined,
  ReloadOutlined,
  RobotOutlined,
  RollbackOutlined,
  SafetyCertificateOutlined,
  ThunderboltOutlined,
  WarningOutlined,
} from "@ant-design/icons";
import type {
  BotTier,
  CrawlerEventRecord,
  DailyCrawlerBucket,
  DailySeoSnapshot,
  SeoLayerSummary,
  SessionProfile,
  SiteAnalyticsDashboardResponse,
  TenantSiteItem,
  UpdateBotPolicyRequest,
} from "@siteforge/contracts";
import type { AdminNavigateOptions } from "../SiteForgeAdminApp";
import {
  rollbackSiteRobotsPolicy,
  runSiteAnalyticsProbe,
  updateSiteBotPolicy,
} from "../api";
import "./maintenance-hub.css";

export type MaintenanceSubTab =
  | "analytics"
  | "studio"
  | "seo-geo"
  | "structure"
  | "articles"
  | "flywheel";

export interface SiteAnalyticsDashboardViewProps {
  selectedSiteSlug: string;
  site?: TenantSiteItem;
  session: SessionProfile;
  days: number;
  onDaysChange: (nextDays: number) => void;
  data: SiteAnalyticsDashboardResponse | null;
  loading: boolean;
  error: string;
  onReload: () => Promise<void>;
  onDataUpdated: (next: SiteAnalyticsDashboardResponse) => void;
  onNavigate?: (tab: string, options?: AdminNavigateOptions) => void;
  onSwitchMaintenanceTab?: (subTab: MaintenanceSubTab) => void;
}

const BOT_TIER_META: Record<BotTier, { label: string; color: string }> = {
  search_citation: { label: "搜索与 AI 引用", color: "geekblue" },
  openai_live_ads: { label: "OpenAI 实时/广告", color: "cyan" },
  ai_training: { label: "AI 训练抓取", color: "orange" },
  human: { label: "人工访问", color: "green" },
};

const ATTRIBUTION_COLORS: Record<string, string> = {
  chatgpt: "#10b981",
  perplexity: "#0ea5e9",
  claude: "#8b5cf6",
  google: "#4f46e5",
  bing: "#0284c7",
  yandex: "#f59e0b",
  referral: "#64748b",
  direct: "#94a3b8",
};

const AI_SOURCE_KEYS = new Set(["chatgpt", "perplexity", "claude"]);

const FEATURED_BOT_NAMES = [
  "Googlebot",
  "Bingbot",
  "OAI-SearchBot",
  "OAI-AdsBot",
  "ChatGPT-User",
  "PerplexityBot",
  "Claude-SearchBot",
  "GPTBot",
  "Google-Extended",
] as const;

/** 将日期字符串裁剪为紧凑的 MM-DD 坐标轴标签。 */
function shortDateLabel(dateStr: string): string {
  const parts = dateStr.split("-");
  if (parts.length === 3) return `${parts[1]}-${parts[2]}`;
  return dateStr;
}

/** 格式化 ISO 时间戳为简洁中文时间显示。 */
function formatEventTime(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso;
  return new Date(ts).toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

/** 按得分返回三档视觉颜色类与进度条颜色。 */
function resolveScoreStyle(score: number): {
  tierClass: "is-ok" | "is-warn" | "is-danger";
  strokeColor: string;
} {
  if (score >= 85) {
    return { tierClass: "is-ok", strokeColor: "#059669" };
  }
  if (score >= 65) {
    return { tierClass: "is-warn", strokeColor: "#d97706" };
  }
  return { tierClass: "is-danger", strokeColor: "#dc2626" };
}

/** 按等级 S/A/B/C/D 返回 Ant Design Tag 语义色。 */
function resolveGradeColor(grade: "S" | "A" | "B" | "C" | "D"): string {
  if (grade === "S" || grade === "A") return "success";
  if (grade === "B") return "processing";
  if (grade === "C") return "warning";
  return "error";
}

/** 渲染每日多分层爬虫抓取堆叠柱状 SVG 图表，支持键盘与鼠标悬停聚焦单日详情。 */
function DailyCrawlerSvgChart({ buckets }: { buckets: DailyCrawlerBucket[] }) {
  const [activeIdx, setActiveIdx] = useState<number>(() =>
    Math.max(0, buckets.length - 1)
  );

  useEffect(() => {
    setActiveIdx(Math.max(0, buckets.length - 1));
  }, [buckets.length]);

  const safeIdx = Math.min(activeIdx, Math.max(0, buckets.length - 1));
  const activeBucket = buckets[safeIdx];

  if (buckets.length === 0) {
    return (
      <Empty
        image={Empty.PRESENTED_IMAGE_SIMPLE}
        description="暂无爬虫抓取记录，点击右上角「执行今日爬虫探针与八层体检」立即采集首笔数据"
      />
    );
  }

  const width = 560;
  const height = 210;
  const padLeft = 36;
  const padRight = 12;
  const padTop = 16;
  const padBottom = 30;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const maxTotal = Math.max(
    4,
    ...buckets.map(
      (b) =>
        b.searchCitationHits +
        b.openaiLiveAdsHits +
        b.aiTrainingHits +
        b.humanHits
    )
  );

  const step = plotW / buckets.length;
  const barW = Math.max(6, Math.min(26, step * 0.62));
  const yTicks = [0, Math.round(maxTotal / 2), maxTotal];
  const labelStride = Math.max(1, Math.ceil(buckets.length / 7));

  return (
    <div className="sf-svg-chart-wrap">
      <svg
        className="sf-svg-chart"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="每日爬虫抓取趋势堆叠柱状图"
      >
        {yTicks.map((tick) => {
          const y = padTop + plotH - (tick / maxTotal) * plotH;
          return (
            <g key={tick}>
              <line
                x1={padLeft}
                y1={y}
                x2={width - padRight}
                y2={y}
                stroke="#e2e8f0"
                strokeDasharray={tick === 0 ? undefined : "3 3"}
              />
              <text
                x={padLeft - 6}
                y={y + 4}
                textAnchor="end"
                fontSize="10"
                fill="#64748b"
              >
                {tick}
              </text>
            </g>
          );
        })}

        {buckets.map((bucket, idx) => {
          const cx = padLeft + idx * step + step / 2;
          const x = cx - barW / 2;
          const hSearch = (bucket.searchCitationHits / maxTotal) * plotH;
          const hOpenai = (bucket.openaiLiveAdsHits / maxTotal) * plotH;
          const hTrain = (bucket.aiTrainingHits / maxTotal) * plotH;
          const hHuman = (bucket.humanHits / maxTotal) * plotH;

          const ySearch = padTop + plotH - hSearch;
          const yOpenai = ySearch - hOpenai;
          const yTrain = yOpenai - hTrain;
          const yHuman = yTrain - hHuman;
          const isActive = idx === safeIdx;
          const showLabel =
            idx % labelStride === 0 || idx === buckets.length - 1;

          return (
            <g
              key={bucket.date}
              tabIndex={0}
              role="button"
              aria-label={`${bucket.date} 总访问 ${bucket.totalHits} 次，搜索与 AI 引用爬虫 ${bucket.searchCitationHits} 次`}
              onMouseEnter={() => setActiveIdx(idx)}
              onFocus={() => setActiveIdx(idx)}
              onClick={() => setActiveIdx(idx)}
              style={{ cursor: "pointer", outline: "none" }}
            >
              <rect
                x={padLeft + idx * step}
                y={padTop}
                width={step}
                height={plotH}
                fill={isActive ? "rgba(79, 70, 229, 0.06)" : "transparent"}
                rx={4}
              />
              {hSearch > 0 ? (
                <rect
                  x={x}
                  y={ySearch}
                  width={barW}
                  height={hSearch}
                  fill="#4f46e5"
                  rx={1.5}
                />
              ) : null}
              {hOpenai > 0 ? (
                <rect
                  x={x}
                  y={yOpenai}
                  width={barW}
                  height={hOpenai}
                  fill="#0284c7"
                  rx={1.5}
                />
              ) : null}
              {hTrain > 0 ? (
                <rect
                  x={x}
                  y={yTrain}
                  width={barW}
                  height={hTrain}
                  fill="#d97706"
                  rx={1.5}
                />
              ) : null}
              {hHuman > 0 ? (
                <rect
                  x={x}
                  y={yHuman}
                  width={barW}
                  height={hHuman}
                  fill="#10b981"
                  rx={1.5}
                />
              ) : null}
              {showLabel ? (
                <text
                  x={cx}
                  y={height - 9}
                  textAnchor="middle"
                  fontSize="10"
                  fill={isActive ? "#0f172a" : "#64748b"}
                  fontWeight={isActive ? 700 : 400}
                >
                  {shortDateLabel(bucket.date)}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>

      <div className="sf-chart-legend">
        <span className="sf-chart-legend-item">
          <span
            className="sf-chart-legend-swatch"
            style={{ background: "#4f46e5" }}
          />
          搜索与 AI 引用爬虫
        </span>
        <span className="sf-chart-legend-item">
          <span
            className="sf-chart-legend-swatch"
            style={{ background: "#0284c7" }}
          />
          OpenAI 实时/广告爬虫
        </span>
        <span className="sf-chart-legend-item">
          <span
            className="sf-chart-legend-swatch"
            style={{ background: "#d97706" }}
          />
          AI 训练爬虫
        </span>
        <span className="sf-chart-legend-item">
          <span
            className="sf-chart-legend-swatch"
            style={{ background: "#10b981" }}
          />
          人工访问
        </span>
      </div>

      {activeBucket ? (
        <div className="sf-chart-tooltip-bar">
          <strong>{activeBucket.date}</strong>
          <span>总命中 {activeBucket.totalHits}</span>
          <span>搜索/AI引用 {activeBucket.searchCitationHits}</span>
          <span>OpenAI实时/广告 {activeBucket.openaiLiveAdsHits}</span>
          <span>训练爬虫 {activeBucket.aiTrainingHits}</span>
          <span>人工 {activeBucket.humanHits}</span>
          <span>
            2xx {activeBucket.status2xx} / TTFB {Math.round(activeBucket.avgTtfbMs)}ms
          </span>
        </div>
      ) : null}
    </div>
  );
}

/** 渲染每日八层 SEO/GEO 加权得分面积折线 SVG 图表。 */
function DailySeoScoreSvgChart({
  snapshots,
}: {
  snapshots: DailySeoSnapshot[];
}) {
  const [activeIdx, setActiveIdx] = useState<number>(() =>
    Math.max(0, snapshots.length - 1)
  );

  useEffect(() => {
    setActiveIdx(Math.max(0, snapshots.length - 1));
  }, [snapshots.length]);

  const safeIdx = Math.min(activeIdx, Math.max(0, snapshots.length - 1));
  const activeSnap = snapshots[safeIdx];

  if (snapshots.length === 0) {
    return (
      <Empty
        image={Empty.PRESENTED_IMAGE_SIMPLE}
        description="暂无每日八层评分历史快照"
      />
    );
  }

  const width = 560;
  const height = 210;
  const padLeft = 36;
  const padRight = 16;
  const padTop = 16;
  const padBottom = 30;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const coords = snapshots.map((snap, idx) => {
    const x =
      snapshots.length === 1
        ? padLeft + plotW / 2
        : padLeft + (idx / (snapshots.length - 1)) * plotW;
    const clamped = Math.max(0, Math.min(100, snap.overallScore));
    const y = padTop + plotH - (clamped / 100) * plotH;
    return { x, y, snap };
  });

  const polylinePoints = coords.map((c) => `${c.x},${c.y}`).join(" ");
  const areaPath =
    coords.length > 1
      ? `M ${coords[0].x} ${padTop + plotH} L ${coords.map((c) => `${c.x} ${c.y}`).join(" L ")} L ${coords[coords.length - 1].x} ${padTop + plotH} Z`
      : "";
  const yTicks = [0, 50, 80, 100];
  const labelStride = Math.max(1, Math.ceil(snapshots.length / 7));

  return (
    <div className="sf-svg-chart-wrap">
      <svg
        className="sf-svg-chart"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="每日 GEO 与 SEO 八层加权评分趋势图"
      >
        <defs>
          <linearGradient id="sfSeoAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#4f46e5" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#4f46e5" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {yTicks.map((tick) => {
          const y = padTop + plotH - (tick / 100) * plotH;
          return (
            <g key={tick}>
              <line
                x1={padLeft}
                y1={y}
                x2={width - padRight}
                y2={y}
                stroke={tick === 80 ? "#a7f3d0" : "#e2e8f0"}
                strokeDasharray={tick === 0 ? undefined : "3 3"}
              />
              <text
                x={padLeft - 6}
                y={y + 4}
                textAnchor="end"
                fontSize="10"
                fill={tick === 80 ? "#059669" : "#64748b"}
              >
                {tick}
              </text>
            </g>
          );
        })}

        {areaPath ? <path d={areaPath} fill="url(#sfSeoAreaGrad)" /> : null}
        {coords.length > 1 ? (
          <polyline
            fill="none"
            stroke="#4f46e5"
            strokeWidth="2.4"
            strokeLinejoin="round"
            strokeLinecap="round"
            points={polylinePoints}
          />
        ) : null}

        {coords.map((pt, idx) => {
          const isActive = idx === safeIdx;
          const showLabel =
            idx % labelStride === 0 || idx === coords.length - 1;
          return (
            <g
              key={pt.snap.date}
              tabIndex={0}
              role="button"
              aria-label={`${pt.snap.date} 八层加权评分 ${pt.snap.overallScore} 分，阻断项 ${pt.snap.blockerCount} 个`}
              onMouseEnter={() => setActiveIdx(idx)}
              onFocus={() => setActiveIdx(idx)}
              onClick={() => setActiveIdx(idx)}
              style={{ cursor: "pointer", outline: "none" }}
            >
              <circle
                cx={pt.x}
                cy={pt.y}
                r={isActive ? 5.5 : 3.5}
                fill={pt.snap.blockerCount > 0 ? "#dc2626" : "#4f46e5"}
                stroke="#ffffff"
                strokeWidth="2"
              />
              {showLabel ? (
                <text
                  x={pt.x}
                  y={height - 9}
                  textAnchor="middle"
                  fontSize="10"
                  fill={isActive ? "#0f172a" : "#64748b"}
                  fontWeight={isActive ? 700 : 400}
                >
                  {shortDateLabel(pt.snap.date)}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>

      <div className="sf-chart-legend">
        <span className="sf-chart-legend-item">
          <span
            className="sf-chart-legend-swatch"
            style={{ background: "#4f46e5" }}
          />
          八层加权综合分（0–100）
        </span>
        <span className="sf-chart-legend-item">
          <span
            className="sf-chart-legend-swatch"
            style={{ background: "#059669" }}
          />
          80 分达标参考线
        </span>
        <span className="sf-chart-legend-item">
          <span
            className="sf-chart-legend-swatch"
            style={{ background: "#dc2626" }}
          />
          存在阻断项日期
        </span>
      </div>

      {activeSnap ? (
        <div className="sf-chart-tooltip-bar">
          <strong>{activeSnap.date}</strong>
          <span>加权分 {activeSnap.overallScore} / 100</span>
          <span>阻断 {activeSnap.blockerCount} / 警告 {activeSnap.warningCount}</span>
          <span>页面 {activeSnap.pagesCount}</span>
          <span>
            当日询盘 {activeSnap.inquiriesCount}（AI 归因 {activeSnap.aiAttributedInquiries}）
          </span>
        </div>
      ) : null}
    </div>
  );
}

/** 渲染「站点维护」支柱下的默认「站点数据看板」：每日爬虫趋势、L1–L8 矩阵、合规爬虫分流策略与 AI 归因分析。 */
export function SiteAnalyticsDashboardView({
  selectedSiteSlug,
  site,
  session,
  days,
  onDaysChange,
  data,
  loading,
  error,
  onReload,
  onDataUpdated,
  onSwitchMaintenanceTab,
}: SiteAnalyticsDashboardViewProps) {
  const [messageApi, contextHolder] = message.useMessage();
  const [probing, setProbing] = useState(false);
  const [updatingPolicyKey, setUpdatingPolicyKey] = useState<string | null>(
    null
  );
  const [rollingBack, setRollingBack] = useState(false);

  const isAdmin = session.role === "admin";

  /** 执行今日多爬虫探针拨测与 L1–L8 八层实时体检。 */
  const handleRunProbe = async () => {
    if (probing) return;
    setProbing(true);
    try {
      const next = await runSiteAnalyticsProbe(selectedSiteSlug, days);
      onDataUpdated(next);
      void messageApi.success(
        `探针与八层体检完成：当前加权得分 ${next.eightLayer.weightedScore} 分（${next.eightLayer.grade} 级）`
      );
    } catch (err) {
      void messageApi.error(
        err instanceof Error ? err.message : "执行今日爬虫探针失败"
      );
    } finally {
      setProbing(false);
    }
  };

  /** 切换单个或组合 AI 训练爬虫准入策略并自动保存 robots.txt 回滚快照。 */
  const handleToggleBotPolicy = async (
    key: string,
    payload: UpdateBotPolicyRequest
  ) => {
    if (!isAdmin || updatingPolicyKey) return;
    setUpdatingPolicyKey(key);
    try {
      const next = await updateSiteBotPolicy(selectedSiteSlug, payload, days);
      onDataUpdated(next);
      void messageApi.success(
        "已更新爬虫分流策略并保留变更前 robots.txt 快照"
      );
    } catch (err) {
      void messageApi.error(
        err instanceof Error ? err.message : "更新爬虫策略失败"
      );
    } finally {
      setUpdatingPolicyKey(null);
    }
  };

  /** 一键回滚至上一次保存的 robots.txt 爬虫分流策略。 */
  const handleRollbackRobots = async () => {
    if (!isAdmin || rollingBack) return;
    setRollingBack(true);
    try {
      const next = await rollbackSiteRobotsPolicy(selectedSiteSlug, days);
      onDataUpdated(next);
      void messageApi.success("已回滚至上一次 robots.txt 策略快照");
    } catch (err) {
      void messageApi.error(
        err instanceof Error ? err.message : "回滚 robots.txt 策略失败"
      );
    } finally {
      setRollingBack(false);
    }
  };

  const todayBucket = useMemo(() => {
    if (!data?.dailyCrawlers?.length) return null;
    return data.dailyCrawlers[data.dailyCrawlers.length - 1];
  }, [data?.dailyCrawlers]);

  const aggregatedByBot = useMemo(() => {
    const totals: Record<string, number> = {};
    for (const botName of FEATURED_BOT_NAMES) {
      totals[botName] = 0;
    }
    for (const bucket of data?.dailyCrawlers ?? []) {
      for (const [bot, count] of Object.entries(bucket.byBot ?? {})) {
        totals[bot] = (totals[bot] ?? 0) + count;
      }
    }
    return Object.entries(totals).sort((a, b) => b[1] - a[1]);
  }, [data?.dailyCrawlers]);

  const kpiMetrics = useMemo(() => {
    const totalHitsToday = todayBucket?.totalHits ?? 0;
    const botHitsToday = todayBucket?.botHits ?? 0;
    const status2xx = todayBucket?.status2xx ?? 0;
    const okRatio =
      totalHitsToday > 0 ? Math.round((status2xx / totalHitsToday) * 100) : 100;
    const avgTtfb = Math.round(todayBucket?.avgTtfbMs ?? 0);

    const searchCitationToday = todayBucket?.searchCitationHits ?? 0;
    const openaiLiveAdsToday = todayBucket?.openaiLiveAdsHits ?? 0;
    const totalAiSearchWindow = (data?.dailyCrawlers ?? []).reduce(
      (sum, item) => sum + item.searchCitationHits + item.openaiLiveAdsHits,
      0
    );

    const bySource = data?.inquiryAttribution.bySource ?? [];
    const aiInquiryCount = bySource
      .filter((item) => AI_SOURCE_KEYS.has(item.source.toLowerCase()))
      .reduce((sum, item) => sum + item.count, 0);
    const totalInq = data?.inquiryAttribution.total ?? 0;
    const aiInquiryShare =
      totalInq > 0 ? Math.round((aiInquiryCount / totalInq) * 100) : 0;

    return {
      totalHitsToday,
      botHitsToday,
      okRatio,
      avgTtfb,
      searchCitationToday,
      openaiLiveAdsToday,
      totalAiSearchWindow,
      aiInquiryCount,
      aiInquiryShare,
    };
  }, [data, todayBucket]);

  const eventColumns: ColumnsType<CrawlerEventRecord> = [
    {
      title: "时间",
      dataIndex: "at",
      width: 132,
      render: (value: string) => (
        <span style={{ fontSize: 12, fontVariantNumeric: "tabular-nums" }}>
          {formatEventTime(value)}
        </span>
      ),
    },
    {
      title: "爬虫 / 分层",
      key: "bot",
      width: 180,
      render: (_val, record) => {
        const meta = BOT_TIER_META[record.tier];
        return (
          <Space size={4} wrap>
            <strong style={{ fontSize: 12 }}>{record.bot}</strong>
            <Tag color={meta.color} style={{ marginInlineEnd: 0, fontSize: 11 }}>
              {meta.label}
            </Tag>
          </Space>
        );
      },
    },
    {
      title: "路径",
      dataIndex: "path",
      ellipsis: true,
      render: (path: string) => <span className="mono-chip">{path}</span>,
    },
    {
      title: "状态 / TTFB",
      key: "status",
      width: 120,
      render: (_val, record) => (
        <Space size={4}>
          <Tag
            color={
              record.status >= 200 && record.status < 300
                ? "success"
                : record.status >= 400
                  ? "error"
                  : "warning"
            }
            style={{ marginInlineEnd: 0 }}
          >
            {record.status}
          </Tag>
          <span className="muted-text" style={{ fontSize: 11.5 }}>
            {Math.round(record.ttfbMs)}ms
          </span>
        </Space>
      ),
    },
    {
      title: "来源",
      dataIndex: "source",
      width: 82,
      render: (src: CrawlerEventRecord["source"]) => (
        <Tag
          color={src === "live_traffic" ? "purple" : "default"}
          style={{ marginInlineEnd: 0, fontSize: 11 }}
        >
          {src === "live_traffic" ? "实时访问" : "探针拨测"}
        </Tag>
      ),
    },
  ];

  if (loading && !data) {
    return (
      <Card className="panel-card">
        <Skeleton active paragraph={{ rows: 8 }} />
      </Card>
    );
  }

  if (error && !data) {
    return (
      <Alert
        type="error"
        showIcon
        message="加载站点数据看板失败"
        description={error}
        action={
          <Button size="small" onClick={() => void onReload()}>
            重试加载
          </Button>
        }
      />
    );
  }

  if (!data) {
    return (
      <Card className="panel-card">
        <Empty description="暂无该站点的维护数据快照">
          <Button type="primary" onClick={() => void onReload()}>
            刷新数据看板
          </Button>
        </Empty>
      </Card>
    );
  }

  const { lifecycle, botPolicy, eightLayer, structure } = data;
  const siteBasePath = `/sites/${encodeURIComponent(selectedSiteSlug)}`;

  return (
    <div className="sf-maint-stack">
      {contextHolder}

      {error ? (
        <Alert
          type="warning"
          showIcon
          message="数据刷新时发生异常，当前展示最近一次可用快照"
          description={error}
        />
      ) : null}

      {/* 顶部控制条：站点标识、时间窗口、生命周期阶段与今日探针执行按钮 */}
      <section className="sf-an-header-bar" aria-label="站点数据看板控制条">
        <div className="sf-an-header-left">
          <div className="sf-an-header-title-row">
            <h3>每日站点运行与 AI/搜索抓取看板</h3>
            <Tag color="geekblue" style={{ marginInlineEnd: 0 }}>
              {site?.name ?? selectedSiteSlug}
            </Tag>
            <span className={`sf-stage-pill is-${lifecycle.stage}`}>
              <RadarChartOutlined />
              {lifecycle.label}
            </span>
          </div>
          <p className="sf-an-header-sub">
            周期聚焦：{lifecycle.seoFocus} · GEO 策略：{lifecycle.geoFocus} · 更新于{" "}
            {formatEventTime(data.generatedAt)}
          </p>
        </div>

        <div className="sf-an-header-actions">
          <Segmented
            size="middle"
            value={days}
            options={[
              { label: "7天", value: 7 },
              { label: "14天", value: 14 },
              { label: "30天", value: 30 },
            ]}
            onChange={(val) => onDaysChange(Number(val))}
          />
          <Button
            icon={<ReloadOutlined />}
            loading={loading}
            disabled={probing}
            onClick={() => void onReload()}
          >
            刷新
          </Button>
          <Button
            type="primary"
            icon={<ThunderboltOutlined />}
            loading={probing}
            onClick={() => void handleRunProbe()}
          >
            执行今日爬虫探针与八层体检
          </Button>
        </div>
      </section>

      {/* 顶部 5 张高管级核心 KPI 卡片 */}
      <section className="sf-an-kpi-grid" aria-label="核心运行指标">
        <div className="sf-an-kpi-card">
          <div className="sf-an-kpi-top">
            <span className="sf-an-kpi-label">今日爬虫总抓取</span>
            <span className="sf-an-kpi-icon is-indigo">
              <RobotOutlined />
            </span>
          </div>
          <div className="sf-an-kpi-value-row">
            <span className="sf-an-kpi-value">{kpiMetrics.botHitsToday}</span>
            <span className="sf-an-kpi-unit">
              次（总请求 {kpiMetrics.totalHitsToday}）
            </span>
          </div>
          <div className="sf-an-kpi-foot">
            HTTP 200 占比 {kpiMetrics.okRatio}% · 平均 TTFB {kpiMetrics.avgTtfb} ms
          </div>
        </div>

        <div className="sf-an-kpi-card">
          <div className="sf-an-kpi-top">
            <span className="sf-an-kpi-label">AI 搜索与引用爬虫命中</span>
            <span className="sf-an-kpi-icon is-sky">
              <GlobalOutlined />
            </span>
          </div>
          <div className="sf-an-kpi-value-row">
            <span className="sf-an-kpi-value">
              {kpiMetrics.searchCitationToday + kpiMetrics.openaiLiveAdsToday}
            </span>
            <span className="sf-an-kpi-unit">次 / 今日</span>
          </div>
          <div className="sf-an-kpi-foot">
            近 {days} 天累计 {kpiMetrics.totalAiSearchWindow} 次（搜索引用{" "}
            {kpiMetrics.searchCitationToday} · OpenAI 实时/广告{" "}
            {kpiMetrics.openaiLiveAdsToday}）
          </div>
        </div>

        <div className="sf-an-kpi-card">
          <div className="sf-an-kpi-top">
            <span className="sf-an-kpi-label">GEO/SEO 八层加权分</span>
            <span className="sf-an-kpi-icon is-emerald">
              <SafetyCertificateOutlined />
            </span>
          </div>
          <div className="sf-an-kpi-value-row">
            <span className="sf-an-kpi-value">{eightLayer.weightedScore}</span>
            <span className="sf-an-kpi-unit">/ 100</span>
            <Tag
              color={resolveGradeColor(eightLayer.grade)}
              style={{ marginInlineEnd: 0, fontWeight: 700 }}
            >
              {eightLayer.grade} 级
            </Tag>
          </div>
          <div className="sf-an-kpi-foot">
            阻断 {eightLayer.layers.reduce((s, l) => s + l.blockerCount, 0)} 项 ·
            警告 {eightLayer.layers.reduce((s, l) => s + l.warningCount, 0)} 项
          </div>
        </div>

        <div className="sf-an-kpi-card">
          <div className="sf-an-kpi-top">
            <span className="sf-an-kpi-label">周期阶段与 IndexNow 配额</span>
            <span className="sf-an-kpi-icon is-violet">
              <ClockCircleOutlined />
            </span>
          </div>
          <div className="sf-an-kpi-value-row">
            <span className="sf-an-kpi-value">
              {lifecycle.indexNowQuota.pushedToday}
            </span>
            <span className="sf-an-kpi-unit">
              / {lifecycle.indexNowQuota.dailyMax} 今日限额
            </span>
          </div>
          <div className="sf-an-kpi-foot">
            {lifecycle.label} · 站点 {lifecycle.totalPages} 页（首次上限{" "}
            {lifecycle.indexNowQuota.initialMax}）
          </div>
        </div>

        <div className="sf-an-kpi-card">
          <div className="sf-an-kpi-top">
            <span className="sf-an-kpi-label">近 30 日询盘与 AI 来源</span>
            <span className="sf-an-kpi-icon is-amber">
              <FormOutlined />
            </span>
          </div>
          <div className="sf-an-kpi-value-row">
            <span className="sf-an-kpi-value">
              {data.inquiryAttribution.last30d}
            </span>
            <span className="sf-an-kpi-unit">
              条（AI 占比 {kpiMetrics.aiInquiryShare}%）
            </span>
          </div>
          <div className="sf-an-kpi-foot">
            累计 {data.inquiryAttribution.total} 条 · AI 搜索归因{" "}
            {kpiMetrics.aiInquiryCount} 条
          </div>
        </div>
      </section>

      {/* 双栏每日趋势 SVG 图表：爬虫抓取分布 + 八层评分走势 */}
      <div className="sf-an-two-col">
        <Card className="panel-card">
          <div className="sf-an-card-head">
            <div>
              <div className="sf-an-card-title">
                <RobotOutlined style={{ color: "#4f46e5" }} />
                <span>每日爬虫抓取分层趋势（近 {days} 天）</span>
              </div>
              <div className="sf-an-card-sub">
                按搜索引用、OpenAI 实时/广告、AI 训练与人工访客自动归类
              </div>
            </div>
          </div>

          <DailyCrawlerSvgChart buckets={data.dailyCrawlers} />

          <div className="sf-bot-pills-row" aria-label="各主流爬虫累计命中次数">
            {aggregatedByBot.slice(0, 12).map(([bot, count]) => (
              <span key={bot} className="sf-bot-pill">
                <span>{bot}</span>
                <strong>{count}</strong>
              </span>
            ))}
          </div>
        </Card>

        <Card className="panel-card">
          <div className="sf-an-card-head">
            <div>
              <div className="sf-an-card-title">
                <SafetyCertificateOutlined style={{ color: "#059669" }} />
                <span>每日 SEO/GEO 八层加权分走势</span>
              </div>
              <div className="sf-an-card-sub">
                记录每日八层加权得分与阻断项变化，追踪修复与上线效果
              </div>
            </div>
            {data.fieldVitals && data.fieldVitals.sampleCount > 0 ? (
              <Space size={4} wrap>
                {data.fieldVitals.lcpP75Ms !== undefined ? (
                  <Tag color="geekblue" style={{ marginInlineEnd: 0 }}>
                    LCP p75: {Math.round(data.fieldVitals.lcpP75Ms)}ms
                  </Tag>
                ) : null}
                {data.fieldVitals.clsP75 !== undefined ? (
                  <Tag color="cyan" style={{ marginInlineEnd: 0 }}>
                    CLS p75: {data.fieldVitals.clsP75.toFixed(3)}
                  </Tag>
                ) : null}
              </Space>
            ) : null}
          </div>

          <DailySeoScoreSvgChart snapshots={data.dailySeo} />
        </Card>
      </div>

      {/* L1–L8 八层评测总览矩阵 */}
      <Card className="panel-card">
        <div className="sf-an-card-head">
          <div>
            <div className="sf-an-card-title">
              <RadarChartOutlined style={{ color: "#4f46e5" }} />
              <span>L1–L8 八层评测总览矩阵（加权总分 {eightLayer.weightedScore} 分）</span>
            </div>
            <div className="sf-an-card-sub">
              点击任意层级卡片可直接进入「SEO/GEO 优化」或「网站结构优化」排查探针明细
            </div>
          </div>
          <Space size={8} wrap>
            <Button
              size="small"
              icon={<ApartmentOutlined />}
              onClick={() => onSwitchMaintenanceTab?.("structure")}
            >
              查看网站拓扑结构（深度 {structure.maxDepth} / 孤岛{" "}
              {structure.orphanPages.length}）
            </Button>
            <Button
              size="small"
              type="primary"
              ghost
              onClick={() => onSwitchMaintenanceTab?.("seo-geo")}
            >
              进入八层探针与一键修复
            </Button>
          </Space>
        </div>

        <div className="sf-l8-grid">
          {eightLayer.layers.map((layer: SeoLayerSummary) => {
            const style = resolveScoreStyle(layer.score);
            return (
              <button
                key={layer.id}
                type="button"
                className="sf-l8-card"
                onClick={() =>
                  onSwitchMaintenanceTab?.(
                    layer.id === "L7" ? "structure" : "seo-geo"
                  )
                }
              >
                <div className="sf-l8-card-top">
                  <span className="sf-l8-id-badge">
                    <Tag color="geekblue" style={{ marginInlineEnd: 0 }}>
                      {layer.id}
                    </Tag>
                    <span>{layer.name}</span>
                  </span>
                  <span className="sf-l8-weight">{layer.weight}%</span>
                </div>

                <div className="sf-l8-score-row">
                  <span className={`sf-l8-score ${style.tierClass}`}>
                    {layer.score}
                  </span>
                  <Tag
                    color={layer.gatePassed ? "success" : "error"}
                    icon={
                      layer.gatePassed ? (
                        <CheckCircleOutlined />
                      ) : (
                        <WarningOutlined />
                      )
                    }
                    style={{ marginInlineEnd: 0, fontSize: 11 }}
                  >
                    {layer.gatePassed ? "门禁通过" : "待整改"}
                  </Tag>
                </div>

                <Progress
                  percent={layer.score}
                  size="small"
                  showInfo={false}
                  strokeColor={style.strokeColor}
                />

                <div className="sf-l8-meta">
                  通过 {layer.passedCount}/{layer.totalCount} · 阻断{" "}
                  {layer.blockerCount} · 警告 {layer.warningCount}
                </div>

                {layer.activeRules?.length ? (
                  <Space size={4} wrap>
                    {layer.activeRules.map((rule) => (
                      <Tag
                        key={rule}
                        color="purple"
                        style={{ marginInlineEnd: 0, fontSize: 10.5 }}
                      >
                        {rule}
                      </Tag>
                    ))}
                  </Space>
                ) : null}
              </button>
            );
          })}
        </div>
      </Card>

      {/* RULE-2026-001 & RULE-2026-007 爬虫分流策略控制面板 + 48h 爬虫事件明细 */}
      <div className="sf-an-two-col-wide">
        <Card className="panel-card">
          <div className="sf-an-card-head">
            <div>
              <div className="sf-an-card-title">
                <SafetyCertificateOutlined style={{ color: "#0284c7" }} />
                <span>RULE-2026-001 &amp; RULE-2026-007 爬虫分流策略</span>
              </div>
              <div className="sf-an-card-sub">
                严格分离检索/引用通道与 AI 训练语料开关；每次变更自动留存 robots.txt 快照
              </div>
            </div>
            <Space size={6} wrap>
              {isAdmin && botPolicy.lastRobotsSnapshot ? (
                <Popconfirm
                  title="确认回滚至上一次 robots.txt 策略？"
                  description="将恢复变更前保存的爬虫分流配置并重新生成 robots.txt。"
                  okText="确认回滚"
                  cancelText="取消"
                  onConfirm={() => void handleRollbackRobots()}
                >
                  <Button
                    size="small"
                    icon={<RollbackOutlined />}
                    loading={rollingBack}
                  >
                    一键回滚策略
                  </Button>
                </Popconfirm>
              ) : null}
              <Button
                size="small"
                icon={<ExportOutlined />}
                href={`${siteBasePath}/robots.txt`}
                target="_blank"
                rel="noopener noreferrer"
              >
                robots.txt
              </Button>
              <Button
                size="small"
                icon={<ExportOutlined />}
                href={`${siteBasePath}/llms.txt`}
                target="_blank"
                rel="noopener noreferrer"
              >
                llms.txt
              </Button>
              <Button
                size="small"
                icon={<ExportOutlined />}
                href={`${siteBasePath}/specs-catalog.json`}
                target="_blank"
                rel="noopener noreferrer"
              >
                specs-catalog.json
              </Button>
            </Space>
          </div>

          <Space size={6} wrap style={{ marginBottom: 12 }}>
            {eightLayer.activeRules.map((rule) => (
              <Tooltip key={rule.id} title={rule.summary}>
                <Tag
                  color={
                    rule.status === "compliant"
                      ? "success"
                      : rule.status === "warning"
                        ? "warning"
                        : "error"
                  }
                  style={{ marginInlineEnd: 0 }}
                >
                  {rule.id} ·{" "}
                  {rule.status === "compliant"
                    ? "合规"
                    : rule.status === "warning"
                      ? "需关注"
                      : "违规"}
                </Tag>
              </Tooltip>
            ))}
            <Tag
              color={botPolicy.lastRobotsSnapshot ? "geekblue" : "default"}
              style={{ marginInlineEnd: 0 }}
            >
              {botPolicy.lastRobotsSnapshot
                ? "已留存变更前 robots.txt 快照"
                : "默认合规基线（无待回滚快照）"}
            </Tag>
          </Space>

          {!isAdmin ? (
            <Alert
              type="info"
              showIcon
              message="租户只读视图：爬虫分流策略开关由系统管理员统一配置"
              style={{ marginBottom: 12 }}
            />
          ) : null}

          <div className="sf-policy-grid">
            {/* 受保护常开检索/引用与 OpenAI 广告通道 */}
            <div className="sf-policy-item is-locked">
              <div className="sf-policy-copy">
                <span className="sf-policy-name">
                  <LockOutlined /> Googlebot
                </span>
                <span className="sf-policy-desc">
                  RULE-2026-001 强制保护：搜索索引与 AI Overviews 常开
                </span>
              </div>
              <Tag color="success" style={{ marginInlineEnd: 0 }}>
                受保护 Allow
              </Tag>
            </div>

            <div className="sf-policy-item is-locked">
              <div className="sf-policy-copy">
                <span className="sf-policy-name">
                  <LockOutlined /> OAI-SearchBot &amp; OAI-AdsBot
                </span>
                <span className="sf-policy-desc">
                  RULE-2026-007 强制保护：ChatGPT 搜索引用与广告检索常开
                </span>
              </div>
              <Tag color="success" style={{ marginInlineEnd: 0 }}>
                受保护 Allow
              </Tag>
            </div>

            {/* 可控 AI 训练爬虫开关 */}
            <div className="sf-policy-item">
              <div className="sf-policy-copy">
                <span className="sf-policy-name">Google-Extended</span>
                <span className="sf-policy-desc">
                  独立控制 Gemini 训练语料授权，不影响 Googlebot 搜索排名
                </span>
              </div>
              <Switch
                checked={botPolicy.allowGoogleExtended}
                disabled={!isAdmin || Boolean(updatingPolicyKey)}
                loading={updatingPolicyKey === "allow_google_extended"}
                checkedChildren="Allow"
                unCheckedChildren="Disallow"
                onChange={(checked) =>
                  void handleToggleBotPolicy("allow_google_extended", {
                    allow_google_extended: checked,
                  })
                }
              />
            </div>

            <div className="sf-policy-item">
              <div className="sf-policy-copy">
                <span className="sf-policy-name">GPTBot</span>
                <span className="sf-policy-desc">
                  独立控制 OpenAI 模型训练抓取，不影响 OAI-SearchBot 引用
                </span>
              </div>
              <Switch
                checked={botPolicy.allowGptBot}
                disabled={!isAdmin || Boolean(updatingPolicyKey)}
                loading={updatingPolicyKey === "allow_gpt_bot"}
                checkedChildren="Allow"
                unCheckedChildren="Disallow"
                onChange={(checked) =>
                  void handleToggleBotPolicy("allow_gpt_bot", {
                    allow_gpt_bot: checked,
                  })
                }
              />
            </div>

            <div className="sf-policy-item">
              <div className="sf-policy-copy">
                <span className="sf-policy-name">ClaudeBot</span>
                <span className="sf-policy-desc">
                  独立控制 Anthropic 模型训练抓取（保留 Claude-SearchBot 检索）
                </span>
              </div>
              <Switch
                checked={botPolicy.allowClaudeBot}
                disabled={!isAdmin || Boolean(updatingPolicyKey)}
                loading={updatingPolicyKey === "allow_claude_bot"}
                checkedChildren="Allow"
                unCheckedChildren="Disallow"
                onChange={(checked) =>
                  void handleToggleBotPolicy("allow_claude_bot", {
                    allow_claude_bot: checked,
                  })
                }
              />
            </div>

            <div className="sf-policy-item">
              <div className="sf-policy-copy">
                <span className="sf-policy-name">CCBot / Bytespider</span>
                <span className="sf-policy-desc">
                  控制通用数据集与字节训练抓取，节省抓取预算
                </span>
              </div>
              <Switch
                checked={botPolicy.allowCcBot && botPolicy.allowBytespider}
                disabled={!isAdmin || Boolean(updatingPolicyKey)}
                loading={updatingPolicyKey === "allow_cc_bytespider"}
                checkedChildren="Allow"
                unCheckedChildren="Disallow"
                onChange={(checked) =>
                  void handleToggleBotPolicy("allow_cc_bytespider", {
                    allow_cc_bot: checked,
                    allow_bytespider: checked,
                  })
                }
              />
            </div>
          </div>
        </Card>

        <Card className="panel-card">
          <div className="sf-an-card-head">
            <div>
              <div className="sf-an-card-title">
                <ClockCircleOutlined style={{ color: "#4f46e5" }} />
                <span>近 48 小时实时爬虫事件日志</span>
              </div>
              <div className="sf-an-card-sub">
                记录真实前台访问与探针拨测返回码、TTFB 与客户端识别
              </div>
            </div>
            <Tag style={{ marginInlineEnd: 0 }}>
              最新 {data.recentBotEvents.length} 条
            </Tag>
          </div>

          <Table<CrawlerEventRecord>
            rowKey={(row, idx) => `${row.at}-${row.bot}-${row.path}-${idx}`}
            size="small"
            columns={eventColumns}
            dataSource={data.recentBotEvents}
            scroll={{ x: 560 }}
            pagination={
              data.recentBotEvents.length > 6
                ? { pageSize: 6, showSizeChanger: false, size: "small" }
                : false
            }
            locale={{
              emptyText: (
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description="近 48 小时暂无爬虫日志，可执行今日探针拨测"
                />
              ),
            }}
          />
        </Card>
      </div>

      {/* 底部行：高频抓取 URL vs 0 抓取预警 + 询盘 AI 归因与周期红线/晋级清单 */}
      <div className="sf-an-two-col">
        <Card className="panel-card">
          <div className="sf-an-card-head">
            <div>
              <div className="sf-an-card-title">
                <GlobalOutlined style={{ color: "#4f46e5" }} />
                <span>高频抓取路径 vs 0 抓取高价值预警</span>
              </div>
              <div className="sf-an-card-sub">
                对比爬虫真实偏好的页面与尚未被触达的高价值商业页面
              </div>
            </div>
            <Button
              size="small"
              onClick={() => onSwitchMaintenanceTab?.("structure")}
            >
              优化内链拓扑
            </Button>
          </div>

          <div className="sf-an-two-col" style={{ gap: 12 }}>
            <div>
              <div
                style={{
                  fontSize: 12.5,
                  fontWeight: 700,
                  marginBottom: 8,
                  color: "#0f172a",
                }}
              >
                高频抓取 URL（Top {data.topCrawledPaths.length}）
              </div>
              {data.topCrawledPaths.length === 0 ? (
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description="尚无抓取记录"
                />
              ) : (
                <ul className="sf-url-list">
                  {data.topCrawledPaths.slice(0, 6).map((item) => (
                    <li key={item.path} className="sf-url-row">
                      <span className="sf-url-path" title={item.path}>
                        {item.path}
                      </span>
                      <Tag color="geekblue" style={{ marginInlineEnd: 0 }}>
                        {item.hits} 次
                      </Tag>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div>
              <div
                style={{
                  fontSize: 12.5,
                  fontWeight: 700,
                  marginBottom: 8,
                  color: "#b91c1c",
                }}
              >
                0 抓取预警页面（{data.zeroCrawlPages.length}）
              </div>
              {data.zeroCrawlPages.length === 0 ? (
                <Alert
                  type="success"
                  showIcon
                  message="全部高价值页面均已被抓取触达"
                />
              ) : (
                <ul className="sf-url-list">
                  {data.zeroCrawlPages.slice(0, 6).map((urlPath) => (
                    <li key={urlPath} className="sf-url-row">
                      <span className="sf-url-path" title={urlPath}>
                        {urlPath}
                      </span>
                      <Tag color="warning" style={{ marginInlineEnd: 0 }}>
                        0 抓取
                      </Tag>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </Card>

        <Card className="panel-card">
          <div className="sf-an-card-head">
            <div>
              <div className="sf-an-card-title">
                <FormOutlined style={{ color: "#d97706" }} />
                <span>询盘 AI 来源归因（ai_source）与阶段门禁</span>
              </div>
              <div className="sf-an-card-sub">
                追踪 ChatGPT / Perplexity / Claude 与搜索引擎带来的有效询盘占比
              </div>
            </div>
          </div>

          {data.inquiryAttribution.bySource.length > 0 ? (
            <>
              <div
                className="sf-attr-bar"
                role="img"
                aria-label="询盘来源分布占比条"
              >
                {data.inquiryAttribution.bySource.map((seg) => (
                  <div
                    key={seg.source}
                    className="sf-attr-segment"
                    style={{
                      inlineSize: `${Math.max(4, Math.round(seg.share * 100))}%`,
                      background:
                        ATTRIBUTION_COLORS[seg.source.toLowerCase()] ?? "#64748b",
                    }}
                    title={`${seg.label}: ${seg.count} 条 (${Math.round(seg.share * 100)}%)`}
                  />
                ))}
              </div>
              <Space size={6} wrap style={{ marginBottom: 14 }}>
                {data.inquiryAttribution.bySource.map((seg) => (
                  <span key={seg.source} className="sf-bot-pill">
                    <span
                      className="sf-chart-legend-swatch"
                      style={{
                        background:
                          ATTRIBUTION_COLORS[seg.source.toLowerCase()] ?? "#64748b",
                      }}
                    />
                    <span>{seg.label}</span>
                    <strong>
                      {seg.count} ({Math.round(seg.share * 100)}%)
                    </strong>
                  </span>
                ))}
              </Space>
            </>
          ) : (
            <div className="muted-text" style={{ fontSize: 12.5, marginBottom: 12 }}>
              暂无带来源归因的询盘记录；前台询盘表单已自动植入 ai_source 隐式归因字段。
            </div>
          )}

          <div className="sf-lifecycle-cols">
            <div className="sf-lifecycle-box is-redline">
              <h4>当前阶段红线禁区（{lifecycle.label}）</h4>
              <ul>
                {lifecycle.forbiddenRedlines.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>

            <div className="sf-lifecycle-box is-grad">
              <h4>下一阶段晋级核验清单</h4>
              <ul>
                {lifecycle.graduationCriteria.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
