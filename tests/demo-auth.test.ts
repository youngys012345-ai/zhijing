import assert from "node:assert/strict";
import test from "node:test";
import { createDemoSession, guardDemoRequest, readDemoSession, validateDemoAccessCode } from "../app/lib/demo-auth.ts";

const original = {
  enabled: process.env.DEMO_AUTH_ENABLED,
  accessCode: process.env.DEMO_ACCESS_CODE,
  sessionSecret: process.env.DEMO_SESSION_SECRET,
};

test.after(() => {
  if (original.enabled === undefined) delete process.env.DEMO_AUTH_ENABLED; else process.env.DEMO_AUTH_ENABLED = original.enabled;
  if (original.accessCode === undefined) delete process.env.DEMO_ACCESS_CODE; else process.env.DEMO_ACCESS_CODE = original.accessCode;
  if (original.sessionSecret === undefined) delete process.env.DEMO_SESSION_SECRET; else process.env.DEMO_SESSION_SECRET = original.sessionSecret;
});

test("demo gate is inert for local development when disabled", async () => {
  delete process.env.DEMO_AUTH_ENABLED;
  assert.equal(await guardDemoRequest(new Request("http://localhost/api/chat")), null);
});

test("demo access code creates a signed, restart-safe identity cookie", async () => {
  process.env.DEMO_AUTH_ENABLED = "true";
  process.env.DEMO_ACCESS_CODE = "private-demo-code";
  process.env.DEMO_SESSION_SECRET = "0123456789abcdef0123456789abcdef";
  assert.equal(await validateDemoAccessCode("private-demo-code"), true);
  assert.equal(await validateDemoAccessCode("wrong-code"), false);

  const token = await createDemoSession({ email: "USER@example.com", name: "体验用户" });
  const identity = await readDemoSession(new Request("https://demo.example.com", { headers: { cookie: `zhijing_demo_session=${encodeURIComponent(token)}` } }));
  assert.equal(identity?.email, "user@example.com");
  assert.equal(identity?.displayName, "体验用户");
  assert.match(identity?.id ?? "", /^demo_/);

  const separator = token.indexOf(".");
  const signatureIndex = separator + 2;
  const tampered = `${token.slice(0, signatureIndex)}${token[signatureIndex] === "a" ? "b" : "a"}${token.slice(signatureIndex + 1)}`;
  assert.equal(await readDemoSession(new Request("https://demo.example.com", { headers: { cookie: `zhijing_demo_session=${encodeURIComponent(tampered)}` } })), null);
});

test("enabled demo gate rejects unsigned API requests", async () => {
  process.env.DEMO_AUTH_ENABLED = "true";
  process.env.DEMO_ACCESS_CODE = "private-demo-code";
  process.env.DEMO_SESSION_SECRET = "0123456789abcdef0123456789abcdef";
  const response = await guardDemoRequest(new Request("https://demo.example.com/api/chat"));
  assert.equal(response?.status, 401);
  assert.equal((await response?.json() as { code?: string } | undefined)?.code, "DEMO_AUTH_REQUIRED");
});
