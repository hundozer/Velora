'use client';
import React from 'react';
import Link from 'next/link';
import { readable, consolePath } from '@/lib/admin/workspace.mjs';
import { AdminMemberContext } from './AdminMemberContext';
import { AdminSavedNotes, submitOnModEnter } from './AdminSavedNotes';
import { buttonClass, type WorkspaceActor, type WorkItem } from './workspaceTypes';

type Option = { value: string; label: string; needsReason?: boolean; confirm?: string; primary?: boolean };
type Spec = { permission: WorkspaceActor['permissions'][number]; endpoint: string; tool: string; options: Option[]; minReason: number; reasonLabel: string; body: (item: WorkItem, option: Option, reason: string) => Record<string, unknown> };

const PRIVACY_STATUSES = ['IDENTITY_CONFIRMATION_REQUIRED', 'IN_PROGRESS', 'LEGAL_REVIEW', 'COMPLETED', 'REJECTED_WITH_REASON'];
const SPECS: Record<string, Spec> = {
  scene: { permission: 'community:moderate', endpoint: '/api/admin/scene', tool: 'Scene', minReason: 0, reasonLabel: 'Note (optional)',
    options: [{ value: 'PUBLISHED', label: 'Publish to the Scene', primary: true }, { value: 'REJECTED', label: 'Reject suggestion' }],
    body: (item, option) => ({ id: item.id, status: option.value }) },
  plan: { permission: 'content:moderate', endpoint: '/api/admin/plans', tool: 'Plans', minReason: 0, reasonLabel: 'Reason (sent to the author if you remove the plan)',
    options: [{ value: 'APPROVED', label: 'Looks fine', primary: true }, { value: 'REJECTED', label: 'Remove plan', needsReason: true, confirm: 'CONFIRM REMOVE' }],
    body: (item, option, reason) => ({ id: item.id, decision: option.value, reason }) },
  invitation: { permission: 'users:view_sensitive', endpoint: '/api/admin/invitation-requests', tool: 'Invitation requests', minReason: 0, reasonLabel: 'Note (optional, not sent)',
    options: [{ value: 'APPROVED', label: 'Approve and send invitation', primary: true }, { value: 'REJECTED', label: 'Decline (no email is sent)' }],
    body: (item, option) => ({ id: item.id, decision: option.value }) },
  privacy: { permission: 'privacy:process', endpoint: '/api/admin/privacy', tool: 'Privacy requests', minReason: 5, reasonLabel: 'Auditable reason (required)',
    options: PRIVACY_STATUSES.map(value => ({ value, label: readable(value), needsReason: true, primary: value === 'COMPLETED' })),
    body: (item, option, reason) => ({ id: item.id, status: option.value, reason }) },
  copyright: { permission: 'moderation:decide', endpoint: '/api/admin/copyright', tool: '', minReason: 10, reasonLabel: 'Reason (required, recorded with the decision)',
    options: [{ value: 'UNDER_REVIEW', label: 'Take under review', needsReason: true }, { value: 'ACTIONED', label: 'Content removed (actioned)', needsReason: true, primary: true }, { value: 'COUNTER_NOTICE', label: 'Counter-notice received', needsReason: true }, { value: 'REJECTED', label: 'Reject notice', needsReason: true }, { value: 'RESOLVED', label: 'Resolved', needsReason: true }],
    body: (item, option, reason) => ({ id: item.id, status: option.value, reason }) },
};

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  if (children === null || children === undefined || children === '') return null;
  return <div><dt className="text-xs uppercase tracking-wider text-velora-muted">{label}</dt><dd className="mt-1 whitespace-pre-wrap break-words text-sm text-velora-ink">{children}</dd></div>;
}
const when = (value?: string | null) => (value ? new Date(value).toLocaleString() : null);

function Evidence({ item }: { item: WorkItem }) {
  const row = item.row;
  if (item.kind === 'scene') return <dl className="grid gap-4 sm:grid-cols-2"><Fact label="Kind">{readable(row.kind)}</Fact><Fact label="Starts">{when(row.starts_at)}</Fact><Fact label="Venue">{row.venue_name}</Fact><Fact label="Organiser">{row.organiser}</Fact><Fact label="Link">{row.url && <a href={row.url} target="_blank" rel="noreferrer noopener" className="text-velora-accent underline">{row.url}</a>}</Fact><div className="sm:col-span-2"><Fact label="Description">{row.description}</Fact></div></dl>;
  if (item.kind === 'plan') return <dl className="grid gap-4 sm:grid-cols-2"><Fact label="Author">{row.author_name}</Fact><Fact label="Category">{row.categoryLabel || readable(row.category)}</Fact><Fact label="Live until">{when(row.expires_at)}</Fact><Fact label="Status">This first plan is already live while it waits for review.</Fact><div className="sm:col-span-2"><Fact label="Text">{row.text}</Fact></div></dl>;
  if (item.kind === 'invitation') return <dl className="grid gap-4 sm:grid-cols-2"><Fact label="Email">{row.email}</Fact><Fact label="Who">{row.identity}</Fact><Fact label="Based in">{row.basedIn}</Fact><Fact label="Language">{row.language === 'cs' ? 'Czech' : 'English'}</Fact><div className="sm:col-span-2"><Fact label="In their words (original)">{row.intent}</Fact></div></dl>;
  if (item.kind === 'privacy') return <dl className="grid gap-4 sm:grid-cols-2"><Fact label="Request">{readable(row.request_type)}</Fact><Fact label="Category">{readable(row.request_category)}</Fact><Fact label="Status">{readable(row.status)}</Fact><Fact label="Legal due date">{when(row.due_at)}</Fact><div className="sm:col-span-2"><Fact label="Latest note">{row.notes}</Fact></div><p className="text-xs text-velora-muted sm:col-span-2">Marking a request complete does not itself export or erase anything. Record the evidence of what was done in the reason.</p></dl>;
  if (item.kind === 'copyright') return <dl className="grid gap-4 sm:grid-cols-2"><Fact label="Claimant">{row.claimant_name}</Fact><Fact label="Claimant email">{row.claimant_email}</Fact><Fact label="Content">{readable(row.content_type)}</Fact><Fact label="Content reference">{row.content_id}</Fact><Fact label="Status">{readable(row.status)}</Fact><Fact label="Counter-notice">{row.counter_notice}</Fact><div className="sm:col-span-2"><Fact label="Complaint">{row.complaint}</Fact></div></dl>;
  return null;
}

export function AdminQueueItemDesk({ item, actor, onSaved }: { item: WorkItem; actor: WorkspaceActor; onSaved: (message: string) => void }) {
  const spec = SPECS[item.kind];
  const [reason, setReason] = React.useState('');
  const [confirmation, setConfirmation] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState('');
  const [uncertain, setUncertain] = React.useState(false);
  const primaryRef = React.useRef<HTMLButtonElement>(null);
  if (!spec) return null;
  // The shortcut only runs decisions that are easy to undo; never one that emails someone or closes a legal request.
  const shortcutAllowed = ['plan', 'scene'].includes(item.kind);
  const canDecide = actor.permissions.includes(spec.permission);
  const needsConfirm = spec.options.find(option => option.confirm);
  async function decide(option: Option) {
    if (saving) return;
    const min = option.needsReason ? Math.max(spec.minReason, 10) : spec.minReason;
    if (reason.trim().length < min) { setError(`Add a reason of at least ${min} characters.`); return; }
    if (option.confirm && confirmation !== option.confirm) { setError(`Type ${option.confirm} to confirm.`); return; }
    setSaving(true); setError('');
    try {
      const response = await fetch(spec.endpoint, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(spec.body(item, option, reason.trim())) });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw Error(payload.error || 'Decision failed');
      onSaved(payload.warning || `${option.label}: done.`);
    } catch (cause) { setUncertain(true); setError(`${cause instanceof Error ? cause.message : 'Decision failed'}. Refresh the queue before retrying; the decision may already have been saved.`); }
    finally { setSaving(false); }
  }
  return <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_280px] 2xl:grid-cols-[minmax(0,1fr)_310px]">
    <section aria-label="Review evidence" className="min-w-0 rounded-xl border border-velora-line bg-velora-surface p-4 sm:p-5">
      <p className="text-xs text-velora-muted">{readable(item.kind)} / Review</p>
      <h2 className="mt-3 break-words text-2xl font-semibold">{item.title}</h2>
      <p className="mb-5 mt-1 text-xs text-velora-muted">Submitted {when(item.createdAt) || 'unknown'}{item.dueAt ? ` · target ${when(item.dueAt)}` : ''}{item.overdue ? ' · ' : ''}{item.overdue && <strong className="text-velora-warning">Overdue</strong>}</p>
      <div className="rounded-lg border border-velora-line p-5"><Evidence item={item}/></div>
      <p className="mt-4 break-all font-mono text-xs text-velora-muted">Reference: {item.id}</p>
      {spec.tool && <Link href={consolePath[item.kind as keyof typeof consolePath] || '/admin'} className="mt-3 inline-block text-sm text-velora-accent underline underline-offset-4">Open in {spec.tool} ↗</Link>}
    </section>
    <aside aria-label="Review and decide" className="min-w-0 space-y-5 rounded-xl border border-velora-line bg-velora-surface p-5">
      <h2 className="text-lg font-bold">Review & decide</h2>
      {item.ownerId && <AdminMemberContext id={item.ownerId} actor={actor}/>}
      {!canDecide ? <p className="rounded-lg border border-velora-warning/40 p-3 text-sm text-velora-warning">Your role cannot decide this record.</p> : <fieldset disabled={saving || uncertain} className="min-w-0 space-y-4">
        <label className="block text-sm font-semibold">{spec.reasonLabel}<textarea rows={3} maxLength={3500} value={reason} onChange={event => setReason(event.target.value)} onKeyDown={shortcutAllowed ? submitOnModEnter(() => primaryRef.current?.click()) : undefined} className="mt-2 w-full rounded-lg border border-velora-control bg-velora-sunken p-3 text-sm font-normal"/></label>
        <AdminSavedNotes kind={item.kind} current={reason} onPick={setReason}/>
        {needsConfirm && <label className="block text-xs">To {needsConfirm.label.toLowerCase()}, type {needsConfirm.confirm}<input value={confirmation} onChange={event => setConfirmation(event.target.value)} autoComplete="off" className={`${buttonClass} mt-2 w-full`}/></label>}
        {error && <p role="alert" className="rounded-lg border border-velora-danger/40 p-3 text-sm text-velora-danger">{error}</p>}
        <div className="flex flex-col gap-2">{spec.options.map(option => <button key={option.value} ref={option.primary && shortcutAllowed ? primaryRef : undefined} className={`${buttonClass} w-full ${option.primary ? 'border-velora-accent !bg-velora-accent font-bold text-velora-paper' : ''}`} onClick={() => decide(option)}>{option.label}</button>)}</div>
        <p className="text-xs leading-5 text-velora-muted">{saving ? 'Saving decision…' : 'Decision and reviewer are recorded.'}</p>
      </fieldset>}
    </aside>
  </div>;
}
