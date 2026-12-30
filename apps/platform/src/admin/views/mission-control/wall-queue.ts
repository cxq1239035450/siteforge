import type { OperationsWallOrder, OperationsWallReview, OperationsWallSite } from "@siteforge/contracts";
import { WALL_MODULE_NAMES, WALL_TASKS } from "../../../lib/wall-tasks";
import { getTodayDateKey, type TodayIssueItem } from "./MissionControlTypes";
import { issueReview } from "./wall-routing";

const REVIEW_COPY: Record<OperationsWallReview["kind"], [string, string]> = {
  leads: ["跟进新询盘", "联系买家后，登记已联系或已报价。"],
  candidate: ["核对改版候选稿", "预览候选稿，检查验收结果，确认后再发布。"],
  articles: ["核对文章草稿", "核对各语言版本、产品数据和来源后再发布。"],
  faq: ["审核买家 FAQ", "核对问答内容与事实依据，批准或驳回草案。"],
  bots: ["调整训练爬虫策略", "核对训练爬虫名单后再决定是否拦截。"],
  seo: ["审核 SEO 修复方案", "逐项比较修改前后的内容，再应用或忽略。"],
  links: ["审核内链方案", "核对来源页面和目标页面，再应用或忽略。"],
  proposals: ["审核运营提案", "确认改动范围和依据，批准或驳回提案。"],
};

/** 先归并同一批方案。内链同时属于 SEO 时，优先由网站结构模块接手。 */
function reviewGroups(orders: readonly OperationsWallOrder[], demo: boolean) {
  const groups = new Map<string, { order: OperationsWallOrder; review: OperationsWallReview }>();
  for (const order of orders) {
    const ref = order.review;
    if (order.status !== "review" || !ref) continue;
    const key = demo ? ref.id ?? ref.kind : ref.kind;
    const group = groups.get(key);
    if (!group) groups.set(key, { order, review: { ...ref } });
    else if (ref.ids && group.review.ids) group.review.ids = [...new Set([...group.review.ids, ...ref.ids])];
  }
  const links = groups.get("links")?.review.ids;
  const seo = groups.get("seo")?.review;
  if (links && seo?.ids) {
    seo.ids = seo.ids.filter(id => !links.includes(id));
    if (!seo.ids.length) groups.delete("seo");
  }
  return groups.values();
}

/** 以真实待办为底，给已有关联项补上派单入口，缺少入口的审核产物才新建一行。 */
export function buildWallQueue(issues: readonly TodayIssueItem[], orders: readonly OperationsWallOrder[],
  site?: OperationsWallSite, demo = false): TodayIssueItem[] {
  const rest = [...issues];
  const assigned: TodayIssueItem[] = [];
  const candidate = site?.candidate_id || site?.forge_candidate;
  for (const { order, review } of reviewGroups(orders, demo)) {
    const matches = rest.filter(item => {
      if (demo) return item.id === review.id;
      const ref = issueReview(item, candidate);
      return ref?.kind === review.kind && (!ref.id || (review.ids ? review.ids.includes(ref.id) : !review.id || ref.id === review.id));
    });
    const base = matches.find(item => item.id.startsWith("todo-")) ?? matches.at(0);
    if (base?.kanbanColumn === "done") continue;
    for (const item of matches) rest.splice(rest.indexOf(item), 1);
    const [subject, how] = REVIEW_COPY[review.kind];
    const count = review.ids?.length;
    let title = base?.title ?? (subject + (count ? " · " + count + " 项" : ""));
    if (review.kind === "articles") {
      const article = order.summary.match(/《[^》]+》/)?.[0];
      const total = site?.draft_articles_count ?? 0;
      if (article) title = article + (!demo && total > 1 ? " 等 " + total + " 篇" : "");
      // 已有其它草稿时允许在同一个复核面板切换，默认定位本次派单的文章。
      if (!demo && total > 1) { delete review.id; delete review.ids; }
    }
    if (review.kind === "leads" && site?.new_inquiries_count) title = site.new_inquiries_count + " 条新询盘待跟进";
    if (review.kind === "candidate" && !demo) title = subject;
    assigned.push({
      id: base?.id ?? "order-" + order.id, severity: "todo", baseColumn: "approval", kanbanColumn: "approval",
      layerTag: WALL_MODULE_NAMES[order.module], targetModule: order.module, actionLabel: "处理待办",
      ...base, title, why: order.summary, how, wallReview: review, wallOrderId: order.id,
    });
  }
  // 同类检查只排最新报告；复核报告不会核销真正的故障、草稿或跟进记录。
  const seen = new Set<string>();
  const today = getTodayDateKey();
  for (const order of orders) {
    const checked = order.checkedAt && getTodayDateKey(new Date(order.checkedAt)) === today;
    const pending = order.status === "manual" && !seen.has(order.task);
    if (order.status !== "queued" && order.status !== "running" && order.status !== "failed") seen.add(order.task);
    if (!checked && !pending) continue;
    const linked = order.issueId && rest.find(item => item.id === order.issueId);
    if (pending && linked && !issueReview(linked, candidate)) {
      if (linked.kanbanColumn !== "done") {
        assigned.push({ ...linked, wallOrderId: order.id });
        rest.splice(rest.indexOf(linked), 1);
      }
      continue;
    }
    assigned.push({
      id: "order-" + order.id, severity: "todo", baseColumn: "approval", kanbanColumn: checked ? "done" : "approval",
      layerTag: WALL_MODULE_NAMES[order.module], targetModule: order.module, actionLabel: "复核报告",
      title: order.cardSummary || (WALL_TASKS[order.task].label + " · " + order.summary),
      why: order.summary, how: checked ? "已核对本次诊断，问题状态以复查为准。" : "核对检查结果，按需派发修复任务。",
      wallOrderId: order.id, isAutoCompleted: !!checked, completedAt: order.checkedAt,
    });
  }
  return [...assigned, ...rest];
}

/** 必改事项保留第一位，超过首屏容量时让新派单的待审项也能直接点击。 */
export function visibleWallQueue(pending: readonly TodayIssueItem[]) {
  const first = pending[0]?.kanbanColumn === "critical" ? [pending[0]] : [];
  const remaining = pending.slice(first.length);
  return [...first, ...remaining.filter(item => item.wallOrderId), ...remaining.filter(item => !item.wallOrderId)].slice(0, 5);
}
