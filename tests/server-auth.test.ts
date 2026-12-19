import assert from "node:assert/strict";
import test from "node:test";
import { readServerIdentity } from "../app/lib/server-auth.ts";

test("requires trusted identity headers and derives a stable internal id", async () => {
  assert.equal(await readServerIdentity(new Request("https://example.test")), null);
  const headers = new Headers({
    "oai-authenticated-user-id": "provider-user-42",
    "oai-authenticated-user-email": "USER@Example.COM",
    "oai-authenticated-user-full-name": encodeURIComponent("测试 用户"),
    "oai-authenticated-user-full-name-encoding": "percent-encoded-utf-8",
  });
  const first = await readServerIdentity(new Request("https://example.test", { headers }));
  const second = await readServerIdentity(new Request("https://example.test", { headers }));
  assert.equal(first?.id, second?.id);
  assert.equal(first?.email, "user@example.com");
  assert.equal(first?.displayName, "测试 用户");
  assert.match(first?.id ?? "", /^usr_[a-f0-9]{32}$/);
});

