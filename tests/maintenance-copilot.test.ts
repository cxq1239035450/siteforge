/**
 * @file 站点 AI 运营指挥塔（Mission Control）后端聚合、多 Agent 派单、HITL 审批、回滚与 RBAC 边界测试
 * @description 覆盖 5 专家实时态势聚合、异常卡片严重度排序、自主度持久化、多意图对话派单、
 * 半托管拍板 vs 全自动执行、robots/发布版本撤销回滚，以及管理员与租户子账号服务端权限隔离。
 */
import { randomUUID } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  EnterpriseDossierSchema,
  type ApiResponse,
  type EnterpriseDossier,
  type MaintenanceCopilotCommandResponse,
  type MaintenanceCopilotStateResponse,
} from "@siteforge/contracts";
import {
  readWorkspaceBlueprint,
  resolveTenantWorkspacePaths,
  SiteGeneratorEngine,
} from "@siteforge/generator";
import { IngestorEngine } from "@siteforge/ingestor";

const agentMock = vi.hoisted(() => ({
  getAgentStatus: vi.fn(() => ({
    configured: false,
    provider: "none",
    engine: "mastra",
  })),
  agentSupportsImages: vi.fn(() => false),
  runAgentTask: vi.fn(),
}));
vi.mock("@siteforge/adapters/src/agent", () => agentMock);

import {
  authenticateAccount,
  createTenantSubAccount,
} from "../apps/platform/src/lib/admin-auth";
import { writeJson } from "../apps/platform/src/lib/build-files";
import { deployment, pinLiveVersion } from "../apps/platform/src/lib/release-store";
import {
  readSiteSeoPolicy,
  updateSiteSeoPolicy,
} from "../apps/platform/src/lib/site-analytics";
import { runSelfOperateCycle } from "../apps/platform/src/lib/site-self-operate";
import {
  GET as getCopilotRoute,
  POST as postCopilotRoute,
} from "../apps/platform/src/app/api/admin/sites/[slug]/maintenance-copilot/route";

const SLUG = "demo-industrial";
const ctx = { params: Promise.resolve({ slug: SLUG }) };

let root = "";
let adminToken = "";
let assignedTenantToken = "";
let unassignedTenantToken = "";

/** 定位当前临时测试工作区路径。 */
function paths(slug = SLUG) {
  return resolveTenantWorkspacePaths(root, slug);
}

/** 构造模拟 NextRequest 以便直测 App Router 接口与权限头。 */
function makeReq(url: string, token: string, body?: unknown): NextRequest {
  return new Request(url, {
    method: body !== undefined ? "POST" : "GET",
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  }) as NextRequest;
}

/** 往测试站点档案注入夸大模板腔与空产品 FAQ，稳定触发 L6/SEO 必改卡片与可自动修复方案。 */
async function seedActionableSeoIssues(slug = SLUG): Promise<void> {
  const p = paths(slug);
  const dossier: EnterpriseDossier = EnterpriseDossierSchema.parse(
    JSON.parse(readFileSync(p.dossierFile, "utf-8"))
  );
  dossier.valueProposition = {
    headline: {
      en: "World-class revolutionary industrial automation systems",
      zh: "行业领先的顶尖工业自动化装备",
    },
    subheadline: {
      en: "Our industry-leading game-changer manufacturing platform serves global factories.",
      zh: "颠覆性的行业领先智能产线平台。",
    },
  };
  if (dossier.products[0]) {
    dossier.products[0].faqs = [];
  }
  writeFileSync(p.dossierFile, JSON.stringify(dossier, null, 2), "utf-8");

  const blueprint =
    readWorkspaceBlueprint(p) ??
    (await new IngestorEngine().buildTemplateBlueprint({
      baseTemplateId: "b2b-industrial-payload-v2",
    }));
  const compiled = new SiteGeneratorEngine().compileSiteManifest(
    dossier,
    blueprint
  );
  writeJson(p.siteCompiledJsonFile, compiled);
}

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "sf-copilot-"));
  vi.stubEnv("SITEFORGE_ROOT", root);
  vi.stubEnv("SITEFORGE_DATABASE_URL", "");
  vi.stubEnv("SITEFORGE_REDIS_URL", "");
  vi.stubEnv("SITEFORGE_LIVE_ORIGINS", "");
  vi.stubEnv("SITEFORGE_PROBE_SECRET", "");
  const password = randomUUID();
  vi.stubEnv("SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD", password);
  vi.stubEnv("SITEFORGE_BOOTSTRAP_TENANT_PASSWORD", password);

  const s = paths(SLUG);
  cpSync(resolve("tests/fixtures/workspaces", SLUG), s.workspaceDir, {
    recursive: true,
  });
  await seedActionableSeoIssues(SLUG);
  pinLiveVersion(s);

  adminToken = authenticateAccount("admin", password).access_token;
  assignedTenantToken = authenticateAccount("demo_operator", password).access_token;

  createTenantSubAccount({
    username: "other_tenant",
    display_name: "未授权租户",
    password,
    assigned_sites: [],
  });
  unassignedTenantToken = authenticateAccount("other_tenant", password).access_token;
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

describe("AI 运营指挥塔状态聚合与自主度持久化", () => {
  it("聚合 5 名中文 AI 专员、按严重度排序异常卡片并设置 private no-store 响应头", async () => {
    // 放开 GPTBot 并生成一轮自运营提案，使全部 4 类异常卡片同时出现
    await updateSiteSeoPolicy(SLUG, "admin", { allow_gpt_bot: true });
    await runSelfOperateCycle(SLUG, "admin", { useModel: false });

    const res = await getCopilotRoute(
      makeReq(
        `http://127.0.0.1/api/admin/sites/${SLUG}/maintenance-copilot?days=30`,
        adminToken
      ),
      ctx
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");

    const payload = (await res.json()) as ApiResponse<MaintenanceCopilotStateResponse>;
    expect(payload.code).toBe(0);
    const state = payload.data;

    expect(state.slug).toBe(SLUG);
    expect(state.autonomyMode).toBe("copilot");
    expect(state.canExecuteAdminActions).toBe(true);
    expect(state.hasUndoSnapshot).toBe(true);
    expect(state.totalPages).toBeGreaterThan(0);
    expect(state.activeAgentsCount).toBe(5);
    expect(state.uptimeRatio).toBeGreaterThanOrEqual(0);
    expect(state.uptimeRatio).toBeLessThanOrEqual(1);

    // 验证 5 名 AI 专员完整且为清晰中文命名
    expect(state.specialists.map((s) => s.id)).toEqual([
      "seo",
      "design",
      "struct",
      "writer",
      "bot",
    ]);
    expect(state.specialists.map((s) => s.name)).toEqual([
      "SEO/GEO 巡检员",
      "网页视觉设计师",
      "站内结构架构师",
      "内容与 FAQ 主笔",
      "流量与爬虫守门员",
    ]);
    for (const sp of state.specialists) {
      expect(sp.headline.length).toBeGreaterThan(4);
      expect(sp.evidence.length).toBeGreaterThan(0);
    }

    // 验证异常卡片按 critical -> warning -> info 严格排序
    const severityOrder = { critical: 0, warning: 1, info: 2 };
    for (let i = 1; i < state.exceptions.length; i += 1) {
      expect(severityOrder[state.exceptions[i - 1].severity]).toBeLessThanOrEqual(
        severityOrder[state.exceptions[i].severity]
      );
    }

    // 必须包含 critical SEO 修复卡、自运营提案卡、zeroCrawl 警告卡和 AI 训练爬虫防护建议卡
    expect(
      state.exceptions.some(
        (c) => c.actionKind === "apply_seo_fix" && c.severity === "critical" && c.diffLines.length >= 2
      )
    ).toBe(true);
    expect(
      state.exceptions.some(
        (c) => c.actionKind === "approve_proposal" && Boolean(c.proposalId)
      )
    ).toBe(true);
    expect(
      state.exceptions.some(
        (c) =>
          c.specialistId === "struct" &&
          c.actionKind === "open_module" &&
          c.targetModule === "structure"
      )
    ).toBe(true);
    expect(
      state.exceptions.some(
        (c) =>
          c.specialistId === "bot" &&
          c.actionKind === "toggle_bot_policy" &&
          c.botPolicyPatch?.allow_gpt_bot === false
      )
    ).toBe(true);
    expect(state.activities.length).toBeGreaterThan(0);
  });

  it("管理员切换自主度模式持久化至 copilot-state.json 并在刷新后保持生效", async () => {
    const postRes = await postCopilotRoute(
      makeReq(
        `http://127.0.0.1/api/admin/sites/${SLUG}/maintenance-copilot`,
        adminToken,
        { action: "set_autonomy", autonomyMode: "autopilot" }
      ),
      ctx
    );
    expect(postRes.status).toBe(200);
    const body = (await postRes.json()) as ApiResponse<MaintenanceCopilotCommandResponse>;
    expect(body.data.ok).toBe(true);
    expect(body.data.executed).toBe(true);
    expect(body.data.state.autonomyMode).toBe("autopilot");

    const stateFile = join(
      paths().artifactsDir,
      "operations",
      "copilot-state.json"
    );
    expect(existsSync(stateFile)).toBe(true);
    const rawDisk = JSON.parse(readFileSync(stateFile, "utf-8")) as {
      autonomyMode: string;
    };
    expect(rawDisk.autonomyMode).toBe("autopilot");

    const getRes = await getCopilotRoute(
      makeReq(
        `http://127.0.0.1/api/admin/sites/${SLUG}/maintenance-copilot`,
        adminToken
      ),
      ctx
    );
    const refreshed = (await getRes.json()) as ApiResponse<MaintenanceCopilotStateResponse>;
    expect(refreshed.data.autonomyMode).toBe("autopilot");
  });
});

describe("多 Agent 对话派单、HITL 拍板 vs 全自动执行与安全回滚", () => {
  it("复合指令点亮全部匹配专员并在半托管模式下返回最高优 HITL 拍板卡，不擅自变更线上状态", async () => {
    await updateSiteSeoPolicy(SLUG, "admin", { allow_gpt_bot: true });
    const releaseBefore = deployment(paths())?.active?.id;

    const res = await postCopilotRoute(
      makeReq(
        `http://127.0.0.1/api/admin/sites/${SLUG}/maintenance-copilot`,
        adminToken,
        {
          action: "dispatch",
          prompt: "修完 L6 后拦截训练爬虫并写文章",
        }
      ),
      ctx
    );
    expect(res.status).toBe(200);
    const { data } = (await res.json()) as ApiResponse<MaintenanceCopilotCommandResponse>;

    expect(data.dispatchedSpecialists).toEqual(
      expect.arrayContaining(["seo", "bot", "writer"])
    );
    expect(data.reasoningSteps.length).toBeGreaterThanOrEqual(3);
    expect(data.needsApproval).toBe(true);
    expect(data.executed).toBe(false);
    expect(data.pendingAction?.actionKind).toBe("apply_seo_fix");

    // 半托管模式未经确认不得修改线上发布或爬虫策略
    expect(deployment(paths())?.active?.id).toBe(releaseBefore);
    expect(readSiteSeoPolicy(SLUG).botPolicy.allowGptBot).toBe(true);
  });

  it("在全自动模式下执行复合指令会直接落地 SEO 修复与训练爬虫拦截，并支持一键撤销回滚", async () => {
    await updateSiteSeoPolicy(SLUG, "admin", { allow_gpt_bot: true });
    const releaseBefore = deployment(paths())?.active?.id;

    // 切至全自动模式
    await postCopilotRoute(
      makeReq(
        `http://127.0.0.1/api/admin/sites/${SLUG}/maintenance-copilot`,
        adminToken,
        { action: "set_autonomy", autonomyMode: "autopilot" }
      ),
      ctx
    );

    // 复合执行：自动修 L6 + 自动拦截训练爬虫
    const res = await postCopilotRoute(
      makeReq(
        `http://127.0.0.1/api/admin/sites/${SLUG}/maintenance-copilot`,
        adminToken,
        {
          action: "dispatch",
          prompt: "修完 L6 后拦截训练爬虫并写文章",
        }
      ),
      ctx
    );
    expect(res.status).toBe(200);
    const { data } = (await res.json()) as ApiResponse<MaintenanceCopilotCommandResponse>;
    expect(data.executed).toBe(true);
    expect(data.needsApproval).toBe(false);
    expect(data.openDrawerModule).toBe("articles");

    // 验证真实落盘生效：新版本已上线 + GPTBot 已被拦截
    expect(deployment(paths())?.active?.id).not.toBe(releaseBefore);
    expect(readSiteSeoPolicy(SLUG).botPolicy.allowGptBot).toBe(false);
    expect(data.state.hasUndoSnapshot).toBe(true);

    // 第一次撤销：优先回滚最近一次爬虫策略变更（GPTBot 恢复为 true）
    const undoBotRes = await postCopilotRoute(
      makeReq(
        `http://127.0.0.1/api/admin/sites/${SLUG}/maintenance-copilot`,
        adminToken,
        { action: "dispatch", prompt: "回滚 robots.txt 策略" }
      ),
      ctx
    );
    expect(undoBotRes.status).toBe(200);
    const undoBotBody = (await undoBotRes.json()) as ApiResponse<MaintenanceCopilotCommandResponse>;
    expect(undoBotBody.data.executed).toBe(true);
    expect(readSiteSeoPolicy(SLUG).botPolicy.allowGptBot).toBe(true);
  });

  it("支持画布/结构/文章/FAQ 意图展开对应专项模块、执行探针以及审批/忽略自运营提案", async () => {
    // 1. 视觉改版 -> studio
    const designRes = await postCopilotRoute(
      makeReq(
        `http://127.0.0.1/api/admin/sites/${SLUG}/maintenance-copilot`,
        adminToken,
        { action: "dispatch", prompt: "打开画布改首页首图和排版" }
      ),
      ctx
    );
    const designData = ((await designRes.json()) as ApiResponse<MaintenanceCopilotCommandResponse>).data;
    expect(designData.dispatchedSpecialists).toEqual(["design"]);
    expect(designData.openDrawerModule).toBe("studio");

    // 2. 结构补链 -> structure
    const structRes = await postCopilotRoute(
      makeReq(
        `http://127.0.0.1/api/admin/sites/${SLUG}/maintenance-copilot`,
        adminToken,
        { action: "dispatch", prompt: "查看未收录页和 0 抓取页面结构" }
      ),
      ctx
    );
    const structData = ((await structRes.json()) as ApiResponse<MaintenanceCopilotCommandResponse>).data;
    expect(structData.dispatchedSpecialists).toEqual(["struct"]);
    expect(structData.openDrawerModule).toBe("structure");

    // 3. FAQ 问答 -> flywheel
    const faqRes = await postCopilotRoute(
      makeReq(
        `http://127.0.0.1/api/admin/sites/${SLUG}/maintenance-copilot`,
        adminToken,
        { action: "dispatch", prompt: "审核待发买家 FAQ 问答" }
      ),
      ctx
    );
    const faqData = ((await faqRes.json()) as ApiResponse<MaintenanceCopilotCommandResponse>).data;
    expect(faqData.dispatchedSpecialists).toEqual(["writer"]);
    expect(faqData.openDrawerModule).toBe("flywheel");

    // 4. 全面巡检探针 -> 采集真实探针事件
    const probeRes = await postCopilotRoute(
      makeReq(
        `http://127.0.0.1/api/admin/sites/${SLUG}/maintenance-copilot`,
        adminToken,
        { action: "execute", actionKind: "run_probe" }
      ),
      ctx
    );
    const probeData = ((await probeRes.json()) as ApiResponse<MaintenanceCopilotCommandResponse>).data;
    expect(probeData.executed).toBe(true);
    expect(probeData.state.analytics.recentBotEvents.length).toBeGreaterThan(0);

    // 5. 自运营提案生成 + 忽略提案
    const runOpsRes = await postCopilotRoute(
      makeReq(
        `http://127.0.0.1/api/admin/sites/${SLUG}/maintenance-copilot`,
        adminToken,
        { action: "execute", actionKind: "run_self_operate" }
      ),
      ctx
    );
    const runOpsData = ((await runOpsRes.json()) as ApiResponse<MaintenanceCopilotCommandResponse>).data;
    const proposalCard = runOpsData.state.exceptions.find(
      (c) => c.actionKind === "approve_proposal" && c.proposalId
    );
    expect(proposalCard?.proposalId).toBeTruthy();

    const dismissRes = await postCopilotRoute(
      makeReq(
        `http://127.0.0.1/api/admin/sites/${SLUG}/maintenance-copilot`,
        adminToken,
        {
          action: "execute",
          actionKind: "dismiss_proposal",
          proposalId: proposalCard!.proposalId,
        }
      ),
      ctx
    );
    expect(dismissRes.status).toBe(200);
    const dismissData = ((await dismissRes.json()) as ApiResponse<MaintenanceCopilotCommandResponse>).data;
    expect(dismissData.executed).toBe(true);
    expect(
      dismissData.state.exceptions.some(
        (c) => c.proposalId === proposalCard!.proposalId
      )
    ).toBe(false);
  });

  it("执行 SEO 修复后可通过 action=undo 回滚已发布线上版本", async () => {
    const releaseBefore = deployment(paths())?.active?.id;
    const fixRes = await postCopilotRoute(
      makeReq(
        `http://127.0.0.1/api/admin/sites/${SLUG}/maintenance-copilot`,
        adminToken,
        { action: "execute", actionKind: "apply_seo_fix" }
      ),
      ctx
    );
    expect(fixRes.status).toBe(200);
    const releaseAfterFix = deployment(paths())?.active?.id;
    expect(releaseAfterFix).toBeTruthy();
    expect(releaseAfterFix).not.toBe(releaseBefore);

    const undoRes = await postCopilotRoute(
      makeReq(
        `http://127.0.0.1/api/admin/sites/${SLUG}/maintenance-copilot`,
        adminToken,
        { action: "undo" }
      ),
      ctx
    );
    expect(undoRes.status).toBe(200);
    const undoData = ((await undoRes.json()) as ApiResponse<MaintenanceCopilotCommandResponse>).data;
    expect(undoData.executed).toBe(true);
    expect(deployment(paths())?.active?.id).toBe(releaseBefore);
  });
});

describe("服务端鉴权与管理员/租户 RBAC 边界", () => {
  it("未登录请求返回 401，未授权租户返回 403", async () => {
    const unauthGet = await getCopilotRoute(
      makeReq(`http://127.0.0.1/api/admin/sites/${SLUG}/maintenance-copilot`, ""),
      ctx
    );
    expect(unauthGet.status).toBe(401);

    const unauthPost = await postCopilotRoute(
      makeReq(`http://127.0.0.1/api/admin/sites/${SLUG}/maintenance-copilot`, "", {
        action: "dispatch",
        prompt: "查看状态",
      }),
      ctx
    );
    expect(unauthPost.status).toBe(401);

    const forbiddenGet = await getCopilotRoute(
      makeReq(
        `http://127.0.0.1/api/admin/sites/${SLUG}/maintenance-copilot`,
        unassignedTenantToken
      ),
      ctx
    );
    expect(forbiddenGet.status).toBe(403);

    const forbiddenPost = await postCopilotRoute(
      makeReq(
        `http://127.0.0.1/api/admin/sites/${SLUG}/maintenance-copilot`,
        unassignedTenantToken,
        { action: "dispatch", prompt: "查看状态" }
      ),
      ctx
    );
    expect(forbiddenPost.status).toBe(403);
  });

  it("已授权租户可只读查询与运行探针，管理员变更操作均强制 403，对话变更请求返回只读说明", async () => {
    // 已授权租户可读状态，且 canExecuteAdminActions 为 false
    const getRes = await getCopilotRoute(
      makeReq(
        `http://127.0.0.1/api/admin/sites/${SLUG}/maintenance-copilot`,
        assignedTenantToken
      ),
      ctx
    );
    expect(getRes.status).toBe(200);
    const state = ((await getRes.json()) as ApiResponse<MaintenanceCopilotStateResponse>).data;
    expect(state.canExecuteAdminActions).toBe(false);
    expect(state.exceptions.some((e) => e.actionKind === "approve_proposal")).toBe(false);

    // 只读对话查询允许
    const statusRes = await postCopilotRoute(
      makeReq(
        `http://127.0.0.1/api/admin/sites/${SLUG}/maintenance-copilot`,
        assignedTenantToken,
        { action: "dispatch", prompt: "查看网站健康状况" }
      ),
      ctx
    );
    expect(statusRes.status).toBe(200);
    const statusData = ((await statusRes.json()) as ApiResponse<MaintenanceCopilotCommandResponse>).data;
    expect(statusData.executed).toBe(true);
    expect(statusData.needsApproval).toBe(false);

    // 探针拨测允许
    const probeRes = await postCopilotRoute(
      makeReq(
        `http://127.0.0.1/api/admin/sites/${SLUG}/maintenance-copilot`,
        assignedTenantToken,
        { action: "execute", actionKind: "run_probe" }
      ),
      ctx
    );
    expect(probeRes.status).toBe(200);

    // 租户通过对话要求执行变更 -> 200 礼貌只读说明，不执行也不拉起审批
    const chatMutateRes = await postCopilotRoute(
      makeReq(
        `http://127.0.0.1/api/admin/sites/${SLUG}/maintenance-copilot`,
        assignedTenantToken,
        { action: "dispatch", prompt: "帮我修掉 L6 必改问题并拦截训练爬虫" }
      ),
      ctx
    );
    expect(chatMutateRes.status).toBe(200);
    const chatMutateData = ((await chatMutateRes.json()) as ApiResponse<MaintenanceCopilotCommandResponse>).data;
    expect(chatMutateData.executed).toBe(false);
    expect(chatMutateData.needsApproval).toBe(false);
    expect(chatMutateData.reply).toContain("管理员");

    // 所有管理员独占动作均返回 403（包括仅传 exceptionId 试图绕过 actionKind 的情形）
    const forbiddenBodies: unknown[] = [
      { action: "set_autonomy", autonomyMode: "autopilot" },
      { action: "undo" },
      { action: "execute", actionKind: "apply_seo_fix" },
      { action: "execute", actionKind: "toggle_bot_policy" },
      { action: "execute", actionKind: "run_self_operate" },
      { action: "execute", actionKind: "approve_proposal", proposalId: "seo_fix:x" },
      { action: "execute", actionKind: "dismiss_proposal", proposalId: "seo_fix:x" },
      { action: "execute", actionKind: "undo_last" },
      { action: "execute", exceptionId: "exc-seo-blockers" },
    ];
    for (const body of forbiddenBodies) {
      const res = await postCopilotRoute(
        makeReq(
          `http://127.0.0.1/api/admin/sites/${SLUG}/maintenance-copilot`,
          assignedTenantToken,
          body
        ),
        ctx
      );
      expect(res.status).toBe(403);
    }
  });
});
