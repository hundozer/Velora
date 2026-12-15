import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
test("both selfie workflows notify after review persistence", () => {
  for (const [path, kind] of [["age-check", "age"], ["verification", "identity"]]) {
    const source = read("src/app/api/" + path + "/route.ts");
    assert.ok(source.indexOf('notifyAdminReview("' + kind + '")') > source.indexOf('from("verification_reviews").insert'));
  }
});
test("photo and album alerts exclude self-approved or specialized content", () => {
  assert.match(read("src/app/api/media/[id]/complete/route.ts"), /if \(!adminPhoto .*"AGE_CHECK", "MESSAGE", "STORY".*notifyAdminReview\("photo"\)/);
  assert.match(read("src/app/api/albums/[id]/media/route.ts"), /if \(!adminSelfApproved && uniqueIds.length > 0\) await notifyAdminReview\("album"\)/);
});
test("alerts use server mailer and fixed authenticated queue links", () => {
  const source = read("src/lib/notifications/adminReviewAlerts.ts");
  assert.match(source, /ResendClient\.sendEmail/);
  assert.match(source, /registration@intimo\.live/);
  assert.match(source, /\/admin\/verification/);
  assert.match(source, /\/admin\/content/);
  assert.match(source, /catch \{/);
});
