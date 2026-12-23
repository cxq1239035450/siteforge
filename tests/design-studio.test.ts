import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";

const agentMock = vi.hoisted(() => ({
  getAgentStatus: vi.fn(() => ({ configured: false, provider: "none", engine: "none" })),
  runAgentTask: vi.fn(),
}));
vi.mock("@siteforge/adapters/src/agent", () => agentMock);
import {
  CreateSiteFromDossierInputSchema,
  ThemeOverridesSchema,
} from "@siteforge/contracts";
import { BlockRenderer, resolveStorefrontTheme } from "@siteforge/storefront-ui";
import { resolveTenantWorkspacePaths } from "@siteforge/generator";
import { authenticateAccount, createTenantSubAccount } from "../apps/platform/src/lib/admin-auth";
import { createAndProvisionSite } from "../apps/platform/src/lib/admin-service";
import {
  GET as getStudio,
  POST as postStudioAction,
  PUT as putStudio,
} from "../apps/platform/src/app/api/admin/sites/[slug]/design-studio/route";
import { POST as postOptimize } from "../apps/platform/src/app/api/admin/sites/[slug]/optimize/route";

const platformRequire = createRequire(join(process.cwd(), "apps/platform/package.json"));
const { createElement } = platformRequire("react");
const { renderToStaticMarkup } = platformRequire("react-dom/server");

const slug = "studio-demo";
const siteInput = CreateSiteFromDossierInputSchema.parse({
  slug,
  brand_en: "Studio Robotics",
  brand_zh: "工坊机器人",
  legal_name: "Studio Robotics Precision Co., Ltd.",
  domain: "https://studio-robotics.example.com",
  locales: ["en", "zh"],
  default_locale: "en",
  contact_email: "sales@studio-robotics.example.com",
  contact_phone: "+86-755-88881234",
  address_en: "No. 88 Innovation Park, Shenzhen",
  address_zh: "中国深圳市创新园 88 号",
  certifications: ["ISO 9001:2015", "CE"],
  initial_product_name_en: "SR-500 CNC Polishing Cell",
  initial_product_name_zh: "SR-500 数控抛光单元",
  initial_product_sku: "SR-500",
  initial_specs_markdown:
    "| Repeatability | ±0.02 | mm | spec.pdf#p2 |\n| Payload | 20 | kg | spec.pdf#p3 |",
});

function req(path: string, token?: string, method = "GET", body?: unknown) {
  return new Request("http://127.0.0.1:3111/api/admin/sites/" + path, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  }) as unknown as NextRequest;
}

const ctx = (target: string) => ({ params: Promise.resolve({ slug: target }) });

describe("方案二：区块级可视化设计台、白名单 CSS 变量与选区级 AI 局部改版", () => {
  let root: string;
  const envBackup = {
    SITEFORGE_AUTH_SECRET: process.env.SITEFORGE_AUTH_SECRET,
    SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD: process.env.SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD,
    SITEFORGE_BOOTSTRAP_TENANT_PASSWORD: process.env.SITEFORGE_BOOTSTRAP_TENANT_PASSWORD,
    AGENT_PROVIDER: process.env.AGENT_PROVIDER,
    MASTRA_API_URL: process.env.MASTRA_API_URL,
  };

  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), "sf-studio-"));
    mkdirSync(join(root, "workspaces"), { recursive: true });
    process.env.SITEFORGE_AUTH_SECRET = "test-studio-secret-2026";
    process.env.SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD = "test-studio-admin-pw";
    process.env.SITEFORGE_BOOTSTRAP_TENANT_PASSWORD = "test-studio-tenant-pw";
    vi.spyOn(process, "cwd").mockReturnValue(root);
    await createAndProvisionSite(siteInput);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    for (const [k, v] of Object.entries(envBackup)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    rmSync(root, { recursive: true, force: true });
  });

  it("ThemeOverrides 白名单安全映射为 CSS 变量，BlockRenderer 仅在 inspectable=true 时注入定位锚点", () => {
    expect(ThemeOverridesSchema.safeParse({ containerMaxPx: 1320, sectionPyPx: 72, cardRadiusPx: 16, headingScale: 1.15 }).success).toBe(true);
    expect(ThemeOverridesSchema.safeParse({ containerMaxPx: 4000 }).success).toBe(false);
    expect(ThemeOverridesSchema.safeParse({ arbitraryCss: "evil" }).success).toBe(false);

    const theme = resolveStorefrontTheme({
      primaryColor: "#0F172A",
      accentColor: "#1D4ED8",
      themeOverrides: {
        containerMaxPx: 1360,
        sectionPyPx: 80,
        cardRadiusPx: 14,
        headingScale: 1.1,
        headingLetterSpacingEm: -0.03,
        borderWidthPx: 2,
      },
    });
    expect(theme.style["--sf-container-max"]).toBe("1360px");
    expect(theme.style["--sf-section-py"]).toBe("80px");
    expect(theme.style["--sf-card-radius-override"]).toBe("14px");
    expect(theme.style["--sf-heading-scale"]).toBe("1.1");
    expect(theme.style["--sf-heading-tracking"]).toBe("-0.03em");
    expect(theme.style["--sf-border-width-override"]).toBe("2px");

    const sampleBlock = [
      {
        blockId: "home-en-hero",
        blockType: "HeroMetricsBlock",
        props: {
          headline: "Precision Robotics",
          primaryCtaLabel: "Contact",
          primaryCtaHref: "/en/contact",
          metrics: [],
        },
        presentation: { variant: "bento-showcase" },
      },
    ];
    const publicHtml = renderToStaticMarkup(createElement(BlockRenderer, { blocks: sampleBlock }));
    expect(publicHtml).not.toContain("data-sf-block-id");

    const studioHtml = renderToStaticMarkup(
      createElement(BlockRenderer, { blocks: sampleBlock, inspectable: true })
    );
    expect(studioHtml).toContain('data-sf-block-id="home-en-hero"');
    expect(studioHtml).toContain('data-sf-block-type="HeroMetricsBlock"');
  });

  it("双角色权限隔离 + 保存生成隔离候选 + 白名单变量落盘 + 对比度阻断 + 撤销恢复", async () => {
    const adminToken = authenticateAccount("admin", "test-studio-admin-pw").access_token;
    createTenantSubAccount({
      username: "studio_ops",
      password: "StudioOps@2026",
      display_name: "Studio Ops",
      assigned_sites: [slug],
    });
    const tenantToken = authenticateAccount("studio_ops", "StudioOps@2026").access_token;

    // 1. 匿名 401，授权租户 GET 只读、PUT/撤销 403
    expect((await getStudio(req(`${slug}/design-studio`), ctx(slug))).status).toBe(401);
    const tenantGet = await getStudio(req(`${slug}/design-studio`, tenantToken), ctx(slug));
    expect(tenantGet.status).toBe(200);
    const tenantData = (await tenantGet.json()).data;
    expect(tenantData.can_manage).toBe(false);
    expect(tenantData.pages.length).toBeGreaterThan(0);

    const tenantPut = await putStudio(
      req(`${slug}/design-studio`, tenantToken, "PUT", { theme_overrides: { containerMaxPx: 1280 } }),
      ctx(slug)
    );
    expect(tenantPut.status).toBe(403);

    // 2. 非法 CSS 变量范围返回 400
    const badRange = await putStudio(
      req(`${slug}/design-studio`, adminToken, "PUT", { theme_overrides: { containerMaxPx: 9999 } }),
      ctx(slug)
    );
    expect(badRange.status).toBe(400);

    // 3. 低对比度配色触发 422 硬阻断
    const lowContrast = await putStudio(
      req(`${slug}/design-studio`, adminToken, "PUT", {
        design_tokens: { primaryColor: "#E2E8F0", accentColor: "#F1F5F9" },
      }),
      ctx(slug)
    );
    expect(lowContrast.status).toBe(422);

    // 4. 管理员合法保存：生成隔离候选、写入 design.json 并签发预览 Cookie
    const saveRes = await putStudio(
      req(`${slug}/design-studio`, adminToken, "PUT", {
        design_tokens: {
          surfaceMood: "dark-tech",
          density: "compact",
          buttonStyle: "pill",
          heroVariant: "bento-showcase",
        },
        theme_overrides: { containerMaxPx: 1320, sectionPyPx: 56 },
        block_variants: {
          "home-en-factory": { variant: "split-showcase", tone: "dark" },
        },
      }),
      ctx(slug)
    );
    expect(saveRes.status).toBe(200);
    expect(saveRes.headers.get("set-cookie") ?? "").toContain("sf_preview=");
    const saved = (await saveRes.json()).data;
    expect(saved.candidate_run_id).toBeTruthy();
    expect(saved.state.design_tokens.surfaceMood).toBe("dark-tech");
    expect(saved.state.theme_overrides.containerMaxPx).toBe(1320);
    expect(saved.state.can_undo).toBe(true);

    const paths = resolveTenantWorkspacePaths(root, slug);
    expect(existsSync(paths.legacyOverridesFile)).toBe(false);
    expect(JSON.parse(readFileSync(paths.designFile, "utf8")).designTokens.themeOverrides).toEqual({
      containerMaxPx: 1320,
      sectionPyPx: 56,
    });

    // 5. 撤销恢复上一份配置
    const undoRes = await postStudioAction(
      req(`${slug}/design-studio`, adminToken, "POST", { action: "undo" }),
      ctx(slug)
    );
    expect(undoRes.status).toBe(200);
    const undone = (await undoRes.json()).data;
    expect(undone.state.can_undo).toBe(false);
    expect(undone.state.theme_overrides).toEqual({});
  });

  it("选区级 AI 局部改版（target_block_id）仅更新选中区块 presentation 并生成隔离候选", async () => {
    const adminToken = authenticateAccount("admin", "test-studio-admin-pw").access_token;
    agentMock.getAgentStatus.mockReturnValue({ configured: true, provider: "codex-cli", engine: "codex-cli" });
    agentMock.runAgentTask.mockResolvedValue({
      text: JSON.stringify({
        variant: "editorial-dossier",
        tone: "dark",
        columns: "keep",
        media_ratio: "4:3",
        reply: "已将工厂实景区块切换为深底杂志档案版式。",
      }),
      engine: "codex-cli",
      runId: "run-block-patch-1",
    });

    const optRes = await postOptimize(
      req(`${slug}/optimize`, adminToken, "POST", {
        message: "把这个工厂区块改成深色杂志档案风格",
        target_block_id: "home-en-factory",
        target_block_type: "FactoryProofGalleryBlock",
      }),
      ctx(slug)
    );
    expect(optRes.status).toBe(200);
    expect(agentMock.runAgentTask).toHaveBeenCalledTimes(1);
    const body = (await optRes.json()).data;
    expect(body.turn.status).toBe("applied");
    expect(body.turn.build_run_id).toBeTruthy();
    expect(body.turn.changes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ field: "block_variant", after: "editorial-dossier" }),
        expect.objectContaining({ field: "block_tone", after: "dark" }),
        expect.objectContaining({ field: "block_media_ratio", after: "4:3" }),
      ])
    );
    expect(optRes.headers.get("set-cookie") ?? "").toContain("sf_preview=");
  });
});
