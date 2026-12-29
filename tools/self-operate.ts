/** 只执行单站自运营周期并落盘提案草案，不提供批准入口，绝不切换线上发布指针。 */
import { parseArgs } from "node:util";
import { AdminHttpError, requireTaskAdmin } from "../apps/platform/src/lib/admin-auth";
import {
  assertSelfOperateSiteExists,
  runSelfOperateCycle,
} from "../apps/platform/src/lib/site-self-operate";

try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      actor: { type: "string", default: "admin" },
      "use-model": { type: "boolean", default: false },
    },
  });
  const [slug] = positionals;
  if (positionals.length !== 1 || !/^[a-z0-9-]+$/.test(slug)) {
    throw new AdminHttpError(
      400,
      "用法 pnpm site:operate <slug> [--actor admin] [--use-model]"
    );
  }
  requireTaskAdmin(values.actor);
  assertSelfOperateSiteExists(slug);
  const report = await runSelfOperateCycle(slug, values.actor, {
    useModel: Boolean(values["use-model"]),
  });
  console.log(JSON.stringify(report, null, 2));
  if (report.signals_summary.seo_score === undefined && report.errors.length > 0) {
    process.exitCode = 1;
  }
} catch (error) {
  console.error(
    error instanceof AdminHttpError
      ? error.message
      : "自运营周期未完成，请核对参数、站点工作区与运行环境"
  );
  process.exitCode = 1;
}
