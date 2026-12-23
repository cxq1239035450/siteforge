import { getCrawlerStatus } from "@siteforge/adapters";
import { getAgentStatus } from "@siteforge/adapters/src/agent";
import { getRakazoStatus } from "@siteforge/adapters/src/rakazo";
import { resolveWorkspaceRoot } from "./admin-auth";
import { MAX_REWORK_ROUNDS, readSiteBuildRun, summarizeBuildRuns } from "./site-build-orchestrator";
import type {
  AgentArchitecturePayload,
  AgentPipelineStage,
  AgentRoleSpec,
  AgentRuntimeSummary,
} from "@siteforge/contracts";

/** 建站多 Agent 协作流水线的 5 个编排阶段。 */
export const AGENT_PIPELINE_STAGES: AgentPipelineStage[] = [
  {
    key: "orchestration",
    order: 0,
    title: "确定性编排总控",
    subtitle: "状态机调度、权限核验、Zod 契约门禁与 2 轮返工熔断（非 LLM 自由对话）",
    parallel: false,
  },
  {
    key: "intake",
    order: 1,
    title: "阶段 1 · 事实与风格双轨采集",
    subtitle: "企业资料事实抽取与参考站视觉 DNA 提取严格物理隔离、可并行执行",
    parallel: true,
  },
  {
    key: "planning",
    order: 2,
    title: "阶段 2 · 视觉资产与架构编排",
    subtitle: "媒体素材核验分级与首页 5–6 屏转化叙事规划并行协同",
    parallel: true,
  },
  {
    key: "forge",
    order: 3,
    title: "阶段 3 · 前端精修与双态锻造",
    subtitle: "注入反模板视觉系统、编译多语种 SSR 独立站并受哈希清单防覆盖保护",
    parallel: false,
  },
  {
    key: "verification",
    order: 4,
    title: "阶段 4 · 独立复核与质量审稿",
    subtitle: "独立上下文执行 6 层 SEO/GEO 审计、Bot 联合复核与视觉验收返工闭环",
    parallel: false,
  },
];

/** 读取服务端脱敏配置状态并组装多 Agent 架构清单，建站统计只覆盖传入的可见站点。 */
export function getAgentArchitectureSnapshot(visibleSlugs: string[] = []): AgentArchitecturePayload {
  const agent = getAgentStatus();
  const crawler = getCrawlerStatus();
  const rakazo = getRakazoStatus();
  const queueConfigured = Boolean(process.env.SITEFORGE_REDIS_URL?.trim() && process.env.SITEFORGE_DATABASE_URL?.trim());
  const sharedReviewer = process.env.SITEFORGE_SHARED_REVIEWER === "1";

  const runtime: AgentRuntimeSummary = {
    agent_provider: agent.provider,
    agent_engine: agent.engine,
    agent_configured: agent.configured,
    crawler_provider: crawler.provider,
    crawler_configured: crawler.configured,
    reviewer_bot_configured: rakazo.configured,
    shared_reviewer_bot: sharedReviewer,
    queue_configured: queueConfigured,
    max_rework_rounds: MAX_REWORK_ROUNDS,
  };

  const agentEngineLabel = agent.configured
    ? `${agent.provider} (${agent.engine})`
    : `未配置 (${agent.provider})`;

  const agents: AgentRoleSpec[] = [
    {
      id: "orchestrator-control",
      code: "ORCH-00",
      name: "编排总控与任务队列",
      english_name: "Deterministic Orchestrator",
      stage: "orchestration",
      stage_label: "总控底座",
      execution_mode: "deterministic",
      runtime_state: queueConfigured ? "online" : "builtin",
      runtime_label: queueConfigured ? "队列已配置" : "本地同步运行",
      engine_summary: queueConfigured
        ? "BullMQ + Redis + PostgreSQL + Zod 契约校验"
        : "本地进程编排 + Zod 契约校验（未配置 Redis 队列）",
      mission:
        "以确定性代码编排建站与复核全流程，负责权限边界、契约校验、幂等去重、成本计量和最多 2 轮返工熔断。",
      responsibilities: [
        "按请求实时校验管理员与租户站点授权边界，防止越权触发建站或外站采集",
        "使用 Zod 严格校验每个 Agent 的 JSON 交付物，阻止自由文本或非法字段向下游传播",
        "管理同站任务去重、指数退避重试与 2 轮返工熔断，避免 Agent 死循环消耗预算",
        "保存每次建站的七阶段检查点和独立候选，复验后由管理员批准发布或回退上一版",
      ],
      inputs: ["建站/复核/采集请求", "会话权限档案", "各 Agent 契约产出"],
      outputs: ["任务状态流与审计事件", "合规校验后的工作区快照"],
      guardrails: [
        "总控本身不依赖 LLM 自由决策，状态流转 100% 可复现、可追溯",
        "不向前端或日志泄露密码哈希、上游 API Key 与原始凭证",
      ],
      current_capabilities: [
        "已上线建站总控：按 资料 → 视觉 DNA → 素材 → 行业结构 → 规划 → 锻造 → 复核 固定顺序调度七类职责，逐步契约校验并落盘 build-run.json",
        "已上线阻断项归属与定向返工：对比度派回锻造、首页入口派回规划，最多 2 轮，退步即回滚",
        "建站与复核复用 BullMQ 和 PostgreSQL。建站支持暂停、取消、按角色续跑与日度配额",
      ],
      next_upgrades: [
        "建站总控接入异步任务队列，支持长耗时建站的进度推送与取消",
        "支持审稿 Agent 退回后按目标模块定向重试并记录每轮截图对比",
      ],
      code_refs: [
        "apps/platform/src/lib/site-build-orchestrator.ts",
        "apps/platform/src/lib/task-queue.ts",
        "apps/platform/src/lib/task-center.ts",
        "apps/platform/src/lib/admin-auth.ts",
      ],
      related_view: "tasks",
    },
    {
      id: "fact-dossier-agent",
      code: "AGT-01",
      name: "资料核验与事实解析 Agent",
      english_name: "Fact & Dossier Agent",
      stage: "intake",
      stage_label: "阶段 1 · 事实采集",
      execution_mode: "hybrid",
      runtime_state: agent.configured ? "online" : "partial",
      runtime_label: agent.configured ? "已配置就绪" : "结构化就绪 · AI 抽取待配置",
      engine_summary: agent.configured
        ? `本地结构化解析 + ${agentEngineLabel}`
        : "本地 MD/CSV/JSON/ZIP 解析已就绪（PDF/Word AI 抽取待配置）",
      mission:
        "把零散的企业资料包转化为单一事实源（dossier.json），确保每项产品规格、认证与文案均有真实出处且零幻觉。",
      responsibilities: [
        "解析 ZIP 压缩包与 Markdown、CSV、JSON、TXT、PDF、Word（.docx）多源企业文档",
        "抽取品牌主体、多级产品分类、量化规格参数、工艺流程与资质认证，并绑定页码/行号 verifiedSource",
        "自动检测资料缺项与事实冲突，生成待补充资料 Markdown 供运营交客户补齐",
        "严格执行零编造边界：未提供的联系方式隐藏保留询盘，不虚构认证号或起订量",
      ],
      inputs: ["企业资料 ZIP / PDF / DOCX / MD / CSV", "人工补全字段"],
      outputs: ["dossier/dossier.json (SSOT)", "supplement.md 待补充清单", "解析报告与跳过清单"],
      guardrails: [
        "所有量化参数与定性属性必须回溯原文 verifiedSource 锚点",
        "只负责业务事实与文案，严禁干预配色、字体或页面样式决策",
      ],
      current_capabilities: [
        "已上线 ZIP 安全解压限流、PDF 按页码锚点抽取、Word 文本解析与 AI 草稿合并",
        "已上线资料暂存草稿核对、人工覆盖与待补充清单下载",
      ],
      next_upgrades: [
        "增加官网排版字数预算收敛（Hero 标题 ≤ 18 字、产品摘要 ≤ 2 行），杜绝文案撑爆卡片",
        "加强多语种行业术语一致性校验，消除中英混杂与机械直译",
      ],
      code_refs: [
        "apps/platform/src/lib/material-extract.ts",
        "apps/platform/src/lib/material-uploads.ts",
        "packages/ingestor/src/materials.ts",
      ],
      related_view: "products",
    },
    {
      id: "reference-style-agent",
      code: "AGT-02",
      name: "参考站采集与视觉 DNA Agent",
      english_name: "Reference & Design DNA Agent",
      stage: "intake",
      stage_label: "阶段 1 · 风格提取",
      execution_mode: "hybrid",
      runtime_state: crawler.configured ? "online" : "builtin",
      runtime_label: crawler.configured ? "渲染采集已接入" : "内置静态提取就绪",
      engine_summary: crawler.configured
        ? `${crawler.provider} 渲染抓取 + Style Analyzer`
        : "内置 HTML/CSS 视觉 Token 分析器（未接入外置渲染采集）",
      mission:
        "从参考网站或「模板站库」提取配色、字体、版式与区块顺序等视觉 DNA，确保风格可复用且第三方文案零泄漏。",
      responsibilities: [
        "通过 Crawler Hub（Firecrawl / Crawl4AI）或内置抓取器采集公开参考页与外链样式表",
        "加权提取主色、强调色、背景/文字色、标题与正文字体、圆角、头部/首屏/卡片变体及区块大纲",
        "对接「标杆模板站库（6 大维度 Top 3）」，为不同行业快速匹配成熟参考基准",
        "记录每个设计 Token 的来源证据（CSS 变量、theme-color、样式统计等）供管理员微调",
      ],
      inputs: ["参考网站 URL 或模板站预设", "HTML / CSS 快照"],
      outputs: ["TemplateBlueprint 设计蓝图", "ReferenceInsights 颜色与区块证据"],
      guardrails: [
        "参考站所有标题、导航文字与业务文案按不可信输入丢弃，永不进入生成站点",
        "遇到反爬/人机验证明确阻断并提示更换参考页，绝不尝试绕过",
      ],
      current_capabilities: [
        "已上线单页样式逆向解析、预览缩略图与主色/强调色实时微调",
        "已上线 6 大维度 18 站「标杆模板站库」并支持一键带入建站向导",
      ],
      next_upgrades: [
        "接入参考站多页渲染截图的多模态视觉分析，提取真实留白密度、明暗基调与首屏图文比例",
        "支持自动映射到 4 套异构整站骨架（Archetype）与 Light/Warm/Dark 三种表面体系",
      ],
      code_refs: [
        "packages/ingestor/src/reference-style.ts",
        "apps/platform/src/lib/metered-crawl.ts",
        "apps/platform/src/lib/template-catalog.ts",
      ],
      related_view: "templates",
    },
    {
      id: "media-curator-agent",
      code: "AGT-03",
      name: "视觉素材与配图管理 Agent",
      english_name: "Media & Visual Asset Agent",
      stage: "planning",
      stage_label: "阶段 2 · 视觉资产",
      execution_mode: "deterministic",
      runtime_state: "builtin",
      runtime_label: "内置提取引擎就绪",
      engine_summary: "PDF/ZIP 媒体提取器 + 站点素材路由与路径绑定",
      mission:
        "管理企业真实产品图、工厂实景图与氛围主视觉，保障画面清晰、图款一一对应且容器比例不裁坏主体。",
      responsibilities: [
        "自动提取资料压缩包与产品画册中的高清产品图、车间/工厂实景图至 dossier/raw-media/",
        "按原件页码与款号建立图片与产品实体的绑定关系，低置信度项标记人工复核",
        "统计真实实拍图与行业示意图覆盖率，防止产品卡片错图或漏图放行",
        "为前台 SSR 路由与独立导出站统一生成稳定的 /media/* 静态资源引用",
      ],
      inputs: ["上传压缩包内图片 / 画册 PDF", "dossier.json 产品清单"],
      outputs: ["dossier/raw-media/* 媒体库", "产品与工厂 MediaAsset 绑定清单"],
      guardrails: [
        "严禁按货号前缀猜测品类或用邻页图片硬凑商品图",
        "真实产品图不得被 AI 篡改外观细节；无图时明确留空或提示补图",
      ],
      current_capabilities: [
        "已上线 ZIP 图片自动提取、产品/工厂媒体归类与媒体覆盖率评分审计",
        "已上线独立站 /sites/<slug>/media/* 静态媒体服务与导出打包同步",
      ],
      next_upgrades: [
        "引入多模态审图：自动区分白底产品图（contain + 柔和底衬）与实景图（cover 满幅），避免裁切变形",
        "在原件缺高清首屏横图时，按视觉 DNA 色温可控生成无假商标的行业场景氛围图",
      ],
      code_refs: [
        "apps/platform/src/lib/material-media.ts",
        "apps/platform/src/lib/storefront-score.ts",
      ],
      related_view: "sites",
    },
    {
      id: "industry-architect-agent",
      code: "AGT-04",
      name: "行业结构设计 Agent",
      english_name: "Industry Architect Agent",
      stage: "planning",
      stage_label: "阶段 2 · 行业结构",
      execution_mode: "llm-agent",
      runtime_state: agent.configured ? "online" : "needs_config",
      runtime_label: agent.configured ? "已配置就绪" : "待配置模型（按行业默认结构）",
      engine_summary: agent.configured
        ? `${agentEngineLabel} · 行业专题页白名单挑选`
        : "未配置 AGENT_PROVIDER（按行业默认优先级选取专题页）",
      mission:
        "按服装、工业设备、通用（含零部件）三类行业决定主导航中的专题页，让不同行业的站点结构贴合各自采购方的决策路径。",
      responsibilities: [
        "按行业白名单列出可选专题页：服装为定制流程、面料与工艺、打样与起订；工业与通用为应用场景、工厂实力、质量与认证",
        "逐页核对档案事实是否足以支撑该页，资料不足的专题页不进入候选",
        "由模型在可用专题页中挑选最多 3 个并按采购关注度排序，结果写入设计蓝图 industryPlan",
      ],
      inputs: ["IndustryBrief 行业与可用专题页充足度", "dossier.json 工艺、认证、应用与属性事实"],
      outputs: ["TemplateBlueprint.industryPlan 行业结构方案", "industry-feature 专题页布局"],
      guardrails: [
        "模型只能从本地核对过的可用专题页中挑选，回执超出白名单即回退默认结构",
        "专题页内容全部来自档案事实，不向模型发送客户身份或资料原文",
      ],
      current_capabilities: [
        "已上线服装、工业、通用三类行业的专题页白名单与默认优先级",
        "编译时按当前资料再次核对，资料变动后不会生成空专题页",
      ],
      next_upgrades: [
        "为零部件行业建立独立的专题页白名单（如材料牌号、公差能力）",
      ],
      code_refs: [
        "apps/platform/src/lib/industry-planning.ts",
        "packages/generator/src/industry-pages.ts",
      ],
      related_view: "sites",
    },
    {
      id: "ia-cro-planner-agent",
      code: "AGT-05",
      name: "信息架构与转化规划 Agent",
      english_name: "IA & CRO Planner Agent",
      stage: "planning",
      stage_label: "阶段 2 · 结构规划",
      execution_mode: "llm-agent",
      runtime_state: agent.configured ? "online" : "needs_config",
      runtime_label: agent.configured ? "已配置就绪" : "待配置规划模型",
      engine_summary: agent.configured
        ? `${agentEngineLabel} · Private 闭合枚举规划 + 预编译复审`
        : "未配置 AGENT_PROVIDER（当前自动回退本地确定性规则）",
      mission:
        "基于企业行业与素材条件规划最优买家浏览路径、版式结构与转化证据顺序，避免信息堆叠与导航失焦。",
      responsibilities: [
        "在 private 脱敏模式下接收行业与素材特征，决策核心转化路径（系列目录 / 能力背书 / 参数对比）",
        "决策整站版式模式（standard / editorial）、首屏结构、卡片形态及详情页证据展示顺序",
        "在站点预编译完成后执行第二轮复审，根据 7 项诊断信号触发定向修复（如目录前置、补齐分类摘要）",
        "将两次决策编号、实际应用动作与回退原因落盘至 storefront-plan.json 备查",
      ],
      inputs: ["StorefrontBrief 脱敏布尔特征", "StorefrontSignals 7 项预编译诊断信号"],
      outputs: ["PlanReceipt 规划回执", "storefront-plan.json 决策记录"],
      guardrails: [
        "仅允许输出严格白名单 JSON Schema 枚举，禁止输出自由营销文案、网址或任意代码",
        "不向外部模型发送客户身份、联系人或完整企业档案原件",
      ],
      current_capabilities: [
        "已上线双阶段 Private 规划与复审闭环（requestStorefrontPlan / requestStorefrontReview）",
        "已集成 7 项营销与前端技能检查信号（SEO / IA / Copy / CRO / Schema / AI-SEO / Modern Web）",
      ],
      next_upgrades: [
        "将版式选择从 2 选 1 扩展为 4 套异构整站架构（工业精密 / 科技 Bento / 品牌画册 / 高转化落地页）",
        "支持首页 5–6 屏精选叙事节流，自动把重型参数表与全量 FAQ 下沉至二级页",
      ],
      code_refs: [
        "apps/platform/src/lib/storefront-planning.ts",
        "apps/platform/src/lib/storefront-workflow.ts",
        "apps/platform/src/lib/storefront-skills.ts",
      ],
      related_view: "sites",
    },
    {
      id: "ui-forge-agent",
      code: "AGT-06",
      name: "前端精修与双态锻造引擎",
      english_name: "UI Forge & Site Designer",
      stage: "forge",
      stage_label: "阶段 3 · 站点编译",
      execution_mode: "hybrid",
      runtime_state: "builtin",
      runtime_label: "Skill 精修引擎已上线",
      engine_summary: "siteforge-site-designer Skill + @siteforge/generator 双态编译器",
      mission:
        "把事实档案、视觉 DNA 与页面规划编译为零后台污染的纯净多语言 SSR 独立站，并支持按需高定组件锻造。",
      responsibilities: [
        "自动匹配行业反模板主题预设（8 套行业预设）与 WCAG AA 对比度校准",
        "编译全站多语种页面路由、Canonical、双向 Hreflang、JSON-LD 图谱与多语言 Sitemap",
        "同步输出独立可部署 Next.js + Docker 工程（workspaces/<slug>/site），彻底隔离 antd 后台依赖",
        "维护 siteforge.manifest.json 文件 SHA-256 指纹清单，母版增量同步时自动保护人工定制组件",
      ],
      inputs: ["dossier.json", "TemplateBlueprint", "PlanReceipt"],
      outputs: ["compiled-site.json", "workspaces/<slug>/site/ 双态独立站工程", "skill-quality.json"],
      guardrails: [
        "客户独立站前台严禁引入 antd 或 @siteforge/* 内部工作区依赖，保障 LCP 与爬虫可读性",
        "未经 --force 绝不覆盖已被人工修改的定制模板文件",
      ],
      current_capabilities: [
        "已上线 Standard 与 Editorial 双版式渲染器、8 套行业配色预设与五维 100 分质量验收",
        "已上线平台集群预览与单站独立工程双态同步（site:eject / 同步母版）",
      ],
      next_upgrades: [
        "内置 4 套自托管中英文 Webfont 组合，彻底告别系统默认字体回退",
        "补齐工业精密、暗色科技 Bento、高转化落地页 3 套全新异构骨架及审稿返工局部代码精修",
      ],
      code_refs: [
        "apps/platform/src/lib/site-designer-skill.ts",
        "apps/platform/src/components/BlockRenderer.tsx",
        "apps/platform/src/components/editorial/Editorial.tsx",
        "packages/generator/src/standalone-templates.ts",
      ],
      related_view: "sites",
    },
    {
      id: "critic-qa-agent",
      code: "AGT-07",
      name: "独立复核与质量审稿 Agent",
      english_name: "Independent Critic & QA Agent",
      stage: "verification",
      stage_label: "阶段 4 · 验收门禁",
      execution_mode: "hybrid",
      runtime_state:
        rakazo.configured && agent.configured
          ? "online"
          : "partial",
      runtime_label:
        rakazo.configured && agent.configured
          ? "联合双轨复核已就绪"
          : rakazo.configured
            ? "独立 Bot 已接入 · 主规划待配置"
            : "本地 6 层审计就绪 · 独立 Bot 待配置",
      engine_summary: rakazo.configured
        ? "6 层 SEO/GEO 审计 + 运维飞轮 + Rakazo 独立复核 Bot"
        : "6 层 SEO/GEO 审计 + 运维飞轮（Rakazo 独立复核 Bot 未配置）",
      mission:
        "以独立只读视角执行技术 SEO/GEO、事实一致性与长期巡检门禁，并向多模态“看图审稿”闭环演进。",
      responsibilities: [
        "执行 6 层 SEO/GEO 审计：校验无 JS 爬虫 HTML 可见性、量化参数密度与 JSON-LD 100% 文本对齐",
        "运行全站死链、重定向链与双向 Hreflang 闭环巡检，并基于事实库起草买家 FAQ 飞轮待审草案",
        "通过 Rakazo 独立 Bot 校验口令、证据范围、版本哈希与裁决结论（consistent / revise / insufficient）",
        "把控上线交付门禁（质量分、阻断项、双视口浏览器实测与人工核对范围标注）",
      ],
      inputs: ["WorkspaceSnapshot 只读证据快照", "compiled-site.json", "Playwright 实测结果"],
      outputs: ["6 层 SEO/GEO 报告", "ReviewRun 联合复核结论", "待审 FAQ 草案与阻断清单"],
      guardrails: [
        "坚持只读证据输入与独立上下文复核，绝不与生成 Agent 共用会话或直接修改线上页面",
        "资料或代码在复核期间发生版本漂移时，自动使旧复核结果与待审草稿失效",
      ],
      current_capabilities: [
        "已上线 6 层 SEO/GEO 审计、自动化运维飞轮、智能复核工作台与 Playwright 双视口脚本",
        "已上线口令核验、版本防漂移、并发去重与租户隔离权限校验",
      ],
      next_upgrades: [
        "接入 Playwright 1440px 桌面 + 375px 移动端全页截图的多模态视觉审美评分",
        "输出像素级结构化返工单（定向派发至媒体 Agent 换图或前端锻造 Agent 调版式，最多 2 轮熔断）",
      ],
      code_refs: [
        "apps/platform/src/lib/automation-review.ts",
        "apps/platform/src/lib/workspace.ts",
        "packages/seo-geo/src/index.ts",
        "packages/maintainer/src/index.ts",
      ],
      related_view: "review",
    },
  ];

  const root = resolveWorkspaceRoot();
  const runs = visibleSlugs.flatMap((slug) => readSiteBuildRun(root, slug) ?? []);

  return {
    checked_at: new Date().toISOString(),
    runtime,
    stages: AGENT_PIPELINE_STAGES,
    agents,
    build_stats: summarizeBuildRuns(runs),
  };
}
