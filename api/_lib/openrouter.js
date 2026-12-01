// Thin wrapper around the OpenRouter chat completions API.
//
// OPENROUTER_API_KEY must be set as an environment variable on the Vercel
// project (Project Settings -> Environment Variables) -- never hardcode it
// here or ship it to the browser. OPENROUTER_MODEL can override the model;
// otherwise we try a short list of free models in order, since free-tier
// models on OpenRouter occasionally rate-limit or go down.

// OpenRouter's free catalog turns over often -- slugs that exist today can
// 404 in a few months. If every model below starts failing, refresh this
// list from the live catalog: curl https://openrouter.ai/api/v1/models |
// jq -r '.data[] | select(.id | endswith(":free")) | .id'
// Refreshed 2026-12-01 from the live catalog (poolside/laguna-s-2.1 and
// nemotron-3-super-120b were removed upstream). Order is a best guess, not
// verified answer quality; the Nemotron reasoning models are last because
// they have dumped chain-of-thought as the answer before.
const FALLBACK_FREE_MODELS = [
  "google/gemma-4-31b-it:free",
  "google/gemma-4-26b-a4b-it:free",
  "baidu/ernie-5.5-flash-preview:free",
  "nvidia/nemotron-3.5-lightning:free",
  "recursive/flint-v1.0:free",
  "particle-ai/particle-1:free",
  "nvidia/nemotron-3-ultra-550b-a55b:free",
];

function candidateModels() {
  const configured = (process.env.OPENROUTER_MODEL || "").trim();
  const list = configured ? [configured, ...FALLBACK_FREE_MODELS] : FALLBACK_FREE_MODELS;
  return [...new Set(list)];
}

// Total time across the whole fallback chain; keep below maxDuration in vercel.json.
const TOTAL_BUDGET_MS = 45000;
const PER_MODEL_MS = 20000;
// Reasoning models spend max_tokens on hidden thinking and can return empty
// content if the cap is tight, so leave room beyond the visible answer.
const REASONING_HEADROOM = 2500;

async function callOpenRouter({ systemPrompt, userPrompt, maxTokens = 700, temperature = 0.3 }) {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey) {
    const err = new Error(
      "OPENROUTER_API_KEY is not set on this deployment. Add it in the Vercel project's Environment Variables, then redeploy."
    );
    err.code = "no_key";
    throw err;
  }

  let lastError = null;
  const deadline = Date.now() + TOTAL_BUDGET_MS;
  for (const model of candidateModels()) {
    const remaining = deadline - Date.now();
    if (remaining < 3000) break;
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), Math.min(PER_MODEL_MS, remaining));
      let res;
      try {
        res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
            "HTTP-Referer": "https://sbab-sales-pulse.vercel.app",
            "X-Title": "SBAB Sales Pulse",
          },
          body: JSON.stringify({
            model,
            messages: [
              { role: "system", content: systemPrompt },
              { role: "user", content: userPrompt },
            ],
            max_tokens: maxTokens + REASONING_HEADROOM,
            reasoning: { effort: "low", exclude: true },
            temperature,
          }),
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeout);
      }

      if (!res.ok) {
        const body = await res.text().catch(() => "");
        lastError = new Error(`${model} responded ${res.status}: ${body.slice(0, 300)}`);
        console.error(lastError.message);
        continue;
      }
      const data = await res.json();
      const content = data?.choices?.[0]?.message?.content;
      if (!content || !content.trim()) {
        lastError = new Error(`${model} returned an empty response.`);
        console.error(lastError.message);
        continue;
      }
      return { text: content.trim(), model };
    } catch (e) {
      lastError = e;
      continue;
    }
  }
  if (lastError) console.error("OpenRouter failed:", lastError.message);
  const err = new Error("The AI service is unavailable right now. Please try again shortly.");
  err.code = "upstream";
  throw err;
}

module.exports = { callOpenRouter };
