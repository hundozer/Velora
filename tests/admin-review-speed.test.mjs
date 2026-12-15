import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
import { SAVED_NOTES, SHORTCUTS, shortcutAction, stepSelection, nextAfterDecision, sources } from '../src/lib/admin/workspace.mjs';

const require = createRequire(import.meta.url);
const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
function load(path, mocks) {
  const code = ts.transpileModule(read(path), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  new Function('require', 'module', 'exports', code)((name) => (name in mocks ? mocks[name] : require(name)), module, module.exports);
  return module.exports;
}

test('keyboard shortcuts move through the list, never past its ends, and ignore modified keys', () => {
  assert.deepEqual(shortcutAction({ key: 'j' }), { action: 'next' });
  assert.deepEqual(shortcutAction({ key: '3' }), { action: 'tab', index: 2 });
  assert.equal(shortcutAction({ key: 'j', metaKey: true }), null);
  assert.equal(shortcutAction({ key: 'a' }), null, 'no single-key decisions');
  const keys = ['a', 'b', 'c'];
  assert.equal(stepSelection(keys, null, 1), 'a');
  assert.equal(stepSelection(keys, 'a', 1), 'b');
  assert.equal(stepSelection(keys, 'c', 1), 'c');
  assert.equal(stepSelection(keys, 'a', -1), 'a');
  assert.equal(stepSelection([], 'a', 1), null);
  assert.ok(SHORTCUTS.every((s) => s.label));
});

test('after a decision the next item opens in its place, or the last one when it was at the end', () => {
  assert.equal(nextAfterDecision(['b', 'c'], 0), 'b');
  assert.equal(nextAfterDecision(['a', 'b'], 2), 'b');
  assert.equal(nextAfterDecision([], 0), null);
  assert.equal(nextAfterDecision(['a'], null), null);
});

test('every inbox kind has ready-made notes long enough to pass the 10-character rule', () => {
  for (const { kind } of sources) {
    assert.ok(SAVED_NOTES[kind]?.length, `${kind} has saved notes`);
    for (const note of SAVED_NOTES[kind]) assert.ok(note.length >= 10 && note.length < 300, note);
  }
});

test('risky decisions never run from the keyboard; batch approval needs every photo seen', () => {
  const desk = read('src/components/admin/AdminQueueItemDesk.tsx');
  assert.match(desk, /const shortcutAllowed = \['plan', 'scene'\]\.includes\(item\.kind\)/, 'no shortcut for invitations, privacy or copyright');
  const inbox = read('src/components/admin/AdminWorkInbox.tsx');
  assert.match(inbox, /if \(typing && event\.key !== 'Escape'\) return;/, 'shortcuts never fire while typing');
  assert.match(inbox, /disabled=\{saving \|\| !valid \|\| !reveal \|\| !allViewed \|\| !photos\.every\(photoReady\)\} onClick=\{approveAll\}/);
  assert.match(inbox, /entry\.kind === 'photo' && entry\.ownerId === item\.ownerId/, 'a batch is one member\'s photos only');
  assert.match(inbox, /reason: note, confirmation: 'CONFIRM APPROVED'/, 'each photo in a batch keeps its own audited decision');
  assert.match(inbox, /ref=\{primaryRef\}/);
  assert.doesNotMatch(inbox.slice(inbox.indexOf('function MediaReportDesk')), /REMOVED'[^\n]*primaryRef/, 'remove/reject never sits behind the shortcut');
});

function fakeDb({ counts = {}, oldest = {}, fail = [] } = {}) {
  return { from(table) {
    const call = { table, head: false, filters: [] };
    const q = new Proxy({}, { get(_, key) {
      if (key === 'then') return (resolve) => {
        if (fail.includes(table)) return resolve({ data: null, count: null, error: { message: 'down' } });
        if (call.head) return resolve({ count: (call.filters.some(([k]) => k === 'lt') ? counts[`${table}:overdue`] : counts[table]) ?? 0, error: null });
        return resolve({ data: oldest[table] ? [{ created_at: oldest[table], submitted_at: oldest[table], requested_at: oldest[table] }] : [], error: null });
      };
      if (key === 'select') return (_cols, options) => { call.head = Boolean(options?.head); return q; };
      return (...args) => { call.filters.push([key, ...args]); return q; };
    } });
    return q;
  } };
}

test('the morning summary counts every queue, flags overdue work and survives a failing table', async () => {
  const sent = [];
  const digest = load('src/lib/notifications/adminDigest.ts', {
    './resendClient': { ResendClient: { sendEmail: async (mail) => { sent.push(mail); return { delivered: true }; } } },
    './adminAlert': load('src/lib/notifications/adminAlert.ts', { './resendClient': {}, '@/lib/supabase/server': { getServerSupabase: () => null }, '@/lib/security/rateLimiter': {} }),
  });
  const now = new Date('2026-12-13T05:40:00Z');
  const db = fakeDb({ counts: { media_objects: 4, 'media_objects:overdue': 1, profiles: 3 }, oldest: { media_objects: '2026-12-12T03:40:00Z' }, fail: ['copyright_notices'] });
  const gathered = await digest.gatherDigest(db, now);
  const photos = gathered.queues.find((q) => q.id === 'photos');
  assert.deepEqual([photos.waiting, photos.overdue, photos.oldestHours], [4, 1, 26]);
  assert.equal(gathered.queues.find((q) => q.id === 'copyright').waiting, null, 'a failing table shows as unreadable, not zero');
  assert.equal(gathered.lastDay.newMembers, 3);
  const { subject, html } = digest.renderAdminDigest(gathered);
  assert.match(subject, /Morning summary · \d+ waiting, \d+ overdue/);
  assert.match(html, /Photos &amp; videos|Photos & videos/);
  assert.match(html, /1 overdue · oldest 26 h/);
  assert.match(html, /couldn&#39;t be read|couldn't be read/);
  assert.match(html, /intimo-logo-dark@3x\.png/);
  const empty = digest.renderAdminDigest({ generatedAt: now.toISOString(), queues: [], lastDay: { newMembers: 0, reports: 0, decisions: 0, left: 0 } });
  assert.match(empty.subject, /all clear/);
  const result = await digest.sendAdminDigest(db, now);
  assert.equal(result.sent, true);
  assert.equal(sent.length, 1);
});

test('the digest runs daily behind the cron secret', async () => {
  const vercel = JSON.parse(read('vercel.json'));
  assert.ok(vercel.crons.some((cron) => cron.path === '/api/cron/admin-digest' && /^\d+ \d+ \* \* \*$/.test(cron.schedule)));
  const route = load('src/app/api/cron/admin-digest/route.ts', { '@/lib/supabase/server': { getServerSupabase: () => ({}) }, '@/lib/notifications/adminDigest': { sendAdminDigest: async () => ({ sent: true }) } });
  const saved = process.env.CRON_SECRET; process.env.CRON_SECRET = 'secret';
  try {
    assert.equal((await route.GET({ headers: new Headers() })).status, 401);
    assert.equal((await route.GET({ headers: new Headers({ authorization: 'Bearer wrong' }) })).status, 401);
    assert.equal((await route.GET({ headers: new Headers({ authorization: 'Bearer secret' }) })).status, 200);
  } finally { if (saved === undefined) delete process.env.CRON_SECRET; else process.env.CRON_SECRET = saved; }
});
