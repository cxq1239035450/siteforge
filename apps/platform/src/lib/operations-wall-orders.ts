import {
  OperationsWallOrderSchema, type OperationsWallOrder, type OperationsWallOrderRequest,
  type OperationsWallReview, type SessionProfile,
} from "@siteforge/contracts";
import { buildTodayPriorityIssues } from "../admin/views/mission-control/MissionControlTypes";
import { wallFacts, wallComparison, wallPeriod } from "../admin/views/mission-control/wall-summary";
import { AdminHttpError } from "./admin-auth";
import { executeSiteMaintenance, getMaintenanceSnapshot } from "./admin-service";
import { reserveWallOrders, updateWallOrders } from "./maintenance-copilot";
import { getOperationsWallState } from "./operations-wall";
import { generateSeoFixProposals } from "./seo-self-optimizer";
import { getSiteAnalyticsDashboard, redactAnalyticsForRole, runLiveBotProbe } from "./site-analytics";
import { generateSiteArticle, listSiteArticlesWorkspace } from "./site-articles";
import { assertSiteSlug } from "./site-job-lock";
import { optimizeSite } from "./site-optimizer";
import { readSelfOperate, runSelfOperateCycle } from "./site-self-operate";
import { pendingWallOrders, WALL_TASKS } from "./wall-tasks";

type Snapshot = Awaited<ReturnType<typeof getOperationsWallState>>;
type Output = Pick<OperationsWallOrder, "summary" | "cardSummary" | "details" | "review" | "status">;

/** 所有模块返回实际执行结果。需要审核的产物只保留入口，核对时再取最新内容。 */
function result(summary: string, details: string[] = [], review?: OperationsWallReview, manual = false, cardSummary?: string): Output {
  return {
    status: review ? "review" : manual ? "manual" : "done",
    summary: summary.slice(0, 400), details: details.filter(Boolean).slice(0, 10).map(line => line.slice(0, 480)),
    ...(review ? { review } : {}),
    ...(cardSummary ? { cardSummary: cardSummary.slice(0, 240) } : {}),
  };
}

/** 与大屏使用同一批日期，未采集的流量不参与比较。 */
function trafficReport(data: Snapshot, instruction: string): Output {
  const facts = wallFacts(data, data.wallSite);
  const span = /(?:^|[^\d十])(?:7|七)\s*(天|日)|近一周/.test(instruction) ? 7 : 30;
  const period = wallPeriod(data.analytics.lifecycleTimeline.daily, facts.totalInquiries != null, span);
  const { visits, inquiries, aiInquiries, collectedDays } = period.latest;
  const traffic = visits == null ? "未采集访问" : "访问 " + visits + " 次";
  const leads = inquiries == null ? "暂无询盘记录" : "询盘 " + inquiries + " 条，其中 AI 来源 " + aiInquiries + " 条";
  const delta = (["visits", "inquiries"] as const).map(key => {
    const diff = wallComparison(period, key);
    return diff ? (key === "visits" ? "访问 " : "询盘 ") + diff.label : "";
  }).filter(Boolean);
  const waits = facts.operations?.leads;
  return result(`近 ${span} 天${traffic}，${leads}`, [
    delta.length ? "较上期 · " + delta.join("，") : "上期或本期数据不足，暂不比较。",
    visits == null ? "检查站点上线状态和访问采集配置。" : `共 ${collectedDays} 天有访问记录，访问按请求次数统计。`,
    span === 30 && facts.inquirySources.length ? "来源 · " + facts.inquirySources.map(s => s.label + " " + s.count + " 条").join("、") : "",
    facts.newInquiries ? `待跟进 ${facts.newInquiries} 条` + (waits?.oldestHours != null
      ? `，已等至少 24 小时的有 ${waits.waiting24h} 条，最早一条已等 ${waits.oldestHours} 小时。` : "") : "",
  ], facts.newInquiries ? { kind: "leads" } : undefined, false,
    facts.newInquiries && waits?.oldestHours != null
      ? "待跟进 " + facts.newInquiries + " 条 · 最长 " + (waits.oldestHours || "不足 1") + " 小时"
      : visits != null && inquiries != null ? span + " 天 · 访问 " + visits + " · 询盘 " + inquiries + " · AI " + aiInquiries : undefined);
}

/** 只提取文章主题。整句派单要求不能被离线生成器当作对外展示的摘要。 */
function articleTopic(text: string) {
  const quoted = text.match(/[《「“]([^》」”]{2,240})[》」”]/)?.[1];
  const topic = (quoted ?? text
    .replace(/^.*?(?:撰写|起草|写|创作|生成|策划)(?:一下|[一1]?[篇份个])?(?:文章草稿|文章|草稿)?(?:关于|主题为|题为|名为)?[：:\s]*/u, "")
    .split(/[，,；;\n](?=重点|请|并|要求|需要|同时|再|然后)/u)[0]
    .replace(/(?:的)?(?:文章草稿|文章|草稿|初稿|博客)?[。！!，,\s]*$/u, "")).trim();
  if (topic.length < 2 || topic.length > 240) {
    throw new AdminHttpError(400, "请提供 2 至 240 字的文章主题，例如《球阀选型指南》");
  }
  return topic;
}

/** 调用板块本身的服务，只有生成草稿和诊断的能力，审批不会根据模型输出触发。 */
async function perform(slug: string, session: SessionProfile, input: OperationsWallOrderRequest,
  data: Snapshot, baseOrigin: string): Promise<Output> {
  const { instruction, task } = input;
  const { wallSite, analytics } = data;
  switch (task) {
    case "report": return trafficReport(data, instruction);
    case "materials": {
      const gaps = wallSite.pending_facts ?? [];
      return result(gaps.length ? "有 " + gaps.length + " 项资料待补充，请根据企业原件核实后再录入。" : "当前没有待补充的资料。",
        gaps, undefined, !!gaps.length);
    }
    case "design_review": {
      const build = wallSite.wall_metrics?.review;
      const id = wallSite.candidate_id || wallSite.forge_candidate;
      const designer = data.specialists.find(item => item.id === "design");
      return result(id ? "已定位待审改版候选稿" : "当前没有待审改版候选稿", [
        build ? `最近构建 ${build.score} 分，${build.open} 项未解决，其中 ${build.blocking} 项阻断。` : "",
        designer?.headline ?? "", ...(designer?.evidence.slice(0, 3) ?? []),
      ], id ? { kind: "candidate", id } : undefined);
    }
    case "design_draft": {
      if (instruction.length < 2 || instruction.length > 500) throw new AdminHttpError(400, "改版要求请控制在 2 至 500 字");
      const { turn } = await optimizeSite(slug, instruction, session.username, undefined, { rememberPreference: false });
      const changes = turn.changes.map(change => change.field + " · " + change.before + " → " + change.after);
      if (turn.status !== "applied" || !turn.build_run_id) {
        return result("本次没有生成新候选稿", [turn.warning ?? turn.reply, ...turn.ignored, ...turn.new_hard_issues], undefined, true);
      }
      return result("改版候选稿已生成，尚未发布", [turn.reply, ...changes], { kind: "candidate", id: turn.build_run_id });
    }
    case "audit":
    case "probe": {
      const latest = task === "probe" ? await runLiveBotProbe(slug, baseOrigin, 30)
        : await getSiteAnalyticsDashboard(slug, 30, { forceRefreshSnapshot: true });
      const { eightLayer } = redactAnalyticsForRole(latest, session.role);
      const issues = eightLayer.probes.filter(p => p.status === "fail" || p.status === "warning");
      return result((task === "probe" ? "已运行爬虫拨测" : "已复查八层体检") +
        `，综合 ${eightLayer.weightedScore} 分，${issues.length} 项需关注`,
        issues.map(p => p.layer + " · " + p.title + " · " + p.remediation), undefined, !!issues.length,
        (task === "probe" ? "拨测 " : "体检 ") + eightLayer.weightedScore + " 分 · " + issues.length + " 项需关注");
    }
    case "seo_plan":
    case "link_plan": {
      const workspace = await generateSeoFixProposals(slug, session);
      const proposals = workspace.proposals.filter(p => p.status === "pending" && (task !== "link_plan" || p.kind === "internal_link"));
      const executable = proposals.filter(p => p.auto_applicable);
      const label = task === "link_plan" ? "内链" : "SEO/GEO";
      return result(proposals.length
        ? `${label}方案 ${proposals.length} 项，${executable.length} 项可确认应用，未发布`
        : "没有可自动生成的" + label + "方案，请按检测位置复核。",
        proposals.length ? proposals.map(p => p.title + " · " + (p.target_route ?? p.target_label)) :
          task === "link_plan" ? analytics.structure.recommendations.map(r => r.title + " · " + r.detail) :
            analytics.eightLayer.probes.filter(p => p.status === "fail" || p.status === "warning").map(p => p.title + " · " + p.remediation),
        proposals.length ? { kind: task === "link_plan" ? "links" : "seo", ids: proposals.map(p => p.id) } : undefined, !proposals.length,
        proposals.length ? proposals.length + " 项方案 · 可应用 " + executable.length + " 项" : "暂无自动方案，请检查建议");
    }
    case "structure": {
      const { structure, dataSources, zeroCrawlPages } = analytics;
      const paths = new Set([...structure.orphanPages, ...structure.deepPages, ...(dataSources.telemetry.collected ? zeroCrawlPages : [])]);
      for (const node of structure.nodes) if (!node.hasH1 || !node.canonicalSelfRef) paths.add(node.path);
      const missing = structure.nodes.filter(n => paths.has(n.path)).sort((a, b) => a.inboundLinks - b.inboundLinks);
      const lines = missing.slice(0, 6).map(n => n.path + " · " + n.inboundLinks + " 条入链 · " +
        (n.isOrphan ? "补站内入口" : !n.hasH1 ? "补一级标题" : !n.canonicalSelfRef ? "核对规范链接" : n.depth > 3 ? "缩短访问路径" : "核对未触达原因"));
      return result(`已查 ${structure.totalPages} 页，孤立页 ${structure.orphanPages.length} 页，超过 3 跳 ${structure.deepPages.length} 页`,
        [...lines, ...structure.recommendations.map(r => r.title + " · " + r.detail)], undefined,
        !!(missing.length || structure.recommendations.length),
        "已查 " + structure.totalPages + " 页 · " + (missing.length ? missing.length + " 页待排查" :
          structure.recommendations.length + " 项结构建议"));
    }
    case "articles": {
      const workspace = await listSiteArticlesWorkspace(slug, session);
      return result(`已发布 ${workspace.published_count} 篇，草稿 ${workspace.draft_count} 篇`,
        workspace.topics.slice(0, 4).map(topic => "建议选题 · " + topic.topic + " · " + topic.reason),
        workspace.draft_count ? { kind: "articles", ids: workspace.articles.filter(a => a.status === "draft").map(a => a.id) } : undefined);
    }
    case "article_draft": {
      const article = await generateSiteArticle(slug, session, {
        action: "generate", topic: articleTopic(instruction),
      });
      const title = article.title.zh || article.title[article.locales[0]];
      return result("已生成草稿《" + title + "》，尚未发布", [
        article.locales.join(" / ").toUpperCase() + " · " + article.sections.length + " 节 · 关联 " + article.relatedProductSlugs.length + " 款产品",
      ], { kind: "articles", id: article.id }, false, "《" + title + "》");
    }
    case "faq":
    case "maintenance": {
      const check = task === "maintenance" ? await executeSiteMaintenance(slug, session.username) : await getMaintenanceSnapshot(slug);
      const count = check?.proposals.filter(p => p.status === "draft_pending_review").length ?? 0;
      return result((task === "maintenance" && check ? `已巡检 ${check.scanned_pages} 页，发现 ${check.broken_links} 条死链、${check.broken_hreflang_pairs} 处语言互链异常。` : "") +
        `待审 FAQ ${count} 条`, task === "maintenance" ? [
          ...(check?.broken_link_items ?? []).map(link => link.source + " → " + link.target),
          ...(check?.broken_hreflang_items ?? []).map(link => link.route + " · " + link.detail),
        ] : [], count ? { kind: "faq" } : undefined, task === "maintenance" && !!(check?.broken_links || check?.broken_hreflang_pairs),
        task === "maintenance" && check ? "死链 " + check.broken_links + " · 互链异常 " + check.broken_hreflang_pairs +
          (count ? " · FAQ " + count : "") : undefined);
    }
    case "bot_policy": {
      const p = analytics.botPolicy;
      const allowed = [p.allowGptBot && "GPTBot", p.allowClaudeBot && "ClaudeBot", p.allowCcBot && "CCBot", p.allowBytespider && "Bytespider"].filter(Boolean);
      return allowed.length ? result("当前允许训练抓取 · " + allowed.join("、"), ["确认前保留原策略。"], { kind: "bots" })
        : result("GPTBot、ClaudeBot、CCBot 和 Bytespider 已全部拦截");
    }
    case "ops_cycle": {
      const report = await runSelfOperateCycle(slug, session.username, { useModel: false });
      const ids = report.total_pending ? (await readSelfOperate(slug)).proposals.filter(p => p.state === "pending").map(p => p.id) : [];
      return result(`新增 ${report.added} 项提案，待审 ${report.total_pending} 项`, [],
        ids.length ? { kind: "proposals", ids } : undefined);
    }
  }
}

/** 根据最新授权站点重新匹配事项，派单不信任客户端提交的任务内容、分数或审批状态。 */
export async function dispatchWallOrders(slug: string, session: SessionProfile, inputs: OperationsWallOrderRequest[],
  baseOrigin: string, checkAccess: () => void) {
  assertSiteSlug(slug);
  if (inputs.some(item => WALL_TASKS[item.task].admin && session.role !== "admin")) {
    throw new AdminHttpError(403, "仅管理员可派发此项任务");
  }
  if (new Set(inputs.map(item => WALL_TASKS[item.task].module)).size !== inputs.length ||
    new Set(inputs.map(item => item.requestId)).size !== inputs.length) {
    throw new AdminHttpError(400, "单次派单不能重复选择板块或单号");
  }
  const input = inputs[0];
  const data = await getOperationsWallState(slug, session, 30);
  const prior = data.wallOrders?.find(order => order.id === input.requestId);
  if (inputs.length === 1 && prior && !prior.batch && prior.task === input.task) return [prior];
  if (input.issueId) {
    const issues = buildTodayPriorityIssues({
      exceptions: data.exceptions, analytics: data.analytics, site: data.wallSite,
      isAdmin: session.role === "admin", pendingOpsCount: data.wallSite.pending_ops_proposals_count ?? 0,
    });
    if (!issues.some(item => item.id === input.issueId && item.kanbanColumn !== "done")) {
      throw new AdminHttpError(409, "所选待办已变化，请刷新后重试");
    }
  }
  checkAccess();
  const orders = pendingWallOrders(inputs);
  const existing = await reserveWallOrders(slug, session, orders);
  if (existing) return existing;
  for (const [index, request] of inputs.entries()) {
    const pending = orders[index];
    try {
      checkAccess();
    } catch (error) {
      await updateWallOrders(slug, session, orders.slice(index).map(order => ({ ...order, status: "failed",
        summary: "账号权限已变化，未执行该任务。" })));
      throw error;
    }
    try {
      const output = await perform(slug, session, request, data, baseOrigin);
      orders[index] = OperationsWallOrderSchema.parse({ ...pending, ...output, at: new Date().toISOString() });
    } catch (error) {
      const reason = error instanceof AdminHttpError ? error.message : "任务没有返回有效结果，请检查模块状态后再试";
      orders[index] = { ...pending, status: "failed", at: new Date().toISOString(), summary: reason.slice(0, 380) };
    }
    const next = orders[index + 1];
    if (next) orders[index + 1] = { ...next, at: new Date().toISOString(), status: "running" };
    await updateWallOrders(slug, session, orders.slice(index, index + 2));
  }
  return orders;
}
