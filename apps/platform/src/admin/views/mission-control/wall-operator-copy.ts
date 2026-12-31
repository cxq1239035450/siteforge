import type {
  MaintenanceDrawerModule,
  OperationsWallOrder,
  SeoProbeResult,
  SiteAnalyticsDashboardResponse,
} from "@siteforge/contracts";
import { isWallOrderActive } from "../../../lib/wall-tasks";
import type { TodayIssueItem } from "./MissionControlTypes";
import { describeModules } from "./wall-module-summary";
import { buildCrawlerRadar } from "./wall-command-data";
import { wallComparison, wallIssueText, wallPeriod, type WallFacts } from "./wall-summary";

export type OperatorModuleKey = Exclude<MaintenanceDrawerModule, "self-operate">;
export type OperatorTone = "ok" | "blue" | "warn" | "urgent" | "muted";

export interface OperatorNavBadge {
  text: string;
  tone: Exclude<OperatorTone, "muted">;
  running?: boolean;
}

export interface OperatorModuleBrief {
  key: OperatorModuleKey;
  name: string;
  shortName: string;
  metric: string;
  valueMain: string;
  valueSub: string;
  statusLabel: string;
  tone: OperatorTone;
  summary: string;
  navBadge?: OperatorNavBadge;
  order?: OperationsWallOrder;
}

export interface OperatorVerdict {
  tag: string;
  tone: "ok" | "warn" | "urgent" | "muted";
  leadText: string;
  highlightText: string;
  tailText: string;
  topActions: string[];
}

export interface OperatorFunnelNode {
  id: "crawl" | "visit" | "inquiry";
  label: string;
  valueText: string;
  unit: string;
  state: "ok" | "normal" | "bad" | "muted";
}

export interface OperatorFunnelArrow {
  broken: boolean;
  reason?: string;
}

export interface OperatorFunnel {
  nodes: [OperatorFunnelNode, OperatorFunnelNode, OperatorFunnelNode];
  arrows: [OperatorFunnelArrow, OperatorFunnelArrow];
}

export interface OperatorAssetCell {
  id: string;
  value: string;
  label: string;
  tone: "normal" | "warn" | "bad";
}

export interface OperatorModuleBannerKpi {
  label: string;
  value: string;
  unit?: string;
  tone?: "ok" | "cyan" | "warn" | "urgent";
}

export interface OperatorModuleBanner {
  tag: string;
  tone: "ok" | "warn" | "urgent" | "muted";
  summary: string;
  kpis: OperatorModuleBannerKpi[];
  facts: string[];
}

export interface OperatorIssueCopy {
  badge: string;
  tone: Exclude<OperatorTone, "muted">;
  moduleKey: OperatorModuleKey;
  moduleLabel: string;
  headline: string;
  impact: string;
  step: string;
}

export interface OperatorTrendPoint {
  date: string;
  label: string;
  visits: number | null;
  crawls: number | null;
  inquiries: number;
  collected: boolean;
}

export interface OperatorDimensionBar {
  id: string;
  label: string;
  hint: string;
  score: number;
  tone: Exclude<OperatorTone, "muted">;
}

export interface OperatorFeedItem {
  id: string;
  kind: "issue" | "probe" | "structure" | "page";
  column: "critical" | "approval" | "warning" | "done";
  tone: Exclude<OperatorTone, "muted">;
  badge: string;
  headline: string;
  impact: string;
  step: string;
  moduleKey: OperatorModuleKey;
  moduleLabel: string;
  actionLabel: string;
  issue?: TodayIssueItem;
  path?: string;
}

export interface OperatorCrawlBar {
  id: string;
  label: string;
  subLabel?: string;
  valueText: string;
  ratio: number;
  tone: Exclude<OperatorTone, "muted">;
  moduleKey: OperatorModuleKey;
}

export interface OperatorCrawlSpotlight {
  pages: OperatorCrawlBar[];
  engines: OperatorCrawlBar[];
  hasInquiryProducts: boolean;
  collected: boolean;
  blockedTrainersCount: number;
}

export interface OperatorTrendSummary {
  span: 7 | 30;
  collected: boolean;
  hasTraffic: boolean;
  hasInquiries: boolean;
  visitsTotal: number | null;
  crawlsTotal: number | null;
  inquiriesTotal: number | null;
  aiInquiriesTotal: number | null;
  dailyAvgVisits: number | null;
  conversionRateLabel: string;
  visitsDeltaLabel?: string;
  inquiriesDeltaLabel?: string;
  takeaway: string;
  points: OperatorTrendPoint[];
}

const MODULE_PLAIN_NAMES: Record<OperatorModuleKey, string> = {
  analytics: "数据看板",
  studio: "选区改版",
  "seo-geo": "SEO/GEO 优化",
  structure: "网站结构",
  articles: "文章发布",
  flywheel: "巡检与 FAQ",
};

/** 将任务所属模块规整到六大运营导航之一。 */
export function resolveOperatorModule(module?: MaintenanceDrawerModule): OperatorModuleKey {
  return module && module !== "self-operate" ? module : "analytics";
}

/** 用通俗中文解释网站体检得分，替代晦涩的技术分级。 */
export function operatorHealthGrade(score: number): {
  label: string;
  tone: Exclude<OperatorTone, "muted">;
  hint: string;
} {
  if (score >= 90) {
    return { label: "状态优秀", tone: "ok", hint: "基础结构与收录准备都很扎实" };
  }
  if (score >= 75) {
    return { label: "状态良好", tone: "blue", hint: "整体可用，修完细节更容易拿到询盘" };
  }
  if (score >= 60) {
    return { label: "需要优化", tone: "warn", hint: "有几项明显短板会影响搜索展示或客户信任" };
  }
  return { label: "急需整改", tone: "urgent", hint: "存在较严重基础问题，建议今天优先修复" };
}

/** 将技术术语替换成运营一眼能看懂的大白话，同时保留关键数字与对象名称。 */
function humanizeOperatorText(raw: string): string {
  return raw
    .replace(/L[1-8]\s*[·\-—:：]?\s*/g, "")
    .replace(/SSOT\s*参数原件锚点覆盖率/g, "产品参数与官方资料一致率")
    .replace(/参数原件锚点覆盖率/g, "产品参数与官方资料一致率")
    .replace(/原件锚点/g, "官方资料依据")
    .replace(/SSOT/g, "企业官方资料")
    .replace(/Meta\s*Description/gi, "谷歌搜索摘要")
    .replace(/JSON-LD|Schema/gi, "搜索结构化名片")
    .replace(/hreflang/gi, "多语言切换标记")
    .replace(/canonical/gi, "规范主链接")
    .replace(/TTFB/gi, "页面响应速度")
    .replace(/LCP/gi, "首屏打开速度")
    .replace(/UTC\s*自然日/g, "天")
    .replace(/孤立页/g, "缺少入口的页面")
    .replace(/孤岛页/g, "缺少入口的页面")
    .replace(/爬虫抓取/g, "谷歌和 AI 引擎抓取")
    .replace(/门禁/g, "基础检查")
    .replace(/\s+/g, " ")
    .trim();
}

/** 将技术检查项或待办翻译成运营可立即理解的标题、业务影响与下一步动作。 */
export function toOperatorIssueCopy(issue: TodayIssueItem, facts: WallFacts): OperatorIssueCopy {
  const base = wallIssueText(issue, facts);
  const moduleKey = resolveOperatorModule(issue.targetModule);
  const moduleLabel = MODULE_PLAIN_NAMES[moduleKey];

  let badge = "建议优化";
  let tone: Exclude<OperatorTone, "muted"> = "blue";
  if (issue.kanbanColumn === "done") {
    badge = "已完成";
    tone = "ok";
  } else if (issue.kanbanColumn === "critical") {
    badge = "紧急必改";
    tone = "urgent";
  } else if (issue.kanbanColumn === "approval") {
    badge = issue.wallReview?.kind === "leads" ? "待跟进" : "等你确认";
    tone = "warn";
  }

  let headline = humanizeOperatorText(base.headline);
  let impact = humanizeOperatorText(base.why);
  let step = humanizeOperatorText(base.how);

  if (issue.id === "todo-studio-draft") {
    headline = facts.online ? "有一份新改版草稿，确认后就能上线" : "网站还没正式上线，请先预览并发布";
    impact = facts.online
      ? "新改版目前还是草稿状态，国外买家打开网站看到的仍是旧页面。"
      : "网站目前处于待发布状态，买家和搜索引擎还看不到正式页面。";
    step = "点击右侧按钮预览效果，确认页面和询盘表单没问题后直接发布。";
  } else if (issue.id === "todo-followups") {
    headline = `有 ${facts.newInquiries ?? "新"} 条客户询盘等着回复`;
    impact = "外贸买家通常同时给多家供应商发询盘，越早回复成交概率越高。";
    step = "立即查看客户留言详情，联系后登记跟进状态。";
  } else if (issue.id === "todo-first-article") {
    headline = "网站还没有发布文章，建议先发第 1 篇选型指南";
    impact = "只放产品页很难让谷歌和 AI 主动推荐你，专业文章能带来精准采购流量。";
    step = "进入「文章发布」模块，让 AI 结合你的产品资料直接写一篇初稿。";
  } else if (issue.id === "todo-article-drafts") {
    headline = facts.articleDrafts
      ? `有 ${facts.articleDrafts} 篇文章草稿已经写好，等你确认发布`
      : "有文章草稿等待确认发布";
    impact = "草稿不发布就不会被谷歌和 AI 引擎收录，无法带来潜在客户。";
    step = "快速核对一遍产品参数和文案，确认无误即可一键发布。";
  } else if (issue.id === "todo-faq-drafts") {
    headline = facts.pendingFaqs
      ? `有 ${facts.pendingFaqs} 条买家常见问题待审核上线`
      : "有买家常见问题草稿待审核";
    impact = "把买家常问的问题放到网站上，既能打消顾虑，也更容易被 AI 搜索直接引用。";
    step = "核对问答内容是否准确，通过后会自动展示到对应页面。";
  } else if (issue.id === "todo-pending-facts") {
    headline = `还有 ${facts.pendingFacts} 项企业基础资料没补齐`;
    impact = "缺少资质、产能或交期等关键信息时，专业采购商容易产生顾虑。";
    step = "按公司真实资料补齐档案，网站和 AI 文案都会自动同步更新。";
  } else if (issue.id.includes("zero-crawl") || issue.exceptionCard?.id === "exc-struct-zero-crawl") {
    headline = "部分页面一直没被搜到或访问，建议补充入口链接";
    impact = "这些页面藏得太深，客户和搜索引擎很难顺着导航点进去。";
    step = "到「网站结构」里把它们挂到首页或分类页推荐位里。";
  } else if (
    issue.exceptionCard?.relatedProbeId === "L6_ssot_numeric_consistency" ||
    issue.id === "probe-L6_ssot_numeric_consistency"
  ) {
    headline = "部分产品页面上的参数需要与官方资料核对一致";
    impact = "如果页面参数和规格书对不上，客户和 AI 引擎会降低对品牌的信任度。";
    step = "对照企业产品档案核对一遍，一键修正不一致的数值。";
  }

  return {
    badge,
    tone,
    moduleKey,
    moduleLabel,
    headline: headline || issue.title,
    impact: impact || "处理后可提升网站在搜索引擎和买家面前的专业度。",
    step: step || "点击处理按钮查看具体修改建议。",
  };
}

/** 汇总表单与询盘通道的通俗状态，供冷启动或零询盘站点清晰提示运营。 */
export function describeLeadFormStatus(analytics: SiteAnalyticsDashboardResponse): {
  ok: boolean;
  label: string;
  detail: string;
} {
  const forms = analytics.eightLayer.probes.find((p) => p.id === "L8_form_exists")?.coverage;
  const contacts = analytics.eightLayer.probes.find((p) => p.id === "L8_email_tel_links");
  if (!forms) {
    return { ok: false, label: "待检测", detail: "建议先跑一次体检，确认询盘表单可以正常提交" };
  }
  if (forms.checked === 0) {
    return { ok: false, label: "缺少询盘表单", detail: "产品页未检测到询盘表单，买家不方便直接留资" };
  }
  if (forms.passed < forms.checked) {
    return {
      ok: false,
      label: `${forms.checked - forms.passed} 处表单异常`,
      detail: `共检查 ${forms.checked} 处表单，有 ${forms.checked - forms.passed} 处提交地址需要修复`,
    };
  }
  const contactHint = contacts?.status === "pass" ? "，邮箱与电话也已就绪" : "";
  return {
    ok: true,
    label: `${forms.passed} 处表单正常`,
    detail: `产品页询盘入口已就绪${contactHint}，客户可正常留言`,
  };
}

/** 在八层体检探针中查找含覆盖率的买家问答（FAQ/QA）探针。 */
function findFaqCoverageProbe(analytics: SiteAnalyticsDashboardResponse): SeoProbeResult | undefined {
  return analytics.eightLayer.probes.find(
    (probe) =>
      probe.coverage &&
      probe.coverage.checked > 0 &&
      (/L4_faq|faq|(?:^|_)qa(?:_|$)/i.test(probe.id) || /faq|问答/i.test(probe.title)),
  );
}

/** 在八层体检探针中查找含覆盖率的搜索摘要（Meta Description）探针。 */
function findMetaDescriptionProbe(analytics: SiteAnalyticsDashboardResponse): SeoProbeResult | undefined {
  return analytics.eightLayer.probes.find(
    (probe) => probe.id === "L1_meta_description" && probe.coverage && probe.coverage.checked > 0,
  );
}

/** 按真实访问量与询盘量格式化转化率，未采集或零访问时返回占位符而非虚构比例。 */
function formatConversionRate(
  visits: number | null,
  inquiries: number | null,
  collected: boolean,
): string {
  if (!collected || visits === null || visits <= 0) return "—";
  const count = inquiries ?? 0;
  if (count <= 0) return "0%";
  const pct = (count * 100) / visits;
  if (pct < 0.1) return "<0.1%";
  return `${Number(pct.toFixed(1))}%`;
}

/** 将一条待办浓缩为 4-10 字的短动词行动提示，用于顶部一句话结论栏。 */
function summarizeTopAction(issue: TodayIssueItem, facts: WallFacts): string {
  const probeId =
    issue.exceptionCard?.relatedProbeId ??
    (issue.id.startsWith("probe-") ? issue.id.slice("probe-".length) : undefined);

  if (issue.id === "todo-followups" || issue.wallReview?.kind === "leads") return "回复新客户询盘";
  if (issue.id === "todo-studio-draft" || issue.wallReview?.kind === "candidate") {
    return facts.online ? "确认新改版上线" : "预览并发布网站";
  }
  if (issue.id === "todo-first-article") return "发第 1 篇文章";
  if (issue.id === "todo-article-drafts" || issue.wallReview?.kind === "articles") return "审核发布文章";
  if (issue.id === "todo-faq-drafts" || issue.wallReview?.kind === "faq") return "审核买家问答";
  if (issue.id === "todo-pending-facts") return "补齐企业资料";
  if (issue.id === "todo-ops-proposals" || issue.wallReview?.kind === "proposals") return "审核运营提案";
  if (probeId === "L6_ssot_numeric_consistency") return "核对产品参数";
  if (probeId === "L1_meta_description") return "补齐搜索摘要";
  if (probeId === "L1_title") return "优化页面标题";
  if (probeId === "L4_faq_section") return "补产品页问答";
  if (probeId === "L5_same_as") return "补充官方社媒";
  if (probeId === "L8_form_exists") return "检查询盘表单";
  if (issue.id.includes("zero-crawl") || issue.exceptionCard?.id === "exc-struct-zero-crawl") {
    return "补充页面入口";
  }
  if (issue.id.startsWith("struct-rec-")) return "优化站内结构";
  if (issue.exceptionCard?.actionKind === "toggle_bot_policy") return "核对爬虫策略";
  if (issue.exceptionCard?.actionKind === "run_probe") return "复查访问拦截";

  const cleaned = humanizeOperatorText(wallIssueText(issue, facts).label || issue.title)
    .replace(/[（(][^）)]*[）)]/g, "")
    .replace(/[，。；：、,.!！?？]+.*$/, "")
    .trim();
  if (!cleaned) return "处理待办项";
  return cleaned.length > 10 ? cleaned.slice(0, 10) : cleaned;
}

/** 为运营大屏顶部生成一句话白话结论与今天最先做的 3 件事，全部基于真实数据。 */
export function buildOperatorVerdict(
  facts: WallFacts,
  analytics: SiteAnalyticsDashboardResponse,
  pending: readonly TodayIssueItem[],
  span: 7 | 30,
): OperatorVerdict {
  const hasInquiriesStore = facts.totalInquiries !== null;
  const period = wallPeriod(analytics.lifecycleTimeline.daily, hasInquiriesStore, span);
  const collected = period.latest.collectedDays > 0;
  const visits = period.latest.visits ?? 0;
  const periodInquiries = period.latest.inquiries;
  const inquiriesCount = periodInquiries ?? 0;
  const aiInquiries = period.latest.aiInquiries ?? 0;
  const newInquiries = facts.newInquiries ?? 0;
  const waiting24h = facts.operations?.leads?.waiting24h ?? 0;

  const topActions: string[] = [];
  const seenActions = new Set<string>();
  for (const item of pending) {
    if (item.kanbanColumn === "done") continue;
    const label = summarizeTopAction(item, facts);
    if (!seenActions.has(label)) {
      seenActions.add(label);
      topActions.push(label);
      if (topActions.length >= 3) break;
    }
  }

  if (!facts.online) {
    return {
      tag: "待上线",
      tone: "warn",
      leadText: "网站尚未正式上线，",
      highlightText: "确认预览后即可发布",
      tailText: "",
      topActions,
    };
  }

  if (newInquiries > 0) {
    const shownInquiries = periodInquiries !== null ? periodInquiries : Math.max(newInquiries, facts.totalInquiries ?? 0);
    return {
      tag: "有新询盘",
      tone: waiting24h > 0 ? "urgent" : "warn",
      leadText: periodInquiries !== null ? `近 ${span} 天已收 ${shownInquiries} 条询盘，` : `当前累计 ${shownInquiries} 条询盘，`,
      highlightText: `${newInquiries} 条等你回复`,
      tailText: "，越早跟进越易成交",
      topActions,
    };
  }

  if (inquiriesCount > 0) {
    return {
      tag: "获客正常",
      tone: "ok",
      leadText: `网站运行稳定，近 ${span} 天已获 `,
      highlightText: `${inquiriesCount} 条询盘`,
      tailText: aiInquiries > 0 ? `，其中 AI 推荐 ${aiInquiries} 条` : "，继续保持内容更新",
      topActions,
    };
  }

  if (collected) {
    return {
      tag: "需关注",
      tone: "warn",
      leadText: `网站运行正常，近 ${span} 天 `,
      highlightText: "0 条询盘",
      tailText: visits < 100 ? "，问题是来的人太少" : "，有人来看但没人留言",
      topActions,
    };
  }

  return {
    tag: "待统计",
    tone: "warn",
    leadText: "网站已上线运行，",
    highlightText: "暂未采集到访客数据",
    tailText: "，建议核对访问统计与表单",
    topActions,
  };
}

/** 构造三节点获客链路（被看到 → 来看 → 留询盘）并标出真实卡点，未采集时绝不补零。 */
export function buildOperatorFunnel(
  facts: WallFacts,
  analytics: SiteAnalyticsDashboardResponse,
  span: 7 | 30,
): OperatorFunnel {
  const hasInquiriesStore = facts.totalInquiries !== null;
  const period = wallPeriod(analytics.lifecycleTimeline.daily, hasInquiriesStore, span);
  const collected = period.latest.collectedDays > 0;
  const crawls = period.latest.crawls;
  const visits = period.latest.visits;
  const inquiries = period.latest.inquiries;

  if (!collected) {
    const inquiryNode: OperatorFunnelNode =
      inquiries !== null && inquiries > 0
        ? {
            id: "inquiry",
            label: "留下询盘",
            valueText: inquiries.toLocaleString("zh-CN"),
            unit: "条询盘",
            state: "ok",
          }
        : inquiries !== null
          ? {
              id: "inquiry",
              label: "留下询盘",
              valueText: "0",
              unit: "条询盘",
              state: "muted",
            }
          : {
              id: "inquiry",
              label: "留下询盘",
              valueText: "未采集",
              unit: "",
              state: "muted",
            };

    return {
      nodes: [
        { id: "crawl", label: "被谷歌 / AI 看到", valueText: "未采集", unit: "", state: "muted" },
        { id: "visit", label: "有买家来看", valueText: "未采集", unit: "", state: "muted" },
        inquiryNode,
      ],
      arrows: [
        { broken: false, reason: "未接统计" },
        { broken: false, reason: inquiries !== null && inquiries > 0 ? undefined : "未接统计" },
      ],
    };
  }

  const crawlVal = crawls ?? 0;
  const visitVal = visits ?? 0;
  const inquiryVal = inquiries ?? 0;

  const crawlNode: OperatorFunnelNode = {
    id: "crawl",
    label: "被谷歌 / AI 看到",
    valueText: crawlVal.toLocaleString("zh-CN"),
    unit: "次抓取",
    state: crawlVal > 0 ? "ok" : "bad",
  };
  const visitNode: OperatorFunnelNode = {
    id: "visit",
    label: "有买家来看",
    valueText: visitVal.toLocaleString("zh-CN"),
    unit: "人次访问",
    state: visitVal > 0 ? "normal" : "bad",
  };
  const inquiryNode: OperatorFunnelNode = {
    id: "inquiry",
    label: "留下询盘",
    valueText: inquiryVal.toLocaleString("zh-CN"),
    unit: "条询盘",
    state: inquiryVal > 0 ? "ok" : visitVal > 0 ? "bad" : "muted",
  };

  const arrow1: OperatorFunnelArrow =
    crawlVal === 0
      ? { broken: true, reason: "尚无抓取" }
      : visitVal === 0
        ? { broken: true, reason: "尚无访客" }
        : { broken: false };

  const arrow2: OperatorFunnelArrow =
    visitVal > 0 && inquiryVal === 0
      ? { broken: true, reason: "没人留言" }
      : { broken: false };

  return {
    nodes: [crawlNode, visitNode, inquiryNode],
    arrows: [arrow1, arrow2],
  };
}

/** 构造底栏 7 格「站点家底」核心数字条，真实透出页面、内容与探针覆盖率。 */
export function buildOperatorAssetStrip(
  facts: WallFacts,
  analytics: SiteAnalyticsDashboardResponse,
): OperatorAssetCell[] {
  const articlesCount = facts.articles ?? 0;
  const faqProbe = findFaqCoverageProbe(analytics);
  const metaProbe = findMetaDescriptionProbe(analytics);
  const pendingFaqs = facts.pendingFaqs ?? 0;

  const reachCell: OperatorAssetCell =
    facts.noTrafficPages != null && facts.latest.collectedDays > 0
      ? {
          id: "no-traffic-pages",
          value: String(facts.noTrafficPages),
          label: "页面没人看过",
          tone: facts.noTrafficPages > 0 ? "warn" : "normal",
        }
      : facts.orphanPages > 0
        ? {
            id: "orphan-pages",
            value: String(facts.orphanPages),
            label: "孤立页",
            tone: "warn",
          }
        : {
            id: "no-traffic-pages",
            value: "未采集",
            label: "页面没人看过",
            tone: "normal",
          };

  const faqCell: OperatorAssetCell = faqProbe?.coverage
    ? {
        id: "faq-coverage",
        value: `${faqProbe.coverage.passed}/${faqProbe.coverage.checked}`,
        label: "产品页问答达标",
        tone: faqProbe.coverage.passed < faqProbe.coverage.checked ? "warn" : "normal",
      }
    : {
        id: "pending-faqs",
        value: String(pendingFaqs),
        label: "待审 FAQ",
        tone: pendingFaqs > 0 ? "warn" : "normal",
      };

  const metaCell: OperatorAssetCell = metaProbe?.coverage
    ? {
        id: "meta-description",
        value: `${metaProbe.coverage.passed}/${metaProbe.coverage.checked}`,
        label: "有搜索摘要",
        tone: metaProbe.coverage.passed < metaProbe.coverage.checked ? "warn" : "normal",
      }
    : {
        id: "audit-layers",
        value: `${facts.passed}/${facts.layers}`,
        label: "体检通过",
        tone: facts.passed < facts.layers ? "warn" : "normal",
      };

  return [
    {
      id: "pages",
      value: String(facts.pages),
      label: "上线页面",
      tone: facts.pages === 0 ? "bad" : "normal",
    },
    {
      id: "products",
      value: facts.products != null ? String(facts.products) : "—",
      label: "产品",
      tone: "normal",
    },
    {
      id: "articles",
      value: facts.articles != null ? String(facts.articles) : "0",
      label: "已发文章",
      tone: articlesCount === 0 ? "bad" : "normal",
    },
    {
      id: "languages",
      value: String(facts.languages.length || 1),
      label: "语言",
      tone: "normal",
    },
    reachCell,
    faqCell,
    metaCell,
  ];
}

/** 为运营待办清单生成 2-4 字紧凑行动按钮文案，与大屏操作语境保持一致。 */
export function operatorTodoActionLabel(
  issue: TodayIssueItem,
  facts: WallFacts,
  hasReview = false,
): string {
  if (issue.kanbanColumn === "done") return "已处理";
  if (issue.id === "todo-followups" || issue.wallReview?.kind === "leads") return "去跟进";
  if (issue.id === "todo-studio-draft" || issue.wallReview?.kind === "candidate") return "去预览";
  if (issue.id === "todo-first-article") return "AI 写稿";
  if (
    issue.id === "todo-article-drafts" ||
    issue.id === "todo-faq-drafts" ||
    issue.id === "todo-ops-proposals" ||
    issue.wallReview?.kind === "articles" ||
    issue.wallReview?.kind === "faq" ||
    issue.wallReview?.kind === "proposals"
  ) {
    return "去核对";
  }
  if (issue.id === "todo-pending-facts") return "去补充";
  if (
    issue.id.includes("zero-crawl") ||
    issue.exceptionCard?.id === "exc-struct-zero-crawl" ||
    issue.targetModule === "structure"
  ) {
    return "看方案";
  }
  const probeId =
    issue.exceptionCard?.relatedProbeId ??
    (issue.id.startsWith("probe-") ? issue.id.slice("probe-".length) : undefined);
  if (probeId === "L6_ssot_numeric_consistency") return "AI 修正";
  if (issue.targetModule === "seo-geo") {
    if (issue.kanbanColumn === "critical" || issue.exceptionCard?.actionKind === "apply_seo_fix") {
      return "AI 修正";
    }
    return hasReview ? "去核对" : "去处理";
  }
  if (issue.targetModule === "studio") {
    return facts.draft ? "去预览" : "去处理";
  }
  return hasReview ? "去核对" : "去处理";
}

/** 为单模块工作区顶部生成基于真实数据的状态标签、一句话摘要、核心 KPI 与现状要点。 */
export function buildOperatorModuleBanner(
  moduleKey: OperatorModuleKey,
  facts: WallFacts,
  analytics: SiteAnalyticsDashboardResponse,
  pending: readonly TodayIssueItem[],
): OperatorModuleBanner {
  if (moduleKey === "analytics") {
    const collected = facts.latest.collectedDays > 0;
    const visits = facts.latest.visits;
    const crawls = facts.latest.crawls;
    const inquiries = facts.latest.inquiries;
    const aiInquiries = facts.latest.aiInquiries ?? 0;
    const newInquiries = facts.newInquiries ?? 0;
    const waiting24h = facts.operations?.leads?.waiting24h ?? 0;
    const leadForm = describeLeadFormStatus(analytics);
    const convRate = formatConversionRate(visits, inquiries, collected);

    let tag = "待统计";
    let tone: OperatorModuleBanner["tone"] = "muted";
    let summary = facts.online
      ? "暂未采集到访问日志，建议先确认统计代码与询盘表单可用"
      : "网站尚未正式上线，上线后这里会自动追踪访客与询盘";

    if (newInquiries > 0) {
      tag = "有新询盘";
      tone = waiting24h > 0 ? "urgent" : "warn";
      summary =
        waiting24h > 0
          ? `有 ${newInquiries} 条新询盘待跟进（其中 ${waiting24h} 条已等超 24 小时）`
          : `有 ${newInquiries} 条新询盘待回复，近 30 天共收 ${inquiries ?? newInquiries} 条`;
    } else if ((inquiries ?? 0) > 0) {
      tag = "获客正常";
      tone = "ok";
      summary =
        aiInquiries > 0
          ? `近 30 天共收 ${inquiries} 条询盘，其中 ${aiInquiries} 条来自 AI 推荐`
          : `近 30 天共收 ${inquiries} 条询盘，获客通道运行稳定`;
    } else if (collected && (visits ?? 0) > 0) {
      tag = "需关注";
      tone = "warn";
      summary = "近 30 天有人来访问，但还没人留下询盘";
    } else if (collected) {
      tag = "需关注";
      tone = "warn";
      summary = "已开启访问监测，近 30 天暂未记录到访客和询盘";
    }

    const factLines: string[] = [
      leadForm.detail,
      facts.searchConnected
        ? "谷歌搜索后台已连接，可结合买家搜索词持续优化重点页面"
        : "谷歌搜索后台尚未连接，暂时看不到买家搜索了哪些关键词",
    ];
    if (newInquiries > 0) {
      factLines.push(`当前有 ${newInquiries} 条新询盘等待联系并登记跟进状态`);
    } else if ((inquiries ?? 0) > 0) {
      factLines.push(`近 30 天来自 AI 推荐的询盘共 ${aiInquiries} 条，累计留存 ${facts.totalInquiries ?? inquiries} 条`);
    } else {
      factLines.push("近 30 天询盘为 0，AI 推荐带来的询盘也为 0");
    }

    const zeroConversionAlert = collected && (visits ?? 0) > 0 && (inquiries ?? 0) === 0;
    return {
      tag,
      tone,
      summary,
      kpis: [
        {
          label: "真人访问",
          value: collected && visits != null ? visits.toLocaleString("zh-CN") : "未采集",
          unit: collected && visits != null ? "人次" : undefined,
        },
        {
          label: "谷歌 / AI 抓取",
          value: collected && crawls != null ? crawls.toLocaleString("zh-CN") : "未采集",
          unit: collected && crawls != null ? "次" : undefined,
          tone: collected && (crawls ?? 0) > 0 ? "cyan" : undefined,
        },
        {
          label: "客户询盘",
          value: inquiries != null ? inquiries.toLocaleString("zh-CN") : collected ? "0" : "暂无",
          unit: inquiries != null || collected ? "条" : undefined,
          tone:
            waiting24h > 0 || zeroConversionAlert
              ? "urgent"
              : (inquiries ?? 0) > 0
                ? "ok"
                : undefined,
        },
        {
          label: "访问→询盘",
          value: convRate,
          tone: zeroConversionAlert ? "urgent" : (inquiries ?? 0) > 0 && collected && (visits ?? 0) > 0 ? "ok" : undefined,
        },
      ],
      facts: factLines,
    };
  }

  if (moduleKey === "studio") {
    const review = facts.draft ? facts.operations?.review : undefined;
    const blocking = review?.blocking ?? 0;
    const studioPending = pending.filter(
      (item) => item.kanbanColumn !== "done" && resolveOperatorModule(item.targetModule) === "studio",
    ).length;

    let tag = facts.online ? "已上线" : "未上线";
    let tone: OperatorModuleBanner["tone"] = facts.online ? "ok" : "warn";
    let summary = facts.online
      ? `当前线上共 ${facts.pages} 个页面，点选任意区域即可可视化改版`
      : `已生成 ${facts.pages} 个页面，确认首屏和询盘按钮后即可正式上线`;

    if (facts.draft && blocking > 0) {
      tag = facts.online ? "待发布" : "待上线";
      tone = "urgent";
      summary = facts.online
        ? `新改版草稿还有 ${blocking} 项阻断待处理，买家看到的仍是旧页面`
        : `初版草稿还有 ${blocking} 项阻断待处理，修完后即可发布上线`;
    } else if (facts.draft) {
      tag = facts.online ? "待发布" : "待上线";
      tone = "warn";
      summary = facts.online
        ? "新改版还是草稿，买家看到的仍是旧页面，预览满意后即可替换上线"
        : "网站初版草稿已备好，预览确认无误后即可正式发布";
    }

    const firstKpi: OperatorModuleBannerKpi = facts.draft && review
      ? { label: "必须处理", value: String(blocking), unit: "项", tone: blocking > 0 ? "urgent" : "ok" }
      : facts.draft
        ? { label: "草稿状态", value: "待确认", tone: "warn" }
        : {
            label: "当前版本",
            value: facts.releaseLabel || (facts.online ? "已上线" : "未上线"),
            tone: facts.online ? "ok" : "warn",
          };

    const factLines: string[] = [];
    if (facts.draft && blocking > 0) {
      factLines.push(`最新改版草稿还有 ${blocking} 个必须处理的阻断项（共 ${review?.open ?? blocking} 项待修）`);
      factLines.push("修完阻断项并确认发布后，新页面才会对海外买家生效");
    } else if (facts.draft) {
      factLines.push("当前有一份未发布的改版草稿，支持桌面端与移动端新旧对比预览");
    } else if (facts.online) {
      factLines.push(`线上已累计发布 ${facts.releases} 次，可随时对话或选区调整文案与版式`);
    } else {
      factLines.push("网站尚未对外正式发布，买家和搜索引擎目前还看不到正式页面");
    }
    if (facts.pendingFacts > 0) {
      factLines.push(`还有 ${facts.pendingFacts} 项企业基础资料待补齐，补齐后可增强买家信任`);
    } else if (studioPending > 0 && !facts.draft) {
      factLines.push(`当前有 ${studioPending} 项页面展示与资料核对事项待处理`);
    }

    return {
      tag,
      tone,
      summary,
      kpis: [
        firstKpi,
        { label: "上线页面", value: String(facts.pages), unit: "页" },
        {
          label: "产品",
          value: facts.products != null ? String(facts.products) : "—",
          unit: facts.products != null ? "款" : undefined,
        },
        { label: "语言", value: String(facts.languages.length || 1), unit: "种" },
      ],
      facts: factLines,
    };
  }

  if (moduleKey === "seo-geo") {
    const grade = operatorHealthGrade(facts.score);
    const metaProbe = findMetaDescriptionProbe(analytics);
    const faqProbe = findFaqCoverageProbe(analytics);
    const ssotProbe = analytics.eightLayer.probes.find((p) => p.id === "L6_ssot_numeric_consistency");
    const sameAsProbe = analytics.eightLayer.probes.find((p) => p.id === "L5_same_as");

    let tag = grade.label;
    let tone: OperatorModuleBanner["tone"] = "ok";
    let summary = `健康分 ${facts.score}，搜索收录与 AI 引用基础项全部通过`;
    if (facts.blockers > 0) {
      tag = `${facts.blockers} 必改`;
      tone = "urgent";
      summary = `健康分 ${facts.score}，还有 ${facts.blockers} 个必须先修的问题`;
    } else if (facts.warnings > 0) {
      tag = `${facts.warnings} 建议`;
      tone = "warn";
      summary = `健康分 ${facts.score}（${grade.label}），无必改故障，有 ${facts.warnings} 项细节可继续优化`;
    }

    const factLines: string[] = [];
    if (ssotProbe && ssotProbe.status !== "pass" && ssotProbe.status !== "not_applicable") {
      factLines.push("部分产品页参数和官方规格资料对不上，会影响客户和 AI 的信任度");
    }
    if (faqProbe?.coverage && faqProbe.coverage.passed < faqProbe.coverage.checked) {
      factLines.push(`产品页买家问答达标 ${faqProbe.coverage.passed}/${faqProbe.coverage.checked}，补齐问答更容易被 AI 引用`);
    }
    if (metaProbe?.coverage && metaProbe.coverage.passed < metaProbe.coverage.checked) {
      factLines.push(
        `有 ${metaProbe.coverage.checked - metaProbe.coverage.passed} 个页面缺少谷歌搜索摘要（当前 ${metaProbe.coverage.passed}/${metaProbe.coverage.checked}）`,
      );
    }
    if (sameAsProbe && sameAsProbe.status !== "pass" && sameAsProbe.status !== "not_applicable") {
      factLines.push("尚未完整配置 LinkedIn / YouTube 等官方社媒链接");
    }
    if (factLines.length === 0) {
      if (facts.weakest) {
        factLines.push(`当前最弱维度为 ${facts.weakest.name}（${facts.weakest.score} 分），共 ${facts.passed}/${facts.layers} 层通过检查`);
      } else {
        factLines.push(`当前共通过 ${facts.passed}/${facts.layers} 层搜索与 AI 可见性检查`);
      }
    }

    const fourthKpi: OperatorModuleBannerKpi = metaProbe?.coverage
      ? {
          label: "有搜索摘要",
          value: `${metaProbe.coverage.passed}/${metaProbe.coverage.checked}`,
          tone: metaProbe.coverage.passed < metaProbe.coverage.checked ? "warn" : "ok",
        }
      : {
          label: "体检通过",
          value: `${facts.passed}/${facts.layers}`,
          unit: "层",
          tone: facts.passed < facts.layers ? "warn" : "ok",
        };

    return {
      tag,
      tone,
      summary,
      kpis: [
        {
          label: "健康分",
          value: String(facts.score),
          unit: "分",
          tone: facts.score >= 85 ? "ok" : facts.score >= 65 ? "warn" : "urgent",
        },
        {
          label: "必改",
          value: String(facts.blockers),
          unit: "项",
          tone: facts.blockers > 0 ? "urgent" : "ok",
        },
        {
          label: "建议优化",
          value: String(facts.warnings),
          unit: "项",
          tone: facts.warnings > 0 ? "warn" : undefined,
        },
        fourthKpi,
      ],
      facts: factLines.slice(0, 3),
    };
  }

  if (moduleKey === "structure") {
    const deepCount = analytics.structure.deepPages.length;
    const hasNoTraffic = facts.noTrafficPages != null && facts.latest.collectedDays > 0;
    const noTraffic = hasNoTraffic ? facts.noTrafficPages : null;

    let tag = "结构清晰";
    let tone: OperatorModuleBanner["tone"] = "ok";
    let summary = `全站 ${facts.pages} 个页面路径通畅，从首页最深点击 ${facts.depth} 次可达`;
    if (facts.orphanPages > 0) {
      tag = "需关注";
      tone = "warn";
      summary = `有 ${facts.orphanPages} 个页面缺少站内入口链接，买家和爬虫很难点进去`;
    } else if (noTraffic != null && noTraffic > 0) {
      tag = "需关注";
      tone = "warn";
      summary =
        noTraffic >= Math.ceil(facts.pages * 0.5)
          ? "大部分页面近期没人点进去，建议补充推荐入口"
          : `有 ${noTraffic} 个页面近期没人点进去，建议补充站内入口链接`;
    } else if (deepCount > 0) {
      tag = "层级偏深";
      tone = "warn";
      summary = `有 ${deepCount} 个页面点击深度超过 3 跳，建议把重点产品往前提`;
    }

    const factLines: string[] = [];
    if (noTraffic != null && noTraffic > 0) {
      factLines.push(`${noTraffic} 个页面近期没有访问记录，建议在首页和分类页补推荐入口`);
    }
    if (facts.orphanPages > 0) {
      factLines.push(`检测到 ${facts.orphanPages} 个缺少入站链接的孤立页面，搜索引擎难以发现`);
    }
    if (deepCount > 0) {
      factLines.push(`有 ${deepCount} 个页面点击深度超过 3 跳，可从分类页增加直达链接`);
    }
    if (!hasNoTraffic) {
      factLines.push("暂未采集到页面级访问日志，当前基于全站链接拓扑诊断结构健康度");
    }
    if (factLines.length < 2) {
      factLines.push(
        `全站平均每页拥有 ${analytics.structure.avgInboundLinks.toFixed(1)} 条站内入链，覆盖 ${facts.languages.length || 1} 种语言`,
      );
    }

    return {
      tag,
      tone,
      summary,
      kpis: [
        { label: "页面总数", value: String(facts.pages), unit: "页" },
        noTraffic != null
          ? {
              label: "没人看过",
              value: String(noTraffic),
              unit: "页",
              tone: noTraffic > 0 ? "warn" : "ok",
            }
          : {
              label: "孤立页面",
              value: String(facts.orphanPages),
              unit: "页",
              tone: facts.orphanPages > 0 ? "warn" : "ok",
            },
        {
          label: "最深层级",
          value: String(facts.depth),
          unit: "跳",
          tone: facts.depth > 3 ? "warn" : undefined,
        },
        {
          label: "产品",
          value: facts.products != null ? String(facts.products) : "—",
          unit: facts.products != null ? "款" : undefined,
        },
      ],
      facts: factLines.slice(0, 3),
    };
  }

  if (moduleKey === "articles") {
    const published = facts.articles ?? 0;
    const drafts = facts.articleDrafts ?? 0;
    const covered = facts.operations?.content?.coveredProducts;
    const missingProducts =
      facts.products != null && covered != null ? Math.max(0, facts.products - covered) : null;

    let tag = "持续更新";
    let tone: OperatorModuleBanner["tone"] = "ok";
    let summary =
      missingProducts && missingProducts > 0
        ? `已发布 ${published} 篇文章，还有 ${missingProducts} 款产品暂无配套文章`
        : `已发布 ${published} 篇文章，可按月持续补充买家关心的选型话题`;

    if (drafts > 0) {
      tag = `${drafts} 待审`;
      tone = "warn";
      summary = `已有 ${drafts} 篇文章草稿等待核对发布，当前累计已发 ${published} 篇`;
    } else if (published === 0) {
      tag = "未开始";
      tone = "urgent";
      summary = "还没发过文章，谷歌和 AI 很少主动推荐";
    }

    const kpis: OperatorModuleBannerKpi[] = [
      {
        label: "已发文章",
        value: String(published),
        unit: "篇",
        tone: published === 0 ? "urgent" : "ok",
      },
    ];
    if (drafts > 0) {
      kpis.push({ label: "待审草稿", value: String(drafts), unit: "篇", tone: "warn" });
    }
    kpis.push(
      {
        label: "主推产品",
        value: facts.products != null ? String(facts.products) : "—",
        unit: facts.products != null ? "款" : undefined,
      },
      { label: "语言", value: String(facts.languages.length || 1), unit: "种" },
    );

    const factLines: string[] = [];
    if (published === 0 && drafts === 0) {
      factLines.push("目前没有任何文章发布记录");
      factLines.push(
        facts.products
          ? `建议围绕 ${facts.products} 款主推产品先发 1 篇选型指南`
          : "建议先发 1 篇行业选型或应用指南，承接精准搜索词与 AI 推荐",
      );
    } else {
      if (drafts > 0) {
        factLines.push(`有 ${drafts} 篇文章草稿等待核对参数与文案，确认后即可一键发布`);
      }
      if (covered != null && facts.products != null) {
        factLines.push(`已发布文章覆盖了 ${covered}/${facts.products} 款在册产品`);
      } else {
        factLines.push(`当前累计已发布 ${published} 篇文章，支持 ${facts.languages.length || 1} 种语言输出`);
      }
    }

    return { tag, tone, summary, kpis, facts: factLines };
  }

  // flywheel: 巡检与 FAQ
  const pendingFaqs = facts.pendingFaqs ?? 0;
  const faqProbe = findFaqCoverageProbe(analytics);
  const liveConfigured = analytics.dataSources.liveCheck.configured;
  const liveScheduled = analytics.dataSources.liveCheck.scheduled;

  let tag = "未配置";
  let tone: OperatorModuleBanner["tone"] = "muted";
  let summary = "绑定正式域名后可以开启每天自动巡检";
  if (facts.check === "异常") {
    tag = "巡检异常";
    tone = "urgent";
    summary = "最近一次自动巡检发现失效链接或页面异常，建议优先排查";
  } else if (pendingFaqs > 0) {
    tag = `${pendingFaqs} FAQ`;
    tone = "warn";
    summary = `有 ${pendingFaqs} 条买家常见问题草稿等待审核上线`;
  } else if (facts.check === "通过") {
    tag = "巡检正常";
    tone = "ok";
    summary = `站内 ${facts.pages} 页自动巡检通过，死链与多语言标记运行正常`;
  } else if (liveConfigured) {
    tag = "待巡检";
    tone = "warn";
    summary = "正式域名已配置，等待完成首次线上自动巡检";
  }

  const factLines: string[] = [];
  if (facts.check === "异常") {
    factLines.push("最近一次线上自动巡检存在失败项，请优先核查死链与页面响应");
  } else if (!liveConfigured) {
    factLines.push(`当前仅完成站内 ${facts.pages} 页体检，绑定正式域名后每天自动检查死链与多语言标签`);
  } else {
    factLines.push(`线上自动巡检已${liveScheduled ? "开启定时调度" : "完成基础配置"}，持续监测死链与多语言互链`);
  }
  if (pendingFaqs > 0) {
    factLines.push(`系统已沉淀 ${pendingFaqs} 条买家高频问答草案，确认上线后可提升转化与 AI 引用`);
  } else if (faqProbe?.coverage) {
    factLines.push(`当前产品页买家问答达标率为 ${faqProbe.coverage.passed}/${faqProbe.coverage.checked}`);
  }

  return {
    tag,
    tone,
    summary,
    kpis: [
      {
        label: "自动巡检",
        value: facts.check,
        tone: facts.check === "异常" ? "urgent" : facts.check === "通过" ? "ok" : "warn",
      },
      { label: "体检覆盖", value: String(facts.pages), unit: "页" },
      faqProbe?.coverage
        ? {
            label: "产品页问答达标",
            value: `${faqProbe.coverage.passed}/${faqProbe.coverage.checked}`,
            tone: faqProbe.coverage.passed < faqProbe.coverage.checked ? "warn" : "ok",
          }
        : {
            label: "待审 FAQ",
            value: String(pendingFaqs),
            unit: "条",
            tone: pendingFaqs > 0 ? "warn" : "ok",
          },
    ],
    facts: factLines,
  };
}

/** 为顶部六模块导航栏与“六大模块一句话近况”生成直白、统一的运营状态。 */
export function buildOperatorModuleBriefs(
  modules: ReadonlyArray<{ key: OperatorModuleKey; name: string; shortName: string }>,
  facts: WallFacts,
  analytics: SiteAnalyticsDashboardResponse,
  pending: readonly TodayIssueItem[],
  orders: readonly OperationsWallOrder[],
): OperatorModuleBrief[] {
  const raw = describeModules(facts, analytics, pending);
  const leadForm = describeLeadFormStatus(analytics);
  const orderByModule = new Map<OperatorModuleKey, OperationsWallOrder>();
  for (const order of orders) {
    if (!orderByModule.has(order.module)) orderByModule.set(order.module, order);
  }

  return modules.map((mod) => {
    const order = orderByModule.get(mod.key);
    const activeOrder = order && isWallOrderActive(order);
    const pendingOrderReview = order && (order.review || order.status === "manual");
    const moduleIssues = pending.filter((item) => resolveOperatorModule(item.targetModule) === mod.key);

    let metric = "";
    let valueMain = "";
    let valueSub = "";
    let statusLabel = "运行正常";
    let tone: OperatorTone = "ok";
    let summary = "";
    let navBadge: OperatorNavBadge | undefined;

    if (mod.key === "analytics") {
      const openLeads = facts.newInquiries ?? 0;
      const total30 = facts.latest.inquiries;
      if (openLeads > 0) {
        metric = `${openLeads} 条待跟进`;
        valueMain = String(openLeads);
        valueSub = `条待回复 · 共 ${total30 ?? openLeads} 条`;
        statusLabel = "有新询盘";
        tone = facts.operations?.leads?.waiting24h ? "urgent" : "warn";
        summary = `有 ${openLeads} 条新客户询盘等待回复，近 30 天累计收到 ${total30 ?? openLeads} 条。`;
        navBadge = { text: `${openLeads} 新询盘`, tone: tone === "urgent" ? "urgent" : "warn" };
      } else if (total30 && total30 > 0) {
        metric = `${total30} 条询盘`;
        valueMain = String(total30);
        valueSub =
          facts.latest.visits != null
            ? `条询盘 · ${facts.latest.visits.toLocaleString("zh-CN")} 访问`
            : "条询盘";
        statusLabel = "正常获客";
        tone = "ok";
        summary = `近 30 天收到 ${total30} 条客户询盘${facts.latest.aiInquiries ? `，其中 ${facts.latest.aiInquiries} 条来自 AI 推荐` : ""}。`;
      } else if (facts.latest.visits !== null) {
        metric = `${facts.latest.visits} 次访问`;
        valueMain = facts.latest.visits.toLocaleString("zh-CN");
        valueSub = "次访问 · 0 询盘";
        statusLabel = "暂无询盘";
        tone = facts.online && facts.latest.visits > 0 ? "warn" : leadForm.ok ? "muted" : "warn";
        summary = `近 30 天有 ${facts.latest.visits} 次真人访问，暂未收到询盘，${leadForm.detail}。`;
      } else {
        metric = leadForm.ok ? "表单就绪" : "待核对";
        valueMain = "未采集";
        valueSub = leadForm.ok ? "表单就绪" : "待核对表单";
        statusLabel = "待采集流量";
        tone = leadForm.ok ? "muted" : "warn";
        summary = `暂未采集到客户访问记录；${leadForm.detail}。`;
      }
    } else if (mod.key === "studio") {
      const reviewBlockers = facts.draft ? (facts.operations?.review?.blocking ?? 0) : 0;
      if (facts.draft) {
        metric = reviewBlockers > 0 ? `${reviewBlockers} 项阻断` : "1 份草稿";
        valueMain = facts.online ? "待发布" : "待上线";
        valueSub = reviewBlockers > 0 ? `${reviewBlockers} 项阻断` : "1 份草稿";
        statusLabel = facts.online ? "有改版待审" : "待预览上线";
        tone = reviewBlockers > 0 ? "urgent" : "warn";
        summary = reviewBlockers > 0
          ? `最新改版草稿还有 ${reviewBlockers} 个必须处理的问题，修完后就能上线。`
          : facts.online
            ? "有一份新版页面草稿已生成，预览满意后即可替换线上版本。"
            : "网站初版已经做好，点进来预览确认后就可以正式上线。";
        navBadge = { text: facts.online ? "待发布" : "待上线", tone: reviewBlockers > 0 ? "urgent" : "warn" };
      } else if (facts.online) {
        metric = facts.releaseLabel || "已上线";
        valueMain = facts.releaseLabel || "已上线";
        valueSub = `${facts.pages} 页运行中`;
        statusLabel = "线上运行中";
        tone = "ok";
        summary = `当前线上共 ${facts.pages} 个页面，需要改文案、换图或调布局时直接点这里。`;
      } else {
        metric = "未上线";
        valueMain = "未上线";
        valueSub = `${facts.pages} 页待发布`;
        statusLabel = "准备上线";
        tone = "warn";
        summary = `已生成 ${facts.pages} 个页面，建议先检查首屏展示和询盘按钮，再正式对外发布。`;
        navBadge = { text: "未上线", tone: "warn" };
      }
    } else if (mod.key === "seo-geo") {
      const grade = operatorHealthGrade(facts.score);
      metric = `${facts.score} 分`;
      valueMain = `${facts.score} 分`;
      if (facts.blockers > 0) {
        valueSub = `${facts.blockers} 必改`;
        statusLabel = `${facts.blockers} 项必改`;
        tone = "urgent";
        summary = `体检得分 ${facts.score} 分，发现 ${facts.blockers} 个必须先修的问题，会影响谷歌和 AI 收录。`;
        navBadge = { text: `${facts.blockers} 必改`, tone: "urgent" };
      } else if (facts.warnings > 0) {
        valueSub = `${facts.warnings} 建议`;
        statusLabel = `${facts.warnings} 项可优化`;
        tone = "warn";
        summary = `体检得分 ${facts.score} 分（${grade.label}），无严重故障，另有 ${facts.warnings} 项细节优化后更利于排名。`;
        navBadge = { text: `${facts.warnings} 建议`, tone: "warn" };
      } else {
        valueSub = grade.label;
        statusLabel = grade.label;
        tone = "ok";
        summary = `体检得分 ${facts.score} 分，所有搜索与 AI 推荐基础项都已通过检查。`;
      }
    } else if (mod.key === "structure") {
      const deepCount = analytics.structure.deepPages.length;
      metric = `${facts.pages} 个页面`;
      if (facts.orphanPages > 0) {
        valueMain = String(facts.orphanPages);
        valueSub = "页缺入口";
        statusLabel = "有孤立页";
        tone = "warn";
        summary = `全站共 ${facts.pages} 页，其中 ${facts.orphanPages} 个页面缺少入口链接，客户点不到。`;
        navBadge = { text: `${facts.orphanPages} 缺入口`, tone: "warn" };
      } else if (deepCount > 0) {
        valueMain = String(deepCount);
        valueSub = "页超 3 跳";
        statusLabel = "层级偏深";
        tone = "warn";
        summary = `有 ${deepCount} 个页面需要点击超过 3 次才能打开，建议把热门产品放到靠前位置。`;
        navBadge = { text: `${deepCount} 过深`, tone: "warn" };
      } else if (facts.noTrafficPages && facts.latest.collectedDays > 0) {
        valueMain = String(facts.noTrafficPages);
        valueSub = "页没人看";
        statusLabel = "有未触达页";
        tone = "warn";
        summary = `有 ${facts.noTrafficPages} 个页面近期还没人点进来看，建议检查首页和分类页推荐入口。`;
      } else {
        valueMain = String(facts.pages);
        valueSub = `页 · 最深 ${facts.depth} 跳`;
        statusLabel = "结构清晰";
        tone = "ok";
        summary = `全站 ${facts.pages} 个页面层级顺畅，从首页最多点 ${facts.depth} 次就能到达任意页面。`;
      }
    } else if (mod.key === "articles") {
      const drafts = facts.articleDrafts ?? 0;
      const published = facts.articles ?? 0;
      if (drafts > 0) {
        metric = `${drafts} 篇待审`;
        valueMain = String(drafts);
        valueSub = `篇待审 · 已发 ${published}`;
        statusLabel = "草稿待发布";
        tone = "warn";
        summary = `已有 ${drafts} 篇文章草稿写好等你确认发布，累计已发 ${published} 篇。`;
        navBadge = { text: `${drafts} 待审`, tone: "warn" };
      } else if (published === 0) {
        metric = "0 篇已发";
        valueMain = "0";
        valueSub = "篇已发";
        statusLabel = "建议发首篇";
        tone = facts.online ? "urgent" : "blue";
        summary = facts.products
          ? `目前还没发布过文章，建议围绕 ${facts.products} 款主推产品先发 1 篇选型指南吸引搜索流量。`
          : "目前还没发布过文章，建议发 1 篇行业选型或应用指南帮助谷歌和 AI 认识你。";
      } else {
        metric = `${published} 篇已发`;
        valueMain = String(published);
        valueSub = "篇已发";
        statusLabel = "持续更新中";
        tone = "ok";
        const missing = facts.products != null && facts.operations?.content
          ? Math.max(0, facts.products - facts.operations.content.coveredProducts)
          : 0;
        summary = missing > 0
          ? `已发布 ${published} 篇文章，还有 ${missing} 款产品暂无配套文章，可继续让 AI 补写。`
          : `已发布 ${published} 篇文章，产品覆盖完整，可按月持续更新客户关心的话题。`;
      }
    } else {
      const faqs = facts.pendingFaqs ?? 0;
      metric = facts.check === "异常" ? "巡检异常" : faqs > 0 ? `${faqs} 条待审` : facts.check;
      if (facts.check === "异常") {
        valueMain = "异常";
        valueSub = "发现失效链接";
        statusLabel = "发现异常";
        tone = "urgent";
        summary = "最近一次自动巡检发现网站有打不开的链接或页面异常，建议马上查看修复。";
        navBadge = { text: "异常", tone: "urgent" };
      } else if (faqs > 0) {
        valueMain = String(faqs);
        valueSub = "条 FAQ 待审";
        statusLabel = "问答待确认";
        tone = "warn";
        summary = `系统整理了 ${faqs} 条买家常见问题草稿，确认上线后有助于提升转化与 AI 引用。`;
        navBadge = { text: `${faqs} FAQ`, tone: "warn" };
      } else if (facts.check === "通过") {
        valueMain = "正常";
        valueSub = `覆盖 ${facts.pages} 页`;
        statusLabel = "巡检正常";
        tone = "ok";
        summary = "网站链接和多语言页面定期巡检正常，暂无需要审核的问答草稿。";
      } else if (facts.check === "待巡检") {
        valueMain = "待巡检";
        valueSub = "等待首次执行";
        statusLabel = "待巡检";
        tone = "warn";
        summary = `正式域名已配置，等待完成首次线上巡检（站内已覆盖 ${facts.pages} 页体检）。`;
      } else {
        valueMain = "未配置";
        valueSub = "待绑域名";
        statusLabel = "待配置巡检";
        tone = "muted";
        summary = `当前已覆盖站内 ${facts.pages} 页体检，正式绑定域名后可开启每天自动巡检。`;
      }
    }

    // 若该模块存在正在执行或待审核的 AI 派单，优先在导航上给出醒目提醒。
    if (activeOrder) {
      navBadge = { text: "AI 处理中", tone: "blue", running: true };
    } else if (pendingOrderReview && !navBadge) {
      navBadge = { text: "待确认", tone: "warn" };
    } else if (!navBadge && moduleIssues.some((item) => item.kanbanColumn === "critical")) {
      navBadge = { text: "必改", tone: "urgent" };
    }

    // 若摘要意外为空，用原有模块下一步兜底。
    if (!summary) summary = humanizeOperatorText(raw[mod.key].next);

    return {
      key: mod.key,
      name: mod.name,
      shortName: mod.shortName,
      metric,
      valueMain,
      valueSub,
      statusLabel,
      tone,
      summary,
      navBadge,
      order,
    };
  });
}

/** 构造给运营看的 7 天 / 30 天简洁趋势数据与一句话结论，绝不虚构未采集的访问数字。 */
export function buildOperatorTrendSummary(
  analytics: SiteAnalyticsDashboardResponse,
  facts: WallFacts,
  span: 7 | 30,
): OperatorTrendSummary {
  const hasInquiriesStore = facts.totalInquiries !== null;
  const period = wallPeriod(analytics.lifecycleTimeline.daily, hasInquiriesStore, span);
  const { days, latest } = period;
  const collected = latest.collectedDays > 0;
  const visitsDelta = wallComparison(period, "visits");
  const inquiriesDelta = wallComparison(period, "inquiries");
  const hasTraffic = collected && ((latest.visits ?? 0) > 0 || (latest.crawls ?? 0) > 0);
  const hasInquiries = (latest.inquiries ?? 0) > 0;

  let takeaway: string;
  if (!collected && !hasInquiries) {
    takeaway = facts.online
      ? `最近 ${span} 天暂未采集到访问日志，也尚未收到客户询盘。先确认访问统计已接入、询盘表单能正常提交。`
      : `网站目前尚未正式上线，还没有访客和询盘数据。确认预览效果并上线后，这里每天会自动统计获客走势。`;
  } else if (!collected && hasInquiries) {
    takeaway = `最近 ${span} 天收到 ${latest.inquiries} 条客户询盘${latest.aiInquiries ? `（其中 ${latest.aiInquiries} 条来自 AI 推荐）` : ""}；网站访问日志暂未接入，后续接入后可查看访客转化率。`;
  } else if (!hasTraffic && !hasInquiries) {
    takeaway = `最近 ${span} 天已开启访问监测，暂未记录到访客和询盘。建议先发 1–2 篇产品选型文章并提交搜索引擎收录。`;
  } else {
    const parts: string[] = [];
    if (latest.visits != null) {
      parts.push(`真人访问 ${latest.visits.toLocaleString("zh-CN")} 次${visitsDelta ? `（较上期 ${visitsDelta.label}）` : ""}`);
    }
    if (latest.crawls != null && latest.crawls > 0) {
      parts.push(`谷歌/AI 来抓取 ${latest.crawls.toLocaleString("zh-CN")} 次`);
    }
    if (latest.inquiries != null) {
      parts.push(
        `收到 ${latest.inquiries} 条询盘${latest.aiInquiries ? `，其中 ${latest.aiInquiries} 条来自 AI 推荐` : ""}`,
      );
    }
    takeaway = `近 ${span} 天共记录到${parts.join("，")}。`;
  }

  const points: OperatorTrendPoint[] = days.map((day) => ({
    date: day.date,
    label: day.date.slice(5).replace("-", "/"),
    visits: day.trafficCollected ? day.humanHits : null,
    crawls: day.trafficCollected ? day.botHits : null,
    inquiries: day.inquiriesCount,
    collected: day.trafficCollected,
  }));

  const dailyAvgVisits =
    collected && latest.visits !== null && latest.collectedDays > 0
      ? Number((latest.visits / latest.collectedDays).toFixed(1))
      : null;
  const conversionRateLabel = formatConversionRate(latest.visits, latest.inquiries, collected);

  return {
    span,
    collected,
    hasTraffic,
    hasInquiries,
    visitsTotal: latest.visits,
    crawlsTotal: latest.crawls,
    inquiriesTotal: latest.inquiries,
    aiInquiriesTotal: latest.aiInquiries,
    dailyAvgVisits,
    conversionRateLabel,
    visitsDeltaLabel: visitsDelta?.label,
    inquiriesDeltaLabel: inquiriesDelta?.label,
    takeaway,
    points,
  };
}

/** 将八层技术评分归并为运营一眼能懂的四个业务健康维度进度条。 */
export function buildOperatorDimensionBars(
  analytics: SiteAnalyticsDashboardResponse,
): OperatorDimensionBar[] {
  const byId = new Map<string, number>(analytics.eightLayer.layers.map((layer) => [layer.id, layer.score]));
  const avg = (ids: string[], fallback: number) => {
    const scores = ids.map((id) => byId.get(id)).filter((v): v is number => typeof v === "number");
    if (!scores.length) return fallback;
    return Math.round(scores.reduce((sum, n) => sum + n, 0) / scores.length);
  };
  const base = analytics.eightLayer.weightedScore;
  const items: Array<{ id: string; label: string; hint: string; score: number }> = [
    { id: "findability", label: "搜索可见度", hint: "谷歌与 AI 能否顺利收录", score: avg(["L1", "L2"], base) },
    { id: "content", label: "内容专业度", hint: "产品页与解答够不够完整", score: avg(["L3", "L4", "L5"], base) },
    { id: "trust", label: "参数可信度", hint: "页面数值与官方资料一致", score: avg(["L6"], base) },
    { id: "conversion", label: "速度与转化", hint: "打开速度与询盘入口顺畅", score: avg(["L7", "L8"], base) },
  ];
  return items.map((item) => ({
    ...item,
    tone: item.score >= 85 ? "ok" : item.score >= 70 ? "blue" : item.score >= 55 ? "warn" : "urgent",
  }));
}

/** 将站点 URL 路径整理成运营易读的页面中文标签。 */
function formatReadablePageLabel(rawPath: string): { label: string; subLabel: string } {
  const clean = rawPath.split("?")[0].replace(/\/+$/, "") || "/";
  const parts = clean.split("/").filter(Boolean);
  const localeMap: Record<string, string> = {
    en: "英文",
    zh: "中文",
    de: "德语",
    es: "西语",
    fr: "法语",
    ja: "日语",
    ru: "俄语",
    ar: "阿语",
  };
  const first = parts[0]?.toLowerCase() ?? "";
  const hasLocale = first in localeMap;
  const langPrefix = hasLocale ? localeMap[first] : "";
  const rest = hasLocale ? parts.slice(1) : parts;

  if (clean === "/robots.txt") return { label: "爬虫抓取规则", subLabel: clean };
  if (clean === "/llms.txt") return { label: "AI 索引清单", subLabel: clean };
  if (clean === "/sitemap.xml") return { label: "站点地图", subLabel: clean };
  if (clean === "/specs-catalog.json") return { label: "产品规格库", subLabel: clean };
  if (!rest.length) {
    return { label: langPrefix ? `${langPrefix}首页` : "网站首页", subLabel: clean };
  }
  const head = rest[0].toLowerCase();
  const tail = rest.slice(1).join("/");
  if (head === "products" || head === "product") {
    return {
      label: tail ? `${langPrefix}产品 · ${decodeURIComponent(tail)}` : `${langPrefix}产品总览`,
      subLabel: clean,
    };
  }
  if (head === "contact" || head === "inquiry" || head === "rfq") {
    return { label: `${langPrefix}联系与询价页`, subLabel: clean };
  }
  if (head === "about" || head === "company") {
    return { label: `${langPrefix}关于我们`, subLabel: clean };
  }
  if (head === "articles" || head === "blog" || head === "news" || head === "resources") {
    return {
      label: tail ? `${langPrefix}文章 · ${decodeURIComponent(tail)}` : `${langPrefix}行业文章`,
      subLabel: clean,
    };
  }
  if (head === "faq" || head === "support") {
    return { label: `${langPrefix}常见问题页`, subLabel: clean };
  }
  if (head === "categories" || head === "category" || head === "solutions" || head === "applications") {
    return {
      label: tail ? `${langPrefix}应用/分类 · ${decodeURIComponent(tail)}` : `${langPrefix}产品分类`,
      subLabel: clean,
    };
  }
  return {
    label: `${langPrefix ? `${langPrefix}页 · ` : ""}${decodeURIComponent(rest.join("/"))}`,
    subLabel: clean,
  };
}

const ENGINE_FRIENDLY_NAMES: Record<string, string> = {
  Googlebot: "Google 搜索",
  "OAI-Search": "ChatGPT 搜索",
  "OAI-SearchBot": "ChatGPT 搜索",
  "ChatGPT-User": "ChatGPT 实时访问",
  "OAI-AdsBot": "OpenAI 检索",
  Perplexity: "Perplexity AI",
  PerplexityBot: "Perplexity AI",
  ClaudeBot: "Claude AI",
  "Google-Extended": "Google AI 训练",
  Bingbot: "Bing 搜索",
  YandexBot: "Yandex 搜索",
  Applebot: "Apple 搜索",
  GPTBot: "GPT 训练爬虫",
  "搜索引用": "搜索与 AI 引用",
  "OpenAI 实时": "ChatGPT 实时访问",
  "AI 训练": "AI 训练抓取",
  "其他爬虫": "其他引擎抓取",
};

/** 构造中栏底部「热门页面 / 来访引擎」真实数据热榜，避免重复展示顶栏已有指标。 */
export function buildOperatorCrawlSpotlight(
  analytics: SiteAnalyticsDashboardResponse,
  facts: WallFacts,
): OperatorCrawlSpotlight {
  const hasInquiryProducts = facts.inquiryProducts.length > 0;
  const pages: OperatorCrawlBar[] = [];

  if (hasInquiryProducts) {
    const topCount = Math.max(1, facts.inquiryProducts[0].count);
    for (const prod of facts.inquiryProducts.slice(0, 4)) {
      pages.push({
        id: `prod-${prod.name}`,
        label: prod.name,
        subLabel: "近 30 天产品询盘",
        valueText: `${prod.count} 条询盘`,
        ratio: Math.max(0.14, prod.count / topCount),
        tone: "ok",
        moduleKey: "analytics",
      });
    }
  } else if (analytics.topCrawledPaths.length > 0) {
    const topHits = Math.max(1, analytics.topCrawledPaths[0].hits);
    for (const entry of analytics.topCrawledPaths.slice(0, 4)) {
      const { label, subLabel } = formatReadablePageLabel(entry.path);
      const botHint = entry.bots.length
        ? entry.bots
            .slice(0, 2)
            .map((b) => ENGINE_FRIENDLY_NAMES[b] ?? b)
            .join(" / ")
        : subLabel;
      const isArticle = entry.path.includes("/article") || entry.path.includes("/blog");
      pages.push({
        id: `path-${entry.path}`,
        label,
        subLabel: botHint,
        valueText: `${entry.hits} 次`,
        ratio: Math.max(0.14, entry.hits / topHits),
        tone: "blue",
        moduleKey: isArticle ? "articles" : "seo-geo",
      });
    }
  }

  const radar = buildCrawlerRadar(analytics);
  const engines: OperatorCrawlBar[] = radar.rows.slice(0, 4).map((row) => ({
    id: `engine-${row.id}`,
    label: ENGINE_FRIENDLY_NAMES[row.name] ?? row.name,
    subLabel: radar.collected ? (row.hits > 0 ? "近期已来访" : "近期未触发") : "等待采集",
    valueText: radar.collected ? `${row.hits} 次` : "待采集",
    ratio: radar.collected ? (row.hits > 0 ? Math.max(0.12, row.ratio) : 0.06) : 0,
    tone: row.id.includes("training") ? "warn" : row.hits > 0 ? "ok" : "blue",
    moduleKey: "analytics",
  }));

  const policy = analytics.botPolicy;
  const blockedTrainersCount = [
    !policy.allowGptBot,
    !policy.allowClaudeBot,
    !policy.allowGoogleExtended,
    !policy.allowApplebotExtended,
    !policy.allowCcBot,
    !policy.allowBytespider,
  ].filter(Boolean).length;

  return {
    pages,
    engines,
    hasInquiryProducts,
    collected: radar.collected,
    blockedTrainersCount,
  };
}

/** 构造右栏可无限滚动加载的真实运营清单（优先待办 → 体检细项 → 结构建议 → 零访问页面 → 已完成）。 */
export function buildOperatorFeedItems(
  issues: readonly TodayIssueItem[],
  analytics: SiteAnalyticsDashboardResponse,
  facts: WallFacts,
): OperatorFeedItem[] {
  const feed: OperatorFeedItem[] = [];
  const seenProbeIds = new Set<string>();
  const seenHeadlines = new Set<string>();

  const pending = issues.filter((item) => item.kanbanColumn !== "done");
  const done = issues.filter((item) => item.kanbanColumn === "done");

  const pushIssue = (issue: TodayIssueItem) => {
    const copy = toOperatorIssueCopy(issue, facts);
    const probeId =
      issue.exceptionCard?.relatedProbeId ??
      (issue.id.startsWith("probe-") ? issue.id.slice("probe-".length) : undefined);
    if (probeId) seenProbeIds.add(probeId);
    seenHeadlines.add(copy.headline);
    feed.push({
      id: `issue:${issue.id}`,
      kind: "issue",
      column: issue.kanbanColumn,
      tone: copy.tone,
      badge: copy.badge,
      headline: copy.headline,
      impact: copy.impact,
      step: copy.step,
      moduleKey: copy.moduleKey,
      moduleLabel: copy.moduleLabel,
      actionLabel: operatorTodoActionLabel(issue, facts, Boolean(issue.wallReview || issue.wallOrderId)),
      issue,
    });
  };

  // 1. 所有待办（必改 → 待审 → 建议）
  const orderWeight = { critical: 0, approval: 1, warning: 2, done: 3 } as const;
  for (const issue of [...pending].sort((a, b) => orderWeight[a.kanbanColumn] - orderWeight[b.kanbanColumn])) {
    pushIssue(issue);
  }

  // 2. 尚未入列的真实体检非通过探针
  for (const probe of analytics.eightLayer.probes) {
    if (probe.status === "pass" || seenProbeIds.has(probe.id)) continue;
    const headline = humanizeOperatorText(probe.title);
    if (!headline || seenHeadlines.has(headline)) continue;
    seenProbeIds.add(probe.id);
    seenHeadlines.add(headline);
    const isCritical = probe.status === "fail" && probe.priority === "P0";
    feed.push({
      id: `probe:${probe.id}`,
      kind: "probe",
      column: isCritical ? "critical" : "warning",
      tone: isCritical ? "urgent" : "blue",
      badge: isCritical ? "体检必改" : "体检细节",
      headline,
      impact: humanizeOperatorText(probe.evidence || "该项检查尚未达标，可能影响搜索表现或买家信任。"),
      step: humanizeOperatorText(probe.remediation || "进入 SEO/GEO 优化模块查看具体修复方案。"),
      moduleKey: "seo-geo",
      moduleLabel: "SEO/GEO 优化",
      actionLabel: isCritical ? "AI 修正" : "去优化",
      path: probe.urlOrFile,
    });
  }

  // 3. 真实站内结构优化建议
  for (const rec of analytics.structure.recommendations) {
    const headline = humanizeOperatorText(rec.title);
    if (!headline || seenHeadlines.has(headline)) continue;
    seenHeadlines.add(headline);
    feed.push({
      id: `struct:${rec.id}`,
      kind: "structure",
      column: rec.severity === "blocker" ? "critical" : "warning",
      tone: rec.severity === "blocker" ? "urgent" : "blue",
      badge: "结构优化",
      headline,
      impact: humanizeOperatorText(rec.detail || "页面路径偏深或内链不足，买家和搜索引擎较难发现。"),
      step: "进入网站结构模块，为该批页面补充首页或分类页内链入口。",
      moduleKey: "structure",
      moduleLabel: "网站结构",
      actionLabel: "看方案",
    });
  }

  // 4. 真实零访问高价值页面（仅在真实采集开启后派生，绝不编造）
  if (analytics.dataSources.telemetry.collected && analytics.zeroCrawlPages.length > 0) {
    for (const rawPath of analytics.zeroCrawlPages) {
      const { label } = formatReadablePageLabel(rawPath);
      const headline = `为「${label}」补充访问入口`;
      if (seenHeadlines.has(headline)) continue;
      seenHeadlines.add(headline);
      feed.push({
        id: `page:${rawPath}`,
        kind: "page",
        column: "warning",
        tone: "blue",
        badge: "零访问页",
        headline,
        impact: `页面 ${rawPath} 近期暂无访客和搜索引擎触达，潜在买家很难点进去。`,
        step: "进入网站结构或文章模块，从首页、产品分类页或选型文章中链向该页面。",
        moduleKey: "structure",
        moduleLabel: "网站结构",
        actionLabel: "补入口",
        path: rawPath,
      });
    }
  }

  // 5. 今日已完成事项
  for (const issue of done) {
    pushIssue(issue);
  }

  return feed;
}
