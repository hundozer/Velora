import type { SupabaseClient } from "@supabase/supabase-js";
import { adminReviewEmail, type AdminReviewKind } from "./adminReviewAlerts";
import { ResendClient } from "./resendClient";
import { sendQueuedEmail } from "./queuedEmail.mjs";

export async function dispatchAdminReviews(db: SupabaseClient) {
  const summary = { accepted: 0, retry: 0, cancelled: 0 };
  const to = process.env.ADMIN_REVIEW_ALERT_EMAIL || process.env.INVITATION_REQUEST_ALERT_EMAIL || "registration@intimo.live";
  if (to === "off" || !process.env.RESEND_API_KEY) return summary;
  const { data: jobs, error } = await db.rpc("intimo_claim_admin_reviews");
  if (error) throw new Error("review_queue_claim_failed");
  for (const job of jobs || []) {
    const update = (values: Record<string, unknown>) => db.from("admin_review_outbox").update(values).eq("id", job.id).eq("lease_id", job.lease_id).eq("status", "PROCESSING").select("id").maybeSingle();
    try {
      const { data: pending, error: pendingError } = await db.rpc("intimo_admin_review_pending", { k: job.kind, r: job.resource_id });
      if (pendingError) throw new Error("queue_eligibility_failed");
      if (!pending || (job.payload && job.payload.to !== to)) {
        const result = await update({ status: "CANCELLED", payload: null, lease_id: null, lease_until: null });
        if (result.error || !result.data) throw new Error("queue_ack_failed");
        summary.cancelled++; continue;
      }
      const payload = job.payload || { from: ResendClient.DEFAULT_SENDER, reply_to: ResendClient.DEFAULT_REPLY_TO, to, ...adminReviewEmail(job.kind as AdminReviewKind) };
      const prepared = await update({ payload });
      if (prepared.error || !prepared.data) throw new Error("queue_prepare_failed");
      const receipt = await sendQueuedEmail(payload, "admin-review-" + job.id, { apiKey: process.env.RESEND_API_KEY });
      const finished = await update({ status: "ACCEPTED", provider_id: receipt.id, payload: null, lease_id: null, lease_until: null, last_error: null });
      if (finished.error || !finished.data) throw new Error("queue_ack_failed");
      summary.accepted++;
    } catch (cause) {
      const code = cause instanceof Error && /^(provider_|queue_)[a-z0-9_]+$/.test(cause.message) ? cause.message : "delivery_unavailable";
      const result = await update({ status: "PENDING", due_at: new Date(Date.now() + Math.min(3600, 60 * 2 ** Math.min(job.attempts - 1, 6)) * 1000).toISOString(), lease_id: null, lease_until: null, last_error: code });
      if (result.error) console.error("Admin review lease will recover");
      summary.retry++;
    }
  }
  return summary;
}
