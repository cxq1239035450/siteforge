import type {
  BotTier,
  CrawlerEventRecord,
  DailyCrawlerBucket,
  DailySeoSnapshot,
  MonthlyCrawlerBucket,
  SeoLayerId,
  SiteAnalyticsDashboardResponse,
  SiteHistoryEvent,
  SiteLifecycleDayPoint,
  TenantSiteItem,
} from "@siteforge/contracts";

/** 贝蒙阀门尚未接入访问数据且没有在册询盘时，可直接查看演示。其他站点默认展示真实数据。 */
export function shouldPreviewSample(slug: string, snapshot: SiteAnalyticsDashboardResponse | null) {
  return Boolean(slug === "bellmont-valves" && snapshot?.slug === slug &&
    !snapshot.dataSources.telemetry.collected && snapshot.inquiryAttribution.total === 0);
}

/** 按指定基准日期与偏移天数计算 UTC 自然日键 YYYY-MM-DD。 */
function shiftUtcDate(endDateMs: number, offsetDays: number): string {
  return new Date(endDateMs + offsetDays * 86_400_000).toISOString().slice(0, 10);
}

/** 根据偏移天数与小时数生成稳定的 UTC ISO 时间戳。 */
function shiftUtcIso(endDateMs: number, offsetDays: number, hour = 9, minute = 0): string {
  const d = new Date(endDateMs + offsetDays * 86_400_000);
  d.setUTCHours(hour, minute, 0, 0);
  return d.toISOString();
}

/** 确定性伪随机波动函数，保障演示数据曲线自然且每次渲染稳定一致。 */
function wave(dayIndex: number, freq: number, amp: number, phase = 0): number {
  return Math.sin(dayIndex * freq + phase) * amp;
}

/** 基于当前站点元信息生成 120 天全生命周期高保真演示数据，完整展示爬虫、服务运行、文章发布、网站更新、巡检异常恢复与询盘归因等全部看板模块（仅前端预览，绝不写入真实磁盘）。 */
export function buildSiteAnalyticsDemoData(
  base: SiteAnalyticsDashboardResponse,
  site?: TenantSiteItem
): SiteAnalyticsDashboardResponse {
  const totalSpanDays = 120;
  const now = new Date(base.generatedAt);
  const isBellmont = base.slug === "bellmont-valves";
  const todayUtcMs = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate()
  );
  const startOffset = -(totalSpanDays - 1);
  const originDate = shiftUtcDate(todayUtcMs, startOffset);
  const endDate = shiftUtcDate(todayUtcMs, 0);

  const defaultLocale = site?.locales?.[0] ?? "en";
  const secondLocale = site?.locales?.[1] ?? "zh";
  const siteTitle = site?.name ?? base.slug;
  const guidePath = isBellmont ? `/${defaultLocale}/articles/ball-vs-butterfly-valves`
    : `/${defaultLocale}/articles/industrial-selection-guide-2026`;
  const productPath = isBellmont ? `/${defaultLocale}/products/ball-valves` : `/${defaultLocale}/products`;

  // 构造五类事件，兼顾同日多条、发布前后和巡检恢复场景。
  const rawEvents: Array<{ offset: number; hour: number; minute: number; ev: Omit<SiteHistoryEvent, "at" | "date"> }> = [
    {
      offset: startOffset,
      hour: 8,
      minute: 15,
      ev: {
        id: "demo-dep-v1",
        category: "release",
        source: "deployment",
        version: "v1.0",
        title: "首次正式发布上线（v1.0）",
        summary: `完成 ${siteTitle} 企业独立站首版编译与多语种核验，正式对外上线并生成 robots.txt、sitemap.xml 与 llms.txt。`,
        actor: "admin",
        diffs: [
          { label: "首次正式上线", tone: "good" },
          { label: "初始页面 26 页", tone: "neutral" },
        ],
        routes: [`/${defaultLocale}`, "/robots.txt", "/sitemap.xml", "/llms.txt"],
        evidence: "演示样本：deployment.json 首次发布审计记录（action=publish，v1.0）。",
        releaseId: "11111111-1111-4111-8111-111111111111",
      },
    },
    {
      offset: startOffset + 2,
      hour: 10,
      minute: 30,
      ev: {
        id: "demo-seo-base",
        category: "seo",
        source: "seo",
        version: "68 分",
        title: "建立八层 SEO/GEO 健康体检基线（68 分）",
        summary: "首次运行 L1–L8 八层体检：发现 3 项必改阻断（缺结构化规格表、部分产品页缺规范链接、内链深度偏深）。",
        actor: "八层体检引擎",
        diffs: [
          { label: "基线 68 分", tone: "warn" },
          { label: "必改 3 项", tone: "warn" },
          { label: "页面 26 页", tone: "neutral" },
        ],
        evidence: "演示样本：analytics/daily-seo.json 基线快照。",
      },
    },
    {
      offset: startOffset + 4,
      hour: 14,
      minute: 0,
      ev: {
        id: "demo-art-1",
        category: "content",
        source: "article",
        version: `/${defaultLocale.toUpperCase()} 文章`,
        title: isBellmont ? "发布选型指南《球阀与蝶阀如何按压差选型》" : "发布文章：《工业级选型与工况适配全指南（2026）》",
        summary: "面向欧美工程采购商发布首篇深度选型文章，补充技术参数对照表与应用场景 FAQ。",
        actor: "AI 文章中心",
        diffs: [
          { label: `语种 ${defaultLocale.toUpperCase()}`, tone: "good" },
          { label: "选型指南", tone: "neutral" },
        ],
        routes: [guidePath],
        evidence: "演示样本：dossier/articles/articles.json（status=published）。",
      },
    },
    {
      offset: startOffset + 7,
      hour: 9,
      minute: 20,
      ev: {
        id: "demo-bot-first-googlebot",
        category: "traffic",
        source: "crawler",
        version: "Googlebot 首访",
        title: "谷歌搜索爬虫（Googlebot）首次访问本站",
        summary: `搜索与 AI 引用爬虫首次触达本站：当日累计抓取 14 次，首访路径 /${defaultLocale} 与 /sitemap.xml（HTTP 200，86ms）；当前 策略：永久放行。`,
        actor: "Googlebot",
        diffs: [
          { label: "搜索与 AI 引用爬虫", tone: "good" },
          { label: "首日 14 次", tone: "good" },
          { label: "策略：永久放行", tone: "good" },
        ],
        routes: [`/${defaultLocale}`, "/sitemap.xml", "/robots.txt"],
        evidence: "演示样本：analytics/daily-crawler.json 逐类爬虫首次访问留痕（bot=Googlebot，tier=search_citation）。",
      },
    },
    {
      offset: startOffset + 11,
      hour: 10,
      minute: 12,
      ev: {
        id: "demo-bot-first-bingbot",
        category: "traffic",
        source: "crawler",
        version: "Bingbot 首访",
        title: "必应搜索爬虫（Bingbot）首次访问本站",
        summary: `搜索与 AI 引用爬虫首次触达本站：当日累计抓取 9 次，首访路径 /sitemap.xml 与 /${defaultLocale}/products；当前 策略：永久放行。`,
        actor: "Bingbot",
        diffs: [
          { label: "搜索与 AI 引用爬虫", tone: "good" },
          { label: "首日 9 次", tone: "good" },
          { label: "策略：永久放行", tone: "good" },
        ],
        routes: ["/sitemap.xml", `/${defaultLocale}/products`],
        evidence: "演示样本：analytics/daily-crawler.json 逐类爬虫首次访问留痕（bot=Bingbot，tier=search_citation）。",
      },
    },
    {
      offset: startOffset + 14,
      hour: 11,
      minute: 40,
      ev: {
        id: "demo-live-first",
        category: "ops",
        source: "live_check",
        version: "巡检通过",
        title: "首次线上可用性定时巡检通过",
        summary: "正式域名 HTTPS 可达性、核心路由、robots.txt 与 llms.txt 端点校验全部正常。",
        actor: "线上巡检守护",
        diffs: [{ label: "线上巡检 通过", tone: "good" }],
        evidence: "演示样本：operations/live 巡检报告。",
      },
    },
    {
      offset: startOffset + 22,
      hour: 15,
      minute: 10,
      ev: {
        id: "demo-seo-fix-1",
        category: "seo",
        source: "seo",
        version: "78 分",
        title: "八层体检必改项降至 1 项，健康度提升至 78 分（+10）",
        summary: "补齐全部产品页 JSON-LD Product Schema 与双向 hreflang 链接，核心页面深度收敛至 3 层以内。",
        actor: "自运营引擎",
        diffs: [
          { label: "评分 68 → 78 (+10)", tone: "good" },
          { label: "必改 3 → 1", tone: "good" },
        ],
        routes: [`/${defaultLocale}/products`, "/sitemap.xml"],
        evidence: "演示样本：operations/self-operate/ledger.json 已应用 SEO 修复提案。",
      },
    },
    {
      offset: startOffset + 28,
      hour: 16,
      minute: 5,
      ev: {
        id: "demo-bot-first-oai-searchbot",
        category: "traffic",
        source: "crawler",
        version: "OAI-SearchBot 首访",
        title: "ChatGPT 搜索引用爬虫（OAI-SearchBot）首次访问本站",
        summary: "搜索与 AI 引用爬虫首次触达本站：当日累计抓取 19 次，首访路径 /llms.txt 与 /specs-catalog.json（HTTP 200，64ms）；当前 策略：永久放行。",
        actor: "OAI-SearchBot",
        diffs: [
          { label: "搜索与 AI 引用爬虫", tone: "good" },
          { label: "首日 19 次", tone: "good" },
          { label: "策略：永久放行", tone: "good" },
        ],
        routes: ["/llms.txt", "/specs-catalog.json", `/${defaultLocale}/products`],
        evidence: "演示样本：analytics/daily-crawler.json 逐类爬虫首次访问留痕（bot=OAI-SearchBot，tier=search_citation）。",
      },
    },
    {
      offset: startOffset + 35,
      hour: 13,
      minute: 42,
      ev: {
        id: "demo-bot-first-perplexitybot",
        category: "traffic",
        source: "crawler",
        version: "PerplexityBot 首访",
        title: "Perplexity 检索引用爬虫（PerplexityBot）首次访问本站",
        summary: "搜索与 AI 引用爬虫首次触达本站：当日累计抓取 11 次，重点抓取 /llms.txt 与选型指南文章；当前 策略：永久放行。",
        actor: "PerplexityBot",
        diffs: [
          { label: "搜索与 AI 引用爬虫", tone: "good" },
          { label: "首日 11 次", tone: "good" },
          { label: "策略：永久放行", tone: "good" },
        ],
        routes: ["/llms.txt", guidePath],
        evidence: "演示样本：analytics/daily-crawler.json 逐类爬虫首次访问留痕（bot=PerplexityBot，tier=search_citation）。",
      },
    },
    {
      offset: startOffset + 50,
      hour: 17,
      minute: 18,
      ev: {
        id: "demo-bot-first-chatgpt-user",
        category: "traffic",
        source: "crawler",
        version: "ChatGPT-User 首访",
        title: "ChatGPT 实时浏览代理（ChatGPT-User）首次访问本站",
        summary: `ChatGPT 实时/广告爬虫首次触达本站：海外用户在对话中实时唤起联网读取 /${defaultLocale}/products 与 FAQ 页面（当日 7 次）；当前 策略：实时放行。`,
        actor: "ChatGPT-User",
        diffs: [
          { label: "ChatGPT 实时/广告爬虫", tone: "good" },
          { label: "首日 7 次", tone: "good" },
          { label: "策略：实时放行", tone: "good" },
        ],
        routes: [`/${defaultLocale}/products`, `/${defaultLocale}/faq`],
        evidence: "演示样本：analytics/daily-crawler.json 逐类爬虫首次访问留痕（bot=ChatGPT-User，tier=openai_live_ads）。",
      },
    },
    {
      offset: startOffset + 61,
      hour: 8,
      minute: 50,
      ev: {
        id: "demo-bot-first-gptbot",
        category: "traffic",
        source: "crawler",
        version: "GPTBot 首访",
        title: "OpenAI 模型训练爬虫（GPTBot）首次访问本站",
        summary: "AI 训练采集爬虫首次试探抓取 /robots.txt 与目录页（当日 15 次）；随后在第 65 天通过 robots.txt 分流策略定向拦截训练抓取。",
        actor: "GPTBot",
        diffs: [
          { label: "AI 训练采集爬虫", tone: "warn" },
          { label: "首日 15 次", tone: "good" },
          { label: "策略：robots 已拦截", tone: "neutral" },
        ],
        routes: ["/robots.txt", `/${defaultLocale}`],
        evidence: "演示样本：analytics/daily-crawler.json 逐类爬虫首次访问留痕（bot=GPTBot，tier=ai_training）。",
      },
    },
    {
      offset: startOffset + 84,
      hour: 11,
      minute: 35,
      ev: {
        id: "demo-bot-first-claude-searchbot",
        category: "traffic",
        source: "crawler",
        version: "Claude-SearchBot 首访",
        title: "Claude 搜索引用爬虫（Claude-SearchBot）首次访问本站",
        summary: "搜索与 AI 引用爬虫首次触达本站：当日累计抓取 8 次，抓取 /specs-catalog.json 与技术文章页；当前 策略：永久放行。",
        actor: "Claude-SearchBot",
        diffs: [
          { label: "搜索与 AI 引用爬虫", tone: "good" },
          { label: "首日 8 次", tone: "good" },
          { label: "策略：永久放行", tone: "good" },
        ],
        routes: ["/specs-catalog.json", `/${defaultLocale}/faq`],
        evidence: "演示样本：analytics/daily-crawler.json 逐类爬虫首次访问留痕（bot=Claude-SearchBot，tier=search_citation）。",
      },
    },
    // 同日多事件聚类点 1（网站更新 + 文章发布 + FAQ 上线 = 3 条）
    {
      offset: startOffset + 42,
      hour: 9,
      minute: 0,
      ev: {
        id: "demo-dep-v2",
        category: "release",
        source: "deployment",
        version: "v2.0",
        title: "发布新版本上线（v2.0 · 首页转化结构与多语种扩容）",
        summary: "上线全新首屏信任背书与分行业案例矩阵，页面规模从 26 页扩展至 36 页，保留 v1.0 快照支持一键回退。",
        actor: "admin",
        diffs: [
          { label: "页面 26 → 36 (+10)", tone: "good" },
          { label: "快照 22222222", tone: "neutral" },
        ],
        routes: [`/${defaultLocale}`, `/${secondLocale}`, `/${defaultLocale}/cases`],
        evidence: "演示样本：deployment.json 原子发版记录（v2.0）。",
        releaseId: "22222222-2222-4222-8222-222222222222",
      },
    },
    {
      offset: startOffset + 42,
      hour: 11,
      minute: 20,
      ev: {
        id: "demo-art-2",
        category: "content",
        source: "article",
        version: `/${defaultLocale.toUpperCase()} 文章`,
        title: isBellmont ? "发布《化工管线阀体材质与密封件耐腐蚀对照表》" : "发布文章：《高压耐腐材质对比与 ISO 认证核验清单》",
        summary: "沉淀实验室实测参数与认证编号，强化长尾技术词排名与 AI 问答引用可信度。",
        actor: "人工发文",
        diffs: [
          { label: `语种 ${defaultLocale.toUpperCase()}`, tone: "good" },
          { label: "技术深度", tone: "neutral" },
        ],
        routes: [`/${defaultLocale}/articles/corrosion-resistant-material-iso-checklist`],
        evidence: "演示样本：dossier/articles/articles.json。",
      },
    },
    {
      offset: startOffset + 42,
      hour: 15,
      minute: 45,
      ev: {
        id: "demo-faq-1",
        category: "content",
        source: "faq",
        version: "FAQ +8",
        title: "审核并上线 8 条买家询盘沉淀 FAQ",
        summary: "将首批海外采购商关于交期、MOQ 与材质测试报告的高频提问转化为结构化 FAQ 写入事实库。",
        actor: "FAQ 增长飞轮",
        diffs: [
          { label: "已上线 FAQ 8 条", tone: "good" },
          { label: "关联 5 款核心产品", tone: "neutral" },
        ],
        routes: [`/${defaultLocale}/faq`],
        evidence: "演示样本：dossier/drafts/flywheel-faq-proposals.json。",
      },
    },
    {
      offset: startOffset + 54,
      hour: 14,
      minute: 30,
      ev: {
        id: "demo-inq-first",
        category: "traffic",
        source: "inquiry",
        version: "首条询盘",
        title: "商机破零：收到站点首条客户询盘（来源：ChatGPT）",
        summary: "海外工程买家通过 ChatGPT 搜索推荐直达产品规格页并提交完整 RFQ 询盘表单。",
        actor: "询盘归因引擎",
        diffs: [
          { label: "AI 归因首单", tone: "good" },
          { label: "来源 ChatGPT", tone: "good" },
        ],
        evidence: "演示样本：inquiries.jsonl 归因统计（已脱敏）。",
      },
    },
    {
      offset: startOffset + 65,
      hour: 10,
      minute: 15,
      ev: {
        id: "demo-policy-1",
        category: "seo",
        source: "policy",
        version: "robots 策略",
        title: "更新站点爬虫分流治理策略（robots.txt）",
        summary: "永久放行 Googlebot、OAI-SearchBot 与 PerplexityBot 检索引用，拦截 GPTBot / Bytespider / CCBot 批量训练爬取。",
        actor: "admin",
        diffs: [
          { label: "搜索/AI 放行", tone: "good" },
          { label: "拦截训练爬虫 5 类", tone: "neutral" },
        ],
        routes: ["/robots.txt", "/llms.txt"],
        evidence: "演示样本：analytics/seo-policy.json。",
      },
    },
    // 服务异常 + 巡检告警 + 自动回滚演示日（同日 2 条事件）
    {
      offset: startOffset + 78,
      hour: 13,
      minute: 10,
      ev: {
        id: "demo-live-fail",
        category: "ops",
        source: "live_check",
        version: "巡检异常",
        title: "线上可用性巡检未通过：源站延迟抖动与部分 502 异常",
        summary: "巡检检出异常：部分目录页响应超时（TTFB 640ms），当日捕获 7 次 HTTP 5xx 与 4 次 4xx。",
        actor: "线上巡检守护",
        diffs: [
          { label: "异常 2 项", tone: "warn" },
          { label: "TTFB 640ms", tone: "warn" },
        ],
        evidence: "演示样本：operations/history/*-live.json（ok=false）。",
      },
    },
    {
      offset: startOffset + 78,
      hour: 13,
      minute: 28,
      ev: {
        id: "demo-rollback-1",
        category: "release",
        source: "deployment",
        version: "回退 → v2.0",
        title: "执行版本回退：恢复至稳定快照（v2.0）",
        summary: "因临时样式资源包体积异常触发延迟升高，运维立即原子回退至上一稳定版本并校验哈希一致。",
        actor: "admin",
        diffs: [{ label: "目标版本 v2.0", tone: "warn" }],
        evidence: "演示样本：deployment.json（action=rollback）。",
      },
    },
    {
      offset: startOffset + 79,
      hour: 9,
      minute: 10,
      ev: {
        id: "demo-live-recover",
        category: "ops",
        source: "live_check",
        version: "巡检恢复",
        title: "线上可用性巡检恢复通过，响应耗时回落至 98ms",
        summary: "源站缓存与图片压缩策略修复完成，核心路由 2xx 成功率恢复至 99.6%。",
        actor: "线上巡检守护",
        diffs: [
          { label: "线上巡检 通过", tone: "good" },
          { label: "TTFB 恢复 98ms", tone: "good" },
        ],
        evidence: "演示样本：operations/history/*-live.json（ok=true）。",
      },
    },
    // 同日多事件聚类点 2（SEO 阻断清零 + 文章热发布上线 = 2 条）
    {
      offset: startOffset + 94,
      hour: 10,
      minute: 0,
      ev: {
        id: "demo-seo-zero",
        category: "seo",
        source: "seo",
        version: "88 分",
        title: "八层体检必改阻断清零，得分跃升至 88 分（+10）",
        summary: "消除最后 1 项移动端表单触控间距告警与孤岛页问题，L1–L8 全部 8 层门禁首次全绿通过。",
        actor: "八层体检引擎",
        diffs: [
          { label: "评分 78 → 88 (+10)", tone: "good" },
          { label: "必改 1 → 0", tone: "good" },
          { label: "8/8 门禁过关", tone: "good" },
        ],
        evidence: "演示样本：analytics/daily-seo.json。",
      },
    },
    {
      offset: startOffset + 94,
      hour: 14,
      minute: 20,
      ev: {
        id: "demo-dep-art-v3",
        category: "release",
        source: "deployment",
        version: "v3.0",
        title: "文章热发布上线（v3.0 · 2 篇多语种应用案例）",
        summary: "热编译上线《石油化工管线实战案例》与《新能源热管理方案对比》，页面规模增至 44 页。",
        actor: "admin",
        diffs: [
          { label: "文章热发布", tone: "good" },
          { label: "页面 36 → 44 (+8)", tone: "good" },
        ],
        routes: [
          `/${defaultLocale}/articles/petrochemical-pipeline-case-study`,
          `/${defaultLocale}/articles/new-energy-thermal-comparison`,
        ],
        evidence: "演示样本：deployment.json + content-release.json（kind=article）。",
        releaseId: "33333333-3333-4333-8333-333333333333",
      },
    },
    {
      offset: startOffset + 106,
      hour: 11,
      minute: 0,
      ev: {
        id: "demo-maint-scan",
        category: "ops",
        source: "maintenance",
        version: "整站巡检",
        title: "整站死链与多语言巡检全部通过（扫描 48 页）",
        summary: "完成全站 48 个正式页面死链、多语言双向 hreflang 与规范网址扫描，0 死链、0 回链异常。",
        actor: "维护巡检飞轮",
        diffs: [
          { label: "扫描 48 页", tone: "neutral" },
          { label: "死链 0", tone: "good" },
          { label: "Hreflang 异常 0", tone: "good" },
        ],
        evidence: "演示样本：artifacts/maintenance.json。",
      },
    },
    // 最新发版 + 峰值里程碑（近 5 天内）
    {
      offset: -5,
      hour: 9,
      minute: 30,
      ev: {
        id: "demo-dep-v4",
        category: "release",
        source: "deployment",
        version: "v4.0 · 当前线上",
        title: "发布新版本上线（v4.0 · AI 规格目录与 FAQ 飞轮扩容）",
        summary: "上线全新 /specs-catalog.json 结构化参数清单与第 2 批 6 条买家 FAQ，全站扩展至 48 页，体检达 91 分（S 级）。",
        actor: "admin",
        diffs: [
          { label: "当前线上版本", tone: "good" },
          { label: "评分 88 → 91 (+3)", tone: "good" },
          { label: "页面 44 → 48 (+4)", tone: "good" },
        ],
        routes: [`/${defaultLocale}`, "/specs-catalog.json", `/${defaultLocale}/faq`],
        evidence: "演示样本：deployment.json 当前线上快照（v4.0）。",
        releaseId: "44444444-4444-4444-8444-444444444444",
        isCurrentRelease: true,
      },
    },
    {
      offset: -2,
      hour: 16,
      minute: 40,
      ev: {
        id: "demo-peak-day",
        category: "traffic",
        source: "crawler",
        version: "访问峰值",
        title: "规格页集中抓取，单日访问与抓取合计 324 次",
        summary: "Googlebot、OAI-SearchBot 与 PerplexityBot 密集抓取新上线规格页，同日带来 3 条高质量海外询盘。",
        actor: "站点访问遥测",
        diffs: [
          { label: "爬虫 212 次", tone: "good" },
          { label: "真人 112 次", tone: "good" },
          { label: "TTFB 84ms", tone: "neutral" },
        ],
        evidence: "演示样本：analytics/daily-crawler.json 峰值自然日。",
      },
    },
  ];

  if (isBellmont) {
    rawEvents.push({
      offset: -6, hour: 10, minute: 15,
      ev: {
        id: "demo-bellmont-guide", category: "content", source: "article",
        title: "上线浮动球阀与固定球阀选型对照表",
        summary: "把口径、工作压力和阀座密封材料整理成对照表，方便工程采购人员提交询价。",
        actor: "内容主笔专员", routes: [`/${defaultLocale}/products/ball-valves`],
        diffs: [{ label: "新增 1 张规格表", tone: "good" }], evidence: "贝蒙阀门模拟选型数据",
      },
    }, {
      offset: -3, hour: 8, minute: 45,
      ev: {
        id: "demo-bellmont-index", category: "seo", source: "article",
        title: "补齐低温阀门产品页的常见问题和结构化参数",
        summary: "增加低温密封、加长阀盖和介质温度说明，方便检索与对照选型。",
        actor: "SEO/GEO 专员", diffs: [{ label: "完善 3 个产品页", tone: "good" }],
        evidence: "贝蒙阀门模拟页面样本",
      },
    });
  }

  const historyEvents: SiteHistoryEvent[] = rawEvents
    .map(({ offset, hour, minute, ev }) => {
      const at = shiftUtcIso(todayUtcMs, offset, hour, minute);
      return { ...ev, at, date: at.slice(0, 10) };
    })
    .sort((a, b) => b.at.localeCompare(a.at));

  const eventIdsByDate = new Map<string, string[]>();
  for (const ev of historyEvents) {
    const list = eventIdsByDate.get(ev.date);
    if (list) list.push(ev.id);
    else eventIdsByDate.set(ev.date, [ev.id]);
  }

  // 2. 逐日生成 120 天连续生命周期数据（含前 7 天无遥测期、增长爬坡、异常抖动日、巡检与询盘）
  const dailyTimeline: SiteLifecycleDayPoint[] = [];
  const allCrawlerBuckets: DailyCrawlerBucket[] = [];
  const allSeoSnapshots: DailySeoSnapshot[] = [];

  const liveCheckDays = new Set<number>();
  for (let i = 14; i < totalSpanDays; i += 5) liveCheckDays.add(i);
  liveCheckDays.add(78);
  liveCheckDays.add(79);
  liveCheckDays.add(totalSpanDays - 1);

  const seoSnapshotDays = new Set<number>([2, 10, 22, 34, 42, 56, 68, 78, 86, 94, 106, 114, totalSpanDays - 1]);

  let totalInquiries = 0;
  let last30dInquiries = 0;
  let aiInquiriesTotal = 0;
  let aiInquiries30d = 0;
  let liveWindowTotal = 0;
  let liveWindowPassed = 0;

  // 贝蒙示例中的一周明细同时供日表、趋势和月汇总读取，峰值日与上方历史事件一致。
  const bellmontWeek = [
    { visits: 81, leads: 1, ai: 0 }, { visits: 89, leads: 2, ai: 1 },
    { visits: 87, leads: 1, ai: 0 }, { visits: 98, leads: 2, ai: 1 },
    { visits: 112, leads: 3, ai: 2 }, { visits: 100, leads: 1, ai: 0 }, { visits: 104, leads: 2, ai: 1 },
  ];
  for (let i = 0; i < totalSpanDays; i += 1) {
    const offset = startOffset + i;
    const exampleDay = isBellmont ? bellmontWeek[offset + 6] : undefined;
    const date = shiftUtcDate(todayUtcMs, offset);
    const collected = i >= 7;
    const progress = i / (totalSpanDays - 1);

    // 阶梯式 SEO 评分与页面规模演进
    const stageScore =
      i < 22 ? 68 : i < 42 ? 78 : i < 68 ? 82 : i < 94 ? 85 : i < 114 ? 88 : 91;
    const stageBlockers = i < 22 ? 3 : i < 94 ? 1 : 0;
    const stagePages = i < 42 ? 26 : i < 94 ? 36 : i < 114 ? 44 : 48;

    let botHits = 0;
    let searchCitationHits = 0;
    let openaiLiveAdsHits = 0;
    let aiTrainingHits = 0;
    let humanHits = 0;
    let avgTtfbMs: number | null = null;
    let status2xx = 0;
    let status3xx = 0;
    let status4xx = 0;
    let status5xx = 0;

    const byBot: Record<string, number> = {};

    if (collected) {
      const isPeakDay = offset === -2;
      const isIncidentDay = i === 78;
      const postV2Boost = i >= 42 ? 1.28 : 1;
      const postV3Boost = i >= 94 ? 1.24 : 1;

      const baseBot = Math.round(
        (22 + progress * 125 + wave(i, 0.45, 16) + wave(i, 0.14, 10, 1.2)) *
          postV2Boost *
          postV3Boost
      );
      botHits = isPeakDay ? 212 : Math.max(12, baseBot);

      const baseHuman = Math.round(
        (10 + progress * 76 + wave(i, 0.52, 11, 0.7) + wave(i, 0.18, 8, 2.1)) *
          postV2Boost
      );
      humanHits = exampleDay?.visits ?? (isPeakDay ? 112 : Math.max(6, baseHuman));

      searchCitationHits = Math.round(botHits * (i >= 28 ? 0.68 : 0.78));
      openaiLiveAdsHits = i >= 28 ? Math.round(botHits * 0.17) : Math.round(botHits * 0.05);
      aiTrainingHits = Math.max(0, botHits - searchCitationHits - openaiLiveAdsHits);
      if (i >= 65) {
        // 策略收紧后训练爬虫占比明显收敛
        const reducedTraining = Math.max(3, Math.round(aiTrainingHits * 0.38));
        searchCitationHits += aiTrainingHits - reducedTraining;
        aiTrainingHits = reducedTraining;
      }

      const googleShare = Math.round(searchCitationHits * 0.42);
      const bingShare = Math.round(searchCitationHits * 0.22);
      const oaiSearchShare = i >= 28 ? Math.round(searchCitationHits * 0.2) : 0;
      const perplexityShare = i >= 28 ? Math.round(searchCitationHits * 0.1) : 0;
      const claudeSearchShare = Math.max(
        0,
        searchCitationHits - googleShare - bingShare - oaiSearchShare - perplexityShare
      );

      if (googleShare > 0) byBot.Googlebot = googleShare;
      if (bingShare > 0) byBot.Bingbot = bingShare;
      if (oaiSearchShare > 0) byBot["OAI-SearchBot"] = oaiSearchShare;
      if (perplexityShare > 0) byBot.PerplexityBot = perplexityShare;
      if (claudeSearchShare > 0) byBot["Claude-SearchBot"] = claudeSearchShare;
      if (openaiLiveAdsHits > 0) {
        byBot["ChatGPT-User"] = Math.max(1, Math.round(openaiLiveAdsHits * 0.7));
        const ads = openaiLiveAdsHits - byBot["ChatGPT-User"];
        if (ads > 0) byBot["OAI-AdsBot"] = ads;
      }
      if (aiTrainingHits > 0) {
        byBot.GPTBot = Math.max(1, Math.round(aiTrainingHits * 0.52));
        byBot.Bytespider = Math.max(0, Math.round(aiTrainingHits * 0.28));
        const cc = aiTrainingHits - byBot.GPTBot - byBot.Bytespider;
        if (cc > 0) byBot.CCBot = cc;
      }

      const totalHits = botHits + humanHits;
      status4xx = isIncidentDay ? 4 : i % 19 === 0 ? 1 : 0;
      status5xx = isIncidentDay ? 7 : i === 51 ? 2 : 0;
      status3xx = Math.max(1, Math.round(totalHits * 0.04));
      status2xx = Math.max(0, totalHits - status3xx - status4xx - status5xx);

      avgTtfbMs = isPeakDay ? 84 : isIncidentDay
        ? 640
        : i === 51
          ? 295
          : Math.max(
              62,
              Math.round(148 - progress * 48 + wave(i, 0.37, 18, 0.4))
            );

      allCrawlerBuckets.push({
        date,
        totalHits,
        botHits,
        searchCitationHits,
        openaiLiveAdsHits,
        aiTrainingHits,
        humanHits,
        status2xx,
        status3xx,
        status4xx,
        status5xx,
        avgTtfbMs,
        byBot,
      });
    }

    const liveCheckTotal = liveCheckDays.has(i) ? 1 : 0;
    const liveCheckFailed = liveCheckTotal > 0 && i === 78 ? 1 : 0;
    const liveCheckPassed = liveCheckTotal - liveCheckFailed;
    if (offset > -base.days && liveCheckTotal > 0) {
      liveWindowTotal += liveCheckTotal;
      liveWindowPassed += liveCheckPassed;
    }

    // 真实节奏的 B2B 询盘（第 54 天破零后稳步增长）
    let inquiriesCount = 0;
    let aiInquiriesCount = 0;
    if (exampleDay) {
      inquiriesCount = exampleDay.leads;
      aiInquiriesCount = exampleDay.ai;
    } else if (isBellmont && offset >= -29) {
      inquiriesCount = [-27, -22, -18, -13, -9].includes(offset) ? 1 : 0;
      aiInquiriesCount = offset === -13 ? 1 : 0;
    } else if (i === 54) {
      inquiriesCount = 1;
      aiInquiriesCount = 1;
    } else if (offset === -2) {
      inquiriesCount = 3;
      aiInquiriesCount = 2;
    } else if (i > 54 && (i % 4 === 1 || (i > 92 && i % 3 === 0))) {
      inquiriesCount = i > 96 && i % 9 === 0 ? 2 : 1;
      aiInquiriesCount = i % 2 === 0 ? 1 : 0;
    }
    totalInquiries += inquiriesCount;
    aiInquiriesTotal += aiInquiriesCount;
    if (offset >= -29) {
      last30dInquiries += inquiriesCount;
      aiInquiries30d += aiInquiriesCount;
    }

    const hasSeoSnap = seoSnapshotDays.has(i);
    if (hasSeoSnap) {
      const layerScores: Record<SeoLayerId, number> = {
        L1: Math.min(98, stageScore + 4),
        L2: Math.min(100, stageScore + 6),
        L3: Math.min(96, stageScore + 1),
        L4: Math.min(95, stageScore),
        L5: Math.min(97, stageScore + 2),
        L6: Math.min(96, stageScore + 3),
        L7: Math.max(60, stageScore - 5),
        L8: Math.min(94, stageScore - 1),
      };
      allSeoSnapshots.push({
        date,
        overallScore: stageScore,
        layerScores,
        blockerCount: stageBlockers,
        warningCount: stageBlockers > 0 ? 4 : 2,
        pagesCount: stagePages,
        ...(avgTtfbMs !== null ? { avgTtfbMs } : {}),
        inquiriesCount: totalInquiries,
        aiAttributedInquiries: aiInquiriesTotal,
      });
    }

    const statusTotal = status2xx + status3xx + status4xx + status5xx;
    dailyTimeline.push({
      date,
      trafficCollected: collected,
      totalHits: botHits + humanHits,
      botHits,
      searchCitationHits,
      openaiLiveAdsHits,
      aiTrainingHits,
      humanHits,
      avgTtfbMs,
      status2xx,
      status3xx,
      status4xx,
      status5xx,
      httpSuccessRate:
        statusTotal > 0
          ? Number((((status2xx + status3xx) / statusTotal) * 100).toFixed(1))
          : null,
      liveCheckTotal,
      liveCheckPassed,
      liveCheckFailed,
      seoScore: hasSeoSnap ? stageScore : null,
      seoBlockers: hasSeoSnap ? stageBlockers : null,
      pagesCount: hasSeoSnap ? stagePages : null,
      inquiriesCount,
      aiInquiriesCount,
      eventIds: eventIdsByDate.get(date) ?? [],
    });
  }

  // 3. 聚合按月爬虫桶
  const monthMap = new Map<string, MonthlyCrawlerBucket & { _ttfbSum: number; _ttfbWeight: number }>();
  for (const b of allCrawlerBuckets) {
    const m = b.date.slice(0, 7);
    const entry = monthMap.get(m) ?? {
      month: m,
      totalHits: 0,
      botHits: 0,
      searchCitationHits: 0,
      openaiLiveAdsHits: 0,
      aiTrainingHits: 0,
      humanHits: 0,
      avgTtfbMs: 0,
      collectedDays: 0,
      _ttfbSum: 0,
      _ttfbWeight: 0,
    };
    entry.totalHits += b.totalHits;
    entry.botHits += b.botHits;
    entry.searchCitationHits += b.searchCitationHits;
    entry.openaiLiveAdsHits += b.openaiLiveAdsHits;
    entry.aiTrainingHits += b.aiTrainingHits;
    entry.humanHits += b.humanHits;
    entry.collectedDays += 1;
    entry._ttfbSum += b.avgTtfbMs * b.totalHits;
    entry._ttfbWeight += b.totalHits;
    monthMap.set(m, entry);
  }
  const monthlyCrawlers: MonthlyCrawlerBucket[] = Array.from(monthMap.values())
    .map(({ _ttfbSum, _ttfbWeight, ...rest }) => ({
      ...rest,
      avgTtfbMs: _ttfbWeight > 0 ? Math.round(_ttfbSum / _ttfbWeight) : 0,
    }))
    .sort((a, b) => a.month.localeCompare(b.month));

  // 4. 构造近 48 小时实时访问与爬虫流水（24 条多样样本）
  const recentTemplates: Array<{
    minsAgo: number;
    bot: string;
    tier: BotTier;
    path: string;
    status: number;
    ttfbMs: number;
    source: "live_traffic" | "probe";
  }> = [
    { minsAgo: 4, bot: "Googlebot", tier: "search_citation", path: `/${defaultLocale}`, status: 200, ttfbMs: 74, source: "live_traffic" },
    { minsAgo: 11, bot: "OAI-SearchBot", tier: "search_citation", path: "/specs-catalog.json", status: 200, ttfbMs: 62, source: "live_traffic" },
    { minsAgo: 18, bot: "Browser / Direct", tier: "human", path: productPath, status: 200, ttfbMs: 88, source: "live_traffic" },
    { minsAgo: 27, bot: "PerplexityBot", tier: "search_citation", path: "/llms.txt", status: 200, ttfbMs: 55, source: "live_traffic" },
    { minsAgo: 35, bot: "ChatGPT-User", tier: "openai_live_ads", path: guidePath, status: 200, ttfbMs: 96, source: "live_traffic" },
    { minsAgo: 48, bot: "Browser / Direct", tier: "human", path: `/${defaultLocale}/contact`, status: 200, ttfbMs: 82, source: "live_traffic" },
    { minsAgo: 62, bot: "Bingbot", tier: "search_citation", path: "/sitemap.xml", status: 200, ttfbMs: 58, source: "live_traffic" },
    { minsAgo: 79, bot: "GPTBot", tier: "ai_training", path: "/robots.txt", status: 200, ttfbMs: 41, source: "live_traffic" },
    { minsAgo: 95, bot: "Claude-SearchBot", tier: "search_citation", path: `/${defaultLocale}/faq`, status: 200, ttfbMs: 79, source: "live_traffic" },
    { minsAgo: 118, bot: "Browser / Direct", tier: "human", path: `/${defaultLocale}/cases`, status: 200, ttfbMs: 94, source: "live_traffic" },
    { minsAgo: 145, bot: "OAI-SearchBot", tier: "search_citation", path: "/llms.txt", status: 200, ttfbMs: 52, source: "probe" },
    { minsAgo: 146, bot: "Googlebot", tier: "search_citation", path: "/robots.txt", status: 200, ttfbMs: 46, source: "probe" },
    { minsAgo: 180, bot: "Bytespider", tier: "ai_training", path: `/${defaultLocale}`, status: 403, ttfbMs: 38, source: "live_traffic" },
    { minsAgo: 215, bot: "Browser / Direct", tier: "human", path: `/${secondLocale}/products`, status: 200, ttfbMs: 102, source: "live_traffic" },
    { minsAgo: 260, bot: "Perplexity-User", tier: "search_citation", path: `/${defaultLocale}/articles/petrochemical-pipeline-case-study`, status: 200, ttfbMs: 91, source: "live_traffic" },
    { minsAgo: 310, bot: "OAI-AdsBot", tier: "openai_live_ads", path: `/${defaultLocale}`, status: 200, ttfbMs: 85, source: "live_traffic" },
  ];
  const recentBotEvents: CrawlerEventRecord[] = recentTemplates.map((item) => ({
    at: new Date(now.getTime() - item.minsAgo * 60_000).toISOString(),
    bot: item.bot,
    tier: item.tier,
    path: item.path,
    status: item.status,
    ttfbMs: item.ttfbMs,
    source: item.source,
  }));

  // 5. 构造询盘归因分布（总计与每日计数严格一致）
  const allSources = sampleSources(totalInquiries, aiInquiriesTotal);
  const recentSources = sampleSources(last30dInquiries, aiInquiries30d);
  if (isBellmont) {
    Object.assign(allSources, { chatgpt: aiInquiriesTotal, perplexity: 0, claude: 0 });
    Object.assign(recentSources, { google: last30dInquiries - aiInquiries30d - 3, chatgpt: aiInquiries30d,
      direct: 3, bing: 0, perplexity: 0, claude: 0 });
  }
  const rawSources = [
    { source: "google", label: "Google Search" },
    { source: "chatgpt", label: "ChatGPT" },
    { source: "direct", label: "直接访问 (Direct)" },
    { source: "perplexity", label: "Perplexity" },
    { source: "bing", label: "Bing / Copilot" },
    { source: "claude", label: "Claude" },
  ].map(s => ({ ...s, count: allSources[s.source], count30d: recentSources[s.source] }))
    .filter((s) => s.count > 0)
    .sort((a, b) => b.count - a.count)
    .map((s) => ({
      ...s,
      share: totalInquiries > 0 ? Number((s.count / totalInquiries).toFixed(4)) : 0,
    }));

  const demoLayers = base.eightLayer.layers.map((layer) => {
    const scoreByLayer: Record<SeoLayerId, number> = {
      L1: 94,
      L2: 98,
      L3: 90,
      L4: 91,
      L5: 93,
      L6: 92,
      L7: 85,
      L8: 89,
    };
    const nextScore = scoreByLayer[layer.id] ?? 90;
    return {
      ...layer,
      score: nextScore,
      gatePassed: true,
      blockerCount: 0,
      warningCount: layer.id === "L7" ? 1 : 0,
    };
  });

  const dailyWindow = allCrawlerBuckets.slice(-Math.min(base.days, allCrawlerBuckets.length));

  return {
    ...base,
    generatedAt: now.toISOString(),
    lifecycle: {
      ...base.lifecycle,
      totalPages: 48,
    },
    eightLayer: {
      ...base.eightLayer,
      weightedScore: 91,
      grade: "S",
      layers: demoLayers,
    },
    structure: {
      ...base.structure,
      totalPages: 48,
      maxDepth: 3,
      orphanPages: [],
    },
    dailyCrawlers: dailyWindow,
    monthlyCrawlers,
    dailySeo: allSeoSnapshots,
    topCrawledPaths: [
      { path: `/${defaultLocale}`, hits: 2840, lastCrawledAt: recentBotEvents[0].at, bots: ["Googlebot", "OAI-SearchBot", "Bingbot"] },
      { path: productPath, hits: 1920, lastCrawledAt: recentBotEvents[2].at, bots: ["Googlebot", "PerplexityBot", "ChatGPT-User"] },
      { path: "/specs-catalog.json", hits: 1460, lastCrawledAt: recentBotEvents[1].at, bots: ["OAI-SearchBot", "PerplexityBot", "Claude-SearchBot"] },
      { path: "/llms.txt", hits: 1290, lastCrawledAt: recentBotEvents[3].at, bots: ["OAI-SearchBot", "PerplexityBot"] },
      { path: guidePath, hits: 980, lastCrawledAt: recentBotEvents[4].at, bots: ["Googlebot", "ChatGPT-User"] },
      { path: `/${defaultLocale}/faq`, hits: 840, lastCrawledAt: recentBotEvents[8].at, bots: ["Claude-SearchBot", "Googlebot"] },
      { path: `/${defaultLocale}/cases`, hits: 710, lastCrawledAt: recentBotEvents[9].at, bots: ["Googlebot", "Bingbot"] },
      { path: `/${defaultLocale}/contact`, hits: 620, lastCrawledAt: recentBotEvents[5].at, bots: ["Googlebot"] },
    ],
    zeroCrawlPages: isBellmont ? [
      `/${secondLocale}/products/cryogenic-globe-valves`,
      `/${defaultLocale}/products/trunnion-ball-valves`,
      `/${defaultLocale}/downloads/actuator-dimensions`,
      `/${secondLocale}/articles/valve-seat-materials`,
    ] : [
      `/${secondLocale}/legal/privacy`,
      `/${secondLocale}/legal/terms`,
      `/${defaultLocale}/downloads/legacy-2024`,
      `/${secondLocale}/archive/exhibitions`,
    ],
    zeroCrawlPageTotal: 4,
    recentBotEvents,
    inquiryAttribution: {
      total: totalInquiries,
      last30d: last30dInquiries,
      bySource: rawSources,
    },
    fieldVitals: {
      lcpP75Ms: 1780,
      inpP75Ms: 92,
      clsP75: 0.04,
      sampleCount: 1280,
    },
    history: {
      publishedAt: shiftUtcIso(todayUtcMs, startOffset, 8, 15),
      firstEventAt: shiftUtcIso(todayUtcMs, startOffset, 8, 15),
      runningDays: totalSpanDays,
      currentReleaseId: "44444444-4444-4444-8444-444444444444",
      currentVersionLabel: "v4.0",
      releasesCount: 4,
      rollbacksCount: 1,
      scoreFrom: 68,
      scoreNow: 91,
      pagesFrom: 26,
      pagesNow: 48,
      totalEvents: historyEvents.length,
      events: historyEvents,
    },
    lifecycleTimeline: {
      originDate,
      endDate,
      totalDays: totalSpanDays,
      defaultGranularity: "day",
      daily: dailyTimeline,
    },
    dataSources: {
      timezone: "UTC",
      telemetry: {
        collected: true,
        firstDate: shiftUtcDate(todayUtcMs, startOffset + 7),
        lastRecordedAt: recentBotEvents[0].at,
        probeEventsLast48h: 2,
      },
      searchConsole: { connected: false },
      inquiries: {
        storeExists: true,
        lastReceivedAt: isBellmont ? now.toISOString() : shiftUtcIso(todayUtcMs, -2, 17, 12),
      },
      liveCheck: {
        configured: true,
        scheduled: true,
        intervalHours: 24,
        windowTotal: liveWindowTotal,
        windowPassed: liveWindowPassed,
        last: {
          checkedAt: new Date(now.getTime() - 12 * 60_000).toISOString(),
          ok: true,
          failures: [],
        },
      },
      fieldVitals: {
        state: "ok",
        samples: 1280,
        minimum: 30,
        overBudget: [],
      },
    },
  };
}

/** 按同一组演示渠道拆分各期模拟询盘，最后一项消化取整差。 */
function sampleSources(total: number, ai: number): Record<string, number> {
  const chatgpt = Math.round(ai * .56);
  const perplexity = Math.round(ai * .28);
  const google = Math.round((total - ai) * .52);
  const direct = Math.round((total - ai) * .30);
  return { chatgpt, perplexity, claude: ai - chatgpt - perplexity, google, direct, bing: total - ai - google - direct };
}
