/**
 * @file SiteForge Rakazo HTTP 协议测试
 * @description 使用虚构配置与内存响应，覆盖任务归属、追问、限流、取消及错误降敏。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getRakazoStatus, runRakazoReview } from "../packages/adapters/src/rakazo";

const pause = vi.hoisted(() => vi.fn(async (_ms: number) => undefined));
vi.mock("node:timers/promises", () => ({ setTimeout: pause }));

const http = vi.fn<typeof fetch>();
const base = "https://review.example.test/gateway/api/v1/tasks";
const output = JSON.stringify({ reviewToken: "test-context", note: '含 " 与 } { 的说明' });

/** 构造服务的任务响应，完全绕开真实网络。 */
function task(id: string, status: string, text?: string): Response {
  return Response.json({ id, status, output: text, error: "远端私有详情" });
}

/** 模拟服务一直没有响应，直到客户端中止请求。 */
function untilAborted(_input: unknown, init?: RequestInit): Promise<Response> {
  return new Promise((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () => reject(new Error("网络内部信息")), { once: true });
  });
}

beforeEach(() => {
  vi.stubGlobal("fetch", http);
  vi.stubEnv("REVIEWER_PROVIDER", "rakazo");
  vi.stubEnv("RAKAZO_URL", "https://review.example.test/gateway/");
  vi.stubEnv("RAKAZO_API_KEY", "mock-only");
  vi.stubEnv("RAKAZO_SITEFORGE_BOT", "站点评审");
  vi.stubEnv("RAKAZO_REQUEST_TIMEOUT_MS", undefined);
  vi.stubEnv("RAKAZO_POLL_INTERVAL_MS", undefined);
  vi.stubEnv("RAKAZO_REVIEW_TIMEOUT_MS", undefined);
});

afterEach(() => {
  http.mockReset();
  pause.mockClear();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("Rakazo 独立评审任务", () => {
  it("只返回配置状态，不向上层暴露环境配置", () => {
    expect(getRakazoStatus()).toEqual({ provider: "rakazo", configured: true });
    expect(http).not.toHaveBeenCalled();
  });

  it.each([
    ["REVIEWER_PROVIDER", "mock"],
    ["RAKAZO_SITEFORGE_BOT", ""],
    ["RAKAZO_API_KEY", " "],
    ["RAKAZO_URL", "not-a-url"],
    ["RAKAZO_URL", "ftp://review.example.test"],
    ["RAKAZO_POLL_INTERVAL_MS", "999"],
  ])("配置 %s 无效时不发送材料", async (name, value) => {
    vi.stubEnv(name, value);
    expect(getRakazoStatus().configured).toBe(false);
    await expect(runRakazoReview("内部材料")).rejects.toThrow("配置不完整");
    expect(http).not.toHaveBeenCalled();
  });

  it("每次请求使用独立任务，只返回最后的 JSON，保留服务回传的归属口令", async () => {
    const wrapped = '{"reviewToken":"old"}\n说明\n' + "\x60\x60\x60json\n" + output + "\n\x60\x60\x60";
    http.mockResolvedValueOnce(task("one", "completed", wrapped))
      .mockResolvedValueOnce(task("two", "completed", output));
    const result = await Promise.all([runRakazoReview("内容"), runRakazoReview("内容")]);
    expect(result).toEqual([{ text: output, runId: "one" }, { text: output, runId: "two" }]);
    expect(JSON.parse(result[0].text).reviewToken).toBe("test-context");
    expect(http).toHaveBeenCalledTimes(2);
    for (const [url, init] of http.mock.calls) {
      expect(url).toBe(base);
      expect(init).toMatchObject({
        method: "POST", redirect: "error", cache: "no-store",
        headers: { Authorization: "Bearer mock-only", "Content-Type": "application/json" },
      });
      expect(JSON.parse(String(init?.body))).toEqual({ bot: "站点评审", input: "内容" });
    }
  });

  it("限流后按 Retry-After 等待，补发说明后跟随新任务标识", async () => {
    http.mockResolvedValueOnce(task("job/one", "working"))
      .mockResolvedValueOnce(new Response(null, { status: 429, headers: { "Retry-After": "9" } }))
      .mockResolvedValueOnce(task("job/one", "needs_input"))
      .mockResolvedValueOnce(task("job-two", "working"))
      .mockResolvedValueOnce(task("job-two", "completed", output));
    await expect(runRakazoReview("内容")).resolves.toEqual({ text: output, runId: "job-two" });
    expect(pause.mock.calls.map(([ms]) => ms)).toEqual([5000, 9000, 5000]);
    expect(http.mock.calls.map(([url, args]) => [args?.method, url])).toEqual([
      ["POST", base], ["GET", base + "/job%2Fone"], ["GET", base + "/job%2Fone"],
      ["POST", base + "/job%2Fone/messages"], ["GET", base + "/job-two"],
    ]);
    expect(JSON.parse(String(http.mock.calls[3][1]?.body))).toEqual({ input: expect.stringContaining("reviewToken") });
  });

  it("连续追问只补发一次，不重放原材料", async () => {
    http.mockImplementation(async () => task("one", "needs_input"));
    await expect(runRakazoReview("内容")).rejects.toThrow("仍需补充材料");
    expect(http).toHaveBeenCalledTimes(2);
  });

  it("轮询拒绝意外切换的任务 ID", async () => {
    http.mockResolvedValueOnce(task("one", "working"))
      .mockResolvedValueOnce(task("two", "completed", output));
    await expect(runRakazoReview("内容")).rejects.toThrow("标识不匹配");
  });

  it.each([
    ["failed", undefined, "任务失败"],
    ["cancelled", undefined, "取消评审"],
    ["completed", "没有评分", "未返回完整"],
    ["completed", "{ invalid }", "有效的 JSON"],
    ["completed", '{"score":90}', "缺少校验口令"],
  ] as const)("任务 %s 异常时返回受控错误 %s", async (status, text, message) => {
    http.mockResolvedValueOnce(task("one", status, text));
    await expect(runRakazoReview("内容")).rejects.toThrow(message);
    expect(http).toHaveBeenCalledTimes(1);
  });

  it("连接错误与服务错误不包含地址、凭证、请求或响应正文", async () => {
    http.mockRejectedValueOnce(new Error("mock-only 内部材料 review.example.test"))
      .mockResolvedValueOnce(new Response("私密正文", { status: 403 }))
      .mockResolvedValueOnce(Response.json({ error: "私密正文" }));
    await expect(runRakazoReview("内部材料")).rejects.toThrow(/^无法连接 Rakazo$/);
    await expect(runRakazoReview("内部材料")).rejects.toThrow(/^Rakazo 请求失败（HTTP 403）$/);
    await expect(runRakazoReview("内部材料")).rejects.toThrow(/^Rakazo 返回了无效的任务信息$/);
  });

  it.each([
    ["RAKAZO_REQUEST_TIMEOUT_MS", "Rakazo 请求超时"],
    ["RAKAZO_REVIEW_TIMEOUT_MS", "Rakazo 评审超时"],
  ])("触达 %s 时终止在途 HTTP 请求", async (key, reason) => {
    vi.stubEnv(key, "30");
    http.mockImplementationOnce(untilAborted);
    await expect(runRakazoReview("内容")).rejects.toThrow(reason);
    expect(http.mock.calls[0][1]?.signal?.aborted).toBe(true);
  });

  it("支持请求前及请求途中撤销，不返回调用方的私密撤销原因", async () => {
    const controller = new AbortController();
    http.mockImplementationOnce(untilAborted);
    const result = runRakazoReview("内容", controller.signal);
    controller.abort(new Error("私密撤销原因"));
    await expect(result).rejects.toThrow(/^已停止等待 Rakazo 评审$/);
    await expect(runRakazoReview("内容", controller.signal)).rejects.toThrow(/^已停止等待 Rakazo 评审$/);
    expect(http).toHaveBeenCalledTimes(1);
  });
});
