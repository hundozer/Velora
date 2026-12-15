import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import ts from 'typescript';
import { sources, groups, inGroup, normalizeWork, sortWork, TARGET_HOURS } from '../src/lib/admin/workspace.mjs';

const require = createRequire(import.meta.url);
const read = (file) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
function load(path, mocks) {
  const code = ts.transpileModule(read(path), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const module = { exports: {} };
  new Function('require', 'module', 'exports', code)((name) => (name in mocks ? mocks[name] : require(name)), module, module.exports);
  return module.exports;
}
const ID = '12345678-1234-4123-8123-123456789012';
const NOW = Date.parse('2026-12-13T12:00:00Z');
const hoursAgo = (h) => new Date(NOW - h * 3_600_000).toISOString();

test('every admin queue feeds the one inbox, and every kind belongs to a tab', () => {
  assert.deepEqual(sources.map((s) => s.kind), ['report', 'album', 'photo', 'verification', 'scene', 'plan', 'invitation', 'privacy', 'copyright']);
  for (const source of sources) {
    assert.ok(groups.some((group) => group.kinds?.includes(source.kind)), `${source.kind} has a tab`);
    assert.ok(source.permission.includes(':'), `${source.kind} is permission-gated`);
  }
  assert.equal(inGroup('all', 'copyright'), true);
  assert.equal(inGroup('community', 'plan'), true);
  assert.equal(inGroup('community', 'photo'), false);
  assert.equal(inGroup('requests', 'privacy'), true);
});

test('only items still waiting enter the inbox, for each new kind', () => {
  assert.deepEqual(normalizeWork('scene', [{ id: 'a', status: 'PENDING_REVIEW', created_at: hoursAgo(1) }, { id: 'b', status: 'PUBLISHED' }], NOW).map((i) => i.id), ['a']);
  assert.deepEqual(normalizeWork('plan', [{ id: 'a', moderation_status: 'PENDING_REVIEW', author_id: 'm', created_at: hoursAgo(1) }, { id: 'b', moderation_status: 'APPROVED' }], NOW).map((i) => [i.id, i.ownerId]), [['a', 'm']]);
  assert.deepEqual(normalizeWork('invitation', [{ id: 'a', status: 'PENDING', createdAt: hoursAgo(1) }], NOW).map((i) => i.createdAt), [hoursAgo(1)]);
  assert.deepEqual(normalizeWork('privacy', [{ id: 'a', status: 'OPEN', profile_id: 'm', requested_at: hoursAgo(1) }, { id: 'b', status: 'COMPLETED' }, { id: 'c', status: 'REJECTED_WITH_REASON' }], NOW).map((i) => i.id), ['a']);
  assert.deepEqual(normalizeWork('copyright', ['OPEN', 'UNDER_REVIEW', 'COUNTER_NOTICE', 'ACTIONED', 'REJECTED', 'RESOLVED'].map((status, i) => ({ id: String(i), status, created_at: hoursAgo(1) })), NOW).map((i) => i.id), ['0', '1', '2']);
});

test('items past their target are overdue and rise above fresh work, but never count as urgent', () => {
  const late = normalizeWork('plan', [{ id: 'late', moderation_status: 'PENDING_REVIEW', created_at: hoursAgo(TARGET_HOURS.plan + 1) }], NOW);
  const latePhoto = normalizeWork('photo', [{ id: 'late-photo', moderation_status: 'PENDING_REVIEW', upload_status: 'AVAILABLE', created_at: hoursAgo(TARGET_HOURS.plan + 30) }], NOW);
  const dueSoon = normalizeWork('privacy', [{ id: 'due', status: 'OPEN', requested_at: hoursAgo(2), due_at: new Date(NOW - 60_000).toISOString() }], NOW);
  assert.equal(late[0].overdue, true);
  assert.equal(late[0].urgent, false, 'urgent gates the critical-case permission and stays for reports');
  assert.equal(dueSoon[0].overdue, true, 'privacy requests use their legal due date');
  assert.ok(late[0].dueAt);
  const urgent = normalizeWork('report', [{ id: 'urgent', status: 'OPEN', reason: 'SUSPECTED_MINOR', created_at: hoursAgo(0) }], NOW);
  const calm = normalizeWork('scene', [{ id: 'calm', status: 'PENDING_REVIEW', created_at: hoursAgo(100) }], NOW);
  calm[0].overdue = false;
  assert.deepEqual(sortWork([...calm, ...late, ...urgent]).map((i) => i.id), ['urgent', 'late', 'calm']);
  assert.ok(latePhoto[0].overdue, 'photos past 12 h are overdue too');
});

function fakeDb(results) {
  const calls = [];
  const db = { from(table) {
    const call = { table, filters: [] }; calls.push(call);
    const q = new Proxy({}, { get(_, key) {
      if (key === 'then') return (resolve) => resolve(results[`${table}:${call.op || 'select'}`] ?? { data: null, error: null });
      if (['update', 'insert'].includes(key)) return (values) => { call.op = key; call.values = values; return q; };
      if (key === 'select') return (columns) => { call.columns = call.columns || columns; return q; };
      return (...args) => { call.filters.push([key, ...args]); return q; };
    } });
    return q;
  } };
  return { db, calls };
}
const admin = (allowed = true) => ({ '@/lib/auth/adminApi': { requireAdminPermission: async (_req, permission) => (allowed ? { actor: { profileId: 'admin', userId: 'admin', role: 'TRUST_AND_SAFETY_ADMIN', permission } } : { response: new Response(null, { status: 403 }) }), requestSecurityMetadata: () => ({}) } });
const patch = (body) => ({ json: async () => body, headers: new Headers() });

test('copyright notices: open ones are listed, decisions need a reason, are race-safe and audited', async () => {
  const { db, calls } = fakeDb({
    'copyright_notices:select': { data: { id: ID, status: 'OPEN', action: null, resolution: null }, error: null },
    'copyright_notices:update': { data: { id: ID, status: 'ACTIONED' }, error: null },
    'admin_action_events:insert': { error: null },
  });
  const route = load('src/app/api/admin/copyright/route.ts', { ...admin(), '@/lib/supabase/server': { getServerSupabase: () => db } });
  assert.equal((await route.PATCH(patch({ id: ID, status: 'ACTIONED', reason: 'short' }))).status, 400);
  assert.equal((await route.PATCH(patch({ id: ID, status: 'DELETED', reason: 'Removed the infringing photo.' }))).status, 400);
  const ok = await route.PATCH(patch({ id: ID, status: 'ACTIONED', reason: 'Removed the infringing photo.' }));
  assert.equal(ok.status, 200);
  const update = calls.find((c) => c.table === 'copyright_notices' && c.op === 'update');
  assert.equal(update.values.status, 'ACTIONED');
  assert.equal(update.values.resolution, 'Removed the infringing photo.');
  assert.ok(update.filters.some(([key, column, value]) => key === 'eq' && column === 'status' && value === 'OPEN'), 'only replaces the status it read');
  const audit = calls.find((c) => c.table === 'admin_action_events');
  assert.equal(audit.values.action, 'COPYRIGHT_NOTICE_DECISION');
  assert.equal(audit.values.actor_profile_id, 'admin');
  const denied = load('src/app/api/admin/copyright/route.ts', { ...admin(false), '@/lib/supabase/server': { getServerSupabase: () => db } });
  assert.equal((await denied.GET({ headers: new Headers() })).status, 403);
  assert.match(read('src/app/api/admin/copyright/route.ts'), /requireAdminPermission\(req, "moderation:decide"\)/);
});

test('a first plan can be approved: it only clears review, sends nothing and is audited', async () => {
  const { db, calls } = fakeDb({ 'dating_ads:update': { data: { id: ID }, error: null } });
  const audits = [];
  const route = load('src/app/api/admin/plans/route.ts', { ...admin(), '@/lib/supabase/server': { getServerSupabase: () => db }, '@/lib/auth/durableAudit': { appendDurableAudit: async (_db, entry) => { audits.push(entry); return true; } }, '@/lib/plans.mjs': { planCategoryLabel: (c) => c } });
  const response = await route.PATCH(patch({ id: ID, decision: 'APPROVED' }));
  assert.equal(response.status, 200);
  const update = calls.find((c) => c.op === 'update');
  assert.deepEqual(update.values, { moderation_status: 'APPROVED' });
  assert.ok(update.filters.some(([, column, value]) => column === 'moderation_status' && value === 'PENDING_REVIEW'));
  assert.equal(calls.some((c) => c.table === 'notifications'), false, 'the author is not notified of an approval');
  assert.equal(audits[0].action, 'PLAN_APPROVE');
});

test('the member page loads each section separately, by permission, without photos or report text', async () => {
  const source = read('src/app/api/admin/users/[id]/route.ts');
  const detail = source.slice(source.indexOf('async function memberDetail'), source.indexOf('export async function PATCH'));
  assert.match(detail, /rows\(can\("content:view"\)/);
  assert.match(detail, /rows\(can\("moderation:view"\)/);
  assert.match(detail, /rows\(can\("privacy:view"\)/);
  assert.match(detail, /rows\(can\("users:view_sensitive"\)/, 'invitation history needs sensitive access');
  assert.doesNotMatch(detail, /object_key|description|complaint|challenge_code|provider_reference|recipient_sha256/, 'no storage keys, report text, codes or selfie references');
  assert.match(source, /searchParams\.get\("detail"\) === "1"/);
  const center = read('src/components/admin/AdminCommandCenter.tsx');
  assert.match(center, /\/\^\\\/admin\\\/users\\\/\(\[0-9a-f-\]\{36\}\)\\\/\?\$\/i/, '/admin/users/<id> opens the member page');
  assert.match(read('src/components/admin/AdminMemberContext.tsx'), /href=\{`\/admin\/users\/\$\{id\}`\}/);
  assert.match(read('src/lib/notifications/registrationAlert.ts'), /path: `\/admin\/users\/\$\{encodeURIComponent\(member\.profileId\)\}`/, 'the sign-up email opens the member page');
});
