/**
 * Cloudflare Worker: ntfy relay voor Astyle uren.
 * De iPhone (PWA op GitHub Pages) POST hierheen; ntfy.sh blokkeert namelijk
 * sinds 2026-12-16 POST vanaf andere websites. Deze worker stuurt het
 * bericht server-zijde door naar ntfy.sh. De Mac luistert gewoon op ntfy.sh.
 *
 * Geen opslag, geen logging van inhoud, geen secrets.
 */
const ALLOWED_ORIGIN = "https://christophecuppens.github.io";

const cors = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400",
};

export default {
  async fetch(request) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }
    if (request.method !== "POST") {
      return new Response("Method Not Allowed", { status: 405, headers: cors });
    }

    const origin = request.headers.get("Origin");
    if (origin && origin !== ALLOWED_ORIGIN) {
      return new Response("Forbidden", { status: 403, headers: cors });
    }

    const url = new URL(request.url);
    const topic = decodeURIComponent(url.pathname.replace(/^\/+/, ""));
    // ntfy-topic: alleen letters, cijfers, _, -, maximaal 64 tekens.
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(topic)) {
      return new Response("Invalid topic", { status: 400, headers: cors });
    }

    const body = await request.arrayBuffer();
    if (body.byteLength > 16384) {
      return new Response("Payload too large", { status: 413, headers: cors });
    }

    try {
      const upstream = await fetch("https://ntfy.sh/" + topic, {
        method: "POST",
        body,
        headers: { "Content-Type": "application/json" },
      });
      const text = await upstream.text();
      return new Response(text || "{}", {
        status: upstream.status,
        headers: {
          ...cors,
          "Content-Type": upstream.headers.get("Content-Type") || "application/json",
        },
      });
    } catch (e) {
      return new Response("Upstream error", { status: 502, headers: cors });
    }
  },
};
