import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { evaluateSiteQuality } from '../../apps/platform/src/lib/site-designer-skill.ts';
import { SeoGeoAuditor, measureCatalogCoverage } from '../../packages/seo-geo/src/index.ts';
import { EnterpriseDossierSchema,TemplateBlueprintSchema,CompiledTenantSiteSchema } from '../../packages/contracts/src/index.ts';
const out="output-sites/nuoxi-atlas-review";
mkdirSync(out,{recursive:true});
const json=p=>JSON.parse(readFileSync(p,'utf8').replace(/^\uFEFF/,''));
const save=(p,o)=>writeFileSync(p,JSON.stringify(o,null,2)+"\n");
const summary=[];
/** 仅在同站点同版本的三次有效实测齐全时汇总，保留原始单次记录。 */
function labSummary(id){
 const files=[1,2,3].map(n=>join(out,"run"+n,id+"-lab.json"));
 if(!files.every(f=>existsSync(f)))return null;
 const runs=files.map(json);
 assert.ok(runs.every(r=>r.id===id && r.version===runs[0].version));
 const median=read=>{
   const values=runs.map(read);
   assert.ok(values.every(Number.isFinite));
   return values.sort((a,b)=>a-b)[1];
 };
 const scores=Object.fromEntries(Object.keys(runs[0].scores).map(k=>[k,median(r=>r.scores[k])]));
 const aggregate={id,version:runs[0].version,scores,lcp:median(r=>r.lcp),tbt:median(r=>r.tbt),cls:median(r=>r.cls),runs};
 save(join(out,id+'-median.json'),aggregate);
 return aggregate;
}
for(const id of ['nuoxi-preview','nuoxi-group','nuoxi-atlas']){
 const base=join('workspaces',id), cur=id==='nuoxi-atlas', path=join(base,'dossier/artifacts/skill-quality.json');
 const site=CompiledTenantSiteSchema.parse(json(join(base,'site/src/data/site.json')));
 const dossier=EnterpriseDossierSchema.parse(json(join(base,'dossier/dossier.json')));
 const blueprint=TemplateBlueprintSchema.parse(json(join(base,'dossier/blueprint.json')));
 const stored=json(path);
 const input={site,dossier,blueprint,workspaceRoot:process.cwd(),aiRefined:stored.ai_refined,appliedPreset:stored.applied_preset,realPhotosCount:stored.real_photos_count,generatedVisualsCount:stored.generated_visuals_count};
 const old=evaluateSiteQuality({...input,scoringVersion:'v1'}), now=evaluateSiteQuality(input);
 const auditor=new SeoGeoAuditor(), a=auditor.auditCompiledSite(site,'v1'), b=auditor.auditCompiledSite(site,'v2');
 const {pages,...coverage}=measureCatalogCoverage(site);
 const check=json(join(out,id+'.json'));
 assert.equal(check.siteHash,createHash("sha256").update(readFileSync(join(base,'site/src/data/site.json'))).digest("hex"));
 if(!cur && existsSync(join(out,id+'-hashes.json'))){
  const checks=json(join(out,id+'-hashes.json'));
  for(const [idx,file] of ['site/src/data/site.json','dossier/dossier.json'].entries()){
    assert.equal(checks[idx].Hash,createHash("sha256").update(readFileSync(join(base,file))).digest('hex').toUpperCase());
  }
 }
 const record={id,pages:site.pages.length,cats:dossier.categories.length,products:dossier.products.length,models:dossier.products.filter(p=>p.sku).length,images:dossier.products.filter(p=>p.mediaAssets.length).length,
 v1:[old.totalScore,a.overallScore],v2:[now.totalScore,b.overallScore],dimensions:now.dimensions.map(d=>d.score),layers:b.scores,coverage,
 browser:check.runs.filter(r=>r.passed).length,failed:now.contractSummary.skill_checks.filter(c=>c.failed),blockers:now.blockers.map(i=>i.slice(0,24)),lab:labSummary(id)};
 console.log(JSON.stringify({...record,lab:record.lab?.scores}));
 save(join(out,id+'-scoring.json'),{record,quality:{v1:old,v2:now},seo:{v1:a,v2:b}});
 if(cur && check.passed)save(path,now.contractSummary);
 summary.push(record);
}
save(join(out,'scores.json'),summary);
if(summary.every(row=>row.lab)){
 const template=readFileSync(new URL('./report.html',import.meta.url),'utf8');
 const publicRows=summary.map(({id,pages,cats,models,products,images,v1,v2,dimensions,layers,coverage,browser,lab})=>({
   id,pages,cats,models,products,images,v1,v2,dimensions,layers,coverage,browser,lab,
 }));
 writeFileSync(join(out,'compare.html'), template.replace('__SCORES__',()=>JSON.stringify(publicRows).replaceAll('<','\\u003c')));
}
