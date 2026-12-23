import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EnterpriseDossierSchema } from "@siteforge/contracts";
import { IngestorEngine } from "@siteforge/ingestor";
import { SiteGeneratorEngine } from "@siteforge/generator";
import { invokeSiteDesignerSkill } from "../apps/platform/src/lib/site-designer-skill";
import { inspectStorefrontSkills } from "../apps/platform/src/lib/storefront-skills";
import { requestStorefrontPlan } from "../apps/platform/src/lib/storefront-planning";

const agent = vi.hoisted(() => ({
  getAgentStatus: vi.fn(),
  runAgentTask: vi.fn(),
}));
vi.mock("@siteforge/adapters/src/agent", () => agent);

const selection = {
  journey: "collections", layout: "editorial", hero: "banner", cards: "flat",
  detail: "sampling", question: "features", proof: "facilities",
};
const review = {
  navigation: "keep", productFaq: "features", missingDescriptions: "category-summary", duplicateSummaries: "append-model",
};
const brief = {industry: "apparel" as const, photography: true, grouped: true, specifications: false, facilities: true,
  scale: "few" as const, photoCoverage: "full" as const, specCoverage: "none" as const, brands: false, process: false};
const temporary: string[] = [];

/** 构造两件不同审批状态的商品和不得外发的私有字段。 */
async function fixture() {
  const workspaceRoot = mkdtempSync(join(tmpdir(), "sf-planner-"));
  temporary.push(workspaceRoot);
  const photo = {path: "/media/private-image.jpg", alt: {zh:"样品", en:"Sample"}, width: 1200, height: 800, verifiedSource: "private.pdf#p3"};
  const dossier = EnterpriseDossierSchema.parse({
    tenantId: "private-tenant", industry: "apparel", brandName: {zh: "私有品牌", en:"PRIVATE"},
    legalName: "私有法律主体", locales:["zh", "en"], defaultLocale: "zh", domain:"https://private.example",
    contact: {email:"private@private.example", phone:"", addresses:[]},
    trustSignals: {factoryMetrics: [], clientRegions:[], certifications:[]},
    heroMedia: photo, factoryMedia: [photo],
    valueProposition: { headline: {zh:"私有品牌运动服", en:"PRIVATE apparel"},
      subheadline:{zh:"针对跑步与球类运动挑选款式，向我们说明版型与配色要求。", en:"Compare styles for sport and training by size and colour."}},
    categories: [{slug:"tops", names:{zh:"上衣", en:"Tops"}}, {slug:"shorts", names:{zh:"短裤", en:"Shorts"}}],
    products: ["tops", "shorts"].map((categorySlug, index) => ({
      slug: "private-model-"+index, sku: "PRIVATE-007"+index, categorySlug,
      names: {zh:index?"训练短裤":"运动上衣",en:index?"Training shorts":"Training top"},
      summaries: {zh:"两侧有口袋，配有黑色滚边。", en:"Side pockets with black piping."},
      attributes:[{key:"trim", label:{zh:"滚边",en:"Trim"}, value:{zh:"条纹红棉带", en:"PRIVATE RED"}, verifiedSource:"private.pdf#p3"}],
      specs:[], faqs:[], applications:[], mediaAssets:[photo], reviewNote:index?"待核验":undefined,
    })),
  });
  const blueprint = await new IngestorEngine().buildTemplateBlueprint({});
  return {workspaceRoot, dossier, blueprint, artifactsDir:join(workspaceRoot, "proof"), rawMediaDir:join(workspaceRoot, "input")};
}

/** 仅模拟统一 Agent 的结构化返回，不启动任何外部服务。 */
function respond(payload: unknown, runId: string) {
  agent.runAgentTask.mockResolvedValueOnce({ text:JSON.stringify(payload), runId, engine:"codex-cli" });
}

beforeEach(() => {
  agent.getAgentStatus.mockReset().mockReturnValue({configured:true, provider:"codex-cli", engine:"codex-cli"});
  agent.runAgentTask.mockReset();
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const path of temporary.splice(0)) rmSync(path, {recursive:true, force:true});
});

describe("自动建站的规划与复审", () => {
  it("从已完整的档案触发双阶段决策，隔离所有原文，并把逐款事实同步到可见页面和结构化数据", async () => {
    const input = await fixture();
    respond(selection, "plan-run");
    respond(review, "review-run");
    const {site, plan, quality} = await invokeSiteDesignerSkill(input);
    expect(agent.runAgentTask).toHaveBeenCalledTimes(2);
    for (const [prompt, , contract] of agent.runAgentTask.mock.calls) {
      expect(prompt).not.toMatch(/private|私有|上衣|条纹|滚边|\.pdf|@/i);
      expect(prompt).toContain("[site-architecture]");
      expect(contract.additionalProperties).toBe(false);
    }
    expect(plan).toMatchObject({planning:"fresh", runId:"plan-run", review:{runId:"review-run"}, reviewStatus:"applied"});
    expect(quality.ai_refined).toBe(true);
    expect(site.designTokens).toMatchObject({heroVariant:"banner", cardStyle:"flat",storefrontLayout:"editorial"});
    expect(site.pages[0].blocks[1].blockType).toBe("CategoryMatrixBlock");
    const product = input.dossier.products[0];
    expect(product.faqs[0].verifiedSource).toBe("private.pdf#p3");
    expect(product.faqs[0].answer.en).toContain("PRIVATE RED");
    expect(input.dossier.products[1].faqs).toEqual([]);
    expect(input.dossier.products[1].reviewNote).toBe("待核验");
    const detail = site.pages.find(p => p.route === "/en/products/private-model-0")!;
    expect(JSON.stringify(detail.jsonLdGraph)).toContain(product.faqs[0].answer.en);
    expect(detail.blocks.some(b => b.blockType === "BuyerFaqAccordionBlock")).toBe(true);
    expect(JSON.parse(readFileSync(join(input.artifactsDir, "storefront-plan.json"),"utf8"))).toEqual(plan);
  });

  it("复用同场景的通用规划，尊重参考站结构，复审注入非法字段时不写补丁", async () => {
    const input = await fixture();
    input.blueprint.sourceUrl = "https://private.example";
    const before = input.blueprint.pageLayouts[0].sections;
    respond(selection, "preflight");
    const planningReceipt = await requestStorefrontPlan(brief);
    respond({...review, facts:"this should be ignored"}, "bad");
    const {plan, quality} = await invokeSiteDesignerSkill({...input, planningReceipt, applyPlannedLayout:true});
    expect(agent.runAgentTask).toHaveBeenCalledTimes(2);
    expect(plan).toMatchObject({planning:"reused",layoutEditable:false,reviewStatus:"rejected"});
    expect(quality.ai_refined).toBe(false);
    expect(input.blueprint.pageLayouts[0].sections).toEqual(before);
    expect(input.dossier.products[0].faqs).toEqual([]);
  });

  it("不发送多余属性，不把离线配置记录为 AI 已执行", async () => {
    const extra = {...brief, company:"sensitive"};
    await expect(requestStorefrontPlan(extra)).rejects.toThrow();
    const input = await fixture();
    agent.getAgentStatus.mockReturnValue({configured:false});
    const {plan,quality} = await invokeSiteDesignerSkill(input);
    expect(plan.planning).toBe("unconfigured");
    expect(quality.ai_refined).toBe(false);
    expect(agent.runAgentTask).not.toHaveBeenCalled();
  });

  it("拒绝适用场景不一致的规划结果，不向外部提交复审", async () => {
    const input = await fixture();
    respond(selection, "wrong-brief");
    const planningReceipt = await requestStorefrontPlan({...brief, grouped:false});
    const {plan, quality} = await invokeSiteDesignerSkill({...input, planningReceipt});
    expect(plan.planning).toBe("rejected");
    expect(quality.ai_refined).toBe(false);
    expect(agent.runAgentTask).toHaveBeenCalledTimes(1);
  });

  it("规划不合法时保留本地生成结果，绝不回退发送档案", async () => {
    const input = await fixture();
    respond({...selection, hero:"arbitrary"}, "bad");
    const {plan,quality} = await invokeSiteDesignerSkill(input);
    expect(plan.planning).toBe("rejected");
    expect(quality.ai_refined).toBe(false);
    expect(agent.runAgentTask).toHaveBeenCalledTimes(1);
    expect(input.dossier.products[0].faqs).toEqual([]);
  });

  it("收到取消请求时终止，不能继续提交复审", async () => {
    const input = await fixture();
    const controller = new AbortController();
    agent.runAgentTask.mockImplementationOnce(async () => {
      controller.abort();
      throw Error("aborted");
    });
    await expect(invokeSiteDesignerSkill({...input,signal:controller.signal})).rejects.toThrow();
    expect(agent.runAgentTask).toHaveBeenCalledTimes(1);
  });

  it("复审补丁编译失败时保留已编译的站点，不破坏显式模板设置", async () => {
    const input = await fixture();
    input.blueprint.designTokens.storefrontLayout = "standard";
    respond(selection, "plan");
    respond(review, "review");
    const engine = new SiteGeneratorEngine();
    const compiler = engine.compileSiteManifest.bind(engine);
    vi.spyOn(SiteGeneratorEngine.prototype, "compileSiteManifest").mockImplementation((dossier, blueprint) => {
      if (dossier.products[0].faqs.length) throw Error("测试区块不接受额外问答");
      return compiler(dossier, blueprint);
    });
    const {plan, site} = await invokeSiteDesignerSkill(input);
    expect(plan.reviewStatus).toBe("rolled-back");
    expect(site.designTokens.storefrontLayout).toBe("standard");
    expect(input.dossier.products[0].faqs).toEqual([]);
    expect(plan.applied).not.toContain("append-model");
  });

  it("v2 会检出单向断链、次图缺少替代文字、询盘错款和结构化编号错配，v1 保留原测量口径", async () => {
    const input = await fixture();
    const {site} = await invokeSiteDesignerSkill({...input, aiMode:"off"});
    const home = site.pages.find(page => page.route === "/zh")!;
    const detail = site.pages.find(page => page.route === "/zh/products/private-model-0")!;
    home.blocks.find(b => b.blockType === "CategoryMatrixBlock")!.props.categories = [];
    home.blocks.find(b => b.blockType === "FactoryProofGalleryBlock")!.props.gallery = [
      {src:"/secondary.jpg",alt:"",width:640,height:460},
    ];
    detail.blocks.find(b => b.blockType === "RfqInquiryFormBlock")!.props.product = { sku:"wrong" };
    detail.jsonLdGraph.find(g => g["@type"] === "Product")!.sku = "another-model";
    const baseline = inspectStorefrontSkills(input.dossier, site, "v1");
    const checked = inspectStorefrontSkills(input.dossier, site, "v2");
    for (const skill of ["cro","schema","site-architecture","modern-web-guidance"]) {
      expect(baseline.find(row=>row.skill === skill)?.failed).toBe(0);
      expect(checked.find(row=>row.skill === skill)?.failed).toBeGreaterThan(0);
    }
    expect(agent.runAgentTask).not.toHaveBeenCalled();
  });
});
