import React, { useState } from "react";
import {
  Alert,
  Button,
  Card,
  Form,
  InputNumber,
  Modal,
  Progress,
  Tag,
} from "antd";
import { ApiOutlined, SettingOutlined } from "@ant-design/icons";
import type { TaskAction, TaskCenter, TaskUsage } from "@siteforge/contracts";
import { TaskEvents, taskTime, yuan } from "./TaskDetails";

const probes = {
  ok: { label: "可用", color: "green" },
  error: { label: "异常", color: "red" },
  unchecked: { label: "未检查", color: "default" },
} as const;

const priceLabels = {
  crawl: "网页抓取",
  mastra: "AI 分析",
  bot: "智能复核",
} as const;

const SERVICE_DISPLAY_NAMES: Record<string, string> = {
  PostgreSQL: "任务数据库 (PostgreSQL)",
  "Redis / BullMQ": "异步任务队列 (Redis)",
  "Crawler Hub": "网页抓取服务",
  Mastra: "AI 分析服务",
  "AGY CLI": "本地 AGY CLI 分析引擎",
  "Codex CLI": "本地 Codex CLI 分析引擎",
  "Rakazo Tasks": "智能复核服务",
  mastra: "AI 分析",
  bot: "智能复核",
  crawl: "网页抓取",
};

type Billing = Pick<TaskUsage, "limit" | "prices">;

interface ResourcesProps {
  data: TaskCenter;
  slug: string;
  isAdmin: boolean;
  busy: boolean;
  error: string;
  onAction: (input: TaskAction) => Promise<boolean>;
  onModalOpenChange?: (open: boolean) => void;
}

/** 将服务探测名称转换为运营友好的中文显示名称。 */
function formatServiceName(name: string): string {
  return SERVICE_DISPLAY_NAMES[name] ?? name;
}

/** 显示 UTC 当日的实际调用与预估费用，单价配置、变更记录与连通性检查仅对管理员开放。 */
export function TaskResources({
  data,
  slug,
  isAdmin,
  busy,
  error,
  onAction,
  onModalOpenChange,
}: ResourcesProps) {
  const { usage, services } = data;
  const [editing, setEditing] = useState(false);
  const [probing, setProbing] = useState(false);
  const [form] = Form.useForm<Billing>();

  const prices = usage?.prices;
  const exhausted = !!usage && usage.used >= usage.limit;
  const unset =
    !!prices && Object.values(prices).every((value) => value === 0);

  /** 同步配额设置弹窗状态给外层页面，避免错误提示在页面与弹窗中重复显示。 */
  function toggleEditing(next: boolean) {
    setEditing(next);
    onModalOpenChange?.(next);
  }

  /** 保存限额与三项单价，失败时保留弹窗与输入以便继续修改。 */
  async function configure({ limit, prices: nextPrices }: Billing) {
    if (
      isAdmin &&
      !busy &&
      (await onAction({ action: "configure", limit, prices: nextPrices }))
    ) {
      toggleEditing(false);
    }
  }

  /** 仅由管理员主动执行只读连通性检查（无任务数据库时也可正常探测）。 */
  async function probe() {
    if (!isAdmin || busy) return;
    setProbing(true);
    try {
      await onAction({ action: "probe" });
    } finally {
      setProbing(false);
    }
  }

  if (!usage && !isAdmin) return null;

  return (
    <div className="task-resources">
      {usage && (
        <Card className="panel-card">
          <div className="task-section-head">
            <h2>今日用量</h2>
            {isAdmin && prices && (
              <Button
                icon={<SettingOutlined />}
                disabled={busy}
                onClick={() => toggleEditing(true)}
              >
                配额设置
              </Button>
            )}
          </div>
          <p className="muted-text">{usage.day} · 按 UTC 自然日统计</p>
          <div className="task-metrics">
            <div>
              <div className="muted-text">服务调用 / 日限额</div>
              <strong>{usage.used.toLocaleString("zh-CN")}</strong> /{" "}
              {usage.limit.toLocaleString("zh-CN")} 次
            </div>
            <div>
              <div className="muted-text">今日预估成本</div>
              <strong>{yuan.format(usage.cost)}</strong>
            </div>
          </div>
          <Progress
            percent={
              usage.limit ? Math.min(100, (usage.used / usage.limit) * 100) : 100
            }
            status={exhausted ? "exception" : "normal"}
            showInfo={false}
          />
          {exhausted && (
            <p className="task-error">
              {usage.limit === 0 ? "服务调用已暂停" : "已达到今日限额"}
            </p>
          )}
          <div className="muted-text">
            {isAdmin && unset
              ? "尚未设置单价，费用暂按 0 元估算。"
              : "每次服务调用单独计次。预估成本仅供参考，实际费用以服务商账单为准。"}
          </div>
        </Card>
      )}

      {isAdmin && (
        <Card className="panel-card">
          <div className="task-section-head">
            <h2>服务连通性</h2>
            <Button
              icon={<ApiOutlined />}
              onClick={() => {
                void probe();
              }}
              disabled={busy}
              loading={probing}
            >
              检查连接
            </Button>
          </div>
          <p className="muted-text">
            仅做只读连通性自检，不会发起付费模型任务或网页抓取。
          </p>
          {services.length === 0 && (
            <div className="muted-text">
              暂无检查记录，可点击右上角「检查连接」实时检测外部服务状态。
            </div>
          )}
          {services.map((service) => (
            <div className="task-service" key={service.name}>
              <strong>{formatServiceName(service.name)}</strong>
              <div>
                <Tag color={probes[service.status].color}>
                  {probes[service.status].label}
                </Tag>
                <span>{service.detail}</span>
                {service.checked_at && (
                  <div className="muted-text">
                    上次检查 {taskTime(service.checked_at)}
                  </div>
                )}
              </div>
            </div>
          ))}
        </Card>
      )}

      {isAdmin && usage && prices && editing && (
        <Modal
          title={
            "配额设置 · " + (slug === "@platform" ? "平台公共采集" : slug)
          }
          open
          okText="保存设置"
          cancelText="取消"
          confirmLoading={busy}
          cancelButtonProps={{ disabled: busy }}
          closable={!busy}
          maskClosable={!busy}
          keyboard={!busy}
          onCancel={() => toggleEditing(false)}
          onOk={() => form.submit()}
        >
          <p className="muted-text">
            限额设为 0 将暂停此范围内的新调用。单价单位为元/次，最多六位小数，0
            表示未设置。调整仅影响后续调用。
          </p>
          <Form
            form={form}
            layout="vertical"
            disabled={busy}
            onFinish={(values) => {
              void configure(values);
            }}
            clearOnDestroy
            initialValues={{ limit: usage.limit, prices }}
          >
            <Form.Item
              name="limit"
              label="每日服务调用限额"
              rules={[{ required: true, message: "请填写限额" }]}
            >
              <InputNumber
                min={0}
                max={1_000_000}
                precision={0}
                style={{ width: "100%" }}
              />
            </Form.Item>
            <div className="task-prices">
              {Object.entries(priceLabels).map(([key, label]) => (
                <Form.Item
                  key={key}
                  name={["prices", key]}
                  label={label}
                  rules={[{ required: true, message: "请填写单价" }]}
                >
                  <InputNumber
                    min={0}
                    max={1_000_000}
                    precision={6}
                    prefix="¥"
                    step={0.01}
                    style={{ width: "100%" }}
                  />
                </Form.Item>
              ))}
            </div>
          </Form>
          {error && <Alert type="error" message={error} showIcon />}
          <h4 style={{ marginBlockStart: 16 }}>最近 10 次配额变更</h4>
          <TaskEvents events={data.config_events} />
        </Modal>
      )}
    </div>
  );
}
