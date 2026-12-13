import { notifyAdmins } from "./adminAlert";

/** Where new-member alerts go. Override with REGISTRATION_ALERT_EMAIL; set it to "off" to stop them. */
export const REGISTRATION_ALERT_TO = process.env.REGISTRATION_ALERT_EMAIL || "registration@intimo.live";

export type NewMember = { profileId: string; displayName: string; profileType: string; areaName: string | null; createdAt: string; invitationLabel?: string | null };

/**
 * Tells the team someone joined. Deliberately minimal: no email address, birth date,
 * orientation, desires or photos — only what's needed to notice and look them up in Admin.
 * Never throws and never delays registration by more than a few seconds (see notifyAdmins).
 */
export async function notifyNewRegistration(member: NewMember): Promise<boolean> {
  if (REGISTRATION_ALERT_TO === "off") return false;
  const invitation = typeof member.invitationLabel === "string" ? member.invitationLabel.trim().slice(0, 120) : "";
  return notifyAdmins({
    kind: "NEW_MEMBER",
    subjectDetail: member.displayName,
    at: member.createdAt,
    path: `/admin/users?q=${encodeURIComponent(member.displayName.slice(0, 60))}`,
    facts: [
      ["Member", member.displayName],
      ["Profile", `${member.profileType === "COUPLE" ? "Couple" : "Individual"}${member.areaName ? ` · ${member.areaName}` : ""}`],
      ["Invitation", invitation || "Personal invitation"],
      ["Status", "Registered, awaiting age verification"],
    ],
  }, REGISTRATION_ALERT_TO);
}

/** Only these six optional departure categories are accepted, never arbitrary free text. */
export const LEAVING_REASONS = ["TOO_FEW_PEOPLE", "NOT_WHAT_I_EXPECTED", "PRIVACY", "FOUND_SOMEONE", "JUST_TRYING", "OTHER"] as const;
export type LeavingReason = (typeof LEAVING_REASONS)[number];

export function cleanLeavingReason(value: unknown): LeavingReason | null {
  return typeof value === "string" && LEAVING_REASONS.some((reason) => reason === value) ? value as LeavingReason : null;
}

/** Privacy-minimal notification: no nickname, identifying profile ID, notes or intimate details. */
export async function notifyAccountDeleted({ reason }: { reason: LeavingReason | null }): Promise<boolean> {
  if (REGISTRATION_ALERT_TO === "off") return false;
  const readable = (reason ?? "NOT_GIVEN").toLowerCase().replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase());
  return notifyAdmins({ kind: "MEMBER_LEFT", facts: [["Reason given", readable]] }, REGISTRATION_ALERT_TO);
}
