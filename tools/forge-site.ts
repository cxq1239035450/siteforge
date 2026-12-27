#!/usr/bin/env node
/**
 * @file SiteForge 路线 B CLI 入口（Coding Agent 实时源码建站）
 * @description 用法：
 *   pnpm site:forge <targetSlug> --from <sourceSlug>
 *   pnpm site:forge <targetSlug> --edit "顶栏增加品质认证 Tab，首页新增客户问答"
 *   pnpm site:forge <targetSlug> --scaffold-only --from <sourceSlug>
 *   pnpm site:forge <targetSlug> --build-only
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { forgeCustomSite } from "../packages/generator/src/code-forge";

function loadLocalEnvFallback() {
  const candidates = [
    join(process.cwd(), "apps", "platform", ".env.local"),
    join(process.cwd(), ".env.siteforge-local"),
  ];
  for (const file of candidates) {
    if (!existsSync(file)) continue;
    for (const rawLine of readFileSync(file, "utf8").split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;
      const eq = line.indexOf("=");
      if (eq <= 0) continue;
      const key = line.slice(0, eq).trim();
      const val = line.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
      if (key && process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  }
}

/** 解析命令行参数，支持 --effort 及历史 --reasoning 别名。 */
function parseArgs(argv: string[]) {
  let targetSlug = "";
  let sourceSlug: string | undefined;
  let editInstruction: string | undefined;
  let scaffoldOnly = false;
  let buildOnly = false;
  let effort: "none" | "low" | "medium" | "high" | "xhigh" | "max" | undefined;
  let reasoning: "minimal" | "none" | "low" | "medium" | "high" | "xhigh" | "max" | undefined;
  let maxHealRounds: number | undefined;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--from" && argv[i + 1]) {
      sourceSlug = argv[++i];
    } else if (arg === "--edit" && argv[i + 1]) {
      editInstruction = argv[++i];
    } else if (arg === "--effort" && argv[i + 1]) {
      effort = argv[++i] as typeof effort;
    } else if (arg === "--reasoning" && argv[i + 1]) {
      reasoning = argv[++i] as typeof reasoning;
    } else if (arg === "--max-heal" && argv[i + 1]) {
      maxHealRounds = Number(argv[++i]);
    } else if (arg === "--scaffold-only") {
      scaffoldOnly = true;
    } else if (arg === "--build-only") {
      buildOnly = true;
    } else if (!arg.startsWith("-") && !targetSlug) {
      targetSlug = arg;
    }
  }
  return { targetSlug, sourceSlug, editInstruction, scaffoldOnly, buildOnly, effort, reasoning, maxHealRounds };
}

/** 命令行入口：调用本机 AGY CLI Coding Agent 执行路线 B 独立站锻造。 */
async function main() {
  loadLocalEnvFallback();
  const parsed = parseArgs(process.argv.slice(2));
  if (!parsed.targetSlug || !/^[a-z0-9-]+$/.test(parsed.targetSlug)) {
    console.error("用法: pnpm site:forge <targetSlug> [--from <sourceSlug>] [--edit \"<修改指令>\"] [--scaffold-only] [--build-only] [--effort low|medium|high]");
    process.exit(1);
  }

  console.log(`\n[SiteForge · 路线 B (AGY CLI)] 启动 Coding Agent 实时源码建站：${parsed.targetSlug}`);
  const report = await forgeCustomSite({
    workspaceRoot: process.cwd(),
    targetSlug: parsed.targetSlug,
    sourceSlug: parsed.sourceSlug,
    editInstruction: parsed.editInstruction,
    scaffoldOnly: parsed.scaffoldOnly,
    buildOnly: parsed.buildOnly,
    effort: parsed.effort,
    reasoning: parsed.reasoning,
    maxHealRounds: parsed.maxHealRounds,
    onProgress: (stage, detail) => {
      const ts = new Date().toLocaleTimeString();
      console.log(`  [${ts}] [${stage}] ${detail}`);
    },
  });

  console.log("\n=== 锻造执行报告 ===");
  console.log(JSON.stringify({
    tenantId: report.tenantId,
    mode: report.mode,
    durationSec: Math.round(report.durationMs / 1000),
    buildPassed: report.buildPassed,
    healAttempts: report.healAttempts,
    codingRounds: report.codingRounds.map((r) => ({ name: r.name, sec: Math.round(r.durationMs / 1000) })),
    navigationTabs: report.plan?.navigation.map((n) => `${n.label.zh}/${n.label.en}${n.children.length ? ` (+${n.children.length}子项)` : ""}`),
    customPages: report.plan?.customPages.map((p) => `/${p.slug}`),
    gate: report.gate,
    previewCommand: `pnpm site:forge-preview ${report.tenantId}`,
  }, null, 2));

  if (report.mode !== "scaffold-only" && (!report.buildPassed || !report.gate.ok)) {
    process.exit(2);
  }
}

main().catch((error) => {
  console.error("\n[SiteForge · 路线 B] 执行失败：", error instanceof Error ? error.message : String(error));
  process.exit(1);
});
