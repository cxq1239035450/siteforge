/** 只读本机已授权的 SSR 候选，逐路由核验链接、图片、SEO 标签和产品询盘上下文。 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { basename, join } from "node:path";

/** 在隔离文档中解析服务端原始 HTML，禁止以水合后的 DOM 掩盖 SSR 缺失。 */
function extract(html) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const attr = (query, key) => [...doc.querySelectorAll(query)].map(node => node.getAttribute(key));
  let graph;
  try { graph = JSON.parse(doc.querySelector('script[type="application/ld+json"]')?.textContent || "{}")["@graph"]; }
  catch { graph = null; }
  return {
    language: doc.documentElement.lang,
    stamp: doc.querySelector(".sf-storefront")?.getAttribute("data-sf-generated"),
    h1: [...doc.querySelectorAll("main h1")].map(n => n.textContent.trim()),
    title: doc.title, pending: Boolean(doc.querySelector("main .sf-pending")),
    description: doc.querySelector('meta[name="description"]')?.content,
    canonical: doc.querySelector('link[rel="canonical"]')?.getAttribute("href"),
    locales: Object.fromEntries([...doc.querySelectorAll('link[rel="alternate"][hreflang]')].map(n => [n.hreflang, n.getAttribute("href")])),
    graph, ids: attr("[id]", "id"), anchors: attr("a[href]", "href"), images: attr("img[src]", "src"),
    forms: attr("form", "action"),
    product: Object.fromEntries([...doc.querySelectorAll('form input[type="hidden"]')].map(n => [n.name, n.value])),
    placeholders: /(?:Verified Metric \d+|PRODUCT-\d+\s+[^.]{1,50}\(\d+\)|Verified Manufacturing Strength \d+)/.test(doc.querySelector("main")?.textContent ?? ""),
  };
}

/** 返回不含访客资料、原始页面和授权令牌的验收摘要。 */
export async function checkCandidatePages({ browser, site, workspace, origin, preview, token }) {
  const context = await browser.newContext({ serviceWorkers: "block" });
  await context.addCookies([{ name: "sf_preview", value: token, domain: "127.0.0.1", path: preview,
    httpOnly: true, sameSite: "Strict" }]);
  await context.route("**/*", req => req.abort());
  const errors = [];
  const routes = new Map(site.pages.map(p => [p.route, p]));
  const localImages = new Set();
  const receipts = new Map();
  const fragments = [];
  let anchors = 0;
  let products = 0;
  let forms = 0;
  const tasks = [...site.pages];
  try {
    /** 并发数固定，避免站点数量改变浏览器内存上限。 */
    async function inspect() {
      const page = await context.newPage();
      while (tasks.length) {
        const spec = tasks.shift();
        const { route } = spec;
        const fail = message => errors.push(route + " " + message);
        try {
          const res = await context.request.get(origin + preview + route, { maxRedirects: 0, timeout: 30000 });
          if (res.status() !== 200) { fail("响应 " + res.status()); await res.dispose(); continue; }
          if (!res.headers()["x-robots-tag"]?.includes("noindex")) fail("缺少 noindex");
          const data = await page.evaluate(extract, await res.text());
          await res.dispose();
          if (data.stamp !== site.generatedAt) fail("版本不一致");
          if (data.language !== spec.locale) fail("文档语言不一致");
          if (data.h1.length !== 1 || !data.h1[0]) fail("主标题数量 " + data.h1.length);
          if (data.title !== spec.title) fail("页面标题不一致");
          if (spec.locale === "en" && /\p{Script=Han}/u.test(data.title) && !/\p{Script=Han}/u.test(site.brandName.en ?? ""))
            fail("英文标题含未本地化的文字");
          if (!data.description || data.description !== spec.description) fail("摘要不一致");
          if (spec.locale === "en" && /\p{Script=Han}/u.test(data.description ?? "") && !/\p{Script=Han}/u.test(site.brandName.en ?? ""))
            fail("英文摘要含未本地化的文字");
          if (data.canonical !== spec.canonicalUrl) fail("规范地址不一致");
          if (Object.entries(spec.alternates).some(([l, url]) => data.locales[l] !== url)) fail("语言链接不一致");
          if (!data.graph?.length || JSON.stringify(data.graph) !== JSON.stringify(spec.jsonLdGraph)) fail("结构化数据不一致");
          if (data.placeholders) fail("存在旧模板占位");
          if (spec.pageType === "product-detail") {
            products++;
            if (site.industry === "apparel" && data.pending) fail("仍含内部待补资料提示");
            const expected = spec.blocks.find(b => b.blockType === "RfqInquiryFormBlock")?.props.product;
            if (!expected || Object.entries(expected).some(([k,v]) => data.product[k] !== v)) fail("询盘产品上下文不一致");
          }
          for (const action of data.forms) {
            if (action !== preview + "/inquiries") fail("询盘未隔离");
            forms++;
          }
          for (const link of data.anchors) {
            const url = new URL(link, origin + preview + route);
            if (url.origin !== origin) continue;
            const path = decodeURI(url.pathname).slice(preview.length);
            if (!url.pathname.startsWith(preview + "/") || !routes.has(path)) fail("无效链接 " + url.pathname);
            else if (url.hash) fragments.push([route, path, decodeURIComponent(url.hash.slice(1))]);
            anchors++;
          }
          for (const src of data.images) {
            if (src.startsWith(preview + "/media/")) localImages.add(src);
            else if (src.startsWith("/")) fail("图片不属于候选版本");
          }
          receipts.set(route, new Set(data.ids));
        } catch { fail("SSR 检查未完成"); }
      }
      await page.close();
    }
    await Promise.all(Array.from({ length: Math.min(4, tasks.length) }, () => inspect()));
    for (const [source, dest, fragment] of fragments) {
      if (!receipts.get(dest)?.has(fragment)) errors.push(source + " 锚点不存在 " + dest + "#" + fragment);
    }
    const digest = b => createHash("sha256").update(b).digest("hex");
    for (const src of localImages) {
      try {
        const url = new URL(src, origin);
        if (url.origin !== origin || !url.pathname.startsWith(preview + "/media/")) throw new Error();
        const res = await context.request.get(url.href, { maxRedirects: 0 });
        const original = readFileSync(join(workspace, "site/public/media", basename(url.pathname)));
        if (res.status() !== 200 || !res.headers()["content-type"]?.startsWith("image/") ||
            digest(original) !== digest(await res.body())) errors.push("媒体不符 " + basename(url.pathname));
        await res.dispose();
      } catch { errors.push("媒体不可读 " + basename(src)); }
    }
    const home = site.pages.find(p => p.route === "/" + site.defaultLocale);
    const denied = [preview + home.route, ...[...localImages].slice(0, 1)];
    for (const path of denied) {
      const req = await fetch(origin + path, { redirect: "manual" });
      if (![401,403,404].includes(req.status)) errors.push("匿名访问未拦截 " + path);
      await req.body?.cancel();
    }
    return { expected: site.pages.length, checked: receipts.size, products, anchors, fragments: fragments.length,
      forms, images: localImages.size, anonymous_checks: denied.length, errors: [...new Set(errors)].sort(),
      passed: receipts.size === site.pages.length && !errors.length };
  } finally { await context.close(); }
}
