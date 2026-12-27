"use client";

import { useState } from "react";
import { Alert, Button, Card, Drawer, Image, Input, Popconfirm, Select, Space, Tag, message } from "antd";
import type { BlockForgeAction, BlockForgeRequest, BlockForgeWorkspace, BlockForgeEvidence, BuildJobReceipt } from "@siteforge/contracts";
import { requestAdmin } from "../api";
import { BuildProgress } from "./BuildControls";

const states = { pending: "待人工批准", approved: "已写入结构", standard: "平台标准布局", "needs-human": "需人工处理" };
const sources = { products: "产品规格", cases: "工程案例", testimonials: "客户评价" };
const pages = { home: "首页", contact: "联系页", about: "关于页" };

/** 只向管理员提供区块生成、双端预览复核及跨站复用入口，未通过验收不得批准。 */
export function BlockForgePanel({ slug }: { slug: string }) {
  const [notice, context] = message.useMessage();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<BlockForgeWorkspace>();
  const [busy, setBusy] = useState(false);
  const [brief, setBrief] = useState("");
  const [binding, setBinding] = useState<BlockForgeRequest["binding"]>("products");
  const [page, setPage] = useState<BlockForgeRequest["page"]>("home");
  const [reference, setReference] = useState<string>();
  const [evidence, setEvidence] = useState<Record<string, string[]>>({});
  const path = "/api/admin/sites/" + encodeURIComponent(slug) + "/block-forge";

  /** 获取本站任务与平台布局；操作完成后重新读取服务端审批结果。 */
  async function refresh(action?: BlockForgeAction) {
    setBusy(true);
    try {
      const result = await requestAdmin<BlockForgeWorkspace | BuildJobReceipt>(path,
        action ? { method: "POST", body: JSON.stringify(action) } : { cache: "no-store" });
      if ("task" in result) {
        setData(old => old && ({ ...old, active: result.task }));
        notice.success("已提交至任务中心");
      } else {
        setData(result);
        if (action) notice.success(action.action === "promote" ? "通用布局已加入平台库" : "工作区已更新，请重建预览后再审批上线");
      }
    } catch (error) { notice.error(error instanceof Error ? error.message : "无法读取区块工作区"); }
    finally { setBusy(false); }
  }

  /** 通过当前账号授权读取该站截图，不向客户端暴露文件路径。 */
  async function inspect(id: string) {
    try {
      const result = await requestAdmin<BlockForgeEvidence>(path + "?evidence=" + id);
      if (!result.screenshots.length) notice.info("本轮在生成截图前未通过检查");
      setEvidence(old => ({ ...old, [id]: result.screenshots }));
    } catch { notice.error("读取验收截图失败"); }
  }

  return <>{context}<Button onClick={() => { setOpen(true); void refresh(); }}>区块锻造</Button>
    <Drawer width={610} title={"区块锻造 · " + slug} open={open} onClose={() => setOpen(false)}
      extra={<Button loading={busy} onClick={() => void refresh()}>刷新</Button>}>
      <Space direction="vertical" size="middle" style={{ width: "100%" }}>
        <Alert type={data?.enabled ? "info" : "warning"} showIcon
          message={data?.enabled ? "仅使用有来源的企业资料，最多三轮生成与双视口验收" : "生成需要视觉模型、PostgreSQL、Redis 与 Worker"}
          description="审批只写入本站结构。提升到平台库时只共享布局，不包含客户资料或截图。" />
        <Space wrap>
          <Select aria-label="数据来源" value={binding} onChange={setBinding} style={{ width: 150 }}
            options={Object.entries(sources).map(([value, label]) => ({ value, label }))} />
          <Select aria-label="加入页面" value={page} onChange={setPage} style={{ width: 125 }}
            options={Object.entries(pages).map(([value, label]) => ({ value, label }))} />
        </Space>
        {!!data?.patterns.length && <Space wrap>{data.patterns.map(pattern =>
          <Button size="small" key={pattern} onClick={() => setBrief("参考未匹配结构 " + pattern)}>{pattern}</Button>)}</Space>}
        <Input.TextArea value={brief} maxLength={600} rows={3} placeholder="希望怎样安排图文、留白、层级和强调色？"
          onChange={e => setBrief(e.target.value)} />
        <label>可选参考图 · WebP，最大 400 KB
          <input type="file" accept="image/webp" onChange={e => {
            setReference(undefined);
            const file = e.target.files?.[0];
            if (!file) return;
            if (file.type !== "image/webp" || file.size > 409600) {
              notice.error("请使用不超过 400 KB 的 WebP"); e.target.value = ""; return;
            }
            const reader = new FileReader();
            reader.onload = () => setReference(String(reader.result));
            reader.readAsDataURL(file);
          }} />
        </label>
        <Popconfirm title="使用模型配额生成并审阅区块？" description="参考图及核验资料的渲染截图会发送给配置的视觉引擎。"
          onConfirm={() => refresh({ action: "generate", brief, page, binding, reference_webp: reference })}>
          <Button type="primary" loading={busy} disabled={!data?.enabled || !!data.active || brief.trim().length < 3}>生成候选</Button>
        </Popconfirm>
        {data?.active && <BuildProgress job={data.active} onFinish={() => void refresh()} />}
        {data?.entries.map(entry => <Card size="small" key={entry.id} title={sources[entry.binding] + " · " + pages[entry.page]}
          extra={<Tag>{states[entry.state]}</Tag>}>
          <Space direction="vertical">
            <span>{entry.id.slice(0, 8)} · 第 {entry.rounds} 轮 · {entry.score === undefined ? "无评分" : entry.score + " 分"}</span>
            {entry.issues.map((issue, i) => <div key={i}>{issue}</div>)}
            <Space wrap>{evidence[entry.id]?.map((src, i) => <Image width={i ? 94 : 288} key={src.slice(-32)} src={src} alt={i ? "移动端" : "桌面端"} />)}</Space>
            <Space wrap>
              {!entry.shared && <Button onClick={() => void inspect(entry.id)}>验收截图</Button>}
              {entry.state === "pending" && <Popconfirm title="确认加入工作区，待重新建站？" onConfirm={() => refresh({ action: "approve", id: entry.id })}>
                <Button disabled={busy || evidence[entry.id]?.length !== 2}>批准</Button></Popconfirm>}
              {entry.state === "standard" && <Popconfirm title={"加入本站" + pages[page] + "并绑定本站资料？"} onConfirm={() => refresh({ action: "adopt", id: entry.id, page })}>
                <Button disabled={busy}>复用布局</Button></Popconfirm>}
              {entry.state === "approved" && <>
                {!entry.shared && <Popconfirm title="仅将纯布局提升至平台库？" onConfirm={() => refresh({ action: "promote", id: entry.id })}>
                  <Button disabled={busy}>提升为标准区块</Button></Popconfirm>}
                <Popconfirm title="从当前工作区移除，保留已发布版本？" onConfirm={() => refresh({ action: "detach", id: entry.id })}>
                  <Button disabled={busy}>移除</Button></Popconfirm>
              </>}
            </Space>
          </Space>
        </Card>)}
      </Space>
    </Drawer></>;
}
