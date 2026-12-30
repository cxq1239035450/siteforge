import type {
  MaintenanceCopilotStateResponse, MaintenanceSpecialistId, OperationsWallSite, SpecialistAgentState,
} from "@siteforge/contracts";
import { buildSiteAnalyticsDemoData } from "../site-analytics-demo";
import { periodResponseTime } from "../analytics/lifecycle";
import type { KanbanColumnKey, TodayIssueItem } from "./MissionControlTypes";

type ExampleTask = [KanbanColumnKey, MaintenanceSpecialistId, string, string, string];

const EXAMPLES: ExampleTask[] = [
  ["critical", "struct", "球阀规格书下载失效", "英文选型页的下载链接指向旧文件。", "替换链接，验证买家能否下载。"],
  ["approval", "writer", "低温阀门选型指南", "指南已整理低温介质、阀盖结构和密封形式的选型差异。", "请工程师复核适用温度与材料描述。"],
  ["approval", "design", "蝶阀详情页剖面图", "手机上看不清阀座细节，可能影响买家核对结构。", "核对阀板位置和标注，再确认配图。"],
  ["warning", "seo", "4 个页面的站内链接", "这 4 个页面没有访问记录，原因仍待核对。", "从分类页和下载中心检查链接。"],
  ["warning", "bot", "产品目录的爬虫访问策略", "有一次训练爬虫访问被拒，尚不能判断是否异常。", "对照授权范围检查访问规则。"],
  ["done", "seo", "完成 48 页多语言链接巡检", "英文和第二语种页面的对应关系已核对。", "本次未发现缺失的双向链接。"],
  ["done", "writer", "整理球阀询价常见问题", "买家反复询问压力等级和密封件选型。", "已将高频问题整理为下一轮选题。"],
  ["done", "bot", "核验 AI 检索爬虫访问记录", "监测到规格目录被多个检索服务读取。", "已核对请求状态和响应延迟。"],
  ["done", "design", "完成首页主图移动端适配", "小屏展示需要保留阀体轮廓。", "已复核窄屏裁切。"],
  ["done", "struct", "检查产品页到询盘表单的路径", "询价入口应可从所有产品页到达。", "所有样本产品的询价路径均可访问。"],
];

const AREAS: Record<MaintenanceSpecialistId, string> = {
  struct: "网站结构", writer: "内容审核", design: "视觉审核", seo: "站内结构", bot: "爬虫治理",
};

const FOCUS: Record<MaintenanceSpecialistId, string> = {
  seo: "监测多语言页面的索引覆盖和站内链接。",
  writer: "整理工程采购常见问题与阀门选型指南。",
  bot: "核验搜索与 AI 爬虫对阀门规格目录的访问。",
  design: "复核产品剖面图的清晰度和移动端裁切。",
  struct: "复核产品分类、规格书下载及询价路径。",
};

/** 生成仅在大屏内演练的独立任务，不复用真实站点的派单、提案和任务 ID。 */
export function buildWallDemo(base: MaintenanceCopilotStateResponse) {
  const analytics = buildSiteAnalyticsDemoData(base.analytics);
  analytics.eightLayer.probes = [];
  analytics.structure.deepPages = [];
  const wallSite: OperationsWallSite = {
    status: "online", published: true, locales: ["en", "zh"], products_count: 3, new_inquiries_count: 3,
    published_articles_count: 3, draft_articles_count: 1, pending_faq_drafts_count: 0,
    wall_metrics: {
      leads: { waiting24h: 2, oldestHours: 38, contacted: 5, quoted: 2, won: 4 },
      content: { published30d: 2, previous30d: 0, sinceLastDays: 25, coveredProducts: 2 },
    },
    inquiry_products_30d: [{ name: "球阀", count: 8 }, { name: "蝶阀", count: 5 }, { name: "低温阀", count: 4 }],
  };
  const check = analytics.dataSources.liveCheck;
  const specialists = base.specialists.map<SpecialistAgentState>(({ id, name, roleTitle, targetModule }) => {
    const tasks = EXAMPLES.filter(([column, agent]) => id === agent && column !== "done");
    const review = tasks.some(([column]) => column === "approval");
    return {
      id, name, roleTitle, targetModule, headline: FOCUS[id], status: review ? "attention" : "active",
      statusLabel: review ? "待审核" : "巡检中", metricText: tasks.length + " 项待办",
      pendingCount: tasks.length, evidence: tasks.map(task => task[2]),
    };
  });
  const issues = EXAMPLES.map<TodayIssueItem>(([column, id, title, why, how], index) => ({
    id: "sample-" + index, title, why, how,
    wallReview: column === "approval" ? { kind: id === "writer" ? "articles" : "candidate", id: "sample-" + index } : undefined,
    severity: column === "critical" || column === "warning" ? column : "todo",
    baseColumn: column === "done" ? "warning" : column,
    kanbanColumn: column, layerTag: AREAS[id],
    targetModule: specialists.find(agent => agent.id === id)?.targetModule ?? "analytics",
    actionLabel: "查看样本",
  }));
  const activities = EXAMPLES.slice(5).map<MaintenanceCopilotStateResponse["activities"][number]>(
    ([, id, text], index) => ({
      id: "sample-activity-" + index, specialistId: id,
      specialistName: specialists.find(agent => agent.id === id)?.name ?? "AI 专员",
      text, tone: index % 2 ? "info" : "ok",
      at: new Date(Date.parse(analytics.generatedAt) - (4 + index * 13) * 60_000).toISOString(),
    }),
  );
  return { issues, data: {
    ...base, wallSite, analytics, specialists, activities, exceptions: [], wallOrders: [], generatedAt: analytics.generatedAt,
    uptimeRatio: check.windowTotal ? check.windowPassed / check.windowTotal : 0,
    avgTtfbMs: periodResponseTime(analytics.lifecycleTimeline.daily.slice(-30)) ?? 0,
    activeAgentsCount: specialists.length, totalPages: analytics.lifecycle.totalPages,
    overallScore: analytics.eightLayer.weightedScore, grade: analytics.eightLayer.grade,
    canExecuteAdminActions: false, hasUndoSnapshot: false,
  } };
}
