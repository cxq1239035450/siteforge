import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer, type IncomingHttpHeaders } from "node:http";
import { expect, it } from "vitest";
import type { VitalSample } from "@siteforge/contracts";
import { postVital } from "../apps/platform/src/components/vital-transport";

/** 用浏览器实际构造请求头，不访问真实站点。 */
it.runIf(process.env.SITEFORGE_TEST_BROWSER === "1")("指标上报保留同源校验，不附带站点 Cookie 或页面地址", async () => {
  const { chromium } = await import("playwright-core");
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "msedge", headless: true });
  let headers: IncomingHttpHeaders = {};
  let body = "";
  const server = createServer((req, res) => {
    if (req.method === "POST" && req.url === "/api/vitals") {
      headers = req.headers;
      req.on("data", data => { body += String(data); });
      req.on("end", () => res.writeHead(204).end());
      return;
    }
    res.writeHead(200, { "Content-Type": "text/html", "Set-Cookie": "fixture=1; HttpOnly; Path=/" });
    res.end("<!doctype html><title>Local vitals transport</title>");
  });
  const sample: VitalSample = { name: "LCP", value: 1584, ticket: { slug: "sample", release: randomUUID(),
    nonce: randomUUID(), at: Date.now(), signature: "0".repeat(64) } };
  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("临时指标接收器启动失败");
    const origin = "http://127.0.0.1:" + address.port;
    const page = await browser.newPage();
    await page.goto(origin + "/en/contact");
    expect(await page.context().cookies()).toHaveLength(1);
    expect(await page.evaluate(postVital, sample)).toBe(204);
    expect(headers.origin).toBe(origin);
    expect(headers["sec-fetch-site"]).toBe("same-origin");
    expect(Number(headers["content-length"])).toBe(Buffer.byteLength(body));
    expect(Buffer.byteLength(body)).toBeLessThanOrEqual(1024);
    expect(headers.cookie).toBeUndefined();
    expect(headers.referer).toBeUndefined();
    expect(JSON.parse(body)).toEqual(sample);
  } finally { server.close(); await browser.close(); }
}, 60_000);
