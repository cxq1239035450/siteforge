/**
 * @file 本机 AGY CLI 适配器与 Agent 统一路由测试
 * @description 覆盖状态读取、argv 安全护栏构造、环境变量白名单、图片与长提示词 --add-dir 暂存、
 * JSON 信封提取、超时/取消与进程树清理、并发排队、登录自检以及双 CLI 路由。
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

import {
  AgentError,
  agentSupportsImages,
  getAgentCapabilityDiagnostics,
  getAgentStatus,
  probeAgentReadiness,
  runAgentTask,
} from "../packages/adapters/src/agent";
import {
  AgyCliError,
  DEFAULT_AGY_MODEL,
  buildAgyArgs,
  buildAgyChildEnv,
  getAgyCliStatus,
  parseAgyJsonOutput,
  probeAgyCli,
  runAgyCliTask,
} from "../packages/adapters/src/agy-cli";
import { probeServices } from "../apps/platform/src/lib/service-probes";

const http = vi.fn<typeof fetch>();
const prompt = "从资料中抽取品牌。<<<资料开始>>>CryoNova 示例资料-私有段落<<<资料结束>>>";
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
  vi.stubEnv("AGENT_PROVIDER", "agy-cli");
  // 使用当前运行中的 node 绝对路径确保 CI 无本机 agy.exe 时也能确定性验证参数与流程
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
  vi.stubEnv("OPENAI_API_KEY", "fixture-openai-key");
  vi.stubEnv("SITEFORGE_DATABASE_URL", "postgres://fixture-db");
  vi.stubEnv("RAKAZO_API_KEY", "fixture-rakazo-key");
});

afterEach(() => {
  cp.spawn.mockReset();
  http.mockReset();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("本机 AGY CLI 适配器与统一路由", () => {
  it("状态只读本地配置不启动进程，两个 CLI 分开路由并支持多模态诊断", () => {
    expect(getAgyCliStatus()).toEqual({
      provider: "agy-cli",
      configured: true,
      engine: "agy-cli (default)",
    });
    expect(getAgentStatus()).toEqual({
      provider: "agy-cli",
      configured: true,
      engine: "agy-cli (default)",
    });
    expect(agentSupportsImages()).toBe(true);

    const diag = getAgentCapabilityDiagnostics();
    expect(diag.provider).toBe("agy-cli");
    expect(diag.configured).toBe(true);
    expect(diag.vision_supported).toBe(true);
    expect(diag.checklist.every((item) => item.ready)).toBe(true);

    vi.stubEnv("AGY_CLI_MODEL", "gemini-4-hydrogen-medium");
    expect(getAgyCliStatus().engine).toBe("agy-cli (gemini-4-hydrogen-medium)");

    vi.stubEnv("AGENT_PROVIDER", "codex-cli");
    vi.stubEnv("CODEX_CLI_PATH", process.execPath);
    expect(getAgyCliStatus().configured).toBe(false);
    expect(getAgentStatus()).toEqual({
      provider: "codex-cli",
      configured: true,
      engine: "codex-cli",
    });
    expect(agentSupportsImages()).toBe(true);
    expect(getAgentCapabilityDiagnostics().checklist[0].hint).toContain("Codex CLI");

    // 切至 mastra 后 agy-cli 报告未启用，未开 MASTRA_VISION 时不支持读图
    vi.stubEnv("AGENT_PROVIDER", "mastra");
    vi.stubEnv("MASTRA_API_URL", "https://mastra.example.org");
    vi.stubEnv("MASTRA_VISION", "");
    expect(getAgyCliStatus()).toMatchObject({ provider: "disabled", configured: false });
    expect(getAgentStatus().provider).toBe("mastra");
    expect(agentSupportsImages()).toBe(false);
    expect(cp.spawn).not.toHaveBeenCalled();
  });

  it.each([
    ["AGY_CLI_BIN", "C:\\tools\\agy.cmd"],
    ["AGY_CLI_BIN", "C:\\tools\\agy.bat"],
    ["AGY_CLI_BIN", "C:\\tools\\agy.ps1"],
    ["AGY_CLI_BIN", "node"],
    ["AGY_CLI_BIN", "D:\\missing\\agy.exe"],
    ["AGY_CLI_EFFORT", "ultra"],
    ["AGY_CLI_MODEL", "gpt 5; rm"],
    ["AGY_CLI_TIMEOUT_MS", "500"],
    ["AGY_CLI_CONCURRENCY", "0"],
    ["AGY_CLI_CONCURRENCY", "9"],
  ])("无效环境变量配置直接拒绝并不启动进程：%s=%s", async (name, value) => {
    vi.stubEnv(name, value);
    expect(getAgyCliStatus().configured).toBe(false);
    await expect(runAgyCliTask(prompt)).rejects.toThrow("未配置");
    expect(cp.spawn).not.toHaveBeenCalled();
  });

  it("buildAgyArgs 严格构造只读 plan 护栏参数，--print 始终位于末尾", () => {
    const args = buildAgyArgs(
      { model: undefined, effort: "medium", taskMs: 125_000, noServer: true },
      { prompt: "hello", schemaFile: "/tmp/s.json", addDirs: ["/tmp/img", "/tmp/prompt"] },
    );
    expect(args[0]).toBe("--no-server");
    expect(args).toContain("--mode");
    expect(args[args.indexOf("--mode") + 1]).toBe("plan");
    expect(args).toContain("--sandbox");
    expect(args).toContain("--disable-slash-commands");
    expect(args[args.indexOf("--output-format") + 1]).toBe("json");
    expect(args[args.indexOf("--model") + 1]).toBe(DEFAULT_AGY_MODEL);
    expect(args[args.indexOf("--effort") + 1]).toBe("medium");
    expect(args[args.indexOf("--json-schema") + 1]).toBe("/tmp/s.json");
    expect(args[args.indexOf("--print-timeout") + 1]).toBe("125s");
    expect(args.filter((a) => a === "--add-dir")).toHaveLength(2);
    expect(args.slice(-2)).toEqual(["--print", "hello"]);
  });

  it("在隔离空目录运行只读任务、严格过滤敏感环境变量、提取 structured_output 并清理临时目录", async () => {
    vi.stubEnv("AGY_CLI_MODEL", "gemini-4-hydrogen-medium");
    vi.stubEnv("AGY_CLI_EFFORT", "high");
    let seenSchema: unknown;
    let workEntries: string[] = [];
    let tempRoot = "";

    cp.spawn.mockImplementation(
      fakeAgySpawn((run) => {
        seenSchema = JSON.parse(readFileSync(run.schemaFile!, "utf8"));
        workEntries = readdirSync(run.options.cwd!);
        tempRoot = dirname(run.schemaFile!);
        return {
          conversationId: "conv-123456",
          structuredOutput: { brand: "CryoNova" },
        };
      }, runs),
    );

    const result = await runAgentTask(prompt, undefined, schema);
    expect(result).toEqual({
      text: '{"brand":"CryoNova"}',
      engine: "agy-cli (gemini-4-hydrogen-medium)",
      runId: "siteforge-agy-conv-123456",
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
    expect(run.args[run.args.indexOf("--effort") + 1]).toBe("high");
    expect(run.args.at(-2)).toBe("--print");
    expect(run.prompt.startsWith("只根据下文提供的材料作答")).toBe(true);
    expect(run.prompt).toContain(prompt);
    expect(workEntries).toEqual([]);
    expect(seenSchema).toEqual(schema);

    const env = run.options.env ?? {};
    expect(Object.keys(env).some((key) => key.toUpperCase() === "PATH")).toBe(true);
    const serializedEnv = JSON.stringify(env);
    for (const secret of [
      "fixture-session-secret",
      "fixture-mastra-key",
      "fixture-openai-key",
      "fixture-db",
      "fixture-rakazo-key",
    ]) {
      expect(serializedEnv).not.toContain(secret);
    }
    expect(existsSync(tempRoot)).toBe(false);
  });

  it("buildAgyChildEnv 仅保留系统与 AGY 运行白名单，严格剥离站点与数据库密钥", () => {
    const childEnv = buildAgyChildEnv();
    expect(childEnv.SITEFORGE_AUTH_SECRET).toBeUndefined();
    expect(childEnv.MASTRA_API_KEY).toBeUndefined();
    expect(childEnv.OPENAI_API_KEY).toBeUndefined();
    expect(childEnv.SITEFORGE_DATABASE_URL).toBeUndefined();
    expect(childEnv.RAKAZO_API_KEY).toBeUndefined();
  });

  it("支持多模态图片通过 --add-dir 暂存并校验上限与扩展名，超长提示词自动暂存 task-prompt.md", async () => {
    const fakePng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
    const fakeJpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 5, 6, 7, 8]);
    let seenImageNames: string[] = [];
    let seenAddDirs: string[] = [];
    let stagedPromptLength = 0;

    cp.spawn.mockImplementation(
      fakeAgySpawn((run) => {
        seenAddDirs = run.addDirs;
        seenImageNames = run.stagedImages.map((p) => p.split(/[\\/]/).pop() ?? "");
        stagedPromptLength = run.resolvedPrompt.length;
        return { structuredOutput: { brand: "VisualCheck" } };
      }, runs),
    );

    const longPrompt = "详述工业参数：" + "X".repeat(7_000);
    const res = await runAgentTask(longPrompt, undefined, schema, [
      { data: fakePng, ext: ".png" },
      { data: fakeJpg, ext: ".jpg" },
    ]);
    expect(res.text).toBe('{"brand":"VisualCheck"}');
    expect(seenAddDirs).toHaveLength(2);
    expect(seenImageNames).toEqual(["image-01.png", "image-02.jpg"]);
    expect(runs[0].prompt).toContain("task-prompt.md");
    expect(runs[0].prompt.length).toBeLessThan(2_000);
    expect(stagedPromptLength).toBeGreaterThan(7_000);
    for (const dir of seenAddDirs) {
      expect(existsSync(dir)).toBe(false);
    }

    // 超过图片数量上限或不支持扩展名直接拒绝，不启动进程
    const tooMany = Array.from({ length: 25 }, () => ({ data: fakePng, ext: ".png" as const }));
    await expect(runAgyCliTask(prompt, undefined, schema, tooMany)).rejects.toThrow("最多附带 24 张");
    await expect(
      runAgyCliTask(prompt, undefined, schema, [{ data: fakePng, ext: ".svg" as never }]),
    ).rejects.toThrow("格式不支持");
    await expect(
      runAgyCliTask(prompt, undefined, schema, [{ data: Buffer.alloc(9 * 1024 * 1024), ext: ".png" }]),
    ).rejects.toThrow("超过 8 MiB");
  });

  it("parseAgyJsonOutput 正确处理 structured_output、result、围栏 response、错误信封与异常载荷", () => {
    expect(
      parseAgyJsonOutput(
        JSON.stringify({
          conversation_id: "c-1",
          status: "SUCCESS",
          structured_output: { a: 1 },
          response: "ignored prose",
        }),
        true,
      ),
    ).toEqual({ text: '{"a":1}', conversationId: "c-1" });

    expect(
      parseAgyJsonOutput(
        'boot log line\n' +
          JSON.stringify({
            session_id: "s-2",
            status: "SUCCESS",
            response: '分析如下：\n```json\n{"brand":"CryoNova"}\n```',
          }),
        true,
      ),
    ).toEqual({ text: '{"brand":"CryoNova"}', conversationId: "s-2" });

    expect(
      parseAgyJsonOutput(
        JSON.stringify({ status: "SUCCESS", result: { ok: true } }),
        true,
      ).text,
    ).toBe('{"ok":true}');

    expect(() =>
      parseAgyJsonOutput(
        JSON.stringify({ status: "ERROR", error: "429 rate limit exceeded" }),
        true,
      ),
    ).toThrow("HTTP 429");

    expect(() => parseAgyJsonOutput("   ", true)).toThrow("空结果");
    expect(() => parseAgyJsonOutput("x".repeat(1_000_005), false)).toThrow("过长");
  });

  it.each([
    ["Error: 401 Unauthorized: token expired", "未登录"],
    ["403 Permission denied, timeout", "无权执行"],
    ["401 Unauthorized: timeout", "未登录"],
    ["stream error: 429 Too Many Requests, quota exhausted", "HTTP 429"],
    ["deadline_exceeded", "超时"],
    ["plan model not specified", "模型配置无效"],
    ["503 Service Unavailable", "HTTP 503"],
    ["unexpected panic", "退出码 3"],
  ])("非零退出脱敏报错，绝不回显私有资料：%s", async (stderr, expectedMsg) => {
    let tempDir = "";
    cp.spawn.mockImplementation(
      fakeAgySpawn((run) => {
        tempDir = dirname(run.options.cwd!);
        return { code: 3, stderr: `${stderr}\n${prompt}` };
      }, runs),
    );
    const error = await runAgyCliTask(prompt).catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(AgyCliError);
    expect(error).toBeInstanceOf(AgentError);
    expect((error as Error).message).toContain(expectedMsg);
    expect((error as AgyCliError).retryReadOnly).toBe(["退出码 3", "超时"].includes(expectedMsg));
    expect((error as Error).message).not.toContain("私有段落");
    expect(existsSync(tempDir)).toBe(false);
  });

  it("找不到可执行文件、超长提示词或空任务按固定规则拒收", async () => {
    cp.spawn.mockImplementationOnce(() => {
      const child = fakeAgySpawn(() => new Promise(() => undefined), runs)("agy", ["--print", "hi"]);
      setTimeout(() => child.emit("error", Object.assign(new Error("spawn agy ENOENT"), { code: "ENOENT" })), 1);
      return child;
    });
    await expect(runAgyCliTask(prompt)).rejects.toThrow("找不到 AGY CLI");

    cp.spawn.mockImplementation(fakeAgySpawn(() => ({ stdout: "   " }), runs));
    await expect(runAgyCliTask(prompt)).rejects.toThrow("空结果");

    cp.spawn.mockClear();
    await expect(runAgyCliTask("a".repeat(450_001))).rejects.toThrow("超过");
    await expect(runAgyCliTask("  ")).rejects.toThrow("为空");
    expect(cp.spawn).not.toHaveBeenCalled();
  });

  it("调用方取消时结束进程树并清理临时目录，并发槽位排队与等待取消均生效", async () => {
    const controller = new AbortController();
    let tempDir = "";
    cp.spawn.mockImplementation(
      fakeAgySpawn((run) => {
        tempDir = dirname(run.options.cwd!);
        setTimeout(() => controller.abort(), 5);
        return new Promise(() => undefined);
      }, runs),
    );
    await expect(runAgyCliTask(prompt, controller.signal)).rejects.toThrow("已取消");
    if (process.platform === "win32") {
      expect(
        cp.spawn.mock.calls.some(([command, args]) => command === "taskkill" && (args as string[]).includes("/T")),
      ).toBe(true);
    }
    expect(existsSync(tempDir)).toBe(false);

    // 并发上限=1 排队执行
    cp.spawn.mockReset();
    runs = [];
    vi.stubEnv("AGY_CLI_CONCURRENCY", "1");
    let releaseFirst: () => void = () => undefined;
    cp.spawn.mockImplementation(
      fakeAgySpawn((run) => {
        if (run.prompt.includes("第一")) {
          return new Promise((resolve) => {
            releaseFirst = () => resolve({ structuredOutput: { n: 1 } });
          });
        }
        return { structuredOutput: { n: 2 } };
      }, runs),
    );

    const first = runAgyCliTask("第一个任务");
    const second = runAgyCliTask("第二个任务");
    const abortQueued = new AbortController();
    const third = runAgyCliTask("第三个任务", abortQueued.signal);

    await vi.waitFor(() => expect(runs).toHaveLength(1));
    abortQueued.abort();
    await expect(third).rejects.toThrow("已取消");
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(cp.spawn).toHaveBeenCalledTimes(1);

    releaseFirst();
    await expect(first).resolves.toMatchObject({ text: '{"n":1}' });
    await expect(second).resolves.toMatchObject({ text: '{"n":2}' });
    expect(cp.spawn).toHaveBeenCalledTimes(2);
  });

  it("登录自检只运行 login --status，probeAgentReadiness 与 probeServices 正确报告 AGY CLI 且不请求 Mastra", async () => {
    vi.stubEnv("MASTRA_API_URL", "https://flow.example.org/");
    cp.spawn.mockImplementation(fakeAgySpawn(() => ({}), runs, 0));

    await expect(probeAgyCli()).resolves.toMatchObject({ status: "ok" });
    expect(runs[0].args).toEqual(["login", "--status"]);

    const readiness = await probeAgentReadiness();
    expect(readiness).toMatchObject({
      provider: "agy-cli",
      engine: "agy-cli (default)",
      status: "ok",
      vision_supported: true,
    });

    const rows = await probeServices();
    expect(rows[1]).toMatchObject({ name: "AGY CLI", status: "ok", checked_at: expect.any(String) });
    expect(rows.some((row) => row.name === "Mastra")).toBe(false);
    expect(http.mock.calls.some(([target]) => String(target).includes("flow.example.org"))).toBe(false);

    cp.spawn.mockImplementation(fakeAgySpawn(() => ({}), runs, 1));
    await expect(probeAgyCli()).resolves.toMatchObject({
      status: "error",
      detail: expect.stringContaining("agy login"),
    });

    vi.stubEnv("AGENT_PROVIDER", "mastra");
    await expect(probeAgyCli()).resolves.toMatchObject({ status: "unchecked" });
  });
});
