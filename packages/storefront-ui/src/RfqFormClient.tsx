"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import { imageMediaAttrs } from "./theme";
import {
  deriveCanonicalBlockKey,
  deriveCanonicalSlideKey,
  sfInteractiveControl,
  sfTarget,
} from "./studio-target";

export interface RfqProductContext {
  productName: string;
  sku: string;
  specifications: string;
  sourcePage: string;
}

export interface QuoteBasketItem {
  slug: string;
  productName: string;
  sku: string;
  quantity: string;
  specifications: string;
  sourcePage: string;
}

export interface RfqFormClientProps {
  product?: RfqProductContext;
  choices?: Record<string, RfqProductContext>;
  headingId: string;
  tenantId: string;
  locale: string;
  submitEndpoint: string;
  contactEmail?: string;
  customLabels?: {
    requirementsLabel?: string;
    requirementsHint?: string;
    submitLabel?: string;
  };
}

export interface ShowcaseFacetGroup {
  label: string;
  values: Array<{ value: string; count: number }>;
}

export interface ShowcaseCompareItem {
  slug: string;
  sku?: string;
  name: string;
  categoryName?: string;
  href: string;
  keyFacts: Array<{ label: string; value: string }>;
}

export interface GalleryImageItem {
  src: string;
  alt: string;
  width: number;
  height: number;
  mediaRole?: "cutout" | "scene" | "diagram" | "hero";
  focalPoint?: string;
}

export interface HeroCarouselSlide {
  id: string;
  slideKey?: string;
  eyebrow?: string;
  headline: string;
  subheadline?: string;
  ctaLabel: string;
  ctaHref: string;
  secondaryCtaLabel?: string;
  secondaryCtaHref?: string;
  image?: GalleryImageItem;
}

type SupportedLocale = "en" | "zh" | "vi";

const CLOSED_BY_ANY: Record<string, string> = { closedby: "any" };
const BASKET_EVENT = "sf:basket-change";
const COMPARE_EVENT = "sf:compare-toggle";
const COMPARE_SYNC_EVENT = "sf:compare-sync";
const MAX_BASKET_ITEMS = 25;
const AI_SOURCE_SESSION_KEY = "sf_ai_source_attribution";
const GENERIC_SUBMIT_LABEL_RE =
  /^(?:submit(?:\s+inquiry)?|send(?:\s+inquiry)?|提交(?:在线)?询盘|立即提交|gửi\s+yêu\s+cầu(?:\s+báo\s+giá)?)$/i;

/** 允许客户端选择的图纸与规格书附件扩展名白名单。 */
export const RFQ_ATTACHMENT_ALLOWED_EXTENSIONS = [
  "pdf",
  "step",
  "stp",
  "dxf",
  "dwg",
  "xlsx",
  "csv",
  "png",
  "jpg",
  "jpeg",
] as const;

/** 表单文件域 accept 属性字符串。 */
export const RFQ_ATTACHMENT_ACCEPT = RFQ_ATTACHMENT_ALLOWED_EXTENSIONS.map(
  (ext) => `.${ext}`
).join(",");

/** 客户端单附件体积上限（10 MB）。 */
export const RFQ_ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;

/** 将 URL query `?intent=` 参数映射为标准 RFQ 咨询分流项值，支持英文别名与精确值。 */
export function resolveIntentRequestType(intent?: string | null): string | null {
  const token = (intent ?? "").trim().toLowerCase();
  if (!token) return null;
  switch (token) {
    case "quote":
    case "quotation":
    case "rfq":
    case "pricing":
    case "selection-quotation":
      return "selection-quotation";
    case "oem":
    case "odm":
    case "custom":
    case "oem-odm-project":
      return "oem-odm-project";
    case "sample":
    case "samples":
    case "support":
    case "parts-support":
      return "parts-support";
    case "datasheet":
    case "datasheets":
    case "documents":
    case "document":
    case "spec":
    case "cad":
    case "iso":
    case "documents-datasheets":
      return "documents-datasheets";
    case "reseller":
    case "distributor":
    case "partner":
    case "dealer":
    case "reseller-distributor":
      return "reseller-distributor";
    default:
      return null;
  }
}

/** 校验客户端选择的附件扩展名与大小上限（<= 10MB），返回错误码或 null。 */
export function validateClientAttachment(
  file: Pick<File, "name" | "size">
): "empty" | "invalid-type" | "too-large" | null {
  const dotIdx = file.name.lastIndexOf(".");
  const ext = dotIdx > 0 ? file.name.slice(dotIdx + 1).toLowerCase() : "";
  if (
    !ext ||
    !(RFQ_ATTACHMENT_ALLOWED_EXTENSIONS as readonly string[]).includes(ext)
  ) {
    return "invalid-type";
  }
  if (file.size <= 0) return "empty";
  if (file.size > RFQ_ATTACHMENT_MAX_BYTES) return "too-large";
  return null;
}

/** 将字节数格式化为面向买家的轻量可读大小标签。 */
function formatAttachmentSize(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(bytes >= 5 * 1024 * 1024 ? 1 : 2)} MB`;
  }
  if (bytes >= 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${bytes} B`;
}

/** 按 UTM 参数与来源 Referrer 识别访客的 AI 搜索或渠道归因标签，并在会话内保持首触归因。 */
export function detectInquiryAiSource(): string {
  if (typeof window === "undefined") return "direct";
  const classifyToken = (raw: string): string | null => {
    const val = raw.trim().toLowerCase();
    if (!val) return null;
    if (val.includes("chatgpt.com") || val.includes("chat.openai.com") || val === "chatgpt" || val === "openai") {
      return "chatgpt";
    }
    if (val.includes("perplexity.ai") || val === "perplexity") return "perplexity";
    if (val.includes("claude.ai") || val.includes("anthropic.com") || val === "claude") return "claude";
    if (val.includes("google.") || val === "google") return "google";
    if (val.includes("bing.com") || val === "bing") return "bing";
    if (val.includes("yandex.") || val === "yandex") return "yandex";
    return null;
  };

  let detected: string | null = null;
  try {
    const params = new URLSearchParams(window.location.search);
    const utmSource = params.get("utm_source")?.trim() ?? "";
    if (utmSource) {
      detected =
        classifyToken(utmSource) ??
        utmSource
          .toLowerCase()
          .replace(/[^a-z0-9_-]+/g, "-")
          .replace(/^-+|-+$/g, "")
          .slice(0, 40);
    }
  } catch {
    // 忽略异常 URL 查询参数
  }

  if (!detected && typeof document !== "undefined" && document.referrer) {
    try {
      const refUrl = new URL(document.referrer);
      const refHost = refUrl.hostname.toLowerCase();
      if (refHost && refHost !== window.location.hostname.toLowerCase()) {
        detected = classifyToken(refHost) ?? "referral";
      }
    } catch {
      // 忽略非法 referrer
    }
  }

  try {
    const cached = window.sessionStorage.getItem(AI_SOURCE_SESSION_KEY)?.trim();
    if (detected) {
      window.sessionStorage.setItem(AI_SOURCE_SESSION_KEY, detected);
      return detected;
    }
    if (cached) return cached;
  } catch {
    // 隐私模式静默回退
  }

  return detected ?? "direct";
}

/** 归一化站点语言代码为内置多语字典键。 */
function resolveUiLocale(locale?: string, zh?: boolean): SupportedLocale {
  if (locale === "zh" || (!locale && zh)) return "zh";
  if (locale === "vi") return "vi";
  return "en";
}

function basketStorageKey(tenantId: string): string {
  return `sf_quote_basket_${tenantId}`;
}

/** 从浏览器本地存储安全读取当前站点的多型号询价单。 */
function readQuoteBasket(tenantId: string): QuoteBasketItem[] {
  if (typeof window === "undefined" || !tenantId) return [];
  try {
    const raw = window.localStorage.getItem(basketStorageKey(tenantId));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === "object"))
      .slice(0, MAX_BASKET_ITEMS)
      .map((item) => ({
        slug: typeof item.slug === "string" ? item.slug : "",
        productName: typeof item.productName === "string" ? item.productName : "",
        sku: typeof item.sku === "string" ? item.sku : "",
        quantity: typeof item.quantity === "string" && item.quantity.trim() ? item.quantity.trim() : "1",
        specifications: typeof item.specifications === "string" ? item.specifications : "",
        sourcePage: typeof item.sourcePage === "string" ? item.sourcePage : "",
      }))
      .filter((item) => Boolean(item.slug && item.productName));
  } catch {
    return [];
  }
}

/** 写入多型号询价单并通知当前页其他交互组件同步状态。 */
function writeQuoteBasket(tenantId: string, items: QuoteBasketItem[]): void {
  if (typeof window === "undefined" || !tenantId) return;
  try {
    const clamped = items.slice(0, MAX_BASKET_ITEMS);
    if (clamped.length === 0) {
      window.localStorage.removeItem(basketStorageKey(tenantId));
    } else {
      window.localStorage.setItem(basketStorageKey(tenantId), JSON.stringify(clamped));
    }
    window.dispatchEvent(new CustomEvent(BASKET_EVENT, { detail: { tenantId, items: clamped } }));
  } catch {
    // 隐私模式或存储配额不足时静默降级
  }
}

/** 为不支持原生 closedby="any" 的浏览器（如 Safari）补充模态对话框外部点击关闭回退。 */
function attachDialogLightDismiss(dialog: HTMLDialogElement | null): () => void {
  if (!dialog || typeof HTMLDialogElement === "undefined") return () => undefined;
  if ("closedBy" in HTMLDialogElement.prototype) return () => undefined;

  let pressedOutside = false;
  const isOutside = (e: PointerEvent) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  const onDown = (e: PointerEvent) => {
    pressedOutside = isOutside(e);
  };
  const onUp = (e: PointerEvent) => {
    if (pressedOutside && isOutside(e) && dialog.open) {
      dialog.close();
    }
    pressedOutside = false;
  };
  dialog.addEventListener("pointerdown", onDown);
  dialog.addEventListener("pointerup", onUp);
  return () => {
    dialog.removeEventListener("pointerdown", onDown);
    dialog.removeEventListener("pointerup", onUp);
  };
}

const LABELS: Record<
  SupportedLocale,
  {
    fullName: string;
    email: string;
    emailHint: string;
    emailError: string;
    phone: string;
    requirements: string;
    requirementsHint: string;
    requirementsError: string;
    nameError: string;
    submit: string;
    submitByType: Record<string, string>;
    submitting: string;
    success: string;
    failure: string;
    staticNotice: string;
    mailtoAction: string;
    noscript: string;
    productLegend: string;
    basketLegend: string;
    basketClear: string;
    basketQtyLabel: string;
    basketRemove: string;
    skuLabel: string;
    sourceLabel: string;
    requestType: string;
    requestTypes: Array<{ value: string; label: string }>;
    quantity: string;
    quantityPlaceholder: string;
    attachmentLabel: string;
    attachmentHint: string;
    attachmentRemove: string;
    attachmentTypeError: string;
    attachmentSizeError: string;
    attachmentEmptyError: string;
  }
> = {
  en: {
    fullName: "Full Name & Company",
    email: "Work Email Address",
    emailHint: "Format: name@company.com",
    emailError: "Enter a valid work email address in the format name@company.com.",
    phone: "Phone / WhatsApp (Optional)",
    requirements: "Project Specifications & Requirements",
    requirementsHint:
      "Share target models, material or specifications, customization needs, and delivery timeline.",
    requirementsError: "Describe your request in at least 10 characters.",
    nameError: "Please enter your name or company name.",
    submit: "Get Engineering Quote",
    submitByType: {
      "selection-quotation": "Get Engineering Quote",
      "oem-odm-project": "Request Custom OEM Proposal",
      "parts-support": "Request Sample & Quote",
      "documents-datasheets": "Request Technical Package",
      "reseller-distributor": "Apply as Distributor",
    },
    submitting: "Sending request...",
    success: "Thank you. Your inquiry has been recorded.",
    failure: "Could not submit online right now. Please keep your details and retry.",
    staticNotice: "Direct online submission is not configured on this static host. Send your details directly via email:",
    mailtoAction: "Send via Email Client",
    noscript: "Enable JavaScript to send an inquiry.",
    productLegend: "Product inquiry",
    basketLegend: "Selected Quote Basket Items (BOM)",
    basketClear: "Clear list",
    basketQtyLabel: "Qty",
    basketRemove: "Remove item",
    skuLabel: "SKU",
    sourceLabel: "Source",
    requestType: "Request Type",
    requestTypes: [
      { value: "selection-quotation", label: "Product selection & quotation" },
      { value: "oem-odm-project", label: "Custom OEM / ODM project" },
      { value: "parts-support", label: "Samples & after-sales support" },
      { value: "documents-datasheets", label: "Technical datasheets & compliance" },
      { value: "reseller-distributor", label: "Become a Reseller / Distributor" },
    ],
    quantity: "Estimated Quantity (Optional)",
    quantityPlaceholder: "e.g. 50 units / sets",
    attachmentLabel: "Technical Drawing / BOM Attachment (Optional)",
    attachmentHint: "Accepted: PDF, STEP, STP, DXF, DWG, XLSX, CSV, PNG, JPG (max 10 MB).",
    attachmentRemove: "Remove file",
    attachmentTypeError:
      "Unsupported file type. Upload PDF, STEP, STP, DXF, DWG, XLSX, CSV, PNG, or JPG.",
    attachmentSizeError: "File exceeds the 10 MB limit. Please compress or split your drawing.",
    attachmentEmptyError: "Selected file is empty. Please choose a valid document.",
  },
  zh: {
    fullName: "您的姓名与企业名称",
    email: "企业联系邮箱",
    emailHint: "格式示例：name@company.com",
    emailError: "请输入格式正确的企业联系邮箱，例如 name@company.com。",
    phone: "联系电话 / 微信 / WhatsApp（选填）",
    requirements: "产品规格、需求说明与交付计划",
    requirementsHint: "请简要说明意向型号、材质或工艺要求、定制细节及期望交期。",
    requirementsError: "请用至少 10 个字符说明您的采购需求。",
    nameError: "请填写您的姓名或公司名称。",
    submit: "获取工程报价单",
    submitByType: {
      "selection-quotation": "获取工程报价单",
      "oem-odm-project": "获取 OEM / ODM 定制方案",
      "parts-support": "申请样品与阶梯报价",
      "documents-datasheets": "获取规格书与认证资料包",
      "reseller-distributor": "提交区域代理商合作申请",
    },
    submitting: "正在提交请求...",
    success: "感谢联系，您的询盘已成功登记。",
    failure: "当前无法在线提交，请保留表单内容并稍后重试。",
    staticNotice: "当前静态站点未配置在线收件网关，您可以直接通过邮件发送已填写的询盘内容：",
    mailtoAction: "调用本地邮箱发送",
    noscript: "请启用 JavaScript 以提交询盘。",
    productLegend: "询价产品",
    basketLegend: "多型号询价清单（BOM）",
    basketClear: "清空清单",
    basketQtyLabel: "数量",
    basketRemove: "移除",
    skuLabel: "型号",
    sourceLabel: "来源",
    requestType: "咨询类型",
    requestTypes: [
      { value: "selection-quotation", label: "选型与产品报价" },
      { value: "oem-odm-project", label: "OEM / ODM 定制合作" },
      { value: "parts-support", label: "打样与售后支持" },
      { value: "documents-datasheets", label: "技术资料与资质文件" },
      { value: "reseller-distributor", label: "成为代理商 / 区域经销合作" },
    ],
    quantity: "预计采购数量（选填）",
    quantityPlaceholder: "例如：50 件/套",
    attachmentLabel: "图纸 / 规格单 / BOM 附件（选填）",
    attachmentHint: "支持 PDF、STEP、STP、DXF、DWG、XLSX、CSV、PNG、JPG，单文件不超过 10 MB。",
    attachmentRemove: "移除附件",
    attachmentTypeError: "不支持的文件格式，请上传 PDF、STEP、STP、DXF、DWG、XLSX、CSV、PNG 或 JPG。",
    attachmentSizeError: "附件超过 10 MB 上限，请压缩后再上传。",
    attachmentEmptyError: "所选文件为空，请重新选择有效文件。",
  },
  vi: {
    fullName: "Họ tên & Tên công ty",
    email: "Email công việc",
    emailHint: "Định dạng: name@company.com",
    emailError: "Vui lòng nhập địa chỉ email hợp lệ theo định dạng name@company.com.",
    phone: "Số điện thoại / WhatsApp / Zalo (Tùy chọn)",
    requirements: "Thông số kỹ thuật & Yêu cầu dự án",
    requirementsHint:
      "Ghi rõ mã sản phẩm, vật liệu/thông số, yêu cầu tùy chỉnh và tiến độ giao hàng.",
    requirementsError: "Vui lòng nhập ít nhất 10 ký tự mô tả yêu cầu của bạn.",
    nameError: "Vui lòng nhập họ tên hoặc tên công ty.",
    submit: "Nhận báo giá kỹ thuật",
    submitByType: {
      "selection-quotation": "Nhận báo giá kỹ thuật",
      "oem-odm-project": "Nhận đề xuất gia công OEM / ODM",
      "parts-support": "Yêu cầu mẫu thử & báo giá",
      "documents-datasheets": "Nhận bộ tài liệu kỹ thuật",
      "reseller-distributor": "Đăng ký làm Đại lý phân phối",
    },
    submitting: "Đang gửi yêu cầu...",
    success: "Đã ghi nhận yêu cầu của bạn. Đội ngũ phụ trách sẽ sớm phản hồi.",
    failure: "Chưa thể gửi trực tuyến lúc này. Vui lòng giữ lại thông tin và thử lại.",
    staticNotice: "Bản tĩnh này chưa cấu hình cổng nhận trực tuyến. Bạn có thể gửi trực tiếp qua email:",
    mailtoAction: "Gửi bằng ứng dụng Email",
    noscript: "Vui lòng bật JavaScript để gửi yêu cầu.",
    productLegend: "Sản phẩm cần báo giá",
    basketLegend: "Danh sách mã sản phẩm yêu cầu báo giá (BOM)",
    basketClear: "Xóa danh sách",
    basketQtyLabel: "SL",
    basketRemove: "Xóa",
    skuLabel: "Mã SKU",
    sourceLabel: "Nguồn",
    requestType: "Loại yêu cầu",
    requestTypes: [
      { value: "selection-quotation", label: "Tư vấn chọn mẫu & báo giá" },
      { value: "oem-odm-project", label: "Dự án OEM / ODM theo yêu cầu" },
      { value: "parts-support", label: "Yêu cầu mẫu & hỗ trợ kỹ thuật" },
      { value: "documents-datasheets", label: "Tài liệu kỹ thuật & chứng nhận" },
      { value: "reseller-distributor", label: "Trở thành Đại lý / Nhà phân phối" },
    ],
    quantity: "Số lượng dự kiến (Tùy chọn)",
    quantityPlaceholder: "VD: 50 bộ",
    attachmentLabel: "Bản vẽ kỹ thuật / Danh mục BOM đính kèm (Tùy chọn)",
    attachmentHint: "Hỗ trợ PDF, STEP, STP, DXF, DWG, XLSX, CSV, PNG, JPG (tối đa 10 MB).",
    attachmentRemove: "Xóa tệp",
    attachmentTypeError:
      "Định dạng tệp không được hỗ trợ. Vui lòng tải lên PDF, STEP, STP, DXF, DWG, XLSX, CSV, PNG hoặc JPG.",
    attachmentSizeError: "Tệp vượt quá giới hạn 10 MB. Vui lòng nén nhỏ trước khi gửi.",
    attachmentEmptyError: "Tệp được chọn đang trống. Vui lòng chọn tệp hợp lệ.",
  },
};

/** 按当前语种与用户所选分流类型返回行动导向提交按钮文案，自动过滤历史泛化占位词。 */
export function resolveRfqSubmitLabel(
  locale: string,
  requestType: string,
  customSubmitLabel?: string
): string {
  const uiLocale = resolveUiLocale(locale);
  const dict = LABELS[uiLocale];
  if (requestType === "selection-quotation") {
    const trimmed = customSubmitLabel?.trim();
    if (trimmed && !GENERIC_SUBMIT_LABEL_RE.test(trimmed)) {
      return trimmed;
    }
  }
  return dict.submitByType[requestType] ?? dict.submit;
}

/** 渲染遵循交互后校验、ARIA 动态播报、多型号询价清单与防垃圾蜜罐保护的多语种询盘表单，托管端与独立站共用。 */
export function RfqFormClient({
  headingId,
  tenantId,
  locale,
  submitEndpoint,
  contactEmail,
  customLabels,
  product: directProduct,
  choices,
}: RfqFormClientProps) {
  const [selected, setSelected] = useState("");
  const [basketItems, setBasketItems] = useState<QuoteBasketItem[]>([]);
  const [mailtoHref, setMailtoHref] = useState<string | null>(null);
  const [aiSource, setAiSource] = useState<string>("direct");
  const [requestType, setRequestType] = useState<string>("selection-quotation");
  const [attachmentFile, setAttachmentFile] = useState<File | null>(null);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [prefillSpecs, setPrefillSpecs] = useState<string>("");

  useEffect(() => {
    setAiSource(detectInquiryAiSource());
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const rawIntent = params.get("intent");
    const mappedIntent = resolveIntentRequestType(rawIntent);
    if (mappedIntent) {
      setRequestType(mappedIntent);
      if (rawIntent) {
        for (const link of document.querySelectorAll<HTMLAnchorElement>(".sf-lang-switch a")) {
          const url = new URL(link.href);
          url.searchParams.set("intent", rawIntent);
          link.href = url.href;
        }
      }
    }
    const rawSpecs = params.get("specs")?.trim() ?? "";
    const rawCategory = params.get("category")?.trim() ?? "";
    const rawSkus = params.get("skus")?.trim() ?? "";
    if (rawSpecs || rawSkus) {
      const summaryLines = [
        rawCategory ? `Category: ${rawCategory}` : "",
        rawSpecs ? `Selected Specs: ${rawSpecs}` : "",
        rawSkus ? `Candidate Models: ${rawSkus}` : "",
      ].filter(Boolean);
      setPrefillSpecs(summaryLines.join("\n"));
    }
  }, []);

  useEffect(() => {
    if (!choices) return;
    const slug = new URLSearchParams(window.location.search).get("product") ?? "";
    if (!slug || !Object.hasOwn(choices, slug)) return;
    setSelected(slug);
    for (const link of document.querySelectorAll<HTMLAnchorElement>(".sf-lang-switch a")) {
      const url = new URL(link.href);
      url.searchParams.set("product", slug);
      link.href = url.href;
    }
  }, [choices]);

  useEffect(() => {
    setBasketItems(readQuoteBasket(tenantId));
    const onChange = (event: Event) => {
      const detail = (event as CustomEvent<{ tenantId?: string; items?: QuoteBasketItem[] }>).detail;
      if (detail?.tenantId === tenantId && Array.isArray(detail.items)) {
        setBasketItems(detail.items);
      } else {
        setBasketItems(readQuoteBasket(tenantId));
      }
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === basketStorageKey(tenantId)) {
        setBasketItems(readQuoteBasket(tenantId));
      }
    };
    window.addEventListener(BASKET_EVENT, onChange);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(BASKET_EVENT, onChange);
      window.removeEventListener("storage", onStorage);
    };
  }, [tenantId]);

  const product =
    directProduct ??
    (choices && Object.hasOwn(choices, selected) ? choices[selected] : undefined);
  const uid = useId();
  const formRef = useRef<HTMLFormElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const announcerRef = useRef<HTMLDivElement | null>(null);
  // 事件绑定前禁止浏览器以原生表单格式提前提交。
  const [ready, setReady] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  const customEndpoint =
    typeof process !== "undefined" ? process.env?.NEXT_PUBLIC_INQUIRY_ENDPOINT?.trim() : "";
  const isStaticWithoutEndpoint =
    typeof process !== "undefined" &&
    process.env?.NEXT_PUBLIC_STATIC_EXPORT === "true" &&
    !customEndpoint;
  const resolvedEndpoint = customEndpoint || submitEndpoint;
  const uiLocale = resolveUiLocale(locale);
  const baseLabels = LABELS[uiLocale];
  const t = {
    ...baseLabels,
    ...(customLabels?.requirementsLabel
      ? { requirements: customLabels.requirementsLabel }
      : {}),
    ...(customLabels?.requirementsHint
      ? { requirementsHint: customLabels.requirementsHint }
      : {}),
  };
  const submitButtonLabel = resolveRfqSubmitLabel(
    uiLocale,
    requestType,
    customLabels?.submitLabel
  );

  useEffect(() => {
    const form = formRef.current;
    if (!form) return;
    setReady(true);

    const supportsUserInvalid =
      typeof CSS !== "undefined" &&
      typeof CSS.supports === "function" &&
      CSS.supports("selector(:user-invalid)");

    const inputs = Array.from(
      form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
        "input[required], textarea[required]"
      )
    );

    const updateErrorState = (
      input: HTMLInputElement | HTMLTextAreaElement,
      force = false
    ) => {
      const errId = input.dataset.error;
      const errEl = errId ? document.getElementById(errId) : null;
      const isInvalid = !input.checkValidity();
      const shouldShow =
        force ||
        (supportsUserInvalid
          ? input.matches(":user-invalid")
          : input.classList.contains("is-dirty") && isInvalid);

      if (shouldShow && isInvalid) {
        input.setAttribute("aria-invalid", "true");
        if (errId) {
          const existing = (input.getAttribute("aria-describedby") || "")
            .split(/\s+/)
            .filter(Boolean);
          if (!existing.includes(errId)) {
            input.setAttribute("aria-describedby", [...existing, errId].join(" "));
          }
        }
        errEl?.classList.add("is-visible");
      } else {
        input.setAttribute("aria-invalid", "false");
        if (errId) {
          const filtered = (input.getAttribute("aria-describedby") || "")
            .split(/\s+/)
            .filter((token) => token && token !== errId);
          if (filtered.length > 0) {
            input.setAttribute("aria-describedby", filtered.join(" "));
          } else {
            input.removeAttribute("aria-describedby");
          }
        }
        errEl?.classList.remove("is-visible");
      }
    };

    const listeners: Array<() => void> = [];
    for (const input of inputs) {
      const onBlur = () => {
        if (!supportsUserInvalid) input.classList.add("is-dirty");
        updateErrorState(input);
      };
      const onInput = () => {
        if (input.getAttribute("aria-invalid") === "true") {
          updateErrorState(input, true);
        }
      };
      input.addEventListener("blur", onBlur);
      input.addEventListener("input", onInput);
      listeners.push(() => {
        input.removeEventListener("blur", onBlur);
        input.removeEventListener("input", onInput);
      });
    }

    return () => {
      listeners.forEach((off) => off());
    };
  }, []);

  /** 更新询价清单中单个产品的预计数量。 */
  function handleBasketQtyChange(slug: string, nextQty: string) {
    const updated = basketItems.map((item) =>
      item.slug === slug ? { ...item, quantity: nextQty.slice(0, 40) } : item
    );
    writeQuoteBasket(tenantId, updated);
  }

  /** 从询价清单移除单个产品。 */
  function handleBasketRemove(slug: string) {
    writeQuoteBasket(
      tenantId,
      basketItems.filter((item) => item.slug !== slug)
    );
  }

  /** 处理图纸/规格单附件选择并执行客户端扩展名与 10 MB 体积前置校验。 */
  function handleAttachmentChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.currentTarget.files?.[0] ?? null;
    if (!file) {
      setAttachmentFile(null);
      setAttachmentError(null);
      return;
    }
    const errCode = validateClientAttachment(file);
    if (errCode) {
      e.currentTarget.value = "";
      setAttachmentFile(null);
      const errText =
        errCode === "too-large"
          ? t.attachmentSizeError
          : errCode === "empty"
            ? t.attachmentEmptyError
            : t.attachmentTypeError;
      setAttachmentError(errText);
      if (announcerRef.current) {
        announcerRef.current.textContent = errText;
      }
      return;
    }
    setAttachmentError(null);
    setAttachmentFile(file);
  }

  /** 清空已选择的图纸/规格单附件及关联校验提示。 */
  function handleClearAttachment() {
    setAttachmentFile(null);
    setAttachmentError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }

  /** 构造静态托管无后端时的邮件回退链接，确保访客不丢失已填写的询盘与 BOM 清单。 */
  function buildMailtoFallback(
    payload: Record<string, string>,
    attachedFileName?: string
  ): string | null {
    if (!contactEmail) return null;
    const lines = [
      `Name / Company: ${payload.fullName ?? ""}`,
      `Email: ${payload.email ?? ""}`,
      payload.requestType ? `Request Type: ${payload.requestType}` : "",
      payload.phone ? `Phone / WhatsApp: ${payload.phone}` : "",
      payload.quantity ? `Quantity: ${payload.quantity}` : "",
      attachedFileName ? `Attachment (please attach in email): ${attachedFileName}` : "",
      product ? `Product: ${product.productName}${product.sku ? ` (${product.sku})` : ""}` : "",
      basketItems.length > 0
        ? `BOM Items:\n${basketItems
            .map((item) => `- ${item.productName}${item.sku ? ` [${item.sku}]` : ""} x ${item.quantity}`)
            .join("\n")}`
        : "",
      "",
      payload.requirements ?? "",
    ].filter(Boolean);
    const subject = encodeURIComponent(
      `RFQ Inquiry${product ? ` - ${product.sku || product.productName}` : ""}`
    );
    const body = encodeURIComponent(lines.join("\n"));
    return `mailto:${contactEmail}?subject=${subject}&body=${body}`;
  }

  /** 校验表单字段并提交询盘至服务端接口：有附件走 FormData，无附件保持 application/json 向后兼容。 */
  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setFeedback(null);
    setMailtoHref(null);

    const requiredInputs = Array.from(
      form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
        "input[required], textarea[required]"
      )
    );
    let firstInvalid: HTMLInputElement | HTMLTextAreaElement | null = null;
    for (const input of requiredInputs) {
      const errId = input.dataset.error;
      const errEl = errId ? document.getElementById(errId) : null;
      if (!input.checkValidity()) {
        input.classList.add("is-dirty");
        input.setAttribute("aria-invalid", "true");
        errEl?.classList.add("is-visible");
        if (!firstInvalid) firstInvalid = input;
      } else {
        input.setAttribute("aria-invalid", "false");
        errEl?.classList.remove("is-visible");
      }
    }

    if (firstInvalid) {
      firstInvalid.focus();
      if (announcerRef.current) {
        announcerRef.current.textContent =
          firstInvalid.validationMessage || t.requirementsError;
      }
      return;
    }

    if (attachmentError) {
      fileInputRef.current?.focus();
      if (announcerRef.current) {
        announcerRef.current.textContent = attachmentError;
      }
      return;
    }

    setSubmitting(true);
    const fd = new FormData(form);
    if (!fd.get("aiSource")) {
      fd.set("aiSource", aiSource);
    }
    const textPayload: Record<string, string> = {};
    for (const [key, value] of fd.entries()) {
      if (typeof value === "string") {
        textPayload[key] = value;
      }
    }

    const hasAttachment = Boolean(attachmentFile && attachmentFile.size > 0);
    try {
      let res: Response;
      if (hasAttachment && attachmentFile) {
        fd.set("attachment", attachmentFile);
        res = await fetch(resolvedEndpoint, {
          method: "POST",
          body: fd,
        });
      } else {
        res = await fetch(resolvedEndpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(textPayload),
        });
      }
      if (!res.ok) throw new Error(String(res.status));
      setFeedback({ kind: "success", text: t.success });
      if (announcerRef.current) {
        announcerRef.current.textContent = t.success;
      }
      if (basketItems.length > 0) {
        writeQuoteBasket(tenantId, []);
      }
      form.reset();
      handleClearAttachment();
      const intentAfterReset =
        typeof window !== "undefined"
          ? resolveIntentRequestType(new URLSearchParams(window.location.search).get("intent"))
          : null;
      setRequestType(intentAfterReset ?? t.requestTypes[0].value);
    } catch {
      const fallbackLink = buildMailtoFallback(textPayload, attachmentFile?.name);
      setMailtoHref(fallbackLink);
      const errText = isStaticWithoutEndpoint && fallbackLink ? t.staticNotice : t.failure;
      setFeedback({ kind: "error", text: errText });
      if (announcerRef.current) {
        announcerRef.current.textContent = errText;
      }
    } finally {
      setSubmitting(false);
    }
  }

  const nameId = `${uid}-name`;
  const nameErrId = `${uid}-name-err`;
  const emailId = `${uid}-email`;
  const emailHintId = `${uid}-email-hint`;
  const emailErrId = `${uid}-email-err`;
  const phoneId = `${uid}-phone`;
  const typeId = `${uid}-type`;
  const qtyId = `${uid}-qty`;
  const reqId = `${uid}-req`;
  const reqHintId = `${uid}-req-hint`;
  const reqErrId = `${uid}-req-err`;
  const fileId = `${uid}-file`;
  const fileHintId = `${uid}-file-hint`;
  const fileErrId = `${uid}-file-err`;

  return (
    <>
      <div
        ref={announcerRef}
        aria-live="polite"
        className="visually-hidden"
      />
      <form
        ref={formRef}
        method="POST"
        action={resolvedEndpoint}
        aria-labelledby={headingId}
        onSubmit={handleSubmit}
      >
        <input type="hidden" name="tenantId" value={tenantId} />
        <input type="hidden" name="locale" value={locale} />
        <input type="hidden" name="aiSource" value={aiSource} />
        {product && (
          <fieldset className="sf-inquiry-product">
            <legend>{t.productLegend}</legend>
            <strong>{product.productName}</strong>
            {product.sku && <div>{t.skuLabel} · {product.sku}</div>}
            <p>{product.specifications}</p>
            <small>{t.sourceLabel} · {product.sourcePage}</small>
            {Object.entries(product).map(([key, value]) => (
              <input key={key} type="hidden" name={key} value={value} />
            ))}
          </fieldset>
        )}
        {basketItems.length > 0 && (
          <fieldset className="sf-inquiry-basket">
            <legend>
              <span>{t.basketLegend} ({basketItems.length})</span>
              <button
                type="button"
                className="sf-basket-clear-inline"
                onClick={() => writeQuoteBasket(tenantId, [])}
              >
                {t.basketClear}
              </button>
            </legend>
            <ul className="sf-inquiry-basket-list">
              {basketItems.map((item) => (
                <li key={item.slug} className="sf-inquiry-basket-row">
                  <div className="sf-inquiry-basket-info">
                    <strong>{item.productName}</strong>
                    {item.sku ? <span className="sf-sku-chip">{item.sku}</span> : null}
                  </div>
                  <div className="sf-inquiry-basket-ctrl">
                    <label className="visually-hidden" htmlFor={`${uid}-qty-${item.slug}`}>
                      {t.basketQtyLabel} · {item.productName}
                    </label>
                    <input
                      id={`${uid}-qty-${item.slug}`}
                      type="text"
                      className="sf-basket-qty-input"
                      value={item.quantity}
                      aria-label={`${t.basketQtyLabel} ${item.productName}`}
                      onChange={(e) => handleBasketQtyChange(item.slug, e.currentTarget.value)}
                    />
                    <button
                      type="button"
                      className="sf-basket-remove-btn"
                      aria-label={`${t.basketRemove}: ${item.productName}`}
                      onClick={() => handleBasketRemove(item.slug)}
                    >
                      ×
                    </button>
                  </div>
                </li>
              ))}
            </ul>
            <input type="hidden" name="lineItems" value={JSON.stringify(basketItems)} />
          </fieldset>
        )}
        <div
          aria-hidden="true"
          style={{ position: "absolute", insetInlineStart: "-9999px" }}
        >
          <input
            type="text"
            name="company_website_fax"
            tabIndex={-1}
            autoComplete="off"
          />
        </div>

        <div className="sf-form-group">
          <label htmlFor={typeId}>{t.requestType}</label>
          <select
            id={typeId}
            name="requestType"
            className="sf-input sf-select"
            value={requestType}
            onChange={(e) => setRequestType(e.currentTarget.value)}
          >
            {t.requestTypes.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
        </div>

        <div className="sf-form-row-2">
          <div className="sf-form-group">
            <label htmlFor={nameId}>
              {t.fullName}{" "}
              <span className="sf-required-star" aria-hidden="true">
                *
              </span>
            </label>
            <input
              id={nameId}
              name="fullName"
              type="text"
              className="sf-input"
              required
              maxLength={120}
              autoComplete="name"
              enterKeyHint="next"
              aria-invalid="false"
              data-error={nameErrId}
            />
            <div id={nameErrId} className="sf-error-msg">
              <span role="img" aria-label="Error">
                ❌
              </span>{" "}
              {t.nameError}
            </div>
          </div>

          <div className="sf-form-group">
            <label htmlFor={emailId}>
              {t.email}{" "}
              <span className="sf-required-star" aria-hidden="true">
                *
              </span>
            </label>
            <input
              id={emailId}
              name="email"
              type="email"
              className="sf-input"
              required
              autoComplete="email"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              enterKeyHint="next"
              aria-invalid="false"
              aria-describedby={emailHintId}
              data-error={emailErrId}
            />
            <span id={emailHintId} className="sf-hint">
              {t.emailHint}
            </span>
            <div id={emailErrId} className="sf-error-msg">
              <span role="img" aria-label="Error">
                ❌
              </span>{" "}
              {t.emailError}
            </div>
          </div>
        </div>

        <div className="sf-form-row-2">
          <div className="sf-form-group">
            <label htmlFor={phoneId}>{t.phone}</label>
            <input
              id={phoneId}
              name="phone"
              type="tel"
              className="sf-input"
              autoComplete="tel"
              enterKeyHint="next"
              aria-invalid="false"
            />
          </div>

          <div className="sf-form-group">
            <label htmlFor={qtyId}>{t.quantity}</label>
            <input
              id={qtyId}
              name="quantity"
              type="text"
              maxLength={60}
              placeholder={t.quantityPlaceholder}
              className="sf-input"
              enterKeyHint="next"
              aria-invalid="false"
            />
          </div>
        </div>

        <div className="sf-form-group">
          <label htmlFor={reqId}>
            {t.requirements}{" "}
            <span className="sf-required-star" aria-hidden="true">
              *
            </span>
          </label>
          {prefillSpecs ? (
            <div className="sf-prefill-specs-banner" role="note">
              <pre className="sf-prefill-specs-pre">{prefillSpecs}</pre>
            </div>
          ) : null}
          <textarea
            id={reqId}
            name="requirements"
            rows={4}
            className="sf-textarea"
            defaultValue={prefillSpecs || undefined}
            required
            minLength={10}
            maxLength={2000}
            aria-invalid="false"
            aria-describedby={reqHintId}
            data-error={reqErrId}
          />
          <span id={reqHintId} className="sf-hint">
            {t.requirementsHint}
          </span>
          <div id={reqErrId} className="sf-error-msg">
            <span role="img" aria-label="Error">
              ❌
            </span>{" "}
            {t.requirementsError}
          </div>
        </div>

        <div className="sf-form-group sf-file-group">
          <label htmlFor={fileId}>{t.attachmentLabel}</label>
          <div className="sf-file-dropzone">
            <input
              ref={fileInputRef}
              id={fileId}
              name="attachment"
              type="file"
              accept={RFQ_ATTACHMENT_ACCEPT}
              className="sf-file-input"
              aria-invalid={attachmentError ? "true" : "false"}
              aria-describedby={attachmentError ? `${fileHintId} ${fileErrId}` : fileHintId}
              onChange={handleAttachmentChange}
            />
            {attachmentFile ? (
              <div className="sf-file-selected">
                <span className="sf-file-name">{attachmentFile.name}</span>
                <span className="sf-file-size">
                  {formatAttachmentSize(attachmentFile.size)}
                </span>
                <button
                  type="button"
                  className="sf-file-clear-btn"
                  aria-label={`${t.attachmentRemove}: ${attachmentFile.name}`}
                  onClick={handleClearAttachment}
                >
                  {t.attachmentRemove}
                </button>
              </div>
            ) : null}
          </div>
          <span id={fileHintId} className="sf-hint">
            {t.attachmentHint}
          </span>
          <div
            id={fileErrId}
            role={attachmentError ? "alert" : undefined}
            className={`sf-error-msg${attachmentError ? " is-visible" : ""}`}
          >
            {attachmentError ? (
              <>
                <span role="img" aria-label="Error">
                  ❌
                </span>{" "}
                {attachmentError}
              </>
            ) : null}
          </div>
        </div>

        <button
          type="submit"
          className="sf-btn sf-btn-block"
          disabled={!ready || submitting}
        >
          {submitting ? t.submitting : submitButtonLabel}
        </button>

        {isStaticWithoutEndpoint && contactEmail ? (
          <p className="sf-static-mailto-fallback">
            <span>{t.staticNotice}</span>{" "}
            <a href={`mailto:${contactEmail}`}>{contactEmail}</a>
          </p>
        ) : null}

        <noscript>{t.noscript}</noscript>
        {feedback ? (
          <div
            role={feedback.kind === "error" ? "alert" : "status"}
            className={
              feedback.kind === "error"
                ? "sf-form-feedback sf-form-feedback-error"
                : "sf-form-feedback sf-form-feedback-success"
            }
          >
            <p style={{ margin: 0 }}>{feedback.text}</p>
            {feedback.kind === "error" && mailtoHref ? (
              <p style={{ margin: "0.5rem 0 0" }}>
                <a className="sf-btn sf-btn-secondary" href={mailtoHref}>
                  {t.mailtoAction}
                </a>
              </p>
            ) : null}
          </div>
        ) : null}
      </form>
    </>
  );
}

/** 在服务端渲染的对比表上按型号、材质和多项尺寸实时筛选，支持中/英/越三语。 */
export function ComparisonFilter({
  captionId,
  zh,
  locale,
}: {
  captionId: string;
  zh: boolean;
  locale?: string;
}) {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const [query, setQuery] = useState("");
  const [count, setCount] = useState<number>();
  const lang = resolveUiLocale(locale, zh);
  const copy = {
    en: {
      label: "Filter models and specifications",
      reset: "Reset",
      empty: "No matches. Try fewer filters.",
      results: (n: number) => `${n} results`,
    },
    zh: {
      label: "筛选型号与参数",
      reset: "重置",
      empty: "没有匹配型号，请调整条件",
      results: (n: number) => `${n} 个结果`,
    },
    vi: {
      label: "Lọc theo mẫu mã và thông số",
      reset: "Đặt lại",
      empty: "Không có kết quả phù hợp. Hãy thử bỏ bớt điều kiện.",
      results: (n: number) => `${n} kết quả`,
    },
  }[lang];

  /** 同时匹配所有输入项，保留表头及原有详情链接。 */
  function filterRows(value: string) {
    setQuery(value);
    const rows = document
      .getElementById(captionId)
      ?.closest("table")
      ?.querySelectorAll("tbody tr");
    const tokens = value.toLowerCase().trim().split(/\s+/).filter(Boolean);
    let matches = 0;
    rows?.forEach((row) => {
      const text = (row.textContent ?? "").toLowerCase();
      const shown = tokens.length === 0 || tokens.every((token) => text.includes(token));
      row.toggleAttribute("hidden", !shown);
      if (shown) matches++;
    });
    setCount(matches);
  }

  return (
    <div className="sf-filter">
      <label htmlFor={captionId + "-query"}>{copy.label}</label>
      <input
        type="search"
        disabled={!ready}
        id={captionId + "-query"}
        className="sf-input"
        value={query}
        onChange={(e) => filterRows(e.currentTarget.value)}
      />
      <button type="button" disabled={!ready} onClick={() => filterRows("")}>
        {copy.reset}
      </button>
      <output aria-live="polite">
        {count === undefined ? "" : count === 0 ? copy.empty : copy.results(count)}
      </output>
    </div>
  );
}

/** 卡片与详情页共用的轻量“加入多型号询价单”切换按钮，数据按站点隔离存储在本地浏览器。 */
export function AddToBasketButton({
  tenantId,
  item,
  locale,
  compact = false,
}: {
  tenantId: string;
  item: Omit<QuoteBasketItem, "quantity">;
  locale?: string;
  compact?: boolean;
}) {
  const [inBasket, setInBasket] = useState(false);
  const lang = resolveUiLocale(locale);
  const copy = {
    en: { add: "+ Add to RFQ", added: "✓ In RFQ" },
    zh: { add: "+ 加入询价单", added: "✓ 已加入询价" },
    vi: { add: "+ Thêm vào báo giá", added: "✓ Đã chọn" },
  }[lang];

  useEffect(() => {
    const sync = () => {
      const items = readQuoteBasket(tenantId);
      setInBasket(items.some((entry) => entry.slug === item.slug));
    };
    sync();
    window.addEventListener(BASKET_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(BASKET_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, [tenantId, item.slug]);

  /** 切换当前产品在多型号询价单中的收录状态。 */
  function handleToggle() {
    const current = readQuoteBasket(tenantId);
    const exists = current.some((entry) => entry.slug === item.slug);
    const next = exists
      ? current.filter((entry) => entry.slug !== item.slug)
      : [...current, { ...item, quantity: "1" }];
    writeQuoteBasket(tenantId, next);
  }

  return (
    <button
      type="button"
      className={compact ? "sf-basket-trigger is-compact" : "sf-btn sf-btn-secondary sf-basket-trigger"}
      aria-pressed={inBasket}
      aria-label={`${inBasket ? copy.added : copy.add} — ${item.productName}`}
      onClick={handleToggle}
    >
      {inBasket ? copy.added : copy.add}
    </button>
  );
}

/** 产品卡片内嵌的快速对比切换按钮，通过自定义事件与同页 ProductShowcaseFilter 双向同步。 */
export function ProductCompareButton({
  gridId,
  slug,
  productName,
  locale,
}: {
  gridId: string;
  slug: string;
  productName: string;
  locale?: string;
}) {
  const [selected, setSelected] = useState(false);
  const [disabled, setDisabled] = useState(false);
  const lang = resolveUiLocale(locale);
  const copy = {
    en: { add: "Compare", added: "Comparing" },
    zh: { add: "对比", added: "已选对比" },
    vi: { add: "So sánh", added: "Đang so sánh" },
  }[lang];

  useEffect(() => {
    const onSync = (event: Event) => {
      const detail = (event as CustomEvent<{ gridId?: string; slugs?: string[] }>).detail;
      if (detail?.gridId !== gridId || !Array.isArray(detail.slugs)) return;
      const isSelected = detail.slugs.includes(slug);
      setSelected(isSelected);
      setDisabled(!isSelected && detail.slugs.length >= 3);
    };
    window.addEventListener(COMPARE_SYNC_EVENT, onSync);
    return () => window.removeEventListener(COMPARE_SYNC_EVENT, onSync);
  }, [gridId, slug]);

  /** 向所属目录的筛选器发送加入或移出对比队列事件。 */
  function handleClick() {
    window.dispatchEvent(new CustomEvent(COMPARE_EVENT, { detail: { gridId, slug } }));
  }

  return (
    <button
      type="button"
      className="sf-compare-toggle-btn"
      aria-pressed={selected}
      disabled={disabled}
      aria-label={`${selected ? copy.added : copy.add}: ${productName}`}
      onClick={handleClick}
    >
      {selected ? `✓ ${copy.added}` : `+ ${copy.add}`}
    </button>
  );
}

/** 跨页持久化的悬浮多型号询价单胶囊与原生模态抽屉，空列表时完全不渲染以保持首屏纯净。 */
export function QuoteBasketClient({
  tenantId,
  locale,
  contactHref,
}: {
  tenantId: string;
  locale: string;
  contactHref: string;
}) {
  const [items, setItems] = useState<QuoteBasketItem[]>([]);
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const lang = resolveUiLocale(locale);
  const copy = {
    en: {
      pill: (n: number) => `Quote Basket (${n})`,
      title: "Multi-SKU Quote Basket",
      subtitle: "Review selected models and quantities, then proceed to submit one combined RFQ.",
      qty: "Quantity",
      remove: "Remove",
      clear: "Clear All",
      proceed: "Proceed to RFQ",
      close: "Close",
    },
    zh: {
      pill: (n: number) => `询价清单 (${n})`,
      title: "多型号询价清单（BOM）",
      subtitle: "核对已选型号与预计数量，一键带入在线询盘表单提交整单报价。",
      qty: "数量",
      remove: "移除",
      clear: "清空清单",
      proceed: "去提交整单询盘",
      close: "关闭",
    },
    vi: {
      pill: (n: number) => `Danh sách báo giá (${n})`,
      title: "Danh sách sản phẩm báo giá (BOM)",
      subtitle: "Kiểm tra lại các mã đã chọn và số lượng để gửi chung một yêu cầu báo giá.",
      qty: "Số lượng",
      remove: "Xóa",
      clear: "Xóa tất cả",
      proceed: "Tiếp tục gửi báo giá",
      close: "Đóng",
    },
  }[lang];

  useEffect(() => {
    setItems(readQuoteBasket(tenantId));
    const sync = () => setItems(readQuoteBasket(tenantId));
    window.addEventListener(BASKET_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(BASKET_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, [tenantId]);

  useEffect(() => attachDialogLightDismiss(dialogRef.current), [items.length]);

  if (items.length === 0) return null;

  /** 打开原生模态询价清单抽屉。 */
  function openDrawer() {
    dialogRef.current?.showModal();
  }

  /** 更新抽屉中某款产品的预计数量。 */
  function updateQty(slug: string, value: string) {
    writeQuoteBasket(
      tenantId,
      items.map((item) => (item.slug === slug ? { ...item, quantity: value.slice(0, 40) } : item))
    );
  }

  /** 移除单个产品，若清空则关闭对话框。 */
  function removeItem(slug: string) {
    const next = items.filter((item) => item.slug !== slug);
    writeQuoteBasket(tenantId, next);
    if (next.length === 0) dialogRef.current?.close();
  }

  return (
    <>
      <button
        type="button"
        className="sf-basket-pill"
        onClick={openDrawer}
        aria-haspopup="dialog"
      >
        <span className="sf-basket-pill-count" aria-hidden="true">{items.length}</span>
        <span>{copy.pill(items.length)}</span>
      </button>

      <dialog
        ref={dialogRef}
        className="sf-basket-dialog"
        aria-labelledby={titleId}
        {...CLOSED_BY_ANY}
      >
        <div className="sf-basket-dialog-head">
          <div>
            <h2 id={titleId}>{copy.title}</h2>
            <p>{copy.subtitle}</p>
          </div>
          <button
            type="button"
            className="sf-dialog-close"
            aria-label={copy.close}
            onClick={() => dialogRef.current?.close()}
          >
            ×
          </button>
        </div>

        <ul className="sf-basket-dialog-list">
          {items.map((item) => (
            <li key={item.slug} className="sf-basket-dialog-item">
              <div className="sf-basket-dialog-meta">
                <strong>{item.productName}</strong>
                {item.sku ? <span className="sf-sku-chip">{item.sku}</span> : null}
                {item.specifications ? <p>{item.specifications}</p> : null}
              </div>
              <div className="sf-basket-dialog-actions">
                <label className="sf-basket-qty-wrap">
                  <span>{copy.qty}</span>
                  <input
                    type="text"
                    className="sf-basket-qty-input"
                    value={item.quantity}
                    onChange={(e) => updateQty(item.slug, e.currentTarget.value)}
                  />
                </label>
                <button
                  type="button"
                  className="sf-basket-remove-btn"
                  aria-label={`${copy.remove}: ${item.productName}`}
                  onClick={() => removeItem(item.slug)}
                >
                  {copy.remove}
                </button>
              </div>
            </li>
          ))}
        </ul>

        <div className="sf-basket-dialog-foot">
          <button
            type="button"
            className="sf-btn sf-btn-secondary"
            onClick={() => {
              writeQuoteBasket(tenantId, []);
              dialogRef.current?.close();
            }}
          >
            {copy.clear}
          </button>
          <a
            href={contactHref}
            className="sf-btn"
            onClick={() => dialogRef.current?.close()}
          >
            {copy.proceed} →
          </a>
        </div>
      </dialog>
    </>
  );
}

/** 统一的属性驱动多维目录筛选器：支持顶栏内联搜索、分类药丸、规格属性芯片、关键词检索、空态重置及最多 3 款横向快速对比。 */
export function ProductShowcaseFilter({
  gridId,
  categories,
  facets = [],
  compareItems = [],
  totalCount,
  zh,
  locale,
  filterPlaceholder,
  headerSlot,
  categoryNavSlot,
}: {
  gridId: string;
  categories: Array<{ name: string; count: number }>;
  facets?: ShowcaseFacetGroup[];
  compareItems?: ShowcaseCompareItem[];
  totalCount: number;
  zh: boolean;
  locale?: string;
  filterPlaceholder?: string;
  headerSlot?: React.ReactNode;
  categoryNavSlot?: React.ReactNode;
}) {
  const [ready, setReady] = useState(false);
  const [activeCategory, setActiveCategory] = useState<string>("__all__");
  const [activeFacets, setActiveFacets] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [matched, setMatched] = useState<number>(totalCount);
  const [compareSlugs, setCompareSlugs] = useState<string[]>([]);

  const lang = resolveUiLocale(locale, zh);
  const copy = {
    en: {
      region: "Filter product catalog",
      searchLabel: "Search products by name, SKU, or specification",
      placeholder: "Search by product name, SKU, or specification...",
      reset: "Reset filters",
      showing: (m: number, total: number) => `Showing ${m} of ${total} items`,
      groupLabel: "Filter by product series",
      allProducts: "All products",
      facetRegion: "Filter by attributes",
      emptyTitle: "No matching products found",
      emptyHint: "Try clearing one or more attribute filters or resetting your search.",
      compareHeading: "Quick Specification Comparison",
      compareClear: "Clear comparison",
      compareSpec: "Specification",
      compareRemove: "Remove",
    },
    zh: {
      region: "产品目录筛选",
      searchLabel: "按产品名称、型号或规格搜索",
      placeholder: "输入产品名称、型号或关键规格筛选...",
      reset: "重置筛选",
      showing: (m: number, total: number) => `显示 ${m} / ${total} 款`,
      groupLabel: "按产品系列筛选",
      allProducts: "全部系列",
      facetRegion: "按关键属性筛选",
      emptyTitle: "未找到符合当前筛选条件的产品",
      emptyHint: "可取消部分属性标签或点击下方按钮恢复全部产品列表。",
      compareHeading: "多款规格快速对比",
      compareClear: "清空对比",
      compareSpec: "关键参数",
      compareRemove: "移出",
    },
    vi: {
      region: "Lọc danh mục sản phẩm",
      searchLabel: "Tìm theo tên sản phẩm, mã SKU hoặc thông số",
      placeholder: "Tìm theo tên sản phẩm, mã SKU hoặc thông số...",
      reset: "Đặt lại bộ lọc",
      showing: (m: number, total: number) => `Hiển thị ${m} / ${total} mẫu`,
      groupLabel: "Lọc theo dòng sản phẩm",
      allProducts: "Tất cả sản phẩm",
      facetRegion: "Lọc theo thuộc tính",
      emptyTitle: "Không tìm thấy sản phẩm phù hợp",
      emptyHint: "Hãy bỏ bớt bộ lọc thuộc tính hoặc đặt lại từ khóa tìm kiếm.",
      compareHeading: "So sánh nhanh thông số",
      compareClear: "Xóa so sánh",
      compareSpec: "Thông số",
      compareRemove: "Bỏ chọn",
    },
  }[lang];

  useEffect(() => setReady(true), []);

  useEffect(() => {
    const onToggle = (event: Event) => {
      const detail = (event as CustomEvent<{ gridId?: string; slug?: string }>).detail;
      if (detail?.gridId !== gridId || !detail.slug) return;
      const slug = detail.slug;
      setCompareSlugs((prev) => {
        const next = prev.includes(slug)
          ? prev.filter((s) => s !== slug)
          : prev.length < 3
            ? [...prev, slug]
            : prev;
        window.dispatchEvent(new CustomEvent(COMPARE_SYNC_EVENT, { detail: { gridId, slugs: next } }));
        return next;
      });
    };
    window.addEventListener(COMPARE_EVENT, onToggle);
    return () => window.removeEventListener(COMPARE_EVENT, onToggle);
  }, [gridId]);

  /** 更新对比队列并同步通知卡片按钮状态。 */
  function updateCompareSlugs(next: string[]) {
    setCompareSlugs(next);
    window.dispatchEvent(new CustomEvent(COMPARE_SYNC_EVENT, { detail: { gridId, slugs: next } }));
  }

  /** 联合按分类标签、多维属性芯片与关键词词元筛选已 SSR 渲染的产品卡片。 */
  function applyFilter(nextCategory: string, nextFacets: string[], nextQuery: string) {
    setActiveCategory(nextCategory);
    setActiveFacets(nextFacets);
    setQuery(nextQuery);
    const grid = document.getElementById(gridId);
    if (!grid) return;
    const cards = Array.from(grid.querySelectorAll<HTMLElement>(".sf-product-card"));
    const tokens = nextQuery.toLowerCase().trim().split(/\s+/).filter(Boolean);
    let visible = 0;
    for (const card of cards) {
      const cat = card.dataset.sfCategory ?? "";
      const catOk = nextCategory === "__all__" || cat === nextCategory;
      const cardFacetTokens = (card.dataset.sfFacets ?? "").toLowerCase();
      const text = (card.textContent ?? "").toLowerCase();
      const facetsOk = nextFacets.every((fv) => {
        const needle = fv.toLowerCase();
        return cardFacetTokens.includes(`|${needle}|`) || text.includes(needle);
      });
      const queryOk = tokens.length === 0 || tokens.every((tk) => text.includes(tk));
      const showBySearch = catOk && facetsOk && queryOk;
      if (showBySearch) {
        delete card.dataset.sfSearchHidden;
      } else {
        card.dataset.sfSearchHidden = "true";
      }
      const hiddenByParametric = card.dataset.sfParametricHidden === "true";
      const show = showBySearch && !hiddenByParametric;
      card.toggleAttribute("hidden", !show);
      if (show) visible += 1;
    }
    setMatched(visible);
  }

  /** 切换单个属性筛选芯片的选中状态。 */
  function toggleFacet(facetValue: string) {
    const nextFacets = activeFacets.includes(facetValue)
      ? activeFacets.filter((v) => v !== facetValue)
      : [...activeFacets, facetValue];
    applyFilter(activeCategory, nextFacets, query);
  }

  /** 一键重置全部筛选条件。 */
  function resetAll() {
    applyFilter("__all__", [], "");
  }

  const hasFilters = Boolean(query || activeCategory !== "__all__" || activeFacets.length > 0);
  const selectedCompareItems = compareItems.filter((item) => compareSlugs.includes(item.slug));
  const compareFactLabels = Array.from(
    new Set(selectedCompareItems.flatMap((item) => item.keyFacts.map((f) => f.label)))
  );

  const searchControls = (
    <div className="sf-range-search-row">
      <label className="visually-hidden" htmlFor={`${gridId}-search`}>
        {copy.searchLabel}
      </label>
      <input
        id={`${gridId}-search`}
        type="search"
        className="sf-input sf-range-search"
        disabled={!ready}
        value={query}
        onChange={(e) => applyFilter(activeCategory, activeFacets, e.currentTarget.value)}
        placeholder={filterPlaceholder || copy.placeholder}
      />
      {hasFilters ? (
        <button
          type="button"
          className="sf-range-reset"
          disabled={!ready}
          onClick={resetAll}
        >
          {copy.reset}
        </button>
      ) : null}
      <output className="sf-range-count" aria-live="polite">
        {copy.showing(matched, totalCount)}
      </output>
    </div>
  );

  const categoryPillsNode =
    categories.length > 1 ? (
      <div className="sf-range-pills" role="group" aria-label={copy.groupLabel}>
        <button
          type="button"
          className="sf-range-pill"
          aria-pressed={activeCategory === "__all__"}
          disabled={!ready}
          onClick={() => applyFilter("__all__", activeFacets, query)}
        >
          <span>{copy.allProducts}</span>
          <span className="sf-range-pill-count">{totalCount}</span>
        </button>
        {categories.map((cat) => (
          <button
            key={cat.name}
            type="button"
            className="sf-range-pill"
            aria-pressed={activeCategory === cat.name}
            disabled={!ready}
            onClick={() => applyFilter(cat.name, activeFacets, query)}
          >
            <span>{cat.name}</span>
            <span className="sf-range-pill-count">{cat.count}</span>
          </button>
        ))}
      </div>
    ) : null;

  const facetsNode =
    facets.length > 0 ? (
      <div className="sf-facet-groups" role="group" aria-label={copy.facetRegion}>
        {facets.map((group) => (
          <div key={group.label} className="sf-facet-row">
            <span className="sf-facet-label">{group.label}</span>
            <div className="sf-facet-chips">
              {group.values.map((entry) => {
                const active = activeFacets.includes(entry.value);
                return (
                  <button
                    key={`${group.label}-${entry.value}`}
                    type="button"
                    className="sf-facet-chip"
                    aria-pressed={active}
                    disabled={!ready}
                    onClick={() => toggleFacet(entry.value)}
                  >
                    <span>{entry.value}</span>
                    <span className="sf-range-pill-count">{entry.count}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    ) : null;

  return (
    <>
      {headerSlot ? (
        <>
          <div className="sf-showcase-top has-search">
            {headerSlot}
            <div
              className="sf-range-toolbar sf-range-toolbar--inline"
              role="region"
              aria-label={copy.region}
            >
              {searchControls}
            </div>
          </div>
          {categoryNavSlot ?? null}
          {categoryPillsNode ? (
            <div className="sf-showcase-pill-strip">{categoryPillsNode}</div>
          ) : null}
          {facetsNode ? <div className="sf-showcase-facet-wrap">{facetsNode}</div> : null}
        </>
      ) : (
        <div className="sf-range-toolbar" role="region" aria-label={copy.region}>
          {searchControls}
          {categoryPillsNode}
          {facetsNode}
        </div>
      )}

      {selectedCompareItems.length > 0 ? (
        <div className="sf-compare-tray" role="region" aria-label={copy.compareHeading}>
          <div className="sf-compare-tray-head">
            <div role="status">
              <strong>{copy.compareHeading}</strong> · {selectedCompareItems.length} / 3
            </div>
            <button
              type="button"
              className="sf-range-reset"
              onClick={() => updateCompareSlugs([])}
            >
              {copy.compareClear}
            </button>
          </div>
          <div className="table-wrapper" tabIndex={0}>
            <table className="sf-data-table sf-compare-table">
              <thead>
                <tr>
                  <th scope="col">{copy.compareSpec}</th>
                  {selectedCompareItems.map((item) => (
                    <th key={item.slug} scope="col">
                      <div className="sf-compare-col-head">
                        <a href={item.href}>{item.sku || item.name} ↗</a>
                        <button
                          type="button"
                          className="sf-basket-remove-btn"
                          aria-label={`${copy.compareRemove}: ${item.name}`}
                          onClick={() =>
                            updateCompareSlugs(compareSlugs.filter((s) => s !== item.slug))
                          }
                        >
                          ×
                        </button>
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row">SKU</th>
                  {selectedCompareItems.map((item) => (
                    <td key={item.slug} className="sf-td-mono">
                      {item.sku || "—"}
                    </td>
                  ))}
                </tr>
                {compareFactLabels.map((label) => (
                  <tr key={label}>
                    <th scope="row">{label}</th>
                    {selectedCompareItems.map((item) => (
                      <td key={item.slug} className="sf-td-mono">
                        {item.keyFacts.find((f) => f.label === label)?.value ?? "—"}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {matched === 0 ? (
        <div className="sf-range-empty" role="status">
          <strong>{copy.emptyTitle}</strong>
          <p>{copy.emptyHint}</p>
          <button type="button" className="sf-btn sf-btn-secondary" onClick={resetAll}>
            {copy.reset}
          </button>
        </div>
      ) : null}
    </>
  );
}

/** 产品详情首屏交互画廊：保持原图纵横比零裁切，支持缩略图切换与原生 <dialog> 放大灯箱。 */
export function ProductGalleryClient({
  images,
  locale,
  featuredLink,
}: {
  images: GalleryImageItem[];
  locale?: string;
  featuredLink?: { label: string; sku?: string; href: string };
}) {
  const [activeIndex, setActiveIndex] = useState(0);
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const lang = resolveUiLocale(locale);
  const copy = {
    en: {
      galleryLabel: "Product image gallery",
      zoom: "Zoom image",
      close: "Close lightbox",
      prev: "Previous image",
      next: "Next image",
      thumbPrefix: "View image",
    },
    zh: {
      galleryLabel: "产品实拍图库",
      zoom: "查看大图",
      close: "关闭大图预览",
      prev: "上一张图片",
      next: "下一张图片",
      thumbPrefix: "查看第",
    },
    vi: {
      galleryLabel: "Thư viện ảnh sản phẩm",
      zoom: "Phóng to ảnh",
      close: "Đóng xem ảnh lớn",
      prev: "Ảnh trước",
      next: "Ảnh tiếp theo",
      thumbPrefix: "Xem ảnh",
    },
  }[lang];

  useEffect(() => attachDialogLightDismiss(dialogRef.current), []);

  if (images.length === 0) return null;
  const safeIndex = Math.min(activeIndex, images.length - 1);
  const current = images[safeIndex];

  /** 打开原生模态放大灯箱。 */
  function openLightbox() {
    dialogRef.current?.showModal();
  }

  /** 在灯箱或画廊中切换至上一张图片。 */
  function showPrev() {
    setActiveIndex((prev) => (prev - 1 + images.length) % images.length);
  }

  /** 在灯箱或画廊中切换至下一张图片。 */
  function showNext() {
    setActiveIndex((prev) => (prev + 1) % images.length);
  }

  /** 在模态灯箱打开时响应左右方向键切换多图。 */
  function handleDialogKeyDown(e: React.KeyboardEvent<HTMLDialogElement>) {
    if (images.length <= 1) return;
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      showPrev();
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      showNext();
    }
  }

  return (
    <div className="sf-gallery" role="region" aria-label={copy.galleryLabel}>
      <div className="sf-gallery-stage">
        <button
          type="button"
          className="sf-gallery-stage-btn"
          aria-label={`${copy.zoom}: ${current.alt}`}
          onClick={openLightbox}
        >
          <img
            src={current.src}
            alt={current.alt}
            width={current.width}
            height={current.height}
            fetchPriority="high"
            loading="eager"
            {...imageMediaAttrs(current)}
          />
          <span className="sf-gallery-zoom-badge" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="11" cy="11" r="7" />
              <path strokeLinecap="round" d="M21 21l-4.35-4.35M11 8v6M8 11h6" />
            </svg>
            <span>{copy.zoom}</span>
          </span>
        </button>

        {featuredLink ? (
          <a className="sf-hero-product" href={featuredLink.href}>
            {featuredLink.sku ? <span>{featuredLink.sku}</span> : null}
            {featuredLink.label}
            <span aria-hidden="true">→</span>
          </a>
        ) : null}
      </div>

      {images.length > 1 ? (
        <div className="sf-gallery-thumbs" role="group" aria-label={copy.galleryLabel}>
          {images.map((img, idx) => (
            <button
              key={img.src}
              type="button"
              className={`sf-gallery-thumb${idx === safeIndex ? " is-active" : ""}`}
              aria-pressed={idx === safeIndex}
              aria-label={
                lang === "zh"
                  ? `${copy.thumbPrefix} ${idx + 1} 张：${img.alt}`
                  : `${copy.thumbPrefix} ${idx + 1}: ${img.alt}`
              }
              onClick={() => setActiveIndex(idx)}
            >
              <img
                src={img.src}
                alt=""
                width={img.width}
                height={img.height}
                loading="lazy"
                {...imageMediaAttrs(img)}
              />
            </button>
          ))}
        </div>
      ) : null}

      <dialog
        ref={dialogRef}
        className="sf-lightbox-dialog"
        aria-labelledby={titleId}
        onKeyDown={handleDialogKeyDown}
        {...CLOSED_BY_ANY}
      >
        <div className="sf-lightbox-bar">
          <h2 id={titleId} className="sf-lightbox-caption">
            {current.alt}
            {images.length > 1 ? (
              <span className="sf-lightbox-counter"> ({safeIndex + 1} / {images.length})</span>
            ) : null}
          </h2>
          <button
            type="button"
            className="sf-dialog-close"
            aria-label={copy.close}
            onClick={() => dialogRef.current?.close()}
          >
            ×
          </button>
        </div>

        <div className="sf-lightbox-body">
          {images.length > 1 ? (
            <button
              type="button"
              className="sf-lightbox-nav is-prev"
              aria-label={copy.prev}
              onClick={showPrev}
            >
              ‹
            </button>
          ) : null}
          <img
            src={current.src}
            alt={current.alt}
            width={current.width}
            height={current.height}
          />
          {images.length > 1 ? (
            <button
              type="button"
              className="sf-lightbox-nav is-next"
              aria-label={copy.next}
              onClick={showNext}
            >
              ›
            </button>
          ) : null}
        </div>
      </dialog>
    </div>
  );
}

/** 渐进增强导航分类下拉菜单：保留原生 <details> 无 JS 可用性，增加外部点击与 Esc 关闭及视口右边界自适应对齐。 */
export function NavDropdownClient({
  label,
  active,
  allHref,
  allLabel,
  items,
  className = "sf-nav-dropdown",
}: {
  label: string;
  active: boolean;
  allHref: string;
  allLabel: string;
  items: Array<{ label: string; href: string; count: number }>;
  className?: string;
}) {
  const detailsRef = useRef<HTMLDetailsElement | null>(null);
  const summaryRef = useRef<HTMLElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [alignEnd, setAlignEnd] = useState(false);

  useEffect(() => {
    const details = detailsRef.current;
    if (!details) return;

    const closeMenu = (restoreFocus = false) => {
      if (details.open) {
        details.open = false;
        if (restoreFocus) summaryRef.current?.focus();
      }
    };

    const onPointerDown = (event: PointerEvent) => {
      if (!details.open) return;
      if (!details.contains(event.target as Node)) {
        closeMenu(false);
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && details.open) {
        event.preventDefault();
        closeMenu(true);
      }
    };

    const onToggle = () => {
      if (!details.open) return;
      const panel = panelRef.current;
      if (!panel) return;
      const triggerRect = details.getBoundingClientRect();
      const estimatedWidth = Math.min(520, window.innerWidth - 32);
      setAlignEnd(triggerRect.left + estimatedWidth > window.innerWidth - 16);
    };

    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    details.addEventListener("toggle", onToggle);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      details.removeEventListener("toggle", onToggle);
    };
  }, []);

  /** 点击下拉菜单内的任意链接后立即收起面板。 */
  function handleNavigate() {
    if (detailsRef.current) detailsRef.current.open = false;
  }

  return (
    <details ref={detailsRef} className={className}>
      <summary
        ref={summaryRef}
        className="sf-nav-link"
        aria-current={active ? "page" : undefined}
      >
        {label} <span aria-hidden="true" className="sf-caret">▾</span>
      </summary>
      <div
        ref={panelRef}
        className={`sf-nav-dropdown-panel${alignEnd ? " is-align-end" : ""}`}
      >
        <div className="sf-nav-dropdown-grid">
          {items.map((cat) => (
            <a
              key={cat.href}
              href={cat.href}
              className="sf-nav-dropdown-item"
              onClick={handleNavigate}
            >
              <span>{cat.label}</span>
              {cat.count > 0 ? <small>{cat.count}</small> : null}
            </a>
          ))}
        </div>
        <div className="sf-nav-dropdown-foot">
          <a href={allHref} onClick={handleNavigate}>
            {allLabel} →
          </a>
        </div>
      </div>
    </details>
  );
}

/** 首页自适应全宽主视觉轮播：支持默认 42%/58%、全幅满屏 (`fullbleed`) 与底部缩略图导航 (`thumbs`) 三种形态，首张 SSR 直出保 LCP，支持 WCAG 2.2.2 暂停键、prefers-reduced-motion、键盘与滑动翻页。 */
export function HeroCarouselClient({
  slides,
  zh,
  locale,
  mediaFrame,
  collectionLinks,
  showCollectionLinks = false,
  secondaryCtaLabel,
  inspectable = false,
  blockId,
  canonicalKey,
  carouselIntervalMs,
  mode = "default",
}: {
  slides: HeroCarouselSlide[];
  zh: boolean;
  locale?: string;
  mediaFrame?: string;
  collectionLinks?: Array<{ label: string; href: string; count: number }>;
  showCollectionLinks?: boolean;
  secondaryCtaLabel?: string;
  inspectable?: boolean;
  blockId?: string;
  canonicalKey?: string;
  carouselIntervalMs?: number;
  mode?: "default" | "fullbleed" | "thumbs";
}) {
  const [active, setActive] = useState(0);
  const [hoverPaused, setHoverPaused] = useState(false);
  const [userPaused, setUserPaused] = useState(false);
  const [studioPaused, setStudioPaused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [statusMessage, setStatusMessage] = useState("");
  const touchStartX = useRef<number | null>(null);
  const total = slides.length;
  const currentActive = total > 0 ? active % total : 0;
  const resolvedIntervalMs =
    typeof carouselIntervalMs === "number" && Number.isFinite(carouselIntervalMs)
      ? Math.min(12000, Math.max(4000, Math.round(carouselIntervalMs)))
      : 5500;
  const resolvedBlockId = blockId ?? "hero-carousel";
  const resolvedCanonicalBlock =
    canonicalKey ?? deriveCanonicalBlockKey(resolvedBlockId, locale);
  const lang = resolveUiLocale(locale, zh);
  const copy = {
    en: {
      region: "Featured showcase",
      prev: "Previous slide",
      next: "Next slide",
      pause: "Pause slideshow",
      play: "Play slideshow",
      dotsLabel: "Choose slide",
      seriesLabel: "Product series",
      slidePos: (i: number, n: number) => `Slide ${i} of ${n}`,
      goTo: (i: number, title: string) => `Go to slide ${i}: ${title}`,
    },
    zh: {
      region: "首页主视觉轮播",
      prev: "上一张轮播",
      next: "下一张轮播",
      pause: "暂停自动轮播",
      play: "恢复自动轮播",
      dotsLabel: "轮播页切换",
      seriesLabel: "核心产品系列",
      slidePos: (i: number, n: number) => `第 ${i} 屏，共 ${n} 屏`,
      goTo: (i: number, title: string) => `切换到第 ${i} 屏：${title}`,
    },
    vi: {
      region: "Trình chiếu nổi bật",
      prev: "Trang trước",
      next: "Trang tiếp theo",
      pause: "Tạm dừng trình chiếu",
      play: "Tiếp tục trình chiếu",
      dotsLabel: "Chọn trang trình chiếu",
      seriesLabel: "Dòng sản phẩm chính",
      slidePos: (i: number, n: number) => `Trang ${i} trên ${n}`,
      goTo: (i: number, title: string) => `Chuyển đến trang ${i}: ${title}`,
    },
  }[lang];

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);

  useEffect(() => {
    if (!inspectable || typeof window === "undefined") return;

    if (document.documentElement.getAttribute("data-sf-animations-paused") === "true") {
      setStudioPaused(true);
    }

    const onAnimationsPaused = (event: Event) => {
      const detail = (event as CustomEvent<{ paused?: boolean } | boolean>).detail;
      if (typeof detail === "boolean") {
        setStudioPaused(detail);
      } else if (detail && typeof detail.paused === "boolean") {
        setStudioPaused(detail.paused);
      } else {
        setStudioPaused(
          document.documentElement.getAttribute("data-sf-animations-paused") === "true"
        );
      }
    };

    const onSetCarouselSlide = (event: Event) => {
      const detail = (
        event as CustomEvent<{
          blockId?: string;
          canonicalKey?: string;
          slideId?: string;
          slideKey?: string;
          index?: number;
          slideIndex?: number;
        }>
      ).detail;
      if (!detail) return;
      if (
        detail.blockId &&
        blockId &&
        detail.blockId !== blockId &&
        detail.canonicalKey !== resolvedCanonicalBlock
      ) {
        return;
      }
      if (detail.slideId) {
        const byId = slides.findIndex(
          (item) =>
            item.id === detail.slideId || `${resolvedBlockId}/slides/${item.id}` === detail.slideId
        );
        if (byId >= 0) {
          setActive(byId);
          return;
        }
      }
      if (detail.slideKey) {
        const byKey = slides.findIndex(
          (item) => (item.slideKey || deriveCanonicalSlideKey(item.id, locale)) === detail.slideKey
        );
        if (byKey >= 0) {
          setActive(byKey);
          return;
        }
      }
      const fallbackIndex = typeof detail.index === "number" ? detail.index : detail.slideIndex;
      if (
        typeof fallbackIndex === "number" &&
        Number.isInteger(fallbackIndex) &&
        fallbackIndex >= 0 &&
        fallbackIndex < slides.length
      ) {
        setActive(fallbackIndex);
      }
    };

    window.addEventListener("sf-studio:animations-paused", onAnimationsPaused);
    window.addEventListener("sf-studio:set-carousel-slide", onSetCarouselSlide);
    return () => {
      window.removeEventListener("sf-studio:animations-paused", onAnimationsPaused);
      window.removeEventListener("sf-studio:set-carousel-slide", onSetCarouselSlide);
    };
  }, [inspectable, blockId, resolvedCanonicalBlock, locale, slides]);

  useEffect(() => {
    if (total <= 1 || hoverPaused || userPaused || reducedMotion || studioPaused) return;
    const timer = window.setInterval(() => {
      setActive((prev) => (prev + 1) % total);
    }, resolvedIntervalMs);
    return () => window.clearInterval(timer);
  }, [total, hoverPaused, userPaused, reducedMotion, studioPaused, resolvedIntervalMs]);

  /** 切换至指定索引并按需向辅助技术播报当前屏次。 */
  function goToSlide(nextIndex: number, announce = true) {
    setActive(nextIndex);
    if (announce && slides[nextIndex]) {
      setStatusMessage(`${copy.slidePos(nextIndex + 1, total)}: ${slides[nextIndex].headline}`);
    }
  }

  /** 切换至上一张轮播图。 */
  function handlePrev() {
    goToSlide((currentActive - 1 + total) % total, true);
  }

  /** 切换至下一张轮播图。 */
  function handleNext() {
    goToSlide((currentActive + 1) % total, true);
  }

  /** 响应左右方向键切换轮播页，避免劫持链接和按钮的默认按键行为。 */
  function handleKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (total <= 1) return;
    const target = e.target as HTMLElement | null;
    if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      handlePrev();
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      handleNext();
    }
  }

  /** 记录移动端触控起始位置以支持左右滑动翻页。 */
  function handleTouchStart(e: React.TouchEvent<HTMLDivElement>) {
    touchStartX.current = e.touches[0]?.clientX ?? null;
  }

  /** 根据滑动位移触发上一页或下一页切换。 */
  function handleTouchEnd(e: React.TouchEvent<HTMLDivElement>) {
    if (touchStartX.current === null || total <= 1) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartX.current;
    const delta = endX - touchStartX.current;
    touchStartX.current = null;
    if (Math.abs(delta) < 42) return;
    if (delta > 0) handlePrev();
    else handleNext();
  }

  return (
    <div
      className={`sf-hero-carousel${mode === "fullbleed" ? " sf-hero-carousel--fullbleed" : mode === "thumbs" ? " sf-hero-carousel--thumbs" : ""}`}
      data-carousel-mode={mode}
      role="region"
      aria-roledescription="carousel"
      aria-label={copy.region}
      onMouseEnter={() => setHoverPaused(true)}
      onMouseLeave={() => setHoverPaused(false)}
      onFocus={() => setHoverPaused(true)}
      onBlur={() => setHoverPaused(false)}
      onKeyDown={handleKeyDown}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      <p className="visually-hidden" role="status" aria-live="polite">
        {statusMessage}
      </p>

      <div className="sf-hero-carousel-track">
        {slides.map((slide, idx) => {
          const isCurrent = idx === currentActive;
          const resolvedSlideKey = slide.slideKey || deriveCanonicalSlideKey(slide.id, locale);
          const isCutoutFrame =
            mediaFrame === "studio-cutout" ||
            slide.image?.mediaRole === "cutout" ||
            slide.image?.mediaRole === "diagram";
          const isWidePhoto = Boolean(
            slide.image &&
              (mode === "fullbleed" ||
                (!isCutoutFrame &&
                  slide.image.width / Math.max(1, slide.image.height) >= 1.38))
          );
          const slideMode = slide.image
            ? isWidePhoto
              ? "is-bleed"
              : "is-spotlight"
            : "is-editorial";
          const TitleTag = idx === 0 ? "h1" : "h2";

          return (
            <article
              key={slide.id}
              className={`sf-hero-slide ${slideMode}${isCurrent ? " is-active" : ""}`}
              role="group"
              aria-roledescription="slide"
              aria-label={copy.slidePos(idx + 1, total)}
              aria-hidden={!isCurrent}
              {...(inspectable ? { "data-sf-slide-index": String(idx) } : {})}
              {...sfTarget(Boolean(inspectable), {
                kind: "subitem",
                targetId: `${resolvedBlockId}/slides/${slide.id}`,
                canonicalKey: `${resolvedCanonicalBlock}/slides/${resolvedSlideKey}`,
                targetType: "hero-slide",
                label: `Banner #${idx + 1}`,
                parentTargetId: resolvedBlockId,
                slideId: slide.id,
                slideKey: resolvedSlideKey,
              })}
            >
              {slide.image && isWidePhoto ? (
                <>
                  <img
                    className="sf-carousel-bg"
                    src={slide.image.src}
                    alt={slide.image.alt}
                    width={slide.image.width}
                    height={slide.image.height}
                    fetchPriority={idx === 0 ? "high" : "low"}
                    loading={idx === 0 ? "eager" : "lazy"}
                    {...imageMediaAttrs(slide.image)}
                  />
                  <div className="sf-carousel-scrim" aria-hidden="true" />
                </>
              ) : (
                <div className="sf-carousel-architectural-bg" aria-hidden="true" />
              )}

              <div className="sf-container sf-carousel-inner">
                <div className={slideMode === "is-spotlight" ? "sf-carousel-spotlight-grid" : "sf-carousel-bleed-grid"}>
                  <div className="sf-carousel-copy">
                    {slide.eyebrow ? (
                      <p className="sf-carousel-eyebrow">{slide.eyebrow}</p>
                    ) : null}
                    <TitleTag className="sf-carousel-title">{slide.headline}</TitleTag>
                    {slide.subheadline ? (
                      <p className="sf-carousel-lead">{slide.subheadline}</p>
                    ) : null}
                    <div className="sf-carousel-actions">
                      <a
                        className="sf-carousel-cta-primary"
                        href={slide.ctaHref}
                        tabIndex={isCurrent ? undefined : -1}
                      >
                        <span>{slide.ctaLabel}</span>
                        <span aria-hidden="true">→</span>
                      </a>
                      {slide.secondaryCtaLabel && slide.secondaryCtaHref ? (
                        <a
                          className="sf-carousel-cta-secondary"
                          href={slide.secondaryCtaHref}
                          tabIndex={isCurrent ? undefined : -1}
                        >
                          {slide.secondaryCtaLabel}
                        </a>
                      ) : null}
                    </div>
                    {showCollectionLinks && idx === 0 && collectionLinks && collectionLinks.length > 0 ? (
                      <nav
                        className="sf-carousel-quicklinks"
                        aria-label={secondaryCtaLabel ?? copy.seriesLabel}
                      >
                        {collectionLinks.map((link) => (
                          <a
                            key={link.href}
                            href={link.href}
                            tabIndex={isCurrent ? undefined : -1}
                          >
                            <span>{link.label}</span>
                            <small>({link.count}) ↗</small>
                          </a>
                        ))}
                      </nav>
                    ) : null}
                  </div>

                  {slideMode === "is-spotlight" && slide.image ? (
                    <div className="sf-carousel-product-frame">
                      <img
                        className="sf-carousel-stage-img"
                        src={slide.image.src}
                        alt={slide.image.alt}
                        width={slide.image.width}
                        height={slide.image.height}
                        fetchPriority={idx === 0 ? "high" : "low"}
                        loading={idx === 0 ? "eager" : "lazy"}
                        {...imageMediaAttrs(slide.image)}
                      />
                    </div>
                  ) : null}
                </div>
              </div>
            </article>
          );
        })}
      </div>

      {total > 1 ? (
        <div
          className="sf-carousel-controls"
          {...sfInteractiveControl(Boolean(inspectable))}
        >
          <button
            type="button"
            className="sf-carousel-arrow is-prev"
            aria-label={copy.prev}
            onClick={handlePrev}
          >
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 18l-6-6 6-6" />
            </svg>
          </button>

          {mode !== "thumbs" ? (
            <div className="sf-carousel-dock">
              <div className="sf-carousel-dots" role="group" aria-label={copy.dotsLabel}>
                {slides.map((slide, idx) => (
                  <button
                    key={slide.id}
                    type="button"
                    className={`sf-carousel-dot${idx === currentActive ? " is-active" : ""}`}
                    aria-current={idx === currentActive ? "true" : undefined}
                    aria-label={copy.goTo(idx + 1, slide.headline)}
                    onClick={() => goToSlide(idx, true)}
                  >
                    <span className="sf-carousel-dot-pip" aria-hidden="true" />
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          <button
            type="button"
            className="sf-carousel-pause is-corner"
            aria-pressed={userPaused}
            aria-label={userPaused ? copy.play : copy.pause}
            onClick={() => setUserPaused((p) => !p)}
          >
            {userPaused ? (
              <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor" aria-hidden="true">
                <path d="M8 5v14l11-7z" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor" aria-hidden="true">
                <path d="M6 5h4v14H6zm8 0h4v14h-4z" />
              </svg>
            )}
          </button>

          <button
            type="button"
            className="sf-carousel-arrow is-next"
            aria-label={copy.next}
            onClick={handleNext}
          >
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 18l6-6-6-6" />
            </svg>
          </button>
        </div>
      ) : null}

      {mode === "thumbs" && total > 0 ? (
        <div
          className="sf-carousel-thumb-rail-wrap"
          {...sfInteractiveControl(Boolean(inspectable))}
        >
          <div className="sf-container">
            <div className="sf-carousel-thumb-rail" role="group" aria-label={copy.dotsLabel}>
              {slides.map((slide, idx) => {
                const isCurrent = idx === currentActive;
                return (
                  <button
                    key={`thumb-${slide.id}`}
                    type="button"
                    className={`sf-carousel-thumb-btn${isCurrent ? " is-active" : ""}`}
                    aria-current={isCurrent ? "true" : undefined}
                    aria-label={copy.goTo(idx + 1, slide.headline)}
                    onClick={() => goToSlide(idx, true)}
                  >
                    {slide.image ? (
                      <span className="sf-carousel-thumb-media" aria-hidden="true">
                        <img
                          src={slide.image.src}
                          alt=""
                          width={slide.image.width}
                          height={slide.image.height}
                          fetchPriority="low"
                          loading="lazy"
                        />
                      </span>
                    ) : (
                      <span className="sf-carousel-thumb-num" aria-hidden="true">
                        {String(idx + 1).padStart(2, "0")}
                      </span>
                    )}
                    <span className="sf-carousel-thumb-copy">
                      <span className="sf-carousel-thumb-index">
                        {String(idx + 1).padStart(2, "0")}
                      </span>
                      <span className="sf-carousel-thumb-title">{slide.headline}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export interface CaseStudyDossierItem {
  id: string;
  title: string;
  industry: string;
  summary: string;
  outcome: string;
  metrics?: Array<{ label: string; value: string }>;
  image?: GalleryImageItem;
  href?: string;
}

export interface CaseStudyDossierClientProps {
  items: CaseStudyDossierItem[];
  locale?: string;
  outcomeLabel: string;
  detailCtaLabel: string;
}

/** 交互式主从工程案例档案柜：桌面端左 60% 展示当前案例大图与实测指标，右 40% 提供深海蓝计数顶栏与键盘可达缩略图切换列表；无 JS 时首条完整可见且全部条目留存 SSR HTML。 */
export function CaseStudyDossierClient({
  items,
  locale,
  outcomeLabel,
  detailCtaLabel,
}: CaseStudyDossierClientProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const uid = useId();

  if (items.length === 0) return null;

  const lang = resolveUiLocale(locale);
  const copy = {
    en: {
      railHeading: "PROJECT DOSSIERS",
      listLabel: "Project dossiers",
      verifiedBadge: "VERIFIED CASE",
    },
    zh: {
      railHeading: "核验工程档案",
      listLabel: "工程案例切换列表",
      verifiedBadge: "核验案例",
    },
    vi: {
      railHeading: "HỒ SƠ DỰ ÁN",
      listLabel: "Danh sách dự án tiêu biểu",
      verifiedBadge: "DỰ ÁN XÁC MINH",
    },
  }[lang];

  const total = items.length;
  const safeIndex = Math.min(activeIndex, total - 1);
  const hasSwitcher = total >= 2;
  const padTwo = (n: number) => String(n).padStart(2, "0");

  /** 切换当前选中的工程案例并同步键盘焦点（selection follows focus）。 */
  function selectDossier(nextIdx: number, moveFocus = false) {
    const normalized = ((nextIdx % total) + total) % total;
    setActiveIndex(normalized);
    if (moveFocus) {
      tabRefs.current[normalized]?.focus();
    }
  }

  /** 支持上下方向键与 Home/End 键在案例切换列表间快速导航。 */
  function handleTabKeyDown(e: React.KeyboardEvent<HTMLButtonElement>, idx: number) {
    if (!hasSwitcher) return;
    if (e.key === "ArrowDown" || e.key === "ArrowRight") {
      e.preventDefault();
      selectDossier(idx + 1, true);
    } else if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
      e.preventDefault();
      selectDossier(idx - 1, true);
    } else if (e.key === "Home") {
      e.preventDefault();
      selectDossier(0, true);
    } else if (e.key === "End") {
      e.preventDefault();
      selectDossier(total - 1, true);
    }
  }

  return (
    <div className={`sf-dossier-cabinet${hasSwitcher ? "" : " is-single"}`}>
      <div className="sf-dossier-stage">
        {items.map((item, idx) => {
          const isActive = idx === safeIndex;
          const tabId = `${uid}-tab-${item.id}`;
          const panelId = `${uid}-panel-${item.id}`;
          const hasImg = Boolean(
            item.image &&
              (item.image.src.startsWith("/") || item.image.src.startsWith("http"))
          );

          return (
            <div
              key={item.id}
              id={panelId}
              role={hasSwitcher ? "tabpanel" : undefined}
              aria-labelledby={hasSwitcher ? tabId : undefined}
              hidden={!isActive}
              className="sf-dossier-panel"
            >
              <article className={`sf-dossier-card${hasImg ? " has-image" : ""}`}>
                {hasImg && item.image ? (
                  <div className="sf-dossier-media">
                    <img
                      src={item.image.src}
                      alt={item.image.alt}
                      width={item.image.width}
                      height={item.image.height}
                      loading={idx === 0 ? "eager" : "lazy"}
                      {...imageMediaAttrs(item.image)}
                    />
                    <span className="sf-dossier-status-badge">{item.industry}</span>
                  </div>
                ) : null}

                <div className="sf-dossier-body">
                  <div className="sf-dossier-meta-row">
                    {!hasImg ? (
                      <span className="sf-case-industry">{item.industry}</span>
                    ) : (
                      <span className="sf-dossier-verified-tag">{copy.verifiedBadge}</span>
                    )}
                    <span className="sf-dossier-index-chip" aria-hidden="true">
                      {padTwo(idx + 1)} / {padTwo(total)}
                    </span>
                  </div>

                  <h3 className="sf-dossier-title">{item.title}</h3>
                  <p className="sf-dossier-summary">{item.summary}</p>

                  <div className="sf-dossier-outcome">
                    <strong>{outcomeLabel}</strong>
                    <p>{item.outcome}</p>
                  </div>

                  {item.metrics && item.metrics.length > 0 ? (
                    <dl className="sf-dossier-metrics">
                      {item.metrics.slice(0, 3).map((m) => (
                        <div key={`${item.id}-${m.label}`}>
                          <dt>{m.label}</dt>
                          <dd>{m.value}</dd>
                        </div>
                      ))}
                    </dl>
                  ) : null}

                  {item.href ? (
                    <div className="sf-dossier-foot">
                      <a className="sf-dossier-cta" href={item.href}>
                        <span>{detailCtaLabel}</span>
                        <span aria-hidden="true">→</span>
                      </a>
                    </div>
                  ) : null}
                </div>
              </article>
            </div>
          );
        })}
      </div>

      {hasSwitcher ? (
        <aside className="sf-dossier-rail">
          <div className="sf-dossier-rail-head">
            <span>{copy.railHeading}</span>
            <span className="sf-dossier-counter">
              {padTwo(safeIndex + 1)} / {padTwo(total)}
            </span>
          </div>

          <div
            className="sf-dossier-list"
            role="tablist"
            aria-orientation="vertical"
            aria-label={copy.listLabel}
          >
            {items.map((item, idx) => {
              const isActive = idx === safeIndex;
              const tabId = `${uid}-tab-${item.id}`;
              const hasImg = Boolean(
                item.image &&
                  (item.image.src.startsWith("/") || item.image.src.startsWith("http"))
              );
              const primaryMetric = item.metrics?.[0];

              return (
                <button
                  key={item.id}
                  ref={(el) => {
                    tabRefs.current[idx] = el;
                  }}
                  id={tabId}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  tabIndex={isActive ? 0 : -1}
                  className={`sf-dossier-tab${isActive ? " is-active" : ""}`}
                  onClick={() => selectDossier(idx, false)}
                  onKeyDown={(e) => handleTabKeyDown(e, idx)}
                >
                  {hasImg && item.image ? (
                    <span className="sf-dossier-thumb" aria-hidden="true">
                      <img
                        src={item.image.src}
                        alt=""
                        width={item.image.width}
                        height={item.image.height}
                        loading="lazy"
                      />
                    </span>
                  ) : (
                    <span className="sf-dossier-thumb is-num" aria-hidden="true">
                      {padTwo(idx + 1)}
                    </span>
                  )}

                  <span className="sf-dossier-tab-copy">
                    <span className="sf-dossier-tab-kicker">
                      <span>{item.industry}</span>
                      <span className="sf-dossier-tab-num">{padTwo(idx + 1)}</span>
                    </span>
                    <span className="sf-dossier-tab-title">{item.title}</span>
                    {primaryMetric ? (
                      <span className="sf-dossier-tab-metric">
                        {primaryMetric.label}: <strong>{primaryMetric.value}</strong>
                      </span>
                    ) : (
                      <span className="sf-dossier-tab-metric">{item.outcome}</span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </aside>
      ) : null}
    </div>
  );
}

export interface HeroSearchableProductItem {
  slug: string;
  sku?: string;
  name: string;
  categoryName?: string;
  summary?: string;
  specLine?: string;
  href: string;
}

export interface HeroCatalogSearchClientProps {
  items: HeroSearchableProductItem[];
  hotLinks?: Array<{ label: string; href: string; count?: number }>;
  catalogHref: string;
  locale?: string;
}

/** 首屏型号与参数直搜交互组件：支持按 SKU、名称与核心规格即时匹配并直达产品详情或跳转目录。 */
export function HeroCatalogSearchClient({
  items,
  hotLinks = [],
  catalogHref,
  locale,
}: HeroCatalogSearchClientProps) {
  const [query, setQuery] = useState("");
  const [ready, setReady] = useState(false);
  const inputId = useId();
  const lang = resolveUiLocale(locale);
  const copy = {
    en: {
      searchLabel: "Search by SKU, model, material, or specification",
      placeholder: "Enter SKU, model, pressure, material, or spec...",
      submit: "Find Model",
      hotHeading: "Popular series",
      resultsLabel: "Matching verified models",
      noMatch: "No direct SKU match — browse full catalog or submit custom specs.",
      browseAll: "Browse full catalog",
    },
    zh: {
      searchLabel: "按型号、SKU、材质或技术参数直搜产品",
      placeholder: "输入型号、SKU、口径、压力、材质或参数直搜...",
      submit: "精准搜型号",
      hotHeading: "热门直达系列",
      resultsLabel: "已匹配在册型号",
      noMatch: "未找到完全匹配型号，可查看全部目录或直接定制询盘。",
      browseAll: "查看完整目录",
    },
    vi: {
      searchLabel: "Tìm kiếm theo mã SKU, mẫu mã hoặc thông số kỹ thuật",
      placeholder: "Nhập mã SKU, model, vật liệu hoặc thông số...",
      submit: "Tìm mẫu",
      hotHeading: "Danh mục nổi bật",
      resultsLabel: "Mẫu sản phẩm khớp",
      noMatch: "Không có mã trùng khớp — xem toàn bộ danh mục hoặc gửi yêu cầu OEM.",
      browseAll: "Xem toàn bộ danh mục",
    },
  }[lang];

  useEffect(() => {
    setReady(true);
  }, []);

  const tokens = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const matches =
    tokens.length > 0
      ? items
          .filter((item) => {
            const hay = [
              item.name,
              item.sku ?? "",
              item.categoryName ?? "",
              item.specLine ?? "",
              item.summary ?? "",
            ]
              .join(" ")
              .toLowerCase();
            return tokens.every((tk) => hay.includes(tk));
          })
          .slice(0, 5)
      : [];

  /** 提交首屏搜索表单：命中唯一或首选型号时直接跳转，否则平滑定位至页面产品目录区。 */
  function handleSearchSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (matches.length === 1 && typeof window !== "undefined") {
      window.location.assign(matches[0].href);
      return;
    }
    const catalogSearch = document.querySelector<HTMLInputElement>(".sf-range-search");
    if (catalogSearch && query.trim()) {
      const nativeSetter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      )?.set;
      nativeSetter?.call(catalogSearch, query.trim());
      catalogSearch.dispatchEvent(new Event("input", { bubbles: true }));
      catalogSearch.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    const target = document.getElementById("catalog");
    if (target) {
      target.scrollIntoView({ behavior: "smooth", block: "start" });
    } else if (typeof window !== "undefined" && catalogHref) {
      window.location.assign(catalogHref);
    }
  }

  return (
    <div className="sf-hero-catalog-search">
      <form
        className="sf-hero-search-form"
        role="search"
        action={catalogHref}
        onSubmit={handleSearchSubmit}
      >
        <label className="visually-hidden" htmlFor={inputId}>
          {copy.searchLabel}
        </label>
        <input
          id={inputId}
          name="q"
          type="search"
          className="sf-input sf-hero-search-input"
          value={query}
          placeholder={copy.placeholder}
          autoComplete="off"
          onChange={(e) => setQuery(e.currentTarget.value)}
        />
        <button type="submit" className="sf-btn sf-hero-search-btn">
          <span>{copy.submit}</span>
          <span aria-hidden="true">→</span>
        </button>
      </form>

      {tokens.length > 0 ? (
        <div
          className="sf-hero-search-results"
          role="region"
          aria-label={copy.resultsLabel}
          aria-live="polite"
        >
          {matches.length > 0 ? (
            <ul className="sf-hero-search-result-list">
              {matches.map((item) => (
                <li key={item.slug}>
                  <a className="sf-hero-search-result-link" href={item.href}>
                    <span className="sf-hero-search-result-main">
                      <strong>{item.name}</strong>
                      {item.specLine ? <small>{item.specLine}</small> : null}
                    </span>
                    <span className="sf-hero-search-result-meta">
                      {item.sku ? <span className="sf-sku-chip">{item.sku}</span> : null}
                      <span aria-hidden="true">→</span>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <div className="sf-hero-search-empty">
              <span>{copy.noMatch}</span>
              <a href={catalogHref}>{copy.browseAll} →</a>
            </div>
          )}
        </div>
      ) : null}

      {hotLinks.length > 0 ? (
        <nav className="sf-hero-hot-pills" aria-label={copy.hotHeading}>
          <span className="sf-hero-hot-label">{copy.hotHeading}:</span>
          {hotLinks.map((link) => (
            <a key={link.href} href={link.href} className="sf-hero-hot-pill">
              <span>{link.label}</span>
              {typeof link.count === "number" && link.count > 0 ? (
                <small>({link.count})</small>
              ) : null}
            </a>
          ))}
        </nav>
      ) : null}
    </div>
  );
}

export interface HeroInlineRfqClientProps {
  tenantId: string;
  locale: string;
  submitEndpoint: string;
  contactEmail?: string;
  title?: string;
  subtitle?: string;
}

/** 首屏嵌入式紧凑快速询价卡片：内置蜜罐防垃圾校验、交互后校验与无障碍播报，直连站点询盘接收接口。 */
export function HeroInlineRfqClient({
  tenantId,
  locale,
  submitEndpoint,
  contactEmail,
  title,
  subtitle,
}: HeroInlineRfqClientProps) {
  const uid = useId();
  const [ready, setReady] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [aiSource, setAiSource] = useState("direct");
  const [feedback, setFeedback] = useState<{ kind: "success" | "error"; text: string } | null>(
    null
  );
  const [mailtoHref, setMailtoHref] = useState<string | null>(null);
  const lang = resolveUiLocale(locale);
  const dict = LABELS[lang];
  const copy = {
    en: {
      heading: "Fast Engineering Quote",
      subheading: "Share your target model or specs for factory-direct pricing.",
      reqPlaceholder: "Target model, material, specs, or OEM notes (min 10 chars)...",
    },
    zh: {
      heading: "首屏快速工程报价",
      subheading: "填写意向型号或工况参数，源头工厂工程团队快速响应。",
      reqPlaceholder: "请简述意向型号、材质规格、数量或定制要求（至少 10 字）...",
    },
    vi: {
      heading: "Nhận báo giá kỹ thuật nhanh",
      subheading: "Gửi mã sản phẩm hoặc yêu cầu thông số để nhận báo giá trực tiếp.",
      reqPlaceholder: "Nhập mã mẫu, vật liệu, thông số hoặc yêu cầu OEM (tối thiểu 10 ký tự)...",
    },
  }[lang];

  const customEndpoint =
    typeof process !== "undefined" ? process.env?.NEXT_PUBLIC_INQUIRY_ENDPOINT?.trim() : "";
  const isStaticWithoutEndpoint =
    typeof process !== "undefined" &&
    process.env?.NEXT_PUBLIC_STATIC_EXPORT === "true" &&
    !customEndpoint;
  const resolvedEndpoint = customEndpoint || submitEndpoint;

  useEffect(() => {
    setReady(true);
    setAiSource(detectInquiryAiSource());
  }, []);

  /** 校验并提交首屏快速询价表单，兼容静态导出时的邮件回退。 */
  async function handleInlineSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setFeedback(null);
    setMailtoHref(null);
    if (!form.reportValidity()) return;

    setSubmitting(true);
    const fd = new FormData(form);
    const payload: Record<string, string> = {};
    for (const [key, val] of fd.entries()) {
      if (typeof val === "string") payload[key] = val;
    }
    try {
      const res = await fetch(resolvedEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error(String(res.status));
      setFeedback({ kind: "success", text: dict.success });
      form.reset();
    } catch {
      if (contactEmail) {
        const subject = encodeURIComponent(`Quick RFQ Inquiry - ${tenantId}`);
        const body = encodeURIComponent(
          `Name: ${payload.fullName ?? ""}\nEmail: ${payload.email ?? ""}\nQty: ${payload.quantity ?? ""}\n\n${payload.requirements ?? ""}`
        );
        setMailtoHref(`mailto:${contactEmail}?subject=${subject}&body=${body}`);
      }
      setFeedback({
        kind: "error",
        text: isStaticWithoutEndpoint && contactEmail ? dict.staticNotice : dict.failure,
      });
    } finally {
      setSubmitting(false);
    }
  }

  const headingId = `${uid}-inline-rfq-heading`;
  return (
    <div className="sf-hero-inline-rfq-card" data-inline-rfq="true">
      <div className="sf-inline-rfq-head">
        <h2 id={headingId} className="sf-inline-rfq-title">
          {title || copy.heading}
        </h2>
        <p className="sf-inline-rfq-sub">{subtitle || copy.subheading}</p>
      </div>

      <form
        className="sf-inline-rfq-form"
        method="POST"
        action={resolvedEndpoint}
        aria-labelledby={headingId}
        onSubmit={handleInlineSubmit}
      >
        <input type="hidden" name="tenantId" value={tenantId} />
        <input type="hidden" name="locale" value={locale} />
        <input type="hidden" name="requestType" value="selection-quotation" />
        <input type="hidden" name="aiSource" value={aiSource} />
        <div
          aria-hidden="true"
          style={{ position: "absolute", insetInlineStart: "-9999px" }}
        >
          <input
            type="text"
            name="company_website_fax"
            tabIndex={-1}
            autoComplete="off"
          />
        </div>

        <div className="sf-inline-rfq-row">
          <div className="sf-form-group">
            <label htmlFor={`${uid}-name`}>{dict.fullName}</label>
            <input
              id={`${uid}-name`}
              name="fullName"
              type="text"
              className="sf-input"
              required
              maxLength={120}
              autoComplete="name"
            />
          </div>
          <div className="sf-form-group">
            <label htmlFor={`${uid}-email`}>{dict.email}</label>
            <input
              id={`${uid}-email`}
              name="email"
              type="email"
              className="sf-input"
              required
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
            />
          </div>
        </div>

        <div className="sf-form-group">
          <label htmlFor={`${uid}-qty`}>{dict.quantity}</label>
          <input
            id={`${uid}-qty`}
            name="quantity"
            type="text"
            className="sf-input"
            maxLength={60}
            placeholder={dict.quantityPlaceholder}
          />
        </div>

        <div className="sf-form-group">
          <label htmlFor={`${uid}-req`}>{dict.requirements}</label>
          <textarea
            id={`${uid}-req`}
            name="requirements"
            rows={3}
            className="sf-textarea"
            required
            minLength={10}
            maxLength={2000}
            placeholder={copy.reqPlaceholder}
          />
        </div>

        <button
          type="submit"
          className="sf-btn sf-btn-block"
          disabled={!ready || submitting}
        >
          {submitting ? dict.submitting : dict.submit}
        </button>

        {feedback ? (
          <div
            role={feedback.kind === "error" ? "alert" : "status"}
            className={
              feedback.kind === "error"
                ? "sf-form-feedback sf-form-feedback-error"
                : "sf-form-feedback sf-form-feedback-success"
            }
          >
            <p style={{ margin: 0 }}>{feedback.text}</p>
            {feedback.kind === "error" && mailtoHref ? (
              <p style={{ margin: "0.4rem 0 0" }}>
                <a className="sf-btn sf-btn-secondary" href={mailtoHref}>
                  {dict.mailtoAction}
                </a>
              </p>
            ) : null}
          </div>
        ) : null}
      </form>
    </div>
  );
}

export interface HeroTabbedCategoryItem {
  id: string;
  label: string;
  description?: string;
  count?: number;
  href: string;
  coverImage?: GalleryImageItem;
  products: Array<{
    slug: string;
    sku?: string;
    name: string;
    specLine?: string;
    href: string;
    image?: GalleryImageItem;
  }>;
}

export interface HeroTabbedCategoryClientProps {
  tabs: HeroTabbedCategoryItem[];
  locale?: string;
}

/** 首屏按行业工况/产品系列切换预览的交互选项卡组件：严格遵循 WAI-ARIA tablist 规范与首屏 LCP 图像优先级控制。 */
export function HeroTabbedCategoryClient({
  tabs,
  locale,
}: HeroTabbedCategoryClientProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const uid = useId();
  const lang = resolveUiLocale(locale);
  const copy = {
    en: {
      tablistLabel: "Product series selector",
      exploreSeries: "Explore full series",
      modelsUnit: "models",
      viewSpec: "Specifications",
    },
    zh: {
      tablistLabel: "产品系列与工况切换",
      exploreSeries: "进入该系列目录",
      modelsUnit: "款型号",
      viewSpec: "查看规格",
    },
    vi: {
      tablistLabel: "Chọn dòng sản phẩm theo ứng dụng",
      exploreSeries: "Xem toàn bộ dòng sản phẩm",
      modelsUnit: "mẫu",
      viewSpec: "Thông số",
    },
  }[lang];

  if (tabs.length === 0) return null;
  const safeIdx = Math.min(activeIndex, tabs.length - 1);

  /** 切换当前激活系列选项卡并在键盘导航时移动焦点。 */
  function selectTab(nextIdx: number, moveFocus: boolean) {
    const wrapped = ((nextIdx % tabs.length) + tabs.length) % tabs.length;
    setActiveIndex(wrapped);
    if (moveFocus) {
      tabRefs.current[wrapped]?.focus();
    }
  }

  /** 支持左右方向键与 Home/End 在系列标签栏内无缝循环切换。 */
  function handleTabKeyDown(e: React.KeyboardEvent<HTMLButtonElement>, idx: number) {
    if (tabs.length <= 1) return;
    if (e.key === "ArrowRight") {
      e.preventDefault();
      selectTab(idx + 1, true);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      selectTab(idx - 1, true);
    } else if (e.key === "Home") {
      e.preventDefault();
      selectTab(0, true);
    } else if (e.key === "End") {
      e.preventDefault();
      selectTab(tabs.length - 1, true);
    }
  }

  return (
    <div className="sf-hero-tabs" data-hero-tabs="true">
      <div
        className="sf-hero-tablist"
        role="tablist"
        aria-label={copy.tablistLabel}
      >
        {tabs.map((tab, idx) => {
          const isSelected = idx === safeIdx;
          const tabId = `${uid}-hero-tab-${tab.id}`;
          return (
            <button
              key={tab.id}
              ref={(el) => {
                tabRefs.current[idx] = el;
              }}
              id={tabId}
              type="button"
              role="tab"
              aria-selected={isSelected}
              tabIndex={isSelected ? 0 : -1}
              className={`sf-hero-tab-btn${isSelected ? " is-active" : ""}`}
              onClick={() => selectTab(idx, false)}
              onKeyDown={(e) => handleTabKeyDown(e, idx)}
            >
              <span>{tab.label}</span>
              {typeof tab.count === "number" && tab.count > 0 ? (
                <small className="sf-hero-tab-count">{tab.count}</small>
              ) : null}
            </button>
          );
        })}
      </div>

      <div className="sf-hero-tabpanels">
        {tabs.map((tab, idx) => {
          const isSelected = idx === safeIdx;
          const tabId = `${uid}-hero-tab-${tab.id}`;
          const panelId = `${uid}-hero-panel-${tab.id}`;
          const stageImage = tab.coverImage ?? tab.products.find((prod) => prod.image)?.image;

          return (
            <div
              key={tab.id}
              id={panelId}
              role="tabpanel"
              aria-labelledby={tabId}
              hidden={!isSelected}
              className="sf-hero-tabpanel"
            >
              <div className={`sf-hero-tabpanel-inner${stageImage ? " has-visual" : ""}`}>
                {stageImage ? (
                  <div className="sf-hero-tabpanel-media">
                    <img
                      src={stageImage.src}
                      alt={stageImage.alt}
                      width={stageImage.width}
                      height={stageImage.height}
                      fetchPriority={idx === 0 ? "high" : "low"}
                      loading={idx === 0 ? "eager" : "lazy"}
                      {...imageMediaAttrs(stageImage)}
                    />
                  </div>
                ) : null}

                <div className="sf-hero-tabpanel-body">
                  <div className="sf-hero-tabpanel-head">
                    <div>
                      <h2 className="sf-hero-tabpanel-title">{tab.label}</h2>
                      {tab.description ? (
                        <p className="sf-hero-tabpanel-desc">{tab.description}</p>
                      ) : null}
                    </div>
                    <a className="sf-btn sf-btn-secondary sf-hero-tabpanel-cta" href={tab.href}>
                      <span>{copy.exploreSeries}</span>
                      <span aria-hidden="true">→</span>
                    </a>
                  </div>

                  {tab.products.length > 0 ? (
                    <ul className="sf-hero-tab-products">
                      {tab.products.slice(0, 3).map((prod) => (
                        <li key={prod.slug} className="sf-hero-tab-product-card">
                          <a href={prod.href} className="sf-hero-tab-product-link">
                            <span className="sf-hero-tab-product-meta">
                              {prod.sku ? <span className="sf-sku-chip">{prod.sku}</span> : null}
                              <strong>{prod.name}</strong>
                              {prod.specLine ? <small>{prod.specLine}</small> : null}
                            </span>
                            <span className="sf-hero-tab-product-go" aria-hidden="true">
                              {copy.viewSpec} →
                            </span>
                          </a>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
