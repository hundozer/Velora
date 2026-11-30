'use client';
import { Logo } from "@/components/brand/Logo";
import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LayoutDashboard, Inbox, Users, CalendarDays, Shield, History, Settings, KeyRound, Search, ArrowUpRight, MailPlus, BarChart3, ClipboardList, Menu, X, Ticket, Flag } from 'lucide-react';
import type { WorkspaceActor } from './workspaceTypes';
const nav = [
  { href: '/admin', label: 'Overview', icon: LayoutDashboard, permission: 'dashboard:view', group: 'Workspace' },
  { href: '/admin/numbers', label: 'Analytics', icon: BarChart3, permission: 'users:view_sensitive', group: 'Workspace' },
  { href: '/admin/users', label: 'Members', icon: Users, permission: 'users:view_basic', group: 'Growth' },
  { href: '/admin/invitations', label: 'Invitation requests', icon: MailPlus, permission: 'users:view_sensitive', group: 'Growth' },
  { href: '/admin/invite-codes', label: 'Invite codes', icon: Ticket, permission: 'users:view_sensitive', group: 'Growth' },
  { href: '/admin/beta-feedback', label: 'Beta feedback', icon: ClipboardList, permission: 'users:view_sensitive', group: 'Growth' },
  { href: '/admin/content', label: 'Review queue', icon: Inbox, permission: 'dashboard:view', group: 'Operations' },
  { href: '/admin/verification', label: 'Age verification', icon: Shield, permission: 'verification:view', group: 'Operations' },
  { href: '/admin/reports', label: 'Reports & safety', icon: Flag, permission: 'moderation:view', group: 'Operations' },
  { href: '/admin/plans', label: 'Community', icon: CalendarDays, permission: 'content:moderate', group: 'Operations' },
  { href: '/admin/privacy', label: 'Privacy', icon: Shield, permission: 'privacy:view', group: 'Governance' },
  { href: '/admin/audit', label: 'Audit activity', icon: History, permission: 'audit:view', group: 'Governance' },
  { href: '/admin/settings', label: 'Settings', icon: Settings, permission: 'settings:view', group: 'Governance' },
] as const;
export function AdminWorkspaceShell({ actor, title, children }: { actor: WorkspaceActor; title?: string; children: React.ReactNode }) {
  const pathname = usePathname();
  const [menu, setMenu] = React.useState(false);
  React.useEffect(() => setMenu(false), [pathname]);
  const permitted = nav.filter(item => actor.permissions.includes(item.permission));
  const isActive = (href: string) => href === '/admin' ? pathname === href : href === '/admin/plans' ? ['/admin/plans','/admin/scene','/admin/guest-list','/admin/rooms','/admin/communities'].some(p=>pathname.startsWith(p)) : href === '/admin/reports' ? ['/admin/reports','/admin/moderation'].includes(pathname) : pathname.startsWith(href);
  return <div className="min-h-[100dvh] bg-velora-paper text-velora-ink">
    <header className="sticky top-0 z-40 border-b border-velora-line bg-velora-paper px-4 py-3 sm:px-6"><div className="mx-auto flex max-w-[1800px] flex-wrap items-center gap-3">
      <button type="button" aria-label={menu ? 'Close admin navigation' : 'Open admin navigation'} aria-expanded={menu} aria-controls="admin-navigation" onClick={()=>setMenu(v=>!v)} className="flex h-11 w-11 items-center justify-center rounded-full border border-velora-line lg:hidden">{menu?<X size={20}/>:<Menu size={20}/>}</button>
      <Link href="/admin" className="shrink-0 text-velora-ink" aria-label="Intimo admin"><Logo className="h-7 w-auto" /></Link><span className="hidden border-l border-velora-line pl-3 text-xs font-semibold uppercase tracking-[.18em] text-velora-muted sm:inline">Admin studio</span>
      {actor.permissions.includes('users:view_basic') && <form action="/admin/users" className="order-3 flex w-full min-w-0 items-center gap-2 rounded-full border border-velora-control bg-velora-surface px-4 sm:order-none sm:ml-6 sm:max-w-lg sm:flex-1"><Search className="h-4 w-4 shrink-0 text-velora-muted" aria-hidden/><label className="sr-only" htmlFor="workspace-search">Search members</label><input id="workspace-search" name="q" placeholder="Find a member…" className="min-h-11 min-w-0 flex-1 bg-transparent text-sm outline-none"/><button className="min-h-11 text-xs font-semibold text-velora-accent">Search</button></form>}
      <Link href="/admin/profile" className="ml-auto flex min-h-11 items-center gap-2 text-xs"><span className="hidden text-velora-muted sm:inline">{actor.mfaAuthenticated ? 'MFA verified' : 'MFA not verified'}</span><span className="flex h-10 w-10 items-center justify-center rounded-full border border-velora-control bg-velora-surface font-semibold" aria-label={actor.email}>{actor.email.slice(0,1).toUpperCase()}</span></Link>
    </div></header>
    <div className="mx-auto grid max-w-[1800px] lg:grid-cols-[228px_minmax(0,1fr)]">
      <nav id="admin-navigation" aria-label="Admin" className={` ${menu?'block':'hidden'} border-b border-velora-line bg-velora-sunken p-4 lg:sticky lg:top-[69px] lg:block lg:max-h-[calc(100dvh-69px)] lg:overflow-y-auto lg:border-b-0 lg:border-r`}>
        {['Workspace','Growth','Operations','Governance'].map(group=>{const items=permitted.filter(i=>i.group===group);return items.length>0&&<section key={group} className="mb-5"><p className="mb-2 px-3 text-[11px] font-semibold uppercase tracking-[.16em] text-velora-muted">{group}</p><ul className="space-y-1">{items.map(item=>{const Icon=item.icon;const active=isActive(item.href);return <li key={item.href}><Link href={item.href === "/admin/content" ? "/admin/content?view=all" : item.href} aria-current={active?'page':undefined} className={`flex min-h-11 items-center gap-3 rounded-r-lg border-l-2 px-3 text-sm font-medium ${active?'border-velora-warm bg-velora-surface text-velora-ink':'border-transparent text-velora-ink2 hover:bg-velora-surface'}`}><Icon aria-hidden className={`h-4 w-4 shrink-0 ${active?'text-velora-warm':'text-velora-muted'}`}/>{item.label}</Link></li>})}</ul></section>})}
        <div className="border-t border-velora-line pt-3">{actor.role==='SUPER_ADMIN'&&<><Link href="/admin/god/admins" className="flex min-h-11 items-center gap-3 px-3 text-sm text-velora-ink2"><KeyRound size={16} aria-hidden/>Team & access</Link><Link href="/admin/god" className="flex min-h-11 items-center gap-3 px-3 text-sm text-velora-ink2"><Shield size={16} aria-hidden/>Elevated operations</Link></>}<Link href="/" className="flex min-h-11 items-center gap-2 px-3 text-sm text-velora-accent">Back to Intimo<ArrowUpRight size={14} aria-hidden/></Link></div>
      </nav>
      <main className="min-w-0 p-4 sm:p-6 lg:p-8">{title&&<div className="mb-6"><p className="mb-2 text-[11px] font-semibold uppercase tracking-[.18em] text-velora-muted">Admin studio</p><h1 className="font-display text-4xl leading-tight sm:text-5xl">{title}</h1></div>}{children}</main>
    </div>
  </div>;
}
