import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { SiteBuildRun } from "@siteforge/contracts";
import {
  FORGE_B2B_BANNER_OPTIONS,
  FORGE_B2B_WIDGET_OPTIONS,
  FORGE_DESIGN_BRIEF_MAX_LENGTH,
  composeForgeDesignBriefWithTemplates,
  formatForgeB2bTemplateMarkers,
} from "../apps/platform/src/admin/views/SitesAndBuilderView";
import {
  ACTIVE_BUILD_ROLE_LABELS,
  FORGE_BUILD_ROLE_ORDER,
  extractForgePipelineSignals,
} from "../apps/platform/src/admin/views/BuildRunTimeline";
import {
  AGENT_PIPELINE_STAGES,
  getAgentArchitectureSnapshot,
  getAgentArchitectureSpec,
  getAgentReadinessDiagnostics,
} from "../apps/platform/src/lib/agent-architecture";

/** 构造用于校验 1 主管 + 6 Agent 源码锻造时间线提取逻辑的测试建站记录。 */
function makeForgeBuildRun(): SiteBuildRun {
  const now = "2026-12-30T12:00:00.000Z";
  return {
    schema_version: 1,
    run_id: "11111111-1111-4111-8111-111111111111",
    slug: "demo-industrial",
    mode: "create",
    source: "admin",
    engines: [
      {
        stage: "forge",
        engine: "codex-cli",
        run_id: "11111111-1111-4111-8111-111111111111",
      },
    ],
    started_at: now,
    finished_at: now,
    duration_ms: 48200,
    outcome: "deliverable",
    max_rework_rounds: 2,
    parallel_groups: ["stage-2-copy-arch"],
    total_llm_calls: 6,
    active_agent_count: 6,
    skipped_agent_count: 0,
    steps: [
      {
        role: "fact-dossier-agent",
        code: "AGT-01",
        name: "知识库与事实解析",
        round: 0,
        status: "passed",
        contract: "passed",
        execution_mode_used: "hybrid",
        llm_calls: 1,
        started_at: now,
        duration_ms: 1400,
        summary: "拆封可读目录树并核验 12 款产品参数",
        outputs: { products: 12 },
      },
      {
        role: "media-art-director-agent",
        code: "AGT-03",
        name: "美工图片二次优化",
        round: 0,
        status: "passed",
        contract: "passed",
        execution_mode_used: "deterministic",
        llm_calls: 0,
        started_at: now,
        duration_ms: 950,
        summary: "已降级 PDF 首图并派生 WebP/AVIF 资产",
        outputs: {
          derived_webp_count: 14,
          derived_avif_count: 14,
          contain_product_count: 10,
          hero_demoted_from_document: true,
        },
      },
      {
        role: "brand-copywriter-agent",
        code: "AGT-02",
        name: "品牌多语文案",
        round: 0,
        status: "passed",
        contract: "passed",
        parallel_group: "stage-2-copy-arch",
        execution_mode_used: "llm",
        llm_calls: 1,
        started_at: now,
        duration_ms: 2100,
        summary: "完成中英双语品牌与产品差异化文案",
        outputs: { locales: "en,zh" },
      },
      {
        role: "site-architect-agent",
        code: "AGT-04",
        name: "UI 架构与 B2B 模板选型",
        round: 0,
        status: "passed",
        contract: "passed",
        parallel_group: "stage-2-copy-arch",
        execution_mode_used: "hybrid",
        llm_calls: 1,
        started_at: now,
        duration_ms: 2300,
        summary: "选定 inline-rfq 首屏与 2 款高转化小组件",
        outputs: {
          selected_banner_pattern: "inline-rfq",
          selected_widgets: "widget-consult-orb, widget-rfq-basket",
        },
      },
      {
        role: "ui-forge-agent",
        code: "AGT-05",
        name: "Coding Agent 源码锻造",
        round: 0,
        status: "passed",
        contract: "passed",
        execution_mode_used: "llm",
        llm_calls: 2,
        started_at: now,
        duration_ms: 31000,
        summary: "Codex CLI 手写 Next.js 源码并通过生产构建",
        outputs: { build_track: "forge", forge_provider: "codex-cli" },
      },
      {
        role: "critic-qa-agent",
        code: "AGT-06",
        name: "独立站点评审与视觉返工",
        round: 0,
        status: "passed",
        contract: "passed",
        execution_mode_used: "hybrid",
        llm_calls: 1,
        started_at: now,
        duration_ms: 10450,
        summary: "1440/375 双视口防裁切通过，VLM 视觉分 92",
        outputs: {
          vlm_score: 92,
          anti_crop_passed: true,
          product_crop_issues: 0,
        },
      },
    ],
    rework: [],
    open_findings: [],
    quality: {
      total_score: 92,
      grade: "A · 可交付",
      deliverable: true,
    },
  };
}

describe("B2B Component Template Library & Forge Design Brief Composer", () => {
  it("exposes curated B2B banners and core high-conversion widgets with default auto match", () => {
    const bannerIds = FORGE_B2B_BANNER_OPTIONS.map((item) => item.id);
    expect(bannerIds[0]).toBe("");
    for (const requiredBanner of [
      "catalog-search",
      "inline-rfq",
      "industrial-spec",
      "tabbed-category",
      "oem-dual-track",
      "bento-showcase",
      "editorial-fullbleed",
      "carousel-fullbleed",
    ]) {
      expect(bannerIds).toContain(requiredBanner);
    }

    const widgetIds = FORGE_B2B_WIDGET_OPTIONS.map((item) => item.id);
    expect(widgetIds).toEqual([
      "widget-consult-orb",
      "widget-rfq-basket",
      "widget-quick-sku-search",
      "widget-cert-badge-strip",
      "widget-mobile-sticky-bar",
    ]);
    for (const widget of FORGE_B2B_WIDGET_OPTIONS) {
      expect(widget.summary.length).toBeGreaterThan(10);
    }
  });

  it("appends structured B2B banner and widget markers cleanly without losing custom brief", () => {
    const composed = composeForgeDesignBriefWithTemplates(
      "浅色精密工业风，产品卡片必须完整展示探头不裁切。",
      {
        banner: "inline-rfq",
        widgets: ["widget-consult-orb", "widget-rfq-basket"],
      }
    );
    expect(composed).toBe(
      "浅色精密工业风，产品卡片必须完整展示探头不裁切。 [B2B Banner: inline-rfq] [B2B Widgets: widget-consult-orb, widget-rfq-basket]"
    );
    expect(composed.length).toBeLessThanOrEqual(FORGE_DESIGN_BRIEF_MAX_LENGTH);

    // 仅选择模板、留空手写要求时仍正确生成标记
    expect(
      composeForgeDesignBriefWithTemplates("   ", {
        banner: "catalog-search",
        widgets: ["widget-quick-sku-search", "widget-quick-sku-search"],
      })
    ).toBe("[B2B Banner: catalog-search] [B2B Widgets: widget-quick-sku-search]");

    // 二次合成替换旧标记且不重复拼接
    const recomposed = composeForgeDesignBriefWithTemplates(composed, {
      banner: "industrial-spec",
      widgets: ["widget-cert-badge-strip"],
    });
    expect(recomposed).toBe(
      "浅色精密工业风，产品卡片必须完整展示探头不裁切。 [B2B Banner: industrial-spec] [B2B Widgets: widget-cert-badge-strip]"
    );

    // 全空时返回空字符串
    expect(composeForgeDesignBriefWithTemplates("  ", {})).toBe("");
    expect(formatForgeB2bTemplateMarkers({})).toBe("");
  });

  it("enforces the 600-character limit while preserving both user custom prefix and structured markers", () => {
    const longBrief = "工业传感器源头工厂，要求浅色极简高对比排版与等宽技术参数表。".repeat(25);
    expect(longBrief.length).toBeGreaterThan(FORGE_DESIGN_BRIEF_MAX_LENGTH);

    const composed = composeForgeDesignBriefWithTemplates(longBrief, {
      banner: "oem-dual-track",
      widgets: [
        "widget-consult-orb",
        "widget-rfq-basket",
        "widget-quick-sku-search",
        "widget-cert-badge-strip",
        "widget-mobile-sticky-bar",
      ],
    });

    expect(composed.length).toBeLessThanOrEqual(FORGE_DESIGN_BRIEF_MAX_LENGTH);
    expect(composed.startsWith("工业传感器源头工厂")).toBe(true);
    expect(composed).toContain("[B2B Banner: oem-dual-track]");
    expect(composed).toContain(
      "[B2B Widgets: widget-consult-orb, widget-rfq-basket, widget-quick-sku-search, widget-cert-badge-strip, widget-mobile-sticky-bar]"
    );
  });

  it("does not re-introduce the removed 极速标准模式 or standard build track in SitesAndBuilderView", () => {
    const source = readFileSync(
      resolve("apps/platform/src/admin/views/SitesAndBuilderView.tsx"),
      "utf8"
    );
    expect(source).not.toContain("极速标准模式");
    expect(source).not.toMatch(/build_track\s*:\s*["']standard["']/);
    expect(source).toContain("借鉴 B2B 组件模板库（可选 · 注入 Agent 规划与编码）");
  });
});

describe("BuildRunTimeline 1-Supervisor + 6-Agent Forge Signals", () => {
  it("extracts B2B templates, WebP/AVIF media counts, anti-crop status, and VLM score for Forge runs", () => {
    const run = makeForgeBuildRun();
    const signals = extractForgePipelineSignals(run);

    expect(signals.isForgePipeline).toBe(true);
    expect(signals.provider).toBe("Codex CLI");
    expect(signals.selectedBanner).toBe("inline-rfq");
    expect(signals.selectedWidgets).toEqual(["widget-consult-orb", "widget-rfq-basket"]);
    expect(signals.derivedWebpCount).toBe(14);
    expect(signals.derivedAvifCount).toBe(14);
    expect(signals.containProductCount).toBe(10);
    expect(signals.heroDemotedFromDocument).toBe(true);
    expect(signals.antiCropStatus).toBe("passed");
    expect(signals.vlmScore).toBe(92);

    expect(FORGE_BUILD_ROLE_ORDER.map((item) => item.code)).toEqual([
      "AGT-01",
      "AGT-03",
      "AGT-02",
      "AGT-04",
      "AGT-05",
      "AGT-06",
    ]);
    expect(ACTIVE_BUILD_ROLE_LABELS["ui-forge-agent"]).toContain("Coding Agent");
  });

  it("keeps backward compatibility for legacy non-Forge build-run.json records", () => {
    const now = "2026-10-01T08:00:00.000Z";
    const legacyRun: SiteBuildRun = {
      schema_version: 1,
      run_id: "22222222-2222-4222-8222-222222222222",
      slug: "legacy-site",
      mode: "create",
      source: "cli",
      started_at: now,
      finished_at: now,
      duration_ms: 4200,
      outcome: "deliverable",
      max_rework_rounds: 2,
      steps: [
        {
          role: "fact-dossier-agent",
          code: "AGT-01",
          name: "事实解析",
          round: 0,
          status: "passed",
          contract: "passed",
          started_at: now,
          duration_ms: 1200,
          summary: "提取 4 款产品",
          outputs: { products: 4 },
        },
      ],
      rework: [],
      open_findings: [],
      quality: { total_score: 88, grade: "A", deliverable: true },
    };

    const signals = extractForgePipelineSignals(legacyRun);
    expect(signals.isForgePipeline).toBe(false);
    expect(signals.selectedBanner).toBeUndefined();
    expect(signals.selectedWidgets).toEqual([]);
    expect(signals.vlmScore).toBeUndefined();
  });
});

describe("1-Supervisor + 6-Agent Forge Architecture Specification", () => {
  it("describes the unified knowledge-base + 1-Supervisor + 6-Agent Forge + B2B Template Library architecture", () => {
    const spec = getAgentArchitectureSpec();
    expect(spec.build_track).toBe("forge");
    expect(spec.supervisor_count).toBe(1);
    expect(spec.agent_count).toBe(6);
    expect(spec.b2b_template_library_enabled).toBe(true);
    expect(spec.architecture_name).toContain("1 确定性总控主管");
    expect(spec.architecture_name).toContain("6 Agent");
    expect(spec.architecture_name).toContain("B2B 组件模板库");

    expect(spec.stages).toHaveLength(5);
    expect(AGENT_PIPELINE_STAGES.map((stage) => stage.order)).toEqual([0, 1, 2, 3, 4]);
    expect(spec.agents).toHaveLength(7);

    const byId = new Map(spec.agents.map((agent) => [agent.id, agent]));
    expect(byId.get("orchestrator-control")?.name).toContain("总控主管");
    expect(byId.get("fact-dossier-agent")?.name).toContain("知识库");
    expect(byId.get("media-art-director-agent")?.name).toContain("图片二次优化");
    expect(byId.get("brand-copywriter-agent")?.name).toContain("多语文案");
    expect(byId.get("site-architect-agent")?.name).toContain("B2B 模板选型");
    expect(byId.get("ui-forge-agent")?.name).toContain("Coding Agent");
    expect(byId.get("critic-qa-agent")?.name).toContain("评审与视觉返工");

    const serialized = JSON.stringify(spec);
    expect(serialized).not.toContain("极速标准");
    expect(serialized).toContain("B2B 组件模板库");
    expect(serialized).toContain("WebP/AVIF");

    const snapshot = getAgentArchitectureSnapshot();
    expect(snapshot.agents).toHaveLength(7);

    const diagnostics = getAgentReadinessDiagnostics();
    expect(diagnostics.capability_matrix).toHaveLength(6);
    expect(diagnostics.capability_matrix.map((row) => row.code)).toEqual([
      "AGT-01",
      "AGT-03",
      "AGT-02",
      "AGT-04",
      "AGT-05",
      "AGT-06",
    ]);
  });
});
