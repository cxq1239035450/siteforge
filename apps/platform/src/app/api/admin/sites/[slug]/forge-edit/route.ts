import { randomUUID } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { NextRequest } from "next/server";
import { agentSupportsImages, type AgentImageInput } from "@siteforge/adapters/src/agent";
import { ForgeDeliverySchema, ForgeEditRequestSchema, ForgeUndoSchema, QueueForgeEditSchema, type ForgeEditResponse } from "@siteforge/contracts";
import {
  forgeCustomSite,
  resolveForgeAllowedFiles,
  resolveTenantWorkspacePaths,
} from "@siteforge/generator";
import { runForgeSandboxedBuild } from "../../../../../../../../../packages/adapters/src/forge-sandbox-runner";
import {
  AdminHttpError,
  handleAdminApiError,
  okJson,
  requireAdminSession,
  requireSiteAccess,
  resolveWorkspaceRoot,
  signPreview,
} from "../../../../../../lib/admin-auth";
import { PREVIEW_COOKIE } from "../../../../../../lib/build-preview";
import {
  applyForgeAstFastpathEdit,
  ForgeFastpathEditRequestSchema,
  ForgeFastpathError,
  type ForgeFastpathEditResponse,
} from "../../../../../../lib/forge-ast-fastpath";
import { assertSiteSlug, withSiteJobLock } from "../../../../../../lib/site-job-lock";
import { verifyWebpBuffer } from "../../../../../../lib/site-media-pool";
import { decideForgeDelivery, forgeWorkspace, queueForgeEdit, undoForgeEdit } from "../../../../../../lib/forge-revisions";
import { forgeCandidate } from "../../../../../../lib/forge-build";

type Context = { params: Promise<{ slug: string }> };

/** 查询当前可预览版本与正在进行的源码改版。 */
export async function GET(req: NextRequest, context: Context) {
  try {
    const { slug } = await context.params;
    assertSiteSlug(slug);
    requireAdminSession(req);
    requireSiteAccess(req, slug);
    const response = okJson(await forgeWorkspace(slug));
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) { return handleAdminApiError(error); }
}

/** 读取站点默认语种用于拼接隔离候选预览入口地址。 */
function readSiteDefaultLocale(dossierFile: string): string {
  try {
    const parsed = JSON.parse(readFileSync(dossierFile, "utf8")) as { defaultLocale?: unknown };
    if (typeof parsed.defaultLocale === "string" && /^[a-z]{2}(?:-[A-Z]{2})?$/.test(parsed.defaultLocale)) {
      return parsed.defaultLocale;
    }
  } catch {
    // 档案读取异常时安全回退默认英文入口。
  }
  return "en";
}

/** 管理员触发 Track B 自由源码站选区局部改码：支持 0-Token 原生 TS AST 秒级直改与硬白名单 AI 改码。 */
export async function POST(req: NextRequest, context: Context) {
  try {
    const { slug } = await context.params;
    assertSiteSlug(slug);
    const admin = requireAdminSession(req);
    requireSiteAccess(req, slug);

    const body: unknown = await req.json().catch(() => null);
    if (body && typeof body === "object" && !Array.isArray(body) && (body as Record<string, unknown>).mode === "fastpath") {
      const fastpath = ForgeFastpathEditRequestSchema.safeParse(body);
      if (!fastpath.success) {
        throw new AdminHttpError(400, fastpath.error.issues[0]?.message ?? "AST 秒级直改请求参数无效");
      }

      const root = resolveWorkspaceRoot();
      const paths = resolveTenantWorkspacePaths(root, slug);
      if (!existsSync(join(paths.siteDir, "src"))) {
        throw new AdminHttpError(400, "该站点尚未初始化 Track B 自由源码工程，无法执行 AST 直改");
      }
      if (!existsSync(join(paths.siteDir, "forge-locks.json"))) {
        throw new AdminHttpError(400, "该站点不是源码锻造工程");
      }

      const startedAt = Date.now();
      let previewUrl: string | undefined;
      let previewRunId: string | undefined;
      let previewBasePath: string | undefined;
      let rebuilt = false;

      const result = await withSiteJobLock(slug, "optimize", admin.username, async () => {
        let editResult;
        try {
          editResult = applyForgeAstFastpathEdit({
            siteDir: paths.siteDir,
            sourceLocator: fastpath.data.source_locator,
            filePath: fastpath.data.file_path,
            line: fastpath.data.line,
            column: fastpath.data.column,
            operation: fastpath.data.operation,
            dryRun: fastpath.data.dry_run,
          });
        } catch (err) {
          if (err instanceof ForgeFastpathError) {
            throw new AdminHttpError(err.status, err.message);
          }
          throw err;
        }

        if (fastpath.data.rebuild === true && !fastpath.data.dry_run) {
          // 每次增量重编生成独立预览编号，并暂存 live site/out 避免预览产物污染正式输出。
          previewRunId = randomUUID();
          previewBasePath = `/forge-preview/${slug}/${previewRunId}`;
          const defaultLocale = readSiteDefaultLocale(paths.dossierFile);
          const siteOutDir = join(paths.siteDir, "out");
          const stashOutDir = join(paths.siteDir, `.live-out-stash-${previewRunId}`);
          let stashedLiveOut = false;

          try {
            if (existsSync(siteOutDir)) {
              rmSync(stashOutDir, { recursive: true, force: true });
              renameSync(siteOutDir, stashOutDir);
              stashedLiveOut = true;
            }
            const buildRes = await runForgeSandboxedBuild({
              siteDir: paths.siteDir,
              command: process.execPath,
              args: ["scripts/build-target.mjs", "static"],
              preserveNextCache: true,
              verifyLocks: true,
              extraEnv: {
                SITEFORGE_FORGE_PREVIEW: "1",
                SITEFORGE_PREVIEW_BASE_PATH: previewBasePath,
              },
            });
            if (!buildRes.ok) {
              if (editResult.written) {
                writeFileSync(
                  join(paths.siteDir, ...editResult.filePath.split("/")),
                  editResult.beforeContent,
                  "utf8"
                );
              }
              throw new AdminHttpError(
                422,
                buildRes.error ?? "AST 直改后的增量沙箱构建未通过，已自动回滚该文件"
              );
            }
            rebuilt = true;
            if (existsSync(siteOutDir)) {
              const candidateOutDir = join(
                paths.artifactsDir,
                "builds",
                previewRunId,
                "candidate",
                "site",
                "out"
              );
              mkdirSync(dirname(candidateOutDir), { recursive: true });
              rmSync(candidateOutDir, { recursive: true, force: true });
              cpSync(siteOutDir, candidateOutDir, { recursive: true });
              rmSync(siteOutDir, { recursive: true, force: true });
              previewUrl = `${previewBasePath}/${defaultLocale}/?studio=1`;
            }
          } finally {
            if (stashedLiveOut && existsSync(stashOutDir)) {
              rmSync(siteOutDir, { recursive: true, force: true });
              renameSync(stashOutDir, siteOutDir);
            }
          }
        }

        return editResult;
      });

      const payload: ForgeFastpathEditResponse = {
        mode: "fastpath",
        tokens_used: 0,
        file_path: result.filePath,
        line: result.line,
        column: result.column,
        tag_name: result.tagName,
        operation: result.operation,
        before: result.before,
        after: result.after,
        written: result.written,
        syntax_diagnostics: result.syntaxDiagnosticsCount,
        next_cache_preserved: result.nextCachePreserved,
        rebuilt,
        duration_ms: Date.now() - startedAt,
        ...(previewUrl ? { preview_url: previewUrl } : {}),
      };

      const response = okJson(payload);
      response.headers.set("Cache-Control", "private, no-store");
      if (previewRunId && previewBasePath) {
        response.cookies.set(PREVIEW_COOKIE, signPreview(req, slug, previewRunId), {
          path: previewBasePath,
          httpOnly: true,
          sameSite: "strict",
          secure: new URL(req.url).protocol === "https:",
          maxAge: 900,
        });
      }
      return response;
    }

    const delivery = ForgeDeliverySchema.safeParse(body);
    if (delivery.success) {
      await decideForgeDelivery(slug, admin.username, delivery.data);
      return okJson(await forgeWorkspace(slug));
    }
    const undo = ForgeUndoSchema.safeParse(body);
    if (undo.success) {
      await undoForgeEdit(slug, admin.username, undo.data.base_run_id);
      return okJson(await forgeWorkspace(slug));
    }
    const queued = QueueForgeEditSchema.safeParse(body);
    if (queued.success) return okJson({ task: await queueForgeEdit(slug, admin.username, queued.data.request) }, 202);
    const parsed = ForgeEditRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new AdminHttpError(400, parsed.error.issues[0]?.message ?? "源码局部改版请求参数无效");
    }

    const root = resolveWorkspaceRoot();
    const paths = resolveTenantWorkspacePaths(root, slug);
    if (!existsSync(join(paths.siteDir, "src", "app"))) {
      throw new AdminHttpError(400, "该站点尚未初始化 Track B 自由源码工程，无法执行源码级局部改版");
    }

    // 抢占站点锁前先校验选区目标路径是否合法且未落入锁定底座
    try {
      resolveForgeAllowedFiles(paths.siteDir, parsed.data.target_scope);
    } catch (err) {
      throw new AdminHttpError(
        400,
        err instanceof Error ? err.message : "目标源码选区路径无效"
      );
    }

    if (forgeCandidate(slug)) throw new AdminHttpError(409, "版本化工程请在源码设计台按当前版本提交排队改版");
    if (!existsSync(join(paths.siteDir, "forge-locks.json"))) throw new AdminHttpError(400, "该站点不是源码锻造工程");
    const warnings: string[] = [];
    const visualReferenceImages: AgentImageInput[] = [];
    const rawScreenshot =
      parsed.data.element_screenshot_base64 ?? parsed.data.target_scope.optionalScreenshot;
    if (rawScreenshot) {
      if (!agentSupportsImages()) {
        warnings.push("当前 AI 引擎未启用读图能力，已自动降级为纯源码与 DOM 上下文改版");
      } else {
        const checked = verifyWebpBuffer(rawScreenshot, 400 * 1024);
        if (!checked.ok) {
          throw new AdminHttpError(400, checked.error);
        }
        visualReferenceImages.push({ data: checked.buffer, ext: ".webp" });
      }
    }

    const runId = randomUUID();
    const previewBasePath = `/forge-preview/${slug}/${runId}`;
    const defaultLocale = readSiteDefaultLocale(paths.dossierFile);

    const report = await withSiteJobLock(slug, "optimize", admin.username, async () =>
      forgeCustomSite({
        workspaceRoot: root,
        targetSlug: slug,
        editInstruction: parsed.data.instruction,
        targetScope: parsed.data.target_scope,
        allowPageScope: parsed.data.allow_page_scope,
        visualReferenceImages: visualReferenceImages.length > 0 ? visualReferenceImages : undefined,
        candidateRunId: runId,
        previewBasePath,
      })
    );

    if (!report.buildPassed || !report.gate.ok) {
      throw new AdminHttpError(
        422,
        report.gate.blockers[0] ?? "局部改码未通过编译或安全门禁，源码已自动回滚"
      );
    }

    const allWarnings = [...warnings, ...report.gate.warnings];
    const previewUrl = report.previewUrl ?? `${previewBasePath}/${defaultLocale}/?studio=1`;

    const payload: ForgeEditResponse = {
      run_id: runId,
      preview_url: previewUrl,
      changed_files: report.changedFiles ?? [],
      target_scope: parsed.data.target_scope,
      warnings: allWarnings,
    };

    const response = okJson(payload);
    response.headers.set("Cache-Control", "private, no-store");
    response.cookies.set(PREVIEW_COOKIE, signPreview(req, slug, runId), {
      path: previewBasePath,
      httpOnly: true,
      sameSite: "strict",
      secure: new URL(req.url).protocol === "https:",
      maxAge: 900,
    });
    return response;
  } catch (error) {
    return handleAdminApiError(error);
  }
}
