import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CreateSiteFromDossierInputSchema, EnterpriseDossierSchema } from "@siteforge/contracts";

const agent = vi.hoisted(() => {
  class AgentError extends Error {}
  return {
    AgentError,
    getAgentStatus: vi.fn(() => ({ configured: false, provider: "none", engine: "none" })),
    agentSupportsImages: vi.fn(() => false),
    runAgentTask: vi.fn(),
  };
});
vi.mock("@siteforge/adapters/src/agent", () => agent);

import { GET as getProfile } from "../apps/platform/src/app/api/admin/sites/[slug]/profile/route";
import { GET as getSuggestions, POST as postSuggestions } from "../apps/platform/src/app/api/admin/sites/[slug]/profile/suggestions/route";
import { POST as postFacts } from "../apps/platform/src/app/api/admin/sites/[slug]/profile/facts/route";
import { buildAgyArgs, DEFAULT_AGY_MODEL } from "../packages/adapters/src/agy-cli";
import { authenticateAccount } from "../apps/platform/src/lib/admin-auth";
import { createAndProvisionSite } from "../apps/platform/src/lib/admin-service";
import { pickCompanyImages, pickProductImages, selectCompanyEvidence } from "../apps/platform/src/lib/site-profile-facts";
import { assignLabelsToImages, parseImagePlacements } from "../apps/platform/src/lib/pdf-layout";

let root: string;
const slug = "demo-industrial";
const input = CreateSiteFromDossierInputSchema.parse({
  slug, brand_en: "Demo", brand_zh: "测试企业", legal_name: "Demo Inc", domain: "https://facts.example",
  locales: ["en", "zh"], default_locale: "en", contact_email: "demo@example.org", contact_phone: "10000",
  address_en: "Sample", address_zh: "示例地址", initial_product_name_en: "Station", initial_product_name_zh: "工作站",
  initial_product_sku: "sku-01", initial_specs_markdown: "|Power|10|kW|\n|Weight|150|kg|",
});
const ctx = (s: string) => ({ params: Promise.resolve({ slug: s }) });
/** 构造带会话令牌的接口请求。 */
function req(path: string, token?: string, body?: unknown) {
  return new Request("http://localhost/api/admin/sites/" + path, {
    method: body === undefined ? "GET" : "POST",
    headers: { ...(token ? { authorization: "Bearer " + token } : {}), "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }) as never;
}
const json = async (res: Response) => (await res.json()).data;
const dossierDir = () => join(root, "workspaces", slug, "dossier");
const dossierOf = () => EnterpriseDossierSchema.parse(JSON.parse(readFileSync(join(dossierDir(), "dossier.json"), "utf8")));

/** 只含 SOF0 帧头与填充字节的最小 JPEG，足以通过尺寸与体积检查。 */
function fakeJpeg(width: number, height: number, fill: number) {
  const sof = Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 255, width >> 8, width & 255, 0x03,
    0x01, 0x11, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01]);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), sof, Buffer.alloc(8 * 1024, fill), Buffer.from([0xff, 0xd9])]);
}

/** 两页、每页一张 DCT 图片的 PDF，没有文字层。 */
function fakePdf(images: Buffer[]) {
  const parts: Buffer[] = [Buffer.from("%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n")];
  const kids = images.map((_, i) => `${3 + i} 0 R`).join(" ");
  parts.push(Buffer.from(`2 0 obj << /Type /Pages /Kids [${kids}] /Count ${images.length} >> endobj\n`));
  images.forEach((_, i) => parts.push(Buffer.from(
    `${3 + i} 0 obj << /Type /Page /Parent 2 0 R /Resources << /XObject << /Im${i} ${3 + images.length + i} 0 R >> >> >> endobj\n`)));
  images.forEach((img, i) => {
    parts.push(Buffer.from(`${3 + images.length + i} 0 obj << /Type /XObject /Subtype /Image /Width 600 /Height 400 /Filter /DCTDecode /Length ${img.length} >>\nstream\n`));
    parts.push(img, Buffer.from("\nendstream\nendobj\n"));
  });
  parts.push(Buffer.from("%%EOF\n"));
  return Buffer.concat(parts);
}

/** 在已开通站点上登记待补项，模拟资料缺失建站后的状态。 */
function seedGaps(productSlug: string) {
  writeFileSync(join(dossierDir(), "raw", "supplement.json"), JSON.stringify({
    generated_at: "2026-12-01T00:00:00.000Z",
    gaps: [
      { field: "contact.phone", label: "联系电话" },
      { field: `products.${productSlug}.names`, label: "产品名称（SKU-01，网站暂用型号）" },
      { field: `products.${productSlug}.specs`, label: "产品参数（SKU-01，需至少一条带数值与来源的参数）" },
    ],
  }), "utf8");
  writeFileSync(join(dossierDir(), "raw", "supplement.md"), "# 待补充资料\n", "utf8");
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "sf-facts-"));
  mkdirSync(join(root, "workspaces"));
  vi.spyOn(process, "cwd").mockReturnValue(root);
  vi.stubEnv("SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD", "test-local-admin");
  vi.stubEnv("SITEFORGE_BOOTSTRAP_TENANT_PASSWORD", "test-local-tenant");
  agent.agentSupportsImages.mockReturnValue(false);
  agent.runAgentTask.mockReset();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

describe("画像资料完整度与补充事实", () => {
  it("完整度按档案与待补项计算；租户可读画像，但读图与保存接口返回 403", async () => {
    await createAndProvisionSite(input);
    const product = dossierOf().products[0];
    seedGaps(product.slug);
    const admin = authenticateAccount("admin", "test-local-admin").access_token;
    const operator = authenticateAccount("demo_operator", "test-local-tenant").access_token;

    const profile = await json(await getProfile(req(slug + "/profile", operator), ctx(slug)));
    const item = (key: string) => profile.completeness.items.find((i: { key: string }) => i.key === key);
    expect(item("company")).toMatchObject({ done: 4, total: 4 });
    expect(item("product_names")).toMatchObject({ done: 0, total: 1 });
    expect(item("product_specs")).toMatchObject({ done: 1, total: 1 });
    expect(profile.products[0]).toMatchObject({ slug: product.slug, name_pending: true, specs: 2 });
    expect(profile.completeness.score).toBeGreaterThan(0);
    expect(profile.completeness.score).toBeLessThan(100);

    expect((await getSuggestions(req(slug + "/profile/suggestions", operator), ctx(slug))).status).toBe(403);
    expect((await postSuggestions(req(slug + "/profile/suggestions", operator, {}), ctx(slug))).status).toBe(403);
    const body = { company: { phone: { value: "+86 595 0000 0000", source: "brochure.pdf#p29" } } };
    expect((await postFacts(req(slug + "/profile/facts", operator, body), ctx(slug))).status).toBe(403);
    expect(dossierOf().contact.phone).toBe("10000");
    expect(await json(await getSuggestions(req(slug + "/profile/suggestions", admin), ctx(slug)))).toBeNull();
  });

  it("保存后写入档案、备份旧版、移除已补项、分数上升，并区分 AI 确认与手工填写", async () => {
    await createAndProvisionSite(input);
    const product = dossierOf().products[0];
    seedGaps(product.slug);
    const admin = authenticateAccount("admin", "test-local-admin").access_token;
    const before = await json(await getProfile(req(slug + "/profile", admin), ctx(slug)));

    const mediaDir = join(dossierDir(), "raw", "media");
    mkdirSync(mediaDir, { recursive: true });
    writeFileSync(join(mediaDir, "profile-p2-abcd1234.jpg"), fakeJpeg(800, 400, 0x33));
    const name = { zh: "白色足球衣", en: "White soccer jersey", source: "brochure.pdf#p2" };
    const attributes = [{ key: "color", zh: "白色", en: "White", source: "brochure.pdf#p2" }];
    mkdirSync(join(dossierDir(), "artifacts"), { recursive: true });
    writeFileSync(join(dossierDir(), "artifacts", "profile-suggestions.json"), JSON.stringify({
      slug, generated_at: new Date().toISOString(), actor: "admin", engine: "codex-cli", run_ids: ["r1"], calls: 2,
      company: {}, products: [{ slug: product.slug, sku: "SKU-01", name, attributes }], warnings: [],
    }), "utf8");

    const res = await postFacts(req(slug + "/profile/facts", admin, {
      company: { phone: { value: "+86 595 0000 0000", source: "brochure.pdf#p29" } },
      products: [{
        slug: product.slug, name, attributes,
        photo: { path: "/media/profile-p2-abcd1234.jpg", source: "brochure.pdf#p2" },
        specs: [{ label_zh: "克重", label_en: "Fabric weight", value: "180", unit: "g/m²", source: "spec.pdf#p3" }],
      }],
    }), ctx(slug));
    expect(res.status).toBe(200);
    const result = await json(res);
    expect(result).toMatchObject({ saved_fields: 5, removed_gaps: 3 });
    expect(existsSync(join(dossierDir(), "artifacts", result.backup_file))).toBe(true);

    const saved = dossierOf();
    const p = saved.products[0];
    expect(saved.contact.phone).toBe("+86 595 0000 0000");
    expect(p.names).toEqual({ en: "White soccer jersey", zh: "白色足球衣" });
    expect(p.attributes).toContainEqual(expect.objectContaining({ key: "color", value: { en: "White", zh: "白色" }, verifiedSource: "brochure.pdf#p2" }));
    expect(p.mediaAssets[0]).toMatchObject({ path: "/media/profile-p2-abcd1234.jpg", width: 800, height: 400 });
    expect(p.specs.at(-1)).toMatchObject({ key: "fabric-weight", value: "180", unit: "g/m²", verifiedSource: "spec.pdf#p3" });

    const after = await json(await getProfile(req(slug + "/profile", admin), ctx(slug)));
    expect(after.pending_facts).toEqual([]);
    expect(after.completeness.score).toBeGreaterThan(before.completeness.score);

    const log = JSON.parse(readFileSync(join(dossierDir(), "artifacts", "profile-facts-log.json"), "utf8"));
    const origins = Object.fromEntries(log[0].fields.map((f: { target: string; origin: string }) => [f.target, f.origin]));
    expect(origins[`products.${product.slug}.names`]).toBe("ai");
    expect(origins[`products.${product.slug}.attributes.color`]).toBe("ai");
    expect(origins["contact.phone"]).toBe("manual");
  });

  it("缺来源、邮箱格式错误、未知产品与不存在的图片都拒绝写入", async () => {
    await createAndProvisionSite(input);
    const admin = authenticateAccount("admin", "test-local-admin").access_token;
    const original = readFileSync(join(dossierDir(), "dossier.json"), "utf8");
    const slugOf = dossierOf().products[0].slug;
    const bad = [
      { company: { legal_name: { value: "X Co., Ltd.", source: "" } } },
      { company: { email: { value: "not-an-email", source: "a.pdf#p1" } } },
      { products: [{ slug: "missing-product", name: { zh: "甲", en: "A", source: "a.pdf#p1" } }] },
      { products: [{ slug: slugOf, photo: { path: "/media/nope.jpg", source: "a.pdf#p1" } }] },
      { products: [{ slug: slugOf, specs: [{ label_zh: "重", label_en: "Weight", value: "heavy", source: "a.pdf#p1" }] }] },
      {},
    ];
    for (const body of bad) {
      expect((await postFacts(req(slug + "/profile/facts", admin, body), ctx(slug))).status).toBe(400);
    }
    expect(readFileSync(join(dossierDir(), "dossier.json"), "utf8")).toBe(original);
  });

  it("读图提取：附带原件页面图片，只保留来源可核对的建议，单款图落到站点媒体目录", async () => {
    await createAndProvisionSite(input);
    const product = dossierOf().products[0];
    const materials = join(dossierDir(), "raw", "materials");
    mkdirSync(materials, { recursive: true });
    writeFileSync(join(materials, "brochure.pdf"), fakePdf([fakeJpeg(600, 400, 0x11), fakeJpeg(600, 400, 0x22)]));
    const admin = authenticateAccount("admin", "test-local-admin").access_token;

    expect((await postSuggestions(req(slug + "/profile/suggestions", admin, {}), ctx(slug))).status).toBe(503);
    expect(agent.runAgentTask).not.toHaveBeenCalled();

    agent.agentSupportsImages.mockReturnValue(true);
    agent.runAgentTask.mockImplementation(async (prompt: string) => ({
      engine: "codex-cli",
      runId: "run-" + agent.runAgentTask.mock.calls.length,
      text: prompt.includes("公司法定全称")
        ? JSON.stringify({ legal_name: { value: "Demo Trading Co., Ltd.", image: 1 }, email: { value: "not-an-email", image: 1 }, phone: { value: "", image: 0 } })
        : JSON.stringify({ products: [
          { sku: product.sku, image: 1, solo: true, name_zh: "工作站主机", name_en: "Workstation unit", attributes: [{ key: "color", zh: "灰色", en: "Grey" }] },
          { sku: "NOT-IN-DOSSIER", image: 2, solo: true, name_zh: "甲", name_en: "A", attributes: [] },
        ] }),
    }));
    const res = await postSuggestions(req(slug + "/profile/suggestions", admin, {}), ctx(slug));
    expect(res.status).toBe(200);
    const s = await json(res);
    expect(agent.runAgentTask).toHaveBeenCalledTimes(2);
    for (const call of agent.runAgentTask.mock.calls) {
      expect(call[3].length).toBeGreaterThan(0);
      expect(call[3][0]).toMatchObject({ ext: ".jpg" });
    }
    expect(s.calls).toBe(2);
    expect(s.company.legal_name).toEqual({ value: "Demo Trading Co., Ltd.", source: "brochure.pdf#p2" });
    expect(s.company.email).toBeUndefined();
    expect(s.products).toHaveLength(1);
    expect(s.products[0]).toMatchObject({
      slug: product.slug,
      name: { zh: "工作站主机", en: "Workstation unit", source: "brochure.pdf#p1" },
      photo: { source: "brochure.pdf#p1", width: 600, height: 400 },
    });
    expect(s.warnings.join("")).toContain("已丢弃");
    const file = s.products[0].photo.path.replace("/media/", "");
    expect(readdirSync(join(dossierDir(), "raw", "media"))).toContain(file);
    expect(dossierOf().legalName).toBe("Demo Inc");
    expect(await json(await getSuggestions(req(slug + "/profile/suggestions", admin), ctx(slug)))).toMatchObject({ calls: 2 });
  });

  it("同一张图被两款引用时不作为单款产品图", async () => {
    await createAndProvisionSite(input);
    const dossier = dossierOf();
    const second = { ...dossier.products[0], slug: "sku-02", sku: "SKU-02" };
    writeFileSync(join(dossierDir(), "dossier.json"), JSON.stringify({ ...dossier, products: [...dossier.products, second] }), "utf8");
    const materials = join(dossierDir(), "raw", "materials");
    mkdirSync(materials, { recursive: true });
    writeFileSync(join(materials, "brochure.pdf"), fakePdf([fakeJpeg(600, 400, 0x44)]));
    agent.agentSupportsImages.mockReturnValue(true);
    agent.runAgentTask.mockImplementation(async (prompt: string) => ({
      engine: "codex-cli", runId: "r",
      text: prompt.includes("公司法定全称")
        ? JSON.stringify({ legal_name: { value: "", image: 0 }, email: { value: "", image: 0 }, phone: { value: "", image: 0 } })
        : JSON.stringify({ products: [dossier.products[0].sku, "SKU-02"].map((sku) => ({ sku, image: 1, solo: true, name_zh: "甲", name_en: "A", attributes: [] })) }),
    }));
    const admin = authenticateAccount("admin", "test-local-admin").access_token;
    const s = await json(await postSuggestions(req(slug + "/profile/suggestions", admin, {}), ctx(slug)));
    expect(s.products).toHaveLength(2);
    expect(s.products.every((p: { photo?: unknown }) => !p.photo)).toBe(true);
  });
});

describe("读图选页与 AGY 图片附件", () => {
  const image = (doc: string, page: number, size = 1000) => ({
    sha256: `${doc}-${page}-${size}`, ext: ".jpg" as const, width: size, height: 600, buffer: Buffer.alloc(1), sourceDoc: doc, page, label: `${doc}#p${page}`,
  });

  it("公司信息优先联系方式页；产品优先文字层印有款号的页，再按产品关键词页补足", () => {
    const material = {
      texts: [{ doc: "a.pdf", pageCount: 5, pages: new Map([[1, "封面"], [2, "产品预览 系列"], [3, "HY001 HY002"], [4, "工厂"], [5, "联系方式"]]) }],
      images: [image("a.pdf", 1), image("a.pdf", 2), image("a.pdf", 3), image("a.pdf", 4), image("a.pdf", 5)],
    };
    expect(pickCompanyImages(material).map((i) => i.page)).toEqual([5, 4, 1]);
    expect(pickProductImages(material, ["HY001"]).map((i) => i.page)).toEqual([3, 2]);
  });

  it("整页渲染联系页以保留转曲邮箱，避免把背景图当成完整页面或污染商品图", async () => {
    const material = {
      texts: [{ doc: "book.pdf", pageCount: 5, pages: new Map([[2, "产品"], [4, "联系方式 service@example.com"], [5, "联系方式"]]) }],
      images: [image("book.pdf", 2), image("book.pdf", 5)],
    };
    const warnings: string[] = [];
    const render = vi.fn(async () => ({ buffer: Buffer.from("contact"), width: 2048, height: 1152 }));
    const selected = await selectCompanyEvidence("folder", material, warnings, undefined, render);
    expect(render).toHaveBeenCalledTimes(1);
    expect(render).toHaveBeenCalledWith(join("folder", "book.pdf"), 5, undefined);
    expect(selected[0]).toMatchObject({ label: "book.pdf#p5", width: 2048, ext: ".png" });
    expect(selected.filter(p => p.page === 5)).toHaveLength(1);
    expect(material.images[1].ext).toBe(".jpg");
    expect(warnings).toHaveLength(0);
    const original = await selectCompanyEvidence("folder", material, warnings, undefined, async () => { throw new Error(); });
    expect(original).toEqual(pickCompanyImages(material));
    expect(warnings[0]).toContain("book.pdf#p5");
    const aborted = AbortSignal.abort();
    await expect(selectCompanyEvidence("folder", material, [], aborted, render)).rejects.toThrow();
  });

  it("buildAgyArgs 通过 --add-dir 隔离挂载图片目录，保持只读 plan 沙箱并禁用斜杠命令", () => {
    const args = buildAgyArgs(
      { effort: "low", taskMs: 180_000, noServer: false },
      { prompt: "inspect images", addDirs: ["/tmp/siteforge-agy-img/images"] },
    );
    expect(args.filter((a) => a === "--add-dir")).toHaveLength(1);
    expect(args.slice(args.indexOf("--add-dir"), args.indexOf("--add-dir") + 2)).toEqual([
      "--add-dir",
      "/tmp/siteforge-agy-img/images",
    ]);
    expect(args[args.indexOf("--mode") + 1]).toBe("plan");
    expect(args[args.indexOf("--model") + 1]).toBe(DEFAULT_AGY_MODEL);
    expect(args[args.indexOf("--effort") + 1]).toBe("low");
    expect(args).toContain("--sandbox");
    expect(args).toContain("--disable-slash-commands");
    expect(args[args.indexOf("--output-format") + 1]).toBe("json");
    expect(args.slice(-2)).toEqual(["--print", "inspect images"]);
  });
});

/** 带文字层与 xref 的 PDF：每张图上方用 Helvetica 写一个款号，图片本身不含款号。 */
function labeledPdf(items: Array<{ sku: string; image: Buffer }>) {
  const draw = items.map((item, i) => {
    const y = 600 - i * 250;
    return `q 300 0 0 200 50 ${y} cm /Im${i} Do Q BT /F1 12 Tf 150 ${y + 180} Td (${item.sku}) Tj ET`;
  }).join("\n");
  const xobjects = items.map((_, i) => `/Im${i} ${6 + i} 0 R`).join(" ");
  const objects: Buffer[] = [
    Buffer.from("<< /Type /Catalog /Pages 2 0 R >>"),
    Buffer.from("<< /Type /Pages /Kids [3 0 R] /Count 1 >>"),
    Buffer.from(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 850] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> /XObject << ${xobjects} >> >> >>`),
    Buffer.from(`<< /Length ${Buffer.byteLength(draw)} >>\nstream\n${draw}\nendstream`),
    Buffer.from("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"),
    ...items.map((item) => Buffer.concat([
      Buffer.from(`<< /Type /XObject /Subtype /Image /Width 600 /Height 400 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${item.image.length} >>\nstream\n`),
      item.image,
      Buffer.from("\nendstream"),
    ])),
  ];
  const parts: Buffer[] = [Buffer.from("%PDF-1.4\n")];
  const offsets: number[] = [];
  let size = parts[0].length;
  objects.forEach((body, i) => {
    const chunk = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), body, Buffer.from("\nendobj\n")]);
    offsets.push(size);
    parts.push(chunk);
    size += chunk.length;
  });
  const xref = ["xref", `0 ${objects.length + 1}`, "0000000000 65535 f ", ...offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n `)].join("\n");
  parts.push(Buffer.from(`${xref}\ntrailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${size}\n%%EOF\n`));
  return Buffer.concat(parts);
}
describe("按 PDF 排版确定款号所属的图", () => {
  it("内容流解析跟踪 q/Q 与 cm，跳过字符串里的 Do", () => {
    const content = "q 2 0 0 2 10 10 cm q 100 0 0 50 0 0 cm /ImA Do Q (fake /ImB Do) Tj Q\nq 10 0 0 10 300 300 cm /ImC Do Q";
    expect(parseImagePlacements(content)).toEqual([
      { name: "ImA", rect: [10, 10, 210, 110] },
      { name: "ImC", rect: [300, 300, 310, 310] },
    ]);
  });

  it("两图重叠时用排除法确定；无法唯一确定的标注不分配", () => {
    const images = [
      { id: "upper", rect: [470.9, 435.5, 814, 593.7] as [number, number, number, number] },
      { id: "lower", rect: [470.9, 320.7, 815.2, 479.9] as [number, number, number, number] },
    ];
    const labels = [{ text: "HY30307", x: 634.7, y: 444.8 }, { text: "HY30206", x: 634.7, y: 572.8 }];
    expect(Object.fromEntries(assignLabelsToImages(labels, images))).toEqual({ upper: "HY30206", lower: "HY30307" });
    expect(assignLabelsToImages([{ text: "HY30307", x: 634.7, y: 444.8 }], images).size).toBe(0);
  });

  it("读图时把版面标注的款号告诉模型，模型给出不符的款号被丢弃；只重读产品时沿用上次公司建议且只调用 1 次", async () => {
    await createAndProvisionSite(input);
    const dossier = dossierOf();
    const second = { ...dossier.products[0], slug: "sku-02", sku: "SKU-02" };
    writeFileSync(join(dossierDir(), "dossier.json"), JSON.stringify({ ...dossier, products: [...dossier.products, second] }), "utf8");
    const firstSku = dossier.products[0].sku!;
    const materials = join(dossierDir(), "raw", "materials");
    mkdirSync(materials, { recursive: true });
    writeFileSync(join(materials, "catalog.pdf"), labeledPdf([
      { sku: firstSku, image: fakeJpeg(600, 400, 0x51) },
      { sku: "SKU-02", image: fakeJpeg(600, 400, 0x52) },
    ]));
    mkdirSync(join(dossierDir(), "artifacts"), { recursive: true });
    const previousCompany = { legal_name: { value: "Demo Trading Co., Ltd.", source: "catalog.pdf#p1" } };
    writeFileSync(join(dossierDir(), "artifacts", "profile-suggestions.json"), JSON.stringify({
      slug, generated_at: new Date().toISOString(), actor: "admin", engine: "codex-cli", run_ids: ["r0"], calls: 2,
      company: previousCompany, products: [], warnings: [],
    }), "utf8");
    agent.agentSupportsImages.mockReturnValue(true);
    agent.runAgentTask.mockImplementation(async () => ({
      engine: "codex-cli", runId: "r1",
      text: JSON.stringify({ products: [
        { sku: firstSku, image: 1, solo: false, name_zh: "灰色夹克", name_en: "Grey jacket", attributes: [{ key: "color", zh: "灰色", en: "Grey" }] },
        { sku: firstSku, image: 2, solo: true, name_zh: "错配", name_en: "Mismatch", attributes: [] },
      ] }),
    }));
    const admin = authenticateAccount("admin", "test-local-admin").access_token;
    expect((await postSuggestions(req(slug + "/profile/suggestions", admin, { scope: "everything" }), ctx(slug))).status).toBe(400);
    const s = await json(await postSuggestions(req(slug + "/profile/suggestions", admin, { scope: "products" }), ctx(slug)));

    expect(agent.runAgentTask).toHaveBeenCalledTimes(1);
    const prompt = agent.runAgentTask.mock.calls[0][0] as string;
    expect(prompt).toContain(`图1 = catalog.pdf#p1（版面标注款号：${firstSku}）`);
    expect(prompt).toContain("图2 = catalog.pdf#p1（版面标注款号：SKU-02）");
    expect(s).toMatchObject({ calls: 1, scope: "products", company: previousCompany });
    expect(s.products).toHaveLength(1);
    expect(s.products[0]).toMatchObject({ sku: firstSku, name: { zh: "灰色夹克", source: "catalog.pdf#p1" }, photo: { source: "catalog.pdf#p1" } });
    expect(s.warnings.join("")).toContain("与版面标注不符");
  });
});
