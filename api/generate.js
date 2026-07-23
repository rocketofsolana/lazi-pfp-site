// $Lazi PFP Generator — Vercel serverless function.
// Auth: AI Gateway via the deployment's OIDC token (or AI_GATEWAY_API_KEY if set).

const MODEL = process.env.GEMINI_MODEL || "gemini-3.1-flash-image-preview"; // Nano Banana 2
const PER_IP_DAILY = parseInt(process.env.PER_IP_DAILY || "3", 10);
const GLOBAL_DAILY = parseInt(process.env.GLOBAL_DAILY || "40", 10);
// Reference artwork: served by this same deployment, GitHub raw as fallback
const REF_FALLBACK =
  "https://raw.githubusercontent.com/rocketofsolana/lazi-pfp-site/main/lazi.png";

const BASE_PROMPT = (customization) => `Edit this image. Keep the EXACT same art style: childlike crayon / oil-pastel scribble drawing on white paper, thick uneven black outlines, flat colors, naive kid-drawing proportions. Keep the same character: Lazi the green crocodile-lizard with bulging white googly eyes, black open mouth with tiny white triangle teeth, long pink tongue out, blue drool, lit cigar with grey scribbled smoke, holding fans of green dollar bills, sitting on the yellow pool edge with feet in scribbled blue water, crayon jungle background in green, purple and blue.

Apply ONLY this change requested by the user, drawn in the same crayon style: "${customization}"

Everything not mentioned in the change must stay identical to the reference image. Square 1:1 output. No photorealism, no smooth shading, no watermark text.`;

const BLOCKED = /(nude|naked|nsfw|sex|porn|gore|child|kid|minor)/i;

// In-memory counters. On serverless these persist per warm instance only —
// approximate limiting; the real spend ceiling is the prepaid gateway credits.
let day = new Date().toISOString().slice(0, 10);
let ipCounts = new Map();
let globalCount = 0;
let refBase64 = null;

function rollDay() {
  const today = new Date().toISOString().slice(0, 10);
  if (today !== day) {
    day = today;
    ipCounts = new Map();
    globalCount = 0;
  }
}

function clientIp(req) {
  const fwd = req.headers["x-forwarded-for"];
  return (fwd ? fwd.split(",")[0].trim() : req.socket?.remoteAddress) || "unknown";
}

async function getRef(host) {
  if (refBase64) return refBase64;
  const urls = [`https://${host}/lazi-ref.png`, REF_FALLBACK];
  for (const url of urls) {
    try {
      const r = await fetch(url);
      if (r.ok) {
        refBase64 = Buffer.from(await r.arrayBuffer()).toString("base64");
        return refBase64;
      }
    } catch (e) {
      console.error("ref fetch failed:", url, e.message);
    }
  }
  throw new Error("reference image unavailable");
}

module.exports = async (req, res) => {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  rollDay();

  const ip = clientIp(req);
  const used = ipCounts.get(ip) || 0;

  if (globalCount >= GLOBAL_DAILY) {
    return res.status(429).json({ error: "Lazi drew too much today. Come back tomorrow." });
  }
  if (used >= PER_IP_DAILY) {
    return res.status(429).json({ error: `Limit reached (${PER_IP_DAILY}/day). Come back tomorrow.` });
  }

  const customization = String(req.body?.customization || "").trim().slice(0, 300);
  if (!customization) return res.status(400).json({ error: "Tell Lazi what to change first." });
  if (BLOCKED.test(customization)) return res.status(400).json({ error: "Lazi won't draw that." });

  // Deployed functions receive the OIDC token as a request header; the env var is local-dev only.
  const apiKey =
    process.env.AI_GATEWAY_API_KEY ||
    process.env.VERCEL_OIDC_TOKEN ||
    req.headers["x-vercel-oidc-token"];
  if (!apiKey) {
    console.error("No gateway credential (env key, env OIDC, or x-vercel-oidc-token header) — enable OIDC federation in project settings");
    return res.status(500).json({ error: "Something went wrong. Try again." });
  }

  try {
    const ref = await getRef(req.headers.host);

    const response = await fetch("https://ai-gateway.vercel.sh/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: `google/${MODEL}`,
        messages: [
          {
            role: "user",
            content: [
              { type: "image_url", image_url: { url: `data:image/png;base64,${ref}` } },
              { type: "text", text: BASE_PROMPT(customization) },
            ],
          },
        ],
        modalities: ["image", "text"],
        stream: false,
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      console.error("Gateway error:", response.status, errText.slice(0, 500));
      return res.status(502).json({ error: "The crayon broke. Try again in a moment." });
    }

    const data = await response.json();
    const imageUrl = data?.choices?.[0]?.message?.images?.[0]?.image_url?.url;

    if (!imageUrl || !imageUrl.startsWith("data:")) {
      console.error("No image in response:", JSON.stringify(data).slice(0, 500));
      return res.status(502).json({ error: "No drawing came out. Try rewording it." });
    }

    // Count only successful generations
    ipCounts.set(ip, used + 1);
    globalCount += 1;

    res.json({
      image: imageUrl,
      remaining: PER_IP_DAILY - (used + 1),
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Something went wrong. Try again." });
  }
};
