"use client";

import { useEffect, useState } from "react";
import { Alert, Button, Checkbox, Descriptions, Flex, Form, Input, Modal, Select, Space, Tag, Typography } from "antd";
import type {
  ForgeInputSource, ForgePreparedInput, ForgeProvider, ForgeRuntimeStatus, TenantSiteItem,
} from "@siteforge/contracts";
import { createSiteFromMaterials, requestAdmin } from "../api";

export const FORGE_NAMES = { "codex-cli": "Codex CLI", "agy-cli": "AGY CLI" };
const engines = Object.keys(FORGE_NAMES) as ForgeProvider[];

/** 在源码模式内检查实际登录状态，关闭弹窗时忽略未完成的探测请求。 */
export function useForgeRuntime(enabled: boolean) {
  const [runtime, setRuntime] = useState<ForgeRuntimeStatus>();
  const [failed, setFailed] = useState(false);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    setRuntime(undefined);
    setFailed(false);
    void requestAdmin<ForgeRuntimeStatus>("/api/admin/sites/readiness?probe=1", { cache: "no-store", signal: controller.signal })
      .then(result => { if (!controller.signal.aborted) setRuntime(result); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [enabled, refresh]);
  const usable = (runtime?.providers ?? []).filter(key => runtime?.logins?.[key] !== "error");
  const missing = runtime ? [!runtime.database && "PostgreSQL", !runtime.redis && "Redis",
    !usable.length && "已登录的本机 CLI"].filter(Boolean).join("、") : "";
  return { runtime, failed, usable, missing, reload: () => setRefresh(value => value + 1) };
}

/** 登录自检仅返回固定状态，不暴露用户信息、命令行参数或连接地址。 */
export function ForgeRuntimeNotice({ status }: { status: ReturnType<typeof useForgeRuntime> }) {
  const { runtime, missing, failed, reload } = status;
  return <Alert showIcon style={{ marginBottom: 12 }} type={failed || missing || (runtime && !runtime.workers) ? "warning" : "info"}
    action={<Button size="small" disabled={!runtime && !failed} onClick={reload}>重新检查</Button>}
    message={<span role="status">{failed ? "暂时无法检查执行环境" : !runtime ? "正在检查 CLI 登录和任务队列" :
      missing ? "缺少" + missing : !runtime.workers ? "暂未收到 Worker 心跳，任务提交后将等待执行" :
        "已连接 " + runtime.workers + " 个 Worker"}</span>}
    description={runtime && <Space size={4} wrap>{engines.map(key =>
      <Tag key={key} color={runtime.logins?.[key] === "ok" ? "success" : "default"}>
        {FORGE_NAMES[key]} · {!runtime.providers?.includes(key) ? "未配置" :
          runtime.logins?.[key] === "ok" ? "已登录" : runtime.logins?.[key] === "error" ? "登录检查失败" : "未确认登录"}
      </Tag>)}</Space>} />;
}

/** 从同一份资料发起一个或两个独立任务，部分提交成功时仅保留尚未排队的引擎。 */
export function ForgeReuseDialog({ sites, onQueued, onClose }: {
  sites: TenantSiteItem[]; onQueued: (tenant: string, id: string) => void; onClose: () => void;
}) {
  const status = useForgeRuntime(true);
  const [source, setSource] = useState("");
  const [prepared, setPrepared] = useState<ForgePreparedInput>();
  const [slugs, setSlugs] = useState<Record<ForgeProvider, string>>({ "codex-cli": "", "agy-cli": "" });
  const [selected, setSelected] = useState<ForgeProvider[]>([]);
  const [sent, setSent] = useState<ForgeProvider[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const loaded = prepared?.input;
  const choices = sites.filter(site => site.forge_candidate);
  const collision = selected.some(key => sites.some(site => site.slug === slugs[key]) ||
    !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slugs[key])) || new Set(selected.map(key => slugs[key])).size < selected.length;
  const disabled = !selected.length || !!status.missing || !status.runtime || collision ||
    selected.some(key => !status.usable.includes(key));

  /** 仅显式读取时创建暂存副本，避免反复打开窗口产生新上传。 */
  async function prepare() {
    const candidate = choices.find(item => item.slug === source);
    if (source && !candidate?.forge_candidate) { setError("候选已变化，请重新选择"); return; }
    const body: ForgeInputSource = candidate?.forge_candidate ?
      { kind: "candidate", slug: candidate.slug, run_id: candidate.forge_candidate } : { kind: "velaire" };
    setBusy(true);
    setError("");
    try {
      const result = await requestAdmin<ForgePreparedInput>("/api/admin/sites/forge-input", {
        method: "POST", body: JSON.stringify(body),
      });
      setPrepared(result);
      setSlugs(result.suggested_slugs);
      const preferred = status.usable.find(key => key !== result.provider) ?? status.usable[0];
      setSelected(preferred ? [preferred] : []);
    } catch (err) { setError(err instanceof Error ? err.message : "无法准备资料"); }
    finally { setBusy(false); }
  }

  /** 两个任务共享只读的暂存资料，各自保存私有副本、生成进度和验收证据。 */
  async function submit() {
    if (!loaded || disabled || busy) return;
    setBusy(true);
    setError("");
    try {
      const results = await Promise.allSettled(selected.map(async provider => {
        const result = await createSiteFromMaterials({ ...loaded, slug: slugs[provider], forge_provider: provider });
        if (!("task" in result)) throw new Error("未取得源码任务编号，请查阅任务中心");
        onQueued(result.task.tenant, result.task.id);
        setSent(previous => [...previous, provider]);
        setSelected(previous => previous.filter(key => key !== provider));
      }));
      const errors = results.flatMap((result, i) => result.status === "rejected" ?
        [FORGE_NAMES[selected[i]] + " · " + (result.reason instanceof Error ? result.reason.message : "提交失败")] : []);
      if (errors.length) setError(errors.join("。"));
      else onClose();
    } finally { setBusy(false); }
  }

  return <Modal open title="同资料建站" width={680} onCancel={onClose} maskClosable={!busy} keyboard={!busy}
    closable={!busy} cancelButtonProps={{ disabled: busy }} cancelText="关闭" confirmLoading={busy}
    okText={loaded ? selected.length ? "提交 " + selected.length + " 个源码任务" : "请选择引擎" : "读取并核对资料"}
    okButtonProps={{ disabled: loaded ? disabled : !status.runtime }} onOk={loaded ? submit : prepare}>
    <ForgeRuntimeNotice status={status} />
    <Flex vertical gap={14}>
      <Form.Item label="资料来源" style={{ margin: 0 }} layout="vertical">
        <Select aria-label="资料来源" value={source} disabled={busy || !!sent.length} onChange={value => {
          setSource(value); setPrepared(undefined); setSelected([]); setError("");
        }} options={[{ value: "", label: "Velaire Studio · 内置服装示例" }, ...choices.map(site =>
          ({ value: site.slug, label: site.name + " · " + site.slug }))]} />
      </Form.Item>
      {!loaded && <Typography.Text type="secondary">
        {source ? "仅可复用本人已完成的源码任务。将从最初建站记录中读取原件、图片、语言与设计要求。"
          : "使用两座测试站的虚构企业资料、六张已对应款号的图片和相同的设计要求。"}读取资料不会调用模型。
      </Typography.Text>}
      {prepared && loaded && <>
        <Descriptions size="small" bordered column={1} styles={{ label: { width: 114 } }}>
          <Descriptions.Item label="企业">{loaded.materials.legalName} {prepared.provider &&
            <Tag>原引擎 · {FORGE_NAMES[prepared.provider]}</Tag>}</Descriptions.Item>
          <Descriptions.Item label="资料">{loaded.materials.categories.length} 个分类 · {loaded.materials.products.length} 款产品 · {prepared.media_count} 张独立图片</Descriptions.Item>
          <Descriptions.Item label="域名与语言">{loaded.domain} · {loaded.locales.join(" / ")}</Descriptions.Item>
          <Descriptions.Item label="设计要求"><Typography.Paragraph style={{ margin: 0 }} ellipsis={{ rows: 2, expandable: true, symbol: "展开" }}>
            {loaded.design_brief || "由选定引擎按企业资料设计"}{loaded.design_architecture ? "（含原设计架构）" : ""}
          </Typography.Paragraph></Descriptions.Item>
        </Descriptions>
        <Typography.Text strong>选择引擎和新站点标识</Typography.Text>
        {engines.map(key => <Flex key={key} align="center" gap={12} wrap>
          <Checkbox style={{ minWidth: 128 }} checked={selected.includes(key) || sent.includes(key)}
            disabled={busy || !status.usable.includes(key) || sent.includes(key)}
            onChange={event => setSelected(current => event.target.checked ? [...current, key] : current.filter(p => p !== key))}>
            {FORGE_NAMES[key]}
          </Checkbox>
          <Input value={slugs[key]} maxLength={100} style={{ flex: "1 1 220px" }}
            aria-label={FORGE_NAMES[key] + " 新站点标识"} disabled={!selected.includes(key) || busy}
            onChange={event => setSlugs({ ...slugs, [key]: event.target.value.trim() })} />
          {sent.includes(key) && <Tag color="success">已排队</Tag>}
        </Flex>)}
        {collision && <Typography.Text type="danger" role="alert">请使用未占用且互不相同的标识，只允许小写字母、数字和单词间的连字符。</Typography.Text>}
        <Typography.Text type="secondary">每个任务单独使用模型额度。生成结果仅供预览，保留原站且不发布。
          {prepared.expires_at && "资料副本有效至 " + new Date(prepared.expires_at).toLocaleString("zh-CN") + "。"}
        </Typography.Text>
      </>}
      {error && <Alert showIcon type="error" message={<span role="alert">{error}</span>} />}
    </Flex>
  </Modal>;
}
