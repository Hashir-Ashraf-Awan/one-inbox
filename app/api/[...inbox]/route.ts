import type { NextRequest } from "next/server";

const routes = /^(?:health|session|inbox(?:\/[a-f0-9-]{36}(?:\/(?:reply|approve))?)?)$/i;
const maxBody = 11 * 1024 * 1024;
type Context = { params: Promise<{ inbox: string[] }> };

async function proxy(request: NextRequest, context: Context) {
  const path = (await context.params).inbox.join("/");
  if (!routes.test(path)) return new Response(null, { status: 404 });
  if (request.headers.get("sec-fetch-site") === "cross-site") return new Response(null, { status: 403 });
  const headers = new Headers();
  for (const key of ["cookie", "content-type"]) {
    const value = request.headers.get(key);
    if (value) headers.set(key, value);
  }
  let body: ArrayBuffer | undefined;
  if (["POST", "PATCH"].includes(request.method)) {
    if (Number(request.headers.get("content-length")) > maxBody) return tooLarge();
    body = await request.arrayBuffer();
    if (body.byteLength > maxBody) return tooLarge();
  }
  try {
    const response = await fetch(`${process.env.API_ORIGIN || "http://127.0.0.1:3001"}/${path}`, {
      method: request.method, headers, body, cache: "no-store", signal: AbortSignal.timeout(110_000),
    });
    const returned = new Headers({ "cache-control": "no-store" });
    for (const key of ["set-cookie", "content-type"]) {
      const value = response.headers.get(key);
      if (value) returned.set(key, value);
    }
    return new Response(response.body, { status: response.status, headers: returned });
  } catch {
    return Response.json({ message: "The inbox service is unavailable. Please try again." }, { status: 503 });
  }
}

function tooLarge() {
  return Response.json({ message: "Attachments are limited to 10 MB." }, { status: 413 });
}

export { proxy as GET, proxy as POST, proxy as PATCH, proxy as DELETE };
