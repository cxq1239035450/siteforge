/**
 * @file 本机 Codex CLI 适配器测试
 * @description 用子进程替身检查只读隔离参数、环境变量白名单、临时目录清理、取消、并发上限与错误脱敏。
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeCodexSpawn, type FakeRun } from "./fake-codex";

const cp = vi.hoisted(() => ({ spawn: vi.fn() }));
vi.mock("node:child_process", async (load) => ({ ...(await load<typeof import("node:child_process")>()), spawn: cp.spawn }));

import { AgentError, getAgentStatus, runAgentTask } from "../packages/adapters/src/agent";
import { CodexCliError, getCodexCliStatus, probeCodexCli, runCodexCliTask } from "../packages/adapters/src/codex-cli";
import { probeServices } from "../apps/platform/src/lib/service-probes";

const http = vi.fn<typeof fetch>();
const prompt = "从资料中抽取品牌。<<<资料开始>>>Acme 示例资料-私有段落<<<资料结束>>>";
const schema = { type: "object", additionalProperties: false, required: ["brand"], properties: { brand: { type: "string" } } };
let runs: FakeRun[];

beforeEach(() => {
  runs = [];
  vi.stubGlobal("fetch", http);
  vi.stubEnv("AGENT_PROVIDER", "codex-cli");
  for (const key of ["CODEX_CLI_PATH", "CODEX_CLI_MODEL", "CODEX_CLI_REASONING", "CODEX_CLI_TIMEOUT_MS", "CODEX_CLI_CONCURRENCY"]) {
    vi.stubEnv(key, "");
  }
  vi.stubEnv("SITEFORGE_AUTH_SECRET", "fixture-session-secret");
  vi.stubEnv("MASTRA_API_KEY", "fixture-mastra-key");
  vi.stubEnv("SITEFORGE_DATABASE_URL", "postgres://fixture-db");
});

afterEach(() => {
  cp.spawn.mockReset();
  http.mockReset();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("本机 Codex CLI 解析 Agent", () => {
  it("状态只读本地配置，不启动进程，统一入口按 AGENT_PROVIDER 显式选择", () => {
    expect(getCodexCliStatus()).toEqual({ provider: "codex-cli", configured: true, engine: "codex-cli" });
    expect(getAgentStatus()).toEqual({ provider: "codex-cli", configured: true, engine: "codex-cli" });
    vi.stubEnv("AGENT_PROVIDER", "mastra");
    expect(getCodexCliStatus()).toMatchObject({ provider: "disabled", configured: false });
    expect(getAgentStatus().provider).toBe("mastra");
    expect(cp.spawn).not.toHaveBeenCalled();
  });

  it.each([
    ["CODEX_CLI_PATH", "C:\\tools\\codex.cmd"], ["CODEX_CLI_PATH", "node"], ["CODEX_CLI_PATH", "D:\\missing\\codex.exe"],
    ["CODEX_CLI_REASONING", "max"], ["CODEX_CLI_MODEL", "gpt 5; rm"], ["CODEX_CLI_TIMEOUT_MS", "500"], ["CODEX_CLI_CONCURRENCY", "0"],
  ])("配置无效时拒绝调用 %s=%s", async (name, value) => {
    vi.stubEnv(name, value);
    expect(getCodexCliStatus().configured).toBe(false);
    await expect(runCodexCliTask(prompt)).rejects.toThrow("未配置");
    expect(cp.spawn).not.toHaveBeenCalled();
  });

  it("在独立空目录以只读隔离参数运行，提示词经标准输入，结果去围栏，结束后删除临时目录", async () => {
    vi.stubEnv("CODEX_CLI_MODEL", "gpt-test");
    vi.stubEnv("CODEX_CLI_REASONING", "medium");
    let seenSchema: unknown;
    let workEntries: string[] = [];
    cp.spawn.mockImplementation(fakeCodexSpawn((run) => {
      seenSchema = JSON.parse(readFileSync(run.schemaFile!, "utf8"));
      workEntries = readdirSync(run.options.cwd!);
      return { output: '```json\n{"brand":"Acme"}\n```' };
    }, runs));
    const result = await runAgentTask(prompt, undefined, schema);
    expect(result).toEqual({ text: '{"brand":"Acme"}', engine: "codex-cli", runId: expect.stringMatching(/^siteforge-codex-[0-9a-f-]{36}$/) });
    expect(http).not.toHaveBeenCalled();
    expect(runs).toHaveLength(1);
    const [run] = runs;
    expect(run.command).toBe("codex");
    expect(run.args.slice(0, 2)).toEqual(["exec", "-"]);
    for (const flag of ["--ignore-user-config", "--ignore-rules", "--ephemeral", "--skip-git-repo-check"]) expect(run.args).toContain(flag);
    expect(run.args.join(" ")).toContain("--sandbox read-only");
    expect(run.args.join(" ")).toContain('web_search="disabled"');
    expect(run.args.join(" ")).toContain('model_reasoning_effort="medium"');
    expect(run.args.join(" ")).toContain("--model gpt-test");
    for (const feature of ["shell_tool", "unified_exec", "plugins", "apps", "hooks", "image_generation"]) {
      expect(run.args[run.args.indexOf(feature) - 1]).toBe("--disable");
    }
    expect(run.args).not.toContain(prompt);
    expect(run.args.join(" ")).not.toContain("dangerously");
    expect(run.args[run.args.indexOf("--cd") + 1]).toBe(run.options.cwd);
    expect(workEntries).toEqual([]);
    expect(seenSchema).toEqual(schema);
    expect(run.stdin.startsWith("只根据下文提供的材料作答")).toBe(true);
    expect(run.stdin).toContain(prompt);
    const env = run.options.env ?? {};
    expect(Object.keys(env).some((key) => key.toUpperCase() === "PATH")).toBe(true);
    const serialized = JSON.stringify(env);
    for (const secret of ["fixture-session-secret", "fixture-mastra-key", "fixture-db"]) expect(serialized).not.toContain(secret);
    expect(existsSync(dirname(run.outputFile))).toBe(false);
  });

  it.each([
    ["Error: 401 Unauthorized: token expired", "未登录"],
    ["stream error: 429 Too Many Requests, usage limit reached", "HTTP 429"],
    ["unexpected panic", "退出码 3"],
  ])("非零退出按固定说明报错，不回显资料或进程输出：%s", async (stderr, message) => {
    cp.spawn.mockImplementation(fakeCodexSpawn(() => ({ code: 3, stderr: stderr + "\n" + prompt }), runs));
    const error = await runCodexCliTask(prompt).catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(CodexCliError);
    expect(error).toBeInstanceOf(AgentError);
    expect((error as Error).message).toContain(message);
    expect((error as Error).message).not.toContain("私有段落");
    expect(existsSync(dirname(runs[0].outputFile))).toBe(false);
  });

  it("找不到可执行文件、未写回复或回复为空时拒收", async () => {
    cp.spawn.mockImplementationOnce(() => {
      const child = fakeCodexSpawn(() => new Promise(() => undefined), runs)("codex", ["exec", "-"]);
      setTimeout(() => child.emit("error", Object.assign(new Error("spawn codex ENOENT"), { code: "ENOENT" })), 1);
      return child;
    });
    await expect(runCodexCliTask(prompt)).rejects.toThrow("找不到 Codex CLI");
    cp.spawn.mockImplementation(fakeCodexSpawn(() => ({}), runs));
    await expect(runCodexCliTask(prompt)).rejects.toThrow("未写出最终回复");
    cp.spawn.mockImplementation(fakeCodexSpawn(() => ({ output: "  " }), runs));
    await expect(runCodexCliTask(prompt)).rejects.toThrow("空结果");
  });

  it("超长任务不启动进程，空任务直接拒绝", async () => {
    await expect(runCodexCliTask("a".repeat(200_001))).rejects.toThrow("超过");
    await expect(runCodexCliTask("  ")).rejects.toThrow("为空");
    expect(cp.spawn).not.toHaveBeenCalled();
  });

  it("调用方取消时结束进程树并清理临时目录", async () => {
    const controller = new AbortController();
    cp.spawn.mockImplementation(fakeCodexSpawn(() => {
      setTimeout(() => controller.abort(), 5);
      return new Promise(() => undefined);
    }, runs));
    await expect(runCodexCliTask(prompt, controller.signal)).rejects.toThrow("已取消");
    if (process.platform === "win32") {
      expect(cp.spawn.mock.calls.some(([command, args]) => command === "taskkill" && (args as string[]).includes("/T"))).toBe(true);
    }
    expect(existsSync(dirname(runs[0].outputFile))).toBe(false);
  });

  it("并发上限内排队执行，前一个结束后才启动下一个进程", async () => {
    vi.stubEnv("CODEX_CLI_CONCURRENCY", "1");
    let releaseFirst: () => void = () => undefined;
    cp.spawn.mockImplementation(fakeCodexSpawn((run) => run.stdin.includes("第一") ?
      new Promise((resolve) => { releaseFirst = () => resolve({ output: '{"n":1}' }); }) : { output: '{"n":2}' }, runs));
    const first = runCodexCliTask("第一个任务");
    const second = runCodexCliTask("第二个任务");
    await vi.waitFor(() => expect(runs).toHaveLength(1));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(cp.spawn).toHaveBeenCalledTimes(1);
    releaseFirst();
    await expect(first).resolves.toMatchObject({ text: '{"n":1}' });
    await expect(second).resolves.toMatchObject({ text: '{"n":2}' });
    expect(cp.spawn).toHaveBeenCalledTimes(2);
  });

  it("状态探测只运行 login status，不发送资料", async () => {
    cp.spawn.mockImplementation(fakeCodexSpawn(() => ({}), runs, 0));
    await expect(probeCodexCli()).resolves.toMatchObject({ status: "ok" });
    expect(runs[0].args).toEqual(["login", "status"]);
    cp.spawn.mockImplementation(fakeCodexSpawn(() => ({}), runs, 1));
    await expect(probeCodexCli()).resolves.toMatchObject({ status: "error", detail: expect.stringContaining("codex login") });
    vi.stubEnv("AGENT_PROVIDER", "mastra");
    await expect(probeCodexCli()).resolves.toMatchObject({ status: "unchecked" });
    expect(runs).toHaveLength(2);
  });

  it("任务中心在选用 Codex CLI 时显示本机登录状态，不探测 Mastra 地址", async () => {
    vi.stubEnv("MASTRA_API_URL", "https://flow.example.org/");
    cp.spawn.mockImplementation(fakeCodexSpawn(() => ({}), runs, 0));
    const rows = await probeServices();
    expect(rows[1]).toMatchObject({ name: "Codex CLI", status: "ok", checked_at: expect.any(String) });
    expect(rows.some((row) => row.name === "Mastra")).toBe(false);
    expect(http.mock.calls.some(([target]) => String(target).includes("flow.example.org"))).toBe(false);
  });
});
