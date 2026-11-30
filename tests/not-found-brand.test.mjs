import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
test("root not-found boundary is branded, bilingual and links to a public recovery destination", async () => {
  const source = await readFile(new URL("../src/app/not-found.tsx", import.meta.url), "utf8");
  assert.match(source, /export default function NotFound/);
  assert.match(source, /serverLang\(\)/);
  assert.match(source, /Page not found/);
  assert.match(source, /Stránka nenalezena/);
  assert.match(source, /<Logo\b/);
  assert.match(source, /<Link href="\/"/);
  assert.match(source, /aria-labelledby="not-found-title"/);
  assert.match(source, /bg-velora-warm/);
  assert.match(source, /focus-visible:outline-velora-accent/);
  assert.doesNotMatch(source, /redirect\(|fetch\(|dangerouslySetInnerHTML/);
});
