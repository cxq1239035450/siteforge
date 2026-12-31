"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Button, Card, Flex, Input, Popconfirm, Segmented, Space, Switch, Tag, Typography } from "antd";
import { StudioTargetDescriptorSchema, type BuildJobReceipt, type ForgeWorkspace, type StudioTargetDescriptor, type TaskItem } from "@siteforge/contracts";
import { authorizePreview, downloadEjectZip, requestAdmin } from "../api";
import { BuildProgress } from "./BuildControls";

type EditorChannel = "fastpath" | "agent";
type FastpathOpKind = "text" | "image-src" | "class-name";
type ClassNameUpdateMode = "replace" | "append" | "remove";

interface FastpathEditReceipt {
  mode: "fastpath";
  tokens_used: 0;
  file_path: string;
  line: number;
  column: number;
  tag_name: string;
  operation: FastpathOpKind;
  before: string;
  after: string;
  written: boolean;
  syntax_diagnostics: 0;
  next_cache_preserved: boolean;
  rebuilt: boolean;
  duration_ms: number;
  preview_url?: string;
}

/** 从桥接器回传的 `target_id` 中提取可选列号（用于 `data-sf-source="file:line:col"` 精准定位）。 */
function extractTargetColumn(target?: StudioTargetDescriptor): number | undefined {
  if (!target?.target_id) return undefined;
  const match = /^forge:[^:]+:\d+:(\d+)$/.exec(target.target_id);
  if (!match) return undefined;
  const col = Number.parseInt(match[1], 10);
  return Number.isInteger(col) && col > 0 ? col : undefined;
}

/** 源码候选设计台。支持 0-Token 原生 TS AST 秒级直改与完整 Coding Agent 局部改版。 */
export function ForgeStudioView({ slug, onChanged }: { slug: string; onChanged?: () => void }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [workspace, setWorkspace] = useState<ForgeWorkspace>();
  const [job, setJob] = useState<TaskItem>();
  const [src, setSrc] = useState("");
  const [target, setTarget] = useState<StudioTargetDescriptor>();
  const [editorChannel, setEditorChannel] = useState<EditorChannel>("fastpath");
  const [fastpathOp, setFastpathOp] = useState<FastpathOpKind>("text");
  const [fastpathText, setFastpathText] = useState("");
  const [fastpathOldText, setFastpathOldText] = useState("");
  const [fastpathMediaSrc, setFastpathMediaSrc] = useState("/media/");
  const [fastpathMediaAlt, setFastpathMediaAlt] = useState("");
  const [fastpathClassName, setFastpathClassName] = useState("");
  const [fastpathClassMode, setFastpathClassMode] = useState<ClassNameUpdateMode>("replace");
  const [fastpathRebuild, setFastpathRebuild] = useState(false);
  const [fastpathReceipt, setFastpathReceipt] = useState<FastpathEditReceipt>();
  const [instruction, setInstruction] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [mode, setMode] = useState<"inspect" | "interact">("inspect");
  const [mobile, setMobile] = useState(false);
  const endpoint = "/api/admin/sites/" + encodeURIComponent(slug) + "/forge-edit";
  const location = target?.source_loc;
  const targetColumn = extractTargetColumn(target);
  const sourceLocator = location
    ? `${location.file_path}:${location.start_line}${targetColumn ? `:${targetColumn}` : ""}`
    : "";
  const running = job && ["queued", "running", "paused"].includes(job.state);

  /** 刷新当前版本与短期授权，拒绝在设计台打开其他站点的地址。 */
  const refresh = useCallback(async (undo?: string) => {
    setError("");
    setBusy(true);
    try {
      const state = await requestAdmin<ForgeWorkspace>(endpoint, undo ?
        { method: "POST", body: JSON.stringify({ action: "undo", base_run_id: undo }) } : { cache: "no-store" });
      const result = await authorizePreview(slug, state.run_id);
      if (!result.url.startsWith("/forge-preview/" + slug + "/" + state.run_id + "/")) throw new Error("未能验证本次源码预览");
      setWorkspace(state);
      setJob(state.active ?? undefined);
      setSrc(result.url + "?studio=1");
      setTarget(undefined);
      setMode("inspect");
      if (undo) onChanged?.();
    } catch (err) { setError(err instanceof Error ? err.message : "读取源码候选失败"); }
    finally { setBusy(false); }
  }, [endpoint, slug, onChanged]);

  useEffect(() => { void refresh(); }, [refresh]);

  /** 显式批准或撤销当前独立工程交付，审批本身不会启动外部部署。 */
  async function deliver(action: "approve-export" | "revoke-export" | "download") {
    if (!workspace) return;
    setBusy(true);
    setError("");
    try {
      if (action === "download") await downloadEjectZip(slug, workspace.run_id);
      else {
        const base_run_id = action === "revoke-export" ? workspace.approved_export : workspace.run_id;
        setWorkspace(await requestAdmin<ForgeWorkspace>(endpoint, { method: "POST", body: JSON.stringify({ action, base_run_id }) }));
      }
    } catch (err) { setError(err instanceof Error ? err.message : "处理源码交付失败"); }
    finally { setBusy(false); }
  }

  useEffect(() => {
    /** 只处理来自本站 iframe 的受约束描述符，不接收脚本或任意路径命令。 */
    function receive(event: MessageEvent) {
      if (event.origin !== window.location.origin || !frame.current || event.source !== frame.current.contentWindow ||
        event.data?.channel !== "sf-studio-v2") return;
      const msg = event.data;
      if (msg.type === "sf-studio:route-changed" || msg.type === "sf-studio:ready") {
        setTarget(undefined);
        setMode("inspect");
      }
      if (msg.type === "sf-studio:select" || msg.type === "sf-studio:quick-action") {
        const parsed = StudioTargetDescriptorSchema.safeParse(msg.target);
        setTarget(parsed.success ? parsed.data : undefined);
        setFastpathReceipt(undefined);
      }
    }
    window.addEventListener("message", receive);
    return () => window.removeEventListener("message", receive);
  }, [src]);

  /** 在查看页面和选择源码模块之间切换。 */
  function switchMode(value: "inspect" | "interact") {
    setMode(value);
    frame.current?.contentWindow?.postMessage({ channel: "sf-studio-v2", type: "sf-studio:set-mode", mode: value }, window.location.origin);
  }

  /** 执行 0-Token 原生 TS AST 秒级直改（文案、已核验实拍图或 className），跳过完整 Coding Agent。 */
  async function submitFastpath() {
    if (!location || !sourceLocator || running) return;
    setBusy(true);
    setError("");
    setFastpathReceipt(undefined);
    try {
      const operation =
        fastpathOp === "text"
          ? {
              kind: "text" as const,
              newText: fastpathText.trim(),
              ...(fastpathOldText.trim() ? { expectedOldText: fastpathOldText.trim() } : {}),
            }
          : fastpathOp === "image-src"
            ? {
                kind: "image-src" as const,
                newSrc: fastpathMediaSrc.trim(),
                ...(fastpathMediaAlt.trim() ? { newAlt: fastpathMediaAlt.trim() } : {}),
              }
            : {
                kind: "class-name" as const,
                newClassName: fastpathClassName.trim(),
                mode: fastpathClassMode,
              };

      const receipt = await requestAdmin<FastpathEditReceipt>(endpoint, {
        method: "POST",
        body: JSON.stringify({
          mode: "fastpath",
          ...(workspace?.run_id ? { base_run_id: workspace.run_id } : {}),
          source_locator: sourceLocator,
          operation,
          rebuild: fastpathRebuild,
        }),
      });
      setFastpathReceipt(receipt);
      if (receipt.preview_url && receipt.preview_url.startsWith("/forge-preview/" + slug + "/")) {
        setSrc(receipt.preview_url);
      }
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : "AST 秒级直改失败");
    } finally {
      setBusy(false);
    }
  }

  /** 只让执行器修改选区映射出的源码文件。 */
  async function submit() {
    if (!workspace || !location || !target || running) return;
    setBusy(true);
    setError("");
    try {
      const { task } = await requestAdmin<BuildJobReceipt>(endpoint, { method: "POST", body: JSON.stringify({
        action: "queue", request: {
          base_run_id: workspace.run_id, instruction: instruction.trim(),
          target_scope: { sectionId: target.canonical_key.slice(0, 120), filePath: location.file_path,
            startLine: location.start_line, endLine: location.end_line, componentName: location.component_name },
        },
      }) });
      setJob(task);
    } catch (err) { setError(err instanceof Error ? err.message : "改版提交失败"); }
    finally { setBusy(false); }
  }

  /** 只在新候选通过全部验收后替换可见预览。 */
  function finish(task: TaskItem) {
    setJob(task);
    if (task.state !== "complete") return;
    setInstruction("");
    void refresh();
    onChanged?.();
  }

  const fastpathReady =
    Boolean(location) &&
    !running &&
    ((fastpathOp === "text" && fastpathText.trim().length > 0) ||
      (fastpathOp === "image-src" && fastpathMediaSrc.trim().startsWith("/media/")) ||
      (fastpathOp === "class-name" && fastpathClassName.trim().length > 0));

  return <Card className="panel-card" title="源码候选 · 选区改版" extra={
    <Button disabled={!!running} loading={busy} onClick={() => void refresh()}>刷新预览</Button>}>
    {error && <Alert type="error" message={error} showIcon style={{ marginBottom: 12 }} />}
    {job && <BuildProgress key={job.id} job={job} onFinish={finish} onDismiss={() => setJob(undefined)} />}
    <Flex gap={16} wrap align="start">
      <div style={{ flex: "3 1 540px", minWidth: 0 }}>
        <Space wrap style={{ marginBottom: 12 }}>
          <Segmented value={mode} onChange={switchMode} options={[{ label: "选区", value: "inspect" }, { label: "浏览", value: "interact" }]} />
          <Segmented value={mobile ? "mobile" : "desktop"} onChange={value => setMobile(value === "mobile")}
            options={[{ label: "桌面", value: "desktop" }, { label: "手机", value: "mobile" }]} />
          {workspace?.provider && <Tag color="blue">{workspace.provider === "codex-cli" ? "Codex CLI" : "AGY CLI"}</Tag>}
          {workspace && <Tag>候选 {workspace.run_id.slice(0, 8)}</Tag>}
        </Space>
        {src && <iframe ref={frame} key={src} src={src} title={"源码预览 " + slug}
          style={{ display: "block", border: "1px solid #e5e7eb", margin: "0 auto", width: mobile ? "min(375px,100%)" : "100%", height: "70vh" }} />}
      </div>
      <Space direction="vertical" size="middle" style={{ flex: "1 1 280px", minWidth: 0 }}>
        <Typography.Text strong>{target?.label ?? "点选预览中的模块"}</Typography.Text>
        <Typography.Text type="secondary" style={{ overflowWrap: "anywhere" }}>
          {location
            ? `${sourceLocator}（按住 Alt 点选可精确定位具体文字或图片节点）`
            : "选择带有源码定位的区域后，可直接 0-Token 秒级直改文字/图片/类名，或提交 AI 局部改版。"}
        </Typography.Text>
        <Segmented
          block
          value={editorChannel}
          onChange={value => setEditorChannel(value as EditorChannel)}
          options={[
            { label: "极速直改 (0 Token)", value: "fastpath" },
            { label: "AI 局部改版", value: "agent" },
          ]}
        />
        {editorChannel === "fastpath" ? (
          <Space direction="vertical" size="small" style={{ width: "100%" }}>
            <Space wrap size={6}>
              <Tag color="green">0 Token · TS AST</Tag>
              <Tag>保留 .next 缓存</Tag>
            </Space>
            <Segmented
              block
              size="small"
              value={fastpathOp}
              onChange={value => setFastpathOp(value as FastpathOpKind)}
              options={[
                { label: "改文案", value: "text" },
                { label: "换实拍图", value: "image-src" },
                { label: "改样式类", value: "class-name" },
              ]}
            />
            {fastpathOp === "text" && (
              <>
                <Input.TextArea
                  disabled={!!running}
                  rows={3}
                  maxLength={2000}
                  value={fastpathText}
                  placeholder="输入替换后的静态标题或正文文案"
                  onChange={e => setFastpathText(e.target.value)}
                />
                <Input
                  disabled={!!running}
                  value={fastpathOldText}
                  placeholder="可选：待替换原文（用于多文本区块精准消歧）"
                  onChange={e => setFastpathOldText(e.target.value)}
                />
              </>
            )}
            {fastpathOp === "image-src" && (
              <>
                <Input
                  disabled={!!running}
                  value={fastpathMediaSrc}
                  placeholder="/media/product-hero.webp（仅限已核验站内实拍）"
                  onChange={e => setFastpathMediaSrc(e.target.value)}
                />
                <Input
                  disabled={!!running}
                  value={fastpathMediaAlt}
                  placeholder="可选：同步更新图片 alt 文本"
                  onChange={e => setFastpathMediaAlt(e.target.value)}
                />
              </>
            )}
            {fastpathOp === "class-name" && (
              <>
                <Segmented
                  block
                  size="small"
                  value={fastpathClassMode}
                  onChange={value => setFastpathClassMode(value as ClassNameUpdateMode)}
                  options={[
                    { label: "替换", value: "replace" },
                    { label: "追加", value: "append" },
                    { label: "移除", value: "remove" },
                  ]}
                />
                <Input
                  disabled={!!running}
                  value={fastpathClassName}
                  placeholder="例如：bg-brand-primary text-white px-6 py-3"
                  onChange={e => setFastpathClassName(e.target.value)}
                />
              </>
            )}
            <Flex justify="space-between" align="center">
              <Typography.Text type="secondary">直改后立即增量重编预览</Typography.Text>
              <Switch size="small" checked={fastpathRebuild} disabled={!!running} onChange={setFastpathRebuild} />
            </Flex>
            <Button
              block
              type="primary"
              loading={busy}
              disabled={!fastpathReady}
              onClick={() => void submitFastpath()}
            >
              秒级应用直改（0 Token）
            </Button>
            {fastpathReceipt && (
              <Alert
                type="success"
                showIcon
                message={`AST 直改成功 · ${fastpathReceipt.duration_ms}ms · 0 Token`}
                description={`${fastpathReceipt.file_path}:${fastpathReceipt.line} <${fastpathReceipt.tag_name}>：${fastpathReceipt.before || "（空）"} → ${fastpathReceipt.after}`}
              />
            )}
          </Space>
        ) : (
          <Space direction="vertical" size="small" style={{ width: "100%" }}>
            <Input.TextArea disabled={!!running} value={instruction} maxLength={800} showCount rows={5}
              placeholder="例如，让这个模块的标题左对齐，手机端缩小卡片间距" onChange={e => setInstruction(e.target.value)} />
            <Button block type="primary" loading={busy} disabled={!location || !!running || instruction.trim().length < 2}
              onClick={() => void submit()}>提交改版与验收</Button>
          </Space>
        )}
        <Popconfirm title="恢复上一版工作区源码和预览？" disabled={!workspace?.can_undo || !!running || busy}
          onConfirm={() => refresh(workspace?.run_id)}>
          <Button block disabled={!workspace?.can_undo || !!running || busy}>撤销上一次改版</Button>
        </Popconfirm>
        <Typography.Text type="secondary">这里只切换工作区候选，正式站保持原样。浏览模式支持切换页面，表单不会提交客户询盘。</Typography.Text>
        {workspace && <Card size="small" title="独立部署">
          <Space direction="vertical">
            <Typography.Text type="secondary">导出工程包含企业档案。需在独立域名构建部署，本站不会自动上线。</Typography.Text>
            {workspace.approved_export === workspace.run_id
              ? <Button disabled={busy || !!running} onClick={() => void deliver("download")}>下载已审批源码 ZIP</Button>
              : <Popconfirm title="批准当前工程导出，并允许已配置域名回流通用询盘？" onConfirm={() => deliver("approve-export")}>
                <Button disabled={busy || !!running}>批准独立交付</Button>
              </Popconfirm>}
            {workspace.approved_export && <Popconfirm title="停止回流并撤销下载授权？已部署的外部站点不受此操作控制。" onConfirm={() => deliver("revoke-export")}>
              <Button disabled={busy}>撤销授权 · {workspace.approved_export.slice(0, 8)}</Button>
            </Popconfirm>}
          </Space>
        </Card>}
        {!!workspace?.changed_files.length && <Card size="small" title="本版修改">
          {workspace.changed_files.map(file => <div style={{ overflowWrap: "anywhere" }} key={file}>{file}</div>)}
        </Card>}
      </Space>
    </Flex>
  </Card>;
}
