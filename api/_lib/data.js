// Month data: the committed seed files in data/months/ (bundled via
// "includeFiles" in vercel.json), overlaid with months saved from the
// dashboard into the private Vercel Blob store (months/YYYY-MM.json).
// A saved month with the same key replaces the seed month.

const fs = require("fs");
const path = require("path");
const { get, list, put } = require("@vercel/blob");

const DIR = path.join(process.cwd(), "data", "months");
const PREFIX = "months/";
const KEY_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

let seedCache = null;
function loadSeed() {
  if (seedCache) return seedCache;
  const months = {};
  for (const file of fs.readdirSync(DIR).sort()) {
    if (!/^\d{4}-\d{2}\.json$/.test(file)) continue;
    months[file.slice(0, -5)] = JSON.parse(fs.readFileSync(path.join(DIR, file), "utf8"));
  }
  seedCache = months;
  return months;
}

const blobEnabled = () => Boolean(process.env.BLOB_READ_WRITE_TOKEN);

async function loadSaved() {
  if (!blobEnabled()) return {};
  const out = {};
  let cursor;
  do {
    const page = await list({ prefix: PREFIX, cursor });
    await Promise.all(
      page.blobs.map(async (b) => {
        const key = b.pathname.slice(PREFIX.length, -".json".length);
        if (!KEY_RE.test(key)) return;
        const res = await get(b.pathname, { access: "private", useCache: false });
        if (!res) return;
        out[key] = JSON.parse(await new Response(res.stream).text());
      })
    );
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return out;
}

// Returns { months, saved } where saved lists keys that came from the store.
async function loadMonths() {
  let saved = {};
  try {
    saved = await loadSaved();
  } catch (e) {
    console.error("Blob read failed, using seed data only:", e.message);
  }
  return { months: { ...loadSeed(), ...saved }, savedKeys: Object.keys(saved) };
}

async function saveMonth(key, month) {
  if (!blobEnabled()) {
    const err = new Error("Storage is not configured on this deployment.");
    err.code = "no_storage";
    throw err;
  }
  await put(PREFIX + key + ".json", JSON.stringify(month), {
    access: "private",
    contentType: "application/json",
    addRandomSuffix: false,
    allowOverwrite: true,
  });
}

module.exports = { loadMonths, saveMonth, KEY_RE };
