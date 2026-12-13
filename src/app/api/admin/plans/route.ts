import { NextRequest, NextResponse } from "next/server";
import { requireAdminPermission } from "@/lib/auth/adminApi";
import { getServerSupabase } from "@/lib/supabase/server";
import { appendDurableAudit } from "@/lib/auth/durableAudit";
import { planCategoryLabel } from "@/lib/plans.mjs";

// Plans publish immediately. Moderators can remove live plans with an audited reason.
export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(req: NextRequest) {
  const guard = await requireAdminPermission(req, "content:moderate");
  if ("response" in guard) return guard.response;
  const db = getServerSupabase();
  if (!db) return NextResponse.json({ error: "Plans unavailable" }, { status: 503 });
  const offset = Number(req.nextUrl.searchParams.get("offset") ?? "0");
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 10000) return NextResponse.json({ error: "Invalid pagination offset" }, { status: 400 });
  const { data, error } = await db.from("dating_ads").select("id,author_id,author_name,category,title,text,area_id,status,moderation_status,expires_at,created_at").neq("moderation_status", "REJECTED").eq("status", "active").gt("expires_at", new Date().toISOString()).order("created_at", { ascending: false }).order("id", { ascending: false }).range(offset, offset + 100);
  if (error) return NextResponse.json({ error: "Plans lookup failed" }, { status: 502 });
  return NextResponse.json({ plans: (data || []).slice(0, 100).map((row) => ({ ...row, categoryLabel: planCategoryLabel(row.category) })), nextOffset: (data || []).length > 100 ? offset + 100 : null }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function PATCH(req: NextRequest) {
  const guard = await requireAdminPermission(req, "content:moderate");
  if ("response" in guard) return guard.response;
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 }); }
  const id = typeof body.id === "string" ? body.id : "";
  const decision = body.decision === "REJECTED" ? "REJECTED" : body.decision === "APPROVED" ? "APPROVED" : null;
  const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 500) : "";
  if (!UUID.test(id) || !decision) return NextResponse.json({ error: "Invalid decision" }, { status: 400 });
  if (decision === "APPROVED") {
    // A first plan is live while it waits; approving only clears it from the review queue.
    const db = getServerSupabase();
    if (!db) return NextResponse.json({ error: "Plans unavailable" }, { status: 503 });
    const { data, error } = await db.from("dating_ads").update({ moderation_status: "APPROVED" }).eq("id", id).eq("moderation_status", "PENDING_REVIEW").select("id").maybeSingle();
    if (error) return NextResponse.json({ error: "Decision could not be saved" }, { status: 502 });
    if (!data) return NextResponse.json({ error: "This plan was already reviewed" }, { status: 409 });
    const audited = await appendDurableAudit(db, { actorProfileId: guard.actor.profileId, actorUserId: guard.actor.userId, action: "PLAN_APPROVE", resourceType: "DATING_AD", resourceId: id, outcome: "SUCCESS", metadata: { reason: reason || null } });
    if (!audited) return NextResponse.json({ error: "Decision saved but audit evidence failed" }, { status: 502 });
    return NextResponse.json({ id, moderationStatus: decision });
  }
  if (reason.length < 10) return NextResponse.json({ error: "Give the author a reason of at least 10 characters." }, { status: 400 });
  const db = getServerSupabase();
  if (!db) return NextResponse.json({ error: "Plans unavailable" }, { status: 503 });
  const { data, error } = await db.from("dating_ads").update({ moderation_status: decision }).eq("id", id).eq("status", "active").neq("moderation_status", "REJECTED").select("id,author_id,title").maybeSingle();
  if (error) return NextResponse.json({ error: "Decision could not be saved" }, { status: 502 });
  if (!data) return NextResponse.json({ error: "Plan not found" }, { status: 404 });
  await db.from("notifications").insert({ user_id: data.author_id, type: "PLAN_REMOVED", title: "Your plan was removed", message: `"${String(data.title).slice(0, 60)}" was removed: ${reason}`, actor_name: "Intimo moderation", actor_avatar: null, target_link: "/community-guidelines", is_read: false });
  const audited = await appendDurableAudit(db, { actorProfileId: guard.actor.profileId, actorUserId: guard.actor.userId, action: "PLAN_REJECT", resourceType: "DATING_AD", resourceId: id, outcome: "SUCCESS", metadata: { reason: reason || null } });
  if (!audited) return NextResponse.json({ error: "Decision saved but audit evidence failed" }, { status: 502 });
  return NextResponse.json({ id, moderationStatus: decision });
}
