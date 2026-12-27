"use client";

import { useState, type FormEvent } from "react";
import { dossier, t } from "../lib/dossier";

export interface InquiryProductContext {
  productName?: string;
  sku?: string;
  sourcePage?: string;
}

export interface InquiryFormProps {
  locale: string;
  productContext?: InquiryProductContext;
}

type SubmitStatus = "idle" | "submitting" | "success" | "error";

export function InquiryForm({ locale, productContext }: InquiryFormProps) {
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [company, setCompany] = useState("");
  const [requirements, setRequirements] = useState("");
  const [honeypot, setHoneypot] = useState("");
  const [status, setStatus] = useState<SubmitStatus>("idle");
  const [feedback, setFeedback] = useState("");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (status === "submitting") return;

    setStatus("submitting");
    setFeedback("");

    const endpoint = process.env.NEXT_PUBLIC_INQUIRY_ENDPOINT || "/api/inquiries";

    const payload: Record<string, unknown> = {
      tenantId: dossier.tenantId,
      locale,
      fullName: fullName.trim(),
      email: email.trim(),
      requirements: requirements.trim(),
      company_website_fax: honeypot,
    };

    if (company.trim()) {
      payload.company = company.trim();
    }

    if (productContext?.productName || productContext?.sku || productContext?.sourcePage) {
      payload.productContext = {
        ...(productContext.productName ? { productName: productContext.productName } : {}),
        ...(productContext.sku ? { sku: productContext.sku } : {}),
        ...(productContext.sourcePage ? { sourcePage: productContext.sourcePage } : {}),
      };
    }

    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        throw new Error(`Request failed with status ${response.status}`);
      }

      setStatus("success");
      setFeedback(
        t(
          {
            zh: "您的打样与合作需求已收到，工作室团队将在 1 个工作日内与您联系。",
            en: "Your inquiry has been received. Our studio team will respond within one working day.",
          },
          locale
        )
      );
      setFullName("");
      setEmail("");
      setCompany("");
      setRequirements("");
      setHoneypot("");
    } catch {
      setStatus("error");
      setFeedback(
        t(
          {
            zh: "提交未成功，请检查您的信息或稍后重试。",
            en: "We could not submit your inquiry right now. Please check your details and try again.",
          },
          locale
        )
      );
    }
  }

  const hasProductContext = Boolean(productContext?.productName || productContext?.sku);

  return (
    <form className="sf-form" onSubmit={handleSubmit}>
      {hasProductContext && (
        <div
          style={{
            paddingBottom: "0.9rem",
            borderBottom: "1px solid var(--sf-hairline)",
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "0.5rem",
          }}
        >
          <span className="sf-label" style={{ margin: 0 }}>
            {t({ zh: "关联款式", en: "Referenced Look" }, locale)}
          </span>
          <span className="sf-sku">
            {[productContext?.sku, productContext?.productName].filter(Boolean).join(" · ")}
          </span>
        </div>
      )}

      <div className="sf-field">
        <label htmlFor="sf-inquiry-fullName" className="sf-label">
          {t({ zh: "姓名 *", en: "Full Name *" }, locale)}
        </label>
        <input
          id="sf-inquiry-fullName"
          name="fullName"
          type="text"
          required
          autoComplete="name"
          className="sf-input"
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          placeholder={t({ zh: "请输入您的姓名", en: "Your full name" }, locale)}
        />
      </div>

      <div className="sf-field">
        <label htmlFor="sf-inquiry-email" className="sf-label">
          {t({ zh: "工作邮箱 *", en: "Work Email *" }, locale)}
        </label>
        <input
          id="sf-inquiry-email"
          name="email"
          type="email"
          required
          autoComplete="email"
          className="sf-input"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder={t({ zh: "name@label.com", en: "name@label.com" }, locale)}
        />
      </div>

      <div className="sf-field">
        <label htmlFor="sf-inquiry-company" className="sf-label">
          {t({ zh: "品牌 / 工作室名称（选填）", en: "Label / Studio (Optional)" }, locale)}
        </label>
        <input
          id="sf-inquiry-company"
          name="company"
          type="text"
          autoComplete="organization"
          className="sf-input"
          value={company}
          onChange={(e) => setCompany(e.target.value)}
          placeholder={t({ zh: "独立品牌或公司名称", en: "Independent label or company" }, locale)}
        />
      </div>

      <div className="sf-field">
        <label htmlFor="sf-inquiry-requirements" className="sf-label">
          {t({ zh: "打样与生产需求 *", en: "Sampling & Production Brief *" }, locale)}
        </label>
        <textarea
          id="sf-inquiry-requirements"
          name="requirements"
          required
          className="sf-textarea"
          value={requirements}
          onChange={(e) => setRequirements(e.target.value)}
          placeholder={t(
            {
              zh: "请简述款式方向、面料偏好、尺码范围、目标起订量及期望打样时间。",
              en: "Share your silhouette direction, fabric preferences, size range, target quantities, and timeline.",
            },
            locale
          )}
        />
      </div>

      <div className="sf-honeypot" aria-hidden="true">
        <label htmlFor="sf-inquiry-honeypot">Company Website Fax</label>
        <input
          id="sf-inquiry-honeypot"
          name="company_website_fax"
          type="text"
          tabIndex={-1}
          autoComplete="off"
          value={honeypot}
          onChange={(e) => setHoneypot(e.target.value)}
        />
      </div>

      {status === "success" && (
        <div role="status" className="sf-form-status sf-form-status--success">
          {feedback}
        </div>
      )}

      {status === "error" && (
        <div role="alert" className="sf-form-status sf-form-status--error">
          {feedback}
        </div>
      )}

      <div>
        <button
          type="submit"
          className="sf-btn sf-btn--primary"
          disabled={status === "submitting"}
        >
          {status === "submitting"
            ? t({ zh: "正在提交…", en: "Sending..." }, locale)
            : t({ zh: "提交打样咨询", en: "Send Inquiry" }, locale)}
        </button>
      </div>
    </form>
  );
}
