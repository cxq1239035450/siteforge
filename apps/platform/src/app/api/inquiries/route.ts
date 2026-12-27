import type { NextRequest } from "next/server";
import { handleInquiry } from "../../../lib/handle-inquiry";
import { inquiryPreflight } from "../../../lib/inquiry-access";

/** 仅对管理员已绑定的外部独立站开放 JSON 提交预检。 */
export function OPTIONS(req: NextRequest) {
  return inquiryPreflight(req);
}

/** 公开询盘与独立站回流使用相同的防垃圾校验和归档规则。 */
export async function POST(req: NextRequest) {
  return handleInquiry(req);
}
