import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NextRequest } from "next/server";

const agentMock = vi.hoisted(() => ({
  getAgentStatus: vi.fn(() => ({ configured: false, provider: "none", engine: "none" })),
  runAgentTask: vi.fn(),
}));
vi.mock("@siteforge/adapters/src/agent", () => agentMock);

import { BLOCK_VARIANT_CATALOG } from "@siteforge/blocks";
import {
  CreateSiteFromDossierInputSchema,
  DesignStudioModularOperationSchema,
  ModularBlockCategoryEnum,
  ModularBlockWireframeKindEnum,
  type DesignStudioBlockItem,
  type DesignStudioLibraryBlock,
  type DesignStudioPageSummary,
  type DesignStudioState,
} from "@siteforge/contracts";
import { readWorkspaceBlueprint, resolveTenantWorkspacePaths } from "@siteforge/generator";
import { authenticateAccount, createTenantSubAccount } from "../apps/platform/src/lib/admin-auth";
import { createAndProvisionSite } from "../apps/platform/src/lib/admin-service";
import {
  DELETE as deleteStudioBlock,
  GET as getStudio,
  POST as postStudioAction,
  PUT as putStudio,
} from "../apps/platform/src/app/api/admin/sites/[slug]/design-studio/route";

const slug = "modular-demo";
const siteInput = CreateSiteFromDossierInputSchema.parse({
  slug,
  brand_en: "Modular Sensing Co.",
  brand_zh: "模块感知传感",
  legal_name: "Modular Sensing Precision Co., Ltd.",
  domain: "https://modular-sensing.example.com",
  locales: ["en", "zh"],
  default_locale: "en",
  contact_email: "sales@modular-sensing.example.com",
  contact_phone: "+86-592-5588019",
  address_en: "Building B, Torch High-Tech Park, Xiamen",
  address_zh: "中国福建省厦门市火炬高新区 B 栋",
  certifications: ["ISO 9001:2015", "ATEX Ex ia IIC T6", "CE"],
  initial_product_name_en: "MS-300 Differential Pressure Transmitter",
  initial_product_name_zh: "MS-300 单晶硅差压变送器",
  initial_product_sku: "MS-300",
  initial_specs_markdown:
    "| Accuracy | ±0.075 | % FS | datasheet.pdf#p2 |\n| Range | 0-40 | MPa | datasheet.pdf#p3 |",
});

function makeReq(path: string, token?: string, method = "GET", body?: unknown) {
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

function findHomeOutline(state: DesignStudioState): DesignStudioPageSummary {
  const home = state.pages.find((page) => page.page_type === "home" && page.locale === "en");
  if (!home) throw new Error("Missing English home page outline");
  return home;
}

describe("可视化模块拼接后端契约、设计台持久化与权限边界", () => {
  let root: string;
  const envBackup = {
    SITEFORGE_AUTH_SECRET: process.env.SITEFORGE_AUTH_SECRET,
    SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD: process.env.SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD,
    SITEFORGE_BOOTSTRAP_TENANT_PASSWORD: process.env.SITEFORGE_BOOTSTRAP_TENANT_PASSWORD,
  };

  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), "sf-modular-"));
    mkdirSync(join(root, "workspaces"), { recursive: true });
    process.env.SITEFORGE_AUTH_SECRET = "test-modular-secret-2026";
    process.env.SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD = "test-modular-admin-pw";
    process.env.SITEFORGE_BOOTSTRAP_TENANT_PASSWORD = "test-modular-tenant-pw";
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

  it("契约 Schema 正常加载并校验 reorder 参数；GET 返回完整 library_blocks 元数据并与 BLOCK_VARIANT_CATALOG 严格对齐", async () => {
    // 验证 discriminatedUnion + refine 运行期解析无异常
    expect(
      DesignStudioModularOperationSchema.safeParse({
        op: "reorder",
        page_type: "home",
        from_index: 1,
        to_index: 2,
      }).success
    ).toBe(true);
    expect(
      DesignStudioModularOperationSchema.safeParse({
        op: "reorder",
        page_type: "home",
      }).success
    ).toBe(false);

    const adminToken = authenticateAccount("admin", "test-modular-admin-pw").access_token;
    const res = await getStudio(makeReq(`${slug}/design-studio`, adminToken), ctx(slug));
    expect(res.status).toBe(200);
    const state = (await res.json()).data as DesignStudioState;

    expect(Array.isArray(state.available_library_blocks)).toBe(true);
    expect(state.library_blocks).toEqual(state.available_library_blocks);
    expect(state.available_library_blocks.length).toBeGreaterThanOrEqual(15);

    const categories = new Set<string>();
    for (const item of state.available_library_blocks as DesignStudioLibraryBlock[]) {
      expect(ModularBlockCategoryEnum.safeParse(item.category).success).toBe(true);
      expect(ModularBlockWireframeKindEnum.safeParse(item.wireframe_kind).success).toBe(true);
      expect(item.default_presentation).toBeDefined();
      expect(["default", "tinted", "dark", "brand"]).toContain(item.default_presentation.tone);
      expect(["compact", "balanced", "airy"]).toContain(item.default_presentation.density);
      categories.add(item.category);

      const catalogVariants = [...(BLOCK_VARIANT_CATALOG[item.block_type] ?? [])];
      expect(item.variants.map((v) => v.id)).toEqual(catalogVariants);
      for (const variant of item.variants) {
        expect(variant.label.trim().length).toBeGreaterThan(0);
      }
      if (item.default_presentation.variant) {
        expect(catalogVariants).toContain(item.default_presentation.variant);
      }
    }

    expect(categories.has("首屏与引导")).toBe(true);
    expect(categories.has("信任与背书")).toBe(true);
    expect(categories.has("产品与转化")).toBe(true);
    expect(categories.has("内容与 GEO")).toBe(true);

    // 校验 3 套 AI 智能拼接预设元数据
    expect(state.assembly_presets?.map((p) => p.id)).toEqual([
      "high-conversion-short",
      "spec-first",
      "b2b-flagship",
    ]);
  });

  it("支持按索引插入、拖拽重排、复制、显隐、切换变体/色调/密度/受控文案覆写、删除与撤销，且不修改 dossier.json", async () => {
    const adminToken = authenticateAccount("admin", "test-modular-admin-pw").access_token;
    const paths = resolveTenantWorkspacePaths(root, slug);
    const dossierBefore = readFileSync(paths.dossierFile, "utf8");

    const initState = (
      await (await getStudio(makeReq(`${slug}/design-studio`, adminToken), ctx(slug))).json()
    ).data as DesignStudioState;
    const initHome = findHomeOutline(initState);
    const initCount = initHome.blocks.length;

    // 1. 按索引 insert_index: 1 在首屏后插入自定义 FactoryProofGalleryBlock，并附带变体、色调、密度与受控标题覆写
    const insertRes = await putStudio(
      makeReq(`${slug}/design-studio`, adminToken, "PUT", {
        base_revision: initState.revision,
        modular_operations: [
          {
            op: "insert",
            page_type: "home",
            block_type: "FactoryProofGalleryBlock",
            insert_index: 1,
            placement_id: "mod-factory-custom",
            presentation: { variant: "split-showcase", tone: "dark", columns: "2", mediaRatio: "16:9" },
            density: "airy",
            copy_override: {
              eyebrow: { en: "VERIFIED PLANT", zh: "核验产线" },
              headline: { en: "Xiamen Cleanroom Facility", zh: "厦门洁净制造基地" },
            },
          },
        ],
      }),
      ctx(slug)
    );
    const insertBody = await insertRes.json();
    expect(insertBody, JSON.stringify(insertBody)).toMatchObject({ code: 0 });
    expect(insertRes.status).toBe(200);
    const insertedData = insertBody.data as {
      state: DesignStudioState;
      candidate_run_id: string;
    };
    const afterInsertHome = findHomeOutline(insertedData.state);
    expect(afterInsertHome.blocks.length).toBe(initCount + 1);
    const insertedBlock = afterInsertHome.blocks[1] as DesignStudioBlockItem;
    expect(insertedBlock.block_type).toBe("FactoryProofGalleryBlock");
    expect(insertedBlock.custom_block_id).toBe("mod-factory-custom");
    expect(insertedBlock.presentation).toMatchObject({
      variant: "split-showcase",
      tone: "dark",
      columns: "2",
      mediaRatio: "16:9",
    });
    expect(insertedBlock.density).toBe("airy");
    expect(insertedBlock.heading).toBe("Xiamen Cleanroom Facility");

    // 2. 拖拽重排：将索引 1 的自定义模块拖至索引 3
    const targetToIndex = Math.min(3, afterInsertHome.blocks.length - 2);
    const reorderRes = await putStudio(
      makeReq(`${slug}/design-studio`, adminToken, "PUT", {
        modular_operations: [
          {
            op: "reorder",
            page_type: "home",
            from_index: 1,
            to_index: targetToIndex,
          },
        ],
      }),
      ctx(slug)
    );
    expect(reorderRes.status).toBe(200);
    const reorderedState = (await reorderRes.json()).data.state as DesignStudioState;
    const afterReorderHome = findHomeOutline(reorderedState);
    expect(afterReorderHome.blocks[0]?.block_type).toBe("HeroMetricsBlock");
    expect(afterReorderHome.blocks[targetToIndex]?.custom_block_id).toBe("mod-factory-custom");

    // 3. 切换变体、色调、留白密度与受控文案覆写
    const styleRes = await putStudio(
      makeReq(`${slug}/design-studio`, adminToken, "PUT", {
        modular_operations: [
          {
            op: "update-style",
            page_type: "home",
            block_id: insertedBlock.block_id,
            presentation: { variant: "editorial-dossier", tone: "tinted", mediaRatio: "4:3" },
            density: "compact",
            copy_override: {
              headline: { en: "Updated Facility Showcase", zh: "升级后的产线展示" },
            },
          },
        ],
      }),
      ctx(slug)
    );
    expect(styleRes.status).toBe(200);
    const styledState = (await styleRes.json()).data.state as DesignStudioState;
    const styledBlock = findHomeOutline(styledState).blocks.find(
      (b) => b.custom_block_id === "mod-factory-custom"
    );
    expect(styledBlock?.presentation).toMatchObject({
      variant: "editorial-dossier",
      tone: "tinted",
      mediaRatio: "4:3",
    });
    expect(styledBlock?.density).toBe("compact");
    expect(styledBlock?.heading).toBe("Updated Facility Showcase");

    // 4. 复制非必选模块并校验新自定义实例生成
    const dupRes = await putStudio(
      makeReq(`${slug}/design-studio`, adminToken, "PUT", {
        modular_operations: [
          {
            op: "duplicate",
            page_type: "home",
            block_id: insertedBlock.block_id,
          },
        ],
      }),
      ctx(slug)
    );
    expect(dupRes.status).toBe(200);
    const dupState = (await dupRes.json()).data.state as DesignStudioState;
    expect(dupState.custom_blocks.length).toBe(2);

    // 5. 切换非必选基础区块显隐
    const nonRequiredBase = findHomeOutline(dupState).blocks.find(
      (b) => !b.locked && !b.custom_block_id
    );
    expect(nonRequiredBase).toBeDefined();
    const hideRes = await putStudio(
      makeReq(`${slug}/design-studio`, adminToken, "PUT", {
        modular_operations: [
          {
            op: "toggle-visibility",
            page_type: "home",
            block_id: nonRequiredBase!.block_id,
            hidden: true,
          },
        ],
      }),
      ctx(slug)
    );
    expect(hideRes.status).toBe(200);
    const hiddenState = (await hideRes.json()).data.state as DesignStudioState;
    expect(
      findHomeOutline(hiddenState).blocks.find((b) => b.block_id === nonRequiredBase!.block_id)?.hidden
    ).toBe(true);

    // 6. 通过 DELETE 接口物理删除自定义模块，再撤销恢复
    const delRes = await deleteStudioBlock(
      makeReq(`${slug}/design-studio`, adminToken, "DELETE", {
        page_type: "home",
        block_id: insertedBlock.block_id,
      }),
      ctx(slug)
    );
    expect(delRes.status).toBe(200);
    const afterDelState = (await delRes.json()).data.state as DesignStudioState;
    expect(afterDelState.custom_blocks.length).toBe(1);
    expect(afterDelState.can_undo).toBe(true);

    const undoRes = await postStudioAction(
      makeReq(`${slug}/design-studio`, adminToken, "POST", { action: "undo" }),
      ctx(slug)
    );
    expect(undoRes.status).toBe(200);
    const undoneState = (await undoRes.json()).data.state as DesignStudioState;
    expect(undoneState.custom_blocks.length).toBe(2);
    // 多步版本栈：前序还有 5 次保存，撤销 1 步后仍可继续回退，直至回退到基线后归零
    expect(undoneState.can_undo).toBe(true);
    let currentCanUndo = undoneState.can_undo;
    let remainingSteps = 0;
    while (currentCanUndo && remainingSteps < 10) {
      const stepRes = await postStudioAction(
        makeReq(`${slug}/design-studio`, adminToken, "POST", { action: "undo" }),
        ctx(slug)
      );
      expect(stepRes.status).toBe(200);
      const stepState = (await stepRes.json()).data.state as DesignStudioState;
      currentCanUndo = stepState.can_undo;
      remainingSteps += 1;
    }
    expect(remainingSteps).toBe(5);
    expect(currentCanUndo).toBe(false);

    // 7. 确认全程绝不修改 dossier.json 核验事实源
    expect(readFileSync(paths.dossierFile, "utf8")).toBe(dossierBefore);
  }, 30_000);

  it("支持三套 AI 智能拼接预设（高转化短节奏 / 采购参数优先 / B2B 旗舰标准）的结构化保存与撤销", async () => {
    const adminToken = authenticateAccount("admin", "test-modular-admin-pw").access_token;
    const paths = resolveTenantWorkspacePaths(root, slug);
    const dossierBefore = readFileSync(paths.dossierFile, "utf8");
    const blueprintBefore = readWorkspaceBlueprint(paths)!;

    // 1. 通过 POST apply-assembly-preset 套用「高转化短节奏」
    const shortRes = await postStudioAction(
      makeReq(`${slug}/design-studio`, adminToken, "POST", {
        action: "apply-assembly-preset",
        preset_id: "high-conversion-short",
      }),
      ctx(slug)
    );
    const shortBody = await shortRes.json();
    expect(shortBody, JSON.stringify(shortBody)).toMatchObject({ code: 0 });
    expect(shortRes.status).toBe(200);
    const shortState = shortBody.data.state as DesignStudioState;
    expect(shortState.design_tokens.heroVariant).toBe("bento-showcase");
    expect(shortState.design_tokens.density).toBe("airy");
    expect(shortState.can_undo).toBe(true);
    const shortHome = findHomeOutline(shortState);
    expect(shortHome.blocks[0]?.block_type).toBe("HeroMetricsBlock");
    expect(shortHome.blocks.some((b) => b.block_type === "RfqInquiryFormBlock" && !b.hidden)).toBe(
      true
    );

    // 2. 撤销预设，确认完整恢复蓝图
    const undoRes = await postStudioAction(
      makeReq(`${slug}/design-studio`, adminToken, "POST", { action: "undo" }),
      ctx(slug)
    );
    expect(undoRes.status).toBe(200);
    expect(readWorkspaceBlueprint(paths)).toEqual(blueprintBefore);

    // 3. 通过 PUT assembly_preset 套用「采购参数优先」
    const specRes = await putStudio(
      makeReq(`${slug}/design-studio`, adminToken, "PUT", {
        assembly_preset: "spec-first",
      }),
      ctx(slug)
    );
    expect(specRes.status).toBe(200);
    const specState = (await specRes.json()).data.state as DesignStudioState;
    expect(specState.design_tokens.heroVariant).toBe("industrial-spec");
    expect(specState.design_tokens.density).toBe("compact");

    // 4. 套用「B2B 旗舰标准」并确认首页非核心区块重新显示
    const flagshipRes = await postStudioAction(
      makeReq(`${slug}/design-studio`, adminToken, "POST", {
        action: "apply-assembly-preset",
        preset_id: "b2b-flagship",
      }),
      ctx(slug)
    );
    expect(flagshipRes.status).toBe(200);
    const flagshipState = (await flagshipRes.json()).data.state as DesignStudioState;
    expect(flagshipState.design_tokens.heroVariant).toBe("split");
    expect(flagshipState.design_tokens.density).toBe("balanced");
    expect(findHomeOutline(flagshipState).blocks.every((b) => !b.hidden)).toBe(true);
    expect(readFileSync(paths.dossierFile, "utf8")).toBe(dossierBefore);
  });

  it("必选区块防护：拒绝首屏前插入、首屏移位、隐藏/复制/删除必选区块及非法变体，失败不修改蓝图", async () => {
    const adminToken = authenticateAccount("admin", "test-modular-admin-pw").access_token;
    const paths = resolveTenantWorkspacePaths(root, slug);
    const before = readWorkspaceBlueprint(paths)!;
    const initState = (
      await (await getStudio(makeReq(`${slug}/design-studio`, adminToken), ctx(slug))).json()
    ).data as DesignStudioState;
    const home = findHomeOutline(initState);
    const heroId = home.blocks.find((b) => b.block_type === "HeroMetricsBlock")!.block_id;
    const rfqId = home.blocks.find((b) => b.block_type === "RfqInquiryFormBlock")!.block_id;

    // 首屏之前插入 -> 422
    expect(
      (
        await putStudio(
          makeReq(`${slug}/design-studio`, adminToken, "PUT", {
            modular_operations: [
              {
                op: "insert",
                page_type: "home",
                block_type: "FactoryProofGalleryBlock",
                insert_index: 0,
              },
            ],
          }),
          ctx(slug)
        )
      ).status
    ).toBe(422);

    // 重复插入必选区块 -> 422
    expect(
      (
        await putStudio(
          makeReq(`${slug}/design-studio`, adminToken, "PUT", {
            modular_operations: [
              {
                op: "insert",
                page_type: "home",
                block_type: "RfqInquiryFormBlock",
                insert_index: 1,
              },
            ],
          }),
          ctx(slug)
        )
      ).status
    ).toBe(422);

    // 拖拽首屏到非第一位 -> 422
    expect(
      (
        await putStudio(
          makeReq(`${slug}/design-studio`, adminToken, "PUT", {
            modular_operations: [
              { op: "reorder", page_type: "home", from_index: 0, to_index: 1 },
            ],
          }),
          ctx(slug)
        )
      ).status
    ).toBe(422);

    // 隐藏/复制/删除必选 Hero 与 RFQ -> 422
    for (const op of [
      { op: "toggle-visibility", page_type: "home", block_id: heroId, hidden: true },
      { op: "toggle-visibility", page_type: "home", block_id: rfqId, hidden: true },
      { op: "duplicate", page_type: "home", block_id: heroId },
      { op: "duplicate", page_type: "home", block_id: rfqId },
      { op: "delete", page_type: "home", block_id: heroId },
      { op: "delete", page_type: "home", block_id: rfqId },
    ]) {
      expect(
        (
          await putStudio(
            makeReq(`${slug}/design-studio`, adminToken, "PUT", {
              modular_operations: [op],
            }),
            ctx(slug)
          )
        ).status
      ).toBe(422);
    }

    // DELETE 接口删除必选首屏与询盘 -> 422
    expect(
      (
        await deleteStudioBlock(
          makeReq(`${slug}/design-studio`, adminToken, "DELETE", {
            page_type: "home",
            block_id: heroId,
          }),
          ctx(slug)
        )
      ).status
    ).toBe(422);
    expect(
      (
        await deleteStudioBlock(
          makeReq(`${slug}/design-studio`, adminToken, "DELETE", {
            page_type: "home",
            block_id: rfqId,
          }),
          ctx(slug)
        )
      ).status
    ).toBe(422);

    // 非法版式变体 -> 400
    expect(
      (
        await putStudio(
          makeReq(`${slug}/design-studio`, adminToken, "PUT", {
            modular_operations: [
              {
                op: "update-style",
                page_type: "home",
                block_id: heroId,
                presentation: { variant: "non-existent-variant" },
              },
            ],
          }),
          ctx(slug)
        )
      ).status
    ).toBe(400);

    expect(readWorkspaceBlueprint(paths)).toEqual(before);
    expect(existsSync(join(paths.artifactsDir, "design-studio-undo.json"))).toBe(false);
  });

  it("权限边界：匿名 401，授权租户 GET 只读，租户访问 PUT/POST(写)/DELETE 全部返回 403", async () => {
    createTenantSubAccount({
      username: "modular_tenant",
      password: "ModularTenant@2026",
      display_name: "Modular Tenant",
      assigned_sites: [slug],
    });
    const tenantToken = authenticateAccount("modular_tenant", "ModularTenant@2026").access_token;

    // 1. 匿名访问 GET/PUT/POST/DELETE 均返回 401
    expect((await getStudio(makeReq(`${slug}/design-studio`), ctx(slug))).status).toBe(401);
    expect(
      (
        await putStudio(
          makeReq(`${slug}/design-studio`, undefined, "PUT", { assembly_preset: "spec-first" }),
          ctx(slug)
        )
      ).status
    ).toBe(401);
    expect(
      (
        await postStudioAction(
          makeReq(`${slug}/design-studio`, undefined, "POST", {
            action: "apply-assembly-preset",
            preset_id: "spec-first",
          }),
          ctx(slug)
        )
      ).status
    ).toBe(401);
    expect(
      (
        await deleteStudioBlock(
          makeReq(`${slug}/design-studio`, undefined, "DELETE", {
            page_type: "home",
            block_id: "home-en-factory",
          }),
          ctx(slug)
        )
      ).status
    ).toBe(401);

    // 2. 授权租户 GET 只读（can_manage: false）
    const tenantGet = await getStudio(makeReq(`${slug}/design-studio`, tenantToken), ctx(slug));
    expect(tenantGet.status).toBe(200);
    const tenantState = (await tenantGet.json()).data as DesignStudioState;
    expect(tenantState.can_manage).toBe(false);
    expect(tenantState.library_blocks?.length).toBeGreaterThan(0);

    // 3. 授权租户访问 PUT / POST(写) / DELETE 全部返回 403
    expect(
      (
        await putStudio(
          makeReq(`${slug}/design-studio`, tenantToken, "PUT", {
            modular_operations: [
              {
                op: "insert",
                page_type: "home",
                block_type: "FactoryProofGalleryBlock",
                insert_index: 1,
              },
            ],
          }),
          ctx(slug)
        )
      ).status
    ).toBe(403);

    expect(
      (
        await postStudioAction(
          makeReq(`${slug}/design-studio`, tenantToken, "POST", {
            action: "apply-assembly-preset",
            preset_id: "high-conversion-short",
          }),
          ctx(slug)
        )
      ).status
    ).toBe(403);

    expect(
      (
        await postStudioAction(
          makeReq(`${slug}/design-studio`, tenantToken, "POST", { action: "undo" }),
          ctx(slug)
        )
      ).status
    ).toBe(403);

    expect(
      (
        await deleteStudioBlock(
          makeReq(`${slug}/design-studio`, tenantToken, "DELETE", {
            page_type: "home",
            block_id: "home-en-factory",
          }),
          ctx(slug)
        )
      ).status
    ).toBe(403);

    // 4. 跨站点未授权租户访问返回 403
    expect(
      (await getStudio(makeReq("other-site/design-studio", tenantToken), ctx("other-site"))).status
    ).toBe(403);
    expect(
      (
        await deleteStudioBlock(
          makeReq("other-site/design-studio", tenantToken, "DELETE", {
            page_type: "home",
            block_id: "home-en-factory",
          }),
          ctx("other-site")
        )
      ).status
    ).toBe(403);
  });
});
