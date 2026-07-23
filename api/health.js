const MODEL = process.env.GEMINI_MODEL || "gemini-3.1-flash-image-preview";

module.exports = (req, res) => {
  res.json({
    ok: true,
    provider: process.env.AI_GATEWAY_API_KEY ? "vercel-gateway-key" : "vercel-oidc",
    oidcHeader: Boolean(req.headers["x-vercel-oidc-token"]),
    oidcEnv: Boolean(process.env.VERCEL_OIDC_TOKEN),
    model: MODEL,
  });
};
