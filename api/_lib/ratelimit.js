// Best-effort per-IP rate limiter (fixed window, in memory).
//
// Serverless instances don't share memory, so this only slows down casual
// abuse from one client hitting one warm instance. For a hard limit, add a
// Vercel Firewall rate-limit rule (Project -> Firewall) or a shared store
// such as Upstash/Vercel KV.

const WINDOW_MS = 60 * 1000;
const MAX_PER_WINDOW = 8;
const MAX_TRACKED = 5000;

const hits = new Map(); // ip -> { count, resetAt }

function clientIp(req) {
  const fwd = req.headers["x-forwarded-for"];
  if (fwd) return String(fwd).split(",")[0].trim();
  return (req.socket && req.socket.remoteAddress) || "unknown";
}

// Returns 0 if allowed, otherwise the seconds until the client may retry.
function check(req) {
  const now = Date.now();
  if (hits.size > MAX_TRACKED) {
    for (const [ip, h] of hits) if (h.resetAt <= now) hits.delete(ip);
    if (hits.size > MAX_TRACKED) hits.clear();
  }
  const ip = clientIp(req);
  let h = hits.get(ip);
  if (!h || h.resetAt <= now) {
    h = { count: 0, resetAt: now + WINDOW_MS };
    hits.set(ip, h);
  }
  h.count += 1;
  return h.count > MAX_PER_WINDOW ? Math.ceil((h.resetAt - now) / 1000) : 0;
}

module.exports = { check };
