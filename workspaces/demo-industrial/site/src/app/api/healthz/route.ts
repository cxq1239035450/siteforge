import { NextResponse } from "next/server";
import siteData from "../../../data/site.json";

export async function GET() {
  return NextResponse.json({
    status: "ok",
    tenantId: siteData.tenantId,
    pagesCount: siteData.pages.length,
    timestamp: new Date().toISOString(),
  });
}
