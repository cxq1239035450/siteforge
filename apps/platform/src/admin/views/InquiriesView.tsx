"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  Alert,
  Button,
  Card,
  Descriptions,
  Drawer,
  Empty,
  Form,
  Input,
  Modal,
  Select,
  Space,
  Table,
  Tag,
  Typography,
  message,
} from "antd";
import type { TableProps } from "antd";
import {
  ArrowRightOutlined,
  CheckCircleOutlined,
  CopyOutlined,
  DownloadOutlined,
  EyeOutlined,
  FileTextOutlined,
  MailOutlined,
  PhoneOutlined,
  QuestionCircleOutlined,
  ReloadOutlined,
  SaveOutlined,
  SearchOutlined,
  ShoppingOutlined,
} from "@ant-design/icons";
import type {
  ArticleLayout,
  ArticleOrigin,
  InquiryCrmCounts,
  InquiryLineItem,
  InquiryStatus,
  ProductEntity,
  SessionProfile,
  SiteInquiryCollection,
  SiteInquiryItem,
} from "@siteforge/contracts";
import {
  convertInquiryToFaq,
  downloadSiteInquiriesCsv,
  fetchSiteInquiries,
  fetchSiteProducts,
  updateSiteInquiryCrm,
} from "../api";

/** 跨模块传递至文章工作室的选题预填参数。 */
export interface ArticleTopicPrefill {
  topic: string;
  angle?: string;
  category?: string;
  layout?: ArticleLayout;
  relatedProductSlugs?: string[];
  origin?: ArticleOrigin;
  originRef?: string;
}

/** 控制台统一跨模块导航可选参数。 */
export interface AdminNavigateOptions {
  siteSlug?: string;
  subTab?: string;
  route?: string;
  focusProductSku?: string;
  articleTopic?: ArticleTopicPrefill;
}

interface InquiriesViewProps {
  selectedSiteSlug: string;
  session?: SessionProfile;
  isAdmin?: boolean;
  onNavigate?: (tab: string, options?: AdminNavigateOptions) => void;
  onSiteChanged?: () => void;
}

interface ConvertFaqFormValues {
  product_slug?: string;
  question_zh?: string;
  answer_zh?: string;
  question_en?: string;
  answer_en?: string;
}

const STATUS_META: Record<
  InquiryStatus,
  { label: string; color: string; pillTone: string }
> = {
  new: { label: "待处理", color: "volcano", pillTone: "is-new" },
  contacted: { label: "跟进中", color: "processing", pillTone: "is-contacted" },
  quoted: { label: "已报价", color: "purple", pillTone: "is-quoted" },
  won: { label: "已成交", color: "success", pillTone: "is-won" },
  archived: { label: "已归档", color: "default", pillTone: "is-archived" },
  spam: { label: "垃圾询盘", color: "error", pillTone: "is-spam" },
};

const STATUS_ORDER: InquiryStatus[] = [
  "new",
  "contacted",
  "quoted",
  "won",
  "archived",
  "spam",
];

const REQUEST_TYPE_LABELS: Record<string, string> = {
  quote: "询价报价",
  rfq: "正式询价",
  sample: "申请寄样",
  technical: "技术咨询",
  catalog: "索取目录",
  oem: "OEM / 定制咨询",
  general: "常规咨询",
};

const emptyCounts: InquiryCrmCounts = {
  total: 0,
  new: 0,
  contacted: 0,
  quoted: 0,
  won: 0,
  archived: 0,
  spam: 0,
};

const emptyCollection: SiteInquiryCollection = {
  list: [],
  total: 0,
  page: 1,
  page_size: 15,
  status_counts: emptyCounts,
  locales: [],
};

/** 校验并格式化询盘时间戳，遇到非法或空日期时安全返回占位符。 */
function formatInquiryDate(raw?: string): string {
  if (!raw) return "-";
  const date = new Date(raw);
  const time = date.getTime();
  if (!Number.isFinite(time) || time <= 0) return "-";
  return date.toLocaleString("zh-CN", { hour12: false });
}

/** 将英文咨询类型标识映射为运营友好的中文标签。 */
function formatRequestType(raw?: string): string {
  if (!raw?.trim()) return "";
  const normalized = raw.trim().toLowerCase();
  return REQUEST_TYPE_LABELS[normalized] ?? raw.trim();
}

/** 将文本安全复制到剪贴板，便于粘贴至企业微信、飞书或外部 CRM。 */
async function copyPlainText(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // 回退至临时文本域复制
    }
  }
  if (typeof document === "undefined") return false;
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    textarea.remove();
  }
}

/** 生成结构化的询盘跟进摘要纯文本（含联系方式、咨询产品、BOM 询价清单与需求说明）。 */
function buildInquirySummaryText(item: SiteInquiryItem): string {
  const statusLabel = STATUS_META[item.status ?? "new"].label;
  const lines: string[] = [
    `【客户询盘摘要】`,
    `所属站点：${item.tenant_id}`,
    `提交时间：${formatInquiryDate(item.received_at)}`,
    `来源语种：/${(item.locale || "en").toUpperCase()}`,
    `跟进状态：${statusLabel}${item.owner ? `（负责人：${item.owner}）` : ""}`,
    `联系人与公司：${item.full_name || "-"}`,
    `联系邮箱：${item.email || "-"}`,
    `电话 / WhatsApp：${item.phone || "-"}`,
  ];

  if (item.request_type) {
    lines.push(`咨询类型：${formatRequestType(item.request_type)}`);
  }
  if (item.quantity) {
    lines.push(`采购数量：${item.quantity}`);
  }
  if (
    item.product_context &&
    (item.product_context.product_name || item.product_context.sku)
  ) {
    const productParts = [
      item.product_context.product_name,
      item.product_context.sku ? `SKU: ${item.product_context.sku}` : "",
      item.product_context.specifications,
    ].filter(Boolean);
    lines.push(`意向产品：${productParts.join(" · ")}`);
  }
  if (item.line_items && item.line_items.length > 0) {
    lines.push(`多型号询价清单（共 ${item.line_items.length} 项）：`);
    item.line_items.forEach((row, idx) => {
      const parts = [
        `${idx + 1}. ${row.product_name}`,
        row.sku ? `SKU: ${row.sku}` : "",
        row.quantity ? `数量: ${row.quantity}` : "",
        row.specifications ? `规格: ${row.specifications}` : "",
      ].filter(Boolean);
      lines.push(`   ${parts.join(" | ")}`);
    });
  }
  if (item.requirements?.trim()) {
    lines.push(`采购需求与规格说明：\n${item.requirements.trim()}`);
  }
  if (item.notes?.trim()) {
    lines.push(`内部跟进备注：\n${item.notes.trim()}`);
  }
  return lines.join("\n");
}

/** 清理买家需求文本中的个人邮箱与电话号码，避免带入公开文章选题切入角度。 */
function sanitizeInquirySnippet(raw: string, maxLen: number): string {
  const cleaned = raw
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "")
    .replace(/(?:\+?\d[\d\s()-]{6,}\d)/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "";
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, Math.max(1, maxLen - 1)).trimEnd()}…`;
}

/** 从客户询盘上下文与多型号清单提取关联产品标识，用于精准绑定文章推荐产品。 */
function extractRelatedProductSlugs(
  item: SiteInquiryItem,
  products: ProductEntity[]
): string[] {
  const slugs = new Set<string>();
  const skuToSlug = new Map<string, string>();
  const nameToSlug = new Map<string, string>();
  for (const product of products) {
    if (product.sku?.trim()) {
      skuToSlug.set(product.sku.trim().toLowerCase(), product.slug);
    }
    for (const label of Object.values(product.names)) {
      if (label?.trim()) {
        nameToSlug.set(label.trim().toLowerCase(), product.slug);
      }
    }
  }

  for (const row of item.line_items ?? []) {
    if (row.slug?.trim()) {
      slugs.add(row.slug.trim());
    } else if (row.sku?.trim()) {
      const matched = skuToSlug.get(row.sku.trim().toLowerCase());
      if (matched) slugs.add(matched);
    } else if (row.product_name?.trim()) {
      const matched = nameToSlug.get(row.product_name.trim().toLowerCase());
      if (matched) slugs.add(matched);
    }
  }

  const sourcePage = item.product_context?.source_page?.trim() ?? "";
  const routeMatch = sourcePage.match(/\/products\/([a-z0-9-]+)/i);
  if (routeMatch?.[1]) {
    slugs.add(routeMatch[1].toLowerCase());
  }
  if (item.product_context?.sku?.trim()) {
    const matched = skuToSlug.get(item.product_context.sku.trim().toLowerCase());
    if (matched) slugs.add(matched);
  }
  if (item.product_context?.product_name?.trim()) {
    const matched = nameToSlug.get(
      item.product_context.product_name.trim().toLowerCase()
    );
    if (matched) slugs.add(matched);
  }

  return Array.from(slugs).slice(0, 6);
}

/** 根据单条买家询盘与产品上下文构建脱敏的 B2B 采购选型文章选题预填载荷。 */
function buildInquiryArticleTopic(
  item: SiteInquiryItem,
  products: ProductEntity[]
): ArticleTopicPrefill {
  const reqTypeNorm = item.request_type?.trim().toLowerCase() ?? "";
  const reqTypeLabel = formatRequestType(item.request_type);
  const primaryProductName =
    item.product_context?.product_name?.trim() ||
    item.line_items?.[0]?.product_name?.trim() ||
    item.product_context?.sku?.trim() ||
    "";
  const bomCount = item.line_items?.length ?? 0;
  const snippet = sanitizeInquirySnippet(item.requirements ?? "", 140);

  let topic = "";
  if (primaryProductName) {
    const subject =
      bomCount > 1
        ? `${primaryProductName} 等 ${bomCount} 款关联型号`
        : primaryProductName;
    if (reqTypeNorm === "sample") {
      topic = `${subject} 采购打样流程与核心验收选型指南`;
    } else if (reqTypeNorm === "oem") {
      topic = `${subject} OEM 定制规格与批量采购选型指南`;
    } else if (reqTypeNorm === "technical") {
      topic = `${subject} 核心技术参数解析与工况选型指南`;
    } else {
      topic = `${subject} B2B 采购选型与核验规格指南`;
    }
  } else if (snippet) {
    const shortLead = snippet.slice(0, 42).replace(/[，。,.；;：:]+$/, "");
    topic = `${shortLead}：B2B 采购选型与技术验收指南`;
  } else {
    topic = "买家高频采购需求解析与产品规格选型指南";
  }

  const angleParts: string[] = [];
  if (reqTypeLabel) angleParts.push(`询盘诉求：${reqTypeLabel}`);
  if (primaryProductName) {
    const skuText = item.product_context?.sku?.trim()
      ? `（SKU: ${item.product_context.sku.trim()}）`
      : "";
    angleParts.push(`焦点产品：${primaryProductName}${skuText}`);
  }
  if (item.product_context?.specifications?.trim()) {
    angleParts.push(
      `关注规格：${sanitizeInquirySnippet(item.product_context.specifications, 80)}`
    );
  }
  if (item.quantity?.trim()) {
    angleParts.push(`采购批量：${item.quantity.trim()}`);
  }
  if (snippet) {
    angleParts.push(`买家重点问题：${snippet}`);
  }

  const angle =
    angleParts.length > 0
      ? `基于真实买家采购场景（${angleParts.join("；")}），结合站点核验参数与质量认证，系统梳理选型对比要点、验收标准与常见疑问解答。`.slice(
          0,
          390
        )
      : "基于真实 B2B 买家采购咨询，结合企业核验产品参数与质量标准，提供清晰可落地的选型对比与采购决策参考。";

  const relatedProductSlugs = extractRelatedProductSlugs(item, products);

  return {
    topic: topic.slice(0, 235),
    angle,
    category: "Buyer Guide",
    layout: "editorial-guide",
    ...(relatedProductSlugs.length > 0 ? { relatedProductSlugs } : {}),
    origin: "inquiry",
    originRef: item.id,
  };
}

/** 切换站点时一并销毁旧列表、筛选词与详情抽屉状态。 */
export function InquiriesView({
  selectedSiteSlug,
  session,
  isAdmin,
  onNavigate,
  onSiteChanged,
}: InquiriesViewProps) {
  return selectedSiteSlug ? (
    <SiteInquiries
      key={selectedSiteSlug}
      selectedSiteSlug={selectedSiteSlug}
      session={session}
      isAdmin={isAdmin}
      onNavigate={onNavigate}
      onSiteChanged={onSiteChanged}
    />
  ) : (
    <Card className="panel-card">
      <Empty description="请先选择已授权的企业站点">
        {onNavigate ? (
          <Button type="primary" onClick={() => onNavigate("sites")}>
            前往站点管理
          </Button>
        ) : null}
      </Empty>
    </Card>
  );
}

/** 渲染单站客户询盘 CRM 闭环视图：状态流转、多型号 BOM 展示、备注负责人、CSV 导出与一键转待审 FAQ / 文章选题。 */
function SiteInquiries({
  selectedSiteSlug,
  session,
  isAdmin: isAdminProp,
  onNavigate,
  onSiteChanged,
}: InquiriesViewProps) {
  const isAdmin = isAdminProp ?? session?.role === "admin";
  const [messageApi, contextHolder] = message.useMessage();
  const [faqForm] = Form.useForm<ConvertFaqFormValues>();
  const [error, setError] = useState("");
  const [collection, setCollection] =
    useState<SiteInquiryCollection>(emptyCollection);
  const [statusFilter, setStatusFilter] = useState<InquiryStatus | "">("");
  const [localeFilter, setLocaleFilter] = useState<string>("");
  const [keyword, setKeyword] = useState("");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [savingDetail, setSavingDetail] = useState(false);
  const [revision, setRevision] = useState(0);
  const [selected, setSelected] = useState<SiteInquiryItem | null>(null);
  const [drawerStatus, setDrawerStatus] = useState<InquiryStatus>("new");
  const [drawerOwner, setDrawerOwner] = useState("");
  const [drawerNotes, setDrawerNotes] = useState("");
  const [faqModalOpen, setFaqModalOpen] = useState(false);
  const [convertingFaq, setConvertingFaq] = useState(false);
  const [siteProducts, setSiteProducts] = useState<ProductEntity[]>([]);
  const [productsLoaded, setProductsLoaded] = useState(false);
  const [lastCreatedDraftId, setLastCreatedDraftId] = useState("");

  useEffect(() => {
    if (!selectedSiteSlug) return;
    let active = true;
    setLoading(true);
    setError("");
    const timer = window.setTimeout(() => {
      fetchSiteInquiries(selectedSiteSlug, {
        keyword: keyword.trim() || undefined,
        status: statusFilter || undefined,
        locale: localeFilter || undefined,
        page,
        page_size: 15,
      })
        .then((data) => {
          if (!active) return;
          if (data.list.some((entry) => entry.tenant_id !== selectedSiteSlug)) {
            throw new Error("询盘记录与当前站点不符，请重新读取");
          }
          setCollection(data);
        })
        .catch((err) => {
          if (active) {
            setError(err instanceof Error ? err.message : "读取站点询盘失败");
          }
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 180);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [selectedSiteSlug, keyword, statusFilter, localeFilter, page, revision]);

  /** 打开单条询盘详情抽屉并同步 CRM 编辑器草稿字段，同时按需预热站点产品目录供转 FAQ / 转文章匹配。 */
  const openInquiryDrawer = (item: SiteInquiryItem) => {
    setSelected(item);
    setDrawerStatus(item.status ?? "new");
    setDrawerOwner(item.owner ?? "");
    setDrawerNotes(item.notes ?? "");
    setLastCreatedDraftId("");
    if (!productsLoaded) {
      fetchSiteProducts(selectedSiteSlug)
        .then((payload) => {
          setSiteProducts(payload.products);
          setProductsLoaded(true);
        })
        .catch(() => {
          // 产品目录加载失败时不阻塞详情查看
        });
    }
  };

  /** 将当前客户询盘一键转化为 B2B 采购指南选题并跳转至文章中心自设计生成。 */
  const handleConvertToArticleTopic = (item: SiteInquiryItem) => {
    if (!onNavigate) return;
    const articleTopic = buildInquiryArticleTopic(item, siteProducts);
    setSelected(null);
    onNavigate("articles", {
      siteSlug: selectedSiteSlug,
      articleTopic,
    });
  };

  /** 将服务端返回的最新询盘记录同步到当前列表、状态汇总与详情抽屉。 */
  const applyUpdatedInquiry = (
    updated: SiteInquiryItem,
    previousStatus?: InquiryStatus
  ) => {
    const nextStatus = updated.status ?? "new";
    setCollection((prev) => {
      const nextList = prev.list.map((row) =>
        row.id === updated.id ? updated : row
      );
      let nextCounts = prev.status_counts;
      if (nextCounts && previousStatus && previousStatus !== nextStatus) {
        nextCounts = {
          ...nextCounts,
          [previousStatus]: Math.max(0, nextCounts[previousStatus] - 1),
          [nextStatus]: nextCounts[nextStatus] + 1,
        };
      }
      return {
        ...prev,
        list: nextList,
        status_counts: nextCounts,
      };
    });
    setSelected((prev) => {
      if (!prev || prev.id !== updated.id) return prev;
      setDrawerStatus(nextStatus);
      setDrawerOwner(updated.owner ?? "");
      setDrawerNotes(updated.notes ?? "");
      return updated;
    });
  };

  /** 在表格行内快速切换单条询盘的 CRM 跟进状态并同步侧栏红点计数。 */
  const handleInlineStatusChange = async (
    item: SiteInquiryItem,
    nextStatus: InquiryStatus
  ) => {
    const prevStatus = item.status ?? "new";
    if (prevStatus === nextStatus) return;
    try {
      setUpdatingId(item.id);
      const updated = await updateSiteInquiryCrm(selectedSiteSlug, {
        id: item.id,
        status: nextStatus,
      });
      applyUpdatedInquiry(updated, prevStatus);
      messageApi.success(`已更新为「${STATUS_META[nextStatus].label}」`);
      if (statusFilter && statusFilter !== nextStatus) {
        setRevision((v) => v + 1);
      }
      onSiteChanged?.();
    } catch (err) {
      messageApi.error(
        err instanceof Error ? err.message : "更新询盘状态失败"
      );
    } finally {
      setUpdatingId(null);
    }
  };

  /** 保存详情抽屉中的跟进状态、负责人与跟进备注。 */
  const handleSaveDrawerCrm = async () => {
    if (!selected) return;
    const prevStatus = selected.status ?? "new";
    try {
      setSavingDetail(true);
      const updated = await updateSiteInquiryCrm(selectedSiteSlug, {
        id: selected.id,
        status: drawerStatus,
        owner: drawerOwner.trim(),
        notes: drawerNotes,
      });
      applyUpdatedInquiry(updated, prevStatus);
      messageApi.success("跟进记录已保存");
      if (statusFilter && statusFilter !== drawerStatus) {
        setRevision((v) => v + 1);
      }
      onSiteChanged?.();
    } catch (err) {
      messageApi.error(
        err instanceof Error ? err.message : "保存跟进记录失败"
      );
    } finally {
      setSavingDetail(false);
    }
  };

  /** 按当前筛选条件导出带 UTF-8 BOM 的 CSV 询盘报表。 */
  const handleExportCsv = async () => {
    try {
      setExporting(true);
      await downloadSiteInquiriesCsv(selectedSiteSlug, {
        keyword: keyword.trim() || undefined,
        status: statusFilter || undefined,
        locale: localeFilter || undefined,
      });
      messageApi.success("已开始下载询盘 CSV 报表");
    } catch (err) {
      messageApi.error(err instanceof Error ? err.message : "导出 CSV 失败");
    } finally {
      setExporting(false);
    }
  };

  /** 复制完整客户询盘摘要到剪贴板，便于团队沟通或录入外部系统。 */
  const handleCopySummary = async (item: SiteInquiryItem) => {
    const ok = await copyPlainText(buildInquirySummaryText(item));
    if (ok) {
      messageApi.success("已复制询盘摘要，可直接粘贴至微信或 CRM");
    } else {
      messageApi.warning("复制失败，请手动选中复制");
    }
  };

  /** 打开将当前买家询盘转化为维护飞轮待审 FAQ 的弹窗，并按需加载产品目录供选择。 */
  const openConvertFaqModal = async () => {
    if (!selected) return;
    setFaqModalOpen(true);
    faqForm.resetFields();
    if (!productsLoaded) {
      try {
        const payload = await fetchSiteProducts(selectedSiteSlug);
        setSiteProducts(payload.products);
        setProductsLoaded(true);
      } catch {
        // 即使产品目录暂不可用，仍可由服务端自动匹配首个产品
      }
    }
  };

  /** 提交将当前买家询盘转为维护飞轮待审 FAQ 草案，并回写关联标记。 */
  const handleConvertFaq = async () => {
    if (!selected) return;
    try {
      const values = await faqForm.validateFields();
      setConvertingFaq(true);
      const question: Record<string, string> = {};
      const answer: Record<string, string> = {};
      if (values.question_zh?.trim()) question.zh = values.question_zh.trim();
      if (values.question_en?.trim()) question.en = values.question_en.trim();
      if (values.answer_zh?.trim()) answer.zh = values.answer_zh.trim();
      if (values.answer_en?.trim()) answer.en = values.answer_en.trim();

      const result = await convertInquiryToFaq(selectedSiteSlug, {
        action: "convert_to_faq",
        id: selected.id,
        ...(values.product_slug ? { product_slug: values.product_slug } : {}),
        ...(Object.keys(question).length > 0 ? { question } : {}),
        ...(Object.keys(answer).length > 0 ? { answer } : {}),
      });
      applyUpdatedInquiry(result.inquiry);
      setLastCreatedDraftId(result.draft_id);
      setFaqModalOpen(false);
      faqForm.resetFields();
      messageApi.success("已生成待审 FAQ 草案，可前往「运维与 FAQ」审核上线");
      onSiteChanged?.();
    } catch (err) {
      if (err instanceof Error) {
        messageApi.error(err.message);
      }
    } finally {
      setConvertingFaq(false);
    }
  };

  const counts = collection.status_counts ?? emptyCounts;
  const statusSelectOptions = useMemo(
    () =>
      STATUS_ORDER.map((status) => ({
        value: status,
        label: STATUS_META[status].label,
      })),
    []
  );

  const localeOptions = useMemo(() => {
    const base = [{ value: "", label: "全部语种" }];
    for (const loc of collection.locales ?? []) {
      base.push({ value: loc, label: `/${loc.toUpperCase()}` });
    }
    return base;
  }, [collection.locales]);

  const productOptions = useMemo(
    () =>
      siteProducts.map((product) => ({
        value: product.slug,
        label: `${product.names.zh || product.names.en || product.slug}${
          product.sku ? ` (${product.sku})` : ""
        }`,
      })),
    [siteProducts]
  );

  const bomColumns: TableProps<InquiryLineItem>["columns"] = [
    {
      title: "产品名称",
      dataIndex: "product_name",
      render: (val: string) => (
        <strong style={{ color: "#0f172a" }}>{val}</strong>
      ),
    },
    {
      title: "型号 / SKU",
      dataIndex: "sku",
      width: 120,
      render: (sku?: string) =>
        sku ? <span className="mono-chip">{sku}</span> : "-",
    },
    {
      title: "数量",
      dataIndex: "quantity",
      width: 90,
      render: (qty?: string) => qty || "-",
    },
    {
      title: "规格说明",
      dataIndex: "specifications",
      render: (spec?: string) => spec || "-",
    },
  ];

  const columns: TableProps<SiteInquiryItem>["columns"] = [
    {
      title: "提交时间",
      dataIndex: "received_at",
      width: 162,
      render: (val: string) => (
        <span
          className="muted-text"
          style={{ fontSize: 12.5, fontVariantNumeric: "tabular-nums" }}
        >
          {formatInquiryDate(val)}
        </span>
      ),
    },
    {
      title: "联系人与联系方式",
      width: 225,
      render: (_, item) => (
        <div>
          <Space size={6} wrap>
            <strong style={{ color: "#0f172a" }}>
              {item.full_name || "未填姓名"}
            </strong>
            <Tag color="geekblue" style={{ marginInlineEnd: 0 }}>
              /{(item.locale || "en").toUpperCase()}
            </Tag>
          </Space>
          <div style={{ marginTop: 4, display: "grid", gap: 2 }}>
            {item.email ? (
              <a
                href={`mailto:${item.email}`}
                style={{ fontSize: 12.5, wordBreak: "break-all" }}
              >
                <MailOutlined /> {item.email}
              </a>
            ) : null}
            {item.phone ? (
              <a
                href={`tel:${item.phone}`}
                style={{ fontSize: 12.5, color: "#475569" }}
              >
                <PhoneOutlined /> {item.phone}
              </a>
            ) : null}
          </div>
        </div>
      ),
    },
    {
      title: "采购需求与规格说明",
      render: (_, item) => {
        const bomCount = item.line_items?.length ?? 0;
        const reqTypeLabel = formatRequestType(item.request_type);
        return (
          <div style={{ minWidth: 0 }}>
            <Space size={4} wrap style={{ marginBottom: 4 }}>
              {reqTypeLabel ? (
                <Tag color="blue" style={{ marginInlineEnd: 0 }}>
                  {reqTypeLabel}
                </Tag>
              ) : null}
              {item.quantity ? (
                <Tag style={{ marginInlineEnd: 0 }}>数量：{item.quantity}</Tag>
              ) : null}
              {item.product_context?.product_name ||
              item.product_context?.sku ? (
                <Tag
                  color="geekblue"
                  icon={<ShoppingOutlined />}
                  style={{ marginInlineEnd: 0 }}
                >
                  {item.product_context.product_name ||
                    item.product_context.sku}
                </Tag>
              ) : null}
              {bomCount > 0 ? (
                <Tag color="purple" style={{ marginInlineEnd: 0 }}>
                  多型号询价篮 · {bomCount} 项
                </Tag>
              ) : null}
              {item.linked_faq_draft_id ? (
                <Tag
                  color="success"
                  icon={<CheckCircleOutlined />}
                  style={{ marginInlineEnd: 0 }}
                >
                  已转 FAQ
                </Tag>
              ) : null}
            </Space>
            <Typography.Paragraph
              ellipsis={{ rows: 2 }}
              style={{ marginBottom: 0, color: "#334155", fontSize: 13 }}
            >
              {item.requirements || "（无补充文字说明）"}
            </Typography.Paragraph>
          </div>
        );
      },
    },
    {
      title: "跟进状态",
      dataIndex: "status",
      width: 138,
      render: (_, item) => {
        const status = item.status ?? "new";
        return (
          <Select<InquiryStatus>
            size="small"
            style={{ width: 112 }}
            aria-label={`更新 ${item.full_name} 的跟进状态`}
            value={status}
            loading={updatingId === item.id}
            disabled={updatingId === item.id}
            options={statusSelectOptions}
            onChange={(nextStatus) =>
              void handleInlineStatusChange(item, nextStatus)
            }
          />
        );
      },
    },
    {
      title: "负责人与备注",
      width: 150,
      render: (_, item) => (
        <div style={{ fontSize: 12.5 }}>
          <div style={{ color: item.owner ? "#0f172a" : "#94a3b8" }}>
            {item.owner || "未指派"}
          </div>
          {item.notes ? (
            <Typography.Text
              ellipsis
              className="muted-text"
              style={{ fontSize: 12, maxWidth: 130, display: "block" }}
            >
              {item.notes}
            </Typography.Text>
          ) : null}
        </div>
      ),
    },
    {
      title: "操作",
      width: 92,
      render: (_, item) => (
        <Button
          size="small"
          icon={<EyeOutlined />}
          onClick={() => openInquiryDrawer(item)}
        >
          详情
        </Button>
      ),
    },
  ];

  return (
    <div>
      {contextHolder}
      <div className="page-heading">
        <div>
          <h1>精确询盘与客户跟进</h1>
          <p>
            集中查看经防垃圾过滤后的真实客户采购询盘，支持状态流转、负责人与跟进备注、多型号询价清单查看、导出
            CSV 及一键转化为待审 FAQ。
          </p>
        </div>
        <Space wrap>
          <Button
            icon={<DownloadOutlined />}
            loading={exporting}
            onClick={() => void handleExportCsv()}
          >
            导出 CSV
          </Button>
          <Button
            icon={<ReloadOutlined />}
            loading={loading}
            onClick={() => setRevision((v) => v + 1)}
          >
            刷新询盘
          </Button>
        </Space>
      </div>

      <div className="sf-status-pills" role="group" aria-label="按询盘状态筛选">
        <button
          type="button"
          className={`sf-status-pill ${statusFilter === "" ? "is-active" : ""}`}
          aria-pressed={statusFilter === ""}
          onClick={() => {
            setStatusFilter("");
            setPage(1);
          }}
        >
          <span>全部</span>
          <span className="sf-status-pill-count">{counts.total}</span>
        </button>
        {STATUS_ORDER.map((status) => (
          <button
            key={status}
            type="button"
            className={`sf-status-pill ${STATUS_META[status].pillTone} ${
              statusFilter === status ? "is-active" : ""
            }`}
            aria-pressed={statusFilter === status}
            onClick={() => {
              setStatusFilter(status);
              setPage(1);
            }}
          >
            <span>{STATUS_META[status].label}</span>
            <span className="sf-status-pill-count">{counts[status]}</span>
          </button>
        ))}
      </div>

      <Card className="panel-card">
        <div className="sf-toolbar">
          <div className="sf-toolbar-title">
            <span>客户询盘列表</span>
            <span className="sf-count-pill">{collection.total}</span>
          </div>
          <Space wrap size={8}>
            <Select
              aria-label="按来源语种筛选"
              style={{ width: 120 }}
              value={localeFilter}
              options={localeOptions}
              onChange={(val) => {
                setLocaleFilter(val);
                setPage(1);
              }}
            />
            <search>
              <Input
                allowClear
                aria-label="搜索询盘"
                prefix={<SearchOutlined style={{ color: "#94a3b8" }} />}
                placeholder="搜索联系人、邮箱、电话、型号或需求"
                style={{ width: 290 }}
                value={keyword}
                onChange={(e) => {
                  setPage(1);
                  setKeyword(e.target.value);
                }}
              />
            </search>
          </Space>
        </div>

        {error ? (
          <Alert
            type="error"
            showIcon
            message="读取客户询盘失败"
            description={error}
            action={
              <Button size="small" onClick={() => setRevision((v) => v + 1)}>
                重试加载
              </Button>
            }
            style={{ marginBottom: 14 }}
          />
        ) : null}

        <Table<SiteInquiryItem>
          rowKey="id"
          loading={loading}
          scroll={{ x: 1020 }}
          columns={columns}
          dataSource={collection.list}
          locale={{
            emptyText: (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={
                  keyword.trim() || statusFilter || localeFilter
                    ? "没有符合筛选条件的询盘记录"
                    : "当前站点暂未收到客户询盘"
                }
              />
            ),
          }}
          pagination={{
            current: collection.page,
            pageSize: collection.page_size,
            total: collection.total,
            showSizeChanger: false,
            showTotal: (total) => `共 ${total} 条询盘`,
            onChange: (nextPage) => setPage(nextPage),
          }}
        />
      </Card>

      <Drawer
        title="客户询盘详情"
        width="min(620px, 100dvw)"
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
      >
        {selected ? (
          <Space direction="vertical" size={16} style={{ width: "100%" }}>
            <div className="inquiry-drawer-hero">
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "flex-start",
                  gap: 12,
                  flexWrap: "wrap",
                }}
              >
                <div>
                  <strong style={{ fontSize: 16, color: "#0f172a" }}>
                    {selected.full_name || "未填联系人"}
                  </strong>
                  <div
                    className="muted-text"
                    style={{ fontSize: 12.5, marginTop: 4 }}
                  >
                    提交于 {formatInquiryDate(selected.received_at)}
                  </div>
                </div>
                <Space size={6} wrap>
                  <Tag color="geekblue" style={{ marginInlineEnd: 0 }}>
                    /{(selected.locale || "en").toUpperCase()} 语种入口
                  </Tag>
                  <Tag
                    color={STATUS_META[selected.status ?? "new"].color}
                    style={{ marginInlineEnd: 0 }}
                  >
                    {STATUS_META[selected.status ?? "new"].label}
                  </Tag>
                </Space>
              </div>

              <Space wrap size={8} style={{ marginTop: 14 }}>
                {selected.email ? (
                  <Button
                    type="primary"
                    size="small"
                    icon={<MailOutlined />}
                    href={`mailto:${selected.email}`}
                  >
                    发送邮件回复
                  </Button>
                ) : null}
                {selected.phone ? (
                  <Button
                    size="small"
                    icon={<PhoneOutlined />}
                    href={`tel:${selected.phone}`}
                  >
                    拨打电话
                  </Button>
                ) : null}
                <Button
                  size="small"
                  icon={<CopyOutlined />}
                  onClick={() => void handleCopySummary(selected)}
                >
                  复制询盘摘要
                </Button>
                <Button
                  size="small"
                  icon={<QuestionCircleOutlined />}
                  onClick={() => void openConvertFaqModal()}
                >
                  {selected.linked_faq_draft_id
                    ? "再转一条待审 FAQ"
                    : "转为待审 FAQ"}
                </Button>
                {isAdmin && onNavigate ? (
                  <Button
                    size="small"
                    icon={<FileTextOutlined />}
                    onClick={() => handleConvertToArticleTopic(selected)}
                  >
                    转为文章选题
                  </Button>
                ) : null}
              </Space>
            </div>

            {selected.linked_faq_draft_id || lastCreatedDraftId ? (
              <Alert
                type="success"
                showIcon
                message="该询盘已生成维护飞轮待审 FAQ 草案"
                description="运营人员可在「运维与 FAQ」中编辑多语种问答并一键审核上线，持续提升站点转化与 AI 引用率。"
                action={
                  onNavigate ? (
                    <Button
                      size="small"
                      type="primary"
                      icon={<ArrowRightOutlined />}
                      onClick={() => {
                        setSelected(null);
                        onNavigate("maintain", { siteSlug: selectedSiteSlug });
                      }}
                    >
                      前往运维飞轮审核
                    </Button>
                  ) : null
                }
              />
            ) : null}

            <Descriptions
              column={1}
              bordered
              size="small"
              style={{ overflowWrap: "anywhere" }}
            >
              <Descriptions.Item label="所属站点">
                <span className="mono-chip">{selected.tenant_id}</span>
              </Descriptions.Item>
              <Descriptions.Item label="联系人与公司">
                <Typography.Text copyable>
                  {selected.full_name || "-"}
                </Typography.Text>
              </Descriptions.Item>
              <Descriptions.Item label="联系邮箱">
                {selected.email ? (
                  <Typography.Text copyable={{ text: selected.email }}>
                    <a href={`mailto:${selected.email}`}>{selected.email}</a>
                  </Typography.Text>
                ) : (
                  "-"
                )}
              </Descriptions.Item>
              <Descriptions.Item label="电话 / WhatsApp">
                {selected.phone ? (
                  <Typography.Text copyable={{ text: selected.phone }}>
                    <a href={`tel:${selected.phone}`}>{selected.phone}</a>
                  </Typography.Text>
                ) : (
                  "-"
                )}
              </Descriptions.Item>
              {selected.request_type ? (
                <Descriptions.Item label="咨询类型">
                  <Tag color="blue" style={{ marginInlineEnd: 0 }}>
                    {formatRequestType(selected.request_type)}
                  </Tag>
                </Descriptions.Item>
              ) : null}
              {selected.quantity ? (
                <Descriptions.Item label="目标采购数量">
                  {selected.quantity}
                </Descriptions.Item>
              ) : null}
              {selected.product_context &&
              (selected.product_context.product_name ||
                selected.product_context.sku ||
                selected.product_context.source_page) ? (
                <Descriptions.Item label="来源产品上下文">
                  <Space direction="vertical" size={4}>
                    <Space size={6} wrap>
                      {selected.product_context.product_name ? (
                        <strong>{selected.product_context.product_name}</strong>
                      ) : null}
                      {selected.product_context.sku ? (
                        <span className="mono-chip">
                          SKU: {selected.product_context.sku}
                        </span>
                      ) : null}
                    </Space>
                    {selected.product_context.specifications ? (
                      <span className="muted-text" style={{ fontSize: 12.5 }}>
                        规格：{selected.product_context.specifications}
                      </span>
                    ) : null}
                    {selected.product_context.source_page ? (
                      <span className="muted-text" style={{ fontSize: 12 }}>
                        来源页面：{selected.product_context.source_page}
                      </span>
                    ) : null}
                  </Space>
                </Descriptions.Item>
              ) : null}
            </Descriptions>

            {selected.line_items && selected.line_items.length > 0 ? (
              <div>
                <div className="inquiry-section-label">
                  多型号询价清单（BOM · 共 {selected.line_items.length} 项）
                </div>
                <Table<InquiryLineItem>
                  rowKey={(row, idx) =>
                    `${row.slug ?? row.sku ?? row.product_name}-${idx}`
                  }
                  size="small"
                  pagination={false}
                  columns={bomColumns}
                  dataSource={selected.line_items}
                  scroll={{ x: 460 }}
                />
              </div>
            ) : null}

            <div>
              <div className="inquiry-section-label">采购需求与规格说明</div>
              <div className="inquiry-requirements-box">
                <Typography.Paragraph
                  copyable={Boolean(selected.requirements?.trim())}
                  style={{
                    marginBottom: 0,
                    whiteSpace: "pre-wrap",
                    color: "#0f172a",
                    lineHeight: 1.65,
                  }}
                >
                  {selected.requirements?.trim() || "（客户未填写额外文字说明）"}
                </Typography.Paragraph>
              </div>
            </div>

            <Card
              size="small"
              title="CRM 跟进记录"
              extra={
                selected.updated_at ? (
                  <span className="muted-text" style={{ fontSize: 12 }}>
                    最近更新：{selected.updated_by || "系统"} ·{" "}
                    {formatInquiryDate(selected.updated_at)}
                  </span>
                ) : null
              }
            >
              <Space direction="vertical" size={12} style={{ width: "100%" }}>
                <div className="inquiry-crm-row">
                  <div>
                    <div className="inquiry-field-label">跟进状态</div>
                    <Select<InquiryStatus>
                      style={{ width: "100%" }}
                      value={drawerStatus}
                      options={statusSelectOptions}
                      onChange={(val) => setDrawerStatus(val)}
                    />
                  </div>
                  <div>
                    <div className="inquiry-field-label">跟进负责人</div>
                    <Input
                      maxLength={80}
                      placeholder="例如：林经理 / 外贸一组"
                      value={drawerOwner}
                      onChange={(e) => setDrawerOwner(e.target.value)}
                    />
                  </div>
                </div>
                <div>
                  <div className="inquiry-field-label">内部跟进备注</div>
                  <Input.TextArea
                    rows={3}
                    maxLength={2000}
                    showCount
                    placeholder="记录客户预算、已报价方案、样品进展或下次跟进时间..."
                    value={drawerNotes}
                    onChange={(e) => setDrawerNotes(e.target.value)}
                  />
                </div>
                <div style={{ display: "flex", justifyContent: "flex-end" }}>
                  <Button
                    type="primary"
                    icon={<SaveOutlined />}
                    loading={savingDetail}
                    onClick={() => void handleSaveDrawerCrm()}
                  >
                    保存跟进记录
                  </Button>
                </div>
              </Space>
            </Card>
          </Space>
        ) : null}
      </Drawer>

      <Modal
        title="将客户询盘转为待审 FAQ 草案"
        open={faqModalOpen}
        onCancel={() => {
          setFaqModalOpen(false);
          faqForm.resetFields();
        }}
        onOk={() => void handleConvertFaq()}
        okText="生成待审 FAQ"
        cancelText="取消"
        confirmLoading={convertingFaq}
        destroyOnClose
      >
        <Alert
          type="info"
          showIcon
          message="基于买家真实提问与站内核验产品参数起草问答，草稿会进入「运维与 FAQ」等待人工确认后上线，不会直接改动正式页面。"
          style={{ marginBottom: 16 }}
        />
        <Form<ConvertFaqFormValues>
          form={faqForm}
          layout="vertical"
          requiredMark="optional"
        >
          <Form.Item
            label="关联产品（可选，留空自动匹配）"
            name="product_slug"
          >
            <Select
              allowClear
              showSearch
              optionFilterProp="label"
              placeholder="默认按询盘上下文自动匹配对应产品"
              options={productOptions}
            />
          </Form.Item>
          <Form.Item
            label="自定义中文问题（可选，留空自动提炼）"
            name="question_zh"
          >
            <Input
              maxLength={400}
              placeholder="留空将根据客户询盘自动生成中文问题"
            />
          </Form.Item>
          <Form.Item
            label="自定义中文回复（可选，留空按核验参数生成）"
            name="answer_zh"
          >
            <Input.TextArea
              rows={2}
              maxLength={2000}
              placeholder="留空将基于关联产品的核验参数自动生成答复"
            />
          </Form.Item>
          <Form.Item
            label="自定义英文问题（可选，留空自动生成）"
            name="question_en"
          >
            <Input
              maxLength={400}
              placeholder="Leave blank to auto-generate in English"
            />
          </Form.Item>
          <Form.Item
            label="自定义英文回复（可选，留空自动生成）"
            name="answer_en"
          >
            <Input.TextArea
              rows={2}
              maxLength={2000}
              placeholder="Leave blank to auto-generate from verified specs"
            />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
