#!/usr/bin/env node
/**
 * @file SiteForge 路线 B CLI 入口（Coding Agent 实时源码建站）
 * @description 用法：
 *   pnpm site:forge <targetSlug> --from <sourceSlug>
 *   pnpm site:forge <targetSlug> --edit "顶栏增加品质认证 Tab，首页新增客户问答"
 *   pnpm site:forge <targetSlug> --scaffold-only --from <sourceSlug>
 *   pnpm site:forge <targetSlug> --build-only
 */
import { parseArgs } from "node:util";
import { z } from "zod";
import { forgeCustomSite } from "../packages/generator/src/code-forge";
import { findSiteForgeRoot } from "../packages/generator/src/workspace-layout";

/** 解析命令行参数，支持 --effort 及历史 --reasoning 别名。 */
function parseForgeOptions(args: string[]) {
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: {
    from: { type: "string" }, edit: { type: "string" }, "scaffold-only": { type: "boolean" },
    "build-only": { type: "boolean" }, vision: { type: "boolean" }, "max-heal": { type: "string" },
    effort: { type: "string" }, reasoning: { type: "string" },
  } });
  if (positionals.length !== 1 || [values.edit, values["scaffold-only"], values["build-only"]].filter(Boolean).length > 1 ||
      (values.from && (values.edit || values["build-only"])) || (values.vision && values["scaffold-only"]) ||
      (values.effort && values.reasoning) || (values.edit !== undefined && !values.edit.trim()))
    throw new Error("请指定一个目标站和一种执行模式。复制已有资料仅可用于新站。");
  const effort = z.enum(["none", "low", "medium", "high", "xhigh", "max"]);
  return { targetSlug: positionals[0], sourceSlug: values.from, editInstruction: values.edit,
    scaffoldOnly: values["scaffold-only"], buildOnly: values["build-only"], vision: values.vision,
    effort: effort.optional().parse(values.effort), reasoning: effort.or(z.literal("minimal")).optional().parse(values.reasoning),
    maxHealRounds: values["max-heal"] === undefined ? undefined : z.number().int().min(0).max(3).parse(Number(values["max-heal"])) };
}

/** 调用所选本机 CLI 执行路线 B 独立站锻造。 */
async function main() {
  const parsed = parseForgeOptions(process.argv.slice(2));
  if (!parsed.targetSlug || !/^[a-z0-9-]+$/.test(parsed.targetSlug)) {
    console.error("用法: pnpm site:forge <targetSlug> [--from <sourceSlug>] [--edit \"<修改指令>\"] [--scaffold-only] [--build-only --vision] [--effort low|medium|high]");
    process.exit(1);
  }

  const cli = process.env.AGENT_PROVIDER?.trim() === "codex-cli" ? "Codex CLI" : "AGY CLI";
  console.log(`\n[SiteForge · 路线 B (${cli})] 启动 Coding Agent 实时源码建站：${parsed.targetSlug}`);
  const report = await forgeCustomSite({
    workspaceRoot: findSiteForgeRoot(),
    targetSlug: parsed.targetSlug,
    sourceSlug: parsed.sourceSlug,
    editInstruction: parsed.editInstruction,
    scaffoldOnly: parsed.scaffoldOnly,
    buildOnly: parsed.buildOnly,
    vision: !parsed.buildOnly || parsed.vision,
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
    inspections: report.inspections,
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
