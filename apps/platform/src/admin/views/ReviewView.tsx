"use client";

import React, { useState } from "react";
import {
  Alert,
  Button,
  Card,
  Empty,
  Grid,
  List,
  Popconfirm,
  Radio,
  Select,
  Skeleton,
  Space,
  Tag,
  message,
} from "antd";
import {
  ApiOutlined,
  ArrowRightOutlined,
  DownloadOutlined,
  FileTextOutlined,
  ProfileOutlined,
  ReloadOutlined,
  RobotOutlined,
} from "@ant-design/icons";
import type {
  ReviewRequest,
  ReviewWorkspace,
  WorkspaceSnapshot,
} from "@siteforge/contracts";
import { fetchReview, startReview } from "../api";
import {
  DESTINATION_LABELS,
  ReviewResults,
  areas,
  modes,
  resolveCheckMeta,
} from "./ReviewResults";
import type { AdminNavigateOptions } from "./SeoGeoAuditView";
import { useSiteWorkspace } from "./useSiteWorkspace";
import "./task-center.css";

const states = {
  queued: "排队中",
  planning: "分析中",
  reviewing: "复核中",
  complete: "已完成",
  stale: "已过期",
  failed: "失败",
  cancelled: "已取消",
} as const;

const statuses = {
  ok: "已通过",
  review: "待核实",
  blocked: "有阻断",
  unchecked: "未检查",
} as const;

const colors = {
  ok: "green",
  review: "orange",
  blocked: "red",
  unchecked: "default",
} as const;

const CRAWLER_PROVIDER_LABELS: Record<string, string> = {
  "crawler-hub": "爬虫中枢",
  "firecrawl-api": "Firecrawl",
  direct: "直连抓取",
};

const ENGINE_LABELS: Record<string, string> = {
  "agy-cli": "本地 AGY CLI 引擎",
  "codex-cli": "本地 AGY CLI 引擎（兼容）",
  mastra: "AI 分析工作流",
  codex: "Codex 工作流",
  agy: "AGY 工作流",
};

const VERDICT_LABELS: Record<string, string> = {
  consistent: "与证据一致",
  revise: "需要修订",
  insufficient: "证据不足",
};

interface ReviewViewProps {
  slug: string;
  isAdmin: boolean;
  onNavigate?: (tab: string, options?: AdminNavigateOptions) => void;
}

/** 排队、分析和外部复核期间保持只读轮询。 */
function hasActiveReview({ latest }: ReviewWorkspace) {
  return !!latest && ["queued", "planning", "reviewing"].includes(latest.state);
}

/** 格式化检查项证据文本中的 ISO 时间为中文时间，并按角色脱敏底层抓取器名称。 */
function formatCheckEvidence(
  check: WorkspaceSnapshot["checks"][number],
  isAdmin: boolean
): string {
  let text = check.evidence;
  const isoMatch = text.match(
    /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)\b/
  );
  if (isoMatch) {
    const parsed = new Date(isoMatch[1]);
    if (!Number.isNaN(parsed.getTime())) {
      const formatted = parsed.toLocaleString("zh-CN", { hour12: false });
      text = text.replace(isoMatch[1], formatted);
    }
  }
  if (isAdmin) {
    text = text
      .replace(/\bcrawler-hub\b/g, "爬虫中枢")
      .replace(/\bfirecrawl-api\b/g, "Firecrawl")
      .replace(/\bdirect\b/g, "直连抓取");
  } else {
    text = text.replace(
      /\s*·\s*(?:crawler-hub|firecrawl-api|direct)\s*·\s*/g,
      " · 实时抽检 · "
    );
  }
  return text;
}

/** 将管理员可见的服务引擎标识本地化为清晰中文标签。 */
function formatAdminEngine(engine?: string): string {
  if (!engine) return "已配置";
  if (ENGINE_LABELS[engine]) return ENGINE_LABELS[engine];
  const agyModel = engine.match(/^agy-cli\s*\((.+)\)$/i)?.[1]?.trim();
  if (agyModel) return `本地 AGY CLI 引擎（${agyModel}）`;
  if (engine.startsWith("agy-cli")) return "本地 AGY CLI 引擎";
  return engine;
}

/** 将管理员可见的抓取器标识本地化为清晰中文标签。 */
function formatAdminCrawler(provider?: string): string {
  if (!provider) return "未配置";
  return CRAWLER_PROVIDER_LABELS[provider] ?? provider;
}

/** 生成运营可读的 Markdown 复核报告，不包含原始内部 ID 或内部凭据。 */
function buildReviewMarkdown(
  slug: string,
  data: ReviewWorkspace,
  isAdmin: boolean
): string {
  const { snapshot, latest } = data;
  const checkedAt = new Date(snapshot.checked_at).toLocaleString("zh-CN", {
    hour12: false,
  });
  const lines: string[] = [
    `# SiteForge 站点智能复核报告`,
    ``,
    `- **站点标识**：\`${slug}\``,
    `- **数据版本**：\`${snapshot.revision.slice(0, 8)}\``,
    `- **体检时间**：${checkedAt}`,
    ``,
    `## 确定性检查汇总`,
    ``,
    `| 所属领域 | 检查项 | 状态 | 实测证据 |`,
    `| --- | --- | --- | --- |`,
  ];

  for (const check of snapshot.checks) {
    lines.push(
      `| ${areas[check.area]} | ${check.title} | ${statuses[check.status]} | ${formatCheckEvidence(check, isAdmin).replace(/\|/g, "｜")} |`
    );
  }

  if (latest) {
    lines.push(
      ``,
      `## 最近一次复核记录`,
      ``,
      `- **范围**：${areas[latest.area]}`,
      `- **模式**：${modes[latest.mode]}`,
      `- **状态**：${states[latest.state]}`,
      `- **更新时间**：${new Date(latest.updated_at).toLocaleString("zh-CN", { hour12: false })}`,
      `- **对应版本**：\`${latest.revision.slice(0, 8)}\``
    );
    if (latest.error) {
      lines.push(`- **提示信息**：${latest.error}`);
    }
    const sections = [
      latest.plan ? { title: "AI 分析建议", result: latest.plan } : null,
      latest.review ? { title: "智能交叉复核", result: latest.review } : null,
    ].filter((item): item is NonNullable<typeof item> => item !== null);

    for (const section of sections) {
      const verdictText = section.result.verdict
        ? `（结论：${VERDICT_LABELS[section.result.verdict] ?? section.result.verdict}）`
        : "";
      lines.push(``, `### ${section.title}${verdictText}`, ``, section.result.summary);
      if (section.result.suggestions.length > 0) {
        lines.push(``);
        section.result.suggestions.forEach((item, index) => {
          const meta = resolveCheckMeta(item.checkId, snapshot);
          lines.push(`${index + 1}. **${meta.title}**：${item.action}`);
        });
      }
    }
  } else {
    lines.push(``, `## 最近一次复核记录`, ``, `本站暂无历史复核记录。`);
  }

  return lines.join("\n");
}

/** 触发浏览器下载本地复核报告文件。 */
function downloadFile(content: string, filename: string, mimeType: string): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([content], { type: mimeType }));
  link.download = filename;
  link.style.display = "none";
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
}

/** 汇总各工作区的确定性检查，支持数据库离线降级查看、自动匹配可用复核模式与过期任务强制重启。 */
export function ReviewView({ slug, isAdmin, onNavigate }: ReviewViewProps) {
  const { sm } = Grid.useBreakpoint();
  const [messageApi, contextHolder] = message.useMessage();
  const {
    data,
    reading: loading,
    writing: running,
    error,
    actionError,
    pending,
    refresh,
    submit: send,
  } = useSiteWorkspace(slug, fetchReview, startReview, hasActiveReview);
  const [area, setArea] = useState<ReviewRequest["area"]>("all");
  const [selectedMode, setSelectedMode] = useState<ReviewRequest["mode"] | null>(
    null
  );
  const [dismissedActionError, setDismissedActionError] = useState("");

  const latest = data?.latest ?? null;
  const visibleActionError =
    actionError && actionError !== dismissedActionError ? actionError : "";

  /** 下载结构化原始快照（JSON），不包含会话令牌或外部模型输出。 */
  function downloadJson() {
    if (!data) return;
    downloadFile(
      JSON.stringify(data.snapshot, null, 2),
      `${slug}-workspace.json`,
      "application/json;charset=utf-8"
    );
    void messageApi.success("已导出原始快照 JSON");
  }

  /** 导出运营可直接阅读与转发的 Markdown 复核报告。 */
  function downloadMarkdown() {
    if (!data) return;
    downloadFile(
      buildReviewMarkdown(slug, data, isAdmin),
      `${slug}-review-report.md`,
      "text/markdown;charset=utf-8"
    );
    void messageApi.success("已导出可读 Markdown 复核报告");
  }

  if (!data) {
    return loading ? (
      <Skeleton active />
    ) : (
      <Alert
        type="error"
        showIcon
        message={error || "无法加载复核工作区"}
        action={
          <Button size="small" onClick={refresh}>
            重试
          </Button>
        }
      />
    );
  }
  if (
    data.snapshot.tenant_id !== slug ||
    (latest && latest.tenant_id !== slug)
  ) {
    return (
      <Alert
        type="error"
        showIcon
        message="复核数据与当前站点不匹配，请重新选择站点。"
      />
    );
  }

  const { checks, automation, revision } = data.snapshot;
  const filtered = checks.filter(
    (check) => area === "all" || check.area === area
  );
  const areaOptions = Object.entries(areas).map(([value, label]) => ({
    value,
    label,
  }));

  const mastra = automation.mastra === "configured";
  const bot = automation.bot === "configured";
  const defaultMode: ReviewRequest["mode"] =
    mastra && bot ? "joint" : mastra ? "mastra" : bot ? "bot" : "joint";
  const mode = selectedMode ?? defaultMode;
  const ready = (mode === "bot" || mastra) && (mode === "mastra" || bot);
  const same =
    latest?.state === "complete" &&
    latest.area === area &&
    latest.mode === mode &&
    latest.revision === revision;
  const dbDisconnected = Boolean(
    data.db_warning?.includes("任务数据库暂未连接")
  );
  const outdatedActive =
    !!latest &&
    pending &&
    (latest.revision !== revision ||
      Boolean(latest.error?.includes("已过期")) ||
      Boolean(data.db_warning?.includes("已过期")));
  const disabled =
    !ready ||
    loading ||
    running ||
    same ||
    dbDisconnected ||
    (pending && !outdatedActive) ||
    !!error;
  const shared = mode !== "mastra" && automation.shared_bot;

  /** 切换检查范围或模式时清除上一次提交失败提示，防止按钮被永久锁死。 */
  function handleAreaChange(nextArea: ReviewRequest["area"]) {
    setArea(nextArea);
    if (actionError) setDismissedActionError(actionError);
  }

  /** 切换复核模式并清除旧提交错误提示。 */
  function handleModeChange(nextMode: ReviewRequest["mode"]) {
    setSelectedMode(nextMode);
    if (actionError) setDismissedActionError(actionError);
  }

  /** 确认后提交范围、服务模式、数据版本及可选强制重启标记。 */
  async function submit(forceRestart = false) {
    if (!data || !isAdmin || running || !ready || dbDisconnected) return;
    if (!forceRestart && disabled) return;
    setDismissedActionError("");
    await send({
      area,
      mode,
      revision: data.snapshot.revision,
      ...(forceRestart ? { force_restart: true } : {}),
    });
  }

  return (
    <div className="review-workspace">
      {contextHolder}
      <div className="page-heading">
        <div>
          <h1>智能复核</h1>
          <p>
            汇总建站质量、SEO/GEO 体检与运维巡检证据，按需发起 AI 分析或交叉复核。所有建议均需人工确认，复核不会擅自修改站点。
          </p>
        </div>
        <Space wrap>
          {onNavigate && (
            <Button
              icon={<ProfileOutlined />}
              onClick={() => onNavigate("tasks")}
            >
              任务中心
            </Button>
          )}
          <Button
            icon={<ReloadOutlined />}
            onClick={() => {
              setDismissedActionError("");
              refresh();
            }}
            loading={loading}
            disabled={running}
          >
            刷新状态
          </Button>
          <Button icon={<FileTextOutlined />} onClick={downloadMarkdown}>
            导出复核报告 (MD)
          </Button>
          <Button icon={<DownloadOutlined />} onClick={downloadJson}>
            导出原始快照 (JSON)
          </Button>
        </Space>
      </div>

      <div
        style={{
          display: "grid",
          gap: 16,
          gridTemplateColumns: "minmax(0, 1fr)",
        }}
      >
        {data.db_warning && (
          <Alert
            showIcon
            type="warning"
            message={
              outdatedActive
                ? "检测到已过期的进行中复核任务"
                : "任务服务降级提醒（以下仍正常展示本地体检结果）"
            }
            description={data.db_warning}
            action={
              <Space wrap>
                {isAdmin && outdatedActive && (
                  <Popconfirm
                    title="强制中止旧任务并重新复核？"
                    description="系统将中止过期的旧版复核任务，并按最新站点证据发起新一轮复核。"
                    okText="确认中止并重启"
                    cancelText="取消"
                    disabled={!ready || loading || running || dbDisconnected}
                    onConfirm={() => {
                      void submit(true);
                    }}
                  >
                    <Button
                      size="small"
                      type="primary"
                      danger
                      loading={running}
                      disabled={!ready || loading || running || dbDisconnected}
                    >
                      强制中止旧任务并重新复核
                    </Button>
                  </Popconfirm>
                )}
                {onNavigate && (
                  <Button size="small" onClick={() => onNavigate("tasks")}>
                    前往任务中心
                  </Button>
                )}
                <Button
                  size="small"
                  onClick={() => {
                    setDismissedActionError("");
                    refresh();
                  }}
                >
                  刷新状态
                </Button>
              </Space>
            }
          />
        )}

        {(error || visibleActionError) && (
          <Alert
            showIcon
            type="error"
            message={error || visibleActionError}
            description="可先刷新确认最新任务状态，或调整复核模式后再次发起。"
            action={
              <Button
                size="small"
                onClick={() => {
                  setDismissedActionError("");
                  refresh();
                }}
              >
                刷新状态
              </Button>
            }
          />
        )}

        {pending && latest && !outdatedActive && (
          <Alert
            type="info"
            showIcon
            message={`${states[latest.state]} · ${modes[latest.mode]}`}
            description="每 5 秒自动更新最新进度，可在任务中心查看完整执行记录或取消任务。"
            action={
              onNavigate ? (
                <Button size="small" onClick={() => onNavigate("tasks")}>
                  前往任务中心
                </Button>
              ) : undefined
            }
          />
        )}

        <Card
          className="panel-card"
          title="本次站点体检项"
          extra={
            <span className="muted-text">
              版本 {revision.slice(0, 8)} · 检查于{" "}
              {new Date(data.snapshot.checked_at).toLocaleString("zh-CN", {
                hour12: false,
              })}
            </span>
          }
        >
          <Space direction="vertical" size={16} style={{ width: "100%" }}>
            {isAdmin ? (
              <Space wrap size={8} align="center">
                <Tag color={automation.crawler?.configured ? "blue" : undefined}>
                  网页抓取 ·{" "}
                  {automation.crawler?.configured
                    ? formatAdminCrawler(automation.crawler.provider)
                    : "未配置"}
                </Tag>
                <Tag color={mastra ? "blue" : undefined}>
                  AI 分析 · {mastra ? formatAdminEngine(automation.engine) : "未配置"}
                </Tag>
                <Tag color={bot ? "blue" : undefined}>
                  智能复核 ·{" "}
                  {bot
                    ? automation.shared_bot
                      ? "复用情报复核"
                      : "已配置"
                    : "未配置"}
                </Tag>
                <span className="muted-text" style={{ fontSize: 12.5 }}>
                  仅显示配置状态，未实时探测连通性
                </span>
                {onNavigate && (
                  <Button
                    type="link"
                    size="small"
                    icon={<ApiOutlined />}
                    onClick={() => onNavigate("tasks")}
                  >
                    前往任务中心检查连接
                  </Button>
                )}
              </Space>
            ) : (
              <div className="muted-text" style={{ fontSize: 13 }}>
                以下为本站实时汇总的确定性检查结论，你可以直接前往对应运营工作区处理待核实项；外部 AI 深度复核由系统管理员统一发起。
              </div>
            )}

            <Space wrap size={12}>
              {sm ? (
                <Radio.Group
                  value={area}
                  optionType="button"
                  buttonStyle="solid"
                  disabled={running}
                  onChange={(event) => handleAreaChange(event.target.value)}
                  options={areaOptions}
                />
              ) : (
                <Select
                  aria-label="检查范围"
                  value={area}
                  style={{ width: "min(220px, 100%)" }}
                  disabled={running}
                  onChange={handleAreaChange}
                  options={areaOptions}
                />
              )}

              {isAdmin && (
                <>
                  <Select
                    aria-label="复核模式"
                    value={mode}
                    style={{ width: "min(220px, 100%)" }}
                    onChange={handleModeChange}
                    disabled={running}
                    options={Object.entries(modes).map(([value, label]) => ({
                      value,
                      label,
                    }))}
                  />
                  <Popconfirm
                    title={
                      outdatedActive
                        ? `强制中止旧任务并重新复核「${areas[area]}」？`
                        : `提交「${areas[area]}」智能复核？`
                    }
                    disabled={disabled}
                    description={
                      <div style={{ maxWidth: 290 }}>
                        将向
                        {mode === "joint"
                          ? " AI 分析与智能复核服务 "
                          : mode === "bot"
                            ? "智能复核服务"
                            : " AI 分析服务 "}
                        发送 {filtered.length} 项汇总证据，可能产生服务调用计数。
                        {outdatedActive && " 提交前会自动取消旧版本进行中的复核任务。"}
                        {shared && " 当前复用共享复核通道，返回结构会自动校验。"}
                      </div>
                    }
                    okText={outdatedActive ? "中止旧任务并提交" : "确认提交"}
                    cancelText="取消"
                    onConfirm={() => {
                      void submit(outdatedActive);
                    }}
                  >
                    <Button
                      type="primary"
                      danger={outdatedActive}
                      icon={<RobotOutlined />}
                      loading={running}
                      disabled={disabled}
                    >
                      {running
                        ? "提交中"
                        : outdatedActive
                          ? "强制中止旧任务并重新复核"
                          : pending
                            ? "任务进行中"
                            : same
                              ? "当前版本已复核"
                              : dbDisconnected
                                ? "数据库离线暂不可发起"
                                : "发起复核"}
                    </Button>
                  </Popconfirm>
                </>
              )}
            </Space>

            {isAdmin && !ready && (
              <Alert
                type="info"
                showIcon
                message="当前所选复核模式对应的服务尚未配置完成"
                description="请切换为已配置的单一模式，或由管理员完成服务配置后在任务中心检查连接。"
              />
            )}

            <List
              dataSource={filtered}
              renderItem={(check) => (
                <List.Item
                  extra={
                    onNavigate ? (
                      <Button
                        type="link"
                        icon={<ArrowRightOutlined />}
                        iconPosition="end"
                        onClick={() => onNavigate(check.next)}
                      >
                        {DESTINATION_LABELS[check.next] ?? "前往处理"}
                      </Button>
                    ) : null
                  }
                >
                  <List.Item.Meta
                    title={
                      <Space size={6} wrap>
                        <Tag
                          color={colors[check.status]}
                          style={{ marginInlineEnd: 0 }}
                        >
                          {statuses[check.status]}
                        </Tag>
                        <span>{check.title}</span>
                      </Space>
                    }
                    description={formatCheckEvidence(check, isAdmin)}
                  />
                </List.Item>
              )}
            />
          </Space>
        </Card>

        <Card
          className="panel-card"
          title="最近一次复核结果"
          extra={latest && <Tag>{states[latest.state]}</Tag>}
        >
          {!latest ? (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description="本站暂无历史复核记录"
            />
          ) : (
            <Space
              direction="vertical"
              size={14}
              style={{ width: "100%", overflowWrap: "anywhere" }}
            >
              <span className="muted-text" style={{ fontSize: 13 }}>
                {areas[latest.area]} · {modes[latest.mode]} · 更新于{" "}
                {new Date(latest.updated_at).toLocaleString("zh-CN", {
                  hour12: false,
                })}{" "}
                · 版本 {latest.revision.slice(0, 8)}
              </span>
              {latest.error && (
                <Alert type="warning" showIcon message={latest.error} />
              )}
              <ReviewResults
                run={latest}
                snapshot={data.snapshot}
                isAdmin={isAdmin}
                onNavigate={onNavigate}
              />
            </Space>
          )}
        </Card>
      </div>
    </div>
  );
}
