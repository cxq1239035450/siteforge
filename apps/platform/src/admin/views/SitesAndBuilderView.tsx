"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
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
  Radio,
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
  INTAKE_ACCEPTED_EXTENSIONS,
  INTAKE_BATCH_MIB,
  INTAKE_EXTRACTED_BUDGET_MIB,
  INTAKE_MAX_NORMALIZED_FILES,
  INTAKE_MAX_UPLOAD_FILES,
  INTAKE_SINGLE_DOC_MIB,
  materialIntakeUploadSizeError,
} from "../../lib/material-upload-limits";
import type { FormRule, TableProps, UploadFile, UploadProps } from "antd";
import {
  DeleteOutlined,
  DownloadOutlined,
  FileSearchOutlined,
  InboxOutlined,
  PlusOutlined,
  ReloadOutlined,
  RobotOutlined,
  SearchOutlined,
  SyncOutlined,
  ThunderboltOutlined,
} from "@ant-design/icons";
import type {
  BuildReadiness,
  CreateSiteFromMaterialsInput,
  ForgeProvider,
  MaterialsDraft,
  MaterialsParseResult,
  SessionProfile,
  SupplementItem,
  TenantSiteItem,
  WebDesignArchitecture,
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
  architectSiteDesign,
  assessDraftReadiness,
  createSiteFromMaterials,
  deleteSite,
  ejectSiteRepo,
  fetchSiteReadiness,
  fetchSiteSupplement,
  fetchSites,
  getSelectedSiteSlug,
  rebuildSiteFromProfile,
  setSelectedSiteSlug,
} from "../api";
import { MaterialsReview } from "./MaterialsReview";
import { MaterialIntakeWorkbench } from "./MaterialIntakeWorkbench";
import {
  cancelActiveMaterialIntake,
  clearActiveIntake,
  confirmIntakeDirectoryAndExtract,
  consumeAutoBuildFlag,
  launchBackgroundMaterialIntake,
  setIntakeWizardModalOpen,
  useMaterialIntakeState,
} from "../intake-coordinator";
import { ForgeCompareDialog } from "./ForgeComparison";
import { FORGE_NAMES, ForgeReuseDialog, ForgeRuntimeNotice, useForgeRuntime } from "./ForgeInputs";
import { SitePreview, BuildProgress } from "./BuildControls";
import { BuildRunTimeline } from "./BuildRunTimeline";
import {
  FOOTER_LAYOUT_LABELS,
  HEADER_LAYOUT_LABELS,
  MOOD_LABELS,
  MiniSitePreview,
  blockNames,
  effectiveTokens,
  type DesignOverrides,
} from "./ReferenceStylePreview";
import "./intake.css";

interface SitesAndBuilderViewProps {
  session: SessionProfile;
  onSiteChanged: () => void;
  onNavigate: (menuKey: string) => void;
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
}

interface ParsedMaterials {
  result: MaterialsParseResult;
  signature: string;
  intakeId?: string;
}

const DESIGN_BRIEF_INSPIRATIONS: ReadonlyArray<{ label: string; brief: string }> = [
  {
    label: "瑞士精密工业风",
    brief: "瑞士精密工程风：深海钢蓝配赤红强调色，首屏轮播展示产线与代表型号，强化规格对比矩阵与 60/40 工厂实景加技术文档下载双栏",
  },
  {
    label: "暗夜硬件科技 Bento",
    brief: "暗夜硬件精密科技感：深色曜石画布配高亮钴蓝，关闭轮播，采用非对称 Bento 首屏、中段 Bento 能力拼盘和 50/50 买家证言问答双栏",
  },
  {
    label: "极简暖调画册美学",
    brief: "极简静奢暖调画册：居中对称页头、高对比衬线标题与大留白呼吸感，隐藏工业参数表，突出 3:4 竖幅画册成衣陈列与工坊叙事",
  },
  {
    label: "洁净医疗现代悬浮",
    brief: "洁净医疗现代感：冰白画布配临床深青，悬浮胶囊顶栏与居中大留白首屏，突出合规质量认证与清晰技术文档下载",
  },
];

const HERO_VARIANT_LABELS: Record<string, string> = {
  "industrial-spec": "工业规格总览",
  "bento-showcase": "暗夜 Bento 拼盘",
  "editorial-fullbleed": "全幅画册沉浸",
  centered: "居中大留白",
  split: "左右工程分栏",
  banner: "通栏权威横幅",
};

const languages: { label: string; value: SiteLocale }[] = [
  { label: "英语 (EN)", value: "en" },
  { label: "简体中文 (ZH)", value: "zh" },
  { label: "越南语 (VI)", value: "vi" },
];
const steps = ["站点信息", "公司资料", "网页设计师构思", "核对并生成"].map((title) => ({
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
  [],
];
const nextLabels = [
  "下一步：公司资料",
  "下一步：网页设计师构思",
  "下一步：核对",
  "生成站点",
];

const ACCEPTED_EXTENSIONS: readonly string[] = INTAKE_ACCEPTED_EXTENSIONS;
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

/** 核对企业资料并由首席网页设计师 Agent 构思专属整站架构，生成后进入检查工作区。 */
export function SitesAndBuilderView({
  session,
  onSiteChanged,
  onNavigate,
}: SitesAndBuilderViewProps) {
  const isAdmin = session.role === "admin";
  const [form] = Form.useForm<BuilderFormValues>();
  const [messageApi, contextHolder] = message.useMessage();
  const [sites, setSites] = useState<TenantSiteItem[]>([]);
  const [keyword, setKeyword] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [ejectingSlug, setEjectingSlug] = useState("");
  const [deletingSlug, setDeletingSlug] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [track, setTrack] = useState<"standard" | "forge">("standard");
  const [reuseOpen, setReuseOpen] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [provider, setProvider] = useState<ForgeProvider>();
  const status = useForgeRuntime(isAdmin && createOpen && track === "forge");
  const selectedProvider = provider ?? status.runtime?.default_provider;
  const activeCli = selectedProvider ? FORGE_NAMES[selectedProvider] : "CLI";
  const prerequisites = !selectedProvider || !status.usable.includes(selectedProvider) || !!status.missing;
  const [step, setStep] = useState(0);
  const [created, setCreated] = useState<TenantSiteItem | null>(null);
  const trackKey = "siteforge:builds:" + session.username;
  const [pending, setPending] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!isAdmin) return;
    try { setPending(JSON.parse(sessionStorage.getItem(trackKey) || "{}")); } catch { setPending({}); }
  }, [isAdmin, trackKey]);

  /** 新站登记前按任务号追踪，刷新页面后可恢复。 */
  function trackBuild(tenant: string, id?: string) {
    setPending(previous => {
      const next = { ...previous };
      if (id) next[tenant] = id;
      else delete next[tenant];
      try { sessionStorage.setItem(trackKey, JSON.stringify(next)); } catch { /* 仅保留当前页进度 */ }
      return next;
    });
  }

  const [submitError, setSubmitError] = useState("");
  const [buildRunSlug, setBuildRunSlug] = useState<string | null>(null);
  const [readinessDrawerSlug, setReadinessDrawerSlug] = useState<string | null>(null);
  const [siteReadiness, setSiteReadiness] = useState<BuildReadiness | null>(null);
  const [siteReadinessLoading, setSiteReadinessLoading] = useState(false);
  const [siteReadinessError, setSiteReadinessError] = useState("");
  const [rebuildingSlug, setRebuildingSlug] = useState("");
  const [draftReadiness, setDraftReadiness] = useState<BuildReadiness | null>(null);
  const [draftReadinessLoading, setDraftReadinessLoading] = useState(false);
  const [draftReadinessError, setDraftReadinessError] = useState("");
  const [draftBuildMode, setDraftBuildMode] = useState<"release" | "preview">("release");
  const [designBrief, setDesignBrief] = useState("");
  const [variationIndex, setVariationIndex] = useState(0);
  const [architecting, setArchitecting] = useState(false);
  const [architecture, setArchitecture] = useState<WebDesignArchitecture | null>(null);
  const [fileList, setFileList] = useState<UploadFile[]>([]);
  const [manualText, setManualText] = useState("");
  const [parsing, setParsing] = useState(false);
  const [parsed, setParsed] = useState<ParsedMaterials | null>(null);
  const intake = useMaterialIntakeState();
  const syncedUploadIdRef = useRef<string>("");
  const intakeRunning =
    Boolean(intake.upload?.active) ||
    intake.job?.stage === "uploading" ||
    intake.job?.stage === "scanning" ||
    intake.job?.stage === "normalizing" ||
    intake.job?.stage === "vision_ocr" ||
    intake.job?.stage === "extracting_draft";
  const [overrides, setOverrides] = useState<DesignOverrides>({});
  const locales = Form.useWatch("locales", form) ?? [];
  const defaultLocale = Form.useWatch("default_locale", form);
  const watchedFacts = Form.useWatch((all: BuilderFormValues) => all, {
    form,
    preserve: true,
  });
  const busy = saving || parsing || architecting;

  const signature = useMemo(
    () =>
      fileList.map((file) => `${file.uid}:${file.size ?? 0}`).join("|") +
      "#" +
      manualText.trim(),
    [fileList, manualText]
  );
  const materialsStale =
    !!parsed &&
    parsed.signature !== signature &&
    parsed.result.upload_id !== intake.job?.parse_result?.upload_id;
  const draft = parsed?.result.draft ?? null;
  const pendingPreview =
    draft && !materialsStale
      ? previewPendingFacts(mergeFacts(draft, watchedFacts ?? {}), locales, defaultLocale)
      : null;
  const materialsBlocker = !parsed
    ? intake.job?.stage === "ready_for_review"
      ? "可读目录树已就绪，请在上方目录工作台点击「确认可读目录」后再继续。"
      : intakeRunning
        ? "资料正在后台处理中，可随时收起到后台操作其他功能。"
        : "请先导入资料包或粘贴文本，转译为可读目录树并确认。"
    : materialsStale
      ? "待上传文件列表已变更，请重新导入转译后再继续。"
      : (pendingPreview?.blocker ?? "");
  const pendingFacts = pendingPreview?.pending ?? [];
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

  /** 呼叫首席网页设计师 Agent 实时构思或切换一套全新的整站架构方案。 */
  const runWebDesigner = async (nextVariation: number, customBrief?: string) => {
    const formValues: BuilderFormValues = form.getFieldsValue(true);
    const activeBrief = (customBrief ?? designBrief).trim();
    const mergedMaterials = draft ? mergeFacts(draft, formValues) : undefined;
    setArchitecting(true);
    try {
      const proposal = await architectSiteDesign({
        slug: formValues.slug?.trim() || undefined,
        brand_en: formValues.brand_en?.trim() || undefined,
        brand_zh: formValues.brand_zh?.trim() || undefined,
        locales: formValues.locales?.length ? formValues.locales : ["en", "zh"],
        design_brief: activeBrief || undefined,
        variation_index: nextVariation,
        materials: mergedMaterials,
      });
      setVariationIndex(nextVariation);
      setArchitecture(proposal);
      setOverrides({});
    } catch (err) {
      messageApi.error(
        err instanceof Error ? err.message : "网页设计师 Agent 构思失败，请稍后重试"
      );
    } finally {
      setArchitecting(false);
    }
  };

  useEffect(() => {
    void loadSites();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** 评估当前新建站资料草稿的建站就绪度，用于第 4 步生成按钮前展示门禁与补料清单。 */
  const runDraftReadinessCheck = async () => {
    if (!draft || materialsStale) return;
    const formValues: BuilderFormValues = form.getFieldsValue(true);
    const activeLocales: SiteLocale[] = formValues.locales?.length
      ? formValues.locales
      : ["en", "zh"];
    const activeDefault: SiteLocale =
      formValues.default_locale && activeLocales.includes(formValues.default_locale)
        ? formValues.default_locale
        : activeLocales[0];
    setDraftReadinessLoading(true);
    setDraftReadinessError("");
    try {
      const result = await assessDraftReadiness({
        slug: formValues.slug?.trim() || "preview-draft",
        domain: formValues.domain?.trim() || "https://preview.example.com",
        locales: activeLocales,
        default_locale: activeDefault,
        materials: mergeFacts(draft, formValues),
      });
      setDraftReadiness(result);
      if (result.status === "not-ready") {
        setDraftBuildMode("preview");
      }
    } catch (err) {
      setDraftReadiness(null);
      setDraftReadinessError(
        err instanceof Error ? err.message : "评估新建草稿就绪度失败"
      );
    } finally {
      setDraftReadinessLoading(false);
    }
  };

  /** 读取已有站点的建站就绪度与结构化补料清单。 */
  const loadSiteReadinessDrawer = async (slug: string) => {
    setReadinessDrawerSlug(slug);
    setSiteReadiness(null);
    setSiteReadinessError("");
    setSiteReadinessLoading(true);
    try {
      setSiteReadiness(await fetchSiteReadiness(slug));
    } catch (err) {
      setSiteReadinessError(
        err instanceof Error ? err.message : "读取站点就绪度失败"
      );
    } finally {
      setSiteReadinessLoading(false);
    }
  };

  /** 在已有站点就绪度抽屉中触发重建候选（not-ready 时锁定为仅预览重建）。 */
  const triggerSiteRebuildFromDrawer = async (slug: string) => {
    setRebuildingSlug(slug);
    try {
      const res = await rebuildSiteFromProfile(slug);
      if ("task" in res) {
        trackBuild(res.task.tenant, res.task.id);
        messageApi.success("已提交重建任务，可在站点列表查看实时进度");
      } else {
        messageApi.success(
          `新候选已生成（质量分 ${res.quality.total_score}），请在建站过程查看并预览`
        );
        onSiteChanged();
        await loadSites();
      }
      setReadinessDrawerSlug(null);
    } catch (err) {
      messageApi.error(err instanceof Error ? err.message : "触发重建失败");
    } finally {
      setRebuildingSlug("");
    }
  };

  useEffect(() => {
    if (createOpen && step === 3 && draft && !materialsStale) {
      void runDraftReadinessCheck();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createOpen, step, draft, materialsStale]);

  useEffect(() => {
    if (createOpen && track === "standard" && step === 2 && !architecture && !architecting) {
      void runWebDesigner(0);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [createOpen, step]);

  useEffect(() => {
    setIntakeWizardModalOpen(createOpen);
  }, [createOpen]);

  useEffect(() => {
    if (!isAdmin) return;
    const onOpenWorkbench = () => {
      setCreateOpen(true);
      if (step === 0 && intake.job) setStep(1);
    };
    window.addEventListener("siteforge-open-intake-workbench", onOpenWorkbench);
    return () => window.removeEventListener("siteforge-open-intake-workbench", onOpenWorkbench);
  }, [isAdmin, intake.job, step]);

  useEffect(() => {
    const pr = intake.job?.parse_result;
    if (!intake.job || intake.job.stage !== "draft_ready" || !pr) return;
    if (syncedUploadIdRef.current === pr.upload_id) return;
    syncedUploadIdRef.current = pr.upload_id;
    setParsed({ result: pr, signature, intakeId: intake.job.intake_id });
    prefillFacts(pr.draft);
    const shouldAutoBuild = consumeAutoBuildFlag();
    const failed = pr.files.filter((file) => file.status === "failed").length;
    messageApi.success(
      `已从可读目录提取 ${pr.draft.products.length} 款产品` +
        (failed ? `，${failed} 个文件未提取成功` : "")
    );
    if (shouldAutoBuild) {
      window.setTimeout(() => {
        void triggerAutoBuildAfterConfirm(pr, intake.job!.intake_id);
      }, 60);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intake.job?.stage, intake.job?.parse_result?.upload_id]);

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
      setArchitecture(null);
      setDesignBrief("");
      setVariationIndex(0);
      setFileList([]);
      setManualText("");
      setParsed(null);
      setOverrides({});
      setSubmitError("");
      setDraftReadiness(null);
      setDraftReadinessError("");
      setDraftBuildMode("release");
      syncedUploadIdRef.current = "";
      clearActiveIntake();
    }
  };

  /** 选择文件时先在本地检查格式与大小（压缩包按总量上限、单文件按 15 MB），不立即上传。 */
  const beforeUpload: UploadProps["beforeUpload"] = (file) => {
    const name = file.name.toLowerCase();
    if (!ACCEPTED_EXTENSIONS.some((ext) => name.endsWith(ext))) {
      messageApi.warning(`${file.name}：不支持该格式，请把资料文件夹压缩成 .zip，或上传 ${ACCEPTED_EXTENSIONS.slice(1).join(" ")}`);
      return Upload.LIST_IGNORE;
    }
    const sizeError = materialIntakeUploadSizeError([file]);
    if (sizeError) {
      messageApi.warning(sizeError);
      return Upload.LIST_IGNORE;
    }
    return false;
  };

  /** 维护待上传文件列表，超出数量或总大小时保留先选的文件。 */
  const changeFiles: UploadProps["onChange"] = ({ fileList: next }) => {
    let kept = next;
    if (kept.length > INTAKE_MAX_UPLOAD_FILES) {
      kept = kept.slice(0, INTAKE_MAX_UPLOAD_FILES);
      messageApi.warning({ key: "materials-count", content: `最多直接拖入 ${INTAKE_MAX_UPLOAD_FILES} 个文件，更多文件请打包成 .zip 上传` });
    }
    const withinTotal: UploadFile[] = [];
    for (const file of kept) {
      const error = materialIntakeUploadSizeError([...withinTotal, file]);
      if (error) {
        messageApi.warning({ key: "materials-total", content: error + "，多出的文件未加入" });
      } else {
        withinTotal.push(file);
      }
    }
    setFileList(withinTotal);
  };

  /** 启动后台非阻塞流式上传与全格式可读目录树转译（先停在可读目录树预览等待确认）。 */
  const runParse = async () => {
    const files = fileList
      .map((file) => file.originFileObj)
      .filter((file): file is NonNullable<typeof file> => !!file);
    if (!files.length && !manualText.trim()) {
      messageApi.warning("请先选择压缩包/资料文件或粘贴资料文本");
      return;
    }
    const sizeError = materialIntakeUploadSizeError(
      files,
      manualText.trim() ? new TextEncoder().encode(manualText).length : 0
    );
    if (sizeError) {
      messageApi.warning(sizeError);
      return;
    }
    setParsing(true);
    try {
      setParsed(null);
      syncedUploadIdRef.current = "";
      await launchBackgroundMaterialIntake({
        files,
        manualText,
      });
      messageApi.info("已启动后台流式导入与可读目录转译，期间可随时收起窗口操作其他功能");
    } catch (err) {
      messageApi.error(err instanceof Error ? err.message : "创建资料工作区失败");
    } finally {
      setParsing(false);
    }
  };

  /** 在可读目录树中点击「确认目录，生成核对草稿」。 */
  const handleConfirmExtractOnly = async (selectedPaths: string[]) => {
    try {
      await confirmIntakeDirectoryAndExtract({ selectedPaths, autoBuild: false });
    } catch (err) {
      messageApi.error(err instanceof Error ? err.message : "确认可读目录失败");
    }
  };

  /** 在可读目录树中点击「确认可读目录并开始建站」：校验站点标识与域名后自动串联提取与建站。 */
  const handleConfirmAndStartBuild = async (selectedPaths: string[]) => {
    try {
      await form.validateFields(stepFields[0]);
    } catch {
      setStep(0);
      messageApi.warning("请先填写第 1 步的站点标识 (Slug) 与正式域名，再回到公司资料点击确认开始建站");
      return;
    }
    try {
      await confirmIntakeDirectoryAndExtract({ selectedPaths, autoBuild: true });
    } catch (err) {
      messageApi.error(err instanceof Error ? err.message : "确认可读目录失败");
    }
  };

  /** 当「确认可读目录并开始建站」完成事实提取后，若必填主体齐备则直接发起建站。 */
  const triggerAutoBuildAfterConfirm = async (
    parseResult: MaterialsParseResult,
    intakeId: string
  ) => {
    const currentValues = form.getFieldsValue(true);
    const merged = mergeFacts(parseResult.draft, currentValues);
    const check = previewPendingFacts(
      merged,
      currentValues.locales ?? ["en", "zh"],
      currentValues.default_locale
    );
    if (check.blocker) {
      setCreateOpen(true);
      setStep(1);
      messageApi.warning(`可读目录已提取完毕：${check.blocker}`);
      return;
    }
    await submit(parseResult, intakeId);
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
  const submit = async (
    overrideResult?: MaterialsParseResult,
    overrideIntakeId?: string
  ) => {
    const activeResult = overrideResult ?? parsed?.result;
    const activeIntakeId = overrideIntakeId ?? parsed?.intakeId;
    if (!activeResult) return;
    if (track === "forge" && prerequisites) {
      setStep(0);
      messageApi.warning("请选择已配置的源码引擎并检查执行环境");
      return;
    }
    const formValues: BuilderFormValues = form.getFieldsValue(true);
    const design = Object.fromEntries(
      Object.entries(overrides).filter(([, value]) => typeof value === "string" && HEX_COLOR.test(value))
    ) as DesignOverrides;
    const input: CreateSiteFromMaterialsInput = {
      build_track: track,
      ...(track === "forge" ? { forge_provider: selectedProvider } : {}),
      slug: formValues.slug,
      domain: formValues.domain,
      locales: formValues.locales,
      default_locale: formValues.default_locale,
      upload_id: activeResult.upload_id,
      ...(activeIntakeId ? { intake_id: activeIntakeId } : {}),
      materials: mergeFacts(activeResult.draft, formValues),
      design_overrides: track === "standard" && Object.keys(design).length ? design : undefined,
      ...(designBrief.trim() ? { design_brief: designBrief.trim() } : {}),
      ...(track === "standard" && architecture ? { design_architecture: architecture } : {}),
    };
    setSaving(true);
    setSubmitError("");
    try {
      const result = await createSiteFromMaterials(input);
      if ("task" in result) {
        trackBuild(result.task.tenant, result.task.id);
        setTrack("standard");
        setProvider(undefined);
        setCreateOpen(false);
        setStep(0);
        form.resetFields();
        setParsed(null);
        setArchitecture(null);
        setDesignBrief("");
        setVariationIndex(0);
        setFileList([]);
        setOverrides({});
        setManualText("");
        syncedUploadIdRef.current = "";
        clearActiveIntake();
        messageApi.success("任务已排队，可在站点列表查看进度");
        return;
      }
      setCreated(result);
      setStep(4);
      setKeyword("");
      setSites((prev) => [
        result,
        ...prev.filter((site) => site.slug !== result.slug),
      ]);
      setSelectedSiteSlug(result.slug);
      clearActiveIntake();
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
  const handleEject = async (slug: string, action: "sync" | "export" = "sync") => {
    try {
      setEjectingSlug(slug);
      const res = await ejectSiteRepo(slug, { action });
      const customNote =
        res.skipped_customized_files.length > 0
          ? `，已保护跳过 ${res.skipped_customized_files.length} 个定制文件`
          : "";
      messageApi.success(
        action === "export" ? "已导出正式版至 " + res.output_dir : `已同步双态独立站（更新 ${res.updated_files.length} 个文件${customNote}）`
      );
      await loadSites();
    } catch (err) {
      messageApi.error(err instanceof Error ? err.message : "同步独立站失败");
    } finally {
      setEjectingSlug("");
    }
  };

  /** 管理员永久删除指定站点工作区及关联域名与账号授权，并刷新站点列表。 */
  const handleDeleteSite = async (item: TenantSiteItem) => {
    try {
      setDeletingSlug(item.slug);
      await deleteSite(item.slug);
      setSites((prev) => prev.filter((site) => site.slug !== item.slug));
      if (buildRunSlug === item.slug) setBuildRunSlug(null);
      if (readinessDrawerSlug === item.slug) setReadinessDrawerSlug(null);
      if (getSelectedSiteSlug() === item.slug) {
        setSelectedSiteSlug("");
      }
      trackBuild(item.slug);
      messageApi.success(`已删除站点「${item.name}」（${item.slug}）`);
      onSiteChanged();
    } catch (err) {
      messageApi.error(err instanceof Error ? err.message : "删除站点失败");
    } finally {
      setDeletingSlug("");
    }
  };

  /** 记录管理员微调的主色或强调色，清除后恢复网页设计师原方案配色。 */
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
        item.forge_candidate ? (
          <Space size={2} wrap>
            <Tag color="purple">源码候选 · 待部署</Tag>
            {isAdmin && item.forge_provider && <Tag>{FORGE_NAMES[item.forge_provider]}</Tag>}
          </Space>
        ) : item.delivery_mode !== "fleet-hosted" ? (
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
          <SitePreview site={item} small />
          <Button
            size="small"
            onClick={() => visit(item.slug, "products")}
          >
            产品档案
          </Button>
          <Button
            size="small"
            icon={<FileSearchOutlined />}
            onClick={() => void loadSiteReadinessDrawer(item.slug)}
          >
            就绪度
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
          {isAdmin && !item.forge_candidate && (
            <Popconfirm
              title="按哈希清单增量同步独立站"
              description={
                "同步最新母版与 site.json 至 workspaces/" +
                item.slug +
                "/site。保留人工定制文件，正式站不受影响。"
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
          {isAdmin && !item.forge_candidate && <Button size="small" disabled={!!ejectingSlug || !!deletingSlug || !item.published}
            onClick={() => void handleEject(item.slug, "export")}>导出正式版</Button>}
          {isAdmin && (
            <Popconfirm
              title={`确认永久删除站点「${item.name}」？`}
              description={`将删除 workspaces/${item.slug} 下的档案、页面代码与历史构建，并清理域名注册和租户授权，操作不可撤销。`}
              onConfirm={() => void handleDeleteSite(item)}
              okText="确认删除"
              okButtonProps={{ danger: true }}
              cancelText="取消"
            >
              <Button
                size="small"
                danger
                icon={<DeleteOutlined />}
                disabled={!!ejectingSlug || !!deletingSlug}
                loading={deletingSlug === item.slug}
              >
                删除
              </Button>
            </Popconfirm>
          )}
        </Space>
      ),
    },
  ];

  const designTokens = architecture
    ? effectiveTokens(architecture.design_tokens, overrides)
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
              ? "上传公司资料后，由首席网页设计师 Agent 独立构思每座站点的视觉气质、真实 Web 字体、精炼导航与异构首页骨架，一键生成可交付独立站。"
              : "预览已授权的独立站前台，核对在册产品技术参数并进入 SEO / GEO 诊断工作区。"}
          </p>
        </div>
        {isAdmin && (
          <Space wrap>
            {sites.filter(site => site.forge_candidate).length >= 2 &&
              <Button onClick={() => setCompareOpen(true)}>源码站对照</Button>}
            <Button onClick={() => setReuseOpen(true)}>同资料建站</Button>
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

      {isAdmin && reuseOpen && <ForgeReuseDialog sites={sites} onQueued={trackBuild} onClose={() => setReuseOpen(false)} />}
      {isAdmin && compareOpen && <ForgeCompareDialog sites={sites} onClose={() => setCompareOpen(false)} />}

      {isAdmin && Object.entries(pending).map(([tenant, id]) => <BuildProgress key={id} job={{ tenant, id }}
        onDismiss={() => trackBuild(tenant)} onRetry={next => trackBuild(tenant, next)}
        onFinish={task => {
          if (task.state !== "complete") return;
          trackBuild(tenant);
          setKeyword("");
          setSelectedSiteSlug(tenant);
          void fetchSites().then(setSites).catch(() => messageApi.warning("站点列表刷新失败，请重试"));
          onSiteChanged();
          messageApi.success(tenant + " 已生成候选，请查看建站过程并复验");
        }} />)}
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
          title={
            <Space size={10} wrap>
              <span>新建企业独立站</span>
              {intakeRunning && (
                <Tag color="processing">后台预处理运行中 · 可随时关窗操作其他页面</Tag>
              )}
            </Space>
          }
          open={createOpen}
          onCancel={closeBuilder}
          width={step === 1 && intake.job ? 1080 : 840}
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
                {intakeRunning && (
                  <Button onClick={() => setCreateOpen(false)}>
                    收起到后台运行
                  </Button>
                )}
                <Button
                  disabled={saving}
                  onClick={step === 0 ? closeBuilder : () => setStep(step - 1)}
                >
                  {step === 0 ? "关闭" : "上一步"}
                </Button>
                <Button
                  type="primary"
                  loading={saving}
                  disabled={
                    busy ||
                    (step === 1 && !parsed) ||
                    (step === 3 &&
                      (draftReadinessLoading ||
                        (draftReadiness?.status === "not-ready" &&
                          !draftReadiness.can_preview))) ||
                    ((step === 0 || step === 3) && track === "forge" && prerequisites)
                  }
                  onClick={advance}
                >
                  {step === 3
                    ? draftReadiness?.status === "not-ready"
                      ? draftReadiness.can_preview
                        ? "仅生成预览候选（锁定不可发布）"
                        : "请先补齐产品或联系方式"
                      : track === "forge"
                        ? "提交源码定制任务"
                        : draftReadiness?.status === "ready-with-downgrade"
                          ? "降级生成站点"
                          : nextLabels[step]
                    : step === 1 && track === "forge"
                      ? "下一步，填写设计要求"
                      : nextLabels[step]}
                </Button>
              </Space>
            )
          }
        >
          <Steps
            size="small"
            current={step}
            items={track === "forge" ? steps.map((item, i) => i === 2 ? { title: "设计要求" } : item) : steps}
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
              <Form.Item label="建站模式" extra={track === "forge"
                ? "独立 Worker 使用本机 " + activeCli + " 生成源码，执行双视口验收。需要 PostgreSQL、Redis 和可用的模型配额。仅生成预览候选。"
                : "按企业档案组合标准区块，可在设计台调整布局。"}>
                <Radio.Group value={track} onChange={event => setTrack(event.target.value === "forge" ? "forge" : "standard")}>
                  <Radio.Button value="standard">极速标准模式</Radio.Button>
                  <Radio.Button value="forge">AI 源码定制模式</Radio.Button>
                </Radio.Group>
              </Form.Item>
              {track === "forge" && <>
                <Form.Item label="源码引擎" extra="同一任务的规划、源码生成、审稿与返工使用同一引擎。">
                  <Radio.Group aria-label="源码引擎" value={selectedProvider} onChange={event => setProvider(event.target.value)}>
                    <Radio.Button value="codex-cli" disabled={!status.usable.includes("codex-cli")}>Codex CLI</Radio.Button>
                    <Radio.Button value="agy-cli" disabled={!status.usable.includes("agy-cli")}>AGY CLI</Radio.Button>
                  </Radio.Group>
                </Form.Item>
                <ForgeRuntimeNotice status={status} />
                <Button style={{ marginBottom: 12 }} onClick={() => { setCreateOpen(false); setReuseOpen(true); }}>
                  复用已建站资料或 Velaire 示例
                </Button>
              </>}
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
                <p className="ant-upload-text">点击或拖入大型企业资料压缩包（支持 ~200 MB .zip 及多级子文件夹）</p>
                <p className="ant-upload-hint">
                  后台非阻塞流式处理：自动将 PDF（含纯图片扫描件视觉大模型直接识图）、Word (.docx)、Excel (.xlsx)、PPT (.pptx)、Markdown/TXT/CSV（自动兼容 GBK）及图片文件夹，按 1:1 原始层级转译为可直接读取的文件与目录树。整批上限 {INTAKE_BATCH_MIB} MB，单本画册 PDF 上限 {INTAKE_SINGLE_DOC_MIB} MB，解压总预算 {INTAKE_EXTRACTED_BUDGET_MIB} MB，最多转译 {INTAKE_MAX_NORMALIZED_FILES} 个文件。
                </p>
              </Upload.Dragger>
              <div className="sf-materials-hint">
                <span>
                  CSV 每行一条参数，表头：
                  <code className="mono-chip">{MATERIALS_CSV_HEADER}</code>
                </span>
                <span>PDF 和 Word 需要已配置 AI 抽取（本机 AGY CLI、Codex CLI 或 Mastra）才能读取。</span>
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
                    ? `草稿有效期至 ${new Date(parsed.result.expires_at).toLocaleString("zh-CN")}；可读目录树将在建站时一并归档至站点工作区。`
                    : "第一步先将所有文件处理为可直接读取的文件与目录树并停在预览界面，点击确认后再开始建站。"}
                </span>
                <Button
                  type="primary"
                  ghost={Boolean(intake.job)}
                  icon={<FileSearchOutlined />}
                  loading={parsing}
                  disabled={saving || intakeRunning || (!fileList.length && !manualText.trim())}
                  onClick={runParse}
                >
                  {intake.job ? "重新导入并转译可读目录" : "导入并转译为可读目录"}
                </Button>
              </div>

              {intake.job && (
                <MaterialIntakeWorkbench
                  job={intake.job}
                  tree={intake.tree}
                  events={intake.events}
                  upload={intake.upload}
                  onMinimizeToBackground={() => setCreateOpen(false)}
                  onCancel={() => void cancelActiveMaterialIntake()}
                  onConfirmExtractOnly={(paths) => void handleConfirmExtractOnly(paths)}
                  onConfirmAndStartBuild={(paths) => void handleConfirmAndStartBuild(paths)}
                />
              )}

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
              {track === "forge" ? <Form.Item label="源码站设计要求"
                extra={activeCli + " 将以企业资料和这段要求规划页面。留空时由引擎自行设计，确认提交后才开始生成源码。"}>
                <Input.TextArea aria-label="源码站设计要求" value={designBrief} maxLength={600} showCount
                  autoSize={{ minRows: 5, maxRows: 14 }} onChange={event => setDesignBrief(event.target.value)}
                  placeholder="例如，首屏完整展示产品，使用浅色背景，强调版型和面料细节。手机端优先保留询盘入口。" />
              </Form.Item> : <div className="sf-designer-studio">
                <div className="sf-designer-brief-box">
                  <div className="sf-designer-brief-head">
                    <Space size={8}>
                      <RobotOutlined style={{ color: "#4f46e5", fontSize: 16 }} />
                      <strong>首席网页设计师 Agent · 整站架构构思室</strong>
                    </Space>
                    <Tag color="purple" style={{ marginInlineEnd: 0 }}>
                      告别固定模板 · 独立构思导航、骨架与字体
                    </Tag>
                  </div>
                  <p className="muted-text" style={{ margin: "6px 0 10px", fontSize: 12.5 }}>
                    无需套用千篇一律的模板站：告诉网页设计师你期望的品牌调性、阅读节奏或视觉方向（也可留空由设计师根据企业资料自动构思），并可随时点击「换一套架构方案」对比完全不同的站点骨架。
                  </p>
                  <Input.TextArea
                    value={designBrief}
                    disabled={saving || architecting}
                    onChange={(event) => setDesignBrief(event.target.value)}
                    autoSize={{ minRows: 2, maxRows: 4 }}
                    placeholder="可选输入创意简报，例如：「暗夜硬件科技感，关闭轮播，用 Bento 拼盘呈现旗舰设备，导航只要 4 个极简入口」或「静奢杂志画册风，高对比衬线标题，隐藏工业参数表」"
                  />
                  <div className="sf-designer-chips">
                    <span className="sf-designer-chips-label">灵感方向：</span>
                    {DESIGN_BRIEF_INSPIRATIONS.map((item) => (
                      <button
                        key={item.label}
                        type="button"
                        disabled={saving || architecting}
                        className="sf-designer-chip-btn"
                        onClick={() => {
                          setDesignBrief(item.brief);
                          void runWebDesigner(0, item.brief);
                        }}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                  <div className="sf-designer-actions">
                    <Button
                      type="primary"
                      icon={<ThunderboltOutlined />}
                      loading={architecting}
                      disabled={saving}
                      onClick={() => void runWebDesigner(0)}
                    >
                      由网页设计师 Agent 构思架构
                    </Button>
                    <Button
                      icon={<ReloadOutlined />}
                      loading={architecting}
                      disabled={saving}
                      onClick={() => void runWebDesigner((variationIndex + 1) % 6)}
                    >
                      换一套架构方案（当前方案 #{variationIndex + 1}）
                    </Button>
                  </div>
                </div>

                {architecture ? (
                  <Card size="small" className="sf-designer-proposal-card">
                    <div className="sf-designer-proposal-head">
                      <div>
                        <div className="sf-designer-concept-row">
                          <strong>{architecture.concept_name}</strong>
                          <Tag color={architecture.engine === "llm" ? "purple" : "geekblue"} style={{ marginInlineEnd: 0 }}>
                            {architecture.engine === "llm" ? "AI 创意总监构思" : "创意总监架构引擎"}
                          </Tag>
                          <span className="mono-chip">{architecture.archetype_id}</span>
                        </div>
                        <div className="muted-text" style={{ fontSize: 12.5, marginTop: 3 }}>
                          {architecture.concept_tagline}
                        </div>
                      </div>
                    </div>

                    <p className="sf-designer-thesis">{architecture.design_thesis}</p>

                    <div className="sf-designer-visual-row">
                      <div className="sf-designer-specs-col">
                        <div className="sf-designer-meta-group">
                          <span className="sf-designer-meta-label">整站骨架组合</span>
                          <Space wrap size={[6, 6]}>
                            {architecture.design_tokens.headerLayout ? (
                              <Tag color="blue">页头：{HEADER_LAYOUT_LABELS[architecture.design_tokens.headerLayout]}</Tag>
                            ) : null}
                            <Tag color="cyan">
                              首屏：{HERO_VARIANT_LABELS[architecture.design_tokens.heroVariant] ?? architecture.design_tokens.heroVariant}
                            </Tag>
                            <Tag color={architecture.design_tokens.heroCarousel ? "green" : "default"}>
                              {architecture.design_tokens.heroCarousel ? "首屏多图轮播" : "静帧建筑首屏"}
                            </Tag>
                            {architecture.design_tokens.footerLayout ? (
                              <Tag>页脚：{FOOTER_LAYOUT_LABELS[architecture.design_tokens.footerLayout]}</Tag>
                            ) : null}
                            {architecture.design_tokens.surfaceMood ? (
                              <Tag>气质：{MOOD_LABELS[architecture.design_tokens.surfaceMood]}</Tag>
                            ) : null}
                          </Space>
                        </div>

                        <div className="sf-designer-meta-group">
                          <span className="sf-designer-meta-label">真实 Web 字体搭配</span>
                          <div className="sf-designer-font-strip">
                            <span>标题 <code>{architecture.typography.heading_font}</code></span>
                            <span>正文 <code>{architecture.typography.body_font}</code></span>
                            <span>中文 <code>{architecture.typography.cjk_font}</code></span>
                            {architecture.typography.mono_font ? (
                              <span>等宽 <code>{architecture.typography.mono_font}</code></span>
                            ) : null}
                          </div>
                        </div>

                        <div className="sf-designer-meta-group">
                          <span className="sf-designer-meta-label">
                            精炼顶部导航（{architecture.navigation_strategy.nav_preview.length} 项）
                          </span>
                          <div className="sf-designer-nav-pills">
                            {architecture.navigation_strategy.nav_preview.map((label) => (
                              <span key={label} className="sf-designer-nav-pill">{label}</span>
                            ))}
                          </div>
                          <div className="muted-text" style={{ fontSize: 12, marginTop: 4 }}>
                            {architecture.navigation_strategy.rationale}
                          </div>
                        </div>

                        <div className="sf-color-tune" style={{ marginBlockStart: 8 }}>
                          <span className="sf-color-tune-label">微调主辅色</span>
                          <Space wrap size={12}>
                            <Space size={6}>
                              <ColorPicker
                                disabledAlpha
                                size="small"
                                disabled={saving}
                                value={overrides.primaryColor ?? architecture.design_tokens.primaryColor}
                                onChangeComplete={(color) => tuneColor("primaryColor", color.toHexString())}
                              />
                              <span>主色</span>
                            </Space>
                            <Space size={6}>
                              <ColorPicker
                                disabledAlpha
                                size="small"
                                disabled={saving}
                                value={overrides.accentColor ?? architecture.design_tokens.accentColor}
                                onChangeComplete={(color) => tuneColor("accentColor", color.toHexString())}
                              />
                              <span>强调色</span>
                            </Space>
                            {(overrides.primaryColor || overrides.accentColor) && (
                              <Button size="small" type="link" onClick={() => setOverrides({})}>
                                恢复设计师原色
                              </Button>
                            )}
                          </Space>
                        </div>
                      </div>

                      <div className="sf-designer-preview-col">
                        <MiniSitePreview
                          tokens={effectiveTokens(architecture.design_tokens, overrides)}
                        />
                        <div className="muted-text" style={{ fontSize: 11.5, marginTop: 6 }}>
                          {architecture.color_rationale}
                        </div>
                      </div>
                    </div>

                    <div className="sf-designer-choreography">
                      <div className="sf-designer-choreography-head">
                        <strong>
                          首页精选叙事编排（{architecture.home_architecture.narrative_steps.length} 屏）
                        </strong>
                        <span className="muted-text" style={{ fontSize: 12 }}>
                          已自动隐藏 {architecture.home_architecture.hidden_blocks.length} 个首页冗余区（保留于二级专题页）
                          {architecture.home_architecture.custom_blocks.length > 0
                            ? ` · 启用 ${architecture.home_architecture.custom_blocks.length} 个组合布局容器`
                            : ""}
                        </span>
                      </div>
                      <ol className="sf-designer-steps-grid">
                        {architecture.home_architecture.narrative_steps.map((item) => (
                          <li key={`${item.title}-${item.block_type}`}>
                            <div className="sf-designer-step-top">
                              <strong>{item.title}</strong>
                              <Tag
                                color={
                                  item.block_type === "SplitLayoutBlock" || item.block_type === "BentoGridBlock"
                                    ? "purple"
                                    : "default"
                                }
                                style={{ marginInlineEnd: 0, fontSize: 11 }}
                              >
                                {blockNames[item.block_type] ?? item.block_type}
                              </Tag>
                            </div>
                            <p>{item.note}</p>
                          </li>
                        ))}
                      </ol>
                    </div>
                  </Card>
                ) : (
                  <Alert
                    type="info"
                    showIcon
                    message="正在等待首席网页设计师 Agent 构思整站架构..."
                  />
                )}
              </div>}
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
                <Descriptions.Item label={track === "forge" ? "源码引擎与设计要求" : "网页设计师架构"}>
                  {track === "forge" ? <><Tag color="blue">{activeCli}</Tag>{designBrief.trim() || "按企业档案设计"}</> : architecture ? (
                    <Space direction="vertical" size={6}>
                      <Space wrap size={6}>
                        <strong>{architecture.concept_name}</strong>
                        <Tag color="geekblue" style={{ marginInlineEnd: 0 }}>{architecture.archetype_id}</Tag>
                      </Space>
                      <span className="muted-text" style={{ fontSize: 12.5 }}>
                        导航 {architecture.navigation_strategy.nav_preview.join(" · ")} ｜ 首页{" "}
                        {architecture.home_architecture.narrative_steps.length} 屏 ｜ 字体{" "}
                        {architecture.typography.heading_font} / {architecture.typography.body_font}
                      </span>
                      {designTokens ? (
                        <Space wrap size={6}>
                          {(
                            [
                              ["主色", designTokens.primaryColor],
                              ["强调色", designTokens.accentColor],
                              ["背景", designTokens.surfaceColor],
                            ] as const
                          ).map(([label, color]) => (
                            <span className="sf-swatch-pill" key={label}>
                              <span className="sf-swatch-dot" style={{ background: color }} />
                              {label} {color}
                            </span>
                          ))}
                        </Space>
                      ) : null}
                    </Space>
                  ) : (
                    "建站时自动由首席网页设计师 Agent 独立构思架构"
                  )}
                </Descriptions.Item>
              </Descriptions>

              <div style={{ marginTop: 14 }}>
                <BuildReadinessPanel
                  title="建站就绪度评估与补料清单"
                  readiness={draftReadiness}
                  loading={draftReadinessLoading}
                  error={draftReadinessError}
                  onRefresh={() => void runDraftReadinessCheck()}
                />
                {draftReadiness ? (
                  <div
                    style={{
                      marginTop: 10,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      flexWrap: "wrap",
                      gap: 8,
                    }}
                  >
                    <Space size={8} wrap>
                      <Typography.Text strong style={{ fontSize: 13 }}>
                        本次构建模式：
                      </Typography.Text>
                      <Radio.Group
                        size="small"
                        value={
                          draftReadiness.status === "not-ready"
                            ? "preview"
                            : draftBuildMode
                        }
                        onChange={(event) =>
                          setDraftBuildMode(
                            event.target.value === "preview" ? "preview" : "release"
                          )
                        }
                      >
                        <Radio.Button
                          value="release"
                          disabled={draftReadiness.status === "not-ready"}
                        >
                          可发布构建
                        </Radio.Button>
                        <Radio.Button value="preview">仅预览模式</Radio.Button>
                      </Radio.Group>
                    </Space>
                    {draftReadiness.status === "not-ready" ? (
                      <Tag color="error" style={{ marginInlineEnd: 0 }}>
                        存在阻断项，正式发布模式已锁定为仅预览
                      </Tag>
                    ) : null}
                  </div>
                ) : null}
              </div>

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
                系统将生成多语言候选并预留域名。通过核验且管理员批准后，正式站才会对外可见。
              </p>
            </div>
          </Form>

          {created && (
            <Result
              status={created.build_outcome === "blocked" ? "warning" : "success"}
              title={created.name + " 已生成候选"}
              subTitle={"共 " + created.pages_count + " 个页面。请核验资料和浏览器效果，正式站尚未发布。"}
              extra={[
                <SitePreview key="preview" site={created} />,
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
                  查看六个角色的建站过程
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
        {buildRunSlug ? <BuildRunTimeline slug={buildRunSlug} key={buildRunSlug} onChange={() => { void fetchSites().then(setSites).catch(() => undefined); onSiteChanged(); }} /> : null}
      </Drawer>

      <Drawer
        title={
          readinessDrawerSlug
            ? `建站就绪度与补料清单 · ${readinessDrawerSlug}`
            : "建站就绪度"
        }
        width={760}
        open={!!readinessDrawerSlug}
        onClose={() => setReadinessDrawerSlug(null)}
        extra={
          isAdmin && readinessDrawerSlug ? (
            <Popconfirm
              title={
                siteReadiness?.status === "not-ready"
                  ? "当前为仅预览模式，确认生成预览候选？"
                  : "确认重新构建独立站候选？"
              }
              description={
                siteReadiness?.status === "not-ready"
                  ? "存在零产品或零联系方式阻断项，正式发布模式已锁定，本次仅生成预览候选。"
                  : "将按最新企业资料与降级策略重新构建隔离候选，正式站保持不变。"
              }
              okText={
                siteReadiness?.status === "not-ready" ? "仅预览重建" : "开始重建"
              }
              cancelText="取消"
              disabled={
                siteReadinessLoading ||
                Boolean(rebuildingSlug) ||
                (siteReadiness?.status === "not-ready" &&
                  !siteReadiness.can_preview)
              }
              onConfirm={() => void triggerSiteRebuildFromDrawer(readinessDrawerSlug)}
            >
              <Button
                type="primary"
                size="small"
                icon={<ThunderboltOutlined />}
                loading={rebuildingSlug === readinessDrawerSlug}
                disabled={
                  siteReadinessLoading ||
                  (siteReadiness?.status === "not-ready" &&
                    !siteReadiness.can_preview)
                }
              >
                {siteReadiness?.status === "not-ready"
                  ? siteReadiness.can_preview
                    ? "仅预览重建（锁定不可发布）"
                    : "补齐产品后可重建"
                  : siteReadiness?.status === "ready-with-downgrade"
                    ? "降级重建候选"
                    : "重新构建候选"}
              </Button>
            </Popconfirm>
          ) : null
        }
      >
        <BuildReadinessPanel
          readiness={siteReadiness}
          loading={siteReadinessLoading}
          error={siteReadinessError}
          onRefresh={
            readinessDrawerSlug
              ? () => void loadSiteReadinessDrawer(readinessDrawerSlug)
              : undefined
          }
        />
      </Drawer>
    </div>
  );
}

/** 建站就绪度状态视觉配置（绿色可发布 / 琥珀色可降级构建 / 红色仅允许预览）。 */
export const READINESS_STATUS_META: Record<
  BuildReadiness["status"],
  {
    tagColor: "success" | "warning" | "error";
    alertType: "success" | "warning" | "error";
    label: string;
  }
> = {
  ready: {
    tagColor: "success",
    alertType: "success",
    label: "可发布",
  },
  "ready-with-downgrade": {
    tagColor: "warning",
    alertType: "warning",
    label: "可降级构建",
  },
  "not-ready": {
    tagColor: "error",
    alertType: "error",
    label: "仅允许预览",
  },
};

export interface BuildReadinessPanelProps {
  readiness: BuildReadiness | null;
  loading?: boolean;
  error?: string;
  title?: string;
  onRefresh?: () => void;
}

/** 将 BuildReadiness 统一解析为含目标页面与位置的结构化补料项数组。 */
export function resolveReadinessSupplementItems(
  readiness: BuildReadiness
): SupplementItem[] {
  if (readiness.supplement_items?.length) {
    return readiness.supplement_items;
  }
  return readiness.gaps.map((gap, index) => ({
    id: `${gap.code}-${gap.field}-${index}`,
    category: gap.code,
    title: gap.item,
    what_missing: gap.item,
    why_needed: gap.why,
    accepted_formats: gap.accepted_formats,
    ...(gap.page ? { page: gap.page } : {}),
    ...(gap.slot ? { slot: gap.slot } : {}),
    blocking: gap.severity === "blocker",
  }));
}

/** 通用建站就绪度与结构化补料清单面板：用于新建向导与既有站点构建前展示门禁状态、降级规则与目标页面/位置缺口。 */
export function BuildReadinessPanel({
  readiness,
  loading = false,
  error = "",
  title = "建站就绪度检查",
  onRefresh,
}: BuildReadinessPanelProps) {
  const statusMeta = readiness ? READINESS_STATUS_META[readiness.status] : null;
  const items = readiness ? resolveReadinessSupplementItems(readiness) : [];

  /** 将当前就绪度补料清单导出为中文 Markdown 文件，便于直接转交客户补齐。 */
  const exportMarkdown = () => {
    if (!readiness?.supplement_markdown) return;
    const url = URL.createObjectURL(
      new Blob([readiness.supplement_markdown], {
        type: "text/markdown;charset=utf-8",
      })
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = `readiness-supplement-${readiness.slug}.md`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <Card
      size="small"
      loading={loading}
      title={
        <Space size={8} wrap>
          <span>{title}</span>
          {statusMeta ? (
            <Tag color={statusMeta.tagColor} style={{ marginInlineEnd: 0 }}>
              {statusMeta.label}
            </Tag>
          ) : null}
          {readiness?.status === "not-ready" ? (
            <Tag color="error" style={{ marginInlineEnd: 0 }}>
              正式发布已锁定 · 仅预览
            </Tag>
          ) : null}
        </Space>
      }
      extra={
        <Space size={6} wrap>
          {readiness?.supplement_markdown ? (
            <Button
              size="small"
              icon={<DownloadOutlined />}
              onClick={exportMarkdown}
            >
              导出补料清单
            </Button>
          ) : null}
          {onRefresh ? (
            <Button
              size="small"
              icon={<ReloadOutlined />}
              loading={loading}
              onClick={onRefresh}
            >
              重新检查
            </Button>
          ) : null}
        </Space>
      }
    >
      {error ? (
        <Alert type="error" showIcon message={error} />
      ) : readiness && statusMeta ? (
        <Space direction="vertical" size={10} style={{ width: "100%" }}>
          <Alert
            type={statusMeta.alertType}
            showIcon
            message={readiness.summary}
            description={
              readiness.downgrades.length > 0 ? (
                <ul style={{ margin: "4px 0 0", paddingInlineStart: 18 }}>
                  {readiness.downgrades.map((rule) => (
                    <li key={rule}>{rule}</li>
                  ))}
                </ul>
              ) : undefined
            }
          />

          <Space size={6} wrap>
            <Tag color="blue" style={{ marginInlineEnd: 0 }}>
              完整详情：{readiness.product_tiers.full_detail} 款
            </Tag>
            <Tag color="gold" style={{ marginInlineEnd: 0 }}>
              降级询盘：{readiness.product_tiers.inquiry_detail} 款
            </Tag>
            <Tag style={{ marginInlineEnd: 0 }}>
              纯系列概览：{readiness.product_tiers.series_only} 项
            </Tag>
            <Tag color={items.length ? "orange" : "success"} style={{ marginInlineEnd: 0 }}>
              补料清单：{items.length} 项
            </Tag>
          </Space>

          {items.length > 0 ? (
            <Table<SupplementItem>
              size="small"
              rowKey="id"
              pagination={{ pageSize: 6, hideOnSinglePage: true }}
              dataSource={items}
              scroll={{ x: 640 }}
              columns={[
                {
                  title: "级别",
                  dataIndex: "blocking",
                  width: 78,
                  render: (blocking: boolean) => (
                    <Tag color={blocking ? "error" : "warning"} style={{ marginInlineEnd: 0 }}>
                      {blocking ? "阻断" : "降级/建议"}
                    </Tag>
                  ),
                },
                {
                  title: "目标页面 / 位置",
                  width: 170,
                  render: (_, row) => (
                    <Space direction="vertical" size={2}>
                      <span className="mono-chip">{row.page ?? "全站"}</span>
                      {row.slot ? (
                        <Typography.Text type="secondary" style={{ fontSize: 11.5 }}>
                          位置：{row.slot}
                        </Typography.Text>
                      ) : null}
                    </Space>
                  ),
                },
                {
                  title: "缺失项",
                  dataIndex: "what_missing",
                  render: (text: string, row) => (
                    <div>
                      <div>{text}</div>
                      <Typography.Text type="secondary" style={{ fontSize: 11.5 }}>
                        {row.why_needed}
                      </Typography.Text>
                    </div>
                  ),
                },
                {
                  title: "可接受格式",
                  dataIndex: "accepted_formats",
                  width: 210,
                },
              ]}
            />
          ) : (
            <Alert
              type="success"
              showIcon
              message="所有必备与推荐资料齐全，无需额外补料。"
            />
          )}
        </Space>
      ) : (
        <Alert
          type="info"
          showIcon
          message="正在准备建站就绪度评估结果..."
        />
      )}
    </Card>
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
