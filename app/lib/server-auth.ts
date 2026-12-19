export type ServerIdentity = { id: string; subject: string; email: string; displayName: string };

const decodeHeader = (value: string | null) => {
  if (!value) return null;
  try { return decodeURIComponent(value); } catch { return null; }
};

const sha256 = async (value: string) => {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
};

export async function readServerIdentity(request: Request): Promise<ServerIdentity | null> {
  const subject = request.headers.get("oai-authenticated-user-id")?.trim();
  const email = request.headers.get("oai-authenticated-user-email")?.trim().toLocaleLowerCase("en-US");
  if (!subject || !email) {
    const { readDemoSession } = await import("./demo-auth.ts");
    return readDemoSession(request);
  }
  const encodedName = request.headers.get("oai-authenticated-user-full-name");
  const encoding = request.headers.get("oai-authenticated-user-full-name-encoding");
  const fullName = encoding === "percent-encoded-utf-8" ? decodeHeader(encodedName) : encodedName;
  return { id: `usr_${(await sha256(subject)).slice(0, 32)}`, subject, email, displayName: fullName?.trim() || email };
}

