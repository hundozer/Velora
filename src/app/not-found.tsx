import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { serverLang } from "@/lib/i18n/server";

const copy = {
  en: {
    label: "404 / Page not found",
    title: "A little lost?",
    turn: "It happens.",
    description: "This page may have moved, disappeared or the link may be out of date. There’s still plenty to discover.",
    home: "Back to Intimo",
    footer: "Boundaries first. Then chemistry.",
  },
  cs: {
    label: "404 / Stránka nenalezena",
    title: "Trochu mimo cestu?",
    turn: "To se stává.",
    description: "Stránka se možná přesunula, už neexistuje nebo odkaz není aktuální. Pořád je co objevovat.",
    home: "Zpět na Intimo",
    footer: "Hranice první. Pak chemie.",
  },
} as const;

export default function NotFound() {
  const c = copy[serverLang() === "cs" ? "cs" : "en"];
  return (
    <section aria-labelledby="not-found-title" className="mx-auto flex min-h-[65dvh] w-full max-w-5xl flex-col items-center justify-center px-5 py-16 text-center sm:px-8 sm:py-24">
      <Logo className="mb-12 h-8 w-auto text-velora-ink sm:h-10" />
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-velora-muted">{c.label}</p>
      <h1 id="not-found-title" className="mt-6 font-display text-[clamp(3rem,8vw,6.5rem)] font-normal leading-[0.98] text-velora-ink">
        {c.title}<br/><em>{c.turn}</em>
      </h1>
      <p className="mt-6 max-w-md text-base leading-7 text-velora-ink2">{c.description}</p>
      <Link href="/" className="mt-8 inline-flex min-h-12 max-w-full items-center justify-center gap-3 rounded-full bg-velora-warm px-7 py-3 text-sm font-semibold text-velora-paper transition-colors hover:bg-velora-warmHover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-velora-accent">
        {c.home}<ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true"/>
      </Link>
      <p className="mt-12 border-t border-velora-line pt-5 text-xs text-velora-muted">{c.footer}</p>
    </section>
  );
}
