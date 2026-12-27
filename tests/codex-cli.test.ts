/**
 * @file 历史 Codex CLI 兼容转发层测试
 * @description 验证已弃用的 `codex-cli.ts` 符号与 `AGENT_PROVIDER=codex-cli` 统一委托至本机 AGY CLI，
 * 保留只读隔离护栏、环境变量白名单、临时目录清理、取消、并发上限、登录探测与任务中心探针行为，且绝不调用 `codex` 二进制。
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeAgySpawn, type FakeAgyRun } from "./fake-agy";

const cp = vi.hoisted(() => ({ spawn: vi.fn() }));
vi.mock("node:child_process", async (load) => ({
  ...(await load<typeof import("node:child_process")>()),
  spawn: cp.spawn,
}));

import { AgentError, getAgentStatus, runAgentTask } from "../packages/adapters/src/agent";
import { AgyCliError } from "../packages/adapters/src/agy-cli";
import { getCodexCliStatus, probeCodexCli, runCodexCliTask } from "../packages/adapters/src/codex-cli";
import { probeServices } from "../apps/platform/src/lib/service-probes";

const http = vi.fn<typeof fetch>();
const prompt = "从资料中抽取品牌。<<<资料开始>>>Acme 示例资料-私有段落<<<资料结束>>>";
const schema = {
  type: "object",
  additionalProperties: false,
  required: ["brand"],
  properties: { brand: { type: "string" } },
};
let runs: FakeAgyRun[];

beforeEach(() => {
  runs = [];
  vi.stubGlobal("fetch", http);
  vi.stubEnv("AGENT_PROVIDER", "codex-cli");
  vi.stubEnv("AGY_CLI_BIN", process.execPath);
  for (const key of [
    "AGY_CLI_MODEL",
    "AGY_CLI_EFFORT",
    "AGY_CLI_TIMEOUT_MS",
    "AGY_CLI_CONCURRENCY",
    "AGY_CLI_NO_SERVER",
  ]) {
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

describe("历史 Codex CLI 兼容入口（自动路由至本机 AGY CLI）", () => {
  it("状态只读本地配置，不启动进程，旧 AGENT_PROVIDER=codex-cli 统一路由至 agy-cli", () => {
    expect(getCodexCliStatus()).toEqual({
      provider: "agy-cli",
      configured: true,
      engine: "agy-cli (default)",
    });
    expect(getAgentStatus()).toEqual({
      provider: "agy-cli",
      configured: true,
      engine: "agy-cli (default)",
    });
    vi.stubEnv("AGENT_PROVIDER", "mastra");
    expect(getCodexCliStatus()).toMatchObject({ provider: "disabled", configured: false });
    expect(getAgentStatus().provider).toBe("mastra");
    expect(cp.spawn).not.toHaveBeenCalled();
  });

  it.each([
    ["AGY_CLI_BIN", "C:\\tools\\agy.cmd"],
    ["AGY_CLI_BIN", "node"],
    ["AGY_CLI_BIN", "D:\\missing\\agy.exe"],
    ["AGY_CLI_EFFORT", "invalid-level"],
    ["AGY_CLI_MODEL", "gpt 5; rm"],
    ["AGY_CLI_TIMEOUT_MS", "500"],
    ["AGY_CLI_CONCURRENCY", "0"],
  ])("配置无效时拒绝调用 %s=%s", async (name, value) => {
    vi.stubEnv(name, value);
    expect(getCodexCliStatus().configured).toBe(false);
    await expect(runCodexCliTask(prompt)).rejects.toThrow("未配置");
    expect(cp.spawn).not.toHaveBeenCalled();
  });

  it("在独立空目录以只读隔离参数经 AGY CLI 运行，结果去围栏，结束后删除临时目录", async () => {
    vi.stubEnv("AGY_CLI_MODEL", "gemini-4-hydrogen-medium");
    vi.stubEnv("AGY_CLI_EFFORT", "medium");
    let seenSchema: unknown;
    let workEntries: string[] = [];
    let tempDir = "";
    cp.spawn.mockImplementation(
      fakeAgySpawn((run) => {
        seenSchema = JSON.parse(readFileSync(run.schemaFile!, "utf8"));
        workEntries = readdirSync(run.options.cwd!);
        tempDir = dirname(run.schemaFile!);
        return { response: '```json\n{"brand":"Acme"}\n```', conversationId: "compat-01" };
      }, runs),
    );
    const result = await runAgentTask(prompt, undefined, schema);
    expect(result).toEqual({
      text: '{"brand":"Acme"}',
      engine: "agy-cli (gemini-4-hydrogen-medium)",
      runId: "siteforge-agy-compat-01",
    });
    expect(http).not.toHaveBeenCalled();
    expect(runs).toHaveLength(1);
    const [run] = runs;
    expect(run.command).toBe(process.execPath);
    expect(run.args[run.args.indexOf("--mode") + 1]).toBe("plan");
    expect(run.args).toContain("--sandbox");
    expect(run.args).toContain("--disable-slash-commands");
    expect(run.args[run.args.indexOf("--output-format") + 1]).toBe("json");
    expect(run.args[run.args.indexOf("--model") + 1]).toBe("gemini-4-hydrogen-medium");
    expect(run.args[run.args.indexOf("--effort") + 1]).toBe("medium");
    expect(workEntries).toEqual([]);
    expect(seenSchema).toEqual(schema);
    expect(run.prompt.startsWith("只根据下文提供的材料作答")).toBe(true);
    expect(run.prompt).toContain(prompt);
    const env = run.options.env ?? {};
    expect(Object.keys(env).some((key) => key.toUpperCase() === "PATH")).toBe(true);
    const serialized = JSON.stringify(env);
    for (const secret of ["fixture-session-secret", "fixture-mastra-key", "fixture-db"]) {
      expect(serialized).not.toContain(secret);
    }
    expect(existsSync(tempDir)).toBe(false);
  });

  it.each([
    ["Error: 401 Unauthorized: token expired", "未登录"],
    ["stream error: 429 Too Many Requests, usage limit reached", "HTTP 429"],
    ["unexpected panic", "退出码 3"],
  ])("非零退出按固定说明报错，不回显资料或进程输出：%s", async (stderr, message) => {
    let tempDir = "";
    cp.spawn.mockImplementation(
      fakeAgySpawn((run) => {
        tempDir = dirname(run.options.cwd!);
        return { code: 3, stderr: `${stderr}\n${prompt}` };
      }, runs),
    );
    const error = await runCodexCliTask(prompt).catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(AgyCliError);
    expect(error).toBeInstanceOf(AgentError);
    expect((error as Error).message).toContain(message);
    expect((error as Error).message).not.toContain("私有段落");
    expect(existsSync(tempDir)).toBe(false);
  });

  it("找不到可执行文件、无输出或回复为空时拒收", async () => {
    cp.spawn.mockImplementationOnce(() => {
      const child = fakeAgySpawn(() => new Promise(() => undefined), runs)("agy", ["--print", "x"]);
      setTimeout(() => child.emit("error", Object.assign(new Error("spawn agy ENOENT"), { code: "ENOENT" })), 1);
      return child;
    });
    await expect(runCodexCliTask(prompt)).rejects.toThrow("找不到 AGY CLI");
    cp.spawn.mockImplementation(fakeAgySpawn(() => ({ stdout: "" }), runs));
    await expect(runCodexCliTask(prompt)).rejects.toThrow("空结果");
    cp.spawn.mockImplementation(fakeAgySpawn(() => ({ stdout: "  " }), runs));
    await expect(runCodexCliTask(prompt)).rejects.toThrow("空结果");
  });

  it("超长任务不启动进程，空任务直接拒绝", async () => {
    await expect(runCodexCliTask("a".repeat(200_001))).rejects.toThrow("超过");
    await expect(runCodexCliTask("  ")).rejects.toThrow("为空");
    expect(cp.spawn).not.toHaveBeenCalled();
  });

  it("调用方取消时结束进程树并清理临时目录", async () => {
    const controller = new AbortController();
    let tempDir = "";
    cp.spawn.mockImplementation(
      fakeAgySpawn((run) => {
        tempDir = dirname(run.options.cwd!);
        setTimeout(() => controller.abort(), 5);
        return new Promise(() => undefined);
      }, runs),
    );
    await expect(runCodexCliTask(prompt, controller.signal)).rejects.toThrow("已取消");
    if (process.platform === "win32") {
      expect(
        cp.spawn.mock.calls.some(([command, args]) => command === "taskkill" && (args as string[]).includes("/T")),
      ).toBe(true);
    }
    expect(existsSync(tempDir)).toBe(false);
  });

  it("并发上限内排队执行，前一个结束后才启动下一个进程", async () => {
    vi.stubEnv("AGY_CLI_CONCURRENCY", "1");
    let releaseFirst: () => void = () => undefined;
    cp.spawn.mockImplementation(
      fakeAgySpawn(
        (run) =>
          run.prompt.includes("第一")
            ? new Promise((resolve) => {
                releaseFirst = () => resolve({ structuredOutput: { n: 1 } });
              })
            : { structuredOutput: { n: 2 } },
        runs,
      ),
    );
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

  it("状态探测只运行 login --status，不发送资料", async () => {
    cp.spawn.mockImplementation(fakeAgySpawn(() => ({}), runs, 0));
    await expect(probeCodexCli()).resolves.toMatchObject({ status: "ok" });
    expect(runs[0].args).toEqual(["login", "--status"]);
    cp.spawn.mockImplementation(fakeAgySpawn(() => ({}), runs, 1));
    await expect(probeCodexCli()).resolves.toMatchObject({
      status: "error",
      detail: expect.stringContaining("agy login"),
    });
    vi.stubEnv("AGENT_PROVIDER", "mastra");
    await expect(probeCodexCli()).resolves.toMatchObject({ status: "unchecked" });
    expect(runs).toHaveLength(2);
  });

  it("任务中心在选用 AGY CLI（含旧别名 codex-cli）时显示本机登录状态，不探测 Mastra 地址", async () => {
    vi.stubEnv("MASTRA_API_URL", "https://flow.example.org/");
    cp.spawn.mockImplementation(fakeAgySpawn(() => ({}), runs, 0));
    const rows = await probeServices();
    expect(rows[1]).toMatchObject({ name: "AGY CLI", status: "ok", checked_at: expect.any(String) });
    expect(rows.some((row) => row.name === "Mastra")).toBe(false);
    expect(http.mock.calls.some(([target]) => String(target).includes("flow.example.org"))).toBe(false);
  });
});
