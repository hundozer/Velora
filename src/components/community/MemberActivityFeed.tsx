"use client";
import { WinterSeason } from "@/components/brand/WinterSeason";

import { useTranslation } from "@/context/LanguageContext";
import React from "react";
import Image from "next/image";
import Link from "next/link";
import { FeedInteractions } from "./FeedInteractions";
import { NewMemberFirstSteps } from "./NewMemberFirstSteps";
import { SocialPathways } from "./SocialPathways";
import { FeedCardActions, FeedConversationDiscovery } from "./FeedConversationActions";
import { useAuth } from "@/context/AuthContext";
import { BadgeCheck, CalendarHeart, Images, ImageIcon, MessageSquareText, Play, UserPlus, UsersRound, CalendarDays } from "lucide-react";

type FeedItem = {
  id: string;
  type: "PROFILE" | "DATING_AD" | "POST" | "ALBUM" | "IMAGE" | "VIDEO" | "EVENT" | "ROOM";
  actor: { id: string; displayName: string; avatarUrl?: string; verified: boolean };
  title: string;
  body?: string;
  category?: string;
  mediaUrl?: string;
  href: string;
  occurredAt: string;
  reactionSummary?: { count: number; liked: boolean };
  why?: string;
};

const typeDetails = {
  PROFILE: { label: "Joined Intimo", icon: UserPlus, color: "text-velora-success" },
  DATING_AD: { label: "Dating post", icon: CalendarHeart, color: "text-velora-danger" },
  POST: { label: "New post", icon: MessageSquareText, color: "text-velora-accent" },
  ALBUM: { label: "New album", icon: Images, color: "text-cyan-300" },
  IMAGE: { label: "New photo", icon: ImageIcon, color: "text-velora-accent" },
  VIDEO: { label: "New video", icon: Play, color: "text-velora-signal" },
  EVENT: { label: "Public event", icon: CalendarDays, color: "text-velora-accent" },
  ROOM: { label: "Open room", icon: UsersRound, color: "text-velora-accent" },
};

// Width parameters keep private delivery behind its existing authorization route.
function mediaPreviewUrl(url: string, width: 160 | 1080) {
  return /^\/api\/media\/[0-9a-f-]+$/i.test(url) ? `${url}?w=${width}` : url;
}

function relativeTime(value: string) {
  const seconds = Math.max(1, Math.floor((Date.now() - new Date(value).getTime()) / 1000));
  if (seconds < 60) return "Just now";
  const minutes = Math.floor(seconds / 60); if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60); if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24); if (days < 30) return `${days}d ago`;
  return new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" }).format(new Date(value));
}

function Avatar({ item }: { item: FeedItem }) {
  return item.actor.avatarUrl ? (
    <Image unoptimized src={mediaPreviewUrl(item.actor.avatarUrl, 160)} alt="" width={48} height={48} className="h-12 w-12 rounded-full border border-velora-accent/30 object-cover" />
  ) : (
    <div className="flex h-12 w-12 items-center justify-center rounded-full border border-velora-accent/30 bg-velora-accent/10 font-display text-lg font-bold text-velora-accent">{item.actor.displayName.slice(0, 1).toUpperCase()}</div>
  );
}

export function MemberActivityFeed() {
  const { t } = useTranslation();
  const { profile } = useAuth();
  const [scope, setScope] = React.useState("for_you");
  const [contentType, setContentType] = React.useState("all");
  const [items, setItems] = React.useState<FeedItem[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState(false);
  // Local device stores only a visit timestamp, never member IDs, preferences,
  // intimate interests or content data. An unavailable localStorage is harmless.
  const [lastVisit, setLastVisit] = React.useState<number | null>(null);
  const firstSuccessfulLoad = React.useRef(false);
  React.useEffect(() => {
    try {
      const stored = window.localStorage.getItem("intimo.feed.lastVisit.v1");
      const parsed = stored ? Number(stored) : NaN;
      if (Number.isFinite(parsed) && parsed > 0 && parsed <= Date.now() && Date.now() - parsed <= 30 * 86400000)
        setLastVisit(parsed);
    } catch { /* private browsing is supported without persistence */ }
  }, []);
  React.useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(false);
    fetch(`/api/feed?scope=${encodeURIComponent(scope)}&type=${encodeURIComponent(contentType)}`, { credentials: "same-origin", cache: "no-store", signal: controller.signal })
      .then(async (response) => { if (!response.ok) throw new Error("Feed unavailable"); return response.json(); })
      .then((payload) => {
        const feedItems = Array.isArray(payload.items) ? payload.items : [];
        setItems(feedItems);
        if (!firstSuccessfulLoad.current) {
          firstSuccessfulLoad.current = true;
          try { window.localStorage.setItem("intimo.feed.lastVisit.v1", String(Date.now())); }
          catch { /* feed remains functional without storage */ }
        }
      })
      .catch((cause) => { if (cause.name !== "AbortError") setError(true); })
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, [scope, contentType]);

  const newItems = lastVisit === null ? [] : items.filter(item => {
    const when = Date.parse(item.occurredAt);
    return Number.isFinite(when) && when > lastVisit;
  });
  const newlyShared = newItems.length;
  return (
    <main className="min-h-screen bg-velora-surface px-4 py-8 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-3xl">
        <div className="mb-7 flex items-end justify-between gap-4">
          <div><p className="text-xs font-semibold uppercase tracking-[0.22em] text-velora-accent">{t("What's happening")}</p><h1 className="mt-2 font-display font-semibold text-ink text-5xl leading-[1.02] sm:text-6xl">{t("Around here")}</h1></div>
          <Link href="/people" className="text-sm font-semibold text-velora-accent hover:text-velora-accent">{t("Find people")}</Link>
        </div>
        <WinterSeason compact />
        <SocialPathways />
        <NewMemberFirstSteps />
        <section aria-label={t("Activity feed filters")} className="mb-6 overflow-hidden rounded-2xl border border-ink/10 bg-velora-surface">
          <div className="flex gap-1 overflow-x-auto border-b border-ink/10 px-2 sm:px-5">
            {[['for_you','For You'],['newest','Newest'],['circle','Your circle'],['followed','Followed'],['friends','Friends']].map(([value, label]) => <button key={value} type="button" onClick={() => setScope(value)} aria-pressed={scope === value} className={`relative min-h-12 shrink-0 px-3 text-sm font-semibold transition sm:min-h-14 sm:px-5 ${scope === value ? 'text-ink' : 'text-velora-textSecondary hover:text-ink'}`}>{t(label)}{scope === value && <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-velora-accent" />}</button>)}
          </div>
          <div className="flex gap-2 overflow-x-auto p-3 sm:p-4">
            {[['all','All'],['albums','Albums'],['photos','Photos'],['videos','Videos'],['posts','Text posts'],['dating','Dating'],['events','Events'],['rooms','Rooms']].map(([value, label]) => <button key={value} type="button" onClick={() => setContentType(value)} aria-pressed={contentType === value} className={`min-h-10 shrink-0 rounded-full px-4 text-sm font-semibold transition ${contentType === value ? 'bg-velora-accent text-velora-paper' : 'bg-ink/5 text-ink hover:bg-ink/10 hover:text-ink'}`}>{t(label)}</button>)}
          </div>
        </section>
        {scope === "for_you" && <section className="mb-5 space-y-2" aria-label={t("Your Chemistry Feed")}>
          <h2 className="font-display text-2xl font-semibold text-ink">{t("Your Chemistry Feed")}</h2>
          <p className="text-sm leading-6 text-velora-textSecondary">{t("Fresh members, open conversations and community content. Your follows and friendships help order what you see; private interests are never used.")}</p>
          {!loading && !error && newlyShared > 0 &&
            <div className="rounded-2xl border border-velora-accent/30 bg-velora-accent/5 p-4">
              <h3 className="text-base font-semibold text-ink">{t("New since your last visit")}</h3>
              <p role="status" className="mt-1 text-xs text-velora-textSecondary">{newlyShared} {t("new since your last visit")}</p>
              <ul className="mt-3 space-y-1">
                {newItems.slice(0, 3).map(item => <li key={item.id}>
                  <Link href={item.href} className="inline-flex min-h-11 w-full items-center gap-2 rounded-lg px-2 text-sm font-medium text-ink hover:bg-ink/5">
                    <span className="min-w-0 flex-1 truncate">{item.title}</span>
                    <span className="shrink-0 text-xs text-velora-accent">{t(typeDetails[item.type].label)}</span>
                  </Link>
                </li>)}
              </ul>
            </div>}
        </section>}
        <FeedConversationDiscovery />
        {loading ? <div className="space-y-4" aria-label={t("Loading activity")}>{Array.from({ length: 4 }).map((_, index) => <div key={index} className="h-56 animate-pulse rounded-2xl border border-ink/10 bg-ink/5" />)}</div>
          : error ? <div className="rounded-2xl border border-rose-300/25 bg-rose-300/10 p-6 text-rose-100">{t("Activity could not be loaded. Please refresh and try again.")}</div>
          : items.length === 0 ? <div className="rounded-2xl border border-ink/10 bg-velora-surface p-10 text-center"><h2 className="text-xl font-semibold text-ink">{t("Nothing here yet")}</h2><p className="mt-2 text-velora-textSecondary">{scope === 'for_you' ? t("Your feed will fill up as members share. Explore People and Rooms to get started.") : scope === 'circle' ? t("Follow members or make connections to see their public and permitted updates together.") : scope === 'followed' ? t("Follow members to see what they share here.") : scope === 'friends' ? t("Activity from mutually accepted friends will appear here.") : t("New community activity will appear here.")}</p><Link href={scope === "circle" || scope === "friends" ? "/connections" : "/people"} className="mt-5 inline-flex min-h-11 items-center rounded-full bg-velora-warm px-5 py-3 font-semibold text-velora-paper">{t(scope === "circle" || scope === "friends" ? "Your connections" : "Meet people")}</Link></div>
          : <div className="space-y-5">{items.map((item) => { const details = typeDetails[item.type]; const Icon = details.icon; return (
            <article id={`feed-${item.id}`} key={item.id} className="overflow-hidden rounded-2xl border border-ink/10 bg-velora-surface shadow-xl shadow-black/10">
              <div className="flex items-center gap-3 p-5">{item.actor.id ? <Link href={`/profile/${item.actor.id}`}><Avatar item={item} /></Link> : <Avatar item={item} />}<div className="min-w-0 flex-1"><div className="flex items-center gap-1.5">{item.actor.id ? <Link href={`/profile/${item.actor.id}`} className="truncate font-semibold text-ink hover:text-velora-accent">{item.actor.displayName}</Link> : <span className="font-semibold text-ink">{item.actor.displayName}</span>}{item.actor.verified && <BadgeCheck className="h-4 w-4 text-velora-success" aria-label={t("Verified member")} />}</div><div className={`mt-1 flex items-center gap-1.5 text-xs ${details.color}`}><Icon className="h-3.5 w-3.5" />{t(details.label)}<span className="text-velora-textMuted">·</span><time className="text-velora-textSecondary" dateTime={item.occurredAt}>{relativeTime(item.occurredAt)}</time></div></div></div>
              {scope === "for_you" && item.why && <p className="mx-5 mb-2 inline-flex items-center rounded-full border border-velora-accent/20 px-3 py-1.5 text-xs font-semibold text-velora-accent">
                {t("Why you're seeing this")}: {t(item.why)}
              </p>}
              {item.mediaUrl && <Link href={item.href} className="relative block aspect-[16/10] bg-black"><Image unoptimized src={mediaPreviewUrl(item.mediaUrl, 1080)} alt={t(item.title)} fill sizes="(max-width: 768px) 100vw, 768px" className="object-cover" />{item.type === "VIDEO" && <span className="absolute inset-0 flex items-center justify-center"><span className="flex h-16 w-16 items-center justify-center rounded-full bg-black/65 text-white backdrop-blur"><Play className="h-7 w-7 fill-current" /></span></span>}</Link>}
              <Link href={item.href} className="block p-5 pt-4 hover:bg-ink/[0.02]"><div className="flex items-start justify-between gap-4"><h2 className="text-xl font-semibold text-ink">{t(item.title)}</h2>{item.category && <span className="shrink-0 rounded-full border border-ink/10 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-ink">{item.category}</span>}</div>{item.body && <p className="mt-2 line-clamp-3 text-sm leading-6 text-ink">{t(item.body)}</p>}</Link>
              {item.type !== "PROFILE" && item.type !== "EVENT" && item.type !== "ROOM" && <FeedInteractions initialSummary={item.reactionSummary} feedId={item.id} targetType={item.type === "IMAGE" || item.type === "VIDEO" ? "MEDIA" : item.type} targetId={item.id.split(":")[1]} />}
              <FeedCardActions type={item.type} href={item.href} actorId={item.actor.id} selfId={profile?.id} targetId={item.id.split(":")[1]} />
            </article>
          ); })}</div>}
      </div>
    </main>
  );
}
