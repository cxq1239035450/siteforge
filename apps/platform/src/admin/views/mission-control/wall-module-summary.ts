import type { MaintenanceDrawerModule, SiteAnalyticsDashboardResponse } from "@siteforge/contracts";
import type { TodayIssueItem } from "./MissionControlTypes";
import { periodResponseTime } from "../analytics/lifecycle";
import { wallComparison, wallIssueText, wallPeriod, type WallFacts } from "./wall-summary";

type ModuleKey = Exclude<MaintenanceDrawerModule, "self-operate">;
type Row = [label: string, value: string, note?: string];
type Tone = "urgent" | "wait" | "ok";

interface ModuleState {
  value: number | string;
  unit?: string;
  tone?: Tone;
  badge?: string;
  rows: Row[];
  next: string;
  action?: TodayIssueItem;
}

/** 发布和采集按 UTC 日期计算，时间不可信时不推断站龄。 */
function since(timestamp: string | undefined, today: string) {
  if (!timestamp) return undefined;
  const days = (Date.parse(today) - Date.parse(timestamp.slice(0, 10))) / 86_400_000;
  return days >= 0 ? (days === 0 ? "今天" : days + " 天前") : undefined;
}

/** 时长只用于未跟进的询盘。跨天保留小时，避免将 25 小时显示为等待两天。 */
function waiting(hours: number) {
  if (hours < 1) return "不足 1 小时";
  return hours < 48 ? hours + " 小时" : Math.floor(hours / 24) + " 天 " + hours % 24 + " 小时";
}

/** 用同一行对照两个观察值，缺少基线时只展示最新记录。 */
function change(before: number | undefined, after: number, unit: string) {
  return (before != null ? before + " → " : "") + after + " " + unit;
}

/** 零询盘时展示提交路径的检查结果，静态检查不代表真实表单已经入库。 */
function checkLeadPath(analytics: SiteAnalyticsDashboardResponse, next: string): ModuleState {
  const probes = analytics.eightLayer.probes;
  const forms = probes.find(p => p.id === "L8_form_exists")?.coverage;
  const ctas = probes.find(p => p.id === "L8_cta_buttons")?.coverage;
  const contacts = probes.find(p => p.id === "L8_email_tel_links");
  const ok = forms && forms.checked > 0 && forms.passed === forms.checked;
  return {
    value: forms ? forms.passed : "暂无询盘",
    unit: forms ? "处有效表单" : "",
    badge: forms ? "暂无询盘" : undefined,
    tone: ok ? undefined : "wait",
    rows: [
      ["有效主按钮", ctas ? ctas.passed + " / " + ctas.checked + " 处" : "待检查", "首屏主按钮能否抵达实际页面或联系方式"],
      ["异常接口", forms ? forms.checked - forms.passed + " 处" : "待检查", "仅验证表单的提交地址"],
      ["邮箱与电话", contacts?.status === "pass" ? "已配置" : contacts ? "需核对" : "待检查"],
    ],
    next: !forms ? next : ok ? next : !forms.checked ? "为产品页增加询盘表单" : "修复表单提交地址",
  };
}

/** 将各专员的第一条未决事项和能说明影响范围的数据配对，已完成事项不会再次出现在提醒中。 */
export function describeModules(
  f: WallFacts, analytics: SiteAnalyticsDashboardResponse, pending: readonly TodayIssueItem[],
): Record<ModuleKey, ModuleState> {
  const { leads, content, review } = f.operations ?? {};
  const { history, structure, lifecycleTimeline, dailySeo } = analytics;
  const { daily, endDate } = lifecycleTimeline;
  const week = wallPeriod(daily, f.totalInquiries != null, 7);
  const recent = daily.slice(-30);
  const before = daily.slice(-60, -30);
  const scoreBaseline = dailySeo.filter(day => day.date < recent[0]?.date).at(-1);
  const lastRelease = history.events.find(event => event.isCurrentRelease);
  const lastPages = lastRelease && dailySeo.filter(day => day.date < lastRelease.date).at(-1)?.pagesCount;
  const releaseDate = since(lastRelease?.date ?? history.publishedAt ?? undefined, endDate);
  const latestBuild = f.draft ? review : undefined;
  const hasVitals = analytics.dataSources.fieldVitals.state === "ok" && analytics.fieldVitals?.lcpP75Ms != null;
  const coverage = f.latest.collectedDays > 0 && f.noTrafficPages != null && f.pages > 0
    ? Math.max(0, f.pages - f.noTrafficPages) : undefined;
  const checks = recent.reduce((n, day) => n + day.liveCheckTotal, 0);
  const passed = recent.reduce((n, day) => n + day.liveCheckPassed, 0);
  const recorded = recent.filter(d => d.trafficCollected);
  const errors4xx = recorded.reduce((n, d) => n + d.status4xx, 0);
  const errors5xx = recorded.reduce((n, d) => n + d.status5xx, 0);
  const previousMs = before.filter(d => d.trafficCollected).length === 30 && f.latest.collectedDays === 30
    ? periodResponseTime(before) ?? undefined : undefined;
  const open = f.newInquiries ?? 0;
  const failed = f.layers - f.passed;
  const design = pending.filter(item => item.targetModule === "studio");
  const leadsDelta = wallComparison(week, "inquiries");
  const seo = pending.find(issue => issue.targetModule === "seo-geo");
  const probeId = seo?.exceptionCard?.relatedProbeId ?? seo?.id.replace(/^probe-/, "");
  const problem = analytics.eightLayer.probes.find(p => p.id === probeId);
  const affected = problem?.coverage?.unit === "page" ? problem.coverage.checked - problem.coverage.passed : 0;
  const coverageNote = "按本站留存的请求路径统计，包含真人访问和爬虫抓取。";
  const waitingText = leads?.oldestHours == null ? undefined : "最早一条已等 " + waiting(leads.oldestHours);
  const noLeads = f.online ? "检查表单与询盘来源" : "上线前验证询盘表单";
  const drafts = f.articleDrafts ?? 0;
  const missing = f.products != null && content ? Math.max(0, f.products - content.coveredProducts) : 0;
  const cards: Record<ModuleKey, ModuleState> = {
    analytics: !f.totalInquiries && !open ? checkLeadPath(analytics, noLeads) : {
      value: open || (f.totalInquiries ?? "暂无询盘"),
      unit: open ? "条待跟进" : f.totalInquiries != null ? "条累计询盘" : "",
      tone: leads?.waiting24h ? "urgent" : open ? "wait" : undefined,
      badge: leads?.waiting24h ? leads.waiting24h + " 条 ≥24h" : open ? "新询盘" : undefined,
      rows: [
        ["近 7 天新增", week.latest.inquiries == null ? "暂无记录" : week.latest.inquiries + " 条" +
          (leadsDelta ? " · " + leadsDelta.label : ""), "与此前 7 个 UTC 自然日的询盘数相比"],
        ["已联系 / 已报价", leads ? leads.contacted + " / " + leads.quoted + " 条" : "未统计", "当前 CRM 跟进状态"],
        ["已成交", leads ? leads.won + " 条" : "未统计", "已标记为成交的询盘"],
      ],
      next: waitingText || (open ? "先跟进新询盘" : leads?.quoted ? "回访 " + leads.quoted + " 条已报价询盘" : noLeads),
    },
    studio: {
      value: design.length || (f.draft ? "候选稿待审" : f.online ? "已上线" : "未上线"),
      unit: design.length ? "项待验收" : "",
      tone: latestBuild?.blocking ? "urgent" : f.draft || design.length || !f.online ? "wait" : "ok",
      badge: f.online ? f.releaseLabel : "未上线",
      rows: [
        latestBuild ? ["候选稿评分", latestBuild.score + " 分"] :
          ["上次发布", releaseDate ?? (f.online ? "日期未知" : "尚未发布")],
        latestBuild ? ["未解决 / 阻断", latestBuild.open + " / " + latestBuild.blocking + " 项"] :
          ["页面变化", change(lastPages, f.pages, "页"), "当前版本发布前最后一次体检与本次的页面数"],
        hasVitals ? ["主内容加载", (analytics.fieldVitals!.lcpP75Ms! / 1000).toFixed(2) + " 秒", "真实访问 LCP 第 75 百分位"] :
          latestBuild ? ["生成日期", since(latestBuild.finishedAt, endDate) ?? "未记录"] :
          ["发布 / 回滚", history.releasesCount + " / " + history.rollbacksCount + " 次"],
      ],
      next: f.draft ? "核对候选稿与线上差异" : f.online ? "复核移动端询价入口" : "检查预览和发布条件",
    },
    "seo-geo": {
      value: f.blockers || f.warnings || failed || (f.layers ? "全部通过" : "待体检"),
      unit: f.blockers ? "项必改" : f.warnings ? "项警告" : failed ? "层未通过" : "",
      tone: f.blockers ? "urgent" : f.warnings || failed ? "wait" : f.layers ? "ok" : undefined,
      badge: f.layers ? f.passed + "/" + f.layers + " 层通过" : undefined,
      rows: [
        ["最弱项", f.weakest ? f.weakest.layer + " " + f.weakest.name + " · " + f.weakest.score + " 分" : "待体检"],
        [scoreBaseline ? "30 天评分" : "技术评分", change(scoreBaseline?.overallScore, f.score, "分")],
        affected ? ["本项涉及", affected + " / " + problem?.coverage?.checked + " 页", problem?.evidence] :
          f.latest.collectedDays ? ["搜索引用抓取", recent.filter(d => d.trafficCollected)
            .reduce((n, d) => n + d.searchCitationHits, 0).toLocaleString("zh-CN") + " 次", "近 30 天搜索与引用爬虫的请求量"] :
            ["警告 / 必改", f.warnings + " / " + f.blockers + " 项"],
      ],
      next: f.searchConnected ? "复核收录与搜索曝光" : "接入搜索数据核对收录",
    },
    structure: {
      value: coverage != null && f.noTrafficPages ? f.noTrafficPages : f.orphanPages || structure.deepPages.length || f.pages,
      unit: coverage != null && f.noTrafficPages ? "页无访问" : f.orphanPages ? "个孤立页" :
        structure.deepPages.length ? "页超过 3 跳" : "个页面",
      tone: f.orphanPages || structure.deepPages.length || (coverage != null && f.noTrafficPages) ? "wait" : undefined,
      badge: coverage != null ? (coverage / f.pages * 100).toFixed(1) + "% 覆盖" : undefined,
      rows: [
        coverage != null ? ["访问覆盖", coverage + " / " + f.pages + " 页", coverageNote] :
          ["平均入链", structure.avgInboundLinks.toFixed(1) + " 条 / 页"],
        ["孤立 / 超 3 跳", f.orphanPages + " / " + structure.deepPages.length + " 页"],
        ["最深页面", f.depth + " 跳"],
      ],
      next: f.orphanPages ? "为孤立页面补入口" : structure.deepPages.length ? "缩短深层页面路径" :
        coverage != null && f.noTrafficPages ? "排查未访问页面入口" : "核对产品到询价页的路径",
    },
    articles: {
      value: drafts || (f.articles ?? "待统计"),
      unit: drafts ? "篇草稿" : f.articles != null ? "篇已发布" : "",
      tone: drafts || !f.articles ? "wait" : undefined,
      badge: drafts && f.articles != null ? "已发 " + f.articles + " 篇" : undefined,
      rows: !f.articles && !drafts && f.products ? [
        ["待覆盖产品", f.products + " 款"],
        ["可用语种", f.languages.join(" / ").toUpperCase() || "未设置"],
        ["待补资料", f.pendingFacts + " 项"],
      ] : [
        ["近 30 天发布", content ? change(content.previous30d, content.published30d, "篇") : "未统计", "前 30 天与近 30 天仍在发布的文章数"],
        ["产品覆盖", content && f.products != null ? content.coveredProducts + " / " + f.products + " 款" : "未统计",
          "已发布文章中关联的在册产品，按款去重"],
        ["最近发文", content?.sinceLastDays != null ? content.sinceLastDays ? content.sinceLastDays + " 天前" : "今天" : f.articles ? "未记录" : "待发首篇"],
      ],
      next: drafts ? "复核草稿与产品信息" : missing ? missing + " 款产品缺少相关文章" : "查看下一篇推荐选题",
    },
    flywheel: {
      value: f.check === "异常" ? "巡检异常" : checks ? (passed / checks * 100).toLocaleString("zh-CN", { maximumFractionDigits: 1 }) + "%" :
        f.check === "未配置" ? "待配置" : f.check,
      unit: checks && f.check !== "异常" ? "巡检通过" : "",
      tone: f.check === "异常" ? "urgent" : f.check === "通过" && checks === passed ? "ok" : "wait",
      badge: checks ? checks + " 次巡检" : undefined,
      rows: !f.latest.collectedDays && !checks ? [
        ["定时巡检", analytics.dataSources.liveCheck.scheduled ? "已启用" : "未启用"],
        ["站内检查范围", f.pages + " 页"],
        ["FAQ 待审", f.pendingFaqs != null ? f.pendingFaqs + " 条" : "待统计"],
      ] : [
        ["4xx / 5xx", f.latest.collectedDays ? errors4xx + " / " + errors5xx + " 次" : "未采集", "近 30 天客户端请求错误与服务端错误次数"],
        ["首字节耗时", f.responseMs != null ? change(previousMs, f.responseMs, "ms") : "未采集", "前 30 天与近 30 天请求的平均首字节耗时"],
        ["FAQ 待审", f.pendingFaqs != null ? f.pendingFaqs + " 条" : "未统计"],
      ],
      next: f.check === "异常" ? "排查最近一次巡检异常" : f.pendingFaqs ? "核对买家问答草案" :
        errors5xx ? "核查 " + errors5xx + " 次服务端错误" : errors4xx ? "排查 " + errors4xx + " 次请求错误" :
          checks ? "近 30 天 " + passed + " 次通过 · " + (checks - passed) + " 次失败" : "核对域名与巡检配置",
    },
  };

  for (const [module, card] of Object.entries(cards)) {
    const task = pending.find(item => item.targetModule === module);
    if (!task || module === "analytics" && open) continue;
    card.action = task;
    card.next = wallIssueText(task, f).label;
    if (module === "seo-geo" && affected) card.next += " · " + affected + " 页";
    if (module === "studio" && latestBuild?.blocking) card.next = "发布前处理 " + latestBuild.blocking + " 项阻断";
  }
  return cards;
}
