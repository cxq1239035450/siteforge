import { getCrawlerStatus } from "@siteforge/adapters";
import * as agentAdapter from "@siteforge/adapters/src/agent";
import type {
  AgentCapabilityDiagnostics,
  AgentReadinessProbeResult,
} from "@siteforge/adapters/src/agent";
import { getRakazoStatus } from "@siteforge/adapters/src/rakazo";
import { resolveWorkspaceRoot } from "./admin-auth";
import { MAX_REWORK_ROUNDS, readSiteBuildRun, summarizeBuildRuns } from "./site-build-orchestrator";
import { getQueueRuntimeSummary, type QueueRuntimeSummary } from "./task-queue";
import type {
  ActiveBuildRoleId,
  AgentArchitecturePayload,
  AgentPipelineStage,
  AgentRoleSpec,
  AgentRuntimeSummary,
} from "@siteforge/contracts";

/** 单个 Agent 的「确定性基线 vs LLM 增效」能力对照行。 */
export interface AgentCapabilityMatrixRow {
  code: string;
  role: ActiveBuildRoleId;
  name: string;
  deterministic_capability: string;
  llm_upgrade: string;
  current_mode: "vision+deterministic" | "llm+deterministic" | "deterministic-only";
  recent_llm_calls: number;
}

/** 服务端脱敏的 LLM / 视觉能力自检、轻量本地队列状态与能力对照矩阵。 */
export interface AgentReadinessDiagnostics {
  llm: AgentCapabilityDiagnostics;
  queue: QueueRuntimeSummary;
  capability_matrix: AgentCapabilityMatrixRow[];
  probe?: AgentReadinessProbeResult;
}

/** 精简 6-Agent 单写入者媒体感知并行 DAG 的 5 个编排阶段。 */
export const AGENT_PIPELINE_STAGES: AgentPipelineStage[] = [
  {
    key: "orchestration",
    order: 0,
    title: "确定性编排总控",
    subtitle: "状态机调度、单写入者隔离、Stage 1.5 媒体探测交接、Zod 门禁、质量棘轮与 2 轮返工熔断",
    parallel: false,
  },
  {
    key: "intake",
    order: 1,
    title: "阶段 1 · 事实与证据解析",
    subtitle: "独占 dossier.facts，从多源文档抽取参数、案例、文档、证言与故事并做原文落地校验",
    parallel: false,
  },
  {
    key: "planning",
    order: 2,
    title: "阶段 1.5 媒体探测 → 阶段 2 并行创作",
    subtitle: "AGT-03 先行毫秒级探测 MediaProfile，再由 Promise.all 真并行驱动 AGT-02 品牌文案与 AGT-04 可组合设计语法架构",
    parallel: true,
  },
  {
    key: "forge",
    order: 3,
    title: "阶段 3 · 双态编译与预览暂存",
    subtitle: "独占 site.json + site/，编译零后台污染 SSR 独立站并落盘 preview-ready.json 解锁闭环内实测",
    parallel: false,
  },
  {
    key: "verification",
    order: 4,
    title: "阶段 4 · 并行验收与多模态审稿返工",
    subtitle: "静态 6 层 SEO/GEO + Content Guard 与闭环内 Playwright/多模态视觉审稿并行执行，最多 2 轮定向派单返工",
    parallel: true,
  },
];

/** 安全探测当前解析 Agent 是否开启多模态读图，兼容仅声明部分导出的测试替身。 */
function safeAgentSupportsImages(): boolean {
  try {
    return typeof agentAdapter.agentSupportsImages === "function" ? agentAdapter.agentSupportsImages() : false;
  } catch {
    return false;
  }
}

/** 安全读取脱敏 LLM / 视觉能力自检清单，兼容仅模拟基础接口的单元测试替身。 */
function safeAgentDiagnostics(): AgentCapabilityDiagnostics {
  try {
    if (typeof agentAdapter.getAgentCapabilityDiagnostics === "function") {
      return agentAdapter.getAgentCapabilityDiagnostics();
    }
  } catch {
    // fallback below
  }
  const status = agentAdapter.getAgentStatus();
  const visionSupported = safeAgentSupportsImages();
  return {
    ...status,
    vision_supported: visionSupported,
    vision_reason: visionSupported
      ? "当前已启用多模态看图能力"
      : status.configured
        ? "当前为纯文本 LLM 模式（设置 AGENT_PROVIDER=agy-cli、codex-cli 或 MASTRA_VISION=1 即可开启读图）"
        : "未配置外部 LLM Provider，当前以确定性引擎离线运行",
    checklist: [
      {
        key: "provider",
        label: "AGENT_PROVIDER 配置",
        ready: status.configured,
        hint: status.configured
          ? `已配置 ${status.provider} (${status.engine})`
          : "未配置（可设置 AGENT_PROVIDER=agy-cli、codex-cli 或 mastra），当前自动使用确定性规则引擎",
      },
      {
        key: "vision",
        label: "多模态看图能力",
        ready: visionSupported,
        hint: visionSupported
          ? "AGT-06 多模态截图审稿就绪"
          : "待开启多模态视觉配置（AGENT_PROVIDER=agy-cli、codex-cli 或 MASTRA_VISION=1）",
      },
    ],
  };
}

/** 将底层 Agent provider/engine 格式化为简洁可读的展示标签，避免重复前缀与嵌套括号。 */
function formatAgentEngineLabel(
  provider: string,
  engine: string,
  configured: boolean,
  visionReady: boolean
): string {
  const providerLabel = provider === "agy-cli" ? "AGY CLI" : provider === "codex-cli" ? "Codex CLI" : provider;
  if (!configured) return `未配置 (${providerLabel})`;
  const normalizedEngine =
    provider === "agy-cli" || provider === "codex-cli"
      ? engine.replace(/^(?:agy|codex)-cli(?:\s*\((.+)\))?$/i, "$1").trim()
      : engine;
  const parts = [normalizedEngine, visionReady ? "支持读图" : ""].filter(Boolean);
  return parts.length ? `${providerLabel} (${parts.join(" · ")})` : providerLabel;
}

/** 读取服务端脱敏配置状态并组装精简 6-Agent 并行架构清单，建站统计只覆盖传入的可见站点。 */
export function getAgentArchitectureSnapshot(visibleSlugs: string[] = []): AgentArchitecturePayload {
  const agent = agentAdapter.getAgentStatus();
  const visionReady = safeAgentSupportsImages();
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

  const agentEngineLabel = formatAgentEngineLabel(
    agent.provider,
    agent.engine,
    agent.configured,
    visionReady
  );

  const agents: AgentRoleSpec[] = [
    {
      id: "orchestrator-control",
      code: "ORCH-00",
      name: "确定性编排总控（DAG 状态机）",
      english_name: "Deterministic DAG Orchestrator",
      stage: "orchestration",
      stage_label: "总控底座",
      execution_mode: "deterministic",
      runtime_state: queueConfigured ? "online" : "builtin",
      runtime_label: queueConfigured ? "队列已配置" : "本地真并行 DAG 就绪",
      engine_summary: queueConfigured
        ? "BullMQ + Redis + PostgreSQL + Promise.all 并行 DAG + 质量棘轮"
        : "本地进程 Promise.all 真并行 DAG + Zod 契约校验 + 质量棘轮",
      mission:
        "以确定性代码编排精简 6-Agent 单写入者并行 DAG，保障权限边界、无冲突合并、100% 诚实遥测与最多 2 轮定向返工熔断。",
      responsibilities: [
        "按请求实时校验管理员与租户站点授权边界，防止越权触发建站或外站采集",
        "Stage 2 并行调度文案与架构，Stage 4 并行处理静态检查和已启用的视觉验收",
        "强制单写入者所有权边界：各 Agent 仅写自有切片，确定性无冲突合并后再做检查点落盘",
        "100% 诚实上报 execution_mode_used、llm_calls、parallel_groups、active_agent_count 与全链路 engines",
      ],
      inputs: ["建站/复核/重建请求", "会话权限档案", "6 个 Agent 契约产出"],
      outputs: ["build-run.json 诚实遥测", "6 阶段检查点与隔离候选", "quality-ratchet.json 质量底线"],
      guardrails: [
        "严禁虚报 ai_refined 或把短路空转步骤伪报为有效执行",
        "返工触发任何维度退步或契约失败时自动触发质量棘轮回滚",
      ],
      current_capabilities: [
        "已上线精简 6-Agent 单写入者并行 DAG，支持从任意角色检查点安全续跑",
        "4 个创作与锻造角色可接收定向返工，按质量棘轮复核",
        "BullMQ 支持多个共享工作区的 Worker，按租户互斥执行定时巡检",
        "源码建站、选区改版和区块锻造接入同一任务中心",
      ],
      next_upgrades: [
        "增加按页面粒度的增量编译与视觉 Diff 历史回放",
      ],
      code_refs: [
        "apps/platform/src/lib/site-build-orchestrator.ts",
        "apps/platform/src/lib/build-journal.ts",
        "apps/platform/src/lib/build-versions.ts",
        "apps/platform/src/lib/quality-ratchet.ts",
      ],
      related_view: "tasks",
    },
    {
      id: "fact-dossier-agent",
      code: "AGT-01",
      name: "事实与证据解析 Agent",
      english_name: "Fact & Evidence Dossier Agent",
      stage: "intake",
      stage_label: "阶段 1 · 事实基座",
      execution_mode: "hybrid",
      runtime_state: agent.configured ? "online" : "partial",
      runtime_label: agent.configured ? "全量事实抽取就绪" : "结构化校验就绪 · AI 抽取待配置",
      engine_summary: agent.configured
        ? `本地结构化解析 + ${agentEngineLabel}（含案例/文档/证言/故事抽取）`
        : "本地 MD/CSV/JSON/ZIP 解析与就绪度门禁就绪（PDF/DOCX AI 抽取待配置）",
      mission:
        "独占 `dossier.facts` 写入权，将企业文档转化为可回溯原文锚点的单一事实源，覆盖产品规格、工程案例、技术文档、客户评价与制造故事。",
      responsibilities: [
        "解析 ZIP / PDF / DOCX / MD / CSV / JSON 多源企业文档并标注页码或行号锚点",
        "扩展抽取 caseStudies（工程案例）、resources（技术型录）、testimonials（实名评价）与 stories（制造故事），逐条做原文落地校验",
        "执行建站前三档就绪度预检（full-detail / inquiry-detail / series-only）与事实缺口清单输出",
        "严守零编造红线：未在引用页行落地的数值、评价人或证书一律拦截丢弃",
      ],
      inputs: ["企业资料 ZIP / PDF / DOCX / MD / CSV", "人工核验补录事实"],
      outputs: ["dossier.facts (SSOT)", "supplement.md 待补充清单", "就绪度预检结论"],
      guardrails: [
        "所有参数、案例指标与实名评价必须绑定 verifiedSource 并在引用页行逐字落地",
        "只管业务事实与证据，严禁干预配色、版式或文案润色",
      ],
      current_capabilities: [
        "已升级支持 caseStudies / resources / testimonials / stories 原文落地抽取与多段合并",
        "已上线三档就绪度分层与待补充 Markdown 清单生成",
      ],
      next_upgrades: [
        "支持多语言 PDF 表格复杂跨页自动拼接与 CAD 尺寸图 OCR 校对",
      ],
      code_refs: [
        "apps/platform/src/lib/material-extract.ts",
        "apps/platform/src/lib/build-gates.ts",
        "apps/platform/src/lib/material-uploads.ts",
        "packages/adapters/src/agent.ts",
        agent.provider === "codex-cli" ? "packages/adapters/src/codex-cli.ts" : "packages/adapters/src/agy-cli.ts",
      ],
      related_view: "products",
    },
    {
      id: "brand-copywriter-agent",
      code: "AGT-02",
      name: "品牌文案与双语创译 Agent",
      english_name: "Brand Copywriter & Bilingual Editor",
      stage: "planning",
      stage_label: "阶段 2 · 并行文案",
      execution_mode: "hybrid",
      runtime_state: agent.configured ? "online" : "builtin",
      runtime_label: agent.configured ? "AI 创译 + Proof Guard 就绪" : "确定性精修引擎就绪",
      engine_summary: agent.configured
        ? `${agentEngineLabel} + Proof Guard 防编造守卫 + 全仓统一 AI 腔清洗`
        : "确定性差异化文案精修 + Proof Guard + 目标语种纯净度清理（零 .vi 脏键）",
      mission:
        "独占 `dossier.copy` 写入权，消除模板套话与 AI 腔，为首屏主张、企业简介、分类摘要与每款产品撰写具细分行业差异度的纯净双语文案。",
      responsibilities: [
        "在 LLM 模式下基于脱敏事实清单撰写地道中英文品牌主张与每款产品的差异化买家摘要",
        "内置 Proof Guard：逐字拦截模型输出中任何未在 dossier.facts 登记的虚构数字、年份或认证编号",
        "使用全仓共享的 AI_FLUFF_PATTERNS / stripAiFluffText 彻底清除所有夸大词与典型 AI 句式",
        "严格按 dossier.locales 写入与修剪语种键，彻底杜绝非目标语种（如 .vi）脏数据污染",
      ],
      inputs: ["dossier.facts 只读事实切片", "目标语种列表 dossier.locales"],
      outputs: ["dossier.copy（主张/简介/分类/产品差异化摘要）", "诚实 LLM 调用与清理遥测"],
      guardrails: [
        "只写文案字段，绝不触碰媒体资产或页面布局蓝图",
        "无法通过 Proof Guard 的模型句自动回退至确定性核验事实文案",
      ],
      current_capabilities: [
        "已上线双轨模式（LLM 创译 / 确定性精修）与全档案 AI 腔清洗",
        "已接入 Stage 2 Promise.all 并行执行与定向返工 copywriterFixer",
      ],
      next_upgrades: [
        "按目标市场区域（北美/欧洲/东南亚）提供细分行业语气词库与采购术语表",
      ],
      code_refs: [
        "apps/platform/src/lib/brand-copywriter-agent.ts",
        "packages/seo-geo/src/content-guard.ts",
        "packages/adapters/src/agent.ts",
      ],
      related_view: "products",
    },
    {
      id: "media-art-director-agent",
      code: "AGT-03",
      name: "视觉素材与艺术指导 Agent",
      english_name: "Media Art Director Agent",
      stage: "planning",
      stage_label: "阶段 2 · 并行媒体",
      execution_mode: "deterministic",
      runtime_state: "builtin",
      runtime_label: "媒体艺术指导就绪",
      engine_summary: "位图头解析（PNG/JPEG/WebP）+ 跨槽位撞图消解 + 智能焦点/抠图角色标注",
      mission:
        "独占 `dossier.media` 写入权，解析本地位图真实宽高比例、自动标注 `mediaRole` 与防裁头 `focalPoint`，并统一全链路跨槽位撞图与实拍图去重统计口径。",
      responsibilities: [
        "提取资料包高清实拍图并与产品款号逐一校验绑定，检测原件图款冲突",
        "直接解析本地 PNG/JPEG/WebP 二进制头获取真实像素与通道数，标注 cutout / scene / hero 角色及 focalPoint（竖幅服饰自动上移至 50% 22% 防裁头）",
        "自动检测并消解 factoryMedia 与产品主图跨槽位撞图，优先提拔未占用实拍或场景主图替代",
        "提供全仓唯一去重实拍图统计口径（countUniqueRealPhotos），彻底消除 AGT-03/05/06 数量打架",
      ],
      inputs: ["上传原件 PDF/DOCX/图片", "dossier/raw/media 本地素材"],
      outputs: ["dossier.media（含 mediaRole / focalPoint）", "撞图消解与实拍覆盖报告"],
      guardrails: [
        "绝不篡改真实产品外观细节，绝不拿同款或别款照片冒充无图商品",
        "独占媒体字段写入，与文案/架构分支零锁竞争",
      ],
      current_capabilities: [
        "已上线跨槽位撞图自动消解、本地位图尺寸校准、mediaRole/focalPoint 推导与 mediaFixer 返工",
      ],
      next_upgrades: [
        "在多模态模型就绪时引入实图构图主体识别与缺图品牌色温场景图受控生成",
      ],
      code_refs: [
        "apps/platform/src/lib/material-media.ts",
        "apps/platform/src/lib/build-gates.ts",
        "apps/platform/src/lib/storefront-score.ts",
      ],
      related_view: "sites",
    },
    {
      id: "site-architect-agent",
      code: "AGT-04",
      name: "全站视觉与信息架构师 Agent",
      english_name: "Full-Site Visual & IA Architect",
      stage: "planning",
      stage_label: "阶段 2 · 并行架构",
      execution_mode: "hybrid",
      runtime_state: agent.configured ? "online" : "builtin",
      runtime_label: agent.configured ? "AI 架构师已接入（含轮换）" : "6 大全站建筑引擎就绪",
      engine_summary: agent.configured
        ? `${agentEngineLabel} + 6 大异构建筑原型 + 可执行内页版式 + 行业专题页规划`
        : "内置 6 大异构建筑引擎（页头/首屏/页脚/首页容器 + 可执行 innerPageLayouts + 专题页）",
      mission:
        "合并原 AGT-02/04/05 为单一蓝图写入者（独占 `design.json + structure.json`），统筹全站视觉令牌、精简导航、首页容器编排与可执行内页版式。",
      responsibilities: [
        "消除三家争抢蓝图的短路空转：统一决策视觉令牌、行业专题页、首页容器（Split/Bento）与可执行 `innerPageLayouts`",
        "支持页面作用域 `blockVariants`（如 `home:RfqInquiryFormBlock`）隔离首页与内页节奏，且不再写入冗余 `HeroMetricsBlock.variant` 遮蔽全局首屏切换",
        "放开 `variation_index > 0` 轮换时的 LLM 创意构思，并在 `replan` 重建时保真读取 `web-designer-brief.json` 防止架构被拆毁",
        "在参考站模式下严守授权边界，不把未生效的架构污染至 `activeArchitecture`",
      ],
      inputs: ["企业结构信号", "创意简报 (design_brief)", "参考站蓝图（可选）"],
      outputs: ["design.json + structure.json（含 innerPageLayouts）", "web-designer-brief.json"],
      guardrails: [
        "全站仅此一位架构与蓝图写入者；所有专题页均须经最终媒体与事实清单二次核验",
        "返工恢复行业必备区块时同步清理 hiddenBlocks，杜绝返工死锁",
      ],
      current_capabilities: [
        "已合并视觉设计、行业专题页与骨架规划为单一写入者，输出可执行 innerPageLayouts",
        "已修复 replan 覆盖、heroVariant 遮蔽、blockVariants 跨页泄露与参考站半应用冲突",
      ],
      next_upgrades: [
        "从 6 大建筑原型演进为可自由组合的设计系统 Token 与多页叙事图谱",
      ],
      code_refs: [
        "apps/platform/src/lib/web-designer-agent.ts",
        "apps/platform/src/lib/site-profile.ts",
        "apps/platform/src/lib/industry-planning.ts",
        "packages/adapters/src/agent.ts",
      ],
      related_view: "studio",
    },
    {
      id: "ui-forge-agent",
      code: "AGT-05",
      name: "双态编译与前端锻造引擎",
      english_name: "UI Forge & Dual-Mode Compiler",
      stage: "forge",
      stage_label: "阶段 3 · 站点编译",
      execution_mode: "hybrid",
      runtime_state: "builtin",
      runtime_label: "双态锻造引擎就绪",
      engine_summary: "siteforge-site-designer Skill + @siteforge/generator 双态 SSR 编译器",
      mission:
        "独占 `site.json + site/` 编译与物化写入权，把事实、文案、媒体与全站架构编译为零后台 UI 污染的纯净多语言 SSR 独立站与可剥离工程。",
      responsibilities: [
        "在设计师架构生效时完整保留其原型标识与配色字体，不再被旧主题预设覆盖",
        "同步编译页面级作用域变体、可执行内页版式、细分行业询盘话术与双向 Hreflang / JSON-LD",
        "对 dark-tech 与 warm-editorial 按实际渲染画布与文字色板精准校准 WCAG 对比度",
        "诚实记录 ai_refined 状态（零虚报），并按 SHA-256 指纹保护人工定制组件",
      ],
      inputs: ["合并后的 dossier.json", "design.json + structure.json"],
      outputs: ["site.json 编译清单", "workspaces/<slug>/site/ 双态工程", "skill-quality.json"],
      guardrails: [
        "独立站前台零 antd 与 @siteforge/* 内部依赖，保障 LCP 性能与爬虫可见性",
        "严禁向未启用语种写入脏键（零 .vi 污染）",
      ],
      current_capabilities: [
        "已修复预设撞车、脏 .vi 写入、dark-tech 对比度口径与 ai_refined 遥测虚报",
        "已上线双态同步与 forgeFixer 对比度/AI 腔定向返工",
      ],
      next_upgrades: [
        "支持局部高定组件受控锻造与增量构建缓存",
      ],
      code_refs: [
        "apps/platform/src/lib/site-designer-skill.ts",
        "packages/generator/src/compile/presentation.ts",
        "packages/storefront-ui/src/BlockRenderer.tsx",
      ],
      related_view: "sites",
    },
    {
      id: "critic-qa-agent",
      code: "AGT-06",
      name: "多模态视觉与质量审稿官",
      english_name: "Multimodal Visual & SEO/GEO Critic",
      stage: "verification",
      stage_label: "阶段 4 · 并行验收",
      execution_mode: "hybrid",
      runtime_state: visionReady || rakazo.configured ? "online" : "partial",
      runtime_label: visionReady
        ? "静态门禁 + 多模态看图就绪"
        : rakazo.configured
          ? "静态门禁 + Bot 复核就绪"
          : "静态 6 层 + DOM 验收就绪 · 看图待配置",
      engine_summary: visionReady
        ? `6 层 SEO/GEO + Content Guard + Playwright DOM + ${agentEngineLabel} 视觉审稿`
        : "6 层 SEO/GEO + Content Guard + Playwright 全行业裁切实测（配置视觉模型即启用看图审稿）",
      mission:
        "以独立只读视角并行执行静态清单门禁与 Playwright 1440px/375px 实测/多模态视觉审稿，精准派发定向返工单并保证全套产物遥测 100% 一致。",
      responsibilities: [
        "并行执行 6 层 SEO/GEO、Content Guard、PageManifest 对账与 7 项建站技能检查（正确识别 Hero collectionLinks / BentoGrid / 页头分类入口）",
        "运行全行业 Playwright 双视口 DOM 与图片裁切验收（不再仅限 apparel），并将异常或视觉模型发现精准派回对应责任 Agent",
        "在候选通过浏览器复验晋升 deliverable 时，同步刷新 build-run.json 末尾步骤、skill-quality.json 与 quality-ratchet.json 底线",
        "接入多模态视觉能力（本机 AGY CLI、Codex CLI 或 MASTRA_VISION=1），在建站闭环内直接审阅 1440px/375px 截图",
      ],
      inputs: ["compiled site.json", "Playwright DOM 报告与 1440px/375px 截图", "WorkspaceSnapshot"],
      outputs: ["五维质量评估与结构化返工单", "build-run.json / skill-quality.json / quality-ratchet.json"],
      guardrails: [
        "只读审稿不直接改写站点，返工严格限定最多 2 轮并受质量棘轮保护",
        "浏览器验收与静态清单版本哈希强绑定，资料变动即强制失效重验",
      ],
      current_capabilities: [
        "已上线 visual-critic.ts 并行视觉审稿引擎、全行业裁切检测与 verifyCandidate 遥测同步",
        "源码候选支持双视口检查和两轮视觉返工，区块审核绑定截图与布局摘要",
        "可按授权域名检查发布版本，并在运维面板分别查看 Lighthouse 与真实访客 LCP、CLS、INP 预算",
      ],
      next_upgrades: [
        "增加多版本截图回归比对与按设备分组的体验趋势",
      ],
      code_refs: [
        "apps/platform/src/lib/visual-critic.ts",
        "apps/platform/src/lib/storefront-skills.ts",
        "apps/platform/src/lib/build-versions.ts",
        agent.provider === "codex-cli" ? "packages/adapters/src/codex-cli.ts" : "packages/adapters/src/agy-cli.ts",
        "tools/verify-storefront.mjs",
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

/** 组装脱敏的 LLM / 视觉自检清单、本地回退队列运行摘要与 6-Agent「确定性 vs LLM」能力对照矩阵。 */
export function getAgentReadinessDiagnostics(
  visibleSlugs: string[] = [],
  probe?: AgentReadinessProbeResult
): AgentReadinessDiagnostics {
  const llm = safeAgentDiagnostics();
  const queue = getQueueRuntimeSummary();
  const root = resolveWorkspaceRoot();
  const runs = visibleSlugs.flatMap((slug) => readSiteBuildRun(root, slug) ?? []);
  const stats = summarizeBuildRuns(runs);
  const callsFor = (role: ActiveBuildRoleId) =>
    stats.roles.find((item) => item.role === role)?.llm_calls ?? 0;

  const capability_matrix: AgentCapabilityMatrixRow[] = [
    {
      code: "AGT-01",
      role: "fact-dossier-agent",
      name: "事实与证据解析",
      deterministic_capability: "本地 MD/CSV/JSON/ZIP 解析、参数表格提取、三档就绪度预检与原文锚点校验",
      llm_upgrade: "接入 AGY CLI / Codex CLI / Mastra 执行 PDF/DOCX 长文档非结构化抽取（含案例、型录、实名证言与品牌故事，严格落地校验）",
      current_mode: llm.configured ? "llm+deterministic" : "deterministic-only",
      recent_llm_calls: callsFor("fact-dossier-agent"),
    },
    {
      code: "AGT-02",
      role: "brand-copywriter-agent",
      name: "品牌文案与多语创译",
      deterministic_capability: "13 类细分行业专属 Eyebrow/RFQ 文案、中/英/越差异化摘要、全字段 AI 腔清洗与多语纯净度过滤",
      llm_upgrade: "按企业脱敏事实清单撰写原生 B2B 品牌主张与产品差异化卖点（经数值归一化 Proof Guard 护栏）",
      current_mode: llm.configured ? "llm+deterministic" : "deterministic-only",
      recent_llm_calls: callsFor("brand-copywriter-agent"),
    },
    {
      code: "AGT-03",
      role: "media-art-director-agent",
      name: "视觉素材与艺术指导（Stage 1.5）",
      deterministic_capability: "毫秒级位图头尺寸校准、MediaProfile 朝向探测、防裁头焦点标注与跨槽位撞图消解（保留 hero 元数据）",
      llm_upgrade: "保持确定性零延迟探测，确保 Stage 2 架构与文案始终感知真实实拍数与画幅比例",
      current_mode: "deterministic-only",
      recent_llm_calls: callsFor("media-art-director-agent"),
    },
    {
      code: "AGT-04",
      role: "site-architect-agent",
      name: "全站视觉与信息架构师",
      deterministic_capability: "可组合设计语法（14 套 WCAG 色板 × 12 组 Google Fonts × 内容驱动区块编排 × 媒体画幅感知）",
      llm_upgrade: "AI 创意总监按企业信号与 MediaProfile 自由组合正交色板、字体、壳层、首屏与多轮方案轮换",
      current_mode: llm.configured ? "llm+deterministic" : "deterministic-only",
      recent_llm_calls: callsFor("site-architect-agent"),
    },
    {
      code: "AGT-05",
      role: "ui-forge-agent",
      name: "双态编译与前端锻造",
      deterministic_capability: "零后台污染 SSR 编译、双态独立工程物化、Stage 3.5 预览暂存与多语种纯净度护栏",
      llm_upgrade: "按需启用原文语义精修与定制区块视觉微调（100% 诚实上报 ai_refined）",
      current_mode: llm.configured ? "llm+deterministic" : "deterministic-only",
      recent_llm_calls: callsFor("ui-forge-agent"),
    },
    {
      code: "AGT-06",
      role: "critic-qa-agent",
      name: "多模态视觉与质量审稿官",
      deterministic_capability: "6 层 SEO/GEO、Content Guard、全语种串语审计、闭环内 Playwright 计算对比度/页头重叠/裁切检测",
      llm_upgrade: "通过 AGY CLI 或 Codex CLI 多模态读图（或 MASTRA_VISION=1）提交 1440px/375px 实测截图执行审美评审，并向 4 位责任 Agent 定向派单返工",
      current_mode: llm.vision_supported ? "vision+deterministic" : "deterministic-only",
      recent_llm_calls: callsFor("critic-qa-agent"),
    },
  ];

  return {
    llm,
    queue,
    capability_matrix,
    ...(probe ? { probe } : {}),
  };
}

/** 触发只读 LLM / 视觉连通性自检并返回最新脱敏诊断（不发起模型推理、不泄露凭据）。 */
export async function runAgentReadinessSelfCheck(
  visibleSlugs: string[] = []
): Promise<AgentReadinessDiagnostics> {
  const probe =
    typeof agentAdapter.probeAgentReadiness === "function"
      ? await agentAdapter.probeAgentReadiness()
      : {
          provider: safeAgentDiagnostics().provider,
          engine: safeAgentDiagnostics().engine,
          status: "unchecked" as const,
          vision_supported: safeAgentSupportsImages(),
          detail: "当前适配器未启用在线连通性探针。",
          checked_at: new Date().toISOString(),
        };
  return getAgentReadinessDiagnostics(visibleSlugs, probe);
}
