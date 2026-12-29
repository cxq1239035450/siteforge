"use client";

import { useState } from "react";
import { Alert, Button, Card, Checkbox, Drawer, Form, Input, InputNumber, Space, Tag, Typography } from "antd";
import type { OpsAction, OpsSchedule, SiteOperations } from "@siteforge/contracts";
import { requestAdmin } from "../api";

const mailLabels = {
  "not-configured": "未配置测试邮箱", unconfirmed: "投递未确认", accepted: "SMTP 已接收，收件箱未确认",
  confirmed: "测试收件箱已确认", failed: "投递失败",
};
const rollbackLabels = {
  none: "未回滚", restored: "已恢复上一版", "no-previous": "无可回退版本", superseded: "版本已变化", failed: "回滚失败",
};
const inquiryLabels = { skipped: "询盘未测", verified: "测试询盘已核对", failed: "测试询盘失败" };

interface OperationsPanelProps {
  slug: string;
  buttonLabel?: string;
  onScheduleSaved?: () => void;
}

/** 管理员运维入口。未保存的时间表与最近一次真实测量分开展示。 */
export function OperationsPanel({
  slug,
  buttonLabel = "线上检查与定时任务",
  onScheduleSaved,
}: OperationsPanelProps) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SiteOperations>();
  const [form] = Form.useForm<OpsSchedule>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [code, setCode] = useState("");
  const live = result?.live;
  const budget = result?.budget;
  const config = result?.configured;
  const selfOperate = result?.self_operate;

  /** 统一处理加载、保存、即时检查与邮件确认，实际失败详情保留在报告中。 */
  async function refresh(input?: OpsAction) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const data = await requestAdmin<SiteOperations>("/api/admin/sites/" + encodeURIComponent(slug) + "/operations",
        input ? { method: "POST", body: JSON.stringify(input) } : { cache: "no-store" });
      setResult(data);
      if (!input || input.action === "configure") form.setFieldsValue(data.schedule);
      if (input?.action === "configure") {
        setNotice("已保存本站周期和预算");
        onScheduleSaved?.();
      }
      if (input?.action === "confirm-mail" || input?.action === "live") setCode("");
    } catch (err) { setError(err instanceof Error ? err.message : "无法加载运维数据"); }
    finally { setBusy(false); }
  }

  /** 提交定时任务与自运营周期配置，确保新开关字段完整回传。 */
  function handleSaveSchedule(schedule: OpsSchedule) {
    void refresh({
      action: "configure",
      schedule: {
        ...schedule,
        self_operate: Boolean(schedule.self_operate),
        self_operate_interval_days: schedule.self_operate_interval_days ?? 7,
      },
    });
  }

  return <>
    <Button onClick={() => { setOpen(true); void refresh(); }}>{buttonLabel}</Button>
    <Drawer width={610} open={open} title={"线上运维 · " + slug} onClose={() => setOpen(false)}
      extra={<Button loading={busy} onClick={() => void refresh()}>刷新</Button>}>
      <Space direction="vertical" size="middle" style={{ width: "100%" }}>
        {error && <Alert type="error" showIcon message={error} />}
        {notice && <Alert type="success" showIcon message={notice} />}
        {result && config && <>
          <Space wrap>
            <Tag color={result.workers ? "green" : "default"}>{result.workers === null ? "外部队列未连接" : "在线 Worker " + result.workers}</Tag>
            <Tag color={config.scheduler ? "green" : "default"}>{config.scheduler ? "调度运行中" : "调度未启动"}</Tag>
            <Tag>{config.mail ? "询盘通知已配置" : "询盘只归档"}</Tag>
            <Tag color={result.outbox.failed ? "red" : "default"}>邮件待发 {result.outbox.pending} · 失败 {result.outbox.failed}</Tag>
          </Space>
          <Alert type={config.live ? "info" : "warning"} showIcon
            message={!config.live ? "本站未配置受信任的正式 HTTPS 源" :
              config.rollback ? "发布后检查失败时尝试恢复上一版本" : "发布后检查失败时保留当前版本"}
            description={"手动和定时检查只记录结果。" + (config.probe ?
              "询盘探测使用独立回执。" + (config.test_mail ? "测试邮件只发到测试收件箱。" : "测试邮箱尚未配置。") : "询盘探测未启用。")} />
          <Card size="small" title="最近一次线上检查" extra={<Button disabled={!config.live || busy}
            onClick={() => void refresh({ action: "live" })}>检查正式站</Button>}>
            {live ? <Space direction="vertical">
              <span><Tag color={live.ok ? "green" : "red"}>{live.ok ? "已测项通过" : "未通过"}</Tag>
                {new Date(live.checked_at).toLocaleString()} · {live.release.slice(0, 8)} · {rollbackLabels[live.rollback]}</span>
              <span>{inquiryLabels[live.inquiry]}{live.inquiry === "verified" && " · " + mailLabels[live.mail]}</span>
              {live.failures.map(item => <Typography.Text type="danger" key={item}>{item}</Typography.Text>)}
              {live.mail === "accepted" && <Space.Compact>
                <Input value={code} placeholder="输入邮件确认码" onChange={e => setCode(e.target.value)} maxLength={36} />
                <Button disabled={busy || !code.trim()} onClick={() => void refresh({ action: "confirm-mail", code })}>确认收件</Button>
              </Space.Compact>}
            </Space> : "暂无线上报告"}
          </Card>
          <Card size="small" title="Lighthouse 移动端实验室测量" extra={<Button disabled={!config.live || !config.lighthouse || busy}
            onClick={() => void refresh({ action: "lighthouse" })}>立即测量</Button>}>
            {budget ? <Space direction="vertical">
              <span><Tag color={budget.ok ? "green" : "red"}>{budget.ok ? "达到预算" : "未通过"}</Tag>
                {new Date(budget.checked_at).toLocaleString()} · {budget.release.slice(0, 8)}</span>
              <span>LCP {budget.lcp_ms?.toFixed(0) ?? "—"} ms · CLS {budget.cls?.toFixed(3) ?? "—"} · 无障碍 {budget.accessibility?.toFixed(0) ?? "—"}</span>
              {budget.failures.map(item => <Typography.Text type="danger" key={item}>{item}</Typography.Text>)}
            </Space> : config.lighthouse ? "暂无测量结果" : "请先配置 Lighthouse CLI 和浏览器"}
          </Card>
          <Card size="small" title="真实访客体验 · 当前版本">
            {result.field ? <Space direction="vertical">
              <Typography.Text type="secondary">最近 {result.field.days} 天 · 第 75 百分位 · 每项至少 {result.field.minimum} 个样本</Typography.Text>
              {result.field.readings.map(item => {
                const unit = item.name === "CLS" ? "" : " ms";
                return <div key={item.name}>
                  <Tag color={item.state === "over" ? "red" : item.state === "within" ? "green" : "default"}>
                    {item.state === "insufficient" ? "样本不足" : item.state === "within" ? "达标" : "超预算"}
                  </Tag>
                  {item.name} {item.p75 === null ? "—" : item.p75 + unit} · 上限 {item.budget}{unit} · {item.samples} 个样本
                </div>;
              })}
            </Space> : <Typography.Text type="secondary">{!config.field ? "需要配置正式域名、PostgreSQL 和指标签名密钥" :
              result.schedule.field_vitals ? "当前版本尚无可用报告，请检查发布状态和数据库" : "未开启采集"}</Typography.Text>}
          </Card>
          {selfOperate && (
            <Card size="small" title="站点自运营周期">
              <Space direction="vertical" size={6} style={{ width: "100%" }}>
                <Space wrap size={6}>
                  <Tag color={result.schedule.self_operate ? "green" : "default"}>
                    {result.schedule.self_operate
                      ? `自动周期已开启（每 ${result.schedule.self_operate_interval_days} 天）`
                      : "自动周期未开启"}
                  </Tag>
                  <Tag color={selfOperate.pending_count > 0 ? "orange" : "default"}>
                    待审提案 {selfOperate.pending_count} 条
                  </Tag>
                </Space>
                <Typography.Text type="secondary">
                  {selfOperate.last_cycle_at
                    ? "上次自运营 " + new Date(selfOperate.last_cycle_at).toLocaleString("zh-CN", { hour12: false })
                    : "尚无自运营周期记录"}
                </Typography.Text>
                {selfOperate.last_error && (
                  <Alert type="warning" showIcon message={selfOperate.last_error} />
                )}
              </Space>
            </Card>
          )}
          <Card size="small" title="定时任务与预算">
            <Form form={form} layout="vertical" disabled={busy} initialValues={result.schedule}
              onFinish={handleSaveSchedule}>
              <Space wrap>
                <Form.Item name="maintenance" valuePropName="checked"><Checkbox>整站巡检</Checkbox></Form.Item>
                <Form.Item name="live" valuePropName="checked"><Checkbox>线上检查</Checkbox></Form.Item>
                <Form.Item name="lighthouse" valuePropName="checked"><Checkbox>性能测量</Checkbox></Form.Item>
                <Form.Item name="field_vitals" valuePropName="checked">
                  <Checkbox disabled={!config.field && !result.schedule.field_vitals}>采集正式站访客体验指标</Checkbox>
                </Form.Item>
                <Form.Item name="self_operate" valuePropName="checked">
                  <Checkbox>开启自运营周期</Checkbox>
                </Form.Item>
              </Space>
              <Space wrap>
                <Form.Item label="间隔（小时）" name="interval_hours" rules={[{ required: true }]}><InputNumber min={1} max={720} precision={0} /></Form.Item>
                <Form.Item label="自运营间隔（天）" name="self_operate_interval_days" rules={[{ required: true }]}>
                  <InputNumber min={1} max={90} precision={0} suffix="天" />
                </Form.Item>
                <Form.Item label="LCP 上限（ms）" name="max_lcp_ms" rules={[{ required: true }]}><InputNumber min={500} max={30000} precision={0} /></Form.Item>
                <Form.Item label="INP 上限（ms）" name="max_inp_ms" rules={[{ required: true }]}><InputNumber min={50} max={5000} precision={0} /></Form.Item>
                <Form.Item label="CLS 上限" name="max_cls" rules={[{ required: true }]}><InputNumber min={0} max={1} step={0.01} /></Form.Item>
                <Form.Item label="无障碍最低分" name="min_accessibility" rules={[{ required: true }]}><InputNumber min={0} max={100} precision={0} /></Form.Item>
              </Space>
              <Space wrap>
                <Button type="primary" htmlType="submit" loading={busy}>保存设置</Button>
                <Typography.Text type="secondary">{result.last_run ? "上次调度 " + new Date(result.last_run).toLocaleString() : "尚无调度记录"}</Typography.Text>
              </Space>
            </Form>
            {result.last_errors.length > 0 && <Alert type="warning" message={result.last_errors.join("，")} style={{ marginTop: 12 }} />}
          </Card>
        </>}
      </Space>
    </Drawer>
  </>;
}
