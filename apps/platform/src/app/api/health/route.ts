import { NextResponse } from "next/server";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { lastProbes } from "../../../lib/task-store";
import { queueStatus } from "../../../lib/task-queue";
import { resolveWorkspaceRoot } from "../../../lib/admin-auth";
import { listAllTenantIds } from "../../../lib/tenant-store";

/** 检查服务、租户目录与集群注册表健康状态；目录扫描异常时平稳降级返回 503。 */
export async function GET() {
  let tenantsDirOk = false;
  let tenantsCount = 0;

  try {
    const root = resolveWorkspaceRoot();
    tenantsDirOk = existsSync(join(root, "workspaces"));
    tenantsCount = tenantsDirOk ? listAllTenantIds().length : 0;
  } catch (error) {
    console.error(
      "[health] 工作区目录或租户列表检查异常:",
      error instanceof Error ? error.message : String(error)
    );
    tenantsDirOk = false;
    tenantsCount = 0;
  }

  const enabled = Boolean(process.env.SITEFORGE_DATABASE_URL);
  const [database, worker] = enabled
    ? await Promise.all([
        lastProbes()
          .then(() => true)
          .catch(() => false),
        queueStatus().catch(() => false),
      ])
    : [null, null];
  const healthy = tenantsDirOk && (!enabled || Boolean(database && worker));

  return NextResponse.json(
    {
      status: healthy ? "ok" : "degraded",
      tasks: { enabled, database, worker },
      service: "@siteforge/platform",
      tenants_registered: tenantsCount,
      timestamp: new Date().toISOString(),
    },
    { status: healthy ? 200 : 503, headers: { "Cache-Control": "no-store" } }
  );
}
