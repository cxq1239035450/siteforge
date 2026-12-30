/** 使用一次性站点和独立的本地 Next 进程，验证真实代理、SSR、签名探测及故障回滚。 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { request } from "node:http";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { CompiledTenantSiteSchema, VitalTicketSchema } from "../packages/contracts/src";
import { SiteGeneratorEngine, resolveTenantWorkspacePaths } from "../packages/generator/src";
import { buildFiles, fileSetHash, writeJson } from "../apps/platform/src/lib/build-files";
import { probeHeader, type createInquiryProbe } from "../apps/platform/src/lib/inquiry-probe";
import { guardLiveRelease, inspectLive, liveTarget } from "../apps/platform/src/lib/live-check";
import { runLighthouse } from "../apps/platform/src/lib/lighthouse-budget";
import { defaultSchedule } from "../apps/platform/src/lib/site-ops";
import { deployment, pinLiveVersion, promoteVersion } from "../apps/platform/src/lib/release-store";
import { seedDashboardSample, verifyDashboardUi, verifyWallDispatch } from "./test-dashboard-ui";

const platform = resolve("apps/platform");
const dist = process.env.SITEFORGE_NEXT_DIST_DIR || ".next";
assert.ok(existsSync(join(platform, dist, "BUILD_ID")), "请先在相同的 SITEFORGE_NEXT_DIST_DIR 下执行 pnpm build:platform");
const load = createRequire(join(platform, "package.json"));
const server = createServer();
server.listen(0, "127.0.0.1");
await once(server, "listening");
const address = server.address();
assert.ok(address && typeof address !== "string");
const port = address.port;
server.close();
await once(server, "close");
const root = mkdtempSync(join(tmpdir(), "sf-test-live-"));
const slug = "demo-industrial";
const paths = resolveTenantWorkspacePaths(root, slug);
const origin = "https://example-automation.com";
const hostname = new URL(origin).hostname;
const env: NodeJS.ProcessEnv = {};
for (const key of ["SYSTEMROOT", "SystemRoot", "WINDIR", "PATH", "Path", "PATHEXT", "HOME", "USERPROFILE", "LOCALAPPDATA",
  "TMPDIR", "TMP", "TEMP", "APPDATA", "COMSPEC"]) if (process.env[key]) env[key] = process.env[key];
Object.assign(env, {
  NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1", SITEFORGE_NEXT_DIST_DIR: dist,
  SITEFORGE_AUTH_SECRET: randomUUID(), SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD: randomUUID(),
  SITEFORGE_BOOTSTRAP_TENANT_PASSWORD: randomUUID(), SITEFORGE_ROOT: root,
  SITEFORGE_LIVE_ORIGINS: JSON.stringify({ [slug]: origin }), SITEFORGE_AUTO_ROLLBACK: "1",
  SITEFORGE_PROBE_SECRET: randomUUID(), SITEFORGE_SMTP_HOST: "", SITEFORGE_TEST_INBOX: "",
  SITEFORGE_SMTP_USER: "", SITEFORGE_SMTP_PASS: "", SITEFORGE_MAIL_TO: "", SITEFORGE_SCHEDULER: "0",
  SITEFORGE_REDIS_URL: "", SITEFORGE_DATABASE_URL: "", SITEFORGE_VITALS_SECRET: "", SITEFORGE_LIGHTHOUSE_CLI: "", AGENT_PROVIDER: "",
  MASTRA_API_URL: "", MASTRA_API_KEY: "", RAKAZO_URL: "", CRAWLER_HUB_URL: "",
});
Object.assign(process.env, env);

/** 只连接回环地址。用真实客户 Host 测试租户转发，不访问示例域名。 */
async function local(url: string, probe?: ReturnType<typeof createInquiryProbe>) {
  return localHttp(url, { "x-siteforge-live-check": "1", ...(probe ? { [probeHeader]: probe.signature } : {}) },
    probe && JSON.stringify(probe.body));
}

/** 将示例域名映射到同一个临时 Next 端口，发送完整的 HTTP 请求验证服务端接收条件。 */
async function localHttp(url: string, headers: Record<string, string>, body?: string) {
  const target = new URL(url, origin);
  assert.equal(target.origin, origin);
  return new Promise<{ status: number; text: string; release?: string; cache?: string }>((resolveRequest, reject) => {
    const req = request({
      host: "127.0.0.1", port, path: target.pathname, method: body ? "POST" : "GET", signal: AbortSignal.timeout(15_000),
      headers: { host: hostname, "accept-encoding": "identity", ...headers,
        ...(body ? { "content-type": "application/json", "content-length": Buffer.byteLength(body) } : {}) },
    }, res => {
      const chunks: Buffer[] = [];
      res.on("error", reject);
      res.on("data", chunk => chunks.push(chunk));
      res.on("end", () => resolveRequest({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString("utf8"),
        release: res.headers["x-siteforge-release"]?.toString(), cache: res.headers["cache-control"] }));
    });
    req.on("error", reject);
    req.end(body);
  });
}

/** 使用一次性数据库命名空间测试 SSR 的真实签发与接收，不读取项目数据库。 */
async function withFieldStore(run: () => Promise<void>) {
  if (!process.env.SITEFORGE_TEST_DATABASE_URL) return run();
  const url = new URL(process.env.SITEFORGE_TEST_DATABASE_URL);
  assert.ok(["postgres:", "postgresql:"].includes(url.protocol) && ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) && !url.search);
  const { Client } = load("pg") as typeof import("../apps/platform/node_modules/@types/pg");
  const client = new Client({ connectionString: url.href });
  const schema = "sf_live_" + randomUUID().replaceAll("-", "");
  await client.connect();
  try {
    await client.query("CREATE SCHEMA " + schema);
    try {
      url.searchParams.set("options", "-c search_path=" + schema);
      env.SITEFORGE_DATABASE_URL = url.href;
      env.SITEFORGE_VITALS_SECRET = randomUUID();
      await run();
      const result = await client.query("SELECT SUM(samples)::int AS count FROM " + schema + ".sf_vital_histogram");
      assert.equal(result.rows[0].count, 1);
    } finally { await client.query("DROP SCHEMA " + schema + " CASCADE"); }
  } finally { await client.end(); }
}

/** 正式 SSR 面向访客签发票据。预览与拒绝跟踪信号均不下发，撤销开关后不再接收。 */
async function checkFieldEndpoint(release: string) {
  const schedule = join(paths.artifactsDir, "operations/schedule.json");
  const home = liveTarget(root, slug).home;
  const ticketIn = (s: string) => /"ticket":(\{[^{}]{1,1024}\})/.exec(s.replaceAll('\\"', '"'))?.[1];
  assert.ok(!ticketIn((await localHttp(home, {})).text));
  writeJson(schedule, { ...defaultSchedule, field_vitals: true });
  try {
    assert.ok(!ticketIn((await local(home)).text));
    assert.ok(!ticketIn((await localHttp(home, { dnt: "1" })).text));
    assert.ok(!ticketIn((await localHttp(home, { "sec-gpc": "1" })).text));
    const preview = await localHttp("/sites/" + slug + "/" + liveTarget(root, slug).locale,
      { host: "127.0.0.1:" + port, "x-siteforge-public-host": hostname });
    assert.equal(preview.status, 200);
    assert.ok(!ticketIn(preview.text));
    assert.ok(preview.text.includes('href="/sites/' + slug + '/en'));
    const doc = await localHttp(home, {});
    assert.equal(doc.status, 200);
    assert.match(doc.cache ?? "", /no-store/);
    const raw = ticketIn(doc.text);
    assert.ok(raw, "正式文档应带有短期签名票据");
    const ticket = VitalTicketSchema.parse(JSON.parse(raw));
    assert.equal(ticket.release, release);
    assert.equal(ticket.slug, slug);
    const body = JSON.stringify({ ticket, name: "LCP", value: 1300 });
    const endpoint = "/api/vitals";
    const headers = { origin, "sec-fetch-site": "same-origin" };
    assert.equal((await localHttp(endpoint, { ...headers, origin: "https://unrelated.invalid" }, body)).status, 403);
    assert.equal((await localHttp(endpoint, headers, body)).status, 204);
    assert.equal((await localHttp(endpoint, headers, body)).status, 403);
    writeJson(schedule, defaultSchedule);
    assert.equal((await localHttp(endpoint, headers, JSON.stringify({ ticket, name: "CLS", value: 0 }))).status, 403);
    console.log("正式页面签名、匿名上报、隐私信号、跨域隔离、去重和停用验证通过");
  } finally { writeJson(schedule, defaultSchedule); }
}

/** 在测试根目录生成自带位置标记的只读页面，验证浏览器选区与同源策略。 */
function seedForgePreview(tenant = "preview-fixture") {
  const id = randomUUID();
  const files = buildFiles(root, tenant, id);
  const original = JSON.parse(readFileSync(paths.dossierFile, "utf8"));
  writeJson(files.source.dossierFile, { ...original, tenantId: tenant, domain: "https://preview-fixture.example.com" });
  const out = join(files.dir, "candidate/site/out");
  const src = join(files.source.siteDir, "src");
  mkdirSync(out, { recursive: true });
  mkdirSync(src, { recursive: true });
  writeJson(join(src, "data/dossier.json"), JSON.parse(readFileSync(files.source.dossierFile, "utf8")));
  cpSync(src, join(files.dir, "candidate/site/src"), { recursive: true });
  writeFileSync(join(out, "en.html"), '<!doctype html><html lang="en"><body><main><section data-sf-section="intro" data-sf-source="src/app/en/page.tsx:3:1" data-sf-component="Intro"><h1>Fixture heading</h1></section></main><script>document.title="Unexpected script"</script></body></html>');
  writeJson(join(files.source.artifactsDir, "forge-candidate.json"), { id, locale: "en", hash: fileSetHash([out]),
    source_hash: fileSetHash([src]), visual_score: 89, pages: 1 });
  pinLiveVersion(files.source);
  return tenant;
}

/** 只给临时工作区放入测试原件和用作浏览器显示校验的样例图片。 */
function seedReviewFiles() {
  const dossier = JSON.parse(readFileSync(paths.dossierFile, "utf8"));
  const product = dossier.products[0];
  delete product.verifiedSource;
  delete product.reviewNote;
  product.mediaAssets = [{ path: "/media/preview.webp", alt: { en: "Fixture" }, verifiedSource: "sample.md#image1" }];
  mkdirSync(join(paths.rawDir, "materials"), { recursive: true });
  mkdirSync(paths.rawMediaDir, { recursive: true });
  cpSync(join(platform, "public/runway/piece-1.webp"), join(paths.rawMediaDir, "preview.webp"));
  writeJson(paths.dossierFile, dossier);
}

/** 在隔离站点从管理员实际界面确认商品，核验原件可读、图片可用和签署不切换线上版本。 */
async function verifyCatalogUi(page: import("playwright-core").Page, base: string, admin: boolean) {
  const active = deployment(paths)?.active?.id;
  await page.goto(base + "/?tab=enterprise&sub=profile&site=" + slug);
  await page.getByText("资料健康度与待补缺口", { exact: true }).waitFor();
  const review = page.getByRole("button", { name: "逐款核对原件" });
  if (!admin) {
    assert.equal(await review.count(), 0);
    return;
  }
  await review.click();
  await page.getByText("待人工核对 · 已确认 0 / 1 款").waitFor();
  await page.getByText(/缺少企业原件/).waitFor();
  await page.getByLabel("选择补传文件").setInputFiles({ name: "sample.md", mimeType: "text/markdown",
    buffer: Buffer.from("模拟原件 AP-400，限临时站点验收") });
  await page.getByRole("button", { name: "补传原件" }).click();
  const uploaded = page.waitForResponse(res => res.url().endsWith("/catalog-review") && res.request().method() === "PUT");
  await page.locator(".ant-popconfirm .ant-btn-primary").click();
  assert.equal((await uploaded).status(), 200);
  await page.getByText(/缺少企业原件/).waitFor({ state: "hidden" });
  const select = page.getByRole("combobox", { name: "选择核对原件" });
  await select.press("ArrowDown");
  await select.press("Enter");
  await page.getByText("模拟原件 AP-400，限临时站点验收").waitFor();
  const image = page.getByAltText("preview.webp").first();
  await image.waitFor();
  await image.evaluate(async element => { await (element as HTMLImageElement).decode(); });
  await page.getByLabel("原件上的款号或品名").fill("AP-400");
  await page.getByLabel("原件定位").fill("p1@AP-400");
  await page.getByText("品名、品类、摘要、规格和属性与原件相符").click();
  await page.getByText("已逐张确认产品实拍及来源").click();
  await page.getByRole("button", { name: "保存本款确认" }).click();
  await page.getByText(/admin 已核对/).waitFor();
  await page.getByText("已核对电话、邮箱、地址与其他联络渠道").click();
  await page.getByText(/已核实背书及其来源|确认无客户背书/).click();
  await page.getByRole("button", { name: "签署原件复核记录" }).click();
  await page.locator(".ant-popconfirm .ant-btn-primary").click();
  await page.getByText("已签署 · 已确认 1 / 1 款").waitFor();
  assert.equal(deployment(paths)?.active?.id, active);
  assert.equal(JSON.parse(readFileSync(join(paths.dossierDir, "catalog-review.json"), "utf8")).signed_by, "admin");
  console.log("管理员通过浏览器查看企业原件与图片、逐款确认和签署通过，未切换正式版本");
}

/** 在临时目录实际准备示例资料，浏览器仅模拟 CLI 状态和队列回执，不创建真实任务。 */
async function verifyForgeReuseUi(page: import("playwright-core").Page, base: string) {
  for (const file of ["docs/velaire/design-brief.txt", "workspaces/velaire-studio-lab/dossier/raw/materials/collection.json",
    "workspaces/velaire-studio-lab/dossier/raw/materials-draft.json",
    ...Array.from({ length: 6 }, (_, i) => "apps/platform/public/runway/look-" + (i + 1) + ".webp")]) {
    cpSync(resolve(file), join(root, file));
  }
  const ready = base + "/api/admin/sites/readiness?probe=1";
  const endpoint = base + "/api/admin/sites";
  const sent: Array<Record<string, unknown>> = [];
  const acknowledgements = new Map<string, object>();
  const taskUrl = (url: URL) => url.pathname.endsWith("/build-versions") && url.searchParams.has("task");
  await page.route(ready, route => route.fulfill({ json: { code: 0, data: {
    providers: ["codex-cli", "agy-cli"], default_provider: "codex-cli",
    logins: { "codex-cli": "ok", "agy-cli": "ok" }, database: true, redis: true, workers: 1,
  } } }));
  await page.route(endpoint, async route => {
    if (route.request().method() !== "POST") return route.fallback();
    const body = route.request().postDataJSON() as Record<string, unknown>;
    sent.push(body);
    if (body.forge_provider === "codex-cli" && sent.length <= 2)
      return route.fulfill({ status: 409, json: { code: 409, message: "模拟第一条冲突" } });
    const task = { id: randomUUID(), tenant: body.slug, state: "paused", kind: "build", stage: "模拟排队",
      build: { mode: "forge", provider: body.forge_provider, progress: 0 }, events: [] };
    acknowledgements.set(task.id, task);
    return route.fulfill({ status: 202, json: { code: 0, data: { task } } });
  });
  await page.route(taskUrl, route => route.fulfill({ json: {
    code: 0, data: acknowledgements.get(new URL(route.request().url()).searchParams.get("task")!),
  } }));
  try {
    await page.getByRole("button", { name: "同资料建站" }).click();
    await page.getByRole("button", { name: "读取并核对资料" }).click();
    await page.getByText(/3 个分类 · 6 款产品 · 6 张独立图片/).waitFor();
    await page.getByRole("checkbox", { name: "AGY CLI", exact: true }).check();
    await page.getByRole("button", { name: "提交 2 个源码任务" }).click();
    await page.getByText(/模拟第一条冲突/).waitFor();
    await page.getByText("已排队", { exact: true }).first().waitFor();
    assert.equal(sent.length, 2);
    assert.notEqual(sent[0].slug, sent[1].slug);
    for (const field of ["materials", "design_brief", "locales", "domain", "upload_id"])
      assert.ok(JSON.stringify(sent[0][field]) === JSON.stringify(sent[1][field]), "两任务输入不一致");
    await page.getByRole("button", { name: "提交 1 个源码任务" }).click();
    await page.locator(".ant-modal:visible").waitFor({ state: "hidden" });
    assert.equal(sent.filter(item => item.forge_provider === "agy-cli").length, 1);
    assert.equal(sent.filter(item => item.forge_provider === "codex-cli").length, 2);
    assert.equal(acknowledgements.size, 2);
    console.log("管理员实际复用六款资料、两路模拟提交和单任务重试通过");
  } finally {
    await page.unroute(ready);
    await page.unroute(endpoint);
    await page.unroute(taskUrl);
  }
}

/** 临时账户经真实登录页进入控制台，逐项核验入口和角色差异。 */
async function browserSmoke() {
  const { chromium } = await import("playwright-core");
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "msedge", headless: true });
  const base = "http://127.0.0.1:" + port;
  const sourceSite = seedForgePreview();
  seedForgePreview("other-preview");
  seedReviewFiles();
  seedDashboardSample(root);
  try {
    for (const admin of [true, false]) {
      const context = await browser.newContext({ viewport: { width: 1440, height: 945 } });
      const page = await context.newPage();
      const errors: string[] = [];
      page.on("pageerror", error => {
        const tab = new URL(page.url()).searchParams.get("sub") || "home";
        const message = error.message.replace(/https?:\/\/\S+|[\w-]{28,}/g, "[已隐藏]").slice(0, 180);
        const frames = error.stack?.match(/[\w.-]+\.js:\d+:\d+/g)?.slice(0, 10) ?? [];
        const event = [tab, error.name, message, ...frames].join(" · ");
        errors.push(event);
        console.error("浏览器页面异常", event);
      });
      page.setDefaultTimeout(12_000);
      await context.route("**/*", route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
      await page.goto(base);
      await page.locator('input[autocomplete="username"]').fill(admin ? "admin" : "demo_operator");
      await page.locator('input[autocomplete="current-password"]').fill(
        admin ? env.SITEFORGE_BOOTSTRAP_ADMIN_PASSWORD! : env.SITEFORGE_BOOTSTRAP_TENANT_PASSWORD!);
      const login = page.waitForResponse(res => res.url().endsWith("/api/admin/auth/login"));
      await page.locator('#loginPage button[type="submit"]').click();
      assert.equal((await login).status(), 200);
      await page.locator("#loginPage").waitFor({ state: "hidden" });
      await verifyDashboardUi(page, base, admin, slug);
      if (!admin) {
        const temporary = resolveTenantWorkspacePaths(root, slug);
        mkdirSync(temporary.inquiriesDir, { recursive: true });
        const dossier = JSON.parse(readFileSync(temporary.dossierFile, "utf8"));
        writeJson(temporary.draftProposalsFile, {
          generatedAt: new Date().toISOString(), policy: "draft-pr-review", proposals: [{
            status: "draft_pending_review", productSlug: dossier.products[0].slug,
            proposedFaq: { question: { zh: "如何核对产品型号？" }, answer: { zh: "请核对产品铭牌上的型号。" } },
            groundedSourceRefs: ["fixture-product-spec"],
          }],
        });
        writeFileSync(temporary.inquiriesFile, JSON.stringify({
          id: randomUUID(), tenant_id: slug, locale: "en", status: "new", received_at: new Date().toISOString(),
          full_name: "Private buyer", email: "buyer@example.test", phone: "", requirements: "Private inquiry",
          product_context: { product_name: "临时询盘产品" },
        }) + "\n", { flag: "wx" });
      }
      await verifyWallDispatch(page, base, admin, slug);
      await page.goto(base + "/?tab=builder&sub=sites&site=" + slug);
      await page.getByText("新建与站点管理", { exact: true }).first().waitFor();
      const create = page.getByRole("button", { name: /新建自动化站点/ });
      const block = page.getByRole("button", { name: "区块锻造" });
      const reuse = page.getByRole("button", { name: "同资料建站" });
      const compare = page.getByRole("button", { name: "源码站对照" });
      if (admin) {
        await verifyForgeReuseUi(page, base);
        await compare.click();
        await page.getByText("企业档案相同", { exact: true }).waitFor();
        for (const named of [sourceSite, "other-preview"]) {
          const preview = page.frameLocator('iframe[title$="源码预览 ' + named + '"]');
          await preview.getByText("Fixture heading").first().waitFor();
          assert.notEqual(await preview.locator("body").evaluate(node => node.ownerDocument.title), "Unexpected script");
        }
        await page.getByText("手机 375", { exact: true }).click();
        await page.waitForFunction(() => [...document.querySelectorAll<HTMLIFrameElement>(".sf-compare-pane iframe")]
          .filter(frame => frame.contentWindow?.innerWidth === 375).length === 2);
        await page.locator(".sf-compare .ant-modal-close").press("Escape");
        await page.locator(".sf-compare").waitFor({ state: "hidden" });
        await create.click();
        await page.getByText("AI 源码定制模式").click();
        await page.getByText(env.SITEFORGE_DATABASE_URL ? /缺少.*Redis.*CLI/ : /缺少.*PostgreSQL.*Redis/).waitFor();
        assert.equal(await page.locator('input[type="radio"][value="agy-cli"]').isDisabled(), true);
        await page.keyboard.press("Escape");
        await page.getByText("AI 源码定制模式").waitFor({ state: "hidden" });
        await page.goto(base + "/?tab=maintenance&sub=studio&site=" + slug);
        await block.click();
        await page.getByText(/生成需要视觉模型/).waitFor();
        console.log("管理员双轨向导、资料复用、双站只读对照、配置提示和区块抽屉通过");
      } else {
        assert.equal(await create.count(), 0);
        assert.equal(await reuse.count(), 0);
        assert.equal(await compare.count(), 0);
        await page.goto(base + "/?tab=maintenance&sub=studio&site=" + slug);
        await page.locator("#layoutPage").waitFor();
        assert.equal(await block.count(), 0);
      }
      await page.goto(base + "/?tab=maintenance&sub=flywheel&site=" + slug);
      await page.getByText("运维巡检与 FAQ 飞轮", { exact: true }).first().waitFor();
      const operations = page.getByRole("button", { name: "线上检查与定时任务" });
      if (admin) {
        await operations.click();
        await page.getByText("调度未启动", { exact: true }).waitFor();
        await page.getByText("定时任务与预算", { exact: true }).waitFor();
        await page.goto(base + "/?tab=maintenance&sub=studio&site=" + sourceSite);
        const frame = page.frameLocator('iframe[title="源码预览 ' + sourceSite + '"]');
        await frame.locator("[data-sf-studio-overlay]").waitFor({ state: "attached" });
        await frame.getByText("Fixture heading").click();
        await page.getByText(/src\/app\/en\/page\.tsx · 第 3 行/).waitFor();
        const preview = page.frames().find(f => f.url().includes("/forge-preview/"));
        assert.ok(preview);
        assert.notEqual(await preview.title(), "Unexpected script");
        await page.getByText("批准独立交付", { exact: true }).waitFor();
        console.log("运维状态、源码预览、选区定位和审批入口通过");
      } else {
        assert.equal(await operations.count(), 0);
        console.log("租户登录和管理入口隔离通过");
      }
      await verifyCatalogUi(page, base, admin);
      assert.deepEqual(errors, []);
      await context.close();
    }
  } finally { await browser.close(); }
}

/** 用生成器实际写出的搜索元数据进行发布，再模拟一次损坏的站点地图。 */
async function smoke() {
  cpSync(resolve("tests/fixtures/workspaces", slug), paths.workspaceDir, { recursive: true });
  const compiled = CompiledTenantSiteSchema.parse(JSON.parse(readFileSync(paths.siteCompiledJsonFile, "utf8")));
  const publicRoot = join(paths.siteDir, "public");
  mkdirSync(publicRoot, { recursive: true });
  const generator = new SiteGeneratorEngine();
  writeFileSync(join(publicRoot, "robots.txt"), generator.generateRobotsTxt(compiled));
  writeFileSync(join(publicRoot, "sitemap.xml"), generator.generateSitemapXml(compiled));
  writeJson(join(root, "apps/platform/data/registry.json"), {
    tenants: { [slug]: { tenantId: slug, domain: origin, locales: compiled.locales, defaultLocale: compiled.defaultLocale,
      hostnames: [hostname] } }, hostnameMap: { [hostname]: slug },
  });
  const initial = pinLiveVersion(paths).active!.id;
  const valid = randomUUID();
  promoteVersion(paths, paths.siteDir, valid, "test");
  const child = spawn(process.execPath, [load.resolve("next/dist/bin/next"), "start", "-H", "127.0.0.1", "-p", String(port)], {
    cwd: platform, env, windowsHide: true, stdio: ["ignore", "ignore", "pipe"],
  });
  let stderr = "";
  child.stderr.on("data", chunk => { stderr = (stderr + String(chunk)).slice(-6000); });
  const closed = once(child, "close");
  try {
    let ready = false;
    for (let attempt = 0; attempt < 90 && child.exitCode === null; attempt++) {
      if ((await local("/healthz").catch(() => undefined))?.status === 200) { ready = true; break; }
      await delay(200);
    }
    assert.ok(ready, "独立 Next 实例未启动 " + (stderr.match(/EADDRINUSE|MODULE_NOT_FOUND|ENOENT|EACCES/)?.[0] ?? ""));
    for (const route of ["block-forge", "forge-edit", "operations", "catalog-review"]) {
      const res = await local("/api/admin/sites/" + slug + "/" + route);
      assert.equal(res.status, 401, "未登录请求 " + route);
    }
    const report = await guardLiveRelease(root, slug, valid, initial, local);
    assert.equal(report?.ok, true);
    assert.equal(report.inquiry, "verified");
    assert.equal(report.mail, "not-configured");
    assert.equal(existsSync(paths.inquiriesFile), false);
    const home = await local(liveTarget(root, slug).home);
    assert.ok(home.text.includes('href="/en'), "正式导航应指向客户域名的外部路径");
    assert.ok(!home.text.includes('href="/sites/' + slug + '/en'), "正式导航不得包含内部预览路径");
    console.log("正式代理、租户 SSR、发布版本、canonical、robots、sitemap 和签名询盘通过");
    const broken = randomUUID();
    writeFileSync(join(publicRoot, "sitemap.xml"), "<urlset></urlset>");
    promoteVersion(paths, paths.siteDir, broken, "test");
    await assert.rejects(guardLiveRelease(root, slug, broken, valid, local), /站点地图.*已回滚/);
    assert.equal(deployment(paths)?.active?.id, valid);
    const recovered = await inspectLive(liveTarget(root, slug), local);
    assert.equal(recovered.ok, true);
    assert.equal(recovered.release, valid);
    assert.equal(existsSync(paths.inquiriesFile), false);
    console.log("不完整站点地图触发回滚，旧版重新验证通过，未写入正式询盘");
    if (env.SITEFORGE_DATABASE_URL) await checkFieldEndpoint(valid);
    else assert.equal((await localHttp("/api/vitals", { origin }, "{}")).status, 404);
    if (process.env.SITEFORGE_TEST_BROWSER === "1") await browserSmoke();
    if (process.env.SITEFORGE_TEST_LIGHTHOUSE_CLI) {
      process.env.SITEFORGE_LIGHTHOUSE_CLI = process.env.SITEFORGE_TEST_LIGHTHOUSE_CLI;
      const target = liveTarget(root, slug);
      const home = "http://127.0.0.1:" + port + "/sites/" + slug + "/" + target.locale;
      const report = await runLighthouse({ ...target, home }, defaultSchedule);
      assert.ok(report.lcp_ms !== null && report.cls !== null && report.accessibility !== null, report.failures.join("，"));
      assert.equal(report.ok, report.lcp_ms <= defaultSchedule.max_lcp_ms && report.cls <= defaultSchedule.max_cls &&
        report.accessibility >= defaultSchedule.min_accessibility);
      assert.equal(report.failures.length === 0, report.ok);
      console.log("本机临时样例站 Lighthouse 指标", { lcp: report.lcp_ms, cls: report.cls, accessibility: report.accessibility,
        withinBudget: report.ok, failures: report.failures });
    }
  } catch (error) {
    if (stderr.includes("Error")) console.error("Next 错误类型", stderr.match(/\b[\w.]*Error(?=:)/g)?.slice(-4));
    throw error;
  } finally {
    if (child.exitCode === null) child.kill("SIGTERM");
    await closed;
  }
}

try { await withFieldStore(smoke); }
finally { rmSync(root, { recursive: true, force: true, maxRetries: 4, retryDelay: 150 }); }
