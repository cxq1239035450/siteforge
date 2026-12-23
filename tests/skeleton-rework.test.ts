import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EnterpriseDossierSchema, type EnterpriseDossier } from "@siteforge/contracts";
import { IngestorEngine } from "@siteforge/ingestor";

const agent = vi.hoisted(() => ({
  getAgentStatus: vi.fn(() => ({ configured: false, provider: "none", engine: "none" })),
  runAgentTask: vi.fn(),
}));
vi.mock("@siteforge/adapters/src/agent", () => agent);

/** 首个被评估的骨架得低分，其他骨架按 otherScore 计分，用来驱动换骨架返工。 */
const scoring = vi.hoisted(() => ({ first: undefined as string | undefined, otherScore: 90 }));
vi.mock("../apps/platform/src/lib/site-designer-skill", async (importOriginal) => {
  const real = await importOriginal<typeof import("../apps/platform/src/lib/site-designer-skill")>();
  return {
    ...real,
    evaluateSiteQuality: (input: Parameters<typeof real.evaluateSiteQuality>[0]) => {
      const quality = real.evaluateSiteQuality(input);
      const skeleton = input.blueprint.designTokens.storefrontSkeleton ?? "standard";
      scoring.first ??= skeleton;
      const totalScore = skeleton === scoring.first ? 70 : scoring.otherScore;
      return { ...quality, totalScore, deliverable: totalScore >= 85, blockers: totalScore < 85 ? ["质量分低于 85"] : [] };
    },
  };
});

import { runSiteBuild } from "../apps/platform/src/lib/site-build-orchestrator";

/** 双品类、参数齐全的最小档案。 */
function dossierFor(id: string): EnterpriseDossier {
  const product = (slug: string, categorySlug: string) => ({
    slug, sku: slug.toUpperCase(), categorySlug, names: { en: "Mill " + slug, zh: "铣床 " + slug },
    summaries: { en: "Compact mill.", zh: "紧凑铣床。" },
    specs: [{ key: "power", label: { en: "Power", zh: "功率" }, value: "5", unit: "kW", verifiedSource: "spec.md#L2" }],
    applications: [], mediaAssets: [], faqs: [],
  });
  return EnterpriseDossierSchema.parse({
    tenantId: id, brandName: { en: "Orbit", zh: "轨道" }, legalName: "Orbit Machinery Co., Ltd.",
    locales: ["en", "zh"], defaultLocale: "en", domain: `https://${id}.example`,
    contact: { email: "sales@orbit.example", phone: "", addresses: [] },
    trustSignals: { certifications: [], factoryMetrics: [], clientRegions: [] },
    categories: [{ slug: "core", names: { en: "Core", zh: "核心" } }, { slug: "edge", names: { en: "Edge", zh: "边缘" } }],
    products: [product("m1", "core"), product("m2", "edge")],
  });
}

/** 在隔离工作区以骨架候选运行建站总控。 */
async function build(id: string) {
  const blueprint = await new IngestorEngine().buildTemplateBlueprint({ baseTemplateId: "b2b-industrial-payload-v2" });
  return runSiteBuild({
    workspaceRoot: root, slug: id, mode: "create", source: "admin", dossier: dossierFor(id),
    collectReference: async () => ({ blueprint, skipped: true, summary: "未提供参考页" }),
  });
}

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "sf-skeleton-rework-"));
  mkdirSync(join(root, "workspaces"));
  vi.spyOn(process, "cwd").mockReturnValue(root);
  scoring.first = undefined;
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

describe("低分换骨架返工", () => {
  it("质量分不达标时试编译其他候选，换用更高分骨架并记录切换", async () => {
    scoring.otherScore = 90;
    const { run } = await build("switch-up");
    const skeleton = run.skeleton!;
    expect(skeleton.chosen).not.toBe(scoring.first);
    expect(skeleton.chosen_by).toBe("rework");
    expect(skeleton.switches).toEqual([{ round: 1, from: scoring.first, to: skeleton.chosen, outcome: "improved" }]);
    expect(skeleton.trials.filter((t) => t.adopted)).toEqual([expect.objectContaining({ id: skeleton.chosen, score: 90 })]);
    expect(run.rework[0]).toMatchObject({ outcome: "improved", dispatched: [{ role: "ia-cro-planner-agent", actions: ["skeleton:" + skeleton.chosen] }] });
    expect(run.rework.length).toBeLessThanOrEqual(2);
  });

  it("其他候选都不更好时保留原骨架，不派发返工", async () => {
    scoring.otherScore = 60;
    const { run } = await build("keep");
    const skeleton = run.skeleton!;
    expect(skeleton.chosen).toBe(scoring.first);
    expect(skeleton.chosen_by).toBe("fallback");
    expect(skeleton.switches).toEqual([]);
    expect(skeleton.trials.length).toBe(skeleton.candidates.length - 1);
    expect(skeleton.trials.every((t) => !t.adopted)).toBe(true);
    expect(run.rework).toEqual([]);
  });
});
