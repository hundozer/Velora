import { ResendClient } from "./resendClient";
import { ADMIN_ALERT_TO, adminEmailShell } from "./adminAlert";

/**
 * The morning summary for the team: what waits in each admin queue, what is overdue, and the last
 * 24 hours at a glance. Admin-only counts, no names or content. ADMIN_DIGEST_EMAIL overrides the
 * recipient (default: ADMIN_ALERT_EMAIL); set it to "off" to stop the digest.
 */
export const ADMIN_DIGEST_TO = process.env.ADMIN_DIGEST_EMAIL || ADMIN_ALERT_TO;
const BASE_URL = "https://intimo.live";
const HOUR = 3_600_000;
const OPEN_REPORT = ["OPEN", "UNDER_REVIEW", "ACTION_REQUIRED", "ESCALATED", "APPEALED"];
const URGENT = ["SUSPECTED_MINOR", "NON_CONSENSUAL_INTIMATE_CONTENT", "EXPLOITATION_TRAFFICKING"];

type Filter = (query: any) => any;
type QueueSpec = { id: string; label: string; table: string; time: string; targetHours: number | null; path: string; filter: Filter; overdueFilter?: (query: any, now: Date) => any };
export const DIGEST_QUEUES: QueueSpec[] = [
  { id: "urgent", label: "Urgent reports", table: "moderation_cases", time: "created_at", targetHours: 1, path: "/admin/moderation", filter: (q) => q.in("status", OPEN_REPORT).in("reason", URGENT) },
  { id: "reports", label: "Other reports", table: "moderation_cases", time: "created_at", targetHours: 12, path: "/admin/moderation", filter: (q) => q.in("status", OPEN_REPORT).not("reason", "in", `(${URGENT.join(",")})`) },
  { id: "photos", label: "Photos & videos", table: "media_objects", time: "created_at", targetHours: 12, path: "/admin/content", filter: (q) => q.eq("moderation_status", "PENDING_REVIEW").eq("upload_status", "AVAILABLE").or("category.is.null,category.not.in.(MESSAGE,AGE_CHECK)") },
  { id: "albums", label: "Albums", table: "media_albums", time: "created_at", targetHours: 12, path: "/admin/content", filter: (q) => q.eq("moderation_status", "PENDING_REVIEW") },
  { id: "checks", label: "Age & identity checks", table: "verification_reviews", time: "submitted_at", targetHours: 24, path: "/admin/verification", filter: (q) => q.in("status", ["PENDING", "REVIEW_REQUIRED"]) },
  { id: "plans", label: "First plans", table: "dating_ads", time: "created_at", targetHours: 24, path: "/admin/plans", filter: (q) => q.eq("moderation_status", "PENDING_REVIEW").eq("status", "active") },
  { id: "scene", label: "Scene suggestions", table: "scene_events", time: "created_at", targetHours: 48, path: "/admin/scene", filter: (q) => q.eq("status", "PENDING_REVIEW") },
  { id: "invitations", label: "Invitation requests", table: "invitation_requests", time: "created_at", targetHours: 72, path: "/admin/invitations", filter: (q) => q.eq("status", "PENDING") },
  { id: "privacy", label: "Privacy requests", table: "privacy_requests", time: "requested_at", targetHours: null, path: "/admin/privacy", filter: (q) => q.not("status", "in", "(COMPLETED,REJECTED_WITH_REASON)"), overdueFilter: (q, now) => q.lt("due_at", now.toISOString()) },
  { id: "copyright", label: "Copyright notices", table: "copyright_notices", time: "created_at", targetHours: 48, path: "/admin/moderation", filter: (q) => q.in("status", ["OPEN", "UNDER_REVIEW", "COUNTER_NOTICE"]) },
];

export type QueueLine = { id: string; label: string; path: string; waiting: number | null; overdue: number | null; oldestHours: number | null };
export type Digest = { generatedAt: string; queues: QueueLine[]; lastDay: { newMembers: number | null; reports: number | null; decisions: number | null; left: number | null } };

/** Reads the numbers. Every count is independent and null when it can't be read; never throws. */
export async function gatherDigest(db: any, now = new Date()): Promise<Digest> {
  const count = async (build: () => any): Promise<number | null> => {
    try { const { count: n, error } = await build(); return error ? null : n ?? 0; } catch { return null; }
  };
  const queues = await Promise.all(DIGEST_QUEUES.map(async (spec): Promise<QueueLine> => {
    const base = () => spec.filter(db.from(spec.table).select("id", { count: "exact", head: true }));
    const [waiting, overdue, oldest] = await Promise.all([
      count(base),
      spec.overdueFilter ? count(() => spec.overdueFilter!(base(), now))
        : spec.targetHours ? count(() => base().lt(spec.time, new Date(now.getTime() - spec.targetHours! * HOUR).toISOString())) : Promise.resolve(null),
      (async () => {
        try {
          const { data, error } = await spec.filter(db.from(spec.table).select(spec.time)).order(spec.time, { ascending: true }).limit(1);
          const first = !error && Array.isArray(data) ? data[0]?.[spec.time] : null;
          return first ? Math.max(0, Math.round((now.getTime() - Date.parse(first)) / HOUR)) : null;
        } catch { return null; }
      })(),
    ]);
    return { id: spec.id, label: spec.label, path: spec.path, waiting, overdue, oldestHours: oldest };
  }));
  const since = new Date(now.getTime() - 24 * HOUR).toISOString();
  const [newMembers, reports, decisions, left] = await Promise.all([
    count(() => db.from("profiles").select("id", { count: "exact", head: true }).gte("created_at", since)),
    count(() => db.from("moderation_cases").select("id", { count: "exact", head: true }).gte("created_at", since)),
    count(() => db.from("admin_action_events").select("id", { count: "exact", head: true }).gte("created_at", since)),
    count(() => db.from("privacy_requests").select("id", { count: "exact", head: true }).eq("request_type", "DELETION").gte("requested_at", since)),
  ]);
  return { generatedAt: now.toISOString(), queues, lastDay: { newMembers, reports, decisions, left } };
}

const age = (hours: number | null) => (hours === null ? "" : hours < 1 ? "under 1 h" : hours < 48 ? `${hours} h` : `${Math.round(hours / 24)} d`);
const n = (value: number | null) => (value === null ? "–" : String(value));

/** Pure renderer for the digest email. */
export function renderAdminDigest(digest: Digest): { subject: string; html: string } {
  const waitingTotal = digest.queues.reduce((sum, q) => sum + (q.waiting || 0), 0);
  const overdueTotal = digest.queues.reduce((sum, q) => sum + (q.overdue || 0), 0);
  const urgent = digest.queues.find((q) => q.id === "urgent")?.waiting || 0;
  const unreadable = digest.queues.filter((q) => q.waiting === null).length;
  const date = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Prague" }).format(new Date(digest.generatedAt));
  const subject = `${urgent ? "⚠ " : ""}Intimo · Morning summary · ${waitingTotal ? `${waitingTotal} waiting${overdueTotal ? `, ${overdueTotal} overdue` : ""}` : "all clear"}`;
  const [heading, turn] = waitingTotal === 0 ? ["Nothing waits.", "Enjoy the quiet."] : overdueTotal ? [`${waitingTotal} waiting,`, `${overdueTotal} overdue.`] : [`${waitingTotal} waiting,`, "none overdue."];

  const rows = digest.queues.filter((q) => (q.waiting ?? 1) > 0).map((q) => {
    const late = (q.overdue || 0) > 0;
    const colour = q.id === "urgent" && (q.waiting || 0) > 0 ? "#FFA79E" : late ? "#E0704F" : "#CFC7BC";
    const meta = [q.waiting === null ? "couldn't be read" : "", late ? `${q.overdue} overdue` : "", q.oldestHours !== null ? `oldest ${age(q.oldestHours)}` : ""].filter(Boolean).join(" · ");
    return `<tr><td style="padding:12px 0;border-top:1px solid #333D46"><a href="${BASE_URL}${q.path}" style="color:#F1E8DC;text-decoration:none;font-size:16px">${q.label}</a><br><span style="font-size:12px;color:${colour}">${meta || "&nbsp;"}</span></td>
<td align="right" style="padding:12px 0;border-top:1px solid #333D46;font-family:'Instrument Serif',Georgia,serif;font-size:30px;color:${colour === "#CFC7BC" ? "#F1E8DC" : colour}">${n(q.waiting)}</td></tr>`;
  }).join("");
  const stat = (label: string, value: number | null) => `<td width="25%" style="padding:0 8px 0 0;vertical-align:top"><span style="font-family:'Instrument Serif',Georgia,serif;font-size:30px;color:#F1E8DC">${n(value)}</span><br><span style="font-size:11px;letter-spacing:1px;text-transform:uppercase;color:#A9A39E">${label}</span></td>`;
  const body = `${rows ? `<tr><td style="padding:0 0 8px"><table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%">${rows}</table></td></tr>` : `<tr><td style="padding:0 0 24px;font-size:15px;color:#CFC7BC">Every queue is empty.</td></tr>`}
<tr><td style="border-top:1px solid #46525E;padding:22px 0 8px;font-size:11px;letter-spacing:2px;text-transform:uppercase;color:#A9A39E">Last 24 hours</td></tr>
<tr><td style="padding:0 0 28px"><table role="presentation" cellspacing="0" cellpadding="0" border="0" width="100%"><tr>${stat("New members", digest.lastDay.newMembers)}${stat("Reports", digest.lastDay.reports)}${stat("Decisions", digest.lastDay.decisions)}${stat("Left", digest.lastDay.left)}</tr></table></td></tr>`;
  const note = `${date} · counts at ${new Intl.DateTimeFormat("en-GB", { timeStyle: "short", timeZone: "Europe/Prague" }).format(new Date(digest.generatedAt))} Prague time${unreadable ? `\n${unreadable} ${unreadable === 1 ? "queue" : "queues"} couldn't be read; open Admin to check.` : ""}`;
  const html = adminEmailShell({ title: subject, preheader: `${heading} ${turn}`, kicker: "Morning summary", heading, turn, urgent: urgent > 0, body, cta: { label: waitingTotal ? "Open the work inbox" : "Open Admin", href: `${BASE_URL}${urgent ? "/admin/moderation" : waitingTotal ? "/admin/content?view=all" : "/admin"}` }, note, footer: "Intimo · Daily administrator summary · stop with ADMIN_DIGEST_EMAIL=off" });
  return { subject, html };
}

/** Gathers, renders and sends. Returns what happened, for the cron response. */
export async function sendAdminDigest(db: any, now = new Date()) {
  if (ADMIN_DIGEST_TO === "off") return { sent: false, reason: "off" as const };
  const digest = await gatherDigest(db, now);
  const { subject, html } = renderAdminDigest(digest);
  const result = await ResendClient.sendEmail({ to: ADMIN_DIGEST_TO, subject, html });
  return { sent: Boolean(result?.delivered), waiting: digest.queues.reduce((sum, q) => sum + (q.waiting || 0), 0) };
}
