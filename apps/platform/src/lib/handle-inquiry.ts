import type { CompiledTenantSite } from "@siteforge/contracts";
import { resolvePageProductContext, type ShellPageData } from "@siteforge/storefront-ui";
import { loadCompiledTenantSite, loadPublishedSite } from "./tenant-store";
import { NextResponse, type NextRequest } from "next/server";
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { resolveTenantWorkspacePaths } from "@siteforge/generator";
import { resolveWorkspaceRoot } from "./admin-auth";
import { deployment } from "./release-store";
import { acceptInquiryProbe, probeHeader } from "./inquiry-probe";
import { enqueueInquiryNotice } from "./inquiry-mail";
import { canReceiveForgeInquiry, inquiryOrigin } from "./inquiry-access";

interface ValidatedLineItem {
  slug?: string;
  productName: string;
  sku?: string;
  quantity: string;
  specifications?: string;
  sourcePage?: string;
}

const ALLOWED_AI_SOURCES = [
  "chatgpt",
  "perplexity",
  "claude",
  "google",
  "bing",
  "yandex",
  "direct",
  "referral",
] as const;

export type InquiryAiSource = (typeof ALLOWED_AI_SOURCES)[number];

/** 从显式标记、UTM 参数或来源主机名识别询盘的搜索与 AI 归因渠道。 */
function matchAttributionKeyword(raw: string): InquiryAiSource | null {
  const lower = raw.trim().toLowerCase();
  if (!lower) return null;
  if ((ALLOWED_AI_SOURCES as readonly string[]).includes(lower)) {
    return lower as InquiryAiSource;
  }
  if (lower.includes("chatgpt") || lower.includes("openai")) return "chatgpt";
  if (lower.includes("perplexity")) return "perplexity";
  if (lower.includes("claude") || lower.includes("anthropic")) return "claude";
  if (lower.includes("google")) return "google";
  if (lower.includes("bing") || lower.includes("copilot")) return "bing";
  if (lower.includes("yandex")) return "yandex";
  return null;
}

/** 归一化询盘来源渠道（aiSource / utmSource / referrer），同源站内跳转归为 direct。 */
export function resolveInquiryAttribution(params: {
  aiSource?: string;
  utmSource?: string;
  referrer?: string;
  headerReferer?: string | null;
  siteDomain?: string;
  requestHost?: string | null;
}): { aiSource: InquiryAiSource; referrer?: string; utmSource?: string } {
  const utmSource = params.utmSource?.trim().slice(0, 80) || undefined;
  const rawReferrer = (params.referrer?.trim() || params.headerReferer?.trim() || "").slice(0, 300);
  const referrer = rawReferrer || undefined;

  const fromExplicit = params.aiSource ? matchAttributionKeyword(params.aiSource) : null;
  if (fromExplicit) {
    return { aiSource: fromExplicit, ...(referrer ? { referrer } : {}), ...(utmSource ? { utmSource } : {}) };
  }

  const fromUtm = utmSource ? matchAttributionKeyword(utmSource) : null;
  if (fromUtm) {
    return { aiSource: fromUtm, ...(referrer ? { referrer } : {}), ...(utmSource ? { utmSource } : {}) };
  }

  if (referrer && URL.canParse(referrer)) {
    const parsed = new URL(referrer);
    const refHost = parsed.hostname.toLowerCase().replace(/^www\./, "");
    const fromRef = matchAttributionKeyword(refHost);
    if (fromRef) {
      return { aiSource: fromRef, referrer, ...(utmSource ? { utmSource } : {}) };
    }
    const siteHost =
      params.siteDomain && URL.canParse(params.siteDomain)
        ? new URL(params.siteDomain).hostname.toLowerCase().replace(/^www\./, "")
        : "";
    const reqHost = (params.requestHost ?? "").split(":")[0].toLowerCase().replace(/^www\./, "");
    if (refHost && refHost !== siteHost && refHost !== reqHost && refHost !== "localhost" && refHost !== "127.0.0.1") {
      return { aiSource: "referral", referrer, ...(utmSource ? { utmSource } : {}) };
    }
  }

  return { aiSource: "direct", ...(referrer ? { referrer } : {}), ...(utmSource ? { utmSource } : {}) };
}

/** 校验并清洗多型号询价清单（支持 FormData JSON 字符串或原生数组格式），拦截跨租户路径伪造。 */
function parseAndValidateLineItems(
  raw: unknown,
  site: CompiledTenantSite,
  locale: string
): ValidatedLineItem[] | null {
  if (raw === undefined || raw === "") return [];
  let list: unknown = raw;
  if (typeof raw === "string") {
    try {
      list = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!Array.isArray(list) || list.length > 25) return null;

  const validated: ValidatedLineItem[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return null;
    const obj = entry as Record<string, unknown>;
    const productName = typeof obj.productName === "string" ? obj.productName.trim() : "";
    if (!productName || productName.length > 160) return null;

    const sku = typeof obj.sku === "string" ? obj.sku.trim().slice(0, 80) : "";
    const slug = typeof obj.slug === "string" ? obj.slug.trim().slice(0, 120) : "";
    const quantity =
      typeof obj.quantity === "string" && obj.quantity.trim()
        ? obj.quantity.trim().slice(0, 40)
        : typeof obj.quantity === "number" && Number.isFinite(obj.quantity)
          ? String(obj.quantity).slice(0, 40)
          : "1";
    const specifications =
      typeof obj.specifications === "string" ? obj.specifications.trim().slice(0, 400) : "";
    const sourcePage = typeof obj.sourcePage === "string" ? obj.sourcePage.trim() : "";

    if (sourcePage) {
      if (
        sourcePage.length > 240 ||
        !sourcePage.startsWith(`/${locale}/products/`) ||
        !site.pages.some((p) => p.route === sourcePage && p.pageType === "product-detail")
      ) {
        return null;
      }
    }

    validated.push({
      ...(slug ? { slug } : {}),
      productName,
      ...(sku ? { sku } : {}),
      quantity,
      ...(specifications ? { specifications } : {}),
      ...(sourcePage ? { sourcePage } : {}),
    });
  }
  return validated;
}

/** 接收公开工程询盘、多型号 BOM 询价单或外部独立站回流 Webhook，经防蜜罐校验后归档至对应工作区 dossier/inquiries/。 */
export async function handleInquiry(req: NextRequest, preview?: CompiledTenantSite) {
  const input: unknown = await req.json().catch(() => null);
  const origin = inquiryOrigin(req, (input as Record<string, unknown> | null)?.tenantId);
  if (origin === false || (origin && (preview || req.headers.has(probeHeader))))
    return NextResponse.json({ ok: false }, { status: 403, headers: { Vary: "Origin" } });
  const response = await receiveInquiry(req, input, preview);
  response.headers.append("Vary", "Origin");
  if (origin) response.headers.set("Access-Control-Allow-Origin", origin);
  return response;
}

/** 所有来源共用字段、租户、产品上下文和防垃圾核验，预览与探针不写客户记录。 */
async function receiveInquiry(req: NextRequest, input: unknown, preview?: CompiledTenantSite) {
  const invalid = () => NextResponse.json({ ok: false, error: "Invalid inquiry fields." }, { status: 400 });
  if (!input || typeof input !== "object" || Array.isArray(input)) return invalid();

  const rawEntries = Object.entries(input as Record<string, unknown>);
  if (rawEntries.some(([k, v]) => k !== "lineItems" && typeof v !== "string")) return invalid();

  const body: Record<string, string> = {};
  for (const [k, v] of rawEntries) {
    if (typeof v === "string") body[k] = v;
  }

  if (body.company_website_fax?.trim()) return NextResponse.json({ ok: true, filtered: true });
  const tenantId = body.tenantId;
  const fullName = body.fullName?.trim();
  const email = body.email?.trim();
  const requirements = body.requirements?.trim();
  if (!tenantId || !/^[a-z0-9-]{1,100}$/.test(tenantId) || !fullName || fullName.length > 120 ||
      !email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      !requirements || requirements.length < 10 || requirements.length > 2000 ||
      (body.phone?.length ?? 0) > 80) return invalid();
  const hasProduct = !!(body.sourcePage || body.productName || body.sku || body.specifications);
  const root = resolveWorkspaceRoot();
  const paths = resolveTenantWorkspacePaths(root, tenantId);
  // 已批准的独立源码工程可通过绑定域名回流通用询盘，防止使用模板清单冒充该站的产品上下文。
  const published = preview ?? loadPublishedSite(tenantId);
  const standalone = !published && !hasProduct && (!deployment(paths) || (
    !(input as Record<string, unknown>).lineItems && canReceiveForgeInquiry(req, paths, tenantId)
  ));
  const site = published ?? (standalone ? await loadCompiledTenantSite(tenantId) : null);
  if (!site || site.tenantId !== tenantId) return invalid();
  const locale = body.locale || site.defaultLocale;
  if (!site.locales.includes(locale)) return invalid();

  let context: Record<string, string> = {};
  if (hasProduct) {
    const page = site.pages.find(
      (p) => p.route === body.sourcePage && p.pageType === "product-detail" && p.route.startsWith("/" + locale + "/")
    );
    const props = page?.blocks.find((b) => b.blockType === "RfqInquiryFormBlock")?.props as Record<string, unknown> | undefined;
    const explicitExpected = props?.product as Record<string, string> | undefined;
    const expected = explicitExpected ?? (resolvePageProductContext(page as unknown as ShellPageData) as unknown as Record<string, string> | undefined);
    if (!expected || ["productName", "sku", "specifications", "sourcePage"].some((key) => body[key] !== expected[key])) return invalid();
    context = expected;
  }

  const lineItems = parseAndValidateLineItems(
    (input as Record<string, unknown>).lineItems,
    site,
    locale
  );
  if (lineItems === null) return invalid();

  if (req.headers.has(probeHeader) || rawEntries.some(([key]) => key.startsWith("probe_"))) {
    if (preview || hasProduct || lineItems.length) return invalid();
    const probe = await acceptInquiryProbe(paths, body, req.headers.get(probeHeader));
    return probe ? NextResponse.json(probe, { headers: { "Cache-Control": "no-store" } }) : invalid();
  }
  if (preview) return NextResponse.json({ ok: true, preview: true }, { headers: { "Cache-Control": "no-store" } });
  const targetFile = existsSync(paths.dossierDir)
    ? paths.inquiriesFile
    : join(root, "apps", "platform", "data", "inquiries", `${tenantId}.jsonl`);

  mkdirSync(
    existsSync(paths.dossierDir)
      ? paths.inquiriesDir
      : join(root, "apps", "platform", "data", "inquiries"),
    { recursive: true }
  );

  const attribution = resolveInquiryAttribution({
    aiSource: body.aiSource || body.ai_source,
    utmSource: body.utmSource || body.utm_source,
    referrer: body.referrer,
    headerReferer: req.headers.get("referer"),
    siteDomain: site.domain,
    requestHost: req.headers.get("host"),
  });

  const id = randomUUID();
  const record = {
    id,
    receivedAt: new Date().toISOString(),
    tenantId,
    locale,
    ...context,
    ...(lineItems.length > 0 ? { lineItems } : {}),
    ...(body.requestType?.trim() ? { requestType: body.requestType.trim().slice(0, 60) } : {}),
    ...(body.quantity?.trim() ? { quantity: body.quantity.trim().slice(0, 60) } : {}),
    aiSource: attribution.aiSource,
    ...(attribution.referrer ? { referrer: attribution.referrer } : {}),
    ...(attribution.utmSource ? { utmSource: attribution.utmSource } : {}),
    fullName,
    email,
    phone: body.phone || "",
    requirements,
  };
  appendFileSync(targetFile, JSON.stringify(record) + "\n", "utf-8");
  if (existsSync(paths.dossierDir)) {
    try { enqueueInquiryNotice(paths, tenantId, id); }
    catch { console.error("询盘已归档，通知入队失败", tenantId, id); }
  }

  return NextResponse.json({ ok: true, id });
}
