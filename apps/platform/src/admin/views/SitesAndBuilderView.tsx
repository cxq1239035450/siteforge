"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Col,
  Collapse,
  ColorPicker,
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
  Typography,
  Upload,
  message,
} from "antd";
import {
  MATERIAL_BATCH_MIB, MATERIAL_DOCUMENTS_MIB, MATERIAL_FILE_MIB, MATERIAL_FILES, materialUploadSizeError,
} from "../../lib/material-upload-limits";
import type { FormRule, TableProps, UploadFile, UploadProps } from "antd";
import {
  BlockOutlined,
  DownloadOutlined,
  EyeOutlined,
  FileSearchOutlined,
  InboxOutlined,
  PlusOutlined,
  SearchOutlined,
  SyncOutlined,
} from "@ant-design/icons";
import type {
  BlueprintClonePreview,
  CreateSiteFromMaterialsInput,
  MaterialsDraft,
  MaterialsParseResult,
  SessionProfile,
  TemplateSiteItem,
  TenantSiteItem,
} from "@siteforge/contracts";
import {
  MATERIALS_CSV_HEADER,
  MATERIALS_MARKDOWN_TEMPLATE,
} from "@siteforge/ingestor/src/materials-template";
import {
  MaterialsIncompleteError,
  buildDossierFromMaterials,
} from "@siteforge/ingestor/src/materials";
import {
  cloneReferenceBlueprint,
  createSiteFromMaterials,
  ejectSiteRepo,
  fetchSiteSupplement,
  fetchSites,
  fetchTemplateSites,
  parseMaterials,
  setSelectedSiteSlug,
} from "../api";
import { MaterialsReview } from "./MaterialsReview";
import { BuildRunTimeline } from "./BuildRunTimeline";
import {
  ReferenceStylePreview,
  effectiveTokens,
  type DesignOverrides,
} from "./ReferenceStylePreview";
import "./intake.css";
import "./templates.css";

interface SitesAndBuilderViewProps {
  session: SessionProfile;
  onSiteChanged: () => void;
  onNavigate: (menuKey: string) => void;
  initialReferenceUrl?: string;
  onConsumeInitialReferenceUrl?: () => void;
}

type SiteLocale = CreateSiteFromMaterialsInput["locales"][number];

interface BuilderFormValues {
  slug: string;
  domain: string;
  locales: SiteLocale[];
  default_locale: SiteLocale;
  brand_en?: string;
  brand_zh?: string;
  legal_name?: string;
  contact_email?: string;
  contact_phone?: string;
  address_en?: string;
  address_zh?: string;
  country_code?: string;
  reference_url?: string;
}

interface ParsedMaterials {
  result: MaterialsParseResult;
  signature: string;
}

const languages: { label: string; value: SiteLocale }[] = [
  { label: "英语 (EN)", value: "en" },
  { label: "简体中文 (ZH)", value: "zh" },
  { label: "越南语 (VI)", value: "vi" },
];
const steps = ["站点信息", "公司资料", "模板站点", "核对并生成"].map((title) => ({
  title,
}));
const stepFields: (keyof BuilderFormValues)[][] = [
  ["slug", "domain", "locales", "default_locale"],
  [
    "brand_en",
    "brand_zh",
    "legal_name",
    "contact_email",
    "contact_phone",
    "address_en",
    "address_zh",
    "country_code",
  ],
  ["reference_url"],
];
const nextLabels = [
  "下一步：公司资料",
  "下一步：模板站点",
  "下一步：核对",
  "生成站点",
];

const ACCEPTED_EXTENSIONS = [".zip", ".md", ".markdown", ".txt", ".csv", ".json", ".pdf", ".docx"];
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

/** 核对企业、参数与参考页，生成后进入当前站点的检查工作区。 */
export function SitesAndBuilderView({
  session,
  onSiteChanged,
  onNavigate,
  initialReferenceUrl,
  onConsumeInitialReferenceUrl,
}: SitesAndBuilderViewProps) {
  const isAdmin = session.role === "admin";
  const [form] = Form.useForm<BuilderFormValues>();
  const [messageApi, contextHolder] = message.useMessage();
  const [sites, setSites] = useState<TenantSiteItem[]>([]);
  const [keyword, setKeyword] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [ejectingSlug, setEjectingSlug] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [created, setCreated] = useState<TenantSiteItem | null>(null);
  const [submitError, setSubmitError] = useState("");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [buildRunSlug, setBuildRunSlug] = useState<string | null>(null);
  const [reference, setReference] = useState("");
  const [cloning, setCloning] = useState(false);
  const [preview, setPreview] = useState<BlueprintClonePreview | null>(null);
  const [fileList, setFileList] = useState<UploadFile[]>([]);
  const [manualText, setManualText] = useState("");
  const [parsing, setParsing] = useState(false);
  const [parsed, setParsed] = useState<ParsedMaterials | null>(null);
  const [overrides, setOverrides] = useState<DesignOverrides>({});
  const [templateSites, setTemplateSites] = useState<TemplateSiteItem[]>([]);
  const locales = Form.useWatch("locales", form) ?? [];
  const defaultLocale = Form.useWatch("default_locale", form);
  const watchedFacts = Form.useWatch((all: BuilderFormValues) => all, {
    form,
    preserve: true,
  });
  const inlineUrl = (Form.useWatch("reference_url", form) ?? "").trim();
  const busy = saving || parsing || cloning;

  const signature = useMemo(
    () =>
      fileList.map((file) => `${file.uid}:${file.size ?? 0}`).join("|") +
      "#" +
      manualText.trim(),
    [fileList, manualText]
  );
  const materialsStale = !!parsed && parsed.signature !== signature;
  const draft = parsed?.result.draft ?? null;
  const pendingPreview =
    draft && !materialsStale
      ? previewPendingFacts(mergeFacts(draft, watchedFacts ?? {}), locales, defaultLocale)
      : null;
  const materialsBlocker = !parsed
    ? "请先上传资料或粘贴文本，然后点击「解析资料」。"
    : materialsStale
      ? "资料已变更，请重新解析后再继续。"
      : (pendingPreview?.blocker ?? "");
  const pendingFacts = pendingPreview?.pending ?? [];
  const wizardPreview =
    preview && inlineUrl && preview.source_url === inlineUrl ? preview : null;
  const values: BuilderFormValues | null =
    createOpen && step === 3 ? form.getFieldsValue(true) : null;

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
    if (isAdmin) {
      fetchTemplateSites()
        .then((res) => setTemplateSites(res.sites))
        .catch(() => {
          // 模板站快速选择为辅助能力，加载失败不阻断手动输入网址。
        });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!isAdmin || !initialReferenceUrl) return;
    if (created) {
      form.resetFields();
      setStep(0);
      setCreated(null);
      setPreview(null);
      setFileList([]);
      setManualText("");
      setParsed(null);
      setOverrides({});
      setSubmitError("");
    }
    form.setFieldValue("reference_url", initialReferenceUrl);
    setCreateOpen(true);
    messageApi.info(`已带入模板站：${initialReferenceUrl}`);
    onConsumeInitialReferenceUrl?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialReferenceUrl, isAdmin]);

  const filteredSites = sites.filter((site) =>
    [site.name, site.slug, site.domain]
      .join(" ")
      .toLowerCase()
      .includes(keyword.trim().toLowerCase())
  );

  /** 下载站点建站时生成的待补充资料，交给客户按模板补齐后重新上传。 */
  const downloadSupplement = async (slug: string) => {
    try {
      const payload = await fetchSiteSupplement(slug);
      const url = URL.createObjectURL(
        new Blob([payload.content], { type: "text/markdown;charset=utf-8" })
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = payload.file_name;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      messageApi.error(err instanceof Error ? err.message : "下载待补充资料失败");
    }
  };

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
      setFileList([]);
      setManualText("");
      setParsed(null);
      setOverrides({});
      setSubmitError("");
    }
  };

  /** 选择文件时先在本地检查格式与大小（压缩包按总量上限、单文件按 15 MB），不立即上传。 */
  const beforeUpload: UploadProps["beforeUpload"] = (file) => {
    const name = file.name.toLowerCase();
    if (!ACCEPTED_EXTENSIONS.some((ext) => name.endsWith(ext))) {
      messageApi.warning(`${file.name}：不支持该格式，请把资料文件夹压缩成 .zip，或上传 ${ACCEPTED_EXTENSIONS.slice(1).join(" ")}`);
      return Upload.LIST_IGNORE;
    }
    const sizeError = materialUploadSizeError([file]);
    if (sizeError) {
      messageApi.warning(sizeError);
      return Upload.LIST_IGNORE;
    }
    return false;
  };

  /** 维护待上传文件列表，超出数量或总大小时保留先选的文件。 */
  const changeFiles: UploadProps["onChange"] = ({ fileList: next }) => {
    let kept = next;
    if (kept.length > MATERIAL_FILES) {
      kept = kept.slice(0, MATERIAL_FILES);
      messageApi.warning({ key: "materials-count", content: `最多上传 ${MATERIAL_FILES} 个文件，多出的文件未加入` });
    }
    const withinTotal: UploadFile[] = [];
    for (const file of kept) {
      const error = materialUploadSizeError([...withinTotal, file]);
      if (error) {
        messageApi.warning({ key: "materials-total", content: error + "，多出的文件未加入" });
      } else {
        withinTotal.push(file);
      }
    }
    setFileList(withinTotal);
  };

  /** 上传并解析资料，结果替换之前的草稿并预填必填信息。 */
  const runParse = async () => {
    const files = fileList
      .map((file) => file.originFileObj)
      .filter((file): file is NonNullable<typeof file> => !!file);
    if (!files.length && !manualText.trim()) {
      messageApi.warning("请先选择文件或粘贴资料文本");
      return;
    }
    const sizeError = materialUploadSizeError(files, manualText.trim() ? new TextEncoder().encode(manualText).length : 0);
    if (sizeError) {
      messageApi.warning(sizeError);
      return;
    }
    setParsing(true);
    try {
      const result = await parseMaterials(files, manualText);
      setParsed({ result, signature });
      prefillFacts(result.draft);
      const failed = result.files.filter((file) => file.status === "failed").length;
      messageApi.success(
        `已解析 ${result.draft.products.length} 个产品` +
          (failed ? `，${failed} 个文件解析失败` : "") +
          (result.skipped.length ? `，跳过 ${result.skipped.length} 个文件` : "")
      );
    } catch (err) {
      messageApi.error(err instanceof Error ? err.message : "资料解析失败");
    } finally {
      setParsing(false);
    }
  };

  /** 用资料草稿中识别到的事实覆盖必填信息，未识别的项保留已填写内容。 */
  const prefillFacts = (next: MaterialsDraft) => {
    const address = next.contact.addresses[0];
    const patch: Partial<BuilderFormValues> = {
      brand_en: next.brandName.en,
      brand_zh: next.brandName.zh,
      legal_name: next.legalName,
      contact_email: next.contact.email,
      contact_phone: next.contact.phone,
      address_en: address?.fullAddress.en,
      address_zh: address?.fullAddress.zh,
      country_code: address?.countryCode,
    };
    form.setFieldsValue(
      Object.fromEntries(
        Object.entries(patch).filter(([, value]) => typeof value === "string" && value.trim())
      ) as Partial<BuilderFormValues>
    );
  };

  /** 分步校验，只有在核对页确认后才提交。 */
  const advance = async () => {
    try {
      if (step === 1 && materialsBlocker) {
        messageApi.warning(materialsBlocker);
        return;
      }
      if (step < 3) {
        await form.validateFields(stepFields[step]);
        setStep(step + 1);
        return;
      }
      await submit();
    } catch (err) {
      if (err instanceof Error) messageApi.error(err.message);
    }
  };

  /** 合并人工补全的事实后提交建站请求。 */
  const submit = async () => {
    if (!parsed) return;
    const formValues: BuilderFormValues = form.getFieldsValue(true);
    const design = Object.fromEntries(
      Object.entries(overrides).filter(([, value]) => typeof value === "string" && HEX_COLOR.test(value))
    ) as DesignOverrides;
    const input: CreateSiteFromMaterialsInput = {
      slug: formValues.slug,
      domain: formValues.domain,
      locales: formValues.locales,
      default_locale: formValues.default_locale,
      reference_url: formValues.reference_url?.trim() || undefined,
      upload_id: parsed.result.upload_id,
      materials: mergeFacts(parsed.result.draft, formValues),
      design_overrides: Object.keys(design).length ? design : undefined,
    };
    setSaving(true);
    setSubmitError("");
    try {
      const result = await createSiteFromMaterials(input);
      setCreated(result);
      setStep(4);
      setKeyword("");
      setSites((prev) => [
        result,
        ...prev.filter((site) => site.slug !== result.slug),
      ]);
      setSelectedSiteSlug(result.slug);
      onSiteChanged();
    } catch (err) {
      const text = err instanceof Error ? err.message : "生成失败，请稍后重试";
      setSubmitError(text);
      messageApi.error(text);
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

  /** 仅在明确请求分析时抓取模板站点，新结果会清除之前的颜色微调。 */
  const analyze = async (url: string) => {
    if (!/^https?:\/\//i.test(url.trim())) {
      messageApi.warning("请填写完整的 HTTP 或 HTTPS 网址");
      return;
    }
    setPreview(null);
    setCloning(true);
    try {
      setPreview(await cloneReferenceBlueprint(url.trim()));
      setOverrides({});
    } catch (err) {
      messageApi.error(err instanceof Error ? err.message : "模板站点读取失败");
    } finally {
      setCloning(false);
    }
  };

  /** 记录管理员微调的主色或强调色，清除后恢复模板站点的颜色。 */
  const tuneColor = (key: keyof DesignOverrides, hex: string | undefined) => {
    setOverrides((prev) => {
      const next = { ...prev };
      if (hex && HEX_COLOR.test(hex)) next[key] = hex.toLowerCase();
      else delete next[key];
      return next;
    });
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
              双态预览已生成
            </Tag>
            {item.skill_quality ? (
              <Tag
                color={item.skill_quality.deliverable ? "green" : "warning"}
                title={[...(item.skill_quality.delivery_blockers ?? []), ...item.skill_quality.advisories].join("；")}
                style={{ marginInlineEnd: 0 }}
              >
                {item.skill_quality.deliverable ? "可交付" : "未放行"} {item.skill_quality.total_score}/100
              </Tag>
            ) : null}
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
            danger={item.build_outcome === "blocked"}
            onClick={() => setBuildRunSlug(item.slug)}
          >
            建站过程
          </Button>
          {item.pending_facts?.length ? (
            <Button
              size="small"
              icon={<DownloadOutlined />}
              onClick={() => downloadSupplement(item.slug)}
            >
              待补充 {item.pending_facts.length} 项
            </Button>
          ) : null}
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

  const designTokens = wizardPreview
    ? effectiveTokens(wizardPreview.blueprint.designTokens, overrides)
    : null;
  const faqCount = draft?.products.reduce((sum, p) => sum + p.faqs.length, 0) ?? 0;
  const specCount = draft?.products.reduce((sum, p) => sum + p.specs.length, 0) ?? 0;

  return (
    <div>
      {contextHolder}
      <div className="page-heading">
        <div>
          <h1>{isAdmin ? "站点与建站工坊" : "我的网站"}</h1>
          <p>
            {isAdmin
              ? "上传公司资料并选择一个模板站点：模板提供配色、字体和版式，网站内容全部来自公司资料。"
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
              style={{ width: 280, maxWidth: "100%" }}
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
          title="新建企业独立站"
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
              <Space wrap>
                <Button
                  disabled={busy}
                  onClick={step === 0 ? closeBuilder : () => setStep(step - 1)}
                >
                  {step === 0 ? "取消" : "上一步"}
                </Button>
                <Button
                  type="primary"
                  loading={saving}
                  disabled={parsing || cloning}
                  onClick={advance}
                >
                  {nextLabels[step]}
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
          <Form<BuilderFormValues>
            form={form}
            layout="vertical"
            disabled={saving}
            requiredMark="optional"
            initialValues={{
              locales: ["en", "zh"],
              default_locale: "en",
              country_code: "CN",
            }}
          >
            <div hidden={step !== 0}>
              <div className="sf-intake-section-title">站点地址与语言</div>
              <Row gutter={16}>
                <Col xs={24} sm={10}>
                  <Form.Item
                    name="slug"
                    label="站点标识 (Slug)"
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
                    label="正式域名"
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
                <Col xs={24} sm={16}>
                  <Form.Item
                    label="网站语言"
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
                    label="默认语言 (x-default)"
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
                  message="越南语页面中资料未提供的字段会先用英文显示，建站后请复核译文。"
                />
              )}
            </div>

            <div hidden={step !== 1}>
              <div className="sf-intake-section-title">上传公司资料</div>
              <Upload.Dragger
                multiple
                accept={ACCEPTED_EXTENSIONS.join(",")}
                fileList={fileList}
                beforeUpload={beforeUpload}
                onChange={changeFiles}
                disabled={parsing || saving}
                className="sf-materials-dragger"
              >
                <p className="ant-upload-drag-icon">
                  <InboxOutlined />
                </p>
                <p className="ant-upload-text">点击或拖入资料压缩包（把公司资料文件夹压缩成 .zip）</p>
                <p className="ant-upload-hint">
                  压缩包可包含子文件夹，会解析其中的 Markdown、TXT、CSV、JSON、PDF、Word (.docx)，并自动提取高清产品/车间图片 (.jpg/.png/.webp) 作为站点配图；Excel、PPT 等会跳过并在结果中列出。单个 ZIP 和每批上传总量均不超过 {MATERIAL_BATCH_MIB} MB。解压后单个文件不超过 {MATERIAL_FILE_MIB} MB，累计最多提取 100 MB，一次最多解析 20 个文档。
                </p>
                <p className="ant-upload-hint">
                  也可直接上传单个文件（如待补充资料.md），单个不超过 {MATERIAL_FILE_MIB} MB，普通文件与粘贴文本合计不超过 {MATERIAL_DOCUMENTS_MIB} MB。
                </p>
              </Upload.Dragger>
              <div className="sf-materials-hint">
                <span>
                  CSV 每行一条参数，表头：
                  <code className="mono-chip">{MATERIALS_CSV_HEADER}</code>
                </span>
                <span>PDF 和 Word 需要已配置 AI 抽取（Mastra 或本机 Codex CLI）才能读取。</span>
              </div>

              <Collapse
                size="small"
                className="sf-materials-manual"
                defaultActiveKey={manualText ? ["manual"] : []}
                items={[
                  {
                    key: "manual",
                    label: "手动粘贴资料（Markdown）",
                    children: (
                      <Space direction="vertical" style={{ width: "100%" }} size={8}>
                        <Popconfirm
                          title="用资料模板替换已粘贴的内容？"
                          okText="替换"
                          cancelText="取消"
                          disabled={!manualText.trim()}
                          onConfirm={() => setManualText(MATERIALS_MARKDOWN_TEMPLATE)}
                        >
                          <Button
                            size="small"
                            disabled={parsing || saving}
                            onClick={() => {
                              if (!manualText.trim()) setManualText(MATERIALS_MARKDOWN_TEMPLATE);
                            }}
                          >
                            插入资料模板
                          </Button>
                        </Popconfirm>
                        <Input.TextArea
                          value={manualText}
                          disabled={parsing || saving}
                          onChange={(event) => setManualText(event.target.value)}
                          autoSize={{ minRows: 5, maxRows: 14 }}
                          placeholder="按模板格式填写公司信息、产品与参数；每条参数行尾写明资料来源。"
                          className="sf-materials-textarea"
                        />
                      </Space>
                    ),
                  },
                ]}
              />

              <div className="sf-intake-row" style={{ marginTop: 14 }}>
                <span className="muted-text" style={{ fontSize: 12.5 }}>
                  {parsed
                    ? `草稿有效期至 ${new Date(parsed.result.expires_at).toLocaleString("zh-CN")}，重新解析会替换当前结果。`
                    : "解析只生成草稿，生成站点前不会写入企业档案。"}
                </span>
                <Button
                  type="primary"
                  ghost
                  icon={<FileSearchOutlined />}
                  loading={parsing}
                  disabled={saving || (!fileList.length && !manualText.trim())}
                  onClick={runParse}
                >
                  {parsed ? "重新解析" : "解析资料"}
                </Button>
              </div>

              {parsed && materialsBlocker && (
                <Alert
                  className="sf-intake-alert"
                  type={materialsStale ? "warning" : "error"}
                  showIcon
                  message={materialsBlocker}
                />
              )}
              {parsed && !materialsBlocker && pendingFacts.length > 0 && (
                <Alert
                  className="sf-intake-alert"
                  type="warning"
                  showIcon
                  message={`资料中暂缺 ${pendingFacts.length} 项，可以继续生成：缺失的联系方式将隐藏，保留在线询盘，生成后可下载待补充资料交给客户补齐。`}
                  description={<PendingFactsList items={pendingFacts} />}
                />
              )}

              {parsed && <MaterialsReview result={parsed.result} />}

              <div hidden={!parsed}>
                <div className="sf-intake-section-title">补全公司信息</div>
                <p className="muted-text sf-section-note">
                  已按资料预填，可直接修改，这里的内容会覆盖资料中的对应字段。品牌名称与公司全称至少填一项，其余没有的可以留空，前台仅显示已提供的联系方式。
                </p>
                <Row gutter={16}>
                  <Col xs={24} sm={8}>
                    <Form.Item label="英文品牌" name="brand_en" rules={optionalText(2)}>
                      <Input placeholder="如 Acme Robotics" />
                    </Form.Item>
                  </Col>
                  <Col xs={24} sm={8}>
                    <Form.Item
                      label="中文品牌"
                      name="brand_zh"
                      rules={optionalText(2)}
                    >
                      <Input placeholder="如 艾克姆机器人" />
                    </Form.Item>
                  </Col>
                  <Col xs={24} sm={8}>
                    <Form.Item label="公司全称" name="legal_name" rules={optionalText(2)}>
                      <Input placeholder="营业执照登记全称" />
                    </Form.Item>
                  </Col>
                  <Col xs={24} sm={12}>
                    <Form.Item
                      label="联系邮箱"
                      name="contact_email"
                      normalize={trimInput}
                      rules={[{ type: "email", message: "请输入有效邮箱，或留空待补充" }]}
                    >
                      <Input placeholder="sales@example.com" />
                    </Form.Item>
                  </Col>
                  <Col xs={24} sm={12}>
                    <Form.Item label="联系电话" name="contact_phone" rules={optionalText(5)}>
                      <Input placeholder="+86 755 0000 0000" />
                    </Form.Item>
                  </Col>
                  <Col xs={24} sm={10}>
                    <Form.Item label="英文地址" name="address_en" rules={optionalText(4)}>
                      <Input />
                    </Form.Item>
                  </Col>
                  <Col xs={24} sm={10}>
                    <Form.Item
                      label="中文地址"
                      name="address_zh"
                      rules={optionalText(4)}
                    >
                      <Input />
                    </Form.Item>
                  </Col>
                  <Col xs={24} sm={4}>
                    <Form.Item
                      label="国家代码"
                      name="country_code"
                      normalize={(value: string) => value?.trim().toUpperCase()}
                      rules={[
                        { pattern: /^[A-Z]{2}$/, message: "两位字母，如 CN" },
                      ]}
                    >
                      <Input maxLength={2} placeholder="CN" />
                    </Form.Item>
                  </Col>
                </Row>
              </div>
            </div>

            <div hidden={step !== 2}>
              <Alert
                className="sf-intake-alert"
                type="info"
                showIcon
                message="模板站点只提供配色、字体和区块结构，网站上的文字、产品和参数全部来自公司资料。"
              />
              <Form.Item
                label="模板站点网址（选填）"
                extra={
                  inlineUrl
                    ? "建议先分析，确认配色和版式后再生成。"
                    : "留空将自动唤起建站精修 Skill 按企业行业匹配 WCAG AA 视觉主题预设。"
                }
              >
                <Space.Compact style={{ width: "100%" }}>
                  <Form.Item
                    name="reference_url"
                    noStyle
                    normalize={trimInput}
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
                  <Button
                    loading={cloning}
                    disabled={!inlineUrl || saving}
                    onClick={() => analyze(inlineUrl)}
                  >
                    分析模板站点
                  </Button>
                </Space.Compact>
              </Form.Item>

              {templateSites.length > 0 && (
                <div className="sf-tpl-quick-pick">
                  <div className="sf-tpl-quick-pick-head">
                    <span>从标杆模板站库快速选择（6 大维度 Top 3）</span>
                    <Button
                      size="small"
                      type="link"
                      style={{ paddingInline: 0 }}
                      onClick={() => {
                        setCreateOpen(false);
                        onNavigate("templates");
                      }}
                    >
                      浏览完整模板站库
                    </Button>
                  </div>
                  <div className="sf-tpl-quick-list">
                    {templateSites.map((tpl) => {
                      const active = inlineUrl === tpl.url;
                      return (
                        <button
                          key={tpl.id}
                          type="button"
                          disabled={saving || cloning}
                          className={`sf-tpl-quick-btn ${active ? "is-selected" : ""}`}
                          onClick={() => form.setFieldValue("reference_url", tpl.url)}
                        >
                          <span
                            className="sf-tpl-quick-dot"
                            style={{ background: tpl.design_tokens.primaryColor }}
                          />
                          <span>{tpl.name}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {wizardPreview ? (
                <>
                  <ReferenceStylePreview preview={wizardPreview} overrides={overrides} />
                  <div className="sf-color-tune">
                    <span className="sf-color-tune-label">微调颜色</span>
                    <Space wrap size={12}>
                      <Space size={6}>
                        <ColorPicker
                          disabledAlpha
                          size="small"
                          disabled={saving}
                          value={overrides.primaryColor ?? wizardPreview.blueprint.designTokens.primaryColor}
                          onChangeComplete={(color) => tuneColor("primaryColor", color.toHexString())}
                        />
                        <span>主色</span>
                      </Space>
                      <Space size={6}>
                        <ColorPicker
                          disabledAlpha
                          size="small"
                          disabled={saving}
                          value={overrides.accentColor ?? wizardPreview.blueprint.designTokens.accentColor}
                          onChangeComplete={(color) => tuneColor("accentColor", color.toHexString())}
                        />
                        <span>强调色</span>
                      </Space>
                      {(overrides.primaryColor || overrides.accentColor) && (
                        <Button size="small" type="link" onClick={() => setOverrides({})}>
                          恢复模板颜色
                        </Button>
                      )}
                    </Space>
                  </div>
                </>
              ) : (
                !inlineUrl && (
                  <div className="sf-builtin-note">
                    未填写模板站点时，建站引擎会自动唤起 <code>siteforge-site-designer</code> Skill：按行业自动注入经 WCAG AA 对比度校准的主题色与字体分层，执行双语对齐、多系列分类重组、视觉图版补齐与 100 分质量验收。
                  </div>
                )
              )}
            </div>

            <div hidden={step !== 3}>
              <Descriptions
                title="生成前核对"
                bordered
                size="small"
                column={1}
              >
                <Descriptions.Item label="站点">
                  <span className="mono-chip">{values?.slug}</span> · <code>{values?.domain}</code>
                </Descriptions.Item>
                <Descriptions.Item label="语言">
                  {(values?.locales ?? []).map((l) => `/${l}`).join(" · ")}（默认 /
                  {values?.default_locale}）
                </Descriptions.Item>
                <Descriptions.Item label="公司">
                  {values?.legal_name}
                  <div className="muted-text" style={{ fontSize: 12.5 }}>
                    {[values?.brand_en, values?.brand_zh].filter(Boolean).join(" / ")} ·{" "}
                    {values?.contact_email} · {values?.contact_phone}
                  </div>
                </Descriptions.Item>
                <Descriptions.Item label="产品">
                  {draft?.products.length ?? 0} 个产品 · {specCount} 项参数 · {faqCount} 条 FAQ
                </Descriptions.Item>
                <Descriptions.Item label="优势与认证">
                  {draft?.highlights.length ?? 0} 条核心优势 ·{" "}
                  {draft?.trustSignals.certifications.length ?? 0} 项认证
                </Descriptions.Item>
                <Descriptions.Item label="待补充">
                  {pendingFacts.length ? (
                    <>
                      <Tag color="warning">{pendingFacts.length} 项</Tag>
                      <span className="muted-text" style={{ fontSize: 12.5 }}>
                        缺失联络项仅在后台提示，生成后可下载待补充资料
                      </span>
                      <PendingFactsList items={pendingFacts} />
                    </>
                  ) : (
                    "无"
                  )}
                </Descriptions.Item>
                <Descriptions.Item label="资料来源">
                  {draft?.sources.length ?? 0} 份
                  {draft && draft.sources.length > 0 && (
                    <span className="muted-text" style={{ fontSize: 12.5 }}>
                      （{draft.sources.map((source) => source.name).join("、")}）
                    </span>
                  )}
                </Descriptions.Item>
                <Descriptions.Item label="模板站点">
                  {values?.reference_url ? (
                    <Space direction="vertical" size={6}>
                      <code>{values.reference_url}</code>
                      {designTokens ? (
                        <Space wrap size={6}>
                          {(
                            [
                              ["主色", designTokens.primaryColor],
                              ["强调色", designTokens.accentColor],
                              ["背景", designTokens.surfaceColor],
                              ["文字", designTokens.textColor],
                            ] as const
                          ).map(([label, color]) => (
                            <span className="sf-swatch-pill" key={label}>
                              <span className="sf-swatch-dot" style={{ background: color }} />
                              {label} {color}
                            </span>
                          ))}
                        </Space>
                      ) : (
                        <span className="muted-text" style={{ fontSize: 12.5 }}>
                          尚未分析，将在生成时读取模板站点。
                        </span>
                      )}
                    </Space>
                  ) : (
                    "Skill 自动匹配行业美学预设（100 分精修标准）"
                  )}
                </Descriptions.Item>
              </Descriptions>
              {submitError && (
                <Alert
                  className="sf-intake-alert"
                  type="error"
                  showIcon
                  message="生成失败"
                  description={
                    submitError.includes("请补全")
                      ? `${submitError}。请返回「公司资料」补全后再生成。`
                      : submitError
                  }
                />
              )}
              <p className="muted-text" style={{ fontSize: 12.5, marginTop: 12 }}>
                生成后站点会立即注册到 SSR 集群并生成多语言 Sitemap；正式域名解析可以之后再切换。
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
                ...(created.pending_facts?.length
                  ? [
                      <Button
                        key="supplement"
                        icon={<DownloadOutlined />}
                        onClick={() => downloadSupplement(created.slug)}
                      >
                        下载待补充资料
                      </Button>,
                    ]
                  : []),
                <Button key="build-run" onClick={() => setBuildRunSlug(created.slug)}>
                  查看六类职责建站过程
                </Button>,
                <Button
                  key="check"
                  type="primary"
                  onClick={() => visit(created.slug, "seo-geo")}
                >
                  进入 SEO / GEO 审计
                </Button>,
              ]}
            >
              {created.skill_quality ? (
                <Alert
                  style={{ marginBottom: 12, textAlign: "left" }}
                  type={created.skill_quality.deliverable ? "success" : "warning"}
                  showIcon
                  message={`已自动唤起建站精修 Skill (siteforge-site-designer)：五维验收 ${created.skill_quality.total_score}/${created.skill_quality.max_score} 分 · ${created.skill_quality.grade}`}
                  description={
                    <Space direction="vertical" size={6} style={{ width: "100%", marginTop: 4 }}>
                      <Space wrap size={[6, 6]}>
                        {created.skill_quality.applied_preset ? (
                          <Tag color="geekblue">行业主题: {created.skill_quality.applied_preset}</Tag>
                        ) : null}
                        <Tag color="cyan">
                          视觉素材: {created.skill_quality.real_photos_count} 张原件实拍 ·{" "}
                          {created.skill_quality.generated_visuals_count} 幅定制行业图版
                        </Tag>
                        {created.skill_quality.dimensions.map((dim) => (
                          <Tag
                            key={dim.dimension}
                            color={dim.score === dim.max_score ? "success" : "processing"}
                          >
                            {dim.dimension.split(" (")[0]}: {dim.score}/{dim.max_score}
                          </Tag>
                        ))}
                      </Space>
                      {created.skill_quality.skill_checks?.length ? (
                        <details>
                          <summary>独立站生成检查（{created.skill_quality.skill_checks.length} 项）</summary>
                          {created.skill_quality.skill_checks.map(check => (
                            <div key={check.skill}>
                              {check.label} · {check.checked - check.failed}/{check.checked} 页通过
                              {check.failed > 0 ? `，请检查 ${check.examples.join("、")}` : ""}
                            </div>
                          ))}
                        </details>
                      ) : null}
                      {created.skill_quality.delivery_blockers?.map((issue) => (
                        <Typography.Text key={issue} type="danger">{issue}</Typography.Text>
                      ))}
                      {created.skill_quality.advisories.length > 0 ? (
                        <div className="muted-text" style={{ fontSize: 12 }}>
                          {created.skill_quality.advisories.join("；")}
                        </div>
                      ) : null}
                    </Space>
                  }
                />
              ) : null}
              {created.pending_facts?.length ? (
                <Alert
                  type="warning"
                  showIcon
                  message={`有 ${created.pending_facts.length} 项资料待补充，前台保留在线询盘`}
                  description={<PendingFactsList items={created.pending_facts} />}
                />
              ) : null}
            </Result>
          )}
        </Modal>
      )}

      <Drawer
        title={buildRunSlug ? `建站过程 · ${buildRunSlug}` : "建站过程"}
        width={620}
        open={!!buildRunSlug}
        onClose={() => setBuildRunSlug(null)}
      >
        {buildRunSlug ? <BuildRunTimeline slug={buildRunSlug} /> : null}
      </Drawer>

      {isAdmin && (
        <Drawer
          title="参考站蓝图逆向分析"
          width={560}
          open={drawerOpen}
          onClose={() => setDrawerOpen(false)}
        >
          <p className="muted-text" style={{ marginTop: 0 }}>
            输入任意公开网站页面，分析它的配色、字体、版式风格和区块结构。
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
              <ReferenceStylePreview preview={preview} />
              <Button
                type="primary"
                ghost
                onClick={() => {
                  form.setFieldValue("reference_url", reference.trim());
                  setDrawerOpen(false);
                  setCreateOpen(true);
                }}
              >
                带入新建站点向导
              </Button>
            </Space>
          )}
        </Drawer>
      )}
    </div>
  );
}

/** 列出待补充条目，条目较多时在固定高度内滚动。 */
function PendingFactsList({ items }: { items: string[] }) {
  return (
    <ul className="sf-pending-list">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}

/** 用与服务端相同的档案组装规则预览待补充项；品牌名称与公司全称都缺失时返回阻断原因。 */
function previewPendingFacts(
  materials: MaterialsDraft,
  locales: SiteLocale[],
  defaultLocale: SiteLocale | undefined
): { blocker: string; pending: string[] } {
  const siteLocales: SiteLocale[] = locales.length ? locales : ["en"];
  try {
    const { gaps } = buildDossierFromMaterials(materials, {
      tenantId: "preview",
      domain: "https://preview.siteforge.local",
      locales: siteLocales,
      defaultLocale: defaultLocale ?? siteLocales[0],
    });
    return { blocker: "", pending: gaps.map((gap) => gap.label) };
  } catch (error) {
    if (error instanceof MaterialsIncompleteError) {
      return { blocker: `请填写${error.missing.join("、")}后再继续。`, pending: [] };
    }
    return { blocker: "资料草稿无法组装为企业档案，请核对字段格式后重新解析。", pending: [] };
  }
}

/** 把人工补全的品牌、主体与联系方式写回资料草稿；留空的项保持为空，缺失联络项不在前台展示。 */
function mergeFacts(draft: MaterialsDraft, values: BuilderFormValues): MaterialsDraft {
  const [first, ...rest] = draft.contact.addresses;
  const brandEn = values.brand_en?.trim();
  const brandZh = values.brand_zh?.trim();
  const addressEn = values.address_en?.trim();
  const addressZh = values.address_zh?.trim();
  const otherBrands = withoutEnZh(draft.brandName);
  const otherAddress = withoutEnZh(first?.fullAddress ?? {});
  const hasAddress = Boolean(addressEn || addressZh || Object.keys(otherAddress).length);
  return {
    ...draft,
    brandName: {
      ...otherBrands,
      ...(brandEn ? { en: brandEn } : {}),
      ...(brandZh ? { zh: brandZh } : {}),
    },
    legalName: values.legal_name?.trim() ?? "",
    contact: {
      ...draft.contact,
      email: values.contact_email?.trim() ?? "",
      phone: values.contact_phone?.trim() ?? "",
      addresses: [
        ...(hasAddress
          ? [
              {
                label: first?.label || "headquarters",
                countryCode: (values.country_code || first?.countryCode || "CN").toUpperCase(),
                fullAddress: {
                  ...otherAddress,
                  ...(addressEn ? { en: addressEn } : {}),
                  ...(addressZh ? { zh: addressZh } : {}),
                },
              },
            ]
          : []),
        ...rest,
      ],
    },
  };
}

/** 去掉表单可覆盖的英文与中文值，保留其他语言。 */
function withoutEnZh(map: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(map).filter(([locale]) => locale !== "en" && locale !== "zh"));
}

/** 清理网址与站点标识首尾的空格。 */
function trimInput(value: string) {
  return value?.trim();
}

/** 选填文本：留空表示待补充，填写时检查有效长度。 */
function optionalText(min: number): FormRule[] {
  return [
    {
      min,
      transform: trimInput,
      message: "请填写至少 " + min + " 个字符，或留空待补充",
    },
  ];
}
