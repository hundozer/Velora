"use client";
import { useEffect, useState } from "react";
import { useTranslation } from "@/context/LanguageContext";
import { winterPhase, WINTER_START, WINTER_TRANSITION, WINTER_END } from "@/lib/winterSeason.mjs";

type Phase = "holiday" | "winter" | null;
function useWinterPhase() {
  // Start hidden so static CDN HTML and hydration always agree.
  const [phase, setPhase] = useState<Phase>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    function sync() {
      clearTimeout(timer);
      const now = Date.now();
      setPhase(winterPhase(now) as Phase);
      const boundary = [WINTER_START, WINTER_TRANSITION, WINTER_END].find(value => value > now);
      if (boundary !== undefined) timer = setTimeout(sync, Math.min(boundary - now + 50, 2147483647));
    }
    sync();
    window.addEventListener("pageshow", sync);
    document.addEventListener("visibilitychange", sync);
    return () => { clearTimeout(timer); window.removeEventListener("pageshow", sync); document.removeEventListener("visibilitychange", sync); };
  }, []);
  return phase;
}

function WinterArtwork({ holiday }: {holiday: boolean}) {
  return <svg viewBox="0 0 280 160" fill="none" aria-hidden="true" focusable="false" className="h-auto w-full max-w-[240px]">
    <path d="M22 135H258M70 135V46Q70 20 96 20H184Q210 20 210 46V135M140 20V135M70 81H210" stroke="currentColor" strokeOpacity=".35" strokeWidth="1.5"/>
    <path d="M88 115l18-30 18 30M94 105h24M155 121l19-43 23 43M163 105h25" stroke="rgb(var(--accent))" strokeOpacity=".7" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/>
    <path d="M90 42h1m28 13h1m43-14h1m32 18h1m-83 13h1m70-4h1" stroke="rgb(var(--accent))" strokeWidth="3" strokeLinecap="round"/>
    <rect x="123" y="106" width="17" height="29" rx="1" fill="rgb(var(--ink))" fillOpacity=".85"/>
    <path d="M131.5 104c-9-6-4-16 0-23 4 7 9 17 0 23Z" fill="rgb(var(--warm))"/>
    {holiday && <><path d="M221 135Q239 107 249 78M235 109l-20-10m23 2 17-11m-21 26 23-5m-13-19-9-16" stroke="rgb(var(--accent))" strokeWidth="1.7" strokeLinecap="round"/><circle cx="245" cy="106" r="2.5" fill="rgb(var(--ink))"/><circle cx="231" cy="97" r="2.5" fill="rgb(var(--ink))"/></>}
  </svg>;
}

export function WinterSeason({ compact = false }: {compact?: boolean}) {
  const phase = useWinterPhase();
  const { language } = useTranslation();
  if (!phase) return null;
  const cs = language === "cs";
  const label = phase === "holiday" ? (cs ? "Prosinec na Intimu" : "December on Intimo") : (cs ? "Zima na Intimu" : "Winter on Intimo");
  return <section aria-label={label} data-intimo-season={phase} className={`intimo-grain my-5 grid items-center gap-3 border border-velora-line bg-velora-night text-velora-ink ${compact ? "px-5 py-5 sm:grid-cols-[minmax(0,1fr)_160px]" : "px-6 py-7 sm:grid-cols-[minmax(0,1fr)_240px] sm:px-10"}`}>
    <div><p className="text-[11px] font-semibold uppercase tracking-[.2em] text-velora-muted">{label}</p>
    <h2 className={`mt-3 font-display leading-tight ${compact ? "text-3xl" : "text-4xl sm:text-5xl"}`}>{cs ? "Delší večery." : "Longer nights."} <em>{cs ? "Lepší chemie." : "Better chemistry."}</em></h2>
    <p className="mt-2 text-sm leading-6 text-velora-ink2">{cs ? "Venku je zima. Uvnitř to může jiskřit." : "Cold outside. A little chemistry inside."}</p></div>
    <div className="mx-auto w-full max-w-[160px] sm:max-w-none"><WinterArtwork holiday={phase === "holiday"}/></div>
  </section>;
}

export function WinterNavOrnament() {
  const phase = useWinterPhase();
  if (phase !== "holiday") return null;
  return <svg aria-hidden="true" focusable="false" viewBox="0 0 30 28" className="pointer-events-none hidden h-7 w-8 shrink-0 text-velora-accent xl:block" fill="none"><path d="M4 23Q18 14 26 3M12 17 5 9m11 5 11-2M20 9l-3-7M9 19l10 3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/></svg>;
}
