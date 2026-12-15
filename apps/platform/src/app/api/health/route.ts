import { NextResponse } from "next/server";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { lastProbes } from "../../../lib/task-store";
import { queueStatus } from "../../../lib/task-queue";
import { resolveWorkspaceRoot } from "../../../lib/admin-auth";
import { listAllTenantIds } from "../../../lib/tenant-store";

/** 检查服务、租户目录与集群注册表健康状态。 */
export async function GET() {
  const root = resolveWorkspaceRoot();
  const tenantsDirOk = existsSync(join(root, "workspaces"));
  const tenantsCount = listAllTenantIds().length;

  const enabled = Boolean(process.env.SITEFORGE_DATABASE_URL);
  const [database, worker] = enabled ? await Promise.all([
    lastProbes().then(() => true).catch(() => false),
    queueStatus().catch(() => false),
  ]) : [null, null];
  const healthy = tenantsDirOk && (!enabled || (database && worker));
  return NextResponse.json({
    status: healthy ? "ok" : "degraded",
    tasks: { enabled, database, worker },
    service: "@siteforge/platform",
    tenants_registered: tenantsCount,
    timestamp: new Date().toISOString(),
  }, { status: healthy ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
