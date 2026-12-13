import { ResendClient } from "./resendClient";
import { getServerSupabase } from "@/lib/supabase/server";
import { checkRateLimit } from "@/lib/security/rateLimiter";

/**
 * One branded email to the team whenever something lands in an admin queue: a new member, a photo,
 * video or album to approve, an age or identity check, a scene suggestion, a first plan, a report,
 * an appeal, a copyright notice, beta feedback or a member leaving.
 *
 * Privacy: alerts carry what an admin needs to notice and open Admin — never email addresses,
 * birth dates, desires, report descriptions, appeal text or any photo. Admin email is English-only.
 *
 * Recipient: ADMIN_ALERT_EMAIL (default admin@intimo.live). Set it to "off" to stop all of these;
 * ADMIN_ALERT_MUTE="PHOTO,PLAN" mutes single kinds. Never throws and never delays a member's
 * request by more than a few seconds. Bursts are folded: one photo email per member per 15 minutes,
 * and every email shows how many items are waiting in total.
 */
export const ADMIN_ALERT_TO = process.env.ADMIN_ALERT_EMAIL || "admin@intimo.live";
const BASE_URL = "https://intimo.live";

export const ADMIN_ALERT_KINDS = [
  "NEW_MEMBER", "PHOTO", "VIDEO", "ALBUM", "AGE_CHECK", "IDENTITY_CHECK", "SCENE", "PLAN",
  "REPORT", "URGENT_REPORT", "APPEAL", "COPYRIGHT", "BETA_FEEDBACK", "MEMBER_LEFT",
] as const;
export type AdminAlertKind = (typeof ADMIN_ALERT_KINDS)[number];

type Tone = "calm" | "urgent";
type KindCopy = { kicker: string; heading: string; turn: string; cta: string; path: string; note: string; tone?: Tone; throttleMinutes?: number };

const KINDS: Record<AdminAlertKind, KindCopy> = {
  NEW_MEMBER: { kicker: "New member", heading: "Someone new", turn: "just joined.", cta: "Open member in Admin", path: "/admin/users", note: "They're registered and waiting for their age check." },
  PHOTO: { kicker: "Photo approval", heading: "New photos", turn: "to look at.", cta: "Review photos", path: "/admin/content", note: "Photos stay hidden from other members until someone approves them.", throttleMinutes: 15 },
  VIDEO: { kicker: "Video approval", heading: "A new video", turn: "to look at.", cta: "Review video", path: "/admin/content", note: "Videos stay hidden from other members until someone approves them.", throttleMinutes: 15 },
  ALBUM: { kicker: "Album approval", heading: "An album is", turn: "ready for review.", cta: "Review album", path: "/admin/content", note: "The album stays unpublished until someone approves it.", throttleMinutes: 15 },
  AGE_CHECK: { kicker: "Age check", heading: "A selfie with code", turn: "is waiting.", cta: "Review age check", path: "/admin/verification", note: "The member can't use Intimo until their age is confirmed." },
  IDENTITY_CHECK: { kicker: "Identity verification", heading: "Someone wants", turn: "to be verified.", cta: "Review verification", path: "/admin/verification", note: "Approving gives the member the verified mark." },
  SCENE: { kicker: "Scene suggestion", heading: "A new listing", turn: "was suggested.", cta: "Review suggestion", path: "/admin/scene", note: "Suggestions appear in the Scene only once approved." },
  PLAN: { kicker: "First plan", heading: "A first plan", turn: "went live.", cta: "Review plan", path: "/admin/plans", note: "A member's first plan is live straight away and waits for a quick look." },
  REPORT: { kicker: "New report", heading: "A member", turn: "flagged something.", cta: "Open report queue", path: "/admin/moderation", note: "Target: decide within 12 hours." },
  URGENT_REPORT: { kicker: "Urgent report", heading: "Decide within", turn: "one hour.", cta: "Open report queue", path: "/admin/moderation", note: "This category has a 1-hour target. The email carries no report details.", tone: "urgent" },
  APPEAL: { kicker: "Appeal", heading: "Someone asked", turn: "for a second look.", cta: "Review appeal", path: "/admin/moderation", note: "A different moderator should decide the appeal." },
  COPYRIGHT: { kicker: "Copyright notice", heading: "A copyright", turn: "notice arrived.", cta: "Open Admin", path: "/admin", note: "Notices are stored in copyright_notices. Respond without undue delay." },
  BETA_FEEDBACK: { kicker: "Beta feedback", heading: "New answers", turn: "from the beta.", cta: "Read feedback", path: "/admin/beta-feedback", note: "Answers are anonymous: no account is attached.", throttleMinutes: 60 },
  MEMBER_LEFT: { kicker: "Member left", heading: "Someone", turn: "said goodbye.", cta: "See the numbers", path: "/admin/numbers", note: "No member identifiers are sent in this alert." },
};

export type AdminAlert = {
  kind: AdminAlertKind;
  /** Short label/value pairs shown as a fact list. Values are escaped; keep them free of sensitive data. */
  facts?: Array<[string, string | null | undefined]>;
  /** Deep link path inside Admin; defaults to the kind's queue. */
  path?: string;
  /** Folds bursts: one email per key per throttle window (e.g. the uploader's profile id). */
  throttleKey?: string;
  /** Shown in the subject after the kicker, e.g. a display name. */
  subjectDetail?: string | null;
  /** The member involved: their display name is looked up and shown first (never their email). */
  memberId?: string | null;
  at?: string;
};

/** SUSPECTED_MINOR → "Suspected minor": readable labels for enum codes in alerts. */
export const readableCode = (code: string | null | undefined) => String(code || "").toLowerCase().replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase());

const escape = (text: string) => text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const clean = (value: string | null | undefined, max = 120) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");
const safePath = (path: string) => (/^\/admin(\/[\w\-/?=&.%]*)?$/.test(path) ? path : "/admin");

/**
 * The branded frame every admin email shares: logo, graphite card, serif headline with the Ember
 * italic line, one Ember action. `body` is trusted table rows built by the caller (already escaped).
 */
export function adminEmailShell(input: { title: string; preheader: string; kicker: string; heading: string; turn: string; urgent?: boolean; body: string; cta: { label: string; href: string }; note: string; footer: string }) {
  const kickerColour = input.urgent ? "#FFA79E" : "#A8D5EF";
  const note = input.note.split("\n").map(escape).join("<br>");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><title>${escape(input.title)}</title></head>
<body style="margin:0;padding:0;background:#191C20;color:#F1E8DC;font-family:'Plus Jakarta Sans',Arial,Helvetica,sans-serif">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escape(input.preheader)}</div>
<table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="background:#191C20;border-collapse:collapse"><tr><td align="center" style="padding:38px 16px 48px">
<table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%" style="max-width:560px;border-collapse:collapse">
<tr><td style="padding:0 0 32px"><a href="${BASE_URL}/admin" style="display:inline-block"><img src="${BASE_URL}/brand/intimo-logo-dark@3x.png" width="140" alt="Intimo" style="display:block;width:140px;max-width:100%;height:auto;border:0"></a></td></tr>
<tr><td style="background:#252B31;border:1px solid ${input.urgent ? "#8A4A45" : "#46525E"};padding:40px 34px 34px">
<table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%">
<tr><td style="font-size:11px;font-weight:600;letter-spacing:3px;text-transform:uppercase;color:${kickerColour};padding-bottom:22px">${escape(input.kicker)}</td></tr>
<tr><td style="font-family:'Instrument Serif',Georgia,'Times New Roman',serif;font-weight:400;font-size:42px;line-height:1.08;letter-spacing:-1px;color:#F1E8DC;padding-bottom:26px">${escape(input.heading)}<br><span style="font-style:italic;color:#E0704F">${escape(input.turn)}</span></td></tr>
${input.body}
<tr><td style="padding-bottom:26px"><a href="${escape(input.cta.href)}" style="display:inline-block;border-radius:999px;background:#E0704F;color:#191C20;padding:15px 26px;font-size:14px;font-weight:600;text-decoration:none">${escape(input.cta.label)}</a></td></tr>
<tr><td style="border-top:1px solid #46525E;padding-top:20px;font-size:12px;line-height:1.65;color:#A9A39E">${note}</td></tr>
</table></td></tr>
<tr><td style="padding:26px 3px 9px;font-family:'Instrument Serif',Georgia,serif;font-style:italic;font-size:20px;color:#F1E8DC">Boundaries first. Then chemistry.</td></tr>
<tr><td style="padding:0 3px;font-size:11px;line-height:1.6;color:#A9A39E">${escape(input.footer)}</td></tr>
</table></td></tr></table></body></html>`;
}

/** Pure renderer (no env, no network) so it can be previewed and tested. */
export function renderAdminAlert(alert: AdminAlert & { waiting?: number | null }): { subject: string; html: string } {
  const copy = KINDS[alert.kind];
  const urgent = copy.tone === "urgent";
  const when = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Prague" }).format(alert.at ? new Date(alert.at) : new Date());
  const href = `${BASE_URL}${safePath(alert.path || copy.path)}`;
  const detail = clean(alert.subjectDetail, 60);
  const subject = `${urgent ? "⚠ " : ""}Intimo · ${copy.kicker}${detail ? ` · ${detail}` : ""}`;
  const facts = (alert.facts || []).map(([label, value]) => [clean(label, 40), clean(value)] as const).filter(([label, value]) => label && value);
  const waiting = typeof alert.waiting === "number" && alert.waiting > 0 ? alert.waiting : null;
  const kickerColour = urgent ? "#FFA79E" : "#A8D5EF";

  const factRows = facts.map(([label, value], i) => `<tr>
<td style="padding:${i ? "14px" : "0"} 0 0;font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#A9A39E">${escape(label)}</td></tr>
<tr><td style="padding:4px 0 0;font-size:17px;line-height:1.45;color:#F1E8DC;overflow-wrap:anywhere;word-break:break-word">${escape(value)}</td></tr>`).join("");

  const waitingBlock = waiting ? `<tr><td style="padding:0 0 28px"><table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr>
<td style="border:1px solid #46525E;border-radius:999px;padding:7px 14px;font-size:12px;color:#CFC7BC"><span style="color:${kickerColour}">●</span>&nbsp; ${waiting} waiting in this queue</td>
</tr></table></td></tr>` : "";

  const body = `${waitingBlock}
${factRows ? `<tr><td style="border-top:1px solid #46525E;padding:24px 0 28px"><table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%">${factRows}</table></td></tr>` : ""}`;
  const html = adminEmailShell({ title: subject, preheader: `${copy.heading} ${copy.turn} ${copy.note}`, kicker: copy.kicker, heading: copy.heading, turn: copy.turn, urgent, body, cta: { label: copy.cta, href }, note: `${copy.note}\n${when} · Prague time`, footer: "Intimo · Internal administrator notification · mute with ADMIN_ALERT_MUTE" });
  return { subject, html };
}

/** How many items wait in the queue an alert points to. Admin-only, best effort, null on any error. */
async function waitingCount(kind: AdminAlertKind): Promise<number | null> {
  const db = getServerSupabase();
  if (!db) return null;
  const count = async (query: any) => { const { count: n, error } = await query; return error ? null : n ?? null; };
  const open = ["OPEN", "UNDER_REVIEW", "ACTION_REQUIRED", "ESCALATED", "APPEALED"];
  switch (kind) {
    case "PHOTO": case "VIDEO":
      return count(db.from("media_objects").select("id", { count: "exact", head: true }).eq("moderation_status", "PENDING_REVIEW").eq("upload_status", "AVAILABLE").or("category.is.null,category.not.in.(MESSAGE,AGE_CHECK)"));
    case "ALBUM":
      return count(db.from("media_albums").select("id", { count: "exact", head: true }).eq("moderation_status", "PENDING_REVIEW"));
    case "AGE_CHECK": case "IDENTITY_CHECK":
      return count(db.from("verification_reviews").select("id", { count: "exact", head: true }).in("status", ["PENDING", "REVIEW_REQUIRED"]));
    case "SCENE":
      return count(db.from("scene_events").select("id", { count: "exact", head: true }).eq("status", "PENDING_REVIEW"));
    case "PLAN":
      return count(db.from("dating_ads").select("id", { count: "exact", head: true }).eq("moderation_status", "PENDING_REVIEW"));
    case "REPORT": case "URGENT_REPORT": case "APPEAL":
      return count(db.from("moderation_cases").select("id", { count: "exact", head: true }).in("status", open));
    default:
      return null;
  }
}

async function memberName(profileId: string | null | undefined): Promise<string | null> {
  if (!profileId) return null;
  const db = getServerSupabase();
  if (!db) return null;
  const { data, error } = await db.from("profiles").select("display_name").eq("id", profileId).maybeSingle();
  return error || typeof data?.display_name !== "string" ? null : data.display_name;
}

const MUTED = new Set((process.env.ADMIN_ALERT_MUTE || "").split(",").map((k) => k.trim().toUpperCase()).filter(Boolean));
const muted = (kind: AdminAlertKind) => MUTED.has(kind);

/** Sends one admin alert. Resolves to whether an email was handed to Resend. Never throws. */
export async function notifyAdmins(alert: AdminAlert, to: string = ADMIN_ALERT_TO): Promise<boolean> {
  if (to === "off" || muted(alert.kind)) return false;
  const work = (async () => {
    const minutes = KINDS[alert.kind].throttleMinutes;
    if (minutes && alert.throttleKey) {
      const gate = (await checkRateLimit(`admin-alert:${alert.kind}:${alert.throttleKey}`, 1, minutes * 60));
      if (!gate.allowed) return null;
    }
    const lookups = Promise.all([waitingCount(alert.kind).catch(() => null), memberName(alert.memberId).catch(() => null)]);
    const [waiting, name] = await Promise.race([lookups, new Promise<[null, null]>((resolve) => setTimeout(() => resolve([null, null]), 1500))]);
    const facts = name ? [["Member", name] as [string, string], ...(alert.facts || [])] : alert.facts;
    const { subject, html } = renderAdminAlert({ ...alert, facts, subjectDetail: alert.subjectDetail ?? name, waiting });
    return ResendClient.sendEmail({ to, subject, html });
  })();
  work.catch(() => {}); // a late failure after the timeout must not become an unhandled rejection
  try {
    const sent = await Promise.race([work, new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000))]);
    return Boolean(sent?.delivered);
  } catch (error) {
    console.warn(`[ADMIN ALERT FAILED] ${alert.kind}`, error instanceof Error ? error.message : error);
    return false;
  }
}
