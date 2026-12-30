import type { OperationsWallModule, OperationsWallOrder, OperationsWallReview, OperationsWallTask } from "@siteforge/contracts";
import { WALL_CHECKS, WALL_TASKS } from "../../../lib/wall-tasks";
import type { TodayIssueItem } from "./MissionControlTypes";

export interface WallPlan {
  tasks: OperationsWallTask[];
  issue?: TodayIssueItem;
  instruction?: string;
  review?: OperationsWallReview;
}

export const ALL_CHECKS = Object.values(WALL_CHECKS);
export const MODULES = Object.keys(WALL_CHECKS) as OperationsWallModule[];
export const TASKS = Object.keys(WALL_TASKS) as OperationsWallTask[];

/** 简短导航口令仅在大屏内展开相应面板，不会新建或审批任务。 */
export function wallDialogCommand(message: string) {
  const text = message.replace(/\s+/g, "").replace(/[。！!]+$/, "").replace(/^(?:请|我要|帮我|给我|麻烦)+/, "");
  if (/^(?:打开|查看|看看|显示|展开)?(?:我的|最近的?)?(?:派单记录|派单进度|派单历史|历史派单|派单结果|任务回执)$/.test(text)) return "records";
  if (/^(?:打开|查看|看看|显示|展开|处理)?(?:所有|全部|今日|今天的?)?(?:待办|待处理)(?:队列|列表|事项|任务)?$/.test(text)) return "tasks";
  if (/^(?:打开|新建|开始)?(?:AI)?派(?:个)?单(?:面板)?$/i.test(text)) return "picker";
}

/** 已存在的业务对象优先复核，不重新生成同类草稿或提案。 */
export function issueReview(issue: TodayIssueItem, candidate?: string): OperationsWallReview | undefined {
  if (issue.kanbanColumn === "done") return;
  if (issue.wallReview) return issue.wallReview;
  if (issue.exceptionCard?.proposalId) return { kind: "proposals", id: issue.exceptionCard.proposalId };
  if (issue.exceptionCard?.actionKind === "toggle_bot_policy") return { kind: "bots" };
  if (issue.id === "todo-studio-draft" && candidate) return { kind: "candidate", id: candidate };
  if (issue.id === "todo-followups") return { kind: "leads" };
  if (issue.id === "todo-article-drafts") return { kind: "articles" };
  if (issue.id === "todo-faq-drafts") return { kind: "faq" };
  if (issue.targetModule === "self-operate") return { kind: "proposals" };
}

/** 绑定待办编号与对应模块，不能由自然语言直接批准上线。 */
export function planIssue(issue: TodayIssueItem, admin: boolean): WallPlan {
  const module = issue.targetModule;
  let task: OperationsWallTask = module === "self-operate" ? "ops_cycle" : WALL_CHECKS[module];
  if (issue.id === "todo-faq-drafts") task = "faq";
  else if (issue.id === "todo-pending-facts") task = "materials";
  else if (issue.id === "todo-first-article" && admin) task = "article_draft";
  else if (issue.exceptionCard?.actionKind === "run_probe") task = "probe";
  else if (issue.exceptionCard?.actionKind === "toggle_bot_policy" && admin) task = "bot_policy";
  else if (module === "seo-geo" && admin) task = "seo_plan";
  else if (module === "structure" && admin && /内链|孤立|孤岛|未触达|入口/.test(issue.title)) task = "link_plan";
  return {
    tasks: [task], issue, review: issueReview(issue),
    instruction: task === "article_draft" ? "写一篇《核心产品选型指南》" : issue.title,
  };
}

/** 只识别清楚的执行指令。疑问、否定和不确定表达留在问答通道。 */
export function routeWallMessage(message: string, focus: TodayIssueItem | undefined, admin: boolean): WallPlan | undefined {
  const text = message.trim();
  if (!text || /[?？]|[吗呢么][。！!]*$|怎么|如何|是否|哪[里些个]|什么|为何|为什么|能否|可不可以|多少|多久|几[条项个篇]|有无|不要|暂不|别[给帮做写发跑]|不[用需必想要准]|取消|停止|仅[仅看]|只[看问读]|假如|如果|能不能|可以不|想了解|解释/.test(text)) return;
  if (/曾经|上次|最近一次|已执行|巡检(结果|记录|情况|时间|报告)|体检(结果|记录|情况|得分|报告)|待办进度|派单记录|查看历史/.test(text) &&
    !/再[次做跑]|重新|立即|派给|交给|运行|安排|执行一次/.test(text)) return;
  if (!/派[给单发]|交给|安排|分配|执行|帮我|请[给把做查]|生成|复查|核[对查验]|诊断|修[复正掉]|检查|体检|排查|跑[一遍下次]|扫[描一]|巡检|拨测|分析|对比|统计|整理|写|起草|创作|改版|修改|调[整成]|换[成为]|改[为成]|补[充齐]|处理|跟进|登记|审[核批]|批准|驳回|发布|拦截|屏蔽|优化|^@/.test(text)) return;
  if (focus && /当前[这的]?[条项]?(?:待办|任务|问题|事项)|这(?:条|项|个)(?:待办|任务|问题|事项)|处理当前|处理选中/.test(text))
    return planIssue(focus, admin);
  if (/(?:六|6|各|所有|全部)(?:个|大)?(?:模块|板块|专员)|全面(?:巡检|检查|体检)|全站大检查/.test(text)) return { tasks: ALL_CHECKS };
  if (/审核|审批|批准|驳回|处理|发布|登记/.test(text) && !/写|生成|起草|新增|复查|检查|派[给单发]|^@/.test(text)) {
    if (/运营提案|自运营/.test(text)) return { tasks: ["ops_cycle"], review: { kind: "proposals" } };
    if (/faq|买家问答/i.test(text)) return { tasks: ["faq"], review: { kind: "faq" } };
    if (/文章|博文|博客/.test(text)) return { tasks: ["articles"], review: { kind: "articles" } };
    if (/询盘|跟进/.test(text)) return { tasks: ["report"], review: { kind: "leads" } };
    if (/内链方案/.test(text)) return { tasks: ["link_plan"], review: { kind: "links" } };
    if (/修复方案|seo方案/i.test(text)) return { tasks: ["seo_plan"], review: { kind: "seo" } };
  }
  const tasks: OperationsWallTask[] = [];
  const parts = text.split(/(?:同时|然后|以及|并且|并(?=检查|生成|写|运行|分析)|[；;、\n]|[，,](?=请|再|检查|生成|写|分析|排查|巡检|运行))/);
  for (const part of parts) {
    let task: OperationsWallTask | undefined;
    if (/写一?篇|写(?:文章|稿|博客)|起草|撰写|创作|(?:生成|写|拟).*(?:文章|指南|博客|选型|文稿|博文|教程|稿件|软文)|(?:文章|博客).*生成.*草稿/.test(part) && !/FAQ|改版|提案/i.test(part)) task = "article_draft";
    else if (/补充资料|待补资料|缺失资料|企业资料|企业档案|待补充.*资料/.test(part)) task = "materials";
    else if (/改版|配色|视觉|样式|版式|首屏|排版|设计|候选|布局|颜色|主页|首页|背景/.test(part) && !/内链|[sS][eE][oO]|标题|结构|抓取/.test(part))
      task = /调整|修改|换[成为]|改[成为]|生成|重新设计|做[个一]|优化|改一下|改版首页|重做/.test(part) ? "design_draft" : "design_review";
    else if (/内链|结构|孤立|孤岛|未触达|未收录|层级|深层|站内链接/.test(part))
      task = /补|优化|修复|生成|方案|修正/.test(part) ? "link_plan" : "structure";
    else if (/提案|自运营/.test(part)) task = "ops_cycle";
    else if (/屏蔽|拦截|禁止|爬虫策略|训练爬虫/.test(part) && /训练|爬虫|抓取|bot/i.test(part)) task = "bot_policy";
    else if (/拨测|爬虫测试/.test(part)) task = "probe";
    else if (/巡检|死链|互链|hreflang|飞轮/i.test(part)) task = "maintenance";
    else if (/faq|常见问题|买家问答/i.test(part)) task = /生成|更新|写/.test(part) ? "maintenance" : "faq";
    else if (/文章|选题|博客|内容发布/.test(part)) task = "articles";
    else if (/seo|geo|八层|体检|必改|收录|搜索|索引|诊断|打分|修复/i.test(part))
      task = /修[复正]|方案|生成|修补|修掉|改掉/.test(part) ? "seo_plan" : "audit";
    else if (/访问|询盘|数据|流量|来源|趋势|转化|跟进|访客/.test(part)) task = "report";
    if (!task) continue;
    const area = WALL_TASKS[task].module;
    const existing = tasks.findIndex(value => WALL_TASKS[value].module === area);
    if (existing === -1) tasks.push(task);
    else if (tasks[existing] === WALL_CHECKS[area]) tasks[existing] = task;
  }
  return tasks.length ? { tasks } : undefined;
}

/** 演示回执与复核编号仅在当前浏览器内生效。 */
export function exampleOrder(order: OperationsWallOrder, issue?: TodayIssueItem, instruction?: string): OperationsWallOrder {
  const examples: Record<OperationsWallTask, string> = {
    report: "2 条超 24 小时 · 最长 38 小时",
    design_review: "蝶阀剖面图 · 复核阀座标注",
    materials: "当前没有待补充的企业资料。",
    design_draft: "已拟定改版候选稿，尚未发布。",
    audit: "体检 91 分 · 8 层通过 · 1 项警告",
    seo_plan: "建议补充产品详情页的搜索摘要，待审核后应用。",
    structure: "已查 48 页 · 4 页无访问记录",
    link_plan: "建议从产品分类页和下载中心为 4 页补充入口。",
    articles: "《低温阀门选型指南》",
    article_draft: "已起草文章，尚未发布。",
    maintenance: "巡检 48 页 · 1 条下载链接失效",
    faq: "球阀询价常见问题已整理，暂无待审 FAQ。",
    probe: "产品目录存在一次训练爬虫访问被拒记录。",
    bot_policy: "建议核对训练爬虫授权范围，检索爬虫维持现状。",
    ops_cycle: "已整理链接修复和选型指南两项提案。",
  };
  const reviews: Partial<Record<OperationsWallTask, OperationsWallReview>> = {
    report: { kind: "leads", id: "sample-leads" },
    design_review: { kind: "candidate", id: "sample-2" },
    design_draft: { kind: "candidate", id: "sample-" + order.id },
    articles: { kind: "articles", id: "sample-1" },
    article_draft: { kind: "articles", id: "sample-" + order.id },
    link_plan: { kind: "links", id: "sample-links" },
    seo_plan: { kind: "seo", id: "sample-seo" },
    bot_policy: { kind: "bots", id: "sample-bots" },
    ops_cycle: { kind: "proposals", id: "sample-ops" },
  };
  const review = reviews[order.task];
  const details: Partial<Record<OperationsWallTask, string[]>> = {
    report: ["近 7 天访问 671 次，较上期下降 12.9%。", "收到 12 条询盘，较上期增加 10 条，其中 AI 来源 5 条。"],
    design_review: ["当前版本 v4.0，5 天前发布。", "请对照阀板位置与剖面图，核对手机端阀座标注。"],
    audit: ["近 30 天技术评分由 85 分提升至 91 分。", "L7 主动投喂得分最低，为 85 分。建议检查产品页的主动提交记录。"],
    structure: ["44 页有访问记录，覆盖 91.7%。", "没有孤立页，最深页面为 3 跳。建议从分类页与下载中心复核未访问页面的入口。"],
    articles: ["已发布 3 篇，近 30 天发布 2 篇。", "已覆盖 2 款产品。待审文章需核对适用温度与材料说明。"],
    maintenance: ["发现英文选型页的球阀规格书下载链接指向旧文件。", "请更新链接后重新下载核验。", "近 30 天平均首字节耗时由 134 ms 降至 103 ms。"],
  };
  const topic = instruction?.match(/《([^》]+)》/)?.[1];
  const summary = order.task === "article_draft" && topic ? "已生成草稿《" + topic + "》，尚未发布" :
    issue && !review ? issue.title + " · " + issue.how : examples[order.task];
  return { ...order, at: new Date().toISOString(), status: review ? "review" : issue || order.task === "audit" ? "manual" : "done", review,
    summary, cardSummary: order.task === "article_draft" && topic ? "《" + topic + "》" : undefined,
    details: issue ? [issue.why] : instruction && /_draft$/.test(order.task) ? [instruction] : details[order.task] ?? [] };
}
