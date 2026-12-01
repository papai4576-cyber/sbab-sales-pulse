const crypto = require("crypto");
const { loadMonths, saveMonth, KEY_RE } = require("./_lib/data");
const { check } = require("./_lib/ratelimit");

const MAX_PRODUCTS = 2000;
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v, max = 200) => (typeof v === "string" ? v.slice(0, max) : "");

function authorized(req) {
  const expected = process.env.UPLOAD_PASSWORD;
  if (!expected) return "disabled";
  const given = String(req.headers["x-upload-password"] || "");
  const a = crypto.createHash("sha256").update(given).digest();
  const b = crypto.createHash("sha256").update(expected).digest();
  return crypto.timingSafeEqual(a, b) ? "ok" : "bad";
}

// Keep only known fields, with the right types, so junk can't be stored.
function sanitize(m) {
  if (!m || typeof m !== "object" || !Array.isArray(m.products)) return null;
  if (m.products.length > MAX_PRODUCTS) return null;
  const revenue = num(m.revenue), units = num(m.units), orders = num(m.orders);
  if (revenue === null || units === null || orders === null) return null;
  const products = [];
  for (const p of m.products) {
    if (!p || num(p.revenue) === null || num(p.units) === null) return null;
    products.push({
      code: typeof p.code === "number" || typeof p.code === "string" ? p.code : null,
      name: str(p.name),
      brand: str(p.brand, 80),
      division: str(p.division, 80),
      units: p.units,
      revenue: p.revenue,
      grossRevenue: num(p.grossRevenue),
    });
  }
  return {
    label: str(m.label, 60),
    revenue,
    grossRevenue: num(m.grossRevenue),
    units,
    orders,
    aov: num(m.aov) ?? 0,
    note: m.note ? str(m.note, 500) : null,
    products,
    savedAt: new Date().toISOString(),
  };
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");

  if (req.method === "GET") {
    try {
      const { months, savedKeys } = await loadMonths();
      res.status(200).json({ months, savedKeys });
    } catch (e) {
      console.error("months GET failed:", e.message);
      res.status(500).json({ error: "Could not load months." });
    }
    return;
  }

  if (req.method !== "POST") {
    res.status(405).json({ error: "Use GET or POST." });
    return;
  }

  const wait = check(req);
  if (wait) {
    res.setHeader("Retry-After", String(wait));
    res.status(429).json({ error: `Too many requests. Try again in ${wait}s.` });
    return;
  }
  const auth = authorized(req);
  if (auth === "disabled") {
    res.status(503).json({ error: "Saving is disabled: UPLOAD_PASSWORD is not set on this deployment." });
    return;
  }
  if (auth !== "ok") {
    res.status(401).json({ error: "Wrong upload password." });
    return;
  }

  try {
    const { monthKey, month } = req.body || {};
    if (typeof monthKey !== "string" || !KEY_RE.test(monthKey)) {
      res.status(400).json({ error: "Invalid monthKey (expected YYYY-MM)." });
      return;
    }
    const clean = sanitize(month);
    if (!clean) {
      res.status(400).json({ error: "Month data is missing or malformed." });
      return;
    }
    await saveMonth(monthKey, clean);
    res.status(200).json({ ok: true, monthKey });
  } catch (e) {
    console.error("months POST failed:", e.message);
    res.status(e.code === "no_storage" ? 503 : 500).json({ error: e.code === "no_storage" ? e.message : "Could not save the month." });
  }
};
