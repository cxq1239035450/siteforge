/**
 * 本地浏览器验收。运行环境需 playwright-core 和 Edge，其他 Chromium 可用
 * BROWSER_CHANNEL=chrome 或 BROWSER_CHANNEL=chromium 指定。
 * 用法：
 *   node tools/verify-storefront.mjs --port 3111 --out <报告与截图目录> --tenant <tenant-slug> [--product <product-slug>]
 *   node tools/verify-storefront.mjs --tenants <slug1[:product1],slug2[:product2]> [--wcag]
 *   或通过环境变量 VERIFY_TENANTS / SITEFORGE_VERIFY_TENANTS 指定；未显式传入时自动发现 workspaces/ 下已编译的租户。
 * 对已导出的工程加 --standalone 和 --tenant，按 /<locale> 检查同一套表单和链接。
 * --run <uuid> 检查隔离候选，仅放行本机预览试填端点。普通站点的询盘只在浏览器内模拟。
 */
import { checkCandidatePages } from "./check-candidate-pages.mjs";
import { createHash, randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright-core");

/** 按需加载 @axe-core/playwright，用于 --wcag / VERIFY_WCAG=1 开启 WCAG 2.1 AA 扫描。 */
function loadAxeBuilder() {
  try {
    const mod = require("@axe-core/playwright");
    return mod?.default ?? mod?.AxeBuilder ?? null;
  } catch {
    return null;
  }
}

const defaultPort = process.env.SITEFORGE_VERIFY_PORT || process.env.VERIFY_PORT || "3111";
const { values } = parseArgs({
  options: {
    port: { type: "string", default: defaultPort },
    out: { type: "string" },
    tenant: { type: "string" },
    tenants: { type: "string" },
    product: { type: "string" },
    run: { type: "string" },
    save: { type: "boolean" },
    standalone: { type: "boolean" },
    wcag: { type: "boolean" },
    "filter-query": { type: "string" },
    "extra-routes": { type: "string" },
    "build-mode": { type: "string", default: "preview" },
  },
});

if (!/^\d{1,5}$/.test(values.port)) throw new Error("端口无效");
const buildMode = values["build-mode"] === "production" ? "production" : "preview";
const enableWcag = Boolean(values.wcag || process.env.VERIFY_WCAG === "1");
const AxeBuilder = enableWcag ? loadAxeBuilder() : null;
const configuredFilterQuery = (values["filter-query"] ?? process.env.VERIFY_FILTER_QUERY ?? "").trim();
const origin = new URL("http://127.0.0.1:" + values.port).origin;
const out = values.out ? resolve(values.out) : mkdtempSync(join(tmpdir(), "siteforge-ui-"));
mkdirSync(out, { recursive: true });
console.log("验收输出", out);

const TENANT_SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;
const PRODUCT_SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;

/** 解析 --tenants / 环境变量中的租户与可选产品标识映射，避免在源码中硬编码私有站点。 */
function parseTargetSpecList(raw) {
  const map = {};
  for (const token of String(raw ?? "").split(",")) {
    const trimmed = token.trim();
    if (!trimmed) continue;
    const [tenantSlug, productSlug] = trimmed.split(":").map((part) => part.trim());
    if (!TENANT_SLUG_RE.test(tenantSlug)) {
      throw new Error(`站点标识无效: ${tenantSlug}`);
    }
    if (productSlug && !PRODUCT_SLUG_RE.test(productSlug)) {
      throw new Error(`产品标识无效: ${productSlug}`);
    }
    map[tenantSlug] = productSlug || undefined;
  }
  return map;
}

/** 自动发现当前 workspaces/ 下同时具备 dossier.json 与 site.json 的租户作为安全默认验收目标。 */
function discoverCompiledWorkspaceTargets(baseDir = ".") {
  const rootDir = join(baseDir, "workspaces");
  const discovered = {};
  if (!existsSync(rootDir)) return discovered;
  for (const entry of readdirSync(rootDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isDirectory() || !TENANT_SLUG_RE.test(entry.name)) continue;
    const ws = join(rootDir, entry.name);
    if (existsSync(join(ws, "dossier/dossier.json")) && existsSync(join(ws, "site/src/data/site.json"))) {
      discovered[entry.name] = undefined;
    }
  }
  return discovered;
}

/** 综合 CLI 参数、环境变量与工作区自动发现解析本次验收目标映射。 */
function resolveVerificationTargets() {
  if (values.tenant && !TENANT_SLUG_RE.test(values.tenant)) throw new Error("站点标识无效");
  if (values.product && !values.tenant) throw new Error("指定款式时必须指定站点");
  if (values.product && !PRODUCT_SLUG_RE.test(values.product)) throw new Error("产品标识无效");

  if (values.tenant) {
    const productFromEnv = (process.env.VERIFY_PRODUCT ?? "").trim() || undefined;
    return { [values.tenant]: values.product || productFromEnv };
  }

  const rawList = values.tenants || process.env.SITEFORGE_VERIFY_TENANTS || process.env.VERIFY_TENANTS;
  if (rawList) {
    const parsed = parseTargetSpecList(rawList);
    if (Object.keys(parsed).length > 0) return parsed;
  }

  const discovered = discoverCompiledWorkspaceTargets(".");
  if (Object.keys(discovered).length > 0) return discovered;

  throw new Error(
    "未指定验收站点且 workspaces/ 下无已编译站点，请使用 --tenant <slug> 或 --tenants <slug1,slug2>（或设置 VERIFY_TENANTS）。"
  );
}

const targets = resolveVerificationTargets();
if (values.run !== undefined && (!values.tenant || values.standalone ||
    !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/.test(values.run))) {
  throw new Error("请指定正确的候选和租户");
}
const runDir = values.run && join("workspaces", values.tenant, "dossier/artifacts/builds", values.run);
const preview = values.run && "/preview/" + values.tenant + "/" + values.run;
const token = randomBytes(32).toString("hex");
const hash = createHash("sha256").update(token).digest("hex");
const grant = runDir && join(runDir, "verifiers", hash + ".json");
const viewports = [{ width: 1440, height: 900 }, { width: 375, height: 812 }];

/** 解析 --extra-routes 参数以及构建目录 media-bindings.json 中发生改图的额外路由。 */
function resolveExtraRoutesForRun(locales) {
  const collected = new Set();
  const addRoute = (raw) => {
    const trimmed = String(raw ?? "").trim();
    if (!trimmed || !trimmed.startsWith("/") || trimmed.includes("..")) return;
    collected.add(trimmed);
  };
  if (values["extra-routes"]) {
    for (const part of values["extra-routes"].split(",")) addRoute(part);
  }
  if (runDir) {
    const bindingsFile = join(runDir, "media-bindings.json");
    if (existsSync(bindingsFile)) {
      try {
        const parsed = JSON.parse(readFileSync(bindingsFile, "utf8"));
        const entries = Array.isArray(parsed?.bindings) ? parsed.bindings : [];
        for (const entry of entries) {
          const modified =
            entry?.action === "derive" ||
            entry?.action === "generate-illustration" ||
            Boolean(entry?.desktop || entry?.mobile) ||
            (Array.isArray(entry?.steps) && entry.steps.some((s) => /derive|crop|generate|composite/i.test(String(s))));
          if (modified && typeof entry?.route === "string") addRoute(entry.route);
        }
      } catch {
        // 忽略损坏的媒体绑定文件，不影响主流程验收
      }
    }
  }
  // 过滤出安全且受限数量的站内路由
  const localeSet = new Set(locales);
  return [...collected].filter((route) => {
    const firstSeg = route.split("/").filter(Boolean)[0];
    return !firstSeg || localeSet.has(firstSeg) || !/^[a-z]{2}$/i.test(firstSeg);
  }).slice(0, 12);
}

/** 检查卡片、尺寸文字和表格在各层剪裁容器内的实际边界。 */
async function inspectPage({ kind, apparel }) {
  await document.fonts.ready;
  const images = [...document.querySelectorAll("main img")];
  await Promise.all(images.map(async (image) => {
    image.loading = "eager";
    await image.decode().catch(() => {});
  }));
  const cards = [...document.querySelectorAll(".sf-product-card")];
  const clippedCards = cards.filter(card => card.scrollWidth > card.clientWidth + 1)
    .map(card => card.querySelector("a")?.pathname ?? "?");
  const clippedFacts = [];
  for (const caption of document.querySelectorAll(".sf-data-table caption")) {
    if (caption.clientWidth < caption.closest("table").clientWidth / 2) clippedFacts.push("表格标题被挤压");
  }
  for (const cell of document.querySelectorAll(".sf-product-facts dd, .sf-td-mono, .sf-metric-card dd")) {
    const range = document.createRange();
    range.selectNodeContents(cell);
    const rects = [...range.getClientRects()];
    let clipped = !rects.length || !cell.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
    for (let el = cell; el && !clipped; el = el.parentElement) {
      const style = getComputedStyle(el);
      const bounds = el.getBoundingClientRect();
      // 对比表有独立滚动区，表格下半段可滚动到达。只拦截实际被截断的文字。
      clipped = rects.some(r =>
        (["clip", "hidden"].includes(style.overflowX) && (r.left < bounds.left - 1 || r.right > bounds.right + 1)) ||
        (["clip", "hidden"].includes(style.overflowY) && (r.top < bounds.top - 1 || r.bottom > bounds.bottom + 1))
      );
    }
    if (clipped) clippedFacts.push(cell.textContent.trim());
  }
  // 全行业均校验产品主图裁切风险：服装严格限制 5%，其余行业放宽至 42%（兼容 4:3 图进 16:9 宽卡，拦截竖图横裁等严重畸变）
  const cropTolerance = apparel ? 0.05 : 0.42;
  const cropped = images.filter(image => {
    if (!image.matches(".sf-product-img, .ed-style-photo, .sf-hero-media:has(.sf-hero-product) img") || !image.naturalHeight || !image.clientHeight) return false;
    const intrinsic = image.naturalWidth / image.naturalHeight;
    const frame = image.clientWidth / image.clientHeight;
    return getComputedStyle(image).objectFit === "cover" && Math.abs(frame / intrinsic - 1) > cropTolerance;
  }).map(image => image.getAttribute("src"));
  const wrappedCodes = [...document.querySelectorAll(".sf-hero-product span:first-child:not(:last-child)")].filter(code => {
    const range = document.createRange();
    range.selectNodeContents(code);
    return code.textContent.trim().length <= 16 && range.getClientRects().length > 1;
  }).map(code => code.textContent.trim());

  // 1. 真实计算样式 WCAG 对比度检测（覆盖 h1、首屏 CTA、Bento/卡片标题与页脚链接/文字）
  const colorCanvas = document.createElement("canvas");
  colorCanvas.width = 1;
  colorCanvas.height = 1;
  const colorCtx = colorCanvas.getContext("2d", { willReadFrequently: true });
  const parseColor = (raw) => {
    if (!raw) return null;
    const trimmed = String(raw).trim();
    if (!trimmed || trimmed === "transparent" || trimmed === "none") return [0, 0, 0, 0];
    const m = trimmed.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+)(%?))?\s*\)$/i);
    if (m) {
      const a = m[4] === undefined ? 1 : m[5] ? parseFloat(m[4]) / 100 : parseFloat(m[4]);
      return [parseFloat(m[1]), parseFloat(m[2]), parseFloat(m[3]), Math.max(0, Math.min(1, a))];
    }
    if (!colorCtx) return null;
    colorCtx.clearRect(0, 0, 1, 1);
    colorCtx.fillStyle = "rgba(0, 0, 0, 0)";
    colorCtx.fillStyle = trimmed;
    colorCtx.fillRect(0, 0, 1, 1);
    const d = colorCtx.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2], d[3] / 255];
  };
  const blendOver = (fg, bg) => {
    const a = fg[3];
    return [
      fg[0] * a + bg[0] * (1 - a),
      fg[1] * a + bg[1] * (1 - a),
      fg[2] * a + bg[2] * (1 - a),
      1,
    ];
  };
  const relLum = ([r, g, b]) => {
    const lin = (v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  };
  const contrastOf = (fg, bg) => {
    const l1 = relLum(fg);
    const l2 = relLum(bg);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  };
  const extractLinearGradientBg = (bgImage) => {
    if (!bgImage || bgImage === "none" || !bgImage.includes("linear-gradient(")) return null;
    const token = "linear-gradient(";
    let idx = 0;
    while ((idx = bgImage.indexOf(token, idx)) !== -1) {
      let depth = 1;
      let end = idx + token.length;
      while (end < bgImage.length && depth > 0) {
        if (bgImage[end] === "(") depth++;
        else if (bgImage[end] === ")") depth--;
        end++;
      }
      const body = bgImage.slice(idx + token.length, end - 1);
      idx = end;
      // 跳过网格纹理渐变（含 1px 细线或全透明色标）
      if (/\b1px\b/i.test(body)) continue;
      const matches = body.match(/(?:rgba?|hsla?|okl(?:ab|ch)|color)\([^)]+\)|#[0-9a-f]{3,8}\b/gi);
      if (!matches || matches.length < 2) continue;
      const stops = matches.map(parseColor).filter(c => c && c[3] >= 0.75);
      if (stops.length < 2) continue;
      const avg = stops.reduce((acc, c) => [acc[0] + c[0], acc[1] + c[1], acc[2] + c[2]], [0, 0, 0]);
      return [avg[0] / stops.length, avg[1] / stops.length, avg[2] / stops.length, 1];
    }
    return null;
  };
  const resolveEffectiveBg = (el) => {
    const layers = [];
    for (let node = el; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      const gradBg = extractLinearGradientBg(style.backgroundImage);
      if (gradBg) {
        layers.push(gradBg);
        break;
      }
      const col = parseColor(style.backgroundColor);
      if (col && col[3] > 0.01) {
        layers.push(col);
        if (col[3] >= 0.99) break;
      }
    }
    let acc = [255, 255, 255, 1];
    for (let i = layers.length - 1; i >= 0; i--) {
      acc = blendOver(layers[i], acc);
    }
    return acc;
  };
  const effectiveOpacity = (el) => {
    let op = 1;
    for (let node = el; node; node = node.parentElement) {
      op *= parseFloat(getComputedStyle(node).opacity) || 0;
    }
    return op;
  };
  const isAuditableVisible = (el) => {
    if (!el.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true })) return false;
    if (el.closest('[aria-hidden="true"], .visually-hidden')) return false;
    const slide = el.closest(".sf-hero-slide");
    if (slide && !slide.classList.contains("is-active") && slide.getAttribute("aria-hidden") === "true") return false;
    const rect = el.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return false;
    if (rect.right <= 0 || rect.left >= innerWidth) return false;
    return true;
  };
  const hasDirectText = (el) =>
    [...el.childNodes].some(n => n.nodeType === Node.TEXT_NODE && n.textContent.trim().length > 0);

  const contrastTargets = document.querySelectorAll([
    "main h1",
    ".sf-hero a.sf-btn",
    ".sf-hero button.sf-btn",
    ".sf-hero .sf-basket-trigger",
    ".ed-hero .ed-buttons a",
    ".sf-bento-title",
    ".sf-bento-title a",
    ".sf-bento-desc",
    ".sf-bento-value",
    ".sf-bento-eyebrow",
    ".sf-bento-badge",
    ".sf-card-title",
    ".sf-card h3",
    ".sf-product-card h3",
    ".sf-case-title",
    "footer a",
    "footer p",
    "footer .sf-footer-heading",
    "footer .sf-footer-brand",
    "footer .sf-footer-bottom",
    "footer .sf-footer-bottom span",
    "footer .sf-footer-cta-eyebrow",
    "footer .sf-footer-cta-title",
    "footer .sf-footer-cta-sub",
  ].join(", "));
  const contrastFailures = [];
  const seenContrastNodes = new Set();
  for (const el of contrastTargets) {
    if (seenContrastNodes.has(el) || !isAuditableVisible(el)) continue;
    const isAtomicTarget = el.matches("h1, a, button, .sf-bento-title, .sf-card-title");
    if (!isAtomicTarget && !hasDirectText(el)) continue;
    const text = (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();
    if (!text) continue;
    seenContrastNodes.add(el);
    const style = getComputedStyle(el);
    const fgRaw = parseColor(style.color);
    if (!fgRaw) continue;
    const bg = resolveEffectiveBg(el);
    const alpha = fgRaw[3] * effectiveOpacity(el);
    const fg = blendOver([fgRaw[0], fgRaw[1], fgRaw[2], alpha], bg);
    const fontSize = parseFloat(style.fontSize) || 16;
    const fontWeight = parseInt(style.fontWeight, 10) || 400;
    const isLarge = fontSize >= 24 || (fontSize >= 18.66 && fontWeight >= 700);
    const required = isLarge ? 3.0 : 4.5;
    const ratio = contrastOf(fg, bg);
    if (ratio < required) {
      contrastFailures.push({
        tag: el.tagName.toLowerCase(),
        className: typeof el.className === "string" ? el.className.trim().slice(0, 40) : "",
        text: text.slice(0, 60),
        ratio: Number(ratio.toFixed(2)),
        required,
        fg: `rgb(${Math.round(fg[0])},${Math.round(fg[1])},${Math.round(fg[2])})`,
        bg: `rgb(${Math.round(bg[0])},${Math.round(bg[1])},${Math.round(bg[2])})`,
      });
    }
  }

  // 2. 页头兄弟元素 DOMRect 物理重叠检测（导航项与品牌/语言切换器/CTA/直接联络条互不碰撞）
  const headerOverlaps = [];
  const header = document.querySelector(".sf-site-header");
  if (header && isAuditableVisible(header)) {
    const headerItems = [...header.querySelectorAll([
      ".sf-nav-links a",
      ".sf-nav-links summary",
      ".sf-nav-links button",
      ".sf-nav a",
      ".sf-nav button",
      ".sf-brand-link",
      ".sf-brand",
      ".sf-lang-switch",
      ".sf-lang-switcher",
      ".sf-header-cta",
      ".sf-header-direct-chip",
      ".sf-mobile-nav > summary",
    ].join(", "))].filter(el =>
      !el.closest(".sf-nav-dropdown-panel, .sf-mobile-nav nav") && isAuditableVisible(el)
    );
    const uniqueHeaderItems = [...new Set(headerItems)];
    const describeHeaderEl = (el) => {
      const label = (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim().slice(0, 24);
      const cls = typeof el.className === "string" ? el.className.trim().split(/\s+/)[0] : el.tagName.toLowerCase();
      return label ? `${cls}(${label})` : cls;
    };
    for (let i = 0; i < uniqueHeaderItems.length; i++) {
      for (let j = i + 1; j < uniqueHeaderItems.length; j++) {
        const a = uniqueHeaderItems[i];
        const b = uniqueHeaderItems[j];
        if (a.contains(b) || b.contains(a)) continue;
        const ra = a.getBoundingClientRect();
        const rb = b.getBoundingClientRect();
        const overlapX = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
        const overlapY = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
        if (overlapX > 1 && overlapY > 1) {
          headerOverlaps.push({
            a: describeHeaderEl(a),
            b: describeHeaderEl(b),
            overlapPx: Math.round(overlapX),
          });
        }
      }
    }
  }

  // 3. 无实拍图卡片占比上报（不误杀有意无图站点，为编排与质量评估提供真实遥测）
  const catalogCards = [...document.querySelectorAll(".sf-product-card, .sf-card")].filter(isAuditableVisible);
  const imagelessCount = catalogCards.filter(card => {
    const cardImgs = [...card.querySelectorAll("img")];
    return cardImgs.length === 0 || cardImgs.every(img =>
      !img.naturalWidth || /\.svg(?:$|\?)/i.test(img.getAttribute("src") || "")
    );
  }).length;
  const imagelessCards = {
    count: imagelessCount,
    total: catalogCards.length,
    ratio: catalogCards.length > 0 ? Number((imagelessCount / catalogCards.length).toFixed(3)) : 0,
  };

  const blockIds = [
    ...new Set(
      [...document.querySelectorAll("[data-sf-block-id], main > section[id]")]
        .map((el) => el.getAttribute("data-sf-block-id") || el.id || "")
        .filter(Boolean)
    ),
  ].slice(0, 40);

  return {
    cropped, wrappedCodes, contrastFailures, headerOverlaps, imagelessCards, blockIds,
    kind, path: location.pathname + location.search,
    headerHeight: document.querySelector(".sf-site-header")?.offsetHeight ?? 0,
    overflow: document.documentElement.scrollWidth - innerWidth,
    clippedCards, clippedFacts, cards: cards.length, images: images.length,
    brokenImages: images.filter(image => !image.naturalWidth).map(image => image.src),
    placeholder: /待补充|to be (provided|supplemented)|pending confirmation/i.test(document.body.innerText) ||
      (apparel && /工业自动化|industrial (automation|equipment)/i.test(document.body.innerText)),
  };
}

/** 逐页实测，从首页入口点击至分类、产品、询盘及额外改图页面，保留异常与取证图。 */
async function verify(browser, tenantId, product, locale, viewport, industry, generatedAt, extraRoutes = []) {
  const { width, height } = viewport;
  const context = await browser.newContext({ viewport, serviceWorkers: "block", reducedMotion: "reduce" });
  const errors = [];
  const pages = [];
  const inquiry = { prefilled: false, submitted: false };
  if (preview) {
    await context.addCookies([{
      name: "sf_preview", value: token, domain: "127.0.0.1",
      path: preview, httpOnly: true, sameSite: "Strict",
    }]);
  }
  const prefix = values.standalone ? "/" + locale : (preview || "/sites/" + tenantId) + "/" + locale;
  const endpoint = preview ? preview + "/inquiries" : "/api/inquiries";
  const category = prefix + "/categories/" + product.categorySlug;
  const detail = prefix + "/products/" + product.slug;
  const posts = [];
  const check = (condition, reason) => { if (!condition) errors.push(reason); };
  const normalize = value => String(value ?? "").replace(/\s/g, "").toLowerCase();
  const hasSpec = text => (product.specs.length > 0
    ? product.specs.every(spec => normalize(text).includes(normalize(spec.value)))
    : product.attributes?.some(a => a.value[locale] && normalize(text).includes(normalize(a.value[locale]))));
  const hasCardSpec = text => (product.specs.length > 0
    ? product.specs.slice(0, 3).every(spec => normalize(text).includes(normalize(spec.value)))
    : product.attributes?.some(a => a.value[locale] && normalize(text).includes(normalize(a.value[locale]))));
  const page = await context.newPage();
  page.setDefaultTimeout(45000);
  page.setDefaultNavigationTimeout(45000);
  page.on("pageerror", error => errors.push("JS: " + error.message));
  await context.route("**/*", async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin !== origin) return route.abort();
    if (req.method() === "GET") return route.continue();
    if (req.method() === "POST" && url.pathname === endpoint) {
      try {
        posts.push(JSON.parse(req.postData() || "{}"));
      } catch {
        errors.push("询盘请求不是 JSON");
        return route.fulfill({ status: 400, json: { ok: false } });
      }
      if (preview) {
        const response = await route.fetch({ maxRedirects: 0 });
        const data = await response.json().catch(() => null);
        check(response.status() === 200 && data?.preview === true && data.ok === true, "预览询盘未通过服务端字段校验");
        return route.fulfill({ response });
      }
      return route.fulfill({ status: 200, json: { ok: true } });
    }
    return route.abort();
  });

  /** 记录每个关键页面的可见性问题、可选 WCAG 2.1 AA 扫描并保留首屏截图。 */
  async function inspect(kind, extraMeta = {}) {
    await page.waitForLoadState("load");
    if (preview) {
      const storefront = page.locator(".sf-storefront");
      if (await storefront.count() !== 1) throw new Error(kind + " 缺少候选页面或授权已失效");
      check((await storefront.getAttribute("data-sf-generated")) === generatedAt, kind + " 实际渲染版本不匹配");
      check((await page.locator('meta[name="robots"]').first().getAttribute("content"))?.includes("noindex"), kind + " 缺少禁止索引标记");
    }
    await page.locator(".sf-site-header").waitFor();
    // 先确认表单已绑定提交事件，再改变图片的懒加载状态，避免干扰流式渲染。
    if (await page.locator('form[action="' + endpoint + '"]').count()) {
      await page.locator('form[action="' + endpoint + '"] button[type="submit"]:enabled').first().waitFor({ state: "attached" });
    }
    const screenshotFile = [tenantId, locale, width, kind].join("-") + ".png";
    let wcag;
    if (AxeBuilder) {
      const axeRes = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
        .analyze();
      const violations = (axeRes.violations || []).map((v) => ({
        id: v.id,
        impact: v.impact || "unknown",
        nodes: v.nodes?.length ?? 0,
      }));
      wcag = {
        criticalCount: violations.filter((v) => v.impact === "critical").length,
        seriousCount: violations.filter((v) => v.impact === "serious").length,
        violations,
      };
      check(
        wcag.criticalCount === 0,
        kind + " WCAG critical 违规: " + violations.filter((v) => v.impact === "critical").map((v) => v.id).join(", ")
      );
    }
    const metrics = {
      ...(await page.evaluate(inspectPage, { kind, apparel: industry === "apparel" })),
      screenshotFile,
      ...(wcag ? { wcag } : {}),
      ...(extraMeta.modifiedMediaRoute ? { modifiedMediaRoute: true } : {}),
    };
    pages.push(metrics);
    check(metrics.headerHeight > 0 && metrics.headerHeight <= 100, kind + " 导航高度异常");
    check(metrics.overflow <= 1, kind + " 页面溢出");
    check(!metrics.clippedCards.length && !metrics.clippedFacts.length, kind + " 卡片或参数被裁切");
    check(!metrics.cropped.length, kind + " 产品实拍图裁切");
    check(!metrics.wrappedCodes.length, kind + " 款号被拆行");
    check(!metrics.brokenImages.length, kind + " 图片损坏");
    check(!metrics.placeholder, kind + " 联系占位或跨行业文案");
    check(
      !metrics.contrastFailures.length,
      kind + " 对比度不达标: " + metrics.contrastFailures.slice(0, 3).map(f => `${f.text}(${f.ratio}<${f.required})`).join(", ")
    );
    check(
      !metrics.headerOverlaps.length,
      kind + " 页头元素重叠: " + metrics.headerOverlaps.slice(0, 3).map(o => `${o.a}×${o.b}(${o.overlapPx}px)`).join(", ")
    );
    await page.screenshot({ path: join(out, screenshotFile) });
    return metrics;
  }

  /** 对任何含 .sf-filter 表格筛选控件的首页执行通用关键词筛选、无匹配提示与重置校验。 */
  async function verifyTableFilterIfPresent() {
    const filter = page.locator(".sf-filter input").first();
    const rows = page.locator("main table tbody tr");
    if ((await filter.count()) === 0 || !(await filter.isVisible())) return;
    const totalRows = await rows.count();
    if (totalRows < 2) return;

    const firstRowText = (await rows.first().innerText()).trim();
    const fallbackToken = firstRowText.split(/\s+/).find((tok) => tok.length >= 2) || "";
    const query = configuredFilterQuery || product.sku || fallbackToken;
    if (!query) return;

    await filter.fill(query);
    await page.waitForFunction(
      (maxCount) => document.querySelectorAll("main table tbody tr:not([hidden])").length <= maxCount,
      totalRows
    );
    const matchedRows = page.locator("main table tbody tr:not([hidden])");
    const matchedCount = await matchedRows.count();
    check(matchedCount >= 1 && matchedCount <= totalRows, "表格筛选未命中预期型号");
    if (matchedCount >= 1) {
      const matchedText = (await matchedRows.first().innerText()).toLowerCase();
      const firstToken = query.split(/\s+/)[0].toLowerCase();
      check(matchedText.includes(firstToken), "筛选结果与查询关键词不匹配");
    }
    await filter.fill("__NO_SUCH_SITEFORGE_ITEM__");
    check(await page.locator("main table tbody tr:not([hidden])").count() === 0, "无匹配状态异常");
    const output = page.locator(".sf-filter output").first();
    if (await output.count()) {
      check(/没有匹配|No matches/i.test(await output.innerText()), "筛选缺少无结果提示");
    }
    const resetBtn = page.locator(".sf-filter button").first();
    if (await resetBtn.count()) {
      await resetBtn.click();
      check(await page.locator("main table tbody tr:not([hidden])").count() === totalRows, "筛选重置不完整");
    }
  }

  /** 用真实选款控件检验搜索、跨筛选保留、三款上限与清空，随后再走详情询价。 */
  async function compareStyles(card) {
    const root = page.locator("main .ed-picker").first();
    const search = root.getByRole("searchbox");
    const cards = root.locator(".sf-product-card");
    const compare = root.locator(".ed-compare");
    const initial = await cards.count();
    if (!await search.count() || initial < 2 || !product.sku) {
      return undefined;
    }
    await search.fill(product.sku.toLowerCase());
    await page.waitForFunction(() => document.querySelectorAll("main .ed-picker .sf-product-card").length === 1, null, { timeout: 6000 });
    check(await card.isVisible(), "款号搜索结果错误");
    await card.locator("button[aria-pressed=false]").click();
    await search.fill("");
    await cards.nth(initial - 1).waitFor();
    check(await card.locator("button[aria-pressed=true]").count() === 1, "搜索重置丢失对比项");
    const available = cards.locator("button[aria-pressed=false]");
    await available.first().click();
    const headers = await compare.locator("thead th a").allTextContents();
    const facts = await compare.locator("tbody tr").count();
    check(headers.length === 2 && headers.some(h => h.includes(product.sku)) && facts > 0, "对比表缺少款号或属性");
    await compare.evaluate(el => el.scrollIntoView({ block: "center" }));
    check(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), "对比表导致页面溢出");
    await page.screenshot({ path: join(out, [tenantId, locale, width, "compare"].join("-") + ".png") });
    if (initial >= 4) {
      await available.first().click();
      check(await compare.locator("thead th a").count() === 3 && await available.first().isDisabled(), "三款对比上限失效");
      await compare.locator("thead button").last().click();
      check(await available.first().isEnabled(), "移除款式后未恢复选择");
    }
    await compare.locator('[role="status"] button').click();
    check(await compare.count() === 0 && await available.count() === initial, "清空对比项失败");
    return { initial, search: product.sku, compared: headers, facts, limitChecked: initial >= 4 };
  }

  try {
    await page.goto(origin + prefix);
    await inspect("home");
    await verifyTableFilterIfPresent();

    if (width === 375) {
      const menu = page.locator("details.sf-mobile-nav");
      check(await menu.isVisible(), "手机菜单不可见");
      if (await menu.isVisible()) {
        const summary = menu.locator("summary");
        await summary.click();
        check(await menu.locator("a").first().isVisible(), "手机菜单打不开");
        await summary.click();
      }
    }
    await page.locator('main a[href="' + category + '"]').first().click();
    await page.waitForURL(origin + category);
    const metrics = await inspect("category");
    const card = page.locator('.sf-product-card:has(a[href="' + detail + '"])').first();
    const link = card.locator('a[href="' + detail + '"]').first();
    metrics.card = await card.evaluate(el => ({
      width: el.clientWidth, scrollWidth: el.scrollWidth,
      facts: el.querySelector(".sf-product-facts")?.innerText ?? "",
    }));
    check(hasCardSpec(metrics.card.facts), "产品卡片缺关键规格");

    const primaryPhoto = product.mediaAssets?.[0]?.path;
    if (primaryPhoto && !/\.svg(?:$|\?)/i.test(primaryPhoto) && (await card.locator("img").count()) > 0) {
      const renderedSrc = (await card.locator("img").first().getAttribute("src")) || "";
      check(renderedSrc.length > 0 && !/\.svg(?:$|\?)/i.test(renderedSrc), "产品卡片实拍图缺失或被替换为 SVG");
    }
    if ((await page.locator("main .ed-picker").count()) > 0 && product.sku) {
      metrics.picker = await compareStyles(card);
    }

    await link.click();
    await page.waitForURL(origin + detail);
    const detailMetrics = await inspect("detail");
    detailMetrics.contactLinks = await page.locator('a[href*="/contact"]').evaluateAll(links =>
      links.map(link => ({
        region: link.closest(".sf-site-header, main, .sf-site-footer")?.tagName,
        path: link.pathname + link.search,
      }))
    );
    for (const region of ["HEADER", "MAIN", "FOOTER"]) {
      const links = detailMetrics.contactLinks.filter(link => link.region === region);
      check(links.length > 0 && links.every(link => {
        const url = new URL(link.path, origin);
        return url.pathname === prefix + "/contact" && url.searchParams.get("product") === product.slug;
      }), region + " 询盘入口缺失或丢款号");
    }
    check(hasSpec((await page.locator(".sf-td-mono").allInnerTexts()).join("\n")), "详情缺关键规格");
    check((await page.locator("main h1").innerText()).includes(product.names[locale]), "产品标题不符");
    await page.locator('main a[href*="/contact"]').first().click();
    await page.waitForURL(url => url.pathname === prefix + "/contact");
    await inspect("contact");
    check(new URL(page.url()).searchParams.get("product") === product.slug, "联系页丢失产品标识");
    const form = page.locator('form[action="' + endpoint + '"]');
    const data = await form.evaluate(el => Object.fromEntries(new FormData(el)));
    inquiry.prefilled = data.productName === product.names[locale] && data.sku === (product.sku ?? "")
      && hasSpec(data.specifications) && data.sourcePage === "/" + locale + "/products/" + product.slug;
    check(inquiry.prefilled, "未准确预填产品名、型号、规格、来源页");
    const testFields = {
      fullName: "Browser isolation test", email: "qa@example.invalid",
      requirements: "Sample quantity 12, automated local verification.",
    };
    for (const [name, value] of Object.entries(testFields)) {
      await form.locator('[name="' + name + '"]').fill(value);
    }
    await form.locator('[type="submit"]').click();
    await form.locator('[role="status"]').waitFor();
    inquiry.submitted = posts.length === 1 && Object.entries({ ...data, ...testFields, tenantId, locale })
      .every(([name, value]) => posts[0][name] === value);
    check(inquiry.submitted, "模拟提交的请求体与表单不一致");

    // WP-12：补充核验本次发生改图或显式 --extra-routes 指定的额外页面
    const visitedPaths = new Set(pages.map((p) => String(p.path || "").split("?")[0]));
    let extraIndex = 0;
    for (const rawRoute of extraRoutes) {
      const normalized = rawRoute.startsWith("/" + locale + "/") || rawRoute === "/" + locale
        ? (values.standalone ? rawRoute : (preview || "/sites/" + tenantId) + rawRoute)
        : rawRoute.startsWith("/") && !/^\/[a-z]{2}(?:\/|$)/i.test(rawRoute)
          ? prefix + rawRoute
          : null;
      if (!normalized || visitedPaths.has(normalized)) continue;
      visitedPaths.add(normalized);
      extraIndex += 1;
      await page.goto(origin + normalized);
      await inspect("media-" + extraIndex, { modifiedMediaRoute: true });
    }
  } catch (error) {
    errors.push(error.message);
  } finally {
    await context.close();
  }
  return { locale, width, height, passed: !errors.length, errors, pages, inquiry };
}

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "msedge" });
try {
  if (grant) {
    mkdirSync(join(runDir, "verifiers"), { recursive: true });
    writeFileSync(grant, JSON.stringify({ hash, expires: Date.now() + 10 * 60 * 1000 }), { flag: "wx" });
  }
  for (const [tenantId, slug] of Object.entries(targets)) {
    const workspace = join(runDir || ".", "workspaces", tenantId);
    const dossier = JSON.parse(readFileSync(join(workspace, "dossier/dossier.json"), "utf8"));
    const product =
      dossier.products.find(item => (slug ? item.slug === slug : Boolean(item.sku))) ??
      (!slug ? dossier.products[0] : undefined);
    if (!product) throw new Error("缺少可验收的产品，请指定 --product <slug>");
    const hashSite = () => createHash("sha256").update(readFileSync(join(workspace, "site/src/data/site.json"))).digest("hex");
    const siteHash = hashSite();
    const site = JSON.parse(readFileSync(join(workspace, "site/src/data/site.json"), "utf8"));
    const { generatedAt } = site;
    const extraRoutes = resolveExtraRoutesForRun(dossier.locales);
    const runs = [];
    for (const viewport of viewports) {
      const results = await Promise.all(
        dossier.locales.map(locale => verify(browser, tenantId, product, locale, viewport, dossier.industry, generatedAt, extraRoutes))
      );
      for (const run of results) {
        runs.push(run);
        console.log(tenantId, run.locale, run.width, run.passed ? "PASS" : run.errors);
      }
    }
    const errors = runs.flatMap(run => run.errors.map(error => [run.locale, run.width, error].join(" ")));
    const ssr = preview ? await checkCandidatePages({ browser, site, workspace, origin, preview, token }) : undefined;
    if (ssr && !ssr.passed) errors.push("SSR 页面检查失败 " + ssr.errors.length + " 项");
    if (ssr) console.log("SSR", ssr.checked, "/", ssr.expected, "链接", ssr.anchors, "图片", ssr.images, "问题", ssr.errors.length);
    if (hashSite() !== siteHash) errors.push("验收期间编译产物发生变化");
    const report = {
      tenantId,
      buildMode,
      wcagEnabled: Boolean(AxeBuilder),
      extraMediaRoutes: extraRoutes,
      localesChecked: dossier.locales,
      viewportsChecked: viewports.map((v) => `${v.width}x${v.height}`),
      ssr,
      run_id: values.run,
      product: product.slug,
      checkedAt: new Date().toISOString(),
      siteHash,
      passed: !errors.length,
      errors,
      runs,
    };
    writeFileSync(join(out, tenantId + ".json"), JSON.stringify(report, null, 2) + "\n");
    if (values.save) {
      const dir = join(workspace, "dossier/artifacts");
      mkdirSync(dir, { recursive: true });
      const pending = join(dir, hash + ".tmp");
      writeFileSync(pending, JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
      renameSync(pending, join(dir, "storefront.json"));
    }
    if (!report.passed) process.exitCode = 1;
  }
} finally {
  if (grant) rmSync(grant, { force: true });
  await browser.close();
}
