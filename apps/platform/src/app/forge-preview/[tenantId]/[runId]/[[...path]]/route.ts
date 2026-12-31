import { existsSync, lstatSync, readFileSync, realpathSync, statSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { extname, join, resolve, sep } from "node:path";
import { NextResponse, type NextRequest } from "next/server";
import { resolveTenantWorkspacePaths } from "@siteforge/generator";
import { checkPreview, resolveWorkspaceRoot } from "../../../../../lib/admin-auth";
import { LIVE_PREVIEW_RUN_ID, PREVIEW_COOKIE } from "../../../../../lib/build-preview";

const SAFE_TENANT_SLUG_RE = /^[a-z0-9-]+$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 允许通过 Track B 鉴权预览路由分发的静态资产 MIME 白名单。 */
const MIME_WHITELIST: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".avif": "image/avif",
  ".gif": "image/gif",
  ".woff": "font/woff",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
  ".pdf": "application/pdf",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
};

/** 判断预览链接是否指向静态媒体或 PDF 下载文件，此类链接不应追加 ?studio=1。 */
function isPreviewAssetOrDownloadHref(relPath: string): boolean {
  const clean = relPath.split(/[?#]/, 1)[0].toLowerCase();
  return clean.startsWith("media/") || clean.endsWith(".pdf");
}

type RouteContext = {
  params: Promise<{ tenantId: string; runId: string; path?: string[] }>;
};

/** 构造统一不可缓存、禁止爬虫收录的安全 404 响应，避免暴露租户或候选存在性。 */
function notFoundResponse(): NextResponse {
  return new NextResponse(null, {
    status: 404,
    headers: {
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex, nofollow",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
}

/** 根据租户与运行标识解析允许读取的静态导出根目录，严格校验符号链接与目录存在性。 */
function resolveAuthorizedForgeOutDir(tenantId: string, runId: string): string | null {
  const root = resolveWorkspaceRoot();
  const paths = resolveTenantWorkspacePaths(root, tenantId);
  const outDir =
    runId === LIVE_PREVIEW_RUN_ID
      ? join(paths.siteDir, "out")
      : join(paths.artifactsDir, "builds", runId, "candidate", "site", "out");

  if (!existsSync(outDir)) return null;
  try {
    const stat = lstatSync(outDir);
    if (stat.isSymbolicLink() || !stat.isDirectory()) return null;
    return outDir;
  } catch {
    return null;
  }
}

/** 在静态导出目录内解析目标文件并严格阻断路径穿越与符号链接逃逸。 */
function resolveSafeStaticFile(outDir: string, segments: string[]): string | null {
  for (const seg of segments) {
    if (
      !seg ||
      seg === "." ||
      seg === ".." ||
      seg.includes("/") ||
      seg.includes("\\") ||
      seg.includes("\0")
    ) {
      return null;
    }
  }

  const baseDir = resolve(outDir);
  let realBaseDir: string;
  try {
    realBaseDir = realpathSync(baseDir);
  } catch {
    return null;
  }

  const candidate = segments.length > 0 ? resolve(baseDir, ...segments) : baseDir;
  if (candidate !== baseDir && !candidate.startsWith(baseDir + sep)) {
    return null;
  }

  const probeOrder: string[] = [];
  if (existsSync(candidate)) {
    try {
      const stat = lstatSync(candidate);
      if (stat.isSymbolicLink()) return null;
      if (stat.isDirectory()) {
        probeOrder.push(join(candidate, "index.html"));
      } else if (stat.isFile()) {
        probeOrder.push(candidate);
      }
    } catch {
      return null;
    }
  } else {
    probeOrder.push(`${candidate}.html`, join(candidate, "index.html"));
  }

  for (const filePath of probeOrder) {
    if (!existsSync(filePath)) continue;
    const resolvedFile = resolve(filePath);
    if (!resolvedFile.startsWith(baseDir + sep)) continue;
    try {
      const stat = lstatSync(resolvedFile);
      if (stat.isSymbolicLink() || !stat.isFile()) continue;
      const realFile = realpathSync(resolvedFile);
      if (!realFile.startsWith(realBaseDir + sep)) continue;
      if (!statSync(realFile).isFile()) continue;
      return realFile;
    } catch {
      continue;
    }
  }

  return null;
}

/** 为预览态 HTML 内存补全未带前缀的根相对静态资产/页面路径，并在 ?studio=1 时动态注入选区桥接脚本。 */
function transformPreviewHtml(
  html: string,
  previewPrefix: string,
  nonce: string | undefined
): string {
  const studioMode = Boolean(nonce);
  // 1. 兜底重写根相对 /_next/、/media/、/favicon.ico（已带 /forge-preview/ 前缀的保持不变）
  let out = html.replace(
    /((?:src|href|poster)=["'])\/(?!forge-preview\/|studio-bridge\/|\/)(_next\/|media\/|favicon\.ico)/gi,
    `$1${previewPrefix}/$2`
  );

  // 2. 兜底重写内联脚本或数据载荷中未加前缀的 "/_next/static/ 与 "/media/
  out = out.replace(
    /(["'])\/(?!forge-preview\/)(_next\/static\/|media\/)/g,
    `$1${previewPrefix}/$2`
  );

  // 3. 兜底重写内联 CSS 中的 url(/media/...) 与 url(/_next/...)
  out = out.replace(
    /(url\(\s*["']?)\/(?!forge-preview\/)(_next\/|media\/)/gi,
    `$1${previewPrefix}/$2`
  );

  // 4. 兜底重写根入口页的 <meta http-equiv="refresh" content="0; url=/en/" />
  out = out.replace(
    /(content=["'][^"']*?\burl\s*=\s*)\/(?!forge-preview\/|\/)/gi,
    `$1${previewPrefix}/`
  );

  // 5. 兜底重写站内相对页面链接 <a href="/en/...">，避免预览 iframe 跳转脱离鉴权前缀
  out = out.replace(
    /(<a\b[^>]*?\bhref=["'])\/(?!forge-preview\/|studio-bridge\/|api\/|\/)([^"']*)(["'])/gi,
    (_full, prefix: string, rest: string, quote: string) => {
      if (!studioMode || isPreviewAssetOrDownloadHref(rest)) {
        return `${prefix}${previewPrefix}/${rest}${quote}`;
      }
      const hashIdx = rest.indexOf("#");
      const pathPart = hashIdx >= 0 ? rest.slice(0, hashIdx) : rest;
      const hashPart = hashIdx >= 0 ? rest.slice(hashIdx) : "";
      if (/(?:^|[?&])studio=1(?:&|$)/.test(pathPart)) {
        return `${prefix}${previewPrefix}/${rest}${quote}`;
      }
      const sepChar = pathPart.includes("?") ? "&" : "?";
      return `${prefix}${previewPrefix}/${pathPart}${sepChar}studio=1${hashPart}${quote}`;
    }
  );

  // 6. 仅当 ?studio=1 时在内存中将零依赖选区桥接脚本注入 </body> 前，绝不修改磁盘文件
  if (studioMode) {
    out = out.replace(/(<a\b[^>]*?\bhref=["'])(\/forge-preview\/[^"']+)(["'])/gi,
      (all, start: string, href: string, end: string) => {
        if (!href.startsWith(previewPrefix + "/") || /[?&]studio=1(?:&|#|$)/.test(href)) return all;
        const relPath = href.slice(previewPrefix.length + 1);
        if (isPreviewAssetOrDownloadHref(relPath)) return all;
        const [page, ...fragment] = href.split("#");
        return start + page + (page.includes("?") ? "&" : "?") + "studio=1" +
          (fragment.length ? "#" + fragment.join("#") : "") + end;
      });
    const bridge = '<script src="/studio-bridge/forge-bridge.js" defer nonce="' + nonce + '"></script>';
    const closeBodyIdx = out.toLowerCase().lastIndexOf("</body>");
    if (closeBodyIdx >= 0) {
      out = `${out.slice(0, closeBodyIdx)}${bridge}${out.slice(closeBodyIdx)}`;
    } else {
      out = `${out}\n${bridge}`;
    }
  }

  return out;
}

/** 为预览态 CSS 内存补全未带前缀的根相对 url(/media/...) 与 url(/_next/...)。 */
function transformPreviewCss(css: string, previewPrefix: string): string {
  return css.replace(
    /(url\(\s*["']?)\/(?!forge-preview\/)(_next\/|media\/)/gi,
    `$1${previewPrefix}/$2`
  );
}

/** 鉴权托管 Track B 自由源码站的静态导出预览产物，并按需内存注入可视化选区桥接器。 */
export async function GET(req: NextRequest, context: RouteContext) {
  const { tenantId, runId, path: rawPath } = await context.params;

  if (!SAFE_TENANT_SLUG_RE.test(tenantId)) {
    return notFoundResponse();
  }
  if (runId !== LIVE_PREVIEW_RUN_ID && !UUID_RE.test(runId)) {
    return notFoundResponse();
  }

  const token = req.cookies.get(PREVIEW_COOKIE)?.value;
  if (!token || !checkPreview(token, tenantId, runId)) {
    return notFoundResponse();
  }

  const outDir = resolveAuthorizedForgeOutDir(tenantId, runId);
  if (!outDir) {
    return notFoundResponse();
  }

  const targetFile = resolveSafeStaticFile(outDir, rawPath ?? []);
  if (!targetFile) {
    return notFoundResponse();
  }

  const ext = extname(targetFile).toLowerCase();
  const contentType = MIME_WHITELIST[ext];
  if (!contentType) {
    return notFoundResponse();
  }

  const previewPrefix = `/forge-preview/${tenantId}/${runId}`;
  const studioMode = req.nextUrl.searchParams.get("studio") === "1";

  const headers: Record<string, string> = {
    "Content-Type": contentType,
    "Cache-Control": "private, no-store",
    "X-Robots-Tag": "noindex, nofollow",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
  };
  if (ext === ".svg") {
    headers["Content-Security-Policy"] = "default-src 'none'; style-src 'unsafe-inline'";
  }
  if (ext === ".pdf") {
    headers["Content-Disposition"] = "inline";
  }

  if (ext === ".html") {
    // 候选与管理台共用域名。预览只加载可信选区桥接脚本，避免生成脚本访问管理会话或提交正式表单。
    // 反向代理和 Next 的内部地址可能不同。只允许运行本次由服务端注入的桥接脚本。
    const nonce = studioMode ? randomBytes(24).toString("base64") : undefined;
    const script = nonce ? "'nonce-" + nonce + "'" : "'none'";
    headers["Content-Security-Policy"] = [
      "default-src 'none'", "script-src " + script, "style-src 'self' 'unsafe-inline'",
      "font-src 'self' data:", "img-src 'self' data: blob:", "media-src 'self' blob:",
      "form-action 'none'", "connect-src 'none'", "base-uri 'none'", "frame-ancestors 'self'",
    ].join("; ");
    const rawHtml = readFileSync(targetFile, "utf8");
    const transformed = transformPreviewHtml(rawHtml, previewPrefix, nonce);
    return new NextResponse(transformed, { status: 200, headers });
  }

  if (ext === ".css") {
    const rawCss = readFileSync(targetFile, "utf8");
    const transformed = transformPreviewCss(rawCss, previewPrefix);
    return new NextResponse(transformed, { status: 200, headers });
  }

  const buffer = readFileSync(targetFile);
  return new NextResponse(buffer, { status: 200, headers });
}
