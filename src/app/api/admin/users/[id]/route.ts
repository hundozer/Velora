import { NextRequest, NextResponse } from "next/server";
import { adminSessionFresh, AdminPermission, hasAdminPermission } from "@/lib/auth/adminAuthorization";
import { requestSecurityMetadata, requireAdminPermission } from "@/lib/auth/adminApi";
import { getServerSupabase } from "@/lib/supabase/server";
import { eraseAgeReviewSelfie } from "@/lib/privacy/retention";

const ACTIONS: Record<string, { permission: AdminPermission; status?: string; flags?: Record<string, boolean>; highRisk?: boolean }> = {
  WARN: { permission: "users:warn" }, RESTRICT: { permission: "users:restrict", status: "RESTRICTED" }, SUSPEND: { permission: "users:suspend", status: "SUSPENDED", highRisk: true }, BAN: { permission: "users:ban", status: "BANNED", highRisk: true }, REACTIVATE: { permission: "users:reactivate", status: "ACTIVE", highRisk: true }, DISABLE_DISCOVERY: { permission: "users:restrict", flags: { discovery_disabled: true } }, DISABLE_MESSAGING: { permission: "users:restrict", flags: { messaging_disabled: true } }, DISABLE_UPLOADS: { permission: "users:restrict", flags: { media_uploads_disabled: true } }, REQUEST_REVERIFICATION: { permission: "verification:decide" },
  // FM-06: an admin vouches for a member's age without a selfie (e.g. known in person). Audited, with a reason.
  APPROVE_AGE: { permission: "verification:decide", highRisk: true },
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  if (!UUID.test(params.id)) return NextResponse.json({ error: "Invalid user id" }, { status: 400 });
  const auth = await requireAdminPermission(req, "users:view_basic"); if ("response" in auth) return auth.response;
  const db = getServerSupabase(); if (!db) return NextResponse.json({ error: "User administration unavailable" }, { status: 503 });
  const sensitive = hasAdminPermission(auth.actor, "users:view_sensitive");
  const fields = sensitive ? "id,auth_id,email,username,display_name,country,city,role,verification_status,verification_level,age_verification_status,age_verification_method,account_status,profile_visibility,created_at,last_active_at,discovery_disabled,messaging_disabled,media_uploads_disabled,restriction_reason,restriction_expires_at" : "id,email,username,display_name,country,city,role,verification_status,account_status,profile_visibility,created_at,last_active_at,discovery_disabled,messaging_disabled,media_uploads_disabled";
  const [profile, against, submitted, blocks, media, actions] = await Promise.all([
    (db as any).from("profiles").select(fields).eq("id", params.id).single(), db.from("moderation_cases").select("id", { count: "exact", head: true }).eq("reported_user_id", params.id), db.from("moderation_cases").select("id", { count: "exact", head: true }).eq("reporter_id", params.id), db.from("user_blocks").select("id", { count: "exact", head: true }).or(`blocker_id.eq.${params.id},blocked_profile_id.eq.${params.id}`), db.from("media_objects").select("id", { count: "exact", head: true }).eq("owner_id", params.id), db.from("admin_action_events").select("id,action,category,reason,created_at,actor_role").eq("resource_type", "USER").eq("resource_id", params.id).order("created_at", { ascending: false }).limit(50),
  ]);
  if (profile.error) return NextResponse.json({ error: "User not found" }, { status: 404 });
  if ([against, submitted, blocks, media, actions].some(result => result.error)) return NextResponse.json({ error: "Member history could not be loaded" }, { status: 502 });
  const detail = req.nextUrl?.searchParams.get("detail") === "1" ? await memberDetail(db, params.id, auth.actor, (profile.data as any)?.auth_id ?? null) : undefined;
  return NextResponse.json({ user: profile.data, counts: { reportsAgainst: against.count || 0, reportsSubmitted: submitted.count || 0, blocks: blocks.count || 0, media: media.count || 0 }, actions: actions.data || [], sensitiveAccess: sensitive, ...(detail ? { detail } : {}) }, { headers: { "Cache-Control": "private, no-store" } });
}

/**
 * The member page: everything an admin needs for a decision, in one request. Each section is
 * loaded on its own and is null when it can't be read (or the role may not see it), so one
 * missing table never hides the rest. No photos, messages or report descriptions are returned.
 */
async function memberDetail(db: any, id: string, actor: Parameters<typeof hasAdminPermission>[0], authId: string | null) {
  const can = (permission: AdminPermission) => hasAdminPermission(actor, permission);
  const rows = async (enabled: boolean, query: () => PromiseLike<{ data: any; error: unknown }>) => {
    if (!enabled) return null;
    try { const { data, error } = await query(); return error ? null : data || []; } catch { return null; }
  };
  const [media, albums, reportsAgainst, reportsBy, verification, plans, privacy, invitesSent, invitedBy] = await Promise.all([
    rows(can("content:view"), () => db.from("media_objects").select("id,media_type,category,visibility,moderation_status,upload_status,created_at").eq("owner_id", id).neq("upload_status", "REMOVED").order("created_at", { ascending: false }).limit(60)),
    rows(can("content:view"), () => db.from("media_albums").select("id,title,visibility,moderation_status,created_at,updated_at").eq("owner_id", id).neq("moderation_status", "REMOVED").order("updated_at", { ascending: false }).limit(50)),
    rows(can("moderation:view"), () => db.from("moderation_cases").select("id,reason,content_type,status,priority,action_taken,created_at").eq("reported_user_id", id).order("created_at", { ascending: false }).limit(30)),
    rows(can("moderation:view"), () => db.from("moderation_cases").select("id,reason,content_type,status,priority,created_at").eq("reporter_id", id).order("created_at", { ascending: false }).limit(30)),
    rows(can("verification:view"), () => db.from("verification_reviews").select("id,verification_type,status,submitted_at,reviewed_at,reason").eq("profile_id", id).order("submitted_at", { ascending: false }).limit(20)),
    rows(can("content:view") || can("content:moderate"), () => db.from("dating_ads").select("id,title,category,status,moderation_status,created_at,expires_at").eq("author_id", id).order("created_at", { ascending: false }).limit(20)),
    rows(can("privacy:view"), () => db.from("privacy_requests").select("id,request_type,status,requested_at,due_at,completed_at").eq("profile_id", id).order("requested_at", { ascending: false }).limit(20)),
    rows(can("users:view_sensitive"), () => db.from("member_email_invites").select("id,status,created_at").eq("inviter_profile_id", id).order("created_at", { ascending: false }).limit(50)),
    rows(can("users:view_sensitive") && Boolean(authId), () => db.from("member_email_invites").select("inviter_profile_id,redeemed_at").eq("redeemed_auth_id", authId).limit(1)),
  ]);
  let inviter: { id: string; displayName: string | null; redeemedAt: string | null } | null = null;
  const link = Array.isArray(invitedBy) ? invitedBy[0] : null;
  if (link?.inviter_profile_id) {
    const names = await rows(true, () => db.from("profiles").select("id,display_name").eq("id", link.inviter_profile_id).limit(1));
    inviter = { id: link.inviter_profile_id, displayName: names?.[0]?.display_name ?? null, redeemedAt: link.redeemed_at ?? null };
  }
  return {
    media, albums, reportsAgainst, reportsBy, verification, plans, privacy,
    invitations: invitesSent === null ? null : { sent: invitesSent.length, redeemed: invitesSent.filter((row: any) => row.status === "REDEEMED").length, invitedBy: inviter },
  };
}

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  if (!UUID.test(params.id)) return NextResponse.json({ error: "Invalid user id" }, { status: 400 });
  let body: any; try { body = await req.json(); } catch { return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 }); }
  const definition = ACTIONS[String(body.action || "")];
  if (!definition) return NextResponse.json({ error: "Unsupported account action" }, { status: 400 });
  const auth = await requireAdminPermission(req, definition.permission);
  if ("response" in auth) return auth.response;
  if (auth.actor.profileId === params.id) return NextResponse.json({ error: "Administrators cannot apply privileged account actions to themselves" }, { status: 403 });
  const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 1000) : "";
  const category = typeof body.category === "string" ? body.category.trim().slice(0, 100) : "";
  const notes = typeof body.notes === "string" ? body.notes.trim().slice(0, 4000) : null;
  if (!reason || !category) return NextResponse.json({ error: "Reason and category are required" }, { status: 400 });
  if (definition.highRisk && body.confirmation !== `CONFIRM ${body.action}`) return NextResponse.json({ code: "CONFIRMATION_REQUIRED", error: `Type CONFIRM ${body.action} to confirm this account action.` }, { status: 409 });
  if (definition.highRisk && !adminSessionFresh(auth.actor)) return NextResponse.json({ code: "RECENT_AUTH_REQUIRED", error: "Sign in again, complete MFA if prompted, then review and submit this decision again. A sign-in within the last 30 minutes is required." }, { status: 409 });
  const db = getServerSupabase();
  if (!db) return NextResponse.json({ error: "User administration unavailable" }, { status: 503 });
  const { data: before } = await db.from("profiles").select("id,account_status,account_lifecycle_status,discovery_disabled,messaging_disabled,media_uploads_disabled,age_verification_status").eq("id", params.id).maybeSingle();
  if (!before) return NextResponse.json({ error: "User not found" }, { status: 404 });
  if (before.account_lifecycle_status && before.account_lifecycle_status !== "ACTIVE") return NextResponse.json({ error: "This account is in the deletion or retention process. Review its privacy record; account actions cannot reactivate it." }, { status: 409 });
  if (body.action === "APPROVE_AGE" && before.age_verification_status === "AGE_VERIFIED") return NextResponse.json({ error: "This member's age is already verified" }, { status: 409 });
  if (body.action === "APPROVE_AGE" && before.account_status !== "ACTIVE") return NextResponse.json({ error: "Reactivate the account before approving its age check" }, { status: 409 });
  const update: Record<string, unknown> = body.action === "APPROVE_AGE"
    ? { age_verification_status: "AGE_VERIFIED", age_verified_at: new Date().toISOString(), age_verification_method: "ADMIN_ATTESTATION" }
    : { ...(definition.flags || {}), restriction_reason: reason };
  if (definition.status) update.account_status = definition.status;
  if (body.action === "REACTIVATE") Object.assign(update, { discovery_disabled: false, messaging_disabled: false, media_uploads_disabled: false, restriction_reason: null, restriction_expires_at: null });
  if (body.action === "REQUEST_REVERIFICATION") Object.assign(update, { age_verification_status: "REVIEW_REQUIRED" });
  const { data: after, error } = await db.from("profiles").update(update).eq("id", params.id).eq("account_lifecycle_status", "ACTIVE").eq("account_status", before.account_status).select("id,account_status,discovery_disabled,messaging_disabled,media_uploads_disabled,age_verification_status").single();
  if (error || !after) return NextResponse.json({ error: "Account action failed" }, { status: 502 });
  const { error: auditError } = await db.from("admin_action_events").insert({ actor_profile_id: auth.actor.profileId, actor_role: auth.actor.role, action: body.action, category, resource_type: "USER", resource_id: params.id, reason, notes, previous_state: before, new_state: after, security_metadata: requestSecurityMetadata(req) });
  if (auditError) return NextResponse.json({ error: "Action applied but audit persistence failed; escalate immediately" }, { status: 502 });
  if (body.action === "APPROVE_AGE") {
    // Keep the verification history complete: close any open age check, and record who vouched and why.
    const reviewedAt = new Date().toISOString();
    const closed = await db.from("verification_reviews").update({ status: "VERIFIED", reason: `Approved by hand: ${reason}`, reviewed_by: auth.actor.profileId, reviewed_at: reviewedAt }).eq("profile_id", params.id).eq("verification_type", "AGE").in("status", ["PENDING", "REVIEW_REQUIRED"]).select("id");
    const recorded = closed.error || (closed.data || []).length ? null : (await db.from("verification_reviews").insert({ profile_id: params.id, verification_type: "AGE", status: "VERIFIED", provider_method: "ADMIN_ATTESTATION", reason, reviewed_by: auth.actor.profileId, reviewed_at: reviewedAt })).error;
    if (closed.error || recorded) return NextResponse.json({ user: after, warning: "Age approved, but the verification history could not be updated. Check the verification queue." });
    // The hand-approval path can close an existing selfie review too.
    // Report incomplete deletion, but leave its pointer for the daily retry worker.
    const evidenceIds = (closed.data || []).map(row => String(row.id));
    for (const reviewId of evidenceIds) {
      if (!(await eraseAgeReviewSelfie(db, reviewId))) {
        return NextResponse.json({ user: after, warning: "Age approved, but selfie deletion is incomplete. The retention worker will retry it." }, { status: 502 });
      }
    }
  }
  return NextResponse.json({ user: after });
}
