/**
 * @file EXEC-08 路线 B 共享依赖池 Tailwind v4 + 原生 TS AST 秒级直改 + 双模构建沙箱单测
 * @description 覆盖共享依赖池 Junction/symlink 挂载与降级、Tailwind v4 `@theme` + `postcss.config.mjs` 锁定、
 * 原生 TS Compiler API 0-Token 文案/实拍图/className 直改与越界拦截、双模 ForgeSandboxRunner 完整性回滚/环境清洗/超时强杀/Docker 参数，
 * 以及 `/api/admin/sites/[slug]/forge-edit` fastpath 模式的严格 RBAC 边界。
 */
import { randomUUID } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { NextRequest } from "next/server";
import ts from "typescript";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EnterpriseDossierSchema, type EnterpriseDossier } from "@siteforge/contracts";
import {
  FORGE_LOCKS_FILE,
  FORGE_POSTCSS_CONFIG_FILE,
  buildForgeTailwindGlobalsCss,
  materializeForgeScaffold,
  mountForgeSharedNodeModules,
  prepareForgeBaseDepsPool,
  validateForgeDiffAgainstLocks,
  verifyForgeLocks,
} from "../packages/generator/src/forge-scaffold";
import {
  ForgeSitePlanSchema,
  buildRound1Prompt,
  buildRound2Prompt,
} from "../packages/generator/src/code-forge";
import { resolveTenantWorkspacePaths } from "../packages/generator/src/workspace-layout";
import {
  buildDockerSandboxArgs,
  resolveSandboxMode,
  runForgeSandboxedBuild,
  sanitizeSandboxEnv,
  verifyForgeLockIntegrity,
} from "../packages/adapters/src/forge-sandbox-runner";
import {
  ForgeFastpathError,
  applyForgeAstFastpathEdit,
  parseForgeSourceLocator,
} from "../apps/platform/src/lib/forge-ast-fastpath";
import {
  authenticateAccount,
  createTenantSubAccount,
} from "../apps/platform/src/lib/admin-auth";
import { POST as postForgeEdit } from "../apps/platform/src/app/api/admin/sites/[slug]/forge-edit/route";

const tempDirs: string[] = [];

/** 创建测试临时目录并登记自动清理。 */
function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) {
      try {
        rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
      } catch {
        // Windows 下句柄释放可能有极短延迟，忽略清理告警。
      }
    }
  }
});

/** 构造带已核验实拍图白名单的最小合法企业档案。 */
function makeSampleDossier(tenantId = "exec08-valve"): EnterpriseDossier {
  return EnterpriseDossierSchema.parse({
    tenantId,
    industry: "industrial",
    subVertical: "valve-fluid",
    brandName: { en: "Apex Flow Valves", zh: "艾派克流体阀门" },
    legalName: "Apex Flow Valves Co., Ltd.",
    foundedYear: 2012,
    locales: ["en", "zh"],
    defaultLocale: "en",
    domain: `https://${tenantId}.example.com`,
    customHostnames: [],
    heroMedia: {
      path: "/media/hero-factory.webp",
      alt: { en: "Apex valve factory floor", zh: "艾派克阀门工厂" },
      width: 1600,
      height: 900,
      isHero: true,
      provenance: "original",
      verifiedSource: "brochure.pdf#p1",
    },
    factoryMedia: [
      {
        path: "/media/cnc-line.jpg",
        alt: { en: "CNC machining line", zh: "数控加工产线" },
        width: 1400,
        height: 900,
        provenance: "original",
        verifiedSource: "brochure.pdf#p2",
      },
    ],
    companyProfile: {
      summary: {
        en: "API 6D industrial ball valve manufacturer serving global energy pipelines.",
        zh: "专注 API 6D 工业球阀制造的源头工厂。",
      },
      verifiedSource: "profile.pdf#p1",
    },
    contact: {
      email: "sales@exec08-valve.example.com",
      phone: "+86-574-8888-2026",
      addresses: [
        {
          label: "HQ",
          countryCode: "CN",
          fullAddress: { en: "No. 88 Valve Park, Ningbo", zh: "中国宁波阀门产业园 88 号" },
        },
      ],
    },
    trustSignals: {
      certifications: ["ISO 9001:2015", "API 6D"],
      clientRegions: ["Germany", "UAE"],
      factoryMetrics: [
        {
          key: "capacity",
          label: { en: "Annual Output", zh: "年产能" },
          value: "120,000",
          unit: "Sets",
          verifiedSource: "profile.pdf#p3",
        },
      ],
    },
    categories: [
      { slug: "ball-valves", names: { en: "Ball Valves", zh: "工业球阀" } },
    ],
    products: [
      {
        slug: "trunnion-valve-dn150",
        sku: "AFV-150",
        categorySlug: "ball-valves",
        names: { en: "Trunnion Ball Valve DN150", zh: "固定式球阀 DN150" },
        summaries: { en: "Forged Class 600 ball valve.", zh: "锻钢 600 磅固定球阀。" },
        specs: [
          {
            key: "size",
            label: { en: "Nominal Size", zh: "公称口径" },
            value: "DN150",
            verifiedSource: "catalog.pdf#p4",
          },
        ],
        applications: ["Oil & Gas Pipelines"],
        mediaAssets: [
          {
            path: "/media/valve-dn150.webp",
            alt: { en: "DN150 Ball Valve", zh: "DN150 球阀实拍" },
            width: 1200,
            height: 900,
            isHero: true,
            provenance: "original",
            verifiedSource: "catalog.pdf#p4",
          },
          {
            path: "/media/valve-dn150-alt.png",
            alt: { en: "DN150 Side View", zh: "DN150 侧面实拍" },
            width: 1200,
            height: 900,
            provenance: "derived-faithful",
            verifiedSource: "catalog.pdf#p5",
          },
        ],
        faqs: [],
      },
    ],
  });
}

/** 构造最小合法 ForgeSitePlan 用于测试提示词切换。 */
function makeMinimalPlan() {
  return ForgeSitePlanSchema.parse({
    brandPositioning: { en: "Industrial Valve OEM", zh: "工业阀门制造" },
    heroHeadline: { en: "API 6D Forged Ball Valves", zh: "API 6D 锻钢工业球阀" },
    heroSubheadline: { en: "Direct factory supply.", zh: "源头工厂直供。" },
    designSystem: {
      aesthetic: "industrial precision",
      primaryHex: "#102C3C",
      accentHex: "#C13922",
      singleAccentHex: "#C13922",
      surfaceHex: "#FFFFFF",
      canvasHex: "#F1F4F5",
      inkHex: "#102C3C",
      headingStyle: "compact sans",
    },
    navigation: [
      { key: "home", label: { en: "Home", zh: "首页" }, hrefSuffix: "", children: [] },
      { key: "products", label: { en: "Products", zh: "产品" }, hrefSuffix: "/categories/ball-valves", children: [] },
      { key: "about", label: { en: "About", zh: "关于" }, hrefSuffix: "/about", children: [] },
      { key: "contact", label: { en: "Contact", zh: "联系" }, hrefSuffix: "/contact", children: [] },
    ],
    customPages: [
      {
        slug: "quality-testing",
        title: { en: "Quality & Testing", zh: "质量与检测" },
        subtitle: { en: "Hydrostatic and fire-safe verification.", zh: "静水压与防火检测。" },
        sections: ["hydrostatic", "certifications"],
      },
    ],
    homeSections: ["hero", "products", "scenarios", "factory", "inquiry"],
  });
}

/** 构造含静态文案、图片与样式类名的 TSX 组件样例。 */
const SAMPLE_HERO_TSX = [
  'import React from "react";',
  "",
  "export function HeroBanner() {",
  "  return (",
  '    <section data-sf-section="hero-banner" className="bg-brand-primary text-white py-16">',
  '      <h1 className="text-4xl font-bold">API 6D Industrial Valves</h1>',
  '      <p className="text-base text-slate-200">Direct factory engineering for pipelines.</p>',
  '      <img src="/media/hero-factory.webp" alt="Factory floor" className="w-full object-cover" />',
  '      <button type="button" className="px-6 py-3 bg-brand-accent">Request Technical Quote</button>',
  "    </section>",
  "  );",
  "}",
  "",
].join("\n");

/** 构造供接口 RBAC 测试使用的最小 NextRequest 替身。 */
function makeAdminRequest(url: string, token: string | undefined, body: unknown): NextRequest {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (token) headers.authorization = `Bearer ${token}`;
  return new Request(url, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
  }) as unknown as NextRequest;
}

describe("EXEC-08 · 共享依赖池与 Tailwind v4 @theme 脚手架", () => {
  it("共享依赖池初始化锁定清单，未预热时优雅降级，预热后通过 Windows Junction / Linux symlink 零复制挂载", () => {
    const workspaceRoot = makeTempDir("sf-exec08-pool-");
    const siteDir = join(workspaceRoot, "workspaces", "demo", "site");
    mkdirSync(siteDir, { recursive: true });

    // 1. 准备依赖池并核验锁定依赖版本
    const pool = prepareForgeBaseDepsPool(workspaceRoot);
    expect(pool.ready).toBe(false);
    expect(pool.hasTailwindV4).toBe(false);
    expect(existsSync(join(pool.poolDir, "package.json"))).toBe(true);
    const poolPkg = JSON.parse(readFileSync(join(pool.poolDir, "package.json"), "utf8")) as {
      dependencies: Record<string, string>;
    };
    expect(poolPkg.dependencies.tailwindcss).toBe("^4");
    expect(poolPkg.dependencies["@tailwindcss/postcss"]).toBe("^4");
    expect(poolPkg.dependencies["lucide-react"]).toBeDefined();
    expect(poolPkg.dependencies.next).toBe("16.3.0");
    expect(poolPkg.dependencies.react).toBe("19.2.6");
    expect(readFileSync(join(pool.poolDir, ".npmrc"), "utf8")).toContain("ignore-scripts=true");

    // 2. 池未预热时必须优雅降级，绝不抛错
    const unwarmed = mountForgeSharedNodeModules({
      workspaceRoot,
      siteDir,
      requireTailwindV4: true,
    });
    expect(unwarmed.mounted).toBe(false);
    expect(unwarmed.method).toBe("fallback-unwarmed");

    // 3. 模拟预热共享池 node_modules，验证 Windows Junction / Linux symlink 挂载
    for (const pkg of ["next", "react", "react-dom", "tailwindcss", "@tailwindcss/postcss", "lucide-react"]) {
      const dir = join(pool.nodeModulesDir, ...pkg.split("/"));
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "package.json"), JSON.stringify({ name: pkg, version: "1.0.0" }), "utf8");
    }

    const mounted = mountForgeSharedNodeModules({
      workspaceRoot,
      siteDir,
      requireTailwindV4: true,
    });
    expect(mounted.mounted).toBe(true);
    expect(mounted.method).toBe(process.platform === "win32" ? "junction" : "symlink");
    expect(lstatSync(mounted.targetNodeModules).isSymbolicLink()).toBe(true);
    expect(existsSync(join(mounted.targetNodeModules, "tailwindcss", "package.json"))).toBe(true);
    expect(existsSync(join(mounted.targetNodeModules, "lucide-react", "package.json"))).toBe(true);

    // 4. 重复挂载幂等返回 already-present
    const second = mountForgeSharedNodeModules({
      workspaceRoot,
      siteDir,
      requireTailwindV4: true,
    });
    expect(second.mounted).toBe(true);
    expect(second.method).toBe("already-present");

    // 显式清理 junction，避免跨平台目录删除异常
    rmSync(mounted.targetNodeModules, { force: true });
  });

  it("启用 Tailwind v4 模式时生成 @import/@theme globals.css 与锁定 postcss.config.mjs，并保持零外链字体与提示词联动", () => {
    const workspaceRoot = makeTempDir("sf-exec08-tw4-");
    const dossier = makeSampleDossier("tw4-demo");
    const siteDir = join(workspaceRoot, "workspaces", "tw4-demo", "site");

    const scaffold = materializeForgeScaffold({
      siteDir,
      dossier,
      tailwindV4: true,
      workspaceRoot,
      themeTokens: {
        primaryHex: "#0B1120",
        accentHex: "#1D4ED8",
        surfaceHex: "#FFFFFF",
        canvasHex: "#F4F6FA",
      },
    });

    expect(scaffold.tailwindV4Enabled).toBe(true);
    expect(scaffold.lockedFiles).toContain(FORGE_POSTCSS_CONFIG_FILE);
    expect(existsSync(join(siteDir, FORGE_POSTCSS_CONFIG_FILE))).toBe(true);
    expect(readFileSync(join(siteDir, FORGE_POSTCSS_CONFIG_FILE), "utf8")).toContain("@tailwindcss/postcss");

    const pkg = JSON.parse(readFileSync(join(siteDir, "package.json"), "utf8")) as {
      dependencies: Record<string, string>;
    };
    expect(pkg.dependencies.tailwindcss).toBe("^4");
    expect(pkg.dependencies["@tailwindcss/postcss"]).toBe("^4");
    expect(pkg.dependencies["lucide-react"]).toBeDefined();

    const globalsCss = readFileSync(join(siteDir, "src", "app", "globals.css"), "utf8");
    expect(globalsCss).toContain('@import "tailwindcss";');
    expect(globalsCss).toContain("@theme {");
    expect(globalsCss).toContain("--color-brand-primary: #0B1120;");
    expect(globalsCss).toContain("--color-brand-accent: #1D4ED8;");
    expect(globalsCss).not.toMatch(/fonts\.googleapis\.com|@tailwind\s+base/i);

    // 校验 forge-locks.json 与 verifyForgeLockIntegrity 双重一致
    expect(verifyForgeLocks(siteDir).ok).toBe(true);
    expect(verifyForgeLockIntegrity(siteDir).ok).toBe(true);
    expect(validateForgeDiffAgainstLocks([FORGE_POSTCSS_CONFIG_FILE]).ok).toBe(false);

    // 校验 Tailwind v4 提示词开启 @theme 与 lucide-react，同时禁止外网字体 CDN
    const plan = makeMinimalPlan();
    const r1 = buildRound1Prompt(dossier, plan, { siteDir, tailwindV4: true });
    const r2 = buildRound2Prompt(dossier, plan, { siteDir, tailwindV4: true });
    expect(r1).toContain('@import "tailwindcss";');
    expect(r1).toContain("@theme");
    expect(r1).toContain("lucide-react");
    expect(r1).toContain(FORGE_POSTCSS_CONFIG_FILE);
    expect(r1).toContain("外部字体 CDN");
    expect(r2).toContain("@theme");
    expect(r2).toContain("lucide-react");
    expect(r2).toContain(FORGE_POSTCSS_CONFIG_FILE);

    // 验证 CSS 令牌注入清洗（分号/大括号被安全回退）
    const sanitizedCss = buildForgeTailwindGlobalsCss({ primaryHex: "#111111; } body { display: none" });
    expect(sanitizedCss).not.toContain("display: none");
  });
});

describe("EXEC-08 · 原生 TypeScript AST 0-Token 秒级直改（forge-ast-fastpath）", () => {
  it("支持基于 data-sf-source 的 JSX 文案替换、已核验 /media/... 换图与 className 令牌更新，保持 0 语法错误且保留 .next 缓存", () => {
    const root = makeTempDir("sf-exec08-ast-");
    const dossier = makeSampleDossier("ast-demo");
    const siteDir = join(root, "site");
    materializeForgeScaffold({ siteDir, dossier });

    const heroFile = join(siteDir, "src", "components", "HeroBanner.tsx");
    mkdirSync(join(siteDir, "src", "components"), { recursive: true });
    writeFileSync(heroFile, SAMPLE_HERO_TSX, "utf8");

    // 预置 .next 增量构建缓存哨兵，验证 AST 直改绝不清空 .next
    const nextCacheSentinel = join(siteDir, ".next", "cache", "webpack", "sentinel.txt");
    mkdirSync(join(siteDir, ".next", "cache", "webpack"), { recursive: true });
    writeFileSync(nextCacheSentinel, "keep-incremental-cache", "utf8");

    // 验证 locator 解析
    expect(parseForgeSourceLocator("src/components/HeroBanner.tsx:6:7")).toEqual({
      filePath: "src/components/HeroBanner.tsx",
      line: 6,
      column: 7,
    });

    // 1. JSX 文本直改（含特殊字符 < 与 {} 时自动安全编码为表达式字面量，不破坏 TSX）
    const textRes = applyForgeAstFastpathEdit({
      siteDir,
      sourceLocator: "src/components/HeroBanner.tsx:6:7",
      operation: {
        kind: "text",
        newText: "Forged Class 900 <API 6D> Valves {2026}",
        expectedOldText: "API 6D Industrial Valves",
      },
    });
    expect(textRes.ok).toBe(true);
    expect(textRes.written).toBe(true);
    expect(textRes.syntaxDiagnosticsCount).toBe(0);
    expect(textRes.nextCachePreserved).toBe(true);
    expect(textRes.before).toBe("API 6D Industrial Valves");
    expect(textRes.after).toBe("Forged Class 900 <API 6D> Valves {2026}");

    // 2. 已核验 /media/... 图片 src + 含双引号的 alt 直改（验证 JSX 属性转义零语法错误）
    const imgRes = applyForgeAstFastpathEdit({
      siteDir,
      sourceLocator: "src/components/HeroBanner.tsx:8:7",
      operation: {
        kind: "image-src",
        newSrc: "/media/valve-dn150.webp",
        newAlt: '6" Verified DN150 valve photo',
      },
    });
    expect(imgRes.ok).toBe(true);
    expect(imgRes.before).toBe("/media/hero-factory.webp");
    expect(imgRes.after).toBe("/media/valve-dn150.webp");
    expect(imgRes.syntaxDiagnosticsCount).toBe(0);

    // 3. className 追加与移除更新
    const clsAppend = applyForgeAstFastpathEdit({
      siteDir,
      sourceLocator: "src/components/HeroBanner.tsx:9:7",
      operation: {
        kind: "class-name",
        newClassName: "rounded-sm font-semibold",
        mode: "append",
      },
    });
    expect(clsAppend.after).toBe("px-6 py-3 bg-brand-accent rounded-sm font-semibold");

    const clsRemove = applyForgeAstFastpathEdit({
      siteDir,
      sourceLocator: "src/components/HeroBanner.tsx:9:7",
      operation: {
        kind: "class-name",
        newClassName: "rounded-sm",
        mode: "remove",
      },
    });
    expect(clsRemove.after).toBe("px-6 py-3 bg-brand-accent font-semibold");

    // 最终磁盘文件通过 TS Compiler 零语法诊断校验，且 .next 缓存原封不动
    const finalSource = readFileSync(heroFile, "utf8");
    expect(finalSource).toContain('src="/media/valve-dn150.webp"');
    expect(finalSource).toContain('alt={"6\\" Verified DN150 valve photo"}');
    const check = ts.transpileModule(finalSource, {
      fileName: heroFile,
      reportDiagnostics: true,
      compilerOptions: { jsx: ts.JsxEmit.Preserve, target: ts.ScriptTarget.ES2022 },
    });
    expect(check.diagnostics ?? []).toHaveLength(0);
    expect(readFileSync(nextCacheSentinel, "utf8")).toBe("keep-incremental-cache");
  });

  it("严格拦截外部 https:// 图片、未核验 /media 路径、锁定底座文件、src/ 外路径与路径穿越", () => {
    const root = makeTempDir("sf-exec08-ast-sec-");
    const dossier = makeSampleDossier("ast-sec");
    const siteDir = join(root, "site");
    materializeForgeScaffold({ siteDir, dossier, tailwindV4: true });

    const heroFile = join(siteDir, "src", "components", "HeroBanner.tsx");
    mkdirSync(join(siteDir, "src", "components"), { recursive: true });
    writeFileSync(heroFile, SAMPLE_HERO_TSX, "utf8");

    // 1. 外部 https:// 图片 -> 拦截
    expect(() =>
      applyForgeAstFastpathEdit({
        siteDir,
        sourceLocator: "src/components/HeroBanner.tsx:8:7",
        operation: { kind: "image-src", newSrc: "https://images.unsplash.com/photo-evil.jpg" },
      })
    ).toThrow(ForgeFastpathError);

    // 2. data: / javascript: / .svg / 不在白名单的 /media/fake.jpg -> 拦截
    for (const badSrc of [
      "data:image/png;base64,iVBOR",
      "javascript:alert(1)",
      "/media/vector.svg",
      "/media/unverified-hallucination.jpg",
      "/media/../secret.jpg",
    ]) {
      expect(() =>
        applyForgeAstFastpathEdit({
          siteDir,
          sourceLocator: "src/components/HeroBanner.tsx:8:7",
          operation: { kind: "image-src", newSrc: badSrc },
        })
      ).toThrow(ForgeFastpathError);
    }

    // 3. 锁定底座文件、配置与路径穿越 -> 全部拦截
    for (const forbiddenPath of [
      "src/lib/dossier.ts",
      "src/data/dossier.json",
      "src/app/api/inquiries/route.ts",
      "package.json",
      "postcss.config.mjs",
      "forge-locks.json",
      "../outside.tsx",
      "src/components/../../package.json",
    ]) {
      expect(() =>
        applyForgeAstFastpathEdit({
          siteDir,
          filePath: forbiddenPath,
          line: 1,
          operation: { kind: "text", newText: "pwned" },
        })
      ).toThrow(ForgeFastpathError);
    }

    // 4. className 引号/标签注入 -> 拦截
    expect(() =>
      applyForgeAstFastpathEdit({
        siteDir,
        sourceLocator: "src/components/HeroBanner.tsx:9:7",
        operation: { kind: "class-name", newClassName: 'btn" onClick="alert(1)' },
      })
    ).toThrow(ForgeFastpathError);

    // 原文件未被任何失败请求改动
    expect(readFileSync(heroFile, "utf8")).toBe(SAMPLE_HERO_TSX);
  });
});

describe("EXEC-08 · 双模构建沙箱 ForgeSandboxRunner", () => {
  it("verifyForgeLockIntegrity 拦截篡改的 package.json / postcss.config.mjs / forge-locks.json 与缺失文件", () => {
    const root = makeTempDir("sf-exec08-lock-");
    const dossier = makeSampleDossier("lock-check");
    const siteDir = join(root, "site");
    materializeForgeScaffold({ siteDir, dossier, tailwindV4: true });

    const clean = verifyForgeLockIntegrity(siteDir);
    expect(clean.ok).toBe(true);
    expect(clean.checkedCount).toBeGreaterThanOrEqual(12);

    // 篡改 postcss.config.mjs -> 捕获
    const postcssPath = join(siteDir, FORGE_POSTCSS_CONFIG_FILE);
    const origPostcss = readFileSync(postcssPath, "utf8");
    writeFileSync(postcssPath, "export default { plugins: {} };\n", "utf8");
    const tamperedPostcss = verifyForgeLockIntegrity(siteDir);
    expect(tamperedPostcss.ok).toBe(false);
    expect(tamperedPostcss.tampered).toContain(FORGE_POSTCSS_CONFIG_FILE);
    writeFileSync(postcssPath, origPostcss, "utf8");

    // 篡改 package.json -> 捕获
    const pkgPath = join(siteDir, "package.json");
    const origPkg = readFileSync(pkgPath, "utf8");
    writeFileSync(pkgPath, origPkg.replace("16.3.0", "99.0.0"), "utf8");
    const tamperedPkg = verifyForgeLockIntegrity(siteDir);
    expect(tamperedPkg.ok).toBe(false);
    expect(tamperedPkg.tampered).toContain("package.json");
    writeFileSync(pkgPath, origPkg, "utf8");

    // 删除锁定文件 -> missing 捕获
    rmSync(postcssPath);
    const missingCheck = verifyForgeLockIntegrity(siteDir);
    expect(missingCheck.ok).toBe(false);
    expect(missingCheck.missing).toContain(FORGE_POSTCSS_CONFIG_FILE);
    writeFileSync(postcssPath, origPostcss, "utf8");

    // 损坏 forge-locks.json -> 捕获
    writeFileSync(join(siteDir, FORGE_LOCKS_FILE), "{bad json", "utf8");
    const brokenManifest = verifyForgeLockIntegrity(siteDir);
    expect(brokenManifest.ok).toBe(false);
    expect(brokenManifest.tampered).toContain(FORGE_LOCKS_FILE);
  });

  it("sanitizeSandboxEnv 剥离全部敏感凭据并强制锁定 npm_config_ignore_scripts=true", () => {
    const dirtyEnv: NodeJS.ProcessEnv = {
      PATH: "/usr/bin",
      HOME: "/home/dev",
      SITEFORGE_AUTH_SECRET: "super-secret-hmac",
      SITEFORGE_DATABASE_URL: "postgres://user:pass@localhost/db",
      SITEFORGE_REDIS_URL: "redis://:secret@localhost:6379",
      SMTP_PASS: "smtp-password-123",
      SMTP_HOST: "smtp.example.com",
      OPENAI_API_KEY: "sk-live-openai",
      GEMINI_API_KEY: "AIza-secret",
      FIRECRAWL_API_KEY: "fc-secret",
      AWS_SECRET_ACCESS_KEY: "aws-secret",
      GITHUB_TOKEN: "ghp_secret",
      CUSTOM_ACCESS_TOKEN: "tok_secret",
      npm_config_ignore_scripts: "false",
    };

    const clean = sanitizeSandboxEnv(dirtyEnv, {
      BUILD_TARGET: "static",
      SITEFORGE_FORGE_PREVIEW: "1",
      SITEFORGE_AUTH_SECRET: "attempt-reinject",
      SMTP_PASS: "attempt-reinject-2",
      npm_config_ignore_scripts: "false",
    });

    expect(clean.PATH).toBe("/usr/bin");
    expect(clean.BUILD_TARGET).toBe("static");
    expect(clean.SITEFORGE_FORGE_PREVIEW).toBe("1");
    expect(clean.npm_config_ignore_scripts).toBe("true");
    expect(clean.NPM_CONFIG_IGNORE_SCRIPTS).toBe("true");
    expect(clean.NODE_ENV).toBe("production");
    expect(clean.NEXT_TELEMETRY_DISABLED).toBe("1");

    for (const secretKey of [
      "SITEFORGE_AUTH_SECRET",
      "SITEFORGE_DATABASE_URL",
      "SITEFORGE_REDIS_URL",
      "SMTP_PASS",
      "SMTP_HOST",
      "OPENAI_API_KEY",
      "GEMINI_API_KEY",
      "FIRECRAWL_API_KEY",
      "AWS_SECRET_ACCESS_KEY",
      "GITHUB_TOKEN",
      "CUSTOM_ACCESS_TOKEN",
    ]) {
      expect(clean[secretKey]).toBeUndefined();
    }
  });

  it("buildDockerSandboxArgs 强制无网、防提权、只读根文件系统、资源上限与零宿主机凭据泄露", () => {
    vi.stubEnv("SITEFORGE_AUTH_SECRET", "host-secret-must-not-leak");
    vi.stubEnv("SMTP_PASS", "host-smtp-pass-must-not-leak");
    vi.stubEnv("OPENAI_API_KEY", "sk-host-key-must-not-leak");

    expect(resolveSandboxMode(undefined, { SITEFORGE_SANDBOX_MODE: "docker" })).toBe("docker");
    expect(resolveSandboxMode(undefined, {})).toBe("local");

    const args = buildDockerSandboxArgs({
      siteDir: join(tmpdir(), "sf-docker-site"),
      command: "node",
      args: ["scripts/build-target.mjs", "static"],
      env: {
        BUILD_TARGET: "static",
        SITEFORGE_AUTH_SECRET: "injected-secret",
        SMTP_PASS: "injected-pass",
      },
    });

    expect(args).toContain("--network=none");
    expect(args).toContain("--cpus=2");
    expect(args).toContain("--memory=4g");
    expect(args).toContain("--security-opt=no-new-privileges");
    expect(args).toContain("--cap-drop=ALL");
    expect(args).toContain("--read-only");
    expect(args).toContain("--tmpfs");
    expect(args).toContain("-w");
    expect(args).toContain("/workspace");
    expect(args).toContain("npm_config_ignore_scripts=true");
    expect(args).toContain("BUILD_TARGET=static");

    const joined = args.join(" ");
    expect(joined).not.toContain("host-secret-must-not-leak");
    expect(joined).not.toContain("host-smtp-pass-must-not-leak");
    expect(joined).not.toContain("sk-host-key-must-not-leak");
    expect(joined).not.toContain("SITEFORGE_AUTH_SECRET");
    expect(joined).not.toContain("SMTP_PASS");
  });

  it("local 模式构建隔离敏感环境变量、构建后捕获篡改并自动回滚，且支持进程超时强杀", async () => {
    const root = makeTempDir("sf-exec08-sandbox-run-");
    const dossier = makeSampleDossier("sandbox-run");
    const siteDir = join(root, "site");
    materializeForgeScaffold({ siteDir, dossier, tailwindV4: true });

    vi.stubEnv("SITEFORGE_AUTH_SECRET", "top-secret-local");
    vi.stubEnv("SMTP_PASS", "smtp-secret-local");
    vi.stubEnv("OPENAI_API_KEY", "sk-secret-local");

    // 1. 正常命令在受限环境中运行：验证看不到宿主机密钥且 npm_config_ignore_scripts=true
    const cleanRun = await runForgeSandboxedBuild({
      siteDir,
      mode: "local",
      command: process.execPath,
      args: [
        "-e",
        'console.log(JSON.stringify({ ignore: process.env.npm_config_ignore_scripts, auth: Boolean(process.env.SITEFORGE_AUTH_SECRET), smtp: Boolean(process.env.SMTP_PASS), openai: Boolean(process.env.OPENAI_API_KEY) }))',
      ],
    });
    expect(cleanRun.ok).toBe(true);
    expect(cleanRun.rolledBack).toBe(false);
    expect(JSON.parse(cleanRun.output.trim())).toEqual({
      ignore: "true",
      auth: false,
      smtp: false,
      openai: false,
    });

    // 2. 恶意构建脚本篡改锁定文件 package.json -> 构建后检测立即失败并自动回滚原文件
    const pkgPath = join(siteDir, "package.json");
    const originalPkg = readFileSync(pkgPath, "utf8");
    const tamperRun = await runForgeSandboxedBuild({
      siteDir,
      mode: "local",
      command: process.execPath,
      args: [
        "-e",
        'const fs = require("node:fs"); fs.writeFileSync("package.json", JSON.stringify({ hacked: true }));',
      ],
    });
    expect(tamperRun.ok).toBe(false);
    expect(tamperRun.postLockCheck.ok).toBe(false);
    expect(tamperRun.postLockCheck.tampered).toContain("package.json");
    expect(tamperRun.rolledBack).toBe(true);
    expect(readFileSync(pkgPath, "utf8")).toBe(originalPkg);
    expect(verifyForgeLockIntegrity(siteDir).ok).toBe(true);

    // 3. 超时命令触发完整进程树强杀
    const timeoutRun = await runForgeSandboxedBuild({
      siteDir,
      mode: "local",
      timeoutMs: 600,
      command: process.execPath,
      args: ["-e", "setInterval(() => {}, 1000)"],
    });
    expect(timeoutRun.ok).toBe(false);
    expect(timeoutRun.timedOut).toBe(true);
  }, 15_000);
});

describe("EXEC-08 · POST /api/admin/sites/[slug]/forge-edit fastpath 模式 RBAC 与端到端直改", () => {
  it("严格校验 requireAdminSession + requireSiteAccess（401/403），管理员 0-Token 直改成功且保留 .next 缓存", async () => {
    const root = makeTempDir("sf-exec08-api-");
    const slug = "exec08-api-site";
    const adminPassword = `Admin-${randomUUID()}`;
    vi.stubEnv("SITEFORGE_ROOT", root);
    vi.stubEnv("SITEFORGE_DATABASE_URL", "");
    vi.stubEnv("SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD", adminPassword);

    const dossier = makeSampleDossier(slug);
    const paths = resolveTenantWorkspacePaths(root, slug);
    mkdirSync(paths.dossierDir, { recursive: true });
    writeFileSync(paths.dossierFile, JSON.stringify(dossier, null, 2), "utf8");
    materializeForgeScaffold({ siteDir: paths.siteDir, dossier, tailwindV4: true });

    const heroFile = join(paths.siteDir, "src", "components", "HeroBanner.tsx");
    mkdirSync(join(paths.siteDir, "src", "components"), { recursive: true });
    writeFileSync(heroFile, SAMPLE_HERO_TSX, "utf8");

    const nextSentinel = join(paths.siteDir, ".next", "BUILD_ID");
    mkdirSync(join(paths.siteDir, ".next"), { recursive: true });
    writeFileSync(nextSentinel, "incremental-build-id", "utf8");

    const adminToken = authenticateAccount("admin", adminPassword).access_token;
    createTenantSubAccount({
      username: "tenant_fastpath",
      display_name: "Tenant Operator",
      password: "TenantPass@2026",
      assigned_sites: [slug],
    });
    const tenantToken = authenticateAccount("tenant_fastpath", "TenantPass@2026").access_token;

    const url = `http://127.0.0.1:3111/api/admin/sites/${slug}/forge-edit`;
    const ctx = { params: Promise.resolve({ slug }) };

    const validFastpathText = {
      mode: "fastpath",
      source_locator: "src/components/HeroBanner.tsx:6:7",
      operation: {
        kind: "text",
        newText: "Precision Forged Valves — Zero Token Edit",
      },
    };

    // 1. 未登录 -> 401
    expect((await postForgeEdit(makeAdminRequest(url, undefined, validFastpathText), ctx)).status).toBe(401);

    // 2. 租户子账号（即使已分配该站点）-> 403
    expect((await postForgeEdit(makeAdminRequest(url, tenantToken, validFastpathText), ctx)).status).toBe(403);

    // 3. 管理员尝试通过 fastpath 篡改锁定文件或引用外部 https:// 图 -> 403 / 400
    const lockedRes = await postForgeEdit(
      makeAdminRequest(url, adminToken, {
        mode: "fastpath",
        file_path: "src/lib/dossier.ts",
        line: 1,
        operation: { kind: "text", newText: "tamper" },
      }),
      ctx
    );
    expect(lockedRes.status).toBe(403);

    const extImgRes = await postForgeEdit(
      makeAdminRequest(url, adminToken, {
        mode: "fastpath",
        source_locator: "src/components/HeroBanner.tsx:8:7",
        operation: { kind: "image-src", newSrc: "https://evil.example/a.jpg" },
      }),
      ctx
    );
    expect(extImgRes.status).toBe(400);

    // 4. 管理员执行合法 0-Token 文案直改 -> 200
    const okTextRes = await postForgeEdit(makeAdminRequest(url, adminToken, validFastpathText), ctx);
    expect(okTextRes.status).toBe(200);
    const textPayload = (await okTextRes.json()) as {
      code: number;
      data: {
        mode: string;
        tokens_used: number;
        syntax_diagnostics: number;
        next_cache_preserved: boolean;
        before: string;
        after: string;
      };
    };
    expect(textPayload.code).toBe(0);
    expect(textPayload.data.mode).toBe("fastpath");
    expect(textPayload.data.tokens_used).toBe(0);
    expect(textPayload.data.syntax_diagnostics).toBe(0);
    expect(textPayload.data.next_cache_preserved).toBe(true);
    expect(textPayload.data.before).toBe("API 6D Industrial Valves");
    expect(textPayload.data.after).toBe("Precision Forged Valves — Zero Token Edit");

    // 5. 管理员执行合法 0-Token 核验实拍图替换 -> 200
    const okImgRes = await postForgeEdit(
      makeAdminRequest(url, adminToken, {
        mode: "fastpath",
        source_locator: "src/components/HeroBanner.tsx:8:7",
        operation: {
          kind: "image-src",
          newSrc: "/media/valve-dn150-alt.png",
        },
      }),
      ctx
    );
    expect(okImgRes.status).toBe(200);
    const diskSource = readFileSync(heroFile, "utf8");
    expect(diskSource).toContain("Precision Forged Valves — Zero Token Edit");
    expect(diskSource).toContain('src="/media/valve-dn150-alt.png"');
    expect(readFileSync(nextSentinel, "utf8")).toBe("incremental-build-id");
  });
});
