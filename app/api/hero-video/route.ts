const heroVideoPath = "/media/motionsites/hero-knowledge-path.mp4";

function parseByteRange(value: string | null, size: number) {
  if (!value) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(value.trim());
  if (!match || (!match[1] && !match[2])) return null;
  const requestedStart = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
  const requestedEnd = match[2] ? Number(match[2]) : size - 1;
  if (!Number.isInteger(requestedStart) || !Number.isInteger(requestedEnd) || requestedStart < 0 || requestedStart >= size || requestedEnd < requestedStart) return null;
  return { start: requestedStart, end: Math.min(requestedEnd, size - 1) };
}

export async function GET(request: Request) {
  const assetUrl = new URL(heroVideoPath, request.url);
  const asset = await fetch(assetUrl, { headers: { Accept: "video/mp4" } });
  if (!asset.ok) return new Response("Hero video is unavailable.", { status: 502 });

  const bytes = await asset.arrayBuffer();
  const rangeHeader = request.headers.get("range");
  const range = parseByteRange(rangeHeader, bytes.byteLength);
  const commonHeaders = {
    "Accept-Ranges": "bytes",
    "Cache-Control": "public, max-age=3600",
    "Content-Type": "video/mp4",
  };

  if (rangeHeader && !range) {
    return new Response(null, {
      status: 416,
      headers: { ...commonHeaders, "Content-Range": `bytes */${bytes.byteLength}` },
    });
  }
  if (!range) {
    return new Response(bytes, {
      status: 200,
      headers: { ...commonHeaders, "Content-Length": String(bytes.byteLength) },
    });
  }

  const body = bytes.slice(range.start, range.end + 1);
  return new Response(body, {
    status: 206,
    headers: {
      ...commonHeaders,
      "Content-Length": String(body.byteLength),
      "Content-Range": `bytes ${range.start}-${range.end}/${bytes.byteLength}`,
    },
  });
}
