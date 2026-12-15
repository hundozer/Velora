'use client';
import React from 'react';
import { X } from 'lucide-react';
import { SAVED_NOTES } from '@/lib/admin/workspace.mjs';

const storageKey = (kind: string) => `intimo-admin-notes:${kind}`;
function readOwn(kind: string): string[] {
  try { const value = JSON.parse(window.localStorage.getItem(storageKey(kind)) || '[]'); return Array.isArray(value) ? value.filter((note): note is string => typeof note === 'string').slice(0, 12) : []; } catch { return []; }
}

/**
 * One-click review notes: the built-in ones for this kind, plus notes this admin saved in this
 * browser. Picking one fills the note field; it can still be edited before deciding.
 */
export function AdminSavedNotes({ kind, current, onPick }: { kind: string; current: string; onPick: (note: string) => void }) {
  const [own, setOwn] = React.useState<string[]>([]);
  React.useEffect(() => { setOwn(readOwn(kind)); }, [kind]);
  const builtIn: string[] = (SAVED_NOTES as Record<string, string[]>)[kind] || [];
  const text = current.trim();
  const canSave = text.length >= 10 && !own.includes(text) && !builtIn.includes(text);
  const store = (next: string[]) => { setOwn(next); try { window.localStorage.setItem(storageKey(kind), JSON.stringify(next)); } catch { /* private mode: keep for this session only */ } };
  if (!builtIn.length && !own.length && !canSave) return null;
  return <div className="space-y-2">
    <p className="text-xs font-semibold text-velora-muted">Saved notes</p>
    <ul className="flex min-w-0 flex-wrap gap-2">
      {builtIn.map(note => <li key={note} className="max-w-full"><button type="button" title={note} onClick={() => onPick(note)} className="block max-w-full truncate rounded-full border border-velora-line px-3 py-1 text-left text-xs text-velora-ink2 hover:border-velora-accent hover:text-velora-ink">{note}</button></li>)}
      {own.map(note => <li key={note} className="flex max-w-full items-center rounded-full border border-velora-accent/50 text-xs"><button type="button" title={note} onClick={() => onPick(note)} className="min-w-0 truncate py-1 pl-3 pr-1 text-left text-velora-ink">{note}</button><button type="button" aria-label="Forget this saved note" onClick={() => store(own.filter(entry => entry !== note))} className="rounded-full p-1 pr-2 text-velora-muted hover:text-velora-danger"><X aria-hidden className="h-3 w-3"/></button></li>)}
    </ul>
    {canSave && <button type="button" onClick={() => store([text, ...own].slice(0, 12))} className="text-xs text-velora-accent underline underline-offset-4">Save this note for next time</button>}
  </div>;
}

/** Ctrl/⌘+Enter in a note field runs the main decision. */
export function submitOnModEnter(run: () => void) {
  return (event: React.KeyboardEvent) => { if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); run(); } };
}
