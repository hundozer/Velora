import { notifyAdmins } from "./adminAlert";

/** Where urgent safety alerts go. Override with SAFETY_ALERT_EMAIL; "off" stops them. */
export const SAFETY_ALERT_TO = process.env.SAFETY_ALERT_EMAIL || "admin@intimo.live";

const LABELS: Record<string, string> = {
  SUSPECTED_MINOR: "Suspected minor",
  NON_CONSENSUAL_INTIMATE_CONTENT: "Non-consensual intimate content",
  EXPLOITATION_TRAFFICKING: "Exploitation or trafficking",
};

/**
 * FM-07: tells the team at once about a report with a 1-hour target. Only the category and a
 * case reference: no names, descriptions or content, so the email itself is never sensitive.
 * Never throws and never delays the report by more than a few seconds (see notifyAdmins).
 */
export async function notifySafetyTeam(report: { caseId: string; reason: string; createdAt: string }): Promise<boolean> {
  if (SAFETY_ALERT_TO === "off") return false;
  const label = LABELS[report.reason] || "Urgent report";
  return notifyAdmins({
    kind: "URGENT_REPORT",
    subjectDetail: label,
    at: report.createdAt,
    facts: [["Category", label], ["Case", report.caseId.replace(/[^0-9a-f-]/gi, "")]],
  }, SAFETY_ALERT_TO);
}
