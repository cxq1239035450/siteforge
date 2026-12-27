import { createHash, randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildForgeNextConfigTs,
  buildForgeSourceLoaderCjs,
  FORGE_LOCKS_FILE,
} from "../packages/generator/src/forge-scaffold";
import {
  resolveForgeAllowedFiles,
  snapshotForgeSource,
  verifyAndEnforceForgeScope,
} from "../packages/generator/src/code-forge";

import {
  authenticateAccount,
  createTenantSubAccount,
  signPreview,
} from "../apps/platform/src/lib/admin-auth";
import { PREVIEW_COOKIE } from "../apps/platform/src/lib/build-preview";
import { GET as getForgePreview } from "../apps/platform/src/app/forge-preview/[tenantId]/[runId]/[[...path]]/route";
import { POST as postForgeEdit } from "../apps/platform/src/app/api/admin/sites/[slug]/forge-edit/route";

const rootRequire = createRequire(join(process.cwd(), "package.json"));
const ts = rootRequire("typescript") as typeof import("typescript");

/** 执行 buildForgeNextConfigTs 生成的配置源码，验证环境变量开启与关闭下的真实导出结构。 */
function evaluateGeneratedNextConfig(env: Record<string, string | undefined>): {
  basePath?: string;
  assetPrefix?: string;
  webpack?: (config: { module?: { rules?: unknown[] } }) => { module?: { rules?: unknown[] } };
  output?: string;
} {
  const source = buildForgeNextConfigTs();
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  });
  const moduleObj: { exports: { default?: unknown } } = { exports: {} };
  const fakeProcess = {
    cwd: () => "/virtual-forge-site",
    env,
  };
  const fn = new Function(
    "require",
    "exports",
    "module",
    "process",
    transpiled.outputText
  ) as (
    req: NodeRequire,
    exp: Record<string, unknown>,
    mod: { exports: { default?: unknown } },
    proc: typeof fakeProcess
  ) => void;
  fn(rootRequire, moduleObj.exports, moduleObj, fakeProcess);
  return moduleObj.exports.default as {
    basePath?: string;
    assetPrefix?: string;
    webpack?: (config: { module?: { rules?: unknown[] } }) => { module?: { rules?: unknown[] } };
    output?: string;
  };
}

/** 构造模拟 NextRequest（含 nextUrl 与 cookies.get）以直接测试 App Router 预览路由。 */
function makeForgePreviewReq(url: string, previewCookie?: string): NextRequest {
  const parsedUrl = new URL(url);
  const req = new Request(url) as unknown as NextRequest;
  Object.defineProperty(req, "nextUrl", { value: parsedUrl });
  Object.defineProperty(req, "cookies", {
    value: {
      get: (name: string) =>
        name === PREVIEW_COOKIE && previewCookie !== undefined
          ? { name, value: previewCookie }
          : undefined,
    },
  });
  return req;
}

/** 构造带可选 Bearer Token 与 JSON 请求体的管理端 NextRequest。 */
function makeAdminReq(url: string, token?: string, body?: unknown): NextRequest {
  return new Request(url, {
    method: "POST",
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  }) as unknown as NextRequest;
}

/** 计算文本 SHA-256 摘要，用于构造 forge-locks.json 测试夹具。 */
function sha256(content: string): string {
  return createHash("sha256").update(content).digest("hex");
}

describe("P2：Track B 预览态 AST 打标、动态文件白名单锁、原子回滚、鉴权静态预览与 forge-edit 边界", () => {
  describe("forge-scaffold：buildForgeNextConfigTs 与 buildForgeSourceLoaderCjs", () => {
    let loaderTempDir: string;

    beforeEach(() => {
      loaderTempDir = mkdtempSync(join(tmpdir(), "sf-modsel-p2-loader-"));
    });

    afterEach(() => {
      rmSync(loaderTempDir, { recursive: true, force: true });
    });

    it("buildForgeNextConfigTs 在未设置环境变量时零污染，设置预览变量时启用 basePath 与 pre loader", () => {
      const prodConfig = evaluateGeneratedNextConfig({ BUILD_TARGET: "static" });
      expect(prodConfig.output).toBe("export");
      expect(prodConfig.basePath).toBeUndefined();
      expect(prodConfig.assetPrefix).toBeUndefined();
      expect(prodConfig.webpack).toBeUndefined();

      const previewConfig = evaluateGeneratedNextConfig({
        BUILD_TARGET: "static",
        SITEFORGE_FORGE_PREVIEW: "1",
        SITEFORGE_PREVIEW_BASE_PATH: "/forge-preview/demo-site/run-123/",
      });
      expect(previewConfig.basePath).toBe("/forge-preview/demo-site/run-123");
      expect(previewConfig.assetPrefix).toBe("/forge-preview/demo-site/run-123");
      expect(typeof previewConfig.webpack).toBe("function");

      const mockRules: unknown[] = [];
      previewConfig.webpack?.({ module: { rules: mockRules } });
      expect(mockRules).toHaveLength(1);
      const addedRule = mockRules[0] as {
        enforce?: string;
        use?: Array<{ loader?: string }>;
      };
      expect(addedRule.enforce).toBe("pre");
      expect(addedRule.use?.[0]?.loader).toContain("forge-source-loader.cjs");
    });

    it("buildForgeSourceLoaderCjs AST 注入源码坐标与组件名，跳过文档根/SVG/API 路由并保留 TS 泛型", () => {
      const loaderFile = join(loaderTempDir, "scripts", "forge-source-loader.cjs");
      mkdirSync(join(loaderTempDir, "scripts"), { recursive: true });
      writeFileSync(loaderFile, buildForgeSourceLoaderCjs(), "utf8");

      const loaderFn = createRequire(loaderFile)(loaderFile) as (
        this: { resourcePath: string; getOptions: () => { rootDir: string } },
        source: string
      ) => string;

      const tsxSample = [
        'import React, { useState } from "react";',
        "",
        "interface Item { id: string; title: string }",
        "function GenericCard<T extends Item>({ item }: { item: T }) {",
        "  return <article><span>{item.title}</span></article>;",
        "}",
        "",
        "export function HeroBanner() {",
        "  const [items] = useState<Array<Item>>([]);",
        "  return (",
        '    <section data-sf-section="hero-banner">',
        "      <h1>Precision Valves</h1>",
        '      <svg viewBox="0 0 10 10"><path d="M0 0h10v10z" /></svg>',
        "      {items.map((it) => <GenericCard<Item> key={it.id} item={it} />)}",
        "    </section>",
        "  );",
        "}",
        "",
        "export function RootLayout({ children }: { children: React.ReactNode }) {",
        "  return (",
        '    <html lang="en">',
        "      <head><style>{`body{margin:0}`}</style><script>{`void 0`}</script></head>",
        "      <body><main>{children}</main></body>",
        "    </html>",
        "  );",
        "}",
      ].join("\n");

      const componentPath = join(loaderTempDir, "src", "components", "HeroBanner.tsx");
      const transformed = loaderFn.call(
        { resourcePath: componentPath, getOptions: () => ({ rootDir: loaderTempDir }) },
        tsxSample
      );

      // 注入 data-sf-source（精确 1-indexed 行列）与 data-sf-component
      expect(transformed).toContain(
        'data-sf-source="src/components/HeroBanner.tsx:11:5" data-sf-component="HeroBanner"'
      );
      expect(transformed).toContain(
        '<h1 data-sf-source="src/components/HeroBanner.tsx:12:7" data-sf-component="HeroBanner">'
      );
      expect(transformed).toContain('data-sf-component="GenericCard"');
      expect(transformed).toContain('data-sf-component="RootLayout"');

      // 严格跳过 html / head / body / style / script / svg / path
      expect(transformed).not.toMatch(/<(?:html|head|body|style|script|svg|path)\b[^>]*data-sf-source/);

      // 完整保留 TypeScript 泛型且语法可被 TypeScript 编译器零报错解析
      expect(transformed).toContain("useState<Array<Item>>([])");
      expect(transformed).toContain("<GenericCard<Item>");
      const reParsed = ts.createSourceFile(
        componentPath,
        transformed,
        ts.ScriptTarget.Latest,
        true,
        ts.ScriptKind.TSX
      );
      const parseDiagnostics = (
        reParsed as unknown as { parseDiagnostics?: unknown[] }
      ).parseDiagnostics;
      expect(parseDiagnostics ?? []).toHaveLength(0);

      // API 路由文件原样跳过，不注入任何属性
      const apiRouteCode = "export async function POST() { return new Response('ok'); }\n";
      const apiPath = join(loaderTempDir, "src", "app", "api", "inquiries", "route.ts");
      expect(
        loaderFn.call(
          { resourcePath: apiPath, getOptions: () => ({ rootDir: loaderTempDir }) },
          apiRouteCode
        )
      ).toBe(apiRouteCode);
    });
  });

  describe("动态可写白名单（resolveForgeAllowedFiles）与快照原子回滚（snapshotForgeSource / verifyAndEnforceForgeScope）", () => {
    let siteDir: string;
    let snapshotDir: string;

    beforeEach(() => {
      const base = mkdtempSync(join(tmpdir(), "sf-modsel-p2-scope-"));
      siteDir = join(base, "site");
      snapshotDir = join(base, "snapshot");
      mkdirSync(join(siteDir, "src", "components", "hero", "sub"), { recursive: true });
      mkdirSync(join(siteDir, "src", "components", "shared"), { recursive: true });
      mkdirSync(join(siteDir, "src", "lib"), { recursive: true });
      mkdirSync(join(siteDir, "src", "data"), { recursive: true });

      const dossierLib = "export const getBrand = () => 'Apex';\n";
      const nextCfg = buildForgeNextConfigTs();
      writeFileSync(join(siteDir, "src", "lib", "dossier.ts"), dossierLib, "utf8");
      writeFileSync(join(siteDir, "src", "data", "dossier.json"), '{"tenantId":"demo"}\n', "utf8");
      writeFileSync(join(siteDir, "next.config.ts"), nextCfg, "utf8");
      writeFileSync(
        join(siteDir, FORGE_LOCKS_FILE),
        JSON.stringify(
          {
            schemaVersion: 1,
            tenantId: "demo",
            generatedAt: new Date().toISOString(),
            lockedFiles: {
              "src/lib/dossier.ts": sha256(dossierLib),
              "next.config.ts": sha256(nextCfg),
            },
          },
          null,
          2
        ),
        "utf8"
      );

      writeFileSync(join(siteDir, "src", "components", "hero", "hero.css"), ".hero{padding:2rem}\n");
      writeFileSync(join(siteDir, "src", "components", "hero", "HeroBadge.tsx"), "export const HeroBadge = () => <span />;\n");
      writeFileSync(join(siteDir, "src", "components", "hero", "sub", "SlideCard.tsx"), "export const SlideCard = () => <div />;\n");
      writeFileSync(join(siteDir, "src", "components", "hero", "sub", "ExtraFourth.tsx"), "export const ExtraFourth = () => <div />;\n");
      writeFileSync(join(siteDir, "src", "components", "shared", "Footer.tsx"), "export const Footer = () => <footer />;\n");
      writeFileSync(
        join(siteDir, "src", "components", "hero", "HeroBanner.tsx"),
        [
          'import "./hero.css";',
          'import { HeroBadge } from "./HeroBadge";',
          'import { SlideCard } from "./sub/SlideCard";',
          'import { ExtraFourth } from "./sub/ExtraFourth";',
          'import { Footer } from "../shared/Footer";',
          'import { getBrand } from "../../lib/dossier";',
          "export function HeroBanner() { return <section>{getBrand()}<HeroBadge /><SlideCard /><ExtraFourth /><Footer /></section>; }",
        ].join("\n"),
        "utf8"
      );
    });

    afterEach(() => {
      rmSync(join(siteDir, ".."), { recursive: true, force: true });
    });

    it("resolveForgeAllowedFiles 放行主文件与最多 3 个同/子目录直接依赖，阻断穿越、锁定文件与 src 外路径", () => {
      const allowed = resolveForgeAllowedFiles(siteDir, {
        sectionId: "hero-banner",
        filePath: "src/components/hero/HeroBanner.tsx",
        startLine: 7,
      });

      expect(allowed).toEqual([
        "src/components/hero/HeroBanner.tsx",
        "src/components/hero/hero.css",
        "src/components/hero/HeroBadge.tsx",
        "src/components/hero/sub/SlideCard.tsx",
      ]);
      expect(allowed).not.toContain("src/components/hero/sub/ExtraFourth.tsx");
      expect(allowed).not.toContain("src/components/shared/Footer.tsx");
      expect(allowed).not.toContain("src/lib/dossier.ts");

      // 拦截目录穿越、锁定文件及 src 外路径
      for (const badPath of [
        "../outside.tsx",
        "src/../next.config.ts",
        "src/lib/dossier.ts",
        "next.config.ts",
        "src/app/api/inquiries/route.ts",
        "package.json",
        "/etc/passwd",
      ]) {
        expect(() =>
          resolveForgeAllowedFiles(siteDir, {
            sectionId: "bad",
            filePath: badPath,
            startLine: 1,
          })
        ).toThrow();
      }
    });

    it("verifyAndEnforceForgeScope 放行白名单变更，并在越权修改/新增/删除/篡改锁定文件时原子回滚 src/", async () => {
      const heroPath = join(siteDir, "src", "components", "hero", "HeroBanner.tsx");
      const footerPath = join(siteDir, "src", "components", "shared", "Footer.tsx");
      const dossierLibPath = join(siteDir, "src", "lib", "dossier.ts");
      const originalHero = readFileSync(heroPath, "utf8");
      const originalFooter = readFileSync(footerPath, "utf8");
      const originalDossierLib = readFileSync(dossierLibPath, "utf8");

      const allowedSet = new Set(["src/components/hero/HeroBanner.tsx"]);

      // 1. 白名单内修改 -> 放行并保留修改
      const beforeHashes1 = await snapshotForgeSource(siteDir, snapshotDir);
      writeFileSync(heroPath, `${originalHero}\n// allowed edit\n`, "utf8");
      const okRes = await verifyAndEnforceForgeScope(siteDir, beforeHashes1, allowedSet, snapshotDir);
      expect(okRes).toEqual({
        ok: true,
        changedFiles: ["src/components/hero/HeroBanner.tsx"],
      });
      expect(readFileSync(heroPath, "utf8")).toContain("// allowed edit");

      // 恢复干净基线进行越权回滚测试
      writeFileSync(heroPath, originalHero, "utf8");
      const beforeHashes = await snapshotForgeSource(siteDir, snapshotDir);

      // 2. 越权修改白名单外文件 -> 原子回滚
      writeFileSync(heroPath, `${originalHero}\n// tainted\n`, "utf8");
      writeFileSync(footerPath, "export const Footer = () => <footer>hacked</footer>;\n", "utf8");
      const modViolation = await verifyAndEnforceForgeScope(siteDir, beforeHashes, allowedSet, snapshotDir);
      expect(modViolation).toEqual({
        ok: false,
        violations: ["src/components/shared/Footer.tsx"],
        rolledBack: true,
      });
      expect(readFileSync(footerPath, "utf8")).toBe(originalFooter);
      expect(readFileSync(heroPath, "utf8")).toBe(originalHero);

      // 3. 越权新增文件 -> 原子回滚并清理新文件
      const rogueFile = join(siteDir, "src", "components", "shared", "Injected.tsx");
      writeFileSync(rogueFile, "export const Injected = () => null;\n", "utf8");
      const createViolation = await verifyAndEnforceForgeScope(siteDir, beforeHashes, allowedSet, snapshotDir);
      expect(createViolation).toEqual({
        ok: false,
        violations: ["src/components/shared/Injected.tsx"],
        rolledBack: true,
      });
      expect(existsSync(rogueFile)).toBe(false);

      // 4. 越权删除文件 -> 原子回滚恢复原文件
      rmSync(footerPath);
      const deleteViolation = await verifyAndEnforceForgeScope(siteDir, beforeHashes, allowedSet, snapshotDir);
      expect(deleteViolation).toEqual({
        ok: false,
        violations: ["src/components/shared/Footer.tsx"],
        rolledBack: true,
      });
      expect(readFileSync(footerPath, "utf8")).toBe(originalFooter);

      // 5. 篡改锁定文件（即使调用方误将其放入 allowedRelPaths 仍必须强制拦截并回滚）
      writeFileSync(dossierLibPath, "export const getBrand = () => 'Tampered';\n", "utf8");
      const lockViolation = await verifyAndEnforceForgeScope(
        siteDir,
        beforeHashes,
        new Set(["src/components/hero/HeroBanner.tsx", "src/lib/dossier.ts"]),
        snapshotDir
      );
      expect(lockViolation).toEqual({
        ok: false,
        violations: ["src/lib/dossier.ts"],
        rolledBack: true,
      });
      expect(readFileSync(dossierLibPath, "utf8")).toBe(originalDossierLib);
    });
  });

  describe("GET /forge-preview/[tenantId]/[runId]/[[...path]] 与 POST /api/admin/sites/[slug]/forge-edit", () => {
    const slug = "p2-forge-demo";
    let root: string;
    let adminPassword: string;

    beforeEach(() => {
      root = mkdtempSync(join(tmpdir(), "sf-modsel-p2-http-"));
      mkdirSync(join(root, "workspaces", slug, "dossier"), { recursive: true });
      writeFileSync(
        join(root, "workspaces", slug, "dossier", "dossier.json"),
        JSON.stringify({ tenantId: slug, defaultLocale: "en", locales: ["en"] }),
        "utf8"
      );
      adminPassword = `Admin-${randomUUID()}`;
      vi.stubEnv("SITEFORGE_ROOT", root);
      vi.stubEnv("SITEFORGE_AUTH_SECRET", "modsel-p2-test-secret-2026");
      vi.stubEnv("SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD", adminPassword);
      vi.stubEnv("SITEFORGE_BOOTSTRAP_TENANT_PASSWORD", `Tenant-${randomUUID()}`);
      vi.spyOn(process, "cwd").mockReturnValue(root);
    });

    afterEach(() => {
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
      rmSync(root, { recursive: true, force: true });
    });

    it("GET /forge-preview 强制 Cookie 鉴权、阻止穿越/符号链接/非白名单扩展名、设 noindex 头并仅在 ?studio=1 内存注入桥接脚本", async () => {
      const runId = randomUUID();
      const outDir = join(
        root,
        "workspaces",
        slug,
        "dossier",
        "artifacts",
        "builds",
        runId,
        "candidate",
        "site",
        "out"
      );
      mkdirSync(join(outDir, "en"), { recursive: true });
      mkdirSync(join(outDir, "assets"), { recursive: true });

      const originalHtml = [
        "<!doctype html>",
        '<html lang="en">',
        '<head><link rel="stylesheet" href="/_next/static/app.css" /></head>',
        "<body>",
        '  <img src="/media/hero.webp" alt="Hero" />',
        '  <a href="/en/about">About</a>',
        '  <script src="/_next/static/chunk.js"></script>',
        "</body>",
        "</html>",
      ].join("\n");
      const htmlDiskPath = join(outDir, "en", "index.html");
      writeFileSync(htmlDiskPath, originalHtml, "utf8");
      writeFileSync(join(outDir, "assets", "site.css"), "body{background:url(/media/bg.webp)}", "utf8");
      writeFileSync(join(outDir, "secret.env"), "API_KEY=do-not-expose", "utf8");

      // 在 outDir 外创建敏感目录并在 outDir 内建立符号链接/junction 测试逃逸防护
      const outsideDir = join(root, "outside-vault");
      mkdirSync(outsideDir, { recursive: true });
      writeFileSync(join(outsideDir, "leak.html"), "<h1>LEAKED</h1>", "utf8");
      try {
        symlinkSync(join(outsideDir, "leak.html"), join(outDir, "escape.html"));
      } catch {
        symlinkSync(outsideDir, join(outDir, "escape-dir"), "junction");
      }

      const adminToken = authenticateAccount("admin", adminPassword).access_token;
      const validCookie = signPreview(
        makeAdminReq(`http://127.0.0.1:3111/api/admin/sites/${slug}`, adminToken),
        slug,
        runId
      );
      const wrongRunCookie = signPreview(
        makeAdminReq(`http://127.0.0.1:3111/api/admin/sites/${slug}`, adminToken),
        slug,
        randomUUID()
      );
      const prefix = `/forge-preview/${slug}/${runId}`;

      // 1. 缺失 Cookie / 错误 Cookie -> 404 且带安全响应头
      const noCookieRes = await getForgePreview(
        makeForgePreviewReq(`http://127.0.0.1:3111${prefix}/en`),
        { params: Promise.resolve({ tenantId: slug, runId, path: ["en"] }) }
      );
      expect(noCookieRes.status).toBe(404);
      expect(noCookieRes.headers.get("x-robots-tag")).toBe("noindex, nofollow");
      expect(noCookieRes.headers.get("cache-control")).toBe("private, no-store");

      const badCookieRes = await getForgePreview(
        makeForgePreviewReq(`http://127.0.0.1:3111${prefix}/en`, wrongRunCookie),
        { params: Promise.resolve({ tenantId: slug, runId, path: ["en"] }) }
      );
      expect(badCookieRes.status).toBe(404);

      // 2. 路径穿越、非白名单扩展名与符号链接逃逸 -> 全部 404
      const traversalRes = await getForgePreview(
        makeForgePreviewReq(`http://127.0.0.1:3111${prefix}/../secret`, validCookie),
        { params: Promise.resolve({ tenantId: slug, runId, path: ["..", "secret"] }) }
      );
      expect(traversalRes.status).toBe(404);

      const nonWhitelistExtRes = await getForgePreview(
        makeForgePreviewReq(`http://127.0.0.1:3111${prefix}/secret.env`, validCookie),
        { params: Promise.resolve({ tenantId: slug, runId, path: ["secret.env"] }) }
      );
      expect(nonWhitelistExtRes.status).toBe(404);

      const symlinkPath = existsSync(join(outDir, "escape.html"))
        ? ["escape.html"]
        : ["escape-dir", "leak.html"];
      const symlinkRes = await getForgePreview(
        makeForgePreviewReq(`http://127.0.0.1:3111${prefix}/${symlinkPath.join("/")}`, validCookie),
        { params: Promise.resolve({ tenantId: slug, runId, path: symlinkPath }) }
      );
      expect(symlinkRes.status).toBe(404);

      // 3. 普通预览（无 ?studio=1）：重写根相对路径、响应头正确、不注入桥接脚本
      const plainRes = await getForgePreview(
        makeForgePreviewReq(`http://127.0.0.1:3111${prefix}/en`, validCookie),
        { params: Promise.resolve({ tenantId: slug, runId, path: ["en"] }) }
      );
      expect(plainRes.status).toBe(200);
      expect(plainRes.headers.get("x-robots-tag")).toBe("noindex, nofollow");
      expect(plainRes.headers.get("cache-control")).toBe("private, no-store");
      const plainHtml = await plainRes.text();
      expect(plainHtml).not.toContain('/studio-bridge/forge-bridge.js');
      expect(plainRes.headers.get("Content-Security-Policy")).toContain("script-src 'none'");
      expect(plainHtml).toContain(`href="${prefix}/_next/static/app.css"`);
      expect(plainHtml).toContain(`src="${prefix}/media/hero.webp"`);
      expect(plainHtml).toContain(`src="${prefix}/_next/static/chunk.js"`);
      expect(plainHtml).toContain(`href="${prefix}/en/about"`);

      // 4. ?studio=1 预览：仅在内存中注入 forge-bridge.js，磁盘 HTML 一字节未改
      const studioRes = await getForgePreview(
        makeForgePreviewReq(`http://127.0.0.1:3111${prefix}/en?studio=1`, validCookie),
        { params: Promise.resolve({ tenantId: slug, runId, path: ["en"] }) }
      );
      expect(studioRes.status).toBe(200);
      expect(studioRes.headers.get("Content-Security-Policy")).toContain("form-action 'none'");
      const nonce = studioRes.headers.get("Content-Security-Policy")?.match(/script-src 'nonce-([^']+)'/)?.[1];
      expect(nonce).toHaveLength(32);
      const studioHtml = await studioRes.text();
      expect(studioHtml).toContain('<script src="/studio-bridge/forge-bridge.js" defer nonce="' + nonce + '"></script></body>');
      const refreshed = await getForgePreview(
        makeForgePreviewReq(`http://localhost:3111${prefix}/en?studio=1`, validCookie),
        { params: Promise.resolve({ tenantId: slug, runId, path: ["en"] }) }
      );
      expect(refreshed.headers.get("Content-Security-Policy")).not.toContain(nonce);
      expect(studioHtml).toContain(`href="${prefix}/en/about?studio=1"`);
      expect(readFileSync(htmlDiskPath, "utf8")).toBe(originalHtml);

      // 5. CSS 静态资产也正确重写根相对 url(/media/...)
      const cssRes = await getForgePreview(
        makeForgePreviewReq(`http://127.0.0.1:3111${prefix}/assets/site.css`, validCookie),
        { params: Promise.resolve({ tenantId: slug, runId, path: ["assets", "site.css"] }) }
      );
      expect(cssRes.status).toBe(200);
      expect(await cssRes.text()).toContain(`url(${prefix}/media/bg.webp)`);
    });

    it("POST /api/admin/sites/[slug]/forge-edit 强制管理员鉴权（401/403）与 Zod 载荷校验（400）", async () => {
      const adminToken = authenticateAccount("admin", adminPassword).access_token;
      createTenantSubAccount({
        username: "forge_tenant",
        display_name: "Forge Tenant",
        password: "TenantPass@2026",
        assigned_sites: [slug],
      });
      const tenantToken = authenticateAccount("forge_tenant", "TenantPass@2026").access_token;
      const url = `http://127.0.0.1:3111/api/admin/sites/${slug}/forge-edit`;
      const ctx = { params: Promise.resolve({ slug }) };

      const validBody = {
        instruction: "Make the hero banner CTA button larger and higher contrast.",
        target_scope: {
          sectionId: "hero-banner",
          filePath: "src/components/HeroBanner.tsx",
          startLine: 10,
          componentName: "HeroBanner",
        },
      };

      // 1. 未认证 -> 401
      expect((await postForgeEdit(makeAdminReq(url, undefined, validBody), ctx)).status).toBe(401);

      // 2. 租户账号（即使已分配该站点）-> 403
      expect((await postForgeEdit(makeAdminReq(url, tenantToken, validBody), ctx)).status).toBe(403);

      // 3. Zod 载荷校验失败（缺少字段、过短 instruction、目录穿越 filePath、未知字段）-> 400
      for (const badBody of [
        {},
        { instruction: "a", target_scope: validBody.target_scope },
        {
          instruction: "Update banner",
          target_scope: {
            sectionId: "hero",
            filePath: "../etc/passwd",
            startLine: 1,
          },
        },
        {
          instruction: "Update banner",
          target_scope: {
            sectionId: "hero",
            filePath: "src/components/HeroBanner.tsx",
            startLine: 0,
          },
        },
        { ...validBody, unexpectedField: true },
      ]) {
        const res = await postForgeEdit(makeAdminReq(url, adminToken, badBody), ctx);
        expect(res.status).toBe(400);
      }

      // 4. 未初始化 Track B src/app 目录 -> 400
      const uninitRes = await postForgeEdit(makeAdminReq(url, adminToken, validBody), ctx);
      expect(uninitRes.status).toBe(400);

      // 5. 目标落在锁定底座文件（src/lib/dossier.ts）-> 400
      mkdirSync(join(root, "workspaces", slug, "site", "src", "app"), { recursive: true });
      const lockedTargetRes = await postForgeEdit(
        makeAdminReq(url, adminToken, {
          instruction: "Modify dossier helper",
          target_scope: {
            sectionId: "hero",
            filePath: "src/lib/dossier.ts",
            startLine: 1,
          },
        }),
        ctx
      );
      expect(lockedTargetRes.status).toBe(400);
    });
  });
});
