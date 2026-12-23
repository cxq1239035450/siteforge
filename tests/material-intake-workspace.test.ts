import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crc32, deflateRawSync } from "node:zlib";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";
import type {
  MaterialIntakeDetail,
  MaterialIntakeJob,
  MaterialIntakePreviewPayload,
} from "@siteforge/contracts";

const agent = vi.hoisted(() => {
  class AgentError extends Error {}
  return {
    AgentError,
    getAgentStatus: vi.fn(() => ({
      provider: "codex-cli",
      configured: true,
      engine: "codex-cli",
    })),
    agentSupportsImages: vi.fn(() => true),
    runAgentTask: vi.fn(),
  };
});

vi.mock("@siteforge/adapters/src/agent", () => agent);

import {
  authenticateAccount,
  createTenantSubAccount,
} from "../apps/platform/src/lib/admin-auth";
import { createSiteFromMaterials } from "../apps/platform/src/lib/admin-service";
import {
  ZipFormatError,
  listZipEntriesFromFile,
  streamZipEntryToFile,
} from "../apps/platform/src/lib/zip-archive";
import {
  decodeTextSmart,
  encodeBitmapToPng,
  parseXlsxBuffer,
} from "../apps/platform/src/lib/material-normalizer";
import { inspectPngDimensions } from "../apps/platform/src/lib/material-media";
import { waitForMaterialIntakeIdle } from "../apps/platform/src/lib/material-intake-workspace";
import {
  GET as listIntakesRoute,
  POST as createIntakeRoute,
} from "../apps/platform/src/app/api/admin/materials/intakes/route";
import { PUT as uploadIntakeFileRoute } from "../apps/platform/src/app/api/admin/materials/intakes/[intakeId]/upload/route";
import {
  GET as getIntakeDetailRoute,
  POST as actIntakeRoute,
} from "../apps/platform/src/app/api/admin/materials/intakes/[intakeId]/route";
import { GET as previewIntakeRoute } from "../apps/platform/src/app/api/admin/materials/intakes/[intakeId]/preview/route";
import { GET as mediaIntakeRoute } from "../apps/platform/src/app/api/admin/materials/intakes/[intakeId]/media/route";

const root = mkdtempSync(join(tmpdir(), "sf-intake-ws-"));

beforeAll(() => {
  mkdirSync(join(root, "workspaces"), { recursive: true });
  vi.spyOn(process, "cwd").mockReturnValue(root);
  vi.stubEnv("SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD", "intake-admin-pass-2026");
});

afterAll(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

beforeEach(() => {
  agent.runAgentTask.mockReset();
  agent.agentSupportsImages.mockReturnValue(true);
  agent.getAgentStatus.mockReturnValue({
    provider: "codex-cli",
    configured: true,
    engine: "codex-cli",
  });
});

interface ZipSpec {
  name: string | Buffer;
  data?: Buffer;
  stored?: boolean;
  flags?: number;
  declaredSize?: number;
  crc?: number;
}

/** 按 ZIP / ZIP64 规范构造测试压缩包。 */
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

/** 构造通过 SOF0 尺寸校验的 3 通道 RGB JPEG。 */
function buildRgbJpeg(width = 800, height = 600, fill = 0x55): Buffer {
  const sof = Buffer.from([
    0xff, 0xc0, 0x00, 0x11, 0x08,
    (height >> 8) & 0xff, height & 0xff,
    (width >> 8) & 0xff, width & 0xff,
    0x03, 0x01, 0x11, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01,
  ]);
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    sof,
    Buffer.alloc(9 * 1024, fill),
    Buffer.from([0xff, 0xd9]),
  ]);
}

/** 构造含精确 xref 偏移表、无文字层、仅内嵌 DCTDecode 图片的标准单页扫描件 PDF。 */
function buildScannedPdfWithJpeg(jpeg: Buffer, width = 800, height = 600): Buffer {
  const chunks: Buffer[] = [Buffer.from("%PDF-1.4\n", "latin1")];
  const offsets: number[] = [0];
  let cursor = chunks[0].length;

  const pushObj = (body: Buffer | string) => {
    offsets.push(cursor);
    const buf = typeof body === "string" ? Buffer.from(body, "latin1") : body;
    chunks.push(buf);
    cursor += buf.length;
  };

  pushObj("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
  pushObj("2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n");
  pushObj(
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n"
  );
  pushObj(
    Buffer.concat([
      Buffer.from(
        `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`,
        "latin1"
      ),
      jpeg,
      Buffer.from("\nendstream\nendobj\n", "latin1"),
    ])
  );
  const contentStream = "q 500 0 0 380 50 300 cm /Im0 Do Q";
  pushObj(
    `5 0 obj\n<< /Length ${contentStream.length} >>\nstream\n${contentStream}\nendstream\nendobj\n`
  );

  const xrefOffset = cursor;
  const xrefLines = [
    `xref`,
    `0 ${offsets.length}`,
    `0000000000 65535 f `,
    ...offsets.slice(1).map((off) => `${String(off).padStart(10, "0")} 00000 n `),
    `trailer`,
    `<< /Size ${offsets.length} /Root 1 0 R >>`,
    `startxref`,
    `${xrefOffset}`,
    `%%EOF`,
    "",
  ];
  chunks.push(Buffer.from(xrefLines.join("\n"), "latin1"));
  return Buffer.concat(chunks);
}

/** 构造真实 OOXML .xlsx 工作簿压缩包（含 sharedStrings 与稀疏单元格）。 */
function buildXlsxWorkbook(sheetName: string, rows: string[][]): Buffer {
  const sst: string[] = [];
  const sstIndex = (text: string) => {
    const idx = sst.indexOf(text);
    if (idx >= 0) return idx;
    sst.push(text);
    return sst.length - 1;
  };
  const colLetter = (col: number) => String.fromCharCode(65 + col);
  const rowXml = rows
    .map((cells, rIdx) => {
      const cellsXml = cells
        .map((val, cIdx) => {
          if (!val) return "";
          const ref = `${colLetter(cIdx)}${rIdx + 1}`;
          if (/^-?\d+(?:\.\d+)?$/.test(val)) {
            return `<c r="${ref}"><v>${val}</v></c>`;
          }
          return `<c r="${ref}" t="s"><v>${sstIndex(val)}</v></c>`;
        })
        .filter(Boolean)
        .join("");
      return `<row r="${rIdx + 1}">${cellsXml}</row>`;
    })
    .join("");

  return buildZip([
    {
      name: "xl/workbook.xml",
      data: Buffer.from(
        `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${sheetName}" sheetId="1" r:id="rId1"/></sheets></workbook>`
      ),
    },
    {
      name: "xl/_rels/workbook.xml.rels",
      data: Buffer.from(
        `<?xml version="1.0" encoding="UTF-8"?><Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>`
      ),
    },
    {
      name: "xl/sharedStrings.xml",
      data: Buffer.from(
        `<?xml version="1.0" encoding="UTF-8"?><sst>${sst
          .map((s) => `<si><t>${s.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</t></si>`)
          .join("")}</sst>`
      ),
    },
    {
      name: "xl/worksheets/sheet1.xml",
      data: Buffer.from(
        `<?xml version="1.0" encoding="UTF-8"?><worksheet><sheetData>${rowXml}</sheetData></worksheet>`
      ),
    },
  ]);
}

function makeNextReq(url: string, init: RequestInit): NextRequest {
  const r = new Request(url, init) as unknown as NextRequest & { nextUrl: URL };
  Object.defineProperty(r, "nextUrl", { value: new URL(url) });
  return r;
}

describe("异步可读目录工作区：流式解压、全格式转译与扫描件识图", () => {
  it("基于磁盘文件句柄随机读取 ZIP64 / GBK 目录并按流式管道安全解压", async () => {
    // GBK 编码的「01-简介/说明.txt」
    const gbkPathBytes = Buffer.from([
      0x30, 0x31, 0x2d, 0xbc, 0xf2, 0xbd, 0xe9, 0x2f, 0xcb, 0xb5, 0xc3, 0xf7, 0x2e, 0x74, 0x78, 0x74,
    ]);
    const payload = Buffer.from("Nuoxi Industrial Filtration Systems\n".repeat(400), "utf8");
    const zipBuf = buildZip(
      [
        { name: gbkPathBytes, data: payload, flags: 0 },
        { name: "02-参数/bomb.txt", data: payload, declaredSize: 10 },
      ],
      true
    );
    const zipPath = join(root, "stream-test.zip");
    writeFileSync(zipPath, zipBuf);

    const entries = await listZipEntriesFromFile(zipPath, 100);
    expect(entries).toHaveLength(2);
    expect(entries[0].path).toBe("01-简介/说明.txt");

    const outOk = join(root, "out-ok.txt");
    const res = await streamZipEntryToFile(zipPath, entries[0], outOk, 5 * 1024 * 1024);
    expect(res.bytes).toBe(payload.length);
    expect(readFileSync(outOk, "utf8")).toBe(payload.toString("utf8"));

    // 伪造过小 declaredSize 的压缩炸弹在流式写出中途即被拦截并清理
    const outBomb = join(root, "out-bomb.txt");
    await expect(
      streamZipEntryToFile(zipPath, entries[1], outBomb, 5 * 1024 * 1024)
    ).rejects.toThrow(ZipFormatError);
    expect(existsSync(outBomb)).toBe(false);
  });

  it("零外部依赖解析 .xlsx 多列数据、GBK 文本与原始位图转 PNG", () => {
    const xlsx = buildXlsxWorkbook("过滤参数", [
      ["型号", "", "风量", "效率"],
      ["ISUN-5V-F8", "", "3400", "95%"],
    ]);
    const sheets = parseXlsxBuffer(xlsx);
    expect(sheets).toHaveLength(1);
    expect(sheets[0].name).toBe("过滤参数");
    expect(sheets[0].rows[1]).toEqual(["ISUN-5V-F8", "", "3400", "95%"]);

    // GBK 编码「弈晟过滤」
    const gbkText = Buffer.from([0xde, 0xc4, 0xea, 0xc9, 0xb9, 0xfd, 0xc2, 0xcb]);
    expect(decodeTextSmart(gbkText)).toBe("弈晟过滤");

    const rawRgb = new Uint8ClampedArray(300 * 200 * 3).fill(180);
    const png = encodeBitmapToPng({ data: rawRgb, width: 300, height: 200, channels: 3 });
    expect(inspectPngDimensions(png.buffer)).toEqual({
      width: 300,
      height: 200,
      channels: 4,
    });
  });

  it("完整跑通：流式直传 ZIP → 扫描件 PDF 大模型直读 + Excel 转表 → 停在可读目录树预览 → 勾选确认后提取建站并归档可读目录", async () => {
    const adminLogin = authenticateAccount("admin", "intake-admin-pass-2026");
    createTenantSubAccount({
      username: "sub_operator",
      password: "SubPass@2026",
      display_name: "子账号",
      assigned_sites: [],
    });
    const tenantLogin = authenticateAccount("sub_operator", "SubPass@2026");

    // 租户子账号严禁访问管理员资料工作区接口
    const forbiddenRes = await listIntakesRoute(
      makeNextReq("http://localhost:3111/api/admin/materials/intakes", {
        headers: { Authorization: `Bearer ${tenantLogin.access_token}` },
      })
    );
    expect(forbiddenRes.status).toBe(403);

    // 构造模拟企业 ~200MB 结构化文件夹压缩包：
    // 1. 扫描件无字 PDF（含内嵌 JPEG）
    // 2. 标准参数 Excel (.xlsx)
    // 3. 车间实拍独立图片
    // 4. 待用户在预览树中取消勾选的「99-旧版作废/旧资料.md」
    const scannedJpeg = buildRgbJpeg(960, 720, 0x42);
    const scannedPdf = buildScannedPdfWithJpeg(scannedJpeg, 960, 720);
    const specXlsx = buildXlsxWorkbook("选型表", [
      ["型号", "英文名称", "中文名称", "分类", "参数名", "数值", "单位", "来源"],
      [
        "ISUN-BAG-F9",
        "Synthetic Pocket Filter F9",
        "F9 合成纤维袋式过滤器",
        "袋式过滤器 / Pocket Filters",
        "额定风量",
        "3400",
        "m3/h",
        "",
      ],
    ]);
    const factoryPhoto = buildRgbJpeg(1280, 800, 0x77);
    const obsoleteMd = Buffer.from(
      "# 2019 作废产品\n## 产品: Obsolete Unit\n- 型号: OLD-999\n| Power | 1 | W |\n",
      "utf8"
    );

    const archive = buildZip([
      { name: "__MACOSX/._扫描画册.pdf", data: Buffer.from("junk") },
      { name: "诺希资料/02-过滤配件/袋式过滤器/~$锁文件.docx", data: Buffer.from("lock") },
      { name: "诺希资料/02-过滤配件/袋式过滤器/扫描画册.pdf", data: scannedPdf },
      { name: "诺希资料/02-过滤配件/袋式过滤器/规格参数表.xlsx", data: specXlsx },
      { name: "诺希资料/03-车间实拍/无尘产线01.jpg", data: factoryPhoto },
      { name: "诺希资料/99-旧版作废/旧资料.md", data: obsoleteMd },
    ]);

    // Mock 大模型调用：
    // 第 1 次（Stage 2 扫描件 PDF 直接识图）：带 images 附件调用，返回图片里的公司信息、型号与 GFM 参数表
    // 第 2 次（Stage 3 用户确认目录后按可读 .md 抽取建站草稿）：纯文本调用，返回结构化建站事实
    agent.runAgentTask.mockImplementation(
      async (_prompt: string, _signal?: AbortSignal, _schema?: unknown, images?: unknown[]) => {
        if (Array.isArray(images) && images.length > 0) {
          return {
            runId: "vision-ocr-1",
            engine: "codex-cli",
            text: JSON.stringify({
              pages: [
                {
                  image_index: 1,
                  heading: "厦门弈昇过滤配件有限公司 · 5V 精密过滤器",
                  verbatim_text:
                    "公司全称：厦门弈昇过滤配件有限公司 (Xiamen ISUN Filtration Components Co., Ltd.)\n联系邮箱：sales@isun-filter.example.com\n联系电话：+86 592 8886666\n产品型号：ISUN-5V-H13 高效V型过滤器",
                  tables_markdown:
                    "| 型号 | 过滤效率 | 初阻力 (Pa) |\n| --- | --- | --- |\n| ISUN-5V-H13 | 99.99% | 220 |",
                  photo_caption: "黑色 ABS 塑框 5V 精密过滤器产品实拍图",
                },
              ],
            }),
          };
        }
        return {
          runId: "extract-draft-1",
          engine: "codex-cli",
          text: JSON.stringify({
            industry: "components",
            brand_en: "ISUN Filtration",
            brand_zh: "弈昇过滤",
            legal_name: "厦门弈昇过滤配件有限公司",
            founded_year: null,
            email: "sales@isun-filter.example.com",
            phone: "+86 592 8886666",
            address_en: null,
            address_zh: null,
            country_code: "CN",
            certifications: ["ISO 9001"],
            regions: ["Europe"],
            value_proposition: {
              headline_zh: "工业级洁净室与暖通过滤配件制造",
              headline_en: "Industrial Cleanroom & HVAC Filtration Manufacturing",
              subheadline_zh: null,
              subheadline_en: null,
              source: "扫描画册.pdf#p1",
            },
            profile: {
              zh: "厦门弈昇过滤配件有限公司专注过滤配件制造。",
              en: "Xiamen ISUN Filtration Components Co., Ltd. manufactures industrial filters.",
              source: "扫描画册.pdf#p1",
            },
            metrics: [],
            partner_brands: [],
            process_steps: [],
            highlights: [],
            products: [
              {
                sku: "ISUN-5V-H13",
                source: "扫描画册.pdf#p1",
                name_zh: "高效V型过滤器",
                name_en: "5V HEPA Filter",
                category: null,
                category_en: null,
                summary: "黑色 ABS 塑框 5V 精密过滤器",
                summary_en: "5V ABS Frame HEPA Filter",
                applications: ["洁净室"],
                specs: [
                  {
                    label: "初阻力",
                    value: "220",
                    unit: "Pa",
                    source: "扫描画册.pdf#p1",
                  },
                ],
                attributes: [],
                faqs: [],
              },
            ],
          }),
        };
      }
    );

    // 1) 创建异步资料工作区会话
    const createRes = await createIntakeRoute(
      makeNextReq("http://localhost:3111/api/admin/materials/intakes", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${adminLogin.access_token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          title: "诺希弈昇200M资料包.zip",
          files: [{ name: "诺希弈昇200M资料包.zip", size: archive.length }],
        }),
      })
    );
    expect(createRes.status).toBe(201);
    const createdJob = ((await createRes.json()) as { data: MaterialIntakeJob }).data;
    const intakeId = createdJob.intake_id;

    // 2) 流式直传压缩包二进制体
    const uploadRes = await uploadIntakeFileRoute(
      makeNextReq(
        `http://localhost:3111/api/admin/materials/intakes/${intakeId}/upload?name=${encodeURIComponent("诺希弈昇200M资料包.zip")}`,
        {
          method: "PUT",
          headers: {
            Authorization: `Bearer ${adminLogin.access_token}`,
            "Content-Type": "application/zip",
            "Content-Length": String(archive.length),
          },
          body: new Uint8Array(archive),
        }
      ),
      { params: Promise.resolve({ intakeId }) }
    );
    expect(uploadRes.status).toBe(200);

    // 3) 启动后台解压 + 全格式转译 + 扫描件视觉大模型直读
    const startRes = await actIntakeRoute(
      makeNextReq(`http://localhost:3111/api/admin/materials/intakes/${intakeId}`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${adminLogin.access_token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ action: "start" }),
      }),
      { params: Promise.resolve({ intakeId }) }
    );
    expect(startRes.status).toBe(202);

    await waitForMaterialIntakeIdle(intakeId);

    // 4) 验证流水线准确暂停在「可读目录树预览」(ready_for_review)，尚未越权直接跑建站抽取！
    const detailRes = await getIntakeDetailRoute(
      makeNextReq(`http://localhost:3111/api/admin/materials/intakes/${intakeId}`, {
        headers: { Authorization: `Bearer ${adminLogin.access_token}` },
      }),
      { params: Promise.resolve({ intakeId }) }
    );
    const detail = ((await detailRes.json()) as { data: MaterialIntakeDetail }).data;
    expect(detail.job.stage).toBe("ready_for_review");
    expect(detail.job.parse_result).toBeUndefined();
    expect(detail.job.progress.ready_files).toBe(4);
    expect(detail.job.progress.scanned_pages_recognized).toBe(1);
    expect(detail.tree).toHaveLength(1);
    expect(detail.tree[0].name).toBe("诺希资料");
    expect(detail.index_preview).toContain("扫描画册.pdf");
    expect(detail.index_preview).toContain("[LLM识图已转写]");

    // 验证扫描件 PDF 已被大模型直接识图并转写为带 [[p1]] 锚点与 Markdown 表格的可直接读取文件
    const pdfPreviewRes = await previewIntakeRoute(
      makeNextReq(
        `http://localhost:3111/api/admin/materials/intakes/${intakeId}/preview?path=${encodeURIComponent("诺希资料/02-过滤配件/袋式过滤器/扫描画册.pdf")}`,
        { headers: { Authorization: `Bearer ${adminLogin.access_token}` } }
      ),
      { params: Promise.resolve({ intakeId }) }
    );
    const pdfPreview = ((await pdfPreviewRes.json()) as { data: MaterialIntakePreviewPayload }).data;
    expect(pdfPreview.readable_path).toBe(
      "readable/诺希资料/02-过滤配件/袋式过滤器/扫描画册.pdf.md"
    );
    expect(pdfPreview.content).toContain("[[p1]]");
    expect(pdfPreview.content).toContain("ISUN-5V-H13");
    expect(pdfPreview.content).toContain("| 型号 | 过滤效率 | 初阻力 (Pa) |");
    expect(pdfPreview.media).toHaveLength(1);

    // 验证提取出的图片可通过受控接口读取，且拦截租户子账号
    const imgPath = pdfPreview.media[0].media_path;
    const imgOk = await mediaIntakeRoute(
      makeNextReq(
        `http://localhost:3111/api/admin/materials/intakes/${intakeId}/media?path=${encodeURIComponent(imgPath)}`,
        { headers: { Authorization: `Bearer ${adminLogin.access_token}` } }
      ),
      { params: Promise.resolve({ intakeId }) }
    );
    expect(imgOk.status).toBe(200);
    expect(imgOk.headers.get("Content-Type")).toBe("image/jpeg");

    const imgDenied = await mediaIntakeRoute(
      makeNextReq(
        `http://localhost:3111/api/admin/materials/intakes/${intakeId}/media?path=${encodeURIComponent(imgPath)}`,
        { headers: { Authorization: `Bearer ${tenantLogin.access_token}` } }
      ),
      { params: Promise.resolve({ intakeId }) }
    );
    expect(imgDenied.status).toBe(403);

    // 验证 Excel 工作簿预览包含结构化数据表行
    const xlsxPreviewRes = await previewIntakeRoute(
      makeNextReq(
        `http://localhost:3111/api/admin/materials/intakes/${intakeId}/preview?path=${encodeURIComponent("诺希资料/02-过滤配件/袋式过滤器/规格参数表.xlsx")}`,
        { headers: { Authorization: `Bearer ${adminLogin.access_token}` } }
      ),
      { params: Promise.resolve({ intakeId }) }
    );
    const xlsxPreview = ((await xlsxPreviewRes.json()) as { data: MaterialIntakePreviewPayload }).data;
    expect(xlsxPreview.csv_previews?.[0].rows[0]).toContain("ISUN-BAG-F9");

    // 5) 管理员在目录树预览中剔除「99-旧版作废」，仅勾选「02-过滤配件」与「03-车间实拍」并点击确认
    const confirmRes = await actIntakeRoute(
      makeNextReq(`http://localhost:3111/api/admin/materials/intakes/${intakeId}`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${adminLogin.access_token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          action: "confirm",
          selected_paths: [
            "诺希资料/02-过滤配件",
            "诺希资料/03-车间实拍",
          ],
        }),
      }),
      { params: Promise.resolve({ intakeId }) }
    );
    expect(confirmRes.status).toBe(202);

    await waitForMaterialIntakeIdle(intakeId);

    const readyDetailRes = await getIntakeDetailRoute(
      makeNextReq(`http://localhost:3111/api/admin/materials/intakes/${intakeId}`, {
        headers: { Authorization: `Bearer ${adminLogin.access_token}` },
      }),
      { params: Promise.resolve({ intakeId }) }
    );
    const readyDetail = ((await readyDetailRes.json()) as { data: MaterialIntakeDetail }).data;
    expect(readyDetail.job.stage).toBe("draft_ready");
    const parseResult = readyDetail.job.parse_result!;
    expect(parseResult).toBeDefined();

    // 验证：扫描件 PDF 的 ISUN-5V-H13 与 Excel 表格的 ISUN-BAG-F9 均被提取，且未勾选的 OLD-999 被排除！
    const skus = parseResult.draft.products.map((p) => p.sku);
    expect(skus).toContain("ISUN-5V-H13");
    expect(skus).toContain("ISUN-BAG-F9");
    expect(skus).not.toContain("OLD-999");
    expect(
      parseResult.skipped.some(
        (s) => s.path.includes("99-旧版作废/旧资料.md") && s.reason.includes("未勾选")
      )
    ).toBe(true);

    // 验证：父目录名「袋式过滤器」自动为未显式给出分类的扫描件产品补齐分类语义
    const scannedProd = parseResult.draft.products.find((p) => p.sku === "ISUN-5V-H13")!;
    expect(scannedProd.categorySlug).not.toBe("core-equipment");

    // 6) 提交正式建站，验证可读目录树（INDEX.md + readable/）被完整归档至站点 dossier/raw/normalized/
    const createdSite = await createSiteFromMaterials(
      {
        slug: "isun-intake-demo",
        domain: "https://isun-intake.example.com",
        locales: ["en", "zh"],
        default_locale: "zh",
        upload_id: parseResult.upload_id,
        intake_id: intakeId,
        materials: parseResult.draft,
      },
      {
        actor: "admin",
        authorize: () => undefined,
      }
    );
    expect(createdSite.slug).toBe("isun-intake-demo");
    expect(createdSite.products_count).toBe(2);

    const archivedIndex = join(
      root,
      "workspaces",
      "isun-intake-demo",
      "dossier",
      "raw",
      "normalized",
      "INDEX.md"
    );
    const archivedReadablePdfMd = join(
      root,
      "workspaces",
      "isun-intake-demo",
      "dossier",
      "raw",
      "normalized",
      "readable",
      "诺希资料",
      "02-过滤配件",
      "袋式过滤器",
      "扫描画册.pdf.md"
    );
    expect(existsSync(archivedIndex)).toBe(true);
    expect(existsSync(archivedReadablePdfMd)).toBe(true);
  });
});
