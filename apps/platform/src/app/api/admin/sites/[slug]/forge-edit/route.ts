import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { NextRequest } from "next/server";
import { agentSupportsImages, type AgentImageInput } from "@siteforge/adapters/src/agent";
import { ForgeDeliverySchema, ForgeEditRequestSchema, ForgeUndoSchema, QueueForgeEditSchema, type ForgeEditResponse } from "@siteforge/contracts";
import {
  forgeCustomSite,
  resolveForgeAllowedFiles,
  resolveTenantWorkspacePaths,
} from "@siteforge/generator";
import {
  AdminHttpError,
  handleAdminApiError,
  okJson,
  requireAdminSession,
  resolveWorkspaceRoot,
  signPreview,
} from "../../../../../../lib/admin-auth";
import { PREVIEW_COOKIE } from "../../../../../../lib/build-preview";
import { assertSiteSlug, withSiteJobLock } from "../../../../../../lib/site-job-lock";
import { verifyWebpBuffer } from "../../../../../../lib/site-media-pool";
import { decideForgeDelivery, forgeWorkspace, queueForgeEdit, undoForgeEdit } from "../../../../../../lib/forge-revisions";
import { forgeCandidate } from "../../../../../../lib/forge-build";

type Context = { params: Promise<{ slug: string }> };

/** 查询当前可预览版本与正在进行的源码改版。 */
export async function GET(req: NextRequest, context: Context) {
  try {
    requireAdminSession(req);
    const { slug } = await context.params;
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

/** 管理员触发 Track B 自由源码站选区局部改码：硬作用域白名单锁定、隔离候选构建并签发预览 Cookie。 */
export async function POST(req: NextRequest, context: Context) {
  try {
    const { slug } = await context.params;
    const admin = requireAdminSession(req);
    assertSiteSlug(slug);

    const body: unknown = await req.json().catch(() => null);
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
