/**
 * @file 站点自运营全链路单元测试（SO-03 / SO-04 / SO-05 / SO-06）
 * @description 覆盖提案台账去重与否决记忆、FAQ 档案无关去重与批量顺序审批、文章选题草稿与发布对账、
 * 调度隔离与每日 UTC 快照、定时计量与额度耗尽降级、管理路由权限校验与跨站待审计数。
 */
import { randomUUID } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  EnterpriseDossierSchema,
  SelfOperateWorkspaceSchema,
  type EnterpriseDossier,
  type SessionProfile,
  type TaskItem,
} from "@siteforge/contracts";
import {
  readWorkspaceArticles,
  readWorkspaceBlueprint,
  resolveTenantWorkspacePaths,
  SiteGeneratorEngine,
} from "@siteforge/generator";
import { IngestorEngine } from "@siteforge/ingestor";

const agentMock = vi.hoisted(() => ({
  getAgentStatus: vi.fn(() => ({
    configured: true,
    provider: "openai",
    engine: "mastra",
  })),
  agentSupportsImages: vi.fn(() => false),
  runAgentTask: vi.fn(),
}));
vi.mock("@siteforge/adapters/src/agent", () => agentMock);

import {
  AdminHttpError,
  authenticateAccount,
  updateAccount,
} from "../apps/platform/src/lib/admin-auth";
import {
  approveFaqProposal,
  buildAdminDashboard,
  executeSiteMaintenance,
  getMaintenanceSnapshot,
  listAuthorizedSites,
} from "../apps/platform/src/lib/admin-service";
import { writeJson } from "../apps/platform/src/lib/build-files";
import { deployment, pinLiveVersion } from "../apps/platform/src/lib/release-store";
import {
  computeArticleTopicDedupeKey,
  transitionSiteArticleStatus,
} from "../apps/platform/src/lib/site-articles";
import { withSiteJobLock } from "../apps/platform/src/lib/site-job-lock";
import {
  defaultSchedule,
  runDueOperations,
  siteOperations,
} from "../apps/platform/src/lib/site-ops";
import {
  countPendingOpsProposals,
  decideOpsProposals,
  readSelfOperate,
  runSelfOperateCycle,
  type SelfOperateMeteringHooks,
} from "../apps/platform/src/lib/site-self-operate";
import { GET as getMaintain } from "../apps/platform/src/app/api/admin/sites/[slug]/maintain/route";
import {
  GET as getSelfOperateRoute,
  POST as postSelfOperateRoute,
} from "../apps/platform/src/app/api/admin/sites/[slug]/self-operate/route";

const SLUG = "demo-industrial";
const ctx = { params: Promise.resolve({ slug: SLUG }) };

let root = "";
let adminToken = "";
let tenantToken = "";
let adminSession: SessionProfile;
let tenantSession: SessionProfile;

/** 定位测试工作区路径。 */
function paths(slug = SLUG) {
  return resolveTenantWorkspacePaths(root, slug);
}

/** 获取指定站点 self-operate 存储根目录。 */
function selfOperateDir(slug = SLUG) {
  return join(paths(slug).artifactsDir, "operations", "self-operate");
}

/** 构造模拟 NextRequest 以便直测 App Router 接口。 */
function makeReq(
  url: string,
  token: string,
  body?: unknown
): NextRequest {
  return new Request(url, {
    method: body !== undefined ? "POST" : "GET",
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  }) as NextRequest;
}

/** 给测试站点档案注入可确定性触发 SEO 文案修复与 FAQ 草案的特征，并同步重编 site.json。 */
async function enrichFixtureForProposals(slug = SLUG): Promise<void> {
  const p = paths(slug);
  const dossier: EnterpriseDossier = EnterpriseDossierSchema.parse(
    JSON.parse(readFileSync(p.dossierFile, "utf8"))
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
  writeFileSync(p.dossierFile, JSON.stringify(dossier, null, 2), "utf8");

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

/** 运行整站巡检生成真实待审 FAQ 飞轮草案并保持维护快照最新（非过期）。 */
async function seedPendingFaqDraftWithFreshMaintenance(
  slug = SLUG
): Promise<void> {
  const snap = await executeSiteMaintenance(slug, "admin");
  if (!snap.proposals.some((item) => item.status === "draft_pending_review")) {
    throw new Error("整站巡检未生成待审 FAQ 草案");
  }
}

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), "sf-self-op-"));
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
  await enrichFixtureForProposals(SLUG);
  pinLiveVersion(s);

  const adminLogin = authenticateAccount("admin", password);
  adminToken = adminLogin.access_token;
  adminSession = adminLogin.profile;

  const tenantLogin = authenticateAccount("demo_operator", password);
  tenantToken = tenantLogin.access_token;
  tenantSession = tenantLogin.profile;

  agentMock.getAgentStatus.mockReturnValue({
    configured: true,
    provider: "openai",
    engine: "mastra",
  });
  agentMock.runAgentTask.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

describe("SO-03 提案台账、去重记忆、批量审批与对账", () => {
  it("只读接口绝不创建 self-operate 目录，连续运行两周期幂等无重复且不改动线上发布指针", async () => {
    expect(existsSync(selfOperateDir())).toBe(false);
    const emptyWs = await readSelfOperate(SLUG);
    expect(SelfOperateWorkspaceSchema.parse(emptyWs).proposals).toEqual([]);
    expect(await countPendingOpsProposals(SLUG)).toBe(0);
    expect(existsSync(selfOperateDir())).toBe(false);

    const beforeRelease = deployment(paths())?.active?.id;
    expect(beforeRelease).toBeTruthy();

    const first = await runSelfOperateCycle(SLUG, "system:scheduler", {
      useModel: false,
      cycleId: "cycle-idempotent-1",
    });
    expect(agentMock.runAgentTask).toHaveBeenCalledTimes(0);
    expect(first.model_calls).toBe(0);
    expect(first.added).toBeGreaterThan(0);
    expect(first.total_pending).toBeGreaterThan(0);
    expect(deployment(paths())?.active?.id).toBe(beforeRelease);

    const ws1 = await readSelfOperate(SLUG);
    const ids1 = ws1.proposals.map((p) => p.id);
    const keys1 = ws1.proposals.map((p) => p.dedupe_key);
    expect(new Set(ids1).size).toBe(ids1.length);
    expect(new Set(keys1).size).toBe(keys1.length);

    const second = await runSelfOperateCycle(SLUG, "system:scheduler", {
      useModel: false,
      cycleId: "cycle-idempotent-2",
    });
    expect(second.added).toBe(0);
    expect(second.continued).toBe(first.total_pending);
    expect(second.expired).toBe(0);
    expect(deployment(paths())?.active?.id).toBe(beforeRelease);

    const ws2 = await readSelfOperate(SLUG);
    expect(ws2.proposals.length).toBe(ws1.proposals.length);
    expect(new Set(ws2.proposals.map((p) => p.id)).size).toBe(ws2.proposals.length);
    expect(new Set(ws2.proposals.map((p) => p.dedupe_key)).size).toBe(
      ws2.proposals.length
    );
  });

  it("否决 SEO 建议与选题后永久保留记忆，模型改写标题但关键词和产品相同时仍不回流待审", async () => {
    await runSelfOperateCycle(SLUG, "admin", {
      useModel: false,
      cycleId: "cycle-dismiss-1",
    });
    const ws1 = await readSelfOperate(SLUG);
    const seoTarget = ws1.proposals.find(
      (p) => p.source === "seo_fix" && p.state === "pending"
    )!;
    const topicTarget = ws1.proposals.find(
      (p) => p.source === "article_topic" && p.state === "pending"
    )!;
    expect(seoTarget).toBeDefined();
    expect(topicTarget).toBeDefined();

    // 提取原选题关键词与关联产品，用于下一轮构造模型改写标题测试
    const cachePath = join(paths().dossierDir, "articles", "topics-cache.json");
    const cachedTopics = (
      JSON.parse(readFileSync(cachePath, "utf8")) as {
        topics: Array<{
          id: string;
          target_keyword: string;
          related_product_slugs: string[];
        }>;
      }
    ).topics;
    const originalTopic = cachedTopics.find((t) => t.id === topicTarget.source_id)!;
    expect(originalTopic).toBeDefined();

    const afterDismiss = await decideOpsProposals(SLUG, adminSession, {
      action: "dismiss",
      ids: [seoTarget.id, topicTarget.id],
      reason: "本季度暂不推进该方向",
    });
    const dismissedSeo = afterDismiss.proposals.find((p) => p.id === seoTarget.id);
    const dismissedTopic = afterDismiss.proposals.find((p) => p.id === topicTarget.id);
    expect(dismissedSeo?.state).toBe("dismissed");
    expect(dismissedSeo?.dismiss_reason).toBe("本季度暂不推进该方向");
    expect(dismissedTopic?.state).toBe("dismissed");

    // 模拟下一周期模型换一种标题表述，但关键词大小写/空白归一化后与关联产品完全相同
    agentMock.runAgentTask
      .mockResolvedValueOnce({ text: JSON.stringify({ items: [] }) })
      .mockResolvedValueOnce({
        text: JSON.stringify({
          topics: [
            {
              topic: "Completely Reworded Title That Should Still Be Filtered",
              angle: "Reworded angle",
              target_keyword: `  ${originalTopic.target_keyword.toUpperCase()}  `,
              recommended_layout: "editorial-guide",
              category: "Insights",
              related_product_slugs: [...originalTopic.related_product_slugs].reverse(),
              origin: "ai-topic",
              reason: "Model reworded suggestion",
            },
          ],
        }),
      });

    await runSelfOperateCycle(SLUG, "admin", {
      useModel: true,
      cycleId: "cycle-dismiss-2",
    });
    const ws2 = await readSelfOperate(SLUG);
    expect(ws2.proposals.find((p) => p.id === seoTarget.id)?.state).toBe("dismissed");
    expect(ws2.proposals.find((p) => p.id === topicTarget.id)?.state).toBe(
      "dismissed"
    );
    const expectedKey = computeArticleTopicDedupeKey(
      originalTopic.target_keyword,
      originalTopic.related_product_slugs
    );
    expect(
      ws2.proposals.filter(
        (p) => p.dedupe_key === expectedKey && p.state === "pending"
      )
    ).toHaveLength(0);
    expect(
      ws2.proposals.some((p) =>
        p.title.includes("Completely Reworded Title That Should Still Be Filtered")
      )
    ).toBe(false);
  });

  it("dossier.json 变动导致 FAQ 草稿 ID 重算后不产生重复条目，且单次批量批准 faq_draft + seo_fix 不触发 409", async () => {
    await seedPendingFaqDraftWithFreshMaintenance(SLUG);
    await runSelfOperateCycle(SLUG, "admin", {
      useModel: false,
      cycleId: "cycle-faq-1",
    });

    const ws1 = await readSelfOperate(SLUG);
    const faqItems1 = ws1.proposals.filter(
      (p) => p.source === "faq_draft" && p.state === "pending"
    );
    expect(faqItems1.length).toBeGreaterThanOrEqual(1);
    const faqProposal = faqItems1[0];
    const snapshotBefore = await getMaintenanceSnapshot(SLUG);
    const oldDraftIds = new Set(
      (snapshotBefore?.proposals ?? []).map((item) => item.id)
    );
    expect(oldDraftIds.size).toBeGreaterThanOrEqual(1);

    // 改写 dossier.json 联系方式迫使 computeFaqProposalId 重算全部 draft.id，再刷新巡检快照
    const dossier: EnterpriseDossier = EnterpriseDossierSchema.parse(
      JSON.parse(readFileSync(paths().dossierFile, "utf8"))
    );
    dossier.contact.phone = "+86-755-99990000";
    writeFileSync(paths().dossierFile, JSON.stringify(dossier, null, 2), "utf8");
    await executeSiteMaintenance(SLUG, "admin");

    const snapshotAfter = await getMaintenanceSnapshot(SLUG);
    const newDraftIds = (snapshotAfter?.proposals ?? []).map((item) => item.id);
    expect(newDraftIds.length).toBeGreaterThanOrEqual(1);
    expect(newDraftIds.every((id) => !oldDraftIds.has(id))).toBe(true);

    // 重新运行周期：FAQ 条目沿用稳定 ID 与档案无关 dedupe_key，绝不产生重复条目
    await runSelfOperateCycle(SLUG, "admin", {
      useModel: false,
      cycleId: "cycle-faq-2",
    });
    const ws2 = await readSelfOperate(SLUG);
    const faqItems2 = ws2.proposals.filter((p) => p.source === "faq_draft");
    expect(faqItems2).toHaveLength(faqItems1.length);
    expect(faqItems2.map((p) => p.id)).toEqual(faqItems1.map((p) => p.id));
    expect(faqItems2.map((p) => p.dedupe_key)).toEqual(
      faqItems1.map((p) => p.dedupe_key)
    );

    // 找到一条可自动应用的 SEO 文案修复项，在单次请求中故意把 seo_fix 排在 faq_draft 前面提交批量批准
    const seoCopy = ws2.proposals.find(
      (p) =>
        p.source === "seo_fix" &&
        p.state === "pending" &&
        p.risk_tier !== "manual_only"
    )!;
    expect(seoCopy).toBeDefined();

    const afterApprove = await decideOpsProposals(SLUG, adminSession, {
      action: "approve",
      ids: [seoCopy.id, faqProposal.id],
    });
    const approvedFaq = afterApprove.proposals.find((p) => p.id === faqProposal.id);
    const approvedSeo = afterApprove.proposals.find((p) => p.id === seoCopy.id);
    expect(approvedFaq?.state).toBe("applied");
    expect(approvedFaq?.effective_at).toBeTruthy();
    expect(approvedFaq?.baseline).toBeDefined();
    expect(approvedSeo?.state).toBe("applied");
    expect(approvedSeo?.effective_at).toBeTruthy();
    expect(approvedSeo?.baseline).toBeDefined();
  });

  it("产品已有 2 条 FAQ 时单次批量批准 inquiry + sweep 两条 FAQ 草案与 seo_fix 原子成功，且过期快照校验与顺序无关、后段失败不丢前段台账元数据", async () => {
    const p = paths(SLUG);
    const dossier: EnterpriseDossier = EnterpriseDossierSchema.parse(
      JSON.parse(readFileSync(p.dossierFile, "utf8"))
    );
    const product = dossier.products[0];
    expect(product).toBeDefined();
    // 预置 2 条已有 FAQ（复现审批第 1 条后 faqs.length 达 3 导致旧循环中第 2 条 sweep 草稿被巡检清理的缺陷）
    product.faqs = [
      {
        question: { en: "Existing FAQ 1 for P0?", zh: "已有问答 1？" },
        answer: { en: "Verified answer 1.", zh: "核验回答 1。" },
        verifiedSource: `dossier.json#products.${product.slug}`,
      },
      {
        question: { en: "Existing FAQ 2 for P0?", zh: "已有问答 2？" },
        answer: { en: "Verified answer 2.", zh: "核验回答 2。" },
        verifiedSource: `dossier.json#products.${product.slug}`,
      },
    ];
    writeFileSync(p.dossierFile, JSON.stringify(dossier, null, 2), "utf8");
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
    pinLiveVersion(p);

    // 运行一次最新巡检后写入同一产品上的 inquiry + sweep 两条待审 FAQ 草案
    await executeSiteMaintenance(SLUG, "admin");
    const makeBilingual = (en: string, zh: string) => {
      const out: Record<string, string> = {};
      for (const loc of dossier.locales) {
        out[loc] = loc === "zh" ? zh : en;
      }
      return out;
    };
    writeJson(p.draftProposalsFile, {
      generatedAt: new Date().toISOString(),
      policy: "draft-pr-review",
      proposals: [
        {
          productSlug: product.slug,
          status: "draft_pending_review",
          source: "inquiry",
          inquiry_id: "inq-batch-001",
          groundedSourceRefs: [`dossier.json#products.${product.slug}`, "inquiry:inq-batch-001"],
          proposedFaq: {
            question: makeBilingual(
              `Can ${product.slug} support custom voltage input?`,
              `${product.slug} 是否支持定制供电电压？`
            ),
            answer: makeBilingual(
              `Contact ${dossier.contact.email} with required voltage specifications.`,
              `请发送供电电压需求至 ${dossier.contact.email} 核对工程方案。`
            ),
          },
        },
        {
          productSlug: product.slug,
          status: "draft_pending_review",
          source: "sweep",
          groundedSourceRefs: [`dossier.json#products.${product.slug}`],
          proposedFaq: {
            question: makeBilingual(
              `What acceptance documentation ships with ${product.slug}?`,
              `${product.slug} 随箱附带哪些出厂验收资料？`
            ),
            answer: makeBilingual(
              `Every unit ships with factory inspection records verified by ${dossier.legalName}.`,
              `每台设备均随箱提供 ${dossier.legalName} 出厂检验记录。`
            ),
          },
        },
      ],
    });

    await runSelfOperateCycle(SLUG, "admin", {
      useModel: false,
      cycleId: "cycle-2faq-batch",
    });
    const ws = await readSelfOperate(SLUG);
    const pendingFaqs = ws.proposals.filter(
      (item) => item.source === "faq_draft" && item.state === "pending"
    );
    expect(pendingFaqs).toHaveLength(2);
    const inquiryFaq = pendingFaqs.find((item) =>
      item.signals.some((s) => s.kind === "inquiry")
    )!;
    const sweepFaq = pendingFaqs.find((item) => item.id !== inquiryFaq.id)!;
    const seoCopy = ws.proposals.find(
      (item) =>
        item.source === "seo_fix" &&
        item.state === "pending" &&
        item.risk_tier !== "manual_only"
    )!;
    expect(inquiryFaq).toBeDefined();
    expect(sweepFaq).toBeDefined();
    expect(seoCopy).toBeDefined();

    // 1. 先篡改 maintenance.json 使其过期，验证 [inquiry, sweep] 同样稳定拦截 409（不依赖顺序暗中洗白快照）
    const savedSnap = JSON.parse(
      readFileSync(p.maintenanceSnapshotFile, "utf8")
    ) as { revision: string; summary: Record<string, unknown> };
    const originalRevision = savedSnap.revision;
    writeJson(p.maintenanceSnapshotFile, {
      ...savedSnap,
      revision: "stale-revision-marker",
    });
    await expect(
      decideOpsProposals(SLUG, adminSession, {
        action: "approve",
        ids: [inquiryFaq.id, sweepFaq.id],
      })
    ).rejects.toMatchObject({ status: 409 });

    // 恢复最新巡检 revision 后，单次批量批准 [inquiryFaq, sweepFaq, seoCopy] 全部原子成功
    writeJson(p.maintenanceSnapshotFile, {
      ...savedSnap,
      revision: originalRevision,
    });
    const afterBatch = await decideOpsProposals(SLUG, adminSession, {
      action: "approve",
      ids: [inquiryFaq.id, sweepFaq.id, seoCopy.id],
    });
    for (const id of [inquiryFaq.id, sweepFaq.id, seoCopy.id]) {
      const entry = afterBatch.proposals.find((item) => item.id === id);
      expect(entry?.state).toBe("applied");
      expect(entry?.effective_at).toBeTruthy();
      expect(entry?.baseline).toBeDefined();
      expect(entry?.decided_by).toBe(adminSession.username);
    }
    const updatedDossier = EnterpriseDossierSchema.parse(
      JSON.parse(readFileSync(p.dossierFile, "utf8"))
    );
    expect(updatedDossier.products[0].faqs).toHaveLength(4);

    // 2. 验证后段（seo_fix）抛出 409 时，前段已提交的 FAQ 批准仍经 finally 保留 baseline/decided_by/effective_at
    await executeSiteMaintenance(SLUG, "admin");
    writeJson(p.draftProposalsFile, {
      generatedAt: new Date().toISOString(),
      policy: "draft-pr-review",
      proposals: [
        {
          productSlug: product.slug,
          status: "draft_pending_review",
          source: "inquiry",
          inquiry_id: "inq-partial-002",
          groundedSourceRefs: [`dossier.json#products.${product.slug}`],
          proposedFaq: {
            question: makeBilingual(
              `Does ${product.slug} include spare seal kits?`,
              `${product.slug} 是否随附备用密封件包？`
            ),
            answer: makeBilingual(
              `Spare seal kits are available through ${dossier.contact.email}.`,
              `备件包可通过 ${dossier.contact.email} 随单增配。`
            ),
          },
        },
        {
          productSlug: product.slug,
          status: "draft_pending_review",
          source: "inquiry",
          inquiry_id: "inq-reject-003",
          groundedSourceRefs: [`dossier.json#products.${product.slug}`],
          proposedFaq: {
            question: makeBilingual(
              `Can ${product.slug} be rented short term?`,
              `${product.slug} 是否支持短期租赁？`
            ),
            answer: makeBilingual(
              `Contact ${dossier.contact.email} to confirm sales terms.`,
              `请联系 ${dossier.contact.email} 确认销售与交付条款。`
            ),
          },
        },
      ],
    });
    await runSelfOperateCycle(SLUG, "admin", {
      useModel: false,
      cycleId: "cycle-partial-fail",
    });
    const wsPartial = await readSelfOperate(SLUG);
    const faqKeep = wsPartial.proposals.find(
      (item) =>
        item.source === "faq_draft" &&
        item.state === "pending" &&
        item.title.includes("spare seal kits")
    )!;
    const faqDismissA = wsPartial.proposals.find(
      (item) =>
        item.source === "faq_draft" &&
        item.state === "pending" &&
        item.title.includes("rented short term")
    )!;
    expect(faqKeep).toBeDefined();
    expect(faqDismissA).toBeDefined();

    // 人为将一条 pending 的 seo_fix 在原存储中标为不可自动应用，使阶段 2 applySeoFixProposals 跳过它并抛 409
    const seoFile = join(p.draftsDir, "seo-fix-proposals.json");
    const seoStored = JSON.parse(readFileSync(seoFile, "utf8")) as {
      proposals: Array<Record<string, unknown>>;
    };
    const fakePendingSeoId = "seo-force-skip-test";
    seoStored.proposals.push({
      id: fakePendingSeoId,
      kind: "meta_and_copy",
      status: "pending",
      severity: "warning",
      layer: "eeat-geo-evidence",
      title: "Force skip SEO fix",
      description: "Will be skipped during apply to verify finally persistence",
      expected_impact: "Test partial failure",
      target_label: "Hero",
      auto_applicable: false,
      payload: { kind: "meta_and_copy" },
      created_at: new Date().toISOString(),
    });
    writeJson(seoFile, seoStored);

    const ledgerFile = join(selfOperateDir(), "ledger.json");
    const currentLedger = JSON.parse(readFileSync(ledgerFile, "utf8")) as Array<
      Record<string, unknown>
    >;
    const forcedSeoProposalId = `seo_fix:${fakePendingSeoId}`;
    currentLedger.push({
      id: forcedSeoProposalId,
      source: "seo_fix",
      source_id: fakePendingSeoId,
      dedupe_key: forcedSeoProposalId,
      title: "Force skip SEO fix",
      summary: "Trigger phase 2 failure after phase 1 commits",
      signals: [{ kind: "audit", detail: "test" }],
      risk_tier: "needs_approval",
      state: "pending",
      first_seen_at: new Date().toISOString(),
      last_seen_cycle: "cycle-partial-fail",
      observe_days: 28,
    });
    writeJson(ledgerFile, currentLedger);

    await expect(
      decideOpsProposals(SLUG, adminSession, {
        action: "approve",
        ids: [faqKeep.id, forcedSeoProposalId],
      })
    ).rejects.toMatchObject({ status: 409 });

    // 验证阶段 1 已提交的 FAQ 元数据已被 finally 落盘保存至 ledger.json
    const persistedAfterFail = JSON.parse(
      readFileSync(ledgerFile, "utf8")
    ) as Array<{
      id: string;
      state: string;
      baseline?: unknown;
      decided_by?: string;
      effective_at?: string;
    }>;
    const savedFaqKeep = persistedAfterFail.find((item) => item.id === faqKeep.id);
    expect(savedFaqKeep?.state).toBe("applied");
    expect(savedFaqKeep?.baseline).toBeDefined();
    expect(savedFaqKeep?.decided_by).toBe(adminSession.username);
    expect(savedFaqKeep?.effective_at).toBeTruthy();

    // 3. 验证批量 dismiss FAQ 走 batchFaqProposals("batch_reject") 落盘拒绝原因
    const afterDismissFaq = await decideOpsProposals(SLUG, adminSession, {
      action: "dismiss",
      ids: [faqDismissA.id],
      reason: "公司仅提供整机销售，不提供租赁",
    });
    const dismissedItem = afterDismissFaq.proposals.find(
      (item) => item.id === faqDismissA.id
    );
    expect(dismissedItem?.state).toBe("dismissed");
    expect(dismissedItem?.dismiss_reason).toBe("公司仅提供整机销售，不提供租赁");
    const snapAfterDismiss = await getMaintenanceSnapshot(SLUG);
    const rejectedInStore = snapAfterDismiss?.proposals.find((d) =>
      (d.proposedFaq.question.en ?? "").includes("rented short term")
    );
    expect(rejectedInStore?.status).toBe("rejected");
    expect(rejectedInStore?.rejected_reason).toBe("公司仅提供整机销售，不提供租赁");
  });

  it("租户在巡检台批准 FAQ 草案后，readSelfOperate 自动对账为 applied", async () => {
    await seedPendingFaqDraftWithFreshMaintenance(SLUG);
    await runSelfOperateCycle(SLUG, "admin", {
      useModel: false,
      cycleId: "cycle-tenant-faq",
    });
    const wsBefore = await readSelfOperate(SLUG);
    const faqProposal = wsBefore.proposals.find(
      (p) => p.source === "faq_draft" && p.state === "pending"
    )!;
    expect(faqProposal).toBeDefined();

    // 模拟租户经巡检工作台直接批准同一 FAQ 草案
    const snap = await getMaintenanceSnapshot(SLUG);
    const liveDraft = snap?.proposals.find(
      (d) => d.status === "draft_pending_review"
    )!;
    await approveFaqProposal(SLUG, liveDraft.id, { actor: tenantSession.username });

    const wsAfter = await readSelfOperate(SLUG);
    const reconciledFaq = wsAfter.proposals.find((p) => p.id === faqProposal.id);
    expect(reconciledFaq?.state).toBe("applied");
    expect(reconciledFaq?.effective_at).toBeTruthy();
  });

  it("批准文章选题仅生成草稿并写入 originRef、不改线上版本，文章发布后对账自动补齐 effective_at", async () => {
    await runSelfOperateCycle(SLUG, "admin", {
      useModel: false,
      cycleId: "cycle-topic-approve",
    });
    const ws1 = await readSelfOperate(SLUG);
    const topicProposal = ws1.proposals.find(
      (p) => p.source === "article_topic" && p.state === "pending"
    )!;
    expect(topicProposal).toBeDefined();

    const releaseBefore = deployment(paths())?.active?.id;
    agentMock.getAgentStatus.mockReturnValue({
      configured: false,
      provider: "none",
      engine: "deterministic",
    });

    const wsAfterApprove = await decideOpsProposals(SLUG, adminSession, {
      action: "approve",
      ids: [topicProposal.id],
    });
    expect(deployment(paths())?.active?.id).toBe(releaseBefore);

    const appliedTopic = wsAfterApprove.proposals.find(
      (p) => p.id === topicProposal.id
    )!;
    expect(appliedTopic.state).toBe("applied");
    expect(appliedTopic.baseline).toBeDefined();
    expect(appliedTopic.effective_at).toBeUndefined();

    const articles = readWorkspaceArticles(root, SLUG);
    const created = articles.find(
      (a) => a.originRef === `ops-proposal:${topicProposal.id}`
    )!;
    expect(created).toBeDefined();
    expect(created.status).toBe("draft");

    // 人工在文章工作室发布该草稿后，readSelfOperate 自动回填 effective_at
    await transitionSiteArticleStatus(SLUG, created.id, "publish", adminSession);
    const wsAfterPublish = await readSelfOperate(SLUG);
    const publishedTopic = wsAfterPublish.proposals.find(
      (p) => p.id === topicProposal.id
    )!;
    expect(publishedTopic.effective_at).toBeTruthy();
  });

  it("模型抛错时周期仍平稳完成并将错误写入周期报告；失去管理员权限与 manual_only 批准均被拒绝", async () => {
    agentMock.runAgentTask.mockRejectedValue(new Error("upstream LLM timeout"));
    const report = await runSelfOperateCycle(SLUG, "admin", {
      useModel: true,
      cycleId: "cycle-model-error",
    });
    expect(report.total_pending).toBeGreaterThan(0);
    expect(report.errors.some((msg) => msg.includes("upstream LLM timeout"))).toBe(
      true
    );

    const ws = await readSelfOperate(SLUG);
    const manualOnly = ws.proposals.find(
      (p) => p.risk_tier === "manual_only" && p.state === "pending"
    );
    if (manualOnly) {
      await expect(
        decideOpsProposals(SLUG, adminSession, {
          action: "approve",
          ids: [manualOnly.id],
        })
      ).rejects.toMatchObject({ status: 400 });
    }

    // 未知提案 ID 返回 400
    await expect(
      decideOpsProposals(SLUG, adminSession, {
        action: "approve",
        ids: ["seo_fix:non-existent-id"],
      })
    ).rejects.toMatchObject({ status: 400 });

    // 非管理员租户账号调用 decideOpsProposals 被 403 拒绝
    const anyPending = ws.proposals.find((p) => p.state === "pending")!;
    await expect(
      decideOpsProposals(SLUG, tenantSession, {
        action: "dismiss",
        ids: [anyPending.id],
      })
    ).rejects.toMatchObject({ status: 403 });

    // 失去管理员权限的账号（例如被停用的次级账号）调用 decideOpsProposals 被拒绝
    const fakeDemotedSession: SessionProfile = {
      ...tenantSession,
      role: "admin",
    };
    await expect(
      decideOpsProposals(SLUG, fakeDemotedSession, {
        action: "dismiss",
        ids: [anyPending.id],
      })
    ).rejects.toMatchObject({ status: 403 });

    // 停用租户账号后继续保持 403 拦截
    updateAccount(tenantSession.id, { is_active: false }, adminSession);
    await expect(
      decideOpsProposals(SLUG, tenantSession, {
        action: "dismiss",
        ids: [anyPending.id],
      })
    ).rejects.toMatchObject({ status: 403 });
  });

  it("原存储中消失的旧待审项标为 expired，internal_link 标为 auto_safe 且仅作为标签不自动执行", async () => {
    // 1. 写入一个断链 CTA 触发 internal_link（auto_safe）建议，并在后续周期移除该断链以验证 expired 状态
    const p = paths(SLUG);
    const compiled = JSON.parse(readFileSync(p.siteCompiledJsonFile, "utf8")) as {
      pages: Array<{
        route: string;
        blocks: Array<{
          blockType: string;
          props: Record<string, unknown>;
        }>;
      }>;
    };
    const homePage = compiled.pages.find((pg) => pg.route === "/en");
    const heroBlock = homePage?.blocks.find(
      (b) => b.blockType === "HeroMetricsBlock"
    );
    expect(heroBlock).toBeDefined();
    const originalHref = heroBlock!.props.primaryCtaHref;
    heroBlock!.props.primaryCtaHref = "/en/broken-dead-page";
    writeJson(p.siteCompiledJsonFile, compiled);
    // 同步更新已发布快照中的 site.json 以便诊断命中该断链
    const activeRelId = deployment(p)!.active!.id;
    const liveSiteJson = join(
      p.artifactsDir,
      "releases",
      activeRelId,
      "src/data/site.json"
    );
    writeJson(liveSiteJson, compiled);

    const beforeRelease = deployment(p)!.active!.id;
    await runSelfOperateCycle(SLUG, "system:scheduler", {
      useModel: false,
      cycleId: "cycle-autosafe-1",
    });
    expect(deployment(p)!.active!.id).toBe(beforeRelease);

    const ws1 = await readSelfOperate(SLUG);
    const linkProposal = ws1.proposals.find(
      (item) => item.risk_tier === "auto_safe" && item.state === "pending"
    );
    expect(linkProposal).toBeDefined();
    expect(linkProposal?.source).toBe("seo_fix");

    // 2. 修复断链后再次运行周期：原 pending 条目不在当前来源中，应转为 expired
    heroBlock!.props.primaryCtaHref = originalHref;
    writeJson(p.siteCompiledJsonFile, compiled);
    writeJson(liveSiteJson, compiled);

    const report2 = await runSelfOperateCycle(SLUG, "system:scheduler", {
      useModel: false,
      cycleId: "cycle-autosafe-2",
    });
    expect(report2.expired).toBeGreaterThanOrEqual(1);
    const ws2 = await readSelfOperate(SLUG);
    const expiredLink = ws2.proposals.find((item) => item.id === linkProposal!.id);
    expect(expiredLink?.state).toBe("expired");
    expect(ws2.counts.expired).toBeGreaterThanOrEqual(1);
  });
});

describe("SO-04 调度挂载、配置隔离与每日 UTC 快照", () => {
  it("开关关闭时不产生 self-operate 目录；仅开自运营不要求正式域名且按间隔到期触发", async () => {
    const schedFile = join(paths().artifactsDir, "operations", "schedule.json");
    writeJson(schedFile, { ...defaultSchedule, self_operate: false });
    await runDueOperations(SLUG, true);
    expect(existsSync(selfOperateDir())).toBe(false);

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-06-01T02:00:00.000Z"));

    writeJson(schedFile, {
      ...defaultSchedule,
      self_operate: true,
      self_operate_interval_days: 7,
    });
    await runDueOperations(SLUG, true);
    expect(existsSync(selfOperateDir())).toBe(true);
    expect(existsSync(join(paths().artifactsDir, "operations", "last.json"))).toBe(
      false
    );

    const ops1 = await siteOperations(SLUG);
    expect(ops1.self_operate?.last_cycle_at).toBe("2026-06-01T02:00:00.000Z");
    expect(ops1.self_operate?.pending_count).toBeGreaterThan(0);

    // 同一 UTC 日再次扫描：周期未到期且当日快照已写入，不重复运行也不重写 daily-seo.json
    const dailySeoFile = join(paths().dossierDir, "analytics", "daily-seo.json");
    expect(existsSync(dailySeoFile)).toBe(true);
    const snapMtime1 = statSync(dailySeoFile).mtimeMs;
    const snapsDay1 = JSON.parse(readFileSync(dailySeoFile, "utf8")) as Array<{
      date: string;
    }>;
    expect(snapsDay1.map((s) => s.date)).toEqual(["2026-06-01"]);

    vi.setSystemTime(new Date("2026-06-01T14:00:00.000Z"));
    await runDueOperations(SLUG, true);
    expect((await siteOperations(SLUG)).self_operate?.last_cycle_at).toBe(
      "2026-06-01T02:00:00.000Z"
    );
    expect(statSync(dailySeoFile).mtimeMs).toBe(snapMtime1);

    // 推进至次日（UTC 日期变化但未满 7 天）：仅写入每日快照一次，不触发周期
    vi.setSystemTime(new Date("2026-06-02T03:00:00.000Z"));
    await runDueOperations(SLUG, true);
    expect((await siteOperations(SLUG)).self_operate?.last_cycle_at).toBe(
      "2026-06-01T02:00:00.000Z"
    );
    const snapsDay2 = JSON.parse(readFileSync(dailySeoFile, "utf8")) as Array<{
      date: string;
    }>;
    expect(snapsDay2.map((s) => s.date)).toEqual(["2026-06-01", "2026-06-02"]);
    const snapMtime2 = statSync(dailySeoFile).mtimeMs;

    // 次日再次扫描：不再重写当日快照
    vi.setSystemTime(new Date("2026-06-02T18:00:00.000Z"));
    await runDueOperations(SLUG, true);
    expect(statSync(dailySeoFile).mtimeMs).toBe(snapMtime2);

    // 推进至第 8 天（满 7 天间隔）：再次触发自运营周期
    vi.setSystemTime(new Date("2026-06-08T03:00:00.000Z"));
    await runDueOperations(SLUG, true);
    expect((await siteOperations(SLUG)).self_operate?.last_cycle_at).toBe(
      "2026-06-08T03:00:00.000Z"
    );
  });

  it("仅修改 self_operate 配置绝不触发传统线上检查重跑；站点持锁时跳过；自运营错误绝不写入 last.json", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-07-01T00:00:00.000Z"));

    const schedFile = join(paths().artifactsDir, "operations", "schedule.json");
    const lastFile = join(paths().artifactsDir, "operations", "last.json");

    // 1. 先执行一次传统线上检查并记录 last.json 时间戳
    writeJson(schedFile, { ...defaultSchedule, live: true, interval_hours: 24 });
    await runDueOperations(SLUG, true);
    const firstLastRun = (await siteOperations(SLUG)).last_run;
    expect(firstLastRun).toBe("2026-07-01T00:00:00.000Z");

    // 2. 1 小时后只开启 self_operate 并修改间隔天数：传统检查不得提前重跑
    vi.setSystemTime(new Date("2026-07-01T01:00:00.000Z"));
    writeJson(schedFile, {
      ...defaultSchedule,
      live: true,
      interval_hours: 24,
      self_operate: true,
      self_operate_interval_days: 5,
    });
    await runDueOperations(SLUG, true);
    const afterToggle = await siteOperations(SLUG);
    expect(afterToggle.last_run).toBe(firstLastRun);
    expect(afterToggle.self_operate?.last_cycle_at).toBe("2026-07-01T01:00:00.000Z");

    // 3. 站点被其他写任务占用时跳过，释放锁后下一次扫描正常执行
    vi.setSystemTime(new Date("2026-07-07T02:00:00.000Z"));
    await withSiteJobLock(SLUG, "build", "worker", async () => {
      await runDueOperations(SLUG, true);
    });
    expect((await siteOperations(SLUG)).self_operate?.last_cycle_at).toBe(
      "2026-07-01T01:00:00.000Z"
    );
    await runDueOperations(SLUG, true);
    expect((await siteOperations(SLUG)).self_operate?.last_cycle_at).toBe(
      "2026-07-07T02:00:00.000Z"
    );

    // 4. 自运营报错时，operations/last.json 绝不被创建或修改，但 siteOperations 合并暴露该错误
    const brokenSlug = "uncompiled-site";
    const brokenPaths = paths(brokenSlug);
    mkdirSync(join(brokenPaths.artifactsDir, "operations"), { recursive: true });
    // 保留无效 dossier.json（通过 slug 存在检查但无法编译），且无 site.json
    writeFileSync(brokenPaths.dossierFile, "{invalid-json", "utf8");
    writeJson(join(brokenPaths.artifactsDir, "operations", "schedule.json"), {
      ...defaultSchedule,
      self_operate: true,
    });
    await runDueOperations(brokenSlug, true);
    expect(
      existsSync(join(brokenPaths.artifactsDir, "operations", "last.json"))
    ).toBe(false);
    const brokenOps = await siteOperations(brokenSlug);
    expect(brokenOps.self_operate?.last_error).toBeTruthy();
    expect(brokenOps.last_errors).toContain(brokenOps.self_operate?.last_error);
    expect(existsSync(lastFile)).toBe(true);
  });
});

describe("SO-05 定时模型计量、心跳续租、幂等复用与额度耗尽降级", () => {
  it("未配置任务数据库时 system:scheduler 绝不发起未计量模型调用，自动降级为确定性规则", async () => {
    vi.stubEnv("SITEFORGE_DATABASE_URL", "");
    const report = await runSelfOperateCycle(SLUG, "system:scheduler", {
      useModel: true,
      cycleId: "cycle-unmetered-guard",
    });
    expect(agentMock.runAgentTask).toHaveBeenCalledTimes(0);
    expect(report.model_calls).toBe(0);
    expect(report.total_pending).toBeGreaterThan(0);
    expect(report.errors.some((e) => e.includes("未配置任务数据库"))).toBe(true);
  });

  it("开启计量后每次实际模型调用前均扣费 mastra、两步间发心跳、完成后置 complete，同周期重跑不重复计费", async () => {
    const taskId = randomUUID();
    const createdTasks = new Map<string, TaskItem>();
    const chargeCalls: Array<{ id: string; service: string }> = [];
    const updatePatches: Array<Record<string, unknown>> = [];

    const metering: SelfOperateMeteringHooks = {
      createTask: vi.fn(async (input) => {
        const existing = createdTasks.get(input.key);
        if (existing) return existing;
        const created: TaskItem = {
          id: taskId,
          tenant: input.tenant,
          actor: input.actor,
          kind: input.kind,
          revision: input.revision,
          state: "running",
          stage: "开始自运营周期",
          attempts: 1,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          units: 0,
          cost: 0,
          events: [],
        };
        createdTasks.set(input.key, created);
        return created;
      }),
      chargeTask: vi.fn(async (_tenant, id, _attempt, service) => {
        chargeCalls.push({ id, service });
      }),
      updateTask: vi.fn(async (_tenant, id, _attempt, patch) => {
        updatePatches.push({ ...patch });
        for (const [key, item] of createdTasks.entries()) {
          if (item.id === id && patch.state) {
            createdTasks.set(key, { ...item, state: patch.state });
          }
        }
        return true;
      }),
    };

    agentMock.runAgentTask
      .mockResolvedValueOnce({ text: JSON.stringify({ items: [] }) })
      .mockResolvedValueOnce({ text: JSON.stringify({ topics: [] }) });

    const first = await runSelfOperateCycle(SLUG, "system:scheduler", {
      useModel: true,
      cycleId: "cycle-metered-1",
      metering,
    });
    expect(metering.createTask).toHaveBeenCalledTimes(1);
    expect(metering.createTask).toHaveBeenCalledWith(
      expect.objectContaining({ tenant: SLUG, kind: "operate" })
    );
    expect(first.model_calls).toBe(2);
    expect(chargeCalls).toEqual([
      { id: taskId, service: "mastra" },
      { id: taskId, service: "mastra" },
    ]);
    expect(updatePatches.some((p) => Object.keys(p).length === 0)).toBe(true);
    expect(updatePatches[updatePatches.length - 1]).toMatchObject({
      state: "complete",
    });

    // 同周期重跑：createTask 返回已完成任务，不产生第二条任务也不重复计费或再调模型
    const second = await runSelfOperateCycle(SLUG, "system:scheduler", {
      useModel: true,
      cycleId: "cycle-metered-1",
      metering,
    });
    expect(createdTasks.size).toBe(1);
    expect(chargeCalls).toHaveLength(2);
    expect(second.model_calls).toBe(0);
    expect(agentMock.runAgentTask).toHaveBeenCalledTimes(2);
  });

  it("日额度为 0（createTask 429）或中途额度用尽（chargeTask 429）均标记 quota_exhausted 且平稳完成周期", async () => {
    const quotaCreateMetering: SelfOperateMeteringHooks = {
      createTask: vi.fn(async () => {
        throw new AdminHttpError(429, "本站今日调用次数已达到限额");
      }),
      chargeTask: vi.fn(),
      updateTask: vi.fn(),
    };

    const report1 = await runSelfOperateCycle(SLUG, "system:scheduler", {
      useModel: true,
      cycleId: "cycle-quota-zero",
      metering: quotaCreateMetering,
    });
    expect(agentMock.runAgentTask).toHaveBeenCalledTimes(0);
    expect(report1.model_calls).toBe(0);
    expect(report1.quota_exhausted).toBe(true);
    expect(report1.total_pending).toBeGreaterThan(0);
    expect(report1.errors.some((e) => e.includes("限额"))).toBe(true);

    // 模拟第一次扣费成功、第二次扣费触发 429
    let chargeCount = 0;
    const midQuotaMetering: SelfOperateMeteringHooks = {
      createTask: vi.fn(async (input) => ({
        id: randomUUID(),
        tenant: input.tenant,
        actor: input.actor,
        kind: input.kind,
        revision: input.revision,
        state: "running" as const,
        stage: "开始自运营周期",
        attempts: 1,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        units: 0,
        cost: 0,
        events: [],
      })),
      chargeTask: vi.fn(async () => {
        chargeCount += 1;
        if (chargeCount > 1) {
          throw new AdminHttpError(429, "本站今日调用次数已达到限额");
        }
      }),
      updateTask: vi.fn(async () => true),
    };
    agentMock.runAgentTask.mockResolvedValueOnce({
      text: JSON.stringify({ items: [] }),
    });

    const report2 = await runSelfOperateCycle(SLUG, "system:scheduler", {
      useModel: true,
      cycleId: "cycle-quota-mid",
      metering: midQuotaMetering,
    });
    expect(report2.model_calls).toBe(1);
    expect(report2.quota_exhausted).toBe(true);
    expect(report2.total_pending).toBeGreaterThan(0);
    expect(midQuotaMetering.updateTask).toHaveBeenLastCalledWith(
      SLUG,
      expect.any(String),
      1,
      expect.objectContaining({ state: "complete" })
    );
  });
});

describe("SO-06 管理路由鉴权、入参校验与总览跨站待审计数", () => {
  it("GET/POST 严格执行 401/403/200/404/400 校验，且不影响租户现有巡检台访问", async () => {
    const baseUrl = `http://localhost:3111/api/admin/sites/${SLUG}/self-operate`;
    const missingCtx = { params: Promise.resolve({ slug: "no-such-site" }) };

    // 未登录 -> 401
    expect((await getSelfOperateRoute(makeReq(baseUrl, ""), ctx)).status).toBe(401);
    expect(
      (await postSelfOperateRoute(makeReq(baseUrl, "", { action: "run" }), ctx))
        .status
    ).toBe(401);

    // 租户账号 -> 403
    expect(
      (await getSelfOperateRoute(makeReq(baseUrl, tenantToken), ctx)).status
    ).toBe(403);
    expect(
      (
        await postSelfOperateRoute(
          makeReq(baseUrl, tenantToken, { action: "run" }),
          ctx
        )
      ).status
    ).toBe(403);

    // 租户对现有巡检台接口仍保有正常访问权限
    const maintainRes = await getMaintain(
      makeReq(
        `http://localhost:3111/api/admin/sites/${SLUG}/maintain`,
        tenantToken
      ),
      ctx
    );
    expect(maintainRes.status).toBe(200);

    // 不存在的站点 -> 404
    expect(
      (
        await getSelfOperateRoute(
          makeReq(
            "http://localhost:3111/api/admin/sites/no-such-site/self-operate",
            adminToken
          ),
          missingCtx
        )
      ).status
    ).toBe(404);
    expect(
      (
        await postSelfOperateRoute(
          makeReq(
            "http://localhost:3111/api/admin/sites/no-such-site/self-operate",
            adminToken,
            { action: "run" }
          ),
          missingCtx
        )
      ).status
    ).toBe(404);

    // 含未声明字段 -> 400
    expect(
      (
        await postSelfOperateRoute(
          makeReq(baseUrl, adminToken, { action: "run", extra_field: true }),
          ctx
        )
      ).status
    ).toBe(400);

    // 管理员 GET -> 200 且响应头含 private, no-store
    const getRes = await getSelfOperateRoute(makeReq(baseUrl, adminToken), ctx);
    expect(getRes.status).toBe(200);
    expect(getRes.headers.get("cache-control")).toBe("private, no-store");
    const getBody = (await getRes.json()) as { data: unknown };
    expect(SelfOperateWorkspaceSchema.parse(getBody.data).proposals).toEqual([]);

    // 管理员 POST run -> 200 并直接返回最新 SelfOperateWorkspace
    const runRes = await postSelfOperateRoute(
      makeReq(baseUrl, adminToken, { action: "run" }),
      ctx
    );
    expect(runRes.status).toBe(200);
    expect(runRes.headers.get("cache-control")).toBe("private, no-store");
    const runBody = (await runRes.json()) as { data: unknown };
    const ws = SelfOperateWorkspaceSchema.parse(runBody.data);
    expect(ws.counts.pending).toBeGreaterThan(0);
    expect(ws.latest_cycle).toBeDefined();

    // 管理员与租户总览待审计数隔离校验
    const adminSites = await listAuthorizedSites(adminSession);
    const adminSite = adminSites.find((s) => s.slug === SLUG)!;
    expect(adminSite.pending_ops_proposals_count).toBe(ws.counts.pending);
    const adminDash = await buildAdminDashboard(adminSession);
    expect(adminDash.pending_ops_proposals_total).toBe(ws.counts.pending);

    const tenantSites = await listAuthorizedSites(tenantSession);
    const tenantSite = tenantSites.find((s) => s.slug === SLUG)!;
    expect(tenantSite.pending_ops_proposals_count).toBeUndefined();
    const tenantDash = await buildAdminDashboard(tenantSession);
    expect(tenantDash.pending_ops_proposals_total).toBeUndefined();
  });
});
