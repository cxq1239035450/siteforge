"use client";

import React, { useState } from "react";
import { Alert, Button, Card, Empty, Grid, List, Popconfirm, Radio, Select, Skeleton, Space, Tag } from "antd";
import { DownloadOutlined, ProfileOutlined, ReloadOutlined, RobotOutlined } from "@ant-design/icons";
import type { ReviewRequest, ReviewWorkspace } from "@siteforge/contracts";
import { fetchReview, startReview } from "../api";
import { areas, modes, ReviewResults } from "./ReviewResults";
import { useSiteWorkspace } from "./useSiteWorkspace";

const states = { queued: "排队中", planning: "分析中", reviewing: "复核中", complete: "已完成", stale: "已过期", failed: "失败", cancelled: "已取消" };
const statuses = { ok: "已通过", review: "待核实", blocked: "有阻断", unchecked: "未检查" };
const colors = { ok: "green", review: "orange", blocked: "red", unchecked: "default" };

interface ReviewViewProps {
  slug: string;
  isAdmin: boolean;
  onNavigate: (key: string) => void;
}

/** 排队、分析和外部复核期间保持只读轮询。 */
function hasActiveReview({ latest }: ReviewWorkspace) {
  return !!latest && ["queued", "planning", "reviewing"].includes(latest.state);
}

/** 汇总各工作区的确定性检查，按站点授权展示复核建议。 */
export function ReviewView({ slug, isAdmin, onNavigate }: ReviewViewProps) {
  const { sm } = Grid.useBreakpoint();
  const { data, reading: loading, writing: running, error, actionError, pending, refresh, submit: send } =
    useSiteWorkspace(slug, fetchReview, startReview, hasActiveReview);
  const [area, setArea] = useState<ReviewRequest["area"]>("all");
  const [mode, setMode] = useState<ReviewRequest["mode"]>("joint");

  const latest = data?.latest;

  /** 只下载当前工作台快照，不附带会话信息或模型输出。 */
  function download() {
    if (!data) return;
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([JSON.stringify(data.snapshot, null, 2)], { type: "application/json" }));
    link.download = slug + "-workspace.json";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  /** 确认后仅提交范围、服务模式和当前数据版本。 */
  async function submit() {
    if (!data || !isAdmin || disabled) return;
    await send({ area, mode, revision: data.snapshot.revision });
  }

  if (!data) return loading ? <Skeleton active /> : <Alert type="error" message={error}
    action={<Button onClick={refresh}>重试</Button>} />;
  if (data.snapshot.tenant_id !== slug || (latest && latest.tenant_id !== slug)) {
    return <Alert type="error" message="复核数据与当前站点不匹配，请重新选择站点。" />;
  }

  const { checks, automation, revision } = data.snapshot;
  const filtered = checks.filter(check => area === "all" || check.area === area);
  const areaOptions = Object.entries(areas).map(([value, label]) => ({ value, label }));
  const mastra = automation.mastra === "configured";
  const bot = automation.bot === "configured";
  const ready = (mode === "bot" || mastra) && (mode === "mastra" || bot);
  const same = latest?.state === "complete" && latest.area === area && latest.mode === mode;
  const disabled = !ready || loading || pending || running || same || !!error || !!actionError;
  const shared = mode !== "mastra" && automation.shared_bot;

  return (
    <div className="review-workspace">
      <div className="page-heading">
        <div>
          <h1>智能复核</h1>
          <p>查看建站、搜索优化和维护证据。建议需人工核实，复核不会修改站点或批准发布。</p>
        </div>
        <Space wrap>
          <Button icon={<ProfileOutlined />} onClick={() => onNavigate("tasks")}>任务中心</Button>
          <Button icon={<ReloadOutlined />} onClick={refresh} loading={loading} disabled={running}>刷新</Button>
          <Button icon={<DownloadOutlined />} onClick={download}>导出快照</Button>
        </Space>
      </div>
      <div style={{ display: "grid", gap: 16, gridTemplateColumns: "minmax(0, 1fr)" }}>
        {(error || actionError) && <Alert showIcon type="error" message={error || actionError} description="请刷新确认任务状态后再提交。" />}
        {pending && latest && <Alert type="info" showIcon message={states[latest.state] + " · " + modes[latest.mode]}
          description="每 5 秒自动更新。可在任务中心查看执行记录。" />}
        <Card className="panel-card" title="本次检查" extra={<span className="muted-text">版本 {revision.slice(0, 8)}</span>}>
          <Space direction="vertical" size={16} style={{ width: "100%" }}>
            <Space wrap>
              <Tag color={automation.crawler?.configured ? "blue" : undefined}>
                爬虫 · {automation.crawler?.provider || "未配置"}
              </Tag>
              <Tag color={mastra ? "blue" : undefined}>Mastra · {mastra ? automation.engine : "未配置"}</Tag>
              <Tag color={bot ? "blue" : undefined}>Rakazo · {bot ? automation.shared_bot ? "复用情报 Bot" : "已配置" : "未配置"}</Tag>
              <span className="muted-text">仅显示配置状态，未探测连通性</span>
            </Space>
            <Space wrap size={12}>
              {sm ? <Radio.Group value={area} optionType="button" buttonStyle="solid" disabled={running}
                onChange={event => setArea(event.target.value)} options={areaOptions} /> :
                <Select aria-label="检查范围" value={area} style={{ width: "min(220px, 100%)" }} disabled={running}
                  onChange={setArea} options={areaOptions} />}
              {isAdmin && <>
                <Select aria-label="复核模式" value={mode} style={{ width: "min(220px, 100%)" }} onChange={setMode} disabled={running}
                  options={Object.entries(modes).map(([value, label]) => ({ value, label }))} />
                <Popconfirm title={"提交" + areas[area] + "检查？"} disabled={disabled}
                  description={<div style={{ maxWidth: 275 }}>
                    将向{mode === "joint" ? " Mastra 和 Rakazo " : mode === "bot" ? " Rakazo " : " Mastra "}发送 {filtered.length} 项汇总证据，可能产生调用费用。{mode === "joint" && "Bot 还会收到分析建议。"}
                    {shared && "当前复用 KnowFrame 情报 Bot，返回格式需验证。"}
                  </div>}
                  okText="确认提交" cancelText="取消" onConfirm={() => { void submit(); }}>
                  <Button type="primary" icon={<RobotOutlined />} loading={running} disabled={disabled}>
                    {running ? "处理中" : pending ? "任务进行中" : same ? "当前版本已复核" : "发起复核"}
                  </Button>
                </Popconfirm>
              </>}
            </Space>
            {!isAdmin ? <span className="muted-text">仅系统管理员可发起外部复核。你可以查看本站结果并前往对应工作区。</span>
              : !ready && <Alert type="info" showIcon message="所选服务尚未配置。可切换模式，或由管理员配置服务后重启。" />}
            <List dataSource={filtered} renderItem={check => (
              <List.Item extra={<Button type="link" onClick={() => onNavigate(check.next)}>查看</Button>}>
                <List.Item.Meta title={<><Tag color={colors[check.status]}>{statuses[check.status]}</Tag>{check.title}</>}
                  description={check.evidence} />
              </List.Item>
            )} />
          </Space>
        </Card>
        <Card className="panel-card" title="最近一次复核" extra={latest && <Tag>{states[latest.state]}</Tag>}>
          {!latest ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="本站暂无复核记录" /> :
            <Space direction="vertical" size={12} style={{ width: "100%", overflowWrap: "anywhere" }}>
              <span className="muted-text">
                {areas[latest.area]} · {modes[latest.mode]} · {new Date(latest.updated_at).toLocaleString("zh-CN")} · 版本 {latest.revision.slice(0, 8)}
              </span>
              {latest.error && <Alert type="warning" showIcon message={latest.error} />}
              <ReviewResults run={latest} snapshot={data.snapshot} onNavigate={onNavigate} />
            </Space>}
        </Card>
      </div>
    </div>
  );
}
