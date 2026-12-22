/**
 * @file 本机 Edge/Chrome 无头浏览器驱动
 * @description 通过 DevTools 协议打开页面并执行脚本，为评测基准提供与分析器无关的渲染真值。
 */
import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const CANDIDATES = [
  process.env.BENCH_BROWSER,
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "/usr/bin/google-chrome",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
].filter((p): p is string => !!p);

export interface CdpMessage { id?: number; method?: string; params?: Record<string, unknown>; result?: Record<string, unknown>; error?: { message: string }; sessionId?: string }

/** 单个浏览器进程与一条 DevTools 连接。 */
export class HeadlessBrowser {
  private seq = 0;
  private pending = new Map<number, { resolve: (v: Record<string, unknown>) => void; reject: (e: Error) => void }>();
  private listeners: ((m: CdpMessage) => void)[] = [];
  private constructor(private proc: ChildProcess, private ws: WebSocket, private profile: string) {
    ws.addEventListener("message", (event) => {
      const msg = JSON.parse(String(event.data)) as CdpMessage;
      if (msg.id && this.pending.has(msg.id)) {
        const p = this.pending.get(msg.id)!;
        this.pending.delete(msg.id);
        if (msg.error) p.reject(new Error(msg.error.message));
        else p.resolve(msg.result ?? {});
      } else this.listeners.forEach((fn) => fn(msg));
    });
  }

  /** 启动无头浏览器；代理沿用 HTTP(S)_PROXY，本机地址直连。 */
  static async launch(): Promise<HeadlessBrowser> {
    const exe = CANDIDATES.find((p) => existsSync(p));
    if (!exe) throw new Error("未找到 Edge/Chrome，可用 BENCH_BROWSER 指定浏览器路径。");
    const profile = mkdtempSync(join(tmpdir(), "sf-bench-"));
    const proxy = process.env.HTTPS_PROXY || process.env.HTTP_PROXY;
    const args = [
      "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--mute-audio",
      "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--window-size=1440,900", "--hide-scrollbars",
      ...(proxy ? [`--proxy-server=${proxy}`, "--proxy-bypass-list=localhost;127.0.0.1;<local>"] : []),
      "about:blank",
    ];
    const proc = spawn(exe, args, { stdio: "ignore", windowsHide: true });
    const portFile = join(profile, "DevToolsActivePort");
    for (let i = 0; i < 100 && !existsSync(portFile); i++) await delay(100);
    if (!existsSync(portFile)) throw new Error("浏览器未能启动 DevTools 端口。");
    const [port, path] = readFileSync(portFile, "utf8").trim().split("\n");
    const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`);
    await new Promise<void>((resolve, reject) => { ws.addEventListener("open", () => resolve()); ws.addEventListener("error", () => reject(new Error("DevTools 连接失败"))); });
    return new HeadlessBrowser(proc, ws, profile);
  }

  /** 订阅 DevTools 事件，返回取消订阅函数。 */
  on(listener: (msg: CdpMessage) => void): () => void {
    this.listeners.push(listener);
    return () => { this.listeners = this.listeners.filter((fn) => fn !== listener); };
  }

  /** 发送 DevTools 命令。 */
  send(method: string, params: Record<string, unknown> = {}, sessionId?: string): Promise<Record<string, unknown>> {
    const id = ++this.seq;
    this.ws.send(JSON.stringify({ id, method, params, sessionId }));
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }));
  }

  /** 打开页面、滚动触发懒加载后执行表达式，返回 JSON 结果。 */
  async evaluate<T>(url: string, expression: string, opts: { settleMs?: number; timeoutMs?: number; width?: number; height?: number } = {}): Promise<T> {
    const { targetId } = await this.send("Target.createTarget", { url: "about:blank" }) as { targetId: string };
    const { sessionId } = await this.send("Target.attachToTarget", { targetId, flatten: true }) as { sessionId: string };
    try {
      await this.send("Page.enable", {}, sessionId);
      const { userAgent } = await this.send("Browser.getVersion") as { userAgent: string };
      // 使用与普通访客一致的 UA，避免站点对 HeadlessChrome 返回人机校验页。
      await this.send("Emulation.setUserAgentOverride", { userAgent: userAgent.replace("HeadlessChrome", "Chrome") }, sessionId);
      await this.send("Emulation.setDeviceMetricsOverride", { width: opts.width ?? 1440, height: opts.height ?? 900, deviceScaleFactor: 1, mobile: false }, sessionId);
      await this.send("Page.navigate", { url }, sessionId);
      // about:blank 的 load 事件可能晚到，按地址与 readyState 轮询确认目标页已加载完成。
      const deadline = Date.now() + (opts.timeoutMs ?? 45_000);
      while (Date.now() < deadline) {
        const state = await this.send("Runtime.evaluate", { expression: "location.href + ' ' + document.readyState + ' ' + (document.body ? document.body.innerText.length : 0)", returnByValue: true }, sessionId)
          .catch(() => ({ result: { value: "" } })) as { result?: { value?: string } };
        const [href, ready, textLength] = String(state.result?.value ?? "").split(" ");
        // 部分站点先返回无正文的跳转/校验页，正文出现后才算加载完成。
        if (href?.startsWith("http") && ready === "complete" && Number(textLength) > 200) break;
        await delay(250);
      }
      await delay(opts.settleMs ?? 2500);
      await this.send("Runtime.evaluate", { expression: "(async()=>{for(let y=0;y<document.documentElement.scrollHeight&&y<20000;y+=800){scrollTo(0,y);await new Promise(r=>setTimeout(r,120));}scrollTo(0,0);await new Promise(r=>setTimeout(r,600));})()", awaitPromise: true }, sessionId);
      const res = await this.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, timeout: 20_000 }, sessionId) as { result?: { value?: unknown }; exceptionDetails?: { text?: string; exception?: { description?: string } } };
      if (res.exceptionDetails) throw new Error("页面脚本异常：" + (res.exceptionDetails.exception?.description ?? res.exceptionDetails.text ?? "").slice(0, 300));
      return res.result?.value as T;
    } finally {
      await this.send("Target.closeTarget", { targetId }).catch(() => undefined);
    }
  }

  /** 关闭浏览器并删除临时配置目录。 */
  async close(): Promise<void> {
    await this.send("Browser.close").catch(() => undefined);
    this.ws.close();
    await delay(500);
    if (!this.proc.killed) this.proc.kill();
    try { rmSync(this.profile, { recursive: true, force: true }); } catch { /* 浏览器可能仍占用文件 */ }
  }
}
