/**
 * @file Mastra 工作流协议测试
 * @description 全部 HTTP 请求使用内存替身，检查只读任务、结果信封、取消与异常脱敏。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getMastraStatus, runMastraTask } from "../packages/adapters/src/mastra";

const http = vi.fn<typeof fetch>();
const origin = "https://mastra.example.test";
const prompt = '只返回 {"nonce":"示例-01","reply":"..."}';
const json = (data: unknown, status = 200) => Response.json(data, { status });
const ok = (engine: string, output: string) =>
  json({ status: "success", result: { engine, output, durationMs: 2 } });

beforeEach(() => {
  vi.stubGlobal("fetch", http);
  vi.stubEnv("AGENT_PROVIDER", "mastra");
  vi.stubEnv("MASTRA_API_URL", origin + "/");
  vi.stubEnv("MASTRA_API_KEY", "test-token");
  vi.stubEnv("MASTRA_ASSISTANT_ENGINE", "");
  vi.stubEnv("MASTRA_ENGINE", "");
  vi.stubEnv("MASTRA_AGY_WORKFLOW_ID", "");
  vi.stubEnv("MASTRA_CODEX_WORKFLOW_ID", "");
  vi.stubEnv("MASTRA_POLL_INTERVAL_MS", "1");
  vi.stubEnv("MASTRA_REQUEST_TIMEOUT_MS", "9000");
  vi.stubEnv("MASTRA_TASK_TIMEOUT_MS", "120000");
});

afterEach(() => {
  http.mockReset();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("Mastra HTTP 工作流", () => {
  it("状态只返回引擎和配置情况，不依赖远端探针", () => {
    expect(getMastraStatus()).toEqual({ provider: "mastra", configured: true, engine: "agy" });
    expect(http).not.toHaveBeenCalled();
  });

  it.each([
    ["AGENT_PROVIDER", "mock"], ["MASTRA_API_URL", ""], ["MASTRA_ENGINE", "unknown"],
    ["MASTRA_TASK_TIMEOUT_MS", "1800001"], ["MASTRA_POLL_INTERVAL_MS", "-1"],
  ])("缺少可用配置时拒绝调用 %s", async (name, value) => {
    vi.stubEnv(name, value);
    expect(getMastraStatus().configured).toBe(false);
    await expect(runMastraTask(prompt)).rejects.toThrow("未配置");
    expect(http).not.toHaveBeenCalled();
  });

  it("运行不存在时创建并启动一次，轮询至成功。agy 优先使用结构化输出", async () => {
    const data = { nonce: "示例-01", reply: "答复" };
    http.mockResolvedValueOnce(json({}, 404)).mockResolvedValueOnce(json({}))
      .mockResolvedValueOnce(json({})).mockResolvedValueOnce(json({ status: "pending" }))
      .mockResolvedValueOnce(json({ status: "running" }))
      .mockResolvedValueOnce(ok("agy", JSON.stringify({ status: "SUCCESS", structured_output: data, response: "不用" })));
    const result = await runMastraTask(prompt);
    expect(result).toEqual({ engine: "agy", text: JSON.stringify(data), runId: expect.any(String) });
    const base = origin + "/api/workflows/agy-task";
    const get = base + "/runs/" + result.runId + "?fields=result,error";
    expect(http.mock.calls.map(([url]) => url)).toEqual([
      get, base + "/create-run?runId=" + result.runId, base + "/start?runId=" + result.runId, get, get, get,
    ]);
    expect(http.mock.calls.map(([, init]) => init?.method)).toEqual(["GET", "POST", "POST", "GET", "GET", "GET"]);
    const start = http.mock.calls[2]?.[1];
    expect(start?.headers).toMatchObject({ Authorization: "Bearer test-token", "Content-Type": "application/json" });
    expect(start?.redirect).toBe("error");
    const request = JSON.parse(String(start?.body));
    expect(request).toEqual({ inputData: {
      mode: "plan", webSearch: false, outputFormat: "json", task: expect.stringContaining(prompt), timeoutMs: 120000,
    } });
    expect(request.inputData.task).toContain("禁止使用工具");
    expect(request.inputData).not.toHaveProperty("jsonSchema");
  });

  it.each(["agy", "codex"])("%s 启动工作流时原样传递调用方的 JSON Schema", async (engine) => {
    vi.stubEnv("MASTRA_ENGINE", engine);
    const schema = {
      type: "object",
      properties: { nonce: { type: "string" }, reply: { type: "string" } },
      required: ["nonce", "reply"],
      additionalProperties: false,
    };
    const reply = { nonce: "示例-01", reply: "答复" };
    const output = engine === "agy" ? { structured_output: reply } : reply;
    http.mockResolvedValueOnce(json({ status: "pending" }))
      .mockResolvedValueOnce(json({}))
      .mockResolvedValueOnce(ok(engine, JSON.stringify(output)));
    const result = await runMastraTask(prompt, undefined, schema);
    expect(JSON.parse(result.text)).toEqual(reply);
    expect(http.mock.calls[1]?.[0]).toContain("/" + engine + "-task/start?");
    const body = JSON.parse(String(http.mock.calls[1]?.[1]?.body));
    expect(body.inputData.jsonSchema).toStrictEqual(schema);
    expect(body.inputData).toMatchObject({ mode: "plan", webSearch: false, outputFormat: "json" });
  });

  it("pending 只补发启动，Codex 直接返回去掉围栏的 JSON 文本", async () => {
    vi.stubEnv("MASTRA_ENGINE", "agy");
    vi.stubEnv("MASTRA_ASSISTANT_ENGINE", "codex");
    vi.stubEnv("MASTRA_API_KEY", "");
    vi.stubEnv("MASTRA_CODEX_WORKFLOW_ID", "codex-custom");
    http.mockResolvedValueOnce(json({ status: "pending" })).mockResolvedValueOnce(json({}))
      .mockResolvedValueOnce(ok("codex", '```json\n{"reply":"ok"}\n```'));
    const result = await runMastraTask(prompt);
    expect(result).toMatchObject({ text: '{"reply":"ok"}', engine: "codex" });
    expect(http.mock.calls.map(([, init]) => init?.method)).toEqual(["GET", "POST", "GET"]);
    expect(http.mock.calls[1]?.[0]).toContain("/codex-custom/start?");
    expect(http.mock.calls[1]?.[1]?.headers).not.toHaveProperty("Authorization");
  });

  it("复用进行中的任务，读取 agy response 并去除围栏", async () => {
    http.mockResolvedValueOnce(json({ status: "running" }))
      .mockResolvedValueOnce(ok("agy", JSON.stringify({ response: '```json\n{"id":1}\n```' })));
    await expect(runMastraTask(prompt)).resolves.toMatchObject({ text: '{"id":1}' });
    expect(http.mock.calls.map(([, init]) => init?.method)).toEqual(["GET", "GET"]);
  });

  it("相同的任务文本也不跨调用共享运行标识", async () => {
    vi.stubEnv("MASTRA_ENGINE", "codex");
    http.mockImplementation(async () => ok("codex", "{}"));
    const [one, two] = await Promise.all([runMastraTask(prompt), runMastraTask(prompt)]);
    expect(one.runId).not.toBe(two.runId);
    expect(http).toHaveBeenCalledTimes(2);
    expect(http.mock.calls[0]?.[0]).toContain("/codex-task/");
  });

  it("超长 agy 输入不借助临时文件或附加目录", async () => {
    await expect(runMastraTask("a".repeat(8001))).rejects.toThrow("8000");
    expect(http).not.toHaveBeenCalled();
  });

  it("运行丢失后不重复启动", async () => {
    http.mockResolvedValueOnce(json({ status: "running" })).mockResolvedValueOnce(json({}, 404));
    await expect(runMastraTask(prompt)).rejects.toThrow("记录已丢失");
    expect(http).toHaveBeenCalledTimes(2);
  });

  it("失败响应和解析异常不暴露内部内容", async () => {
    const hidden = "test-token /private/secret";
    const cases = [
      json({ message: hidden }, 502),
      json({ status: "failed", error: hidden }),
      ok("agy", JSON.stringify({ status: "ERROR", response: hidden })),
      ok("agy", hidden),
      ok("agy", "{}"),
      ok("codex", hidden),
      json({ status: "success", result: { output: hidden } }),
      new Response(hidden),
    ];
    for (const response of cases) {
      http.mockResolvedValueOnce(response);
      const error = await runMastraTask(prompt).catch((reason: unknown) => reason);
      expect(error).toBeInstanceOf(Error);
      expect(String(error)).not.toMatch(/test-token|private|secret/);
    }
  });

  it("单个请求超时立即结束", async () => {
    vi.useFakeTimers();
    http.mockImplementationOnce((_url, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new Error("test-token")));
    }));
    const result = expect(runMastraTask(prompt)).rejects.toThrow("请求超时");
    await vi.advanceTimersByTimeAsync(9_000);
    await result;
    expect(http).toHaveBeenCalledTimes(1);
  });

  it("超过工作流宽限期取消任务，远端取消失败也保留超时错误", async () => {
    vi.useFakeTimers();
    vi.stubEnv("MASTRA_TASK_TIMEOUT_MS", "1000");
    vi.stubEnv("MASTRA_POLL_INTERVAL_MS", "62000");
    http.mockResolvedValueOnce(json({ status: "running" })).mockResolvedValueOnce(json({}, 500));
    const result = expect(runMastraTask(prompt)).rejects.toThrow("执行超时");
    await vi.advanceTimersByTimeAsync(61_000);
    await result;
    expect(http.mock.calls[1]?.[0]).toMatch(/\/runs\/[^/]+\/cancel$/);
    expect(http.mock.calls[1]?.[1]?.method).toBe("POST");
  });

  it("预先取消不创建任务，轮询中取消会请求远端停止", async () => {
    await expect(runMastraTask(prompt, AbortSignal.abort())).rejects.toThrow("已取消");
    expect(http).not.toHaveBeenCalled();
    vi.useFakeTimers();
    const ctrl = new AbortController();
    http.mockResolvedValueOnce(json({ status: "running" })).mockResolvedValueOnce(json({}));
    const result = expect(runMastraTask(prompt, ctrl.signal)).rejects.toThrow("已取消");
    await vi.advanceTimersByTimeAsync(0);
    ctrl.abort();
    await result;
    expect(http.mock.calls[1]?.[0]).toMatch(/\/cancel$/);
    expect(http.mock.calls[1]?.[1]?.signal?.aborted).toBe(false);
  });
});
