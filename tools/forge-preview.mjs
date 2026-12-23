#!/usr/bin/env node
/**
 * @file 路线 B 独立站静态产物零依赖预览服务器
 * @description 将 workspaces/<slug>/site/out 直接托管到本地 HTTP 端口，并内置 /api/inquiries 落盘测试接口。
 */
import { createServer } from "node:http";
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, normalize, resolve } from "node:path";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".xml": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".woff2": "font/woff2",
};

const args = process.argv.slice(2);
const slug = args.find((a) => !a.startsWith("-"));
const portIdx = args.indexOf("--port");
const port = portIdx >= 0 && args[portIdx + 1] ? Number(args[portIdx + 1]) : 3020;

if (!slug || !/^[a-z0-9-]+$/.test(slug)) {
  console.error("用法: pnpm site:forge-preview <slug> [--port 3020]");
  process.exit(1);
}

const root = process.cwd();
const outDir = resolve(root, "workspaces", slug, "site", "out");
const inquiriesDir = resolve(root, "workspaces", slug, "dossier", "inquiries");
if (!existsSync(outDir)) {
  console.error(`未找到静态导出产物目录：${outDir}\n请先运行：pnpm site:forge ${slug}`);
  process.exit(1);
}

const server = createServer((req, res) => {
  const url = new URL(req.url || "/", `http://127.0.0.1:${port}`);

  if (req.method === "POST" && url.pathname === "/api/inquiries") {
    let raw = "";
    req.on("data", (chunk) => { raw += chunk; });
    req.on("end", () => {
      try {
        const body = JSON.parse(raw || "{}");
        if (body.company_website_fax) {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: true, filtered: true }));
          return;
        }
        mkdirSync(inquiriesDir, { recursive: true });
        appendFileSync(
          join(inquiriesDir, "inquiries.jsonl"),
          JSON.stringify({ receivedAt: new Date().toISOString(), tenantId: slug, ...body }) + "\n",
          "utf8"
        );
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true }));
      } catch {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: false, error: "Invalid JSON" }));
      }
    });
    return;
  }

  const decoded = decodeURIComponent(url.pathname);
  const safePath = normalize(decoded).replace(/^(\.\.[/\\])+/, "").replace(/^[/\\]+/, "");
  let target = resolve(outDir, safePath);
  if (!target.startsWith(outDir)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  if (existsSync(target) && statSync(target).isDirectory()) {
    target = join(target, "index.html");
  } else if (!existsSync(target) && existsSync(target + ".html")) {
    target = target + ".html";
  } else if (!existsSync(target) && existsSync(join(target, "index.html"))) {
    target = join(target, "index.html");
  }

  if (!existsSync(target) || !statSync(target).isFile()) {
    const notFound = join(outDir, "404.html");
    res.writeHead(404, { "Content-Type": "text/html; charset=utf-8" });
    res.end(existsSync(notFound) ? readFileSync(notFound) : "404 Not Found");
    return;
  }

  const mime = MIME[extname(target).toLowerCase()] || "application/octet-stream";
  res.writeHead(200, { "Content-Type": mime, "Cache-Control": "no-store" });
  res.end(readFileSync(target));
});

server.listen(port, "127.0.0.1", () => {
  console.log(`\n[SiteForge · 路线 B 预览] ${slug} 已启动`);
  console.log(`  预览地址：http://127.0.0.1:${port}/`);
  console.log(`  静态目录：${outDir}`);
  console.log("  按 Ctrl+C 停止预览\n");
});
