"use client";

import React, { useEffect, useId, useRef, useState } from "react";

export interface RfqFormClientProps {
  product?: { productName: string; sku: string; specifications: string; sourcePage: string };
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
    requirementsError:
      "Describe your request in at least 10 characters.",
    nameError: "Please enter your name or company name.",
    submit: "Send Engineering RFQ",
    submitting: "Submitting RFQ...",
    success:
      "Thank you. Your inquiry has been recorded.",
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
  },
};

/** 渲染遵循交互后校验、ARIA 动态播报与防垃圾蜜罐保护的多语种工程询盘表单。 */
export function RfqFormClient({
  headingId,
  tenantId,
  locale,
  submitEndpoint,
  customLabels,
  product,
}: RfqFormClientProps) {
  const uid = useId();
  const formRef = useRef<HTMLFormElement | null>(null);
  const announcerRef = useRef<HTMLDivElement | null>(null);
  // 服务端只接受 JSON，事件绑定前禁止浏览器以原生表单格式提前提交。
  const [ready, setReady] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submittedMsg, setSubmittedMsg] = useState<string | null>(null);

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

    const dirtyState = new WeakMap<
      Element,
      { hasInteracted: boolean; hasBlurred: boolean }
    >();
    const flagged = new WeakSet<Element>();
    const announced = new WeakSet<Element>();
    let announceTimer: ReturnType<typeof setTimeout> | undefined;
    let announcedField: Element | null = null;

    /** 仅在字段处于无效状态时将错误提示节点关联至 aria-describedby。 */
    const linkError = (
      el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
      shown: boolean
    ) => {
      const errorId = el.dataset.error;
      if (!errorId) return;
      const ids = (el.getAttribute("aria-describedby") || "")
        .split(/\s+/)
        .filter((id) => id && id !== errorId);
      if (shown) ids.push(errorId);
      if (ids.length) el.setAttribute("aria-describedby", ids.join(" "));
      else el.removeAttribute("aria-describedby");
    };

    /** 提取供屏幕阅读器播报的纯文本，剔除装饰符号并保留图标语义文本。 */
    const spokenText = (node: HTMLElement): string => {
      const copy = node.cloneNode(true) as HTMLElement;
      copy.querySelectorAll('[aria-hidden="true"]').forEach((n) => n.remove());
      copy.querySelectorAll('[role="img"][aria-label]').forEach((n) => {
        n.replaceWith(`${n.getAttribute("aria-label")}: `);
      });
      return (copy.textContent || "").replace(/\s+/g, " ").trim();
    };

    /** 通过页面级礼貌实时区域延迟播报失焦后的字段校验错误。 */
    const announceError = (
      el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
    ) => {
      const errorId = el.dataset.error;
      const errorEl = errorId ? document.getElementById(errorId) : null;
      const announcer = announcerRef.current;
      if (!errorEl || !announcer) return;

      const label = el.labels?.[0] ? `${spokenText(el.labels[0])}: ` : "";
      clearTimeout(announceTimer);
      announcer.textContent = "";
      announcedField = el;
      announceTimer = setTimeout(() => {
        if (announcerRef.current) {
          announcerRef.current.textContent = label + spokenText(errorEl);
        }
      }, 500);
    };

    /** 同步表单控件的视觉 :user-invalid 状态与 ARIA 无障碍属性。 */
    const syncField = (target: EventTarget | null, announce = false) => {
      if (
        !(
          target instanceof HTMLInputElement ||
          target instanceof HTMLTextAreaElement ||
          target instanceof HTMLSelectElement
        )
      ) {
        return;
      }

      let isInvalid = false;
      if (supportsUserInvalid) {
        isInvalid = target.matches(":user-invalid");
      } else {
        const st = dirtyState.get(target);
        if (st?.hasInteracted && st?.hasBlurred) {
          isInvalid = !target.validity.valid;
          target.classList.toggle("user-invalid-fallback", isInvalid);
          target.classList.toggle("user-valid-fallback", !isInvalid);
        }
      }

      if (isInvalid) {
        if (announce && !announced.has(target)) {
          announceError(target);
          announced.add(target);
        }
        target.setAttribute("aria-invalid", "true");
        linkError(target, true);
        flagged.add(target);
      } else if (
        flagged.has(target) ||
        target.getAttribute("aria-invalid") !== "true"
      ) {
        target.setAttribute("aria-invalid", "false");
        linkError(target, false);
        flagged.delete(target);
        announced.delete(target);
        if (announcedField === target && announcerRef.current) {
          clearTimeout(announceTimer);
          announcerRef.current.textContent = "";
        }
      }
    };

    form
      .querySelectorAll("input, select, textarea")
      .forEach((el) => syncField(el, false));

    const onBlur = (e: Event) => {
      if (e.target instanceof Element) {
        const st = dirtyState.get(e.target) || {
          hasInteracted: false,
          hasBlurred: false,
        };
        st.hasBlurred = true;
        dirtyState.set(e.target, st);
      }
      syncField(e.target, true);
    };

    const onInput = (e: Event) => {
      if (e.target instanceof Element) {
        const st = dirtyState.get(e.target) || {
          hasInteracted: false,
          hasBlurred: false,
        };
        st.hasInteracted = true;
        dirtyState.set(e.target, st);
        if (e.target.hasAttribute("aria-invalid")) {
          syncField(e.target, false);
        }
      }
    };

    const onInvalid = (e: Event) => {
      if (e.target instanceof Element) {
        dirtyState.set(e.target, { hasInteracted: true, hasBlurred: true });
        announced.add(e.target);
        syncField(e.target, false);
      }
    };

    const onReset = () => {
      setTimeout(() => {
        form.querySelectorAll("input, select, textarea").forEach((el) => {
          dirtyState.delete(el);
          el.classList.remove("user-invalid-fallback", "user-valid-fallback");
          syncField(el, false);
        });
      });
    };

    form.addEventListener("blur", onBlur, true);
    form.addEventListener("input", onInput);
    form.addEventListener("invalid", onInvalid, true);
    form.addEventListener("reset", onReset, true);

    return () => {
      clearTimeout(announceTimer);
      form.removeEventListener("blur", onBlur, true);
      form.removeEventListener("input", onInput);
      form.removeEventListener("invalid", onInvalid, true);
      form.removeEventListener("reset", onReset, true);
    };
  }, []);

  /** 校验并异步提交工程询盘表单，失败时将焦点路由至首个无效字段。 */
  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    if (!form.checkValidity()) {
      const firstInvalid = form.querySelector<HTMLElement>(":invalid");
      firstInvalid?.focus();
      return;
    }

    setSubmittedMsg(null);
    setSubmitting(true);
    try {
      const fd = new FormData(form);
      const res = await fetch(submitEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(Object.fromEntries(fd.entries())),
      });
      if (!res.ok || !(await res.json()).ok) throw new Error("Inquiry rejected");
      setSubmittedMsg(t.success);
      form.reset();
    } catch {
      setSubmittedMsg(locale === "zh" ? "未能登记询盘，请保留内容并重试。" : "Could not record your inquiry. Please retry.");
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
        action={submitEndpoint}
        aria-labelledby={headingId}
        onSubmit={handleSubmit}
      >
        <input type="hidden" name="tenantId" value={tenantId} />
        <input type="hidden" name="locale" value={locale} />
        {product && (
          <fieldset className="sf-inquiry-product">
            <legend>{locale === "zh" ? "询价产品" : "Product inquiry"}</legend>
            <strong>{product.productName}</strong>
            {product.sku && <div>{locale === "zh" ? "型号" : "SKU"} · {product.sku}</div>}
            <p>{product.specifications}</p>
            <small>{locale === "zh" ? "来源" : "Source"} · {product.sourcePage}</small>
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

        <noscript>{locale === "zh" ? "请启用 JavaScript 以提交询盘。" : "Enable JavaScript to send an inquiry."}</noscript>
        {submittedMsg ? (
          <p
            role="status"
            style={{
              marginBlock: "1rem 0",
              padding: "0.875rem 1rem",
              borderRadius: "0.6rem",
              background: "#ecfdf5",
              border: "1px solid #a7f3d0",
              color: "#065f46",
              fontWeight: 600,
              fontSize: "0.92rem",
            }}
          >
            {submittedMsg}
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
    const rows = document.getElementById(captionId)?.closest("table")?.querySelectorAll("tbody tr");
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
      <label htmlFor={captionId + "-query"}>{zh ? "筛选型号与参数" : "Filter models and specifications"}</label>
      <input type="search" disabled={!ready} id={captionId + "-query"} className="sf-input" value={query}
        onChange={(e) => filterRows(e.currentTarget.value)} />
      <button type="button" disabled={!ready} onClick={() => filterRows("")}>{zh ? "重置" : "Reset"}</button>
      <output aria-live="polite">{count === undefined ? "" : count === 0
        ? (zh ? "没有匹配型号，请调整条件" : "No matches. Try fewer filters.")
        : count + (zh ? " 个结果" : " results")}</output>
    </div>
  );
}
