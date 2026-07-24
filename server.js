// $Lazi PFP Generator — backend
// Node 18+ (uses built-in fetch). No database needed.

const express = require("express");
const fs = require("fs");
const path = require("path");
require("dotenv").config();

const app = express();
app.use(express.json({ limit: "8mb" }));
app.use(express.static(path.join(__dirname, "public")));

// ---------- Config ----------
const PORT = process.env.PORT || 3400;
// Provider: Vercel AI Gateway ($5 free credits / 30 days) if AI_GATEWAY_API_KEY is set,
// otherwise direct Google Gemini API (needs billing enabled on the Google account).
const AI_GATEWAY_API_KEY = process.env.AI_GATEWAY_API_KEY;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const MODEL = process.env.GEMINI_MODEL || "gemini-3.1-flash-image-preview"; // Nano Banana 2
const PER_IP_DAILY = parseInt(process.env.PER_IP_DAILY || "3", 10);   // generations per IP per day
const GLOBAL_DAILY = parseInt(process.env.GLOBAL_DAILY || "300", 10); // hard cap on your wallet
const REFERENCE_IMAGE = path.join(__dirname, "lazi.png"); // the original artwork
const PROVIDER = AI_GATEWAY_API_KEY ? "vercel-gateway" : "google-direct";

if (!AI_GATEWAY_API_KEY && !GEMINI_API_KEY) {
  console.error("Missing AI_GATEWAY_API_KEY (or GEMINI_API_KEY) in .env");
  process.exit(1);
}
if (!fs.existsSync(REFERENCE_IMAGE)) {
  console.error("Missing lazi.png — put the original Lazi artwork next to server.js");
  process.exit(1);
}
const refBase64 = fs.readFileSync(REFERENCE_IMAGE).toString("base64");

// ---------- Locked style prompt ----------
const BASE_PROMPT = (customization) => `Edit this image. Keep the EXACT same art style: childlike crayon / oil-pastel scribble drawing on white paper, thick uneven black outlines, flat colors, naive kid-drawing proportions. Keep the same character: Lazi the green crocodile-lizard with bulging white googly eyes, black open mouth with tiny white triangle teeth, long pink tongue out, blue drool, lit cigar with grey scribbled smoke, holding fans of green dollar bills, sitting on the yellow pool edge with feet in scribbled blue water, crayon jungle background in green, purple and blue.

Apply ONLY this change requested by the user, drawn in the same crayon style: "${customization}"

Everything not mentioned in the change must stay identical to the reference image. Square 1:1 output. No photorealism, no smooth shading, no watermark text.`;

// Shoulder mode: user uploaded their own PFP (image 1); Lazi reference is image 2.
const SHOULDER_PROMPT = (customization) => `You are given two images. IMAGE 1 is the user's own character. IMAGE 2 is the reference artwork of Lazi, a green crocodile-lizard, drawn in a childlike crayon / oil-pastel scribble style.

Repaint IMAGE 1's character entirely in the EXACT art style of IMAGE 2: childlike crayon / oil-pastel scribbles on white paper, thick uneven black outlines, flat colors, scribbled textures, naive kid-drawing proportions. The character from IMAGE 1 stays the MAIN subject and must remain clearly recognizable — same species, face, outfit, colors and distinctive traits, just redrawn in crayon.

Add a small version of Lazi from IMAGE 2 (green lizard, bulging white googly eyes, open mouth with tiny teeth, long pink tongue out, blue drool) sitting on the main character's shoulder.

Background: crayon jungle and pool theme in green, purple, blue and yellow, like IMAGE 2.${customization ? `

Also apply this request from the user, drawn in the same crayon style: "${customization}"` : ""}

Square 1:1 output. No photorealism, no smooth shading, no watermark text.`;

// ---------- Simple in-memory rate limiting (resets daily) ----------
let day = new Date().toISOString().slice(0, 10);
let ipCounts = new Map();
let globalCount = 0;

function rollDay() {
  const today = new Date().toISOString().slice(0, 10);
  if (today !== day) {
    day = today;
    ipCounts = new Map();
    globalCount = 0;
  }
}

function clientIp(req) {
  // Behind Caddy: X-Forwarded-For is set by the proxy
  const fwd = req.headers["x-forwarded-for"];
  return (fwd ? fwd.split(",")[0].trim() : req.socket.remoteAddress) || "unknown";
}

// ---------- Basic input hygiene ----------
const BLOCKED = /(nude|naked|nsfw|sex|porn|gore|child|kid|minor)/i;

// ---------- Generate endpoint ----------
app.post("/api/generate", async (req, res) => {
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
  const userImage = typeof req.body?.userImage === "string" ? req.body.userImage : null;

  if (userImage && (!/^data:image\/(png|jpeg|webp);base64,/.test(userImage) || userImage.length > 3_000_000)) {
    return res.status(400).json({ error: "That image didn't work. Try a normal photo or PFP." });
  }
  if (!customization && !userImage) {
    return res.status(400).json({ error: "Tell Lazi what to change first." });
  }
  if (BLOCKED.test(customization)) return res.status(400).json({ error: "Lazi won't draw that." });

  try {
    const refUrl = `data:image/png;base64,${refBase64}`;
    const prompt = userImage ? SHOULDER_PROMPT(customization) : BASE_PROMPT(customization);
    let response;
    if (PROVIDER === "vercel-gateway") {
      response = await fetch("https://ai-gateway.vercel.sh/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${AI_GATEWAY_API_KEY}`,
        },
        body: JSON.stringify({
          model: `google/${MODEL}`,
          messages: [
            {
              role: "user",
              content: [
                ...(userImage ? [{ type: "image_url", image_url: { url: userImage } }] : []),
                { type: "image_url", image_url: { url: refUrl } },
                { type: "text", text: prompt },
              ],
            },
          ],
          modalities: ["image", "text"],
          stream: false,
        }),
      });
    } else {
      response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": GEMINI_API_KEY,
          },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  ...(userImage
                    ? [{ inline_data: {
                          mime_type: userImage.slice(5, userImage.indexOf(";")),
                          data: userImage.slice(userImage.indexOf(",") + 1),
                        } }]
                    : []),
                  { inline_data: { mime_type: "image/png", data: refBase64 } },
                  { text: prompt },
                ],
              },
            ],
            generationConfig: { responseModalities: ["IMAGE", "TEXT"] },
          }),
        }
      );
    }

    if (!response.ok) {
      const errText = await response.text();
      console.error(`${PROVIDER} error:`, response.status, errText.slice(0, 500));
      return res.status(502).json({ error: "The crayon broke. Try again in a moment." });
    }

    const data = await response.json();
    let b64;
    if (PROVIDER === "vercel-gateway") {
      // Gateway returns images as data URIs on the assistant message
      const url = data?.choices?.[0]?.message?.images?.[0]?.image_url?.url || "";
      b64 = url.startsWith("data:") ? url.slice(url.indexOf(",") + 1) : null;
    } else {
      const parts = data?.candidates?.[0]?.content?.parts || [];
      const imagePart = parts.find((p) => p.inlineData?.data || p.inline_data?.data);
      b64 = imagePart?.inlineData?.data || imagePart?.inline_data?.data;
    }

    if (!b64) {
      console.error("No image in response:", JSON.stringify(data).slice(0, 500));
      return res.status(502).json({ error: "No drawing came out. Try rewording it." });
    }

    // Count only successful generations
    ipCounts.set(ip, used + 1);
    globalCount += 1;

    res.json({
      image: `data:image/png;base64,${b64}`,
      remaining: PER_IP_DAILY - (used + 1),
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Something went wrong. Try again." });
  }
});

app.get("/api/health", (_, res) => {
  rollDay();
  res.json({ ok: true, provider: PROVIDER, model: MODEL, usedToday: globalCount, cap: GLOBAL_DAILY });
});

app.listen(PORT, () => console.log(`$Lazi PFP generator running on :${PORT}`));
