'use client';
import React from 'react';
import Link from 'next/link';
import { ArrowLeft, RefreshCw } from 'lucide-react';
import { readable } from '@/lib/admin/workspace.mjs';
import { AdminAccountAction } from './AdminAccountAction';
import { buttonClass, type WorkspaceActor } from './workspaceTypes';

type Row = Record<string, any>;
type Detail = { media: Row[] | null; albums: Row[] | null; reportsAgainst: Row[] | null; reportsBy: Row[] | null; verification: Row[] | null; plans: Row[] | null; privacy: Row[] | null; invitations: { sent: number; redeemed: number; invitedBy: { id: string; displayName: string | null; redeemedAt: string | null } | null } | null };
type Payload = { user: Row; counts: Record<string, number>; actions: Row[]; sensitiveAccess: boolean; detail?: Detail };

const ACTIONS: Array<[string, WorkspaceActor['permissions'][number]]> = [['APPROVE_AGE', 'verification:decide'], ['WARN', 'users:warn'], ['RESTRICT', 'users:restrict'], ['SUSPEND', 'users:suspend'], ['BAN', 'users:ban'], ['REACTIVATE', 'users:reactivate'], ['DELETE', 'privacy:process']];
const PENDING_MEDIA = ['PENDING_REVIEW', 'UNDER_REVIEW'];
const OPEN_CASE = ['OPEN', 'UNDER_REVIEW', 'ACTION_REQUIRED', 'ESCALATED', 'APPEALED'];
const date = (value?: string | null) => (value ? new Date(value).toLocaleDateString() : '—');
const dateTime = (value?: string | null) => (value ? new Date(value).toLocaleString() : '—');

function Chip({ tone = 'plain', children }: { tone?: 'plain' | 'good' | 'warn' | 'bad'; children: React.ReactNode }) {
  const tones = { plain: 'border-velora-line text-velora-ink2', good: 'border-velora-success/50 text-velora-success', warn: 'border-velora-warning/50 text-velora-warning', bad: 'border-velora-danger/50 text-velora-danger' };
  return <span className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold ${tones[tone]}`}>{children}</span>;
}

function Section({ title, count, empty, hidden, children, action }: { title: string; count?: number; empty?: string; hidden?: boolean; children?: React.ReactNode; action?: React.ReactNode }) {
  return <section className="rounded-xl border border-velora-line bg-velora-surface p-5">
    <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2"><h2 className="text-lg font-semibold">{title}{typeof count === 'number' && <span className="ml-2 text-sm font-normal text-velora-muted">{count}</span>}</h2>{action}</div>
    {hidden ? <p className="text-sm text-velora-muted">Your role can't see this section, or it couldn't be loaded.</p> : count === 0 ? <p className="text-sm text-velora-ink2">{empty || 'Nothing here.'}</p> : children}
  </section>;
}

function Table({ head, rows }: { head: string[]; rows: React.ReactNode[][] }) {
  return <div className="overflow-x-auto"><table className="min-w-full text-left text-sm"><thead className="text-xs uppercase tracking-wider text-velora-muted"><tr>{head.map(cell => <th key={cell} scope="col" className="py-2 pr-4 font-semibold">{cell}</th>)}</tr></thead><tbody className="divide-y divide-velora-line">{rows.map((row, i) => <tr key={i}>{row.map((cell, j) => <td key={j} className="py-2 pr-4 align-top text-velora-ink2">{cell}</td>)}</tr>)}</tbody></table></div>;
}

const statusTone = (status: string) => /APPROVED|VERIFIED|PUBLISHED|ACTIVE|RESOLVED|COMPLETED/.test(status) ? 'good' : /PENDING|REVIEW|OPEN|ESCALATED|APPEALED|RETRY|REQUIRED|PROGRESS/.test(status) ? 'warn' : /REJECTED|REMOVED|BANNED|SUSPENDED|FAILED|HIDDEN|RESTRICTED/.test(status) ? 'bad' : 'plain';
const StatusChip = ({ status }: { status?: string | null }) => status ? <Chip tone={statusTone(status)}>{readable(status)}</Chip> : <>—</>;

export function AdminMemberRecord({ id, actor }: { id: string; actor: WorkspaceActor }) {
  const [data, setData] = React.useState<Payload | null>(null);
  const [error, setError] = React.useState('');
  const [revision, setRevision] = React.useState(0);
  const [pending, setPending] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState('');
  React.useEffect(() => {
    const controller = new AbortController(); setError('');
    fetch(`/api/admin/users/${encodeURIComponent(id)}?detail=1`, { cache: 'no-store', signal: controller.signal })
      .then(async response => { const payload = await response.json(); if (!response.ok) throw Error(payload.error || 'Member unavailable'); if (!controller.signal.aborted) setData(payload); })
      .catch(cause => { if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : 'Member unavailable'); });
    return () => controller.abort();
  }, [id, revision]);

  if (error) return <div className="space-y-4"><BackLink/><p role="alert" className="rounded-xl border border-velora-danger/40 p-5 text-velora-danger">{error}</p></div>;
  if (!data) return <div className="space-y-4"><BackLink/><p role="status" className="text-sm text-velora-ink2">Loading member…</p></div>;

  const { user, counts, actions, detail } = data;
  const name = user.display_name || user.username || 'Member';
  const allowed = ACTIONS.filter(([, permission]) => actor.permissions.includes(permission)).map(([action]) => action).filter(action => actor.profileId !== id && !(action === 'APPROVE_AGE' && user.age_verification_status === 'AGE_VERIFIED') && !(action === 'REACTIVATE' && user.account_status === 'ACTIVE'));
  const pendingMedia = (detail?.media || []).filter(row => PENDING_MEDIA.includes(row.moderation_status));
  const pendingAlbums = (detail?.albums || []).filter(row => PENDING_MEDIA.includes(row.moderation_status));
  const openReports = (detail?.reportsAgainst || []).filter(row => OPEN_CASE.includes(row.status));
  const openChecks = (detail?.verification || []).filter(row => ['PENDING', 'REVIEW_REQUIRED'].includes(row.status));
  const pendingPlans = (detail?.plans || []).filter(row => row.moderation_status === 'PENDING_REVIEW');
  const waiting = [
    pendingMedia.length && { label: `${pendingMedia.length} ${pendingMedia.length === 1 ? 'photo or video' : 'photos or videos'} to review`, href: '/admin/content' },
    pendingAlbums.length && { label: `${pendingAlbums.length} ${pendingAlbums.length === 1 ? 'album' : 'albums'} to review`, href: '/admin/content' },
    openChecks.length && { label: `${openChecks.length} open ${openChecks.length === 1 ? 'check' : 'checks'}`, href: '/admin/verification' },
    openReports.length && { label: `${openReports.length} open ${openReports.length === 1 ? 'report' : 'reports'} about them`, href: '/admin/moderation' },
    pendingPlans.length && { label: `${pendingPlans.length} plan waiting for a look`, href: '/admin/plans' },
  ].filter(Boolean) as Array<{ label: string; href: string }>;
  const restrictions = [user.discovery_disabled && 'Hidden from discovery', user.messaging_disabled && 'Messaging off', user.media_uploads_disabled && 'Uploads off'].filter(Boolean) as string[];
  const mediaByStatus = (detail?.media || []).reduce<Record<string, number>>((acc, row) => { acc[row.moderation_status] = (acc[row.moderation_status] || 0) + 1; return acc; }, {});

  return <div className="space-y-5">
    <BackLink/>
    <header className="rounded-xl border border-velora-line bg-velora-surface p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="break-words font-serif text-4xl leading-tight">{name}</h1>
          <p className="mt-1 text-sm text-velora-ink2">{user.username ? `@${user.username} · ` : ''}{[user.city, user.country].filter(Boolean).join(', ') || 'No location'} · joined {date(user.created_at)} · last active {date(user.last_active_at)}</p>
          {data.sensitiveAccess && user.email && <p className="mt-1 break-all text-sm text-velora-ink2">{user.email}</p>}
          <div className="mt-4 flex flex-wrap gap-2"><StatusChip status={user.account_status}/>{user.age_verification_status && <Chip tone={user.age_verification_status === 'AGE_VERIFIED' ? 'good' : 'warn'}>Age: {readable(user.age_verification_status)}</Chip>}{user.verification_status && <Chip tone={statusTone(user.verification_status)}>Identity: {readable(user.verification_status)}</Chip>}{restrictions.map(text => <Chip key={text} tone="warn">{text}</Chip>)}{user.role && user.role !== 'MEMBER' && <Chip>{readable(user.role)}</Chip>}</div>
          {user.restriction_reason && <p className="mt-3 text-sm text-velora-warning">Restriction reason: {user.restriction_reason}</p>}
        </div>
        <button className={buttonClass} onClick={() => setRevision(value => value + 1)}><RefreshCw aria-hidden className="mr-2 inline h-4 w-4"/>Refresh</button>
      </div>
      <dl className="mt-5 grid grid-cols-2 gap-4 border-t border-velora-line pt-5 text-sm sm:grid-cols-4">
        {[['Photos & videos', counts.media], ['Reports about them', counts.reportsAgainst], ['Reports they made', counts.reportsSubmitted], ['Blocks (either way)', counts.blocks]].map(([label, value]) => <div key={label as string}><dt className="text-xs text-velora-muted">{label}</dt><dd className="mt-1 text-2xl font-semibold">{value ?? 0}</dd></div>)}
      </dl>
      {allowed.length > 0 && <div className="mt-5 flex flex-wrap gap-2 border-t border-velora-line pt-5">{allowed.map(action => <button key={action} className={`${buttonClass} ${['BAN', 'SUSPEND', 'DELETE'].includes(action) ? 'text-velora-danger' : ''}`} onClick={() => { setPending(action); setNotice(''); }}>{action === 'APPROVE_AGE' ? 'Approve age by hand' : action === 'DELETE' ? 'Delete account' : readable(action)}</button>)}</div>}
    </header>

    {notice && <p role="status" className="rounded-lg border border-velora-accent/40 bg-velora-accent/10 p-3 text-sm">{notice}</p>}
    {pending && <AdminAccountAction key={pending} member={{ id, display_name: user.display_name, username: user.username }} action={pending} onCancel={() => setPending(null)} onComplete={message => { setPending(null); setNotice(message || 'Action recorded.'); setRevision(value => value + 1); }}/>}

    {waiting.length > 0 && <section className="rounded-xl border border-velora-warning/40 bg-velora-warning/10 p-5"><h2 className="font-semibold text-velora-warning">Waiting for a decision</h2><ul className="mt-2 flex flex-wrap gap-2">{waiting.map(entry => <li key={entry.label}><Link href={entry.href} className={`${buttonClass} inline-block`}>{entry.label} →</Link></li>)}</ul></section>}

    <div className="grid gap-5 xl:grid-cols-2">
      <Section title="Photos & videos" count={detail?.media?.length} hidden={!detail?.media} empty="No photos or videos." action={detail?.media && <span className="text-xs text-velora-muted">{Object.entries(mediaByStatus).map(([status, n]) => `${n} ${readable(status).toLowerCase()}`).join(' · ')}</span>}>
        <Table head={['Type', 'Where', 'Audience', 'Review', 'Added']} rows={(detail?.media || []).slice(0, 15).map(row => [row.media_type === 'VIDEO' ? 'Video' : 'Photo', readable(row.category || 'Gallery'), readable(row.visibility), <StatusChip key="s" status={row.moderation_status}/>, date(row.created_at)])}/>
        {(detail?.media?.length || 0) > 15 && <p className="mt-2 text-xs text-velora-muted">Showing the 15 newest of {detail?.media?.length}.</p>}
      </Section>
      <Section title="Albums" count={detail?.albums?.length} hidden={!detail?.albums} empty="No albums.">
        <Table head={['Album', 'Audience', 'Review', 'Updated']} rows={(detail?.albums || []).map(row => [row.title || 'Untitled', readable(row.visibility), <StatusChip key="s" status={row.moderation_status}/>, date(row.updated_at || row.created_at)])}/>
      </Section>
      <Section title="Reports about them" count={detail?.reportsAgainst?.length} hidden={!detail?.reportsAgainst} empty="No one has reported this member.">
        <Table head={['Reason', 'About', 'Priority', 'Status', 'Outcome', 'Filed']} rows={(detail?.reportsAgainst || []).map(row => [readable(row.reason), readable(row.content_type), readable(row.priority), <StatusChip key="s" status={row.status}/>, row.action_taken ? readable(row.action_taken) : '—', date(row.created_at)])}/>
      </Section>
      <Section title="Reports they made" count={detail?.reportsBy?.length} hidden={!detail?.reportsBy} empty="They haven't reported anyone.">
        <Table head={['Reason', 'About', 'Status', 'Filed']} rows={(detail?.reportsBy || []).map(row => [readable(row.reason), readable(row.content_type), <StatusChip key="s" status={row.status}/>, date(row.created_at)])}/>
      </Section>
      <Section title="Age & identity checks" count={detail?.verification?.length} hidden={!detail?.verification} empty="No checks submitted.">
        <Table head={['Check', 'Status', 'Submitted', 'Decided', 'Reason']} rows={(detail?.verification || []).map(row => [readable(row.verification_type), <StatusChip key="s" status={row.status}/>, dateTime(row.submitted_at), dateTime(row.reviewed_at), row.reason || '—'])}/>
      </Section>
      <Section title="Plans" count={detail?.plans?.length} hidden={!detail?.plans} empty="No plans posted.">
        <Table head={['Plan', 'State', 'Review', 'Posted']} rows={(detail?.plans || []).map(row => [row.title || 'Untitled', readable(row.status), <StatusChip key="s" status={row.moderation_status}/>, date(row.created_at)])}/>
      </Section>
      <Section title="Invitations" hidden={!detail?.invitations}>
        {detail?.invitations && <dl className="grid grid-cols-3 gap-4 text-sm"><div><dt className="text-xs text-velora-muted">Invited by</dt><dd className="mt-1">{detail.invitations.invitedBy ? <Link className="text-velora-accent underline" href={`/admin/users/${detail.invitations.invitedBy.id}`}>{detail.invitations.invitedBy.displayName || 'Member'}</Link> : 'Invite code or by hand'}</dd></div><div><dt className="text-xs text-velora-muted">Invitations sent</dt><dd className="mt-1 text-2xl font-semibold">{detail.invitations.sent}</dd></div><div><dt className="text-xs text-velora-muted">Joined from them</dt><dd className="mt-1 text-2xl font-semibold">{detail.invitations.redeemed}</dd></div></dl>}
      </Section>
      <Section title="Privacy requests" count={detail?.privacy?.length} hidden={!detail?.privacy} empty="No privacy requests.">
        <Table head={['Request', 'Status', 'Asked', 'Due']} rows={(detail?.privacy || []).map(row => [readable(row.request_type), <StatusChip key="s" status={row.status}/>, date(row.requested_at), date(row.due_at)])}/>
      </Section>
    </div>

    <Section title="Account action history" count={actions.length} empty="No account actions recorded.">
      <ol className="space-y-3">{actions.map(action => <li key={action.id} className="border-l-2 border-velora-line pl-4 text-sm"><p><strong>{readable(action.action)}</strong> <span className="text-velora-muted">· {readable(action.category)} · {readable(action.actor_role)}</span></p>{action.reason && <p className="mt-1 text-velora-ink2">{action.reason}</p>}<time className="text-xs text-velora-muted">{dateTime(action.created_at)}</time></li>)}</ol>
    </Section>
    <p className="break-all font-mono text-xs text-velora-muted">Profile {id}</p>
  </div>;
}

function BackLink() {
  return <Link href="/admin/users" className="inline-flex items-center gap-2 text-sm text-velora-accent underline underline-offset-4"><ArrowLeft aria-hidden className="h-4 w-4"/>All members</Link>;
}
