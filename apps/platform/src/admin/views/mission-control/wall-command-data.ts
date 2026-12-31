import type {
  CrawlerEventRecord,
  MaintenanceCopilotStateResponse,
  MaintenanceDrawerModule,
  MaintenanceSpecialistId,
  OperationsWallOrder,
  SiteAnalyticsDashboardResponse,
  SiteHistoryEvent,
  SiteLifecycleDayPoint,
  SpecialistAgentState,
} from "@siteforge/contracts";
import type { TodayIssueItem } from "./MissionControlTypes";
import { wallIssueText, type WallFacts } from "./wall-summary";

/** 值守大屏六大专员板块键（排除管理员专属自运营抽屉）。 */
export type WallModuleKey = Exclude<MaintenanceDrawerModule, "self-operate">;

/** 中央 AI 专员协同环的单个节点配置。 */
export interface WallRingAgent {
  key: WallModuleKey;
  label: string;
  fullTitle: string;
  roleName: string;
  color: string;
  side: "left" | "right";
  slot: 0 | 1 | 2;
  angle: number;
  yFrac: number;
  marketName: string;
  dir: 1 | -1;
  specialistId: MaintenanceSpecialistId;
}

/** 左侧玻璃翼「AI 实时思考与决策链」单步条目。 */
export interface AgentReasoningStep {
  tag: string;
  time: string;
  color: string;
  text: string;
  highlight?: string;
}

/** 当前聚焦专员的完整实时思考链与顶部脉冲文案。 */
export interface AgentReasoningResult {
  agent: WallRingAgent;
  specialistName: string;
  pulseText: string;
  phaseLabel: string;
  steps: [AgentReasoningStep, AgentReasoningStep, AgentReasoningStep];
}

/** 右上玻璃翼「AI 搜索引擎摄入雷达」单行指标。 */
export interface CrawlerRadarRow {
  id: string;
  name: string;
  hits: number;
  ratio: number;
  color: string;
  statusText: string;
}

/** 爬虫摄入雷达聚合结果。 */
export interface CrawlerRadarSummary {
  totalHits: number;
  collected: boolean;
  rows: readonly CrawlerRadarRow[];
}

/** 右下玻璃翼「AI 盯防高价值落地页」单项记录。 */
export interface ControlledPageItem {
  id: string;
  name: string;
  subtitle: string;
  badge: string;
  tone: "mint" | "coral" | "gold" | "violet";
  moduleKey: WallModuleKey;
  path?: string;
}

/** 3D 地球仪单来源信道信标（映射真实访问、爬虫与询盘来源，绝不虚构城市）。 */
export interface GlobalMarketNode {
  id: string;
  name: string;
  roleTag: string;
  lat: number;
  lon: number;
  dx: number;
  dy: number;
  color: string;
  moduleKey: WallModuleKey;
  visits: number | null;
  statLabel: string;
  alert: boolean;
  tooltip: string;
}

/** 地球仪 6 路真实来源信道汇总（访问 + 爬虫 + 询盘/健康状态）。 */
export interface GlobalMarketSummary {
  totalVisits: number | null;
  isStandby: boolean;
  distributionNote: string;
  nodes: readonly GlobalMarketNode[];
}

/** 全景走势图可选时间窗口。 */
export type CommandTrendRange = 7 | 30 | 90;

/** 全景走势图单个绘制点（90 天窗口按桶合并，保障 SVG 清晰可读）。 */
export interface CommandTrendPoint {
  date: string;
  endDate: string;
  label: string;
  visits: number;
  crawls: number;
  inquiries: number;
  aiInquiries: number;
  trafficCollected: boolean;
  daysMerged: number;
}

/** 全景走势图可点击的因果事件信标（融合站点历史事件与爬虫首访）。 */
export interface CommandCausalEvent {
  id: string;
  idx: number;
  date: string;
  tag: string;
  color: string;
  label: string;
  desc: string;
  impact: string;
  source: "history" | "crawler_first_seen";
}

/** 7 日透明线性趋势推演载荷（样本不足 4 个有效采集日或全零信号时为 null）。 */
export interface CommandForecast {
  forecastVisits: readonly number[];
  forecastCrawls: readonly number[];
  deltaPct: number;
  basisDays: number;
  points: ReadonlyArray<{
    label: string;
    visits: number;
    crawls: number;
  }>;
}

/** 下方全景趋势图与因果轨完整数据结构。 */
export interface CommandTrendSeries {
  range: CommandTrendRange;
  title: string;
  takeaway: string;
  points: readonly CommandTrendPoint[];
  events: readonly CommandCausalEvent[];
  forecast: CommandForecast | null;
  hasSignal: boolean;
  hasCollectedTraffic: boolean;
  hasInquiries: boolean;
  maxTraffic: number;
  maxInquiries: number;
  accelStartIdx: number | null;
  accelLabel: string | null;
}

/** `buildAgentReasoning` 的输入上下文。 */
export interface BuildAgentReasoningInput {
  specialists: readonly SpecialistAgentState[];
  issues: readonly TodayIssueItem[];
  orders: readonly OperationsWallOrder[];
  activities: readonly MaintenanceCopilotStateResponse["activities"][number][];
  facts: WallFacts;
  analytics?: SiteAnalyticsDashboardResponse;
  focus?: TodayIssueItem;
}

/** 外圈 6 位 AI 专员协同环节点定义，与左右两侧专员卡片精确对应。 */
export const WALL_RING_AGENTS: readonly WallRingAgent[] = [
  {
    key: "analytics",
    label: "数据转化",
    fullTitle: "站点数据看板",
    roleName: "数据与转化监测员",
    color: "#59A5F5",
    side: "left",
    slot: 0,
    angle: Math.PI + 0.6,
    yFrac: 0.18,
    marketName: "东京",
    dir: 1,
    specialistId: "bot",
  },
  {
    key: "studio",
    label: "视觉改版",
    fullTitle: "长期对话与选区改版",
    roleName: "网页视觉设计师",
    color: "#A78BFA",
    side: "left",
    slot: 1,
    angle: Math.PI,
    yFrac: 0.5,
    marketName: "新德里",
    dir: 1,
    specialistId: "design",
  },
  {
    key: "seo-geo",
    label: "SEO/GEO",
    fullTitle: "SEO/GEO 优化",
    roleName: "SEO/GEO 巡检员",
    color: "#F87171",
    side: "left",
    slot: 2,
    angle: Math.PI - 0.6,
    yFrac: 0.82,
    marketName: "新加坡",
    dir: -1,
    specialistId: "seo",
  },
  {
    key: "structure",
    label: "站点结构",
    fullTitle: "网站结构优化",
    roleName: "站内结构架构师",
    color: "#42D3F2",
    side: "right",
    slot: 0,
    angle: -0.6,
    yFrac: 0.18,
    marketName: "迪拜",
    dir: -1,
    specialistId: "struct",
  },
  {
    key: "articles",
    label: "文章主笔",
    fullTitle: "文章发布",
    roleName: "内容与 FAQ 主笔",
    color: "#F5BF56",
    side: "right",
    slot: 1,
    angle: 0,
    yFrac: 0.5,
    marketName: "悉尼",
    dir: 1,
    specialistId: "writer",
  },
  {
    key: "flywheel",
    label: "爬虫飞轮",
    fullTitle: "巡检与 FAQ 飞轮",
    roleName: "流量与爬虫守门员",
    color: "#52E8C0",
    side: "right",
    slot: 2,
    angle: 0.6,
    yFrac: 0.82,
    marketName: "莫斯科",
    dir: 1,
    specialistId: "bot",
  },
] as const;

/** 按板块键快速索引外圈专员节点。 */
export const WALL_RING_AGENT_MAP: Readonly<Record<WallModuleKey, WallRingAgent>> = {
  analytics: WALL_RING_AGENTS[0],
  studio: WALL_RING_AGENTS[1],
  "seo-geo": WALL_RING_AGENTS[2],
  structure: WALL_RING_AGENTS[3],
  articles: WALL_RING_AGENTS[4],
  flywheel: WALL_RING_AGENTS[5],
};

/** 获取指定板块对应的 AI 协同环节点配置。 */
export function getRingAgent(moduleKey: WallModuleKey): WallRingAgent {
  return WALL_RING_AGENT_MAP[moduleKey];
}

const ORDER_STATUS_LABEL: Record<OperationsWallOrder["status"], string> = {
  queued: "排队中",
  running: "执行中",
  done: "已完成",
  review: "待审核",
  manual: "待复核",
  failed: "执行失败",
};

const MODULE_STEP1_TAG: Record<WallModuleKey, string> = {
  analytics: "询盘归因",
  studio: "页面巡查",
  "seo-geo": "巡检捕获",
  structure: "拓扑扫描",
  articles: "选题洞察",
  flywheel: "爬虫雷达",
};

/** 将 ISO 时间戳格式化为紧凑的时分或相对时长标签。 */
function formatCompactTime(iso: string | undefined, referenceIso?: string): string {
  if (!iso) return "实时";
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return "实时";
  const refTs = referenceIso ? Date.parse(referenceIso) : Date.now();
  const diffMin = Math.round(((Number.isNaN(refTs) ? Date.now() : refTs) - ts) / 60_000);
  if (diffMin >= 0 && diffMin < 2) return "刚刚";
  if (diffMin >= 2 && diffMin < 60) return `${diffMin}分钟前`;
  if (diffMin >= 60 && diffMin < 24 * 60) return `${Math.floor(diffMin / 60)}小时前`;
  return iso.slice(5, 10).replace("-", "/");
}

/** 截断过长文本以适配玻璃侧翼两行高密度布局。 */
function trimSentence(text: string, maxLen = 54): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1)}…`;
}

/** 按模块匹配最相关的 AI 专员状态对象。 */
function findSpecialistForModule(
  moduleKey: WallModuleKey,
  specialists: readonly SpecialistAgentState[],
  agent: WallRingAgent,
): SpecialistAgentState | undefined {
  const direct = specialists.find(
    (s) =>
      s.targetModule === moduleKey ||
      (moduleKey === "flywheel" && s.targetModule === "self-operate"),
  );
  if (direct) return direct;
  return specialists.find((s) => s.id === agent.specialistId);
}

/** 针对无待办模块构建诚实的实况监测文案。 */
function buildStandbyFacts(moduleKey: WallModuleKey, facts: WallFacts): {
  sense: string;
  verify: string;
  advice: string;
  pulse: string;
} {
  const { latest, score, passed, layers, pages, orphanPages, depth } = facts;
  switch (moduleKey) {
    case "analytics": {
      const topSource = facts.inquirySources[0];
      const visitsText =
        latest.visits == null
          ? "近 30 天访问日志尚未采集，持续监测表单与入口可达性。"
          : `近 30 天记录 ${latest.visits.toLocaleString("zh-CN")} 次真人访问，入库 ${latest.inquiries ?? 0} 条询盘。`;
      const verifyText = topSource
        ? `当前主渠道为 ${topSource.label}（${topSource.count} 条），其中 AI 归因 ${latest.aiInquiries ?? 0} 条。`
        : latest.inquiries === 0 || latest.inquiries == null
          ? `全站 ${pages} 页已完成询盘链路巡查，暂未产生待跟进商机。`
          : `累计入库 ${facts.totalInquiries ?? latest.inquiries} 条询盘，均已纳入归因追踪。`;
      return {
        sense: visitsText,
        verify: verifyText,
        advice: latest.visits == null
          ? "核对站点上线状态与遥测回传配置，采集后自动生成转化归因。"
          : "持续追踪高意向落地页与询盘跟进时效，保持零超时积压。",
        pulse: latest.visits == null
          ? "数据与转化监测员值守中 · 等待访问日志采集"
          : `数据与转化监测员联动中 · 近 30 天 ${latest.visits.toLocaleString("zh-CN")} 次访问 / ${latest.inquiries ?? 0} 条询盘`,
      };
    }
    case "studio": {
      const release = facts.releaseLabel || (facts.online ? "当前线上版" : "待首次发布");
      return {
        sense: facts.draft
          ? `检测到 1 份页面改版候选稿待审，线上当前运行 ${release}。`
          : facts.online
            ? `站点 ${release} 稳定运行，全站 ${pages} 页已完成桌面与移动端布局校验。`
            : `站点尚未正式上线，当前共编译 ${pages} 页待核验。`,
        verify: `八层技术体检 ${score} 分，已发布版本 ${facts.releases} 次${facts.responseMs != null ? `，平均首字节 ${facts.responseMs}ms` : ""}。`,
        advice: facts.draft
          ? "进入选区改版对比候选稿与线上版差异，确认无误后发布上线。"
          : "当前无待验收改版草稿，可随时发起首屏或详情页转化优化。",
        pulse: facts.draft
          ? "网页视觉设计师联动中 · 存在改版候选稿等待审阅"
          : `网页视觉设计师值守中 · ${release} 共 ${pages} 页运行稳定`,
      };
    }
    case "seo-geo": {
      const weak = facts.weakest
        ? `最弱层级 ${facts.weakest.layer} ${facts.weakest.name}（${facts.weakest.score} 分）。`
        : "全部检测层级均已完成基线扫描。";
      const gateText = layers > 0 ? `${passed}/${layers} 层通过门禁` : "待生成分层体检";
      return {
        sense: `八层 SEO/GEO 综合评分 ${score} 分，${gateText}。`,
        verify: `${weak}当前必改 ${facts.blockers} 项，关注提醒 ${facts.warnings} 项。`,
        advice: facts.searchConnected
          ? "继续保持周期审计，结合搜索后台监控核心词索引覆盖。"
          : "当前无高优阻断，建议接入搜索后台以交叉核验真实收录。",
        pulse: `SEO/GEO 巡检员值守中 · ${score} 分（${gateText}）`,
      };
    }
    case "structure": {
      const noTraffic =
        facts.noTrafficPages != null ? `，其中 ${facts.noTrafficPages} 页近 30 天尚无访问` : "";
      return {
        sense: `全站拓扑共 ${pages} 页，最大点击深度 ${depth} 跳，孤立页 ${orphanPages} 个${noTraffic}。`,
        verify: `多语种覆盖 ${facts.languages.length || 1} 种语言，核心分类与产品页保持互链校验。`,
        advice: orphanPages > 0
          ? "建议从核心分类页向孤立子页补充锚文本入口，提升爬虫抓取深度。"
          : "站内路径结构健康，保持新品上架时的分类回链规范即可。",
        pulse: `站内结构架构师值守中 · ${pages} 页拓扑可达（最深 ${depth} 跳）`,
      };
    }
    case "articles": {
      const published = facts.articles ?? 0;
      const drafts = facts.articleDrafts ?? 0;
      return {
        sense: `当前在册已发布文章 ${published} 篇${drafts > 0 ? `，另有 ${drafts} 篇草稿待审` : ""}。`,
        verify: facts.products != null
          ? `围绕在册 ${facts.products} 款核心产品沉淀技术选型与工况对照知识。`
          : `已按 ${facts.languages.join(" / ").toUpperCase() || "多语种"} 规范建立内容资产库。`,
        advice: drafts > 0
          ? "复核待审文章中的技术规格与原件锚点，确认后安排发布。"
          : published === 0
            ? "建议围绕主打型号规划首篇深度选型指南，增强 AI 搜索引文权重。"
            : "内容资产运转平稳，可结合买家高频追问规划下一篇技术指南。",
        pulse: drafts > 0
          ? `内容与 FAQ 主笔联动中 · ${drafts} 篇行业文章草稿待审核`
          : `内容与 FAQ 主笔值守中 · 已发布 ${published} 篇技术文章`,
      };
    }
    case "flywheel": {
      const crawlsText =
        latest.crawls == null
          ? "近 30 天爬虫日志尚未采集"
          : `近 30 天捕获 ${latest.crawls.toLocaleString("zh-CN")} 次搜索与 AI 爬虫访问`;
      return {
        sense: `${crawlsText}，线上定时巡检状态：${facts.check}。`,
        verify: `${facts.responseMs != null ? `平均响应 ${facts.responseMs}ms，` : ""}待审买家 FAQ 草案 ${facts.pendingFaqs ?? 0} 条。`,
        advice: (facts.pendingFaqs ?? 0) > 0
          ? "审核沉淀自买家询盘的 FAQ 草案，发布后同步增强 GEO 问答引用。"
          : "站点运行与爬虫守门策略平稳，持续 7×24 监听状态码与新问答。",
        pulse: `流量与爬虫守门员值守中 · 巡检${facts.check}${latest.crawls != null ? ` · 抓取 ${latest.crawls.toLocaleString("zh-CN")} 次` : ""}`,
      };
    }
  }
}

/** 基于真实专员状态、待办事项、派单回执、动态日志与站点事实生成当前板块的 3 步 AI 实时思考链。 */
export function buildAgentReasoning(
  moduleKey: WallModuleKey,
  input: BuildAgentReasoningInput,
): AgentReasoningResult {
  const agent = getRingAgent(moduleKey);
  const { specialists, issues, orders, activities, facts, analytics, focus } = input;
  const specialist = findSpecialistForModule(moduleKey, specialists, agent);
  const specialistName = specialist?.name || agent.roleName;
  const refTime = analytics?.generatedAt;

  const moduleIssues = issues.filter(
    (item) =>
      item.kanbanColumn !== "done" &&
      (item.targetModule === moduleKey ||
        (moduleKey === "flywheel" && item.targetModule === "self-operate")),
  );
  const focusedMatch =
    focus &&
    focus.kanbanColumn !== "done" &&
    (focus.targetModule === moduleKey ||
      (moduleKey === "flywheel" && focus.targetModule === "self-operate"))
      ? focus
      : undefined;
  const primaryIssue = focusedMatch ?? moduleIssues[0];
  const latestOrder = orders.find((o) => o.module === moduleKey);
  const latestActivity = activities.find(
    (act) =>
      (specialist && act.specialistId === specialist.id) ||
      act.specialistId === agent.specialistId,
  );
  const standby = buildStandbyFacts(moduleKey, facts);

  let step1: AgentReasoningStep;
  if (latestOrder && (latestOrder.status === "running" || latestOrder.status === "queued")) {
    step1 = {
      tag: "派单执行",
      time: formatCompactTime(latestOrder.at, refTime),
      color: "#52E8C0",
      highlight: ORDER_STATUS_LABEL[latestOrder.status],
      text: trimSentence(latestOrder.cardSummary || latestOrder.summary),
    };
  } else if (primaryIssue) {
    const issueText = wallIssueText(primaryIssue, facts);
    step1 = {
      tag: MODULE_STEP1_TAG[moduleKey],
      time: primaryIssue.kanbanColumn === "critical" ? "高优" : "已发现",
      color: primaryIssue.kanbanColumn === "critical" ? "#F87171" : agent.color,
      highlight: issueText.label,
      text: trimSentence(issueText.why),
    };
  } else if (specialist?.evidence[0]) {
    step1 = {
      tag: MODULE_STEP1_TAG[moduleKey],
      time: "实时",
      color: agent.color,
      highlight: specialist.statusLabel,
      text: trimSentence(specialist.evidence[0]),
    };
  } else {
    step1 = {
      tag: MODULE_STEP1_TAG[moduleKey],
      time: "实时",
      color: agent.color,
      text: trimSentence(standby.sense),
    };
  }

  let step2: AgentReasoningStep;
  if (latestActivity) {
    step2 = {
      tag: "事实核验",
      time: formatCompactTime(latestActivity.at, refTime),
      color: "#59A5F5",
      text: trimSentence(latestActivity.text),
    };
  } else if (specialist?.evidence[1]) {
    step2 = {
      tag: "核验依据",
      time: specialist.metricText || "已核对",
      color: "#59A5F5",
      text: trimSentence(specialist.evidence[1]),
    };
  } else {
    step2 = {
      tag: "数据核验",
      time: facts.latest.collectedDays > 0 ? `近 ${facts.latest.days} 天` : "实况",
      color: "#59A5F5",
      text: trimSentence(standby.verify),
    };
  }

  let step3: AgentReasoningStep;
  if (latestOrder && (latestOrder.status === "review" || latestOrder.status === "manual")) {
    step3 = {
      tag: ORDER_STATUS_LABEL[latestOrder.status],
      time: formatCompactTime(latestOrder.at, refTime),
      color: "#F5BF56",
      highlight: "等待确认",
      text: trimSentence(latestOrder.cardSummary || latestOrder.summary),
    };
  } else if (primaryIssue) {
    const issueText = wallIssueText(primaryIssue, facts);
    step3 = {
      tag: primaryIssue.kanbanColumn === "approval" ? "待审拍板" : "决策建议",
      time: primaryIssue.actionLabel || "待处理",
      color: "#52E8C0",
      text: trimSentence(issueText.how),
    };
  } else if (specialist?.recommendedActionLabel) {
    step3 = {
      tag: "值守建议",
      time: "就绪",
      color: "#52E8C0",
      text: trimSentence(`${specialist.recommendedActionLabel} · ${standby.advice}`),
    };
  } else {
    step3 = {
      tag: "值守正常",
      time: "平稳",
      color: "#52E8C0",
      text: trimSentence(standby.advice),
    };
  }

  const pulseText = primaryIssue
    ? `${specialistName}联动中 · ${wallIssueText(primaryIssue, facts).label}`
    : latestOrder && (latestOrder.status === "running" || latestOrder.status === "queued")
      ? `${specialistName}${ORDER_STATUS_LABEL[latestOrder.status]} · ${trimSentence(latestOrder.summary, 28)}`
      : standby.pulse;

  const phaseLabel =
    latestOrder && (latestOrder.status === "running" || latestOrder.status === "queued")
      ? "SYNC · 执行中"
      : moduleIssues.length > 0
        ? `LIVE · ${moduleIssues.length} 项待办`
        : "LIVE · 3/3";

  return {
    agent,
    specialistName,
    pulseText,
    phaseLabel,
    steps: [step1, step2, step3],
  };
}

interface BotDisplayMeta {
  id: string;
  name: string;
  color: string;
}

/** 将真实爬虫 UA 标识归一化为紧凑的雷达展示名称与语义色。 */
function normalizeBotDisplay(rawBot: string): BotDisplayMeta {
  const lower = rawBot.toLowerCase();
  if (lower.includes("google")) return { id: "googlebot", name: "Googlebot", color: "#59A5F5" };
  if (lower.includes("oai-search")) return { id: "oai-search", name: "OAI-Search", color: "#B494FF" };
  if (lower.includes("chatgpt-user") || lower.includes("oai-ads")) {
    return { id: "chatgpt-user", name: "ChatGPT-User", color: "#C2A8FF" };
  }
  if (lower.includes("perplexity")) return { id: "perplexity", name: "Perplexity", color: "#52E8C0" };
  if (lower.includes("claude")) return { id: "claudebot", name: "ClaudeBot", color: "#42D3F2" };
  if (lower.includes("bing")) return { id: "bingbot", name: "Bingbot", color: "#67AEF8" };
  if (lower.includes("gptbot")) return { id: "gptbot", name: "GPTBot", color: "#A78BFA" };
  if (lower.includes("yandex")) return { id: "yandex", name: "YandexBot", color: "#F5BF56" };
  return {
    id: lower.replace(/[^a-z0-9]+/g, "-") || "other-bot",
    name: rawBot.length > 13 ? `${rawBot.slice(0, 12)}…` : rawBot,
    color: "#67AEF8",
  };
}

const DEFAULT_WATCH_BOTS: readonly BotDisplayMeta[] = [
  { id: "googlebot", name: "Googlebot", color: "#59A5F5" },
  { id: "oai-search", name: "OAI-Search", color: "#B494FF" },
  { id: "perplexity", name: "Perplexity", color: "#52E8C0" },
  { id: "claudebot", name: "ClaudeBot", color: "#42D3F2" },
];

/** 从真实每日爬虫桶与实时爬虫事件中提取前 4 项引擎摄入排行；零抓取时如实返回 0/待采集。 */
export function buildCrawlerRadar(analytics: SiteAnalyticsDashboardResponse): CrawlerRadarSummary {
  const recentBuckets = analytics.dailyCrawlers.slice(-30);
  const collected =
    analytics.dataSources.telemetry.collected ||
    recentBuckets.some((b) => b.totalHits > 0 || b.botHits > 0) ||
    analytics.recentBotEvents.some((ev) => ev.tier !== "human");
  const agg = new Map<string, { meta: BotDisplayMeta; hits: number }>();

  const addHits = (meta: BotDisplayMeta, count: number) => {
    if (count <= 0) return;
    const prev = agg.get(meta.id);
    if (prev) prev.hits += count;
    else agg.set(meta.id, { meta, hits: count });
  };

  let totalBotHits = 0;
  for (const bucket of recentBuckets) {
    totalBotHits += bucket.botHits;
    for (const [botName, count] of Object.entries(bucket.byBot ?? {})) {
      if (!count || botName.toLowerCase() === "human") continue;
      addHits(normalizeBotDisplay(botName), count);
    }
  }

  if (agg.size === 0 && analytics.recentBotEvents.length > 0) {
    for (const ev of analytics.recentBotEvents) {
      if (ev.tier === "human") continue;
      addHits(normalizeBotDisplay(ev.bot), 1);
    }
    if (totalBotHits === 0) {
      totalBotHits = Array.from(agg.values()).reduce((sum, item) => sum + item.hits, 0);
    }
  }

  if (agg.size === 0 && totalBotHits > 0) {
    const searchHits = recentBuckets.reduce((sum, b) => sum + b.searchCitationHits, 0);
    const liveHits = recentBuckets.reduce((sum, b) => sum + b.openaiLiveAdsHits, 0);
    const trainHits = recentBuckets.reduce((sum, b) => sum + b.aiTrainingHits, 0);
    const otherHits = Math.max(0, totalBotHits - searchHits - liveHits - trainHits);
    if (searchHits > 0) addHits({ id: "search_citation", name: "搜索引用", color: "#59A5F5" }, searchHits);
    if (liveHits > 0) addHits({ id: "openai_live", name: "OAI 实时", color: "#B494FF" }, liveHits);
    if (trainHits > 0) addHits({ id: "ai_training", name: "AI 训练", color: "#52E8C0" }, trainHits);
    if (otherHits > 0) addHits({ id: "other_bot", name: "其他爬虫", color: "#42D3F2" }, otherHits);
  }

  if (agg.size === 0) {
    const statusText = collected ? "0" : "待采集";
    return {
      totalHits: 0,
      collected,
      rows: DEFAULT_WATCH_BOTS.map((meta) => ({
        id: meta.id,
        name: meta.name,
        hits: 0,
        ratio: 0,
        color: meta.color,
        statusText,
      })),
    };
  }

  const sorted = Array.from(agg.values())
    .sort((a, b) => b.hits - a.hits)
    .slice(0, 4);
  const maxHits = Math.max(1, sorted[0]?.hits ?? 1);
  const resolvedTotal = Math.max(
    totalBotHits,
    Array.from(agg.values()).reduce((sum, item) => sum + item.hits, 0),
  );

  return {
    totalHits: resolvedTotal,
    collected: true,
    rows: sorted.map(({ meta, hits }) => ({
      id: meta.id,
      name: meta.name,
      hits,
      ratio: Math.min(1, Math.max(0.08, hits / maxHits)),
      color: meta.color,
      statusText: hits.toLocaleString("zh-CN"),
    })),
  };
}

/** 根据被抓取路径语义推断最相关的运维专员模块。 */
function inferModuleFromPath(path: string): WallModuleKey {
  const lower = path.toLowerCase();
  if (lower.includes("contact") || lower.includes("inquiry") || lower.includes("rfq")) return "analytics";
  if (lower.includes("article") || lower.includes("blog") || lower.includes("guide")) return "articles";
  if (lower.includes("faq") || lower.includes("llms") || lower.includes("robots")) return "flywheel";
  if (lower.includes("product") || lower.includes("spec") || lower.includes("catalog")) return "seo-geo";
  if (lower === "/" || /^\/[a-z]{2}(-[a-z]{2})?\/?$/i.test(lower)) return "studio";
  return "structure";
}

/** 格式化展示路径，避免过长 URL 撑破右侧监测列表。 */
function formatDisplayPath(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length <= 24) return trimmed;
  const parts = trimmed.split("/").filter(Boolean);
  if (parts.length >= 2) {
    const tail = `/${parts[parts.length - 1]}`;
    return tail.length <= 24 ? `…${tail}` : `…${tail.slice(0, 22)}…`;
  }
  return `${trimmed.slice(0, 23)}…`;
}

/** 汇集真实高抓取路径、热门询盘产品、阻断页、孤立页与待审草稿，生成最多 4 个盯防落地页。 */
export function buildControlledPages(
  analytics: SiteAnalyticsDashboardResponse,
  facts: WallFacts,
  issues: readonly TodayIssueItem[],
): readonly ControlledPageItem[] {
  const items: ControlledPageItem[] = [];
  const seenKeys = new Set<string>();

  const pushItem = (item: ControlledPageItem) => {
    if (items.length >= 4) return;
    const dedupeKey = item.path ? `path:${item.path}` : `mod:${item.moduleKey}`;
    if (seenKeys.has(dedupeKey)) return;
    seenKeys.add(dedupeKey);
    items.push(item);
  };

  // 1. 优先纳入真实询盘最高的产品或询盘转化页
  const topProduct = facts.inquiryProducts[0];
  if (topProduct) {
    pushItem({
      id: "page-top-product",
      name: trimSentence(topProduct.name, 16),
      subtitle: facts.latest.aiInquiries
        ? `AI 归因 ${facts.latest.aiInquiries} 条 · 近 30 天热询`
        : "近 30 天高频询盘产品",
      badge: `${topProduct.count} 询盘`,
      tone: "mint",
      moduleKey: "analytics",
    });
  } else if (facts.latest.inquiries != null && facts.latest.inquiries > 0) {
    pushItem({
      id: "page-inquiry-entry",
      name: "询盘转化入口 /contact",
      subtitle: `近 30 天入库 · AI 来源 ${facts.latest.aiInquiries ?? 0} 条`,
      badge: `${facts.latest.inquiries} 询盘`,
      tone: "mint",
      moduleKey: "analytics",
      path: "/contact",
    });
  }

  // 2. 纳入真实 SEO/GEO 阻断页面或最弱项
  const seoBlockerProbe = analytics.eightLayer.probes.find((p) => p.status === "fail");
  const seoIssue = issues.find((i) => i.kanbanColumn !== "done" && i.targetModule === "seo-geo");
  if (facts.blockers > 0 || seoBlockerProbe || seoIssue) {
    const targetPath = seoBlockerProbe?.urlOrFile || seoIssue?.targetLabel;
    pushItem({
      id: "page-seo-blocker",
      name: targetPath ? formatDisplayPath(targetPath) : "SEO/GEO 核心落地页",
      subtitle: seoBlockerProbe
        ? trimSentence(seoBlockerProbe.title, 18)
        : facts.weakest
          ? `${facts.weakest.layer} ${facts.weakest.name} · ${facts.weakest.score} 分`
          : "存在待修技术项",
      badge: facts.blockers > 0 ? `${facts.blockers} 项必改` : "待优化",
      tone: "coral",
      moduleKey: "seo-geo",
      path: targetPath,
    });
  }

  // 3. 纳入真实高抓取路径（避开重复模块）
  for (const crawled of analytics.topCrawledPaths) {
    if (items.length >= 4) break;
    const mod = inferModuleFromPath(crawled.path);
    if (items.some((existing) => existing.moduleKey === mod)) continue;
    const mainBot = crawled.bots[0] ? normalizeBotDisplay(crawled.bots[0]).name : "多引擎";
    pushItem({
      id: `page-crawled-${crawled.path}`,
      name: formatDisplayPath(crawled.path),
      subtitle: `${mainBot} · 近期高频抓取`,
      badge: `${crawled.hits} 次抓取`,
      tone: mod === "articles" ? "gold" : mod === "studio" ? "violet" : "mint",
      moduleKey: mod,
      path: crawled.path,
    });
  }

  // 4. 纳入待审文章草稿或孤立页或改版候选稿
  if ((facts.articleDrafts ?? 0) > 0) {
    pushItem({
      id: "page-article-drafts",
      name: "行业选型文章草稿",
      subtitle: `已发布 ${facts.articles ?? 0} 篇 · 待审核上线`,
      badge: `${facts.articleDrafts} 篇待审`,
      tone: "gold",
      moduleKey: "articles",
    });
  }

  if (facts.draft) {
    pushItem({
      id: "page-studio-draft",
      name: "首页改版候选稿",
      subtitle: facts.operations?.review
        ? `候选取验评分 ${facts.operations.review.score} 分`
        : "待对比线上版后发布",
      badge: facts.operations?.review ? `候选 ${facts.operations.review.score}分` : "候选待审",
      tone: "violet",
      moduleKey: "studio",
    });
  }

  if (facts.orphanPages > 0) {
    const firstOrphan = analytics.structure.orphanPages[0];
    pushItem({
      id: "page-orphan-struct",
      name: firstOrphan ? formatDisplayPath(firstOrphan) : "站内孤立子页面",
      subtitle: `全站 ${facts.pages} 页 · 缺分类入链`,
      badge: `${facts.orphanPages} 孤立页`,
      tone: "gold",
      moduleKey: "structure",
      path: firstOrphan,
    });
  }

  // 5. 冷启动兜底：以真实结构/体检/内容资产填满至最多 4 项（不虚构访问数据）
  if (items.length < 4 && !items.some((i) => i.moduleKey === "studio")) {
    pushItem({
      id: "page-home-live",
      name: "站点首页入口",
      subtitle: facts.online
        ? `${facts.releaseLabel || "已上线"} · 共 ${facts.pages} 页`
        : `待正式上线 · 共 ${facts.pages} 页`,
      badge: facts.online ? "在线运行" : "待发布",
      tone: "violet",
      moduleKey: "studio",
    });
  }
  if (items.length < 4 && !items.some((i) => i.moduleKey === "seo-geo")) {
    pushItem({
      id: "page-health-audit",
      name: "八层 SEO/GEO 体检",
      subtitle: facts.weakest
        ? `最弱 ${facts.weakest.layer} · ${facts.weakest.score} 分`
        : `${facts.passed}/${facts.layers} 层门禁通过`,
      badge: `${facts.score} 分`,
      tone: facts.score >= 85 ? "mint" : "gold",
      moduleKey: "seo-geo",
    });
  }
  if (items.length < 4 && !items.some((i) => i.moduleKey === "articles")) {
    pushItem({
      id: "page-articles-hub",
      name: "技术文章与选型指南",
      subtitle: facts.products != null ? `覆盖 ${facts.products} 款在册产品` : "多语种知识资产库",
      badge: `${facts.articles ?? 0} 篇已发`,
      tone: "gold",
      moduleKey: "articles",
    });
  }
  if (items.length < 4 && !items.some((i) => i.moduleKey === "flywheel")) {
    pushItem({
      id: "page-flywheel-hub",
      name: "巡检与 FAQ 飞轮",
      subtitle: `线上巡检：${facts.check}`,
      badge: (facts.pendingFaqs ?? 0) > 0 ? `${facts.pendingFaqs} 条待审` : "实时守护",
      tone: facts.check === "异常" ? "coral" : "mint",
      moduleKey: "flywheel",
    });
  }

  return items.slice(0, 4);
}

interface SourceOrbitSlot {
  lat: number;
  lon: number;
  dx: number;
  dy: number;
}

/** 地球可视半球上 6 个防重叠固定轨道槽位，仅用于承载真实来源节点，不代表虚假城市归属。 */
const SOURCE_ORBIT_SLOTS: readonly SourceOrbitSlot[] = [
  { lat: 36.5, lon: 141.0, dx: 48, dy: -30 }, // 右上：真人访客
  { lat: 55.5, lon: 38.0, dx: -30, dy: -26 }, // 左上：Top 1 爬虫
  { lat: 24.5, lon: 54.0, dx: -52, dy: -2 },  // 左中：Top 2 爬虫
  { lat: 24.0, lon: 78.0, dx: -38, dy: 42 },  // 左下：Top 3 爬虫
  { lat: 1.5, lon: 103.5, dx: -30, dy: 38 },  // 下中：Top 询盘来源或 Top 4 爬虫
  { lat: -33.0, lon: 150.0, dx: 38, dy: 12 }, // 右下：AI 询盘归因或技术状态
];

/** 按爬虫引擎语义匹配对应的运维联动模块。 */
function moduleForCrawlerId(botId: string): WallModuleKey {
  if (botId.includes("oai") || botId.includes("chatgpt") || botId.includes("gpt")) return "seo-geo";
  if (botId.includes("perplexity") || botId.includes("claude")) return "articles";
  return "flywheel";
}

/** 将地球仪上的 6 个节点严格映射到真实真人访问、真实爬虫引擎与真实询盘来源，绝不按权重编造城市数字。 */
export function buildGlobalMarketNodes(
  facts: WallFacts,
  analytics: SiteAnalyticsDashboardResponse,
  _demo: boolean,
): GlobalMarketSummary {
  const totalVisits = facts.latest.visits;
  const radar = buildCrawlerRadar(analytics);
  const hasAnySignal =
    (totalVisits !== null && totalVisits > 0) ||
    radar.totalHits > 0 ||
    (facts.latest.inquiries !== null && facts.latest.inquiries > 0);
  const standbyStat = totalVisits === null && !radar.collected ? "待采集" : "0 次";

  const nodes: GlobalMarketNode[] = [];

  // 槽位 0：近 30 天真实真人访客
  const visitCount = totalVisits !== null && totalVisits > 0 ? totalVisits : null;
  nodes.push({
    id: "source-human-visits",
    name: "真人访客",
    roleTag: visitCount ? "实测访问" : "待采集",
    ...SOURCE_ORBIT_SLOTS[0],
    color: "#5B9CF0",
    moduleKey: "analytics",
    visits: visitCount,
    statLabel: totalVisits === null ? "待采集" : `${totalVisits.toLocaleString("zh-CN")} 次`,
    alert: false,
    tooltip:
      totalVisits === null
        ? "近 30 天尚未采集到真人访问日志"
        : `近 30 天实测真人访问 ${totalVisits.toLocaleString("zh-CN")} 次（已采集 ${facts.latest.collectedDays} 天）`,
  });

  // 槽位 1~3：真实爬虫雷达前 3 引擎（无抓取时诚实显示 0 次或待采集）
  const crawlerColors = ["#67AEF8", "#9D86E8", "#38D3AE", "#94A3B8"];
  for (let i = 0; i < 3; i += 1) {
    const row = radar.rows[i];
    const slot = SOURCE_ORBIT_SLOTS[i + 1];
    const hits = row && row.hits > 0 ? row.hits : null;
    const label = row ? row.name : `引擎 ${i + 1}`;
    const statLabel = row
      ? row.hits > 0
        ? `${row.hits.toLocaleString("zh-CN")} 次`
        : radar.collected
          ? "0 次"
          : "待采集"
      : standbyStat;
    nodes.push({
      id: `source-bot-${row?.id ?? i}`,
      name: label,
      roleTag: hits ? "实测抓取" : radar.collected ? "未命中" : "待采集",
      ...slot,
      color: crawlerColors[i],
      moduleKey: row ? moduleForCrawlerId(row.id) : "flywheel",
      visits: hits,
      statLabel,
      alert: false,
      tooltip: hits
        ? `近 30 天实测 ${label} 抓取 ${hits.toLocaleString("zh-CN")} 次`
        : `${label} 近 30 天${radar.collected ? "暂无抓取命中" : "尚未采集抓取日志"}`,
    });
  }

  // 槽位 4：优先展示真实 Top 1 询盘来源渠道；无询盘时回落为第 4 个真实爬虫引擎
  const topInquirySource = facts.inquirySources[0];
  const fourthBot = radar.rows[3];
  if (topInquirySource) {
    nodes.push({
      id: `source-inquiry-${topInquirySource.label}`,
      name: `${topInquirySource.label} 询盘`,
      roleTag: "询盘来源",
      ...SOURCE_ORBIT_SLOTS[4],
      color: "#38D3AE",
      moduleKey: "analytics",
      visits: topInquirySource.count,
      statLabel: `${topInquirySource.count} 条`,
      alert: false,
      tooltip: `近 30 天来自「${topInquirySource.label}」的实测入库询盘 ${topInquirySource.count} 条`,
    });
  } else if (fourthBot) {
    const hits = fourthBot.hits > 0 ? fourthBot.hits : null;
    nodes.push({
      id: `source-bot-${fourthBot.id}`,
      name: fourthBot.name,
      roleTag: hits ? "实测抓取" : radar.collected ? "未命中" : "待采集",
      ...SOURCE_ORBIT_SLOTS[4],
      color: crawlerColors[3],
      moduleKey: moduleForCrawlerId(fourthBot.id),
      visits: hits,
      statLabel:
        fourthBot.hits > 0
          ? `${fourthBot.hits.toLocaleString("zh-CN")} 次`
          : radar.collected
            ? "0 次"
            : "待采集",
      alert: false,
      tooltip: hits
        ? `近 30 天实测 ${fourthBot.name} 抓取 ${hits.toLocaleString("zh-CN")} 次`
        : `${fourthBot.name} 近 30 天${radar.collected ? "暂无抓取命中" : "尚未采集抓取日志"}`,
    });
  }

  // 槽位 5：优先展示 AI 来源询盘或第 2 询盘渠道；无询盘时如实展示阻断告警或八层体检分
  const aiInq = facts.latest.aiInquiries ?? 0;
  const secondInquirySource = facts.inquirySources[1];
  if (aiInq > 0) {
    nodes.push({
      id: "source-ai-inquiries",
      name: "AI 来源询盘",
      roleTag: "AI 归因",
      ...SOURCE_ORBIT_SLOTS[5],
      color: "#38D3AE",
      moduleKey: "analytics",
      visits: aiInq,
      statLabel: `${aiInq} 条`,
      alert: false,
      tooltip: `近 30 天带 AI 来源标记的实测询盘 ${aiInq} 条`,
    });
  } else if (secondInquirySource) {
    nodes.push({
      id: `source-inquiry-${secondInquirySource.label}`,
      name: `${secondInquirySource.label} 询盘`,
      roleTag: "询盘来源",
      ...SOURCE_ORBIT_SLOTS[5],
      color: "#5B9CF0",
      moduleKey: "analytics",
      visits: secondInquirySource.count,
      statLabel: `${secondInquirySource.count} 条`,
      alert: false,
      tooltip: `近 30 天来自「${secondInquirySource.label}」的实测询盘 ${secondInquirySource.count} 条`,
    });
  } else if (facts.blockers > 0) {
    nodes.push({
      id: "source-seo-blockers",
      name: "体检阻断项",
      roleTag: "必改告警",
      ...SOURCE_ORBIT_SLOTS[5],
      color: "#EF6461",
      moduleKey: "seo-geo",
      visits: facts.blockers,
      statLabel: `${facts.blockers} 项`,
      alert: true,
      tooltip: `八层技术体检当前存在 ${facts.blockers} 项必改阻断，点击定位 SEO/GEO 模块`,
    });
  } else {
    nodes.push({
      id: "source-health-score",
      name: "八层体检",
      roleTag: facts.layers > 0 ? `${facts.passed}/${facts.layers} 通过` : "评分",
      ...SOURCE_ORBIT_SLOTS[5],
      color: "#38D3AE",
      moduleKey: "seo-geo",
      visits: facts.score > 0 ? facts.score : null,
      statLabel: `${facts.score} 分`,
      alert: false,
      tooltip: `当前技术体检 ${facts.score} 分（${facts.passed}/${facts.layers} 层门禁通过）`,
    });
  }

  const distributionNote = hasAnySignal
    ? "全部标牌均直连近 30 天实测真人访问、爬虫抓取与询盘归因记录，零虚构城市分摊。"
    : "尚未采集到访问或抓取样本，全部来源通道处于真实待机监听态。";

  return {
    totalVisits,
    isStandby: !hasAnySignal,
    distributionNote,
    nodes,
  };
}

/** 格式化 MM-DD 日期刻度。 */
function formatAxisDate(dateStr: string): string {
  return dateStr.length >= 10 ? dateStr.slice(5, 10) : dateStr;
}

/** 根据历史事件来源映射因果标签、色彩与筛选优先级。 */
function classifyHistoryEvent(ev: SiteHistoryEvent): {
  tag: string;
  color: string;
  priority: number;
} {
  const hasWarn = ev.diffs.some((d) => d.tone === "warn") || /异常|阻断|回退|失效/.test(ev.title);
  switch (ev.source) {
    case "crawler":
      return { tag: "爬虫动态", color: "#B494FF", priority: 92 };
    case "seo":
    case "policy":
      return { tag: "SEO/GEO", color: hasWarn ? "#F87171" : "#59A5F5", priority: 86 };
    case "article":
    case "faq":
      return { tag: "AI 内容", color: "#F5BF56", priority: 82 };
    case "deployment":
    case "build":
      return { tag: "版本发布", color: "#42D3F2", priority: 88 };
    case "inquiry":
      return { tag: "商机转化", color: "#52E8C0", priority: 84 };
    case "live_check":
    case "maintenance":
    default:
      return { tag: hasWarn ? "运维告警" : "运维巡检", color: hasWarn ? "#F87171" : "#52E8C0", priority: hasWarn ? 90 : 72 };
  }
}

/** 压缩历史事件标题为走势图上方不遮挡的短胶囊文案。 */
function compactEventPillLabel(ev: SiteHistoryEvent): string {
  if (ev.source === "crawler" && ev.version && ev.version.includes("首访")) {
    return trimSentence(ev.version, 16);
  }
  const clean = ev.title
    .replace(/[（(][^）)]*[）)]/g, "")
    .replace(/^发布文章：?/, "发布")
    .replace(/^发布新版本上线/, ev.version ? `上线 ${ev.version}` : "新版本上线")
    .replace(/^首次正式发布上线/, "正式上线 v1.0")
    .trim();
  return trimSentence(clean || ev.title, 15);
}

/** 从近期爬虫事件日志中提取窗口内各爬虫家族的首次出现记录。 */
function extractFirstSeenCrawlerBeacons(
  recentBotEvents: readonly CrawlerEventRecord[],
  windowStart: string,
  windowEnd: string,
  existingHistory: readonly SiteHistoryEvent[],
): Array<Omit<CommandCausalEvent, "idx"> & { priority: number }> {
  const earliestByFamily = new Map<string, { meta: BotDisplayMeta; ev: CrawlerEventRecord }>();
  const chronological = [...recentBotEvents]
    .filter((ev) => ev.tier !== "human")
    .sort((a, b) => a.at.localeCompare(b.at));

  for (const ev of chronological) {
    const meta = normalizeBotDisplay(ev.bot);
    if (!earliestByFamily.has(meta.id)) {
      earliestByFamily.set(meta.id, { meta, ev });
    }
  }

  const results: Array<Omit<CommandCausalEvent, "idx"> & { priority: number }> = [];
  for (const { meta, ev } of earliestByFamily.values()) {
    const date = ev.at.slice(0, 10);
    if (date < windowStart || date > windowEnd) continue;
    const alreadyInHistory = existingHistory.some(
      (h) =>
        h.source === "crawler" &&
        h.date === date &&
        (h.actor.toLowerCase().includes(meta.id.replace("-search", "")) ||
          h.title.toLowerCase().includes(ev.bot.toLowerCase())),
    );
    if (alreadyInHistory) continue;
    const isAiEngine = meta.id === "oai-search" || meta.id === "perplexity" || meta.id === "claudebot" || meta.id === "chatgpt-user";
    results.push({
      id: `crawler-first-${meta.id}-${date}`,
      date,
      tag: "爬虫首访",
      color: meta.color,
      label: `${meta.name} 首访`,
      desc: `首次记录 ${ev.bot} 抓取路径 ${ev.path}（HTTP ${ev.status}，响应 ${Math.round(ev.ttfbMs)}ms）。`,
      impact: `来源：${ev.source === "live_traffic" ? "真实站点流量" : "探针拨测"} · 已同步至爬虫雷达`,
      source: "crawler_first_seen",
      priority: isAiEngine ? 95 : 85,
    });
  }
  return results;
}

/** 对已采集自然日执行简单最小二乘线性回归并平滑限幅，输出未来 3 个检查点（覆盖 7 日）。 */
function computeLinearForecast(days: readonly SiteLifecycleDayPoint[]): CommandForecast | null {
  const collected = days.filter((d) => d.trafficCollected);
  if (collected.length < 4) return null;
  const hasNonZeroSignal = collected.some((d) => d.humanHits > 0 || d.botHits > 0);
  if (!hasNonZeroSignal) return null;

  const sample = collected.slice(-14);
  const n = sample.length;

  const fitSeries = (values: readonly number[]): [number, number, number] => {
    const meanX = (n - 1) / 2;
    const meanY = values.reduce((sum, v) => sum + v, 0) / n;
    let num = 0;
    let den = 0;
    for (let i = 0; i < n; i += 1) {
      const dx = i - meanX;
      num += dx * (values[i] - meanY);
      den += dx * dx;
    }
    const rawSlope = den > 0 ? num / den : 0;
    const anchor = values[n - 1];
    const maxStep = Math.max(2, Math.abs(meanY) * 0.12);
    const slope = Math.max(-maxStep, Math.min(maxStep, rawSlope));
    const offsets = [2, 5, 7] as const;
    return [
      Math.max(0, Math.round(anchor + slope * offsets[0])),
      Math.max(0, Math.round(anchor + slope * offsets[1])),
      Math.max(0, Math.round(anchor + slope * offsets[2])),
    ];
  };

  const humanVals = sample.map((d) => d.humanHits);
  const botVals = sample.map((d) => d.botHits);
  const forecastVisits = fitSeries(humanVals);
  const forecastCrawls = fitSeries(botVals);

  const recentSlice = sample.slice(-3);
  const recentAvg =
    recentSlice.reduce((sum, d) => sum + d.humanHits + d.botHits, 0) / recentSlice.length;
  const projectedEnd = forecastVisits[2] + forecastCrawls[2];
  const rawDelta =
    recentAvg > 0 ? Math.round(((projectedEnd - recentAvg) / recentAvg) * 100) : 0;
  const deltaPct = Math.max(-60, Math.min(150, rawDelta));

  const labels = ["+2日", "+5日", "+7日"] as const;
  return {
    forecastVisits,
    forecastCrawls,
    deltaPct,
    basisDays: n,
    points: labels.map((label, idx) => ({
      label,
      visits: forecastVisits[idx],
      crawls: forecastCrawls[idx],
    })),
  };
}

/** 切分 7/30/90 天生命周期走势（90 天智能降采样至 ≤20 点），融合历史事件、爬虫首访与 7 日透明推演。 */
export function buildCommandTrendSeries(
  analytics: SiteAnalyticsDashboardResponse,
  facts: WallFacts,
  range: CommandTrendRange,
): CommandTrendSeries {
  const titleByRange: Record<CommandTrendRange, string> = {
    7: "✦ 站点 7 天冲刺走势 × AI 干预因果轨",
    30: "✦ 站点 30 天增长走势 × AI 干预因果轨",
    90: "✦ 站点 90 天全周期走势 × AI 托管跃升",
  };

  const rawDays = analytics.lifecycleTimeline.daily.slice(-range);
  if (rawDays.length === 0) {
    return {
      range,
      title: titleByRange[range],
      takeaway: `访问与询盘日志待采集 · 当前八层技术体检 ${facts.score} 分（${facts.passed}/${facts.layers} 层通过）`,
      points: [],
      events: [],
      forecast: null,
      hasSignal: false,
      hasCollectedTraffic: false,
      hasInquiries: false,
      maxTraffic: 10,
      maxInquiries: 4,
      accelStartIdx: null,
      accelLabel: null,
    };
  }

  const maxDisplayPoints = range === 90 ? 18 : 16;
  const bucketSize = rawDays.length <= maxDisplayPoints ? 1 : Math.ceil(rawDays.length / maxDisplayPoints);

  const points: CommandTrendPoint[] = [];
  for (let i = 0; i < rawDays.length; i += bucketSize) {
    const slice = rawDays.slice(i, i + bucketSize);
    const collectedSlice = slice.filter((d) => d.trafficCollected);
    const trafficCollected = collectedSlice.length > 0;
    const visits = trafficCollected
      ? Math.round(collectedSlice.reduce((sum, d) => sum + d.humanHits, 0) / collectedSlice.length)
      : 0;
    const crawls = trafficCollected
      ? Math.round(collectedSlice.reduce((sum, d) => sum + d.botHits, 0) / collectedSlice.length)
      : 0;
    const inquiries = slice.reduce((sum, d) => sum + d.inquiriesCount, 0);
    const aiInquiries = slice.reduce((sum, d) => sum + d.aiInquiriesCount, 0);
    const first = slice[0];
    const last = slice[slice.length - 1];
    points.push({
      date: first.date,
      endDate: last.date,
      label: formatAxisDate(last.date),
      visits,
      crawls,
      inquiries,
      aiInquiries,
      trafficCollected,
      daysMerged: slice.length,
    });
  }

  const windowStart = rawDays[0].date;
  const windowEnd = rawDays[rawDays.length - 1].date;

  const findPointIndex = (dateStr: string): number => {
    for (let i = 0; i < points.length; i += 1) {
      if (dateStr >= points[i].date && dateStr <= points[i].endDate) return i;
    }
    if (dateStr < points[0].date) return 0;
    return points.length - 1;
  };

  const windowHistory = analytics.history.events.filter(
    (ev) => ev.date >= windowStart && ev.date <= windowEnd,
  );
  const historyCandidates = windowHistory.map((ev) => {
    const meta = classifyHistoryEvent(ev);
    const diffText = ev.diffs.map((d) => d.label).join(" · ");
    return {
      id: ev.id,
      date: ev.date,
      tag: meta.tag,
      color: meta.color,
      label: compactEventPillLabel(ev),
      desc: ev.summary || ev.title,
      impact: diffText || ev.evidence || "已记录于站点真实运行时间轴",
      source: "history" as const,
      priority: meta.priority,
    };
  });

  const crawlerFirstCandidates = extractFirstSeenCrawlerBeacons(
    analytics.recentBotEvents,
    windowStart,
    windowEnd,
    windowHistory,
  );

  const allCandidates = [...crawlerFirstCandidates, ...historyCandidates]
    .map((cand) => ({ ...cand, idx: findPointIndex(cand.date) }))
    .sort((a, b) => b.priority - a.priority || b.date.localeCompare(a.date));

  const minGap = points.length <= 7 ? 1 : Math.max(2, Math.floor(points.length / 5));
  const selectedEvents: CommandCausalEvent[] = [];
  for (const cand of allCandidates) {
    if (selectedEvents.length >= 4) break;
    if (selectedEvents.some((picked) => Math.abs(picked.idx - cand.idx) < minGap)) continue;
    selectedEvents.push({
      id: cand.id,
      idx: cand.idx,
      date: cand.date,
      tag: cand.tag,
      color: cand.color,
      label: cand.label,
      desc: cand.desc,
      impact: cand.impact,
      source: cand.source,
    });
  }
  selectedEvents.sort((a, b) => a.idx - b.idx);

  const forecast = computeLinearForecast(rawDays);
  const totalVisits = rawDays.reduce((sum, d) => sum + (d.trafficCollected ? d.humanHits : 0), 0);
  const totalCrawls = rawDays.reduce((sum, d) => sum + (d.trafficCollected ? d.botHits : 0), 0);
  const totalInquiries = rawDays.reduce((sum, d) => sum + d.inquiriesCount, 0);
  const totalAiInquiries = rawDays.reduce((sum, d) => sum + d.aiInquiriesCount, 0);

  const hasCollectedTraffic = rawDays.some((d) => d.trafficCollected && (d.humanHits > 0 || d.botHits > 0));
  const hasInquiries = totalInquiries > 0;
  const hasSignal = hasCollectedTraffic || hasInquiries;

  const peakPointTraffic = Math.max(
    ...points.map((p) => Math.max(p.visits, p.crawls)),
    ...(forecast ? [...forecast.forecastVisits, ...forecast.forecastCrawls] : [0]),
  );
  const maxTraffic = Math.max(10, Math.ceil((peakPointTraffic * 1.18) / 5) * 5);
  const peakInquiries = Math.max(...points.map((p) => p.inquiries), 0);
  const maxInquiries = Math.max(4, Math.ceil(peakInquiries * 1.25));

  let accelStartIdx: number | null = null;
  let accelLabel: string | null = null;
  if (hasCollectedTraffic && points.length >= 6) {
    const mid = Math.floor(points.length * 0.45);
    const firstHalf = points.slice(0, mid);
    const secondHalf = points.slice(mid);
    const firstCrawlAvg =
      firstHalf.reduce((sum, p) => sum + p.crawls, 0) / Math.max(1, firstHalf.length);
    const secondCrawlAvg =
      secondHalf.reduce((sum, p) => sum + p.crawls, 0) / Math.max(1, secondHalf.length);
    const firstVisitAvg =
      firstHalf.reduce((sum, p) => sum + p.visits, 0) / Math.max(1, firstHalf.length);
    const secondVisitAvg =
      secondHalf.reduce((sum, p) => sum + p.visits, 0) / Math.max(1, secondHalf.length);

    if (secondCrawlAvg > firstCrawlAvg * 1.05 || secondVisitAvg > firstVisitAvg * 1.05) {
      accelStartIdx = mid;
      const crawlPct =
        firstCrawlAvg > 0
          ? Math.round(((secondCrawlAvg - firstCrawlAvg) / firstCrawlAvg) * 100)
          : null;
      accelLabel =
        crawlPct != null && crawlPct > 0
          ? `⚡ AI 托管加速区 · 后半期抓取 +${crawlPct}%`
          : "⚡ AI 托管加速区 · 近期流量与询盘持续爬坡";
    }
  }

  let takeaway: string;
  if (!hasSignal) {
    takeaway = `访问与询盘日志待采集 · 八层体检 ${facts.score} 分（${facts.passed}/${facts.layers} 层通过）`;
  } else {
    const parts: string[] = [
      `近 ${range} 天访问 ${totalVisits.toLocaleString("zh-CN")} 次`,
      `抓取 ${totalCrawls.toLocaleString("zh-CN")} 次`,
    ];
    if (totalInquiries > 0) {
      parts.push(`询盘 ${totalInquiries} 条（AI ${totalAiInquiries} 条）`);
    }
    if (forecast) {
      const sign = forecast.deltaPct > 0 ? "+" : "";
      parts.push(`7日线性推演 ${sign}${forecast.deltaPct}%`);
    }
    takeaway = parts.join(" · ");
  }

  return {
    range,
    title: titleByRange[range],
    takeaway,
    points,
    events: selectedEvents,
    forecast,
    hasSignal,
    hasCollectedTraffic,
    hasInquiries,
    maxTraffic,
    maxInquiries,
    accelStartIdx,
    accelLabel,
  };
}
