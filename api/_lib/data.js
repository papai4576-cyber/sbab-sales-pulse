// Loads the month data from data/months/*.json on the server, so the browser
// never has to upload it (smaller requests, and callers can't feed the model
// made-up numbers). vercel.json bundles data/months into the functions via
// "includeFiles".

const fs = require("fs");
const path = require("path");

const DIR = path.join(process.cwd(), "data", "months");
let cache = null;

function loadMonths() {
  if (cache) return cache;
  const months = {};
  for (const file of fs.readdirSync(DIR).sort()) {
    if (!/^\d{4}-\d{2}\.json$/.test(file)) continue;
    months[file.slice(0, -5)] = JSON.parse(fs.readFileSync(path.join(DIR, file), "utf8"));
  }
  cache = months;
  return months;
}

module.exports = { loadMonths };
