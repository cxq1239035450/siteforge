import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  EnterpriseDossierSchema,
  FORGED_ATOMIC_PRIMITIVES,
  FORGED_TREE_MAX_DEPTH,
  FORGED_TREE_MAX_NODES,
  ForgedLayoutSchema,
  ForgedNodeTreeSchema,
  ForgedSectionSchema,
  ForgedSectionSpecSchema,
  LegacyForgedLayoutSchema,
  analyzeForgedNodeTree,
  isForgedNodeTree,
  isLegacyForgedLayout,
  type ForgedNode,
  type ForgedNodeTree,
  type VerifiedBlockData,
} from "@siteforge/contracts";
import { SiteGeneratorEngine } from "@siteforge/generator";
import { IngestorEngine } from "@siteforge/ingestor";
import { computeContrastRatio } from "../packages/generator/src/forge-critic";
import { verifiedBlockData } from "../packages/generator/src/forged-data";
import { ForgedSection, type SectionContent } from "../packages/storefront-ui/src/ForgedSection";
import { resolveStorefrontTheme } from "../packages/storefront-ui/src/theme";
import {
  FORGED_NODE_TREE_JSON_SCHEMA,
  blockTemplate,
  defaultForgedNodeTreeTemplate,
  parseForgedNodeTreeJson,
  scanBlockAst,
  styleTemplate,
  validateForgedNodeTree,
} from "../apps/platform/src/lib/block-ast";
import {
  buildBlockForgeSpecRequest,
  forgeSinglePassNodeTree,
  verifyBlockEvidenceDir,
} from "../apps/platform/src/lib/block-forge";
import { fileSetHash } from "../apps/platform/src/lib/build-files";

const sourceDossier = EnterpriseDossierSchema.parse(
  JSON.parse(
    readFileSync("tests/fixtures/workspaces/demo-industrial/dossier/dossier.json", "utf8")
  )
);
const dossier = {
  ...sourceDossier,
  locales: ["en", "zh"],
  products: sourceDossier.products.slice(0, 2),
  categories: sourceDossier.categories.slice(0, 1),
};

/** 构造覆盖全部 14 个原子组件原语的合法声明式组件树（深度 6，节点数 <= 80）。 */
function buildAll14PrimitivesTree(): ForgedNodeTree {
  return ForgedNodeTreeSchema.parse({
    kind: "node-tree",
    binding: "products",
    root: {
      type: "Section",
      surface: "bg",
      paddingY: "lg",
      align: "left",
      border: "subtle",
      children: [
        {
          type: "Container",
          maxWidth: "default",
          paddingX: "md",
          children: [
            {
              type: "Stack",
              direction: "vertical",
              gap: "lg",
              children: [
                {
                  type: "Split",
                  ratio: "60-40",
                  gap: "md",
                  alignY: "center",
                  children: [
                    {
                      type: "Stack",
                      direction: "vertical",
                      gap: "xs",
                      children: [
                        { type: "Badge", text: "$data.eyebrow", tone: "accent", radius: "pill" },
                        { type: "Heading", level: 2, size: "xl", tone: "ink", text: "$data.title" },
                        { type: "Text", size: "md", tone: "muted", text: "$data.subtitle" },
                      ],
                    },
                    {
                      type: "StatItem",
                      value: "$stat.value",
                      label: "$stat.label",
                      tone: "accent",
                      surface: "surface",
                      radius: "md",
                      border: "accent-left",
                    },
                  ],
                },
                {
                  type: "Grid",
                  columns: 2,
                  gap: "md",
                  repeat: "$data.items",
                  children: [
                    {
                      type: "Card",
                      as: "article",
                      surface: "surface",
                      padding: "md",
                      radius: "md",
                      border: "accent-top",
                      gap: "sm",
                      children: [
                        {
                          type: "MediaBox",
                          src: "$item.image",
                          alt: "$item.name",
                          ratio: "4:3",
                          fit: "cover",
                          radius: "sm",
                        },
                        {
                          type: "TimelineStep",
                          step: "$item.stepNumber",
                          title: "$item.name",
                          description: "$item.detail",
                          accent: "accent",
                        },
                        {
                          type: "SpecPairs",
                          source: "$item.specs",
                          maxItems: 4,
                          density: "compact",
                          border: "subtle",
                        },
                        {
                          type: "SafeLink",
                          href: "$item.href",
                          labelKey: "viewSpecs",
                          variant: "outline",
                          radius: "sm",
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
  });
}

/** 构造用于多原语渲染测试的已核验区块数据。 */
function buildRichVerifiedData(): VerifiedBlockData {
  return {
    title: "Verified Precision Valve Series",
    subtitle: "Factory-tested industrial valves backed by verified specs",
    eyebrow: "Verified Specifications",
    ctaHref: "/en/contact#rfq",
    stats: [{ label: "Pressure Rating", value: "PN40", unit: "bar" }],
    items: [
      {
        id: "valve-dn50",
        name: "DN50 Flanged Ball Valve",
        detail: "316L stainless steel body with PTFE seat",
        image: "/media/valve-dn50.webp",
        href: "/en/products/valve-dn50",
        badge: "DN50",
        metricValue: "PN40",
        metricLabel: "Nominal Pressure",
        stepNumber: "01",
        specs: [
          { label: "Body Material", value: "CF8M / 316L" },
          { label: "Nominal Pressure", value: "PN40" },
        ],
      },
      {
        id: "valve-dn80",
        name: "DN80 Trunnion Valve",
        detail: "Forged carbon steel with fire-safe stem",
        image: "/media/valve-dn80.png",
        href: "/en/products/valve-dn80",
        badge: "DN80",
        stepNumber: "02",
        specs: [{ label: "Standard", value: "API 6D" }],
      },
    ],
  };
}

let tmpRoot: string;

beforeEach(() => {
  tmpRoot = mkdtempSync(join(tmpdir(), "sf-exec04-"));
});

afterEach(() => {
  rmSync(tmpRoot, { recursive: true, force: true });
});

describe("EXEC-04: json-render 声明式安全原子组件树", () => {
  it("保持历史 9 字段 ForgedLayoutSchema 100% 向后兼容并用主题变量渲染", () => {
    const legacy = scanBlockAst(blockTemplate("figure", ["image", "name", "detail", "link"]), styleTemplate, "products");
    expect(LegacyForgedLayoutSchema.safeParse(legacy).success).toBe(true);
    expect(ForgedLayoutSchema.safeParse(legacy).success).toBe(true);
    expect(ForgedSectionSpecSchema.safeParse(legacy).success).toBe(true);
    expect(isLegacyForgedLayout(legacy)).toBe(true);
    expect(isForgedNodeTree(legacy)).toBe(false);
    expect(ForgedLayoutSchema.safeParse({ ...legacy, accent: "inherit" }).success).toBe(false);

    const data = verifiedBlockData(dossier, "products", "en");
    expect(data).toBeDefined();
    const section = ForgedSectionSchema.parse({
      id: randomUUID(),
      page: "about",
      layout: legacy,
      data,
    });

    const html = renderToStaticMarkup(React.createElement(ForgedSection, { section, locale: "en" }));
    expect(html).toContain(`data-sf-forged="${section.id}"`);
    expect(html).toContain('data-sf-forged-mode="legacy"');
    expect(html).toContain("var(--sf-bg");
    expect(html).toContain("var(--sf-surface");
    expect(html).toContain("var(--sf-ink");
    expect(html).toContain("var(--sf-border");
    expect(html).not.toContain("background-color:#ffffff");
    expect(html).toContain(data!.items[0].name);
  });

  it("支持全部 14 个原子组件原语并使用 --sf-* CSS 主题变量渲染", () => {
    expect(FORGED_ATOMIC_PRIMITIVES).toHaveLength(14);
    const tree = buildAll14PrimitivesTree();
    expect(isForgedNodeTree(tree)).toBe(true);
    expect(isLegacyForgedLayout(tree)).toBe(false);

    const stats = analyzeForgedNodeTree(tree.root);
    expect(stats.maxDepth).toBeLessThanOrEqual(FORGED_TREE_MAX_DEPTH);
    expect(stats.nodeCount).toBeLessThanOrEqual(FORGED_TREE_MAX_NODES);
    expect(stats.hasImageBinding).toBe(true);
    expect(new Set(stats.primitivesUsed)).toEqual(new Set(FORGED_ATOMIC_PRIMITIVES));

    const section = ForgedSectionSchema.parse({
      id: randomUUID(),
      page: "home",
      layout: tree,
      data: buildRichVerifiedData(),
    });

    const html = renderToStaticMarkup(
      React.createElement(ForgedSection, {
        section,
        locale: "en",
        linkPrefix: "/sites/demo",
        mediaPrefix: "/sites/demo",
      })
    );

    for (const primitive of FORGED_ATOMIC_PRIMITIVES) {
      expect(html, `应渲染原语 ${primitive}`).toContain(`data-sf-node="${primitive}"`);
    }
    for (const cssVar of [
      "--sf-bg",
      "--sf-surface",
      "--sf-ink",
      "--sf-muted",
      "--sf-accent",
      "--sf-border",
      "--sf-radius",
    ]) {
      expect(html, `渲染结果应使用语义变量 ${cssVar}`).toContain(cssVar);
    }
    expect(html).toContain('href="/sites/demo/en/products/valve-dn50"');
    expect(html).toContain('src="/sites/demo/media/valve-dn50.webp"');
    expect(html).toContain("CF8M / 316L");
    expect(html).toContain("PN40 bar");

    const zhHtml = renderToStaticMarkup(React.createElement(ForgedSection, { section, locale: "zh" }));
    expect(zhHtml).toContain("查看规格参数");
  });

  it("暗黑/暖调/浅色主题的语义变量组合均满足 WCAG AA 对比度且 Hosted 与 Eject 输出一致", async () => {
    const moods = [
      { surfaceMood: "clean-white", primaryColor: "#0F172A", accentColor: "#1D4ED8" },
      { surfaceMood: "warm-editorial", primaryColor: "#292524", accentColor: "#9A3412" },
      { surfaceMood: "dark-tech", primaryColor: "#0F172A", accentColor: "#3B82F6" },
    ] as const;

    for (const tokens of moods) {
      const resolved = resolveStorefrontTheme(tokens);
      const bg = resolved.style["--sf-canvas"];
      const surface = resolved.style["--sf-surface"];
      const ink = resolved.style["--sf-text"];
      const muted = resolved.style["--sf-muted"];
      expect(computeContrastRatio(ink, bg)).toBeGreaterThanOrEqual(4.5);
      expect(computeContrastRatio(ink, surface)).toBeGreaterThanOrEqual(4.5);
      expect(computeContrastRatio(muted, surface)).toBeGreaterThanOrEqual(4.5);
    }

    const id = randomUUID();
    const tree = defaultForgedNodeTreeTemplate("products");
    const template = await new IngestorEngine().buildTemplateBlueprint({
      baseTemplateId: "b2b-industrial-payload-v2",
    });
    const blueprint = {
      ...template,
      forgedSections: [{ id, page: "about" as const, layout: tree }],
    };
    const engine = new SiteGeneratorEngine();
    const siteDir = join(tmpRoot, "eject-site");
    const { site } = engine.materializeStandaloneSite({ dossier, blueprint, siteDir });

    const aboutPage = site.pages.find((p) => p.route === "/en/about");
    expect(aboutPage?.forgedSections).toHaveLength(1);
    const compiledSection = aboutPage!.forgedSections![0];

    const hostedHtml = renderToStaticMarkup(
      React.createElement(ForgedSection, { section: compiledSection, locale: "en" })
    );
    const ejectedSource = readFileSync(join(siteDir, "src/components/ForgedSection.tsx"), "utf8");
    const sharedSource = readFileSync("packages/storefront-ui/src/ForgedSection.tsx", "utf8");
    expect(ejectedSource).toBe(sharedSource);
    expect(sharedSource).not.toMatch(/from\s+["']antd["']|from\s+["']@siteforge\/contracts["']/);

    const ejectHtml = renderToStaticMarkup(
      React.createElement(ForgedSection, { section: compiledSection, locale: "en" })
    );
    expect(ejectHtml).toBe(hostedHtml);
    expect(hostedHtml).toContain(`data-sf-forged="${id}"`);
    expect(hostedHtml).toContain('data-sf-forged-mode="node-tree"');
  });

  it("严格校验嵌套深度边界：深度 == 6 通过，深度 > 6（含超深恶意载荷）拒绝", () => {
    const depth6Tree: ForgedNodeTree = {
      kind: "node-tree",
      binding: "products",
      root: {
        type: "Section", // 1
        children: [
          {
            type: "Container", // 2
            children: [
              {
                type: "Grid", // 3
                children: [
                  {
                    type: "Card", // 4
                    children: [
                      {
                        type: "Stack", // 5
                        children: [
                          { type: "Text", text: "$item.detail" }, // 6
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    };
    expect(analyzeForgedNodeTree(depth6Tree.root).maxDepth).toBe(6);
    expect(ForgedNodeTreeSchema.safeParse(depth6Tree).success).toBe(true);
    expect(() => validateForgedNodeTree(depth6Tree, "products")).not.toThrow();

    const depth7Tree = {
      kind: "node-tree",
      binding: "products",
      root: {
        type: "Section", // 1
        children: [
          {
            type: "Container", // 2
            children: [
              {
                type: "Grid", // 3
                children: [
                  {
                    type: "Card", // 4
                    children: [
                      {
                        type: "Stack", // 5
                        children: [
                          {
                            type: "Stack", // 6
                            children: [
                              { type: "Text", text: "$item.detail" }, // 7
                            ],
                          },
                        ],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    };
    expect(ForgedNodeTreeSchema.safeParse(depth7Tree).success).toBe(false);
    expect(() => validateForgedNodeTree(depth7Tree, "products")).toThrow(/深度超过上限/);

    // 构造 40 层深度载荷，确保迭代预扫描在不触发栈溢出的前提下立即拒绝
    let deepNode: Record<string, unknown> = { type: "Text", text: "$data.title" };
    for (let i = 0; i < 40; i += 1) {
      deepNode = { type: "Stack", children: [deepNode] };
    }
    expect(() =>
      validateForgedNodeTree(
        { kind: "node-tree", binding: "products", root: { type: "Section", children: [deepNode] } },
        "products"
      )
    ).toThrow(/深度超过上限/);
  });

  it("严格校验节点总数边界：节点数 == 80 通过，节点数 > 80 与嵌套 repeat 均拒绝", () => {
    const makeBadges = (count: number): ForgedNode[] =>
      Array.from({ length: count }, () => ({ type: "Badge" as const, text: "$data.title" as const }));

    const tree80 = {
      kind: "node-tree" as const,
      binding: "products" as const,
      root: {
        type: "Section" as const, // 1
        children: [
          {
            type: "Stack" as const, // 2
            children: makeBadges(78), // 2 + 78 = 80
          },
        ],
      },
    };
    expect(analyzeForgedNodeTree(tree80.root).nodeCount).toBe(80);
    expect(ForgedNodeTreeSchema.safeParse(tree80).success).toBe(true);
    expect(() => validateForgedNodeTree(tree80, "products")).not.toThrow();

    const tree81 = {
      kind: "node-tree",
      binding: "products",
      root: {
        type: "Section", // 1
        children: [
          {
            type: "Stack", // 2
            children: makeBadges(79), // 2 + 79 = 81
          },
        ],
      },
    };
    expect(ForgedNodeTreeSchema.safeParse(tree81).success).toBe(false);
    expect(() => validateForgedNodeTree(tree81, "products")).toThrow(/节点数超过上限/);

    const nestedRepeatTree = {
      kind: "node-tree",
      binding: "products",
      root: {
        type: "Section",
        children: [
          {
            type: "Grid",
            repeat: "$data.items",
            children: [
              {
                type: "Stack",
                repeat: "$data.items",
                children: [{ type: "Text", text: "$item.name" }],
              },
            ],
          },
        ],
      },
    };
    expect(ForgedNodeTreeSchema.safeParse(nestedRepeatTree).success).toBe(false);
    expect(() => validateForgedNodeTree(nestedRepeatTree, "products")).toThrow(/禁止嵌套重复/);
  });

  it("拦截 XSS、不安全链接、硬编码颜色、事件处理器、未核验字面量与任意表达式", () => {
    const wrap = (child: Record<string, unknown>) => ({
      kind: "node-tree",
      binding: "products",
      root: { type: "Section", children: [child] },
    });

    const invalidCandidates: Array<{ label: string; payload: unknown }> = [
      {
        label: "未核验自由文案",
        payload: wrap({ type: "Heading", text: "ISO 9001 Guaranteed Best Factory" }),
      },
      {
        label: "脚本标签注入",
        payload: wrap({ type: "Text", text: "<script>alert(1)</script>" }),
      },
      {
        label: "模板表达式注入",
        payload: wrap({ type: "Text", text: "${process.env.SITEFORGE_AUTH_SECRET}" }),
      },
      {
        label: "方法调用表达式",
        payload: wrap({ type: "Heading", text: "$item.name.toUpperCase()" }),
      },
      {
        label: "javascript 协议链接",
        payload: wrap({ type: "SafeLink", href: "javascript:alert(1)" }),
      },
      {
        label: "data 协议链接",
        payload: wrap({ type: "SafeLink", href: "data:text/html,<script>alert(1)</script>" }),
      },
      {
        label: "外部域名链接",
        payload: wrap({ type: "SafeLink", href: "https://evil.example/phish" }),
      },
      {
        label: "协议相对外链",
        payload: wrap({ type: "SafeLink", href: "//evil.example/phish" }),
      },
      {
        label: "路径穿越链接",
        payload: wrap({ type: "SafeLink", href: "/en/../../etc/passwd" }),
      },
      {
        label: "事件处理器属性",
        payload: wrap({ type: "Card", onClick: "alert(1)", children: [{ type: "Text", text: "$data.title" }] }),
      },
      {
        label: "dangerouslySetInnerHTML 属性",
        payload: wrap({
          type: "Text",
          text: "$data.title",
          dangerouslySetInnerHTML: { __html: "<img src=x onerror=alert(1)>" },
        }),
      },
      {
        label: "内联 style 注入",
        payload: wrap({
          type: "Card",
          style: { background: "#ffffff" },
          children: [{ type: "Text", text: "$data.title" }],
        }),
      },
      {
        label: "硬编码色值 token",
        payload: {
          kind: "node-tree",
          binding: "products",
          root: {
            type: "Section",
            surface: "#ffffff",
            children: [{ type: "Text", text: "$data.title" }],
          },
        },
      },
      {
        label: "未知原语 Script",
        payload: wrap({ type: "Script", src: "/evil.js" }),
      },
      {
        label: "外部媒体地址",
        payload: wrap({ type: "MediaBox", src: "https://evil.example/pixel.png" }),
      },
    ];

    for (const { label, payload } of invalidCandidates) {
      expect(ForgedNodeTreeSchema.safeParse(payload).success, `契约应拒绝：${label}`).toBe(false);
      expect(() => validateForgedNodeTree(payload, "products"), `校验器应拒绝：${label}`).toThrow();
    }

    // 合法站内路由 SafeLink 应通过校验
    for (const safeHref of ["$item.href", "$data.ctaHref", "$route.contact", "/en/contact", "#rfq"]) {
      expect(
        ForgedNodeTreeSchema.safeParse(wrap({ type: "SafeLink", href: safeHref })).success,
        `应放行合法链接 ${safeHref}`
      ).toBe(true);
    }

    // 渲染层纵深防御：即使绕过 Zod 直接传入篡改数据，也绝不输出不安全链接或图床
    const tamperedSection: SectionContent = {
      id: randomUUID(),
      layout: {
        kind: "node-tree",
        binding: "products",
        root: {
          type: "Section",
          children: [
            { type: "SafeLink", href: "javascript:alert(1)" },
            { type: "MediaBox", src: "$item.image" },
          ],
        },
      },
      data: {
        title: "Safe Title",
        items: [
          {
            id: "x",
            name: "Item",
            detail: "Detail",
            image: "/media/../secret.png",
            href: "javascript:alert(1)",
          },
        ],
      },
    };
    const safeHtml = renderToStaticMarkup(
      React.createElement(ForgedSection, { section: tamperedSection, locale: "en" })
    );
    expect(safeHtml).not.toContain("javascript:");
    expect(safeHtml).not.toContain("<a ");
    expect(safeHtml).not.toContain("<img ");
  });

  it("Block-Forge 单轮 JSON 校验与双版本证据防篡改正常工作（零虚拟 TSX 编译）", () => {
    const data = buildRichVerifiedData();
    const specRequest = buildBlockForgeSpecRequest(
      { brief: "以双栏和规格矩阵突出工业阀门参数", binding: "products" },
      data
    );
    expect(specRequest.jsonSchema).toEqual(FORGED_NODE_TREE_JSON_SCHEMA);
    expect(specRequest.jsonSchema.properties).not.toHaveProperty("tsx");
    expect(specRequest.prompt).toContain("ForgedNodeTree");
    expect(specRequest.prompt).toContain("SpecPairs");
    expect(specRequest.prompt).toContain("TimelineStep");

    const tree = buildAll14PrimitivesTree();
    const fencedJson = "```json\n" + JSON.stringify(tree) + "\n```";
    const parsed = forgeSinglePassNodeTree(fencedJson, "products");
    expect(parsed).toEqual(tree);

    expect(() => parseForgedNodeTreeJson(JSON.stringify(tree), "cases")).toThrow(/区块类型不匹配/);
    expect(() => forgeSinglePassNodeTree("{not-json", "products")).toThrow(/不是合法 JSON/);

    // 验收目录防篡改检查：新版 tree.json 证据目录
    const id = randomUUID();
    const v2Dir = join(tmpRoot, "v2-evidence");
    mkdirSync(v2Dir, { recursive: true });
    writeFileSync(join(v2Dir, "tree.json"), JSON.stringify(tree, null, 2));
    writeFileSync(join(v2Dir, "0.jpg"), "desktop-shot");
    writeFileSync(join(v2Dir, "1.jpg"), "mobile-shot");
    const reviewRecord = {
      id,
      page: "home" as const,
      binding: "products" as const,
      score: 92,
      layout: tree,
      rounds: 1,
      issues: [] as string[],
      state: "pending" as const,
    };
    writeFileSync(join(v2Dir, "review.json"), JSON.stringify(reviewRecord));
    const hash = fileSetHash(
      ["tree.json", "0.jpg", "1.jpg", "review.json"].map((name) => join(v2Dir, name))
    );
    const verified = verifyBlockEvidenceDir(v2Dir, { ...reviewRecord, evidence_hash: hash });
    expect(verified).toEqual(tree);

    // 篡改 tree.json 应触发 409 拒绝
    writeFileSync(join(v2Dir, "tree.json"), JSON.stringify(defaultForgedNodeTreeTemplate("products")));
    expect(() => verifyBlockEvidenceDir(v2Dir, { ...reviewRecord, evidence_hash: hash })).toThrow(
      /证据已变化/
    );

    // 向后兼容历史 v1 CustomBlock.tsx + CustomBlock.module.css 证据目录
    const v1Dir = join(tmpRoot, "v1-evidence");
    mkdirSync(v1Dir, { recursive: true });
    const tsx = blockTemplate("article", ["name", "detail", "link"]);
    const legacyLayout = scanBlockAst(tsx, styleTemplate, "products");
    writeFileSync(join(v1Dir, "CustomBlock.tsx"), tsx);
    writeFileSync(join(v1Dir, "CustomBlock.module.css"), styleTemplate);
    writeFileSync(join(v1Dir, "0.jpg"), "desktop-shot");
    writeFileSync(join(v1Dir, "1.jpg"), "mobile-shot");
    const legacyReview = {
      id,
      page: "about" as const,
      binding: "products" as const,
      score: 90,
      layout: legacyLayout,
      rounds: 1,
      issues: [] as string[],
      state: "pending" as const,
    };
    writeFileSync(join(v1Dir, "review.json"), JSON.stringify(legacyReview));
    const v1Hash = fileSetHash(
      ["CustomBlock.tsx", "CustomBlock.module.css", "0.jpg", "1.jpg", "review.json"].map((name) =>
        join(v1Dir, name)
      )
    );
    const verifiedLegacy = verifyBlockEvidenceDir(v1Dir, {
      ...legacyReview,
      evidence_hash: v1Hash,
    });
    expect(verifiedLegacy).toEqual(legacyLayout);
  });

  it("隔离渲染脚手架 block-harness.tsx 可直接渲染 ForgedNodeTree 清单", () => {
    const manifestPath = join(tmpRoot, "section.json");
    const htmlPath = join(tmpRoot, "index.html");
    const section = ForgedSectionSchema.parse({
      id: randomUUID(),
      page: "home",
      layout: buildAll14PrimitivesTree(),
      data: buildRichVerifiedData(),
    });
    writeFileSync(manifestPath, JSON.stringify(section));
    execFileSync(
      process.execPath,
      ["--import", "tsx", "apps/platform/scripts/block-harness.tsx", manifestPath, htmlPath, "en"],
      { timeout: 30_000, windowsHide: true }
    );
    const html = readFileSync(htmlPath, "utf8");
    expect(html).toContain(`data-sf-forged="${section.id}"`);
    expect(html).toContain('data-sf-forged-mode="node-tree"');
    expect(html).toContain("var(--sf-surface");
    expect(html).not.toContain("<script");
  }, 30_000);
});
