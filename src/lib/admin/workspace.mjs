export const sources = [
  { kind: 'report', label: 'Reports', path: '/api/admin/moderation?queue=1', field: 'cases', permission: 'moderation:view', limit: 500 },
  { kind: 'album', label: 'Albums', path: '/api/admin/albums?queue=1', field: 'albums', permission: 'content:view', limit: 200 },
  { kind: 'photo', label: 'Photos', path: '/api/admin/media?queue=1', field: 'media', permission: 'content:view', limit: 200 },
  { kind: 'verification', label: 'Verification', path: '/api/admin/verification?queue=1', field: 'reviews', permission: 'verification:view', limit: 250 },
  { kind: 'scene', label: 'Scene suggestions', path: '/api/admin/scene', field: 'events', permission: 'community:moderate', limit: 200 },
  { kind: 'plan', label: 'Plans', path: '/api/admin/plans', field: 'plans', permission: 'content:moderate', limit: 100 },
  { kind: 'invitation', label: 'Invitation requests', path: '/api/admin/invitation-requests', field: 'pending', permission: 'users:view_sensitive', limit: 200 },
  { kind: 'privacy', label: 'Privacy requests', path: '/api/admin/privacy', field: 'requests', permission: 'privacy:view', limit: 250 },
  { kind: 'copyright', label: 'Copyright notices', path: '/api/admin/copyright', field: 'notices', permission: 'moderation:view', limit: 200 },
];
/** Inbox tabs: which kinds each one shows. */
export const groups = [
  { id: 'all', label: 'All', kinds: null },
  { id: 'report', label: 'Reports', kinds: ['report'] },
  { id: 'content', label: 'Media & albums', kinds: ['album', 'photo'] },
  { id: 'verification', label: 'Verification', kinds: ['verification'] },
  { id: 'community', label: 'Plans & scene', kinds: ['plan', 'scene'] },
  { id: 'requests', label: 'Requests', kinds: ['invitation', 'privacy', 'copyright'] },
];
export const inGroup = (groupId, kind) => { const group = groups.find(entry => entry.id === groupId); return !group || !group.kinds || group.kinds.includes(kind); };
/** Response targets in hours (reports keep their server-computed 1 h / 12 h targets). */
export const TARGET_HOURS = { album: 12, photo: 12, verification: 24, scene: 48, plan: 24, invitation: 72, privacy: null, copyright: 48 };
/** Where an item's full history lives, for "open in its own tool". */
export const consolePath = { report: '/admin/moderation', album: '/admin/content', photo: '/admin/content', verification: '/admin/verification', scene: '/admin/scene', plan: '/admin/plans', invitation: '/admin/invitations', privacy: '/admin/privacy' };
export const readable = value => String(value || '').toLowerCase().replaceAll('_', ' ').replace(/^./, c => c.toUpperCase());
const urgentReasons = new Set(['SUSPECTED_MINOR', 'NON_CONSENSUAL_INTIMATE_CONTENT', 'EXPLOITATION_TRAFFICKING']);
const OPEN_REPORT = ['OPEN', 'UNDER_REVIEW', 'ACTION_REQUIRED', 'ESCALATED', 'APPEALED'];
const CLOSED_PRIVACY = ['COMPLETED', 'REJECTED_WITH_REASON'];
function waitingFor(kind, row) {
  switch (kind) {
    case 'report': return OPEN_REPORT.includes(row.status);
    case 'verification': return ['PENDING', 'REVIEW_REQUIRED'].includes(row.status);
    case 'photo': return ['PENDING_REVIEW', 'UNDER_REVIEW'].includes(row.moderation_status) && row.category !== 'MESSAGE' && row.category !== 'AGE_CHECK' && row.upload_status === 'AVAILABLE';
    case 'album': return ['PENDING_REVIEW', 'UNDER_REVIEW'].includes(row.moderation_status);
    case 'scene': return row.status === 'PENDING_REVIEW';
    case 'plan': return row.moderation_status === 'PENDING_REVIEW';
    case 'invitation': return (row.status || 'PENDING') === 'PENDING';
    case 'privacy': return !CLOSED_PRIVACY.includes(row.status);
    case 'copyright': return ['OPEN', 'UNDER_REVIEW', 'COUNTER_NOTICE'].includes(row.status);
    default: return false;
  }
}
function titleFor(kind, row) {
  if (kind === 'report') return `${readable(row.content_type || 'Member')} report`;
  if (kind === 'verification') return `${readable(row.verification_type)} verification`;
  if (kind === 'scene') return row.title || 'Scene suggestion';
  if (kind === 'plan') return row.title || 'Untitled plan';
  if (kind === 'invitation') return `Invitation request · ${row.identity || 'Applicant'}`;
  if (kind === 'privacy') return `${readable(row.request_type || 'Privacy')} request`;
  if (kind === 'copyright') return `Copyright notice · ${readable(row.content_type || 'content')}`;
  return row.title || (row.media_type === 'VIDEO' ? 'Untitled video' : 'Untitled photo');
}
export function normalizeWork(kind, rows, now = Date.now()) {
  return rows.filter(row => waitingFor(kind, row))
    .map(row => {
      const createdAt = row.submitted_at || row.requested_at || row.createdAt || row.created_at;
      const target = TARGET_HOURS[kind];
      // Reports carry their own server-side overdue flag; privacy requests have a legal due date.
      const overdue = kind === 'report' ? row.overdue === true
        : kind === 'privacy' ? Boolean(row.due_at && Date.parse(row.due_at) < now)
        : Boolean(target && Date.parse(createdAt) && now - Date.parse(createdAt) > target * 3_600_000);
      return { key: `${kind}:${row.id}`, kind, id: row.id, row,
        title: titleFor(kind, row),
        ownerId: row.owner_id || row.reported_user_id || row.profile_id || row.author_id || row.submitted_by || undefined,
        createdAt,
        dueAt: kind === 'privacy' ? row.due_at || null : target && Date.parse(createdAt) ? new Date(Date.parse(createdAt) + target * 3_600_000).toISOString() : null,
        // urgent also gates the critical-case permission, so overdue is kept separate (FM-07).
        urgent: kind === 'report' && (row.priority === 'CRITICAL' || urgentReasons.has(row.reason)),
        overdue,
        priority: row.priority || 'NORMAL', assignedTo: row.assigned_moderator || row.reviewed_by || row.assigned_admin_id || null,
      };
    });
}
export function sortWork(items) {
  // Urgent first, then anything overdue, then high priority, then the rest; oldest first within each.
  const rank = item => item.urgent ? 0 : item.overdue ? 1 : item.priority === 'HIGH' ? 2 : 3;
  return [...items].sort((a, b) => rank(a) - rank(b) || (Date.parse(a.createdAt) || 0) - (Date.parse(b.createdAt) || 0) || a.key.localeCompare(b.key));
}
export function waiting(value, now = Date.now()) {
  const minutes = Math.max(0, Math.floor((now - Date.parse(value)) / 60000));
  return !Number.isFinite(minutes) ? 'Unknown age' : minutes < 60 ? `${minutes} min` : minutes < 1440 ? `${Math.floor(minutes / 60)} h` : `${Math.floor(minutes / 1440)} d`;
}
export function photoReady(photo) { return Boolean(photo && photo.upload_status === 'AVAILABLE' && photo.processing_status === 'READY' && photo.moderation_status !== 'REMOVED'); }
export function albumReady(photos) { return photos.length > 0 && photos.every(photo => photoReady(photo) && photo.moderation_status === 'APPROVED'); }

/** Ready-made review notes per kind. Admins can add their own in the browser (see AdminSavedNotes). */
export const SAVED_NOTES = {
  photo: ['Checked the photo: adults only, consensual, no third parties or identifying details.', 'Face or identifying details of someone else are visible; asked for a new version.', 'Photo quality too low to judge; asked the member to upload a clearer one.'],
  album: ['Checked every photo: adults only, consensual, and the title and description fit the guidelines.', 'Album title or description needs changes before it can be published.'],
  verification: ['Code matches exactly, everyone on the profile is clearly adult and matches the profile photos.', 'Code is missing, wrong or unreadable; asked for a new selfie.', 'Not everyone on the profile is in the selfie; asked for a new one.'],
  report: ['Checked the reported content and the member history; no breach of the guidelines found.', 'Breach confirmed; action taken and the member was told why.'],
  plan: ['Plan is clear, adults only and within the guidelines.', 'Plan asks for paid or commercial services, which the guidelines do not allow.'],
  scene: ['Verified the organiser and link; the event fits the Scene.', 'Not a fit for the Scene: commercial or not about the community.'],
  invitation: ['Reads as a genuine adult interested in the community.'],
  privacy: ['Identity confirmed via the signed-in account.', 'Export generated and delivered to the member.', 'Erasure completed; evidence recorded in the privacy log.'],
  copyright: ['Notice is complete; the content was removed and the uploader informed.', 'Notice is incomplete: missing proof of ownership. Asked the claimant for it.'],
};

/** Inbox keyboard shortcuts: key -> action. Ignored while typing in a field. */
export const SHORTCUTS = [
  { key: 'j', action: 'next', label: 'Next item' },
  { key: 'k', action: 'previous', label: 'Previous item' },
  { key: '/', action: 'search', label: 'Search this queue' },
  { key: 'Escape', action: 'close', label: 'Close the item' },
  { key: 'r', action: 'refresh', label: 'Refresh' },
  { key: '1-6', action: 'tab', label: 'Switch tab' },
  { key: '?', action: 'help', label: 'Show or hide shortcuts' },
  { key: 'Ctrl/⌘ + Enter', action: 'decide', label: 'Main decision, from the note field' },
  { key: '← →', action: 'gallery', label: 'Previous/next photo in a review' },
];
export function shortcutAction(event) {
  if (event.metaKey || event.ctrlKey || event.altKey) return null;
  if (event.key === 'j') return { action: 'next' };
  if (event.key === 'k') return { action: 'previous' };
  if (event.key === '/') return { action: 'search' };
  if (event.key === 'Escape') return { action: 'close' };
  if (event.key === 'r') return { action: 'refresh' };
  if (event.key === '?') return { action: 'help' };
  if (/^[1-6]$/.test(event.key)) return { action: 'tab', index: Number(event.key) - 1 };
  return null;
}
/** Moves the selection one step through the visible list; from nothing, j opens the first item. */
export function stepSelection(keys, selected, step) {
  if (!keys.length) return null;
  const at = keys.indexOf(selected);
  if (at < 0) return step > 0 ? keys[0] : keys[keys.length - 1];
  return keys[Math.min(keys.length - 1, Math.max(0, at + step))];
}
/** After a decision the item leaves the list: open whatever now sits where it was. */
export function nextAfterDecision(keys, decidedIndex) {
  if (!keys.length || decidedIndex === null || decidedIndex < 0) return null;
  return keys[Math.min(decidedIndex, keys.length - 1)];
}
