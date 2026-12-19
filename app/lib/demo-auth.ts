import type { ServerIdentity } from "./server-auth";

export const demoSessionCookie = "zhijing_demo_session";
const sessionLifetimeSeconds = 7 * 24 * 60 * 60;

type DemoSessionPayload = {
  sub: string;
  email: string;
  name: string;
  exp: number;
};

const encodeBase64Url = (bytes: Uint8Array) => {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
};

const decodeBase64Url = (value: string) => {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, "="));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
};

const sha256 = async (value: string) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));

const stableEqual = async (left: string, right: string) => {
  const [leftHash, rightHash] = await Promise.all([sha256(left), sha256(right)]);
  let difference = 0;
  for (let index = 0; index < leftHash.length; index += 1) difference |= leftHash[index] ^ rightHash[index];
  return difference === 0;
};

const signingKey = async () => {
  const secret = process.env.DEMO_SESSION_SECRET?.trim();
  if (!secret || secret.length < 32) throw new Error("DEMO_AUTH_MISCONFIGURED");
  return crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
};

const cookieValue = (request: Request, name: string) => {
  const cookie = request.headers.get("cookie") ?? "";
  for (const part of cookie.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0 || part.slice(0, separator).trim() !== name) continue;
    try { return decodeURIComponent(part.slice(separator + 1).trim()); } catch { return null; }
  }
  return null;
};

export const demoAuthEnabled = () => process.env.DEMO_AUTH_ENABLED === "true";

export const demoAuthConfigured = () => {
  if (!demoAuthEnabled()) return true;
  return Boolean(process.env.DEMO_ACCESS_CODE?.trim() && (process.env.DEMO_SESSION_SECRET?.trim().length ?? 0) >= 32);
};

export async function validateDemoAccessCode(candidate: string) {
  if (!demoAuthEnabled()) return false;
  const expected = process.env.DEMO_ACCESS_CODE?.trim();
  if (!expected) throw new Error("DEMO_AUTH_MISCONFIGURED");
  return stableEqual(candidate, expected);
}

export async function createDemoSession(input: { email: string; name: string }) {
  const email = input.email.trim().toLocaleLowerCase("en-US");
  const name = input.name.trim().slice(0, 40) || email.split("@")[0];
  const subjectHash = encodeBase64Url(await sha256(`demo:${email}`)).slice(0, 32);
  const payload: DemoSessionPayload = { sub: `demo_${subjectHash}`, email, name, exp: Math.floor(Date.now() / 1000) + sessionLifetimeSeconds };
  const encodedPayload = encodeBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", await signingKey(), new TextEncoder().encode(encodedPayload)));
  return `${encodedPayload}.${encodeBase64Url(signature)}`;
}

export async function readDemoSession(request: Request): Promise<ServerIdentity | null> {
  if (!demoAuthEnabled()) return null;
  const token = cookieValue(request, demoSessionCookie);
  if (!token) return null;
  const [encodedPayload, encodedSignature, extra] = token.split(".");
  if (!encodedPayload || !encodedSignature || extra) return null;
  try {
    const valid = await crypto.subtle.verify("HMAC", await signingKey(), decodeBase64Url(encodedSignature), new TextEncoder().encode(encodedPayload));
    if (!valid) return null;
    const payload = JSON.parse(new TextDecoder().decode(decodeBase64Url(encodedPayload))) as Partial<DemoSessionPayload>;
    if (typeof payload.sub !== "string" || typeof payload.email !== "string" || typeof payload.name !== "string" || typeof payload.exp !== "number" || payload.exp <= Date.now() / 1000) return null;
    return { id: payload.sub, subject: payload.sub, email: payload.email, displayName: payload.name };
  } catch {
    return null;
  }
}

export function demoSessionCookieHeader(token: string, request: Request) {
  const forwardedProtocol = request.headers.get("x-forwarded-proto");
  const secure = process.env.NODE_ENV === "production" || forwardedProtocol === "https";
  return `${demoSessionCookie}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${sessionLifetimeSeconds}${secure ? "; Secure" : ""}`;
}

export function clearDemoSessionCookieHeader(request: Request) {
  const forwardedProtocol = request.headers.get("x-forwarded-proto");
  const secure = process.env.NODE_ENV === "production" || forwardedProtocol === "https";
  return `${demoSessionCookie}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure ? "; Secure" : ""}`;
}

export async function guardDemoRequest(request: Request) {
  if (!demoAuthEnabled()) return null;
  if (!demoAuthConfigured()) return Response.json({ error: "体验登录尚未完成服务器配置。", code: "DEMO_AUTH_MISCONFIGURED" }, { status: 503 });
  if (await readDemoSession(request)) return null;
  return Response.json({ error: "体验登录已失效，请重新输入体验码。", code: "DEMO_AUTH_REQUIRED" }, { status: 401 });
}
