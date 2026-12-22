/**
 * 在本地独立站或平台预览上单独测量移动首页，报告与清单评分分开存放。
 * NODE_PATH 需提供 playwright-core 和 lighthouse（本次验收 12.8.2）。
 * node tools/verify-lighthouse.mjs --tenant nuoxi-atlas --port 3213 --standalone --out output-sites/nuoxi-atlas-review
 */
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const {values} = parseArgs({options:{
  port:{type:"string"}, tenant:{type:"string"}, locale:{type:"string",default:"zh"},
  standalone:{type:"boolean"}, out:{type:"string"},
}});
const {tenant, port, locale} = values;
if(!tenant || !/^[a-z0-9-]+$/.test(tenant) || !/^[a-zA-Z-]+$/.test(locale) ||
   !port || !/^[1-9]\d{0,4}$/.test(port) || Number(port)>65535 || !values.out) {
  throw Error("需要合法的 --tenant、--port、--out 和语言代码");
}
const require=createRequire(import.meta.url);
const {chromium}=require("playwright-core");
const {default:lighthouse}=await import(pathToFileURL(require.resolve("lighthouse")).href);
const target="http://127.0.0.1:"+port+(values.standalone?"":"/sites/"+tenant)+"/"+locale;
const out=resolve(values.out);
mkdirSync(out,{recursive:true});

/** 为本次隔离浏览器选择本地回环端口，避免连接已有的用户浏览器。 */
async function reservePort(){
  const server=createServer();
  await new Promise((ok,fail)=>server.once("error",fail).listen(0,"127.0.0.1",ok));
  const address=server.address();
  await new Promise(ok=>server.close(ok));
  if(!address || typeof address==="string")throw Error("无法分配本地端口");
  return address.port;
}
const debug=await reservePort();
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL || "msedge",
  args:["--remote-debugging-address=127.0.0.1","--remote-debugging-port="+debug]});
try {
  const {lhr}=await lighthouse(target,{port:debug,onlyCategories:["performance","accessibility","seo","best-practices"],
    output:"json",logLevel:"error",maxWaitForLoad:45000});
  if(lhr.runtimeError || new URL(lhr.finalDisplayedUrl).origin!==new URL(target).origin ||
     lhr.audits["http-status-code"].score!==1) throw Error("未获取有效的本地页面测量结果");
  const scores=Object.fromEntries(Object.entries(lhr.categories).map(([k,c])=>[k,Math.round(100*c.score)]));
  const result={id:tenant,target,version:lhr.lighthouseVersion,time:lhr.fetchTime,scores,
    lcp:lhr.audits["largest-contentful-paint"].numericValue,cls:lhr.audits["cumulative-layout-shift"].numericValue,
    tbt:lhr.audits["total-blocking-time"].numericValue,issues:Object.entries(lhr.audits)
      .filter(([,audit])=>audit.score!==null&&audit.score<.9).map(([id])=>id)};
  writeFileSync(join(out,tenant+"-lighthouse.json"),JSON.stringify(lhr));
  writeFileSync(join(out,tenant+"-lab.json"),JSON.stringify(result,null,2));
  console.log(tenant,scores,result.lcp,result.cls);
} finally {
  await browser.close();
}
