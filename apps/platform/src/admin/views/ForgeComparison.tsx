"use client";

import { useEffect, useRef, useState } from "react";
import { Alert, Button, Flex, Modal, Segmented, Select, Space, Spin, Switch, Tag, Typography } from "antd";
import { DesktopOutlined, DownloadOutlined, MobileOutlined, SwapOutlined } from "@ant-design/icons";
import type {
  ForgeCapturePair, ForgeCaptureRequest, ForgeComparison, ForgeComparisonRequest, ForgeComparisonSite, TenantSiteItem,
} from "@siteforge/contracts";
import { authorizePreview, requestAdmin } from "../api";
import { FORGE_NAMES } from "./ForgeInputs";
import "./forge-comparison.css";

const devices = { desktop: [1440, 900], mobile: [375, 812] } as const;
type Device = keyof typeof devices;
type Side = "left" | "right";

/** 每一侧必须先取得当前站点、当前候选的独立预览授权。 */
async function allowPreview(site: ForgeComparisonSite) {
  const prefix = "/forge-preview/" + site.slug + "/" + site.run_id;
  const { url } = await authorizePreview(site.slug, site.run_id);
  if (!url.startsWith(prefix + "/")) throw new Error("版本已变更，请重新对照");
}

/** 按原始分辨率合成左右两张验收图，标注各自的生成引擎、版本和路由。 */
async function saveComparison(report: ForgeComparison, paths: Record<Side, string>, device: Device) {
  const { left, right } = report;
  const input: ForgeCaptureRequest = {
    device, left: { slug: left.slug, run_id: left.run_id, route: paths.left },
    right: { slug: right.slug, run_id: right.run_id, route: paths.right },
  };
  const pair = await requestAdmin<ForgeCapturePair>("/api/admin/sites/forge-compare/captures", {
    method: "POST", body: JSON.stringify(input),
  });
  const [width, height] = devices[device];
  const gap = device === "desktop" ? 32 : 16;
  const top = device === "desktop" ? 108 : 84;
  const canvas = document.createElement("canvas");
  canvas.width = width * 2 + gap * 3;
  canvas.height = height + top + gap;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("浏览器无法合成图片");
  context.fillStyle = "#f1f4f8";
  context.fillRect(0, 0, canvas.width, canvas.height);
  for (const side of ["left", "right"] as const) {
    const site = report[side];
    const x = side === "left" ? gap : width + gap * 2;
    const image = new Image();
    image.src = pair[side];
    await image.decode();
    if (image.naturalWidth !== width || image.naturalHeight !== height) throw new Error("验收截图尺寸不匹配");
    const label = site.provider ? FORGE_NAMES[site.provider] : "历史版本";
    context.fillStyle = "#122337";
    context.font = device === "desktop" ? "600 31px system-ui" : "600 18px system-ui";
    context.fillText(label + "  ·  " + site.slug, x, top * 0.43, width);
    context.fillStyle = "#48617b";
    context.font = device === "desktop" ? "21px system-ui" : "14px system-ui";
    context.fillText(site.run_id.slice(0, 8) + "    " + width + " × " + height + "    " + paths[side], x, top * 0.77, width);
    context.drawImage(image, x, top);
  }
  const blob = await new Promise<Blob | null>(done => canvas.toBlob(done, "image/png"));
  if (!blob) throw new Error("对照图导出失败");
  const link = document.createElement("a");
  link.download = "siteforge-" + left.run_id.slice(0, 8) + "-" + right.run_id.slice(0, 8) + "-" + device + ".png";
  link.href = URL.createObjectURL(blob);
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

/** 用完整的设备视口排版，再等比缩放到对照栏宽度。候选脚本、提交和导航均停用。 */
function PreviewPane({ side, site, path, device, linked, sibling, onPath }: {
  side: Side; site: ForgeComparisonSite; path: string; device: Device; linked: boolean;
  sibling: (side: Side, frame: HTMLIFrameElement | null) => HTMLIFrameElement | null;
  onPath: (path: string) => void;
}) {
  const [width, height] = devices[device];
  const container = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [scale, setScale] = useState(0.4);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState("");
  const sync = useRef(linked);
  const title = (side === "left" ? "左侧" : "右侧") + "源码预览";
  const src = "/forge-preview/" + site.slug + "/" + site.run_id + path.replace(/\/$/, "");
  useEffect(() => { sync.current = linked; }, [linked]);
  useEffect(() => {
    const element = container.current;
    if (!element) return;
    /** 在小屏上保持预览可见，媒体查询始终按真实设备宽度执行。 */
    function fit() {
      if (!container.current) return;
      setScale(Math.min(1, container.current.clientWidth / width, Math.max(360, innerHeight * 0.64) / height));
    }
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    window.addEventListener("resize", fit);
    fit();
    return () => { observer.disconnect(); window.removeEventListener("resize", fit); };
  }, [width, height]);
  useEffect(() => () => { sibling(side, null); }, [side, sibling]);

  /** 只读访问受保护的同源文档，用双方可滚动距离的比例同步位置。 */
  function attach() {
    const node = frame.current;
    if (!node) return;
    setLoaded(src + device);
    const doc = node.contentDocument;
    const root = doc?.scrollingElement;
    if (!doc?.body || !root || !doc.querySelector("main,header,h1") || doc.location.pathname.replace(/\/$/, "") !== src) {
      setFailed(true);
      return;
    }
    setFailed(false);
    sibling(side, node);
    doc.addEventListener("click", event => event.preventDefault(), true);
    doc.addEventListener("auxclick", event => event.preventDefault(), true);
    doc.addEventListener("submit", event => event.preventDefault(), true);
    doc.documentElement.style.scrollBehavior = "auto";
    doc.addEventListener("scroll", () => {
      if (!sync.current) return;
      const other = sibling(side, node)?.contentDocument?.scrollingElement;
      const range = root.scrollHeight - root.clientHeight;
      if (!other || range <= 0) return;
      const target = Math.round(root.scrollTop / range * (other.scrollHeight - other.clientHeight));
      if (Math.abs(target - other.scrollTop) > 1) other.scrollTop = target;
    }, { passive: true });
  }

  return <section className="sf-compare-pane" aria-label={title}>
    <Flex justify="space-between" align="center" wrap gap={6}>
      <Space size={4}><Typography.Text strong>{site.provider ? FORGE_NAMES[site.provider] : "历史版本"}</Typography.Text>
        {site.visual_score !== undefined && <Tag color="blue">原视觉评分 {site.visual_score}</Tag>}</Space>
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        {site.routes.length} 个内容页{site.visits !== undefined && " · " + site.visits + " 次访问"}
        {site.submissions !== undefined && " · " + site.submissions + " 次模拟询盘"}
        {site.duration_ms !== undefined && " · " + Math.round(site.duration_ms / 1000) + " 秒"}
        {!!site.recovered_calls && " · 恢复 " + site.recovered_calls + " 次"}
        {!!site.repair_rounds && " · 返工 " + site.repair_rounds + " 次"}
      </Typography.Text>
    </Flex>
    <Select aria-label={title + "页面"} value={path} showSearch onChange={onPath}
      options={site.routes.map(route => ({ value: route, label: route + (site.captured_routes.includes(route) ? " · 有截图" : "") }))} />
    <div ref={container} className="sf-compare-screen" style={{ height: Math.ceil(scale * height) }}>
      {loaded !== src + device && <div className="sf-compare-loading" role="status"><Spin size="small" /> 正在载入预览</div>}
      {loaded === src + device && failed && <Alert type="warning" showIcon message="预览授权已失效或页面不可用，请刷新对照" />}
      <iframe ref={frame} key={src + device} src={src} title={title + " " + site.slug}
        sandbox="allow-same-origin" referrerPolicy="no-referrer" onLoad={attach}
        style={{ width, height, transform: "scale(" + scale + ")", visibility: failed || loaded !== src + device ? "hidden" : "visible" }} />
    </div>
    {site.unsupported_response_time && <Alert showIcon type="warning" message="联系页的回复时限缺少档案依据，请核对联系页和提交成功提示。" />}
  </section>;
}

/** 同步浏览相同路径，保留左右独立选择器以比较不同引擎生成的专属频道。 */
export function ForgeCompareDialog({ sites, onClose }: { sites: TenantSiteItem[]; onClose: () => void }) {
  const choices = sites.filter(site => site.forge_candidate);
  const [left, setLeft] = useState(() => choices.find(item => item.forge_provider === "codex-cli")?.slug ?? choices[0]?.slug);
  const [right, setRight] = useState(() => choices.find(item => item.slug !== left && item.forge_provider === "agy-cli")?.slug ??
    choices.find(item => item.slug !== left)?.slug ?? "");
  const [report, setReport] = useState<ForgeComparison>();
  const [paths, setPaths] = useState({ left: "", right: "" });
  const [device, setDevice] = useState<Device>("desktop");
  const [linked, setLinked] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const frames = useRef<Record<Side, HTMLIFrameElement | null>>({ left: null, right: null });
  const sibling = useRef((side: Side, frame: HTMLIFrameElement | null) => {
    frames.current[side] = frame;
    return frames.current[side === "left" ? "right" : "left"];
  }).current;
  const leftId = choices.find(site => site.slug === left)?.forge_candidate;
  const rightId = choices.find(site => site.slug === right)?.forge_candidate;
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setBusy(true);
    setError("");
    setReport(undefined);
    /** 只显示同一对候选的最新结果，切换站点后丢弃迟到的授权响应。 */
    async function load() {
      if (!leftId || !rightId || left === right) throw new Error("请选择两个不同的有效源码候选");
      const input: ForgeComparisonRequest = { left: { slug: left, run_id: leftId }, right: { slug: right, run_id: rightId } };
      const next = await requestAdmin<ForgeComparison>("/api/admin/sites/forge-compare", {
        method: "POST", body: JSON.stringify(input), signal,
      });
      if (signal.aborted) return;
      await Promise.all([allowPreview(next.left), allowPreview(next.right)]);
      if (signal.aborted) return;
      const home = (site: ForgeComparisonSite) => site.routes.find(route => route === "/" + site.locale + "/") ?? site.routes[0];
      setPaths({ left: home(next.left), right: home(next.right) });
      setReport(next);
    }
    void load().catch(err => {
      if (!signal.aborted) setError(err instanceof Error ? err.message : "加载对照失败");
    }).finally(() => { if (!signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [left, right, leftId, rightId, refresh]);

  const canSave = report?.left.captured_routes.includes(paths.left) && report.right.captured_routes.includes(paths.right);

  /** 下载验收时抓取的原图，不执行候选脚本，也不会重新触发模型或询盘。 */
  async function download() {
    if (!report || !canSave || downloading) return;
    setDownloading(true);
    setError("");
    try { await saveComparison(report, paths, device); }
    catch (err) { setError(err instanceof Error ? err.message : "保存对照图失败"); }
    finally { setDownloading(false); }
  }

  const common = report?.left.routes.filter(route => report.right.routes.includes(route)) ?? [];
  const options = choices.map(site => ({ value: site.slug, label: site.slug }));
  const evidence = report && [
    ["企业档案", report.same_dossier], ["图片", report.same_media],
    ["原始资料", report.same_materials], ["设计要求", report.same_brief],
  ] as const;
  return <Modal open title="源码站对照" className="sf-compare" width="96vw" style={{ maxWidth: 1820, top: 16 }}
    maskClosable={false} footer={null} onCancel={onClose}>
    <Flex vertical gap={12}>
      <div className="sf-compare-pair">
        <Select showSearch aria-label="左侧站点" value={left} onChange={setLeft}
          options={options.map(item => ({ ...item, disabled: item.value === right }))} />
        <Button icon={<SwapOutlined />} aria-label="交换左右站点" onClick={() => { setLeft(right); setRight(left); }} />
        <Select showSearch aria-label="右侧站点" value={right} onChange={setRight}
          options={options.map(item => ({ ...item, disabled: item.value === left }))} />
      </div>
      <Flex justify="space-between" wrap gap={10} align="center">
        <Space wrap>
          <Segmented<Device> aria-label="预览设备" value={device} onChange={setDevice} options={[
            { value: "desktop", label: "桌面 1440", icon: <DesktopOutlined /> },
            { value: "mobile", label: "手机 375", icon: <MobileOutlined /> },
          ]} />
          <Select aria-label="同步切换页面" showSearch style={{ width: 242, maxWidth: "75vw" }} disabled={!common.length}
            placeholder="选择双方相同页面" value={paths.left === paths.right ? paths.left : undefined}
            onChange={value => setPaths({ left: value, right: value })} options={common.map(route => ({ value: route, label: route + (report?.left.captured_routes.includes(route) &&
              report.right.captured_routes.includes(route) ? " · 有截图" : "") }))} />
          <Switch aria-label="同步滚动" checked={linked} onChange={setLinked} />同步滚动
        </Space>
        <Space wrap>
          <Button loading={busy} onClick={() => setRefresh(n => n + 1)}>刷新对照</Button>
          <Button icon={<DownloadOutlined />} disabled={!canSave} loading={downloading} onClick={download}>保存验收对照图</Button>
        </Space>
      </Flex>
      <div role="status" aria-live="polite">
        {busy && "正在核对版本和资料…"}
        {evidence?.map(([label, same]) => <Tag key={label} color={same === null ? "default" : same ? "success" : "warning"}>
          {label}{same === null ? "未核对" : same ? "相同" : "不同"}
        </Tag>)}
        {report && <Typography.Text type="secondary">{common.length} 个共同页面，可分别选择专属频道。预览只读。{!canSave && "当前页没有成对的验收截图。"}</Typography.Text>}
      </div>
      {error && <Alert showIcon type="error" message={<span role="alert">{error}</span>} />}
      {report && <>
        <div className="sf-compare-grid">
          {(["left", "right"] as const).map(side => <PreviewPane key={side} side={side} site={report[side]} path={paths[side]}
            device={device} linked={linked} sibling={sibling} onPath={path => setPaths(prev => ({ ...prev, [side]: path }))} />)}
        </div>
        {(!report.left.response_time_checked || !report.right.response_time_checked) && <Typography.Text type="secondary">
          历史评分来自原建站任务，当时未核验提交后的回复时限。此处额外核对联系页文字。
        </Typography.Text>}
      </>}
    </Flex>
  </Modal>;
}
