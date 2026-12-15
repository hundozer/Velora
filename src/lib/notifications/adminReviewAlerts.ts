import { ResendClient } from "./resendClient";

const actions = {
  age: { title: "Age verification", path: "/admin/verification" },
  identity: { title: "Identity verification", path: "/admin/verification" },
  photo: { title: "Photo moderation", path: "/admin/content" },
  album: { title: "Album moderation", path: "/admin/content" },
} as const;

export type AdminReviewKind = keyof typeof actions;

export function adminReviewEmail(kind: AdminReviewKind) {
  const { title, path } = actions[kind];
  const subject = `Intimo · Action required · ${title}`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;background:#191C20;color:#F1E8DC;font-family:Arial,sans-serif">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:38px 16px">
<table role="presentation" width="100%" style="max-width:560px" cellspacing="0" cellpadding="0">
<tr><td style="padding-bottom:32px"><img src="https://intimo.live/brand/intimo-logo-dark@3x.png" width="164" alt="Intimo" style="display:block;height:auto"></td></tr>
<tr><td style="background:#252B31;border:1px solid #46525E;padding:34px">
<p style="color:#A8D5EF;font-size:11px;letter-spacing:3px;text-transform:uppercase">Admin action required</p>
<h1 style="font-family:Georgia,serif;font-weight:400;font-size:36px;color:#F1E8DC">${title}<br><span style="color:#E0704F;font-style:italic">Awaiting review.</span></h1>
<p style="color:#CFC7BC;line-height:1.7">A member has submitted a new request that needs your attention. Open the administration dashboard to review it.</p>
<p style="margin:32px 0"><a href="https://intimo.live${path}" style="display:inline-block;background:#E0704F;color:#191C20;border-radius:999px;padding:15px 26px;text-decoration:none;font-weight:bold">Open review queue</a></p>
<p style="border-top:1px solid #46525E;padding-top:20px;font-size:13px;color:#A9A39E">For privacy, evidence and member details remain inside the authenticated dashboard.</p>
</td></tr><tr><td style="padding-top:24px;color:#A9A39E;font-size:12px">Intimo · Internal administrator notification</td></tr>
</table></td></tr></table></body></html>`;
  return { subject, html };
}

/** Best-effort dispatch after persistence; a mail failure must not invalidate a review. */
export async function notifyAdminReview(kind: AdminReviewKind): Promise<boolean> {
  const to = process.env.ADMIN_REVIEW_ALERT_EMAIL || process.env.INVITATION_REQUEST_ALERT_EMAIL || "registration@intimo.live";
  if (to === "off") return false;
  try {
    const sent = await ResendClient.sendEmail({ to, ...adminReviewEmail(kind) });
    return sent.delivered && sent.provider === "RESEND_API";
  } catch {
    console.warn("[ADMIN REVIEW ALERT FAILED]", kind);
    return false;
  }
}
