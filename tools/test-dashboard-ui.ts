import assert from "node:assert/strict";
import { cpSync, mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Locator, Page } from "playwright-core";
import { resolveTenantWorkspacePaths } from "../packages/generator/src";
import { writeJson } from "../apps/platform/src/lib/build-files";

const demoSlug = "bellmont-valves";

/** 在临时测试根目录建独立样本站，不读取机器上的真实客户资料。 */
export function seedDashboardSample(root: string) {
  const paths = resolveTenantWorkspacePaths(root, demoSlug);
  cpSync(resolve("tests/fixtures/workspaces/demo-industrial"), paths.workspaceDir, { recursive: true });
  for (const file of [paths.dossierFile, paths.siteCompiledJsonFile]) {
    const source = JSON.parse(readFileSync(file, "utf8"));
    writeJson(file, { ...source, tenantId: demoSlug, domain: "https://bellmont-valves.example.com",
      brandName: { ...source.brandName, zh: "贝蒙阀门", en: "Bellmont Valves" } });
  }
}

/** 按需保存本次回归的浏览器原始截图。 */
async function capture(target: Page | Locator, name: string) {
  const directory = process.env.SITEFORGE_DASHBOARD_SCREENSHOTS;
  if (!directory) return;
  mkdirSync(directory, { recursive: true });
  await target.screenshot({ path: join(directory, name + ".png"), animations: "disabled" });
}

/** 检查后台主文档在桌面和手机宽度下是否存在横向溢出。 */
async function verifyWidth(page: Page) {
  // 等待 ECharts 的 ResizeObserver 完成当前视口的重绘。
  await page.waitForFunction(() => {
    const host = document.querySelector<HTMLElement>(".sf-an-v3-chart-frame .sf-echart-host");
    return !host || host.querySelector("canvas")?.clientWidth === host.clientWidth;
  }, undefined, { timeout: 5000 });
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert.ok(extra <= 1, "看板产生横向溢出 " + extra + "px");
}

/** 从逐日数据表独立计算今日和周一至今的读数，切换时保持主图粒度和时间范围。 */
async function verifyOverviewPeriods(page: Page, saveImages: boolean) {
  const dashboard = page.locator(".sf-insights");
  const overview = dashboard.locator(".sf-insight-overview");
  const chartRange = dashboard.locator(".sf-insight-chart-label");
  const originalRange = await chartRange.innerText();
  const values = overview.locator(".sf-insight-kpis strong");
  assert.ok(await overview.getByRole("radio", { name: "日", exact: true }).isChecked());
  const inlineCharts = overview.locator(".sf-insight-kpis button > div :is(svg, canvas)");
  assert.equal(await inlineCharts.count(), 0, "今日数值旁不展示小曲线");
  const daily = await values.allTextContents();
  assert.equal(daily.length, 5);
  const today = (await overview.locator(".sf-insight-date span").innerText()).slice(0, 10);
  const dayCount = new Date(today + "T00:00:00Z").getUTCDay() || 7;
  await dashboard.getByRole("button", { name: "数据表" }).click();
  const rows = dashboard.locator(".sf-an-v3-lifecycle-section tbody tr[data-row-key]");
  await rows.first().waitFor();
  const records = await rows.evaluateAll((items, count) => items.slice(0, count).map(row => {
    const cells = row.querySelectorAll("td");
    return {
      date: row.getAttribute("data-row-key"),
      counts: [
        Number(cells[1].querySelector("strong")?.textContent?.replaceAll(",", "")),
        Number.parseInt(cells[2].textContent?.replaceAll(",", "") ?? "", 10),
        Number(cells[4].textContent?.match(/询盘\s*(\d+)/)?.[1] ?? "0"),
      ],
    };
  }), dayCount);
  assert.equal(records.length, dayCount);
  assert.equal(records[0].date, today);
  assert.deepEqual(daily.slice(2), records[0].counts.map(n => n.toLocaleString("zh-CN")));
  const sums = [0, 1, 2].map(j => records.reduce((sum, row) => sum + row.counts[j], 0));
  await dashboard.getByRole("button", { name: "折线图" }).click();
  await dashboard.locator(".sf-an-v3-chart-frame canvas").first().waitFor();
  await overview.getByText("周", { exact: true }).click();
  await overview.locator(".ant-segmented-item-selected").filter({ hasText: "周" }).waitFor();
  assert.ok(await overview.getByRole("radio", { name: "周", exact: true }).isChecked());
  assert.equal(await inlineCharts.count(), 0, "本周数值旁不展示小曲线");
  assert.ok((await overview.locator(".sf-insight-date span").innerText()).startsWith(records.at(-1)!.date!));
  assert.deepEqual(await values.allTextContents(), [...daily.slice(0, 2), ...sums.map(n => n.toLocaleString("zh-CN"))]);
  assert.equal(await chartRange.innerText(), originalRange);
  if (saveImages) {
    await capture(page, "analytics-week");
    await capture(overview, "overview-week");
  }
  await overview.getByText("日", { exact: true }).click();
  await overview.locator(".ant-segmented-item-selected").filter({ hasText: "日" }).waitFor();
  assert.deepEqual(await values.allTextContents(), daily);
  assert.equal(await chartRange.innerText(), originalRange);
}

/** 核实五个指标、重点任务和底部操作区在桌面端同屏显示，不互相挤压。 */
async function verifyWallLayout(wall: Locator) {
  const issues = await wall.evaluate(root => {
    const overflows: string[] = [];
    const regions = ".sf-wall-board,.sf-wall-metrics,.sf-wall-center,.sf-wall-changes,.sf-wall-rank,.sf-wall-module,.sf-wall-focus,.sf-wall-work,.sf-wall-bulletin,.sf-wall-bottom";
    for (const node of root.querySelectorAll<HTMLElement>(regions)) {
      if (!node.clientWidth || node.closest("[inert]")) continue;
      const box = node.getBoundingClientRect();
      if (box.top < -1 || box.bottom > innerHeight + 1 || node.scrollHeight > node.clientHeight + 2 ||
          node.scrollWidth > node.clientWidth + 2) {
        overflows.push(node.className + " " + (node.dataset.module ?? "") + " " + node.scrollWidth + "×" + node.scrollHeight + " / " + node.clientWidth + "×" + node.clientHeight);
      }
    }
    return overflows;
  });
  assert.deepEqual(issues, [], JSON.stringify(wall.page().viewportSize()) + " 大屏关键区块超出首屏或内容溢出");
}

/** 以已确认的参考尺寸复核三栏位置、两侧抽屉、日表和汇总变化是否同步。 */
async function verifyDrawersAndChanges(page: Page, wall: Locator) {
  await page.setViewportSize({ width: 1448, height: 1086 });
  await capture(page, "wall-drawers");
  await verifyWallLayout(wall);
  const center = wall.locator(".sf-wall-center");
  const original = (await center.boundingBox())!;
  const nav = wall.getByRole("navigation", { name: "六大运营板块" });
  const cards = nav.locator(".sf-wall-drawer:not([inert])").getByRole("button");
  const sides = await cards.evaluateAll((items, bounds) => items.map(item => {
    const box = item.getBoundingClientRect();
    return box.right < bounds.x ? "left" : box.left > bounds.x + bounds.width ? "right" : "overlap";
  }), original);
  assert.deepEqual(sides, ["left", "left", "left", "right", "right", "right"]);
  for (const [key, text] of [
    ["analytics", /38 小时/], ["studio", /44 → 48 页/], ["seo-geo", /85 → 91 分/],
    ["structure", /44 \/ 48 页/], ["articles", /2 \/ 3 款/], ["flywheel", /134 → 103 ms/],
  ] as const) {
    assert.match(await nav.locator('[data-module="' + key + '"]').innerText(), text);
  }
  const chart = wall.getByRole("region", { name: "访问与询盘变化" });
  const totals = chart.locator(".sf-change-totals b");
  const slider = chart.getByRole("slider");
  assert.deepEqual(await totals.allTextContents(), ["671", "12", "5"]);
  assert.equal(await chart.locator("tbody tr").count(), 7);
  assert.equal(await chart.locator(".sf-change-day").count(), 7);
  await chart.getByRole("button", { name: "30 天" }).click();
  assert.deepEqual(await totals.allTextContents(), ["2,959", "17", "6"]);
  assert.equal(await chart.locator(".sf-change-day").count(), 30);
  await slider.press("Home");
  assert.equal(await slider.getAttribute("aria-valuenow"), "1");
  await slider.press("ArrowRight");
  assert.equal(await slider.getAttribute("aria-valuenow"), "2");
  await wall.getByRole("button", { name: "收起左侧运营板块" }).click();
  assert.equal(await cards.count(), 3);
  assert.ok((await center.boundingBox())!.width > original.width);
  await capture(page, "wall-right-only");
  await wall.getByRole("button", { name: "收起右侧运营板块" }).click();
  assert.equal(await cards.count(), 0);
  assert.ok((await center.boundingBox())!.width > original.width * 1.6);
  await capture(page, "wall-center-only");
  await verifyWallLayout(wall);
  await wall.getByRole("button", { name: "展开左侧运营板块" }).click();
  await wall.getByRole("button", { name: "展开右侧运营板块" }).click();
  assert.equal(await cards.count(), 6);
  assert.equal(await chart.locator(".sf-change-day").count(), 30);
  const week = chart.getByRole("button", { name: "7 天" });
  await week.click();
  assert.ok(await week.evaluate(button => {
    const style = getComputedStyle(button);
    return button.matches(":hover") && style.color !== style.backgroundColor;
  }), "鼠标停在选中的趋势周期上时，文字应保持可见");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const reveal = await wall.getByRole("button", { name: "打开 AI 对话" }).evaluate(async button => {
    (button as HTMLButtonElement).click();
    await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    const form = button.parentElement?.querySelector(".sf-wall-compose");
    const animation = form?.getAnimations().find(item => item instanceof CSSAnimation && item.animationName === "sf-wall-open");
    if (!animation || !(animation.effect instanceof KeyframeEffect)) return [];
    const frames = animation.effect.getKeyframes().map(frame => String(frame.clipPath));
    await animation.finished;
    return frames;
  });
  assert.match(reveal[0], /^inset\(0px 0px 0px 100%/, "从右侧球旁开始揭开输入框");
  assert.doesNotMatch(reveal.at(-1)!, /100%/, "输入框向左完全展开");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await capture(page, "wall-drawers-input");
  await wall.getByRole("button", { name: "收起 AI 对话" }).click();
  await wall.getByRole("button", { name: "查看近 30 天询盘来源" }).click();
  await page.getByRole("dialog").getByText("Google", { exact: true }).waitFor();
  await page.getByRole("dialog").getByText("8 条 · 47.1%").waitFor();
  await page.keyboard.press("Escape");
  await wall.getByRole("button", { name: "查看热门产品询盘明细" }).click();
  await page.getByRole("dialog").getByText("低温阀", { exact: true }).waitFor();
  await wall.getByRole("button", { name: "关闭详情" }).click();
  await page.setViewportSize({ width: 1654, height: 1186 });
  await capture(page, "wall-tall");
  await verifyWallLayout(wall);
  await page.setViewportSize({ width: 1672, height: 941 });
}

/** 按首屏展示顺序逐一打开工作区，在同一地址返回大屏。 */
async function verifyWallModules(page: Page, wall: Locator, admin: boolean) {
  const area = wall.getByRole("navigation", { name: "六大运营板块" });
  const names = ["站点数据看板", "长期对话与选区改版", "SEO/GEO 优化", "网站结构优化", "文章发布", "巡检与 FAQ 飞轮"];
  const keys = ["analytics", "studio", "seo", "structure", "articles", "flywheel"];
  const contents = [".sf-insights", ".design-studio-toolbar", ".sf-wall-seo-overview", ".sf-toolbar input", ".sf-wall-topics", ".sf-maintain .ant-table"];
  const overflows: string[] = [];
  assert.equal(await area.getByRole("button").count(), 6);
  const original = page.url();
  for (const [index, name] of names.entries()) {
    const card = area.getByRole("button").nth(index);
    assert.ok((await card.innerText()).includes(name));
    await card.click();
    const region = page.getByRole("region", { name: "当前板块：" + name, exact: true });
    await region.locator(contents[index]).first().waitFor();
    assert.equal(await region.getByRole("navigation", { name: "切换运营板块" }).getByRole("button").count(), 6);
    assert.equal(await page.locator(".sf-mcb-float-dock").count(), 0);
    await verifyWidth(page);
    if (admin) {
      await capture(page, "module-" + keys[index]);
      const desktop = page.viewportSize()!;
      await page.setViewportSize({ width: 390, height: 844 });
      await capture(page, "module-" + keys[index] + "-mobile");
      const extra = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      if (extra > 1) overflows.push(name + " 溢出 " + extra + "px");
      const nav = region.getByRole("navigation", { name: "切换运营板块" });
      assert.ok(await nav.evaluate(el => el.scrollWidth <= el.clientWidth + 1), "手机需同时看到六个板块入口");
      if (index === 1) {
        const canvas = region.locator(".design-studio-canvas-card");
        assert.ok(await canvas.evaluate(el => el.getBoundingClientRect().top < innerHeight - 120));
        await region.getByRole("button", { name: "展开编辑工具" }).click();
        await region.getByRole("combobox", { name: "页面路由选择" }).waitFor();
        await region.getByRole("button", { name: "收起工具" }).click();
      }
      await page.setViewportSize(desktop);
    }
    if (index === 0) {
      await region.getByRole("button", { name: "查看本站询盘" }).click();
      await region.getByLabel("搜索询盘").waitFor();
      await region.getByRole("group", { name: "按询盘状态筛选" }).getByRole("button").nth(1).click();
      await region.getByRole("button", { name: "返回数据看板" }).click();
      await region.locator(".sf-insights").waitFor();
    } else if (index === 1) {
      await region.getByText("手机 390", { exact: true }).first().click();
      await region.locator(".design-studio-toolbar .ant-segmented-item-selected").filter({ hasText: "手机 390" }).waitFor();
    } else if (index === 2) {
      assert.equal(await region.getByRole("button", { name: /重新扫描并生成修复草案/ }).count(), Number(admin));
      await region.getByRole("button", { name: "查看八层明细" }).click();
      await region.locator(".ant-collapse-item-active").first().waitFor();
      await region.getByRole("button", { name: "收起八层明细" }).click();
      await region.getByRole("group", { name: "按建议处理状态筛选" }).getByRole("button").nth(1).click();
    } else if (index === 3) {
      await region.getByText(/^整改建议 /).click();
      await region.getByText(/可执行网站结构整改建议/).waitFor();
      await region.getByText("结构概览", { exact: true }).click();
      await region.locator(".sf-struct-kpi-grid").waitFor();
      await region.getByText("页面明细", { exact: true }).click();
      const row = region.locator(".ant-table-row").nth(1);
      const route = await row.locator(".mono-chip").first().innerText();
      const routed = page.waitForResponse(response => {
        const url = new URL(response.url());
        return url.pathname.endsWith("/design-studio") && url.searchParams.get("route") === route;
      });
      await row.getByRole("button", { name: "打开此页" }).click();
      assert.equal((await routed).status(), 200);
      await page.locator(".design-studio-toolbar").waitFor();
    } else if (index === 4) {
      const topics = region.getByRole("region", { name: "首篇文章推荐选题" });
      assert.equal(await topics.getByRole("article").count(), 3);
      assert.equal(await topics.getByRole("button", { name: "编辑选题" }).count(), admin ? 3 : 0);
      const draft = region.locator(".sf-status-pills button").filter({ hasText: "草稿" });
      await draft.click();
      assert.ok(await draft.evaluate(button => button.classList.contains("is-active")));
      if (admin) {
        await region.locator(".sf-status-pills button").first().click();
        const topic = await topics.locator("h3").first().innerText();
        await topics.getByRole("button", { name: "编辑选题" }).first().click();
        assert.equal(await region.locator("#sf-custom-topic").inputValue(), topic);
      } else await region.getByRole("tab", { name: /AI 选题灵感/ }).click();
      await region.getByText("自定义主题 · AI 自设计生成文章").waitFor();
    } else {
      await region.getByLabel("线上巡检记录").waitFor();
      await region.getByText(/^已上线 \(/).click();
      await region.locator(".ant-segmented-item-selected").filter({ hasText: "已上线" }).waitFor();
    }
    await page.getByRole("button", { name: "返回大屏", exact: true }).click();
    await area.waitFor();
    assert.equal(page.url(), original);
  }
  assert.deepEqual(overflows, [], "操作区在手机宽度产生横向溢出");
}

/** 在禁用外部模型的临时站点验证双角色问答、收起保留、快捷键和移动端输入。 */
async function verifyWallChat(page: Page, wall: Locator, admin: boolean) {
  const launcher = wall.getByRole("button", { name: "打开 AI 对话" });
  const input = wall.getByRole("textbox", { name: "向站点 AI 提问" });
  const main = wall.locator(".sf-wall-main");
  const beforeBox = await main.boundingBox();
  const ball = (await launcher.boundingBox())!;
  const bulletin = wall.locator(".sf-wall-bulletin");
  assert.equal(await input.count(), 0);
  await launcher.click();
  await input.waitFor();
  await wall.locator(".sf-wall-compose textarea:focus").waitFor();
  const bar = (await wall.locator(".sf-wall-compose").boundingBox())!;
  assert.equal(await bulletin.isVisible(), false, "对话栏应替换同一行动态");
  assert.ok(bar.x + bar.width < ball.x && Math.abs(bar.y - ball.y) <= 1, "输入框应在悬浮球左边同一行");
  assert.deepEqual(await main.boundingBox(), beforeBox);
  assert.deepEqual(await wall.getByRole("button", { name: "收起 AI 对话" }).boundingBox(), ball);
  assert.equal(await wall.locator(".sf-wall-prompts button").count(), 2);
  await verifyWallLayout(wall);
  if (admin) {
    assert.equal(await wall.locator(".sf-wall-trend svg").count(), 3);
    await wall.getByText("占比 35.3%").waitFor();
    await capture(page, "ai-wall-compose");
    await capture(wall.locator(".sf-wall-compose"), "ai-wall-input");
  }
  await input.fill("近 30 天询盘从哪来？");
  const reply = page.waitForResponse(res => res.url().endsWith("/maintenance-copilot/chat"));
  await input.press("Enter");
  assert.equal((await reply).status(), 200);
  const log = wall.getByRole("log", { name: "问答记录" });
  await log.getByText(/未配置 AI/).waitFor();
  if (admin) assert.match(await log.innerText(), /17 条询盘.*6 条.*Google 8 条、ChatGPT 6 条、直接访问 3 条/);
  await capture(page, admin ? "ai-wall-answer" : "ai-wall-tenant-answer");
  await verifyWallLayout(wall);
  assert.deepEqual(await main.boundingBox(), beforeBox, "回答不能挤压值守大屏");
  await wall.getByRole("button", { name: "隐藏回答" }).click();
  assert.equal(await log.isVisible(), false);
  assert.ok(await input.isVisible());
  await wall.getByRole("button", { name: "展开问答记录" }).click();
  assert.ok(await log.isVisible());
  await input.fill("技术体检结果如何？");
  await input.press("Enter");
  await log.getByText(/全站 .*页，技术体检/).waitFor();
  await verifyWallLayout(wall);
  await input.fill("还有什么要跟进？");
  await wall.getByRole("button", { name: "收起 AI 对话" }).click();
  await launcher.waitFor();
  assert.ok(await bulletin.isVisible());
  assert.deepEqual(await main.boundingBox(), beforeBox);
  await page.keyboard.press("Control+k");
  assert.equal(await input.inputValue(), "还有什么要跟进？");
  assert.equal(await log.getByText(/未配置 AI/).count(), 2);
  await wall.getByRole("button", { name: "收起 AI 对话" }).click();
}

/** 从投屏进入实际工具再返回，应恢复展示方式、任务和输入记录，切换工具不得触发写操作。 */
async function verifyWallReturn(page: Page, wall: Locator) {
  await wall.locator(".sf-wall-queue .sf-wall-row").nth(1).click();
  await wall.getByRole("dialog", { name: "处理待办" }).getByRole("button", { name: "返回大屏" }).click();
  await wall.locator('[data-module="articles"]').click();
  const nav = page.getByRole("navigation", { name: "切换运营板块" });
  await nav.waitFor();
  await page.locator(".sf-wall-desk-context").getByText("本站数据").waitFor();
  await nav.getByRole("button", { name: "网站结构优化" }).click();
  await page.getByLabel("筛选页面路径或标题").waitFor();
  await page.getByRole("button", { name: "返回大屏" }).click();
  await wall.getByRole("button", { name: "退出全屏" }).waitFor();
  await wall.locator(".sf-wall-focus").getByText("核对低温阀门选型指南").waitFor();
  await wall.getByRole("button", { name: "打开 AI 对话" }).click();
  const input = wall.getByRole("textbox", { name: "向站点 AI 提问" });
  assert.equal(await input.inputValue(), "还有什么要跟进？");
  assert.equal(await wall.getByRole("log").getByText(/未配置 AI/).count(), 2);
  await input.fill("哪个产品询盘最多？");
  await input.press("Enter");
  await wall.getByRole("log").getByText(/球阀 8 条、蝶阀 5 条、低温阀 4 条/).waitFor();
  await input.fill("近 7 天访问和询盘怎么样？");
  await input.press("Enter");
  await wall.getByRole("log").getByText(/访问 671 次.*收到 12 条询盘.*其中 5 条.*此前 7 天收到 2 条/).waitFor();
  await input.fill("待跟进的询盘等了多久？");
  await input.press("Enter");
  await wall.getByRole("log").getByText(/3 条新询盘待跟进.*2 条已等至少 24 小时.*最早一条已等 38 小时/).waitFor();
  await wall.getByRole("button", { name: "收起 AI 对话" }).click();
}

/** 演练派单和办结必须完全在本地完成，由外围写入监视器验证隔离。 */
async function verifyDemoDispatch(page: Page, wall: Locator) {
  await wall.getByRole("button", { name: "AI 派单" }).click();
  const picker = wall.getByRole("group", { name: "选择派单模块" });
  await picker.waitFor();
  assert.equal(await picker.locator(".sf-dispatch-grid > div").count(), 6);
  assert.equal(await picker.getByRole("button", { name: "派给网站结构" }).getAttribute("aria-pressed"), "true");
  await capture(page, "wall-assign");
  await wall.getByRole("button", { name: "模拟派单", exact: true }).click();
  await wall.locator('[data-module="structure"][data-state="manual"]').waitFor();
  await wall.getByRole("button", { name: "查看 1 项回执" }).click();
  await wall.getByRole("button", { name: "处理关联待办" }).click();
  const dialog = wall.getByRole("dialog");
  await dialog.getByRole("button", { name: "模拟办结" }).click();
  await wall.getByRole("button", { name: "收起 AI 对话" }).click();
  assert.equal(await wall.locator(".sf-wall-queue .sf-wall-row").count(), 4);
  await wall.getByRole("button", { name: "查看全部任务" }).click();
  await dialog.getByText("球阀规格书下载失效", { exact: true }).click();
  await dialog.getByRole("button", { name: "移回待办" }).click();
  assert.equal(await wall.locator(".sf-wall-queue .sf-wall-row").count(), 5);
  await wall.getByRole("button", { name: "打开 AI 对话" }).click();
  await wall.getByRole("button", { name: "选择派单模块" }).click();
  await picker.getByRole("button", { name: "六项检查" }).click();
  assert.equal(await picker.locator('button[aria-pressed="true"]').count(), 6);
  await capture(page, "wall-assign-six");
  await wall.getByRole("button", { name: "模拟派单", exact: true }).click();
  await wall.locator('.sf-wall-module[data-state="running"]').first().waitFor();
  assert.equal(await wall.locator('.sf-wall-module[data-state="queued"]').count(), 5);
  assert.equal(await wall.getByRole("log").count(), 0);
  await wall.locator('[data-module="seo-geo"][data-state="running"]').waitFor();
  await capture(page, "wall-progress");
  await verifyWallLayout(wall);
  await wall.getByRole("button", { name: "收起 AI 对话" }).click();
  await wall.locator('[data-module="flywheel"][data-state="done"]').waitFor();
  assert.equal(await wall.locator(".sf-card-order").count(), 6);
  assert.equal(await wall.locator(".sf-wall-queue [data-order]").count(), 4);
  await capture(page, "wall-progress-results");
  await verifyWallLayout(wall);
  const desktop = page.viewportSize()!;
  await page.setViewportSize({ width: 390, height: 844 });
  await wall.getByRole("button", { name: "展开右侧运营板块" }).click();
  const mobileCard = wall.locator('[data-module="articles"] .sf-card-order');
  await mobileCard.waitFor();
  await verifyWidth(page);
  await capture(page, "wall-progress-mobile");
  await mobileCard.click();
  await dialog.getByRole("button", { name: "模拟通过", exact: true }).waitFor();
  await verifyWidth(page);
  await dialog.getByRole("button", { name: "返回大屏" }).click();
  await wall.getByRole("button", { name: "收起右侧运营板块" }).click();
  await page.setViewportSize(desktop);
  await wall.locator('.sf-wall-queue [data-review="articles"]').click();
  await dialog.getByRole("button", { name: "模拟通过", exact: true }).click();
  await capture(page, "wall-progress-approval");
  await dialog.getByRole("button", { name: "确认模拟通过" }).click();
  await wall.locator('[data-module="articles"][data-state="done"]').getByText(/模拟通过/).waitFor();
  assert.equal(await wall.locator('.sf-wall-queue [data-review="articles"]').count(), 0);
  await wall.locator('[data-module="studio"] .sf-card-order').click();
  await dialog.getByRole("button", { name: "模拟驳回", exact: true }).click();
  await dialog.getByRole("button", { name: "确认模拟驳回" }).click();
  await wall.locator('[data-module="studio"][data-state="done"]').getByText(/模拟驳回/).waitFor();
  await wall.locator('.sf-wall-queue [data-review="report"]').click();
  await dialog.getByText(/体检 91 分/).waitFor();
  await dialog.getByRole("button", { name: "确认已复核" }).click();
  await wall.locator('[data-module="seo-geo"] .sf-card-order').getByText("已复核").waitFor();
  assert.equal(await wall.locator('.sf-wall-queue [data-review="report"]').count(), 0);
  await wall.getByRole("button", { name: "打开 AI 对话" }).click();
  await wall.getByRole("button", { name: "查看 6 项回执" }).click();
  assert.equal(await wall.locator(".sf-wall-history > div:last-child .sf-order").count(), 6);
  await capture(page, "wall-assign-receipts");
  await wall.getByRole("button", { name: "清空对话" }).click();
  await wall.getByRole("button", { name: "收起 AI 对话" }).click();
}

/** 暂缓返回真实批次的最终响应，证明进度查询能独立刷新六张卡片。 */
async function verifyBatchProgress(page: Page, wall: Locator, site: string, writes: string[]) {
  const endpoint = "**/api/admin/sites/" + site + "/maintenance-copilot/orders";
  let release = () => {};
  const ready = new Promise<void>(resolve => { release = resolve; });
  let returned: Promise<void> | undefined;
  await page.route(endpoint, async route => {
    returned = (async () => {
      const response = await route.fetch();
      await ready;
      await route.fulfill({ response });
    })();
    await returned;
  });
  try {
    await wall.getByRole("button", { name: "打开 AI 对话" }).click();
    const input = wall.getByRole("textbox", { name: "向站点 AI 提问" });
    await input.fill("给六个模块全部做一次检查");
    const progress = page.waitForResponse(r => r.request().method() === "GET" &&
      r.url().includes("/maintenance-copilot/orders?id=") && r.status() === 200);
    await wall.getByRole("button", { name: "派单执行" }).click();
    writes.push("POST /api/admin/sites/" + site + "/maintenance-copilot/orders");
    await progress;
    await wall.locator(".sf-card-order").nth(5).waitFor();
    await wall.locator('.sf-card-order:is([data-state="running"],[data-state="queued"])').first().waitFor({ state: "detached" });
    assert.equal(await wall.locator('.sf-card-order[data-state="failed"]').count(), 0);
  } finally {
    release();
    await returned;
    await page.unroute(endpoint);
  }
  await wall.locator(".sf-compose-mode button:enabled").waitFor();
  await wall.getByRole("button", { name: "收起 AI 对话" }).click();
  await page.reload();
  await wall.locator('.sf-card-order').nth(5).waitFor();
  assert.equal(await wall.getAttribute("data-source"), "site");
  await verifyWallLayout(wall);
  await capture(page, "wall-progress-real");
  const report = wall.locator('.sf-wall-queue [data-review="report"]').first();
  const id = await report.getAttribute("data-order");
  await report.click();
  await wall.getByRole("dialog").getByRole("button", { name: "确认已复核" }).click();
  await wall.getByRole("dialog").waitFor({ state: "hidden" });
  writes.push("PATCH /api/admin/sites/" + site + "/maintenance-copilot/orders");
  await page.reload();
  await wall.locator(".sf-card-order").getByText("已复核").waitFor();
  assert.equal(await wall.locator('.sf-wall-queue [data-order="' + id + '"]').count(), 0);
  assert.ok(await wall.locator('.sf-wall-queue [data-column="critical"]').count());
}

/** 仅在一次性工作区执行真实派单。管理员核对后归档文章，租户确认一条跟进。 */
export async function verifyWallDispatch(page: Page, base: string, admin: boolean, tenantSlug: string) {
  const site = admin ? demoSlug : tenantSlug;
  const mutations: string[] = [];
  const watch = (request: import("playwright-core").Request) => {
    const path = new URL(request.url()).pathname;
    if (request.method() !== "GET" && path.startsWith("/api/admin/sites/")) mutations.push(request.method() + " " + path);
  };
  const url = base + "/?tab=maintenance&sub=mission-control&site=" + site;
  const wall = page.locator(".sf-wall");
  const dialog = wall.getByRole("dialog");
  page.on("request", watch);
  try {
    await page.goto(url);
    if (admin) await wall.getByRole("button", { name: "本站快照" }).click();
    await page.locator('.sf-wall[data-source="site"] .sf-wall-metrics').waitFor();
    await wall.getByRole("button", { name: "打开 AI 对话" }).click();
    const input = wall.getByRole("textbox", { name: "向站点 AI 提问" });
    const submit = wall.getByRole("button", { name: "派单执行" });
    await input.fill("我要派单");
    await input.press("Enter");
    const picker = wall.getByRole("group", { name: "选择派单模块" });
    await picker.waitFor();
    assert.equal(await picker.locator('option[value="article_draft"]').count(), admin ? 1 : 0);
    await wall.getByRole("button", { name: "关闭派单面板" }).click();
    await input.fill("处理待办事项");
    await input.press("Enter");
    await wall.getByRole("dialog", { name: "今日任务" }).waitFor();
    await dialog.getByRole("button", { name: "关闭详情" }).click();
    await input.fill("查看派单记录");
    await input.press("Enter");
    await wall.getByRole("dialog", { name: "派单记录" }).waitFor();
    await dialog.getByRole("button", { name: "关闭详情" }).click();
    assert.deepEqual(mutations, []);
    await input.fill("写一篇《工业采购选型指南》");
    if (!admin) {
      assert.equal(await submit.isDisabled(), true);
      await input.fill("分析近 7 天的访问和询盘");
    }
    const response = page.waitForResponse(r => r.url().endsWith("/maintenance-copilot/orders"));
    await submit.click();
    const result = await response;
    assert.equal(result.status(), 200);
    const data = (await result.json()).data;
    assert.equal(data.status, "review", data.summary);
    assert.equal(data.task, admin ? "article_draft" : "report");
    await wall.locator(".sf-compose-mode button:enabled").waitFor();
    await capture(page, admin ? "wall-order-article" : "wall-order-leads");
    const module = wall.locator('[data-module="' + data.module + '"]');
    await module.locator('.sf-card-order[data-state="review"]').waitFor();
    const row = wall.locator('.sf-wall-queue [data-order="' + data.id + '"]');
    assert.equal(await row.count(), 1);
    if (admin) assert.match(await row.innerText(), /工业采购选型指南/);
    await row.click();
    const action = admin ? "发布文章" : "登记已联系";
    await dialog.getByRole("button", { name: action, exact: true }).waitFor();
    if (admin) {
      const locales = dialog.getByRole("group", { name: "核对语言版本" });
      assert.equal(await locales.getByRole("button").count(), 3);
      await locales.getByText("EN", { exact: true }).click();
      await dialog.locator('section[lang="en"]').first().waitFor();
      await locales.getByText("ZH", { exact: true }).click();
    }
    assert.doesNotMatch(await dialog.innerText(), /Private buyer|buyer@example.test|Private inquiry/);
    await dialog.getByRole("button", { name: action, exact: true }).click();
    const confirm = dialog.getByRole("button", { name: "确认" + action });
    await confirm.waitFor();
    await capture(page, admin ? "wall-review-article" : "wall-review-leads");
    const writes = ["POST /api/admin/sites/" + site + "/maintenance-copilot/orders"];
    assert.deepEqual(mutations, writes);
    if (admin) {
      await dialog.getByRole("button", { name: "取消" }).click();
      await dialog.getByRole("button", { name: "返回大屏" }).click();
      await input.fill("审核文章");
      await wall.getByRole("button", { name: "核对待办" }).click();
      await dialog.getByText("工业采购选型指南", { exact: true }).first().waitFor();
      await dialog.getByRole("button", { name: "返回大屏" }).click();
      await page.reload();
      await wall.getByRole("button", { name: "本站快照" }).click();
      await row.waitFor();
      await module.locator('.sf-card-order[data-state="review"]').click();
      await dialog.getByRole("button", { name: "发布文章", exact: true }).waitFor();
      await dialog.getByRole("button", { name: "返回大屏" }).click();
      await wall.getByRole("button", { name: "查看派单记录" }).click();
      await dialog.getByRole("button", { name: "核对文章" }).click();
      await dialog.getByRole("button", { name: "发布文章", exact: true }).waitFor();
      await dialog.getByRole("button", { name: "归档草稿", exact: true }).click();
      assert.deepEqual(mutations, writes);
      await dialog.getByRole("button", { name: "确认归档草稿" }).click();
      await dialog.getByText("草稿已归档，未发布。").waitFor();
      writes.push("PATCH /api/admin/sites/" + site + "/articles/" + data.review.id);
      await dialog.getByRole("button", { name: "返回大屏" }).click();
      await module.locator('.sf-card-order[data-state="done"]').getByText(/已归档/).waitFor();
      assert.equal(await row.count(), 0);
      await capture(page, "wall-order-archived");
      await page.reload();
      await wall.getByRole("button", { name: "本站快照" }).click();
      await module.locator('.sf-card-order[data-state="done"]').waitFor();
      assert.equal(await row.count(), 0);
      await verifyBatchProgress(page, wall, site, writes);
    } else {
      await confirm.click();
      await dialog.getByText(/已登记为「已联系」/).waitFor();
      await dialog.getByRole("button", { name: "返回大屏" }).click();
      assert.equal(await wall.getByRole("log").isVisible(), false);
      await module.locator('.sf-card-order[data-state="done"]').waitFor();
      assert.equal(await row.count(), 0);
      await page.reload();
      await module.locator('.sf-card-order[data-state="done"]').waitFor();
      assert.equal(await row.count(), 0);
      await wall.getByRole("button", { name: "查看全部任务" }).click();
      assert.equal(await dialog.getByText(/条新询盘待跟进/).count(), 0);
      writes.push("PATCH /api/admin/sites/" + site + "/inquiries");
      await dialog.getByText(/条买家高频 FAQ 草案等待审核发布/).click();
      await dialog.getByText("如何核对产品型号？", { exact: true }).first().waitFor();
      await dialog.getByRole("button", { name: "驳回 FAQ", exact: true }).click();
      await capture(page, "wall-tenant-faq");
      assert.deepEqual(mutations, writes);
      await dialog.getByRole("button", { name: "确认驳回 FAQ" }).click();
      await dialog.getByText("已驳回该条 FAQ。").waitFor();
      writes.push("PUT /api/admin/sites/" + site + "/maintain");
    }
    assert.deepEqual(mutations, writes);
    console.log((admin ? "管理员派单、取消发布和归档草稿" : "租户派单、询盘跟进和 FAQ 驳回") + "验证通过");
  } catch (error) {
    await capture(page, "wall-order-error");
    throw error;
  } finally { page.off("request", watch); }
}

/** 通过登录后的生产页面验证投屏、下钻、数据隔离和租户操作限制。 */
export async function verifyDashboardUi(page: Page, base: string, admin: boolean, tenantSlug: string) {
  const site = admin ? demoSlug : tenantSlug;
  const mutations: string[] = [];
  const readOnlyCheck = (request: import("playwright-core").Request) => {
    const { pathname } = new URL(request.url());
    if (request.method() === "POST" && pathname === "/api/admin/sites/" + site + "/maintenance-copilot/chat") return;
    if (request.method() !== "GET" && pathname.startsWith("/api/admin/sites/")) mutations.push(pathname);
  };
  page.on("request", readOnlyCheck);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1672, height: 941 });
  await page.goto(base + "/?tab=maintenance&sub=mission-control&site=" + site);
  const wall = page.locator(".sf-wall");
  await wall.locator(".sf-wall-metrics button").first().waitFor();
  assert.equal(await wall.locator(".sf-wall-metrics button").count(), 5);
  if (admin) {
    await wall.locator('.sf-wall-source button[aria-pressed="true"]').filter({ hasText: "模拟演示" }).waitFor();
    assert.equal(await wall.locator(".sf-wall-row").count(), 5);
    await wall.getByRole("button", { name: "全屏展示" }).click();
    await page.locator('.sf-wall:not([data-mode="inline"])').waitFor();
    await verifyWidth(page);
    assert.ok(await wall.evaluate(el => el.scrollHeight <= el.clientHeight + 1));
    const activeCard = wall.locator(".sf-wall-module[data-column]");
    assert.equal(await activeCard.getAttribute("data-module"), "structure");
    await capture(page, "ai-wall");
    await verifyDrawersAndChanges(page, wall);
    await wall.locator(".sf-wall-queue .sf-wall-row").nth(1).click();
    await wall.getByRole("dialog", { name: "处理待办" }).getByRole("button", { name: "返回大屏" }).click();
    assert.equal(await activeCard.getAttribute("data-module"), "articles");
    await wall.locator(".sf-wall-focus").getByText("核对低温阀门选型指南").waitFor();
    await wall.locator(".sf-wall-queue .sf-wall-row").first().click();
    await wall.getByRole("button", { name: "查看近 30 天产品询盘" }).click();
    await page.getByRole("dialog").getByText("球阀", { exact: true }).waitFor();
    await page.getByRole("button", { name: "关闭详情" }).click();
    await verifyWallChat(page, wall, true);
    await verifyWallReturn(page, wall);
    await wall.locator(".sf-wall-queue .sf-wall-row").first().click();
    await verifyDemoDispatch(page, wall);
    const autoplay = wall.getByRole("switch", { name: "自动刷新" });
    await autoplay.click();
    assert.equal(await autoplay.getAttribute("aria-checked"), "false");
    await autoplay.click();
    assert.equal(await autoplay.getAttribute("aria-checked"), "true");
    await wall.locator(".sf-wall-queue .sf-wall-row").first().click();
    await wall.getByRole("button", { name: "查看详情" }).click();
    await page.locator("dialog[open]").getByText("处理建议").waitFor();
    assert.equal(await page.getByText("在工作台查看", { exact: true }).count(), 0);
    await page.getByRole("button", { name: "关闭详情" }).click();
    await wall.getByRole("button", { name: "退出全屏" }).click();
    await page.locator('.sf-wall[data-mode="inline"]').waitFor();
    for (const [width, height] of [[1024, 768], [1180, 645], [1280, 720], [1366, 768], [1440, 900], [1920, 1080]]) {
      await page.setViewportSize({ width, height });
      await verifyWidth(page);
      if (width === 1180 || width === 1366) await capture(page, "wall-laptop-" + width);
      await verifyWallLayout(wall);
      await wall.getByRole("button", { name: "打开 AI 对话" }).click();
      if (width === 1180) await capture(page, "ai-wall-compact");
      if (width === 1280) await capture(page, "ai-wall-small-answer");
      await verifyWallLayout(wall);
      await wall.getByRole("button", { name: "收起 AI 对话" }).click();
    }
    await wall.getByRole("button", { name: "本站快照" }).click();
    await verifyWallLayout(wall);
    await capture(page, "ai-wall-source");
    const changes = wall.getByRole("button", { name: "查看近期变化" });
    const latestChange = await changes.locator(".sf-rank-facts [title]").first().innerText();
    await changes.click();
    await page.getByRole("dialog", { name: "近期变化" }).getByText(latestChange, { exact: true }).first().waitFor();
    await page.keyboard.press("Escape");
    await wall.getByRole("button", { name: "打开 AI 对话" }).click();
    assert.equal(await wall.getByRole("log").count(), 0);
    assert.equal(await wall.getByRole("textbox").inputValue(), "");
    await page.keyboard.press("Escape");
    await wall.locator(".sf-wall-ball[aria-expanded=false]:focus").waitFor();
    assert.equal(await wall.getByText(/26 个页面近期 0 爬虫抓取/).count(), 0);
  } else {
    assert.equal(await wall.getByText("模拟演示").count(), 0);
    await verifyWallChat(page, wall, false);
  }
  await page.setViewportSize({ width: 1366, height: 768 });
  await verifyWallModules(page, wall, admin);
  await wall.getByRole("button", { name: "运营工作台", exact: true }).click();
  const modes = page.getByRole("group", { name: "AI 托管自主度档位" }).getByRole("button");
  await modes.first().waitFor();
  assert.equal(await modes.count(), 3);
  for (const mode of await modes.all()) assert.equal(await mode.isEnabled(), admin);
  await page.getByRole("button", { name: "返回大屏" }).click();
  if (admin) await wall.getByRole("button", { name: "模拟演示" }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await verifyWidth(page);
  if (admin) {
    await capture(page, "ai-wall-mobile");
    const chartWidth = (await wall.locator(".sf-wall-changes").boundingBox())!.width;
    assert.ok(chartWidth > 340, "手机趋势图占整行宽度");
    await wall.getByRole("button", { name: "展开左侧运营板块" }).click();
    await wall.locator('[data-module="analytics"]').waitFor();
    await wall.getByRole("button", { name: "展开右侧运营板块" }).click();
    await wall.locator('[data-module="structure"]').waitFor();
    assert.ok((await wall.locator('[data-module="structure"]').boundingBox())!.width > 340);
    assert.equal(await wall.locator('[data-module="analytics"]').isVisible(), false);
    await verifyWidth(page);
    await capture(page, "wall-mobile-drawer");
    await wall.getByRole("button", { name: "收起右侧运营板块" }).click();
  }
  await wall.getByRole("button", { name: "打开 AI 对话" }).click();
  await verifyWidth(page);
  if (admin) {
    await capture(page, "ai-wall-mobile-chat");
    await wall.getByRole("button", { name: "选择派单模块" }).click();
    await verifyWidth(page);
    await capture(page, "wall-assign-mobile");
    await wall.getByRole("button", { name: "关闭派单面板" }).click();
  }
  await wall.getByRole("button", { name: "收起 AI 对话" }).click();
  await page.setViewportSize({ width: 1536, height: 1024 });
  await wall.locator(".sf-wall-metrics button").first().click();
  await wall.getByRole("button", { name: "打开站点数据分析" }).click();
  const dashboard = page.locator(".sf-insights");
  const chart = dashboard.locator(".sf-an-v3-chart-frame canvas");
  await dashboard.getByRole("heading", { name: "站点全生命周期综合折线图" }).waitFor();
  await chart.first().waitFor();
  assert.equal(await dashboard.getAttribute("data-source"), admin ? "sample" : "actual");
  if (!admin) await dashboard.getByText("模拟演示", { exact: true }).click();
  const probe = dashboard.getByRole("button", { name: "探针体检" });
  assert.equal(await probe.isDisabled(), true);
  await verifyWidth(page);
  await verifyOverviewPeriods(page, admin);
  if (admin) {
    await page.mouse.move(10, 55);
    await capture(page, "analytics");
    await page.setViewportSize({ width: 390, height: 844 });
    await verifyWidth(page);
    await capture(page, "analytics-mobile");
    const overview = dashboard.locator(".sf-insight-overview");
    await overview.getByText("周", { exact: true }).click();
    await overview.locator(".ant-segmented-item-selected").filter({ hasText: "周" }).waitFor();
    await overview.getByText("本周概览", { exact: true }).waitFor();
    assert.equal(await overview.locator(".sf-insight-kpis button > div :is(svg, canvas)").count(), 0);
    await verifyWidth(page);
    await capture(page, "analytics-week-mobile");
    await overview.getByText("日", { exact: true }).click();
    await page.setViewportSize({ width: 1536, height: 1024 });
  }
  await dashboard.getByText("7天", { exact: true }).click();
  await dashboard.getByText("发布 (1)", { exact: true }).click();
  await dashboard.getByRole("button", { name: "数据表" }).click();
  await dashboard.getByRole("button", { name: /\[发布\] 发布新版本上线/ }).waitFor();
  await dashboard.getByRole("button", { name: "折线图" }).click();
  await dashboard.getByText("爬虫抓取", { exact: true }).first().click();
  await dashboard.locator('.sf-insight-kpis button[aria-pressed="true"]').waitFor();
  await dashboard.getByRole("button", { name: "图层" }).click();
  await dashboard.getByRole("button", { name: "恢复默认" }).click();
  await dashboard.getByRole("tab", { name: "健康与待办" }).click();
  await dashboard.getByText("模拟待办", { exact: true }).waitFor();
  await dashboard.getByRole("button", { name: "历史进程" }).click();
  await dashboard.locator("#sf-site-history-section").waitFor();
  await dashboard.getByText("真实数据", { exact: true }).click();
  await dashboard.locator(".sf-an-v3-chart-frame").waitFor();
  assert.equal(await dashboard.getAttribute("data-source"), "actual");
  if (admin) {
    await page.goto(base + "/?tab=maintenance&sub=mission-control&site=" + site);
    await wall.getByRole("button", { name: "模拟演示" }).click();
    const traffic = wall.locator(".sf-wall-metrics button").filter({ hasText: "近 30 天抓取" });
    await traffic.waitFor();
    const count = await traffic.locator("strong").innerText();
    await traffic.click();
    await wall.getByRole("button", { name: "打开站点数据分析" }).click();
    await dashboard.locator(".sf-insight-chart-label").waitFor();
    assert.equal(await dashboard.getAttribute("data-source"), "sample");
    assert.ok(await dashboard.getByRole("radio", { name: "30天", exact: true }).isChecked());
    const period = await dashboard.locator(".sf-insight-chart-label").innerText();
    assert.match(period, /共\s*30\s*天/);
    assert.equal(await dashboard.locator(".sf-insight-overview").getByRole("radio", { name: "日", exact: true }).isChecked(), true);
    const total = dashboard.locator(".sf-an-v2-chart-foot .sf-an-v2-cf-item").filter({ hasText: "爬虫 / 个人访问" });
    assert.equal((await total.locator("strong").innerText()).split(" / ")[0], count.replace(/\s*次$/, ""));
  }
  assert.deepEqual(mutations, [], "只读浏览看板不应触发站点写入");
  page.off("request", readOnlyCheck);
  await page.setViewportSize({ width: 1440, height: 945 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  console.log((admin ? "管理员" : "租户") + "大屏、模拟切换、折线图、事件筛选与只读边界验证通过");
}
