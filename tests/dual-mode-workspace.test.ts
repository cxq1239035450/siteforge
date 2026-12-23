import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";
import { CreateSiteFromDossierInputSchema } from "@siteforge/contracts";
import {
  findSiteForgeRoot,
  inspectCustomizedSiteFiles,
  resolveTenantWorkspacePaths,
} from "@siteforge/generator";
import {
  approveFaqProposal,
  createAndProvisionSite,
  ejectTenantStandalone,
  syncTenantWorkspace,
  executeSiteMaintenance,
  queryTenantInquiries,
} from "../apps/platform/src/lib/admin-service";
import { promoteVersion } from "../apps/platform/src/lib/release-store";
import { POST as submitInquiry } from "../apps/platform/src/app/api/inquiries/route";

function collectAllFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const abs = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectAllFiles(abs));
    } else {
      results.push(abs);
    }
  }
  return results;
}

describe("单工作区双分区 (dossier + 双态裁剪 site + 哈希防覆盖同步)", () => {
  let root: string;
  const slug = "acme-robotics";
  const input = CreateSiteFromDossierInputSchema.parse({
    slug,
    brand_en: "Acme Robotics",
    brand_zh: "艾克姆机器人",
    legal_name: "Acme Industrial Robotics Co., Ltd.",
    domain: "https://acme-robotics.example.com",
    locales: ["en", "zh"],
    default_locale: "en",
    contact_email: "eng@acme-robotics.example.com",
    contact_phone: "+86-755-88889999",
    address_en: "No. 99 Tech Road, Shenzhen, China",
    address_zh: "中国深圳市科技路 99 号",
    certifications: ["ISO 9001:2015", "CE Machinery"],
    initial_product_name_en: "6-Axis Robotic Grinding Cell",
    initial_product_name_zh: "六轴机器人打磨工作站",
    initial_product_sku: "RG-600",
    initial_specs_markdown:
      "| Repeatability | ±0.03 | mm | manual.pdf#p4 |\n| Payload | 25 | kg | manual.pdf#p6 |\n| Power | 7.5 | kW | manual.pdf#p8 |",
  });

  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), "sf-dual-mode-"));
    mkdirSync(join(root, "workspaces"));
    vi.spyOn(process, "cwd").mockReturnValue(root);
    await createAndProvisionSite(input);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(root, { recursive: true, force: true });
  });

  it("建站时一次性生成 dossier 企业资料区与零母仓依赖的双态独立站 site 区", () => {
    const paths = resolveTenantWorkspacePaths(root, slug);

    // 顶层工作区严格仅包含 dossier 与 site 两大分区
    const topDirs = readdirSync(paths.workspaceDir).sort();
    expect(topDirs).toEqual(["dossier", "site"]);

    // 1. 企业资料分区完整性
    expect(existsSync(paths.dossierFile)).toBe(true);
    expect(existsSync(paths.blueprintFile)).toBe(false);
    expect(existsSync(paths.structureFile)).toBe(true);
    expect(existsSync(paths.designFile)).toBe(true);
    expect(existsSync(paths.intakeFile)).toBe(true);
    expect(existsSync(paths.rawMediaDir)).toBe(true);

    // 2. 双态裁剪独立站分区完整性
    expect(existsSync(join(paths.siteDir, "package.json"))).toBe(true);
    expect(existsSync(join(paths.siteDir, "next.config.ts"))).toBe(true);
    expect(existsSync(join(paths.siteDir, "scripts", "build-target.mjs"))).toBe(
      true
    );
    expect(existsSync(join(paths.siteDir, "Dockerfile"))).toBe(true);
    expect(existsSync(paths.siteManifestLockFile)).toBe(true);
    expect(existsSync(paths.siteCompiledJsonFile)).toBe(true);
    expect(existsSync(paths.siteRobotsFile)).toBe(true);
    expect(existsSync(paths.siteSitemapFile)).toBe(true);

    // 3. 验证零母仓私有包依赖（放到任意外部服务器可独立安装构建）
    const siteFiles = collectAllFiles(paths.siteDir);
    for (const file of siteFiles) {
      const content = readFileSync(file, "utf-8");
      expect(content).not.toContain("@siteforge/");
      expect(content).not.toContain("workspace:*");
    }

    // 4. 验证双态裁剪配置与 generateStaticParams 静态预渲染入口
    const nextCfg = readFileSync(join(paths.siteDir, "next.config.ts"), "utf-8");
    expect(nextCfg).toContain('output: isStaticExport ? "export" : "standalone"');
    const dynamicPage = readFileSync(
      join(paths.siteDir, "src", "app", "[locale]", "[[...slug]]", "page.tsx"),
      "utf-8"
    );
    expect(dynamicPage).toContain("export const dynamicParams = false;");
    expect(dynamicPage).toContain("export function generateStaticParams()");
  });

  it("方案四哈希防覆盖：保护人工定制的独立站代码，同时正常更新 FAQ 数据并支持强制重置", async () => {
    const paths = resolveTenantWorkspacePaths(root, slug);
    const customTarget = join(
      paths.siteDir,
      "src",
      "components",
      "BlockRenderer.tsx"
    );
    const customBanner =
      "// VIP CUSTOMIZED COMPONENT — DO NOT OVERWRITE\n" +
      readFileSync(customTarget, "utf-8");
    writeFileSync(customTarget, customBanner, "utf-8");

    expect(inspectCustomizedSiteFiles(paths.siteDir)).toEqual([
      "src/components/BlockRenderer.tsx",
    ]);

    const beforeSiteJson = JSON.parse(
      readFileSync(paths.siteCompiledJsonFile, "utf-8")
    );
    const beforeFaqCount =
      beforeSiteJson.pages
        .find((p: { route: string }) => p.route === "/en")
        ?.blocks.find(
          (b: { blockType: string }) => b.blockType === "BuyerFaqAccordionBlock"
        )?.props.items.length ?? 0;

    // 巡检并审批通过一条新 FAQ，应更新 dossier.json 与 site/src/data/site.json，但不覆盖定制代码
    const sweep = await executeSiteMaintenance(slug);
    expect(sweep.proposals.length).toBeGreaterThan(0);
    await approveFaqProposal(slug, sweep.proposals[0].id);

    expect(readFileSync(customTarget, "utf-8")).toContain(
      "VIP CUSTOMIZED COMPONENT"
    );
    const updatedSiteJson = JSON.parse(
      readFileSync(paths.siteCompiledJsonFile, "utf-8")
    );
    const homeEn = updatedSiteJson.pages.find(
      (p: { route: string }) => p.route === "/en"
    );
    const faqBlock = homeEn.blocks.find(
      (b: { blockType: string }) => b.blockType === "BuyerFaqAccordionBlock"
    );
    expect(faqBlock.props.items.length).toBe(beforeFaqCount + 1);

    // 常规增量同步：报告定制文件已被保护跳过
    await expect(ejectTenantStandalone(slug)).rejects.toThrow("交付被阻止");
    const syncRes = await syncTenantWorkspace(slug);
    expect(syncRes.skipped_customized_files).toEqual([
      "src/components/BlockRenderer.tsx",
    ]);
    expect(readFileSync(customTarget, "utf-8")).toContain(
      "VIP CUSTOMIZED COMPONENT"
    );

    // 强制同步 (force: true)：恢复为标准母版并清空定制计数
    const forcedRes = await syncTenantWorkspace(slug, { force: true });
    expect(forcedRes.skipped_customized_files).toEqual([]);
    expect(readFileSync(customTarget, "utf-8")).not.toContain(
      "VIP CUSTOMIZED COMPONENT"
    );
    expect(inspectCustomizedSiteFiles(paths.siteDir)).toEqual([]);
  });

  it("公开询盘与回流 Webhook 统一归档至工作区 dossier/inquiries/inquiries.jsonl", async () => {
    const paths = resolveTenantWorkspacePaths(root, slug);
    const req = new Request("http://localhost:3111/api/inquiries", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tenantId: slug,
        locale: "zh",
        fullName: "张工 · 华南精密制造",
        email: "zhang@precision.example.cn",
        phone: "13800138000",
        requirements: "铝合金壳体去毛刺打磨，尺寸 240x180x65mm，节拍 45 秒/件",
      }),
    }) as unknown as NextRequest;

    expect((await submitInquiry(req.clone() as NextRequest)).status).toBe(400);
    expect(existsSync(paths.inquiriesFile)).toBe(false);
    // 仅在独立测试目录模拟旧站已有正式版本，检查回流询盘仍可归档。
    promoteVersion(paths, paths.siteDir, randomUUID(), "test");
    const res = await submitInquiry(req);
    expect(res.status).toBe(200);
    expect(existsSync(paths.inquiriesFile)).toBe(true);

    const queried = queryTenantInquiries(slug, { keyword: "铝合金" });
    expect(queried.total).toBe(1);
    expect(queried.list[0].full_name).toBe("张工 · 华南精密制造");
  });
});

describe("数据根目录定位", () => {
  const original = process.env.SITEFORGE_ROOT;
  afterEach(() => {
    if (original === undefined) delete process.env.SITEFORGE_ROOT;
    else process.env.SITEFORGE_ROOT = original;
  });

  it("SITEFORGE_ROOT 仅在未显式传入起点时生效，且目录必须存在", () => {
    const dataRoot = mkdtempSync(join(tmpdir(), "sf-root-"));
    const other = mkdtempSync(join(tmpdir(), "sf-other-"));
    mkdirSync(join(other, "workspaces"));
    try {
      process.env.SITEFORGE_ROOT = dataRoot;
      expect(findSiteForgeRoot()).toBe(dataRoot);
      expect(findSiteForgeRoot(other)).toBe(other);
      process.env.SITEFORGE_ROOT = join(dataRoot, "missing");
      expect(findSiteForgeRoot()).not.toBe(join(dataRoot, "missing"));
    } finally {
      rmSync(dataRoot, { recursive: true, force: true });
      rmSync(other, { recursive: true, force: true });
    }
  });
});
