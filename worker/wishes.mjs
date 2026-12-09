import wishInput from "../lib/wish-input.cjs";

const { parseWish, maxWishBodyBytes } = wishInput;
const encoder = new TextEncoder();
const retryAfter = "30";

async function readWish(request) {
  if (!request.body) return { status: 400, code: "invalid_input" };
  const reader = request.body.getReader();
  const buffer = new Uint8Array(maxWishBodyBytes);
  let size = 0;
  try {
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      if (size + chunk.value.byteLength > buffer.byteLength) {
        await reader.cancel();
        return { status: 413, code: "payload_too_large" };
      }
      buffer.set(chunk.value, size);
      size += chunk.value.byteLength;
    }
    const wish = parseWish(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(buffer.subarray(0, size))));
    if (wish) return { wish };
  } catch {
    return { status: 400, code: "invalid_input" };
  } finally {
    reader.releaseLock();
  }
  return { status: 400, code: "invalid_input" };
}

async function hashSender(secret, address) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const digest = await crypto.subtle.sign("HMAC", key, encoder.encode(`wedding-wishes:${address}`));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function saveWish(db, { id, name, message }, senderHash) {
  // D1 runs the batch in one transaction. The conditional insert and receipt share the same database state.
  const [, receipt] = await db.batch([
    db.prepare(`
      INSERT INTO wedding_wishes (id, name, message, sender_hash)
      SELECT ?1, ?2, ?3, ?4
      WHERE NOT EXISTS (
        SELECT 1 FROM wedding_wishes
        WHERE sender_hash = ?4 AND created_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-30 seconds')
      )
      ON CONFLICT(id) DO NOTHING
    `).bind(id, name, message, senderHash),
    db.prepare(`
      SELECT (name = ?2 AND message = ?3 AND sender_hash = ?4) AS matches
      FROM wedding_wishes WHERE id = ?1
    `).bind(id, name, message, senderHash),
  ]);
  return receipt.results[0];
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin");
    const allowedOrigins = (env.WISHES_ALLOWED_ORIGINS || "").split(",").map((value) => value.trim());
    const originAllowed = origin && (origin === url.origin || allowedOrigins.includes(origin));
    const headers = new Headers({
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      Vary: "Origin",
    });
    if (originAllowed) headers.set("Access-Control-Allow-Origin", origin);
    const json = (status, body) => Response.json(body, { status, headers });

    if (url.pathname !== "/api/wishes") return json(404, { code: "not_found" });
    if (origin && !originAllowed) return json(403, { code: "origin_not_allowed" });
    if (request.method === "OPTIONS") {
      headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
      headers.set("Access-Control-Allow-Headers", "Content-Type");
      return new Response(null, { status: 204, headers });
    }
    if (!["GET", "POST"].includes(request.method)) {
      headers.set("Allow", "GET, POST, OPTIONS");
      return json(405, { code: "method_not_allowed" });
    }

    try {
      if (request.method === "GET") {
        const offset = url.searchParams.get("offset") || "0";
        if (!/^\d{1,9}$/.test(offset)) return json(400, { code: "invalid_offset" });
        if (!env.DB) return json(503, { code: "not_configured" });
        const { results } = await env.DB.prepare(`
          SELECT id, name, message, created_at FROM wedding_wishes
          ORDER BY created_at DESC, id DESC LIMIT 100 OFFSET ?
        `).bind(Number(offset)).all();
        return json(200, { wishes: results });
      }

      if (request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
        return json(415, { code: "json_required" });
      }
      const { wish, status, code } = await readWish(request);
      if (!wish) return json(status, { code });
      if (!env.DB || !env.WISHES_IP_SECRET) return json(503, { code: "not_configured" });

      const senderHash = await hashSender(env.WISHES_IP_SECRET, request.headers.get("CF-Connecting-IP") || "unknown");
      const receipt = await saveWish(env.DB, wish, senderHash);
      if (!receipt) {
        headers.set("Retry-After", retryAfter);
        headers.set("Access-Control-Expose-Headers", "Retry-After");
        return json(429, { code: "rate_limited" });
      }
      if (!receipt.matches) return json(409, { code: "request_conflict" });
      return json(200, { saved: true, id: wish.id });
    } catch {
      return json(503, { code: "storage_unavailable" });
    }
  },
};
