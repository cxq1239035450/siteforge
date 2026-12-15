import React, { useState } from "react";
import { Alert, Button, Card, Form, InputNumber, Modal, Progress, Tag } from "antd";
import { ApiOutlined, SettingOutlined } from "@ant-design/icons";
import type { TaskAction, TaskCenter, TaskUsage } from "@siteforge/contracts";
import { TaskEvents, taskTime, yuan } from "./TaskDetails";

const probes = {
  ok: { label: "可用", color: "green" },
  error: { label: "异常", color: "red" },
  unchecked: { label: "未检查", color: "default" },
};
const priceLabels = { crawl: "网页抓取", mastra: "Mastra 分析", bot: "Rakazo Bot" };
type Billing = Pick<TaskUsage, "limit" | "prices">;

interface ResourcesProps {
  data: TaskCenter;
  slug: string;
  isAdmin: boolean;
  busy: boolean;
  error: string;
  onAction: (input: TaskAction) => Promise<boolean>;
}

/** 显示 UTC 当日的实际调用与预估费用，单价、变更记录和服务状态仅对管理员可见。 */
export function TaskResources({ data, slug, isAdmin, busy, error, onAction }: ResourcesProps) {
  const { usage, services } = data;
  const [editing, setEditing] = useState(false);
  const [probing, setProbing] = useState(false);
  const [form] = Form.useForm<Billing>();
  const exhausted = !!usage && usage.used >= usage.limit;
  const unset = !!usage && Object.values(usage.prices).every(value => value === 0);

  /** 保存限额与三项单价，失败时保留输入以供修改。 */
  async function configure({ limit, prices }: Billing) {
    if (isAdmin && !busy && await onAction({ action: "configure", limit, prices })) setEditing(false);
  }

  /** 仅由管理员主动执行只读连通性检查。 */
  async function probe() {
    if (!isAdmin || busy) return;
    setProbing(true);
    try {
      await onAction({ action: "probe" });
    } finally {
      setProbing(false);
    }
  }

  return <div className="task-resources">
    {usage && <Card className="panel-card">
      <div className="task-section-head">
        <h2>今日用量</h2>
        {isAdmin && <Button icon={<SettingOutlined />} disabled={busy} onClick={() => setEditing(true)}>配额设置</Button>}
      </div>
      <p className="muted-text">{usage.day} · 按 UTC 自然日统计</p>
      <div className="task-metrics">
        <div>
          <div className="muted-text">服务调用 / 日限额</div>
          <strong>{usage.used.toLocaleString("zh-CN")}</strong> / {usage.limit.toLocaleString("zh-CN")} 次
        </div>
        <div>
          <div className="muted-text">今日预估成本</div>
          <strong>{yuan.format(usage.cost)}</strong>
        </div>
      </div>
      <Progress percent={usage.limit ? Math.min(100, usage.used / usage.limit * 100) : 100}
        status={exhausted ? "exception" : "normal"} showInfo={false} />
      {exhausted && <p className="task-error">{usage.limit === 0 ? "服务调用已暂停" : "已达到今日限额"}</p>}
      <div className="muted-text">
        {isAdmin && unset ? "尚未设置单价，费用暂按 0 元估算。" : "每次服务调用单独计次。预估成本仅供参考，实际费用以服务商账单为准。"}
      </div>
    </Card>}
    {isAdmin && <Card className="panel-card">
      <div className="task-section-head">
        <h2>服务连通性</h2>
        <Button icon={<ApiOutlined />} onClick={probe} disabled={busy} loading={probing}>检查连接</Button>
      </div>
      <p className="muted-text">仅检查连接，不启动付费任务。</p>
      {services.length === 0 && <div className="muted-text">暂无检查记录</div>}
      {services.map(service => <div className="task-service" key={service.name}>
        <strong>{service.name}</strong>
        <div>
          <Tag color={probes[service.status].color}>{probes[service.status].label}</Tag>
          {service.detail}
          {service.checked_at && <div className="muted-text">上次检查 {taskTime(service.checked_at)}</div>}
        </div>
      </div>)}
    </Card>}
    {isAdmin && usage && editing && <Modal title={"配额设置 · " + (slug === "@platform" ? "平台公共采集" : slug)} open
      okText="保存设置" cancelText="取消" confirmLoading={busy}
      cancelButtonProps={{ disabled: busy }} closable={!busy} maskClosable={!busy} keyboard={!busy}
      onCancel={() => setEditing(false)} onOk={() => form.submit()}>
      <p className="muted-text">限额设为 0 将暂停此范围内的新调用。单价单位为元/次，最多六位小数，0 表示未设置。调整仅影响后续调用。</p>
      <Form form={form} layout="vertical" disabled={busy} onFinish={configure} clearOnDestroy
        initialValues={{ limit: usage.limit, prices: usage.prices }}>
        <Form.Item name="limit" label="每日服务调用限额" rules={[{ required: true, message: "请填写限额" }]}>
          <InputNumber min={0} max={1_000_000} precision={0} style={{ width: "100%" }} />
        </Form.Item>
        <div className="task-prices">
          {Object.entries(priceLabels).map(([key, label]) => (
            <Form.Item key={key} name={["prices", key]} label={label} rules={[{ required: true, message: "请填写单价" }]}>
              <InputNumber min={0} max={1_000_000} precision={6} prefix="¥" step={0.01} style={{ width: "100%" }} />
            </Form.Item>
          ))}
        </div>
      </Form>
      {error && <Alert type="error" message={error} showIcon />}
      <h4>最近 10 次配额变更</h4>
      <TaskEvents events={data.config_events} />
    </Modal>}
  </div>;
}
