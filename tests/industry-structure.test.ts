/** 行业结构设计：专题页白名单、资料核对、模型挑选与兜底。 */
import { describe, expect, it, vi, beforeEach } from "vitest";
import { EnterpriseDossierSchema, type EnterpriseDossier, type IndustryKind } from "@siteforge/contracts";
import { IngestorEngine } from "@siteforge/ingestor";
import {
  SiteGeneratorEngine,
  applyIndustryPlan,
  availableIndustryPages,
  defaultIndustryPlan,
} from "@siteforge/generator";

const agent = vi.hoisted(() => ({
  getAgentStatus: vi.fn(() => ({ configured: false, provider: "none", engine: "none" })),
  runAgentTask: vi.fn(),
  AgentError: class AgentError extends Error {},
}));
vi.mock("@siteforge/adapters/src/agent", () => agent);

import { industryBrief, planIndustryStructure } from "../apps/platform/src/lib/industry-planning";

const src = "catalog.pdf#p2";
const t = (en: string, zh = en) => ({ en, zh });

/** 构造带工艺、属性、问答、应用与认证事实的档案，行业由参数决定。 */
function dossierFor(industry: IndustryKind, rich = true): EnterpriseDossier {
  const fabric = (value: string) => ({ key: "fabric", label: t("Fabric", "面料"), value: t(value), verifiedSource: src });
  const products = ["a", "b", "c"].map((id, i) => ({
    slug: "p-" + id, sku: "P-" + id.toUpperCase(), categorySlug: "core", names: t("Item " + id), summaries: t("Item summary " + id),
    specs: [], attributes: rich ? [fabric(i === 0 ? "Cotton twill" : "Nylon ripstop")] : [],
    applications: rich ? [["Mining", "Ports", "Warehousing"][i], "Logistics"] : [],
    mediaAssets: [], verifiedSource: src,
    faqs: rich ? [
      { question: t("What is the minimum order " + id + "?"), answer: t("The minimum order is 300 pieces per colour."), verifiedSource: src },
      { question: t("Can you add a custom logo " + id + "?"), answer: t("Yes, OEM logo printing is available."), verifiedSource: src },
    ] : [],
  }));
  return EnterpriseDossierSchema.parse({
    tenantId: "ind-" + industry, industry, brandName: t("Acme"), legalName: "Acme Ltd", locales: ["en", "zh"], defaultLocale: "en",
    domain: "https://acme.example", contact: { email: "sales@acme.example", phone: "", addresses: [] },
    trustSignals: { certifications: rich ? ["ISO 9001"] : [], factoryMetrics: rich ? [
      { key: "area", label: t("Factory area"), value: "12000", unit: "m²", verifiedSource: src },
      { key: "lines", label: t("Production lines"), value: "8", unit: "lines", verifiedSource: src },
    ] : [], clientRegions: [] },
    processSteps: rich ? ["Inquiry and quotation", "Sample confirmation", "Bulk production", "Quality inspection"].map((title) =>
      ({ title: t(title), description: t(title + " per order sheet."), verifiedSource: src })) : [],
    categories: [{ slug: "core", names: t("Core") }],
    products,
  });
}

async function compile(dossier: EnterpriseDossier, plan = true) {
  const blueprint = await new IngestorEngine().buildTemplateBlueprint({ baseTemplateId: "b2b-industrial-payload-v2" });
  if (plan) applyIndustryPlan(blueprint, defaultIndustryPlan(dossier, dossier.industry!));
  return { blueprint, site: new SiteGeneratorEngine().compileSiteManifest(dossier, blueprint) };
}

const navHrefs = (site: Awaited<ReturnType<typeof compile>>["site"], locale: string) =>
  JSON.stringify(site.navigation[locale]).match(/"href":"[^"]+"/g)!.map((h) => h.slice(8, -1));

beforeEach(() => {
  agent.getAgentStatus.mockReturnValue({ configured: false, provider: "none", engine: "none" });
  agent.runAgentTask.mockReset();
});

describe("行业专题页结构", () => {
  it("三类行业得到不同的导航与专题页，内容来自档案", async () => {
    const apparel = await compile(dossierFor("apparel"));
    const industrial = await compile(dossierFor("industrial"));
    const general = await compile(dossierFor("general"));
    expect(navHrefs(apparel.site, "en")).toEqual(["/en", expect.any(String), "/en/customization", "/en/fabrics-and-craft", "/en/sampling", "/en/about", "/en/contact"]);
    expect(navHrefs(industrial.site, "en").slice(2, 5)).toEqual(["/en/applications", "/en/capability", "/en/quality"]);
    expect(navHrefs(general.site, "en").slice(2, 5)).toEqual(["/en/capability", "/en/quality", "/en/customization"]);
    const fabrics = apparel.site.pages.find((p) => p.route === "/en/fabrics-and-craft")!;
    expect(fabrics.pageType).toBe("industry-feature");
    const topics = fabrics.blocks.find((b) => b.blockType === "TopicIndexBlock")!;
    expect(JSON.stringify(topics.props)).toContain("Nylon ripstop");
    const zhNav = JSON.stringify(apparel.site.navigation.zh);
    expect(zhNav).toContain("/zh/customization");
    const quality = industrial.site.pages.find((p) => p.route === "/en/quality")!;
    expect(JSON.stringify(quality.blocks)).toContain("ISO 9001");
    expect(quality.blocks.at(-1)?.blockType).toBe("RfqInquiryFormBlock");
    for (const { site } of [apparel, industrial, general]) {
      for (const locale of ["en", "zh"]) {
        const labels = JSON.stringify(site.navigation[locale]).match(/"label":"[^"]+"/g)!;
        expect(new Set(labels).size).toBe(labels.length);
      }
    }
  });

  it("资料不足时不生成专题页；蓝图没有行业方案的老站结构不变", async () => {
    const thin = dossierFor("apparel", false);
    expect(availableIndustryPages(thin, "apparel")).toEqual([]);
    const { site } = await compile(thin);
    expect(site.pages.some((p) => p.pageType === "industry-feature")).toBe(false);
    const legacy = await compile(dossierFor("apparel"), false);
    expect(legacy.site.pages.some((p) => p.pageType === "industry-feature")).toBe(false);
    expect(navHrefs(legacy.site, "en")).not.toContain("/en/customization");
  });

  it("方案行业与档案行业不一致时不生成专题页", async () => {
    const dossier = dossierFor("industrial");
    const blueprint = await new IngestorEngine().buildTemplateBlueprint({ baseTemplateId: "b2b-industrial-payload-v2" });
    applyIndustryPlan(blueprint, { industry: "apparel", pages: ["customization"], chosenBy: "fallback" });
    const site = new SiteGeneratorEngine().compileSiteManifest(dossier, blueprint);
    expect(site.pages.some((p) => p.pageType === "industry-feature")).toBe(false);
  });
});

describe("行业结构设计 Agent", () => {
  it("简报只含行业与可用专题页，不含企业身份", () => {
    const brief = industryBrief(dossierFor("apparel"));
    expect(brief.industry).toBe("apparel");
    expect(brief.available.map((a) => a.page)).toEqual(["customization", "fabrics-craft", "sampling", "capability", "quality"]);
    expect(JSON.stringify(brief)).not.toMatch(/Acme|acme\.example|ISO/);
  });

  it("未配置模型时按行业默认优先级兜底", async () => {
    const decided = await planIndustryStructure(dossierFor("industrial"));
    expect(decided.status).toBe("unconfigured");
    expect(decided.plan).toEqual({ industry: "industrial", pages: ["applications", "capability", "quality"], chosenBy: "fallback" });
    expect(agent.runAgentTask).not.toHaveBeenCalled();
  });

  it("模型只能在可用专题页中挑选，结果按模型顺序写入", async () => {
    agent.getAgentStatus.mockReturnValue({ configured: true, provider: "codex-cli", engine: "codex" });
    agent.runAgentTask.mockResolvedValue({ text: JSON.stringify({ pages: ["sampling", "customization"] }), engine: "codex", runId: "r1" });
    const beforeModel = vi.fn(async () => {});
    const decided = await planIndustryStructure(dossierFor("apparel"), { beforeModel });
    expect(beforeModel).toHaveBeenCalledOnce();
    expect(decided).toMatchObject({ status: "fresh", engine: "codex", runId: "r1",
      plan: { industry: "apparel", pages: ["sampling", "customization"], chosenBy: "model" } });
    const [prompt, , contract] = agent.runAgentTask.mock.calls[0];
    expect(prompt).not.toContain("Acme");
    expect(contract.properties.pages.items.enum).toEqual(["customization", "fabrics-craft", "sampling", "capability", "quality"]);
  });

  it("回执超出白名单或格式无效时回退默认结构", async () => {
    agent.getAgentStatus.mockReturnValue({ configured: true, provider: "codex-cli", engine: "codex" });
    agent.runAgentTask.mockResolvedValueOnce({ text: JSON.stringify({ pages: ["applications"] }), engine: "codex", runId: "r2" });
    const outside = await planIndustryStructure(dossierFor("apparel"));
    expect(outside.status).toBe("rejected");
    expect(outside.plan.chosenBy).toBe("fallback");
    agent.runAgentTask.mockResolvedValueOnce({ text: "not json", engine: "codex", runId: "r3" });
    expect((await planIndustryStructure(dossierFor("apparel"))).status).toBe("rejected");
  });

  it("关闭模型或没有可用专题页时不调用模型", async () => {
    agent.getAgentStatus.mockReturnValue({ configured: true, provider: "codex-cli", engine: "codex" });
    expect((await planIndustryStructure(dossierFor("general"), { aiMode: "off" })).status).toBe("disabled");
    expect((await planIndustryStructure(dossierFor("general", false))).status).toBe("empty");
    expect(agent.runAgentTask).not.toHaveBeenCalled();
  });
});
