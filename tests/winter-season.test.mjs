import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { winterPhase, WINTER_START, WINTER_TRANSITION, WINTER_END } from "../src/lib/winterSeason.mjs";
test("winter decoration starts and ends at Prague midnight, with Christmas-to-winter transition", () => {
  assert.equal(winterPhase(WINTER_START-1),null);
  assert.equal(winterPhase(WINTER_START),"holiday");
  assert.equal(winterPhase(WINTER_TRANSITION-1),"holiday");
  assert.equal(winterPhase(WINTER_TRANSITION),"winter");
  assert.equal(winterPhase(WINTER_END-1),"winter");
  assert.equal(winterPhase(WINTER_END),null);
  assert.equal(winterPhase(NaN),null);
  assert.equal(new Date(WINTER_END).toISOString(),"2027-01-06T23:00:00.000Z");
});
test("seasonal components are presentation only, hydration-safe and recheck on restored tabs", async () => {
  const source = await readFile(new URL("../src/components/brand/WinterSeason.tsx",import.meta.url),"utf8");
  assert.match(source,/useState<Phase>\(null\)/);
  assert.match(source,/visibilitychange/);
  assert.match(source,/pageshow/);
  assert.match(source,/if \(!phase\) return null/);
  assert.match(source,/if \(phase !== "holiday"\) return null/);
  assert.doesNotMatch(source,/fetch\(|localStorage|document\.cookie|animation:/);
});
