/**
 * @file 公开询盘图纸附件安全校验、非公开隔离落盘、路线 B 脚手架接口与后台 RBAC 下载边界单测
 */
import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { NextRequest } from "next/server";
import ts from "typescript";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  EnterpriseDossierSchema,
  type InquiryAttachmentMeta,
} from "@siteforge/contracts";
import {
  SiteGeneratorEngine,
  resolveTenantWorkspacePaths,
} from "@siteforge/generator";
import {
  materializeForgeScaffold,
  verifyForgeLocks,
} from "../packages/generator/src/forge-scaffold";
import { POST as submitPublicInquiry } from "../apps/platform/src/app/api/inquiries/route";
import { GET as downloadAdminAttachment } from "../apps/platform/src/app/api/admin/sites/[slug]/inquiries/attachments/[attachmentId]/route";
import {
  INQUIRY_ATTACHMENT_MAX_FILES,
  INQUIRY_ATTACHMENT_MAX_FILE_BYTES,
  INQUIRY_ATTACHMENT_MAX_TOTAL_BYTES,
  validateInquiryAttachmentsBatch,
  validateSingleInquiryAttachment,
} from "../apps/platform/src/lib/inquiry-attachments";
import {
  authenticateAccount,
  createTenantSubAccount,
  deleteTenantSubAccount,
} from "../apps/platform/src/lib/admin-auth";
import { componentsFixture } from "./fixtures/components";
import { reviewedCatalogueFixture } from "./fixtures/apparel";

const tempDirs: string[] = [];

const VALID_PDF_BYTES = Buffer.from(
  "%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n",
  "ascii"
);
const VALID_STEP_BYTES = Buffer.from(
  "ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION(('Housing'),'2;1');\nENDSEC;\nDATA;\nENDSEC;\nEND-ISO-10303-21;\n",
  "ascii"
);
const VALID_IGES_BYTES = Buffer.from(
  `${"Part IGES start section".padEnd(72, " ")}S      1\n${"1H,,1H;,".padEnd(72, " ")}G      1\n`,
  "ascii"
);
const VALID_DXF_BYTES = Buffer.from(
  "0\nSECTION\n2\nHEADER\n0\nENDSEC\n0\nEOF\n",
  "ascii"
);
const VALID_DWG_BYTES = Buffer.from("AC1032\x00\x00\x00\x00\x00\x00", "binary");
const VALID_PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
]);
const VALID_JPG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
const VALID_WEBP_BYTES = Buffer.from("RIFF\x18\x00\x00\x00WEBPVP8 \x0c\x00\x00\x00", "binary");
const VALID_ZIP_BYTES = Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00]);
const VALID_XLSX_BYTES = Buffer.concat([
  Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00]),
  Buffer.from("[Content_Types].xmlxl/workbook.xml", "ascii"),
]);
const VALID_CSV_BYTES = Buffer.from("sku,qty,material\nV-100,200,SS316L\n", "utf8");

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

/** 创建隔离工作区并发布指定站点，配置独立测试管理员密码。 */
function setupIsolatedInquiryEnv() {
  const engine = new SiteGeneratorEngine();
  const sample = reviewedCatalogueFixture(componentsFixture());
  tempDirs.push(sample.root);
  const site = engine.compileSiteManifest(sample.dossier, sample.blueprint);

  const tempRoot = mkdtempSync(join(tmpdir(), "sf-inq-sec-"));
  tempDirs.push(tempRoot);
  const paths = resolveTenantWorkspacePaths(tempRoot, site.tenantId);
  mkdirSync(paths.dossierDir, { recursive: true });
  mkdirSync(join(paths.siteDir, "src", "data"), { recursive: true });
  writeFileSync(paths.dossierFile, JSON.stringify(sample.dossier, null, 2), "utf8");
  writeFileSync(paths.siteCompiledJsonFile, JSON.stringify(site), "utf8");

  const adminPassword = `Adm!${randomUUID()}`;
  vi.spyOn(process, "cwd").mockReturnValue(tempRoot);
  vi.stubEnv("SITEFORGE_ROOT", tempRoot);
  vi.stubEnv("SITEFORGE_AUTH_SECRET", `sec-${randomUUID()}`);
  vi.stubEnv("SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD", adminPassword);

  return { tempRoot, paths, site, dossier: sample.dossier, adminPassword };
}

/** 构造带字段与多文件附件的 multipart/form-data 请求。 */
function buildMultipartInquiryRequest(
  fields: Record<string, string>,
  files: Array<{ field?: string; name: string; type: string; content: Buffer | string }>
): NextRequest {
  const formData = new FormData();
  for (const [k, v] of Object.entries(fields)) {
    formData.append(k, v);
  }
  for (const f of files) {
    const data = typeof f.content === "string" ? f.content : new Uint8Array(f.content);
    const file = new File([data], f.name, { type: f.type });
    formData.append(f.field ?? "attachments", file);
  }
  return new NextRequest("http://localhost:3111/api/inquiries", {
    method: "POST",
    body: formData,
  });
}

describe("公开询盘附件安全校验（JSON 兼容、白名单扩展名、魔数头、体积上限与蜜罐）", () => {
  it("向后兼容 application/json 询盘提交，零破坏既有行为", async () => {
    const { paths, site } = setupIsolatedInquiryEnv();
    const req = new NextRequest("http://localhost:3111/api/inquiries", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tenantId: site.tenantId,
        locale: "en",
        fullName: "Hannah Lin",
        email: "hannah@buyer.example",
        requirements: "Requesting standard catalog pricing for 500 assemblies.",
      }),
    });

    const res = await submitPublicInquiry(req);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; id: string };
    expect(body.ok).toBe(true);
    expect(body.id).toBeTruthy();
    expect(existsSync(paths.inquiriesFile)).toBe(true);
  });

  it("接受合法 PDF/STEP/IGS/DXF/DWG/PNG/JPG/WebP/ZIP 附件并安全存储至非公开 tenants/<slug>/inquiry-attachments/<uuid><ext>", async () => {
    const { tempRoot, paths, site } = setupIsolatedInquiryEnv();
    const req = buildMultipartInquiryRequest(
      {
        tenantId: site.tenantId,
        locale: "en",
        fullName: "Lukas Meyer",
        email: "lukas@precision.example",
        requirements: "Please quote machining tolerances for attached PDF, STEP, IGES, WebP, and ZIP package.",
      },
      [
        { name: "../../etc/Manifold Drawing.PDF", type: "application/pdf", content: VALID_PDF_BYTES },
        { name: "housing_rev2.step", type: "model/step", content: VALID_STEP_BYTES },
        { name: "bracket.igs", type: "model/iges", content: VALID_IGES_BYTES },
        { name: "surface.webp", type: "image/webp", content: VALID_WEBP_BYTES },
        { name: "cad-pack.zip", type: "application/zip", content: VALID_ZIP_BYTES },
      ]
    );

    const res = await submitPublicInquiry(req);
    expect(res.status).toBe(200);
    const rawText = await res.text();
    expect(rawText).not.toContain(tempRoot);

    const body = JSON.parse(rawText) as {
      ok: boolean;
      id: string;
      attachments: InquiryAttachmentMeta[];
    };
    expect(body.ok).toBe(true);
    expect(body.attachments).toHaveLength(5);
    expect(body.attachments.map((a) => a.extension)).toEqual([".pdf", ".step", ".igs", ".webp", ".zip"]);
    expect(body.attachments[0].file_name).toBe("Manifold_Drawing.pdf");
    expect(body.attachments[0].file_name).not.toContain("..");

    const storageDir = join(tempRoot, "tenants", site.tenantId, "inquiry-attachments");
    expect(existsSync(storageDir)).toBe(true);
    // 严禁落盘至任何 public/ 目录
    expect(existsSync(join(paths.siteDir, "public", "inquiry-attachments"))).toBe(false);
    expect(existsSync(join(tempRoot, "apps", "platform", "public", "inquiry-attachments"))).toBe(false);

    for (const meta of body.attachments) {
      expect(isAbsolute(meta.file_name)).toBe(false);
      const diskFile = join(storageDir, `${meta.id}${meta.extension}`);
      expect(existsSync(diskFile)).toBe(true);
    }

    const savedLine = JSON.parse(readFileSync(paths.inquiriesFile, "utf8").trim()) as {
      id: string;
      attachments: InquiryAttachmentMeta[];
    };
    expect(savedLine.id).toBe(body.id);
    expect(savedLine.attachments).toHaveLength(5);

    // 同时核验剩余白名单格式（.dxf / .dwg / .xlsx / .csv / .png / .jpg / .jpeg / .stp）单元魔数检查全部通过
    expect(validateSingleInquiryAttachment({ fileName: "a.dxf", declaredMime: "image/vnd.dxf", bytes: VALID_DXF_BYTES }).ok).toBe(true);
    expect(validateSingleInquiryAttachment({ fileName: "a.dwg", declaredMime: "image/vnd.dwg", bytes: VALID_DWG_BYTES }).ok).toBe(true);
    expect(validateSingleInquiryAttachment({ fileName: "bom.xlsx", declaredMime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", bytes: VALID_XLSX_BYTES }).ok).toBe(true);
    expect(validateSingleInquiryAttachment({ fileName: "bom.csv", declaredMime: "text/csv", bytes: VALID_CSV_BYTES }).ok).toBe(true);
    expect(validateSingleInquiryAttachment({ fileName: "a.png", declaredMime: "image/png", bytes: VALID_PNG_BYTES }).ok).toBe(true);
    expect(validateSingleInquiryAttachment({ fileName: "a.jpg", declaredMime: "image/jpeg", bytes: VALID_JPG_BYTES }).ok).toBe(true);
    expect(validateSingleInquiryAttachment({ fileName: "a.jpeg", declaredMime: "image/jpeg", bytes: VALID_JPG_BYTES }).ok).toBe(true);
    expect(validateSingleInquiryAttachment({ fileName: "a.stp", declaredMime: "model/step", bytes: VALID_STEP_BYTES }).ok).toBe(true);

    // 回归验证：托管前台 RfqFormClient 声明的 .xlsx 与 .csv BOM 附件经 POST /api/inquiries 正常接收落盘
    const bomRes = await submitPublicInquiry(
      buildMultipartInquiryRequest(
        {
          tenantId: site.tenantId,
          locale: "en",
          fullName: "BOM Buyer",
          email: "bom@buyer.example",
          requirements: "Submitting BOM spreadsheets in XLSX and CSV formats for quotation.",
        },
        [
          {
            field: "attachment",
            name: "bom-q4.xlsx",
            type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            content: VALID_XLSX_BYTES,
          },
          {
            field: "attachments",
            name: "bom-q4.csv",
            type: "text/csv",
            content: VALID_CSV_BYTES,
          },
        ]
      )
    );
    expect(bomRes.status).toBe(200);
    const bomBody = (await bomRes.json()) as { ok: boolean; attachments: InquiryAttachmentMeta[] };
    expect(bomBody.ok).toBe(true);
    expect(bomBody.attachments.map((a) => a.extension)).toEqual([".xlsx", ".csv"]);
  });

  it("拦截伪造 HTML/SVG/JS/EXE 魔数载荷、禁用扩展名、超单文件/总计体积与超文件数限制（全部返回 400 且不落盘）", async () => {
    const { tempRoot, paths, site } = setupIsolatedInquiryEnv();
    const baseFields = {
      tenantId: site.tenantId,
      locale: "en",
      fullName: "Security Verifier",
      email: "sec@verify.example",
      requirements: "Security regression testing for forged drawing payloads.",
    };

    const maliciousCases: Array<{
      label: string;
      name: string;
      type: string;
      content: Buffer | string;
    }> = [
      {
        label: "SVG disguised as PDF",
        name: "drawing.pdf",
        type: "application/pdf",
        content: '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>',
      },
      {
        label: "HTML disguised as STEP",
        name: "part.step",
        type: "model/step",
        content: "<!doctype html><html><body><script>alert(1)</script></body></html>",
      },
      {
        label: "SVG markup embedded after STEP header",
        name: "sneaky.step",
        type: "model/step",
        content: "ISO-10303-21;\n/* <script>alert(1)</script> */\nEND-ISO-10303-21;\n",
      },
      {
        label: "Script markup padded past 64 KB in STEP file",
        name: "padded-70kb.step",
        type: "model/step",
        content: `ISO-10303-21;\n/* ${"A".repeat(70 * 1024)} */\n/* <script>alert(1)</script> */\nEND-ISO-10303-21;\n`,
      },
      {
        label: "HTML disguised as CSV",
        name: "fake-bom.csv",
        type: "text/csv",
        content: "sku,qty\n1,<html><script>alert(1)</script></html>\n",
      },
      {
        label: "Plain ZIP disguised as XLSX without Office markers",
        name: "fake-bom.xlsx",
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        content: VALID_ZIP_BYTES,
      },
      {
        label: "HTML disguised as PNG",
        name: "preview.png",
        type: "image/png",
        content: "<html><script>evil()</script></html>",
      },
      {
        label: "EXE disguised as ZIP",
        name: "cad.zip",
        type: "application/zip",
        content: Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00]),
      },
      {
        label: "ELF binary disguised as DWG",
        name: "floor.dwg",
        type: "image/vnd.dwg",
        content: Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0x01, 0x00]),
      },
      {
        label: "HTML disguised as WebP",
        name: "photo.webp",
        type: "image/webp",
        content: "RIFF\x18\x00\x00\x00HTML<script>alert(1)</script>",
      },
      {
        label: "Disallowed SVG extension",
        name: "vector.svg",
        type: "image/svg+xml",
        content: "<svg></svg>",
      },
      {
        label: "Disallowed HTML extension",
        name: "quote.html",
        type: "text/html",
        content: "<!doctype html><html></html>",
      },
      {
        label: "Disallowed JS extension",
        name: "payload.js",
        type: "application/javascript",
        content: "alert(1);",
      },
      {
        label: "Oversized single PDF (> 10 MB)",
        name: "oversized.pdf",
        type: "application/pdf",
        content: Buffer.concat([
          Buffer.from("%PDF-1.7\n", "ascii"),
          Buffer.alloc(INQUIRY_ATTACHMENT_MAX_FILE_BYTES + 16, 0x20),
        ]),
      },
    ];

    for (const tc of maliciousCases) {
      const res = await submitPublicInquiry(
        buildMultipartInquiryRequest(baseFields, [
          { name: tc.name, type: tc.type, content: tc.content },
        ])
      );
      expect(res.status, `期望拦截 400：${tc.label}`).toBe(400);
    }

    // 超过 5 个文件限制（6 个合法 PDF）
    const sixFilesRes = await submitPublicInquiry(
      buildMultipartInquiryRequest(
        baseFields,
        Array.from({ length: INQUIRY_ATTACHMENT_MAX_FILES + 1 }, (_, i) => ({
          name: `drawing-${i + 1}.pdf`,
          type: "application/pdf",
          content: VALID_PDF_BYTES,
        }))
      )
    );
    expect(sixFilesRes.status).toBe(400);

    // 累计体积超 25 MB（3 个 9 MB 合法 PDF = 27 MB）
    const nineMbPdf = Buffer.concat([
      Buffer.from("%PDF-1.7\n", "ascii"),
      Buffer.alloc(9 * 1024 * 1024, 0x20),
    ]);
    const overTotalBatch = validateInquiryAttachmentsBatch([
      { fileName: "p1.pdf", declaredMime: "application/pdf", bytes: nineMbPdf },
      { fileName: "p2.pdf", declaredMime: "application/pdf", bytes: nineMbPdf },
      { fileName: "p3.pdf", declaredMime: "application/pdf", bytes: nineMbPdf },
    ]);
    expect(overTotalBatch.ok).toBe(false);
    expect(INQUIRY_ATTACHMENT_MAX_TOTAL_BYTES).toBe(25 * 1024 * 1024);

    // 所有拦截场景均不得写入任何附件或询盘 JSONL
    expect(existsSync(paths.inquiriesFile)).toBe(false);
    expect(existsSync(join(tempRoot, "tenants", site.tenantId, "inquiry-attachments"))).toBe(false);
  });

  it("蜜罐 company_website_fax 命中时静默拦截且零文件、零 JSONL 落盘", async () => {
    const { tempRoot, paths, site } = setupIsolatedInquiryEnv();
    const res = await submitPublicInquiry(
      buildMultipartInquiryRequest(
        {
          tenantId: site.tenantId,
          locale: "en",
          company_website_fax: "bot-honeypot-filled",
          fullName: "Spam Bot",
          email: "bot@spam.example",
          requirements: "Automated spam inquiry with attached drawing.",
        },
        [{ name: "spam.pdf", type: "application/pdf", content: VALID_PDF_BYTES }]
      )
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, filtered: true });
    expect(existsSync(paths.inquiriesFile)).toBe(false);
    expect(existsSync(join(tempRoot, "tenants", site.tenantId, "inquiry-attachments"))).toBe(false);
  });
});

describe("受鉴权附件下载接口 RBAC、路径穿越拦截与安全响应头", () => {
  it("强制执行 requireSiteAccess（401 未登录 / 403 跨租户 / 200 授权下载 + 安全响应头）并拦截路径穿越", async () => {
    const { site, adminPassword } = setupIsolatedInquiryEnv();

    // 1. 先通过公开接口上传一份合法 STEP 图纸
    const uploadRes = await submitPublicInquiry(
      buildMultipartInquiryRequest(
        {
          tenantId: site.tenantId,
          locale: "en",
          fullName: "Buyer Engineer",
          email: "eng@buyer.example",
          requirements: "Attaching verified STEP drawing for tolerance review.",
        },
        [{ name: "valve-seat.step", type: "model/step", content: VALID_STEP_BYTES }]
      )
    );
    expect(uploadRes.status).toBe(200);
    const uploaded = (await uploadRes.json()) as {
      attachments: InquiryAttachmentMeta[];
    };
    const attachment = uploaded.attachments[0];
    expect(attachment.id).toBeTruthy();

    const makeDownloadReq = (slug: string, attachmentId: string, token?: string) =>
      downloadAdminAttachment(
        new NextRequest(
          `http://localhost:3111/api/admin/sites/${slug}/inquiries/attachments/${attachmentId}`,
          {
            method: "GET",
            headers: token ? { Authorization: `Bearer ${token}` } : {},
          }
        ),
        { params: Promise.resolve({ slug, attachmentId }) }
      );

    // 2. 未登录访问 -> 401
    const unauthRes = await makeDownloadReq(site.tenantId, attachment.id);
    expect(unauthRes.status).toBe(401);

    // 3. 登录管理员并创建两个租户子账号（仅一个拥有当前站点授权）
    const adminLogin = authenticateAccount("admin", adminPassword);
    const otherTenantUser = `tenant_other_${Date.now()}`;
    const authorizedTenantUser = `tenant_owner_${Date.now()}`;
    const otherAccount = createTenantSubAccount({
      username: otherTenantUser,
      display_name: "未授权租户",
      password: "TenantPass#2026",
      assigned_sites: ["unrelated-other-site"],
    });
    const ownerAccount = createTenantSubAccount({
      username: authorizedTenantUser,
      display_name: "授权租户",
      password: "TenantPass#2026",
      assigned_sites: [site.tenantId],
    });

    try {
      const otherLogin = authenticateAccount(otherTenantUser, "TenantPass#2026");
      const ownerLogin = authenticateAccount(authorizedTenantUser, "TenantPass#2026");

      // 4. 跨租户下载 -> 403
      const crossTenantRes = await makeDownloadReq(
        site.tenantId,
        attachment.id,
        otherLogin.access_token
      );
      expect(crossTenantRes.status).toBe(403);

      // 5. 路径穿越 attachmentId / slug（即使使用管理员凭证也必须拦截 400）
      const traversalRes = await makeDownloadReq(
        site.tenantId,
        "../../etc/passwd",
        adminLogin.access_token
      );
      expect(traversalRes.status).toBe(400);

      const slugTraversalRes = await makeDownloadReq(
        "../other-site",
        attachment.id,
        adminLogin.access_token
      );
      expect(slugTraversalRes.status).toBe(400);

      // 6. 已授权租户下载 -> 200 + 完整安全头 + 原样字节
      const tenantOkRes = await makeDownloadReq(
        site.tenantId,
        attachment.id,
        ownerLogin.access_token
      );
      expect(tenantOkRes.status).toBe(200);
      expect(tenantOkRes.headers.get("Content-Disposition")).toContain("attachment;");
      expect(tenantOkRes.headers.get("Content-Disposition")).toContain("valve-seat.step");
      expect(tenantOkRes.headers.get("X-Content-Type-Options")).toBe("nosniff");
      expect(tenantOkRes.headers.get("Content-Security-Policy")).toBe("default-src 'none'");
      expect(tenantOkRes.headers.get("Cache-Control")).toBe("private, no-store");
      expect(Buffer.from(await tenantOkRes.arrayBuffer()).equals(VALID_STEP_BYTES)).toBe(true);

      // 7. 系统管理员下载 -> 200
      const adminOkRes = await makeDownloadReq(
        site.tenantId,
        attachment.id,
        adminLogin.access_token
      );
      expect(adminOkRes.status).toBe(200);
      expect(Buffer.from(await adminOkRes.arrayBuffer()).equals(VALID_STEP_BYTES)).toBe(true);
    } finally {
      deleteTenantSubAccount(otherAccount.id);
      deleteTenantSubAccount(ownerAccount.id);
    }
  });
});

describe("路线 B 锁定脚手架询盘接口（forge-scaffold.ts）双模安全校验", () => {
  it("materializeForgeScaffold 生成带魔数校验与非公开落盘的双模 /api/inquiries 路由并通过 SHA-256 底座锁校验", () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "sf-scaffold-inq-"));
    tempDirs.push(tempRoot);
    const siteDir = join(tempRoot, "site");
    const dossier = EnterpriseDossierSchema.parse({
      tenantId: "forge-attach-demo",
      industry: "industrial",
      brandName: { en: "Forge Demo", zh: "锻造示例" },
      legalName: "Forge Demo Co., Ltd.",
      locales: ["en", "zh"],
      defaultLocale: "en",
      domain: "https://forge-attach-demo.example.com",
      contact: {
        email: "rfq@forge-attach-demo.example.com",
        phone: "+86-574-8800-2222",
        addresses: [
          {
            label: "Plant",
            countryCode: "CN",
            fullAddress: { en: "Ningbo, China", zh: "中国宁波" },
          },
        ],
      },
      trustSignals: {
        certifications: ["ISO 9001"],
        clientRegions: ["Germany"],
        factoryMetrics: [],
      },
      categories: [{ slug: "valves", names: { en: "Valves", zh: "阀门" } }],
      products: [
        {
          slug: "v-100",
          sku: "V-100",
          categorySlug: "valves",
          names: { en: "V-100 Valve", zh: "V-100 阀门" },
          summaries: { en: "High-pressure valve.", zh: "高压阀门。" },
          specs: [],
          applications: [],
          mediaAssets: [],
          faqs: [],
        },
      ],
    });

    materializeForgeScaffold({ siteDir, dossier });
    expect(verifyForgeLocks(siteDir).ok).toBe(true);

    const routeFile = join(siteDir, "src", "app", "api", "inquiries", "route.ts");
    const routeCode = readFileSync(routeFile, "utf8");
    expect(routeCode).toContain("multipart/form-data");
    expect(routeCode).toContain("req.json()");
    expect(routeCode).toContain("company_website_fax");
    expect(routeCode).toContain("inquiry-attachments");
    expect(routeCode).not.toContain("@siteforge/");
    for (const ext of [".pdf", ".step", ".stp", ".igs", ".dxf", ".dwg", ".xlsx", ".csv", ".png", ".jpg", ".jpeg", ".webp", ".zip"]) {
      expect(routeCode).toContain(`"${ext}"`);
    }
    expect(routeCode).toContain("ISO-10303-21;");
    expect(routeCode).toContain("MAX_FILE_BYTES = 10 * 1024 * 1024");
    expect(routeCode).toContain("MAX_TOTAL_BYTES = 25 * 1024 * 1024");
    expect(routeCode).toContain("MAX_FILES = 5");
    // 确认带附件时 Webhook 以 multipart/form-data 转发而非发送非字符串 JSON 数组，且无 64 KB 截断扫描上限
    expect(routeCode).toContain("new FormData()");
    expect(routeCode).not.toContain("65536");
    // 确认未在 public/ 下创建任何附件目录且生成的 TypeScript 代码无语法诊断错误
    expect(readdirSync(join(siteDir, "public"))).not.toContain("inquiry-attachments");
    const transpiled = ts.transpileModule(routeCode, {
      reportDiagnostics: true,
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.ESNext,
        strict: true,
      },
    });
    expect(transpiled.diagnostics ?? []).toEqual([]);
  });
});
