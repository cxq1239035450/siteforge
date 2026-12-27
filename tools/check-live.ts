/** 只读线上版本指针。可写入检查报告或发送独立测试询盘，永不自动回滚。 */
import { parseArgs } from "node:util";
import { AdminHttpError } from "../apps/platform/src/lib/admin-auth";
import { applyOperations } from "../apps/platform/src/lib/site-ops";

try {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: {
    actor: { type: "string", default: "admin" }, lighthouse: { type: "boolean" },
  } });
  const [slug] = positionals;
  if (positionals.length !== 1 || !/^[a-z0-9-]+$/.test(slug))
    throw new AdminHttpError(400, "用法 pnpm check:live <slug> [--actor admin] [--lighthouse]");
  for (const action of ["live", "lighthouse"] as const) {
    if (action === "lighthouse" && !values.lighthouse) break;
    const result = await applyOperations(slug, values.actor, { action });
    console.log(JSON.stringify(result, null, 2));
    if (!result?.ok) process.exitCode = 2;
  }
} catch (error) {
  console.error(error instanceof AdminHttpError ? error.message : "检查未完成，请核对参数、部署文件和运行环境");
  process.exitCode = 1;
}
