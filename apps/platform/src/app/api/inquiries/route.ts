import type { NextRequest } from "next/server";
import { handleInquiry } from "../../../lib/handle-inquiry";

/** 公开询盘与独立站回流使用相同的防垃圾校验和归档规则。 */
export async function POST(req: NextRequest) {
  return handleInquiry(req);
}
