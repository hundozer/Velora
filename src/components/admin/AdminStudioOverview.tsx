"use client";
import React from "react";
import Link from "next/link";
import { ArrowUpRight, Users, MailPlus, ShieldCheck, Activity, Inbox, Ticket, ClipboardList, BarChart3, RefreshCw } from "lucide-react";
import type { FounderMetrics } from "@/lib/admin/founderMetrics.mjs";
import type { WorkspaceActor } from "./workspaceTypes";

export function AdminStudioOverview({actor}: {actor: WorkspaceActor}) {
  const can = actor.permissions.includes("users:view_sensitive");
  const [metrics,setMetrics] = React.useState<FounderMetrics|null>(null);
  const [error,setError] = React.useState("");
  const [loading,setLoading] = React.useState(can);
  const [truncated,setTruncated] = React.useState(false);
  const [revision,setRevision] = React.useState(0);
  React.useEffect(()=>{
    if(!can)return;
    const controller=new AbortController();
    setLoading(true);setError("");
    fetch("/api/admin/metrics",{cache:"no-store",signal:controller.signal}).then(async response=>{
      const payload=await response.json();
      if(!response.ok)throw Error(payload.error||"Analytics unavailable");
      if(!controller.signal.aborted){setMetrics(payload.metrics);setTruncated(Boolean(payload.truncated));}
    }).catch(e=>{if(!controller.signal.aborted){setError(e.message);setMetrics(null);}}).finally(()=>{if(!controller.signal.aborted)setLoading(false);});
    return ()=>controller.abort();
  },[can,revision]);
  const m=metrics;
  const shortcuts=[
    {href:"/admin/content?view=all",label:"Review queue",description:"All permitted review items",icon:Inbox,permission:"dashboard:view"},
    {href:"/admin/verification",label:"Age verification",description:"Review age checks",icon:ShieldCheck,permission:"verification:view"},
    {href:"/admin/users",label:"Find a member",description:"Account and membership tools",icon:Users,permission:"users:view_basic"},
    {href:"/admin/invite-codes",label:"Create an invite",description:"Manage invitation codes",icon:Ticket,permission:"users:view_sensitive"},
    {href:"/admin/invitations",label:"Invitation requests",description:"Review requests to join",icon:MailPlus,permission:"users:view_sensitive"},
    {href:"/admin/beta-feedback",label:"Beta feedback",description:"Read tester feedback",icon:ClipboardList,permission:"users:view_sensitive"},
    {href:"/admin/numbers",label:"Analytics",description:"Detailed founder metrics",icon:BarChart3,permission:"users:view_sensitive"},
  ] as const;
  const stats=m?[
    {label:"Members",value:m.members.total,detail:m.members.newLast7Days+" new in the last 7 days",icon:Users},
    {label:"Active this week",value:m.members.activeLast7Days,detail:"Opened Intimo in the last 7 days",icon:Activity},
    {label:"Verified members",value:m.members.verified,detail:"Verified member accounts",icon:ShieldCheck},
    {label:"Invitation requests",value:m.invitationRequests.pending,detail:"Waiting for review",icon:MailPlus},
  ]:[];
  const weeks=m?.weekly.slice(-5)||[];
  const peak=Math.max(1,...weeks.map(w=>w.newMembers));
  return <div className="space-y-7">
    <header className="flex flex-wrap items-end justify-between gap-4 border-b border-velora-line pb-6">
      <div><p className="text-[11px] font-semibold uppercase tracking-[.2em] text-velora-muted">Community overview</p><h1 className="mt-2 font-display text-4xl leading-tight sm:text-5xl">Your community, <em className="text-velora-warm">at a glance.</em></h1><p className="mt-2 text-sm text-velora-ink2">Manage growth, members and community safety.</p></div>
      {can&&<button type="button" disabled={loading} onClick={()=>setRevision(v=>v+1)} className="inline-flex min-h-11 items-center gap-2 rounded-full border border-velora-ink/30 px-4 text-sm font-semibold disabled:opacity-50"><RefreshCw size={16} aria-hidden/>Refresh</button>}
    </header>
    {can&&loading&&<p role="status" className="text-sm text-velora-muted">Loading community metrics…</p>}
    {error&&<p role="alert" className="rounded-lg border border-velora-danger/40 p-4 text-sm text-velora-danger">{error}</p>}
    {truncated&&<p role="status" className="text-sm text-velora-warning">Metrics are incomplete because a source exceeded its row limit.</p>}
    {m&&<><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{stats.map(({label,value,detail,icon:Icon})=><section key={label} className="min-w-0 border border-velora-line bg-velora-surface p-5"><div className="flex items-center justify-between gap-2 text-sm text-velora-ink2">{label}<Icon size={18} className="shrink-0 text-velora-accent" aria-hidden/></div><p className="mt-3 text-4xl font-semibold tabular-nums">{value}</p><p className="mt-2 text-xs text-velora-muted">{detail}</p></section>)}</div>
    <section className="border border-velora-line bg-velora-surface p-5 sm:p-6"><div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-display text-3xl">Community growth</h2><Link href="/admin/numbers" className="text-sm text-velora-accent underline">Detailed analytics</Link></div><p className="mt-1 text-sm text-velora-muted">New members by week · current week is partial</p>{weeks.length?<div className="mt-6 space-y-3">{weeks.map(w=><div key={w.weekStart} className="grid grid-cols-[5rem_minmax(0,1fr)_2.5rem] items-center gap-3 text-sm"><span className="text-velora-ink2">{w.weekStart.slice(5)}</span><div className="h-3 rounded-full bg-velora-sunken"><div className="h-full rounded-full bg-velora-accent" style={{width:(w.newMembers/peak*100)+"%"}}/></div><span className="text-right tabular-nums">{w.newMembers}</span></div>)}</div>:<p className="mt-5 text-sm text-velora-muted">No weekly data yet.</p>}</section></>}
    <section><h2 className="font-display text-3xl">Quick actions</h2><p className="mt-1 text-sm text-velora-muted">Go directly to the tools available to your role.</p><div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{shortcuts.filter(s=>actor.permissions.includes(s.permission)).map(({href,label,description,icon:Icon})=><Link key={href} href={href} className="flex min-h-20 items-center gap-3 border border-velora-line bg-velora-surface p-4 transition-colors hover:border-velora-accent"><Icon size={20} className="shrink-0 text-velora-accent" aria-hidden/><div className="min-w-0 flex-1"><p className="font-semibold">{label}</p><p className="mt-1 text-xs text-velora-muted">{description}</p></div><ArrowUpRight size={16} className="shrink-0 text-velora-muted" aria-hidden/></Link>)}</div></section>
    {m&&<p className="text-xs text-velora-muted">Updated {new Date(m.generatedAt).toLocaleString("en-GB")} · Aggregate data only.</p>}
  </div>;
}
