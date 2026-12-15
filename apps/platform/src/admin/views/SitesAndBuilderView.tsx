"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Col,
  Descriptions,
  Drawer,
  Empty,
  Form,
  Input,
  Modal,
  Popconfirm,
  Result,
  Row,
  Select,
  Space,
  Steps,
  Table,
  Tag,
  message,
} from "antd";
import type { TableProps } from "antd";
import {
  BlockOutlined,
  EyeOutlined,
  PlusOutlined,
  SearchOutlined,
  SyncOutlined,
} from "@ant-design/icons";
import type {
  BlueprintClonePreview,
  CreateSiteFromDossierInput,
  SessionProfile,
  TenantSiteItem,
} from "@siteforge/contracts";
import { parseSpecTable } from "@siteforge/ingestor/src/spec-table";
import {
  cloneReferenceBlueprint,
  createSite,
  ejectSiteRepo,
  fetchSites,
  setSelectedSiteSlug,
} from "../api";
import "./intake.css";

interface SitesAndBuilderViewProps {
  session: SessionProfile;
  onSiteChanged: () => void;
  onNavigate: (menuKey: string) => void;
}

const languages = [
  { label: "英语 (EN)", value: "en" },
  { label: "简体中文 (ZH)", value: "zh" },
  { label: "越南语 (VI)", value: "vi" },
];
const steps = ["企业资料", "产品证据", "参考与核对", "生成结果"].map((title) => ({
  title,
}));
const stepFields: (keyof CreateSiteFromDossierInput)[][] = [
  [
    "slug",
    "domain",
    "brand_en",
    "brand_zh",
    "legal_name",
    "contact_email",
    "contact_phone",
    "address_en",
    "address_zh",
    "locales",
    "default_locale",
  ],
  [
    "initial_product_name_en",
    "initial_product_name_zh",
    "initial_product_sku",
    "certifications",
    "initial_specs_markdown",
  ],
  ["reference_url"],
];
const blockNames: Record<string, string> = {
  HeroMetricsBlock: "首屏与量化指标",
  CategoryMatrixBlock: "产品分类矩阵",
  ProductSpecTableBlock: "规格参数表",
  ComparisonMatrixBlock: "型号对比矩阵",
  FactoryProofGalleryBlock: "工厂实力与资质",
  BuyerFaqAccordionBlock: "买家常见问题",
  RfqInquiryFormBlock: "工程询盘表单",
};

/** 显示从参考网址实际识别到的配色与标准区块概览。 */
function ReferenceSummary({ preview }: { preview: BlueprintClonePreview }) {
  const { designTokens } = preview.blueprint;
  return (
    <Card size="small" title="参考页结构与主题提取结果" className="sf-intake-subcard">
      <p className="muted-text">来源 {preview.source_url} · {preview.extraction_mode} · {new Date(preview.collected_at).toLocaleString("zh-CN")}</p>
      <Space wrap size={8}>
        <span className="sf-swatch-pill">
          <span
            className="sf-swatch-dot"
            style={{ background: designTokens.primaryColor }}
          />
          主色 {designTokens.primaryColor}
        </span>
        <span className="sf-swatch-pill">
          <span
            className="sf-swatch-dot"
            style={{ background: designTokens.accentColor }}
          />
          强调色 {designTokens.accentColor}
        </span>
      </Space>
      <p className="muted-text" style={{ fontSize: 12.5, margin: "10px 0" }}>
        未声明主题色时回退至默认企业配色；识别出的区块仅用于布局排序，正文事实严格取自企业档案。
      </p>
      <Space wrap size={[6, 6]}>
        {preview.matched_blocks.length === 0 ? (
          <Tag>未命中标准区块 · 使用默认工业站布局</Tag>
        ) : (
          preview.matched_blocks.map((key) => (
            <Tag key={key} color="geekblue">
              {blockNames[key] ?? key}
            </Tag>
          ))
        )}
      </Space>
      {preview.unmatched_sections.length > 0 && (
        <p className="muted-text" style={{ fontSize: 12.5, margin: "10px 0 0" }}>
          待人工评估的自定义段落：
          {preview.unmatched_sections
            .map((section) => section.heading)
            .join("、")}
        </p>
      )}
    </Card>
  );
}

/** 核对企业、参数与参考页，生成后进入当前站点的检查工作区。 */
export function SitesAndBuilderView({
  session,
  onSiteChanged,
  onNavigate,
}: SitesAndBuilderViewProps) {
  const isAdmin = session.role === "admin";
  const [form] = Form.useForm<CreateSiteFromDossierInput>();
  const [messageApi, contextHolder] = message.useMessage();
  const [sites, setSites] = useState<TenantSiteItem[]>([]);
  const [keyword, setKeyword] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [ejectingSlug, setEjectingSlug] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [created, setCreated] = useState<TenantSiteItem | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [reference, setReference] = useState("");
  const [cloning, setCloning] = useState(false);
  const [preview, setPreview] = useState<BlueprintClonePreview | null>(null);
  const locales = Form.useWatch("locales", form) ?? [];
  const specsText = Form.useWatch("initial_specs_markdown", form) ?? "";
  const inlineUrl = Form.useWatch("reference_url", form) ?? "";
  const specs = useMemo(
    () => parseSpecTable(specsText, "admin-dossier-intake.md"),
    [specsText]
  );
  const values = createOpen ? form.getFieldsValue() : null;

  /** 加载当前账号有权访问的站点。 */
  const loadSites = async () => {
    try {
      setLoading(true);
      setSites(await fetchSites());
    } catch (err) {
      messageApi.error(
        err instanceof Error ? err.message : "读取站点列表失败"
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadSites();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filteredSites = sites.filter((site) =>
    [site.name, site.slug, site.domain]
      .join(" ")
      .toLowerCase()
      .includes(keyword.trim().toLowerCase())
  );

  /** 在切换工作区前同步当前站点。 */
  const visit = (slug: string, key: string) => {
    setSelectedSiteSlug(slug);
    onNavigate(key);
  };

  /** 关窗保留未提交的内容，已完成的向导下次从空白资料开始。 */
  const closeBuilder = () => {
    if (saving) return;
    setCreateOpen(false);
    if (created) {
      form.resetFields();
      setStep(0);
      setCreated(null);
      setPreview(null);
    }
  };

  /** 分步校验，只有在核对预览后才提交。 */
  const advance = async () => {
    try {
      await form.validateFields(stepFields[step]);
      if (step < 2) {
        setStep(step + 1);
        return;
      }
      setSaving(true);
      const result = await createSite(form.getFieldsValue());
      setCreated(result);
      setStep(3);
      setKeyword("");
      setSites((prev) => [
        result,
        ...prev.filter((site) => site.slug !== result.slug),
      ]);
      setSelectedSiteSlug(result.slug);
      onSiteChanged();
    } catch (err) {
      if (err instanceof Error) messageApi.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  /** 按 SHA-256 指纹增量同步工作区内的双态独立站工程，自动保护人工定制文件。 */
  const handleEject = async (slug: string) => {
    try {
      setEjectingSlug(slug);
      const res = await ejectSiteRepo(slug);
      const customNote =
        res.skipped_customized_files.length > 0
          ? `，已保护跳过 ${res.skipped_customized_files.length} 个定制文件`
          : "";
      messageApi.success(
        `已同步双态独立站（更新 ${res.updated_files.length} 个文件${customNote}）`
      );
      await loadSites();
    } catch (err) {
      messageApi.error(err instanceof Error ? err.message : "同步独立站失败");
    } finally {
      setEjectingSlug("");
    }
  };

  /** 仅在明确请求分析时抓取参考页。 */
  const analyze = async (url: string) => {
    if (!/^https?:\/\//i.test(url.trim())) {
      messageApi.warning("请填写完整的 HTTP 或 HTTPS 网址");
      return;
    }
    setPreview(null);
    setCloning(true);
    try {
      setPreview(await cloneReferenceBlueprint(url.trim()));
    } catch (err) {
      messageApi.error(err instanceof Error ? err.message : "参考页读取失败");
    } finally {
      setCloning(false);
    }
  };

  const columns: TableProps<TenantSiteItem>["columns"] = [
    {
      title: "企业与独立工作区",
      render: (_, item) => (
        <div className="sf-intake-identity">
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <strong style={{ color: "#0f172a" }}>{item.name}</strong>
            <span className="mono-chip">
              {item.workspace_dir ?? `workspaces/${item.slug}`}/&#123;dossier,site&#125;
            </span>
          </div>
          <div className="muted-text" style={{ fontSize: 12, marginTop: 3 }}>
            {item.domain}
          </div>
        </div>
      ),
    },
    {
      title: "多语言路由",
      width: 165,
      render: (_, item) => (
        <Space size={4} wrap>
          {item.locales.map((l) => (
            <Tag
              key={l}
              color={l === item.default_locale ? "geekblue" : undefined}
              style={{ marginInlineEnd: 0 }}
            >
              /{l.toUpperCase()}
            </Tag>
          ))}
        </Space>
      ),
    },
    {
      title: "编译内容",
      width: 145,
      render: (_, item) => (
        <span style={{ fontVariantNumeric: "tabular-nums" }}>
          <strong>{item.products_count}</strong> 款产品 ·{" "}
          <strong>{item.pages_count}</strong> 页
        </span>
      ),
    },
    {
      title: "独立站双态内核",
      width: 170,
      render: (_, item) =>
        item.delivery_mode !== "fleet-hosted" ? (
          <Space size={4} wrap>
            <Tag color="success" style={{ marginInlineEnd: 0 }}>
              双态独立站就绪
            </Tag>
            {(item.customized_files_count ?? 0) > 0 ? (
              <Tag color="warning" style={{ marginInlineEnd: 0 }}>
                {item.customized_files_count} 项定制受保护
              </Tag>
            ) : null}
          </Space>
        ) : item.pages_count > 0 ? (
          <Tag color="geekblue" style={{ marginInlineEnd: 0 }}>
            集群托管中
          </Tag>
        ) : (
          <Tag style={{ marginInlineEnd: 0 }}>待编译</Tag>
        ),
    },
    {
      title: "管理操作",
      width: isAdmin ? 320 : 240,
      render: (_, item) => (
        <Space size={6} wrap>
          <Button
            size="small"
            icon={<EyeOutlined />}
            href={item.preview_url}
            target="_blank"
            rel="noopener noreferrer"
            disabled={!item.pages_count}
          >
            预览
          </Button>
          <Button
            size="small"
            onClick={() => visit(item.slug, "products")}
          >
            产品档案
          </Button>
          <Button
            size="small"
            onClick={() => visit(item.slug, "seo-geo")}
          >
            SEO / GEO
          </Button>
          {isAdmin && (
            <Popconfirm
              title="按哈希清单增量同步独立站"
              description={
                "同步最新母版与 site.json 至 workspaces/" +
                item.slug +
                "/site；已人工定制的模板文件将被自动保护不覆盖。"
              }
              onConfirm={() => handleEject(item.slug)}
              okText="增量同步"
              cancelText="取消"
            >
              <Button
                size="small"
                icon={<SyncOutlined />}
                disabled={!!ejectingSlug}
                loading={ejectingSlug === item.slug}
              >
                同步母版
              </Button>
            </Popconfirm>
          )}
        </Space>
      ),
    },
  ];

  return (
    <div>
      {contextHolder}
      <div className="page-heading">
        <div>
          <h1>{isAdmin ? "站点与建站工坊" : "我的网站"}</h1>
          <p>
            {isAdmin
              ? "录入核验后的企业档案与产品参数表，结合参考站蓝图编译多语言 SSR 独立站，或一键剥离独立工程仓库。"
              : "预览已授权的独立站前台，核对在册产品技术参数并进入 SEO / GEO 诊断工作区。"}
          </p>
        </div>
        {isAdmin && (
          <Space wrap>
            <Button
              icon={<BlockOutlined />}
              onClick={() => setDrawerOpen(true)}
            >
              参考页逆向分析
            </Button>
            <Button
              type="primary"
              icon={<PlusOutlined />}
              onClick={() => setCreateOpen(true)}
            >
              新建自动化站点
            </Button>
          </Space>
        )}
      </div>

      <Card className="panel-card sf-intake-card">
        <div className="sf-toolbar">
          <div className="sf-toolbar-title">
            <span>{isAdmin ? "已注册企业独立站" : "已分配企业独立站"}</span>
            <span className="sf-count-pill">{filteredSites.length}</span>
          </div>
          <search>
            <Input
              allowClear
              aria-label="搜索站点"
              prefix={<SearchOutlined style={{ color: "#94a3b8" }} />}
              placeholder="搜索企业、标识或域名"
              style={{ width: 280 }}
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
            />
          </search>
        </div>

        <Table<TenantSiteItem>
          rowKey="slug"
          loading={loading}
          columns={columns}
          dataSource={filteredSites}
          scroll={{ x: isAdmin ? 960 : 830 }}
          pagination={{ pageSize: 10, hideOnSinglePage: true }}
          locale={{
            emptyText: (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={
                  keyword
                    ? "未找到匹配的站点"
                    : isAdmin
                      ? "暂无站点，请点击右上角新建自动化站点"
                      : "当前账号尚未分配站点"
                }
              />
            ),
          }}
        />
      </Card>

      {isAdmin && (
        <Modal
          title="新建多语种企业独立站"
          open={createOpen}
          onCancel={closeBuilder}
          width={820}
          keyboard={!saving}
          maskClosable={false}
          closable={!saving}
          forceRender
          className="sf-intake-modal"
          footer={
            created ? (
              <Button onClick={closeBuilder}>返回站点列表</Button>
            ) : (
              <Space>
                <Button
                  disabled={saving}
                  onClick={step === 0 ? closeBuilder : () => setStep(step - 1)}
                >
                  {step === 0 ? "取消" : "上一步"}
                </Button>
                <Button
                  type="primary"
                  loading={saving}
                  disabled={cloning}
                  onClick={advance}
                >
                  {["下一步：录入产品证据", "下一步：参考与核对", "编译并开通站点"][step]}
                </Button>
              </Space>
            )
          }
        >
          <Steps
            size="small"
            current={step}
            items={steps}
            responsive={false}
            className="sf-intake-steps"
          />
          <Form<CreateSiteFromDossierInput>
            form={form}
            layout="vertical"
            disabled={saving}
            requiredMark="optional"
            initialValues={{
              locales: ["en", "zh"],
              default_locale: "en",
              certifications: [],
            }}
          >
            <div hidden={step !== 0}>
              <div className="sf-intake-section-title">站点路由与品牌主体</div>
              <Row gutter={16}>
                <Col xs={24} sm={10}>
                  <Form.Item
                    name="slug"
                    label="站点唯一标识 (Slug)"
                    normalize={trimInput}
                    rules={[
                      {
                        required: true,
                        pattern: /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
                        message: "输入小写字母或数字，单词之间可用连字符",
                      },
                    ]}
                  >
                    <Input placeholder="如 acme-machinery" />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={14}>
                  <Form.Item
                    name="domain"
                    label="正式部署域名"
                    normalize={trimInput}
                    rules={[
                      {
                        required: true,
                        type: "url",
                        pattern: /^https?:\/\/[^/?#]+\/?$/i,
                        message: "请填写含协议的域名，无需页面路径",
                      },
                    ]}
                  >
                    <Input placeholder="https://example-automation.com" />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={7}>
                  <Form.Item
                    label="英文品牌名"
                    name="brand_en"
                    rules={requiredText(2)}
                  >
                    <Input placeholder="如 Acme Robotics" />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={7}>
                  <Form.Item
                    label="中文品牌名"
                    name="brand_zh"
                    rules={requiredText(2)}
                  >
                    <Input placeholder="如 艾克姆智能" />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={10}>
                  <Form.Item
                    label="企业法定全称"
                    name="legal_name"
                    rules={requiredText(2)}
                  >
                    <Input placeholder="营业执照登记全称" />
                  </Form.Item>
                </Col>
              </Row>

              <div className="sf-intake-section-title">全球联络方式与多语言目录</div>
              <Row gutter={16}>
                <Col xs={24} sm={12}>
                  <Form.Item
                    label="工程询盘接收邮箱"
                    name="contact_email"
                    normalize={trimInput}
                    rules={[
                      { required: true, type: "email", message: "请输入有效邮箱" },
                    ]}
                  >
                    <Input placeholder="sales@example.com" />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12}>
                  <Form.Item
                    label="联系电话 / WhatsApp"
                    name="contact_phone"
                    rules={requiredText(5)}
                  >
                    <Input placeholder="+86 755 0000 0000" />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12}>
                  <Form.Item
                    label="英文工厂地址"
                    name="address_en"
                    rules={requiredText(4)}
                  >
                    <Input />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={12}>
                  <Form.Item
                    label="中文工厂地址"
                    name="address_zh"
                    rules={requiredText(4)}
                  >
                    <Input />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={16}>
                  <Form.Item
                    label="开通语言目录"
                    name="locales"
                    rules={[{ required: true, message: "至少选择一种语言" }]}
                  >
                    <Checkbox.Group
                      options={languages}
                      onChange={(selected) => {
                        if (
                          !selected.includes(
                            form.getFieldValue("default_locale")
                          )
                        ) {
                          form.setFieldValue("default_locale", selected[0]);
                        }
                      }}
                    />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={8}>
                  <Form.Item
                    label="x-default 默认语言"
                    name="default_locale"
                    rules={[{ required: true, message: "请选择默认语言" }]}
                  >
                    <Select
                      options={languages.filter((option) =>
                        locales.includes(option.value)
                      )}
                    />
                  </Form.Item>
                </Col>
              </Row>
              {locales.includes("vi") && (
                <Alert
                  type="warning"
                  showIcon
                  message="越南语页面中的部分基础字段将先回退英文展示，建议在建站完成后复核本地化译文。"
                />
              )}
            </div>

            <div hidden={step !== 1}>
              <div className="sf-intake-section-title">核心产品与认证资质</div>
              <Row gutter={16}>
                <Col xs={24} sm={9}>
                  <Form.Item
                    label="英文产品名称"
                    name="initial_product_name_en"
                    rules={requiredText(2)}
                  >
                    <Input placeholder="4-Station CNC Polishing Machine" />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={9}>
                  <Form.Item
                    label="中文产品名称"
                    name="initial_product_name_zh"
                    rules={requiredText(2)}
                  >
                    <Input placeholder="四工位数控抛光机" />
                  </Form.Item>
                </Col>
                <Col xs={24} sm={6}>
                  <Form.Item
                    label="型号 / SKU"
                    name="initial_product_sku"
                    rules={requiredText(2)}
                  >
                    <Input placeholder="AP-400" />
                  </Form.Item>
                </Col>
              </Row>
              <Form.Item
                label="国际认证与管理体系"
                name="certifications"
                extra="仅录入有证书原件支撑的认证（如 ISO 9001:2015、CE Machinery），按回车逐条添加。"
              >
                <Select
                  mode="tags"
                  placeholder="无认证资料时留空"
                  open={false}
                />
              </Form.Item>

              <div className="sf-intake-section-title">可溯源技术参数表</div>
              <Form.Item
                name="initial_specs_markdown"
                label="参数明细与资料出处"
                extra="每行一项，按「参数名 | 数值 | 单位 | 资料来源」填写；未填来源时自动绑定本次录入行号。"
                rules={[
                  {
                    required: true,
                    validator: async (_, text: string) => {
                      const parsed = parseSpecTable(
                        text || "",
                        "admin-dossier-intake.md"
                      );
                      if (!parsed.rows.length) {
                        throw new Error(
                          "请填写至少一行有效的参数名和数值，数值中需包含数字"
                        );
                      }
                      if (parsed.skipped.length) {
                        throw new Error(
                          "请检查第 " +
                            parsed.skipped.join("、") +
                            " 行的列数、参数名和数值"
                        );
                      }
                      if (
                        new Set(parsed.rows.map((row) => row.key)).size !==
                        parsed.rows.length
                      ) {
                        throw new Error("存在重名参数，请区分不同规格或工况");
                      }
                    },
                  },
                ]}
              >
                <Input.TextArea
                  rows={4}
                  placeholder="| 重复定位精度 | ±0.02 | mm | 检验报告.pdf#p8 |"
                />
              </Form.Item>
              {specs.rows.length > 0 && (
                <Table
                  size="small"
                  rowKey="id"
                  pagination={false}
                  scroll={{ x: 510, y: 170 }}
                  dataSource={specs.rows.map((row, index) => ({
                    ...row,
                    id: index,
                  }))}
                  columns={[
                    { title: "技术参数", dataIndex: "label" },
                    {
                      title: "核验数值",
                      render: (_, row) => (
                        <span className="sf-spec-value">
                          {[row.value, row.unit].filter(Boolean).join(" ")}
                        </span>
                      ),
                    },
                    { title: "溯源锚点", dataIndex: "verifiedSource" },
                  ]}
                />
              )}
            </div>

            <div hidden={step !== 2}>
              <Form.Item
                name="reference_url"
                label="参考对标网站（选填）"
                normalize={trimInput}
                extra="输入对标独立站网址可逆向提取主题色与区块顺序；留空则采用内置工业 B2B 标准蓝图。"
                rules={[
                  {
                    type: "url",
                    pattern: /^https?:\/\//i,
                    message: "请输入完整的 HTTP 或 HTTPS 网址",
                  },
                ]}
              >
                <Input
                  allowClear
                  placeholder="https://reference-industrial.example.com"
                  disabled={saving || cloning}
                />
              </Form.Item>
              {inlineUrl && (
                <Button
                  loading={cloning}
                  style={{ marginBottom: 14 }}
                  onClick={() => analyze(inlineUrl)}
                >
                  提取参考站配色与区块
                </Button>
              )}
              {preview?.source_url === inlineUrl && preview && (
                <ReferenceSummary preview={preview} />
              )}
              <Descriptions
                title="编译前档案核对"
                bordered
                size="small"
                column={1}
                style={{ marginTop: 14 }}
              >
                <Descriptions.Item label="企业主体">
                  {values?.legal_name} · <code>{values?.domain}</code>
                </Descriptions.Item>
                <Descriptions.Item label="多语种路由">
                  {locales.map((l) => `/${l}`).join(" · ")}（默认 /
                  {values?.default_locale}）
                </Descriptions.Item>
                <Descriptions.Item label="首发产品">
                  {values?.initial_product_name_zh} ·{" "}
                  <span className="mono-chip">
                    {values?.initial_product_sku}
                  </span>
                </Descriptions.Item>
                <Descriptions.Item label="事实依据">
                  {specs.rows.length} 项量化参数 ·{" "}
                  {values?.certifications?.length ?? 0} 项资质认证
                </Descriptions.Item>
                <Descriptions.Item label="询盘通道">
                  {values?.contact_email} · {values?.contact_phone}
                </Descriptions.Item>
              </Descriptions>
              <p className="muted-text" style={{ fontSize: 12.5, marginTop: 12 }}>
                编译后立即注册至当前多租户 SSR 集群并生成双向 Hreflang Sitemap；正式域名 DNS 解析可后续单独切换。
              </p>
            </div>
          </Form>

          {created && (
            <Result
              status="success"
              title={`${created.name} 已编译生成`}
              subTitle={`已生成工作区 workspaces/${created.slug}/（含 dossier/ 企业资料与 site/ 双态裁剪独立站，共 ${created.pages_count} 个预编译页面），可随时拷至任意外部服务独立运行。`}
              extra={[
                <Button
                  key="preview"
                  href={created.preview_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  icon={<EyeOutlined />}
                >
                  打开前台预览
                </Button>,
                <Button
                  key="check"
                  type="primary"
                  onClick={() => visit(created.slug, "seo-geo")}
                >
                  进入 SEO / GEO 审计
                </Button>,
              ]}
            />
          )}
        </Modal>
      )}

      {isAdmin && (
        <Drawer
          title="参考站蓝图逆向分析"
          width={520}
          open={drawerOpen}
          onClose={() => setDrawerOpen(false)}
        >
          <p className="muted-text" style={{ marginTop: 0 }}>
            输入任意公开独立站页面 URL，自动解析其视觉主题色与可映射的标准业务区块结构。
          </p>
          <Space.Compact style={{ width: "100%", marginBottom: 18 }}>
            <Input
              placeholder="https://example.com"
              value={reference}
              disabled={cloning}
              onChange={(event) => setReference(event.target.value)}
            />
            <Button
              type="primary"
              loading={cloning}
              onClick={() => analyze(reference)}
            >
              开始分析
            </Button>
          </Space.Compact>
          {preview && preview.source_url === reference.trim() && (
            <Space direction="vertical" style={{ width: "100%" }} size={16}>
              <ReferenceSummary preview={preview} />
              <Button
                type="primary"
                ghost
                onClick={() => {
                  form.setFieldValue("reference_url", reference.trim());
                  setDrawerOpen(false);
                  setCreateOpen(true);
                }}
              >
                将该参考网址带入新建站点向导
              </Button>
            </Space>
          )}
        </Drawer>
      )}
    </div>
  );
}

/** 清理网址与站点标识首尾的空格。 */
function trimInput(value: string) {
  return value?.trim();
}

/** 根据档案契约检查必填文本的有效长度。 */
function requiredText(min: number) {
  return [
    {
      required: true,
      min,
      transform: trimInput,
      message: "请填写至少 " + min + " 个字符",
    },
  ];
}
