/** @file 验证双 CLI 互斥路由、模型源码清单、写入范围与本机配置同步。 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseEnv } from "node:util";
import { spawnSync } from "node:child_process";
import { fakeAgySpawn, type FakeAgyRun } from "./fake-agy";
import { fakeCodexSpawn, type FakeRun } from "./fake-codex";

const cp = vi.hoisted(() => ({ spawn: vi.fn() }));
vi.mock("node:child_process", async load => ({ ...(await load<typeof import("node:child_process")>()), spawn: cp.spawn }));

import { agentRevisionSettings, getAgentStatus } from "../packages/adapters/src/agent";
import { forgeProviders, withConfiguredForge } from "../apps/platform/src/lib/forge-providers";
import { applyForgeSourceFiles, generateForgeSourceFiles } from "../packages/adapters/src/forge-source";
import { runAgyWorkspaceForge } from "../packages/adapters/src/agy-forge";
import { buildCodexForgeArgs, runCodexWorkspaceForge } from "../packages/adapters/src/codex-forge";
import { isUsableRasterBuffer } from "../apps/platform/src/lib/material-media";

const path = "src/app/[locale]/page.tsx";
const scope = { editable: [path], context: ["src/app/globals.css"], requireAll: true };
const files = [{ path, content: "export default function Page(){return <h1>Studio</h1>}" }];
let root: string;
let site: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "sf-cli-test-"));
  site = join(root, "site");
  mkdirSync(join(site, "src/app"), { recursive: true });
  writeFileSync(join(site, "src/app/globals.css"), "body { margin: 0 }");
  writeFileSync(join(site, ".env"), "private-input-must-not-be-read");
  vi.stubEnv("CODEX_CLI_PATH", process.execPath);
  vi.stubEnv("AGY_CLI_BIN", process.execPath);
  vi.stubEnv("AGY_FORGE_MODE", "structured");
  vi.stubEnv("CODEX_FORGE_MODE", "structured");
  vi.stubEnv("SITEFORGE_REDIS_URL", "redis://example.invalid");
  vi.stubEnv("SITEFORGE_DATABASE_URL", "postgresql://example.invalid");
});

afterEach(() => {
  vi.unstubAllEnvs();
  cp.spawn.mockReset();
  rmSync(root, { force: true, recursive: true, maxRetries: 3 });
});

describe("本机 CLI 源码模式", () => {
  it("两个引擎并发提交和异常结束均保持任务隔离，不改变服务默认值", async () => {
    vi.stubEnv("AGENT_PROVIDER", "codex-cli");
    vi.stubEnv("AGY_FORGE_MODEL", "model-a");
    vi.stubEnv("CODEX_FORGE_MODEL", "model-c");
    expect(forgeProviders()).toEqual(["codex-cli", "agy-cli"]);
    const results = await Promise.all(["agy-cli", "codex-cli", "agy-cli"].map(async (key) =>
      withConfiguredForge(key === "agy-cli" ? key : "codex-cli", async () => {
        await new Promise(resolve => setTimeout(resolve, key === "agy-cli" ? 2 : 1));
        expect(process.env.AGENT_PROVIDER).toBe("codex-cli");
        expect(agentRevisionSettings(true)).toContain(key === "agy-cli" ? "model-a" : "model-c");
        return getAgentStatus().provider;
      })));
    expect(results).toEqual(["agy-cli", "codex-cli", "agy-cli"]);
    expect(() => withConfiguredForge("agy-cli", () => { throw new Error("cancelled"); })).toThrow("cancelled");
    expect(getAgentStatus().provider).toBe("codex-cli");
    vi.stubEnv("AGY_CLI_BIN", "");
    expect(() => withConfiguredForge("agy-cli", () => getAgentStatus())).toThrow("不可用");
    vi.stubEnv("AGENT_PROVIDER", "mastra");
    expect(forgeProviders()).toEqual([]);
    expect(cp.spawn).not.toHaveBeenCalled();
  });
  it("Codex 结构化写入使用只读沙箱、独立参数与临时目录", async () => {
    vi.stubEnv("AGENT_PROVIDER", "codex-cli");
    vi.stubEnv("CODEX_FORGE_MODEL", "test-codex");
    vi.stubEnv("CODEX_FORGE_REASONING", "high");
    const runs: FakeRun[] = [];
    cp.spawn.mockImplementation(fakeCodexSpawn(() => ({ output: JSON.stringify({ files }) }), runs));
    const result = await runCodexWorkspaceForge({ workDir: site, prompt: "首页", sourceScope: scope });
    expect(result.engine).toBe("codex-cli-forge");
    expect(readFileSync(join(site, path), "utf8")).toEqual(files[0].content);
    expect(runs).toHaveLength(1);
    expect(runs[0].args).toEqual(expect.arrayContaining(["--sandbox", "read-only", "test-codex", 'model_reasoning_effort="high"', "--ignore-user-config", "--output-schema"]));
    expect(runs[0].options.cwd).not.toBe(site);
    expect(runs[0].options.env).not.toHaveProperty("SITEFORGE_REDIS_URL");
    expect(runs[0].stdin).toContain("margin: 0");
    expect(runs[0].stdin).not.toContain("private-input");
    expect(existsSync(runs[0].outputFile)).toBe(false);
    await expect(runAgyWorkspaceForge({ workDir: site, prompt: "首页" })).rejects.toThrow("agy-cli");
    expect(cp.spawn).toHaveBeenCalledTimes(1);
  });

  it("AGY 只读输出独立执行，模型切换时不沿用 Codex 参数", async () => {
    vi.stubEnv("AGENT_PROVIDER", "agy-cli");
    vi.stubEnv("AGY_FORGE_MODEL", "test-agy");
    vi.stubEnv("AGY_FORGE_EFFORT", "medium");
    const runs: FakeAgyRun[] = [];
    cp.spawn.mockImplementation(fakeAgySpawn(() => ({ structuredOutput: { files } }), runs));
    const result = await runAgyWorkspaceForge({ workDir: site, prompt: "首页", sourceScope: scope });
    expect(result.engine).toContain("agy-cli-forge");
    expect(readFileSync(join(site, path), "utf8")).toEqual(files[0].content);
    expect(runs[0].args).toEqual(expect.arrayContaining(["--sandbox", "--mode", "plan", "test-agy", "medium", "--json-schema"]));
    expect(runs[0].options.env).not.toHaveProperty("SITEFORGE_DATABASE_URL");
    await expect(runCodexWorkspaceForge({ workDir: site, prompt: "首页" })).rejects.toThrow("codex-cli");
    expect(cp.spawn).toHaveBeenCalledTimes(1);
  });

  it("原生写模式保留可写沙箱，错误不会泄露 CLI 输出与资料正文", async () => {
    vi.stubEnv("AGENT_PROVIDER", "codex-cli");
    vi.stubEnv("CODEX_FORGE_MODE", "workspace-write");
    const args = buildCodexForgeArgs({ workDir: site, outputFile: "summary.txt", reasoning: "medium" });
    expect(args).toEqual(expect.arrayContaining(["--sandbox", "workspace-write", "--ignore-user-config", "--ignore-rules", "mcp_servers={}", 'web_search="disabled"']));
    expect(args).not.toContain("--dangerously-bypass-approvals-and-sandbox");
    const runs: FakeRun[] = [];
    cp.spawn.mockImplementation(fakeCodexSpawn(() => ({ code: 3, stderr: "private-input-must-not-be-read" }), runs));
    await expect(runCodexWorkspaceForge({ workDir: site, prompt: "首页" })).rejects.toThrow(/^Codex CLI 任务未成功完成（退出码 3）$/);
    expect(runs[0].options.env).not.toHaveProperty("SITEFORGE_DATABASE_URL");
  });

  it("仅使用选中 CLI 的参数更新任务版本", () => {
    vi.stubEnv("AGENT_PROVIDER", "codex-cli");
    const prior = agentRevisionSettings(true);
    vi.stubEnv("AGY_FORGE_MODEL", "unused");
    expect(agentRevisionSettings(true)).toEqual(prior);
    vi.stubEnv("CODEX_FORGE_MODEL", "changed");
    expect(agentRevisionSettings(true)).not.toEqual(prior);
    vi.stubEnv("CODEX_CLI_PATH", "untrusted.cmd");
    expect(getAgentStatus()).toMatchObject({ provider: "codex-cli", configured: false });
  });

  it.each(["src/../outside.ts", "src/app/api/test/route.ts", "src/data/other.ts", "src/lib/dossier.ts",
    "src/app/page.tsx", "src/app/AUX.ts", "src/app/a.ts:stream.ts", "src/.hidden/x.ts", "src/app/a.js",
  ])("拒绝不安全路径并在验证全部内容前禁止写盘 %s", bad => {
    const unsafe = { editable: [path, bad], context: [] };
    expect(() => applyForgeSourceFiles(site, unsafe, { files: [...files, { path: bad, content: "test" }] })).toThrow();
    expect(existsSync(join(site, path))).toBe(false);
  });

  it("拒绝漏写、重复、越权、取消和目录链接", async () => {
    expect(() => applyForgeSourceFiles(site, { ...scope, editable: [path, "src/app/layout.tsx"] }, { files })).toThrow("全部");
    expect(() => applyForgeSourceFiles(site, scope, { files: [...files, ...files] })).toThrow("重复");
    expect(() => applyForgeSourceFiles(site, scope, { files: [{ path: "src/components/Other.tsx", content: "test" }] })).toThrow("未授权");
    const cancel = new AbortController();
    await expect(generateForgeSourceFiles(site, scope, "编码", cancel.signal, async () => {
      cancel.abort();
      return { runId: "test", text: JSON.stringify({ files }) };
    })).rejects.toThrow();
    expect(existsSync(join(site, path))).toBe(false);
    const elsewhere = join(root, "elsewhere");
    mkdirSync(elsewhere);
    symlinkSync(elsewhere, join(site, "src/app/[locale]"), "junction");
    expect(() => applyForgeSourceFiles(site, scope, { files })).toThrow("链接");
    expect(existsSync(join(elsewhere, "page.tsx"))).toBe(false);
    const linked = "src/app/mirror.ts";
    linkSync(join(site, ".env"), join(site, linked));
    expect(() => applyForgeSourceFiles(site, { editable: [linked], context: [] }, { files: [{ path: linked, content: "test" }] })).toThrow("链接");
  });

  it("本地配置切换幂等，不覆盖已有变量，不回显连接串，遇到外部库保留原文件", () => {
    const file = join(root, "apps/platform/.env.local");
    mkdirSync(join(root, "apps/platform"), { recursive: true });
    const existing = "# keep\nOTHER=original\nAGENT_PROVIDER=agy-cli\n";
    writeFileSync(file, existing);
    writeFileSync(join(root, ".env.siteforge-local"), [
      "SF_PG_PORT=45436", "SITEFORGE_DATABASE_URL=postgresql://siteforge:localfixture@127.0.0.1:45436/siteforge",
      "SITEFORGE_REDIS_URL=redis://:localfixture@127.0.0.1:56386/0",
    ].join("\n"));
    const run = (provider: string) => spawnSync(process.execPath, [resolve("tools/configure-local.mjs"), provider],
      { cwd: root, env: process.env, encoding: "utf8", windowsHide: true });
    const first = run("codex-cli");
    expect(first.status).toBe(0);
    expect(first.stdout + first.stderr).not.toContain("localfixture");
    const firstConfig = readFileSync(file, "utf8");
    expect(parseEnv(firstConfig)).toMatchObject({ OTHER: "original", AGENT_PROVIDER: "codex-cli", CODEX_FORGE_MODE: "structured" });
    expect(run("codex-cli").status).toBe(0);
    expect(readFileSync(file, "utf8")).toBe(firstConfig);
    const end = "# End SiteForge local runtime";
    writeFileSync(file, firstConfig.replace(end, 'CODEX_FORGE_MODEL="custom-codex"\nAGY_FORGE_MODEL="custom-agy"\n' + end));
    expect(run("agy-cli").status).toBe(0);
    expect(parseEnv(readFileSync(file, "utf8"))).toMatchObject({
      AGENT_PROVIDER: "agy-cli", AGY_FORGE_MODE: "structured",
      CODEX_FORGE_MODEL: "custom-codex", AGY_FORGE_MODEL: "custom-agy",
    });
    const custom = firstConfig.replace(end, 'CUSTOM="keep$localfixture"\n' + end);
    writeFileSync(file, custom);
    const refused = run("agy-cli");
    expect(refused.status).toBe(1);
    expect(refused.stdout + refused.stderr).not.toContain("localfixture");
    expect(readFileSync(file, "utf8")).toBe(custom);
    const other = existing + "SITEFORGE_DATABASE_URL=postgresql://external.example/source\n";
    writeFileSync(file, other);
    expect(run("codex-cli").status).toBe(1);
    expect(readFileSync(file, "utf8")).toBe(other);
  });

  it("本机自检在依赖缺失时逐项报告，不回显路径和连接串", () => {
    const missing = join(root, "localfixture", "missing.exe");
    const result = spawnSync(process.execPath, ["--import", "tsx", "tools/local-check.ts"], {
      env: {
        ...process.env, AGENT_PROVIDER: "agy-cli", AGY_CLI_BIN: missing, CODEX_CLI_PATH: missing,
        SITEFORGE_DATABASE_URL: "disabled:localfixture", SITEFORGE_REDIS_URL: "", BROWSER_CHANNEL: "unavailable-fixture",
      },
      encoding: "utf8", timeout: 15_000, windowsHide: true,
    });
    expect(result.status).toBe(1);
    expect(result.stdout).toContain("AGY CLI（当前）");
    expect(result.stdout).toContain("Codex CLI");
    expect(result.stdout).toContain("任务表不可用");
    expect(result.stdout).toContain("连接不可用");
    expect(result.stdout).toContain("浏览器不可用");
    expect(result.stdout + result.stderr).not.toContain("localfixture");
  }, 20_000);

  it("允许清晰的 1:3 时装展示图", () => {
    expect(isUsableRasterBuffer(".webp", readFileSync("apps/platform/public/runway/look-1.webp"))).toBe(true);
  });
});
