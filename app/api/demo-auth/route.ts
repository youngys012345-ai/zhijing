import { clearDemoSessionCookieHeader, createDemoSession, demoAuthConfigured, demoAuthEnabled, demoSessionCookieHeader, readDemoSession, validateDemoAccessCode } from "../../lib/demo-auth";

const attempts = new Map<string, { count: number; resetAt: number }>();
const attemptWindowMs = 10 * 60 * 1000;
const maximumAttempts = 8;

const clientKey = (request: Request) => request.headers.get("cf-connecting-ip")?.trim()
  || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()
  || "local";

const attemptState = (request: Request) => {
  const key = clientKey(request);
  const now = Date.now();
  const current = attempts.get(key);
  if (!current || current.resetAt <= now) {
    const created = { count: 0, resetAt: now + attemptWindowMs };
    attempts.set(key, created);
    return created;
  }
  return current;
};

export async function GET(request: Request) {
  if (!demoAuthEnabled()) return Response.json({ enabled: false, authenticated: false });
  if (!demoAuthConfigured()) return Response.json({ enabled: true, authenticated: false, configured: false }, { status: 503 });
  const identity = await readDemoSession(request);
  return Response.json({ enabled: true, configured: true, authenticated: Boolean(identity), user: identity ? { email: identity.email, name: identity.displayName } : null }, { headers: { "cache-control": "no-store" } });
}

export async function POST(request: Request) {
  if (!demoAuthEnabled()) return Response.json({ enabled: false, code: "DEMO_AUTH_DISABLED" }, { status: 404 });
  if (!demoAuthConfigured()) return Response.json({ error: "服务器尚未配置体验码。", code: "DEMO_AUTH_MISCONFIGURED" }, { status: 503 });
  const state = attemptState(request);
  if (state.count >= maximumAttempts) {
    const retryAfter = Math.max(1, Math.ceil((state.resetAt - Date.now()) / 1000));
    return Response.json({ error: "尝试次数过多，请稍后再试。", code: "DEMO_AUTH_RATE_LIMITED" }, { status: 429, headers: { "retry-after": String(retryAfter) } });
  }
  let input: { email?: unknown; name?: unknown; accessCode?: unknown };
  try { input = await request.json(); } catch { return Response.json({ error: "请求格式无效。", code: "INVALID_REQUEST" }, { status: 400 }); }
  const email = typeof input.email === "string" ? input.email.trim().toLocaleLowerCase("en-US") : "";
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const accessCode = typeof input.accessCode === "string" ? input.accessCode : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !accessCode) return Response.json({ error: "请输入有效邮箱和体验码。", code: "INVALID_REQUEST" }, { status: 400 });
  if (!(await validateDemoAccessCode(accessCode))) {
    state.count += 1;
    return Response.json({ error: "体验码不正确。", code: "INVALID_DEMO_ACCESS_CODE" }, { status: 401 });
  }
  attempts.delete(clientKey(request));
  const token = await createDemoSession({ email, name });
  return Response.json({ authenticated: true, user: { email, name: name || email.split("@")[0] } }, { headers: { "set-cookie": demoSessionCookieHeader(token, request), "cache-control": "no-store" } });
}

export async function DELETE(request: Request) {
  return Response.json({ authenticated: false }, { headers: { "set-cookie": clearDemoSessionCookieHeader(request), "cache-control": "no-store" } });
}
