import {readFileSync,existsSync,writeFileSync,mkdirSync} from "node:fs";
import {join} from "node:path";
import {EnterpriseDossierSchema} from "../../packages/contracts/src/index.ts";
import {resolveTenantWorkspacePaths,SiteGeneratorEngine} from "../../packages/generator/src/index.ts";
import {IngestorEngine} from "../../packages/ingestor/src/index.ts";
import {invokeSiteDesignerSkill} from "../../apps/platform/src/lib/site-designer-skill.ts";

const workspaceRoot=process.cwd();
const paths=resolveTenantWorkspacePaths(workspaceRoot,"nuoxi-atlas");
const dossier=EnterpriseDossierSchema.parse(JSON.parse(readFileSync(paths.dossierFile,"utf8")));
if(dossier.tenantId!=="nuoxi-atlas" || existsSync(paths.siteCompiledJsonFile))throw Error("请在新工作区生成，已建站点用 site:provision 更新。");
const blueprint=await new IngestorEngine().buildTemplateBlueprint({baseTemplateId:"apparel-collections-v3"});
Object.assign(blueprint.designTokens,{
  brandImage:"/media/logo.png",primaryColor:"#0A1D2C",accentColor:"#00695E",surfaceColor:"#F1F5F4",
  headingFont:"Arial",bodyFont:"Segoe UI",textColor:"#0D2030",headerStyle:"dark",radius:"sharp",
});
const planPath=join(workspaceRoot,"output-sites/nuoxi-atlas-review/apparel-plan.json");
const planningReceipt=existsSync(planPath)?JSON.parse(readFileSync(planPath,"utf8")):undefined;
mkdirSync(paths.artifactsDir,{recursive:true});
writeFileSync(join(paths.artifactsDir,"before-planning.json"),JSON.stringify({dossier,blueprint}));
const result=await invokeSiteDesignerSkill({workspaceRoot,blueprint,dossier,aiMode:"private",applyPlannedLayout:true,
  rawMediaDir:paths.rawMediaDir,artifactsDir:paths.artifactsDir,planningReceipt});
console.log(JSON.stringify(result.plan,null,2));
if(!result.plan.runId || !result.plan.review?.runId)throw Error("规划或复审未返回有效调用记录，未写入站点");
const {site}=new SiteGeneratorEngine().provisionWorkspace({workspaceRoot,dossier,blueprint});
console.log(site.pages.length,site.designTokens,site.pages[0].blocks.map(b=>b.blockType),result.quality.skill_checks);
