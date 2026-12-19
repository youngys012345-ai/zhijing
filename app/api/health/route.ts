import { providerRuntimes } from "../../lib/chat-provider-runtime";

export async function GET() {
  const runtimes = providerRuntimes();
  const administratorProviders = Object.values(runtimes).filter((runtime) => runtime.configured).map((runtime) => runtime.id);
  return Response.json({
    status: "ok",
    checkedAt: new Date().toISOString(),
    administratorProviderCount: administratorProviders.length,
    administratorProviders,
  }, { headers: { "cache-control": "no-store" } });
}
