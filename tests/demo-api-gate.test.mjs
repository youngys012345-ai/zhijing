import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const protectedRoutes = [
  "app/api/chat/route.ts",
  "app/api/chat/models/route.ts",
  "app/api/documents/parse/route.ts",
  "app/api/knowledge-digests/commit/route.ts",
  "app/api/knowledge-digests/preview/route.ts",
  "app/api/knowledge-graph/generate/route.ts",
  "app/api/knowledge-qa/route.ts",
];

test("all costly demo APIs call the shared access guard", async () => {
  for (const route of protectedRoutes) {
    const source = await readFile(new URL(`../${route}`, import.meta.url), "utf8");
    assert.match(source, /import \{ guardDemoRequest \}/, `${route} must import the demo guard`);
    assert.match(source, /await guardDemoRequest\(request\)/, `${route} must reject unsigned demo requests`);
  }
});
