import { NextResponse } from "next/server";

/** 供反向代理或容器探针确认前端服务存活。 */
export async function GET() {
  return new NextResponse("ok", {
    status: 200,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
