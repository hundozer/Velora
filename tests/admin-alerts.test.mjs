import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";
import ts from "typescript";

const require = createRequire(import.meta.url);
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

function load({ env = {}, sent = [], gate = () => true, db = null } = {}) {
  const code = ts.transpileModule(read("src/lib/notifications/adminAlert.ts"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const mocks = {
    "./resendClient": { ResendClient: { sendEmail: async (payload) => { sent.push(payload); return { delivered: true, provider: "RESEND_API" }; } } },
    "@/lib/supabase/server": { getServerSupabase: () => db },
    "@/lib/security/rateLimiter": { checkRateLimit: async (key) => ({ allowed: gate(key) }) },
  };
  const saved = { ...process.env };
  Object.assign(process.env, env);
  const module = { exports: {} };
  try { new Function("require", "module", "exports", "process", code)((n) => (n in mocks ? mocks[n] : require(n)), module, module.exports, process); }
  finally { for (const key of Object.keys(env)) { if (key in saved) process.env[key] = saved[key]; else delete process.env[key]; } }
  return module.exports;
}

test("every admin alert kind renders the branded layout with a deep link into Admin", () => {
  const { renderAdminAlert, ADMIN_ALERT_KINDS } = load();
  for (const kind of ADMIN_ALERT_KINDS) {
    const { subject, html } = renderAdminAlert({ kind, facts: [["Member", "Lena"]], at: "2026-12-13T10:00:00Z", waiting: 3 });
    assert.match(subject, /^(⚠ )?Intimo · /, kind);
    assert.match(html, /intimo-logo-dark@3x\.png/, `${kind} uses the brand logo file`);
    assert.match(html, /#191C20/, "graphite ground");
    assert.match(html, /background:#E0704F/, "Ember is the one warm moment: the main action");
    assert.match(html, /href="https:\/\/intimo\.live\/admin/, `${kind} links into Admin`);
    assert.match(html, /3 waiting in this queue/);
    assert.match(html, /Prague time/);
  }
});

test("facts are escaped and unsafe paths fall back to the Admin home", () => {
  const { renderAdminAlert } = load();
  const { html, subject } = renderAdminAlert({ kind: "ALBUM", facts: [["Album", "<script>alert(1)</script>"], ["Empty", ""]], path: "https://evil.example/admin", subjectDetail: "x".repeat(200) });
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /evil\.example/);
  assert.doesNotMatch(html, />Empty</, "empty facts are dropped");
  assert.ok(subject.length < 100, "subject detail is trimmed");
});

test("alerts go to ADMIN_ALERT_EMAIL, can be switched off or muted per kind, and fold bursts", async () => {
  const sent = [];
  const used = new Set();
  const alerts = load({ sent, gate: (key) => (used.has(key) ? false : (used.add(key), true)), env: { ADMIN_ALERT_EMAIL: "team@example.test", ADMIN_ALERT_MUTE: "plan, scene" } });
  assert.equal(alerts.ADMIN_ALERT_TO, "team@example.test");
  assert.equal(await alerts.notifyAdmins({ kind: "PHOTO", throttleKey: "member-1" }), true);
  assert.equal(await alerts.notifyAdmins({ kind: "PHOTO", throttleKey: "member-1" }), false, "second photo in 15 minutes is folded");
  assert.equal(await alerts.notifyAdmins({ kind: "PHOTO", throttleKey: "member-2" }), true);
  assert.equal(await alerts.notifyAdmins({ kind: "PLAN" }), false, "muted kind");
  assert.equal(await alerts.notifyAdmins({ kind: "SCENE" }), false, "muted kind, case-insensitive");
  assert.equal(await alerts.notifyAdmins({ kind: "REPORT" }), true, "unthrottled kinds always send");
  assert.equal(sent.length, 3);
  assert.ok(sent.every((mail) => mail.to === "team@example.test"));
  const off = load({ sent: [], env: { ADMIN_ALERT_EMAIL: "off" } });
  assert.equal(await off.notifyAdmins({ kind: "REPORT" }), false);
});

test("a failing provider or database never throws into the member's request", async () => {
  const code = load({ db: { from() { throw new Error("db down"); } } });
  assert.equal(await code.notifyAdmins({ kind: "PHOTO", memberId: "m", throttleKey: "m" }), true, "lookups fail soft and the email still goes");
  const throwing = ts.transpileModule(read("src/lib/notifications/adminAlert.ts"), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const module = { exports: {} };
  new Function("require", "module", "exports", throwing)((n) => n === "./resendClient" ? { ResendClient: { sendEmail: async () => { throw new Error("provider down"); } } } : n === "@/lib/supabase/server" ? { getServerSupabase: () => null } : n === "@/lib/security/rateLimiter" ? { checkRateLimit: async () => ({ allowed: true }) } : require(n), module, module.exports);
  assert.equal(await module.exports.notifyAdmins({ kind: "REPORT" }), false, "provider failure resolves to false");
});

test("routes alert after the item is saved, and alerts stay free of sensitive content", () => {
  const wiring = {
    "src/app/api/media/[id]/complete/route.ts": [/if \(!audited\) return[\s\S]*notifyAdmins\(\{ kind: video \? "VIDEO" : "PHOTO"/, /!adminPhoto && !\["MESSAGE", "AGE_CHECK"\]/],
    "src/app/api/media/[id]/route.ts": [/if \(!audited\) return[\s\S]*notifyAdmins\(\{ kind: "PHOTO"/],
    "src/app/api/albums/[id]/media/route.ts": [/if \(!adminSelfApproved && uniqueIds\.length > 0\) await notifyAdmins\(\{ kind: "ALBUM"/],
    "src/app/api/albums/[id]/route.ts": [/if \(data\.moderation_status === "PENDING_REVIEW"\) await notifyAdmins\(\{ kind: "ALBUM"/],
    "src/app/api/age-check/route.ts": [/notifyAdmins\(\{ kind: "AGE_CHECK"/],
    "src/app/api/verification/route.ts": [/notifyAdmins\(\{ kind: "IDENTITY_CHECK"/],
    "src/app/api/scene/route.ts": [/notifyAdmins\(\{ kind: "SCENE"/],
    "src/app/api/dating-ads/route.ts": [/if \(moderationStatus === "PENDING_REVIEW"\) await notifyAdmins\(\{ kind: "PLAN"/],
    "src/app/api/reports/route.ts": [/else await notifyAdmins\(\{ kind: "REPORT"/],
    "src/app/api/reports/[id]/appeal/route.ts": [/notifyAdmins\(\{ kind: "APPEAL"/],
    "src/app/api/copyright/route.ts": [/notifyAdmins\(\{ kind: "COPYRIGHT"/],
    "src/app/api/beta-feedback/route.ts": [/notifyAdmins\(\{kind:"BETA_FEEDBACK"/],
  };
  for (const [file, patterns] of Object.entries(wiring)) {
    const source = read(file);
    for (const pattern of patterns) assert.match(source, pattern, file);
    const call = source.slice(source.indexOf("notifyAdmins({"));
    const line = call.slice(0, call.indexOf("\n"));
    assert.doesNotMatch(line, /description|complaint|email|answers|object_key|challenge_code|birth/i, `${file} keeps the alert free of personal content`);
  }
});
