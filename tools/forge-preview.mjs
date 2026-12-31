#!/usr/bin/env node
/**
 * @file 路线 B 独立站静态预览服务器
 * @description 仅绑定本机。可选通过验收且摘要一致的队列候选，表单只校验不入库。
 */
import { createServer } from "node:http";
import { existsSync, readFileSync, statSync, realpathSync } from "node:fs";
import { extname, join, normalize, resolve, sep } from "node:path";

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
  ".avif": "image/avif",
  ".pdf": "application/pdf",
  ".ico": "image/x-icon",
  ".xml": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".woff2": "font/woff2",
};

const args = process.argv.slice(2);
const slug = args.find((a) => !a.startsWith("-"));
const portIdx = args.indexOf("--port");
const port = portIdx >= 0 && args[portIdx + 1] ? Number(args[portIdx + 1]) : 3020;

if (!slug || !/^[a-z0-9-]+$/.test(slug) || !Number.isInteger(port) || port < 1 || port > 65535) {
  console.error("用法: pnpm site:forge-preview <slug> [--candidate] [--port 3020]");
  process.exit(1);
}

const root = process.env.SITEFORGE_ROOT || process.cwd();
let outDir = resolve(root, "workspaces", slug, "site", "out");
let prefix = "";
let entry = "/";
if (args.includes("--candidate")) {
  try {
    const { forgeCandidate } = await import("../apps/platform/src/lib/forge-build.ts");
    const { buildFiles } = await import("../apps/platform/src/lib/build-files.ts");
    const snapshot = forgeCandidate(slug);
    if (!snapshot || !forgeCandidate(slug, snapshot.id)) throw new Error();
    outDir = join(buildFiles(root, slug, snapshot.id).dir, "candidate", "site", "out");
    prefix = "/forge-preview/" + slug + "/" + snapshot.id;
    entry = "/" + snapshot.locale + "/";
  } catch {
    console.error("本站暂无已验收的源码候选，或候选文件已变更。请先在任务中心检查建站结果。");
    process.exit(1);
  }
}
if (!existsSync(outDir)) {
  console.error(`未找到静态导出产物目录：${outDir}\n请先运行：pnpm site:forge ${slug}`);
  process.exit(1);
}

const server = createServer((req, res) => {
  if (!["127.0.0.1:" + port, "localhost:" + port].includes(req.headers.host)) {
    res.writeHead(403).end();
    return;
  }
  if (!req.url?.startsWith("/") || req.url.startsWith("//") || req.url.includes("\\")) {
    res.writeHead(400).end();
    return;
  }
  const url = new URL(req.url || "/", `http://127.0.0.1:${port}`);
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Content-Security-Policy", "default-src 'self'; img-src 'self' data: blob:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");

  if (req.method === "POST" && url.pathname === "/api/inquiries") {
    let raw = "";
    req.setEncoding("utf8");
    req.on("data", (chunk) => { if (raw.length <= 65536) raw += chunk; });
    req.on("end", () => {
      try {
        const body = JSON.parse(raw || "{}");
        if (body.company_website_fax) {
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ ok: true, filtered: true }));
          return;
        }
        if (raw.length > 65536 || body.tenantId !== slug || typeof body.fullName !== "string" ||
          !body.fullName.trim() || body.fullName.length > 120 || typeof body.email !== "string" || body.email.length > 254 ||
          !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email) || typeof body.requirements !== "string" ||
          body.requirements.trim().length < 10 || body.requirements.length > 2000) throw new Error();
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, preview: true }));
      } catch {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: false, error: "Invalid inquiry fields." }));
      }
    });
    return;
  }

  if (!["GET", "HEAD"].includes(req.method)) { res.writeHead(405).end(); return; }
  let decoded;
  try { decoded = decodeURIComponent(url.pathname); } catch { res.writeHead(400).end(); return; }
  if (/[\0:\\]/.test(decoded)) { res.writeHead(400).end(); return; }
  if (prefix && (decoded === prefix || decoded.startsWith(prefix + "/"))) {
    decoded = decoded.slice(prefix.length) || "/";
  }
  if (decoded.split("/").some(part => part === ".." || part.startsWith("."))) { res.writeHead(403).end(); return; }
  const safePath = normalize(decoded).replace(/^(\.\.[/\\])+/, "").replace(/^[/\\]+/, "");
  let target = resolve(outDir, safePath);
  if (target !== outDir && !target.startsWith(outDir + sep)) {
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
    res.end(existsSync(notFound) && realpathSync(notFound).startsWith(realpathSync(outDir) + sep) ? readFileSync(notFound) : "404 Not Found");
    return;
  }

  if (!realpathSync(target).startsWith(realpathSync(outDir) + sep)) { res.writeHead(403).end(); return; }
  const mime = MIME[extname(target).toLowerCase()] || "application/octet-stream";
  res.writeHead(200, { "Content-Type": mime, "Cache-Control": "no-store" });
  res.end(readFileSync(target));
});

server.listen(port, "127.0.0.1", () => {
  console.log(`\n[SiteForge · 路线 B 预览] ${slug} 已启动`);
  console.log(`  预览地址：http://127.0.0.1:${port}${entry}`);
  console.log(`  静态目录：${outDir}`);
  console.log("  按 Ctrl+C 停止预览\n");
});
