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

/** 统一「数据拆封汇集知识库 → 1 确定性总控主管 + 6 Agent 协同源码锻造 + B2B 组件模板库赋能」5 阶段流水线。 */
export const AGENT_PIPELINE_STAGES: AgentPipelineStage[] = [
  {
    key: "orchestration",
    order: 0,
    title: "确定性总控主管（1 Supervisor）",
    subtitle: "统一编排知识库交接、单写入者隔离、B2B 模板注入、沙箱锁校验、质量棘轮与 2 轮视觉返工熔断",
    parallel: false,
  },
  {
    key: "intake",
    order: 1,
    title: "阶段 1 · 数据拆封知识库与事实解析",
    subtitle: "流式拆封压缩包/文档汇集 1:1 可读目录知识库，AGT-01 抽取可溯源产品规格、案例与联系事实",
    parallel: false,
  },
  {
    key: "planning",
    order: 2,
    title: "阶段 1.5 美工优化 → 阶段 2 并行文案与 B2B 选型",
    subtitle: "AGT-03 先行文档首图降级、WebP/AVIF 派生与防裁切标注，随后 Promise.all 并行驱动 AGT-02 多语文案与 AGT-04 UI 架构及 B2B 模板选型",
    parallel: true,
  },
  {
    key: "forge",
    order: 3,
    title: "阶段 3 · Coding Agent 源码锻造",
    subtitle: "AGT-05 消费知识库、DESIGN.md 与 B2B 组件模板库手写并编译独立 Next.js + Tailwind v4 源码站",
    parallel: false,
  },
  {
    key: "verification",
    order: 4,
    title: "阶段 4 · 独立站点评审与视觉返工",
    subtitle: "AGT-06 并行执行 6 层 SEO/GEO、Playwright 1440px/375px 产品防裁切与小组件避让实测及 VLM 评分，最多 2 轮定向返工",
    parallel: true,
  },
];

/** 精简架构规格摘要（供前端视图与单测直接核对 1 主管 + 6 Agent 源码锻造拓扑）。 */
export interface AgentArchitectureSpec {
  architecture_name: string;
  pipeline_summary: string;
  build_track: "forge";
  supervisor_count: 1;
  agent_count: 6;
  b2b_template_library_enabled: boolean;
  stages: AgentPipelineStage[];
  agents: AgentRoleSpec[];
  runtime: AgentRuntimeSummary;
}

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

/** 读取服务端脱敏配置状态并组装「1 确定性总控主管 + 6 Agent 协同源码锻造」架构清单，建站统计只覆盖传入的可见站点。 */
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
      name: "确定性总控主管（1 Supervisor）",
      english_name: "Deterministic Forge Supervisor",
      stage: "orchestration",
      stage_label: "总控底座",
      execution_mode: "deterministic",
      runtime_state: queueConfigured ? "online" : "builtin",
      runtime_label: queueConfigured ? "源码锻造队列就绪" : "本地真并行总控就绪",
      engine_summary: queueConfigured
        ? "BullMQ + Redis + PostgreSQL + 6-Agent 源码锻造编排 + forge-locks 沙箱护栏"
        : "确定性 DAG 状态机 + 单写入者隔离 + forge-locks 完整性校验 + 质量棘轮",
      mission:
        "以 1 个确定性总控主管统一调度「数据拆封知识库 → 6 Agent 协同源码锻造 + B2B 组件模板库赋能」全链路，严守租户权限、沙箱锁与最多 2 轮视觉返工熔断。",
      responsibilities: [
        "按请求实时核验管理员与租户站点授权边界，统一以 AI Agent 源码锻造为唯一建站主路径",
        "按序衔接 Stage 1 知识库解析、Stage 1.5 美工图片二次优化、Stage 2 文案∥架构并行、Stage 3 Coding Agent 源码锻造与 Stage 4 独立评审",
        "强制单写入者所有权边界与 forge-locks.json SHA-256 沙箱防篡改门禁，并将真实遥测写入 6 角色 build-run.json",
        "在 VLM 视觉评分不达标或检出产品裁切/事实验收问题时，执行最多 2 轮定向视觉返工并受质量棘轮防退步保护",
      ],
      inputs: ["可读目录树知识库", "设计要求与 B2B 模板标记", "6 Agent 契约产出"],
      outputs: ["6 角色 build-run.json 遥测", "隔离预览候选与版本历史", "quality-ratchet.json 底线"],
      guardrails: [
        "严禁虚报执行模式或绕过 forge-locks.json 锁文件校验，返工退步自动触发回滚",
        "独立站前台源码严禁混入后台 antd / @siteforge/* 依赖或外部未核验图床 URL",
      ],
      current_capabilities: [
        "已全面收敛为「1 确定性总控主管 + 6 Agent 协同源码锻造」统一架构（彻底退役旧版模板拼装路径）",
        "支持 BullMQ + Redis 多 Worker 隔离执行、断点续跑与任务中心实时进度追踪",
        "源码建站、选区 0-Token AST 改版与可视化微调共用同一版本发布与审批门禁",
      ],
      next_upgrades: [
        "增加跨版本视觉截图 Diff 对比与分阶段耗时火焰图回放",
      ],
      code_refs: [
        "apps/platform/src/lib/forge-build.ts",
        "apps/platform/src/lib/site-build-orchestrator.ts",
        "apps/platform/src/lib/build-versions.ts",
        "packages/adapters/src/forge-sandbox-runner.ts",
      ],
      related_view: "tasks",
    },
    {
      id: "fact-dossier-agent",
      code: "AGT-01",
      name: "知识库与事实解析 Agent",
      english_name: "Knowledge Base & Fact Dossier Agent",
      stage: "intake",
      stage_label: "阶段 1 · 知识库解析",
      execution_mode: "hybrid",
      runtime_state: agent.configured ? "online" : "partial",
      runtime_label: agent.configured ? "知识库抽取就绪" : "结构化解析就绪 · AI 抽取待配置",
      engine_summary: agent.configured
        ? `流式拆封目录树知识库 + ${agentEngineLabel}（全量事实原文落地校验）`
        : "流式拆封 ZIP/MD/CSV/JSON 知识库与三档就绪度预检就绪（PDF/DOCX AI 抽取待配置）",
      mission:
        "独占 `dossier.facts` 写入权，将企业压缩包与多源文档拆封汇集为 1:1 可读目录树知识库，抽取零编造、可回溯页行锚点的单一事实源（SSOT）。",
      responsibilities: [
        "非阻塞流式拆封大型 ZIP / PDF（含纯图扫描件视觉识图）/ DOCX / XLSX / PPTX / MD / CSV，生成可读目录树知识库",
        "抽取产品规格矩阵、工程案例、技术型录、客户证言与企业资质，每条数值绑定原文页码/行号 `verifiedSource`",
        "执行建站前三档就绪度评估（full-detail / inquiry-detail / series-only）并输出结构化补料清单",
        "严守零编造红线：未在原件落地的回复时限、认证编号、公差或联系方式一律拦截清理",
      ],
      inputs: ["企业资料 ZIP / PDF / DOCX / 表格 / 实拍目录", "人工核验补录事实"],
      outputs: ["1:1 可读目录知识库", "dossier.facts (SSOT)", "就绪度评估与 supplement.md"],
      guardrails: [
        "所有参数、认证与实名证言必须可在知识库原文逐字溯源，严禁凭空补全",
        "只维护业务事实基座，严禁干预视觉配色、B2B 模板选型或页面源码",
      ],
      current_capabilities: [
        "已上线非阻塞后台拆封与目录树可视化核验工作台（支持 ~200 MB 资料包与扫描件识图）",
        "已上线三档就绪度分层、结构化补料清单导出与 Layer 3 确定性事实验证门禁",
      ],
      next_upgrades: [
        "增强多语种跨页复杂技术规格表自动拼接与 CAD 尺寸标注识别",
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
      name: "品牌多语文案 Agent",
      english_name: "Brand Multilingual Copywriter Agent",
      stage: "planning",
      stage_label: "阶段 2 · 并行文案",
      execution_mode: "hybrid",
      runtime_state: agent.configured ? "online" : "builtin",
      runtime_label: agent.configured ? "多语创译 + Proof Guard 就绪" : "确定性精修引擎就绪",
      engine_summary: agent.configured
        ? `${agentEngineLabel} + Proof Guard 防编造守卫 + 全仓统一 AI 腔清洗`
        : "确定性细分行业文案精修 + Proof Guard + 目标语种纯净度清理",
      mission:
        "独占 `dossier.copy` 写入权，在 Stage 2 与 AGT-04 真并行执行，消除 AI 套话，产出贴合真实采购决策语境的多语种首屏主张、品类价值与产品卖点。",
      responsibilities: [
        "基于脱敏 `dossier.facts` 撰写原生中/英/越 B2B 品牌主张、工艺卖点与每款产品差异化采购摘要",
        "内置 Proof Guard：逐字校验模型文案，拦截所有未在事实库登记的虚构响应时效、产能数字或认证号",
        "通过共享 `AI_FLUFF_PATTERNS` 彻底清除空泛营销词与中英混杂脏句",
        "严格按站点启用语种列表输出与裁剪文案键，杜绝非目标语种串语污染",
      ],
      inputs: ["dossier.facts 只读事实切片", "Stage 1.5 MediaProfile", "目标语种列表 dossier.locales"],
      outputs: ["dossier.copy（多语品牌主张与产品卖点）", "Proof Guard 校验与 LLM 调用遥测"],
      guardrails: [
        "只写文案切片，绝不触碰媒体资产、B2B 模板选型或前端源码文件",
        "任何未通过 Proof Guard 的句段自动回退至确定性核验事实表达",
      ],
      current_capabilities: [
        "已上线双轨模式（LLM 原生创译 / 确定性精修）、AI 腔全量清洗与目标语种纯净度过滤",
        "已接入 Stage 2 Promise.all 并行分支与定向返工修复",
      ],
      next_upgrades: [
        "按目标出口市场（北美/欧洲/中东/东南亚）提供细分行业采购术语与 RFQ 引导语气库",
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
      name: "美工图片二次优化 Agent",
      english_name: "Media Art Director & Asset Optimizer",
      stage: "planning",
      stage_label: "阶段 1.5 · 图片二次优化",
      execution_mode: "deterministic",
      runtime_state: "builtin",
      runtime_label: "美工优化与防裁切就绪",
      engine_summary: "Sharp 本地二次优化（WebP/AVIF 派生）+ PDF 文档首图降级 + 产品防裁切 contain 指令",
      mission:
        "独占 `dossier.media` 与派生优化素材写入权，在 Stage 1.5 执行 PDF 文档首图自动降级、无损原件保护下的 WebP/AVIF 派生与每款产品的 `contain` 防裁切 framing 契约。",
      responsibilities: [
        "识别并自动降级 PDF 画册整页白底扫描图，禁止其充当首页 Hero，优先提拔真实工厂产线/实景宽图作为首图",
        "利用 `sharp` 在严格保护 `raw/media` 原件零篡改的前提下，生成高压缩率 WebP/AVIF 派生图与纯净棚拍留白图",
        "为工业探头/法兰/抠图/竖幅产品自动标注 `displayFit: \"contain\"` 防裁切指令与防裁头 `focalPoint`",
        "执行 64-bit dHash 去重、跨槽位撞图消解并产出只读 `media-plan.json` 与站内 `/media/*` 实拍白名单",
      ],
      inputs: ["dossier/raw/media 原件素材", "dossier.facts 产品款号绑定"],
      outputs: ["优化派生 WebP/AVIF 资产", "MediaProfile 与防裁切指令摘要", "只读 media-plan.json"],
      guardrails: [
        "绝不篡改原始产品外观细节，绝不伪造产品实拍或引入外部不可信图床链接",
        "所有派生图仅写入独立派生目录，保持原始素材 SHA-256 指纹 100% 不变",
      ],
      current_capabilities: [
        "已上线文档页首图识别降级、像素级防裁切 `contain`/`cover` 分类与双格式 WebP/AVIF 本地优化",
        "已统一去重实拍统计口径、跨槽位撞图自动消解与实拍白名单注入",
      ],
      next_upgrades: [
        "针对高反光精密金属/透明器件支持可选白底阴影归一化与色温一致性增强",
      ],
      code_refs: [
        "packages/generator/src/forge-media-art-director.ts",
        "packages/generator/src/media-processor.ts",
        "apps/platform/src/lib/material-media.ts",
        "apps/platform/src/lib/media-inventory.ts",
      ],
      related_view: "sites",
    },
    {
      id: "site-architect-agent",
      code: "AGT-04",
      name: "UI 架构与 B2B 模板选型 Agent",
      english_name: "UI Architect & B2B Pattern Selector",
      stage: "planning",
      stage_label: "阶段 2 · 并行架构与模板选型",
      execution_mode: "hybrid",
      runtime_state: agent.configured ? "online" : "builtin",
      runtime_label: agent.configured ? "AI 架构师 + B2B 模板库就绪" : "B2B 模板选型引擎就绪",
      engine_summary: agent.configured
        ? `${agentEngineLabel} + B2B 组件模板库（10+ 首屏 Banner · 5 大高转化小组件 · L1 动效）+ DESIGN.md`
        : "内置 B2B 组件模板库选型引擎 + DTCG 色板/字体配方 + DESIGN.md 蓝图生成",
      mission:
        "在 Stage 2 与 AGT-02 并行执行，融合企业行业信号、`MediaProfile`、用户设计简报与 **B2B 组件模板库**，输出可执行 `DESIGN.md` 与 `ForgeSitePlan` 源码规划。",
      responsibilities: [
        "解析新建站步骤 2 注入的 `[B2B Banner: ...]` 与 `[B2B Widgets: ...]` 偏好标记，或按行业自动从 B2B 模板库选定最佳首屏与小组件组合",
        "组合高转化 B2B 首屏模式（如型号快搜、首屏嵌入询价、工业规格总览、OEM/ODM 双轨、暗夜 Bento、品牌画册、全屏轮播）与核心小组件（悬浮咨询球、询盘篮、Ctrl+K 快搜、认证徽章带、移动端底栏）",
        "输出融合 WCAG AA 对比度色板、L1 纯 CSS 零负担动效守则与产品图防裁切契约的 `DESIGN.md` 视觉规格书",
        "规划全站路由、导航精炼结构、多语种切换与各区块内容编排，确保每个区块均锚定知识库真实事实",
      ],
      inputs: ["企业结构信号与 MediaProfile", "用户设计要求与 B2B 模板标记", "B2B 组件模板库"],
      outputs: ["DESIGN.md 视觉与组件规格书", "ForgeSitePlan（含 B2B Banner/Widgets 选型）"],
      guardrails: [
        "只输出经过核验的 B2B 组件模式与配色/结构规格，绝不虚构不存在的业务指标或客服响应承诺",
        "所有选定组件与动效须严格遵守 `prefers-reduced-motion` 与零首屏隐藏原则",
      ],
      current_capabilities: [
        "已打通 B2B 组件模板库至 `DESIGN.md` 与 `ForgeSitePlan` 的结构化选型与提示词注入",
        "支持新建向导显式点选首屏 Banner 与核心高转化小组件，或由 UI Agent 按行业自动匹配",
      ],
      next_upgrades: [
        "引入行业细分内页版式变体库（参数对比矩阵、OEM 流程时间轴、下载中心高定版式）",
      ],
      code_refs: [
        "packages/generator/src/forge-b2b-pattern-library.ts",
        "packages/generator/src/forge-design-recipes.ts",
        "apps/platform/src/lib/web-designer-agent.ts",
        "apps/platform/src/admin/views/modular/B2bComponentTemplates.ts",
      ],
      related_view: "studio",
    },
    {
      id: "ui-forge-agent",
      code: "AGT-05",
      name: "Coding Agent 源码锻造引擎",
      english_name: "Coding Agent Source Forge Engine",
      stage: "forge",
      stage_label: "阶段 3 · 源码锻造",
      execution_mode: "llm-agent",
      runtime_state: agent.configured ? "online" : "needs_config",
      runtime_label: agent.configured ? "Coding Agent 源码锻造就绪" : "待配置 Codex / AGY CLI",
      engine_summary: agent.configured
        ? `${agentEngineLabel} + Next.js + Tailwind v4 源码锻造 + 沙箱增量编译`
        : "需配置本机 Codex CLI 或 AGY CLI 启动全站源码手写与构建",
      mission:
        "作为平台唯一生产建站轨，直接消费知识库、`DESIGN.md`、防裁切媒体指令与 B2B 组件模板蓝图，手写高质量独立 Next.js + Tailwind v4 源码站并完成生产编译导出。",
      responsibilities: [
        "按 `ForgeSitePlan` 与 `DESIGN.md` 手写多语种独立站源码、选定 B2B 首屏 Banner 与悬浮咨询球/询盘篮等高转化小组件",
        "严格遵循 AGT-03 防裁切指令（独立产品/探头图采用 `object-fit: contain` 完整留白展示）与 `/media/*` 实拍白名单",
        "复用共享 `.cache/forge-base-deps/` 依赖池加速编译，并在隔离沙箱内完成静态导出与类型零错校验",
        "支持可视化设计台后续 0-Token TypeScript AST 极速微调，改动失败自动回滚保护在役候选",
      ],
      inputs: ["dossier.ts 核验事实", "DESIGN.md 与 B2B 模板蓝图", "防裁切媒体指令与派生素材"],
      outputs: ["独立 Next.js + Tailwind v4 源码工程", "静态导出预览产物 out/", "编译与自愈遥测"],
      guardrails: [
        "严禁修改 `forge-locks.json` 锁定底座文件、引入外部图床 URL 或泄露任何后台/服务端依赖",
        "所有联系渠道、认证标识、型号规格必须直接读取 `src/lib/dossier.ts`，零硬编码假数据",
      ],
      current_capabilities: [
        "已全面升级为唯一源码锻造建站轨，支持 Codex CLI / AGY CLI 双引擎与自动编译自愈",
        "已接入 B2B 组件模板落地规范、共享依赖池与 0-Token AST 选区局部改版",
      ],
      next_upgrades: [
        "支持按组件模块粒度并行生成与更细粒度的增量重编缓存",
      ],
      code_refs: [
        "packages/generator/src/code-forge.ts",
        "apps/platform/src/lib/forge-build.ts",
        "apps/platform/src/lib/forge-ast-fastpath.ts",
      ],
      related_view: "sites",
    },
    {
      id: "critic-qa-agent",
      code: "AGT-06",
      name: "独立站点评审与视觉返工官",
      english_name: "Independent Site Critic & Visual QA",
      stage: "verification",
      stage_label: "阶段 4 · 评审与视觉返工",
      execution_mode: "hybrid",
      runtime_state: visionReady || rakazo.configured ? "online" : "partial",
      runtime_label: visionReady
        ? "DOM 防裁切 + VLM 多模态评审就绪"
        : rakazo.configured
          ? "静态门禁 + Bot 复核就绪"
          : "Playwright DOM 实测就绪 · VLM 看图待配置",
      engine_summary: visionReady
        ? `Playwright 1440/375 防裁切与遮挡实测 + 6 层 SEO/GEO + ${agentEngineLabel} VLM 评分（≥85 放行）`
        : "Playwright 1440/375 产品图防裁切与移动端浮球避让实测 + 6 层 SEO/GEO + 事实一致性校验",
      mission:
        "以独立只读评审官视角验收源码站构建产物，并行执行 6 层 SEO/GEO、事实零编造、Playwright 双视口产品图防裁切与小组件遮挡检测及 VLM 视觉评分，驱动最多 2 轮定向视觉返工。",
      responsibilities: [
        "在 1440px 桌面端与 375px 移动端实测每张产品图的自然宽高比与渲染比例，拦截 `object-fit: cover` 造成的探头/接头裁切",
        "核查悬浮咨询球与移动端底部操作栏等 B2B 小组件在 375px 下不遮挡主 CTA 按钮、无横向溢出",
        "校验 6 层 SEO/GEO（SSR 参数可读性、Hreflang、JSON-LD）、全站事实验收（邮箱/电话/SKU/认证 100% 匹配档案）与询盘表单端到端可用性",
        "调用 VLM 多模态视觉审稿（≥85 分门禁），输出结构化问题单驱动 Coding Agent 定向视觉返工并同步刷新 `build-run.json`",
      ],
      inputs: ["源码站静态导出产物 out/", "1440px/375px 双视口截图与 DOM 指标", "dossier.json 核验档案"],
      outputs: ["VLM 视觉评分与防裁切实测报告", "定向视觉返工指令（≤2 轮）", "最终放行/拦截裁决"],
      guardrails: [
        "独立只读评审不直接改写页面源码，未达 85 分视觉门禁或存在产品裁切/事实不符一律禁止放行上线",
        "预览验收结果与候选内容哈希强绑定，任何资料或源码变动均强制失效重验",
      ],
      current_capabilities: [
        "已上线产品图自然比例 vs 渲染比例防裁切实测、375px 浮球防遮挡检测与双视口 VLM 视觉返工闭环",
        "已集成 6 层 SEO/GEO、事实零编造核验、模拟询盘提交验收与发布后真实访客 CWV 监测",
      ],
      next_upgrades: [
        "增加跨版本视觉回归对比视图与多语言排版溢出细粒度定位",
      ],
      code_refs: [
        "packages/generator/src/forge-critic.ts",
        "apps/platform/src/lib/visual-critic.ts",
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

/** 返回统一的「1 确定性总控主管 + 6 Agent 协同源码锻造 + B2B 组件模板库」完整架构规格。 */
export function getAgentArchitectureSpec(visibleSlugs: string[] = []): AgentArchitectureSpec {
  const snapshot = getAgentArchitectureSnapshot(visibleSlugs);
  return {
    architecture_name: "数据拆封汇集知识库 → 1 确定性总控主管 + 6 Agent 协同源码锻造 + B2B 组件模板库赋能",
    pipeline_summary:
      "ORCH-00 确定性总控主管统筹 AGT-01 知识库与事实解析 → AGT-03 美工图片二次优化 → (AGT-02 品牌多语文案 ∥ AGT-04 UI 架构与 B2B 模板选型) → AGT-05 Coding Agent 源码锻造 → AGT-06 独立站点评审与视觉返工",
    build_track: "forge",
    supervisor_count: 1,
    agent_count: 6,
    b2b_template_library_enabled: true,
    stages: snapshot.stages,
    agents: snapshot.agents,
    runtime: snapshot.runtime,
  };
}

/** 组装脱敏的 LLM / 视觉自检清单、本地回退队列运行摘要与 6-Agent「确定性基线 vs LLM 增效」能力对照矩阵。 */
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
      name: "知识库与事实解析",
      deterministic_capability: "流式拆封 ZIP/MD/CSV/JSON 为 1:1 可读目录树知识库、参数表格提取、三档就绪度预检与原文锚点校验",
      llm_upgrade: "接入 AGY CLI / Codex CLI / Mastra 执行 PDF/DOCX/扫描件长文档视觉识图与非结构化事实抽取（严格原文落地）",
      current_mode: llm.configured ? "llm+deterministic" : "deterministic-only",
      recent_llm_calls: callsFor("fact-dossier-agent"),
    },
    {
      code: "AGT-03",
      role: "media-art-director-agent",
      name: "美工图片二次优化（Stage 1.5）",
      deterministic_capability: "PDF 画册文档页首图自动降级替换、Sharp 无损派生 WebP/AVIF、产品防裁切 contain 指令标注与 dHash 去重",
      llm_upgrade: "保持确定性零延迟图像处理与像素级防裁切判定，稳定向 Stage 2 与 Coding Agent 输送核验实拍白名单",
      current_mode: "deterministic-only",
      recent_llm_calls: callsFor("media-art-director-agent"),
    },
    {
      code: "AGT-02",
      role: "brand-copywriter-agent",
      name: "品牌多语文案",
      deterministic_capability: "细分行业 B2B 语境精修、中/英/越差异化摘要、全字段 AI 腔清洗与多语纯净度过滤",
      llm_upgrade: "按知识库事实清单撰写地道多语种 B2B 品牌主张与产品卖点（经 Proof Guard 防编造护栏）",
      current_mode: llm.configured ? "llm+deterministic" : "deterministic-only",
      recent_llm_calls: callsFor("brand-copywriter-agent"),
    },
    {
      code: "AGT-04",
      role: "site-architect-agent",
      name: "UI 架构与 B2B 模板选型",
      deterministic_capability: "B2B 组件模板库智能选型（10+ 首屏 Banner · 5 大高转化小组件 · L1 动效）、DTCG 色板配方与 DESIGN.md 生成",
      llm_upgrade: "结合企业信号、MediaProfile 与用户设计要求定制全站信息架构与差异化页面视觉编排",
      current_mode: llm.configured ? "llm+deterministic" : "deterministic-only",
      recent_llm_calls: callsFor("site-architect-agent"),
    },
    {
      code: "AGT-05",
      role: "ui-forge-agent",
      name: "Coding Agent 源码锻造",
      deterministic_capability: "共享依赖池挂载、forge-locks.json 完整性护栏、隔离沙箱编译与 0-Token TypeScript AST 选区快改",
      llm_upgrade: "通过 Codex CLI / AGY CLI 手写全站 Next.js + Tailwind v4 源码，原生落地所选 B2B 首屏与高转化小组件",
      current_mode: llm.configured ? "llm+deterministic" : "deterministic-only",
      recent_llm_calls: callsFor("ui-forge-agent"),
    },
    {
      code: "AGT-06",
      role: "critic-qa-agent",
      name: "独立站点评审与视觉返工",
      deterministic_capability: "6 层 SEO/GEO、事实零编造对账、Playwright 1440/375 产品图防裁切比例检测与 375px 浮球避让检查",
      llm_upgrade: "通过 AGY CLI 或 Codex CLI 多模态 VLM 审阅 1440px/375px 实机截图（≥85 放行），驱动最多 2 轮定向视觉返工",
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
