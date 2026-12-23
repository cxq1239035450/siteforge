"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, Button, Card, Form, Image, Input, Modal, Popconfirm, Radio, Space, Table, Tag, Typography } from "antd";
import type { MessageInstance } from "antd/es/message/interface";
import { EyeOutlined, PlusOutlined, SaveOutlined } from "@ant-design/icons";
import type {
  EnterpriseProfile, ProfileAttributeKey, ProfileExtractScope, ProfileFactSaveRequest, ProfileFactSuggestions, ProfileProductRow, ProfileProductSpec, ProfileTextFact,
} from "@siteforge/contracts";
import { extractProfileSuggestions, fetchProfileSuggestions, saveProfileFacts } from "../api";

const ATTRIBUTE_NAMES: Record<ProfileAttributeKey, string> = {
  garment: "品类", color: "颜色", design: "款式特征", collar: "领型", sleeve: "袖型",
};

const SCOPE_OPTIONS: Array<{ value: ProfileExtractScope; label: string }> = [
  { value: "all", label: "公司信息 + 产品（约 2 次调用）" },
  { value: "company", label: "只读公司信息（约 1 次）" },
  { value: "products", label: "只读产品（约 1 次）" },
];

type CompanyKey = "legal_name" | "email" | "phone";
const COMPANY_FIELDS: Array<{ key: CompanyKey; label: string }> = [
  { key: "legal_name", label: "公司全称" },
  { key: "email", label: "联系邮箱" },
  { key: "phone", label: "联系电话" },
];

interface RowDraft {
  zh: string;
  en: string;
  source: string;
  specs: ProfileProductSpec[];
}

type Suggested = ProfileFactSuggestions["products"][number];

/** 站点媒体在后台的预览地址。 */
function mediaUrl(slug: string, path: string) {
  return `/sites/${encodeURIComponent(slug)}/media/${path.replace(/^\/media\//, "")}`;
}

/** 补充事实：AI 读图建议预填，管理员逐条确认、修改或手工填写来源后写入本站档案。 */
export function ProfileFactsPanel({ slug, profile, locked, messageApi, onBusyChange, onSaved }: {
  slug: string;
  profile: EnterpriseProfile;
  locked: boolean;
  messageApi: MessageInstance;
  onBusyChange: (busy: boolean) => void;
  onSaved: () => void;
}) {
  const [suggestions, setSuggestions] = useState<ProfileFactSuggestions | null>(null);
  const [busy, setBusy] = useState<"" | "extract" | "save">("");
  const [scope, setScope] = useState<ProfileExtractScope>("all");
  const [company, setCompany] = useState<Record<CompanyKey, ProfileTextFact>>({
    legal_name: { value: "", source: "" }, email: { value: "", source: "" }, phone: { value: "", source: "" },
  });
  const [rows, setRows] = useState<Record<string, RowDraft>>({});
  const [selected, setSelected] = useState<React.Key[]>([]);
  const [specFor, setSpecFor] = useState<ProfileProductRow | null>(null);
  const [specForm] = Form.useForm<ProfileProductSpec>();

  const suggestedBySlug = useMemo(
    () => new Map((suggestions?.products ?? []).map((p) => [p.slug, p] as const)),
    [suggestions],
  );

  /** 用当前档案与最近一次建议重置表单；已有值的公司字段不被建议覆盖。 */
  const resetDrafts = useCallback((next: ProfileFactSuggestions | null) => {
    const current = { legal_name: profile.company.legal_name, email: profile.company.email, phone: profile.company.phone };
    setCompany(Object.fromEntries(COMPANY_FIELDS.map(({ key }) => {
      const hint = next?.company[key];
      return [key, !current[key] && hint ? { ...hint } : { value: current[key], source: "" }];
    })) as Record<CompanyKey, ProfileTextFact>);
    const bySlug = new Map((next?.products ?? []).map((p) => [p.slug, p] as const));
    setRows(Object.fromEntries(profile.products.map((p) => {
      const hint = bySlug.get(p.slug)?.name;
      return [p.slug, p.name_pending && hint
        ? { zh: hint.zh, en: hint.en, source: hint.source, specs: [] }
        : { zh: p.name_zh, en: p.name_en, source: "", specs: [] }];
    })));
    setSelected(profile.products.filter((p) => bySlug.has(p.slug)).map((p) => p.slug));
  }, [profile]);

  useEffect(() => {
    let alive = true;
    fetchProfileSuggestions(slug)
      .then((next) => { if (alive) { setSuggestions(next); resetDrafts(next); } })
      .catch(() => { if (alive) resetDrafts(null); });
    return () => { alive = false; };
  }, [slug, resetDrafts]);

  /** 调用模型读取原件页面图片生成建议；只读一类时另一类沿用上次建议。 */
  async function extract() {
    setBusy("extract");
    onBusyChange(true);
    try {
      const next = await extractProfileSuggestions(slug, scope);
      setSuggestions(next);
      resetDrafts(next);
      messageApi.success(`读图完成：公司信息 ${Object.keys(next.company).length} 项，产品 ${next.products.length} 款`);
    } catch (err) {
      messageApi.error(err instanceof Error ? err.message : "读图提取失败");
    } finally {
      setBusy("");
      onBusyChange(false);
    }
  }

  /** 汇总变更：公司字段只提交改动过的值，产品只提交勾选行与手工补的参数。 */
  const request = useMemo((): ProfileFactSaveRequest => {
    const current = { legal_name: profile.company.legal_name, email: profile.company.email, phone: profile.company.phone };
    const companyFacts: ProfileFactSaveRequest["company"] = {};
    for (const { key } of COMPANY_FIELDS) {
      const fact = company[key];
      if (fact && fact.value.trim() && fact.value.trim() !== current[key]) companyFacts[key] = { value: fact.value.trim(), source: fact.source.trim() };
    }
    const products: ProfileFactSaveRequest["products"] = [];
    for (const p of profile.products) {
      const draft = rows[p.slug];
      if (!draft) continue;
      const hint = suggestedBySlug.get(p.slug);
      const picked = selected.includes(p.slug);
      const nameChanged = draft.zh.trim() && draft.en.trim() && (draft.zh.trim() !== p.name_zh || draft.en.trim() !== p.name_en || p.name_pending);
      const fact: ProfileFactSaveRequest["products"][number] = { slug: p.slug };
      if (picked && nameChanged) fact.name = { zh: draft.zh.trim(), en: draft.en.trim(), source: draft.source.trim() };
      if (picked && hint?.attributes.length) fact.attributes = hint.attributes;
      if (picked && hint?.photo && !p.photo) fact.photo = { path: hint.photo.path, source: hint.photo.source };
      if (draft.specs.length) fact.specs = draft.specs;
      if (fact.name || fact.attributes || fact.photo || fact.specs) products.push(fact);
    }
    return { company: companyFacts, products };
  }, [company, rows, selected, profile, suggestedBySlug]);

  const pendingCount = Object.keys(request.company).length
    + request.products.reduce((sum, p) => sum + (p.name ? 1 : 0) + (p.attributes?.length ?? 0) + (p.photo ? 1 : 0) + (p.specs?.length ?? 0), 0);
  const missingSource = Object.values(request.company).some((f) => f && f.source.length < 3)
    || request.products.some((p) => p.name && p.name.source.length < 3);

  /** 保存后刷新画像，完整度分数随之更新。 */
  async function save() {
    setBusy("save");
    onBusyChange(true);
    try {
      const result = await saveProfileFacts(slug, request);
      messageApi.success(`已写入 ${result.saved_fields} 项事实，消除 ${result.removed_gaps} 项待补；保存前的档案已备份`);
      onSaved();
    } catch (err) {
      messageApi.error(err instanceof Error ? err.message : "保存失败");
    } finally {
      setBusy("");
      onBusyChange(false);
    }
  }

  /** 把手工填写的参数暂存到对应产品，随“保存”一并提交。 */
  async function addSpec() {
    const values = await specForm.validateFields();
    if (!specFor) return;
    setRows((prev) => ({ ...prev, [specFor.slug]: { ...prev[specFor.slug], specs: [...prev[specFor.slug].specs, values] } }));
    setSpecFor(null);
    specForm.resetFields();
  }

  const disabled = locked || Boolean(busy);
  const updateRow = (slugKey: string, patch: Partial<RowDraft>) => setRows((prev) => ({ ...prev, [slugKey]: { ...prev[slugKey], ...patch } }));

  return (
    <Card
      size="small"
      title="补充事实"
      extra={(
        <Popconfirm
          title="AI 读图提取建议"
          description={(
            <Space direction="vertical" size={6}>
              <span>将调用 Codex 读取本站原件的页面图片（1–5 分钟）。结果需要你确认后才写入档案。</span>
              <Radio.Group aria-label="读图范围" value={scope} onChange={(e) => setScope(e.target.value)}>
                <Space direction="vertical" size={2}>
                  {SCOPE_OPTIONS.map((o) => <Radio key={o.value} value={o.value}>{o.label}</Radio>)}
                </Space>
              </Radio.Group>
            </Space>
          )}
          okText="开始"
          cancelText="取消"
          onConfirm={() => void extract()}
          disabled={disabled}
        >
          <Button size="small" icon={<EyeOutlined />} loading={busy === "extract"} disabled={disabled && busy !== "extract"}>AI 读图提取建议</Button>
        </Popconfirm>
      )}
    >
      <Space direction="vertical" size={12} style={{ width: "100%" }}>
        <div className="muted-text" style={{ fontSize: 12 }}>
          {suggestions
            ? `最近一次读图：${new Date(suggestions.generated_at).toLocaleString()} · ${suggestions.engine} · ${suggestions.calls} 次模型调用${suggestions.scope && suggestions.scope !== "all" ? `（只重读了${suggestions.scope === "company" ? "公司信息" : "产品"}）` : ""} · ${suggestions.actor}`
            : "还没有读图建议。也可以直接手工填写，来源请写成「文件名#页码」。"}
          {" "}带“AI 读图”标记的值来自模型识别，请对照原件核对后再保存。
        </div>
        {suggestions?.warnings.length ? <Alert type="warning" showIcon message={suggestions.warnings.join("；")} /> : null}

        <Typography.Text strong>公司信息</Typography.Text>
        {COMPANY_FIELDS.map(({ key, label }) => {
          const hint = suggestions?.company[key];
          const fact = company[key];
          const fromAi = hint && fact.value === hint.value && fact.source === hint.source;
          return (
            <Space key={key} wrap style={{ width: "100%" }}>
              <span style={{ display: "inline-block", inlineSize: 72 }}>{label}</span>
              <Input aria-label={label} style={{ inlineSize: 280 }} value={fact.value} placeholder="资料中没有则留空"
                onChange={(e) => setCompany((prev) => ({ ...prev, [key]: { ...prev[key], value: e.target.value } }))} disabled={disabled} />
              <Input aria-label={`${label}来源`} style={{ inlineSize: 260 }} value={fact.source} placeholder="来源，如 公司简介.pdf#p29"
                onChange={(e) => setCompany((prev) => ({ ...prev, [key]: { ...prev[key], source: e.target.value } }))} disabled={disabled} />
              {fromAi ? <Tag color="purple">AI 读图</Tag> : null}
              {!hint && suggestions ? <span className="muted-text" style={{ fontSize: 12 }}>读图未找到</span> : null}
            </Space>
          );
        })}

        <Typography.Text strong>产品（勾选后保存名称、外观属性与产品图）</Typography.Text>
        <Table<ProfileProductRow>
          size="small"
          rowKey="slug"
          dataSource={profile.products}
          pagination={{ pageSize: 10, showSizeChanger: false }}
          scroll={{ x: 980 }}
          rowSelection={{ selectedRowKeys: selected, onChange: setSelected, getCheckboxProps: () => ({ disabled }) }}
          columns={[
            { title: "款号", dataIndex: "sku", width: 120 },
            {
              title: "名称（中 / 英）",
              width: 300,
              render: (_, p) => {
                const draft = rows[p.slug];
                const hint: Suggested | undefined = suggestedBySlug.get(p.slug);
                if (!draft) return null;
                return (
                  <Space direction="vertical" size={4} style={{ width: "100%" }}>
                    <Input size="small" aria-label={`${p.sku} 中文名`} value={draft.zh} onChange={(e) => updateRow(p.slug, { zh: e.target.value })} disabled={disabled} />
                    <Input size="small" aria-label={`${p.sku} 英文名`} value={draft.en} onChange={(e) => updateRow(p.slug, { en: e.target.value })} disabled={disabled} />
                    <Space size={4} wrap>
                      {p.name_pending ? <Tag color="orange">当前为占位名</Tag> : <Tag color="green">已确认</Tag>}
                      {hint?.name && draft.zh === hint.name.zh && draft.en === hint.name.en ? <Tag color="purple">AI 读图</Tag> : null}
                    </Space>
                  </Space>
                );
              },
            },
            {
              title: "名称来源",
              width: 200,
              render: (_, p) => rows[p.slug] ? (
                <Input size="small" aria-label={`${p.sku} 名称来源`} value={rows[p.slug].source} placeholder="文件名#页码"
                  onChange={(e) => updateRow(p.slug, { source: e.target.value })} disabled={disabled} />
              ) : null,
            },
            {
              title: "外观属性",
              width: 220,
              render: (_, p) => {
                const hint = suggestedBySlug.get(p.slug);
                return hint?.attributes.length ? (
                  <Space size={[4, 4]} wrap>
                    {hint.attributes.map((a) => <Tag key={a.key} title={a.en}>{ATTRIBUTE_NAMES[a.key]}：{a.zh}</Tag>)}
                  </Space>
                ) : <span className="muted-text">{p.attributes ? `已有 ${p.attributes} 条` : "—"}</span>;
              },
            },
            {
              title: "产品图",
              width: 120,
              render: (_, p) => {
                const path = p.photo ?? suggestedBySlug.get(p.slug)?.photo?.path;
                if (!path) return <span className="muted-text">—</span>;
                return (
                  <Space direction="vertical" size={2}>
                    <Image src={mediaUrl(slug, path)} alt={`${p.sku} 产品图`} width={96} height={48} style={{ objectFit: "cover" }} />
                    <span className="muted-text" style={{ fontSize: 12 }}>{p.photo ? "已有" : "建议"}</span>
                  </Space>
                );
              },
            },
            {
              title: "参数",
              width: 140,
              render: (_, p) => {
                const added = rows[p.slug]?.specs ?? [];
                return (
                  <Space direction="vertical" size={2}>
                    <span className="muted-text" style={{ fontSize: 12 }}>已有 {p.specs} 条{added.length ? ` · 待保存 ${added.length} 条` : ""}</span>
                    <Button size="small" icon={<PlusOutlined />} onClick={() => setSpecFor(p)} disabled={disabled}>补参数</Button>
                  </Space>
                );
              },
            },
          ]}
        />

        <Space wrap>
          <Popconfirm
            title={`保存 ${pendingCount} 项事实？`}
            description="写入本站档案前会自动备份当前版本。前台要等下次“按画像自动建站”后才会更新。"
            okText="保存"
            cancelText="取消"
            onConfirm={() => void save()}
            disabled={disabled || !pendingCount || missingSource}
          >
            <Button type="primary" icon={<SaveOutlined />} loading={busy === "save"} disabled={disabled || !pendingCount || missingSource}>
              保存选中的事实（{pendingCount} 项）
            </Button>
          </Popconfirm>
          {missingSource ? <span className="muted-text" style={{ fontSize: 12, color: "#cf1322" }}>每条事实都要填写来源（文件名#页码）</span> : null}
        </Space>
      </Space>

      <Modal
        title={specFor ? `补参数：${specFor.sku}` : "补参数"}
        open={Boolean(specFor)}
        okText="加入待保存"
        cancelText="取消"
        onOk={() => void addSpec()}
        onCancel={() => { setSpecFor(null); specForm.resetFields(); }}
        destroyOnHidden
      >
        <Form form={specForm} layout="vertical" preserve={false}>
          <Form.Item name="label_zh" label="参数名（中文）" rules={[{ required: true, message: "请填写参数名" }]}><Input placeholder="如 克重" /></Form.Item>
          <Form.Item name="label_en" label="参数名（英文）" rules={[{ required: true, message: "请填写英文参数名" }]}><Input placeholder="如 Fabric weight" /></Form.Item>
          <Form.Item name="value" label="数值" rules={[{ required: true, pattern: /\d/, message: "数值必须含数字" }]}><Input placeholder="如 180" /></Form.Item>
          <Form.Item name="unit" label="单位"><Input placeholder="如 g/m²" /></Form.Item>
          <Form.Item name="source" label="来源" rules={[{ required: true, min: 3, message: "请填写来源（文件名#页码）" }]}><Input placeholder="如 规格书.pdf#p3" /></Form.Item>
        </Form>
      </Modal>
    </Card>
  );
}
