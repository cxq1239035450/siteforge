import type { OperationsWallModule, OperationsWallOrder, OperationsWallOrderRequest, OperationsWallTask } from "@siteforge/contracts";

/** 任务与板块在前后端共用同一映射，调用者不能自行指定执行权限或板块。 */
export const WALL_TASKS: Record<OperationsWallTask, {
  module: OperationsWallModule;
  label: string;
  admin: boolean;
  effect: string;
}> = {
  report: { module: "analytics", label: "分析访问与询盘", admin: false, effect: "对比上期并整理待跟进询盘" },
  design_review: { module: "studio", label: "检查改版候选", admin: false, effect: "核对版本、评分与阻断项" },
  materials: { module: "studio", label: "整理待补资料", admin: false, effect: "核对企业档案中缺少的事实依据" },
  design_draft: { module: "studio", label: "生成改版候选", admin: true, effect: "按指令调整版式或配色，更新候选稿，不发布" },
  audit: { module: "seo-geo", label: "复查八层体检", admin: false, effect: "重新检查分层得分和问题位置" },
  seo_plan: { module: "seo-geo", label: "生成 SEO 修复方案", admin: true, effect: "生成待审修复项，逐项确认后生效" },
  structure: { module: "structure", label: "排查页面与内链", admin: false, effect: "定位孤立页、深层页和入口缺口" },
  link_plan: { module: "structure", label: "生成内链方案", admin: true, effect: "提取可处理的内链改动，确认后应用" },
  articles: { module: "articles", label: "检查文章与选题", admin: false, effect: "整理草稿、产品覆盖和选题缺口" },
  article_draft: { module: "articles", label: "生成文章草稿", admin: true, effect: "按主题生成多语种草稿，不发布" },
  maintenance: { module: "flywheel", label: "运行巡检", admin: false, effect: "检查死链和语言互链，更新待审 FAQ" },
  faq: { module: "flywheel", label: "整理待审 FAQ", admin: false, effect: "列出待审问题与核验依据" },
  probe: { module: "flywheel", label: "运行爬虫拨测", admin: false, effect: "实际拨测各类爬虫的访问结果" },
  bot_policy: { module: "flywheel", label: "核对训练爬虫", admin: true, effect: "检查当前策略，确认后才能拦截" },
  ops_cycle: { module: "flywheel", label: "生成运营提案", admin: true, effect: "汇总 SEO、文章与 FAQ 提案，等待审批" },
};

export const WALL_MODULE_NAMES: Record<OperationsWallModule, string> = {
  analytics: "站点数据", studio: "选区改版", "seo-geo": "SEO/GEO",
  structure: "网站结构", articles: "文章发布", flywheel: "巡检与 FAQ",
};

export const WALL_CHECKS: Record<OperationsWallModule, OperationsWallTask> = {
  analytics: "report", studio: "design_review", "seo-geo": "audit",
  structure: "structure", articles: "articles", flywheel: "maintenance",
};

/** 前端预显示和服务端落盘沿用同一单号与批次顺序。 */
export function pendingWallOrders(requests: OperationsWallOrderRequest[]): OperationsWallOrder[] {
  const at = new Date().toISOString();
  return requests.map(({ requestId, task, issueId }, index) => ({
    id: requestId, task, at, issueId, module: WALL_TASKS[task].module,
    ...(requests.length > 1 ? { batch: { id: requests[0].requestId, index: index + 1, total: requests.length } } : {}),
    status: index ? "queued" : "running", summary: WALL_TASKS[task].label, details: [],
  }));
}

/** 排队和执行中的任务仍需继续收取进度。 */
export function isWallOrderActive(order: OperationsWallOrder) {
  return order.status === "running" || order.status === "queued";
}

/** 保留派单原始结果，关闭已失效的审核入口。 */
export function resolvedWallOrder(order: OperationsWallOrder, summary: string): OperationsWallOrder {
  const { review: _review, cardSummary: _short, ...receipt } = order;
  return { ...receipt, status: "done", summary: summary.slice(0, 400), details: [order.summary, ...order.details].slice(0, 10) };
}

/** 已核对只表示用户读过报告，保留原始检查发现和处置建议。 */
export function checkedWallReport(order: OperationsWallOrder): OperationsWallOrder {
  return { ...order, status: "done", checkedAt: new Date().toISOString() };
}
