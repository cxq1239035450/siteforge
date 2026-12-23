import { exportApprovedSite } from "../../platform/src/lib/build-versions";
import { withSiteJobLock } from "../../platform/src/lib/site-job-lock";
import { pinLiveVersion } from "../../platform/src/lib/release-store";
import { runSiteBuild } from "../../platform/src/lib/site-build-orchestrator";
import {
  readSkeletonLibrary,
  refreshSkeletonLibrary,
  updateSkeletonAdminUrls,
} from "../../platform/src/lib/skeleton-library";
import { readFileSync, existsSync } from "node:fs";
import { composeBlueprint, EnterpriseDossierSchema, splitBlueprint } from "@siteforge/contracts";
import {
  FirecrawlAdapter,
  extractWebPage,
  SiteOneCrawlerAdapter,
  UnlighthouseAdapter,
} from "@siteforge/adapters";
import { IngestorEngine } from "@siteforge/ingestor";
import {
  SiteGeneratorEngine,
  findSiteForgeRoot,
  listWorkspaceTenantIds,
  readWorkspaceBlueprint,
  writeWorkspaceBlueprint,
  resolveTenantWorkspacePaths,
} from "@siteforge/generator";
import { SeoGeoAuditor } from "@siteforge/seo-geo";
import { MaintainerEngine } from "@siteforge/maintainer";

const args = process.argv.slice(2);
const command = args[0] ?? "help";
const positional = args.slice(1).filter((a) => !a.startsWith("--"));
const flags = new Set(args.slice(1).filter((a) => a.startsWith("--")));
const arg1 = positional[0] ?? "demo-industrial";

function getWorkspaceRoot() {
  return findSiteForgeRoot();
}

function loadDossier(tenantId: string) {
  const paths = resolveTenantWorkspacePaths(getWorkspaceRoot(), tenantId);
  if (!existsSync(paths.dossierFile)) {
    throw new Error(`Workspace dossier not found at: ${paths.dossierFile}`);
  }
  const raw = JSON.parse(readFileSync(paths.dossierFile, "utf-8"));
  return EnterpriseDossierSchema.parse(raw);
}

/** 命令行与后台从相同的结构和表现文件装配编译输入。 */
async function loadBlueprint(tenantId: string, ingestor: IngestorEngine) {
  const paths = resolveTenantWorkspacePaths(getWorkspaceRoot(), tenantId);
  return readWorkspaceBlueprint(paths) ?? ingestor.buildTemplateBlueprint({
    baseTemplateId: "b2b-industrial-payload-v2",
  });
}

/** 按子命令执行多工作区建站、母版哈希增量同步、审计和巡检。 */
async function main() {
  const workspaceRoot = getWorkspaceRoot();
  const firecrawl = new FirecrawlAdapter();
  const siteOne = new SiteOneCrawlerAdapter();
  const unlighthouse = new UnlighthouseAdapter();
  const ingestor = new IngestorEngine();
  const generator = new SiteGeneratorEngine();
  const auditor = new SeoGeoAuditor();
  const maintainer = new MaintainerEngine();

  switch (command) {
    case "migrate-design": {
      if (flags.has("--all") === Boolean(positional.length) || positional.length > 1 ||
          [...flags].some(flag => flag !== "--apply" && flag !== "--all")) {
        throw new Error("请指定一个站点或 --all，确认写入时追加 --apply");
      }
      const apply = flags.has("--apply");
      const targets = flags.has("--all") ? listWorkspaceTenantIds(workspaceRoot) : [arg1];
      let checked = 0;
      let migrated = 0;
      let pages = 0;
      for (const slug of targets) {
        if (!/^[a-z0-9-]+$/.test(slug)) throw new Error("站点标识无效");
        const paths = resolveTenantWorkspacePaths(workspaceRoot, slug);
        /** 先比对完整编译结果，写入时在站点锁内重读，避免覆盖刚保存的编辑。 */
        const migrate = async () => {
          const current = readWorkspaceBlueprint(paths);
          if (!current || !existsSync(paths.dossierFile)) throw new Error("缺少建站资料或蓝图");
          const dossier = loadDossier(slug);
          if (dossier.tenantId !== slug) throw new Error("资料与站点标识不匹配");
          const { design, structure } = splitBlueprint(current);
          const next = composeBlueprint(structure, design);
          const before = generator.compileSiteManifest(dossier, current);
          const after = generator.compileSiteManifest(dossier, next);
          after.generatedAt = before.generatedAt;
          if (JSON.stringify(before) !== JSON.stringify(after)) throw new Error("迁移前后编译结果不一致，未写入");
          checked++;
          pages += before.pages.length;
          if (!existsSync(paths.designFile)) {
            if (apply) writeWorkspaceBlueprint(paths, next);
            migrated++;
          }
        };
        if (apply) await withSiteJobLock(slug, "build", "cli", migrate);
        else await migrate();
      }
      console.log(`已核对 ${checked} 个站点、${pages} 页，${apply ? "已迁移" : "待迁移"} ${migrated} 个站点`);
      break;
    }

    case "clone-blueprint": {
      console.log(`\n[SiteForge v2] Extracting reference blueprint from: ${arg1}`);
      const scraped = await firecrawl.extractSiteStructure(arg1);
      const analysis = ingestor.analyzeHtmlToBlueprint(scraped.rawHtml, {
        sourceUrl: arg1.startsWith("http") ? arg1 : undefined,
        cssTexts: scraped.stylesheets,
      });
      console.log(`  Extraction Mode  : ${scraped.mode}`);
      console.log(`  Design Tokens    :`, analysis.blueprint.designTokens);
      console.log(`  Token Sources    :`, analysis.insights.tokenSources);
      console.log(`  Fonts            : [${analysis.insights.fonts.join(", ")}]`);
      console.log(`  Stylesheets      : inline ${analysis.insights.stylesheets.inline}, external ${analysis.insights.stylesheets.external}`);
      console.log(`  Nav Kinds        : [${analysis.insights.navKinds.join(", ")}]`);
      console.log(
        `  Section Outline  : ${analysis.insights.sectionOutline.map((s) => `${s.pattern}->${s.blockType ?? "forge"}`).join(" | ")}`
      );
      console.log(`  Matched Blocks   : [${analysis.matchedBlocks.join(", ")}]`);
      console.log(
        `  Open-Lovable Forge Queue (${analysis.unmatchedSectionsForForge.length}):`,
        analysis.unmatchedSectionsForForge
      );
      break;
    }

    case "provision":
    case "eject":
    case "sync": {
      const force = flags.has("--force");
      const targets =
        command === "sync" && (flags.has("--all") || !positional[0])
          ? listWorkspaceTenantIds(workspaceRoot)
          : [arg1];

      if (targets.length === 0) {
        console.log("[SiteForge v2] 当前 workspaces/ 下暂无已注册的企业工作区。");
        break;
      }

      for (const slug of targets) {
        const dossier = loadDossier(slug);
        const blueprint = await loadBlueprint(slug, ingestor);
        if (command === "eject") {
          const exported = await withSiteJobLock(slug, "build", "cli", async () => exportApprovedSite(slug));
          console.log("已导出审核通过的正式版", exported.output_dir, exported.files_count, "个文件");
          continue;
        }
        let res: ReturnType<typeof generator.provisionWorkspace>;
        if (command === "provision") {
          const paths = resolveTenantWorkspacePaths(workspaceRoot, slug);
          const hasBlueprint = existsSync(paths.designFile) || existsSync(paths.blueprintFile);
          const build = await runSiteBuild({
            workspaceRoot,
            slug,
            mode: "rebuild",
            source: "cli",
            dossier,
            forceTemplateSync: force,
            collectReference: async () => ({
              blueprint,
              skipped: true,
              summary: hasBlueprint ? "沿用工作区已存蓝图" : "未找到已存蓝图，使用平台基础模板",
            }),
          });
          res = build.workspace;
          console.log(`\n[SiteForge v2] Build run ${build.run.run_id} → ${build.run.outcome} (score ${build.run.quality.total_score})`);
          for (const s of build.run.steps) {
            console.log(`  ${s.code} ${s.status.padEnd(7)} ${String(s.duration_ms).padStart(5)}ms  ${s.summary}`);
          }
          for (const f of build.run.open_findings) {
            console.log(`  ! [${f.owner}] ${f.message}`);
          }
        } else {
          pinLiveVersion(resolveTenantWorkspacePaths(workspaceRoot, slug));
          res = generator.provisionWorkspace({
            workspaceRoot,
            dossier,
            blueprint,
            forceTemplateSync: force,
          });
        }
        console.log(
          `\n[SiteForge v2] Synced workspace "${res.site.tenantId}" (Next.js 16 generateStaticParams + standalone dual-mode)`
        );
        console.log(`  Dossier Dir      : ${res.paths.dossierDir}`);
        console.log(`  Standalone Site  : ${res.paths.siteDir}`);
        console.log(
          `  Compiled Routes  : ${res.site.pages.length} pages across [${res.site.locales.join(", ")}]`
        );
        console.log(
          `  Managed Files    : ${res.exportedFiles.length} total · ${res.updatedFiles.length} updated`
        );
        if (res.skippedCustomizedFiles.length > 0) {
          console.log(
            `  Protected Custom : [${res.skippedCustomizedFiles.join(", ")}] (preserved via SHA-256 manifest)`
          );
        }
      }
      break;
    }

    case "audit": {
      if (arg1.startsWith("http://") || arg1.startsWith("https://")) {
        const page = await extractWebPage(arg1);
        console.log("采集通道", page.mode, "来源", page.url);
        const report = auditor.auditRawHtmlPage({
          tenantId: new URL(arg1).hostname,
          url: page.url,
          html: page.rawHtml,
        });
        console.log(
          `\n[SiteForge v2] 单页 HTML 检查，未检测 robots.txt、跨页回链与实际性能 — ${arg1}`
        );
        console.log(`  检查范围`, report.checkedLayers);
        console.log(`  Metrics       :`, report.metrics);
        console.log(
          `  Blockers (${report.confirmedBlockers.length}):`,
          report.confirmedBlockers
        );
        console.log(
          `  Recommendations (${report.recommendations.length}):`,
          report.recommendations
        );
        if (report.confirmedBlockers.length > 0) process.exitCode = 1;
        break;
      }

      const dossier = loadDossier(arg1);
      const blueprint = await loadBlueprint(arg1, ingestor);
      const site = generator.compileSiteManifest(dossier, blueprint);
      const dossierReport = auditor.auditDossierReadiness(dossier);
      const siteReport = auditor.auditCompiledSite(site);

      console.log(`\n[SiteForge] 企业档案与编译清单检查 — ${dossier.tenantId}`);
      for (const report of [dossierReport, siteReport]) {
        console.log(report.target, report.checkedLayers, report.metrics);
        console.log("阻断项", report.confirmedBlockers);
        console.log("改进项", report.recommendations);
        if (report.confirmedBlockers.length) process.exitCode = 1;
      }
      console.log("未抓取线上页面，以下命令仅供手动复核，本次未执行。");
      console.log(
        siteOne.buildCliCommand(
          dossier.domain,
          `./workspaces/${dossier.tenantId}/dossier/artifacts/siteone.json`
        )
      );
      console.log(unlighthouse.buildCiCommand(dossier.domain));
      break;
    }

    case "maintain": {
      const dossier = loadDossier(arg1);
      const blueprint = await loadBlueprint(arg1, ingestor);
      const site = generator.compileSiteManifest(dossier, blueprint);
      const paths = resolveTenantWorkspacePaths(workspaceRoot, arg1);
      const sweep = maintainer.runAutonomousSweep({
        site,
        dossier,
        tenantWorkspaceDir: paths.dossierDir,
      });

      console.log(`\n[SiteForge] 站点清单巡检 — ${sweep.tenantId}`);
      console.log(
        `  检查 ${sweep.crawlSummary.scannedPages} 条路由，断链 ${sweep.crawlSummary.brokenLinks.length} 条，语言链接异常 ${sweep.crawlSummary.brokenHreflangPairs.length} 条`
      );
      console.log("  清单阻断项", sweep.geoAudit.confirmedBlockers);
      console.log(`  待审 FAQ 草案 ${sweep.draftedFaqCount} 条`);
      if (sweep.draftFlywheelPath)
        console.log("  待审文件", sweep.draftFlywheelPath);
      if (sweep.geoAudit.confirmedBlockers.length) process.exitCode = 1;
      break;
    }

    case "skeletons": {
      const action = positional[0] ?? "list";
      if (action === "add" || action === "remove") {
        if (!positional[1]) throw new Error("请提供站点网址");
        const library = updateSkeletonAdminUrls(action, positional[1]);
        console.log(`自选骨架站点 ${library.admin_urls.length} 个`);
        break;
      }
      if (action === "refresh") {
        const result = await refreshSkeletonLibrary(async (url) => {
          const page = await firecrawl.extractWebPage(url);
          return { html: page.rawHtml, css: page.stylesheets ?? [] };
        }, { onlyStale: flags.has("--stale") });
        console.log(`\n[SiteForge] 骨架库刷新：成功 ${result.ok}，人机校验跳过 ${result.blocked}，失败 ${result.failed}`);
        for (const s of result.skipped) console.log(`  跳过 ${s.url}：${s.reason}`);
        break;
      }
      const library = readSkeletonLibrary();
      console.log(`\n[SiteForge] 骨架库 · 最近刷新 ${library.refreshed_at ?? "从未"}`);
      for (const s of library.samples) {
        console.log(`  [${s.status}] ${s.archetype.padEnd(20)} ${s.url}  ${s.blocks.join(" > ") || s.reason || ""}`);
      }
      break;
    }

    default: {
      console.log(`
SiteForge v2 CLI — 多工作区双态编译与 SEO/GEO 运维编排
  pnpm site:migrate-design <tenantId|--all> [--apply]  比对蓝图分层前后的编译结果，默认只读
  pnpm site:clone <urlOrHtmlPath>         提取参考站视觉 Token 与区块树
  pnpm site:provision <tenantId>          编译工作区 dossier/ 并物化双态独立站 site/
  pnpm site:sync [tenantId|--all] [--force] 按 SHA-256 指纹增量同步母版代码到独立站
  pnpm site:audit <tenantOrUrl>           检查企业档案和编译清单，或检查单页 HTML
  pnpm site:maintain <tenantId>           巡检清单链接并生成待审 FAQ 草案
  pnpm site:skeletons [list|refresh [--stale]|add <url>|remove <url>]  维护整站骨架库
`);
    }
  }
}

main().catch((err) => {
  console.error("[SiteForge Error]", err);
  process.exit(1);
});
