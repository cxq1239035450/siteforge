/**
 * @file 参考站视觉与结构分析测试
 * @description 用离线样例验证配色、字体、版式变体、区块结构与导航识别，并确认参考站文案不会进入蓝图。
 */
import { describe, expect, it } from "vitest";
import { IngestorEngine } from "@siteforge/ingestor";
import { ReferenceInsightsSchema, TemplateBlueprintSchema } from "@siteforge/contracts";

const ingestor = new IngestorEngine();

/** 计算 #rrggbb 与白色的 WCAG 对比度。 */
function contrastWithWhite(hex: string): number {
  const v = hex.replace("#", "");
  const ch = (i: number) => {
    const c = parseInt(v.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const l = 0.2126 * ch(0) + 0.7152 * ch(2) + 0.0722 * ch(4);
  return 1.05 / (l + 0.05);
}

/** 计算 #rrggbb 的色相角。 */
function hue(hex: string): number {
  const v = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (!d) return 0;
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return h * 60;
}

const brandSite = `<!doctype html><html><head>
<link rel="preconnect" href="https://fonts.gstatic.com">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Montserrat:wght@400;700&display=swap">
<style>
/* reset */
body{margin:0;font-family:'Montserrat',-apple-system,sans-serif;color:#1f2937;background:#ffffff}
header{background:#111827;padding:16px 0}
header nav a{color:#ffffff}
a{color:#2a9d8f}
.btn-primary{background:#e4572e;color:#fff;border-radius:999px;padding:12px 28px}
.btn-primary:hover{background:#c8461f}
.hero{text-align:center;padding:96px 0}
.section-alt{background:#fdf4ef}
.card{background:#fff;border-radius:999px;box-shadow:0 10px 30px rgba(0,0,0,.08)}
.icon{font-family:"Font Awesome 6 Free"}
</style></head>
<body>
<header><nav><a href="/">Home</a><a href="/products">Products</a><a href="/about-us">About Us</a><a href="/faq">FAQ</a><a href="/contact">Contact</a></nav></header>
<main>
<section class="hero"><h1>Acme Pumps Built For Harsh Sites</h1><p>Since 1998 we ship rugged pumps.</p><a class="btn-primary" href="/contact">Get a quote</a></section>
<section class="features section-alt"><h2>Why Choose Acme</h2><div class="card"><h3>Durable seals</h3></div></section>
<section class="products"><h2>Our Pump Range</h2><div class="card"><h3>AX-200</h3></div></section>
<section class="testimonials"><h2>What Clients Say About Acme</h2></section>
<section id="faq"><h2>Frequently Asked Questions</h2><details><summary>Lead time?</summary></details></section>
<section class="contact"><h2>Talk To Our Engineers</h2><form><input name="email"></form></section>
</main></body></html>`;

const tailwindSite = `<html><head><title>Tw</title></head>
<body class="bg-white text-slate-900">
<header class="bg-white border-b"><nav class="flex gap-6"><a href="/">Home</a><a href="/solutions">Solutions</a><a href="/case-studies">Case Studies</a><a href="/blog">Blog</a><a href="/contact" class="rounded-lg bg-emerald-600 px-4 py-2 text-white">Contact sales</a></nav></header>
<main>
<section class="relative py-24"><img class="absolute inset-0 h-full w-full object-cover" src="/hero.jpg" alt=""><div class="relative mx-auto max-w-3xl"><h1 class="text-5xl font-bold">Ship cleaner water</h1><a class="rounded-lg bg-emerald-600 px-6 py-3 text-white hover:bg-emerald-700" href="#">Start now</a></div></section>
<section class="py-20 bg-gray-50"><h2>Our track record</h2><div>12,000+ installs</div><div>98% uptime</div><div>35 countries</div><div>20 years</div></section>
<section class="py-20"><h2>How It Works</h2><div class="rounded-lg border p-6 shadow-sm">Step one</div><div class="rounded-lg border p-6 shadow-sm">Step two</div></section>
<section class="py-20 bg-gray-50"><h2>Features</h2><div class="rounded-lg border p-6 shadow-md text-emerald-700">Fast</div></section>
</main></body></html>`;

const chineseSite = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">
<style>
body{font-family:"Microsoft YaHei",Arial,sans-serif;color:#333333}
.header{background:#c8102e}
.header .nav a{color:#ffffff}
.btn{background:#c8102e;color:#fff;border-radius:4px}
h2.title{font-family:"Noto Sans SC","Microsoft YaHei",sans-serif}
.product-card{border:1px solid #eeeeee;box-shadow:none}
.bg-light{background:#f5f7fa}
</style></head><body>
<div class="header"><div class="logo"><img src="/logo.png" alt="恒力液压"></div>
<ul class="nav"><li><a href="/">首页</a></li><li><a href="/products/">产品中心</a></li><li><a href="/solutions/">解决方案</a></li><li><a href="/case/">合作案例</a></li><li><a href="/about/">关于我们</a></li><li><a href="/news/">新闻动态</a></li><li><a href="/faq/">常见问题</a></li><li><a href="/contact/">联系我们</a></li></ul></div>
<div class="main">
<div class="banner"><img src="/banner.jpg" alt="banner"><h1>恒力液压专业液压设备制造商</h1></div>
<div class="index-product bg-light"><h2 class="title">产品中心</h2><div class="product-card">HL-500 液压机</div></div>
<div class="advantage"><h2 class="title">核心优势</h2><p>二十年液压经验</p></div>
<div class="case"><h2 class="title">合作案例</h2><p>某汽车厂冲压线</p></div>
<div class="faq"><h2 class="title">常见问题</h2><p>交货期多久？</p></div>
<div class="contact"><h2 class="title">联系我们</h2><form><input name="tel"></form></div>
</div>
<div class="footer">版权所有 恒力液压</div>
</body></html>`;

describe("参考站配色与版式提取", () => {
  it("品牌按钮色、深色页眉、Google 字体、胶囊按钮与居中首屏", () => {
    const { blueprint, insights, matchedBlocks, unmatchedSectionsForForge } = ingestor.analyzeHtmlToBlueprint(brandSite, {
      sourceUrl: "https://ref.example.com",
    });
    const t = blueprint.designTokens;
    expect(Math.abs(hue(t.primaryColor) - hue("#e4572e"))).toBeLessThan(6);
    expect(contrastWithWhite(t.primaryColor)).toBeGreaterThanOrEqual(4.5);
    expect(t.accentColor).toBe("#2a9d8f");
    expect(t.surfaceColor).toBe("#fdf4ef");
    expect(t.textColor).toBe("#1f2937");
    expect(t).toMatchObject({
      headingFont: "Montserrat", bodyFont: "Montserrat", radius: "round", headerStyle: "dark",
      heroVariant: "centered", cardStyle: "elevated",
    });
    expect(insights.fonts).not.toContain("Font Awesome 6 Free");
    expect(insights.tokenSources).toMatchObject({ primaryColor: "css-frequency", accentColor: "css-frequency" });
    expect(insights.sectionOutline.map((s) => s.pattern)).toEqual(["hero", "features", "products", "testimonials", "faq", "contact"]);
    expect(insights.navKinds).toEqual(["home", "products", "about", "faq", "contact"]);
    expect(matchedBlocks).toEqual([
      "HeroMetricsBlock", "FeatureHighlightsBlock", "CategoryMatrixBlock", "TestimonialsBlock", "BuyerFaqAccordionBlock", "RfqInquiryFormBlock",
    ]);
    // 参考站命中的区块按原顺序在前，其余标准区块补在后面，询盘表单收尾。
    expect(blueprint.pageLayouts[0].sections).toEqual([
      "HeroMetricsBlock", "FeatureHighlightsBlock", "CategoryMatrixBlock", "TestimonialsBlock", "BuyerFaqAccordionBlock",
      "BrandLogoWallBlock", "ProductShowcaseGridBlock", "ProductSpecTableBlock", "ComparisonMatrixBlock",
      "FactoryProofGalleryBlock", "ProcessTimelineBlock", "TopicIndexBlock", "RfqInquiryFormBlock",
    ]);
    expect(blueprint.pageLayouts.some((p) => p.pageType === "faq")).toBe(true);
    expect(blueprint.reference).toEqual({
      navKinds: ["home", "products", "about", "faq", "contact"],
      sectionPatterns: ["hero", "features", "products", "testimonials", "faq", "contact"],
    });
    expect(unmatchedSectionsForForge).toEqual([]);
    expect(ReferenceInsightsSchema.safeParse(insights).success).toBe(true);
    expect(TemplateBlueprintSchema.safeParse(blueprint).success).toBe(true);
    const json = JSON.stringify(blueprint);
    for (const text of ["Acme", "Harsh Sites", "Why Choose", "Pump Range", "Talk To Our Engineers", "What Clients Say", "Lead time", "1998"]) {
      expect(json).not.toContain(text);
    }
  });

  it("Tailwind 工具类站点", () => {
    const { blueprint, insights } = ingestor.analyzeHtmlToBlueprint(tailwindSite);
    const t = blueprint.designTokens;
    expect(Math.abs(hue(t.primaryColor) - 160)).toBeLessThan(8);
    expect(contrastWithWhite(t.primaryColor)).toBeGreaterThanOrEqual(4.5);
    expect(contrastWithWhite(t.accentColor)).toBeGreaterThanOrEqual(3);
    expect(t).toMatchObject({ headerStyle: "light", heroVariant: "banner", radius: "soft", cardStyle: "elevated" });
    expect(contrastWithWhite(t.surfaceColor)).toBeLessThan(1.15);
    expect(t.surfaceColor).not.toBe("#F8FAFC");
    expect(contrastWithWhite(t.textColor)).toBeGreaterThan(10);
    expect(insights.sectionOutline.map((s) => s.pattern)).toEqual(["hero", "stats", "process", "features"]);
    expect(insights.navKinds).toEqual(["home", "solutions", "cases", "news", "contact"]);
    expect(blueprint.pageLayouts.some((p) => p.pageType === "faq")).toBe(false);
    expect(JSON.stringify(blueprint)).not.toMatch(/Ship cleaner water|track record|How It Works/);
  });

  it("只有 theme-color 时原样保留可读主色，白色 theme-color 回落默认值", () => {
    const html = '<html><head><meta name="theme-color" content="#0B5FFF"></head><body><section><h1>X</h1></section></body></html>';
    const { blueprint, insights } = ingestor.analyzeHtmlToBlueprint(html);
    expect(blueprint.designTokens.primaryColor).toBe("#0B5FFF");
    expect(blueprint.designTokens.accentColor).toBe("#0b5fff");
    expect(insights.tokenSources).toMatchObject({ primaryColor: "theme-color", accentColor: "brand", surfaceColor: "brand-tint" });
    expect(contrastWithWhite(blueprint.designTokens.surfaceColor)).toBeLessThan(1.15);

    const white = ingestor.analyzeHtmlToBlueprint('<html><head><meta name="theme-color" content="#ffffff"></head><body></body></html>');
    expect(white.blueprint.designTokens).toMatchObject({ primaryColor: "#0F172A", accentColor: "#4F46E5", surfaceColor: "#F8FAFC" });
    expect(white.insights.tokenSources.primaryColor).toBe("default");
  });

  it("CSS 变量与外链样式表参与判断，浅色品牌色会被加深", () => {
    const { blueprint, insights } = ingestor.analyzeHtmlToBlueprint("<html><body><section class='hero'><h1>A</h1></section></body></html>", {
      cssTexts: [":root{--color-primary:#ffb703;--accent:#219ebc}.btn{background:var(--color-primary)}"],
    });
    expect(insights.stylesheets).toEqual({ inline: 0, external: 1 });
    expect(insights.tokenSources.primaryColor).toBe("css-variable");
    expect(contrastWithWhite(blueprint.designTokens.primaryColor)).toBeGreaterThanOrEqual(4.5);
    expect(Math.abs(hue(blueprint.designTokens.primaryColor) - hue("#ffb703"))).toBeLessThan(6);
    expect(contrastWithWhite(blueprint.designTokens.accentColor)).toBeGreaterThanOrEqual(3);
  });

  it("中文工业站：区块、导航、品牌页眉与 FAQ 页面", () => {
    const { blueprint, insights, matchedBlocks } = ingestor.analyzeHtmlToBlueprint(chineseSite);
    expect(insights.sectionOutline).toEqual([
      { pattern: "hero", blockType: "HeroMetricsBlock" },
      { pattern: "products", blockType: "CategoryMatrixBlock" },
      { pattern: "features", blockType: "FeatureHighlightsBlock" },
      { pattern: "cases", blockType: "CaseStudiesBlock" },
      { pattern: "faq", blockType: "BuyerFaqAccordionBlock" },
      { pattern: "contact", blockType: "RfqInquiryFormBlock" },
    ]);
    expect(matchedBlocks).toEqual([
      "HeroMetricsBlock", "CategoryMatrixBlock", "FeatureHighlightsBlock", "CaseStudiesBlock", "BuyerFaqAccordionBlock", "RfqInquiryFormBlock",
    ]);
    expect(insights.navKinds).toEqual(["home", "products", "solutions", "cases", "about", "news", "faq", "contact"]);
    expect(blueprint.pageLayouts.find((p) => p.pageType === "faq")).toEqual({
      pageType: "faq", routePattern: "/[locale]/faq",
      sections: ["BuyerFaqAccordionBlock", "RfqInquiryFormBlock"], requiredSchemas: ["FAQPage", "BreadcrumbList"],
    });
    expect(blueprint.designTokens).toMatchObject({
      primaryColor: "#c8102e", headerStyle: "brand", headingFont: "Noto Sans SC", textColor: "#333333",
      surfaceColor: "#f5f7fa", radius: "soft", heroVariant: "banner", cardStyle: "bordered",
    });
    const json = JSON.stringify(blueprint);
    for (const text of ["恒力", "液压", "产品中心", "核心优势", "合作案例", "常见问题", "联系我们", "首页"]) {
      expect(json).not.toContain(text);
    }
  });

  it("字体名剔除字号变量、简写残留与粘连字重后缀", () => {
    const html = `<html><head><style>
:root{--font-size-xl:36px;--font-weight-bold:700;--heading-font:500 36px/1.2 "Poppins-Bold",sans-serif}
h1,h2{font-family:"Poppins-Bold",sans-serif}
body{font:normal 400 16px/1.5 OpenSansSemiBold,Arial,sans-serif}
.lead{font-family:"Archivo Black",sans-serif}
</style></head><body><h1>Title</h1><p class="lead">x</p></body></html>`;
    const { blueprint, insights } = ingestor.analyzeHtmlToBlueprint(html);
    expect(blueprint.designTokens.headingFont).toBe("Poppins");
    expect(blueprint.designTokens.bodyFont).toBe("OpenSans");
    for (const bad of ["36px", "700", "Poppins-Bold", "OpenSansSemiBold"]) {
      expect(insights.fonts).not.toContain(bad);
    }
    expect(insights.fonts).toContain("Archivo Black");
  });

  it("空页面保持默认蓝图，不附带参考结构与 FAQ 页面", () => {
    const { blueprint, insights } = ingestor.analyzeHtmlToBlueprint("");
    expect(blueprint.reference).toBeUndefined();
    expect(blueprint.pageLayouts.map((p) => p.pageType)).toEqual(["home", "category-index", "product-detail", "about", "contact"]);
    expect(blueprint.designTokens).toMatchObject({ primaryColor: "#0F172A", accentColor: "#4F46E5", headingFont: "Geist", bodyFont: "Inter" });
    expect(Object.values(insights.tokenSources).every((v) => v === "default")).toBe(true);
  });

  it("8 MiB 级页面保持同步快速分析", () => {
    const filler = `<section class="products"><h2>Range</h2><div class="card" style="color:#334155">${"<p>Lorem ipsum dolor sit amet.</p>".repeat(40)}</div></section>`;
    const css = `.btn{background:#e4572e}.x{color:#123456}`.repeat(20000);
    let html = `<html><head><style>${css}</style></head><body>`;
    while (html.length < 8 * 1024 * 1024) html += filler;
    html += "</body></html>";
    const started = performance.now();
    const { insights } = ingestor.analyzeHtmlToBlueprint(html);
    const elapsed = performance.now() - started;
    expect(insights.sectionOutline.length).toBeLessThanOrEqual(30);
    expect(elapsed).toBeLessThan(1500);
  });
});

describe("真实页面结构容错", () => {
  /** 生成足量的无关样式规则，使静态层叠引擎生效。 */
  const filler = Array.from({ length: 40 }, (_, i) => `.u${i}{color:#333;display:block}`).join("");
  const sections = `<section class="intro"><h2>Engineered systems</h2><p>${"Plain body copy for a block. ".repeat(4)}</p></section>
<section class="range"><h2>Our range</h2><p>${"Another block of copy here. ".repeat(4)}</p></section>
<section class="contact"><h2>Talk to us</h2><form><input name="email" aria-label="email"></form></section>`;
  const navList = `<ul class="menu"><li><a href="/products">Products</a></li><li><a href="/solutions">Solutions</a></li><li><a href="/about">About us</a></li><li><a href="/news">News</a></li><li><a href="/contact">Contact</a></li></ul>`;

  it("未闭合标签不会丢失 body 与正文区块", () => {
    const html = `<html><head><title>x</title></head><body><div class="page"><header>${navList}</header><main>${sections}<div class="note"><p>unclosed</main></div></body></html>`;
    const { insights } = ingestor.analyzeHtmlToBlueprint(html);
    expect(insights.sectionOutline.length).toBeGreaterThanOrEqual(3);
    expect(insights.navKinds).toEqual(expect.arrayContaining(["products", "solutions", "about"]));
  });

  it("超大下拉菜单页眉被压缩，正文仍进入解析预算", () => {
    const mega = `<li><a href="/p">Product</a><ul>${"<li><a href='/products/item'>Item model</a></li>".repeat(14000)}</ul></li>`;
    const html = `<html><body><header class="site-header">${navList}<div class="mega"><ul>${mega}</ul></div></header><main>${sections}</main><footer>f</footer></body></html>`;
    expect(html.length).toBeGreaterThan(600 * 1024);
    const { insights } = ingestor.analyzeHtmlToBlueprint(html);
    expect(insights.sectionOutline.map((s) => s.pattern)).toEqual(expect.arrayContaining(["contact"]));
    expect(insights.sectionOutline.length).toBeGreaterThanOrEqual(3);
  });

  it("脚本升级前隐藏的自定义元素页眉仍按可见链接读取导航", () => {
    const langs = ["English", "Deutsch", "Español", "Français", "日本語", "한국어", "中文", "简体中文", "繁體中文", "en", "de", "fr"]
      .map((l) => `<li><a href="/${l}">${l}</a></li>`).join("");
    const dropdown = `<ul class="drop">${'<li><a href="/x">Item</a></li>'.repeat(20)}</ul>`;
    const menu = navList.replace("Products</a>", `Products</a>${dropdown}`);
    const html = `<html><head><style>${filler}site-header{visibility:hidden}site-header.hydrated{visibility:inherit}.drop{display:none}</style></head>
<body><site-header>${menu}<ul class="lang">${langs}</ul></site-header><main>${sections}</main></body></html>`;
    const { insights } = ingestor.analyzeHtmlToBlueprint(html);
    expect(insights.navKinds).toEqual(["products", "solutions", "about", "news", "contact"]);
  });

  it("类名含 offcanvas 的整页包裹层不被当作浮层", () => {
    const html = `<html><head><style>${filler}</style></head><body><div class="row-offcanvas"><header>${navList}</header>
<div class="wrapper">${sections}</div><footer>footer</footer></div></body></html>`;
    const { insights } = ingestor.analyzeHtmlToBlueprint(html);
    expect(insights.sectionOutline.length).toBe(3);
  });

  it("主菜单被脚本控制的样式隐藏时回退到菜单结构推断", () => {
    const html = `<html><head><style>${filler}#nav-main{visibility:hidden}</style></head><body><div id="header"><a href="/">Logo</a>
<div id="nav-main">${navList}</div></div><main>${sections}</main></body></html>`;
    const { insights } = ingestor.analyzeHtmlToBlueprint(html);
    expect(insights.navKinds).toEqual(expect.arrayContaining(["products", "solutions", "about"]));
  });

  it("轮播内部的幻灯片不拆成多个区块，读屏专用图片不计为区块", () => {
    const slides = Array.from({ length: 6 }, (_, i) => `<div class="swiper-slide"><h3>Slide ${i}</h3><p>${"Slide copy text. ".repeat(6)}</p></div>`).join("");
    const html = `<html><body><header>${navList}</header><main><img class="visually-hidden" src="/a.png" alt="">
<div class="hero"><div class="swiper-container"><div class="swiper-wrapper">${slides}</div></div></div><section class="contact"><h2>Talk</h2><form></form></section></main></body></html>`;
    const { insights } = ingestor.analyzeHtmlToBlueprint(html);
    expect(insights.sectionOutline.length).toBe(2);
  });
});
