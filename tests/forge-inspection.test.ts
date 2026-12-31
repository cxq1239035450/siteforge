/** 真实浏览器检查按环境显式开启。页面、资料和询盘响应全部来自临时目录。 */
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { EnterpriseDossierSchema, ForgedLayoutSchema } from "@siteforge/contracts";
import { SiteGeneratorEngine } from "@siteforge/generator";
import { IngestorEngine } from "@siteforge/ingestor";
import { inspectForgeExport, verifyRenderedFacts } from "../packages/generator/src/forge-critic";
import { buildForgeSeoFiles } from "../packages/generator/src/forge-scaffold";
import { verifiedBlockData } from "../packages/generator/src/forged-data";
import { blockTemplate, scanBlockAst, styleTemplate } from "../apps/platform/src/lib/block-ast";

const source = EnterpriseDossierSchema.parse(JSON.parse(readFileSync("tests/fixtures/workspaces/demo-industrial/dossier/dossier.json", "utf8")));
const dossier = { ...source, locales: ["en"], products: source.products.slice(0, 1), categories: source.categories.slice(0, 1) };
const enabled = process.env.SITEFORGE_TEST_BROWSER === "1";
let root: string;
beforeEach(() => { root = mkdtempSync(join(tmpdir(), "sf-critic-")); });
afterEach(() => { rmSync(root, { recursive: true, force: true }); });

describe("锻造门禁", () => {
  it("联系承诺需有可核对的回复时限，不能借用打样周期或把工作日换算成小时", () => {
    const withProfile = (en: string) => ({ ...dossier, companyProfile: { summary: { en }, verifiedSource: "manual" } });
    const missing = "回复时限缺少档案依据";
    const unsupported = withProfile("First sample within one working day. We cannot promise to reply in 24 hours.");
    for (const text of ["We respond within one working day.", "Our studio team will respond within one working day.",
      "Response time: 24 hours", "24-hour response", "我们将在1个工作日内与您联系", "24小时内回复", "回复时间为一天"]) {
      expect(verifyRenderedFacts(text, unsupported), text).toContain(missing);
    }
    const approved = withProfile("We reply within 1 business day.");
    expect(verifyRenderedFacts("We respond within one working day.", approved)).toEqual([]);
    expect(verifyRenderedFacts("我们将在1个工作日内与您联系", approved)).toEqual([]);
    expect(verifyRenderedFacts("We respond within 24 hours.", approved)).toContain(missing);
    expect(verifyRenderedFacts("We reply in one day.", approved)).toContain(missing);
    expect(verifyRenderedFacts("First sample turnaround in 10 working days. Your inquiry was received.", unsupported)).toEqual([]);
    expect(verifyRenderedFacts("Can we reply in one working day?", unsupported)).toEqual([]);
    expect(verifyRenderedFacts("We will reply within two days.", withProfile("We reply in 2-5 days."))).toContain(missing);
  });
  it("已核验服装款名不触发 WRAP 认证误报，独立认证声明仍需来源", () => {
    const data = { ...dossier, industry: "apparel" as const,
      trustSignals: { ...dossier.trustSignals, certifications: [] },
      categories: [{ ...dossier.categories[0], descriptions: { en: "Wrap dresses, occasion pieces" } }],
      products: [{ ...dossier.products[0], names: { en: "Mara Wrap Dress" } }] };
    expect(verifyRenderedFacts("MARA WRAP\nDRESS · Mara Wrap Dress", data)).toEqual([]);
    expect(verifyRenderedFacts("Wrap dresses, occasion pieces. Include the SKU of your reference look.", data)).toEqual([]);
    expect(verifyRenderedFacts("SKU: OF", data)).toContain("SKU 与档案不符");
    expect(verifyRenderedFacts("SKU MISSING-A", data)).toContain("SKU 与档案不符");
    expect(verifyRenderedFacts("Mara Wrap Dress · WRAP certified", data)).toContain("认证与档案不符");
    expect(verifyRenderedFacts("wrap certification pending", data)).toContain("认证与档案不符");
  });
  it("按款号展示的标题不与下一行导航拼接，真实款号保持严格核验", () => {
    expect(verifyRenderedFacts("Signature Silhouettes by SKU\nView All Categories", dossier)).toEqual([]);
    expect(verifyRenderedFacts("BROWSE BY SKU\r\n\nALL (6)", dossier)).toEqual([]);
    expect(verifyRenderedFacts("Browse by SKU\nSKU: " + dossier.products[0].sku, dossier)).toEqual([]);
    expect(verifyRenderedFacts("Browse by SKU\nSKU: VS-INVALID", dossier)).toContain("SKU 与档案不符");
    for (const mismatch of ["SKU\nVIEW", "SKU: VIEW", "by SKU:\nVIEW", "by SKU VIEW", "by SKU\nFAKE", "by SKU\nVS-INVALID", "款号\nVIEW"]) {
      expect(verifyRenderedFacts(mismatch, dossier)).toContain("SKU 与档案不符");
    }
  });
  it("按已核验事实检查渲染后的联系方式、SKU 和认证", () => {
    const data = { ...dossier, trustSignals: { ...dossier.trustSignals, certifications: ["ISO 9001:2015"] } };
    expect(verifyRenderedFacts([dossier.contact.email, "tel:" + dossier.contact.phone,
      "SKU: " + dossier.products[0].sku, "ISO 9001:2015"].join("\n"), data)).toEqual([]);
    expect(verifyRenderedFacts("buyer@unknown.invalid 电话: +1 202 555 0123\n款号: MISSING-123\nISO 14001:2015", data)).toHaveLength(4);
    expect(verifyRenderedFacts("CE 认证，符合 RoHS", data)).toContain("认证与档案不符");
    expect(verifyRenderedFacts("CE 认证，符合 RoHS", { ...data, trustSignals: { ...data.trustSignals, certifications: ["CE", "RoHS"] } })).toEqual([]);
  });
  it("允许安全结构和布局变化，只编译白名单内容", () => {
    const code = blockTemplate("figure", ["detail", "name"]);
    const result = scanBlockAst(code, styleTemplate, "products");
    expect(result).toMatchObject({ variant: "figure", fields: ["detail", "name"], columns: 3, gap: 24, binding: "products" });
    expect(ForgedLayoutSchema.safeParse({ ...result, accent: "inherit" }).success).toBe(false);
    for (const candidate of [
      code + "\nconst x=1;", code.replace("<h2>", "<h2 onClick={alert}>"), code.replace("props.data.title", '"Unverified"'),
      code.replace("props.data.title", "props.data.title.toUpperCase()"), code.replace("<section", "<div"),
      'import Extra from "other";\n' + code, blockTemplate("article", ["detail", "name", "detail"]),
    ]) expect(() => scanBlockAst(candidate, styleTemplate, "cases")).toThrow();
    for (const css of [styleTemplate + "body{color:red}", styleTemplate.replace("24px", "99px"),
      styleTemplate.replace("#245776", "url(external)")]) expect(() => scanBlockAst(code, css, "products")).toThrow();
  });
  it("资料缺失和无来源的规格不进入发布内容", () => {
    expect(verifiedBlockData(dossier, "products", "en")?.items[0].name).toBe(dossier.products[0].names.en);
    expect(verifiedBlockData(dossier, "products", "de")).toBeUndefined();
    const empty = structuredClone(dossier);
    empty.products[0].specs.forEach(spec => { spec.verifiedSource = ""; });
    expect(verifiedBlockData(empty, "products", "en")).toBeUndefined();
  });
  it("无静态页面与已取消任务在打开浏览器前失败", async () => {
    await expect(inspectForgeExport({ dir: root, block: true })).rejects.toThrow("HTML");
    await expect(inspectForgeExport({ dir: root, signal: AbortSignal.abort() })).rejects.toThrow();
  });
});

it.runIf(process.env.SITEFORGE_TEST_INSTALL === "1")("独立导出工程可在含空格目录构建并使用已审批布局及目标企业资料", async () => {
  const siteDir = join(root, "Independent Site");
  const id = randomUUID();
  const layout = scanBlockAst(blockTemplate(), styleTemplate, "products");
  const template = await new IngestorEngine().buildTemplateBlueprint({ baseTemplateId: "b2b-industrial-payload-v2" });
  const blueprint = { ...template, forgedSections: [{ id, page: "about" as const, layout }] };
  const target = structuredClone(dossier);
  target.products[0].names.en = "Isolated customer product";
  new SiteGeneratorEngine().materializeStandaloneSite({ dossier: target, blueprint, siteDir });
  const env: NodeJS.ProcessEnv = { CI: "1", NEXT_TELEMETRY_DISABLED: "1" };
  for (const name of ["Path", "PATH", "HOME", "USERPROFILE", "TEMP", "TMP", "SystemRoot", "ComSpec", "PATHEXT", "LOCALAPPDATA", "APPDATA", "PNPM_HOME"]) {
    if (process.env[name]) env[name] = process.env[name];
  }
  const options = { env, cwd: siteDir, timeout: 150_000, windowsHide: true, stdio: "pipe" as const };
  execFileSync("pnpm", ["install", "--ignore-workspace", "--prod=false", "--ignore-scripts", "--prefer-offline", "--no-frozen-lockfile"],
    { ...options, shell: process.platform === "win32" });
  try {
    execFileSync(process.execPath, ["node_modules/typescript/bin/tsc", "--noEmit", "--pretty", "false"], options);
    execFileSync(process.execPath, ["scripts/build-target.mjs", "static"], options);
  } catch (error) {
    if (error && typeof error === "object" && "stdout" in error) console.error(String(error.stdout).slice(-2600));
    throw error;
  }
  const content = readFileSync(join(siteDir, "out/en/about/index.html"), "utf8");
  expect(content).toContain('data-sf-forged="' + id + '"');
  expect(content).toContain("Isolated customer product");
  expect(readFileSync(join(siteDir, "out/en/index.html"), "utf8")).not.toContain('data-sf-forged="' + id + '"');
}, 330_000);

/** 渲染与托管端相同的区块，验证两个真实视口下的布局。 */
describe.runIf(enabled)("Playwright 锻造实测", () => {
  it("隔离 SSR 加载共享解释器，桌面与手机截图都有内容", async () => {
    const layout = scanBlockAst(blockTemplate("article", ["name", "detail", "link"]), styleTemplate, "products");
    const manifest = join(root, "section.json");
    writeFileSync(manifest, JSON.stringify({ id: randomUUID(), layout, page: "home", data: verifiedBlockData(dossier, "products", "en") }));
    execFileSync(process.execPath, ["--import", "tsx", "apps/platform/scripts/block-harness.tsx", manifest, join(root, "index.html"), "en"],
      { timeout: 30_000, windowsHide: true });
    const result = await inspectForgeExport({ dir: root, block: true });
    expect(result.issues).toEqual([]);
    expect(result.visits).toBe(2);
    expect(result.images).toHaveLength(2);
    expect(result.images.every(img => img.data.length > 3000)).toBe(true);
  // 预留隔离渲染、浏览器冷启动和两次逐页验收时间，单页超时仍由生产检查器执行。
  }, 150_000);
  it("模拟真实询盘与嵌套预览路径，按关键页获取双端截图", async () => {
    const base = "/forge-preview/demo/" + randomUUID();
    const html = '<!doctype html><html><head><link rel="icon" href="data:,"></head><body><h1>Product</h1><a href="' + base +
      '/en/contact/">Contact</a><main></main></body></html>';
    const form = '<form><input name="fullName"><input type="email" name="email"><textarea name="requirements"></textarea>' +
      '<button type="submit">Send</button></form><script>document.querySelector("form").onsubmit = event => {' +
      'event.preventDefault();const fields=Object.fromEntries(new FormData(event.target));fields.tenantId="' + dossier.tenantId +
      '";fetch("/api/inquiries",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(fields)})}</script>';
    for (const path of ["en", "en/about", "en/contact", "en/products/" + dossier.products[0].slug, "en/categories/" + dossier.categories[0].slug]) {
      mkdirSync(join(root, path), { recursive: true });
      writeFileSync(join(root, path, "index.html"), path.endsWith("contact") ? html.replace("<main></main>", form) : html);
    }
    writeFileSync(join(root, "sitemap.xml"), buildForgeSeoFiles(dossier).sitemapXml);
    const result = await inspectForgeExport({ dir: root, dossier, base });
    expect(result.issues).toEqual([]);
    expect(result).toMatchObject({ pages: 5, visits: 10, submissions: 2 });
    expect(result.images).toHaveLength(7);
    expect(result.captures.map(item => [item.route, item.width])).toContainEqual([
      "/en/categories/" + dossier.categories[0].slug + "/",
      1440,
    ]);
    writeFileSync(join(root, "sitemap.xml"), buildForgeSeoFiles(dossier).sitemapXml.replace("/en/about</loc>", "/en/contact</loc>"));
    const receipt = form.replace("})}</script>", '}).then(()=>{document.querySelector("form").textContent="We respond within one working day."})}</script>');
    writeFileSync(join(root, "en/contact/index.html"), html.replace("<main></main>", receipt));
    const phrases = new Set<string>();
    const broken = await inspectForgeExport({ dir: root, dossier, base, onUnsupportedReply: phrase => phrases.add(phrase) });
    expect([...phrases]).toEqual(["respond within one working day"]);
    expect(broken.captures.map(item => [item.route, item.width])).toContainEqual(["/en/contact/", 375]);
    expect(broken.issues.filter(item => item.includes("询盘提交后 回复时限缺少档案依据"))).toHaveLength(2);
    expect(broken.issues).toContain("站点地图缺少页面 /en/about");
    expect(broken.issues).toContain("站点地图重复收录 /en/contact");
  }, 65_000);
  it("低对比、横向溢出和本地缺图都阻止验收", async () => {
    writeFileSync(join(root, "index.html"), '<section data-sf-forged style="background:white;color:#f9f9f9;width:1800px"><h2>Name</h2><h3>Content</h3><img src="/missing.jpg"></section>');
    const result = await inspectForgeExport({ dir: root, block: true });
    expect(result.issues.join(" ")).toContain("横向溢出");
    expect(result.issues.join(" ")).toContain("对比度不足");
    expect(result.issues.join(" ")).toContain("图片加载失败");
  }, 45_000);
});
