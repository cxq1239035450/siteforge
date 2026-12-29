/**
 * @file 自运营无会话生成内核单元测试（SO-02）
 * @description 验证 seo-self-optimizer 与 site-articles 拆出的无会话内核在模型已配置时关闭模型调用为 0 次、
 * 文章选题确定性去重键归一化与超长截断、excludedKeys 过滤同时生效于返回值与 topics-cache.json、
 * 写锁与忽略状态保留，以及原会话包装函数的向后兼容行为。
 */
import { createHash } from "node:crypto";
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
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  EnterpriseDossierSchema,
  type ArticleTopicSuggestion,
  type EnterpriseDossier,
  type SessionProfile,
} from "@siteforge/contracts";
import { resolveTenantWorkspacePaths } from "@siteforge/generator";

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

import { AdminHttpError } from "../apps/platform/src/lib/admin-auth";
import {
  dismissSeoFixProposals,
  generateSeoFixProposals,
  generateSeoFixProposalsKernel,
} from "../apps/platform/src/lib/seo-self-optimizer";
import {
  computeArticleTopicDedupeKey,
  suggestArticleTopics,
  suggestArticleTopicsKernel,
} from "../apps/platform/src/lib/site-articles";
import { withSiteJobLock } from "../apps/platform/src/lib/site-job-lock";

let root = "";

const ADMIN_SESSION: SessionProfile = {
  username: "admin",
  display_name: "平台管理员",
  role: "admin",
  assigned_sites: [],
};

/** 构造包含典型 SEO/GEO 缺口（夸大宣传词、无问答产品）的双语最小测试站点工作区。 */
function seedTestWorkspace(slug: string): void {
  const paths = resolveTenantWorkspacePaths(root, slug);
  mkdirSync(paths.dossierDir, { recursive: true });
  mkdirSync(paths.draftsDir, { recursive: true });

  const photo = {
    verifiedSource: "datasheet.txt#P4",
    path: "/media/press.png",
    width: 640,
    height: 400,
    isHero: true,
    alt: {
      en: "Benchtop assembly press P4 workstation",
      zh: "台式装配压机 P4 实拍图",
    },
  };

  const dossier: EnterpriseDossier = EnterpriseDossierSchema.parse({
    tenantId: slug,
    brandName: { en: "Kestrel Press Works", zh: "隼工压机制造" },
    legalName: "Kestrel Press Works Ltd",
    locales: ["en", "zh"],
    defaultLocale: "en",
    domain: `https://${slug}.example`,
    industry: "industrial",
    heroMedia: photo,
    contact: {
      email: `sales@${slug}.example`,
      phone: "+86-755-66008800",
      addresses: [
        {
          label: "Factory HQ",
          countryCode: "CN",
          fullAddress: {
            en: "No. 22 Science Park, Shenzhen, China",
            zh: "中国深圳市科技园 22 号",
          },
        },
      ],
    },
    valueProposition: {
      headline: {
        en: "World-class revolutionary assembly presses",
        zh: "行业领先的顶尖装配压机",
      },
      subheadline: {
        en: "Our industry-leading game-changer press platform transforms factory production.",
        zh: "颠覆性的行业领先压机平台，赋能全球制造产线。",
      },
    },
    trustSignals: {
      certifications: ["ISO 9001:2015", "CE"],
      factoryMetrics: [],
      clientRegions: ["Europe", "North America"],
    },
    categories: [
      {
        slug: "presses",
        names: { en: "Assembly Presses", zh: "装配压机" },
        descriptions: {
          en: "Powered benchtop and hydraulic assembly presses.",
          zh: "电动台式与双柱液压工业装配压机。",
        },
      },
    ],
    products: [
      {
        slug: "press-p4",
        sku: "P-4",
        names: { en: "Benchtop Assembly Press P4", zh: "台式装配压机 P4" },
        categorySlug: "presses",
        summaries: {
          en: "240 mm mounting bed and 400 W motor inside a stainless housing.",
          zh: "配备 240 mm 安装台面与 400 W 电机。",
        },
        attributes: [],
        applications: ["Precision Assembly", "Electronics Fixture"],
        mediaAssets: [photo],
        verifiedSource: "datasheet.txt#P4",
        specs: [
          {
            key: "width",
            label: { en: "Bed width", zh: "台面宽度" },
            value: "240",
            unit: "mm",
            verifiedSource: "datasheet.txt#P4",
          },
        ],
        faqs: [],
      },
      {
        slug: "press-p8",
        sku: "P-8",
        names: { en: "Heavy Hydraulic Press P8", zh: "重载液压压机 P8" },
        categorySlug: "presses",
        summaries: {
          en: "380 mm bed and 1500 W dual-column frame for stamping fixtures.",
          zh: "380 mm 台面与 1500 W 双柱机架。",
        },
        attributes: [],
        applications: ["Heavy Stamping"],
        mediaAssets: [photo],
        verifiedSource: "datasheet.txt#P8",
        specs: [
          {
            key: "width",
            label: { en: "Bed width", zh: "台面宽度" },
            value: "380",
            unit: "mm",
            verifiedSource: "datasheet.txt#P8",
          },
        ],
        faqs: [],
      },
    ],
  });

  writeFileSync(paths.dossierFile, JSON.stringify(dossier, null, 2), "utf8");
}

/** 读取指定站点持久化在磁盘上的 topics-cache.json 选题列表。 */
function readPersistedTopicsCache(slug: string): ArticleTopicSuggestion[] {
  const paths = resolveTenantWorkspacePaths(root, slug);
  const file = join(paths.dossierDir, "articles", "topics-cache.json");
  expect(existsSync(file)).toBe(true);
  const parsed = JSON.parse(readFileSync(file, "utf8")) as {
    topics: ArticleTopicSuggestion[];
  };
  return parsed.topics;
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "sf-so-kernels-"));
  mkdirSync(join(root, "workspaces"), { recursive: true });
  vi.spyOn(process, "cwd").mockReturnValue(root);
  vi.stubEnv("SITEFORGE_ROOT", root);
  vi.stubEnv("SITEFORGE_DATABASE_URL", "");
  vi.stubEnv("SITEFORGE_REDIS_URL", "");
  agentMock.getAgentStatus.mockReturnValue({
    configured: true,
    provider: "openai",
    engine: "mastra",
  });
  agentMock.agentSupportsImages.mockReturnValue(false);
  agentMock.runAgentTask.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

describe("1. computeArticleTopicDedupeKey 确定性归一化与超长哈希截断", () => {
  it("归一化大小写、多空白、NFKC 全角变体，并去重排序关联产品", () => {
    const k1 = computeArticleTopicDedupeKey(
      "  Press   P4\tSpecifications \n Guide ",
      ["press-p8", "press-p4"]
    );
    const k2 = computeArticleTopicDedupeKey(
      "ＰＲＥＳＳ\u3000ｐ４  specifications guide",
      ["  PRESS-P4 ", "press-p8", "press-p4", "", "   "]
    );

    expect(k1).toBe("article_topic:press p4 specifications guide|press-p4,press-p8");
    expect(k2).toBe(k1);
    expect(k1.length).toBeLessThanOrEqual(200);
  });

  it("处理空关联产品与超 200 字符输入，保持确定性、不超长且区分尾部差异", () => {
    expect(computeArticleTopicDedupeKey("Hydraulic   Press", [])).toBe(
      "article_topic:hydraulic press|"
    );

    const longPrefix = "industrial benchtop pneumatic hydraulic assembly press ".repeat(3);
    const longKwA = `${longPrefix}tolerance-alpha`;
    const longKwB = `${longPrefix}tolerance-beta`;
    const slugs = ["press-p8", "press-p4"];

    const keyA1 = computeArticleTopicDedupeKey(longKwA, slugs);
    const keyA2 = computeArticleTopicDedupeKey(longKwA.toUpperCase(), [
      "press-p4",
      "press-p8",
    ]);
    const keyB = computeArticleTopicDedupeKey(longKwB, slugs);
    const keyDiffSlug = computeArticleTopicDedupeKey(longKwA, ["press-p4"]);

    expect(keyA1.length).toBeLessThanOrEqual(200);
    expect(keyB.length).toBeLessThanOrEqual(200);
    expect(keyDiffSlug.length).toBeLessThanOrEqual(200);
    expect(keyA1).toBe(keyA2);
    expect(keyA1).not.toBe(keyB);
    expect(keyA1).not.toBe(keyDiffSlug);

    const normA = longKwA.normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");
    const fullA = `article_topic:${normA}|press-p4,press-p8`;
    const expectedDigest = createHash("sha256")
      .update(fullA)
      .digest("hex")
      .slice(0, 16);
    expect(keyA1).toBe(`article_topic:${normA.slice(0, 120)}#${expectedDigest}`);
  });
});

describe("2. generateSeoFixProposalsKernel 无会话内核、polish 开关、锁与状态合并", () => {
  it("模型已配置时 polish: false 对 runAgentTask 与 beforeModelCall 调用次数均为 0，且保留落盘、锁互斥与忽略状态", async () => {
    const slug = "kernel-seo-no-polish";
    seedTestWorkspace(slug);
    const beforeModelCall = vi.fn();

    const first = await generateSeoFixProposalsKernel(
      slug,
      "system:scheduler",
      { polish: false, beforeModelCall }
    );

    expect(agentMock.runAgentTask).toHaveBeenCalledTimes(0);
    expect(beforeModelCall).toHaveBeenCalledTimes(0);
    expect(first.slug).toBe(slug);
    expect(first.model_called).toBe(false);
    expect(first.model_error).toBeUndefined();
    expect(first.last_generated_at).toBeTruthy();
    expect(first.audit.overallScore).toBeGreaterThanOrEqual(0);
    expect(first.proposals.some((p) => p.kind === "meta_and_copy")).toBe(true);

    const paths = resolveTenantWorkspacePaths(root, slug);
    expect(existsSync(join(paths.draftsDir, "seo-fix-proposals.json"))).toBe(true);

    // 验证写锁互斥：其他任务持锁期间内核应返回 409
    await withSiteJobLock(slug, "optimize", "other-actor", async () => {
      await expect(
        generateSeoFixProposalsKernel(slug, "system:scheduler", { polish: false })
      ).rejects.toMatchObject({ status: 409 } satisfies Partial<AdminHttpError>);
    });

    // 验证历史 dismissed 状态在内核重跑后保留不复活
    const copyProposal = first.proposals.find((p) => p.kind === "meta_and_copy")!;
    await dismissSeoFixProposals(slug, ADMIN_SESSION, [copyProposal.id]);

    const second = await generateSeoFixProposalsKernel(
      slug,
      "system:scheduler",
      { polish: false }
    );
    expect(agentMock.runAgentTask).toHaveBeenCalledTimes(0);
    const afterDismiss = second.proposals.find((p) => p.id === copyProposal.id);
    expect(afterDismiss?.status).toBe("dismissed");
  });

  it("polish: true 与原 generateSeoFixProposals 均调用润色，且模型抛错或额度拦截时平稳回退确定性结果", async () => {
    const slug = "kernel-seo-polish";
    seedTestWorkspace(slug);

    // 1. 额度钩子拦截时严禁调用 runAgentTask，返回确定性建议与错误信息
    const quotaHook = vi.fn(() => {
      throw new Error("今日模型额度已用完");
    });
    const blocked = await generateSeoFixProposalsKernel(
      slug,
      "system:scheduler",
      { polish: true, beforeModelCall: quotaHook }
    );
    expect(quotaHook).toHaveBeenCalledTimes(1);
    expect(agentMock.runAgentTask).toHaveBeenCalledTimes(0);
    expect(blocked.model_called).toBe(false);
    expect(blocked.model_error).toContain("额度");
    expect(blocked.proposals.length).toBeGreaterThan(0);

    // 2. 模型调用抛错时标记 model_called: true 并回退确定性结果
    agentMock.runAgentTask.mockRejectedValueOnce(new Error("agent timeout"));
    const failed = await generateSeoFixProposalsKernel(
      slug,
      "system:scheduler",
      { polish: true }
    );
    expect(agentMock.runAgentTask).toHaveBeenCalledTimes(1);
    expect(failed.model_called).toBe(true);
    expect(failed.model_error).toBe("agent timeout");
    expect(failed.proposals.length).toBeGreaterThan(0);

    // 3. 原会话函数 generateSeoFixProposals 默认 polish: true 且返回标准工作台结构
    const copyTarget = failed.proposals.find((p) => p.kind === "meta_and_copy")!;
    agentMock.runAgentTask.mockResolvedValueOnce({
      text: JSON.stringify({
        items: [
          {
            id: copyTarget.id,
            headline: {
              en: "Verified Assembly Presses for Precision Work Cells",
              zh: "精密工位核验规格装配压机制造",
            },
          },
        ],
      }),
    });
    const workspace = await generateSeoFixProposals(slug, ADMIN_SESSION);
    expect(agentMock.runAgentTask).toHaveBeenCalledTimes(2);
    expect(workspace.site_slug).toBe(slug);
    expect(workspace.can_manage).toBe(true);
    const updatedCopy = workspace.proposals.find((p) => p.id === copyTarget.id);
    expect(
      updatedCopy?.payload.kind === "meta_and_copy"
        ? updatedCopy.payload.headline?.en
        : ""
    ).toBe("Verified Assembly Presses for Precision Work Cells");
  });
});

describe("3. suggestArticleTopicsKernel 无会话内核、useModel 开关与 excludedKeys 过滤", () => {
  it("模型已配置时 useModel: false 调用 runAgentTask 0 次，并从返回值与 topics-cache.json 同时过滤 excludedKeys", async () => {
    const slug = "kernel-topics-deterministic";
    seedTestWorkspace(slug);
    const beforeModelCall = vi.fn();

    const baseline = await suggestArticleTopicsKernel(slug, {
      useModel: false,
      beforeModelCall,
    });
    expect(agentMock.runAgentTask).toHaveBeenCalledTimes(0);
    expect(beforeModelCall).toHaveBeenCalledTimes(0);
    expect(baseline.model_called).toBe(false);
    expect(baseline.topics.length).toBeGreaterThanOrEqual(5);

    // 取前两条选题构造去重键并传入 excludedKeys
    const excludedTargets = baseline.topics.slice(0, 2);
    const excludedKeys = new Set(
      excludedTargets.map((item) =>
        computeArticleTopicDedupeKey(
          item.target_keyword,
          item.related_product_slugs
        )
      )
    );

    const filtered = await suggestArticleTopicsKernel(slug, {
      useModel: false,
      excludedKeys,
    });
    expect(agentMock.runAgentTask).toHaveBeenCalledTimes(0);
    expect(filtered.topics.length).toBe(
      baseline.topics.length - excludedTargets.length
    );

    const returnedKeys = new Set(
      filtered.topics.map((item) =>
        computeArticleTopicDedupeKey(
          item.target_keyword,
          item.related_product_slugs
        )
      )
    );
    for (const key of excludedKeys) {
      expect(returnedKeys.has(key)).toBe(false);
    }

    const cachedTopics = readPersistedTopicsCache(slug);
    expect(cachedTopics).toEqual(filtered.topics);
    for (const item of cachedTopics) {
      expect(
        excludedKeys.has(
          computeArticleTopicDedupeKey(
            item.target_keyword,
            item.related_product_slugs
          )
        )
      ).toBe(false);
    }
  });

  it("useModel: true 时即使模型改写标题、变换全角/大小写关键词与打乱关联产品顺序，匹配 excludedKeys 的选题也会被双端过滤", async () => {
    const slug = "kernel-topics-model-filter";
    seedTestWorkspace(slug);

    const bannedKey = computeArticleTopicDedupeKey(
      "Hydraulic Press Bed Tolerance Guide",
      ["press-p4", "press-p8"]
    );
    const keptKey = computeArticleTopicDedupeKey(
      "Precision Fixture Cycle Calibration",
      ["press-p4"]
    );

    agentMock.runAgentTask.mockResolvedValueOnce({
      text: JSON.stringify({
        topics: [
          {
            topic: "Completely Reworded Title About Bed Flatness Selection",
            angle: "Compare verified bed dimensions across dual models",
            target_keyword: "  ＨＹＤＲＡＵＬＩＣ\u3000press   BED tolerance guide ",
            recommended_layout: "comparison-brief",
            category: "Comparison",
            related_product_slugs: ["press-p8", "press-p4", "press-p8"],
            origin: "ai-topic",
            reason: "Reworded duplicate of a previously dismissed topic",
          },
          {
            topic: "Precision Fixture Cycle Calibration Checklist for P4",
            angle: "Document verified motor rating and inspection workflow",
            target_keyword: "Precision Fixture Cycle Calibration",
            recommended_layout: "product-spotlight",
            category: "Technical Guide",
            related_product_slugs: ["press-p4"],
            origin: "ai-topic",
            reason: "Fresh non-excluded engineering topic",
          },
        ],
      }),
    });

    const result = await suggestArticleTopicsKernel(slug, {
      useModel: true,
      excludedKeys: new Set([bannedKey]),
    });

    expect(agentMock.runAgentTask).toHaveBeenCalledTimes(1);
    expect(result.model_called).toBe(true);
    expect(result.model_error).toBeUndefined();

    const resultKeys = result.topics.map((item) =>
      computeArticleTopicDedupeKey(
        item.target_keyword,
        item.related_product_slugs
      )
    );
    expect(resultKeys).not.toContain(bannedKey);
    expect(resultKeys).toContain(keptKey);
    expect(
      result.topics.some((t) =>
        t.topic.includes("Completely Reworded Title About Bed Flatness")
      )
    ).toBe(false);

    const cachedTopics = readPersistedTopicsCache(slug);
    expect(cachedTopics).toEqual(result.topics);
    expect(
      cachedTopics.some(
        (t) =>
          computeArticleTopicDedupeKey(
            t.target_keyword,
            t.related_product_slugs
          ) === bannedKey
      )
    ).toBe(false);
  });

  it("模型抛错或额度拦截时回退确定性选题并保留过滤，原 suggestArticleTopics 维持 useModel: true 行为", async () => {
    const slug = "kernel-topics-fallback-and-compat";
    seedTestWorkspace(slug);

    // 1. 额度拦截跳过模型调用
    const quotaHook = vi.fn(() => {
      throw new Error("quota exhausted");
    });
    const quotaResult = await suggestArticleTopicsKernel(slug, {
      useModel: true,
      beforeModelCall: quotaHook,
    });
    expect(quotaHook).toHaveBeenCalledTimes(1);
    expect(agentMock.runAgentTask).toHaveBeenCalledTimes(0);
    expect(quotaResult.model_called).toBe(false);
    expect(quotaResult.model_error).toBe("quota exhausted");
    expect(quotaResult.topics.length).toBeGreaterThanOrEqual(5);

    // 2. 模型抛错记录 model_error 并回退确定性选题
    agentMock.runAgentTask.mockRejectedValueOnce(new Error("llm unavailable"));
    const errorResult = await suggestArticleTopicsKernel(slug, {
      useModel: true,
    });
    expect(agentMock.runAgentTask).toHaveBeenCalledTimes(1);
    expect(errorResult.model_called).toBe(true);
    expect(errorResult.model_error).toBe("llm unavailable");
    expect(errorResult.topics.length).toBeGreaterThanOrEqual(5);

    // 3. 原包装函数 suggestArticleTopics 保持原签名并走 useModel: true
    agentMock.runAgentTask.mockResolvedValueOnce({
      text: JSON.stringify({
        topics: [
          {
            topic: "Press P4 Maintenance Inspection Routine",
            angle: "Verified periodic check items from datasheet.txt",
            target_keyword: "Press P4 maintenance inspection",
            recommended_layout: "editorial-guide",
            category: "Maintenance",
            related_product_slugs: ["press-p4"],
            origin: "ai-topic",
            reason: "Covers buyer maintenance search intent",
          },
        ],
      }),
    });
    const compatTopics = await suggestArticleTopics(
      slug,
      ADMIN_SESSION,
      "maintenance"
    );
    expect(agentMock.runAgentTask).toHaveBeenCalledTimes(2);
    expect(
      compatTopics.some(
        (t) => t.topic === "Press P4 Maintenance Inspection Routine"
      )
    ).toBe(true);
  });
});
