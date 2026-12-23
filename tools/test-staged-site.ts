/** 对封存候选做隔离的生产模式验收。服务只监听本机，后台账号和正式站指针仅存在于临时目录。 */
import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { once } from "node:events";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium, type Browser } from "playwright-core";
import { CompiledTenantSiteSchema, SiteBuildRunSchema, EnterpriseDossierSchema } from "../packages/contracts/src/index";
import { SeoGeoAuditor } from "../packages/seo-geo/src/index";
import { MaintainerEngine } from "../packages/maintainer/src/index";
import { buildFiles, candidateRevision, sourceRevision, writeJson, HIGHLIGHT_DRAFT } from "../apps/platform/src/lib/build-files";

const slug = process.argv[2];
const id = process.argv[3];
const local = "127.0.0.1";
const platform = resolve("apps/platform");
const distribution = process.env.SITEFORGE_NEXT_DIST_DIR ?? ".next";
const password = randomUUID();
const username = "site_tester";
let phase = "检查候选";

/** 申请可用本机端口，不占用主服务或访问用户指定的站外地址。 */
async function pickPort() {
  const probe = createServer();
  probe.listen(0, local);
  await once(probe, "listening");
  const address = probe.address();
  assert.ok(address && typeof address === "object");
  probe.close();
  await once(probe, "close");
  return address.port;
}

/** 只复制当前候选与必要的档案，不读取账号、会话、询盘或其他站点。 */
function mirror(tmp: string) {
  const files = buildFiles(process.cwd(), slug, id);
  const copy = buildFiles(tmp, slug, id);
  const run = SiteBuildRunSchema.parse(JSON.parse(readFileSync(files.result, "utf8")));
  assert.equal(run.run_id, id);
  assert.equal(run.slug, slug);
  assert.equal(sourceRevision(files.source), run.input_hash);
  assert.equal(candidateRevision(files.candidate), run.candidate_hash);
  for (const [src, dest] of [[files.source, copy.source], [files.candidate, copy.candidate]]) {
    for (const key of ["dossierFile", "blueprintFile", "designFile", "structureFile", "legacyOverridesFile", "rawDir", "referenceFile"] as const)
      if (existsSync(src[key])) cpSync(src[key], dest[key], { recursive: true });
    for (const file of ["catalog-review.json", HIGHLIGHT_DRAFT]) {
      if (existsSync(join(src.dossierDir, file))) cpSync(join(src.dossierDir, file), join(dest.dossierDir, file));
    }
  }
  cpSync(files.candidate.siteDir, copy.candidate.siteDir, { recursive: true });
  cpSync(files.candidate.siteCompiledJsonFile, copy.source.siteCompiledJsonFile);
  cpSync(join(files.candidate.siteDir, "public"), join(copy.source.siteDir, "public"), { recursive: true });
  cpSync(files.candidate.artifactsDir, copy.candidate.artifactsDir, { recursive: true });
  for (const key of ["result", "journal", "validation"] as const) cpSync(files[key], copy[key]);
  const latest = SiteBuildRunSchema.parse(JSON.parse(readFileSync(copy.validation, "utf8")).run);
  writeJson(join(copy.source.artifactsDir,"build-run.json"), latest);
  assert.equal(sourceRevision(copy.source), run.input_hash);
  assert.equal(candidateRevision(copy.candidate), run.candidate_hash);
  return { files, copy, latest };
}

/** 逐页读取隔离环境正常公开路由，保留六层静态检查结果和离线巡检报告。 */
async function inspectDocumentRoutes(origin: string, paths: ReturnType<typeof mirror>) {
  const { files, copy } = paths;
  const site = CompiledTenantSiteSchema.parse(JSON.parse(readFileSync(copy.source.siteCompiledJsonFile, "utf8")));
  const dossier = EnterpriseDossierSchema.parse(JSON.parse(readFileSync(copy.candidate.dossierFile, "utf8")));
  assert.equal(site.tenantId, slug);
  const auditor = new SeoGeoAuditor();
  const sweep = new MaintainerEngine().runAutonomousSweep({ site, dossier });
  const manifest = auditor.auditCompiledSite(site);
  assert.equal(sweep.geoAudit.overallScore, manifest.overallScore);
  const reports = [];
  const robotsTxt = readFileSync(join(copy.source.siteDir, "public/robots.txt"), "utf8");
  for (const page of site.pages) {
    const res = await fetch(origin + "/sites/" + slug + page.route, { redirect: "manual", signal: AbortSignal.timeout(15000) });
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.ok(html.includes('data-sf-generated="' + site.generatedAt + '"'));
    assert.equal(/<meta[^>]+name="robots"[^>]*noindex/i.test(html), false);
    reports.push(auditor.auditRawHtmlPage({ tenantId: slug, url: page.canonicalUrl, html, robotsTxt, expectedLocales: site.locales }));
  }
  const { geoAudit, ...maintenance } = sweep;
  const counts = (values: string[]) => Object.fromEntries([...new Set(values)].map(k => [k, values.filter(v => v === k).length]));
  const summary = {
    pages: reports.length, average: Math.round(reports.reduce((s, r) => s + r.overallScore, 0) / reports.length),
    blockers: counts(reports.flatMap(r => r.confirmedBlockers.map(f => f.id))),
    suggestions: counts(reports.flatMap(r => r.recommendations.map(f => f.id))),
  };
  writeJson(join(files.dir, "seo-maintenance.json"), { run_id: id, generatedAt: site.generatedAt, audit: manifest, maintenance, summary, reports });
  console.log("真实 HTML 及清单检查", JSON.stringify(summary), "清单分", manifest.overallScore);
  return site;
}

/** 仅在隔离服务验证正式询盘落盘，伪造规格和蜜罐请求不得留下记录。 */
async function inspectLocalInquiries(origin: string, paths: ReturnType<typeof mirror>,
  site: ReturnType<typeof CompiledTenantSiteSchema.parse>) {
  const { source, candidate } = paths.copy;
  const root = dirname(dirname(source.workspaceDir));
  assert.equal(dirname(root), tmpdir());
  assert.ok(basename(root).startsWith("sf-build-acceptance-"));
  assert.notEqual(source.inquiriesFile, paths.files.source.inquiriesFile);
  assert.ok(!existsSync(source.inquiriesFile) && !existsSync(candidate.inquiriesFile));
  const cases: Array<{ locale: string; sku: string; sourcePage: string }> = [];
  /** 使用虚构的本地测试地址，不连接外部投递服务。 */
  async function post(payload: object, expected: number) {
    const res = await fetch(origin + "/api/inquiries", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(8000),
      headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
    });
    assert.equal(res.status, expected);
    return await res.json() as { ok?: boolean; filtered?: boolean };
  }
  for (const locale of site.locales) {
    const products = site.pages.filter(p => p.pageType === "product-detail" && p.locale === locale)
      .map(p => p.blocks.find(b => b.blockType === "RfqInquiryFormBlock")?.props.product)
      .filter((p): p is Record<string, string> => !!p && typeof p === "object" &&
        ["sku", "productName", "sourcePage", "specifications"].every(key => typeof Reflect.get(p, key) === "string"));
    const product = products.find(p => p.sku) ?? products[0];
    if (!product) continue;
    const data = { tenantId: slug, locale, fullName: "Isolated receipt check", email: "qa@example.invalid",
      requirements: "Temporary test of inquiry routing.", ...product };
    assert.equal((await post({ ...data, company_website_fax: "trap" }, 200)).filtered, true);
    await post({ ...data, specifications: product.specifications + " changed" }, 400);
    await post({ ...data, email: "invalid" }, 400);
    assert.equal((await post(data, 200)).ok, true);
    cases.push({ locale, sku: product.sku, sourcePage: product.sourcePage });
  }
  if (site.pages.some(p => p.pageType === "product-detail")) assert.equal(cases.length, site.locales.length);
  if (cases.length) {
    const records = readFileSync(source.inquiriesFile, "utf8").trim().split(/\r?\n/);
    assert.equal(records.length, cases.length);
    records.forEach((line, i) => {
      const record = JSON.parse(line) as Record<string, unknown>;
      assert.equal(record.tenantId, slug);
      assert.equal(record.email, "qa@example.invalid");
      for (const [key, value] of Object.entries(cases[i])) assert.equal(record[key], value);
    });
  }
  assert.ok(!existsSync(candidate.inquiriesFile));
  console.log("隔离服务校验询盘归档、篡改拦截及蜜罐过滤，语言数", cases.length);
  return cases;
}

/** 管理员、已分配租户、未分配租户、匿名访问及退出登录全链路。 */
async function inspectRoles(origin: string, paths: ReturnType<typeof mirror>) {
  const api = "/api/admin/sites/" + slug + "/build-versions";
  /** 接口异常只显示阶段和状态码，不打印响应体。 */
  async function request(path: string, status: number, token?: string, body?: object) {
    const response = await fetch(origin + path, {
      method: body ? "POST" : "GET", redirect: "manual",
      headers: { "Content-Type": "application/json", ...(token ? { authorization: "Bearer " + token } : {}) },
      body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(15000),
    });
    assert.equal(response.status, status, path.split("?")[0] + " HTTP " + response.status + ", expected " + status);
    return response;
  }
  /** 账号只存在于本次临时工作区。 */
  async function login(account: string): Promise<string> {
    const response = await request("/api/admin/auth/login", 200, undefined, { username: account, password });
    const body: unknown = await response.json();
    assert.ok(body && typeof body === "object" && "data" in body && body.data && typeof body.data === "object" &&
      "access_token" in body.data && typeof body.data.access_token === "string");
    return body.data.access_token;
  }
  const admin = await login("admin");
  await request("/api/admin/accounts", 201, admin, {
    username, password, display_name: "验收租户", assigned_sites: [slug],
  });
  const tenant = await login(username);
  await request(api, 401);
  const unrelated = "/api/admin/sites/unassigned-example/build-versions";
  await request(unrelated, 403, tenant);
  await request(api, 200, admin);
  const detail = await request(api + "?run=" + id, 200, tenant);
  const { data } = await detail.json();
  assert.equal(data.run?.run_id, id);
  assert.equal(data.run?.actor, undefined);
  assert.equal(data.run?.engines, undefined);
  for (const action of ["publish", "rollback", "verify"]) await request(api, 403, tenant, { action, run_id: id });
  await request("/api/admin/sites/" + slug + "/build-run", 403, tenant, {});
  if (paths.latest.outcome === "blocked") {
    await request(api, 409, admin, { action: "publish", run_id: id });
    assert.ok(!existsSync(join(paths.copy.source.artifactsDir, "deployment.json")));
  }
  const granted = await request(api, 200, tenant, { action: "preview", run_id: id });
  const cookie = granted.headers.get("set-cookie");
  assert.ok(cookie && /HttpOnly/i.test(cookie) && /SameSite=strict/i.test(cookie));
  const url = (await granted.json()).data.url;
  assert.ok(typeof url === "string" && url.startsWith("/preview/" + slug + "/" + id + "/"));
  const visit = () => fetch(origin + url, { redirect: "manual", headers: { cookie: cookie.split(";")[0] } });
  await request(url, 404);
  const first = await visit();
  assert.equal(first.status, 200);
  assert.ok(first.headers.get("x-robots-tag")?.includes("noindex"));
  await first.body?.cancel();
  await request("/api/admin/auth/logout", 200, tenant, {});
  const revoked = await visit();
  assert.equal(revoked.status, 404);
  await revoked.body?.cancel();
  console.log("通过 实际 HTTP 管理员与租户鉴权、预览授权与撤销、跨站拦截和上线门禁");
}

/** 从登录表单进入建站历史，分别核对操作权限及预览标签页。 */
async function inspectUI(browser: Browser, origin: string, paths: ReturnType<typeof mirror>, admin: boolean) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 960 }, locale: "zh-CN" });
  try {
    await context.route("**/*", route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    const errors: string[] = [];
    page.on("pageerror", e => errors.push(e.name));
    await page.goto(origin);
    await page.getByPlaceholder("管理员或租户子账号").fill(admin ? "admin" : username);
    await page.getByPlaceholder("输入账号密码").fill(password);
    await page.locator("button.login-button").click();
    await page.getByRole("menuitem", { name: /企业画像/ }).first().click();
    const card = page.locator(".ant-card").filter({ hasText: "建站版本与审批" }).last();
    await card.waitFor();
    const preview = card.getByRole("button", { name: /预览候选/ }).first();
    await preview.waitFor();
    const approve = card.getByRole("button", { name: /批准发布/ });
    if (admin) await approve.waitFor({ state: "attached" });
    assert.equal(await approve.count(), admin ? 1 : 0);
    if (admin && paths.latest.outcome === "blocked") assert.ok(await approve.isDisabled());
    await preview.evaluate(el => el.scrollIntoView({ block: "center" }));
    await page.screenshot({ path: join(paths.files.dir, "browser", admin ? "console-admin.png" : "console-tenant.png") });
    const [tab] = await Promise.all([context.waitForEvent("page", { timeout: 12000 }), preview.click()]);
    await tab.locator(".sf-storefront").waitFor({ timeout: 12000 });
    assert.ok(tab.url().startsWith(origin + "/preview/" + slug + "/" + id + "/"));
    if (errors.length) console.error("页面脚本异常", errors);
    assert.equal(errors.length, 0);
    console.log("通过 后台浏览器实测", admin ? "管理员" : "已分配租户", "预览候选");
  } finally { await context.close(); }
}

/** 使用独立服务进程，并校验临时目录范围后回收所有测试资料。 */
async function verifyStagedSite() {
  if (!slug || !id || !/^[a-z0-9-]+$/.test(slug)) throw new Error("用法 pnpm test:staging <slug> <run_id>");
  assert.match(distribution, /^\.next(?:-[a-z0-9-]+)?$/i);
  assert.ok(existsSync(join(platform, distribution, "BUILD_ID")), "请先构建管理后台");
  const port = await pickPort();
  const tmp = mkdtempSync(join(tmpdir(), "sf-build-acceptance-"));
  const origin = "http://" + local + ":" + port;
  try {
    const paths = mirror(tmp);
    phase = "启动隔离生产服务";
    const server = spawn(process.execPath, [join(platform, "node_modules/next/dist/bin/next"), "start", "--hostname", local,
      "--port", String(port)], {
      cwd: platform, stdio: "ignore", windowsHide: true, env: {
        ...Object.fromEntries(Object.entries(process.env).filter(([key]) =>
          /^(?:PATH|PATHEXT|SystemRoot|TEMP|TMP|USERPROFILE|LOCALAPPDATA|ProgramFiles(?:\(x86\))?)$/i.test(key))),
        NODE_ENV: "production", PORT: String(port), SITEFORGE_NEXT_DIST_DIR: distribution, SITEFORGE_ROOT: tmp,
        SITEFORGE_DATABASE_URL: "", SITEFORGE_REDIS_URL: "", SITEFORGE_AUTH_SECRET: randomBytes(32).toString("hex"),
        SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD: password, SITEFORGE_BOOTSTRAP_TENANT_PASSWORD: password,
        AGENT_PROVIDER: "", MASTRA_API_URL: "", RAKAZO_URL: "", SITEFORGE_SKELETON_LIVE_CRAWL: "off",
      },
    });
    try {
      const deadline = Date.now() + 30000;
      for (;;) {
        if (server.exitCode !== null || Date.now() > deadline) throw new Error("服务启动失败");
        const ok = await fetch(origin + "/healthz", { signal: AbortSignal.timeout(2500) }).then(r => r.ok).catch(() => false);
        if (ok) break;
        await delay(200);
      }
      phase = "核对生产页面和 SEO/GEO";
      const site = await inspectDocumentRoutes(origin, paths);
      phase = "隔离账号和接口验收";
      await inspectRoles(origin, paths);
      phase = "后台浏览器登录";
      mkdirSync(join(paths.files.dir, "browser"), { recursive: true });
      const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "msedge", headless: true });
      try {
        for (const admin of [true, false]) {
          phase = admin ? "管理员工作台" : "租户工作台";
          await inspectUI(browser, origin, paths, admin);
        }
      } finally { await browser.close(); }
      phase = "隔离询盘路由";
      const test_inquiries = await inspectLocalInquiries(origin, paths, site);
      writeJson(join(paths.files.dir, "staging.json"), { test_inquiries, run_id: id, checked_at: new Date().toISOString(),
        admin: true, tenant: true, preview: true, revoked: true, cross_tenant_denied: true,
        blocked_approval_checked: paths.latest.outcome === "blocked", isolated: true });
    } finally {
      if (server.exitCode === null && server.pid) {
        const stopped = once(server, "exit");
        server.kill();
        await stopped;
      }
    }
  } finally {
    assert.ok(dirname(tmp) === tmpdir() && basename(tmp).startsWith("sf-build-acceptance-"));
    rmSync(tmp, { recursive: true, force: true, maxRetries: 4 });
  }
}

verifyStagedSite().catch((error: unknown) => {
  const line = error instanceof Error && error.stack?.split("\n").find(s => s.includes("test-staged-site.ts:"));
  const info = error instanceof Error && error.message.match(/HTTP \d+, expected \d+|Timeout \d+ms|ENOENT|EACCES/)?.[0];
  console.error(phase, info ?? "未通过", line ?? "");
  process.exitCode = 1;
});
