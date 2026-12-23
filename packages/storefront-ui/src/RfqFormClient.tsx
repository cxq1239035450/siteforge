"use client";

import React, { useEffect, useId, useRef, useState } from "react";

export interface RfqProductContext {
  productName: string;
  sku: string;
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
  customLabels?: {
    requirementsLabel?: string;
    requirementsHint?: string;
    submitLabel?: string;
  };
}

const LABELS: Record<
  string,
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
    submitting: string;
    success: string;
    failure: string;
    noscript: string;
    productLegend: string;
    skuLabel: string;
    sourceLabel: string;
  }
> = {
  en: {
    fullName: "Full Name & Company",
    email: "Work Email Address",
    emailHint: "Format: engineer@company.com",
    emailError:
      "Enter a valid work email address in the format engineer@company.com.",
    phone: "Phone / WhatsApp (Optional)",
    requirements: "Workpiece Specs & Target Cycle Time",
    requirementsHint:
      "Include material, max dimensions (mm), and daily output target.",
    requirementsError: "Describe your request in at least 10 characters.",
    nameError: "Please enter your name or company name.",
    submit: "Send Engineering RFQ",
    submitting: "Submitting RFQ...",
    success: "Thank you. Your inquiry has been recorded.",
    failure: "Could not record your inquiry. Please keep your details and retry.",
    noscript: "Enable JavaScript to send an inquiry.",
    productLegend: "Product inquiry",
    skuLabel: "SKU",
    sourceLabel: "Source",
  },
  zh: {
    fullName: "您的姓名与企业名称",
    email: "企业联系邮箱",
    emailHint: "格式示例：engineer@company.com",
    emailError: "请输入格式正确的联系邮箱，例如 engineer@company.com。",
    phone: "联系电话 / 微信 / WhatsApp（选填）",
    requirements: "工件材质、尺寸与节拍技术要求",
    requirementsHint: "请简要说明工件尺寸(mm)、材质及期望产能节拍。",
    requirementsError: "请用至少 10 个字符说明采购需求。",
    nameError: "请填写您的姓名或公司名称。",
    submit: "提交工程技术询盘",
    submitting: "正在提交询盘...",
    success: "您的询盘已登记。",
    failure: "未能登记询盘，请保留内容并重试。",
    noscript: "请启用 JavaScript 以提交询盘。",
    productLegend: "询价产品",
    skuLabel: "型号",
    sourceLabel: "来源",
  },
  vi: {
    fullName: "Họ tên & Tên công ty",
    email: "Email công việc",
    emailHint: "Định dạng: engineer@company.com",
    emailError:
      "Vui lòng nhập địa chỉ email hợp lệ theo định dạng engineer@company.com.",
    phone: "Số điện thoại / WhatsApp / Zalo (Tùy chọn)",
    requirements: "Kích thước phôi & Yêu cầu kỹ thuật",
    requirementsHint:
      "Ghi rõ vật liệu, kích thước tối đa (mm) và sản lượng mục tiêu.",
    requirementsError:
      "Vui lòng nhập ít nhất 10 ký tự mô tả yêu cầu gia công của bạn.",
    nameError: "Vui lòng nhập họ tên hoặc tên công ty.",
    submit: "Gửi yêu cầu báo giá kỹ thuật",
    submitting: "Đang gửi...",
    success:
      "Đã nhận yêu cầu! Đội ngũ kỹ sư sẽ phản hồi trong vòng 24 giờ làm việc.",
    failure: "Không thể ghi nhận yêu cầu. Vui lòng giữ nguyên nội dung và thử lại.",
    noscript: "Vui lòng bật JavaScript để gửi yêu cầu.",
    productLegend: "Sản phẩm cần báo giá",
    skuLabel: "Mã SKU",
    sourceLabel: "Nguồn",
  },
};

/** 渲染遵循交互后校验、ARIA 动态播报与防垃圾蜜罐保护的多语种工程询盘表单，托管端与独立站共用。 */
export function RfqFormClient({
  headingId,
  tenantId,
  locale,
  submitEndpoint,
  customLabels,
  product: directProduct,
  choices,
}: RfqFormClientProps) {
  const [selected, setSelected] = useState("");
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

  const product =
    directProduct ??
    (choices && Object.hasOwn(choices, selected) ? choices[selected] : undefined);
  const uid = useId();
  const formRef = useRef<HTMLFormElement | null>(null);
  const announcerRef = useRef<HTMLDivElement | null>(null);
  // 服务端只接受 JSON，事件绑定前禁止浏览器以原生表单格式提前提交。
  const [ready, setReady] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  const resolvedEndpoint =
    (typeof process !== "undefined" && process.env?.NEXT_PUBLIC_INQUIRY_ENDPOINT?.trim()) ||
    submitEndpoint;
  const baseLabels = LABELS[locale] ?? LABELS.en;
  const t = {
    ...baseLabels,
    ...(customLabels?.requirementsLabel
      ? { requirements: customLabels.requirementsLabel }
      : {}),
    ...(customLabels?.requirementsHint
      ? { requirementsHint: customLabels.requirementsHint }
      : {}),
    ...(customLabels?.submitLabel ? { submit: customLabels.submitLabel } : {}),
  };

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

  /** 校验表单字段并提交询盘至服务端接口。 */
  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setFeedback(null);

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

    setSubmitting(true);
    try {
      const fd = new FormData(form);
      const payload = Object.fromEntries(fd.entries());
      const res = await fetch(resolvedEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error(String(res.status));
      setFeedback({ kind: "success", text: t.success });
      if (announcerRef.current) {
        announcerRef.current.textContent = t.success;
      }
      form.reset();
    } catch {
      setFeedback({ kind: "error", text: t.failure });
      if (announcerRef.current) {
        announcerRef.current.textContent = t.failure;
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
  const reqId = `${uid}-req`;
  const reqHintId = `${uid}-req-hint`;
  const reqErrId = `${uid}-req-err`;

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
          <span id={emailHintId} className="sf-hint">
            {t.emailHint}
          </span>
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
          <div id={emailErrId} className="sf-error-msg">
            <span role="img" aria-label="Error">
              ❌
            </span>{" "}
            {t.emailError}
          </div>
        </div>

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
          <label htmlFor={reqId}>
            {t.requirements}{" "}
            <span className="sf-required-star" aria-hidden="true">
              *
            </span>
          </label>
          <span id={reqHintId} className="sf-hint">
            {t.requirementsHint}
          </span>
          <textarea
            id={reqId}
            name="requirements"
            rows={4}
            className="sf-textarea"
            required
            minLength={10}
            maxLength={2000}
            aria-invalid="false"
            aria-describedby={reqHintId}
            data-error={reqErrId}
          />
          <div id={reqErrId} className="sf-error-msg">
            <span role="img" aria-label="Error">
              ❌
            </span>{" "}
            {t.requirementsError}
          </div>
        </div>

        <button
          type="submit"
          className="sf-btn sf-btn-block"
          disabled={!ready || submitting}
        >
          {submitting ? t.submitting : t.submit}
        </button>

        <noscript>{t.noscript}</noscript>
        {feedback ? (
          <p
            role={feedback.kind === "error" ? "alert" : "status"}
            className={
              feedback.kind === "error"
                ? "sf-form-feedback sf-form-feedback-error"
                : "sf-form-feedback sf-form-feedback-success"
            }
          >
            {feedback.text}
          </p>
        ) : null}
      </form>
    </>
  );
}

/** 在服务端渲染的对比表上按型号、材质和多项尺寸筛选。 */
export function ComparisonFilter({ captionId, zh }: { captionId: string; zh: boolean }) {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const [query, setQuery] = useState("");
  const [count, setCount] = useState<number>();

  /** 同时匹配所有输入项，保留表头及原有详情链接。 */
  function filterRows(value: string) {
    setQuery(value);
    const rows = document
      .getElementById(captionId)
      ?.closest("table")
      ?.querySelectorAll("tbody tr");
    const tokens = value.toLowerCase().trim().split(/\s+/);
    let matches = 0;
    rows?.forEach((row) => {
      const text = (row.textContent ?? "").toLowerCase();
      const shown = tokens.every((token) => text.includes(token));
      row.toggleAttribute("hidden", !shown);
      if (shown) matches++;
    });
    setCount(matches);
  }

  return (
    <div className="sf-filter">
      <label htmlFor={captionId + "-query"}>
        {zh ? "筛选型号与参数" : "Filter models and specifications"}
      </label>
      <input
        type="search"
        disabled={!ready}
        id={captionId + "-query"}
        className="sf-input"
        value={query}
        onChange={(e) => filterRows(e.currentTarget.value)}
      />
      <button type="button" disabled={!ready} onClick={() => filterRows("")}>
        {zh ? "重置" : "Reset"}
      </button>
      <output aria-live="polite">
        {count === undefined
          ? ""
          : count === 0
            ? zh
              ? "没有匹配型号，请调整条件"
              : "No matches. Try fewer filters."
            : count + (zh ? " 个结果" : " results")}
      </output>
    </div>
  );
}
