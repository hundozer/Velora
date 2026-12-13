import { NextRequest, NextResponse } from "next/server";
import { getServerSupabase } from "@/lib/supabase/server";
import { sendAdminDigest } from "@/lib/notifications/adminDigest";

// Daily morning summary for the admin team (see vercel.json for the schedule).
export const dynamic = "force-dynamic";
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const db = getServerSupabase();
  if (!db) return NextResponse.json({ error: "Unavailable" }, { status: 503 });
  try {
    const result = await sendAdminDigest(db);
    return NextResponse.json(result, { status: result.sent || result.reason === "off" ? 200 : 503, headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "Admin digest unavailable" }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
