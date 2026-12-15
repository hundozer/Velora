import { NextRequest, NextResponse } from "next/server";
import { requestSecurityMetadata, requireAdminPermission } from "@/lib/auth/adminApi";
import { getServerSupabase } from "@/lib/supabase/server";

// Copyright notices (DSA notice-and-action): the queue and the decision, both audited.
export const dynamic = "force-dynamic";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const COPYRIGHT_OPEN = ["OPEN", "UNDER_REVIEW", "COUNTER_NOTICE"];
const DECISIONS = new Set(["UNDER_REVIEW", "ACTIONED", "REJECTED", "COUNTER_NOTICE", "RESOLVED"]);
const noStore = { "Cache-Control": "private, no-store" };

export async function GET(req: NextRequest) {
  const auth = await requireAdminPermission(req, "moderation:view"); if ("response" in auth) return auth.response;
  const db = getServerSupabase(); if (!db) return NextResponse.json({ error: "Copyright notices unavailable" }, { status: 503 });
  const { data, error } = await db.from("copyright_notices")
    .select("id,claimant_profile_id,claimant_name,claimant_email,content_type,content_id,complaint,status,action,counter_notice,resolution,created_at,updated_at")
    .in("status", COPYRIGHT_OPEN).order("created_at", { ascending: true }).limit(200);
  if (error) return NextResponse.json({ error: "Copyright notices could not be loaded" }, { status: 502 });
  return NextResponse.json({ notices: data || [] }, { headers: noStore });
}

export async function PATCH(req: NextRequest) {
  const auth = await requireAdminPermission(req, "moderation:decide"); if ("response" in auth) return auth.response;
  let body: any; try { body = await req.json(); } catch { return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 }); }
  const id = typeof body.id === "string" ? body.id : "";
  const status = typeof body.status === "string" ? body.status : "";
  const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 4000) : "";
  const action = typeof body.action === "string" ? body.action.trim().slice(0, 200) : "";
  if (!UUID.test(id) || !DECISIONS.has(status)) return NextResponse.json({ error: "Invalid decision" }, { status: 400 });
  if (reason.length < 10) return NextResponse.json({ error: "Add a reason of at least 10 characters" }, { status: 400 });
  const db = getServerSupabase(); if (!db) return NextResponse.json({ error: "Copyright notices unavailable" }, { status: 503 });
  const { data: before } = await db.from("copyright_notices").select("id,status,action,resolution").eq("id", id).maybeSingle();
  if (!before) return NextResponse.json({ error: "Notice not found" }, { status: 404 });
  const closing = ["ACTIONED", "REJECTED", "RESOLVED"].includes(status);
  const update = { status, action: action || before.action || null, resolution: closing ? reason : before.resolution, updated_at: new Date().toISOString() };
  // Only the status we read is replaced, so two admins can't overwrite each other's decision.
  const { data: after, error } = await db.from("copyright_notices").update(update).eq("id", id).eq("status", before.status).select("id,status,action,resolution,updated_at").maybeSingle();
  if (error) return NextResponse.json({ error: "Decision could not be saved" }, { status: 502 });
  if (!after) return NextResponse.json({ error: "This notice changed meanwhile. Refresh and try again." }, { status: 409 });
  const { error: auditError } = await db.from("admin_action_events").insert({ actor_profile_id: auth.actor.profileId, actor_role: auth.actor.role, action: "COPYRIGHT_NOTICE_DECISION", category: status, resource_type: "COPYRIGHT_NOTICE", resource_id: id, reason, previous_state: before, new_state: after, security_metadata: requestSecurityMetadata(req) });
  if (auditError) return NextResponse.json({ error: "Decision saved but audit evidence failed; escalate" }, { status: 502 });
  return NextResponse.json({ notice: after }, { headers: noStore });
}
