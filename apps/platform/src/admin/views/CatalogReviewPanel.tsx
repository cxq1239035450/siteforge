"use client";

import { useEffect, useState } from "react";
import { Alert, Button, Card, Checkbox, Col, Collapse, Drawer, Empty, Image, Input, Popconfirm, Row, Select, Space, Spin, Tag, Typography } from "antd";
import { CatalogUploadSchema, type CatalogAction, type CatalogEvidenceFile, type CatalogProductReview, type CatalogReviewWorkspace } from "@siteforge/contracts";
import { getStoredToken, requestAdmin } from "../api";

const labels = { unsigned: "待人工核对", signed: "已签署", outdated: "资料已变化，需重新核对", legacy: "历史复核记录" };

/** 使用与后台一致的会话读取原件。文件地址不包含令牌，切换款式后释放临时资源。 */
function CatalogAsset({ endpoint, file }: { endpoint: string; file: CatalogEvidenceFile }) {
  const [url, setUrl] = useState("");
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    let objectUrl = "";
    /** 只把已经过服务端分类的文本和栅格图片显示在页面内。 */
    async function load() {
      const res = await fetch(endpoint + "?file=" + file.id, {
        cache: "no-store", signal: controller.signal, headers: { Authorization: "Bearer " + getStoredToken() },
      });
      if (!res.ok) throw new Error("文件已变化或会话已失效，请刷新后重试");
      const blob = await res.blob();
      const content = file.kind === "text" ? await blob.text() : "";
      if (controller.signal.aborted) return;
      objectUrl = URL.createObjectURL(blob);
      setUrl(objectUrl);
      setText(content);
    }
    void load().catch(() => { if (!controller.signal.aborted) setError("无法读取原件，请刷新后重试"); });
    return () => { controller.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [endpoint, file.id, file.kind]);
  if (error) return <Alert type="warning" message={error} />;
  if (!url) return <Spin size="small" />;
  return <Space direction="vertical" style={{ width: "100%" }}>
    {file.kind === "text" && <pre style={{ maxHeight: 420, overflow: "auto", whiteSpace: "pre-wrap", overflowWrap: "anywhere",
      background: "#f7f8fa", padding: 12, fontSize: 13, lineHeight: 1.7 }}>{text}</pre>}
    {file.kind === "image" && <Image src={url} alt={file.name} style={{ maxHeight: 230, objectFit: "contain" }} />}
    <a href={url} download={file.name} style={{ overflowWrap: "anywhere" }}>下载原件 · {file.name}</a>
  </Space>;
}

/** 对照原件逐款录入锚点与身份。主动录入的字段不从档案自动填入。 */
function ProductCheck({ row, data, endpoint, busy, send }: {
  row: CatalogProductReview; data: CatalogReviewWorkspace; endpoint: string; busy: boolean;
  send: (action: CatalogAction) => Promise<void>;
}) {
  const { product: p, confirmed } = row;
  const [id, setId] = useState(confirmed?.document || "");
  const [location, setLocation] = useState("");
  const [identity, setIdentity] = useState("");
  const [facts, setFacts] = useState(false);
  const [photos, setPhotos] = useState(false);
  const file = data.documents.find(d => d.id === id);
  const locked = data.status === "signed";
  const canVerify = !busy && file && identity.trim() && location.trim() && facts && photos && !row.blockers.length;
  return <Row gutter={[18, 16]}>
    <Col xs={24} lg={12}>
      <Card size="small" title="企业原件">
        <Space direction="vertical" style={{ width: "100%" }}>
          <Select aria-label="选择核对原件" placeholder="选择原始画册、文档或参数表" value={id || undefined}
            style={{ width: "100%" }} disabled={busy || !!confirmed || locked}
            options={data.documents.map(d => ({ label: d.name, value: d.id }))}
            onChange={next => { setId(next); setIdentity(""); setLocation(""); setFacts(false); setPhotos(false); }} />
          {file ? <CatalogAsset key={file.id} endpoint={endpoint} file={file} /> :
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="选择原件后对照右侧商品资料" />}
          {confirmed && <Alert type="success" message={confirmed.actor + " 已核对 · " + confirmed.location}
            description={new Date(confirmed.checked_at).toLocaleString()} />}
          {!locked && (confirmed ? <Button disabled={busy}
            onClick={() => void send({ action: "withdraw", revision: data.revision, product: p.slug })}>撤回本款确认</Button> :
            <>
              <Input aria-label="原件上的款号或品名" placeholder={p.sku ? "录入原件上的款号" : "录入原件上的完整品名"}
                value={identity} maxLength={256} onChange={event => setIdentity(event.target.value)} />
              <Input aria-label="原件定位" placeholder="原件位置，如第 2 页第 3 行、表名及单元格" value={location}
                maxLength={160} onChange={event => setLocation(event.target.value)} />
              <Checkbox checked={facts} onChange={event => setFacts(event.target.checked)}>品名、品类、摘要、规格和属性与原件相符</Checkbox>
              <Checkbox checked={photos} onChange={event => setPhotos(event.target.checked)}>
                {row.images.length ? "已逐张确认产品实拍及来源" : "已确认本款未提供图片，仍需通过媒体验收"}
              </Checkbox>
              <Button type="primary" disabled={!canVerify} onClick={() => void send({ action: "verify",
                product: p.slug, document: id, revision: data.revision, location, identity, facts_checked: true,
                images_checked: true })}>保存本款确认</Button>
            </>)}
        </Space>
      </Card>
    </Col>
    <Col xs={24} lg={12}>
      <Card size="small" title={"档案商品 · " + (p.sku || p.slug)}>
        <Space direction="vertical" style={{ width: "100%", overflowWrap: "anywhere" }}>
          {row.blockers.map(item => <Alert type="error" key={item} message={item} />)}
          <Typography.Text>品类 · {p.categorySlug}</Typography.Text>
          {Object.entries(p.names).map(([locale, value]) => <div key={locale}><Tag>{locale}</Tag><b>{value}</b></div>)}
          {Object.entries(p.summaries).map(([locale, value]) => <div key={locale}>{locale} · {value}</div>)}
          {p.verifiedSource && <Typography.Text type="secondary">已有来源 · {p.verifiedSource}</Typography.Text>}
          {p.specs.map((s, i) => <div key={i}>{Object.values(s.label).join(" / ")} · <b>{s.value} {s.unit}</b>
            <div><Typography.Text type="secondary">{s.verifiedSource || "无单项来源"}</Typography.Text></div></div>)}
          {p.attributes?.map((a, i) => <div key={i}>{Object.values(a.label).join(" / ")} · {Object.values(a.value).join(" / ")}
            <div><Typography.Text type="secondary">{a.verifiedSource}</Typography.Text></div></div>)}
          {row.images.map(({ path, file: image, source }, i) => <div key={i}>
            {image ? <CatalogAsset key={image.id} file={image} endpoint={endpoint} /> : path}
            <div><Typography.Text type="secondary">{source || "缺少图片来源"}</Typography.Text></div>
          </div>)}
        </Space>
      </Card>
    </Col>
  </Row>;
}

/** 管理员逐款确认后再签署整份目录。复核与建站、部署分别操作。 */
export function CatalogReviewPanel({ slug, disabled, onSigned }: { slug: string; disabled: boolean; onSigned: () => void }) {
  const endpoint = "/api/admin/sites/" + encodeURIComponent(slug) + "/catalog-review";
  const [data, setData] = useState<CatalogReviewWorkspace>();
  const [selected, setSelected] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [contact, setContact] = useState(false);
  const [partners, setPartners] = useState(false);
  const [document, setDocument] = useState<File>();
  /** 每次提交使用当前版本号，冲突需刷新核对。 */
  async function refresh(action?: CatalogAction, upload?: FormData) {
    setBusy(true);
    setError("");
    try {
      const next = await requestAdmin<CatalogReviewWorkspace>(endpoint, upload ? { method: "PUT", body: upload } : action
        ? { method: "POST", body: JSON.stringify(action) } : { cache: "no-store" });
      setData(next);
      setDocument(undefined);
      setSelected((next.rows.find(row => !row.confirmed) ?? next.rows[0])?.product.slug ?? "");
      setContact(false);
      setPartners(false);
      if (upload || action?.action === "sign" || action?.action === "reopen") onSigned();
    } catch (err) { setError(err instanceof Error ? err.message : "原件核对失败"); }
    finally { setBusy(false); }
  }
  /** 新原件会使现有核对进度失效，必须单独确认后才上传。 */
  async function appendDocument() {
    if (!data || !document) return;
    const checked = CatalogUploadSchema.safeParse({ name: document.name, size: document.size, revision: data.revision });
    if (!checked.success) { setError("请检查格式、文件名及大小，单份原件最大 15 MiB"); return; }
    const body = new FormData();
    body.set("file", document);
    body.set("revision", data.revision);
    await refresh(undefined, body);
  }
  const row = data?.rows.find(r => r.product.slug === selected);
  const done = data?.rows.filter(r => r.confirmed).length || 0;
  return <>
    <Button size="small" disabled={disabled} onClick={() => { setOpen(true); setData(undefined); void refresh(); }}>逐款核对原件</Button>
    <Drawer width={1110} open={open} title="商品原件复核" destroyOnHidden onClose={() => { if (!busy) setOpen(false); }}
      extra={<Button disabled={busy} onClick={() => void refresh()}>刷新记录</Button>}>
      {error && <Alert showIcon style={{ marginBottom: 12 }} type="error" message={error} />}
      {busy && !data && <Spin />}
      {data && <Space direction="vertical" size={16} style={{ width: "100%" }}>
        <Alert showIcon type={data.status === "signed" ? "success" : "info"}
          message={labels[data.status] + " · 已确认 " + done + " / " + data.rows.length + " 款"}
          description={data.status === "signed" ? data.signed_by + " 于 " + new Date(data.signed_at!).toLocaleString() + " 签署。请重新建站和验收，签署不会直接上线。" :
            "逐款核对后可关闭面板，下次继续。资料变更后需要重新核对。如发现不符，请先修正档案。"} />
        {data.status === "signed" && <Popconfirm title="撤回本次签署并重新核对全部商品？"
          description="旧记录会保留在历史中。现有线上版本保持不变。"
          onConfirm={() => refresh({ action: "reopen", revision: data.revision })}>
          <Button disabled={busy}>撤回签署并重新核对</Button>
        </Popconfirm>}
        {data.blockers.map(item => <Alert key={item} type="warning" message={item} />)}
        {data.status !== "signed" && data.status !== "legacy" && <Space wrap align="center">
          <input key={data.revision} aria-label="选择补传文件" type="file" accept=".pdf,.txt,.md,.csv,.docx,.xlsx,.jpg,.jpeg,.webp,.png"
            disabled={busy} onChange={e => setDocument(e.target.files?.[0])} />
          <Popconfirm title="补传这份原件并重新核对商品？" description="已有同名文件不会被覆盖。旧候选与核对进度将失效。"
            onConfirm={appendDocument} disabled={busy || !document}>
            <Button disabled={busy || !document}>补传原件</Button>
          </Popconfirm>
          <Typography.Text type="secondary">PDF、Word、Excel、文本或实拍图 · 最大 15 MiB</Typography.Text>
        </Space>}
        {!!data.rows.length && <Select aria-label="选择核对商品" showSearch optionFilterProp="label" style={{ width: "100%" }}
          value={selected} onChange={setSelected} disabled={busy} options={data.rows.map(item => ({ value: item.product.slug,
            label: (item.confirmed ? "已核对" : "待核对") + " · " + (item.product.sku || item.product.slug) + " · " + Object.values(item.product.names)[0] }))} />}
        {row && <ProductCheck key={data.revision + selected} row={row} data={data} endpoint={endpoint} busy={busy} send={refresh} />}
        <Collapse defaultActiveKey={["contact"]} items={[{ key: "contact", label: "正式联络信息与客户背书", children:
          <Space direction="vertical" style={{ width: "100%" }}>
            <div>邮箱 · {data.contact.email || "未提供"}</div>
            <div>电话 · {data.contact.phone || "未提供"}</div>
            {data.contact.whatsapp && <div>WhatsApp · {data.contact.whatsapp}</div>}
            {data.contact.addresses.map((address, i) => <div key={i}>{address.label}（{address.countryCode}） · {Object.values(address.fullAddress).join(" / ")}</div>)}
            {data.contact.socials?.map((social, i) => <div key={i} style={{ overflowWrap: "anywhere" }}>{social.platform} · {social.url}</div>)}
            {data.contact.verifiedSource && <Typography.Text type="secondary">联络信息来源 · {data.contact.verifiedSource}</Typography.Text>}
            {data.partners.map((brand, i) => <div key={i}>{brand.name} · {brand.verifiedSource}</div>)}
            {data.status !== "signed" && <>
              <Checkbox checked={contact} onChange={e => setContact(e.target.checked)}>已核对电话、邮箱、地址与其他联络渠道</Checkbox>
              <Checkbox checked={partners} onChange={e => setPartners(e.target.checked)}>
                {data.partners.length ? "已核实背书及其来源" : "确认无客户背书"}
              </Checkbox>
              <Popconfirm title="确认签署并更新商品的原件位置？"
                description="保留历史记录，旧候选须重新生成。此操作不直接发布站点。"
                onConfirm={() => refresh({ action: "sign", revision: data.revision, contact_checked: true, partners_checked: true })}>
                <Button type="primary" disabled={busy || !contact || !partners || !done || done !== data.rows.length || !!data.blockers.length}>
                  签署原件复核记录
                </Button>
              </Popconfirm>
            </>}
          </Space> }]} />
      </Space>}
    </Drawer>
  </>;
}
