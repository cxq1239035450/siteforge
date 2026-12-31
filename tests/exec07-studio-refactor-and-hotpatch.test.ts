import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const agentMock = vi.hoisted(() => ({
  getAgentStatus: vi.fn(() => ({ configured: false, provider: "none", engine: "none" })),
  runAgentTask: vi.fn(),
  agentSupportsImages: vi.fn(() => false),
}));
vi.mock("@siteforge/adapters/src/agent", () => agentMock);

import {
  CreateSiteFromDossierInputSchema,
  EnterpriseDossierSchema,
  type EnterpriseDossier,
} from "@siteforge/contracts";
import { SiteGeneratorEngine, resolveTenantWorkspacePaths } from "@siteforge/generator";
import { IngestorEngine } from "@siteforge/ingestor";
import { authenticateAccount, createTenantSubAccount } from "../apps/platform/src/lib/admin-auth";
import { createAndProvisionSite } from "../apps/platform/src/lib/admin-service";
import {
  type DesignStudioStateWithRevisions,
  readDesignStudioState,
} from "../apps/platform/src/lib/design-studio";
import { loadSharpInProcess } from "../apps/platform/src/lib/material-media";
import {
  computeCompileManifestCacheKey,
  createMemoizedSiteGenerator,
  runSiteBuild,
} from "../apps/platform/src/lib/site-build-orchestrator";
import {
  GET as getDesignStudio,
  POST as postDesignStudio,
  PUT as putDesignStudio,
} from "../apps/platform/src/app/api/admin/sites/[slug]/design-studio/route";
import {
  GET as getSiteMedia,
  POST as postSiteMedia,
} from "../apps/platform/src/app/api/admin/sites/[slug]/media/route";
import {
  applyPreviewHotPatch,
  isSafeHotPatchCssProperty,
  isTrustedPreviewOrigin,
  shouldMountPreviewHotPatchBridge,
} from "../apps/platform/src/components/PreviewHotPatchBridge";

const SLUG = "exec07-studio-demo";

const SITE_INPUT = CreateSiteFromDossierInputSchema.parse({
  slug: SLUG,
  brand_en: "Atlas Precision Robotics",
  brand_zh: "阿特拉斯精密机器人",
  legal_name: "Atlas Precision Robotics Co., Ltd.",
  domain: "https://atlas-exec07.example.com",
  locales: ["en", "zh"],
  default_locale: "en",
  contact_email: "rfq@atlas-exec07.example.com",
  contact_phone: "+86-755-66008811",
  address_en: "No. 18 Automation Road, Shenzhen",
  address_zh: "中国深圳市自动化大道 18 号",
  certifications: ["ISO 9001:2015", "CE"],
  initial_product_name_en: "AR-200 Welding Cobot",
  initial_product_name_zh: "AR-200 协作焊接机器人",
  initial_product_sku: "AR-200",
  initial_specs_markdown:
    "| Repeatability | ±0.03 | mm | datasheet.pdf#p2 |\n| Reach | 1300 | mm | datasheet.pdf#p3 |",
});

function jsonReq(path: string, token?: string, method = "GET", body?: unknown): NextRequest {
  return new Request(`http://127.0.0.1:3111/api/admin/sites/${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  }) as unknown as NextRequest;
}

function multipartMediaReq(
  slug: string,
  formData: FormData,
  token?: string
): NextRequest {
  return new Request(`http://127.0.0.1:3111/api/admin/sites/${slug}/media`, {
    method: "POST",
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: formData,
  }) as unknown as NextRequest;
}

const routeCtx = (target: string) => ({ params: Promise.resolve({ slug: target }) });

/** 构造真实可解码的 PNG 或 JPEG 二进制图片（使用仓库内置 sharp）。 */
async function createRealTestImage(format: "png" | "jpeg"): Promise<Buffer> {
  const sharpFactory = loadSharpInProcess();
  if (!sharpFactory) {
    throw new Error("Expected sharp to be installed in test runtime");
  }
  const pipeline = sharpFactory({
    create: {
      width: 120,
      height: 80,
      channels: 3,
      background: { r: 28, g: 78, b: 140 },
    },
  });
  return format === "png" ? pipeline.png().toBuffer() : pipeline.jpeg({ quality: 85 }).toBuffer();
}

/** 构造支持 `applyPreviewHotPatch` 验证的最小可测试 DOM 桩（零外部 jsdom 依赖）。 */
function createMockPreviewDocument() {
  interface MockElement {
    tagName: string;
    dataset: Record<string, string | undefined>;
    attributes: Map<string, string>;
    classes: Set<string>;
    styleMap: Map<string, string>;
    style: {
      display: string;
      setProperty: (k: string, v: string) => void;
      removeProperty: (k: string) => void;
      getPropertyValue: (k: string) => string;
    };
    classList: {
      add: (...cls: string[]) => void;
      remove: (...cls: string[]) => void;
      contains: (cls: string) => boolean;
    };
    textContent: string;
    children: MockElement[];
    parentElement: MockElement | null;
    nextElementSibling: MockElement | null;
    setAttribute: (k: string, v: string) => void;
    getAttribute: (k: string) => string | null;
    removeAttribute: (k: string) => void;
    querySelector: (selector: string) => MockElement | null;
    querySelectorAll: (selector: string) => MockElement[];
    after: (node: MockElement) => void;
  }

  const makeEl = (
    tagName: string,
    opts?: {
      dataset?: Record<string, string>;
      classes?: string[];
      text?: string;
    }
  ): MockElement => {
    const attributes = new Map<string, string>();
    const classes = new Set<string>(opts?.classes ?? []);
    const styleMap = new Map<string, string>();
    const el: MockElement = {
      tagName: tagName.toUpperCase(),
      dataset: { ...(opts?.dataset ?? {}) },
      attributes,
      classes,
      styleMap,
      style: {
        display: "",
        setProperty: (k: string, v: string) => {
          styleMap.set(k, v);
        },
        removeProperty: (k: string) => {
          styleMap.delete(k);
        },
        getPropertyValue: (k: string) => styleMap.get(k) ?? "",
      },
      classList: {
        add: (...names: string[]) => {
          for (const n of names) classes.add(n);
        },
        remove: (...names: string[]) => {
          for (const n of names) classes.delete(n);
        },
        contains: (name: string) => classes.has(name),
      },
      textContent: opts?.text ?? "",
      children: [],
      parentElement: null,
      nextElementSibling: null,
      setAttribute: (k: string, v: string) => {
        attributes.set(k, v);
      },
      getAttribute: (k: string) => attributes.get(k) ?? null,
      removeAttribute: (k: string) => {
        attributes.delete(k);
      },
      querySelector: (selector: string) => el.querySelectorAll(selector)[0] ?? null,
      querySelectorAll: (selector: string) => {
        const selectors = selector.split(",").map((s) => s.trim());
        const results: MockElement[] = [];
        const walk = (node: MockElement) => {
          for (const child of node.children) {
            const matched = selectors.some((sel) => {
              if (sel === "[data-sf-inspectable]") return child.attributes.has("data-sf-inspectable");
              if (sel === ".sf-storefront") return child.classes.has("sf-storefront");
              if (sel === "main") return child.tagName === "MAIN";
              if (sel === "header.sf-site-header") {
                return child.tagName === "HEADER" && child.classes.has("sf-site-header");
              }
              if (sel === "footer.sf-site-footer") {
                return child.tagName === "FOOTER" && child.classes.has("sf-site-footer");
              }
              if (sel === "[data-sf-block-id]") return Boolean(child.dataset.sfBlockId);
              if (sel === "[data-sf-target]") return Boolean(child.dataset.sfTarget);
              if (sel === "[data-sf-orig-text]") return child.dataset.sfOrigText !== undefined;
              if (sel.startsWith(".")) return child.classes.has(sel.slice(1));
              return false;
            });
            if (matched) results.push(child);
            walk(child);
          }
        };
        walk(el);
        return results;
      },
      after: () => undefined,
    };
    return el;
  };

  const root = makeEl("div", { classes: ["sf-storefront"] });
  root.setAttribute("data-sf-inspectable", "true");
  const header = makeEl("header", { classes: ["sf-site-header"] });
  const main = makeEl("main");

  const heroSection = makeEl("section", {
    dataset: {
      sfBlockId: "home-en-hero",
      sfTarget: "home-en-hero",
      sfBlockType: "HeroMetricsBlock",
    },
  });
  const heroTitle = makeEl("h1", { classes: ["sf-hero-title"], text: "Original Hero Headline" });
  heroTitle.parentElement = heroSection;
  heroSection.children.push(heroTitle);

  const factorySection = makeEl("section", {
    dataset: {
      sfBlockId: "home-en-factory",
      sfTarget: "home-en-factory",
      sfBlockType: "FactoryProofGalleryBlock",
    },
  });
  const factoryHeading = makeEl("h2", { classes: ["sf-section-title"], text: "Original Factory Heading" });
  factoryHeading.parentElement = factorySection;
  factorySection.children.push(factoryHeading);

  main.children.push(heroSection, factorySection);
  heroSection.parentElement = main;
  factorySection.parentElement = main;
  root.children.push(header, main);
  header.parentElement = root;
  main.parentElement = root;

  const docRoot = makeEl("html");
  docRoot.children.push(root);
  const doc = {
    documentElement: docRoot,
    querySelector: (selector: string) => docRoot.querySelector(selector),
    querySelectorAll: (selector: string) => docRoot.querySelectorAll(selector),
  } as unknown as Document;

  return { doc, root, header, heroSection, heroTitle, factorySection, factoryHeading };
}

describe("EXEC-07：编译缓存、统一多步版本栈、原地媒体上传安全与 <50ms 预览热补丁桥", () => {
  let root: string;
  const envBackup = {
    SITEFORGE_AUTH_SECRET: process.env.SITEFORGE_AUTH_SECRET,
    SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD: process.env.SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD,
    SITEFORGE_BOOTSTRAP_TENANT_PASSWORD: process.env.SITEFORGE_BOOTSTRAP_TENANT_PASSWORD,
  };

  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), "sf-exec07-"));
    mkdirSync(join(root, "workspaces"), { recursive: true });
    process.env.SITEFORGE_AUTH_SECRET = "exec07-test-secret-2026";
    process.env.SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD = "exec07-admin-password";
    process.env.SITEFORGE_BOOTSTRAP_TENANT_PASSWORD = "exec07-tenant-password";
    vi.spyOn(process, "cwd").mockReturnValue(root);
    await createAndProvisionSite(SITE_INPUT);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    for (const [k, v] of Object.entries(envBackup)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    rmSync(root, { recursive: true, force: true });
  });

  it("1. compileSiteManifest 哈希记忆化：同输入命中缓存并隔离克隆、dossier/design/structure 变更失效，单次构建编译 <= 2 次", async () => {
    const dossier: EnterpriseDossier = EnterpriseDossierSchema.parse({
      tenantId: "memo-check",
      brandName: { en: "Memo Valve", zh: "缓存阀门" },
      legalName: "Memo Valve Co., Ltd.",
      locales: ["en", "zh"],
      defaultLocale: "en",
      domain: "https://memo-check.example.com",
      contact: { email: "sales@memo-check.example.com", phone: "+86-755-1234", addresses: [] },
      trustSignals: { certifications: ["ISO 9001"], factoryMetrics: [], clientRegions: [] },
      categories: [{ slug: "valves", names: { en: "Valves", zh: "阀门" } }],
      products: [
        {
          slug: "v-100",
          sku: "V-100",
          categorySlug: "valves",
          names: { en: "Ball Valve V-100", zh: "球阀 V-100" },
          summaries: { en: "PN40 forged valve.", zh: "PN40 锻造球阀。" },
          specs: [
            {
              key: "pressure",
              label: { en: "Pressure", zh: "压力" },
              value: "40",
              unit: "bar",
              verifiedSource: "spec.pdf#p1",
            },
          ],
          applications: [],
          mediaAssets: [],
          faqs: [],
        },
      ],
    });
    const blueprint = await new IngestorEngine().buildTemplateBlueprint({
      baseTemplateId: "b2b-industrial-payload-v2",
    });

    const key1 = computeCompileManifestCacheKey(dossier, blueprint);
    const key2 = computeCompileManifestCacheKey(structuredClone(dossier), structuredClone(blueprint));
    expect(key1).toBe(key2);

    const memoized = createMemoizedSiteGenerator();
    const first = memoized.engine.compileSiteManifest(dossier, blueprint);
    // 篡改返回对象绝不污染缓存
    first.brandName.en = "MUTATED_IN_CALLER";
    const second = memoized.engine.compileSiteManifest(dossier, blueprint);
    const third = memoized.engine.compileSiteManifest(dossier, blueprint);
    expect(second.brandName.en).toBe("Memo Valve");
    expect(third.pages.length).toBe(first.pages.length);
    expect(memoized.getStats()).toEqual({ hits: 2, misses: 1, compiles: 1, entries: 1 });

    // 修改 design 层 -> 缓存失效
    const nextDesign = structuredClone(blueprint);
    nextDesign.designTokens.primaryColor = "#1E3A8A";
    expect(computeCompileManifestCacheKey(dossier, nextDesign)).not.toBe(key1);
    memoized.engine.compileSiteManifest(dossier, nextDesign);
    expect(memoized.getStats().compiles).toBe(2);

    // 修改 structure 层 -> 缓存失效
    const nextStructure = structuredClone(blueprint);
    nextStructure.hiddenBlocks = ["FactoryProofGalleryBlock"];
    expect(computeCompileManifestCacheKey(dossier, nextStructure)).not.toBe(key1);
    memoized.engine.compileSiteManifest(dossier, nextStructure);
    expect(memoized.getStats().compiles).toBe(3);

    // 修改 dossier -> 缓存失效
    const nextDossier = structuredClone(dossier);
    nextDossier.brandName.en = "Memo Valve Updated";
    expect(computeCompileManifestCacheKey(nextDossier, blueprint)).not.toBe(key1);
    memoized.engine.compileSiteManifest(nextDossier, blueprint);
    expect(memoized.getStats().compiles).toBe(4);

    // 编排器端到端实测：单次 rebuild 构建对底层 SiteGeneratorEngine.prototype.compileSiteManifest 实际编译次数 <= 2
    const compileSpy = vi.spyOn(SiteGeneratorEngine.prototype, "compileSiteManifest");
    await runSiteBuild({
      workspaceRoot: root,
      slug: "memo-build-run",
      mode: "rebuild",
      source: "cli",
      dossier: { ...dossier, tenantId: "memo-build-run", domain: "https://memo-build-run.example.com" },
      reworkEnabled: false,
      modelReview: false,
      collectReference: async () => ({
        blueprint: structuredClone(blueprint),
        skipped: true,
        summary: "复用已存蓝图验证编排器记忆化",
      }),
    });
    expect(compileSpy.mock.calls.length).toBeLessThanOrEqual(2);
    expect(compileSpy.mock.calls.length).toBeGreaterThanOrEqual(1);
  });

  it("2. 统一追加式多步版本栈：连续保存 3 步 -> 多步撤销/重做/分支追加/任意快照恢复且无单步 409 冲突", async () => {
    const adminToken = authenticateAccount("admin", "exec07-admin-password").access_token;
    createTenantSubAccount({
      username: "exec07_tenant",
      password: "Exec07Tenant@2026",
      display_name: "Exec07 Tenant",
      assigned_sites: [SLUG],
    });
    const tenantToken = authenticateAccount("exec07_tenant", "Exec07Tenant@2026").access_token;

    // 记录保存前的初始隐藏列表（站点初始建站架构可能默认隐藏部分可选区块）
    const initState = (
      await (await getDesignStudio(jsonReq(`${SLUG}/design-studio`, adminToken), routeCtx(SLUG))).json()
    ).data as DesignStudioStateWithRevisions;
    const initialHiddenBlocks = [...initState.hidden_blocks];

    // 连续保存 3 个不同修改步骤
    const save1 = await putDesignStudio(
      jsonReq(`${SLUG}/design-studio`, adminToken, "PUT", {
        design_tokens: { density: "airy" },
      }),
      routeCtx(SLUG)
    );
    expect(save1.status).toBe(200);

    const save2 = await putDesignStudio(
      jsonReq(`${SLUG}/design-studio`, adminToken, "PUT", {
        theme_overrides: { cardRadiusPx: 22 },
      }),
      routeCtx(SLUG)
    );
    expect(save2.status).toBe(200);

    const save3 = await putDesignStudio(
      jsonReq(`${SLUG}/design-studio`, adminToken, "PUT", {
        hidden_blocks: ["home-en-factory"],
      }),
      routeCtx(SLUG)
    );
    expect(save3.status).toBe(200);
    const state3 = (await save3.json()).data.state as DesignStudioStateWithRevisions;
    expect(state3.can_undo).toBe(true);
    expect(state3.can_redo).toBe(false);
    expect(state3.revision_history.total).toBe(4);
    expect(state3.revision_history.cursor).toBe(3);
    const save3RevId = state3.revision_history.entries[3]!.id;

    // 验证追加式版本栈文件落盘
    const paths = resolveTenantWorkspacePaths(root, SLUG);
    expect(existsSync(join(paths.artifactsDir, "design-studio-revisions.json"))).toBe(true);

    // 租户对 list-revisions 只读可见，对 redo / restore-revision / capture-block-screenshot 返回 403
    const tenantList = await postDesignStudio(
      jsonReq(`${SLUG}/design-studio`, tenantToken, "POST", { action: "list-revisions" }),
      routeCtx(SLUG)
    );
    expect(tenantList.status).toBe(200);
    expect((await tenantList.json()).data).toMatchObject({ can_undo: false, can_redo: false });
    expect(
      (
        await postDesignStudio(
          jsonReq(`${SLUG}/design-studio`, tenantToken, "POST", { action: "redo" }),
          routeCtx(SLUG)
        )
      ).status
    ).toBe(403);
    expect(
      (
        await postDesignStudio(
          jsonReq(`${SLUG}/design-studio`, tenantToken, "POST", {
            action: "restore-revision",
            revision_id: save3RevId,
          }),
          routeCtx(SLUG)
        )
      ).status
    ).toBe(403);
    expect(
      (
        await postDesignStudio(
          jsonReq(`${SLUG}/design-studio`, tenantToken, "POST", {
            action: "capture-block-screenshot",
            block_id: "home-en-hero",
          }),
          routeCtx(SLUG)
        )
      ).status
    ).toBe(403);

    // 连续撤销 3 步至基线（零 409 冲突）
    const undo1 = await postDesignStudio(
      jsonReq(`${SLUG}/design-studio`, adminToken, "POST", { action: "undo" }),
      routeCtx(SLUG)
    );
    expect(undo1.status).toBe(200);
    const stUndo1 = (await undo1.json()).data.state as DesignStudioStateWithRevisions;
    expect(stUndo1.hidden_blocks).toEqual(initialHiddenBlocks);
    expect(stUndo1.theme_overrides.cardRadiusPx).toBe(22);
    expect(stUndo1.can_undo).toBe(true);
    expect(stUndo1.can_redo).toBe(true);

    const undo2 = await postDesignStudio(
      jsonReq(`${SLUG}/design-studio`, adminToken, "POST", { action: "undo" }),
      routeCtx(SLUG)
    );
    expect(undo2.status).toBe(200);
    const stUndo2 = (await undo2.json()).data.state as DesignStudioStateWithRevisions;
    expect(stUndo2.theme_overrides).toEqual({});
    expect(stUndo2.design_tokens.density).toBe("airy");
    expect(stUndo2.can_undo).toBe(true);
    expect(stUndo2.can_redo).toBe(true);

    const undo3 = await postDesignStudio(
      jsonReq(`${SLUG}/design-studio`, adminToken, "POST", { action: "undo" }),
      routeCtx(SLUG)
    );
    expect(undo3.status).toBe(200);
    const stUndo3 = (await undo3.json()).data.state as DesignStudioStateWithRevisions;
    expect(stUndo3.can_undo).toBe(false);
    expect(stUndo3.can_redo).toBe(true);

    // 已退至基线，再次撤销返回 409
    expect(
      (
        await postDesignStudio(
          jsonReq(`${SLUG}/design-studio`, adminToken, "POST", { action: "undo" }),
          routeCtx(SLUG)
        )
      ).status
    ).toBe(409);

    // 连续重做 2 步回到 Save 2
    const redo1 = await postDesignStudio(
      jsonReq(`${SLUG}/design-studio`, adminToken, "POST", { action: "redo" }),
      routeCtx(SLUG)
    );
    expect(redo1.status).toBe(200);
    expect((await redo1.json()).data.state.design_tokens.density).toBe("airy");

    const redo2 = await postDesignStudio(
      jsonReq(`${SLUG}/design-studio`, adminToken, "POST", { action: "redo" }),
      routeCtx(SLUG)
    );
    expect(redo2.status).toBe(200);
    const stRedo2 = (await redo2.json()).data.state as DesignStudioStateWithRevisions;
    expect(stRedo2.theme_overrides.cardRadiusPx).toBe(22);
    expect(stRedo2.can_redo).toBe(true);

    // 在中间位置保存新改动（追加新分支，历史 Save 3 仍保留在 entries 中可供 restore-revision 恢复）
    const save4 = await putDesignStudio(
      jsonReq(`${SLUG}/design-studio`, adminToken, "PUT", {
        theme_overrides: { containerMaxPx: 1320 },
      }),
      routeCtx(SLUG)
    );
    expect(save4.status).toBe(200);
    const stSave4 = (await save4.json()).data.state as DesignStudioStateWithRevisions;
    expect(stSave4.can_redo).toBe(false);
    expect(stSave4.revision_history.entries.some((e) => e.id === save3RevId && !e.on_active_branch)).toBe(
      true
    );

    // 从历史分支恢复 Save 3
    const restored = await postDesignStudio(
      jsonReq(`${SLUG}/design-studio`, adminToken, "POST", {
        action: "restore-revision",
        revision_id: save3RevId,
      }),
      routeCtx(SLUG)
    );
    expect(restored.status).toBe(200);
    const stRestored = (await restored.json()).data.state as DesignStudioStateWithRevisions;
    expect(stRestored.hidden_blocks).toEqual(["home-en-factory"]);
    expect(stRestored.can_undo).toBe(true);

    // 真实 DOM 区块截图参数校验（拒绝选择器注入 -> 400）与无预览服务时的优雅回退（200 fallback_required）
    const badSelector = await postDesignStudio(
      jsonReq(`${SLUG}/design-studio`, adminToken, "POST", {
        action: "capture-block-screenshot",
        block_id: 'home-en-hero"][onclick="evil()',
      }),
      routeCtx(SLUG)
    );
    expect(badSelector.status).toBe(400);

    const gracefulFallback = await postDesignStudio(
      jsonReq(`${SLUG}/design-studio`, adminToken, "POST", {
        action: "capture-block-screenshot",
        block_id: "home-en-hero",
        viewport: "desktop",
      }),
      routeCtx(SLUG)
    );
    expect(gracefulFallback.status).toBe(200);
    const fallbackData = (await gracefulFallback.json()).data;
    expect(fallbackData.block_id).toBe("home-en-hero");
    if (!fallbackData.ok) {
      expect(fallbackData.fallback_required).toBe(true);
    }

    const getStateRes = await getDesignStudio(
      jsonReq(`${SLUG}/design-studio`, adminToken, "GET"),
      routeCtx(SLUG)
    );
    expect(getStateRes.status).toBe(200);
    const reloaded = await readDesignStudioState(SLUG, authenticateAccount("admin", "exec07-admin-password").profile);
    expect(reloaded.can_undo).toBe(true);
  }, 30_000);

  it("3. /api/admin/sites/[slug]/media POST RBAC、魔数与防穿越校验、10 MB 上限及异步 sharp WebP 派生", async () => {
    const adminToken = authenticateAccount("admin", "exec07-admin-password").access_token;
    createTenantSubAccount({
      username: "media_tenant",
      password: "MediaTenant@2026",
      display_name: "Media Tenant",
      assigned_sites: [SLUG],
    });
    const tenantToken = authenticateAccount("media_tenant", "MediaTenant@2026").access_token;
    const pngBytes = await createRealTestImage("png");
    const jpegBytes = await createRealTestImage("jpeg");

    // 1) 匿名 -> 401
    const anonForm = new FormData();
    anonForm.append("file", new File([pngBytes], "valve.png", { type: "image/png" }));
    expect((await postSiteMedia(multipartMediaReq(SLUG, anonForm), routeCtx(SLUG))).status).toBe(401);

    // 2) 授权租户子账号 -> 403（只读媒体池，禁止上传）
    const tenantForm = new FormData();
    tenantForm.append("file", new File([pngBytes], "valve.png", { type: "image/png" }));
    expect(
      (await postSiteMedia(multipartMediaReq(SLUG, tenantForm, tenantToken), routeCtx(SLUG))).status
    ).toBe(403);

    // 3) 管理员合法 PNG 上传 -> 200 + 异步生成派生 WebP
    const pngForm = new FormData();
    pngForm.append("file", new File([pngBytes], "cobot-cell.png", { type: "image/png" }));
    const pngRes = await postSiteMedia(
      multipartMediaReq(SLUG, pngForm, adminToken),
      routeCtx(SLUG)
    );
    expect(pngRes.status).toBe(200);
    const pngPayload = (await pngRes.json()).data as {
      asset: { path: string; width: number; height: number };
      derived_webp_path?: string;
      items: Array<{ path: string }>;
    };
    expect(pngPayload.asset.path).toBe("/media/cobot-cell.png");
    expect(pngPayload.asset.width).toBe(120);
    expect(pngPayload.asset.height).toBe(80);
    expect(pngPayload.derived_webp_path).toMatch(/^\/media\/derived\/cobot-cell-[a-f0-9]{8}\.webp$/);

    const paths = resolveTenantWorkspacePaths(root, SLUG);
    const derivedFile = join(
      paths.sitePublicMediaDir,
      pngPayload.derived_webp_path!.replace(/^\/media\//, "")
    );
    expect(existsSync(derivedFile)).toBe(true);
    const derivedMagic = readFileSync(derivedFile);
    expect(derivedMagic.toString("ascii", 0, 4)).toBe("RIFF");
    expect(derivedMagic.toString("ascii", 8, 12)).toBe("WEBP");

    // 4) 管理员合法 JPEG 上传 -> 200 + 出现在 GET 列表
    const jpgForm = new FormData();
    jpgForm.append("file", new File([jpegBytes], "factory-line.jpg", { type: "image/jpeg" }));
    const jpgRes = await postSiteMedia(
      multipartMediaReq(SLUG, jpgForm, adminToken),
      routeCtx(SLUG)
    );
    expect(jpgRes.status).toBe(200);
    const listRes = await getSiteMedia(jsonReq(`${SLUG}/media`, adminToken), routeCtx(SLUG));
    expect(listRes.status).toBe(200);
    const listedPaths = ((await listRes.json()).data.items as Array<{ path: string }>).map(
      (i) => i.path
    );
    expect(listedPaths).toEqual(
      expect.arrayContaining(["/media/cobot-cell.png", "/media/factory-line.jpg"])
    );

    // 5) 伪造 SVG（.png 后缀包裹 <svg>）-> 400
    const forgedSvg = new FormData();
    forgedSvg.append(
      "file",
      new File(
        ['<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>'],
        "forged-svg.png",
        { type: "image/png" }
      )
    );
    expect(
      (await postSiteMedia(multipartMediaReq(SLUG, forgedSvg, adminToken), routeCtx(SLUG))).status
    ).toBe(400);

    // 6) 伪造 HTML（.jpg 后缀包裹 <!doctype html>）-> 400
    const forgedHtml = new FormData();
    forgedHtml.append(
      "file",
      new File(["<!doctype html><html><script>alert(1)</script></html>"], "forged.jpg", {
        type: "image/jpeg",
      })
    );
    expect(
      (await postSiteMedia(multipartMediaReq(SLUG, forgedHtml, adminToken), routeCtx(SLUG))).status
    ).toBe(400);

    // 7) 扩展名与真实魔数不匹配（JPEG 字节伪装成 .png）-> 400
    const mismatchedForm = new FormData();
    mismatchedForm.append("file", new File([jpegBytes], "actually-jpg.png", { type: "image/png" }));
    expect(
      (await postSiteMedia(multipartMediaReq(SLUG, mismatchedForm, adminToken), routeCtx(SLUG)))
        .status
    ).toBe(400);

    // 8) 路径穿越文件名（../ / ..\\ / 隐藏文件）-> 400
    for (const badName of ["../../escape.png", "..\\escape.jpg", "nested/file.png", ".hidden.png"]) {
      const traversalForm = new FormData();
      traversalForm.append("file", new File([pngBytes], "safe.png", { type: "image/png" }));
      traversalForm.append("filename", badName);
      expect(
        (await postSiteMedia(multipartMediaReq(SLUG, traversalForm, adminToken), routeCtx(SLUG)))
          .status
      ).toBe(400);
    }

    // 9) 超过 10 MB 体积上限 -> 400
    const oversized = Buffer.alloc(10 * 1024 * 1024 + 64);
    pngBytes.copy(oversized, 0);
    const bigForm = new FormData();
    bigForm.append("file", new File([oversized], "too-big.png", { type: "image/png" }));
    expect(
      (await postSiteMedia(multipartMediaReq(SLUG, bigForm, adminToken), routeCtx(SLUG))).status
    ).toBe(400);
  });

  it("4. PreviewHotPatchBridge 同源严格校验、<50ms 热更新、正式站零挂载与零 antd 污染", () => {
    // 1) 同源校验：严格匹配 origin，拒绝跨源、跨协议、跨子域、不透明 "null" 源与错误 source
    const fakeParent = {} as Window;
    const fakeOther = {} as Window;
    expect(
      isTrustedPreviewOrigin(
        "http://127.0.0.1:3111",
        "http://127.0.0.1:3111",
        fakeParent,
        fakeParent
      )
    ).toBe(true);
    expect(
      isTrustedPreviewOrigin(
        "https://evil.example.com",
        "http://127.0.0.1:3111",
        fakeParent,
        fakeParent
      )
    ).toBe(false);
    expect(
      isTrustedPreviewOrigin(
        "https://127.0.0.1:3111",
        "http://127.0.0.1:3111",
        fakeParent,
        fakeParent
      )
    ).toBe(false);
    expect(isTrustedPreviewOrigin("null", "null", fakeParent, fakeParent)).toBe(false);
    expect(
      isTrustedPreviewOrigin(
        "http://127.0.0.1:3111",
        "http://127.0.0.1:3111",
        fakeOther,
        fakeParent
      )
    ).toBe(false);

    // 2) 白名单 CSS 变量安全校验
    expect(isSafeHotPatchCssProperty("--sf-primary", "#1D4ED8")).toBe(true);
    expect(isSafeHotPatchCssProperty("--sf-section-py", "72px")).toBe(true);
    expect(isSafeHotPatchCssProperty("background", "#000")).toBe(false);
    expect(isSafeHotPatchCssProperty("--evil-var", "#000")).toBe(false);
    expect(isSafeHotPatchCssProperty("--sf-primary", "#000; } body { display: none")).toBe(false);
    expect(isSafeHotPatchCssProperty("--sf-primary", "url(javascript:alert(1))")).toBe(false);

    // 3) <50ms 乐观热补丁 DOM 应用与还原（含必选区块保护）
    const mock = createMockPreviewDocument();
    const stats = applyPreviewHotPatch(mock.doc, {
      cssTokens: {
        "--sf-primary": "#0F172A",
        "--sf-section-py": "84px",
        "--evil-injected": "red",
      },
      rootAttributes: {
        "data-mood": "dark-tech",
        "data-header-layout": "clean-floating",
        onclick: "alert(1)",
      },
      blockVisibility: {
        "home-en-hero": false, // 必选首屏禁止隐藏
        "home-en-factory": false, // 非必选可隐藏
      },
      blockSpacing: {
        "home-en-factory": { paddingScale: "spacious", maxWidth: "wide", align: "center" },
      },
      textOverrides: [
        { targetId: "home-en-hero", field: "headline", text: "Hot Patched Headline" },
      ],
    });
    expect(stats.durationMs).toBeLessThan(50);
    expect(stats.cssTokensApplied).toBe(2);
    expect(mock.root.style.getPropertyValue("--sf-primary")).toBe("#0F172A");
    expect(mock.root.style.getPropertyValue("--evil-injected")).toBe("");
    expect(mock.root.getAttribute("data-mood")).toBe("dark-tech");
    expect(mock.root.getAttribute("onclick")).toBeNull();
    expect(mock.header.getAttribute("data-header-layout")).toBe("clean-floating");
    expect(mock.heroSection.style.display).toBe("");
    expect(mock.factorySection.style.display).toBe("none");
    expect(mock.factorySection.classList.contains("sf-block--pad-spacious")).toBe(true);
    expect(mock.factorySection.classList.contains("sf-block--width-wide")).toBe(true);
    expect(mock.heroTitle.textContent).toBe("Hot Patched Headline");

    // 重置热补丁恢复原始 SSR 文案与显隐
    applyPreviewHotPatch(mock.doc, { reset: true });
    expect(mock.heroTitle.textContent).toBe("Original Hero Headline");
    expect(mock.factorySection.style.display).toBe("");

    // 4) 正式公开站路由绝不挂载热补丁桥，且 StorefrontPage / PreviewHotPatchBridge 零 antd 引用
    expect(shouldMountPreviewHotPatchBridge(undefined)).toBe(false);
    expect(shouldMountPreviewHotPatchBridge("")).toBe(false);
    expect(shouldMountPreviewHotPatchBridge("live")).toBe(true);
    expect(shouldMountPreviewHotPatchBridge("123e4567-e89b-12d3-a456-426614174000")).toBe(true);

    const repoRoot = join(__dirname, "..");
    const bridgeSrc = readFileSync(
      join(repoRoot, "apps/platform/src/components/PreviewHotPatchBridge.tsx"),
      "utf8"
    );
    const storefrontSrc = readFileSync(
      join(repoRoot, "apps/platform/src/components/StorefrontPage.tsx"),
      "utf8"
    );
    expect(bridgeSrc).not.toMatch(/from\s+["']antd|@ant-design/i);
    expect(storefrontSrc).not.toMatch(/from\s+["']antd|@ant-design/i);
    // 防止 Next.js RSC 生产环境 Minified React error #441：Server Component 不得导入并调用 "use client" 模块中的普通函数
    const hotPatchImportMatch = storefrontSrc.match(
      /import\s*\{([^}]+)\}\s*from\s*["']\.\/PreviewHotPatchBridge["']/
    );
    expect(hotPatchImportMatch?.[1]?.trim()).toBe("PreviewHotPatchBridge");
    expect(storefrontSrc).not.toContain("shouldMountPreviewHotPatchBridge(");
    expect(storefrontSrc).toMatch(/previewHotPatchEnabled\s*\?\s*\(?\s*<PreviewHotPatchBridge/);
  });
});
