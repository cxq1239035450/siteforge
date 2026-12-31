"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Descriptions,
  Drawer,
  Empty,
  Input,
  Segmented,
  Skeleton,
  Space,
  Table,
  Tag,
  message,
} from "antd";
import {
  ApartmentOutlined,
  ArrowRightOutlined,
  CheckCircleOutlined,
  ClusterOutlined,
  CodeOutlined,
  ControlOutlined,
  ExperimentOutlined,
  EyeOutlined,
  ReloadOutlined,
  RobotOutlined,
  SafetyCertificateOutlined,
  SearchOutlined,
  SyncOutlined,
  ThunderboltOutlined,
} from "@ant-design/icons";
import type {
  AgentArchitecturePayload,
  AgentRoleSpec,
  AgentRuntimeState,
  AgentStageKey,
  ApiResponse,
  SessionProfile,
} from "@siteforge/contracts";
import type {
  AgentCapabilityMatrixRow,
  AgentReadinessDiagnostics,
} from "../../lib/agent-architecture";
import { fetchAgentArchitecture, getStoredToken } from "../api";
import "./intake.css";
import "./templates.css";
import "./agents.css";

type AgentArchitectureWithDiagnostics = AgentArchitecturePayload & {
  diagnostics?: AgentReadinessDiagnostics;
};

interface AgentArchitectureViewProps {
  session: SessionProfile;
  onNavigate: (menuKey: string) => void;
}

const RUNTIME_TAG_COLOR: Record<AgentRuntimeState, string> = {
  online: "success",
  builtin: "geekblue",
  partial: "warning",
  needs_config: "error",
  planned: "default",
};

const MODE_LABELS: Record<AgentRoleSpec["execution_mode"], string> = {
  "llm-agent": "AI Agent",
  hybrid: "混合协同",
  deterministic: "确定性引擎",
};

const MODE_TAG_COLOR: Record<AgentRoleSpec["execution_mode"], string> = {
  "llm-agent": "purple",
  hybrid: "cyan",
  deterministic: "default",
};

const VIEW_LABELS: Record<NonNullable<AgentRoleSpec["related_view"]>, string> = {
  sites: "站点与建站工坊",
  studio: "可视化设计台",
  products: "产品与事实档案",
  "seo-geo": "SEO & GEO 审计",
  maintain: "自动化运维飞轮",
  review: "智能复核",
  tasks: "任务中心",
};

/** 将所选本机引擎显示为管理员可识别的名称。 */
function localCliName(provider: string) {
  return provider === "codex-cli" ? "Codex CLI" : provider === "agy-cli" ? "AGY CLI" : "";
}

/** 从 CLI 的状态标签提取模型名。 */
function extractCliModelLabel(engine: string): string {
  return engine.replace(/^(?:agy|codex)-cli(?:\s*\((.+)\))?$/i, "$1").trim();
}

/** 展示 SiteForge 多 Agent 建站与复核协作拓扑、实时接入状态与各 Agent 职责边界。 */
export function AgentArchitectureView({
  session,
  onNavigate,
}: AgentArchitectureViewProps) {
  const isAdmin = session.role === "admin";
  const [messageApi, contextHolder] = message.useMessage();
  const [data, setData] = useState<AgentArchitectureWithDiagnostics | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [probing, setProbing] = useState(false);
  const [activeStage, setActiveStage] = useState<AgentStageKey | "all">("all");
  const [modeFilter, setModeFilter] = useState<AgentRoleSpec["execution_mode"] | "all">("all");
  const [keyword, setKeyword] = useState("");
  const [selectedAgent, setSelectedAgent] = useState<AgentRoleSpec | null>(null);

  /** 加载服务端脱敏的多 Agent 架构定义、自检诊断与实时接入状态。 */
  const loadArchitecture = async (isManual = false) => {
    try {
      if (isManual) setRefreshing(true);
      else setLoading(true);
      const snapshot = (await fetchAgentArchitecture()) as AgentArchitectureWithDiagnostics;
      setData(snapshot);
      if (isManual) messageApi.success("已刷新 Agent 实时接入状态");
    } catch (err) {
      messageApi.error(
        err instanceof Error ? err.message : "读取 Agent 架构信息失败"
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  /** 管理员按需触发只读 LLM / 视觉连通性自检（不发起模型推理调用）。 */
  const runSelfCheck = async () => {
    try {
      setProbing(true);
      const token = getStoredToken();
      const res = await fetch("/api/admin/agents", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
      const body = (await res.json().catch(() => null)) as ApiResponse<{
        diagnostics: AgentReadinessDiagnostics;
      }> | null;
      if (!res.ok || !body || body.code !== 0) {
        throw new Error(body?.message || `自检请求失败 (${res.status})`);
      }
      setData((prev) => (prev ? { ...prev, diagnostics: body.data.diagnostics } : prev));
      const probe = body.data.diagnostics.probe;
      if (probe?.status === "ok") messageApi.success(probe.detail);
      else if (probe?.status === "error") messageApi.warning(probe.detail);
      else messageApi.info(probe?.detail || "已完成配置自检");
    } catch (err) {
      messageApi.error(err instanceof Error ? err.message : "模型连通性自检失败");
    } finally {
      setProbing(false);
    }
  };

  useEffect(() => {
    void loadArchitecture(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stages = data?.stages ?? [];
  const allAgents = data?.agents ?? [];
  const runtime = data?.runtime ?? null;
  const diagnostics = data?.diagnostics ?? null;

  const filteredAgents = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return allAgents.filter((item) => {
      if (activeStage !== "all" && item.stage !== activeStage) return false;
      if (modeFilter !== "all" && item.execution_mode !== modeFilter) return false;
      if (!q) return true;
      return [
        item.code,
        item.name,
        item.english_name,
        item.mission,
        item.engine_summary,
        ...item.responsibilities,
        ...item.inputs,
        ...item.outputs,
        ...item.guardrails,
      ]
        .join(" ")
        .toLowerCase()
        .includes(q);
    });
  }, [allAgents, activeStage, modeFilter, keyword]);

  const groupedStages = useMemo(() => {
    return stages
      .map((stage) => ({
        stage,
        agents: filteredAgents.filter((a) => a.stage === stage.key),
      }))
      .filter((group) => group.agents.length > 0);
  }, [stages, filteredAgents]);

  const buildStats = data?.build_stats ?? null;
  const roleStats = useMemo(
    () => new Map((buildStats?.roles ?? []).map((r) => [r.role as string, r])),
    [buildStats]
  );

  const readyCount = allAgents.filter(
    (a) => a.runtime_state === "online" || a.runtime_state === "builtin"
  ).length;

  return (
    <div>
      {contextHolder}
      <div className="page-heading">
        <div>
          <h1>多 Agent 协同源码锻造架构（1 主管 + 6 Agent + B2B 组件模板库）</h1>
          <p>
            全面收敛为「数据拆封汇集知识库 → 1 确定性总控主管 + 6 Agent 协同源码锻造 + B2B 组件模板库赋能」唯一建站主路径：Stage 1 将多源企业资料拆封为 1:1 可读目录树知识库并抽取可溯源事实；Stage 1.5 由 AGT-03 执行 PDF 文档首图降级、WebP/AVIF 二次优化与产品防裁切标注；Stage 2 通过 Promise.all 并行驱动 AGT-02 品牌多语文案与 AGT-04 UI 架构及 B2B 组件模板选型；Stage 3 由 AGT-05 Coding Agent 直接手写并构建独立 Next.js 源码站；Stage 4 由 AGT-06 独立站点评审官执行 1440px/375px 防裁切实测与 VLM 多模态视觉审稿，经质量棘轮与最多 2 轮定向视觉返工放行交付。
          </p>
        </div>
        <Space wrap>
          <Button
            icon={<ReloadOutlined />}
            loading={refreshing}
            onClick={() => void loadArchitecture(true)}
          >
            刷新接入状态
          </Button>
          {isAdmin ? (
            <Button
              icon={<ExperimentOutlined />}
              loading={probing}
              onClick={() => void runSelfCheck()}
            >
              LLM / 视觉自检
            </Button>
          ) : null}
          {isAdmin ? (
            <Button
              type="primary"
              icon={<RobotOutlined />}
              onClick={() => onNavigate("review")}
            >
              进入智能复核
            </Button>
          ) : null}
        </Space>
      </div>

      <div className="dashboard-kpi-grid">
        <div className="dashboard-kpi-card">
          <div className="dashboard-kpi-top">
            <span className="dashboard-kpi-label">协作角色规模</span>
            <span className="dashboard-kpi-icon is-indigo">
              <ApartmentOutlined />
            </span>
          </div>
          <div className="dashboard-kpi-value">1 主管 + 6 Agent</div>
          <div className="dashboard-kpi-foot">
            完全就绪 {readyCount} / {allAgents.length || 7} · 统一源码锻造 + B2B 模板库赋能
          </div>
        </div>

        <div className="dashboard-kpi-card">
          <div className="dashboard-kpi-top">
            <span className="dashboard-kpi-label">主模型解析 / 规划引擎</span>
            <span className="dashboard-kpi-icon is-violet">
              <RobotOutlined />
            </span>
          </div>
          <div className="dashboard-kpi-value">
            {runtime
              ? runtime.agent_configured
                ? localCliName(runtime.agent_provider) || runtime.agent_engine
                : "待配置"
              : "--"}
          </div>
          <div className="dashboard-kpi-foot">
            {runtime
              ? `Provider: ${runtime.agent_provider}${
                  runtime.agent_configured && runtime.agent_engine
                    ? (() => {
                        const detail =
                          localCliName(runtime.agent_provider)
                            ? extractCliModelLabel(runtime.agent_engine)
                            : runtime.agent_engine;
                        return detail && detail !== runtime.agent_provider ? ` · ${detail}` : "";
                      })()
                    : ""
                } · ${
                  runtime.agent_configured
                    ? diagnostics?.llm.vision_supported
                      ? "多模态读图就绪"
                      : "已配置就绪"
                    : "当前回退确定性规则"
                }`
              : "正在检测服务端配置"}
          </div>
        </div>

        <div className="dashboard-kpi-card">
          <div className="dashboard-kpi-top">
            <span className="dashboard-kpi-label">采集与独立复核服务</span>
            <span className="dashboard-kpi-icon is-emerald">
              <SafetyCertificateOutlined />
            </span>
          </div>
          <div className="dashboard-kpi-value">
            {runtime
              ? `${runtime.crawler_configured ? "Hub 已连" : "内置采集"} · ${runtime.reviewer_bot_configured ? "Bot 已连" : "Bot 待配"}`
              : "--"}
          </div>
          <div className="dashboard-kpi-foot">
            {runtime
              ? `采集源 ${runtime.crawler_provider}${runtime.shared_reviewer_bot ? " · 共享复核 Bot" : ""}`
              : "只读检测外部服务状态"}
          </div>
        </div>

        <div className="dashboard-kpi-card">
          <div className="dashboard-kpi-top">
            <span className="dashboard-kpi-label">任务编排与队列护栏</span>
            <span className="dashboard-kpi-icon is-amber">
              <ControlOutlined />
            </span>
          </div>
          <div className="dashboard-kpi-value">
            ≤ {runtime?.max_rework_rounds ?? 2} 轮返工
          </div>
          <div className="dashboard-kpi-foot">
            {diagnostics?.queue.mode === "bullmq-redis" || runtime?.queue_configured
              ? "BullMQ + Redis 分布式异步队列已启用"
              : diagnostics?.queue
                ? `本地轻量异步队列就绪（并发 ${diagnostics.queue.concurrency} · 运行中 ${diagnostics.queue.running} · 已完成 ${diagnostics.queue.completed}）`
                : "本地轻量异步队列就绪"}
          </div>
        </div>
      </div>

      {diagnostics ? (
        <Card
          className="panel-card"
          title={
            <Space size={8}>
              <ExperimentOutlined style={{ color: "#2563eb" }} />
              <span>LLM / 多模态视觉就绪自检与「确定性 vs LLM」能力矩阵</span>
            </Space>
          }
          extra={
            <Space size={6} wrap>
              <Tag color={diagnostics.llm.configured ? "success" : "default"} style={{ marginInlineEnd: 0 }}>
                LLM:{" "}
                {diagnostics.llm.configured
                  ? localCliName(diagnostics.llm.provider)
                    ? (() => {
                        const detail = extractCliModelLabel(diagnostics.llm.engine);
                        const name = localCliName(diagnostics.llm.provider);
                        return detail ? `${name} (${detail})` : name;
                      })()
                    : `${diagnostics.llm.provider}/${diagnostics.llm.engine}`
                  : "确定性离线模式"}
              </Tag>
              <Tag color={diagnostics.llm.vision_supported ? "purple" : "warning"} style={{ marginInlineEnd: 0 }}>
                视觉审稿:{" "}
                {diagnostics.llm.vision_supported
                  ? localCliName(diagnostics.llm.provider)
                    ? localCliName(diagnostics.llm.provider) + " 多模态读图就绪"
                    : "多模态读图就绪"
                  : "仅 DOM 实测"}
              </Tag>
              <Tag color={diagnostics.queue.mode === "bullmq-redis" ? "geekblue" : "cyan"} style={{ marginInlineEnd: 0 }}>
                队列: {diagnostics.queue.mode === "bullmq-redis" ? "BullMQ + Redis" : `本地并发 ${diagnostics.queue.concurrency}`}
              </Tag>
            </Space>
          }
        >
          {diagnostics.probe ? (
            <Alert
              style={{ marginBlockEnd: 12 }}
              showIcon
              type={
                diagnostics.probe.status === "ok"
                  ? "success"
                  : diagnostics.probe.status === "error"
                    ? "error"
                    : "info"
              }
              message={`连通性自检（${new Date(diagnostics.probe.checked_at).toLocaleTimeString()}）`}
              description={diagnostics.probe.detail}
            />
          ) : null}

          <Space wrap size={[8, 8]} style={{ marginBlockEnd: isAdmin ? 10 : 14 }}>
            {diagnostics.llm.checklist.map((item) => (
              <Tag
                key={item.key}
                color={item.ready ? "success" : "warning"}
                style={{ marginInlineEnd: 0 }}
              >
                {item.label}：{item.hint}
              </Tag>
            ))}
          </Space>

          {isAdmin ? (
            <div className="muted-text" style={{ fontSize: 12.5, marginBlockEnd: 14, lineHeight: 1.7 }}>
              在项目目录运行 <code className="mono-chip">pnpm local:configure codex-cli</code> 或{" "}
              <code className="mono-chip">pnpm local:configure agy-cli</code> 切换本机引擎。
              使用 <code className="mono-chip">pnpm worker:local</code> 启动的执行器会等在途任务完成后重载配置。
            </div>
          ) : null}

          <Table<AgentCapabilityMatrixRow>
            size="small"
            pagination={false}
            rowKey="role"
            dataSource={diagnostics.capability_matrix}
            scroll={{ x: 760 }}
            columns={[
              {
                title: "Agent",
                dataIndex: "code",
                width: 170,
                render: (_code: string, row: AgentCapabilityMatrixRow) => (
                  <Space size={6}>
                    <span className="mono-chip">{row.code}</span>
                    <span>{row.name}</span>
                  </Space>
                ),
              },
              {
                title: "当前运行态",
                dataIndex: "current_mode",
                width: 145,
                render: (mode: AgentCapabilityMatrixRow["current_mode"]) => (
                  <Tag
                    color={
                      mode === "vision+deterministic"
                        ? "purple"
                        : mode === "llm+deterministic"
                          ? "success"
                          : "geekblue"
                    }
                    style={{ marginInlineEnd: 0 }}
                  >
                    {mode === "vision+deterministic"
                      ? "多模态 + 确定性"
                      : mode === "llm+deterministic"
                        ? "LLM + 确定性"
                        : "确定性离线基线"}
                  </Tag>
                ),
              },
              {
                title: "零模型确定性基线（随时可用）",
                dataIndex: "deterministic_capability",
              },
              {
                title: "接入 LLM / 视觉后的增效能力",
                dataIndex: "llm_upgrade",
              },
              {
                title: "近期调用",
                dataIndex: "recent_llm_calls",
                width: 90,
                align: "right",
                render: (calls: number) => <span className="mono-chip">{calls} 次</span>,
              },
            ]}
          />
        </Card>
      ) : null}

      <Card
        className="panel-card"
        title={
          <Space size={8}>
            <CheckCircleOutlined style={{ color: "#16a34a" }} />
            <span>近期真实建站（总控记录）</span>
          </Space>
        }
        extra={
          buildStats && buildStats.runs_total > 0 ? (
            <span className="muted-text" style={{ fontSize: 12 }}>
              共 {buildStats.runs_total} 次 · 可交付 {buildStats.deliverable} · 未放行 {buildStats.blocked} · 均活跃{" "}
              {buildStats.active_agent_avg ?? 0} Agent · 真实 LLM 调用 {buildStats.total_llm_calls ?? 0} 次 · 返工{" "}
              {buildStats.rework_rounds_total} 轮
            </span>
          ) : null
        }
      >
        {loading ? (
          <Skeleton active paragraph={{ rows: 2 }} />
        ) : !buildStats || buildStats.runs_total === 0 ? (
          <Empty description={isAdmin ? "还没有经过建站总控的站点，新建站点或执行 site:provision 后显示。" : "已授权站点暂无建站总控记录。"} />
        ) : (
          <Space wrap size={[8, 8]}>
            {buildStats.recent.map((r) => (
              <Tag
                key={r.slug}
                color={r.outcome === "deliverable" ? "success" : "warning"}
                style={{ marginInlineEnd: 0 }}
              >
                {r.slug} · {r.outcome === "deliverable" ? "可交付" : "未放行"} · 活跃 {r.active_agent_count ?? 0} / 跳过{" "}
                {r.skipped_agent_count ?? 0} · LLM {r.total_llm_calls ?? 0} 次
                {r.parallel_groups?.length ? ` · 并行组 ${r.parallel_groups.length}` : ""} · 返工 {r.rework_rounds} 轮 · 遗留{" "}
                {r.open_findings} 项
              </Tag>
            ))}
          </Space>
        )}
      </Card>

      <Card className="panel-card sf-agent-topo-card">
        <div className="sf-agent-topo-head">
          <div className="sf-toolbar-title">
            <ClusterOutlined style={{ color: "#2563eb" }} />
            <span>数据拆封知识库 → 1 主管 + 6 Agent 源码锻造拓扑</span>
            <span className="sf-count-pill">{stages.length || 5} 阶段</span>
          </div>
          <Space size={8} wrap>
            <Tag color="geekblue" style={{ marginInlineEnd: 0 }}>
              B2B 组件模板库赋能（10+ 首屏 · 5 大高转化小组件 · L1 动效）
            </Tag>
            <span className="sf-agent-topo-loop">
              <SyncOutlined />
              视觉评审与防裁切打回 · 最多 {runtime?.max_rework_rounds ?? 2} 轮定向返工
            </span>
          </Space>
        </div>

        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: 6,
            padding: "10px 12px",
            marginBottom: 14,
            borderRadius: 10,
            border: "1px solid var(--adm-border, #e2e8f0)",
            background: "var(--adm-canvas, #f8fafc)",
            fontSize: 12,
          }}
        >
          <Tag color="blue" style={{ marginInlineEnd: 0 }}>数据拆封汇集知识库</Tag>
          <span style={{ color: "#94a3b8" }}>→</span>
          <Tag color="purple" style={{ marginInlineEnd: 0 }}>ORCH-00 确定性总控主管</Tag>
          <span style={{ color: "#94a3b8" }}>→</span>
          <Tag style={{ marginInlineEnd: 0 }}>AGT-01 知识库与事实解析</Tag>
          <span style={{ color: "#94a3b8" }}>→</span>
          <Tag color="cyan" style={{ marginInlineEnd: 0 }}>AGT-03 美工图片二次优化</Tag>
          <span style={{ color: "#94a3b8" }}>→</span>
          <Tag color="geekblue" style={{ marginInlineEnd: 0 }}>AGT-02 品牌多语文案 ∥ AGT-04 UI 架构与 B2B 模板选型</Tag>
          <span style={{ color: "#94a3b8" }}>→</span>
          <Tag color="purple" style={{ marginInlineEnd: 0 }}>AGT-05 Coding Agent 源码锻造</Tag>
          <span style={{ color: "#94a3b8" }}>→</span>
          <Tag color="success" style={{ marginInlineEnd: 0 }}>AGT-06 独立站点评审与视觉返工</Tag>
        </div>

        {loading ? (
          <Skeleton active paragraph={{ rows: 3 }} />
        ) : (
          <div className="sf-agent-pipeline" role="region" aria-label="多 Agent 协作流水线">
            {stages.map((stage) => {
              const stageAgents = allAgents.filter((a) => a.stage === stage.key);
              const isSelected = activeStage === stage.key;
              return (
                <div
                  key={stage.key}
                  className={`sf-agent-stage-col ${isSelected ? "is-selected" : ""}`}
                >
                  <div className="sf-agent-stage-meta">
                    <span className="sf-agent-stage-step">
                      {stage.order === 0 ? "CONTROL" : `STAGE 0${stage.order}`}
                    </span>
                    {stage.parallel ? (
                      <Tag color="geekblue" style={{ marginInlineEnd: 0, fontSize: 11 }}>
                        并行协同
                      </Tag>
                    ) : null}
                  </div>
                  <h3 className="sf-agent-stage-name">{stage.title}</h3>
                  <p className="sf-agent-stage-desc">{stage.subtitle}</p>
                  <div className="sf-agent-node-list">
                    {stageAgents.map((agent) => (
                      <button
                        key={agent.id}
                        type="button"
                        className="sf-agent-node-btn"
                        onClick={() => setSelectedAgent(agent)}
                      >
                        <div className="sf-agent-node-top">
                          <span className="sf-agent-node-code">{agent.code}</span>
                          <span className="sf-agent-node-status">
                            <span
                              className={`sf-agent-dot is-${agent.runtime_state}`}
                              aria-hidden="true"
                            />
                            {MODE_LABELS[agent.execution_mode]}
                          </span>
                        </div>
                        <span className="sf-agent-node-title">{agent.name}</span>
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <Card className="panel-card sf-agent-filter-card">
        <div className="sf-tpl-filter-top">
          <div className="sf-toolbar-title">
            <span>Agent 职责清单</span>
            <span className="sf-count-pill">{filteredAgents.length}</span>
          </div>
          <div className="sf-agent-filter-controls">
            <Segmented
              aria-label="按执行模式筛选"
              value={modeFilter}
              onChange={(value) =>
                setModeFilter(value as AgentRoleSpec["execution_mode"] | "all")
              }
              options={[
                { label: "全部类型", value: "all" },
                { label: "AI Agent", value: "llm-agent" },
                { label: "混合协同", value: "hybrid" },
                { label: "确定性引擎", value: "deterministic" },
              ]}
            />
            <search>
              <Input
                allowClear
                aria-label="搜索 Agent 或职责"
                prefix={<SearchOutlined style={{ color: "#94a3b8" }} />}
                placeholder="搜索 Agent、职责、输入输出或源码..."
                style={{ width: 280, maxWidth: "100%" }}
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
              />
            </search>
          </div>
        </div>

        <div
          className="sf-agent-stage-pills"
          role="group"
          aria-label="按流水线阶段筛选"
        >
          <button
            type="button"
            className={`sf-tpl-pill ${activeStage === "all" ? "is-active" : ""}`}
            aria-pressed={activeStage === "all"}
            onClick={() => setActiveStage("all")}
          >
            <span>全部阶段</span>
            <span className="sf-tpl-pill-count">{allAgents.length}</span>
          </button>
          {stages.map((stage) => (
            <button
              key={stage.key}
              type="button"
              className={`sf-tpl-pill ${activeStage === stage.key ? "is-active" : ""}`}
              aria-pressed={activeStage === stage.key}
              onClick={() => setActiveStage(stage.key)}
            >
              <span>{stage.title}</span>
              <span className="sf-tpl-pill-count">
                {allAgents.filter((a) => a.stage === stage.key).length}
              </span>
            </button>
          ))}
        </div>
      </Card>

      {loading ? (
        <div className="sf-agent-grid">
          {[1, 2].map((idx) => (
            <Card key={idx} className="panel-card">
              <Skeleton active paragraph={{ rows: 5 }} />
            </Card>
          ))}
        </div>
      ) : groupedStages.length === 0 ? (
        <Card className="panel-card">
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="没有匹配的 Agent 角色，请调整筛选条件"
          >
            <Button
              onClick={() => {
                setActiveStage("all");
                setModeFilter("all");
                setKeyword("");
              }}
            >
              重置筛选
            </Button>
          </Empty>
        </Card>
      ) : (
        groupedStages.map(({ stage, agents }) => (
          <section
            key={stage.key}
            className="sf-agent-section"
            aria-labelledby={`agent-stage-${stage.key}`}
          >
            <div className="sf-agent-section-head">
              <div className="sf-agent-section-title">
                <Tag color="geekblue" style={{ marginInlineEnd: 0, fontWeight: 600 }}>
                  {stage.order === 0 ? "总控底座" : `STAGE 0${stage.order}`}
                </Tag>
                <h2 id={`agent-stage-${stage.key}`}>{stage.title}</h2>
                {stage.parallel ? (
                  <Tag color="cyan" style={{ marginInlineEnd: 0 }}>
                    可并行执行
                  </Tag>
                ) : null}
              </div>
              <p>{stage.subtitle}</p>
            </div>

            <div className="sf-agent-grid">
              {agents.map((agent) => (
                <article key={agent.id} className="sf-agent-card">
                  <header className="sf-agent-card-header">
                    <div className="sf-agent-card-badges">
                      <div className="sf-agent-card-badges-left">
                        <span className="mono-chip">{agent.code}</span>
                        <Tag
                          color={MODE_TAG_COLOR[agent.execution_mode]}
                          style={{ marginInlineEnd: 0 }}
                        >
                          {MODE_LABELS[agent.execution_mode]}
                        </Tag>
                      </div>
                      <Tag
                        color={RUNTIME_TAG_COLOR[agent.runtime_state]}
                        style={{ marginInlineEnd: 0 }}
                      >
                        {agent.runtime_label}
                      </Tag>
                    </div>
                    <h3>{agent.name}</h3>
                    <span className="sf-agent-en-name">{agent.english_name}</span>
                  </header>

                  <div className="sf-agent-card-mission">
                    <p>{agent.mission}</p>
                    <div className="sf-agent-engine-bar">
                      <ThunderboltOutlined style={{ color: "#2563eb", flexShrink: 0 }} />
                      <span>{agent.engine_summary}</span>
                    </div>
                    {roleStats.get(agent.id)?.runs ? (
                      <div className="muted-text" style={{ fontSize: 12, marginTop: 6 }}>
                        近期建站 {roleStats.get(agent.id)!.runs} 次 · 活跃 {roleStats.get(agent.id)!.passed} · 跳过{" "}
                        {roleStats.get(agent.id)!.skipped} · 失败 {roleStats.get(agent.id)!.failed} · LLM{" "}
                        {roleStats.get(agent.id)!.llm_calls ?? 0} 次 · 返工派单{" "}
                        {roleStats.get(agent.id)!.rework_dispatches} · 遗留 {roleStats.get(agent.id)!.open_findings} 项 ·
                        平均 {roleStats.get(agent.id)!.average_ms} ms
                      </div>
                    ) : null}
                  </div>

                  <div className="sf-agent-card-body">
                    <div>
                      <div className="sf-agent-block-label">核心职责</div>
                      <ul className="sf-agent-duty-list">
                        {agent.responsibilities.map((duty) => (
                          <li key={duty}>{duty}</li>
                        ))}
                      </ul>
                    </div>

                    <div className="sf-agent-io-grid">
                      <div className="sf-agent-io-box">
                        <div className="sf-agent-block-label">输入契约</div>
                        <div className="sf-agent-io-tags">
                          {agent.inputs.map((inp) => (
                            <Tag key={inp}>{inp}</Tag>
                          ))}
                        </div>
                      </div>
                      <div className="sf-agent-io-box">
                        <div className="sf-agent-block-label">输出产物</div>
                        <div className="sf-agent-io-tags">
                          {agent.outputs.map((out) => (
                            <Tag key={out} color="blue">
                              {out}
                            </Tag>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="sf-agent-guardrail-box">
                      <strong>硬约束边界：</strong>
                      {agent.guardrails[0]}
                    </div>
                  </div>

                  <footer className="sf-agent-card-footer">
                    <Button
                      size="small"
                      icon={<EyeOutlined />}
                      onClick={() => setSelectedAgent(agent)}
                    >
                      职责与演进详情
                    </Button>
                    {agent.related_view ? (
                      <Button
                        size="small"
                        type="link"
                        icon={<ArrowRightOutlined />}
                        iconPosition="end"
                        onClick={() => onNavigate(agent.related_view!)}
                      >
                        {VIEW_LABELS[agent.related_view]}
                      </Button>
                    ) : null}
                  </footer>
                </article>
              ))}
            </div>
          </section>
        ))
      )}

      <Drawer
        title={
          selectedAgent ? (
            <Space size={8} wrap>
              <span className="mono-chip">{selectedAgent.code}</span>
              <span>{selectedAgent.name}</span>
              <Tag
                color={RUNTIME_TAG_COLOR[selectedAgent.runtime_state]}
                style={{ marginInlineEnd: 0 }}
              >
                {selectedAgent.runtime_label}
              </Tag>
            </Space>
          ) : (
            "Agent 职责详情"
          )
        }
        width={620}
        open={!!selectedAgent}
        onClose={() => setSelectedAgent(null)}
        extra={
          selectedAgent?.related_view ? (
            <Button
              type="primary"
              onClick={() => {
                const target = selectedAgent.related_view!;
                setSelectedAgent(null);
                onNavigate(target);
              }}
            >
              打开{VIEW_LABELS[selectedAgent.related_view]}
            </Button>
          ) : null
        }
      >
        {selectedAgent ? (
          <div className="sf-agent-drawer-body">
            <Alert
              type={
                selectedAgent.runtime_state === "online" ||
                selectedAgent.runtime_state === "builtin"
                  ? "success"
                  : "warning"
              }
              showIcon
              message={selectedAgent.engine_summary}
              description={selectedAgent.mission}
            />

            <Descriptions bordered size="small" column={1}>
              <Descriptions.Item label="英文角色">
                <code>{selectedAgent.english_name}</code>
              </Descriptions.Item>
              <Descriptions.Item label="所属阶段">
                {selectedAgent.stage_label}
              </Descriptions.Item>
              <Descriptions.Item label="执行模式">
                <Tag color={MODE_TAG_COLOR[selectedAgent.execution_mode]}>
                  {MODE_LABELS[selectedAgent.execution_mode]}
                </Tag>
              </Descriptions.Item>
              <Descriptions.Item label="输入契约">
                <Space wrap size={[6, 6]}>
                  {selectedAgent.inputs.map((inp) => (
                    <Tag key={inp} style={{ marginInlineEnd: 0 }}>
                      {inp}
                    </Tag>
                  ))}
                </Space>
              </Descriptions.Item>
              <Descriptions.Item label="输出产物">
                <Space wrap size={[6, 6]}>
                  {selectedAgent.outputs.map((out) => (
                    <Tag key={out} color="blue" style={{ marginInlineEnd: 0 }}>
                      {out}
                    </Tag>
                  ))}
                </Space>
              </Descriptions.Item>
            </Descriptions>

            <div>
              <div className="sf-intake-section-title">核心职责清单</div>
              <ul className="sf-agent-drawer-list">
                {selectedAgent.responsibilities.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>

            <div>
              <div className="sf-intake-section-title">安全边界与硬约束</div>
              <ul className="sf-agent-drawer-list">
                {selectedAgent.guardrails.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>

            <div>
              <div className="sf-intake-section-title">当前已落地能力</div>
              <ul className="sf-tpl-pattern-list">
                {selectedAgent.current_capabilities.map((cap) => (
                  <li key={cap}>
                    <CheckCircleOutlined className="sf-tpl-pattern-icon" />
                    <span>{cap}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <div className="sf-intake-section-title">下一阶段美化与多 Agent 演进方向</div>
              <ul className="sf-agent-drawer-list">
                {selectedAgent.next_upgrades.map((up) => (
                  <li key={up}>{up}</li>
                ))}
              </ul>
            </div>

            <div>
              <div className="sf-intake-section-title">关联代码模块</div>
              <div className="sf-agent-code-list">
                {selectedAgent.code_refs.map((file) => (
                  <span key={file} className="mono-chip">
                    <CodeOutlined style={{ marginInlineEnd: 5 }} />
                    {file}
                  </span>
                ))}
              </div>
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  );
}
