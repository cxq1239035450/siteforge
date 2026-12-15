/**
 * @file 任务中心只读探测测试
 * @description 使用模拟服务验证固定端点、权限错误、未确认状态、超时及返回脱敏。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { probeServices } from "../apps/platform/src/lib/service-probes";

const fetchMock = vi.fn<typeof fetch>();
const plugin = { name: "firecrawl", modes: ["scrape"], status: "running" };

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  const env = {
    CRAWLER_PROVIDER: "crawler-hub", CRAWLER_HUB_URL: "https://hub.example.org/", CRAWLER_HUB_API_KEY: "sample-hub",
    AGENT_PROVIDER: "mastra", MASTRA_API_URL: "https://flow.example.org/", MASTRA_API_KEY: "sample-flow",
    MASTRA_ENGINE: "agy", MASTRA_ASSISTANT_ENGINE: "codex", MASTRA_CODEX_WORKFLOW_ID: "sample-workflow",
    REVIEWER_PROVIDER: "rakazo", RAKAZO_URL: "https://bot.example.org/api/v1/",
    RAKAZO_API_KEY: "sample-bot", RAKAZO_SITEFORGE_BOT: "review-only",
  };
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
  for (const key of ["CRAWLER_HUB_TIMEOUT_MS", "MASTRA_REQUEST_TIMEOUT_MS", "MASTRA_POLL_INTERVAL_MS",
    "MASTRA_TASK_TIMEOUT_MS", "RAKAZO_REQUEST_TIMEOUT_MS", "RAKAZO_POLL_INTERVAL_MS", "RAKAZO_REVIEW_TIMEOUT_MS"]) {
    vi.stubEnv(key, undefined);
  }
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  fetchMock.mockReset();
});

describe("任务中心服务探测", () => {
  it("无已验证任务时仅访问 Rakazo 根页面，不发送密钥，不读取正文", async () => {
    const response = Response.json({ output: "sample-sensitive-task" }, { status: 404 });
    const reader = vi.spyOn(response.body!, "getReader");
    fetchMock.mockResolvedValueOnce(Response.json([plugin]))
      .mockResolvedValueOnce(Response.json({ name: "sample-workflow", steps: {} }))
      .mockResolvedValueOnce(response);
    const rows = await probeServices();
    expect(rows.map(row => row.status)).toEqual(["ok", "ok", "unchecked"]);
    expect(rows.every(row => row.checked_at !== null)).toBe(true);
    expect(rows[2].detail).toMatch(/404.*未验证专属 Bot/);
    expect(JSON.stringify(rows)).not.toMatch(/sample-|\.example\.org|review-only/);
    expect(reader).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(3);
    const [hub, flow, bot] = fetchMock.mock.calls;
    expect(hub[0]).toBe("https://hub.example.org/api/plugins");
    expect(hub[1]?.headers).toMatchObject({ "X-API-Key": "sample-hub", "X-Client-Name": "siteforge" });
    expect(flow[0]).toBe("https://flow.example.org/api/workflows/sample-workflow");
    expect(flow[1]?.headers).toMatchObject({ Authorization: "Bearer sample-flow" });
    expect(bot[0]).toBe("https://bot.example.org/");
    expect(new Headers(bot[1]?.headers).has("Authorization")).toBe(false);
    for (const [, init] of fetchMock.mock.calls) {
      expect(init).toMatchObject({ method: "GET", redirect: "error", cache: "no-store" });
      expect(init?.body).toBeUndefined();
      expect(init?.signal).toBeInstanceOf(AbortSignal);
    }
  });

  it("只核对服务端已验证的本站完成任务，不显示任务编号或输入输出", async () => {
    fetchMock.mockResolvedValueOnce(Response.json([plugin]))
      .mockResolvedValueOnce(Response.json({ name: "sample-workflow", steps: {} }))
      .mockResolvedValueOnce(Response.json({
        id: "site-task-001", status: "completed", input: "sensitive-input", output: "sensitive-output",
      }));
    const rows = await probeServices("site-task-001");
    expect(rows[2].status).toBe("ok");
    expect(rows[2].detail).toMatch(/凭据有效.*已完成任务可读/);
    expect(JSON.stringify(rows)).not.toMatch(/sample-|sensitive-|site-task-001/);
    const tasks = fetchMock.mock.calls.filter(([url]) => String(url).includes("/tasks/"));
    expect(tasks).toHaveLength(1);
    expect(tasks[0][0]).toBe("https://bot.example.org/api/v1/tasks/site-task-001");
    expect(tasks[0][1]).toMatchObject({
      method: "GET", redirect: "error", headers: { Authorization: "Bearer sample-bot" },
    });
  });

  it.each([
    ["other-site", "completed", 200, "error"],
    ["site-task-001", "working", 200, "unchecked"],
    ["site-task-001", "completed", 404, "error"],
  ] as const)("任务编号或状态未通过时拒绝确认 %#", async (id, status, code, expected) => {
    fetchMock.mockResolvedValueOnce(Response.json([plugin]))
      .mockResolvedValueOnce(Response.json({ name: "sample-workflow", steps: {} }))
      .mockResolvedValueOnce(Response.json({ id, status, output: "sensitive-output" }, { status: code }));
    const rows = await probeServices("site-task-001");
    expect(rows[2].status).toBe(expected);
    expect(JSON.stringify(rows)).not.toMatch(/other-site|site-task-001|sensitive-output/);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("非法编号不触发 Rakazo 请求", async () => {
    fetchMock.mockResolvedValueOnce(Response.json([plugin]))
      .mockResolvedValueOnce(Response.json({ name: "sample-workflow", steps: {} }));
    const rows = await probeServices("not/an/id");
    expect(rows[2].status).toBe("error");
    expect(rows[2].checked_at).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("未启用、工作流编号非法或 URL 夹带凭据时不发出请求", async () => {
    vi.stubEnv("CRAWLER_PROVIDER", "direct");
    vi.stubEnv("MASTRA_CODEX_WORKFLOW_ID", "not/an/id");
    vi.stubEnv("RAKAZO_URL", "https://example.org/?token=invalid");
    const rows = await probeServices();
    expect(rows.every(row => row.status === "unchecked" && row.checked_at === null)).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("凭据拒绝与网络故障独立显示，不返回服务正文或内部地址", async () => {
    fetchMock.mockResolvedValueOnce(new Response("sample-hub", { status: 401 }))
      .mockRejectedValueOnce(new Error("sample-flow https://flow.example.org"))
      .mockResolvedValueOnce(new Response("sample-bot", { status: 403 }));
    const rows = await probeServices("site-task-001");
    expect(rows.map(row => row.status)).toEqual(["error", "error", "error"]);
    expect(rows[0].detail).toMatch(/拒绝.*401/);
    expect(rows[1].detail).toContain("连接失败");
    expect(rows[2].detail).toMatch(/拒绝.*403/);
    expect(JSON.stringify(rows)).not.toMatch(/sample-|\.example\.org/);
  });

  it("停用的插件、工作流不匹配和普通 200 响应都不足以确认业务可用", async () => {
    fetchMock.mockResolvedValueOnce(Response.json([{ ...plugin, status: "stopped" }]))
      .mockResolvedValueOnce(Response.json({ name: "other", steps: [] }))
      .mockResolvedValueOnce(new Response("login page"));
    const rows = await probeServices();
    expect(rows.map(row => row.status)).toEqual(["error", "error", "unchecked"]);
  });

  it("超时、HTML 登录页和限流均不通过检查", async () => {
    vi.spyOn(AbortSignal, "timeout").mockReturnValueOnce(AbortSignal.abort());
    fetchMock.mockRejectedValueOnce(new Error("sensitive"))
      .mockResolvedValueOnce(new Response("<html>Login</html>", { headers: { "Content-Type": "text/html" } }))
      .mockResolvedValueOnce(new Response(null, { status: 429 }));
    const rows = await probeServices();
    expect(rows[0].detail).toContain("超时");
    expect(rows[1].status).toBe("error");
    expect(rows[2].detail).toContain("429");
  });
});
