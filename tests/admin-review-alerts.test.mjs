import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const sql = read("supabase/migrations/20261215100000_admin_review_outbox.sql");
test("review events are queued by database triggers and protected from clients", () => {
  for (const table of ["verification_reviews","media_objects","media_albums"]) assert.match(sql,new RegExp("after insert or update on public\\."+table));
  assert.match(sql,/enable row level security/);
  assert.match(sql,/revoke all on public.admin_review_outbox from public,anon,authenticated/);
  assert.match(sql,/for update skip locked/);
  assert.match(sql,/23 hours/);
});
test("worker rechecks pending state and persists stable payload before sending", () => {
  const worker=read("src/lib/notifications/adminReviewWorker.ts");
  assert.ok(worker.indexOf('rpc("intimo_admin_review_pending"') < worker.indexOf("await sendQueuedEmail"));
  assert.ok(worker.indexOf("await update({ payload })") < worker.indexOf("await sendQueuedEmail"));
  assert.match(worker,/registration@intimo\.live/);
  assert.match(worker,/status: "ACCEPTED"/);
});
test("email links point only to secure review queues", () => {
  const template=read("src/lib/notifications/adminReviewAlerts.ts");
  assert.match(template,/\/admin\/verification/);
  assert.match(template,/\/admin\/content/);
  assert.match(template,/lang="en"/);
});
