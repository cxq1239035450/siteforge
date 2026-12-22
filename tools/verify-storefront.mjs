/**
 * 本地浏览器验收。运行环境需 playwright-core 和 Edge，其他 Chromium 可用
 * BROWSER_CHANNEL=chrome 或 BROWSER_CHANNEL=chromium 指定。
 * node tools/verify-storefront.mjs --port 3111 --out <报告与截图目录> [--tenant xg]
 * 对已导出的工程加 --standalone 和 --tenant，按 /<locale> 检查同一套表单和链接。
 * 浏览器只放行本机 GET。询盘 POST 在浏览器内应答，绝不转发到应用。
 */
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

const { chromium } = createRequire(import.meta.url)("playwright-core");
const { values } = parseArgs({
  options: {
    port: { type: "string", default: "3111" },
    out: { type: "string" },
    tenant: { type: "string" },
    product: { type: "string" },
    save: { type: "boolean" },
    standalone: { type: "boolean" },
  },
});
if (!/^\d{1,5}$/.test(values.port)) throw new Error("端口无效");
const origin = new URL("http://localhost:" + values.port).origin;
const out = values.out ? resolve(values.out) : mkdtempSync(join(tmpdir(), "siteforge-ui-"));
mkdirSync(out, { recursive: true });
console.log("验收输出", out);
const targets = { xg: "001isun", "nuoxi-preview": "hy29916" };
if (values.tenant && !/^[a-z0-9][a-z0-9-]*$/.test(values.tenant)) throw new Error("站点标识无效");
if (values.product && !values.tenant) throw new Error("指定款式时必须指定站点");
if (values.tenant) targets[values.tenant] = values.product || targets[values.tenant];
const viewports = [{ width: 1440, height: 900 }, { width: 375, height: 812 }];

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
  return {
    kind, path: location.pathname + location.search,
    headerHeight: document.querySelector(".sf-site-header")?.offsetHeight ?? 0,
    overflow: document.documentElement.scrollWidth - innerWidth,
    clippedCards, clippedFacts, cards: cards.length, images: images.length,
    brokenImages: images.filter(image => !image.naturalWidth).map(image => image.src),
    placeholder: /待补充|to be (provided|supplemented)|pending confirmation/i.test(document.body.innerText) ||
      (apparel && /工业自动化|industrial (automation|equipment)/i.test(document.body.innerText)),
  };
}

/** 逐页实测，从首页入口点击至分类、产品和询盘，保留异常与取证图。 */
async function verify(browser, tenantId, product, locale, viewport, industry) {
  const { width, height } = viewport;
  const context = await browser.newContext({ viewport, serviceWorkers: "block", reducedMotion: "reduce" });
  const errors = [];
  const pages = [];
  const inquiry = { prefilled: false, submitted: false };
  const prefix = values.standalone ? "/" + locale : "/sites/" + tenantId + "/" + locale;
  const category = prefix + "/categories/" + product.categorySlug;
  const detail = prefix + "/products/" + product.slug;
  const posts = [];
  const check = (condition, reason) => { if (!condition) errors.push(reason); };
  const normalize = value => String(value ?? "").replace(/\s/g, "").toLowerCase();
  const hasSpec = text => (product.specs.length > 0
    ? product.specs.every(spec => normalize(text).includes(normalize(spec.value)))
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
    if (req.method() === "POST" && url.pathname === "/api/inquiries") {
      try {
        posts.push(JSON.parse(req.postData() || "{}"));
      } catch {
        errors.push("询盘请求不是 JSON");
        return route.fulfill({ status: 400, json: { ok: false } });
      }
      return route.fulfill({ status: 200, json: { ok: true } });
    }
    return route.abort();
  });

  /** 记录每个关键页面的可见性问题并保留首屏截图。 */
  async function inspect(kind) {
    await page.waitForLoadState("load");
    await page.locator(".sf-site-header").waitFor();
    // 先确认表单已绑定提交事件，再改变图片的懒加载状态，避免干扰流式渲染。
    if (await page.locator('form[action="/api/inquiries"]').count()) {
      await page.locator('form[action="/api/inquiries"] button[type="submit"]:enabled').first().waitFor({ state: "attached" });
    }
    const metrics = await page.evaluate(inspectPage, { kind, apparel: industry === "apparel" });
    pages.push(metrics);
    check(metrics.headerHeight > 0 && metrics.headerHeight <= 100, kind + " 导航高度异常");
    check(metrics.overflow <= 1, kind + " 页面溢出");
    check(!metrics.clippedCards.length && !metrics.clippedFacts.length, kind + " 卡片或参数被裁切");
    check(!metrics.brokenImages.length, kind + " 图片损坏");
    check(!metrics.placeholder, kind + " 联系占位或跨行业文案");
    await page.screenshot({ path: join(out, [tenantId, locale, width, kind].join("-") + ".png") });
    return metrics;
  }

  try {
    await page.goto(origin + prefix);
    await inspect("home");
    if (tenantId === "xg") {
      const filter = page.locator(".sf-filter input").first();
      await filter.fill("030ISUN PS");
      await page.waitForFunction(() => document.querySelectorAll("main table tbody tr:not([hidden])").length === 1);
      check((await page.locator("main table tbody tr:not([hidden])").innerText()).includes("030ISUN"), "材质与型号筛选异常");
      await filter.fill("NO-SUCH-ITEM");
      check(await page.locator("main table tbody tr:not([hidden])").count() === 0, "无匹配状态异常");
      check(/没有匹配型号|No matches/.test(await page.locator(".sf-filter output").first().innerText()), "筛选缺少无结果提示");
      await page.locator(".sf-filter button").first().click();
      check(await page.locator("main table tbody tr:not([hidden])").count() === 30, "筛选重置不完整");
    }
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
    check(hasSpec(metrics.card.facts), "产品卡片缺关键规格");
    if (tenantId === "nuoxi-preview" && product.slug === "hy29916") {
      check(product.categorySlug !== "athletic-footwear" && !/鞋|footwear|sneaker/i.test(await card.innerText()),
        "足球画册 HY29916 误归鞋类");
      const photo = product.mediaAssets[0]?.path;
      check(photo && !/584059fd|\.svg$/i.test(photo) &&
        (await card.locator("img").first().getAttribute("src"))?.endsWith(photo),
        "HY29916 缺少对应商品实拍图或仍使用夜景");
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
    const form = page.locator('form[action="/api/inquiries"]');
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
  } catch (error) {
    errors.push(error.message);
  } finally {
    await context.close();
  }
  return { locale, width, height, passed: !errors.length, errors, pages, inquiry };
}

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "msedge" });
try {
  for (const [tenantId, slug] of Object.entries(targets)) {
    if (values.tenant && tenantId !== values.tenant) continue;
    const workspace = join("workspaces", tenantId);
    const dossier = JSON.parse(readFileSync(join(workspace, "dossier/dossier.json"), "utf8"));
    const product = dossier.products.find(item => slug ? item.slug === slug : item.sku);
    if (!product) throw new Error("缺少可验收的产品，请指定 --product <slug>");
    const hashSite = () => createHash("sha256").update(readFileSync(join(workspace, "site/src/data/site.json"))).digest("hex");
    const siteHash = hashSite();
    const runs = [];
    for (const viewport of viewports) {
      const results = await Promise.all(dossier.locales.map(locale => verify(browser, tenantId, product, locale, viewport, dossier.industry)));
      for (const run of results) {
        runs.push(run);
        console.log(tenantId, run.locale, run.width, run.passed ? "PASS" : run.errors);
      }
    }
    const errors = runs.flatMap(run => run.errors.map(error => [run.locale, run.width, error].join(" ")));
    if (hashSite() !== siteHash) errors.push("验收期间编译产物发生变化");
    const report = { tenantId, checkedAt: new Date().toISOString(), siteHash, passed: !errors.length, errors, runs };
    writeFileSync(join(out, tenantId + ".json"), JSON.stringify(report, null, 2) + "\n");
    if (values.save) {
      const dir = join(workspace, "dossier/artifacts");
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "storefront.json"), JSON.stringify(report, null, 2) + "\n");
    }
    if (!report.passed) process.exitCode = 1;
  }
} finally {
  await browser.close();
}
