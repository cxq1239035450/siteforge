import { NextResponse } from "next/server";
import dossier from "../../../data/dossier.json";

export async function GET() {
  return NextResponse.json({ status: "ok", tenantId: dossier.tenantId, timestamp: new Date().toISOString() });
}
