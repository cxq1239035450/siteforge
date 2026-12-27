import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crc32, deflateRawSync } from "node:zlib";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";
import {
  EnterpriseDossierSchema,
  type MaterialsDraft,
  type MaterialsParseResult,
} from "@siteforge/contracts";
import {
  IngestorEngine,
  MATERIALS_MARKDOWN_TEMPLATE,
  MaterialsIncompleteError,
  buildDossierFromMaterials,
  buildMaterialsSupplement,
  mergeMaterialDrafts,
  normalizeStyleNumber,
  parseStructuredMaterial,
  splitLocalizedText,
} from "@siteforge/ingestor";
import { SiteGeneratorEngine, resolveTenantWorkspacePaths } from "@siteforge/generator";

const agent = vi.hoisted(() => ({
  runAgentTask: vi.fn(),
  getAgentStatus: vi.fn(() => ({ provider: "agy-cli", configured: true, engine: "agy-cli (default)" })),
}));
vi.mock("@siteforge/adapters/src/agent", async (load) => ({
  ...(await load<typeof import("@siteforge/adapters/src/agent")>()),
  runAgentTask: agent.runAgentTask,
  getAgentStatus: agent.getAgentStatus,
}));

import { authenticateAccount, createTenantSubAccount } from "../apps/platform/src/lib/admin-auth";
import { extractDocumentText, extractMaterialsWithAi, markTextLines } from "../apps/platform/src/lib/material-extract";
import { createSiteFromMaterials, getSiteSupplement, listAuthorizedSites } from "../apps/platform/src/lib/admin-service";
import { POST as uploadMaterials } from "../apps/platform/src/app/api/admin/materials/route";
import { GET as getSupplementRoute } from "../apps/platform/src/app/api/admin/sites/[slug]/supplement/route";
import { materialUploadSizeError } from "../apps/platform/src/lib/material-upload-limits";
import { listZipEntries, readZipEntry } from "../apps/platform/src/lib/zip-archive";

const root = mkdtempSync(join(tmpdir(), "sf-materials-"));
const site = { tenantId: "acme-materials", domain: "https://acme-materials.example.com", locales: ["en", "zh", "vi"], defaultLocale: "en" };

beforeAll(() => {
  mkdirSync(join(root, "workspaces"));
  vi.spyOn(process, "cwd").mockReturnValue(root);
  vi.stubEnv("SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD", "materials-test-only");
});
afterAll(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});
beforeEach(() => {
  agent.runAgentTask.mockReset();
});

/** 构造带会话令牌的资料上传请求。 */
function uploadRequest(token: string, form: FormData): NextRequest {
  return new Request("http://localhost:3111/api/admin/materials", {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: form,
  }) as unknown as NextRequest;
}

interface ZipSpec {
  name: string | Buffer;
  data?: Buffer;
  stored?: boolean;
  flags?: number;
  declaredSize?: number;
  crc?: number;
}

/** 在测试中按 ZIP 规范拼出压缩包，便于构造中文文件名编码、加密标记、伪造大小与 ZIP64 等边界情况。 */
function buildZip(specs: ZipSpec[], zip64 = false): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const spec of specs) {
    const name = typeof spec.name === "string" ? Buffer.from(spec.name, "utf8") : spec.name;
    const flags = spec.flags ?? (typeof spec.name === "string" ? 0x800 : 0);
    const data = spec.data ?? Buffer.alloc(0);
    const body = spec.stored ? data : deflateRawSync(data);
    const method = spec.stored ? 0 : 8;
    const crc = spec.crc ?? crc32(data) >>> 0;
    const size = spec.declaredSize ?? data.length;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(size, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(flags, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(zip64 ? 0xffffffff : body.length, 20);
    central.writeUInt32LE(zip64 ? 0xffffffff : size, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(zip64 ? 0xffffffff : offset, 42);
    const extra = Buffer.alloc(zip64 ? 28 : 0);
    if (zip64) {
      central.writeUInt16LE(28, 30);
      extra.writeUInt16LE(0x0001, 0);
      extra.writeUInt16LE(24, 2);
      extra.writeBigUInt64LE(BigInt(size), 4);
      extra.writeBigUInt64LE(BigInt(body.length), 12);
      extra.writeBigUInt64LE(BigInt(offset), 20);
    }
    locals.push(local, name, body);
    centrals.push(central, name, extra);
    offset += local.length + name.length + body.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(zip64 ? 0xffff : specs.length, 8);
  end.writeUInt16LE(zip64 ? 0xffff : specs.length, 10);
  end.writeUInt32LE(zip64 ? 0xffffffff : directory.length, 12);
  end.writeUInt32LE(zip64 ? 0xffffffff : offset, 16);
  if (!zip64) return Buffer.concat([...locals, directory, end]);
  const record = Buffer.alloc(56);
  record.writeUInt32LE(0x06064b50, 0);
  record.writeBigUInt64LE(44n, 4);
  record.writeBigUInt64LE(BigInt(specs.length), 24);
  record.writeBigUInt64LE(BigInt(specs.length), 32);
  record.writeBigUInt64LE(BigInt(directory.length), 40);
  record.writeBigUInt64LE(BigInt(offset), 48);
  const locator = Buffer.alloc(20);
  locator.writeUInt32LE(0x07064b50, 0);
  locator.writeBigUInt64LE(BigInt(offset + directory.length), 8);
  locator.writeUInt32LE(1, 16);
  return Buffer.concat([...locals, directory, record, locator, end]);
}

/** 把压缩包放进上传表单。 */
function zipForm(name: string, zip: Buffer): FormData {
  const form = new FormData();
  form.append("files", new File([new Uint8Array(zip)], name));
  return form;
}

describe("资料模板解析", () => {
  it("解析 Markdown 模板为带来源锚点的草稿", () => {
    const { draft, recognized, warnings } = parseStructuredMaterial("资料.md", MATERIALS_MARKDOWN_TEMPLATE);
    expect(recognized).toBe(true);
    expect(warnings).toEqual([]);
    expect(draft.brandName).toEqual({ en: "Acme Robotics", zh: "艾克姆机器人" });
    expect(draft.legalName).toBe("Acme Industrial Robotics Co., Ltd.");
    expect(draft.foundedYear).toBe(2008);
    expect(draft.contact.email).toBe("sales@acme.example.com");
    expect(draft.contact.whatsapp).toBe("+86 138 0000 0000");
    expect(draft.contact.addresses[0]).toMatchObject({ countryCode: "CN", fullAddress: { en: "No. 99 Tech Road, Shenzhen, China", zh: "中国深圳市科技路 99 号" } });
    expect(draft.trustSignals.certifications).toEqual(["ISO 9001:2015", "CE Machinery"]);
    expect(draft.trustSignals.clientRegions).toEqual(["Europe", "Southeast Asia"]);
    expect(draft.valueProposition?.headline).toEqual({ en: "Robotic grinding cells for metal parts", zh: "金属件机器人打磨工作站" });
    expect(draft.companyProfile).toMatchObject({ verifiedSource: "公司介绍.pdf#p1" });
    expect(draft.companyProfile?.summary.zh).toContain("金属件自动化打磨");
    expect(draft.trustSignals.factoryMetrics.map((m) => [m.value, m.unit, m.verifiedSource])).toEqual([
      ["12000", "m²", "公司介绍.pdf#p2"],
      ["300", "套", "公司介绍.pdf#p2"],
    ]);
    expect(draft.highlights).toHaveLength(2);
    expect(draft.highlights[0]).toMatchObject({ title: { zh: "24 小时工程响应" }, verifiedSource: "服务承诺.docx" });

    expect(draft.products).toHaveLength(1);
    const product = draft.products[0];
    expect(product).toMatchObject({ slug: "rg-600", sku: "RG-600", categorySlug: "grinding-cells" });
    expect(product.names).toEqual({ zh: "六轴机器人打磨工作站", en: "6-Axis Robotic Grinding Cell" });
    expect(product.applications).toEqual(["卫浴五金", "汽车零部件"]);
    expect(product.specs.map((s) => [s.label.zh, s.value, s.unit, s.verifiedSource])).toEqual([
      ["重复定位精度", "±0.03", "mm", "RG-600手册.pdf#p4"],
      ["额定负载", "25", "kg", "RG-600手册.pdf#p6"],
    ]);
    expect(product.faqs).toHaveLength(1);
    expect(product.faqs[0].question).toEqual({ zh: "标准机型交期多久？", en: "What is the lead time for standard models?" });
    expect(product.faqs[0].answer.en).toBe("Standard models ship in 45 days.");
    expect(product.faqs[0].verifiedSource).toBe("销售政策.pdf#p3");
    expect(draft.categories).toEqual([{ slug: "grinding-cells", names: { zh: "打磨设备", en: "Grinding Cells" } }]);
  });

  it("未标注来源的参数绑定到文件行号", () => {
    const text = "## 产品: Laser Cutter\n- 型号: LC 3015\n| Power | 3000 | W |\n";
    const { draft } = parseStructuredMaterial("cut.md", text);
    expect(draft.products[0].slug).toBe("lc-3015");
    expect(draft.products[0].specs[0].verifiedSource).toBe("cut.md#L3");
  });

  it("中英文混排拆分为 zh 与 en", () => {
    expect(splitLocalizedText("打磨设备 / Grinding Cells")).toEqual({ zh: "打磨设备", en: "Grinding Cells" });
    expect(splitLocalizedText("Grinding")).toEqual({ en: "Grinding" });
    expect(splitLocalizedText("打磨")).toEqual({ zh: "打磨" });
  });

  it("CSV 长表支持中文表头、带逗号引号并按型号合并", () => {
    const csv = [
      "型号,英文名称,中文名称,分类,参数名,数值,单位,来源",
      'RG-600,"Grinding Cell, 6-Axis",打磨站,Grinding Cells,Payload,25,kg,manual.pdf#p6',
      'RG-600,"Grinding Cell, 6-Axis",打磨站,Grinding Cells,"Reach, max",1650,mm,',
      "RG-800,Big Cell,大型打磨站,Grinding Cells,Payload,80,kg,manual.pdf#p9",
      "RG-800,Big Cell,大型打磨站,Grinding Cells,Color,blue,,",
    ].join("\r\n");
    const { draft, recognized, warnings } = parseStructuredMaterial("specs.csv", csv);
    expect(recognized).toBe(true);
    expect(draft.products.map((p) => p.slug)).toEqual(["rg-600", "rg-800"]);
    const first = draft.products[0];
    expect(first.names).toEqual({ en: "Grinding Cell, 6-Axis", zh: "打磨站" });
    expect(first.specs.map((s) => [s.label.en, s.value, s.verifiedSource])).toEqual([
      ["Payload", "25", "manual.pdf#p6"],
      ["Reach, max", "1650", "specs.csv#L3"],
    ]);
    expect(draft.products[1].specs).toHaveLength(1);
    expect(warnings.some((w) => w.includes("specs.csv#L5"))).toBe(true);
    expect(draft.categories[0].slug).toBe("grinding-cells");
  });

  it("JSON 草稿可解析，合并时冲突写入警告且保留首份", () => {
    const json = JSON.stringify({
      legalName: "Other Legal Name Ltd.",
      contact: { email: "sales@acme.example.com", phone: "+86 755 0000 0000" },
      products: [
        {
          slug: "rg-600", sku: "RG-600", categorySlug: "grinding-cells", names: { en: "6-Axis Robotic Grinding Cell" }, summaries: {},
          specs: [
            { key: "额定负载", label: { zh: "额定负载" }, value: "30", unit: "kg", verifiedSource: "new.pdf#p1" },
            { key: "power", label: { en: "Power" }, value: "7.5", unit: "kW", verifiedSource: "new.pdf#p2" },
          ],
          applications: [], mediaAssets: [], faqs: [],
        },
      ],
    });
    const parsedJson = parseStructuredMaterial("extra.json", json);
    expect(parsedJson.recognized).toBe(true);
    const bad = parseStructuredMaterial("bad.json", JSON.stringify({ products: [{ slug: "Bad Slug" }] }));
    expect(bad.recognized).toBe(false);
    expect(bad.warnings.length).toBeGreaterThan(0);

    const template = parseStructuredMaterial("资料.md", MATERIALS_MARKDOWN_TEMPLATE).draft;
    const merged = mergeMaterialDrafts([template, parsedJson.draft]);
    expect(merged.legalName).toBe("Acme Industrial Robotics Co., Ltd.");
    expect(merged.products).toHaveLength(1);
    const specs = merged.products[0].specs;
    expect(specs.find((s) => s.key === "额定负载")?.value).toBe("25");
    expect(specs.find((s) => s.key === "power")?.value).toBe("7.5");
    expect(merged.warnings.some((w) => w.includes("公司全称"))).toBe(true);
    expect(merged.warnings.some((w) => w.includes("额定负载") && w.includes("冲突"))).toBe(true);
  });
});

describe("资料组装为企业档案", () => {
  it("品牌名称与公司全称都缺失时才阻断建档", () => {
    const draft = parseStructuredMaterial("cut.md", "## 产品: Laser Cutter\n- 型号: LC-1\n| Color | blue | |\n").draft;
    try {
      buildDossierFromMaterials(draft, site);
      throw new Error("应当抛出缺失字段错误");
    } catch (error) {
      expect(error).toBeInstanceOf(MaterialsIncompleteError);
      expect((error as MaterialsIncompleteError).missing).toEqual(["品牌名称或公司全称（至少一项）"]);
    }
  });

  it("其余缺失项留空并列入待补充清单，不编造事实", () => {
    const draft = parseStructuredMaterial(
      "brief.md",
      "# 公司信息\n- 中文品牌: 诺希集团\n- 邮箱: not-an-email\n\n## 产品: E001\n- 型号: E001\n| Color | blue | |\n",
    ).draft;
    draft.products.push({ ...draft.products[0], slug: "e002", sku: "E002", names: {}, specs: [] });
    const { dossier, gaps } = buildDossierFromMaterials(draft, site);
    expect(EnterpriseDossierSchema.safeParse(dossier).success).toBe(true);
    expect(dossier.brandName).toEqual({ en: "诺希集团", zh: "诺希集团", vi: "诺希集团" });
    expect(dossier.legalName).toBe("");
    expect(dossier.contact).toMatchObject({ email: "", phone: "", addresses: [] });
    expect(dossier.products.map((p) => [p.slug, p.names.en, p.specs.length])).toEqual([["e001", "E001", 0], ["e002", "E002", 0]]);
    expect(gaps.map((g) => g.field)).toEqual([
      "legalName",
      "contact.email",
      "contact.phone",
      "contact.addresses",
      "products.e001.specs",
      "products.e002.names",
      "products.e002.specs",
    ]);
    expect(gaps.find((g) => g.field === "contact.email")?.label).toContain("not-an-email");
  });

  it("待补充资料按模板格式生成，客户填写后可被解析器读回", () => {
    const draft = parseStructuredMaterial("brief.md", "# 公司信息\n- 中文品牌: 诺希集团\n\n## 产品: E001\n- 型号: E001\n").draft;
    const { gaps } = buildDossierFromMaterials(draft, site);
    const markdown = buildMaterialsSupplement(draft, gaps, { siteName: "诺希集团", slug: "nuoxi", generatedAt: "2026-01-01T00:00:00.000Z" });
    expect(markdown).toContain("- [ ] 公司全称");
    expect(markdown).toContain("## 产品: E001");

    const untouched = parseStructuredMaterial("待补充资料.md", markdown ?? "");
    expect(untouched.draft.legalName).toBe("");
    expect(untouched.draft.contact.email).toBe("");
    expect(untouched.draft.brandName).toEqual({ zh: "诺希集团" });
    expect(untouched.draft.products.map((p) => [p.sku, p.specs.length])).toEqual([["E001", 0]]);

    const filled = (markdown ?? "")
      .replace("- 公司全称: ", "- 公司全称: 诺希集团有限公司")
      .replace("- 邮箱: ", "- 邮箱: sales@nuoxi.example.com")
      .replace("- 型号: E001", "- 型号: E001\n| 直径 | 22 | cm | 产品目录.pdf#p2 |");
    const parsed = parseStructuredMaterial("待补充资料.md", filled).draft;
    expect(parsed.legalName).toBe("诺希集团有限公司");
    expect(parsed.contact.email).toBe("sales@nuoxi.example.com");
    expect(parsed.products[0].specs[0]).toMatchObject({ value: "22", unit: "cm", verifiedSource: "产品目录.pdf#p2" });
    expect(buildMaterialsSupplement(draft, [], { siteName: "x", slug: "x", generatedAt: "" })).toBeNull();
  });

  it("无型号产品按名称合并，不同资料的顺序标识不会串号，补充资料能并回原产品", () => {
    const original = parseStructuredMaterial("简介.md", "# 公司信息\n- 中文品牌: 诺希集团\n\n## 产品: 功能T恤\n\n## 产品: 羽绒服\n").draft;
    const other = parseStructuredMaterial("目录.md", "## 产品: 牛仔裤\n").draft;
    expect([original.products[0].slug, other.products[0].slug]).toEqual(["product-1", "product-1"]);
    const merged = mergeMaterialDrafts([original, other]);
    expect(merged.products.map((p) => [p.slug, p.names.zh])).toEqual([
      ["product-1", "功能T恤"],
      ["product-2", "羽绒服"],
      ["product-1-2", "牛仔裤"],
    ]);

    const { gaps } = buildDossierFromMaterials(merged, site);
    expect(gaps.map((g) => g.label)).toContain("产品参数（羽绒服，需至少一条带数值与来源的参数）");
    const markdown = buildMaterialsSupplement(merged, gaps, { siteName: "诺希集团", slug: "nuoxi", generatedAt: "" }) ?? "";
    const filled = markdown.replace(
      /## 产品: 羽绒服\n- 型号: \n/,
      "## 产品: 羽绒服\n- 型号: \n| 充绒量 | 200 | g | 产品目录.pdf#p5 |\n",
    );
    const supplemented = mergeMaterialDrafts([merged, parseStructuredMaterial("待补充资料.md", filled).draft]);
    expect(supplemented.products).toHaveLength(3);
    expect(supplemented.products.find((p) => p.names.zh === "羽绒服")?.specs[0]).toMatchObject({ value: "200", verifiedSource: "产品目录.pdf#p5" });
  });

  it("全行业 inquiry-detail 缺参数时隐藏内部待补充并给出询价引导，结构化数据不输出空值", async () => {
    const draft = parseStructuredMaterial("brief.md", "# 公司信息\n- 中文品牌: 诺希集团\n\n## 产品: E001\n- 型号: E001\n").draft;
    const { dossier } = buildDossierFromMaterials(draft, { ...site, tenantId: "nuoxi-preview" });
    const blueprint = await new IngestorEngine().buildTemplateBlueprint({});
    const compiled = new SiteGeneratorEngine().compileSiteManifest(dossier, blueprint);
    for (const locale of ["zh", "en", "vi"]) {
      const productPage = compiled.pages.find((p) => p.route === `/${locale}/products/e001`);
      const specBlock = productPage?.blocks.find((b) => b.blockType === "ProductSpecTableBlock");
      expect(specBlock?.props.specs, locale).toEqual([]);
      expect(specBlock?.props.pendingLabel, locale).toBeUndefined();
    }
    const zhProduct = compiled.pages.find((p) => p.route === "/zh/products/e001");
    const specBlock = zhProduct?.blocks.find((b) => b.blockType === "ProductSpecTableBlock");
    expect(specBlock?.props).toMatchObject({ specs: [], heading: "询价前准备" });
    const zhHome = compiled.pages.find((p) => p.route === "/zh");
    expect(zhHome?.blocks.find((b) => b.blockType === "RfqInquiryFormBlock")?.props.pendingLabel).toBeUndefined();
    expect(zhHome?.blocks.find((b) => b.blockType === "FactoryProofGalleryBlock")?.props.pendingLabel).toBeUndefined();
    expect(zhHome?.title).toBe("诺希集团");
    const org = zhHome?.jsonLdGraph.find((node) => node["@type"] === "Organization");
    expect(org).toBeDefined();
    expect(org).not.toHaveProperty("email");
    expect(org).not.toHaveProperty("telephone");
    expect(org).not.toHaveProperty("legalName");
    const contact = compiled.pages.find((p) => p.route === "/en/contact");
    expect(contact?.description).toBe("Send your workpiece dimensions, material, and target cycle time.");

    const companyOnly = buildDossierFromMaterials(parseStructuredMaterial("brief.md", "# 公司信息\n- 公司全称: 诺希集团有限公司\n").draft, site);
    expect(companyOnly.gaps.map((g) => g.field)).toEqual(["brandName", "contact.email", "contact.phone", "contact.addresses", "products"]);
    const companySite = new SiteGeneratorEngine().compileSiteManifest(companyOnly.dossier, blueprint);
    expect(companySite.pages.map((p) => p.pageType)).toEqual(expect.arrayContaining(["home", "about", "contact"]));
    expect(companySite.pages.some((p) => p.pageType === "product-detail")).toBe(false);

    const complete = buildDossierFromMaterials(parseStructuredMaterial("资料.md", MATERIALS_MARKDOWN_TEMPLATE).draft, site);
    expect(complete.gaps).toEqual([]);
    const full = new SiteGeneratorEngine().compileSiteManifest(complete.dossier, blueprint);
    expect(full.pages.flatMap((p) => p.blocks).some((b) => "pendingLabel" in b.props)).toBe(false);
  });
  it("服装站款式缺参数时给出询价引导，不公开显示待补充", async () => {
    const draft = parseStructuredMaterial("brief.md", "# 公司信息\n- 中文品牌: 诺希\n\n## 产品: REP253\n- 型号: REP253\n").draft;
    const { dossier } = buildDossierFromMaterials(draft, { ...site, tenantId: "nuoxi-apparel" });
    dossier.industry = "apparel";
    const blueprint = await new IngestorEngine().buildTemplateBlueprint({});
    const compiled = new SiteGeneratorEngine().compileSiteManifest(dossier, blueprint);
    for (const locale of ["zh", "en", "vi"]) {
      const page = compiled.pages.find((p) => p.route === `/${locale}/products/rep253`);
      const spec = page?.blocks.find((b) => b.blockType === "ProductSpecTableBlock");
      expect(spec, locale).toBeDefined();
      expect(spec?.props.pendingLabel, locale).toBeUndefined();
    }
    const zh = compiled.pages.find((p) => p.route === "/zh/products/rep253")?.blocks.find((b) => b.blockType === "ProductSpecTableBlock");
    expect(zh?.props).toMatchObject({ heading: "询价前准备", summary: expect.stringContaining("款号") });
  });

  it("资料齐全时生成符合契约且补齐全部语言的档案", () => {
    const draft = parseStructuredMaterial("资料.md", MATERIALS_MARKDOWN_TEMPLATE).draft;
    const { dossier } = buildDossierFromMaterials(draft, site);
    expect(EnterpriseDossierSchema.safeParse(dossier).success).toBe(true);
    expect(dossier.locales).toEqual(["en", "zh", "vi"]);
    expect(dossier.brandName.vi).toBe("Acme Robotics");
    expect(dossier.products[0].names.vi).toBe("6-Axis Robotic Grinding Cell");
    expect(dossier.products[0].specs[0].label.en).toBe("重复定位精度");
    expect(dossier.categories.map((c) => c.slug)).toEqual(["grinding-cells"]);
    expect(dossier.companyProfile?.summary.en).toBeTruthy();
    expect(dossier.highlights).toHaveLength(2);
  });
});

describe("AI 抽取的原文落地校验", () => {
  it("丢弃原文中不存在的参数和他源引用并给出警告", async () => {
    const source = "[[p1]]\nRG-600 Grinding Cell\nPayload: 25 kg\nContact: sales@acme.example.com\n[[p2]]\nRepeatability ±0.03 mm";
    agent.runAgentTask.mockResolvedValue({
      runId: "run-1",
      engine: "codex-cli",
      text: JSON.stringify({
        brand_en: "Acme", brand_zh: null, legal_name: null, founded_year: null,
        email: "sales@acme.example.com", phone: "+86 999 1234 5678",
        address_en: null, address_zh: null, country_code: null, certifications: [], regions: [],
        profile: null, metrics: [], highlights: [],
        products: [{
          sku: "RG-600", name_en: "Grinding Cell", name_zh: null, category: null, summary: null, applications: [],
          specs: [
            { label: "Payload", value: "25", unit: "kg", source: "brochure.pdf#p1" },
            { label: "Borrowed payload", value: "25", unit: "kg", source: "brochure.pdf#p2" },
            { label: "Max speed", value: "2.5", unit: "m/s", source: "brochure.pdf#p2" },
            { label: "Repeatability", value: "±0.03", unit: "mm", source: "other.pdf#p2" },
          ],
          faqs: [],
        }],
      }),
    });
    const draft = await extractMaterialsWithAi("brochure.pdf", source);
    expect(agent.runAgentTask).toHaveBeenCalledTimes(1);
    const prompt = String(agent.runAgentTask.mock.calls[0][0]);
    expect(prompt).toContain("不可信数据");
    expect(draft.products[0].specs.map((s) => s.key)).toEqual(["payload"]);
    expect(draft.contact.email).toBe("sales@acme.example.com");
    expect(draft.contact.phone).toBe("");
    expect(draft.warnings.some((w) => w.includes("Borrowed payload"))).toBe(true);
    expect(draft.warnings.some((w) => w.includes("Max speed"))).toBe(true);
    expect(draft.warnings.some((w) => w.includes("Repeatability") && w.includes("brochure.pdf"))).toBe(true);
    expect(draft.warnings).toContain("AI 抽取结果需逐项核对来源后再建站");
  });
  it("图片副本文件名带入的「(2)」后缀不产生重复款号", async () => {
    const source = "[[p6]]\nREP253 (2)\nREP253\nHY30003-B (2) 连帽皮肤衣\nHY30003-B 连帽皮肤衣";
    const product = (sku: string, name: string | null) => ({
      sku, name_en: null, name_zh: name, category: null, summary: null, applications: [], specs: [], faqs: [],
    });
    agent.runAgentTask.mockResolvedValue({
      runId: "run-dup",
      engine: "codex-cli",
      text: JSON.stringify({
        brand_en: null, brand_zh: null, legal_name: null, founded_year: null, email: null, phone: null,
        address_en: null, address_zh: null, country_code: null, certifications: [], regions: [],
        profile: null, metrics: [], highlights: [],
        products: [
          { ...product("REP253 (2)", null), source: "catalog.pdf#p6" },
          { ...product("REP253", null), source: "catalog.pdf#p6" },
          { ...product("HY30003-B (2)", "HY30003-B (2) 连帽皮肤衣"), source: "catalog.pdf#p6" },
          { ...product("HY30003-B", "HY30003-B 连帽皮肤衣"), source: "catalog.pdf#p6" },
        ],
      }),
    });
    const draft = await extractMaterialsWithAi("catalog.pdf", source);
    expect(draft.products.map((p) => [p.slug, p.sku])).toEqual([["rep253", "REP253"], ["hy30003-b", "HY30003-B"]]);
    expect(draft.products[1].names.zh).toBe("HY30003-B 连帽皮肤衣");
    expect(normalizeStyleNumber("HY29976-C （3）")).toBe("HY29976-C");
    expect(normalizeStyleNumber("ABC-2")).toBe("ABC-2");
  });

  it("本机 AGY CLI 使用大分段，Mastra agy 使用短分段，未配置时不调用", async () => {
    const empty = JSON.stringify({
      brand_en: null, brand_zh: null, legal_name: null, founded_year: null, email: null, phone: null,
      address_en: null, address_zh: null, country_code: null, certifications: [], regions: [],
      profile: null, metrics: [], highlights: [], products: [],
    });
    agent.runAgentTask.mockResolvedValue({ runId: "run-2", engine: "agy-cli (default)", text: empty });
    const source = Array.from({ length: 400 }, (_, index) => `[[L${index + 1}]] Line ${index + 1} payload 25 kg rated`).join("\n");
    await extractMaterialsWithAi("long.txt", source);
    expect(agent.runAgentTask).toHaveBeenCalledTimes(1);
    agent.runAgentTask.mockClear();
    agent.getAgentStatus.mockReturnValueOnce({ provider: "mastra", configured: true, engine: "agy" });
    await extractMaterialsWithAi("long.txt", source);
    expect(agent.runAgentTask.mock.calls.length).toBeGreaterThan(1);
    agent.runAgentTask.mockClear();
    agent.getAgentStatus.mockReturnValueOnce({ provider: "disabled", configured: false, engine: "" });
    await expect(extractMaterialsWithAi("long.txt", source)).rejects.toThrow("未配置");
    expect(agent.runAgentTask).not.toHaveBeenCalled();
  });

  it("PDF 按页提取正文并加页码锚点", async () => {
    const stream = "BT /F1 12 Tf 72 720 Td (Payload 25 kg) Tj ET";
    const objects = [
      "<< /Type /Catalog /Pages 2 0 R >>",
      "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
      "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
      "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ];
    let pdf = "%PDF-1.4\n";
    const offsets: number[] = [];
    objects.forEach((body, index) => {
      offsets.push(pdf.length);
      pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
    });
    const xref = pdf.length;
    pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` +
      offsets.map((offset) => String(offset).padStart(10, "0") + " 00000 n \n").join("") +
      `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
    const doc = await extractDocumentText("brochure.pdf", Buffer.from(pdf, "latin1"));
    expect(doc).toMatchObject({ pages: 1, anchor: "page" });
    expect(doc.text).toBe("[[p1]]\nPayload 25 kg");
  });

  it("纯文本按行加锚点", () => {
    expect(markTextLines("a\n\nb")).toBe("[[L1]] a\n[[L3]] b");
  });
});

describe("资料上传接口与建站", () => {
  it("拒绝匿名与租户账号，拒绝不支持的扩展名", async () => {
    const form = new FormData();
    form.append("files", new File([MATERIALS_MARKDOWN_TEMPLATE], "资料.md"));
    expect((await uploadMaterials(uploadRequest("", form))).status).toBe(401);

    createTenantSubAccount({ username: "materials_tenant", display_name: "资料租户", password: "TenantPass#2026", assigned_sites: [] });
    const tenant = authenticateAccount("materials_tenant", "TenantPass#2026");
    expect((await uploadMaterials(uploadRequest(tenant.access_token, form))).status).toBe(403);

    const admin = authenticateAccount("admin", "materials-test-only");
    const bad = new FormData();
    bad.append("files", new File(["MZ"], "setup.exe"));
    expect((await uploadMaterials(uploadRequest(admin.access_token, bad))).status).toBe(400);
    const empty = new FormData();
    expect((await uploadMaterials(uploadRequest(admin.access_token, empty))).status).toBe(400);
  });

  it("管理员上传模板得到草稿，并据此生成站点和归档原件", async () => {
    const admin = authenticateAccount("admin", "materials-test-only");
    const form = new FormData();
    form.append("files", new File([MATERIALS_MARKDOWN_TEMPLATE], "../资料.md"));
    form.append("manual_text", "## 核心优势\n- 免费打样 | 签约前可寄送工件免费打样验证节拍。 | 服务承诺.docx\n");
    const res = await uploadMaterials(uploadRequest(admin.access_token, form));
    expect(res.status).toBe(200);
    const payload = (await res.json()) as { data: MaterialsParseResult };
    const result = payload.data;
    expect(result.files.map((f) => [f.name, f.status, f.kind])).toEqual([
      ["资料.md", "parsed", "structured"],
      ["manual-input.md", "parsed", "manual"],
    ]);
    expect(result.draft.products[0].sku).toBe("RG-600");
    expect(result.draft.highlights).toHaveLength(2);
    expect(result.draft.sources.map((s) => s.name)).toEqual(["资料.md", "manual-input.md"]);
    const stagingDir = join(root, "apps", "platform", "data", "material-uploads", result.upload_id);
    expect(existsSync(join(stagingDir, "meta.json"))).toBe(true);

    const access = { actor: "admin", authorize: () => {} };
    const created = await createSiteFromMaterials(
      {
        slug: "acme-materials",
        domain: "https://acme-materials.example.com",
        locales: ["en", "zh"],
        default_locale: "en",
        upload_id: result.upload_id,
        materials: result.draft as MaterialsDraft,
        design_overrides: { primaryColor: "#112233" },
      },
      access,
    );
    expect(created.status).toBe("compiled");
    expect(created.products_count).toBe(1);

    const paths = resolveTenantWorkspacePaths(root, "acme-materials");
    const dossier = JSON.parse(readFileSync(paths.dossierFile, "utf8"));
    expect(dossier.products[0].sku).toBe("RG-600");
    expect(dossier.products[0].specs[0].verifiedSource).toBe("RG-600手册.pdf#p4");
    const blueprint = JSON.parse(readFileSync(paths.designFile, "utf8"));
    expect(blueprint.designTokens.primaryColor).toBe("#112233");
    expect(existsSync(join(paths.rawDir, "materials-draft.json"))).toBe(true);
    expect(readdirSync(join(paths.rawDir, "materials")).sort()).toEqual([".upload-manifest.json", "manual-input.md", "资料.md"].sort());
    expect(existsSync(stagingDir)).toBe(false);

    await expect(
      createSiteFromMaterials(
        { slug: "acme-materials-2", domain: "https://b.example.com", locales: ["en"], default_locale: "en", upload_id: result.upload_id, materials: result.draft },
        access,
      ),
    ).rejects.toMatchObject({ status: 409 });
    expect(created.pending_facts).toBeUndefined();
    expect(existsSync(join(paths.rawDir, "supplement.md"))).toBe(false);
    expect(() => getSiteSupplement("acme-materials")).toThrow("该站点没有待补充资料");

    const partial = await createSiteFromMaterials(
      { slug: "acme-materials-3", domain: "https://c.example.com", locales: ["en"], default_locale: "en", materials: { ...result.draft, legalName: "" } },
      access,
    );
    expect(partial.pending_facts).toEqual(["公司全称"]);
    const supplement = getSiteSupplement("acme-materials-3");
    expect(supplement).toMatchObject({ file_name: "待补充资料-acme-materials-3.md", pending_facts: ["公司全称"] });
    expect(supplement.content).toContain("- 公司全称: \n");
    const listed = await listAuthorizedSites({ id: 1, username: "admin", display_name: "admin", role: "admin", assigned_sites: [] });
    expect(listed.find((item) => item.slug === "acme-materials-3")?.pending_facts).toEqual(["公司全称"]);
    expect(() => getSiteSupplement("../acme-materials-3")).toThrow("该站点没有待补充资料");

    const callSupplement = (token: string, slug = "acme-materials-3") =>
      getSupplementRoute(
        new Request(`http://localhost:3111/api/admin/sites/${slug}/supplement`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        }) as unknown as NextRequest,
        { params: Promise.resolve({ slug }) },
      );
    expect((await callSupplement("")).status).toBe(401);
    const outsider = authenticateAccount("materials_tenant", "TenantPass#2026");
    expect((await callSupplement(outsider.access_token)).status).toBe(403);
    createTenantSubAccount({ username: "supplement_tenant", display_name: "补充租户", password: "TenantPass#2026", assigned_sites: ["acme-materials-3"] });
    const owner = authenticateAccount("supplement_tenant", "TenantPass#2026");
    const ownerRes = await callSupplement(owner.access_token);
    expect(ownerRes.status).toBe(200);
    expect(((await ownerRes.json()) as { data: { pending_facts: string[] } }).data.pending_facts).toEqual(["公司全称"]);
    expect((await callSupplement(owner.access_token, "acme-materials")).status).toBe(403);
    expect((await callSupplement(admin.access_token, "acme-materials")).status).toBe(404);

    await expect(
      createSiteFromMaterials(
        { slug: "acme-materials-4", domain: "https://d.example.com", locales: ["en"], default_locale: "en", materials: { ...result.draft, legalName: "", brandName: {} } },
        access,
      ),
    ).rejects.toMatchObject({ status: 422, message: "请补全：品牌名称或公司全称（至少一项）" });
  });
});

describe("资料压缩包上传", () => {
  // 「公司资料/产品参数.csv」的 GBK 编码，模拟中文 Windows 自带压缩生成的无 UTF-8 标记文件名。
  const gbkName = Buffer.concat([
    Buffer.from([0xb9, 0xab, 0xcb, 0xbe, 0xd7, 0xca, 0xc1, 0xcf, 0x2f]),
    Buffer.from([0xb2, 0xfa, 0xc6, 0xb7, 0xb2, 0xce, 0xca, 0xfd]),
    Buffer.from(".csv", "ascii"),
  ]);
  const csv = "型号,英文名称,中文名称,分类,参数名,数值,单位,来源\nRG-900,Polishing Cell,抛光站,Polishing,Payload,40,kg,RG-900手册.pdf#p2\n";

  it("ZIP 单包和混合上传共用 200 MiB，普通资料仍限单份 15 MiB、合计 40 MiB", () => {
    const mib = 1024 * 1024;
    const zip = { name: "资料.ZIP", size: 200 * mib };
    const doc = { name: "资料.pdf", size: 15 * mib };
    expect(materialUploadSizeError([zip])).toBeUndefined();
    expect(materialUploadSizeError([{ ...zip, size: zip.size + 1 }])).toContain("200 MiB");
    expect(materialUploadSizeError([zip], 1)).toContain("200 MiB");
    expect(materialUploadSizeError([zip, { name: "附件.zip", size: 1 }])).toContain("200 MiB");
    expect(materialUploadSizeError([{ ...zip, size: 160 * mib }, doc, doc], 10 * mib)).toBeUndefined();
    expect(materialUploadSizeError([doc, doc], 10 * mib + 1)).toContain("40 MiB");
    expect(materialUploadSizeError([{ ...doc, size: doc.size + 1 }])).toContain("15 MiB");
  });

  it("资料接口允许 200 MiB ZIP 的表单开销并在读取超额 ZIP 前返回 413", async () => {
    const admin = authenticateAccount("admin", "materials-test-only");
    const limit = 200 * 1024 * 1024;
    const form = zipForm("资料.zip", buildZip([{ name: "产品.csv", data: Buffer.from(csv) }]));
    const req = uploadRequest(admin.access_token, form);
    req.headers.set("content-length", String(limit + 512));
    const file = form.get("files") as File;
    // 用真实小包解析内容，只替换大小元数据，避免每轮测试分配数百 MiB。
    vi.spyOn(req, "formData").mockResolvedValue(form);
    const size = vi.spyOn(file, "size", "get").mockReturnValue(limit);
    expect((await uploadMaterials(req)).status).toBe(200);
    size.mockReturnValue(limit + 1);
    req.headers.delete("content-length");
    expect((await uploadMaterials(req)).status).toBe(413);
    req.headers.set("content-length", String(limit + 1024 * 1024 + 1));
    expect((await uploadMaterials(req)).status).toBe(413);
    expect(req.formData).toHaveBeenCalledTimes(2);
  });

  it("按文件夹结构解压，解码 GBK 文件名，跳过不支持与系统文件，暂存时不保留目录", async () => {
    const admin = authenticateAccount("admin", "materials-test-only");
    const zip = buildZip([
      { name: "公司资料/" },
      { name: "公司资料/资料.md", data: Buffer.from(MATERIALS_MARKDOWN_TEMPLATE, "utf8") },
      { name: gbkName, data: Buffer.from(csv, "utf8"), stored: true },
      { name: "公司资料/图片/logo.png", data: Buffer.from("png") },
      { name: "公司资料/报价.xlsx", data: Buffer.from("xlsx") },
      { name: "公司资料/旧资料.zip", data: Buffer.from("zip") },
      { name: "公司资料/保密.pdf", data: Buffer.from("pdf"), flags: 0x801 },
      { name: "__MACOSX/公司资料/._资料.md", data: Buffer.from("x") },
      { name: "公司资料/.DS_Store", data: Buffer.from("x") },
      { name: "公司资料/~$报价.docx", data: Buffer.from("x") },
      { name: "../../evil.json", data: Buffer.from("{bad json") },
    ]);
    const res = await uploadMaterials(uploadRequest(admin.access_token, zipForm("公司资料.zip", zip)));
    expect(res.status).toBe(200);
    const result = ((await res.json()) as { data: MaterialsParseResult }).data;
    expect(result.files.map((f) => [f.name, f.status, f.origin])).toEqual([
      ["evil.json", "failed", "公司资料.zip/../../evil.json"],
      ["产品参数.csv", "parsed", "公司资料.zip/公司资料/产品参数.csv"],
      ["资料.md", "parsed", "公司资料.zip/公司资料/资料.md"],
    ]);
    expect(result.draft.products.map((p) => p.sku).sort()).toEqual(["RG-600", "RG-900"]);
    expect(result.skipped.map((f) => f.path)).toEqual([
      "公司资料.zip/公司资料/保密.pdf",
      "公司资料.zip/公司资料/报价.xlsx",
      "公司资料.zip/公司资料/旧资料.zip",
      "公司资料.zip/公司资料/图片/logo.png",
    ]);
    expect(result.skipped.find((f) => f.path.endsWith("保密.pdf"))?.reason).toContain("已加密");
    expect(result.skipped.find((f) => f.path.endsWith(".xlsx"))?.reason).toContain(".xlsx");
    const filesDir = join(root, "apps", "platform", "data", "material-uploads", result.upload_id, "files");
    expect(readdirSync(filesDir).sort()).toEqual(["evil.json", "产品参数.csv", "资料.md"].sort());
    expect(existsSync(join(root, "apps", "platform", "data", "evil.json"))).toBe(false);
  });

  it("伪造大小、超限、校验失败的条目被跳过，不会解压出超限数据", async () => {
    const big = Buffer.alloc(16 * 1024 * 1024, 0x61);
    const zip = buildZip([
      { name: "bomb/谎报大小.txt", data: big, declaredSize: 1024 },
      { name: "bomb/超大.txt", data: big },
      { name: "bomb/校验错.md", data: Buffer.from("# 资料"), crc: 1 },
      { name: "bomb/正常.md", data: Buffer.from(MATERIALS_MARKDOWN_TEMPLATE, "utf8") },
    ]);
    expect(zip.length).toBeLessThan(100 * 1024);
    const entries = listZipEntries(zip, 10);
    expect(() => readZipEntry(zip, entries[0], 15 * 1024 * 1024)).toThrow("文件数据损坏");
    expect(() => readZipEntry(zip, entries[1], 15 * 1024 * 1024)).toThrow("解压后体积超过上限");
    expect(() => readZipEntry(zip, entries[2], 15 * 1024 * 1024)).toThrow("文件数据校验失败");
    expect(() => listZipEntries(zip, 3)).toThrow("条目超过 3 个上限");

    const zip64 = buildZip([{ name: "资料/说明.md", data: Buffer.from("# 资料\n") }, { name: "资料/参数.csv", data: Buffer.from(csv), stored: true }], true);
    const zip64Entries = listZipEntries(zip64, 10);
    expect(zip64Entries.map((entry) => entry.path)).toEqual(["资料/说明.md", "资料/参数.csv"]);
    expect(readZipEntry(zip64, zip64Entries[1], 1024).toString("utf8")).toBe(csv);

    const admin = authenticateAccount("admin", "materials-test-only");
    const res = await uploadMaterials(uploadRequest(admin.access_token, zipForm("bomb.zip", zip)));
    expect(res.status).toBe(200);
    const result = ((await res.json()) as { data: MaterialsParseResult }).data;
    expect(result.files.map((f) => f.name)).toEqual(["正常.md"]);
    expect(result.skipped.map((f) => [f.path.split("/").pop(), f.reason])).toEqual([
      ["超大.txt", "解压后超过 15 MiB 单文件上限，请拆分后上传"],
      ["谎报大小.txt", "文件数据损坏"],
      ["校验错.md", "文件数据校验失败"],
    ]);
  });

  it("损坏的压缩包或没有可解析文件时拒绝，单文件上传仍可用", async () => {
    const admin = authenticateAccount("admin", "materials-test-only");
    const broken = await uploadMaterials(uploadRequest(admin.access_token, zipForm("坏包.zip", Buffer.from("not a zip at all"))));
    expect(broken.status).toBe(400);
    expect(((await broken.json()) as { message: string }).message).toContain("压缩包「坏包.zip」不是有效的 ZIP 压缩包");

    const onlyImages = buildZip([{ name: "图片/a.jpg", data: Buffer.from("jpg") }, { name: "表格.xlsx", data: Buffer.from("x") }]);
    const empty = await uploadMaterials(uploadRequest(admin.access_token, zipForm("图片.zip", onlyImages)));
    expect(empty.status).toBe(400);
    expect(((await empty.json()) as { message: string }).message).toContain("已跳过 2 个");

    const single = new FormData();
    single.append("files", new File([MATERIALS_MARKDOWN_TEMPLATE], "待补充资料-acme.md"));
    const res = await uploadMaterials(uploadRequest(admin.access_token, single));
    expect(res.status).toBe(200);
    const result = ((await res.json()) as { data: MaterialsParseResult }).data;
    expect(result.files[0]).toMatchObject({ name: "待补充资料-acme.md", status: "parsed" });
    expect(result.files[0].origin).toBeUndefined();
    expect(result.skipped).toEqual([]);
  });
});
